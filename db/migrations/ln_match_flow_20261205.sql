-- =============================================================
-- 레슨나라 2026-12-05 · 매칭 → 예치금 → 연락처 공개 → 일정·정산 흐름 마무리
--  1) 단계 ↔ bd_etc 동기화 헬퍼(ln_stage_etc)
--  2) 관리자 매칭 상태에 선생님·학부모 연락처와 예치금 요청 정보 추가
--  3) 학부모 예치금 링크에 (입금 확인 후) 확정 선생님 연락처 공개
--  4) 최종 선택·입금 확인/취소/환불/몰수 시 bd_etc 자동 동기화 + 안전장치
--  5) 정산 완료 처리·취소 RPC(ln_admin_settle_done / ln_admin_settle_undo)
--  6) 선생님 일정·정산 입력 시 bd_etc 동기화, 정산 완료 건 재입력 차단
-- 이 마이그레이션은 기존 데이터를 바꾸지 않습니다(컬럼 추가·함수 교체만).
-- =============================================================
begin;

/* ---------- 0) 단계 → 기존 bd_etc 호환값 ---------- */
create or replace function public.ln_stage_etc(p_stage text) returns text
language sql immutable as $fn$
  select case btrim(coalesce(p_stage, ''))
           when '신규문의' then '대기'
           when '상담완료' then '상담중'
           when '완료' then '연결완료'
           else '상담중' end;
$fn$;

/* ---------- 1) 정산 완료 시각 ---------- */
alter table public.ln_match_candidates
  add column if not exists fee_settled_at timestamptz,
  add column if not exists settle_note text;

comment on column public.ln_match_candidates.fee_settled_at is '관리자가 정산 완료 처리한 시각';
comment on column public.ln_match_candidates.settle_note is '정산 완료 메모(선택)';

/* ---------- 2) 관리자 매칭 상태 ---------- */
create or replace function public.ln_admin_match_state(p_lesson_no int) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_lesson record;
  v_out jsonb;
begin
  perform public.ln_assert_admin();
  select * into v_lesson from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;

  select jsonb_build_object(
    'lesson', jsonb_build_object(
      'no', v_lesson.bd_idx, 'writer', v_lesson.bd_writer,
      'writer_masked', public.ln_mask_name(v_lesson.bd_writer),
      'cell', v_lesson.bd_cell, 'kakao', v_lesson.bd_kakao_id,
      'addr', nullif(btrim(concat_ws(' ', v_lesson.bd_addr_1, v_lesson.bd_addr_2)), ''),
      'post', v_lesson.bd_post_1,
      'sido', public.ln_sido(v_lesson.bd_addr_1), 'sigungu', public.ln_sigungu(v_lesson.bd_addr_1),
      'subject_1', v_lesson.bd_subject_1, 'kind_1', v_lesson.bd_subject_kind_1,
      'subject_2', v_lesson.bd_subject_2, 'kind_2', v_lesson.bd_subject_kind_2,
      'hope_day', v_lesson.bd_hope_day, 'stage', v_lesson.bd_stage,
      'stage_etc', v_lesson.bd_etc,
      'selected_teacher', v_lesson.bd_selected_teacher,
      'inst_owned', v_lesson.bd_inst_owned, 'start_when', v_lesson.bd_start_when,
      'reg_date', v_lesson.bd_reg_date::date,
      'companion_yn', coalesce(v_lesson.bd_companion_yn, false),
      'companion_note', v_lesson.bd_companion_note,
      'parent_support_auto', public.ln_event_parent_support(v_lesson.bd_reg_date::date, v_lesson.bd_companion_yn),
      'event_kind', public.ln_event_kind(v_lesson.bd_reg_date::date, v_lesson.bd_companion_yn,
        public.ln_event_parent_support(v_lesson.bd_reg_date::date, v_lesson.bd_companion_yn))
    ),
    'candidates', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id, 'teacher_no', c.teacher_no,
          'name', coalesce(m.m_name, c.apply_name),
          'masked', public.ln_mask_name(coalesce(m.m_name, c.apply_name)),
          'registered', c.teacher_no is not null,
          'apply_source', c.apply_source,
          'apply_phone', c.apply_phone_display,
          'apply_days', c.apply_days,
          'apply_note', c.apply_note,
          'applied_at', c.created_at,
          'sex', m.m_sex,
          'subject_1', coalesce(m.m_subject_1, v_lesson.bd_subject_1),
          'kind_1', coalesce(m.m_subject_kind_1, v_lesson.bd_subject_kind_1),
          'instrument', m.m_instrument_name,
          'career', m.m_career, 'school', nullif(m.m_school_2, '해당없음'), 'major', nullif(m.m_major_1, '해당없음'),
          'area', m.m_introduction, 'days', m.m_lesson_days, 'status', m.m_status,
          'verified', coalesce(m.m_verified, false),
          'phone', coalesce(
            nullif(btrim(concat_ws('-', m.m_cell_1, m.m_cell_2, m.m_cell_3)), ''),
            c.apply_phone_display),
          'kakao', m.m_kakao_id, 'email', m.m_email,
          'referrer_name', m.m_referrer_name,
          'referrer_major', m.m_referrer_major,
          'ref_eligible', public.ln_ref_eligible(c.teacher_no, c.id),
          'token', c.token, 'deposit_token', c.deposit_token,
          'response', c.response, 'avail_days', c.avail_days, 'avail_note', c.avail_note,
          'responded_at', c.responded_at, 'sent_at', c.sent_at
        ) || jsonb_build_object(
          'selected', c.selected, 'deposit_status', c.deposit_status,
          'deposit_depositor', c.deposit_depositor, 'deposit_memo', c.deposit_memo,
          'deposit_requested_at', c.deposit_requested_at,
          'deposit_confirmed_at', c.deposit_confirmed_at,
          'consult_date', c.consult_date, 'first_lesson_date', c.first_lesson_date,
          'monthly_fee', c.monthly_fee,
          'fee_base_rate', c.fee_base_rate, 'fee_rate', c.fee_rate,
          'fee_parent_support', c.fee_parent_support, 'fee_parent_pays', c.fee_parent_pays,
          'fee_total', c.fee_total, 'fee_deposit_deduct', c.fee_deposit_deduct,
          'fee_remaining', c.fee_remaining,
          'fee_ref_event', c.fee_ref_event, 'fee_event_kind', c.fee_event_kind,
          'fee_calc_by', c.fee_calc_by,
          'settled_at', c.fee_settled_at, 'settle_note', c.settle_note,
          'agree_at', c.agree_at,
          'report_at', c.report_at
        )
        order by c.selected desc, c.responded_at desc nulls last, c.created_at)
        from public.ln_match_candidates c
        left join public.t_member m on m.m_user_no = c.teacher_no
       where c.lesson_no = p_lesson_no
    ), '[]'::jsonb),
    'settings', coalesce((select value from public.ln_settings where key = 'match'), '{}'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

/* ---------- 3) 토큰 링크 조회 — 학부모에게 확정 선생님 연락처 ---------- */
create or replace function public.ln_match_get(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  t public.t_member%rowtype;   -- 미등록 지원자는 NULL
  v_role text;
  v_contact jsonb;
  v_teacher_contact jsonb;
  v_settings jsonb;
  v_base int;
  v_support int;
  v_ref boolean;
begin
  if v_token = '' or length(v_token) > 64 then
    raise exception '링크 주소가 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;

  select * into c from public.ln_match_candidates
   where token = v_token or deposit_token = v_token
   limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  v_role := case when c.token = v_token then 'teacher' else 'parent' end;

  select * into l from public.t_bbs_type_formail where bd_idx = c.lesson_no;
  if not found then
    raise exception '해당 레슨 신청을 찾을 수 없습니다.';
  end if;
  if c.teacher_no is not null then
    select * into t from public.t_member where m_user_no = c.teacher_no;
  end if;

  select value into v_settings from public.ln_settings where key = 'match';
  if v_settings is null then v_settings := '{}'::jsonb; end if;

  v_base := coalesce(nullif(v_settings->>'fee_rate', '')::int, 50);
  v_support := public.ln_event_parent_support(l.bd_reg_date::date, l.bd_companion_yn);
  v_ref := public.ln_ref_eligible(c.teacher_no, c.id);

  /* 선생님 링크: 입금 확인 후 학부모 연락처 공개 */
  v_contact := case
    when v_role = 'teacher' and c.selected and c.deposit_status = '입금확인' then jsonb_build_object(
      'writer', l.bd_writer,
      'phone', l.bd_cell,
      'kakao', l.bd_kakao_id,
      'addr', nullif(btrim(concat_ws(' ', l.bd_addr_1, l.bd_addr_2)), ''),
      'post', l.bd_post_1
    )
    else null end;

  /* 학부모 링크: 입금 확인 후 확정 선생님 연락처 공개(서로 연락할 수 있게) */
  v_teacher_contact := case
    when v_role = 'parent' and c.selected and c.deposit_status = '입금확인' then jsonb_build_object(
      'name', coalesce(t.m_name, c.apply_name),
      'phone', coalesce(
        nullif(btrim(concat_ws('-', t.m_cell_1, t.m_cell_2, t.m_cell_3)), ''),
        c.apply_phone_display),
      'kakao', t.m_kakao_id,
      'subject_1', coalesce(t.m_subject_1, l.bd_subject_1),
      'kind_1', coalesce(t.m_subject_kind_1, l.bd_subject_kind_1),
      'career', t.m_career,
      'verified', coalesce(t.m_verified, false)
    )
    else null end;

  return jsonb_build_object(
    'role', v_role,
    'stage', coalesce(l.bd_stage, '신규문의'),
    'lesson', jsonb_build_object(
      'no', l.bd_idx,
      'writer', public.ln_mask_name(l.bd_writer),
      'sido', public.ln_sido(l.bd_addr_1),
      'sigungu', public.ln_sigungu(l.bd_addr_1),
      'scholarship', l.bd_scholarship,
      'purpose', l.bd_purpose,
      'subject_1', l.bd_subject_1, 'kind_1', l.bd_subject_kind_1,
      'subject_2', l.bd_subject_2, 'kind_2', l.bd_subject_kind_2,
      'lesson_form', l.bd_lesson_form,
      'lesson_cnt', l.bd_lesson_cnt, 'lesson_min', l.bd_lesson_min,
      'hope_day', l.bd_hope_day, 'hope_place', l.bd_hope_place,
      'start_type', l.bd_start_type, 'start_hour', l.bd_start_hour,
      'end_type', l.bd_end_type, 'end_hour', l.bd_end_hour,
      'study_level', l.bd_study_level, 'contact_time', l.bd_contact_time,
      'content', left(coalesce(l.bd_content, ''), 2000),
      'inst_owned', l.bd_inst_owned, 'start_when', l.bd_start_when,
      'reg_date', l.bd_reg_date::date,
      'companion_yn', coalesce(l.bd_companion_yn, false),
      'parent_support_auto', v_support
    ),
    'teacher', jsonb_build_object(
      'no', c.teacher_no,
      'registered', c.teacher_no is not null,
      'name', coalesce(t.m_name, c.apply_name),
      'masked', public.ln_mask_name(coalesce(t.m_name, c.apply_name)),
      'sex', t.m_sex,
      'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
      'subject_2', t.m_subject_2, 'kind_2', t.m_subject_kind_2,
      'instrument', t.m_instrument_name,
      'career', t.m_career,
      'school', nullif(t.m_school_2, '해당없음'),
      'grad_school', nullif(t.m_school_3, '해당없음'),
      'major', nullif(t.m_major_1, '해당없음'),
      'area', t.m_introduction,
      'days', coalesce(t.m_lesson_days, c.apply_days),
      'verified', coalesce(t.m_verified, false)
    ),
    'candidate', jsonb_build_object(
      'id', c.id,
      'response', c.response,
      'avail_days', c.avail_days,
      'avail_note', c.avail_note,
      'responded_at', c.responded_at,
      'selected', c.selected,
      'deposit_status', c.deposit_status,
      'deposit_requested_at', c.deposit_requested_at,
      'deposit_confirmed_at', c.deposit_confirmed_at,
      'consult_date', c.consult_date,
      'consult_time', c.consult_time,
      'first_lesson_date', c.first_lesson_date,
      'monthly_fee', c.monthly_fee,
      'fee_rate', coalesce(c.fee_rate,
        case when v_ref then greatest(v_base - 10, 0) else v_base end),
      'fee_base_rate', coalesce(c.fee_base_rate, v_base),
      'fee_parent_support', case when coalesce(c.fee_calc_by, '') = 'admin' then coalesce(c.fee_parent_support, 0) else v_support end,
      'fee_parent_pays', c.fee_parent_pays,
      'fee_total', c.fee_total,
      'fee_deposit_deduct', c.fee_deposit_deduct,
      'fee_remaining', c.fee_remaining,
      'fee_ref_event', coalesce(c.fee_ref_event, v_ref),
      'fee_event_kind', coalesce(c.fee_event_kind,
        public.ln_event_kind(l.bd_reg_date::date, l.bd_companion_yn, v_support)),
      'ref_eligible', v_ref,
      'settled_at', c.fee_settled_at,
      'agree_at', c.agree_at,
      'report_at', c.report_at
    ),
    'settings', v_settings,
    'contact', v_contact,
    'teacher_contact', v_teacher_contact
  );
end;
$fn$;

/* ---------- 4) 최종 선택 — bd_etc 동기화 + 이중 확정 방지 ---------- */
create or replace function public.ln_admin_select_teacher(
  p_lesson_no int, p_teacher_no int, p_candidate_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c record;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and (
       (p_candidate_id is not null and id = p_candidate_id)
       or (p_candidate_id is null and teacher_no = p_teacher_no)
     )
   limit 1;
  if not found then
    raise exception '후보로 등록된 선생님이 아닙니다. 먼저 응답 링크를 만들어 주세요.';
  end if;

  if c.deposit_status <> '입금확인' and exists (
    select 1 from public.ln_match_candidates o
     where o.lesson_no = p_lesson_no and o.id <> c.id
       and o.selected and o.deposit_status = '입금확인'
  ) then
    raise exception '이미 예치금 입금이 확인된 선생님이 있습니다. 그 선생님의 [예치금 확인 취소]를 먼저 눌러 주세요.';
  end if;

  update public.ln_match_candidates set selected = false, selected_at = null, updated_at = now()
   where lesson_no = p_lesson_no and id <> c.id and selected;
  update public.ln_match_candidates
     set selected = true, selected_at = coalesce(selected_at, now()), updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = '예치금 대기',
         bd_etc = public.ln_stage_etc('예치금 대기'),
         bd_selected_teacher = c.teacher_no
   where bd_idx = p_lesson_no;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '매칭 확정', '레슨 #' || p_lesson_no);
  else
    insert into public.ln_teacher_logs (teacher_no, action, note)
      select m.m_user_no, '매칭 확정(미등록 직접지원)', '레슨 #' || p_lesson_no
        from public.t_member m
       where m.m_cell_digits = c.apply_phone and m.m_subject_1 is not null
       limit 1;
  end if;

  return jsonb_build_object(
    'ok', true, 'teacher_no', c.teacher_no, 'candidate_id', c.id, 'lesson_no', p_lesson_no,
    'token', c.token, 'deposit_token', c.deposit_token, 'stage', '예치금 대기',
    'deposit_status', c.deposit_status
  );
end;
$fn$;

/* ---------- 5) 예치금 입금 확인·취소·환불·몰수 ---------- */
create or replace function public.ln_admin_deposit(
  p_lesson_no int, p_teacher_no int, p_action text, p_candidate_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c record;
  v_stage text;
  v_dep text;
  v_prev text;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and (
       (p_candidate_id is not null and id = p_candidate_id)
       or (p_candidate_id is null and teacher_no = p_teacher_no)
     )
   limit 1;
  if not found then raise exception '후보 정보를 찾을 수 없습니다.'; end if;

  v_prev := coalesce(c.deposit_status, 'none');
  if btrim(coalesce(p_action, '')) not in ('confirm', 'refund', 'forfeit', 'reset') then
    raise exception '처리 종류를 확인해주세요.';
  end if;

  if p_action = 'confirm' then
    if not c.selected then
      raise exception '최종 선택된 선생님만 입금 확인할 수 있습니다. 먼저 [최종 선택]을 눌러 주세요.';
    end if;
    if v_prev = '입금확인' then
      return jsonb_build_object('ok', true, 'unchanged', true, 'deposit_status', '입금확인',
        'stage', coalesce((select bd_stage from public.t_bbs_type_formail where bd_idx = p_lesson_no), '방문상담 예정'));
    end if;
    v_dep := '입금확인'; v_stage := '방문상담 예정';
  elsif p_action = 'refund' then
    v_dep := '환불'; v_stage := '학부모 선택대기';
  elsif p_action = 'forfeit' then
    v_dep := '몰수'; v_stage := '완료';
  else
    v_dep := 'none'; v_stage := '예치금 대기';
  end if;

  update public.ln_match_candidates
     set deposit_status = v_dep,
         deposit_confirmed_at = case
           when p_action = 'confirm' then coalesce(deposit_confirmed_at, now())
           when p_action in ('reset', 'refund') then null
           else deposit_confirmed_at end,
         fee_settled_at = case when p_action in ('reset', 'refund') then null else fee_settled_at end,
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = v_stage,
         bd_etc = public.ln_stage_etc(v_stage)
   where bd_idx = p_lesson_no;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '예치금 ' || v_dep, '레슨 #' || p_lesson_no || ' · 이전 ' || v_prev);
  end if;

  return jsonb_build_object('ok', true, 'deposit_status', v_dep, 'stage', v_stage,
                            'previous', v_prev,
                            'deposit_confirmed_at', case when v_dep = '입금확인' then now() else null end);
end;
$fn$;

/* ---------- 6) 정산 완료 처리·취소 ---------- */
create or replace function public.ln_admin_settle_done(
  p_lesson_no int, p_candidate_id bigint default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c record;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and ((p_candidate_id is not null and id = p_candidate_id) or (p_candidate_id is null and selected))
   order by selected desc, selected_at desc nulls last
   limit 1;
  if not found then raise exception '확정된 매칭 후보를 찾을 수 없습니다.'; end if;
  if not c.selected then raise exception '최종 선택된 선생님만 정산 완료할 수 있습니다.'; end if;
  if c.deposit_status <> '입금확인' then raise exception '예치금 입금 확인 후에 정산 완료할 수 있습니다.'; end if;
  if c.monthly_fee is null or c.monthly_fee <= 0 or c.fee_remaining is null then
    raise exception '정산 계산기에서 첫 달 레슨비와 수수료를 먼저 계산·저장해 주세요.';
  end if;

  update public.ln_match_candidates
     set fee_settled_at = coalesce(fee_settled_at, now()),
         settle_note = nullif(btrim(coalesce(p_note, '')), ''),
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = '완료', bd_etc = public.ln_stage_etc('완료')
   where bd_idx = p_lesson_no;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note, payload)
      values (c.teacher_no, '정산 완료', '레슨 #' || p_lesson_no,
              jsonb_build_object('lesson_no', p_lesson_no, 'candidate_id', c.id,
                                 'monthly_fee', c.monthly_fee, 'fee_total', c.fee_total,
                                 'fee_remaining', c.fee_remaining));
  end if;

  return jsonb_build_object('ok', true, 'stage', '완료', 'settled_at', now(),
                            'fee_remaining', c.fee_remaining, 'candidate_id', c.id);
end;
$fn$;

create or replace function public.ln_admin_settle_undo(
  p_lesson_no int, p_candidate_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c record;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and ((p_candidate_id is not null and id = p_candidate_id) or (p_candidate_id is null and selected))
   order by selected desc, selected_at desc nulls last
   limit 1;
  if not found then raise exception '확정된 매칭 후보를 찾을 수 없습니다.'; end if;

  update public.ln_match_candidates
     set fee_settled_at = null, updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = '첫수업/정산대기', bd_etc = public.ln_stage_etc('첫수업/정산대기')
   where bd_idx = p_lesson_no;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '정산 완료 취소', '레슨 #' || p_lesson_no);
  end if;

  return jsonb_build_object('ok', true, 'stage', '첫수업/정산대기', 'candidate_id', c.id);
end;
$fn$;

/* ---------- 7) 단계 변경 — 공통 헬퍼 사용 ---------- */
create or replace function public.ln_admin_stage(p_lesson_no int, p_stage text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_stage text := btrim(coalesce(p_stage, ''));
begin
  perform public.ln_assert_admin();
  if v_stage not in ('신규문의','상담완료','선생님 응답대기','학부모 선택대기','예치금 대기','방문상담 예정','첫수업/정산대기','완료') then
    raise exception '진행 단계를 확인해주세요.';
  end if;

  update public.t_bbs_type_formail
     set bd_stage = v_stage, bd_etc = public.ln_stage_etc(v_stage)
   where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;
  return jsonb_build_object('ok', true, 'stage', v_stage, 'etc', public.ln_stage_etc(v_stage));
end;
$fn$;

/* ---------- 8) 선생님 일정·정산 입력 — bd_etc 동기화 + 정산 완료 건 잠금 ---------- */
create or replace function public.ln_match_report(
  p_token text, p_consult_date date, p_first_lesson date,
  p_monthly_fee int, p_agree boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  v_rate int;
  v_base int;
  v_support int;
  v_deduct int;
  v_total int;
  v_pays int;
  v_raw int;
  v_remaining int;
  v_stage text;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_settings jsonb;
  v_ref boolean;
  v_kind text;
begin
  select * into c from public.ln_match_candidates where token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if not c.selected then
    raise exception '매칭이 확정된 뒤에 입력할 수 있습니다.';
  end if;
  if c.deposit_status <> '입금확인' then
    raise exception '학부모 예치금 입금 확인 후 입력할 수 있습니다.';
  end if;
  if c.fee_settled_at is not null then
    raise exception '이미 정산이 완료된 건입니다. 일정·레슨비 변경은 매니저(카카오톡 채널 ‘레슨나라’)에게 알려 주세요.';
  end if;
  if p_agree is not true then
    raise exception '수수료 정산 및 직거래 금지 안내에 동의해 주세요.';
  end if;
  if p_monthly_fee is null or p_monthly_fee < 0 or p_monthly_fee > 2000000 then
    raise exception '월 수업료를 확인해주세요.';
  end if;
  if p_consult_date is not null and p_consult_date < v_today - 30 then
    raise exception '방문상담 날짜를 확인해주세요.';
  end if;
  if p_first_lesson is not null and (p_first_lesson < v_today - 30 or p_first_lesson > v_today + 400) then
    raise exception '첫 수업 시작일을 확인해주세요.';
  end if;
  if length(coalesce(p_note, '')) > 500 then
    raise exception '남길 말은 500자 이내로 적어주세요.';
  end if;

  select * into l from public.t_bbs_type_formail where bd_idx = c.lesson_no;

  select value into v_settings from public.ln_settings where key = 'match';
  v_base := coalesce(nullif(v_settings->>'fee_rate', '')::int, 50);
  v_deduct := coalesce(nullif(v_settings->>'deposit_amount', '')::int, 20000);

  if coalesce(c.fee_calc_by, '') = 'admin' then
    v_rate := coalesce(c.fee_rate, v_base);
    v_support := coalesce(c.fee_parent_support, 0);
  else
    v_ref := public.ln_ref_eligible(c.teacher_no, c.id);
    v_rate := case when v_ref then greatest(v_base - 10, 0) else v_base end;
    v_support := public.ln_event_parent_support(l.bd_reg_date::date, l.bd_companion_yn);
  end if;

  v_total := round(p_monthly_fee * v_rate / 100.0);
  v_pays := greatest(p_monthly_fee - v_support, 0);
  v_raw := v_total - v_deduct - v_support;
  v_remaining := greatest(v_raw, 0);
  v_ref := v_rate < v_base;
  v_kind := public.ln_event_kind(l.bd_reg_date::date, l.bd_companion_yn, v_support);

  v_stage := case
    when p_first_lesson is not null and p_first_lesson <= v_today then '첫수업/정산대기'
    else '방문상담 예정' end;

  update public.ln_match_candidates
     set consult_date = p_consult_date,
         first_lesson_date = p_first_lesson,
         monthly_fee = p_monthly_fee,
         fee_base_rate = v_base,
         fee_rate = v_rate,
         fee_parent_support = v_support,
         fee_parent_pays = v_pays,
         fee_total = v_total,
         fee_deposit_deduct = v_deduct,
         fee_remaining = v_remaining,
         fee_ref_event = v_ref,
         fee_event_kind = v_kind,
         fee_calc_by = coalesce(nullif(c.fee_calc_by, ''), 'teacher'),
         agree_at = now(),
         report_at = now(),
         avail_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), avail_note),
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = v_stage, bd_etc = public.ln_stage_etc(v_stage)
   where bd_idx = c.lesson_no;

  return jsonb_build_object(
    'ok', true, 'stage', v_stage,
    'fee_rate', v_rate, 'fee_base_rate', v_base,
    'fee_parent_support', v_support, 'fee_parent_pays', v_pays,
    'fee_total', v_total,
    'fee_deposit_deduct', v_deduct, 'fee_remaining', v_remaining,
    'fee_remaining_raw', v_raw, 'fee_ref_event', v_ref, 'event_kind', v_kind
  );
end;
$fn$;

/* ---------- 9) 정산 계산 — 정산 완료 건은 잠금 ---------- */
create or replace function public.ln_admin_settle_calc(
  p_lesson_no int, p_candidate_id bigint, p_monthly_fee int default null,
  p_rate int default null, p_parent_support int default null, p_save boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c record;
  l record;
  v jsonb;
  v_base int;
  v_dep int;
  v_fee int;
  v_rate int;
  v_support int;
  v_total int;
  v_pays int;
  v_raw int;
  v_remain int;
  v_ref boolean;
  v_kind text;
  v_saved boolean := coalesce(p_save, true);
begin
  perform public.ln_assert_admin();

  select * into c from public.ln_match_candidates
   where id = p_candidate_id and lesson_no = p_lesson_no;
  if not found then raise exception '매칭 후보를 찾을 수 없습니다.'; end if;
  if not c.selected then raise exception '최종 선택된 선생님만 정산할 수 있습니다.'; end if;
  if c.fee_settled_at is not null then
    raise exception '이미 정산 완료된 건입니다. [정산 완료 취소] 후 다시 계산해 주세요.';
  end if;

  select * into l from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;

  select value into v from public.ln_settings where key = 'match';
  v_base := coalesce(nullif(v->>'fee_rate', '')::int, 50);
  v_dep := coalesce(nullif(v->>'deposit_amount', '')::int, 20000);

  v_fee := coalesce(p_monthly_fee, c.monthly_fee);
  if v_fee is null then raise exception '첫 달 레슨비를 입력해 주세요.'; end if;
  if v_fee < 0 or v_fee > 2000000 then raise exception '첫 달 레슨비를 확인해 주세요.'; end if;

  v_rate := coalesce(p_rate, c.fee_rate,
    case when public.ln_ref_eligible(c.teacher_no, c.id) then greatest(v_base - 10, 0) else v_base end);
  if v_rate < 0 or v_rate > 100 then raise exception '매칭 수수료율을 확인해 주세요.'; end if;

  v_support := coalesce(p_parent_support,
    case when coalesce(c.fee_calc_by, '') = 'admin' then coalesce(c.fee_parent_support, 0)
         else public.ln_event_parent_support(l.bd_reg_date::date, l.bd_companion_yn) end);
  if v_support < 0 or v_support > 100000 then raise exception '학부모 지원금을 확인해 주세요.'; end if;
  if v_support > v_fee then raise exception '학부모 지원금이 첫 달 레슨비보다 클 수 없습니다.'; end if;

  v_total := round(v_fee * v_rate / 100.0);
  v_pays := greatest(v_fee - v_support, 0);
  v_raw := v_total - v_dep - v_support;
  v_remain := greatest(v_raw, 0);
  v_ref := v_rate < v_base;
  v_kind := public.ln_event_kind(l.bd_reg_date::date, l.bd_companion_yn, v_support);

  if v_saved then
    update public.ln_match_candidates
       set monthly_fee = v_fee,
           fee_base_rate = v_base,
           fee_rate = v_rate,
           fee_parent_support = v_support,
           fee_parent_pays = v_pays,
           fee_total = v_total,
           fee_deposit_deduct = v_dep,
           fee_remaining = v_remain,
           fee_ref_event = v_ref,
           fee_event_kind = v_kind,
           fee_calc_by = 'admin',
           updated_at = now()
     where id = c.id;

    if c.teacher_no is not null then
      insert into public.ln_teacher_logs (teacher_no, action, note, payload)
      values (c.teacher_no, '정산 계산 저장',
              '레슨 #' || p_lesson_no || ' · 수수료 ' || v_rate || '%',
              jsonb_build_object('lesson_no', p_lesson_no, 'candidate_id', c.id,
                                 'monthly_fee', v_fee, 'rate', v_rate, 'parent_support', v_support,
                                 'parent_pays', v_pays, 'fee_total', v_total,
                                 'deposit', v_dep, 'remaining', v_remain, 'remaining_raw', v_raw,
                                 'ref_event', v_ref, 'event_kind', v_kind, 'calc_by', 'admin'));
    end if;
  end if;

  return jsonb_build_object(
    'ok', true, 'saved', v_saved,
    'candidate_id', c.id, 'lesson_no', p_lesson_no,
    'monthly_fee', v_fee,
    'base_rate', v_base, 'fee_rate', v_rate,
    'parent_support', v_support, 'parent_pays', v_pays,
    'fee_total', v_total, 'fee_deposit_deduct', v_dep,
    'fee_remaining', v_remain, 'fee_remaining_raw', v_raw,
    'ref_event', v_ref, 'ref_eligible', public.ln_ref_eligible(c.teacher_no, c.id),
    'event_kind', v_kind,
    'reg_date', l.bd_reg_date::date, 'companion_yn', coalesce(l.bd_companion_yn, false),
    'calc_by', case when v_saved then 'admin' else coalesce(c.fee_calc_by, '') end
  );
end;
$fn$;


/* ---------- 11) 입금 확인 요청은 학부모(예치금) 링크에서만 ---------- */
create or replace function public.ln_deposit_request(
  p_token text, p_name text default null, p_memo text default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
begin
  if length(coalesce(p_name, '')) > 30 or length(coalesce(p_memo, '')) > 300 then
    raise exception '입금자명은 30자, 메모는 300자 이내로 적어주세요.';
  end if;
  select * into c from public.ln_match_candidates
   where token = v_token or deposit_token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if c.deposit_token is null or c.deposit_token <> v_token then
    raise exception '학부모 예치금 링크에서만 [입금 확인 요청]을 보낼 수 있습니다. 매니저에게 예치금 링크를 받아 주세요.';
  end if;
  if not c.selected then
    raise exception '아직 선생님 매칭이 확정되지 않았습니다. 매니저 안내를 기다려 주세요.';
  end if;
  if c.deposit_status = '입금확인' then
    raise exception '이미 입금 확인이 완료되었습니다.';
  end if;
  if c.deposit_status in ('환불', '몰수') then
    raise exception '이 건은 예치금 처리가 종료되었습니다. 매니저에게 문의해 주세요.';
  end if;

  update public.ln_match_candidates
     set deposit_status = '요청',
         deposit_depositor = nullif(btrim(coalesce(p_name, '')), ''),
         deposit_memo = nullif(btrim(coalesce(p_memo, '')), ''),
         deposit_requested_at = coalesce(deposit_requested_at, now()),
         updated_at = now()
   where id = c.id;

  return jsonb_build_object('ok', true, 'deposit_status', '요청');
end;
$fn$;

revoke all on function public.ln_deposit_request(text, text, text) from public, anon, authenticated;
grant execute on function public.ln_deposit_request(text, text, text) to anon, authenticated;

/* ---------- 10) 권한 ---------- */
revoke all on function public.ln_stage_etc(text) from public, anon, authenticated;
revoke all on function public.ln_admin_match_state(int) from public, anon, authenticated;
revoke all on function public.ln_admin_select_teacher(int, int, bigint) from public, anon, authenticated;
revoke all on function public.ln_admin_deposit(int, int, text, bigint) from public, anon, authenticated;
revoke all on function public.ln_admin_settle_done(int, bigint, text) from public, anon, authenticated;
revoke all on function public.ln_admin_settle_undo(int, bigint) from public, anon, authenticated;
revoke all on function public.ln_admin_stage(int, text) from public, anon, authenticated;
revoke all on function public.ln_admin_settle_calc(int, bigint, int, int, int, boolean) from public, anon, authenticated;
revoke all on function public.ln_match_get(text) from public, anon, authenticated;
revoke all on function public.ln_match_report(text, date, date, int, boolean, text) from public, anon, authenticated;

grant execute on function public.ln_admin_match_state(int) to authenticated, service_role;
grant execute on function public.ln_admin_select_teacher(int, int, bigint) to authenticated, service_role;
grant execute on function public.ln_admin_deposit(int, int, text, bigint) to authenticated, service_role;
grant execute on function public.ln_admin_settle_done(int, bigint, text) to authenticated, service_role;
grant execute on function public.ln_admin_settle_undo(int, bigint) to authenticated, service_role;
grant execute on function public.ln_admin_stage(int, text) to authenticated, service_role;
grant execute on function public.ln_admin_settle_calc(int, bigint, int, int, int, boolean) to authenticated, service_role;
grant execute on function public.ln_match_get(text) to anon, authenticated;
grant execute on function public.ln_match_report(text, date, date, int, boolean, text) to anon, authenticated;

commit;

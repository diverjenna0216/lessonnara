-- =============================================================
-- 레슨나라 2026-12-05 · 선생님 링크 3단계 흐름 + 관리자 일정 캘린더
--  1) ln_match_candidates: 진행 여부(proceed)·사유(decline_reason) 컬럼
--  2) ln_respond_proceed  : 확정(예치금 입금 확인) 후 "이 레슨 진행할 수 있나요?" 응답
--  3) ln_match_respond    : (기존 응답) 어려움 사유를 decline_reason 에도 저장
--  4) ln_match_report     : 방문상담일·첫 수업일 필수 입력 + 저장 시 진행 가능으로 정리
--  5) ln_admin_schedule_save / ln_admin_schedule_list : 관리자 직접 일정 입력·캘린더 조회
--  6) ln_admin_match_state / ln_match_get : 새 필드 노출
-- 기존 데이터는 바꾸지 않습니다(컬럼 추가·함수 교체만). 알림(메일) 트리거는 INSERT 전용이라
-- 이 마이그레이션으로는 어떤 알림도 나가지 않습니다.
-- =============================================================
begin;

/* ---------- 1) 컬럼 ---------- */
alter table public.ln_match_candidates
  add column if not exists proceed text,
  add column if not exists proceed_at timestamptz,
  add column if not exists decline_reason text;

comment on column public.ln_match_candidates.proceed is '예치금 입금 확인 후 선생님이 고른 진행 여부(가능/어려움)';
comment on column public.ln_match_candidates.proceed_at is '진행 여부를 마지막으로 고른 시각';
comment on column public.ln_match_candidates.decline_reason is '진행이 어려운 사유(선생님 입력, 관리자 확인용)';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ln_match_candidates_proceed_chk') then
    alter table public.ln_match_candidates
      add constraint ln_match_candidates_proceed_chk
      check (proceed is null or proceed in ('가능', '어려움'));
  end if;
end $$;

create index if not exists ln_match_candidates_consult_idx
  on public.ln_match_candidates (consult_date) where consult_date is not null;
create index if not exists ln_match_candidates_first_lesson_idx
  on public.ln_match_candidates (first_lesson_date) where first_lesson_date is not null;

/* ---------- 2) 확정 후 1단계: 진행 가능/어려움 ---------- */
create or replace function public.ln_respond_proceed(
  p_token text, p_proceed text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_p text := btrim(coalesce(p_proceed, ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  c record;
begin
  if v_p not in ('가능', '어려움') then
    raise exception '진행 가능 여부를 선택해 주세요.';
  end if;
  if length(coalesce(v_reason, '')) > 500 then
    raise exception '사유는 500자 이내로 적어주세요.';
  end if;
  select * into c from public.ln_match_candidates where token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if c.fee_settled_at is not null then
    raise exception '이미 정산이 완료된 건입니다. 매니저(카카오톡 채널 ‘레슨나라’)에게 알려 주세요.';
  end if;
  if v_p = '어려움' and v_reason is null then
    raise exception '진행이 어려운 사유를 간단히 적어 주세요.';
  end if;

  update public.ln_match_candidates
     set proceed = v_p,
         proceed_at = now(),
         decline_reason = case when v_p = '어려움' then v_reason else null end,
         responded_at = coalesce(responded_at, now()),
         updated_at = now()
   where id = c.id;

  if v_p = '가능' then
    update public.t_bbs_type_formail
       set bd_stage = '방문상담 예정', bd_etc = public.ln_stage_etc('방문상담 예정')
     where bd_idx = c.lesson_no
       and bd_stage in ('예치금 대기', '방문상담 예정');
  elsif c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '진행 어려움(방문상담 단계)',
              '레슨 #' || c.lesson_no || ' · ' || coalesce(v_reason, '사유 미기재'));
  end if;

  return jsonb_build_object(
    'ok', true, 'proceed', v_p, 'decline_reason', v_reason,
    'proceed_at', now(), 'selected', c.selected, 'deposit_status', c.deposit_status);
end;
$fn$;

revoke all on function public.ln_respond_proceed(text, text, text) from public, anon, authenticated;
grant execute on function public.ln_respond_proceed(text, text, text) to anon, authenticated;

/* ---------- 3) 기존 응답 RPC: 어려움 사유 저장 ---------- */
create or replace function public.ln_match_respond(
  p_token text, p_response text, p_days text default null,
  p_note text default null, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_resp text := btrim(coalesce(p_response, ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  c record;
begin
  if v_resp not in ('가능', '어려움', '휴식') then
    raise exception '응답 내용을 확인해주세요.';
  end if;
  if length(coalesce(p_days, '')) > 200 or length(coalesce(p_note, '')) > 500
     or length(coalesce(v_reason, '')) > 500 then
    raise exception '가능 시간은 200자, 남길 말·사유는 500자 이내로 적어주세요.';
  end if;

  select * into c from public.ln_match_candidates where token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if c.selected then
    raise exception '이미 매칭이 확정된 건입니다. 일정 변경은 매니저에게 알려주세요.';
  end if;

  update public.ln_match_candidates
     set response = v_resp,
         avail_days = nullif(btrim(coalesce(p_days, '')), ''),
         avail_note = nullif(btrim(coalesce(p_note, '')), ''),
         decline_reason = case when v_resp = '어려움' then coalesce(v_reason, nullif(btrim(coalesce(p_note, '')), '')) else null end,
         responded_at = now(),
         sent_at = coalesce(sent_at, now()),
         updated_at = now()
   where id = c.id;

  if v_resp = '가능' then
    update public.t_bbs_type_formail
       set bd_stage = '학부모 선택대기'
     where bd_idx = c.lesson_no
       and bd_stage in ('신규문의', '상담완료', '선생님 응답대기');
  elsif v_resp = '휴식' and c.teacher_no is not null then
    update public.t_member
       set m_status = '휴식', m_lesson_yn = 0
     where m_user_no = c.teacher_no;
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '휴식 전환(응답 링크)', p_note);
  end if;

  return jsonb_build_object('ok', true, 'response', v_resp, 'decline_reason', v_reason);
end;
$fn$;

revoke all on function public.ln_match_respond(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ln_match_respond(text, text, text, text, text) to anon, authenticated;

/* 옛 4인자 시그니처는 남아 있으면 PostgREST 기본값 충돌이 나므로 정리 */
drop function if exists public.ln_match_respond(text, text, text, text);

/* ---------- 4) 일정·정산 입력: 방문상담일·첫 수업일 필수 ---------- */
create or replace function public.ln_match_report(
  p_token text, p_consult_date date, p_first_lesson date,
  p_monthly_fee int, p_agree boolean, p_note text default null,
  p_consult_time text default null) returns jsonb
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
  if p_consult_date is null then
    raise exception '방문상담 날짜를 선택해 주세요.';
  end if;
  if p_first_lesson is null then
    raise exception '첫 수업 시작일을 선택해 주세요.';
  end if;
  if p_monthly_fee is null or p_monthly_fee < 0 or p_monthly_fee > 2000000 then
    raise exception '월 수업료를 확인해주세요.';
  end if;
  if p_consult_date < v_today - 30 then
    raise exception '방문상담 날짜를 확인해주세요.';
  end if;
  if p_first_lesson < v_today - 30 or p_first_lesson > v_today + 400 then
    raise exception '첫 수업 시작일을 확인해주세요.';
  end if;
  if length(coalesce(p_note, '')) > 500 then
    raise exception '남길 말은 500자 이내로 적어주세요.';
  end if;
  if length(btrim(coalesce(p_consult_time, ''))) > 20 then
    raise exception '방문상담 시간은 20자 이내로 적어주세요.';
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
    when p_first_lesson <= v_today then '첫수업/정산대기'
    else '방문상담 예정' end;

  update public.ln_match_candidates
     set consult_date = p_consult_date,
         consult_time = nullif(btrim(coalesce(p_consult_time, '')), ''),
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
         proceed = coalesce(c.proceed, '가능'),
         proceed_at = coalesce(c.proceed_at, now()),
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

revoke all on function public.ln_match_report(text, date, date, int, boolean, text, text) from public, anon, authenticated;
grant execute on function public.ln_match_report(text, date, date, int, boolean, text, text) to anon, authenticated;
drop function if exists public.ln_match_report(text, date, date, int, boolean, text);

/* ---------- 5) 관리자: 일정 직접 입력·수정 ---------- */
create or replace function public.ln_admin_schedule_save(
  p_lesson_no int, p_candidate_id bigint, p_consult_date date, p_first_lesson date,
  p_consult_time text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c record;
  v_stage text;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_time text := nullif(btrim(coalesce(p_consult_time, '')), '');
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where id = p_candidate_id and lesson_no = p_lesson_no;
  if not found then raise exception '매칭 후보를 찾을 수 없습니다.'; end if;
  if p_consult_date is null or p_first_lesson is null then
    raise exception '방문상담 날짜와 첫 수업 시작일을 모두 입력해 주세요.';
  end if;
  if p_consult_date < v_today - 365 or p_consult_date > v_today + 400 then
    raise exception '방문상담 날짜를 확인해 주세요.';
  end if;
  if p_first_lesson < v_today - 365 or p_first_lesson > v_today + 400 then
    raise exception '첫 수업 시작일을 확인해 주세요.';
  end if;
  if length(coalesce(v_time, '')) > 20 then
    raise exception '상담 시간은 20자 이내로 적어 주세요.';
  end if;

  update public.ln_match_candidates
     set consult_date = p_consult_date,
         consult_time = v_time,
         first_lesson_date = p_first_lesson,
         updated_at = now()
   where id = c.id;

  if c.deposit_status = '입금확인' and c.fee_settled_at is null then
    v_stage := case when p_first_lesson <= v_today then '첫수업/정산대기' else '방문상담 예정' end;
    update public.t_bbs_type_formail
       set bd_stage = v_stage, bd_etc = public.ln_stage_etc(v_stage)
     where bd_idx = p_lesson_no
       and bd_stage in ('예치금 대기', '방문상담 예정', '첫수업/정산대기');
  else
    v_stage := coalesce((select bd_stage from public.t_bbs_type_formail where bd_idx = p_lesson_no), '');
  end if;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note, payload)
      values (c.teacher_no, '일정 입력(관리자)', '레슨 #' || p_lesson_no,
              jsonb_build_object('consult_date', p_consult_date, 'consult_time', v_time,
                                 'first_lesson_date', p_first_lesson,
                                 'note', nullif(btrim(coalesce(p_note, '')), '')));
  end if;

  return jsonb_build_object('ok', true, 'candidate_id', c.id, 'stage', v_stage,
    'consult_date', p_consult_date, 'consult_time', v_time, 'first_lesson_date', p_first_lesson);
end;
$fn$;

revoke all on function public.ln_admin_schedule_save(int, bigint, date, date, text, text) from public, anon, authenticated;
grant execute on function public.ln_admin_schedule_save(int, bigint, date, date, text, text) to authenticated, service_role;

/* ---------- 6) 관리자: 캘린더용 일정 목록 ---------- */
create or replace function public.ln_admin_schedule_list(p_from date default null, p_to date default null)
returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_from date := coalesce(p_from, (date_trunc('month', (now() at time zone 'Asia/Seoul')::date))::date);
  v_to date := coalesce(p_to, (date_trunc('month', (now() at time zone 'Asia/Seoul')::date) + interval '1 month - 1 day')::date);
begin
  perform public.ln_assert_admin();
  if v_to < v_from then
    raise exception '조회 기간을 확인해 주세요.';
  end if;
  if v_to - v_from > 400 then
    raise exception '한 번에 1년까지만 조회할 수 있습니다.';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'candidate_id', c.id, 'lesson_no', c.lesson_no,
        'student', l.bd_writer,
        'student_masked', public.ln_mask_name(l.bd_writer),
        'teacher_no', c.teacher_no,
        'teacher', coalesce(m.m_name, c.apply_name),
        'teacher_masked', public.ln_mask_name(coalesce(m.m_name, c.apply_name)),
        'consult_date', c.consult_date, 'consult_time', c.consult_time,
        'first_lesson_date', c.first_lesson_date,
        'subject_1', l.bd_subject_1, 'kind_1', l.bd_subject_kind_1,
        'subject_2', l.bd_subject_2, 'kind_2', l.bd_subject_kind_2,
        'sido', public.ln_sido(l.bd_addr_1), 'sigungu', public.ln_sigungu(l.bd_addr_1),
        'stage', l.bd_stage,
        'deposit_status', c.deposit_status,
        'response', c.response, 'proceed', c.proceed,
        'decline_reason', c.decline_reason,
        'monthly_fee', c.monthly_fee,
        'report_at', c.report_at, 'settled_at', c.fee_settled_at
      )
      order by coalesce(c.consult_date, c.first_lesson_date), c.id
    )
    from public.ln_match_candidates c
    join public.t_bbs_type_formail l on l.bd_idx = c.lesson_no
    left join public.t_member m on m.m_user_no = c.teacher_no
    where c.selected
      and ( (c.consult_date between v_from and v_to)
         or (c.first_lesson_date between v_from and v_to) )
  ), '[]'::jsonb);
end;
$fn$;

revoke all on function public.ln_admin_schedule_list(date, date) from public, anon, authenticated;
grant execute on function public.ln_admin_schedule_list(date, date) to authenticated, service_role;

/* ---------- 7) 관리자 매칭 상태: 새 필드 ---------- */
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
          'career', m.m_career, 'school', nullif(m.m_school_2, '해당없음'),
          'grad_school', nullif(m.m_school_3, '해당없음'),
          'major', coalesce(nullif(btrim(m.m_major_2), ''), nullif(btrim(m.m_major_1), '해당없음')),
          'grad_major', nullif(btrim(m.m_major_3), ''),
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
          'proceed', c.proceed, 'proceed_at', c.proceed_at, 'decline_reason', c.decline_reason,
          'consult_date', c.consult_date, 'consult_time', c.consult_time,
          'first_lesson_date', c.first_lesson_date,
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

revoke all on function public.ln_admin_match_state(int) from public, anon, authenticated;
grant execute on function public.ln_admin_match_state(int) to authenticated, service_role;

/* ---------- 8) 토큰 링크 조회: 진행 여부·사유 노출 ---------- */
create or replace function public.ln_match_get(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  t public.t_member%rowtype;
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

  /* 선생님 링크: 입금 확인 + 1단계 '진행 가능' 을 고른 뒤에만 학부모 연락처 공개 */
  v_contact := case
    when v_role = 'teacher' and c.selected and c.deposit_status = '입금확인'
         and c.proceed = '가능' then jsonb_build_object(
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
      'school', null::text,
      'grad_school', null::text,
      'major', coalesce(nullif(btrim(t.m_major_2), ''), nullif(btrim(t.m_major_1), '해당없음')),
      'grad_major', nullif(btrim(t.m_major_3), ''),
      'area', t.m_introduction,
      'days', coalesce(t.m_lesson_days, c.apply_days),
      'verified', coalesce(t.m_verified, false),
      'verify_status', t.m_verify_status,
      'verify_token', case
        when v_role = 'teacher' and c.teacher_no is not null and not coalesce(t.m_verified, false)
        then public.ln_verify_token(c.teacher_no) else null end
    ),
    'candidate', jsonb_build_object(
      'id', c.id,
      'response', c.response,
      'proceed', c.proceed,
      'proceed_at', c.proceed_at,
      'decline_reason', c.decline_reason,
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

revoke all on function public.ln_match_get(text) from public, anon, authenticated;
grant execute on function public.ln_match_get(text) to anon, authenticated;

/* ---------- 9) PostgREST 스키마 캐시 갱신 ---------- */
notify pgrst, 'reload schema';

commit;

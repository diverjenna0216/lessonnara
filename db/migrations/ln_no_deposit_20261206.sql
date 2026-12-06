-- =============================================================================
-- 레슨나라 · 2026-12-06
-- 방문상담 예치금(2만 원 선입금·환불) 폐지 → ‘성사 후 정산’ 전환
--
--  제이(@jei338) 님 피클 요청:
--   · 학부모가 선생님을 최종 선택(또는 관리자가 후보 확정)하면 예치금 확인 없이
--     바로 [매칭 확정 · 연락처 연결] → ‘방문상담 예정’ + 학부모·선생님 양쪽 연락처 공개
--   · 정산 계산기에서 예치금(2만 원) 차감 항목 제거 (12월 지원금·추천 40%는 유지)
--   · 공지·안내·발송 템플릿에서 예치금·계좌 안내 제거
--
--  호환성:
--   · ln_match_candidates.deposit_status 컬럼과 CHECK 제약은 그대로 둔다.
--     기존 데이터(#1605 윤제이 등) 호환을 위해 ‘입금확인’ 값을
--     ‘매칭 확정(연락처 공개)’ 표시로 계속 사용한다. (새로 선택하면 자동으로 이 값이 된다)
--   · t_bbs_type_formail.bd_stage CHECK 제약의 ‘예치금 대기’ 값도 기존 행 호환을 위해 남긴다.
--     (새 화면은 이 단계를 만들지 않고, 남아 있으면 ‘방문상담 예정’으로 표기)
--   · 데이터 변경(INSERT/UPDATE) 없음 — 함수 교체만 한다.
--
--  되돌리기: ln_no_deposit_20261206_rollback.sql
-- =============================================================================

-- 1) 매칭 확정 = 연락처 연결 -------------------------------------------------
--    기존: 최종 선택 → ‘예치금 대기’ / 신규: 선택 즉시 ‘방문상담 예정’ + deposit_status='입금확인'
create or replace function public.ln_admin_select_teacher(
  p_lesson_no integer, p_teacher_no integer, p_candidate_id bigint default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c record;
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
  if not found then
    raise exception '후보로 등록된 선생님이 아닙니다. 먼저 응답 링크를 만들어 주세요.';
  end if;

  v_prev := coalesce(c.deposit_status, 'none');

  -- 다른 후보의 선택만 해제한다. (이미 확정된 다른 후보의 deposit_status 는 건드리지 않음)
  update public.ln_match_candidates
     set selected = false, selected_at = null, updated_at = now()
   where lesson_no = p_lesson_no and id <> c.id and selected;

  update public.ln_match_candidates
     set selected = true,
         selected_at = coalesce(selected_at, now()),
         deposit_status = '입금확인',
         deposit_confirmed_at = coalesce(deposit_confirmed_at, now()),
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = '방문상담 예정',
         bd_etc = public.ln_stage_etc('방문상담 예정'),
         bd_selected_teacher = c.teacher_no
   where bd_idx = p_lesson_no;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '매칭 확정(연락처 연결)', '레슨 #' || p_lesson_no || ' · 이전 예치금상태 ' || v_prev);
  else
    insert into public.ln_teacher_logs (teacher_no, action, note)
      select m.m_user_no, '매칭 확정(미등록 직접지원)', '레슨 #' || p_lesson_no
        from public.t_member m
       where m.m_cell_digits = c.apply_phone and m.m_subject_1 is not null
       limit 1;
  end if;

  return jsonb_build_object(
    'ok', true, 'teacher_no', c.teacher_no, 'candidate_id', c.id, 'lesson_no', p_lesson_no,
    'token', c.token, 'stage', '방문상담 예정', 'matched', true, 'contact_open', true,
    'deposit_status', '입금확인', 'previous_deposit_status', v_prev
  );
end;
$function$;

comment on function public.ln_admin_select_teacher(integer, integer, bigint) is
  '매칭 확정 = 연락처 연결 (2026-12-06 방문상담 예치금 폐지: 선택 즉시 방문상담 예정)';

-- 2) 예치금 처리 RPC — 폐지 호환 shim ---------------------------------------
--    예전 화면(캐시)의 [입금 확인]만 매칭 확정으로 처리하고,
--    환불·몰수·확인 취소는 예치금 폐지 안내와 함께 막는다.
create or replace function public.ln_admin_deposit(
  p_lesson_no integer, p_teacher_no integer, p_action text, p_candidate_id bigint default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c record;
  v_prev text;
  v_stage text;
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

  if btrim(coalesce(p_action, '')) <> 'confirm' then
    raise exception '방문상담 예치금 제도는 2026-12-06 폐지되었습니다. [매칭 확정 · 연락처 연결]을 사용해 주세요.';
  end if;
  if not c.selected then
    raise exception '최종 선택된 선생님만 매칭 확정할 수 있습니다. 먼저 [매칭 확정 · 연락처 연결]을 눌러 주세요.';
  end if;

  v_prev := coalesce(c.deposit_status, 'none');
  v_stage := '방문상담 예정';

  update public.ln_match_candidates
     set deposit_status = '입금확인',
         deposit_confirmed_at = coalesce(deposit_confirmed_at, now()),
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = v_stage, bd_etc = public.ln_stage_etc(v_stage)
   where bd_idx = p_lesson_no;

  return jsonb_build_object('ok', true, 'unchanged', v_prev = '입금확인',
                            'deposit_status', '입금확인', 'stage', v_stage, 'previous', v_prev);
end;
$function$;

comment on function public.ln_admin_deposit(integer, integer, text, bigint) is
  '2026-12-06 예치금 폐지 호환용 — confirm 만 매칭 확정으로 처리, 그 외는 오류';

-- 3) 정산 계산기 — 예치금 차감 제거 -----------------------------------------
create or replace function public.ln_admin_settle_calc(
  p_lesson_no integer, p_candidate_id bigint, p_monthly_fee integer default null,
  p_rate integer default null, p_parent_support integer default null, p_save boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c record;
  l record;
  v jsonb;
  v_base int;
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
  if not c.selected then raise exception '매칭이 확정된 선생님만 정산할 수 있습니다.'; end if;
  if c.fee_settled_at is not null then
    raise exception '이미 정산 완료된 건입니다. [정산 완료 취소] 후 다시 계산해 주세요.';
  end if;

  select * into l from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;

  select value into v from public.ln_settings where key = 'match';
  v_base := coalesce(nullif(v->>'fee_rate', '')::int, 50);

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

  /* 2026-12-06: 방문상담 예치금 차감 없음 — 성사 후 정산 */
  v_total := round(v_fee * v_rate / 100.0);
  v_pays := greatest(v_fee - v_support, 0);
  v_raw := v_total - v_support;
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
           fee_deposit_deduct = 0,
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
                                 'deposit', 0, 'remaining', v_remain, 'remaining_raw', v_raw,
                                 'ref_event', v_ref, 'event_kind', v_kind, 'calc_by', 'admin'));
    end if;
  end if;

  return jsonb_build_object(
    'ok', true, 'saved', v_saved,
    'candidate_id', c.id, 'lesson_no', p_lesson_no,
    'monthly_fee', v_fee,
    'base_rate', v_base, 'fee_rate', v_rate,
    'parent_support', v_support, 'parent_pays', v_pays,
    'fee_total', v_total, 'fee_deposit_deduct', 0,
    'fee_remaining', v_remain, 'fee_remaining_raw', v_raw,
    'ref_event', v_ref, 'ref_eligible', public.ln_ref_eligible(c.teacher_no, c.id),
    'event_kind', v_kind,
    'reg_date', l.bd_reg_date::date, 'companion_yn', coalesce(l.bd_companion_yn, false),
    'calc_by', case when v_saved then 'admin' else coalesce(c.fee_calc_by, '') end
  );
end;
$function$;

comment on function public.ln_admin_settle_calc(integer, bigint, integer, integer, integer, boolean) is
  '정산 계산 — 2026-12-06 예치금 차감 제거(성사 후 정산)';

-- 4) 정산 완료 — 예치금 입금 확인 조건 제거 ----------------------------------
create or replace function public.ln_admin_settle_done(
  p_lesson_no integer, p_candidate_id bigint default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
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
  if not c.selected then raise exception '매칭이 확정된 선생님만 정산 완료할 수 있습니다.'; end if;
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
$function$;

-- 5) 토큰 링크 조회 — 매칭 확정(selected)만으로 양쪽 연락처 공개 -----------------
create or replace function public.ln_match_get(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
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

  /* 선생님 링크: 매칭 확정 + 1단계 '진행 가능' 을 고른 뒤에만 학부모 연락처 공개 */
  v_contact := case
    when v_role = 'teacher' and c.selected and c.proceed = '가능' then jsonb_build_object(
      'writer', l.bd_writer,
      'phone', l.bd_cell,
      'kakao', l.bd_kakao_id,
      'addr', nullif(btrim(concat_ws(' ', l.bd_addr_1, l.bd_addr_2)), ''),
      'post', l.bd_post_1
    )
    else null end;

  /* 학부모 링크: 매칭 확정 즉시 확정 선생님 연락처 공개(서로 연락할 수 있게) */
  v_teacher_contact := case
    when v_role = 'parent' and c.selected then jsonb_build_object(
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
    'matched', c.selected,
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
      'fee_deposit_deduct', 0,
      'fee_remaining', c.fee_remaining,
      'fee_ref_event', coalesce(c.fee_ref_event, v_ref),
      'fee_event_kind', coalesce(c.fee_event_kind,
        public.ln_event_kind(l.bd_reg_date::date, l.bd_companion_yn, v_support)),
      'ref_eligible', v_ref,
      'settled_at', c.fee_settled_at,
      'agree_at', c.agree_at,
      'report_at', c.report_at
    ),
    /* 예치금 폐지: 학부모·선생님 링크 응답에 예치금·계좌 정보는 내려보내지 않는다. */
    'settings', (coalesce(v_settings, '{}'::jsonb)
                 - 'deposit_amount' - 'deposit_policy'
                 - 'bank_name' - 'bank_account' - 'bank_holder'),
    'contact', v_contact,
    'teacher_contact', v_teacher_contact
  );
end;
$function$;

-- 6) 선생님 일정·정산 입력 — 예치금 조건·차감 제거 ---------------------------
create or replace function public.ln_match_report(
  p_token text, p_consult_date date, p_first_lesson date, p_monthly_fee integer,
  p_agree boolean, p_note text default null, p_consult_time text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  v_rate int;
  v_base int;
  v_support int;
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
  v_raw := v_total - v_support;      /* 2026-12-06: 예치금 차감 없음 */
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
         fee_deposit_deduct = 0,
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
    'fee_deposit_deduct', 0, 'fee_remaining', v_remaining,
    'fee_remaining_raw', v_raw, 'fee_ref_event', v_ref, 'event_kind', v_kind
  );
end;
$function$;

-- 7) 학부모 [입금 확인 요청] — 폐지 (예전 링크에서 눌러도 안내만) -----------------
create or replace function public.ln_deposit_request(
  p_token text, p_name text default null, p_memo text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
begin
  if not exists (select 1 from public.ln_match_candidates
                  where token = v_token or deposit_token = v_token) then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  raise exception '방문상담 예치금 제도는 2026-12-06 폐지되었습니다. 학부모님이 레슨나라에 먼저 내는 비용은 없으며, 매니저가 매칭 확정과 함께 선생님 연락처를 안내드립니다.';
end;
$function$;

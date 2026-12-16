-- =============================================================================
-- 레슨나라 · 2026-12-16 (v=20261216a)
-- 제이(@jei338) 님 피클 요청: 선생님 방문날짜 링크에서 레슨비 계산·정산 화면을 분리한다.
--
--   1) ln_match_report : 선생님 링크(#/respond · #/match-report) 저장은 방문상담 날짜·시간,
--      첫 수업 시작일, 메모만 저장한다. 레슨비·수수료·정산·매출 필드(monthly_fee, fee_*,
--      agree_at)는 건드리지 않는다. 예전 페이지가 p_monthly_fee·p_agree 를 보내도 무시한다.
--      → 레슨비 계산·저장은 #/admin 정산 계산기(ln_admin_settle_calc, 관리자 전용)에서만 한다.
--   2) ln_match_get : 선생님·학부모 토큰 링크 응답에서 레슨비·수수료·정산·매출 필드
--      (candidate.monthly_fee/fee_*/ref_eligible/settled_at/agree_at, lesson.parent_support_auto,
--       settings.fee_rate)를 내보내지 않는다. 관리자 화면은 ln_admin_match_state 를 쓴다.
--
--   데이터 변경 없음(함수 교체만). 되돌리기: ln_match_schedule_only_20261216_rollback.sql
-- =============================================================================
begin;

drop function if exists public.ln_match_report(text, date, date, integer, boolean, text, text);

-- 6) 선생님 일정 저장 — 2026-12-16 제이(@jei338) 요청
--    선생님 링크(#/respond · #/match-report)는 방문상담 날짜·시간과 첫 수업 시작일만 저장한다.
--    레슨비(monthly_fee)·수수료·정산·매출 필드와 agree_at 은 건드리지 않는다(관리자 정산 계산기 전용).
--    * 예전에 열려 있던 페이지가 p_monthly_fee·p_agree 를 함께 보내도 받아만 두고 무시한다(호환).
create or replace function public.ln_match_report(
  p_token text, p_consult_date date, p_first_lesson date,
  p_monthly_fee integer default null, p_agree boolean default null,
  p_note text default null, p_consult_time text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  v_stage text;
  v_prev_stage text;
  v_time text := nullif(btrim(coalesce(p_consult_time, '')), '');
  v_today date := (now() at time zone 'Asia/Seoul')::date;
begin
  select * into c from public.ln_match_candidates where token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if not c.selected then
    raise exception '매칭이 확정된 뒤에 입력할 수 있습니다.';
  end if;
  if c.fee_settled_at is not null then
    raise exception '이미 정산이 완료된 건입니다. 일정 변경은 매니저(카카오톡 채널 ‘레슨나라’)에게 알려 주세요.';
  end if;
  if p_consult_date is null then
    raise exception '방문상담 날짜를 선택해 주세요.';
  end if;
  if p_first_lesson is null then
    raise exception '첫 수업 시작일을 선택해 주세요.';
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
  if length(coalesce(v_time, '')) > 20 then
    raise exception '방문상담 시간은 20자 이내로 적어주세요.';
  end if;

  /* 일정만 저장한다 — monthly_fee / fee_* / agree_at / fee_calc_by 는 그대로 둔다. */
  update public.ln_match_candidates
     set consult_date = p_consult_date,
         consult_time = v_time,
         first_lesson_date = p_first_lesson,
         proceed = coalesce(c.proceed, '가능'),
         proceed_at = coalesce(c.proceed_at, now()),
         report_at = now(),
         avail_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), avail_note),
         updated_at = now()
   where id = c.id;

  select bd_stage into v_prev_stage from public.t_bbs_type_formail where bd_idx = c.lesson_no;
  v_stage := coalesce(v_prev_stage, '방문상담 예정');
  if v_prev_stage in ('예치금 대기', '방문상담 예정', '첫수업/정산대기') then
    v_stage := case when p_first_lesson <= v_today then '첫수업/정산대기' else '방문상담 예정' end;
    update public.t_bbs_type_formail
       set bd_stage = v_stage, bd_etc = public.ln_stage_etc(v_stage)
     where bd_idx = c.lesson_no;
  end if;

  return jsonb_build_object(
    'ok', true,
    'stage', v_stage,
    'consult_date', p_consult_date,
    'consult_time', v_time,
    'first_lesson_date', p_first_lesson,
    'report_at', now()
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ln_match_get(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      'companion_yn', coalesce(l.bd_companion_yn, false)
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
      /* 2026-12-16: 레슨비·수수료·정산·매출 필드는 선생님·학부모 링크 응답으로 내보내지 않는다(관리자 전용). */
      'report_at', c.report_at
    ),
    /* 예치금 폐지: 학부모·선생님 링크 응답에 예치금·계좌 정보는 내려보내지 않는다. */
    'settings', (coalesce(v_settings, '{}'::jsonb)
                 - 'deposit_amount' - 'deposit_policy'
                 - 'bank_name' - 'bank_account' - 'bank_holder' - 'fee_rate'),
    'contact', v_contact,
    'teacher_contact', v_teacher_contact
  );
end;
$function$;


revoke all on function public.ln_match_report(text, date, date, integer, boolean, text, text) from public, anon, authenticated;
grant execute on function public.ln_match_report(text, date, date, integer, boolean, text, text) to anon, authenticated;

revoke all on function public.ln_match_get(text) from public, anon, authenticated;
grant execute on function public.ln_match_get(text) to anon, authenticated;

comment on function public.ln_match_report(text, date, date, integer, boolean, text, text) is
  '2026-12-16 선생님 일정 전용 저장 — 방문상담·첫 수업 일정만 저장(레슨비·정산 필드 미변경)';
comment on function public.ln_match_get(text) is
  '2026-12-16 토큰 링크 조회 — 레슨비·수수료·정산·매출 필드는 응답에서 제외';

commit;

-- =============================================================
-- 되돌리기: 2026-12-05 선생님 링크 3단계·관리자 캘린더 마이그레이션 취소
--   (컬럼·인덱스는 남겨 둡니다. 값이 있어도 기존 함수는 무시합니다.)
-- =============================================================
begin;

drop function if exists public.ln_match_respond(text, text, text, text, text);
drop function if exists public.ln_match_report(text, date, date, int, boolean, text, text);

CREATE OR REPLACE FUNCTION public.ln_match_respond(p_token text, p_response text, p_days text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_resp text := btrim(coalesce(p_response, ''));
  c record;
begin
  if v_resp not in ('가능', '어려움', '휴식') then
    raise exception '응답 내용을 확인해주세요.';
  end if;
  if length(coalesce(p_days, '')) > 200 or length(coalesce(p_note, '')) > 500 then
    raise exception '가능 시간은 200자, 남길 말은 500자 이내로 적어주세요.';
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

  return jsonb_build_object('ok', true, 'response', v_resp);
end;
$function$

CREATE OR REPLACE FUNCTION public.ln_match_report(p_token text, p_consult_date date, p_first_lesson date, p_monthly_fee integer, p_agree boolean, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$

CREATE OR REPLACE FUNCTION public.ln_admin_match_state(p_lesson_no integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$

CREATE OR REPLACE FUNCTION public.ln_match_get(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      /* 공개·학부모 링크에는 학교명을 싣지 않는다 — 전공만 노출 */
      'school', null::text,
      'grad_school', null::text,
      'major', coalesce(nullif(btrim(t.m_major_2), ''), nullif(btrim(t.m_major_1), '해당없음')),
      'grad_major', nullif(btrim(t.m_major_3), ''),
      'area', t.m_introduction,
      'days', coalesce(t.m_lesson_days, c.apply_days),
      'verified', coalesce(t.m_verified, false),
      'verify_status', t.m_verify_status,
      /* 선생님 링크에서만, 미인증일 때만 인증 전용 토큰(프로필 열람 불가) */
      'verify_token', case
        when v_role = 'teacher' and c.teacher_no is not null and not coalesce(t.m_verified, false)
        then public.ln_verify_token(c.teacher_no) else null end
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
$function$

drop function if exists public.ln_respond_proceed(text, text, text);
drop function if exists public.ln_admin_schedule_save(int, bigint, date, date, text, text);
drop function if exists public.ln_admin_schedule_list(date, date);
notify pgrst, 'reload schema';
commit;

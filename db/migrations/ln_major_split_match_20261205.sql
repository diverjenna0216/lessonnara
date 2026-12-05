/* ============================================================
   레슨나라 — 매칭 RPC 전공 표기 보정 (2026-12-05)
   선생님 전공('major')을 대학교 전공(m_major_2, 없으면 m_major_1) 기준으로 바꾸고
   대학원 전공('grad_major')을 함께 넘긴다. (표시 전용 필드, 판정 로직 변경 없음)
   ============================================================ */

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
      'school', nullif(t.m_school_2, '해당없음'),
      'grad_school', nullif(t.m_school_3, '해당없음'),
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
$function$;

CREATE OR REPLACE FUNCTION public.ln_admin_recommend(p_lesson_no integer, p_include_inactive boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_lesson record;
  v_sido text;
  v_gu text;
  v_out jsonb;
begin
  perform public.ln_assert_admin();
  select * into v_lesson from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then
    raise exception '레슨 신청을 찾을 수 없습니다.';
  end if;
  v_sido := public.ln_sido(v_lesson.bd_addr_1);
  v_gu := public.ln_sigungu(v_lesson.bd_addr_1);

  with cand as (
    select
      m.m_user_no as teacher_no,
      m.m_name,
      public.ln_mask_name(m.m_name) as masked,
      m.m_sex,
      m.m_subject_1, m.m_subject_kind_1, m.m_subject_2, m.m_subject_kind_2,
      m.m_instrument_name, m.m_career, m.m_school_2 as school, m.m_school_3 as grad_school,
      coalesce(nullif(btrim(m.m_major_2), ''), m.m_major_1) as major, nullif(btrim(m.m_major_3), '') as grad_major,
      m.m_teacher_type, m.m_introduction as area, m.m_lesson_days as days,
      m.m_status, coalesce(m.m_verified, false) as verified, m.m_visit_date::date as reg_date,
      (coalesce(m.m_lesson_yn, 0) <> 1) as is_inactive,
      c.id as candidate_id, c.token, c.deposit_token, c.response as cand_response,
      c.selected, c.deposit_status, c.responded_at,
      (
        (case when m.m_subject_1 = v_lesson.bd_subject_1 and m.m_subject_kind_1 = v_lesson.bd_subject_kind_1 then 40
              when v_lesson.bd_subject_2 is not null and m.m_subject_1 = v_lesson.bd_subject_2
                   and m.m_subject_kind_1 = v_lesson.bd_subject_kind_2 then 34
              when m.m_subject_1 = v_lesson.bd_subject_1 then 22
              when m.m_subject_2 = v_lesson.bd_subject_1 then 14
              else 0 end)
        + (case when coalesce(v_gu, '') <> '' and coalesce(m.m_introduction, '') ilike '%' || v_gu || '%' then 30
                when coalesce(v_sido, '') <> '' and (m.m_sido_1 = v_sido
                     or coalesce(m.m_introduction, '') ilike '%' || v_sido || '%') then 14
                else 0 end)
        + (case when coalesce(m.m_lesson_days, '') <> '' and coalesce(v_lesson.bd_hope_day, '') <> ''
                 and exists (
                   select 1 from regexp_split_to_table(m.m_lesson_days, '\s*,\s*') d
                    where btrim(d) in (select btrim(x) from regexp_split_to_table(v_lesson.bd_hope_day, '\s*,\s*') x)
                 ) then 16 else 0 end)
        + (case when coalesce(m.m_verified, false) then 8 else 0 end)
        + (case when m.m_status = '활성' then 6 else 0 end)
        + least(coalesce(m.m_career, 0), 8)
        + (case when c.response = '가능' then 10 when c.response in ('어려움', '휴식') then -60 else 0 end)
        - (case when coalesce(m.m_lesson_yn, 0) = 1 then 0 else 30 end)
      ) as score
    from public.t_member m
    left join public.ln_match_candidates c
      on c.lesson_no = p_lesson_no and c.teacher_no = m.m_user_no
    where (
        (m.m_lesson_yn = 1 and m.m_status in ('활성', '미확인'))
        or (coalesce(p_include_inactive, false)
            and coalesce(m.m_lesson_yn, 0) <> 1
            and m.m_status = '비활성')
      )
      and m.m_subject_1 is not null
      and coalesce(m.m_school_1, '') <> '탈퇴'
  ),
  ranked as (
    select cand.*,
           row_number() over (partition by is_inactive order by score desc, reg_date desc nulls last) as rn
      from cand
  )
  select jsonb_build_object(
    'lesson', jsonb_build_object(
      'no', v_lesson.bd_idx,
      'writer', v_lesson.bd_writer,
      'sido', v_sido, 'sigungu', v_gu,
      'subject_1', v_lesson.bd_subject_1, 'kind_1', v_lesson.bd_subject_kind_1,
      'subject_2', v_lesson.bd_subject_2, 'kind_2', v_lesson.bd_subject_kind_2,
      'hope_day', v_lesson.bd_hope_day,
      'stage', v_lesson.bd_stage,
      'selected_teacher', v_lesson.bd_selected_teacher
    ),
    'include_inactive', coalesce(p_include_inactive, false),
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'teacher_no', t.teacher_no, 'name', t.m_name, 'masked', t.masked, 'sex', t.m_sex,
        'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
        'instrument', t.m_instrument_name, 'career', t.m_career,
        'school', nullif(t.school, '해당없음'), 'grad_school', nullif(t.grad_school, '해당없음'),
        'major', nullif(t.major, '해당없음'), 'teacher_type', t.m_teacher_type,
        'area', t.area, 'days', t.days, 'status', t.m_status, 'verified', t.verified,
        'inactive', t.is_inactive,
        'reg_date', t.reg_date,
        'candidate_id', t.candidate_id, 'token', t.token, 'deposit_token', t.deposit_token,
        'response', t.cand_response, 'selected', t.selected, 'deposit_status', t.deposit_status,
        'responded_at', t.responded_at,
        'score', t.score
      ) order by t.score desc, t.reg_date desc nulls last)
      from ranked t
     where (t.is_inactive and t.rn <= 15) or (not t.is_inactive and t.rn <= 40)
    ), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$function$;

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
$function$;

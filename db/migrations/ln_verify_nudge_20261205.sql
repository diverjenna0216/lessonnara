-- =========================================================
-- 레슨나라 — 전공 인증 30초 넛지 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) 인증 전용 토큰(kind='verify') — 프로필 열람·수정은 불가, 인증 신청만 가능
-- 2) ln_verify_token(): 선생님별 인증 전용 토큰 발급(없으면 생성)
-- 3) ln_profile_get(): kind='profile' 토큰만 허용
-- 4) ln_profile_update(): kind='verify' 토큰은 action 'verify' 만 허용
-- 5) ln_match_get(): 응답 링크(선생님 역할)에 verify_status·verify_token 추가(미인증일 때만)
-- 6) ln_lesson_apply(): 웹 지원 결과에 verified·verify_token 추가(개인정보 미반환 유지)
-- =========================================================
begin;

/* ---------- 1) 인증 전용 토큰 유일성 ---------- */
create unique index if not exists ln_teacher_tokens_verify_uidx
  on public.ln_teacher_tokens (teacher_no) where kind = 'verify' and revoked = false;

/* ---------- 2) 인증 전용 토큰 발급 ---------- */
create or replace function public.ln_verify_token(p_teacher_no int) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_token text;
begin
  if p_teacher_no is null then return null; end if;
  if not exists (select 1 from public.t_member where m_user_no = p_teacher_no) then
    return null;
  end if;

  select token into v_token from public.ln_teacher_tokens
   where teacher_no = p_teacher_no and kind = 'verify' and not revoked
   limit 1;
  if v_token is not null then return v_token; end if;

  insert into public.ln_teacher_tokens (teacher_no, kind)
    values (p_teacher_no, 'verify')
  on conflict do nothing
  returning token into v_token;

  if v_token is null then
    select token into v_token from public.ln_teacher_tokens
     where teacher_no = p_teacher_no and kind = 'verify' and not revoked
     limit 1;
  end if;
  return v_token;
end;
$fn$;

revoke all on function public.ln_verify_token(int) from public, anon, authenticated;

/* ---------- 3) 프로필 조회: 인증 전용 토큰 차단 ---------- */
create or replace function public.ln_profile_get(p_token text) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  tk record;
  t record;
begin
  if v_token = '' or length(v_token) > 64 then
    raise exception '링크 주소가 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  select * into tk from public.ln_teacher_tokens
   where token = v_token and not revoked limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if tk.kind <> 'profile' then
    raise exception '인증 신청 전용 링크입니다. 프로필 확인·수정은 매니저에게 받은 내 프로필 링크에서 해주세요.';
  end if;
  select * into t from public.t_member where m_user_no = tk.teacher_no;
  if not found then
    raise exception '선생님 정보를 찾을 수 없습니다.';
  end if;

  update public.ln_teacher_tokens set last_used_at = now() where token = v_token;

  return jsonb_build_object(
    'teacher_no', t.m_user_no,
    'name', t.m_name,
    'masked', public.ln_mask_name(t.m_name),
    'sex', t.m_sex,
    'phone', nullif(btrim(concat_ws('-', t.m_cell_1, t.m_cell_2, t.m_cell_3)), ''),
    'kakao', t.m_kakao_id,
    'email', t.m_email,
    'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
    'subject_2', t.m_subject_2, 'kind_2', t.m_subject_kind_2,
    'instrument', t.m_instrument_name,
    'career', t.m_career,
    'teacher_type', t.m_teacher_type,
    'grade', t.m_school_grade,
    'grade_year', t.m_grade_base_year,
    'has_photo', t.m_photo_path is not null,
    'has_verify_photo', t.m_verify_photo_path is not null,
    'school', t.m_school_2,
    'grad_school', t.m_school_3,
    'major', t.m_major_1,
    'edu_etc', t.m_edu_etc,
    'area_text', t.m_introduction,
    'days', t.m_lesson_days,
    'intro', t.m_etc,
    'status', t.m_status,
    'verified', coalesce(t.m_verified, false),
    'verify_status', t.m_verify_status,
    'verify_method', t.m_verify_method,
    'verify_note', t.m_verify_note,
    'verify_at', t.m_verify_at,
    'profile_updated_at', t.m_profile_updated_at,
    'last_used_at', tk.last_used_at,
    'stage_hint', '로그인 없이 이 링크에서 바로 수정할 수 있습니다.'
  );
end;
$fn$;

/* ---------- 4) 프로필 변경: 인증 전용 토큰은 verify 만 ---------- */
create or replace function public.ln_profile_update(
  p_token text, p_action text, p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_action text := btrim(coalesce(p_action, ''));
  tk record;
  t record;
  v_areas jsonb;
  v_area_text text;
  v_days text;
  v_intro text;
  v_subject int;
  v_kind int;
  v_career int;
  v_instrument text;
  v_method text;
  v_note text;
  v_kind_max int;
  v_sido text;
  v_gu text;
  v_type int;
  v_grade int;
  v_photo text;
  v_verify_photo text;
  v_eff_type int;
begin
  select * into tk from public.ln_teacher_tokens where token = v_token and not revoked limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if tk.kind <> 'profile' and v_action <> 'verify' then
    raise exception '인증 신청 전용 링크입니다. 프로필 변경은 매니저에게 받은 내 프로필 링크에서 해주세요.';
  end if;
  select * into t from public.t_member where m_user_no = tk.teacher_no;
  if not found then
    raise exception '선생님 정보를 찾을 수 없습니다.';
  end if;
  p_payload := coalesce(p_payload, '{}'::jsonb);

  if v_action = 'rest' then
    update public.t_member set m_status = '휴식', m_lesson_yn = 0, m_profile_updated_at = now()
     where m_user_no = t.m_user_no;
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (t.m_user_no, '휴식 전환', left(coalesce(p_payload->>'note', ''), 500));
    update public.ln_teacher_tokens set last_used_at = now(), last_action = 'rest' where token = v_token;

  elsif v_action = 'leave' then
    update public.t_member set m_status = '탈퇴요청', m_lesson_yn = 0, m_profile_updated_at = now()
     where m_user_no = t.m_user_no;
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (t.m_user_no, '탈퇴 요청', left(coalesce(p_payload->>'note', ''), 500));
    update public.ln_teacher_tokens set last_used_at = now(), last_action = 'leave' where token = v_token;

  elsif v_action = 'activate' then
    v_areas := p_payload->'areas';
    if v_areas is not null and (jsonb_typeof(v_areas) <> 'array' or jsonb_array_length(v_areas) > 40) then
      raise exception '레슨 가능 지역을 확인해주세요.';
    end if;
    if v_areas is not null and jsonb_array_length(v_areas) >= 1 then
      if exists (
        select 1 from jsonb_array_elements(v_areas) e
         where btrim(coalesce(e->>'sido', '')) not in
               ('서울','경기','인천','부산','대구','대전','광주','울산','세종','강원','충북','충남','전북','전남','경북','경남','제주')
            or length(btrim(coalesce(e->>'gu', ''))) > 20
      ) then
        raise exception '레슨 가능 지역을 확인해주세요.';
      end if;
      select string_agg(btrim(e->>'sido') ||
             case when btrim(coalesce(e->>'gu','')) = '' then '' else ' ' || btrim(e->>'gu') end, ', ' order by ord),
             (min(btrim(e->>'sido')) filter (where ord = 1)),
             (min(nullif(btrim(coalesce(e->>'gu','')), '')) filter (where ord = 1))
        into v_area_text, v_sido, v_gu
        from jsonb_array_elements(v_areas) with ordinality as t2(e, ord);
    end if;

    v_days := nullif(btrim(coalesce(p_payload->>'days', '')), '');
    if v_days is not null then
      if exists (
        select 1 from regexp_split_to_table(v_days, '\s*,\s*') tok
         where btrim(tok) not in ('월','화','수','목','금','토','일')
      ) then
        raise exception '레슨 가능 요일을 확인해주세요.';
      end if;
      if length(v_days) > 60 then
        raise exception '레슨 가능 요일을 확인해주세요.';
      end if;
    end if;

    v_intro := nullif(btrim(coalesce(p_payload->>'intro', '')), '');
    if v_intro is not null and length(v_intro) > 2000 then
      raise exception '자기소개는 2000자 이내로 적어주세요.';
    end if;

    v_subject := nullif(p_payload->>'subject', '')::int;
    v_kind := nullif(p_payload->>'kind', '')::int;
    v_career := nullif(p_payload->>'career', '')::int;
    v_instrument := nullif(btrim(coalesce(p_payload->>'instrument', '')), '');
    if v_subject is not null then
      if v_subject not between 1 and 5 then raise exception '과목을 확인해주세요.'; end if;
      v_kind_max := case v_subject when 1 then 6 when 2 then 24 when 3 then 14 when 4 then 15 else 4 end;
      if v_kind is null or v_kind < 1 or v_kind > v_kind_max then raise exception '세부 악기를 확인해주세요.'; end if;
    end if;
    if v_career is not null and v_career not between 1 and 8 then
      raise exception '레슨 경력을 확인해주세요.';
    end if;
    if v_instrument is not null and length(v_instrument) > 40 then
      raise exception '악기 이름을 확인해주세요.';
    end if;

    /* 학력 구분·학년 */
    v_type := nullif(p_payload->>'teacher_type', '')::int;
    v_grade := nullif(p_payload->>'grade', '')::int;
    if v_type is not null and v_type not between 1 and 6 then
      raise exception '학력 구분을 확인해주세요.';
    end if;
    if v_grade is not null and v_grade not between 1 and 4 then
      raise exception '학년을 확인해주세요.';
    end if;
    v_eff_type := coalesce(v_type, t.m_teacher_type);
    if v_eff_type in (1, 6) and v_grade is null and coalesce(t.m_school_grade, 0) = 0 then
      raise exception '학년을 선택해주세요.';
    end if;

    /* 프로필 사진 경로 (업로드된 비공개 파일) */
    v_photo := nullif(btrim(coalesce(p_payload->>'photo_path', '')), '');
    if v_photo is not null and v_photo !~ '^uploads/[0-9a-zA-Z_-]{16,64}\.(jpg|jpeg|png|webp)$' then
      raise exception '프로필 사진 경로를 확인해주세요.';
    end if;

    update public.t_member
       set m_status = '활성',
           m_lesson_yn = 1,
           m_profile_updated_at = now(),
           m_introduction = coalesce(v_area_text, m_introduction),
           m_sido_1 = coalesce(v_sido, m_sido_1),
           m_sigungu_1 = coalesce(v_gu, m_sigungu_1),
           m_lesson_days = coalesce(v_days, m_lesson_days),
           m_etc = coalesce(v_intro, m_etc),
           m_subject_1 = coalesce(v_subject, m_subject_1),
           m_subject_kind_1 = coalesce(v_kind, m_subject_kind_1),
           m_instrument_name = coalesce(v_instrument, m_instrument_name),
           m_career = coalesce(v_career, m_career),
           m_teacher_type = coalesce(v_type, m_teacher_type),
           m_school_grade = case when v_eff_type in (1, 6) then coalesce(v_grade, m_school_grade) else null end,
           m_grade_base_year = case
             when v_eff_type in (1, 6) then
               case when v_grade is not null then extract(year from (now() at time zone 'Asia/Seoul'))::int
                    else m_grade_base_year end
             else null end,
           m_photo_path = coalesce(v_photo, m_photo_path)
     where m_user_no = t.m_user_no;
    insert into public.ln_teacher_logs (teacher_no, action, payload)
      values (t.m_user_no, '활동 계속(프로필 현행화)', p_payload);
    update public.ln_teacher_tokens set last_used_at = now(), last_action = 'activate' where token = v_token;

  elsif v_action = 'verify' then
    v_method := nullif(btrim(coalesce(p_payload->>'method', '')), '');
    v_note := left(coalesce(p_payload->>'note', ''), 500);
    if v_method is not null and v_method not in ('docs','mail','link','kakao') then
      raise exception '인증 방법을 확인해주세요.';
    end if;
    if coalesce(v_method, '') = '' and coalesce(v_note, '') = '' then
      raise exception '인증 방법이나 제출 내용을 남겨주세요.';
    end if;
    /* 인증 서류 사진(비공개 버킷 verify/ 경로) — 관리자만 서명 URL로 열람 */
    v_verify_photo := nullif(btrim(coalesce(p_payload->>'photo_path', '')), '');
    if v_verify_photo is not null
       and v_verify_photo !~ '^verify/[0-9a-zA-Z_-]{16,64}\.(jpg|jpeg|png|webp)$' then
      raise exception '인증 서류 사진 경로를 확인해주세요.';
    end if;
    update public.t_member
       set m_verify_status = 'requested',
           m_verify_method = v_method,
           m_verify_note = nullif(btrim(v_note), ''),
           m_verify_photo_path = coalesce(v_verify_photo, m_verify_photo_path),
           m_verify_at = now()
     where m_user_no = t.m_user_no;
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (t.m_user_no, '인증 신청', coalesce(v_method, '') || ' ' || coalesce(v_note, ''));
    update public.ln_teacher_tokens set last_used_at = now(), last_action = 'verify' where token = v_token;

  else
    raise exception '요청을 확인해주세요.';
  end if;

  if tk.kind <> 'profile' then
    return jsonb_build_object('ok', true, 'verify_status', 'requested', 'verified', false);
  end if;
  return public.ln_profile_get(v_token);
end;
$fn$;

revoke all on function public.ln_profile_get(text) from public, anon, authenticated;
revoke all on function public.ln_profile_update(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ln_profile_get(text) to anon, authenticated;
grant execute on function public.ln_profile_update(text, text, jsonb) to anon, authenticated;

/* ---------- 5) 응답 링크에 인증 상태·인증 전용 토큰 ---------- */
create or replace function public.ln_match_get(p_token text) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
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
$fn$;

revoke all on function public.ln_match_get(text) from public, anon, authenticated;
grant execute on function public.ln_match_get(text) to anon, authenticated;

/* ---------- 6) 웹 지원 결과: 인증 상태 + 인증 전용 토큰 ---------- */
create or replace function public.ln_lesson_apply(p_lesson_no int, p_name text, p_phone text, p_days text, p_note text) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_display text := btrim(coalesce(p_phone, ''));
  v_days text := nullif(btrim(coalesce(p_days, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_hidden boolean;
  v_teacher int;
  v_verified boolean;
  v_verify_token text;
  v_exists boolean := false;
  v_count int;
begin
  if p_lesson_no is null then
    raise exception '레슨 번호를 확인해주세요.';
  end if;

  select coalesce(bd_hidden, false) into v_hidden
    from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found or v_hidden then
    raise exception '레슨을 찾을 수 없습니다. 이미 마감되었거나 삭제된 레슨일 수 있습니다.';
  end if;

  if length(v_name) < 1 or length(v_name) > 20 then
    raise exception '이름을 확인해주세요. (20자 이내)';
  end if;
  if v_digits !~ '^01[016789][0-9]{7,8}$' then
    raise exception '휴대폰 번호를 확인해주세요. (예: 010-0000-0000)';
  end if;
  if length(coalesce(v_days, '')) > 80 then
    raise exception '가능 요일·시간은 80자 이내로 적어주세요.';
  end if;
  if length(coalesce(v_note, '')) > 200 then
    raise exception '한 줄 어필은 200자 이내로 적어주세요.';
  end if;
  if v_display = '' then
    v_display := v_digits;
  end if;

  -- 한 레슨에 웹 지원 200건까지만 (단순 도배 완화)
  if (select count(*) from public.ln_match_candidates
       where lesson_no = p_lesson_no and apply_source = 'web') >= 200 then
    raise exception '이 레슨은 지원 접수가 마감되었습니다.';
  end if;

  -- 이름 + 휴대폰(하이픈 제거) 자동 매칭 — 번호가 같으면 연결, 이름까지 같으면 우선
  select m.m_user_no into v_teacher
    from public.t_member m
   where m.m_cell_digits = v_digits
     and m.m_subject_1 is not null
     and coalesce(m.m_school_1, '') <> '탈퇴'
   order by (case when btrim(coalesce(m.m_name, '')) = v_name then 0 else 1 end), m.m_user_no
   limit 1;

  /* 인증 상태·인증 전용 토큰 — 회원 이름·연락처 등 개인정보는 반환하지 않는다 */
  if v_teacher is not null then
    select coalesce(m_verified, false) into v_verified from public.t_member where m_user_no = v_teacher;
    if not coalesce(v_verified, false) then
      v_verify_token := public.ln_verify_token(v_teacher);
    end if;
  end if;

  -- 중복 지원 차단 (같은 번호 또는 같은 선생님)
  select exists (
    select 1 from public.ln_match_candidates c
     where c.lesson_no = p_lesson_no
       and (c.apply_phone = v_digits or (v_teacher is not null and c.teacher_no = v_teacher))
  ) into v_exists;

  if v_exists then
    select (select count(*) from public.t_bbs_comment where bd_idx = p_lesson_no and bm_bbs_code = 8)
         + (select count(*) from public.ln_match_candidates where lesson_no = p_lesson_no and apply_source = 'web')
      into v_count;
    return jsonb_build_object('ok', true, 'duplicate', true, 'count', v_count,
      'verified', v_verified, 'verify_token', v_verify_token);
  end if;

  if v_teacher is not null then
    insert into public.ln_match_candidates
      (lesson_no, teacher_no, apply_source, apply_name, apply_phone, apply_phone_display,
       apply_days, apply_note, response, avail_days, avail_note, responded_at, sent_at, created_by)
    values
      (p_lesson_no, v_teacher, 'web', v_name, v_digits, v_display,
       v_days, v_note, '가능', v_days, v_note, now(), now(), 'web')
    on conflict (lesson_no, teacher_no) do update
      set apply_source = 'web',
          apply_name = excluded.apply_name,
          apply_phone = excluded.apply_phone,
          apply_phone_display = excluded.apply_phone_display,
          apply_days = excluded.apply_days,
          apply_note = excluded.apply_note,
          response = '가능',
          avail_days = coalesce(excluded.apply_days, public.ln_match_candidates.avail_days),
          avail_note = coalesce(excluded.apply_note, public.ln_match_candidates.avail_note),
          responded_at = coalesce(public.ln_match_candidates.responded_at, now()),
          sent_at = coalesce(public.ln_match_candidates.sent_at, now()),
          updated_at = now();
  else
    insert into public.ln_match_candidates
      (lesson_no, teacher_no, apply_source, apply_name, apply_phone, apply_phone_display,
       apply_days, apply_note, response, avail_days, avail_note, responded_at, sent_at, created_by)
    values
      (p_lesson_no, null, 'web', v_name, v_digits, v_display,
       v_days, v_note, '가능', v_days, v_note, now(), now(), 'web');
  end if;

  -- 첫 웹 지원이면 파이프라인을 '선생님 응답대기'로 (이미 진행된 레슨은 건드리지 않음)
  update public.t_bbs_type_formail
     set bd_stage = '선생님 응답대기'
   where bd_idx = p_lesson_no and bd_stage in ('신규문의', '상담완료');

  select (select count(*) from public.t_bbs_comment where bd_idx = p_lesson_no and bm_bbs_code = 8)
       + (select count(*) from public.ln_match_candidates where lesson_no = p_lesson_no and apply_source = 'web')
    into v_count;

  return jsonb_build_object('ok', true, 'duplicate', false, 'count', v_count,
    'verified', v_verified, 'verify_token', v_verify_token);
end;
$fn$;

revoke all on function public.ln_lesson_apply(int, text, text, text, text) from public;
grant execute on function public.ln_lesson_apply(int, text, text, text, text) to anon, authenticated;

select 'verify-nudge ok' as step;
commit;

-- =========================================================
-- 레슨나라 — 레슨 가능한 추가 악기 5종 (2026-12-10)
-- 요청: 제이(@jei338) 님 — 피아노·클래식악기·국악·실용음악·음악이론 과목과 별도로
--       '레슨 가능한 추가 악기(선택 · 중복 선택)' 5종을 등록·공개목록·현행화·관리자에 연동.
--       대상: 오카리나 · 칼림바 · 리코더 · 단소 · 우쿨렐레
--
-- 1) t_member.m_extra_instruments text[] not null default '{}'
--    · 기존 회원 데이터는 건드리지 않는다(빈 배열 기본값만 채워진다).
--    · 정해진 5종만, 중복 없이, 정해진 순서(오카리나·칼림바·리코더·단소·우쿨렐레)로 저장한다.
-- 2) public_teachers_view 에 extra_instruments(text[]) + extra_instruments_text(text) 추가
--    · 공개 목록 검색·필터는 extra_instruments_text 를 ilike 로 매칭한다(기존 검색식 재사용).
-- 3) ln_register_teacher(…, p_extra_instruments text[] default null) — 기존 호출 호환
-- 4) ln_profile_get 반환에 extra_instruments 추가, ln_profile_update 'activate' 저장
-- 5) ln_admin_update_teacher payload 'extra_instruments' 저장
--
-- 적용: python3 _test/apply-extra-20261210.py
-- =========================================================
begin;

-- 1) 컬럼 ---------------------------------------------------------------
alter table public.t_member
  add column if not exists m_extra_instruments text[] not null default '{}'::text[];

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_member_extra_instruments_chk') then
    alter table public.t_member add constraint t_member_extra_instruments_chk
      check (m_extra_instruments <@ array['오카리나','칼림바','리코더','단소','우쿨렐레']::text[]);
  end if;
end $$;

comment on column public.t_member.m_extra_instruments is
  '레슨 가능한 추가 악기(선택·중복 선택) — 오카리나·칼림바·리코더·단소·우쿨렐레만, 공개 뷰 extra_instruments 로 노출';

-- 2) 값 정규화 도우미 ---------------------------------------------------
create or replace function public.ln_extra_instruments_clean(p_values text[])
 returns text[]
 language plpgsql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_allowed constant text[] := array['오카리나','칼림바','리코더','단소','우쿨렐레'];
  v_raw text[];
  v_pick text[] := '{}'::text[];
  v text;
begin
  if p_values is null then
    return '{}'::text[];
  end if;
  if array_length(p_values, 1) is null then
    return '{}'::text[];
  end if;
  if array_length(p_values, 1) > 5 then
    raise exception '추가 악기는 최대 5개까지 선택할 수 있습니다.';
  end if;
  foreach v in array p_values loop
    v := btrim(coalesce(v, ''));
    if v = '' then
      continue;
    end if;
    if not (v = any (v_allowed)) then
      raise exception '추가 악기를 확인해주세요. (선택 가능: %)', array_to_string(v_allowed, ' · ');
    end if;
    if not (v = any (v_pick)) then
      v_pick := v_pick || v;
    end if;
  end loop;
  /* 화면·DB 표기를 항상 같은 순서로 유지한다 */
  select coalesce(array_agg(a order by ord), '{}'::text[])
    into v_raw
    from unnest(v_allowed) with ordinality as t(a, ord)
   where a = any (v_pick);
  return coalesce(v_raw, '{}'::text[]);
end;
$function$;

revoke all on function public.ln_extra_instruments_clean(text[]) from public;
grant execute on function public.ln_extra_instruments_clean(text[]) to anon, authenticated, service_role;

-- 3) 공개 선생님 뷰 -----------------------------------------------------
create or replace view public.public_teachers_view as
 SELECT teacher_no,
    name_masked,
    sex,
    sido,
    sigungu,
    lesson_area,
    subject_code_1,
    subject_code_2,
    subject_kind_code_1,
    subject_kind_code_2,
    reg_date,
    instrument_name,
    is_verified,
    NULL::text AS school,
    school_major,
    NULL::text AS grad_school,
    grad_major,
    extra_instruments,
    extra_instruments_text
   FROM ( SELECT t.m_user_no AS teacher_no,
            ("left"(t.m_name, 1) || 'OO'::text) AS name_masked,
            t.m_sex AS sex,
            btrim(t.m_sido_1) AS sido,
            t.m_sigungu_1 AS sigungu,
            t.m_introduction AS lesson_area,
            t.m_subject_1 AS subject_code_1,
            t.m_subject_2 AS subject_code_2,
            t.m_subject_kind_1 AS subject_kind_code_1,
            t.m_subject_kind_2 AS subject_kind_code_2,
            (t.m_visit_date)::date AS reg_date,
            t.m_instrument_name AS instrument_name,
            COALESCE(t.m_verified, false) AS is_verified,
            COALESCE(ln_edu_clean(t.m_major_2), ln_edu_clean(t.m_major_1)) AS school_major,
            ln_edu_clean(t.m_major_3) AS grad_major,
            COALESCE(t.m_extra_instruments, '{}'::text[]) AS extra_instruments,
            array_to_string(COALESCE(t.m_extra_instruments, '{}'::text[]), ', ') AS extra_instruments_text
           FROM t_member t
          WHERE ((t.m_lesson_yn = 1) AND (COALESCE(t.ml_code, 30) <> 14))) s;

grant select on public.public_teachers_view to anon, authenticated;

-- 4) 선생님 등록 RPC (시그니처가 늘어나 drop 후 재생성) -----------------
drop function if exists public.ln_register_teacher;

CREATE OR REPLACE FUNCTION public.ln_register_teacher(p_name text, p_sex integer, p_phone text, p_kakao text, p_subject integer, p_kind integer, p_instrument_name text, p_career integer, p_areas jsonb, p_intro text, p_teacher_type integer DEFAULT NULL::integer, p_school text DEFAULT NULL::text, p_major text DEFAULT NULL::text, p_graduation text DEFAULT NULL::text, p_grad_school text DEFAULT NULL::text, p_edu_etc text DEFAULT NULL::text, p_grade integer DEFAULT NULL::integer, p_photo_path text DEFAULT NULL::text, p_referrer_name text DEFAULT NULL::text, p_referrer_major text DEFAULT NULL::text, p_referrer_phone text DEFAULT NULL::text, p_major_2 text DEFAULT NULL::text, p_birth_year text DEFAULT NULL::text, p_birth_month text DEFAULT NULL::text, p_birth_day text DEFAULT NULL::text, p_extra_instruments text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_no int;
  v_name text := btrim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_kst timestamp := (now() at time zone 'Asia/Seoul');
  v_area_text text;
  v_sido text;
  v_gu text;
  v_kind_max int;
  v_token text;
  v1 text; v2 text; v3 text;
  v_major text := nullif(nullif(btrim(coalesce(p_major, '')), ''), '해당없음');
  v_major_2 text := nullif(nullif(btrim(coalesce(p_major_2, '')), ''), '해당없음');
  v_grade int := p_grade;
  v_year int;
  v_photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
  v_ref_name text := nullif(btrim(coalesce(p_referrer_name, '')), '');
  v_ref_major text := nullif(btrim(coalesce(p_referrer_major, '')), '');
  v_ref_digits text := regexp_replace(coalesce(p_referrer_phone, ''), '[^0-9]', '', 'g');
  v_ref_phone text := null;
  v_birth_year text := nullif(btrim(coalesce(p_birth_year, '')), '');
  v_birth_month text := nullif(regexp_replace(coalesce(p_birth_month, ''), '[^0-9]', '', 'g'), '');
  v_birth_day text := nullif(regexp_replace(coalesce(p_birth_day, ''), '[^0-9]', '', 'g'), '');
  v_extra text[];
begin
  if length(v_name) < 1 or length(v_name) > 20 then
    raise exception '활동명을 확인해주세요.';
  end if;
  if p_sex not in (1, 2) then
    raise exception '성별을 선택해주세요.';
  end if;
  if v_digits !~ '^0[0-9]{8,10}$' then
    raise exception '휴대폰 번호를 확인해주세요. (예: 010-0000-0000)';
  end if;
  if coalesce(btrim(p_kakao), '') = '' or length(btrim(p_kakao)) > 50 or btrim(p_kakao) ~ '\s' then
    raise exception '카카오톡 아이디를 정확히 입력해주세요. (공백 없이 2자 이상)';
  end if;
  if p_subject not between 1 and 5 then
    raise exception '레슨 과목을 확인해주세요.';
  end if;
  v_kind_max := case p_subject when 1 then 6 when 2 then 24 when 3 then 14 when 4 then 15 else 4 end;
  if p_kind is null or p_kind < 1 or p_kind > v_kind_max then
    raise exception '세부 악기를 확인해주세요.';
  end if;
  if p_career is not null and p_career not between 1 and 8 then
    raise exception '레슨 경력을 확인해주세요.';
  end if;
  if p_teacher_type is not null and p_teacher_type not between 1 and 6 then
    raise exception '학력 구분을 확인해주세요.';
  end if;
  -- 학년은 대학교 재학(1)·휴학(6)일 때만 의미가 있다.
  if p_teacher_type in (1, 6) then
    if v_grade is null then
      raise exception '학년을 선택해주세요.';
    end if;
    if v_grade not between 1 and 4 then
      raise exception '학년을 확인해주세요.';
    end if;
    v_year := extract(year from v_kst)::int;
  else
    v_grade := null;
    v_year := null;
  end if;
  if v_photo is not null and v_photo !~ '^uploads/[0-9a-zA-Z_-]{16,64}\.(jpg|jpeg|png|webp)$' then
    raise exception '프로필 사진 경로를 확인해주세요.';
  end if;
  if length(coalesce(btrim(p_school), '')) > 60 then raise exception '대학교는 60자 이내로 적어주세요.'; end if;
  if length(coalesce(btrim(p_grad_school), '')) > 60 then raise exception '대학원은 60자 이내로 적어주세요.'; end if;
  if length(coalesce(btrim(p_major), '')) > 60 then raise exception '대학교 전공은 60자 이내로 적어주세요.'; end if;
  if length(coalesce(btrim(p_major_2), '')) > 60 then raise exception '대학원 전공은 60자 이내로 적어주세요.'; end if;
  if length(coalesce(btrim(p_edu_etc), '')) > 40 then raise exception '학력 구분은 40자 이내로 적어주세요.'; end if;
  if length(coalesce(btrim(p_graduation), '')) > 20 then raise exception '졸업 연도를 확인해주세요.'; end if;
  if p_areas is null or jsonb_typeof(p_areas) <> 'array' or jsonb_array_length(p_areas) < 1
     or jsonb_array_length(p_areas) > 40 then
    raise exception '방문 레슨 가능 지역을 하나 이상 선택해주세요.';
  end if;
  if length(coalesce(p_intro, '')) < 1 or length(p_intro) > 2000 then
    raise exception '자기소개를 확인해주세요. (2000자 이내)';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_areas) e
     where btrim(coalesce(e->>'sido', '')) not in
           ('서울','경기','인천','부산','대구','대전','광주','울산','세종','강원','충북','충남','전북','전남','경북','경남','제주')
        or length(btrim(coalesce(e->>'gu', ''))) > 20
  ) then
    raise exception '방문 레슨 가능 지역을 확인해주세요.';
  end if;

  /* 추천인 (선택) — 성함을 적었다면 전공 악기·연락처는 형식만 확인해 저장 */
  if v_ref_name is null and (v_ref_major is not null or v_ref_digits <> '') then
    raise exception '추천인 성함을 함께 입력해주세요.';
  end if;
  if v_ref_name is not null and length(v_ref_name) > 20 then
    raise exception '추천인 성함은 20자 이내로 적어주세요.';
  end if;
  if v_ref_major is not null and length(v_ref_major) > 40 then
    raise exception '추천인 전공 악기는 40자 이내로 적어주세요.';
  end if;
  if v_ref_digits <> '' then
    if v_ref_digits !~ '^0[0-9]{8,10}$' then
      raise exception '추천인 연락처를 확인해주세요. (예: 010-0000-0000)';
    end if;
    if length(v_ref_digits) = 11 then
      v_ref_phone := left(v_ref_digits, 3) || '-' || substr(v_ref_digits, 4, 4) || '-' || right(v_ref_digits, 4);
    elsif length(v_ref_digits) = 10 then
      v_ref_phone := left(v_ref_digits, 3) || '-' || substr(v_ref_digits, 4, 3) || '-' || right(v_ref_digits, 4);
    else
      v_ref_phone := left(v_ref_digits, 3) || '-' || right(v_ref_digits, 4);
    end if;
  end if;
  if v_ref_name is null then
    v_ref_major := null;
    v_ref_phone := null;
  end if;

  select string_agg(btrim(e->>'sido') ||
         case when btrim(coalesce(e->>'gu','')) = '' then '' else ' ' || btrim(e->>'gu') end, ', ' order by ord),
         (min(btrim(e->>'sido')) filter (where ord = 1)),
         (min(nullif(btrim(coalesce(e->>'gu','')), '')) filter (where ord = 1))
    into v_area_text, v_sido, v_gu
    from jsonb_array_elements(p_areas) with ordinality as t(e, ord);

  if length(v_digits) = 11 then
    v1 := left(v_digits, 3); v2 := substr(v_digits, 4, 4); v3 := right(v_digits, 4);
  elseif length(v_digits) = 10 then
    v1 := left(v_digits, 3); v2 := substr(v_digits, 4, 3); v3 := right(v_digits, 4);
  else
    v1 := left(v_digits, 3); v2 := null; v3 := right(v_digits, 4);
  end if;

  /* 생년월일(선택) — 관리자 확인용. 공개 화면·공개 API·학부모 전달 문구에는 내보내지 않는다. */
  if v_birth_year is not null then
    if v_birth_year !~ '^[0-9]{4}$'
       or v_birth_year::int not between 1930 and extract(year from v_kst)::int then
      raise exception '출생연도를 확인해주세요. (예: 1993)';
    end if;
  end if;
  if coalesce(v_birth_month, '') = '' then v_birth_month := null; end if;
  if coalesce(v_birth_day, '') = '' then v_birth_day := null; end if;
  if v_birth_year is null and (v_birth_month is not null or v_birth_day is not null) then
    raise exception '출생연도를 먼저 선택해주세요.';
  end if;
  if v_birth_month is not null then
    if v_birth_month !~ '^[0-9]{1,2}$' or v_birth_month::int not between 1 and 12 then
      raise exception '출생월을 확인해주세요.';
    end if;
    v_birth_month := lpad(v_birth_month, 2, '0');
  end if;
  if v_birth_day is not null then
    if v_birth_month is null then
      raise exception '출생월을 먼저 선택해주세요.';
    end if;
    if v_birth_day !~ '^[0-9]{1,2}$' or v_birth_day::int not between 1 and 31 then
      raise exception '출생일을 확인해주세요.';
    end if;
    v_birth_day := lpad(v_birth_day, 2, '0');
    begin
      perform make_date(v_birth_year::int, v_birth_month::int, v_birth_day::int);
    exception when others then
      raise exception '생년월일을 확인해주세요. (예: 1993-05-10)';
    end;
  end if;

  /* 레슨 가능한 추가 악기(선택 · 중복 선택) — 정해진 5종만, 중복 제거·정해진 순서로 저장 */
  v_extra := public.ln_extra_instruments_clean(p_extra_instruments);

  perform pg_advisory_xact_lock(872312);
  select coalesce(max(m_user_no), 0) + 1 into v_no from t_member;

  insert into t_member (
    m_user_no, m_user_id, m_pwd, m_name, m_sex, ml_code,
    m_cell_1, m_cell_2, m_cell_3, m_kakao_id,
    m_subject_1, m_subject_kind_1, m_instrument_name, m_career,
    m_teacher_type, m_school_1, m_school_2, m_major_2, m_school_3, m_major_3, m_graduation_1, m_edu_etc,
    m_school_grade, m_grade_base_year, m_photo_path,
    m_birth_year, m_birth_month, m_birth_day, m_birth_op,
    m_referrer_name, m_referrer_major, m_referrer_phone,
    m_introduction, m_etc,
    m_lesson_yn, m_sido_1, m_sigungu_1, m_visit_date, m_access_date, m_visit_cnt,
    m_status, m_verify_status, m_profile_updated_at, m_extra_instruments
  ) values (
    v_no, 'ln' || v_no::text, null, v_name, p_sex, 30,
    v1, v2, v3, btrim(p_kakao),
    p_subject, p_kind, nullif(btrim(coalesce(p_instrument_name,'')),''), p_career,
    p_teacher_type,
    null,
    nullif(btrim(coalesce(p_school,'')),''),
    v_major,
    nullif(btrim(coalesce(p_grad_school,'')),''),
    v_major_2,
    nullif(btrim(coalesce(p_graduation,'')),''),
    nullif(btrim(coalesce(p_edu_etc,'')),''),
    v_grade, v_year, v_photo,
    v_birth_year, v_birth_month, v_birth_day, case when v_birth_year is null then null else '1' end,
    v_ref_name, v_ref_major, v_ref_phone,
    v_area_text, p_intro,
    1, v_sido, v_gu, v_kst, v_kst, 0,
    '활성', 'none', now(), coalesce(v_extra, '{}'::text[])
  );

  insert into public.ln_teacher_tokens (teacher_no, kind)
    values (v_no, 'profile')
    returning token into v_token;

  insert into public.ln_teacher_logs (teacher_no, action)
    values (v_no, case when v_ref_name is null then '신규 등록' else '신규 등록 (추천인: ' || v_ref_name || ')' end);

  return jsonb_build_object(
    'teacher_no', v_no,
    'token', v_token,
    'name', v_name,
    'masked', public.ln_mask_name(v_name),
    'status', '활성',
    'grade', v_grade, 'grade_year', v_year,
    'birth_year', v_birth_year, 'birth_month', v_birth_month, 'birth_day', v_birth_day,
    'has_photo', v_photo is not null,
    'has_referrer', v_ref_name is not null,
    'extra_instruments', to_jsonb(coalesce(v_extra, '{}'::text[])),
    'school', nullif(btrim(coalesce(p_school, '')), ''),
    'major', v_major,
    'grad_school', nullif(btrim(coalesce(p_grad_school, '')), ''),
    'grad_major', v_major_2
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.ln_profile_get(p_token text, p_name text DEFAULT NULL::text, p_birth_year text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_gate jsonb;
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

  /* 본인확인(성함 + 출생연도) — 통과 전에는 개인정보를 한 글자도 내보내지 않는다 */
  v_gate := public.ln_profile_gate(v_token, p_name, p_birth_year);
  if not coalesce((v_gate->>'ok')::boolean, false) then
    return v_gate;
  end if;

  select * into t from public.t_member where m_user_no = tk.teacher_no;
  if not found then
    raise exception '선생님 정보를 찾을 수 없습니다.';
  end if;

  return jsonb_build_object(
    'ok', true,
    'teacher_no', t.m_user_no,
    'name', t.m_name,
    'masked', public.ln_mask_name(t.m_name),
    'sex', t.m_sex,
    'phone', nullif(btrim(concat_ws('-', t.m_cell_1, t.m_cell_2, t.m_cell_3)), ''),
    'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
    'subject_2', t.m_subject_2, 'kind_2', t.m_subject_kind_2,
    'instrument', t.m_instrument_name,
    'extra_instruments', to_jsonb(coalesce(t.m_extra_instruments, '{}'::text[])),
    'career', t.m_career,
    'teacher_type', t.m_teacher_type,
    'grade', t.m_school_grade,
    'grade_year', t.m_grade_base_year,
    'birth_year', nullif(btrim(t.m_birth_year), ''),
    'birth_month', nullif(btrim(t.m_birth_month), ''),
    'birth_day', nullif(btrim(t.m_birth_day), ''),
    'has_photo', t.m_photo_path is not null,
    'has_verify_photo', t.m_verify_photo_path is not null,
    'school', t.m_school_2,
    'grad_school', t.m_school_3,
    'major', coalesce(nullif(btrim(t.m_major_2), ''), nullif(btrim(t.m_major_1), '')),
    'grad_major', nullif(btrim(t.m_major_3), ''),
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
$function$
;

CREATE OR REPLACE FUNCTION public.ln_profile_update(p_token text, p_action text, p_payload jsonb DEFAULT '{}'::jsonb, p_name text DEFAULT NULL::text, p_birth_year text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_action text := btrim(coalesce(p_action, ''));
  tk record;
  v_gate jsonb;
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
  v_school text;
  v_major text;
  v_grad_school text;
  v_grad_major text;
  v_birth_year text;
  v_birth_month text;
  v_birth_day text;
  v_birth_set boolean := false;
  v_birth_op text;
  v_extra text[];
  v_extra_set boolean := false;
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

  /* 본인확인 게이트 — profile 링크(kind='profile')의 쓰기(activate·verify·rest·leave)는
     성함+출생연도가 맞아야 실행한다. 토큰만으로는 저장·활성화·상태 변경 불가.
     인증 전용 링크(kind<>'profile')의 verify 는 개인정보를 내려주지 않는 신청 접수만 하므로
     기존과 같이 둔다. */
  if tk.kind = 'profile' then
    v_gate := public.ln_profile_gate(v_token, p_name, p_birth_year);
    if not coalesce((v_gate->>'ok')::boolean, false) then
      return v_gate;
    end if;
  end if;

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

    /* 레슨 가능한 추가 악기(선택 · 중복 선택) — payload 에 실려 온 경우에만 저장 */
    if p_payload ? 'extra_instruments' then
      v_extra_set := true;
      v_extra := public.ln_extra_instruments_clean(
        case when jsonb_typeof(p_payload->'extra_instruments') = 'array'
             then array(select jsonb_array_elements_text(p_payload->'extra_instruments'))
             else null end);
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

    /* 학력: 대학교·대학교 전공 / 대학원·대학원 전공 (보낸 항목만 저장) */
    v_school := nullif(nullif(btrim(coalesce(p_payload->>'school', '')), ''), '해당없음');
    v_major := nullif(nullif(btrim(coalesce(p_payload->>'major', '')), ''), '해당없음');
    v_grad_school := nullif(nullif(btrim(coalesce(p_payload->>'grad_school', '')), ''), '해당없음');
    v_grad_major := nullif(nullif(btrim(coalesce(p_payload->>'grad_major', '')), ''), '해당없음');
    if length(coalesce(v_school, '')) > 60 then raise exception '대학교는 60자 이내로 적어주세요.'; end if;
    if length(coalesce(v_major, '')) > 60 then raise exception '대학교 전공은 60자 이내로 적어주세요.'; end if;
    if length(coalesce(v_grad_school, '')) > 60 then raise exception '대학원은 60자 이내로 적어주세요.'; end if;
    if length(coalesce(v_grad_major, '')) > 60 then raise exception '대학원 전공은 60자 이내로 적어주세요.'; end if;
    /* 대학원이 없거나 ‘해당없음’이면 대학원 전공도 비운다 */
    if (p_payload ? 'grad_school') and v_grad_school is null then v_grad_major := null; end if;

    /* 프로필 사진 경로 (업로드된 비공개 파일) */
    v_photo := nullif(btrim(coalesce(p_payload->>'photo_path', '')), '');
    if v_photo is not null and v_photo !~ '^uploads/[0-9a-zA-Z_-]{16,64}\.(jpg|jpeg|png|webp)$' then
      raise exception '프로필 사진 경로를 확인해주세요.';
    end if;

    /* 생년월일(선택) — 기존 연도만 있는 선생님은 연도가 채워진 채로 월·일을 더할 수 있다. */
    if (p_payload ? 'birth_year') or (p_payload ? 'birth_month') or (p_payload ? 'birth_day') then
      v_birth_set := true;
      v_birth_year := nullif(regexp_replace(coalesce(p_payload->>'birth_year', ''), '[^0-9]', '', 'g'), '');
      v_birth_month := nullif(regexp_replace(coalesce(p_payload->>'birth_month', ''), '[^0-9]', '', 'g'), '');
      v_birth_day := nullif(regexp_replace(coalesce(p_payload->>'birth_day', ''), '[^0-9]', '', 'g'), '');
  /* 생년월일(선택) — 관리자 확인용. 공개 화면·공개 API·학부모 전달 문구에는 내보내지 않는다. */
  if v_birth_year is not null then
    if v_birth_year !~ '^[0-9]{4}$'
       or v_birth_year::int not between 1930 and extract(year from (now() at time zone 'Asia/Seoul'))::int then
      raise exception '출생연도를 확인해주세요. (예: 1993)';
    end if;
  end if;
  if coalesce(v_birth_month, '') = '' then v_birth_month := null; end if;
  if coalesce(v_birth_day, '') = '' then v_birth_day := null; end if;
  if v_birth_year is null and (v_birth_month is not null or v_birth_day is not null) then
    raise exception '출생연도를 먼저 선택해주세요.';
  end if;
  if v_birth_month is not null then
    if v_birth_month !~ '^[0-9]{1,2}$' or v_birth_month::int not between 1 and 12 then
      raise exception '출생월을 확인해주세요.';
    end if;
    v_birth_month := lpad(v_birth_month, 2, '0');
  end if;
  if v_birth_day is not null then
    if v_birth_month is null then
      raise exception '출생월을 먼저 선택해주세요.';
    end if;
    if v_birth_day !~ '^[0-9]{1,2}$' or v_birth_day::int not between 1 and 31 then
      raise exception '출생일을 확인해주세요.';
    end if;
    v_birth_day := lpad(v_birth_day, 2, '0');
    begin
      perform make_date(v_birth_year::int, v_birth_month::int, v_birth_day::int);
    exception when others then
      raise exception '생년월일을 확인해주세요. (예: 1993-05-10)';
    end;
  end if;
      v_birth_op := case when v_birth_year is null then null
                         else coalesce(nullif(btrim(t.m_birth_op),''), '1') end;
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
           m_extra_instruments = case when v_extra_set then coalesce(v_extra, '{}'::text[])
                                      else m_extra_instruments end,
           m_career = coalesce(v_career, m_career),
           m_teacher_type = coalesce(v_type, m_teacher_type),
           m_school_grade = case when v_eff_type in (1, 6) then coalesce(v_grade, m_school_grade) else null end,
           m_grade_base_year = case
             when v_eff_type in (1, 6) then
               case when v_grade is not null then extract(year from (now() at time zone 'Asia/Seoul'))::int
                    else m_grade_base_year end
             else null end,
           m_school_2 = case when p_payload ? 'school' then v_school else m_school_2 end,
           m_major_2 = case when p_payload ? 'major' then v_major else m_major_2 end,
           m_school_3 = case when p_payload ? 'grad_school' then v_grad_school else m_school_3 end,
           m_major_3 = case when p_payload ? 'grad_major' then v_grad_major
                            when (p_payload ? 'grad_school') and v_grad_school is null then null
                            else m_major_3 end,
           m_photo_path = coalesce(v_photo, m_photo_path),
           m_birth_year = case when v_birth_set then v_birth_year else m_birth_year end,
           m_birth_month = case when v_birth_set then v_birth_month else m_birth_month end,
           m_birth_day = case when v_birth_set then v_birth_day else m_birth_day end,
           m_birth_op = case when v_birth_set then v_birth_op else m_birth_op end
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
  return public.ln_profile_get(v_token, p_name, p_birth_year);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.ln_admin_update_teacher(p_teacher_no integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  t record;
  v_name text;
  v_sex int;
  v_digits text;
  v_kakao text;
  v_email text;
  v_subject int;
  v_kind int;
  v_kind_max int;
  v_instrument text;
  v_type int;
  v_grade int;
  v_base int;
  v_career int;
  v_days text;
  v_ref_digits text;
  v_ref_phone text;
  v_areas jsonb;
  v_area_text text;
  v_sido text;
  v_sigungu text;
  v_eff_type int;
  v_birth_year text;
  v_birth_month text;
  v_birth_day text;
  v_birth_set boolean := false;
  v_birth_op text;
  v_extra text[];
  v_extra_set boolean := false;
begin
  perform public.ln_assert_admin();

  select * into t from public.t_member where m_user_no = p_teacher_no;
  if not found then
    raise exception '선생님을 찾을 수 없습니다.';
  end if;
  p_payload := coalesce(p_payload, '{}'::jsonb);

  /* 이름 */
  if p_payload ? 'name' then
    v_name := btrim(coalesce(p_payload->>'name', ''));
    if length(v_name) < 1 or length(v_name) > 20 then
      raise exception '이름은 1~20자로 적어주세요.';
    end if;
  end if;

  /* 성별 */
  if p_payload ? 'sex' then
    v_sex := nullif(p_payload->>'sex', '')::int;
    if v_sex is null or v_sex not in (1, 2) then
      raise exception '성별을 선택해주세요.';
    end if;
  end if;

  /* 휴대폰 */
  if p_payload ? 'phone' then
    v_digits := regexp_replace(coalesce(p_payload->>'phone', ''), '[^0-9]', '', 'g');
    if v_digits !~ '^0[0-9]{8,10}$' then
      raise exception '휴대폰 번호를 확인해주세요. (예: 010-0000-0000)';
    end if;
  end if;

  /* 카카오톡·이메일 */
  if p_payload ? 'kakao' then
    v_kakao := nullif(btrim(coalesce(p_payload->>'kakao', '')), '');
    if v_kakao is not null and (length(v_kakao) > 50 or v_kakao ~ '\s') then
      raise exception '카카오톡 아이디를 확인해주세요. (공백 없이 50자 이내)';
    end if;
  end if;
  if p_payload ? 'email' then
    v_email := nullif(btrim(coalesce(p_payload->>'email', '')), '');
    if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then
      raise exception '이메일 형식을 확인해주세요.';
    end if;
  end if;

  /* 과목·세부악기 */
  if p_payload ? 'subject' then
    v_subject := nullif(p_payload->>'subject', '')::int;
    if v_subject is null or v_subject not between 1 and 5 then
      raise exception '과목을 확인해주세요.';
    end if;
    v_kind_max := case v_subject when 1 then 6 when 2 then 24 when 3 then 14 when 4 then 15 else 4 end;
    v_kind := coalesce(nullif(p_payload->>'kind', '')::int, t.m_subject_kind_1);
    if v_kind is null or v_kind < 1 or v_kind > v_kind_max then
      raise exception '세부 악기를 확인해주세요.';
    end if;
  end if;
  if p_payload ? 'instrument' then
    v_instrument := nullif(btrim(coalesce(p_payload->>'instrument', '')), '');
    if v_instrument is not null and length(v_instrument) > 40 then
      raise exception '악기 이름을 40자 이내로 적어주세요.';
    end if;
  end if;

  /* 레슨 가능한 추가 악기(선택 · 중복 선택) — 배열을 보낸 경우에만 바꾼다 */
  if p_payload ? 'extra_instruments' then
    v_extra_set := true;
    v_extra := public.ln_extra_instruments_clean(
      case when jsonb_typeof(p_payload->'extra_instruments') = 'array'
           then array(select jsonb_array_elements_text(p_payload->'extra_instruments'))
           else null end);
  end if;

  /* 학력 */
  if p_payload ? 'teacher_type' then
    v_type := nullif(p_payload->>'teacher_type', '')::int;
    if v_type is not null and v_type not between 1 and 6 then
      raise exception '학력 구분을 확인해주세요.';
    end if;
  end if;
  v_eff_type := coalesce(v_type, t.m_teacher_type);
  if p_payload ? 'grade' then
    v_grade := nullif(p_payload->>'grade', '')::int;
    if v_grade is not null and v_grade not between 1 and 4 then
      raise exception '학년은 1~4 사이로 선택해주세요.';
    end if;
    if v_grade is not null and v_eff_type not in (1, 6) then
      raise exception '학년은 대학교 재학·휴학일 때만 입력합니다.';
    end if;
  end if;
  if p_payload ? 'grade_base_year' then
    v_base := nullif(p_payload->>'grade_base_year', '')::int;
    if v_base is not null and v_base not between 2000 and 2100 then
      raise exception '학년 기준연도를 확인해주세요.';
    end if;
  end if;
  if (p_payload ? 'school') and length(coalesce(btrim(p_payload->>'school'), '')) > 60 then
    raise exception '대학교는 60자 이내로 적어주세요.';
  end if;
  if (p_payload ? 'grad_school') and length(coalesce(btrim(p_payload->>'grad_school'), '')) > 60 then
    raise exception '대학원은 60자 이내로 적어주세요.';
  end if;
  if (p_payload ? 'major') and length(coalesce(btrim(p_payload->>'major'), '')) > 60 then
    raise exception '대학교 전공은 60자 이내로 적어주세요.';
  end if;
  if (p_payload ? 'grad_major') and length(coalesce(btrim(p_payload->>'grad_major'), '')) > 60 then
    raise exception '대학원 전공은 60자 이내로 적어주세요.';
  end if;
  if (p_payload ? 'edu_etc') and length(coalesce(btrim(p_payload->>'edu_etc'), '')) > 40 then
    raise exception '학력 구분은 40자 이내로 적어주세요.';
  end if;

  /* 경력 */
  if p_payload ? 'career' then
    v_career := nullif(p_payload->>'career', '')::int;
    if v_career is not null and v_career not between 1 and 8 then
      raise exception '레슨 경력을 확인해주세요.';
    end if;
  end if;

  /* 가능 요일 */
  if p_payload ? 'lesson_days' then
    v_days := nullif(btrim(coalesce(p_payload->>'lesson_days', '')), '');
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
  end if;

  /* 가능 지역 */
  if p_payload ? 'areas' then
    v_areas := p_payload->'areas';
    if v_areas is not null then
      if jsonb_typeof(v_areas) <> 'array' or jsonb_array_length(v_areas) < 1 or jsonb_array_length(v_areas) > 40 then
        raise exception '레슨 가능 지역을 하나 이상 선택해주세요.';
      end if;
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
             min(btrim(e->>'sido')) filter (where ord = 1),
             min(nullif(btrim(coalesce(e->>'gu','')), '')) filter (where ord = 1)
        into v_area_text, v_sido, v_sigungu
        from jsonb_array_elements(v_areas) with ordinality as t2(e, ord);
    end if;
  end if;

  /* 추천인 */
  if (p_payload ? 'referrer_name') and length(coalesce(btrim(p_payload->>'referrer_name'), '')) > 20 then
    raise exception '추천인 성함은 20자 이내로 적어주세요.';
  end if;
  if (p_payload ? 'referrer_phone') then
    v_ref_digits := nullif(regexp_replace(coalesce(p_payload->>'referrer_phone', ''), '[^0-9]', '', 'g'), '');
    if v_ref_digits is not null and v_ref_digits !~ '^0[0-9]{8,10}$' then
      raise exception '추천인 연락처 형식을 확인해주세요.';
    end if;
    if v_ref_digits is not null then
      v_ref_phone := case length(v_ref_digits)
        when 11 then left(v_ref_digits, 3) || '-' || substr(v_ref_digits, 4, 4) || '-' || right(v_ref_digits, 4)
        when 10 then left(v_ref_digits, 3) || '-' || substr(v_ref_digits, 4, 3) || '-' || right(v_ref_digits, 4)
        else left(v_ref_digits, 3) || '-' || right(v_ref_digits, 4) end;
    end if;
  end if;

  /* 생년월일(선택) — 관리자 전용. 연도만 있는 이관 선생님은 월·일만 더하면 된다. */
  if (p_payload ? 'birth_year') or (p_payload ? 'birth_month') or (p_payload ? 'birth_day') then
    v_birth_set := true;
    v_birth_year := nullif(regexp_replace(coalesce(p_payload->>'birth_year', ''), '[^0-9]', '', 'g'), '');
    v_birth_month := nullif(regexp_replace(coalesce(p_payload->>'birth_month', ''), '[^0-9]', '', 'g'), '');
    v_birth_day := nullif(regexp_replace(coalesce(p_payload->>'birth_day', ''), '[^0-9]', '', 'g'), '');
  /* 생년월일(선택) — 관리자 확인용. 공개 화면·공개 API·학부모 전달 문구에는 내보내지 않는다. */
  if v_birth_year is not null then
    if v_birth_year !~ '^[0-9]{4}$'
       or v_birth_year::int not between 1930 and extract(year from (now() at time zone 'Asia/Seoul'))::int then
      raise exception '출생연도를 확인해주세요. (예: 1993)';
    end if;
  end if;
  if coalesce(v_birth_month, '') = '' then v_birth_month := null; end if;
  if coalesce(v_birth_day, '') = '' then v_birth_day := null; end if;
  if v_birth_year is null and (v_birth_month is not null or v_birth_day is not null) then
    raise exception '출생연도를 먼저 선택해주세요.';
  end if;
  if v_birth_month is not null then
    if v_birth_month !~ '^[0-9]{1,2}$' or v_birth_month::int not between 1 and 12 then
      raise exception '출생월을 확인해주세요.';
    end if;
    v_birth_month := lpad(v_birth_month, 2, '0');
  end if;
  if v_birth_day is not null then
    if v_birth_month is null then
      raise exception '출생월을 먼저 선택해주세요.';
    end if;
    if v_birth_day !~ '^[0-9]{1,2}$' or v_birth_day::int not between 1 and 31 then
      raise exception '출생일을 확인해주세요.';
    end if;
    v_birth_day := lpad(v_birth_day, 2, '0');
    begin
      perform make_date(v_birth_year::int, v_birth_month::int, v_birth_day::int);
    exception when others then
      raise exception '생년월일을 확인해주세요. (예: 1993-05-10)';
    end;
  end if;
    v_birth_op := case when v_birth_year is null then null
                       else coalesce(nullif(btrim(t.m_birth_op), ''), '1') end;
  end if;

  /* 메모 */
  if (p_payload ? 'memo') and length(coalesce(p_payload->>'memo', '')) > 2000 then
    raise exception '메모는 2000자 이내로 적어주세요.';
  end if;

  update public.t_member
     set m_name = case when p_payload ? 'name' then v_name else m_name end,
         m_sex = case when p_payload ? 'sex' then v_sex else m_sex end,
         m_cell_1 = case when p_payload ? 'phone' then left(v_digits, 3) else m_cell_1 end,
         m_cell_2 = case
                      when p_payload ? 'phone' then
                        case when length(v_digits) = 10 then substr(v_digits, 4, 3)
                             else substr(v_digits, 4, 4) end
                      else m_cell_2 end,
         m_cell_3 = case when p_payload ? 'phone' then right(v_digits, 4) else m_cell_3 end,
         m_kakao_id = case when p_payload ? 'kakao' then v_kakao else m_kakao_id end,
         m_email = case when p_payload ? 'email' then v_email else m_email end,
         m_subject_1 = case when p_payload ? 'subject' then v_subject else m_subject_1 end,
         m_subject_kind_1 = case when p_payload ? 'subject' then v_kind else m_subject_kind_1 end,
         m_instrument_name = case when p_payload ? 'instrument' then v_instrument else m_instrument_name end,
         m_extra_instruments = case when v_extra_set then coalesce(v_extra, '{}'::text[])
                                    else m_extra_instruments end,
         m_teacher_type = case when p_payload ? 'teacher_type' then v_type else m_teacher_type end,
         m_school_grade = case
                            when v_eff_type in (1, 6) then
                              case when p_payload ? 'grade' then v_grade else m_school_grade end
                            else null end,
         m_grade_base_year = case
                            when v_eff_type in (1, 6) then
                              case when p_payload ? 'grade_base_year' then v_base
                                   when (p_payload ? 'grade') and v_grade is not null then
                                     extract(year from (now() at time zone 'Asia/Seoul'))::int
                                   else m_grade_base_year end
                            else null end,
         m_school_2 = case when p_payload ? 'school' then nullif(btrim(p_payload->>'school'), '') else m_school_2 end,
         m_school_3 = case when p_payload ? 'grad_school' then nullif(btrim(p_payload->>'grad_school'), '') else m_school_3 end,
         m_major_2 = case when p_payload ? 'major' then nullif(nullif(btrim(p_payload->>'major'), ''), '해당없음') else m_major_2 end,
         m_major_3 = case
                       when p_payload ? 'grad_major' then nullif(nullif(btrim(p_payload->>'grad_major'), ''), '해당없음')
                       when (p_payload ? 'grad_school') and nullif(nullif(btrim(p_payload->>'grad_school'), ''), '해당없음') is null then null
                       else m_major_3 end,
         m_edu_etc = case when p_payload ? 'edu_etc' then nullif(btrim(p_payload->>'edu_etc'), '') else m_edu_etc end,
         m_career = case when p_payload ? 'career' then v_career else m_career end,
         m_lesson_days = case when p_payload ? 'lesson_days' then v_days else m_lesson_days end,
         m_introduction = case when p_payload ? 'areas' then v_area_text else m_introduction end,
         m_sido_1 = case when p_payload ? 'areas' then v_sido else m_sido_1 end,
         m_sigungu_1 = case when p_payload ? 'areas' then v_sigungu else m_sigungu_1 end,
         m_etc = case when p_payload ? 'intro' then nullif(p_payload->>'intro', '') else m_etc end,
         m_lesson_student = case when p_payload ? 'lesson_student' then nullif(btrim(p_payload->>'lesson_student'), '') else m_lesson_student end,
         m_lesson_style = case when p_payload ? 'lesson_style' then nullif(btrim(p_payload->>'lesson_style'), '') else m_lesson_style end,
         m_hope_place = case when p_payload ? 'hope_place' then nullif(btrim(p_payload->>'hope_place'), '') else m_hope_place end,
         m_referrer_name = case when p_payload ? 'referrer_name' then nullif(btrim(p_payload->>'referrer_name'), '') else m_referrer_name end,
         m_referrer_major = case when p_payload ? 'referrer_major' then nullif(btrim(p_payload->>'referrer_major'), '') else m_referrer_major end,
         m_referrer_phone = case when p_payload ? 'referrer_phone' then v_ref_phone else m_referrer_phone end,
         m_birth_year = case when v_birth_set then v_birth_year else m_birth_year end,
         m_birth_month = case when v_birth_set then v_birth_month else m_birth_month end,
         m_birth_day = case when v_birth_set then v_birth_day else m_birth_day end,
         m_birth_op = case when v_birth_set then v_birth_op else m_birth_op end,
         m_admin_memo = case when p_payload ? 'memo' then nullif(p_payload->>'memo', '') else m_admin_memo end,
         m_profile_updated_at = m_profile_updated_at
   where m_user_no = p_teacher_no;

  insert into public.ln_teacher_logs (teacher_no, action, payload)
    values (p_teacher_no, '관리자 정보 수정', p_payload);

  return jsonb_build_object('ok', true, 'teacher_no', p_teacher_no, 'name', coalesce(v_name, t.m_name));
end;
$function$
;

-- 새로 만든 함수는 기본적으로 PUBLIC 실행 권한이 붙는다 — 이전 상태와 같게 정리
revoke all on function public.ln_register_teacher(
  text, integer, text, text, integer, integer, text, integer, jsonb, text,
  integer, text, text, text, text, text, integer, text, text, text, text,
  text, text, text, text, text[]) from public;

grant execute on function public.ln_register_teacher(
  text, integer, text, text, integer, integer, text, integer, jsonb, text,
  integer, text, text, text, text, text, integer, text, text, text, text,
  text, text, text, text, text[]) to anon, authenticated, service_role;

commit;

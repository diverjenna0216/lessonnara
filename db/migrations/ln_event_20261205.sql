-- =========================================================
-- 레슨나라 — 12월 개편 기념 이벤트(~2026.12.31) 반영 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) t_member: 추천인 성함·전공 악기·연락처 (관리자 전용, 공개 뷰 미노출)
--    m_referrer_name  — 추천인 선생님 성함 (동명이인 구분은 전공 악기로)
--    m_referrer_major — 추천인 전공 악기
--    m_referrer_phone — 추천인 연락처 (선택)
-- 2) t_bbs_type_formail: 동반 신청 (가족·친구 동반 여부 + 메모)
--    bd_companion_yn  — 동반 신청 여부
--    bd_companion_note— 동반자 이름·관계 메모 (선택)
-- 3) ln_register_teacher: p_referrer_name / p_referrer_major / p_referrer_phone (선택) 저장
-- 4) ln_submit_lesson_request: p_companion_yn / p_companion_note (선택) 저장
--
-- 공개 뷰(public_teachers_view · public_lessons_view)는 컬럼을 명시해 만들었으므로
-- 새 컬럼은 자동으로 노출되지 않는다(아래 5번에서 재확인).
-- =========================================================
begin;

/* ---------- 1) 추천인 컬럼 (t_member) ---------- */
alter table public.t_member add column if not exists m_referrer_name text;
alter table public.t_member add column if not exists m_referrer_major text;
alter table public.t_member add column if not exists m_referrer_phone text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_member_referrer_name_chk') then
    alter table public.t_member add constraint t_member_referrer_name_chk
      check (m_referrer_name is null or length(btrim(m_referrer_name)) between 1 and 20);
  end if;
  if not exists (select 1 from pg_constraint where conname = 't_member_referrer_major_chk') then
    alter table public.t_member add constraint t_member_referrer_major_chk
      check (m_referrer_major is null or length(btrim(m_referrer_major)) between 1 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 't_member_referrer_phone_chk') then
    alter table public.t_member add constraint t_member_referrer_phone_chk
      check (m_referrer_phone is null or m_referrer_phone ~ '^0[0-9]{2,3}-[0-9]{3,4}-[0-9]{4}$');
  end if;
end $$;

/* ---------- 2) 동반 신청 컬럼 (t_bbs_type_formail) ---------- */
alter table public.t_bbs_type_formail add column if not exists bd_companion_yn boolean not null default false;
alter table public.t_bbs_type_formail add column if not exists bd_companion_note text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_bbs_formail_companion_note_chk') then
    alter table public.t_bbs_type_formail add constraint t_bbs_formail_companion_note_chk
      check (bd_companion_note is null or length(btrim(bd_companion_note)) <= 60);
  end if;
end $$;

/* ---------- 3) 선생님 등록 RPC: 추천인 저장 ---------- */
drop function if exists public.ln_register_teacher(text,int,text,text,int,int,text,int,jsonb,text,int,text,text,text,text,text,int,text);

create function public.ln_register_teacher(
  p_name text, p_sex int, p_phone text, p_kakao text,
  p_subject int, p_kind int, p_instrument_name text, p_career int, p_areas jsonb, p_intro text,
  p_teacher_type int default null, p_school text default null, p_major text default null,
  p_graduation text default null, p_grad_school text default null, p_edu_etc text default null,
  p_grade int default null, p_photo_path text default null,
  p_referrer_name text default null, p_referrer_major text default null, p_referrer_phone text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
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
  v_grade int := p_grade;
  v_year int;
  v_photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
  v_ref_name text := nullif(btrim(coalesce(p_referrer_name, '')), '');
  v_ref_major text := nullif(btrim(coalesce(p_referrer_major, '')), '');
  v_ref_digits text := regexp_replace(coalesce(p_referrer_phone, ''), '[^0-9]', '', 'g');
  v_ref_phone text := null;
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
  if length(coalesce(btrim(p_major), '')) > 60 then raise exception '전공은 60자 이내로 적어주세요.'; end if;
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

  perform pg_advisory_xact_lock(872312);
  select coalesce(max(m_user_no), 0) + 1 into v_no from t_member;

  insert into t_member (
    m_user_no, m_user_id, m_pwd, m_name, m_sex, ml_code,
    m_cell_1, m_cell_2, m_cell_3, m_kakao_id,
    m_subject_1, m_subject_kind_1, m_instrument_name, m_career,
    m_teacher_type, m_school_1, m_school_2, m_school_3, m_major_1, m_graduation_1, m_edu_etc,
    m_school_grade, m_grade_base_year, m_photo_path,
    m_referrer_name, m_referrer_major, m_referrer_phone,
    m_introduction, m_etc,
    m_lesson_yn, m_sido_1, m_sigungu_1, m_visit_date, m_access_date, m_visit_cnt,
    m_status, m_verify_status, m_profile_updated_at
  ) values (
    v_no, 'ln' || v_no::text, null, v_name, p_sex, 30,
    v1, v2, v3, btrim(p_kakao),
    p_subject, p_kind, nullif(btrim(coalesce(p_instrument_name,'')),''), p_career,
    p_teacher_type,
    null,
    nullif(btrim(coalesce(p_school,'')),''),
    nullif(btrim(coalesce(p_grad_school,'')),''),
    nullif(btrim(coalesce(p_major,'')),''),
    nullif(btrim(coalesce(p_graduation,'')),''),
    nullif(btrim(coalesce(p_edu_etc,'')),''),
    v_grade, v_year, v_photo,
    v_ref_name, v_ref_major, v_ref_phone,
    v_area_text, p_intro,
    1, v_sido, v_gu, v_kst, v_kst, 0,
    '활성', 'none', now()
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
    'has_photo', v_photo is not null,
    'has_referrer', v_ref_name is not null
  );
end;
$fn$;

revoke all on function public.ln_register_teacher(text,int,text,text,int,int,text,int,jsonb,text,int,text,text,text,text,text,int,text,text,text,text) from public;
grant execute on function public.ln_register_teacher(text,int,text,text,int,int,text,int,jsonb,text,int,text,text,text,text,text,int,text,text,text,text) to anon, authenticated;

/* ---------- 4) 레슨 신청 RPC: 동반 신청 저장 ---------- */
drop function if exists public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text);

create function public.ln_submit_lesson_request(
  p_name text, p_sex int, p_birth_year text, p_phone text, p_kakao text,
  p_post1 text, p_addr1 text, p_addr2 text, p_email text,
  p_scholarship int, p_purpose int,
  p_subject1 int, p_kind1 int, p_subject2 int, p_kind2 int,
  p_hope_place text, p_hope_place_etc text, p_lesson_form text,
  p_lesson_cnt int, p_lesson_min int,
  p_start_type int, p_start_hour int, p_end_type int, p_end_hour int,
  p_hope_day text, p_study_level int, p_contact_time text, p_content text,
  p_subject_name1 text, p_subject_name2 text,
  p_inst_owned text default null, p_start_when text default null,
  p_companion_yn boolean default false, p_companion_note text default null
) returns int
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_idx int;
  v_name text := btrim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_kst timestamp := (now() at time zone 'Asia/Seoul');
  v_kind_max int;
  v_inst text := nullif(btrim(coalesce(p_inst_owned, '')), '');
  v_when text := nullif(btrim(coalesce(p_start_when, '')), '');
  v_companion boolean := coalesce(p_companion_yn, false);
  v_companion_note text := nullif(btrim(coalesce(p_companion_note, '')), '');
begin
  if length(v_name) < 1 or length(v_name) > 20 then
    raise exception '이름을 확인해주세요.';
  end if;
  if v_digits !~ '^0[0-9]{8,10}$' then
    raise exception '휴대폰 번호를 확인해주세요. (예: 010-0000-0000)';
  end if;
  if coalesce(p_kakao, '') <> '' and (length(btrim(p_kakao)) > 50 or btrim(p_kakao) ~ '\s') then
    raise exception '카카오톡 아이디를 확인해주세요. (공백 없이 50자 이내)';
  end if;
  if length(coalesce(p_content, '')) < 1 or length(p_content) > 4000 then
    raise exception '희망사항을 확인해주세요.';
  end if;
  if p_sex not in (1, 2) then
    raise exception '성별을 선택해주세요.';
  end if;
  if coalesce(p_birth_year, '') !~ '^[0-9]{4}$' or p_birth_year::int not between 1930 and extract(year from v_kst)::int then
    raise exception '출생년도를 확인해주세요.';
  end if;
  if p_subject1 not between 1 and 5 or (p_subject2 is not null and p_subject2 not between 1 and 5) then
    raise exception '희망레슨과목을 확인해주세요.';
  end if;
  v_kind_max := case p_subject1 when 1 then 6 when 2 then 24 when 3 then 14 when 4 then 15 else 4 end;
  if p_kind1 is null or p_kind1 < 1 or p_kind1 > v_kind_max then
    raise exception '세부 악기를 확인해주세요.';
  end if;
  if p_subject2 is not null and (p_kind2 is null or p_kind2 < 1
       or p_kind2 > (case p_subject2 when 1 then 6 when 2 then 24 when 3 then 14 when 4 then 15 else 4 end)) then
    raise exception '희망레슨과목 2의 세부 악기를 확인해주세요.';
  end if;
  if p_scholarship is null or p_scholarship not between 1 and 11 then
    raise exception '학력/수준을 확인해주세요.';
  end if;
  if p_purpose is not null and p_purpose not between 1 and 2 then
    raise exception '레슨 목적을 확인해주세요.';
  end if;
  if p_lesson_cnt is null or p_lesson_cnt not between 1 and 7 then
    raise exception '레슨횟수를 확인해주세요.';
  end if;
  if p_lesson_min is not null and p_lesson_min not between 1 and 9 then
    raise exception '수업시간을 확인해주세요.';
  end if;
  if p_start_type is null then
    if p_end_type is not null or p_start_hour is not null or p_end_hour is not null then
      raise exception '희망 레슨시간을 확인해주세요.';
    end if;
  elsif p_start_type not in (1, 2) or p_end_type not in (1, 2)
     or p_start_hour not between 1 and 12 or p_end_hour not between 1 and 12 then
    raise exception '희망 레슨시간을 확인해주세요.';
  end if;
  if p_study_level is null or p_study_level not between 1 and 3 then
    raise exception '학업수준정도를 확인해주세요.';
  end if;
  if coalesce(p_hope_place, '') = '' or exists (
       select 1 from regexp_split_to_table(p_hope_place, '\s*,\s*') tok
        where btrim(tok) not in ('선생님 집', '학생 집', '별도의 장소(레슨실)')
     ) then
    raise exception '희망레슨장소를 확인해주세요.';
  end if;
  if coalesce(p_lesson_form, '') = '' or exists (
       select 1 from regexp_split_to_table(p_lesson_form, '\s*,\s*') tok
        where btrim(tok) not in ('개인레슨', '그룹레슨(2~3인)', '단체레슨(5인 이상)')
     ) then
    raise exception '희망레슨형태를 확인해주세요.';
  end if;
  if coalesce(p_hope_day, '') = '' or exists (
       select 1 from regexp_split_to_table(p_hope_day, '\s*,\s*') tok
        where btrim(tok) not in ('월', '화', '수', '목', '금', '토', '일')
     ) then
    raise exception '희망레슨요일을 확인해주세요.';
  end if;
  if length(coalesce(p_contact_time, '')) > 200 then
    raise exception '연락가능시간대를 확인해주세요.';
  end if;
  if length(coalesce(p_addr1, '')) > 200 or length(coalesce(p_addr2, '')) > 100 then
    raise exception '주소를 확인해주세요.';
  end if;
  if v_inst is not null and v_inst not in ('보유', '미보유', '대여희망') then
    raise exception '악기 보유 여부를 확인해주세요.';
  end if;
  if v_when is not null and v_when not in ('즉시', '이번 달', '다음 달', '상담 후 결정') then
    raise exception '레슨 시작 희망 시기를 확인해주세요.';
  end if;
  if not v_companion then
    v_companion_note := null;  -- 동반 신청을 체크하지 않으면 메모는 저장하지 않는다.
  elsif v_companion_note is not null and length(v_companion_note) > 60 then
    raise exception '동반 신청 메모는 60자 이내로 적어주세요.';
  end if;
  if exists (select 1 from t_bbs_type_formail
              where bd_cell = btrim(p_phone) and bd_reg_date > v_kst - interval '15 seconds') then
    raise exception '방금 접수된 신청이 있습니다. 잠시 후 다시 시도해주세요.';
  end if;

  perform pg_advisory_xact_lock(872311);
  select coalesce(max(bd_idx), 0) + 1 into v_idx from t_bbs_type_formail;

  insert into t_bbs_type_formail (
    bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
    bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
    bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
    bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
    bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
    bd_contact_time, bd_kakao_id, bd_inst_owned, bd_start_when, bd_companion_yn, bd_companion_note, bd_stage
  ) values (
    v_idx, 9, v_name || ' 님의 레슨신청 입니다.', v_name, p_content,
    nullif(jsonb_strip_nulls(jsonb_build_object('subject_name1', nullif(btrim(coalesce(p_subject_name1,'')),''),
                                                'subject_name2', nullif(btrim(coalesce(p_subject_name2,'')),'')))::text, '{}'),
    'N', v_kst,
    p_sex, p_birth_year, nullif(btrim(coalesce(p_post1, '')), ''), nullif(btrim(coalesce(p_addr1, '')), ''),
    nullif(btrim(coalesce(p_addr2, '')), ''), nullif(btrim(coalesce(p_email, '')), ''), '-', btrim(p_phone),
    p_scholarship, p_purpose, p_subject1, p_kind1, p_subject2, p_kind2,
    p_hope_place, nullif(btrim(coalesce(p_hope_place_etc, '')), ''), p_lesson_form, p_lesson_cnt, p_lesson_min,
    p_start_type, p_start_hour, p_end_type, p_end_hour, p_hope_day, p_study_level,
    nullif(btrim(coalesce(p_contact_time, '')), ''), nullif(btrim(coalesce(p_kakao, '')), ''),
    v_inst, v_when, v_companion, v_companion_note, '신규문의'
  );
  return v_idx;
end;
$fn$;

revoke all on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text,boolean,text) from public;
grant execute on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text,boolean,text) to anon, authenticated;

/* ---------- 5) 검증: 함수 중복(오버로드) 없음 + 공개 뷰에 비공개 컬럼 미노출 ---------- */
do $$
declare
  v_cnt int;
  v_leak text;
begin
  select count(*) into v_cnt from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'ln_register_teacher';
  if v_cnt <> 1 then
    raise exception 'ln_register_teacher 함수가 %개 존재합니다(구 시그니처 삭제 실패).', v_cnt;
  end if;
  select count(*) into v_cnt from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'ln_submit_lesson_request';
  if v_cnt <> 1 then
    raise exception 'ln_submit_lesson_request 함수가 %개 존재합니다(구 시그니처 삭제 실패).', v_cnt;
  end if;

  select string_agg(v.viewname, ', ') into v_leak
    from pg_views v
   where v.schemaname = 'public'
     and v.viewname in ('public_teachers_view', 'public_lessons_view')
     and (v.definition ilike '%referrer%' or v.definition ilike '%companion%');
  if v_leak is not null then
    raise exception '공개 뷰에 비공개 컬럼이 노출되었습니다: %', v_leak;
  end if;
end $$;

commit;

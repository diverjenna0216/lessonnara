-- =========================================================
-- 레슨나라 — 학년(재학/휴학) 기록 + 선생님 프로필 사진(관리자 전용 비공개) (2026-12-05)
-- 요청: 제이(@jei338) 님 피클
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) t_member: m_school_grade(1~4), m_grade_base_year(입력 연도), m_photo_path(비공개 경로)
-- 2) Storage: 비공개 버킷 teacher-photos — anon 업로드만(5MB, jpg/png/webp), anon 읽기·목록 금지,
--    관리자(is_lessonnara_admin)만 읽기(서명 URL 발급)
-- 3) ln_register_teacher / ln_profile_update 에 학년·사진 반영, ln_profile_get 에 학년·사진 유무 반환
-- =========================================================
begin;

/* ---------- 1) 컬럼 ---------- */
alter table public.t_member add column if not exists m_school_grade int;
alter table public.t_member add column if not exists m_grade_base_year int;
alter table public.t_member add column if not exists m_photo_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_member_school_grade_chk') then
    alter table public.t_member add constraint t_member_school_grade_chk
      check (m_school_grade is null or m_school_grade between 1 and 4);
  end if;
  if not exists (select 1 from pg_constraint where conname = 't_member_grade_year_chk') then
    alter table public.t_member add constraint t_member_grade_year_chk
      check (m_grade_base_year is null or m_grade_base_year between 2000 and 2100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 't_member_photo_path_chk') then
    alter table public.t_member add constraint t_member_photo_path_chk
      check (m_photo_path is null or m_photo_path ~ '^uploads/[0-9a-zA-Z_-]{16,64}\.(jpg|jpeg|png|webp)$');
  end if;
end $$;

/* ---------- 2) 비공개 스토리지 버킷 ---------- */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('teacher-photos', 'teacher-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 업로드(신규 생성)만 허용 — 덮어쓰기·수정·삭제·읽기 권한은 anon/authenticated 에게 주지 않는다.
drop policy if exists "teacher photos upload" on storage.objects;
create policy "teacher photos upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'teacher-photos'
    and (storage.foldername(name))[1] = 'uploads'
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

-- 관리자만 읽기(서명 URL 발급). 학부모·외부·비로그인은 읽기 불가.
drop policy if exists "teacher photos admin read" on storage.objects;
create policy "teacher photos admin read" on storage.objects
  for select to authenticated
  using (bucket_id = 'teacher-photos' and public.is_lessonnara_admin());

/* ---------- 3) 신규 등록: 학년·기준연도·사진 경로 ---------- */
drop function if exists public.ln_register_teacher(text,int,text,text,int,int,text,int,jsonb,text,int,text,text,text,text,text);

create function public.ln_register_teacher(
  p_name text, p_sex int, p_phone text, p_kakao text,
  p_subject int, p_kind int, p_instrument_name text, p_career int, p_areas jsonb, p_intro text,
  p_teacher_type int default null, p_school text default null, p_major text default null,
  p_graduation text default null, p_grad_school text default null, p_edu_etc text default null,
  p_grade int default null, p_photo_path text default null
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
    v_area_text, p_intro,
    1, v_sido, v_gu, v_kst, v_kst, 0,
    '활성', 'none', now()
  );

  insert into public.ln_teacher_tokens (teacher_no, kind)
    values (v_no, 'profile')
    returning token into v_token;

  insert into public.ln_teacher_logs (teacher_no, action)
    values (v_no, '신규 등록');

  return jsonb_build_object(
    'teacher_no', v_no,
    'token', v_token,
    'name', v_name,
    'masked', public.ln_mask_name(v_name),
    'status', '활성',
    'grade', v_grade, 'grade_year', v_year,
    'has_photo', v_photo is not null
  );
end;
$fn$;

revoke all on function public.ln_register_teacher(text,int,text,text,int,int,text,int,jsonb,text,int,text,text,text,text,text,int,text) from public;
grant execute on function public.ln_register_teacher(text,int,text,text,int,int,text,int,jsonb,text,int,text,text,text,text,text,int,text) to anon, authenticated;

/* ---------- 4) 프로필 현행화: 학력 구분·학년·사진 ---------- */
create or replace function public.ln_profile_get(p_token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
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

create or replace function public.ln_profile_update(
  p_token text, p_action text, p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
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
  v_eff_type int;
begin
  select * into tk from public.ln_teacher_tokens where token = v_token and not revoked limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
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
    update public.t_member
       set m_verify_status = 'requested',
           m_verify_method = v_method,
           m_verify_note = nullif(btrim(v_note), ''),
           m_verify_at = now()
     where m_user_no = t.m_user_no;
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (t.m_user_no, '인증 신청', coalesce(v_method, '') || ' ' || coalesce(v_note, ''));
    update public.ln_teacher_tokens set last_used_at = now(), last_action = 'verify' where token = v_token;

  else
    raise exception '요청을 확인해주세요.';
  end if;

  return public.ln_profile_get(v_token);
end;
$fn$;

select 'S10 grade-photo ok' as step;
commit;

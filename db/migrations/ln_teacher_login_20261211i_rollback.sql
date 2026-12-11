-- 레슨나라 2026-12-11i 되돌리기 — ln_teacher_login_20261211i.sql 적용 전 상태로
begin;

-- 1) 신규 세션·로그인 객체 제거
drop function if exists public.ln_lesson_apply_session_delete(integer, text);
drop function if exists public.ln_lesson_apply_session_get(integer, text);
drop function if exists public.ln_lesson_apply_session(integer, text, text, text);
drop function if exists public.ln_session_teacher(text);
drop function if exists public.ln_teacher_logout(text);
drop function if exists public.ln_teacher_session(text);
drop function if exists public.ln_teacher_login(text, text);
drop table if exists public.ln_login_attempts;
drop table if exists public.ln_teacher_sessions;
drop function if exists public.ln_next_lesson_no();

-- 2) 이름 마스킹·공개 뷰 원복 (김OO 방식)
CREATE OR REPLACE FUNCTION public.ln_mask_name(p_name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when coalesce(btrim(p_name), '') = '' then 'OO' else left(btrim(p_name), 1) || 'OO' end
$function$
;
-- public_teachers_view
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
            array_to_string(COALESCE(t.m_extra_instruments, '{}'::text[]), ', '::text) AS extra_instruments_text
           FROM t_member t
          WHERE ((t.m_lesson_yn = 1) AND (COALESCE(t.ml_code, 30) <> 14))) s;
-- public_lessons_view
create or replace view public.public_lessons_view as
SELECT bd_idx AS lesson_no,
    ("left"(bd_writer, 1) || 'OO'::text) AS writer_masked,
    bd_reg_date AS reg_date,
    ('OO'::text || substr(bd_subject, strpos(bd_subject, ' '::text))) AS title,
    bd_subject_1 AS subject_code_1,
    bd_subject_kind_1 AS subject_kind_code_1,
    bd_subject_2 AS subject_code_2,
    bd_subject_kind_2 AS subject_kind_code_2,
    bd_hope_place AS hope_place,
    bd_hope_place_etc AS hope_place_etc,
    bd_lesson_form AS lesson_form,
    bd_lesson_cnt AS lesson_cnt,
    bd_lesson_min AS lesson_min,
    bd_hope_day AS hope_day,
    bd_start_type AS start_type,
    bd_start_hour AS start_hour,
    bd_end_type AS end_type,
    bd_end_hour AS end_hour,
    bd_study_level AS study_level,
    bd_contact_time AS contact_time,
    ln_sido(bd_addr_1) AS sido,
    ln_sigungu(bd_addr_1) AS sigungu,
    bd_scholarship AS scholarship_code,
    (( SELECT count(*) AS count
           FROM t_bbs_comment c
          WHERE ((c.bd_idx = t_bbs_type_formail.bd_idx) AND (c.bm_bbs_code = 8))))::integer AS comment_count,
    (( SELECT count(*) AS count
           FROM ln_match_candidates lm
          WHERE ((lm.lesson_no = t_bbs_type_formail.bd_idx) AND (lm.apply_source = 'web'::text))))::integer AS web_apply_count,
    bd_stage AS stage
   FROM t_bbs_type_formail
  WHERE ((COALESCE(bd_hidden, false) = false) AND (COALESCE(bd_admin_memo, ''::text) !~~ '[예시/샘플 글]%'::text));
grant select on public.public_teachers_view to anon, authenticated;
grant select on public.public_lessons_view to anon, authenticated;

-- 3) 레슨 번호 발급 원복 (max(글)+1)
CREATE OR REPLACE FUNCTION public.ln_submit_lesson_request(p_name text, p_sex integer, p_birth_year text, p_phone text, p_kakao text, p_post1 text, p_addr1 text, p_addr2 text, p_email text, p_scholarship integer, p_purpose integer, p_subject1 integer, p_kind1 integer, p_subject2 integer, p_kind2 integer, p_hope_place text, p_hope_place_etc text, p_lesson_form text, p_lesson_cnt integer, p_lesson_min integer, p_start_type integer, p_start_hour integer, p_end_type integer, p_end_hour integer, p_hope_day text, p_study_level integer, p_contact_time text, p_content text, p_subject_name1 text, p_subject_name2 text, p_inst_owned text DEFAULT NULL::text, p_start_when text DEFAULT NULL::text, p_companion_yn boolean DEFAULT false, p_companion_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  /* 2026-12-11 3단계 축소 — 희망사항은 선택 입력이다. 비어 있으면 NULL 로 저장한다. */
  v_content text := nullif(btrim(coalesce(p_content, '')), '');
  v_hope_place text := nullif(btrim(coalesce(p_hope_place, '')), '');
  v_lesson_form text := nullif(btrim(coalesce(p_lesson_form, '')), '');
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
  if v_content is not null and length(v_content) > 4000 then
    raise exception '희망사항이 너무 깁니다. (4000자 이내로 적어주세요)';
  end if;
  if p_sex is null or p_sex not in (1, 2) then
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
  if p_scholarship is not null and p_scholarship not between 1 and 11 then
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
  if p_study_level is not null and p_study_level not between 1 and 3 then
    raise exception '학업수준정도를 확인해주세요.';
  end if;
  if v_hope_place is not null and exists (
       select 1 from regexp_split_to_table(v_hope_place, '\s*,\s*') tok
        where btrim(tok) not in ('선생님 집', '학생 집', '별도의 장소(레슨실)')
     ) then
    raise exception '희망레슨장소를 확인해주세요.';
  end if;
  if v_lesson_form is not null and exists (
       select 1 from regexp_split_to_table(v_lesson_form, '\s*,\s*') tok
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
    v_idx, 9, v_name || ' 님의 레슨신청 입니다.', v_name, v_content,
    nullif(jsonb_strip_nulls(jsonb_build_object('subject_name1', nullif(btrim(coalesce(p_subject_name1,'')),''),
                                                'subject_name2', nullif(btrim(coalesce(p_subject_name2,'')),'')))::text, '{}'),
    'N', v_kst,
    p_sex, p_birth_year, nullif(btrim(coalesce(p_post1, '')), ''), nullif(btrim(coalesce(p_addr1, '')), ''),
    nullif(btrim(coalesce(p_addr2, '')), ''), nullif(btrim(coalesce(p_email, '')), ''), '-', btrim(p_phone),
    p_scholarship, p_purpose, p_subject1, p_kind1, p_subject2, p_kind2,
    v_hope_place, nullif(btrim(coalesce(p_hope_place_etc, '')), ''), v_lesson_form, p_lesson_cnt, p_lesson_min,
    p_start_type, p_start_hour, p_end_type, p_end_hour, p_hope_day, p_study_level,
    nullif(btrim(coalesce(p_contact_time, '')), ''), nullif(btrim(coalesce(p_kakao, '')), ''),
    v_inst, v_when, v_companion, v_companion_note, '신규문의'
  );
  return v_idx;
end;
$function$;
CREATE OR REPLACE FUNCTION public.submit_lesson_request(p_name text, p_sex integer, p_birth_year text, p_phone text, p_kakao text, p_post1 text, p_addr1 text, p_addr2 text, p_email text, p_scholarship integer, p_purpose integer, p_subject1 integer, p_kind1 integer, p_subject2 integer, p_kind2 integer, p_hope_place text, p_hope_place_etc text, p_lesson_form text, p_lesson_cnt integer, p_lesson_min integer, p_start_type integer, p_start_hour integer, p_end_type integer, p_end_hour integer, p_hope_day text, p_study_level integer, p_contact_time text, p_content text, p_subject_name1 text, p_subject_name2 text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_idx int;
  v_name text := btrim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_kst timestamp := (now() at time zone 'Asia/Seoul');
  v_kind_max int;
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
    bd_contact_time, bd_kakao_id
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
    nullif(btrim(coalesce(p_contact_time, '')), ''), nullif(btrim(coalesce(p_kakao, '')), '')
  );
  return v_idx;
end;
$function$;

-- 4) 옮긴 테스트 레슨 되돌리기 (1655 가 비어 있을 때만)
do $do$ begin
  if exists (select 1 from public.t_bbs_type_formail where bd_idx = 3198 and bd_writer = '송지애')
     and not exists (select 1 from public.t_bbs_type_formail where bd_idx = 1655) then
    update public.t_bbs_type_formail set bd_idx = 1655 where bd_idx = 3198;
  end if;
end $do$;

commit;

-- =========================================================
-- 레슨나라 — 관리자 선생님 정보 직접 수정 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클 (#/admin 선생님 상세에서 직접 수정)
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) t_member.m_admin_memo 추가 (관리자 전용 메모)
-- 2) ln_admin_update_teacher(p_teacher_no, p_payload): 전달된 키만 검증 후 반영
--    name·sex·phone·kakao·email·subject·kind·instrument·teacher_type·grade·
--    grade_base_year·school·grad_school·major·edu_etc·career·lesson_days·areas·
--    intro·lesson_student·lesson_style·hope_place·referrer_name/major/phone·memo
-- 3) 변경 이력은 ln_teacher_logs 에 '관리자 정보 수정'으로 남김
-- =========================================================
begin;

alter table public.t_member add column if not exists m_admin_memo text;

create or replace function public.ln_admin_update_teacher(p_teacher_no int, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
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
    raise exception '전공은 60자 이내로 적어주세요.';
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
         m_major_1 = case when p_payload ? 'major' then nullif(btrim(p_payload->>'major'), '') else m_major_1 end,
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
         m_admin_memo = case when p_payload ? 'memo' then nullif(p_payload->>'memo', '') else m_admin_memo end,
         m_profile_updated_at = m_profile_updated_at
   where m_user_no = p_teacher_no;

  insert into public.ln_teacher_logs (teacher_no, action, payload)
    values (p_teacher_no, '관리자 정보 수정', p_payload);

  return jsonb_build_object('ok', true, 'teacher_no', p_teacher_no, 'name', coalesce(v_name, t.m_name));
end;
$fn$;

revoke all on function public.ln_admin_update_teacher(int, jsonb) from public, anon;
grant execute on function public.ln_admin_update_teacher(int, jsonb) to authenticated, service_role;

commit;

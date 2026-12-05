-- 레슨나라 매칭·관리 고도화 (2026-12-05) — S7: 신청 RPC 확장 + 관리자 매칭 현황 조회
begin;

create or replace function public.ln_submit_lesson_request(
  p_name text, p_sex int, p_birth_year text, p_phone text, p_kakao text,
  p_post1 text, p_addr1 text, p_addr2 text, p_email text,
  p_scholarship int, p_purpose int,
  p_subject1 int, p_kind1 int, p_subject2 int, p_kind2 int,
  p_hope_place text, p_hope_place_etc text, p_lesson_form text,
  p_lesson_cnt int, p_lesson_min int,
  p_start_type int, p_start_hour int, p_end_type int, p_end_hour int,
  p_hope_day text, p_study_level int, p_contact_time text, p_content text,
  p_subject_name1 text, p_subject_name2 text,
  p_inst_owned text default null, p_start_when text default null
) returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_idx int;
  v_name text := btrim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_kst timestamp := (now() at time zone 'Asia/Seoul');
  v_kind_max int;
  v_inst text := nullif(btrim(coalesce(p_inst_owned, '')), '');
  v_when text := nullif(btrim(coalesce(p_start_when, '')), '');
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
    bd_contact_time, bd_kakao_id, bd_inst_owned, bd_start_when, bd_stage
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
    v_inst, v_when, '신규문의'
  );
  return v_idx;
end;
$$;

revoke all on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text) to anon, authenticated;

/* 관리자: 특정 레슨의 매칭 현황(후보·응답·예치금·일정) */
create or replace function public.ln_admin_match_state(p_lesson_no int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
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
      'sido', public.ln_sido(v_lesson.bd_addr_1), 'sigungu', public.ln_sigungu(v_lesson.bd_addr_1),
      'subject_1', v_lesson.bd_subject_1, 'kind_1', v_lesson.bd_subject_kind_1,
      'subject_2', v_lesson.bd_subject_2, 'kind_2', v_lesson.bd_subject_kind_2,
      'hope_day', v_lesson.bd_hope_day, 'stage', v_lesson.bd_stage,
      'selected_teacher', v_lesson.bd_selected_teacher,
      'inst_owned', v_lesson.bd_inst_owned, 'start_when', v_lesson.bd_start_when
    ),
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'teacher_no', c.teacher_no, 'name', m.m_name,
        'masked', public.ln_mask_name(m.m_name), 'sex', m.m_sex,
        'subject_1', m.m_subject_1, 'kind_1', m.m_subject_kind_1, 'instrument', m.m_instrument_name,
        'career', m.m_career, 'school', nullif(m.m_school_2, '해당없음'), 'major', nullif(m.m_major_1, '해당없음'),
        'area', m.m_introduction, 'days', m.m_lesson_days, 'status', m.m_status,
        'verified', coalesce(m.m_verified, false),
        'token', c.token, 'deposit_token', c.deposit_token,
        'response', c.response, 'avail_days', c.avail_days, 'avail_note', c.avail_note,
        'responded_at', c.responded_at, 'sent_at', c.sent_at,
        'selected', c.selected, 'deposit_status', c.deposit_status,
        'consult_date', c.consult_date, 'first_lesson_date', c.first_lesson_date,
        'monthly_fee', c.monthly_fee, 'fee_total', c.fee_total, 'fee_remaining', c.fee_remaining,
        'report_at', c.report_at
      ) order by c.selected desc, c.responded_at desc nulls last, c.created_at)
        from public.ln_match_candidates c join public.t_member m on m.m_user_no = c.teacher_no
       where c.lesson_no = p_lesson_no
    ), '[]'::jsonb),
    'settings', coalesce((select value from public.ln_settings where key = 'match'), '{}'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

revoke all on function public.ln_admin_match_state(int) from public, anon, authenticated;
grant execute on function public.ln_admin_match_state(int) to authenticated, service_role;

select 'S7 ok' as step;
commit;

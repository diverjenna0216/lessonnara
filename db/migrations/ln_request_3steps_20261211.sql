/* =========================================================================
   레슨나라 — 레슨신청 3단계 축소(2026-12-11, v=20261211h) : ln_submit_lesson_request
   -------------------------------------------------------------------------
   제이(@jei338) 님 피클 요청으로 신청서가 5단계 → 3단계로 줄면서 화면에서
   이메일·동반신청·희망레슨장소·레슨형태·학력/수준·레슨목적·학업수준정도·악기보유·
   시작희망시기·희망사항(필수) 항목이 빠졌다.

   · t_bbs_type_formail 은 해당 컬럼이 모두 nullable 이며 NOT NULL 제약이 없다
     (bd_idx·bd_hidden·bd_stage·bd_companion_yn 만 NOT NULL/기본값).
   · 그래서 TABLE 변경은 필요 없고, RPC 내부의 과잉 검증만 푼다.
       - p_content      : 필수 → 선택 (비면 NULL 저장, 4000자 제한은 유지)
       - p_scholarship  : 필수(1~11) → 선택 (값이 오면 범위 검증)
       - p_study_level  : 필수(1~3)  → 선택 (값이 오면 범위 검증)
       - p_hope_place   : 필수 → 선택 (값이 오면 허용 목록 검증)
       - p_lesson_form  : 필수 → 선택 (값이 오면 허용 목록 검증)
     이름·연락처·성별·출생연도·과목·레슨횟수·희망요일·희망 레슨시간 등
     새 3단계에서도 필수인 항목의 검증은 그대로 둔다.

   · 기존 과거 데이터는 건드리지 않는다(UPDATE/DELETE 없음).
   · 롤백: db/migrations/ln_request_3steps_20261211_rollback.sql
   ========================================================================= */
begin;

set local lock_timeout = '15s';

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

revoke all on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text,boolean,text) from public;
grant execute on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text,boolean,text) to anon, authenticated;

/* 검증 — 함수는 1개(오버로드 없음), 선택 필드는 NULL 로 들어갈 수 있어야 한다 */
do $$
declare
  v_cnt int;
  v_src text;
begin
  select count(*) into v_cnt from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'ln_submit_lesson_request';
  if v_cnt <> 1 then
    raise exception 'ln_submit_lesson_request 함수가 %개 존재합니다.', v_cnt;
  end if;

  select prosrc into v_src from pg_proc
   where proname = 'ln_submit_lesson_request' and pronamespace = 'public'::regnamespace
   limit 1;
  if v_src like '%if p_scholarship is null or%' then
    raise exception 'p_scholarship 필수 검증이 남아 있습니다.';
  end if;
  if position('v_content text := nullif' in v_src) = 0 then
    raise exception '희망사항 선택 처리(v_content)가 적용되지 않았습니다.';
  end if;
end $$;

commit;

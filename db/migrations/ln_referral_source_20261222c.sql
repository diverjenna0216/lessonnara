/* =========================================================================
   레슨나라 — 레슨 신청 유입 경로(선택) (2026-12-22, v=20261222c)
   -------------------------------------------------------------------------
   제이(@jei338) 님 개인 비서 요청.

   1) t_bbs_type_formail 에 bd_referral_source text (nullable, 기존 행 NULL) 추가
      · 값: '네이버 검색' | '네이버 블로그' | '인스타그램' | '당근마켓' | '지인 추천' |
            '구글 검색' | '카페·커뮤니티' | '기타' | '기타: <직접 입력 1~60자>'
      · 관리자(#/admin) 레슨 신청 상세·목록·집계에서만 보여 준다. 공개 뷰·공개 화면·
        선생님 응답 화면·알림톡·메일에는 절대 내보내지 않는다.
   2) ln_submit_lesson_request 마지막에 optional 파라미터
      p_referral_source text DEFAULT NULL 추가
      · 인자 목록이 바뀌므로(postgres 는 CREATE OR REPLACE 로 인자 추가 불가) 기존 함수를
        트랜잭션 안에서 DROP 후 새 시그니처로 CREATE 한다. 다른 오버로드가 생기지 않도록
        DO 블록에서 이 함수의 모든 변형을 지운 뒤 만든다.
      · p_referral_source 를 보내지 않아도(기존 신청 폼) 그대로 동작한다.
      · 기존 행은 건드리지 않는다(UPDATE/DELETE 없음, 테스트 행 삽입 0건).
   롤백: db/migrations/ln_referral_source_20261222c_rollback.sql
   ========================================================================= */
begin;

set local lock_timeout = '15s';

alter table public.t_bbs_type_formail
  add column if not exists bd_referral_source text;

comment on column public.t_bbs_type_formail.bd_referral_source is
  '레슨 신청 유입 경로(선택, 관리자 전용): 네이버 검색/네이버 블로그/인스타그램/당근마켓/지인 추천/구글 검색/카페·커뮤니티/기타(: 직접입력)';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_bbs_type_formail_bd_referral_source_chk') then
    alter table public.t_bbs_type_formail
      add constraint t_bbs_type_formail_bd_referral_source_chk
      check (bd_referral_source is null
             or bd_referral_source = any (array['네이버 검색','네이버 블로그','인스타그램','당근마켓','지인 추천','구글 검색','카페·커뮤니티','기타']::text[])
             or bd_referral_source ~ '^기타: .{1,60}$');
  end if;
end $$;

/* 인자 목록이 바뀌므로 기존 ln_submit_lesson_request(모든 변형)를 지우고 새로 만든다 */
do $$
declare v_oid oid;
begin
  for v_oid in
    select p.oid from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = 'ln_submit_lesson_request'
  loop
    execute format('drop function %s', v_oid::regprocedure);
  end loop;
end $$;

CREATE OR REPLACE FUNCTION public.ln_submit_lesson_request(p_name text, p_sex integer, p_birth_year text, p_phone text, p_kakao text, p_post1 text, p_addr1 text, p_addr2 text, p_email text, p_scholarship integer, p_purpose integer, p_subject1 integer, p_kind1 integer, p_subject2 integer, p_kind2 integer, p_hope_place text, p_hope_place_etc text, p_lesson_form text, p_lesson_cnt integer, p_lesson_min integer, p_start_type integer, p_start_hour integer, p_end_type integer, p_end_hour integer, p_hope_day text, p_study_level integer, p_contact_time text, p_content text, p_subject_name1 text, p_subject_name2 text, p_inst_owned text DEFAULT NULL::text, p_start_when text DEFAULT NULL::text, p_companion_yn boolean DEFAULT false, p_companion_note text DEFAULT NULL::text, p_referral_source text DEFAULT NULL::text)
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
  /* 2026-12-22(v=20261222c) 레슨 신청 유입 경로(선택) — '기타: 상세' 형식 허용 */
  v_referral text := nullif(btrim(coalesce(p_referral_source, '')), '');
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
  /* 유입 경로(선택) — 비어 있으면 NULL. 허용된 선택지 8개 또는 '기타: 직접입력(1~60자)'만 저장 */
  if v_referral is not null and (
       length(v_referral) > 70
       or not (v_referral = any (array['네이버 검색','네이버 블로그','인스타그램','당근마켓','지인 추천','구글 검색','카페·커뮤니티','기타']::text[])
               or v_referral ~ '^기타: .{1,60}$')
     ) then
    raise exception '유입 경로를 확인해주세요.';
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
    bd_contact_time, bd_kakao_id, bd_inst_owned, bd_start_when, bd_companion_yn, bd_companion_note, bd_referral_source, bd_stage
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
    v_inst, v_when, v_companion, v_companion_note, v_referral, '신규문의'
  );
  return v_idx;
end;
$function$;

revoke all on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text,boolean,text,text) from public;
grant execute on function public.ln_submit_lesson_request(text,int,text,text,text,text,text,text,text,int,int,int,int,int,int,text,text,text,int,int,int,int,int,int,text,int,text,text,text,text,text,text,boolean,text,text) to anon, authenticated;

/* 검증 — 함수는 1개(오버로드 없음), 새 옵션 인자·컬럼 반영 확인 (테스트 행 삽입 없음) */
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
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'ln_submit_lesson_request'
       and 'p_referral_source' = any (p.proargnames)
  ) then
    raise exception 'p_referral_source 인자가 없습니다.';
  end if;
  select prosrc into v_src from pg_proc
   where proname = 'ln_submit_lesson_request' and pronamespace = 'public'::regnamespace
   limit 1;
  if position('bd_referral_source' in v_src) = 0 or position('v_referral' in v_src) = 0 then
    raise exception '유입 경로 저장(v_referral)이 적용되지 않았습니다.';
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 't_bbs_type_formail' and column_name = 'bd_referral_source'
  ) then
    raise exception 'bd_referral_source 컬럼이 없습니다.';
  end if;
end $$;

commit;

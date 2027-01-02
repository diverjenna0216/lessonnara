-- ============================================================================
-- 레슨나라 — 신청 완료 화면 ‘추가 상담 정보’ 저장 (2027-01-02, v=20270102a)
--   ① additive 컬럼 3개(t_bbs_type_formail) — 기존 행·기존 컬럼 동작 불변
--        bd_extra_token    text         접수 응답(ln_submit_lesson_request)이 돌려주는 1회성 토큰(64자리 hex)
--        bd_extra_info     jsonb        완료 화면에서 고른 추가 상담 정보(아래 6개 키만)
--        bd_extra_info_at  timestamptz  마지막 저장 시각
--   ② public.ln_save_lesson_extra_info(p_lesson_no, p_token, p_payload)
--        · 그 접수 건에 발급된 토큰과 정확히 같을 때만 저장(SECURITY DEFINER, anon 호출 허용)
--        · 토큰 없음/틀림 → SQLSTATE 42501 ‘접수 정보를 확인할 수 없습니다…’ (다른 건 덮어쓰기 불가)
--        · 허용 키: experience · timing · owned · gender · place · memo
--            experience : 처음이에요 | 1년 미만(초급) | 1~2년 이상(중급) | 3년 이상 | 어릴 때 배움
--            timing     : 최대한 빨리 | 다음 달부터 | 상담 후 결정
--            owned      : 가지고 있어요 | 구매 예정 | 상담 후 결정
--            gender     : 상관없어요 | 여성 선호 | 남성 선호
--            place      : 선생님 방문(우리 집) | 선생님 작업실·학원 | 상담 후 결정
--            memo       : 자유 입력 300자 이내
--          payload 에 있는 키만 반영(없는 키는 보존), 빈 문자열이면 그 항목을 비운다 → 일부만 골라도 저장 가능
-- ============================================================================
alter table public.t_bbs_type_formail
  add column if not exists bd_extra_token text,
  add column if not exists bd_extra_info jsonb,
  add column if not exists bd_extra_info_at timestamptz;

comment on column public.t_bbs_type_formail.bd_extra_token is '2027-01-02 추가 상담 정보 저장용 접수 토큰 (ln_submit_lesson_request가 발급 → ln_save_lesson_extra_info가 검증)';
comment on column public.t_bbs_type_formail.bd_extra_info is '2027-01-02 신청 완료 화면에서 입력한 추가 상담 정보(경험·시작 시기·악기 보유·선생님 성별 선호·방문 여부·메모)';
comment on column public.t_bbs_type_formail.bd_extra_info_at is '2027-01-02 추가 상담 정보 마지막 저장 시각';

create or replace function public.ln_save_lesson_extra_info(
  p_lesson_no integer,
  p_token text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_row record;
  v_cur jsonb := '{}'::jsonb;
  v_val text;
  v_any boolean := false;
  v_now timestamptz := now();
begin
  if p_lesson_no is null or p_lesson_no <= 0 then
    raise exception '접수번호를 확인해주세요.';
  end if;
  if jsonb_typeof(v_payload) <> 'object' then
    raise exception '저장할 내용을 확인해주세요.';
  end if;
  if length(v_token) < 16 then
    raise exception '접수 정보를 확인할 수 없습니다. 신청을 완료한 화면에서만 저장할 수 있습니다.' using errcode = '42501';
  end if;

  select bd_idx, bd_extra_token, bd_extra_info
    into v_row
    from public.t_bbs_type_formail
   where bd_idx = p_lesson_no
   for update;
  if not found then
    /* 없는 번호와 토큰 불일치를 같은 문구·같은 코드로 돌려준다(접수번호 탐색 방지) */
    raise exception '접수 정보를 확인할 수 없습니다. 신청을 완료한 화면에서만 저장할 수 있습니다.' using errcode = '42501';
  end if;
  if v_row.bd_extra_token is null or v_row.bd_extra_token <> v_token then
    raise exception '접수 정보를 확인할 수 없습니다. 신청을 완료한 화면에서만 저장할 수 있습니다.' using errcode = '42501';
  end if;

  v_cur := case when jsonb_typeof(v_row.bd_extra_info) = 'object' then v_row.bd_extra_info else '{}'::jsonb end;

  /* 악기 경험 */
  if v_payload ? 'experience' then
    v_any := true;
    v_val := nullif(btrim(coalesce(v_payload ->> 'experience', '')), '');
    if v_val is null then
      v_cur := v_cur - 'experience';
    elsif v_val = any (array['처음이에요', '1년 미만(초급)', '1~2년 이상(중급)', '3년 이상', '어릴 때 배움']::text[]) then
      v_cur := v_cur || jsonb_build_object('experience', v_val);
    else
      raise exception '악기 경험 선택지를 확인해주세요.';
    end if;
  end if;

  /* 희망 시작 시기 */
  if v_payload ? 'timing' then
    v_any := true;
    v_val := nullif(btrim(coalesce(v_payload ->> 'timing', '')), '');
    if v_val is null then
      v_cur := v_cur - 'timing';
    elsif v_val = any (array['최대한 빨리', '다음 달부터', '상담 후 결정']::text[]) then
      v_cur := v_cur || jsonb_build_object('timing', v_val);
    else
      raise exception '희망 시작 시기 선택지를 확인해주세요.';
    end if;
  end if;

  /* 악기 보유 여부 */
  if v_payload ? 'owned' then
    v_any := true;
    v_val := nullif(btrim(coalesce(v_payload ->> 'owned', '')), '');
    if v_val is null then
      v_cur := v_cur - 'owned';
    elsif v_val = any (array['가지고 있어요', '구매 예정', '상담 후 결정']::text[]) then
      v_cur := v_cur || jsonb_build_object('owned', v_val);
    else
      raise exception '악기 보유 여부 선택지를 확인해주세요.';
    end if;
  end if;

  /* 선생님 성별 선호 */
  if v_payload ? 'gender' then
    v_any := true;
    v_val := nullif(btrim(coalesce(v_payload ->> 'gender', '')), '');
    if v_val is null then
      v_cur := v_cur - 'gender';
    elsif v_val = any (array['상관없어요', '여성 선호', '남성 선호']::text[]) then
      v_cur := v_cur || jsonb_build_object('gender', v_val);
    else
      raise exception '선생님 성별 선호 선택지를 확인해주세요.';
    end if;
  end if;

  /* 방문 여부 */
  if v_payload ? 'place' then
    v_any := true;
    v_val := nullif(btrim(coalesce(v_payload ->> 'place', '')), '');
    if v_val is null then
      v_cur := v_cur - 'place';
    elsif v_val = any (array['선생님 방문(우리 집)', '선생님 작업실·학원', '상담 후 결정']::text[]) then
      v_cur := v_cur || jsonb_build_object('place', v_val);
    else
      raise exception '방문 여부 선택지를 확인해주세요.';
    end if;
  end if;

  /* 레슨 목적·메모 (선택, 300자) */
  if v_payload ? 'memo' then
    v_any := true;
    v_val := nullif(btrim(coalesce(v_payload ->> 'memo', '')), '');
    if v_val is null then
      v_cur := v_cur - 'memo';
    elsif length(v_val) > 300 then
      raise exception '메모는 300자 이내로 적어주세요.';
    else
      v_cur := v_cur || jsonb_build_object('memo', v_val);
    end if;
  end if;

  if not v_any then
    raise exception '저장할 항목이 없습니다. 하나 이상 선택해 주세요.';
  end if;

  update public.t_bbs_type_formail
     set bd_extra_info = v_cur,
         bd_extra_info_at = v_now
   where bd_idx = p_lesson_no
     and bd_extra_token = v_token;

  return jsonb_build_object(
    'ok', true,
    'lesson_no', p_lesson_no,
    'extra', v_cur,
    'updated_at', v_now
  );
end;
$function$;

revoke all on function public.ln_save_lesson_extra_info(integer, text, jsonb) from public;
grant execute on function public.ln_save_lesson_extra_info(integer, text, jsonb) to anon;
grant execute on function public.ln_save_lesson_extra_info(integer, text, jsonb) to authenticated;
-- ln_submit_lesson_request: 반환을 jsonb {ok, lesson_no, extra_token} 로 변경(토큰은 bd_extra_token 에 저장)
drop function if exists public.ln_submit_lesson_request(text,integer,text,text,text,text,text,text,text,integer,integer,integer,integer,integer,integer,text,text,text,integer,integer,integer,integer,integer,integer,text,integer,text,text,text,text,text,text,boolean,text,text);

CREATE OR REPLACE FUNCTION public.ln_submit_lesson_request(p_name text, p_sex integer, p_birth_year text, p_phone text, p_kakao text, p_post1 text, p_addr1 text, p_addr2 text, p_email text, p_scholarship integer, p_purpose integer, p_subject1 integer, p_kind1 integer, p_subject2 integer, p_kind2 integer, p_hope_place text, p_hope_place_etc text, p_lesson_form text, p_lesson_cnt integer, p_lesson_min integer, p_start_type integer, p_start_hour integer, p_end_type integer, p_end_hour integer, p_hope_day text, p_study_level integer, p_contact_time text, p_content text, p_subject_name1 text, p_subject_name2 text, p_inst_owned text DEFAULT NULL::text, p_start_when text DEFAULT NULL::text, p_companion_yn boolean DEFAULT false, p_companion_note text DEFAULT NULL::text, p_referral_source text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_idx int;
  /* 2027-01-02 추가 상담 정보(완료 화면) 저장용 1회성 토큰 — 접수 응답으로만 돌려준다 */
  v_extra_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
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
    bd_contact_time, bd_kakao_id, bd_inst_owned, bd_start_when, bd_companion_yn, bd_companion_note, bd_referral_source, bd_stage, bd_extra_token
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
    v_inst, v_when, v_companion, v_companion_note, v_referral, '신규문의', v_extra_token
  );
  return jsonb_build_object('ok', true, 'lesson_no', v_idx, 'extra_token', v_extra_token);
end;
$function$;

revoke all on function public.ln_submit_lesson_request(text,integer,text,text,text,text,text,text,text,integer,integer,integer,integer,integer,integer,text,text,text,integer,integer,integer,integer,integer,integer,text,integer,text,text,text,text,text,text,boolean,text,text) from public;
grant execute on function public.ln_submit_lesson_request(text,integer,text,text,text,text,text,text,text,integer,integer,integer,integer,integer,integer,text,text,text,integer,integer,integer,integer,integer,integer,text,integer,text,text,text,text,text,text,boolean,text,text) to anon;
grant execute on function public.ln_submit_lesson_request(text,integer,text,text,text,text,text,text,text,integer,integer,integer,integer,integer,integer,text,text,text,integer,integer,integer,integer,integer,integer,text,integer,text,text,text,text,text,text,boolean,text,text) to authenticated;

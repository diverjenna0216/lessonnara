/* ============================================================
   레슨나라 — 프로필 현행화 본인확인 게이트 롤백 (2026-12-09)
   ------------------------------------------------------------
   ln_profile_gate_20261209.sql 적용 직전의 라이브 함수 정의로 되돌린다.
   (pg_get_functiondef 로 2026-12-09 09:5x 적용 전에 읽어 둔 정의 그대로)

   · ln_profile_get(p_token)                       — 1개 인자로 복귀
   · ln_profile_update(p_token, p_action, p_payload) — 3개 인자로 복귀
   · ln_admin_profile_token(integer)               — 게이트 상태 필드 없는 원래 응답
   · ln_admin_profile_unlock(integer) / ln_profile_gate(...) 삭제
   · ln_teacher_tokens 의 gate_* 컬럼 삭제
     (gate_fail_count 등은 이 기능 전용이므로 함께 지운다. 다른 데이터는 건드리지 않는다.)

   이미 저장된 선생님 데이터·토큰은 그대로 둔다. 잠금 상태만 사라진다.
   ============================================================ */

begin;

drop function if exists public.ln_profile_get(text, text, text);
drop function if exists public.ln_profile_update(text, text, jsonb, text, text);
drop function if exists public.ln_admin_profile_unlock(integer);
drop function if exists public.ln_admin_profile_token(integer);

CREATE OR REPLACE FUNCTION public.ln_profile_get(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
revoke all on function public.ln_profile_get(text) from public;
grant execute on function public.ln_profile_get(text) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ln_profile_update(p_token text, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  v_school text;
  v_major text;
  v_grad_school text;
  v_grad_major text;
  v_birth_year text;
  v_birth_month text;
  v_birth_day text;
  v_birth_set boolean := false;
  v_birth_op text;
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
  return public.ln_profile_get(v_token);
end;
$function$;
revoke all on function public.ln_profile_update(text, text, jsonb) from public;
grant execute on function public.ln_profile_update(text, text, jsonb) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ln_admin_profile_token(p_teacher_no integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  m record;
  v_token text;
begin
  perform public.ln_assert_admin();
  select * into m from public.t_member where m_user_no = p_teacher_no;
  if not found then raise exception '선생님을 찾을 수 없습니다.'; end if;

  select token into v_token from public.ln_teacher_tokens
   where teacher_no = p_teacher_no and kind = 'profile' and not revoked limit 1;
  if v_token is null then
    insert into public.ln_teacher_tokens (teacher_no, kind) values (p_teacher_no, 'profile')
    returning token into v_token;
  end if;

  return jsonb_build_object(
    'teacher_no', p_teacher_no, 'name', m.m_name, 'masked', public.ln_mask_name(m.m_name),
    'phone', nullif(btrim(concat_ws('-', m.m_cell_1, m.m_cell_2, m.m_cell_3)), ''),
    'status', m.m_status, 'token', v_token
  );
end;
$function$;
revoke all on function public.ln_admin_profile_token(integer) from public;
grant execute on function public.ln_admin_profile_token(integer) to authenticated, service_role;

revoke all on function public.ln_profile_gate(text, text, text) from public;
revoke all on function public.ln_profile_gate(text, text, text) from anon;
revoke all on function public.ln_profile_gate(text, text, text) from authenticated;
drop function if exists public.ln_profile_gate(text, text, text);

alter table public.ln_teacher_tokens
  drop column if exists gate_fail_count,
  drop column if exists gate_locked_until,
  drop column if exists gate_last_fail_at,
  drop column if exists gate_last_ok_at;

commit;

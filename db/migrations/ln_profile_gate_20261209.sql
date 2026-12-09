/* ============================================================
   레슨나라 — 선생님 프로필 현행화 링크 본인확인(성함 + 출생연도) 게이트 (2026-12-09)
   ------------------------------------------------------------
   제이(@jei338) 님 확정 요청 (2026-12-09):
     · 옛 사이트(오케이토마토) 선생님 2,185명에게 #/profile-update?token=... 링크를
       문자로 보내는데, 번호가 바뀐 사람에게 가면 링크를 받은 제3자가 그 선생님의
       개인정보를 그대로 보게 되는 문제.
     · 성함 + 출생연도(4자리) 확인을 통과해야만 프로필을 내려주고 저장할 수 있게 한다.
       (UI 가림만으로는 토큰으로 RPC 직접 호출 시 우회되므로 서버에서 차단)
     · 5회 오입력 시 해당 링크 30분 잠금(정답이어도 거부), 관리자 해제 가능.

   바뀌는 것
   1) ln_teacher_tokens 에 본인확인 시도·잠금 상태 컬럼 추가
   2) ln_profile_gate(p_token, p_name, p_birth_year)  — 검사·시도 카운트·잠금 (내부용)
   3) ln_profile_get(p_token, p_name DEFAULT null, p_birth_year DEFAULT null)
      - 통과 전에는 { ok:false, gated:true, ... } 최소 응답만 (실명·연락처·이메일·
        카톡ID·학력·경력·지역 등 일절 미포함)
      - 통과하면 기존과 같은 프로필 JSON (단, 화면에서 쓰지 않는 email·kakao 제거)
   4) ln_profile_update(..., p_name DEFAULT null, p_birth_year DEFAULT null)
      - profile 링크(kind='profile')의 모든 쓰기(activate·verify·rest·leave)는
        같은 본인확인을 통과해야 실행. 인증 전용 링크(kind<>'profile')의 verify 는
        기존과 동일(개인정보를 내려주지 않는 신청 접수만).
   5) ln_admin_profile_token — 잠금 상태·출생연도 유무를 관리자 화면에 함께 전달
   6) ln_admin_profile_unlock(p_teacher_no) — 관리자가 잠금 해제

   기존 호출 호환성
   - 파라미터가 늘어난 시그니처를 만들기 위해 함수를 drop 후 재생성한다(트랜잭션 안).
   - p_name/p_birth_year 는 DEFAULT null 이므로 예전처럼 토큰만 넘기면 '게이트 응답'이
     돌아온다(개인정보 없음) — 즉 구버전 호출은 자동으로 차단된다.

   ※ 같은 날짜의 _rollback.sql 로 적용 직전 정의로 되돌릴 수 있다.
   ============================================================ */

begin;

-- 1) 토큰별 본인확인 시도·잠금 상태
alter table public.ln_teacher_tokens
  add column if not exists gate_fail_count integer not null default 0,
  add column if not exists gate_locked_until timestamptz,
  add column if not exists gate_last_fail_at timestamptz,
  add column if not exists gate_last_ok_at timestamptz;

comment on column public.ln_teacher_tokens.gate_fail_count is '본인확인(성함+출생연도) 연속 오입력 횟수. 5회면 gate_locked_until 까지 잠금';
comment on column public.ln_teacher_tokens.gate_locked_until is '본인확인 잠금 만료 시각(이 시각 전에는 정답이어도 거부)';
comment on column public.ln_teacher_tokens.gate_last_fail_at is '마지막 본인확인 오입력 시각';
comment on column public.ln_teacher_tokens.gate_last_ok_at is '마지막 본인확인 통과 시각';

-- 2) 본인확인 검사 (내부용 — anon 에게 직접 실행 권한을 주지 않는다)
create or replace function public.ln_profile_gate(p_token text, p_name text, p_birth_year text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_max_fail constant integer := 5;
  v_lock_minutes constant integer := 30;
  v_token text := btrim(coalesce(p_token, ''));
  tk record;
  t record;
  v_want_name text;
  v_want_year text;
  v_name text;
  v_year text;
  v_fail integer;
  v_left integer;
begin
  select * into tk from public.ln_teacher_tokens
   where token = v_token and not revoked limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'gated', true, 'reason', 'token',
      'message', '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.');
  end if;
  select * into t from public.t_member where m_user_no = tk.teacher_no;
  if not found then
    return jsonb_build_object('ok', false, 'gated', true, 'reason', 'token',
      'message', '선생님 정보를 찾을 수 없습니다.');
  end if;

  /* 비교용 정규화 — 공백·''선생님'' 제거, 영문 소문자 */
  v_want_name := lower(regexp_replace(regexp_replace(coalesce(t.m_name, ''), '선생님', '', 'g'), '\s', '', 'g'));
  v_want_year := nullif(regexp_replace(coalesce(t.m_birth_year, ''), '[^0-9]', '', 'g'), '');

  /* 잠금 중이면 정답이어도 거부 */
  if tk.gate_locked_until is not null then
    if tk.gate_locked_until > now() then
      v_left := greatest(1, (ceil(extract(epoch from (tk.gate_locked_until - now())) / 60.0))::int);
      return jsonb_build_object('ok', false, 'gated', true, 'locked', true,
        'retry_after_minutes', v_left,
        'locked_until', tk.gate_locked_until,
        'has_birth_year', v_want_year is not null,
        'message', format('본인 확인을 %s회 틀려 이 링크가 잠시 잠겼습니다. 약 %s분 뒤에 다시 시도해 주세요. 급하시면 레슨나라로 연락 주시면 바로 풀어 드립니다.', v_max_fail, v_left));
    end if;
    /* 잠금 기간이 지났으면 새로 5회 기회를 준다 */
    update public.ln_teacher_tokens
       set gate_fail_count = 0, gate_locked_until = null
     where token = v_token;
    tk.gate_fail_count := 0;
    tk.gate_locked_until := null;
  end if;

  v_name := lower(regexp_replace(regexp_replace(coalesce(p_name, ''), '선생님', '', 'g'), '\s', '', 'g'));
  v_year := nullif(regexp_replace(coalesce(p_birth_year, ''), '[^0-9]', '', 'g'), '');

  /* 값이 비어 있으면 시도 횟수를 세지 않고 입력만 요청 (개인정보는 어떤 경우에도 미반환) */
  if v_name = '' then
    return jsonb_build_object('ok', false, 'gated', true, 'need', 'name',
      'remaining', greatest(v_max_fail - coalesce(tk.gate_fail_count, 0), 0),
      'has_birth_year', v_want_year is not null,
      'message', '성함을 입력해 주세요.');
  end if;
  if v_want_year is not null and v_year is null then
    return jsonb_build_object('ok', false, 'gated', true, 'need', 'birth_year',
      'remaining', greatest(v_max_fail - coalesce(tk.gate_fail_count, 0), 0),
      'has_birth_year', true,
      'message', '출생연도 4자리를 입력해 주세요.');
  end if;

  if v_name <> v_want_name
     or (v_want_year is not null and v_year <> v_want_year) then
    v_fail := coalesce(tk.gate_fail_count, 0) + 1;
    if v_fail >= v_max_fail then
      update public.ln_teacher_tokens
         set gate_fail_count = v_fail,
             gate_locked_until = now() + make_interval(mins => v_lock_minutes),
             gate_last_fail_at = now()
       where token = v_token;
      return jsonb_build_object('ok', false, 'gated', true, 'locked', true,
        'retry_after_minutes', v_lock_minutes,
        'has_birth_year', v_want_year is not null,
        'message', format('본인 확인을 %s회 틀려 이 링크가 %s분 동안 잠깁니다. 잠시 뒤에 다시 시도해 주시거나, 급하시면 레슨나라로 연락 주세요.', v_max_fail, v_lock_minutes));
    end if;
    update public.ln_teacher_tokens
       set gate_fail_count = v_fail, gate_last_fail_at = now()
     where token = v_token;
    return jsonb_build_object('ok', false, 'gated', true, 'fail', true,
      'remaining', v_max_fail - v_fail,
      'has_birth_year', v_want_year is not null,
      'message', format('성함 또는 출생연도가 일치하지 않습니다. %s회 더 틀리면 이 링크가 잠깁니다.', v_max_fail - v_fail));
  end if;

  /* 통과 — 시도 횟수 초기화 */
  update public.ln_teacher_tokens
     set gate_fail_count = 0, gate_locked_until = null, gate_last_ok_at = now(), last_used_at = now()
   where token = v_token;

  return jsonb_build_object('ok', true, 'gated', false, 'teacher_no', t.m_user_no,
    'has_birth_year', v_want_year is not null);
end;
$function$;

revoke all on function public.ln_profile_gate(text, text, text) from public;
revoke all on function public.ln_profile_gate(text, text, text) from anon;
revoke all on function public.ln_profile_gate(text, text, text) from authenticated;

-- 3) ln_profile_get — 본인확인 게이트 추가 (email·kakao 는 화면에서 쓰지 않아 응답에서 제외)
drop function if exists public.ln_profile_get(text);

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

revoke all on function public.ln_profile_get(text, text, text) from public;
grant execute on function public.ln_profile_get(text, text, text) to anon, authenticated, service_role;

-- 4) ln_profile_update — profile 링크의 모든 쓰기는 본인확인을 통과해야 실행
drop function if exists public.ln_profile_update(text, text, jsonb);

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
  return public.ln_profile_get(v_token, p_name, p_birth_year);
end;
$function$;

revoke all on function public.ln_profile_update(text, text, jsonb, text, text) from public;
grant execute on function public.ln_profile_update(text, text, jsonb, text, text) to anon, authenticated, service_role;

-- 5) 관리자: 현행화 링크 상태(잠금·출생연도 유무) 함께 전달
drop function if exists public.ln_admin_profile_token(integer);

CREATE OR REPLACE FUNCTION public.ln_admin_profile_token(p_teacher_no integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  m record;
  v_token text;
  v_fail integer := 0;
  v_locked timestamptz;
  v_last_fail timestamptz;
begin
  perform public.ln_assert_admin();
  select * into m from public.t_member where m_user_no = p_teacher_no;
  if not found then raise exception '선생님을 찾을 수 없습니다.'; end if;

  select token, gate_fail_count, gate_locked_until, gate_last_fail_at
    into v_token, v_fail, v_locked, v_last_fail
    from public.ln_teacher_tokens
   where teacher_no = p_teacher_no and kind = 'profile' and not revoked limit 1;
  if v_token is null then
    insert into public.ln_teacher_tokens (teacher_no, kind) values (p_teacher_no, 'profile')
    returning token into v_token;
    v_fail := 0; v_locked := null; v_last_fail := null;
  end if;

  return jsonb_build_object(
    'teacher_no', p_teacher_no, 'name', m.m_name, 'masked', public.ln_mask_name(m.m_name),
    'phone', nullif(btrim(concat_ws('-', m.m_cell_1, m.m_cell_2, m.m_cell_3)), ''),
    'status', m.m_status, 'token', v_token,
    'has_birth_year', nullif(regexp_replace(coalesce(m.m_birth_year, ''), '[^0-9]', '', 'g'), '') is not null,
    'birth_year', nullif(btrim(m.m_birth_year), ''),
    'gate_fail_count', coalesce(v_fail, 0),
    'gate_locked', (v_locked is not null and v_locked > now()),
    'gate_locked_until', v_locked,
    'gate_last_fail_at', v_last_fail
  );
end;
$function$;

revoke all on function public.ln_admin_profile_token(integer) from public;
grant execute on function public.ln_admin_profile_token(integer) to authenticated, service_role;

-- 6) 관리자: 본인확인 잠금 해제 (횟수 0으로 초기화)
create or replace function public.ln_admin_profile_unlock(p_teacher_no integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_n integer := 0;
begin
  perform public.ln_assert_admin();
  update public.ln_teacher_tokens
     set gate_fail_count = 0, gate_locked_until = null
   where teacher_no = p_teacher_no and kind = 'profile' and not revoked;
  get diagnostics v_n = row_count;
  insert into public.ln_teacher_logs (teacher_no, action, note)
    values (p_teacher_no, '현행화 링크 본인확인 잠금 해제', '관리자 해제 (' || v_n || '개 링크)');
  return jsonb_build_object('ok', true, 'unlocked', v_n);
end;
$function$;

revoke all on function public.ln_admin_profile_unlock(integer) from public;
grant execute on function public.ln_admin_profile_unlock(integer) to authenticated, service_role;

commit;

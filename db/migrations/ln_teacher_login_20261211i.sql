-- =============================================================================
-- 레슨나라 2026-12-11i — 고아댓글 번호 충돌 수정 · 공개 이름 1글자 마스킹 ·
--                       선생님 이름+휴대폰 로그인(세션) · 세션 기반 웹 지원
-- 제이(@jei338) 실사이트 테스트(v=20261211h) 피드백 반영
-- 적용 순서: 이 파일 전체를 한 트랜잭션으로 실행 (begin ... commit)
-- 되돌리기: ln_teacher_login_20261211i_rollback.sql
-- =============================================================================
begin;

-- -----------------------------------------------------------------------------
-- 1) 레슨 번호 발급 — 과거 댓글(t_bbs_comment)과 절대 겹치지 않게
--    기존: max(t_bbs_type_formail.bd_idx)+1 → 댓글만 남은 2017년 글 번호(1656~3197)와 충돌
--    수정: greatest(글 최대, 댓글 최대)+1  (advisory lock 은 호출부에서 유지)
-- -----------------------------------------------------------------------------
create or replace function public.ln_next_lesson_no()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_idx int;
begin
  perform pg_advisory_xact_lock(872311);
  select greatest(
           coalesce((select max(bd_idx) from public.t_bbs_type_formail), 0),
           coalesce((select max(bd_idx) from public.t_bbs_comment where bm_bbs_code = 8), 0)
         ) + 1
    into v_idx;
  return v_idx;
end;
$function$;
revoke all on function public.ln_next_lesson_no() from public;

-- -----------------------------------------------------------------------------
-- 2) 공개 이름 마스킹 — 성 1자 + '*'  (2자: 홍*, 3자 이상: 홍*동 / 홍*순)
--    관리자 화면은 실명을 그대로 쓰고, 공개 뷰(public_*)만 이 함수를 쓴다.
-- -----------------------------------------------------------------------------
create or replace function public.ln_mask_name(p_name text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select case
           when coalesce(btrim(p_name), '') = '' then 'OO'
           else left(btrim(p_name), 1) || '*' ||
                case when char_length(btrim(p_name)) >= 3 and right(btrim(p_name), 1) ~ '[가-힣A-Za-z]'
                     then right(btrim(p_name), 1) else '' end
         end
$function$;
/* 공개 뷰(public_teachers_view·public_lessons_view)가 anon 권한으로 이 함수를 평가하므로
   실행 권한을 anon·authenticated 에게 반드시 남긴다. (회수하면 공개 목록이 401) */
revoke all on function public.ln_mask_name(text) from public;
grant execute on function public.ln_mask_name(text) to anon, authenticated;

-- 공개 선생님 뷰 — 이름 마스킹만 새 규칙으로 (컬럼·순서·타입 동일)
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
            ln_mask_name(t.m_name) AS name_masked,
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

-- 공개 레슨 뷰 — 신청자 이름 마스킹만 새 규칙으로
create or replace view public.public_lessons_view as
 SELECT bd_idx AS lesson_no,
    ln_mask_name(bd_writer) AS writer_masked,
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

-- -----------------------------------------------------------------------------
-- 3) 선생님 로그인 세션 — 이름 + 휴대폰 번호 확인 후 토큰 발급
--    · 테이블은 anon/authenticated 직접 접근 불가(RLS + 권한 회수), RPC 로만 다룬다
--    · 비밀번호(PIN) 없이 로그인하고, 지원 수정·삭제는 이 토큰으로 본인 확인
-- -----------------------------------------------------------------------------
create table if not exists public.ln_teacher_sessions (
  token         text primary key,
  teacher_no    integer not null,
  name_at_login text,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '90 days'),
  revoked_at    timestamptz
);
create index if not exists ln_teacher_sessions_teacher_idx on public.ln_teacher_sessions (teacher_no);
alter table public.ln_teacher_sessions enable row level security;
revoke all on public.ln_teacher_sessions from anon, authenticated;

create table if not exists public.ln_login_attempts (
  phone        text primary key,
  fails        integer not null default 0,
  last_fail_at timestamptz not null default now()
);
alter table public.ln_login_attempts enable row level security;
revoke all on public.ln_login_attempts from anon, authenticated;

/* 로그인 — 이름·휴대폰이 t_member(등록 선생님)와 맞으면 90일 토큰 발급 */
create or replace function public.ln_teacher_login(p_name text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_name   text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', '', 'g');
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_fails  int;
  v_last   timestamptz;
  v_no     int;
  v_mname  text;
  v_verified boolean;
  v_any    boolean := false;
  v_token  text;
begin
  /* 이름은 형식을 강제하지 않는다 — 이관 회원 중 영문·괄호 이름도 있어
     공백만 지운 값이 t_member.m_name 과 같으면 통과시킨다. */
  if length(v_name) < 1 or length(v_name) > 20 then
    return jsonb_build_object('ok', false, 'code', 'name',
      'message', '이름을 입력해 주세요.');
  end if;
  if v_digits !~ '^01[016789][0-9]{7,8}$' then
    return jsonb_build_object('ok', false, 'code', 'phone',
      'message', '휴대폰 번호를 확인해 주세요. (예: 010-0000-0000)');
  end if;

  select fails, last_fail_at into v_fails, v_last
    from public.ln_login_attempts where phone = v_digits;
  if coalesce(v_fails, 0) >= 8 and v_last is not null and v_last > now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'code', 'locked',
      'message', '로그인 시도가 많아 잠시 잠겼습니다. 10분 뒤에 다시 시도해 주세요.');
  end if;

  select m.m_user_no, btrim(m.m_name), coalesce(m.m_verified, false)
    into v_no, v_mname, v_verified
    from public.t_member m
   where m.m_cell_digits = v_digits
     and m.m_subject_1 is not null
     and coalesce(m.ml_code, 30) <> 14
     and coalesce(m.m_status, '') <> '탈퇴요청'
     and coalesce(m.m_school_1, '') <> '탈퇴'
     and regexp_replace(btrim(m.m_name), '\s+', '', 'g') = v_name
   order by (case when coalesce(m.m_lesson_yn, 1) <> 0 then 0 else 1 end), m.m_user_no
   limit 1;

  if v_no is null then
    /* 번호 자체가 등록돼 있지 않은지 확인 — 등록 안내와 이름 불일치를 구분한다 */
    select exists (
      select 1 from public.t_member m
       where m.m_cell_digits = v_digits
         and coalesce(m.ml_code, 30) <> 14
    ) into v_any;

    insert into public.ln_login_attempts (phone, fails, last_fail_at)
      values (v_digits, 1, now())
    on conflict (phone) do update
      set fails = case when public.ln_login_attempts.last_fail_at > now() - interval '10 minutes'
                       then public.ln_login_attempts.fails + 1 else 1 end,
          last_fail_at = now();

    if v_any then
      return jsonb_build_object('ok', false, 'code', 'mismatch',
        'message', '이름과 휴대폰 번호가 맞지 않습니다. 등록할 때 쓴 이름 그대로 입력해 주세요.');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_registered', 'not_registered', true,
      'message', '레슨나라에 등록된 선생님 정보를 찾지 못했습니다.');
  end if;

  delete from public.ln_login_attempts where phone = v_digits;

  /* 만료·로그아웃된 지 오래된 세션은 정리 */
  delete from public.ln_teacher_sessions
   where teacher_no = v_no
     and (revoked_at is not null or expires_at < now() - interval '1 day');

  v_token := replace(gen_random_uuid()::text, '-', '');
  insert into public.ln_teacher_sessions (token, teacher_no, name_at_login)
    values (v_token, v_no, v_name);

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'name', public.ln_mask_name(v_mname),
    'verified', v_verified,
    'expires_in_days', 90
  );
end;
$function$;
revoke all on function public.ln_teacher_login(text, text) from public;
grant execute on function public.ln_teacher_login(text, text) to anon, authenticated;

/* 세션 확인 — 새로고침·다시 방문 때 로그인 유지. 실명 대신 마스킹 이름만 돌려준다 */
create or replace function public.ln_teacher_session(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_no int;
  v_name text;
  v_verified boolean;
begin
  if v_token = '' then
    return jsonb_build_object('ok', false);
  end if;

  select m.m_user_no, btrim(m.m_name), coalesce(m.m_verified, false)
    into v_no, v_name, v_verified
    from public.ln_teacher_sessions s
    join public.t_member m on m.m_user_no = s.teacher_no
   where s.token = v_token
     and s.revoked_at is null
     and s.expires_at > now()
     and coalesce(m.ml_code, 30) <> 14
     and coalesce(m.m_status, '') <> '탈퇴요청';

  if v_no is null then
    return jsonb_build_object('ok', false);
  end if;

  update public.ln_teacher_sessions set last_seen_at = now() where token = v_token;

  return jsonb_build_object('ok', true, 'name', public.ln_mask_name(v_name), 'verified', v_verified);
end;
$function$;
revoke all on function public.ln_teacher_session(text) from public;
grant execute on function public.ln_teacher_session(text) to anon, authenticated;

/* 로그아웃 */
create or replace function public.ln_teacher_logout(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  update public.ln_teacher_sessions
     set revoked_at = now()
   where token = btrim(coalesce(p_token, '')) and revoked_at is null;
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.ln_teacher_logout(text) from public;
grant execute on function public.ln_teacher_logout(text) to anon, authenticated;

/* 세션 → 선생님 정보(내부용) */
create or replace function public.ln_session_teacher(p_token text)
returns table (teacher_no int, m_name text, phone_digits text, phone_display text, verified boolean)
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select m.m_user_no as teacher_no,
         btrim(m.m_name) as m_name,
         coalesce(nullif(m.m_cell_digits, ''),
                  regexp_replace(coalesce(m.m_cell_1, '') || coalesce(m.m_cell_2, '') || coalesce(m.m_cell_3, ''), '[^0-9]', '', 'g')) as phone_digits,
         case when coalesce(m.m_cell_1, '') <> '' and coalesce(m.m_cell_2, '') <> '' and coalesce(m.m_cell_3, '') <> ''
              then concat_ws('-', m.m_cell_1, m.m_cell_2, m.m_cell_3)
              else coalesce(m.m_cell_digits, '') end as phone_display,
         coalesce(m.m_verified, false) as verified
    from public.ln_teacher_sessions s
    join public.t_member m on m.m_user_no = s.teacher_no
   where s.token = btrim(coalesce(p_token, ''))
     and s.revoked_at is null
     and s.expires_at > now()
     and coalesce(m.ml_code, 30) <> 14
     and coalesce(m.m_status, '') <> '탈퇴요청'
   limit 1
$function$;
revoke all on function public.ln_session_teacher(text) from public;

-- -----------------------------------------------------------------------------
-- 4) 세션 기반 웹 지원 — 이름·휴대폰·비밀번호 입력 없이 바로 지원/수정
--    ln_match_candidates 에 apply_source='web' 로 저장 → 기존 실시간 메일 알림
--    트리거(ln_notify_web_apply → notify-new-entry Edge Function)가 그대로 동작한다.
-- -----------------------------------------------------------------------------
create or replace function public.ln_lesson_apply_session(p_lesson_no integer, p_token text, p_days text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_t record;
  v_days text := nullif(btrim(coalesce(p_days, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_hidden boolean;
  v_count int;
  v_verify_token text;
  v_cand public.ln_match_candidates;
  v_dup_phone boolean := false;
begin
  select * into v_t from public.ln_session_teacher(p_token);
  if v_t.teacher_no is null then
    return jsonb_build_object('ok', false, 'expired', true,
      'message', '로그인이 만료되었습니다. 이름과 휴대폰 번호로 다시 로그인해 주세요.');
  end if;

  if p_lesson_no is null then
    raise exception '레슨 번호를 확인해주세요.';
  end if;
  select coalesce(bd_hidden, false) into v_hidden
    from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found or v_hidden then
    raise exception '레슨을 찾을 수 없습니다. 이미 마감되었거나 삭제된 레슨일 수 있습니다.';
  end if;

  if v_days is null then
    raise exception '가능한 요일·시간을 입력해주세요.';
  end if;
  if length(v_days) > 80 then
    raise exception '가능 요일·시간은 80자 이내로 적어주세요.';
  end if;
  if length(coalesce(v_note, '')) > 200 then
    raise exception '한 줄 어필은 200자 이내로 적어주세요.';
  end if;

  select * into v_cand from public.ln_match_candidates
   where lesson_no = p_lesson_no and teacher_no = v_t.teacher_no
   order by created_at desc limit 1;

  if not found then
    /* 같은 번호로 이미 다른 계정명이 지원한 경우(중복) */
    select exists (
      select 1 from public.ln_match_candidates
       where lesson_no = p_lesson_no and apply_phone = v_t.phone_digits
    ) into v_dup_phone;
  end if;

  if v_cand.id is not null then
    if v_cand.selected then
      v_count := public.ln_lesson_apply_count(p_lesson_no);
      return jsonb_build_object('ok', true, 'duplicate', true, 'locked', true, 'count', v_count,
        'days', v_cand.apply_days, 'note', v_cand.apply_note);
    end if;
    update public.ln_match_candidates
       set apply_source = 'web',
           apply_name = v_t.m_name,
           apply_phone = v_t.phone_digits,
           apply_phone_display = v_t.phone_display,
           apply_days = v_days,
           apply_note = v_note,
           avail_days = v_days,
           avail_note = v_note,
           apply_edited_at = now(),
           updated_at = now(),
           responded_at = coalesce(responded_at, now()),
           sent_at = coalesce(sent_at, now())
     where id = v_cand.id;
    v_count := public.ln_lesson_apply_count(p_lesson_no);
    return jsonb_build_object('ok', true, 'duplicate', true, 'updated', true, 'count', v_count,
      'verified', v_t.verified, 'days', v_days, 'note', v_note);
  end if;

  if v_dup_phone then
    v_count := public.ln_lesson_apply_count(p_lesson_no);
    return jsonb_build_object('ok', true, 'duplicate', true, 'count', v_count,
      'verified', v_t.verified);
  end if;

  if (select count(*) from public.ln_match_candidates
       where lesson_no = p_lesson_no and apply_source = 'web') >= 200 then
    raise exception '이 레슨은 지원 접수가 마감되었습니다.';
  end if;

  if not coalesce(v_t.verified, false) then
    v_verify_token := public.ln_verify_token(v_t.teacher_no);
  end if;

  insert into public.ln_match_candidates
    (lesson_no, teacher_no, apply_source, apply_name, apply_phone, apply_phone_display,
     apply_days, apply_note, apply_pin_hash, response, avail_days, avail_note,
     responded_at, sent_at, created_by)
  values
    (p_lesson_no, v_t.teacher_no, 'web', v_t.m_name, v_t.phone_digits, v_t.phone_display,
     v_days, v_note, null, '가능', v_days, v_note,
     now(), now(), 'web')
  on conflict (lesson_no, teacher_no) do update
    set apply_source = 'web',
        apply_name = excluded.apply_name,
        apply_phone = excluded.apply_phone,
        apply_phone_display = excluded.apply_phone_display,
        apply_days = excluded.apply_days,
        apply_note = excluded.apply_note,
        avail_days = coalesce(excluded.apply_days, public.ln_match_candidates.avail_days),
        avail_note = coalesce(excluded.apply_note, public.ln_match_candidates.avail_note),
        responded_at = coalesce(public.ln_match_candidates.responded_at, now()),
        sent_at = coalesce(public.ln_match_candidates.sent_at, now()),
        updated_at = now();

  update public.t_bbs_type_formail
     set bd_stage = '선생님 응답대기'
   where bd_idx = p_lesson_no and bd_stage in ('신규문의', '상담완료');

  v_count := public.ln_lesson_apply_count(p_lesson_no);

  return jsonb_build_object('ok', true, 'duplicate', false, 'count', v_count,
    'verified', coalesce(v_t.verified, false), 'verify_token', v_verify_token);
end;
$function$;
revoke all on function public.ln_lesson_apply_session(integer, text, text, text) from public;
grant execute on function public.ln_lesson_apply_session(integer, text, text, text) to anon, authenticated;

/* 내 지원 조회 — 로그인한 선생님의 이 레슨 지원 내용 */
create or replace function public.ln_lesson_apply_session_get(p_lesson_no integer, p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_t record;
  c public.ln_match_candidates;
begin
  select * into v_t from public.ln_session_teacher(p_token);
  if v_t.teacher_no is null then
    return jsonb_build_object('ok', false, 'expired', true);
  end if;

  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no and teacher_no = v_t.teacher_no
   order by created_at desc limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'applied', false, 'name', public.ln_mask_name(v_t.m_name),
      'verified', coalesce(v_t.verified, false));
  end if;

  return jsonb_build_object(
    'ok', true,
    'applied', true,
    'name', public.ln_mask_name(v_t.m_name),
    'verified', coalesce(v_t.verified, false),
    'days', c.apply_days,
    'note', c.apply_note,
    'selected', c.selected,
    'editable', not c.selected,
    'deletable', (not c.selected and c.deposit_status = 'none'
                  and c.report_at is null and c.fee_settled_at is null),
    'applied_at', c.created_at,
    'edited_at', c.apply_edited_at
  );
end;
$function$;
revoke all on function public.ln_lesson_apply_session_get(integer, text) from public;
grant execute on function public.ln_lesson_apply_session_get(integer, text) to anon, authenticated;

/* 내 지원 삭제 */
create or replace function public.ln_lesson_apply_session_delete(p_lesson_no integer, p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_t record;
  c public.ln_match_candidates;
  v_count int;
begin
  select * into v_t from public.ln_session_teacher(p_token);
  if v_t.teacher_no is null then
    return jsonb_build_object('ok', false, 'expired', true,
      'message', '로그인이 만료되었습니다. 다시 로그인해 주세요.');
  end if;

  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no and teacher_no = v_t.teacher_no
   order by created_at desc limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'message', '지원 내역을 찾지 못했습니다.');
  end if;

  if c.selected
     or c.deposit_status <> 'none'
     or c.deposit_confirmed_at is not null
     or c.report_at is not null
     or c.fee_settled_at is not null then
    raise exception '이미 매칭이 확정되었거나 진행 중인 지원은 삭제할 수 없습니다. 레슨나라 매니저에게 알려주세요.';
  end if;

  delete from public.ln_match_candidates where id = c.id and apply_source = 'web';

  insert into public.ln_teacher_logs (teacher_no, action, note)
    values (c.teacher_no, '웹 지원 취소', '레슨 #' || p_lesson_no);

  v_count := public.ln_lesson_apply_count(p_lesson_no);
  return jsonb_build_object('ok', true, 'count', v_count);
end;
$function$;
revoke all on function public.ln_lesson_apply_session_delete(integer, text) from public;
grant execute on function public.ln_lesson_apply_session_delete(integer, text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5) 레슨 신청 번호 — 두 신청 RPC 모두 새 발급 함수를 쓰게 교체
--    (아래 두 함수 본문은 2026-12-11h 실DB 정의에서 번호 발급 부분만 바꾼 것)
-- -----------------------------------------------------------------------------

-- 5-1) ln_submit_lesson_request (현재 사이트가 쓰는 신청 RPC)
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

  v_idx := public.ln_next_lesson_no();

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

-- 5-2) submit_lesson_request (구버전·anon 노출) — 같은 규칙으로 교체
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

  v_idx := public.ln_next_lesson_no();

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


-- -----------------------------------------------------------------------------
-- 6) 송지애 테스트 레슨(2026-12-11 16:02, bd_idx 1655) 정리
--    1655 는 2017년 글 번호여서 그 해 댓글 2건(모도연·김민경)이 붙어 있었다.
--    과거 댓글 레코드는 지우지 않고, 테스트 글만 댓글이 없는 새 번호로 옮긴다.
--    (1655 에는 ln_match_candidates·다른 참조 행이 없다 — 확인함)
-- -----------------------------------------------------------------------------
do $do$
declare
  v_new int;
begin
  if exists (select 1 from public.t_bbs_type_formail
              where bd_idx = 1655 and bd_writer = '송지애'
                and bd_reg_date >= '2026-12-11 00:00:00') then
    select public.ln_next_lesson_no() into v_new;
    update public.t_bbs_type_formail set bd_idx = v_new where bd_idx = 1655;
    raise notice '테스트 레슨 1655 → % 로 이동', v_new;
  else
    raise notice '테스트 레슨(1655) 없음 — 이동 생략';
  end if;
end;
$do$;

commit;

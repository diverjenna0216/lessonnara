-- =========================================================
-- 레슨나라 — 레슨 상세 웹 지원: ① 등록 선생님 전용 ② 수정·삭제용 숫자 4자리 비밀번호 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) ln_lesson_apply(…, p_pin):
--    - t_member 에서 휴대폰 번호가 일치하는 '등록 선생님'(m_subject_1 not null,
--      ml_code <> 14, m_status <> '탈퇴요청', m_lesson_yn=0 비활성 이관 선생님 포함)만 지원 허용
--    - 미등록이면 not_registered=true 만 반환 (타인 이름·연락처 등 아무 정보도 반환하지 않음)
--    - 4자리 비밀번호는 pgcrypto bcrypt 해시(apply_pin_hash)로만 저장, 어떤 공개 뷰/RPC 응답에도 미포함
-- 2) ln_lesson_apply_get / _update / _delete : 휴대폰 + 4자리 비밀번호로 본인 지원만 조회·수정·삭제
--    - 해시 비교만 하고, 실패 횟수는 ln_pin_attempts 로 제한(8회/10분)
--    - 최종 선택·예치금·정산이 진행된 지원은 삭제 불가(안전장치)
-- 3) 알림 트리거 ln_notify_web_apply 는 'INSERT' 와 'UPDATE OF apply_source' 에만 반응한다.
--    - 수정 RPC 는 apply_source 를 건드리지 않으므로 재발송 없음, DELETE 는 트리거 대상 아님.
-- =========================================================
begin;

/* =========================================================
   1) 컬럼 — 비밀번호 해시 (공개 금지)
   ========================================================= */
alter table public.ln_match_candidates add column if not exists apply_pin_hash text;
alter table public.ln_match_candidates add column if not exists apply_edited_at timestamptz;

comment on column public.ln_match_candidates.apply_pin_hash is
  '웹 지원 수정·삭제용 숫자 4자리 비밀번호의 bcrypt 해시 — 어떤 공개 뷰·RPC 응답에도 포함하지 않는다';
comment on column public.ln_match_candidates.apply_edited_at is
  '지원자가 직접 지원 내용을 수정한 마지막 시각';

/* =========================================================
   2) 비밀번호 시도 제한 (4자리 = 1만 조합 → 무차별 대입 방지)
   ========================================================= */
create table if not exists public.ln_pin_attempts (
  lesson_no int not null,
  phone     text not null,
  fails     int not null default 0,
  last_fail_at timestamptz,
  primary key (lesson_no, phone)
);
alter table public.ln_pin_attempts enable row level security;
revoke all on public.ln_pin_attempts from public, anon, authenticated;

/* =========================================================
   3) 등록 선생님 판별 — 휴대폰 번호만 사용, 개인정보 반환 없음(m_user_no 만)
      · m_lesson_yn = 0 비활성 이관 선생님도 가입 회원이므로 포함
      · ml_code 14 / m_status '탈퇴요청' 은 제외
   ========================================================= */
create or replace function public.ln_registered_teacher(p_phone text) returns int
language sql
security definer
set search_path = public, pg_temp
as $fn$
  select m.m_user_no
    from public.t_member m
   where m.m_cell_digits = regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')
     and m.m_subject_1 is not null
     and coalesce(m.ml_code, 30) <> 14
     and coalesce(m.m_status, '') <> '탈퇴요청'
     and coalesce(m.m_school_1, '') <> '탈퇴'
   order by (case when coalesce(m.m_lesson_yn, 1) <> 0 then 0 else 1 end), m.m_user_no
   limit 1
$fn$;

revoke all on function public.ln_registered_teacher(text) from public, anon, authenticated;

/* =========================================================
   4) 지원 자격 확인(휴대폰 + 4자리 비밀번호) — 내부 전용
      · 실패해도 예외를 던지지 않고 ok=false 로 돌려준다.
        (예외를 던지면 트랜잭션이 롤백되어 시도 횟수가 남지 않기 때문)
      · 타인 정보는 어떤 경우에도 반환하지 않는다.
   ========================================================= */
drop function if exists public.ln_apply_check_pin(int, text, text);

drop function if exists public.ln_apply_auth(int, text, text);
create function public.ln_apply_auth(
  p_lesson_no int, p_phone text, p_pin text,
  out ok boolean, out code text, out cand public.ln_match_candidates
)
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_pin text := btrim(coalesce(p_pin, ''));
  v_fails int;
  v_last timestamptz;
  c public.ln_match_candidates;
begin
  ok := false;
  code := 'nomatch';
  if p_lesson_no is null or v_digits = '' or v_pin = '' then
    return;
  end if;

  select fails, last_fail_at into v_fails, v_last
    from public.ln_pin_attempts where lesson_no = p_lesson_no and phone = v_digits;
  if coalesce(v_fails, 0) >= 8 and v_last is not null and v_last > now() - interval '10 minutes' then
    code := 'locked';
    return;
  end if;

  select * into c
    from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and apply_phone = v_digits
     and apply_source = 'web'
     and apply_pin_hash is not null
   order by created_at desc
   limit 1;

  if not found
     or c.apply_pin_hash <> extensions.crypt(v_pin, c.apply_pin_hash) then
    insert into public.ln_pin_attempts (lesson_no, phone, fails, last_fail_at)
      values (p_lesson_no, v_digits, 1, now())
    on conflict (lesson_no, phone) do update
      set fails = case when public.ln_pin_attempts.last_fail_at > now() - interval '10 minutes'
                       then public.ln_pin_attempts.fails + 1 else 1 end,
          last_fail_at = now();
    code := 'nomatch';
    return;
  end if;

  delete from public.ln_pin_attempts where lesson_no = p_lesson_no and phone = v_digits;
  ok := true;
  code := '';
  cand := c;
  return;
end;
$fn$;

revoke all on function public.ln_apply_auth(int, text, text) from public, anon, authenticated;

-- 인증 실패 문구 (내부 공용)
create or replace function public.ln_apply_auth_message(p_code text) returns text
language sql immutable as $fn$
  select case when p_code = 'locked'
              then '비밀번호를 여러 번 잘못 입력했습니다. 10분 뒤에 다시 시도해주세요.'
              else '휴대폰 번호 또는 비밀번호가 맞지 않습니다.' end
$fn$;
revoke all on function public.ln_apply_auth_message(text) from public, anon, authenticated;

-- 지원 건수 집계(댓글 + 웹 지원)
create or replace function public.ln_lesson_apply_count(p_lesson_no int) returns int
language sql security definer set search_path = public, pg_temp as $fn$
  select (select count(*) from public.t_bbs_comment where bd_idx = p_lesson_no and bm_bbs_code = 8)
       + (select count(*) from public.ln_match_candidates where lesson_no = p_lesson_no and apply_source = 'web')
$fn$;
revoke all on function public.ln_lesson_apply_count(int) from public, anon, authenticated;

/* =========================================================
   5) 웹 지원 RPC — 등록 선생님만 + 4자리 비밀번호 저장
   ========================================================= */
drop function if exists public.ln_lesson_apply(int, text, text, text, text);

create or replace function public.ln_lesson_apply(
  p_lesson_no int, p_name text, p_phone text, p_days text, p_note text, p_pin text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_display text := btrim(coalesce(p_phone, ''));
  v_days text := nullif(btrim(coalesce(p_days, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_pin text := btrim(coalesce(p_pin, ''));
  v_hidden boolean;
  v_teacher int;
  v_verified boolean;
  v_verify_token text;
  v_exists boolean := false;
  v_count int;
begin
  if p_lesson_no is null then
    raise exception '레슨 번호를 확인해주세요.';
  end if;

  select coalesce(bd_hidden, false) into v_hidden
    from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found or v_hidden then
    raise exception '레슨을 찾을 수 없습니다. 이미 마감되었거나 삭제된 레슨일 수 있습니다.';
  end if;

  if length(v_name) < 1 or length(v_name) > 20 then
    raise exception '이름을 확인해주세요. (20자 이내)';
  end if;
  if v_digits !~ '^01[016789][0-9]{7,8}$' then
    raise exception '휴대폰 번호를 확인해주세요. (예: 010-0000-0000)';
  end if;
  if length(coalesce(v_days, '')) > 80 then
    raise exception '가능 요일·시간은 80자 이내로 적어주세요.';
  end if;
  if length(coalesce(v_note, '')) > 200 then
    raise exception '한 줄 어필은 200자 이내로 적어주세요.';
  end if;
  if v_pin !~ '^[0-9]{4}$' then
    raise exception '수정·삭제용 비밀번호는 숫자 4자리로 입력해주세요.';
  end if;
  if v_display = '' then
    v_display := v_digits;
  end if;

  -- 레슨나라에 등록된 선생님만 지원할 수 있다 (개인정보는 반환하지 않음)
  v_teacher := public.ln_registered_teacher(v_digits);
  if v_teacher is null then
    return jsonb_build_object(
      'ok', false,
      'not_registered', true,
      'message', '레슨나라에 등록된 선생님만 신청할 수 있습니다'
    );
  end if;

  -- 한 레슨에 웹 지원 200건까지만 (단순 도배 완화)
  if (select count(*) from public.ln_match_candidates
       where lesson_no = p_lesson_no and apply_source = 'web') >= 200 then
    raise exception '이 레슨은 지원 접수가 마감되었습니다.';
  end if;

  /* 인증 상태·인증 전용 토큰 — 회원 이름·연락처 등 개인정보는 반환하지 않는다 */
  select coalesce(m_verified, false) into v_verified from public.t_member where m_user_no = v_teacher;
  if not coalesce(v_verified, false) then
    v_verify_token := public.ln_verify_token(v_teacher);
  end if;

  -- 중복 지원 차단 (같은 번호 또는 같은 선생님)
  select exists (
    select 1 from public.ln_match_candidates c
     where c.lesson_no = p_lesson_no
       and (c.apply_phone = v_digits or c.teacher_no = v_teacher)
  ) into v_exists;

  if v_exists then
    v_count := public.ln_lesson_apply_count(p_lesson_no);
    return jsonb_build_object('ok', true, 'duplicate', true, 'count', v_count,
      'verified', v_verified, 'verify_token', v_verify_token);
  end if;

  insert into public.ln_match_candidates
    (lesson_no, teacher_no, apply_source, apply_name, apply_phone, apply_phone_display,
     apply_days, apply_note, apply_pin_hash, response, avail_days, avail_note,
     responded_at, sent_at, created_by)
  values
    (p_lesson_no, v_teacher, 'web', v_name, v_digits, v_display,
     v_days, v_note, extensions.crypt(v_pin, extensions.gen_salt('bf', 8)), '가능', v_days, v_note,
     now(), now(), 'web')
  on conflict (lesson_no, teacher_no) do update
    set apply_source = 'web',
        apply_name = excluded.apply_name,
        apply_phone = excluded.apply_phone,
        apply_phone_display = excluded.apply_phone_display,
        apply_days = excluded.apply_days,
        apply_note = excluded.apply_note,
        apply_pin_hash = excluded.apply_pin_hash,
        response = '가능',
        avail_days = coalesce(excluded.apply_days, public.ln_match_candidates.avail_days),
        avail_note = coalesce(excluded.apply_note, public.ln_match_candidates.avail_note),
        responded_at = coalesce(public.ln_match_candidates.responded_at, now()),
        sent_at = coalesce(public.ln_match_candidates.sent_at, now()),
        updated_at = now();

  -- 첫 웹 지원이면 파이프라인을 '선생님 응답대기'로 (이미 진행된 레슨은 건드리지 않음)
  update public.t_bbs_type_formail
     set bd_stage = '선생님 응답대기'
   where bd_idx = p_lesson_no and bd_stage in ('신규문의', '상담완료');

  v_count := public.ln_lesson_apply_count(p_lesson_no);

  return jsonb_build_object('ok', true, 'duplicate', false, 'count', v_count,
    'verified', v_verified, 'verify_token', v_verify_token);
end;
$fn$;

revoke all on function public.ln_lesson_apply(int, text, text, text, text, text) from public;
grant execute on function public.ln_lesson_apply(int, text, text, text, text, text) to anon, authenticated;

-- 구버전(5개 인자) 오버로드는 남기지 않는다: PIN·등록선생님 제한을 우회하는 경로가 생기지 않도록 제거.
drop function if exists public.ln_lesson_apply(int, text, text, text, text);

/* =========================================================
   6) 내 지원 조회 — 휴대폰 + 4자리 비밀번호
   ========================================================= */
create or replace function public.ln_lesson_apply_get(p_lesson_no int, p_phone text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_auth record;
  c public.ln_match_candidates;
begin
  v_auth := public.ln_apply_auth(p_lesson_no, p_phone, p_pin);
  if not v_auth.ok then
    return jsonb_build_object('ok', false, 'code', v_auth.code,
      'error', public.ln_apply_auth_message(v_auth.code));
  end if;
  c := v_auth.cand;
  return jsonb_build_object(
    'ok', true,
    'name', c.apply_name,
    'days', c.apply_days,
    'note', c.apply_note,
    'response', c.response,
    'selected', c.selected,
    'editable', not c.selected,
    'deletable', (not c.selected and c.deposit_status = 'none'
                  and c.report_at is null and c.fee_settled_at is null),
    'applied_at', c.created_at,
    'edited_at', c.apply_edited_at
  );
end;
$fn$;

revoke all on function public.ln_lesson_apply_get(int, text, text) from public;
grant execute on function public.ln_lesson_apply_get(int, text, text) to anon, authenticated;

/* =========================================================
   7) 내 지원 수정 — 가능 요일·시간 / 한 줄 어필
      · apply_source 를 건드리지 않으므로 알림 메일 재발송 없음
   ========================================================= */
create or replace function public.ln_lesson_apply_update(
  p_lesson_no int, p_phone text, p_pin text, p_days text, p_note text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_auth record;
  c public.ln_match_candidates;
  v_days text := nullif(btrim(coalesce(p_days, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  v_auth := public.ln_apply_auth(p_lesson_no, p_phone, p_pin);
  if not v_auth.ok then
    return jsonb_build_object('ok', false, 'code', v_auth.code,
      'error', public.ln_apply_auth_message(v_auth.code));
  end if;
  c := v_auth.cand;

  if c.selected then
    raise exception '이미 매칭이 확정된 지원입니다. 내용 변경은 레슨나라 매니저에게 알려주세요.';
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

  update public.ln_match_candidates
     set apply_days = v_days,
         apply_note = v_note,
         avail_days = v_days,
         avail_note = v_note,
         apply_edited_at = now(),
         updated_at = now()
   where id = c.id
     and apply_source = 'web';

  return jsonb_build_object('ok', true, 'days', v_days, 'note', v_note, 'edited_at', now());
end;
$fn$;

revoke all on function public.ln_lesson_apply_update(int, text, text, text, text) from public;
grant execute on function public.ln_lesson_apply_update(int, text, text, text, text) to anon, authenticated;

/* =========================================================
   8) 내 지원 삭제 — 최종 선택·예치금·정산 진행 건은 안전장치로 차단
   ========================================================= */
create or replace function public.ln_lesson_apply_delete(p_lesson_no int, p_phone text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_auth record;
  c public.ln_match_candidates;
  v_count int;
begin
  v_auth := public.ln_apply_auth(p_lesson_no, p_phone, p_pin);
  if not v_auth.ok then
    return jsonb_build_object('ok', false, 'code', v_auth.code,
      'error', public.ln_apply_auth_message(v_auth.code));
  end if;
  c := v_auth.cand;

  if c.selected
     or c.deposit_status <> 'none'
     or c.deposit_confirmed_at is not null
     or c.report_at is not null
     or c.fee_settled_at is not null then
    raise exception '이미 매칭이 확정되었거나 진행 중인 지원은 삭제할 수 없습니다. 레슨나라 매니저에게 알려주세요.';
  end if;

  delete from public.ln_match_candidates where id = c.id and apply_source = 'web';

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '웹 지원 취소', '레슨 #' || p_lesson_no);
  end if;

  v_count := public.ln_lesson_apply_count(p_lesson_no);
  return jsonb_build_object('ok', true, 'count', v_count);
end;
$fn$;

revoke all on function public.ln_lesson_apply_delete(int, text, text) from public;
grant execute on function public.ln_lesson_apply_delete(int, text, text) to anon, authenticated;

select 'S10 apply-pin ok' as step;
commit;

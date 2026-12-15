-- 레슨나라 — t_member 현행화 ‘확인 완료’ 자동 기록 규칙 (2026-12-15b)
-- 요청: 제이(@jei338) 님 피클 (2차)
--   ① (2026-12-15 오전) 신규 등록·2차 서류 인증 승인까지 마친 선생님(이경민 님 등)이
--      #/admin ‘현행화 완료 · 미확인’ 목록에 함께 떠서 진짜 현행화 건과 구분되지 않는 문제.
--   ② (2026-12-15 오후) 선생님이 #/profile-update 에서 **휴식**·**탈퇴요청**으로 전환 저장한 건도
--      ‘현행화 완료 · 미확인’에 뜨지 않게 해 달라(안예린 님 #102249 탈퇴요청 건 정리 요청과 함께).
--
-- ■ 원인
--   · ln_register_teacher 가 신규 등록 INSERT 에서 m_profile_updated_at = now() 를 넣는다(등록 시각).
--   · ln_admin_verify(인증 승인)·ln_admin_teacher_visibility(공개 전환)·ln_admin_teacher_status(상태 ‘활성’)는
--     m_verified·m_lesson_yn 만 바꾸고 m_profile_reviewed_at 은 비워 둔다.
--   · ln_profile_update 의 rest/leave 도 m_status·m_lesson_yn·m_profile_updated_at 만 바꾼다.
--   → 미확인 판정(m_profile_updated_at IS NOT NULL AND (m_profile_reviewed_at IS NULL OR
--     m_profile_updated_at > m_profile_reviewed_at))에 위 건들이 그대로 걸린다.
--
-- ■ 고친 방식 — 함수 본문 대신 **데이터 규칙(트리거)** 으로 맞춘다
--   위 RPC 는 모두 t_member 한 행을 쓰는 경로라, 어느 RPC 로 들어와도 같은 결과가 나오도록
--   t_member BEFORE INSERT / BEFORE UPDATE 트리거 한 개(ln_profile_review_guard)로 처리한다.
--   (RPC 본문을 통째로 갈아 끼우면 그 사이에 들어간 다른 수정이 되돌아갈 수 있어,
--     INSERT·UPDATE 의 값만 바로잡는 쪽을 골랐다.)
--
--   ① INSERT — 신규 선생님 등록(m_lesson_yn = 1)
--        m_profile_updated_at = coalesce(기존값, now()), m_profile_reviewed_at = m_profile_updated_at
--        → 등록 자체를 ‘관리자 확인 완료’로 본다(등록 내용은 2차 인증 승인 단계에서 관리자가 본다).
--   ② UPDATE — 2차 인증 승인(m_verified false→true): m_profile_reviewed_at = greatest(now(), m_profile_updated_at)
--   ③ UPDATE — 관리자의 공개 전환(m_lesson_yn 0→1): is_lessonnara_admin() 가 참일 때만 확인 완료로 기록.
--        선생님이 현행화 링크에서 [저장하고 계속 활동하기]를 누른 경우(비로그인)는 관리자가 아니므로
--        확인 처리하지 않고, m_profile_updated_at = now() 만 남아 ‘미확인’으로 다시 올라온다.
--   ④ INSERT/UPDATE — m_status 가 ‘휴식’·‘탈퇴요청’인 건 (2026-12-15b 추가)
--        그 상태로 **전환**되었거나(m_status 변경) 그 상태에서 **다시 저장**된 경우(m_profile_updated_at 변경)
--        m_profile_reviewed_at = greatest(now(), m_profile_updated_at, 기존 m_profile_reviewed_at)
--        → 확인할 프로필이 아닌 건이라 ‘현행화 완료 · 미확인’에 뜨지 않는다.
--        · 무관한 컬럼(메모 등)만 바뀐 경우에는 건드리지 않는다.
--        · 활성으로 **복귀 저장**하면 m_status 가 ‘활성’이라 ④에 걸리지 않고,
--          m_profile_updated_at > m_profile_reviewed_at 이 되어 다시 ‘미확인’에 정상 노출된다(유지 조건).
--          (관리자가 직접 [공개 전환]한 경우는 ③이 적용되어 확인 완료로 내려간다.)
--
-- ■ 안전장치
--   · 트리거 함수는 security definer + search_path 고정(비로그인 요청에서도 is_lessonnara_admin() 실행 가능).
--   · is_lessonnara_admin() 호출은 예외를 삼켜 false 로 처리한다(권한·JWT 문제로 저장이 실패하지 않게).
--   · 데이터(기존 행)는 이 파일에서 건드리지 않는다. 기존 데이터 정리는
--     db/migrations/ln_profile_review_cleanup_20261215.sql(신규 41명),
--     db/migrations/ln_profile_review_status_cleanup_20261215.sql(휴식·탈퇴요청 1명 — 안예린 님 #102249).
--   · 되돌리기: db/migrations/ln_profile_review_guard_20261215_rollback.sql
begin;

create or replace function public.ln_profile_review_guard() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin boolean := false;
begin
  /* ① 신규 선생님 등록 — 등록 시점을 ‘확인 완료’로 함께 기록 */
  if tg_op = 'INSERT' then
    if coalesce(new.m_lesson_yn, 0) = 1 then
      new.m_profile_updated_at := coalesce(new.m_profile_updated_at, now());
      if new.m_profile_reviewed_at is null then
        new.m_profile_reviewed_at := new.m_profile_updated_at;
      end if;
    end if;
    /* ④ 등록 자체가 휴식·탈퇴요청 상태이면 확인 완료로 기록 */
    if new.m_status in ('휴식', '탈퇴요청') then
      new.m_profile_reviewed_at := greatest(now(),
        coalesce(new.m_profile_updated_at, now()),
        coalesce(new.m_profile_reviewed_at, 'epoch'::timestamptz));
    end if;
    return new;
  end if;

  /* ② 2차 인증 승인 — 관리자가 인증을 승인하면 현행화 확인도 끝난 것으로 본다 */
  if coalesce(new.m_verified, false) and not coalesce(old.m_verified, false) then
    new.m_profile_reviewed_at := greatest(now(), coalesce(new.m_profile_updated_at, now()));
  end if;

  /* ④ 휴식·탈퇴요청 전환/재저장 — 확인할 프로필이 아니므로 확인 완료로 기록
     (활성으로 복귀 저장하는 경우는 m_status 가 ‘활성’이라 여기 걸리지 않아 다시 ‘미확인’으로 올라온다) */
  if new.m_status in ('휴식', '탈퇴요청')
     and (coalesce(new.m_status, '') <> coalesce(old.m_status, '')
          or new.m_profile_updated_at is distinct from old.m_profile_updated_at) then
    new.m_profile_reviewed_at := greatest(now(),
      coalesce(new.m_profile_updated_at, now()),
      coalesce(new.m_profile_reviewed_at, 'epoch'::timestamptz));
  end if;

  /* ③ 관리자의 공개 전환(상태 ‘활성’) — 관리자 요청일 때만 확인 완료로 본다 */
  if coalesce(old.m_lesson_yn, 0) <> 1 and coalesce(new.m_lesson_yn, 0) = 1 then
    begin
      v_admin := public.is_lessonnara_admin();
    exception when others then
      v_admin := false;
    end;
    if v_admin then
      new.m_profile_reviewed_at := greatest(now(), coalesce(new.m_profile_updated_at, now()));
    end if;
  end if;

  return new;
end;
$fn$;

comment on function public.ln_profile_review_guard() is
  '신규 등록·2차 인증 승인·관리자 공개 전환·휴식/탈퇴요청 전환을 현행화 확인 완료로 기록 (2026-12-15, 제이(@jei338) 요청)';

drop trigger if exists ln_profile_review_guard_ins on public.t_member;
create trigger ln_profile_review_guard_ins
  before insert on public.t_member
  for each row execute function public.ln_profile_review_guard();

drop trigger if exists ln_profile_review_guard_upd on public.t_member;
create trigger ln_profile_review_guard_upd
  before update on public.t_member
  for each row execute function public.ln_profile_review_guard();

revoke all on function public.ln_profile_review_guard() from public, anon, authenticated;

commit;

select 'ln_profile_review_guard_20261215 ok' as step,
       (select count(*) from pg_trigger t
          join pg_class c on c.oid = t.tgrelid
         where c.relname = 't_member' and not t.tgisinternal
           and t.tgname in ('ln_profile_review_guard_ins', 'ln_profile_review_guard_upd')) as trigger_count;

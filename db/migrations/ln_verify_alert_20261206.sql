-- =========================================================
-- 레슨나라 — 2차 학력증명 서류 업로드 메일 알림 (2026-12-06)
-- 요청: 제이(@jei338) 님 피클
--   선생님이 #/profile-update · #/respond 에서 학력증명 서류 사진을
--   '새로' 올릴 때만 jiaesongsong@gmail.com 으로 메일 1회.
--   (일반 프로필 수정·관리자 수정·같은 경로 재저장은 발송하지 않음)
--
-- 경로: t_member AFTER UPDATE OF m_verify_photo_path 트리거
--       → public.ln_post_notify('verify_doc', …) → pg_net → Edge Function
--       notify-new-entry (kind=verify_doc) → Gmail 웹훅 → 수신자
--
-- 안전장치
--   · 트리거는 UPDATE 전용 → 1차 신규 가입(#/teacher-register) INSERT 에
--     m_verify_photo_path 가 이미 들어 있어도 '새 선생님 등록' 알림과
--     중복 발송되지 않습니다.
--   · WHEN 조건: NEW.m_verify_photo_path 가 비어 있지 않고 OLD 와 다를 때만.
--     → 이미 같은 경로가 저장된 상태에서 note 만 고치는 재신청은 발송 없음.
--   · 관리자 수정(ln_admin_update_teacher)은 m_verify_photo_path 컬럼을
--     SET 목록에 넣지 않으므로 트리거 자체가 실행되지 않습니다.
--     (그 밖의 관리자 일괄 수정은 set_config('ln.verify_notify','off',true) 로 끌 수 있음)
--   · ln_post_notify 안의 set_config('ln.notify','off',true) 스위치도 그대로 동작.
--
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
-- 되돌리기: ln_verify_alert_20261206_rollback.sql
-- =========================================================
begin;

/* ---------- 1) 알림 로그 kind 확장 (주석만) ---------- */
comment on table public.ln_notify_log is
  '레슨나라 알림 발송 기록 (kind: lesson=레슨신청, teacher=선생님등록, apply=레슨상세 웹 지원, verify_doc=인증 서류 업로드)';

/* ---------- 2) 트리거 함수 ---------- */
create or replace function public.ln_notify_verify_doc()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- 관리자 일괄 수정·점검용 스위치 (같은 트랜잭션에서만)
  if coalesce(current_setting('ln.verify_notify', true), 'on') = 'off' then
    return new;
  end if;

  -- 인증 서류(verify/…) 경로가 실제로 올라온 경우만
  if new.m_verify_photo_path is null
     or new.m_verify_photo_path !~ '^verify/' then
    return new;
  end if;

  -- 탈퇴·탈퇴요청 회원은 알림 대상 아님
  if coalesce(new.m_status, '') in ('탈퇴', '탈퇴요청') then
    return new;
  end if;

  perform public.ln_post_notify('verify_doc', to_jsonb(new));
  return new;
end;
$$;

revoke all on function public.ln_notify_verify_doc() from public, anon, authenticated;

/* ---------- 3) 트리거 (UPDATE OF 컬럼 + 값이 실제로 바뀐 경우만) ---------- */
drop trigger if exists ln_notify_verify_doc on public.t_member;
create trigger ln_notify_verify_doc
  after update of m_verify_photo_path on public.t_member
  for each row
  when (new.m_verify_photo_path is not null
        and new.m_verify_photo_path is distinct from coalesce(old.m_verify_photo_path, ''))
  execute function public.ln_notify_verify_doc();

/* ---------- 4) 검토 대기 목록용 부분 인덱스 ---------- */
create index if not exists t_member_verify_queue_idx
  on public.t_member (m_verify_at desc nulls last, m_user_no desc)
  where m_verify_photo_path is not null and coalesce(m_verified, false) = false;

/* ---------- 5) 확인 ---------- */
select c.relname as tbl, t.tgname, p.proname, t.tgenabled
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_proc p on p.oid = t.tgfoid
 where not t.tgisinternal and t.tgname = 'ln_notify_verify_doc';

commit;

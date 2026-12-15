-- 레슨나라 — ln_profile_review_guard_20261215 되돌리기 (2026-12-15)
-- 트리거와 함수를 지우면 2026-12-15 이전 동작(신규 등록·승인 건이 미확인에 뜨는 상태)으로 돌아갑니다.
-- 데이터 정리(ln_profile_review_cleanup_20261215.sql)는 이 되돌리기로 취소되지 않습니다.
--   되돌리려면 db/backup-20261215/m_profile_review_before_20261215b.csv 의
--   m_profile_reviewed_at 값(정리 대상 41명은 모두 NULL)으로 되돌려 주세요.
begin;

drop trigger if exists ln_profile_review_guard_ins on public.t_member;
drop trigger if exists ln_profile_review_guard_upd on public.t_member;
drop function if exists public.ln_profile_review_guard();

commit;

select 'ln_profile_review_guard_20261215 rollback ok' as step,
       (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
         where c.relname = 't_member' and not t.tgisinternal
           and t.tgname like 'ln_profile_review_guard%') as trigger_count;

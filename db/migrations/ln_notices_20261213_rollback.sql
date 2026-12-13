-- =============================================================================
-- 레슨나라 2026-12-13a — 공지사항(ln_notices) 마이그레이션 되돌리기
-- ln_notices_20261213.sql 을 적용하기 전 상태로 되돌린다.
--   · 공지사항 표와 조회수 RPC·트리거를 지운다 (정적 data.js 공지로 돌아간다)
--   · 이 시점에 관리자가 새로 쓴 공지가 있으면 함께 사라진다 → 먼저 백업할 것:
--       select * from public.ln_notices;  (결과를 CSV 로 저장)
-- =============================================================================
begin;

drop function if exists public.ln_notice_hit(bigint);
drop table if exists public.ln_notices;
drop function if exists public.ln_notice_before_insert();
drop function if exists public.ln_notice_touch();

commit;

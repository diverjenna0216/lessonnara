/* ============================================================
   레슨나라 — 일별 방문자 집계 롤백 (2026-12-05)
   ------------------------------------------------------------
   ln_visit_stats_20261205.sql 이 만든 함수·테이블을 제거한다.
   집계 값은 개인정보가 아니지만, 되돌릴 때는 흔적을 남기지 않도록
   테이블 자체를 지운다. (필요하면 적용 전 pg_dump 로 보관)
   ============================================================ */
begin;

drop function if exists public.ln_admin_visit_stats();
drop function if exists public.ln_track_visit();
drop table if exists public.ln_daily_visits;

commit;

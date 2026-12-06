-- =========================================================
-- 레슨나라 — `#/admin` 월 매출 되돌리기 (2026-12-06)
--   · 함수 ln_admin_sales_month / ln_admin_sales_exclude 삭제
--   · t_member 가 아니라 ln_match_candidates 의 매출 제외 컬럼 삭제
--     (sales_excluded / sales_excluded_at / sales_excluded_note)
--   · 레슨 신청·매칭·정산 데이터는 건드리지 않습니다.
--   ※ 컬럼을 지우면 [×] 로 제외해 둔 이력도 함께 사라집니다.
-- =========================================================
begin;

drop function if exists public.ln_admin_sales_month(integer, integer, boolean);
drop function if exists public.ln_admin_sales_exclude(integer, bigint, boolean, text);

alter table public.ln_match_candidates drop column if exists sales_excluded_note;
alter table public.ln_match_candidates drop column if exists sales_excluded_at;
alter table public.ln_match_candidates drop column if exists sales_excluded;

select 'sales rollback ok' as step;

commit;

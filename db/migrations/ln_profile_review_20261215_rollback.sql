-- 되돌리기: 레슨나라 관리자 ‘현행화 확인 완료’ (2026-12-15, v=20261215c)
-- 순서: 함수 삭제 → 컬럼 삭제. 컬럼을 지우면 관리자가 누른 확인 시각도 함께 사라집니다(화면은 ‘미확인’으로 돌아감).
begin;

drop function if exists public.ln_admin_mark_profile_reviewed(int[]);
drop function if exists public.ln_admin_profile_review_stats();
alter table public.t_member drop column if exists m_profile_reviewed_at;

commit;

select 'ln_profile_review_20261215 rollback ok' as step,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 't_member'
           and column_name = 'm_profile_reviewed_at') as col_left;

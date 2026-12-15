-- 되돌리기: 레슨나라 관리자 ‘선생님 직접 검색 추가’ (2026-12-15, v=20261215c)
-- 함수 두 개만 지웁니다. 이미 추가된 후보 행(ln_match_candidates)은 그대로 남습니다(필요하면 화면에서 [후보 제외]).
begin;

drop function if exists public.ln_admin_search_teachers(text, int);
drop function if exists public.ln_admin_add_candidate(int, int);

commit;

select 'ln_match_search_20261215 rollback ok' as step,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname in ('ln_admin_search_teachers', 'ln_admin_add_candidate')) as fn_left;

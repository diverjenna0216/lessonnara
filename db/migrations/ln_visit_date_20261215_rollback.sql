-- =============================================================================
-- 레슨나라 2026-12-15 — m_visit_date(최근 접속일) 자동 갱신 되돌리기
-- ln_visit_date_20261215.sql 의 1)번(함수 2개)만 되돌린다.
-- 백필(2번)로 올린 44행은 db/backup-20261215/m_visit_date_before_20261215.csv 의
-- 옛 값으로 되돌릴 수 있다(아래 마지막 주석 참고).
-- =============================================================================
do $do$
declare
  d  text;
  nd text;
begin
  d := pg_get_functiondef('public.ln_profile_update(text,text,jsonb,text,text)'::regprocedure);
  if position('m_visit_date = (now() at time zone ''Asia/Seoul''), m_profile_updated_at' in d) = 0 then
    raise notice 'ln_profile_update: 되돌릴 것이 없음';
  else
    nd := replace(d,
                  'm_visit_date = (now() at time zone ''Asia/Seoul''), m_profile_updated_at = now()',
                  'm_profile_updated_at = now()');
    execute nd;
  end if;

  d := pg_get_functiondef('public.ln_teacher_login(text,text)'::regprocedure);
  if position('m_visit_date = (now() at time zone ''Asia/Seoul'') where m_user_no = v_no' in d) = 0 then
    raise notice 'ln_teacher_login: 되돌릴 것이 없음';
  else
    nd := replace(d,
                  'update public.t_member set m_visit_date = (now() at time zone ''Asia/Seoul'') where m_user_no = v_no;' || chr(10) || '  ',
                  '');
    execute nd;
  end if;
end
$do$;

select p.proname,
       length(p.prosrc) as len,
       position('m_visit_date' in p.prosrc) as visit_at
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('ln_profile_update', 'ln_teacher_login')
 order by 1;

-- 백필 되돌리기(필요할 때만, 값은 백업 CSV 참고):
-- update public.t_member m set m_visit_date = v.old_visit::timestamp
--   from (values ('100792','2016-03-16 00:36:09.76'), …) as v(no, old_visit)
--  where m.m_user_no = v.no::int;

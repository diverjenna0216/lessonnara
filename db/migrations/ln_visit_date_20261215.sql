-- =============================================================================
-- 레슨나라 2026-12-15 — 선생님 '최근 접속일'(m_visit_date) 자동 갱신
-- 요청: 제이(@jei338) 님 피클 — 관리자 '선생님 관리' 목록의 최근 접속일이
--       현행화·로그인 뒤에도 옛날 날짜로 남아 오래 접속하지 않은 것처럼 보이는 문제
--
-- 실DB 최신 정의(pg_get_functiondef)를 읽어 문구만 치환하는 방식이라
-- 12/10 추가악기, 12/11 세션 로그인 등 그동안의 수정은 그대로 보존된다.
--
-- 1) ln_profile_update — 프로필 저장(activate)·휴식(rest)·탈퇴요청(leave)에서
--    m_profile_updated_at = now() 를 쓰는 그 자리에서 m_visit_date 도 함께 쓴다. (3곳)
-- 2) ln_teacher_login — 이름+휴대폰 로그인 성공·세션 발급 직전에
--    update public.t_member set m_visit_date = ... where m_user_no = v_no (1곳)
-- 3) ln_register_teacher — 실DB 정의 확인 결과 INSERT 문에 m_visit_date = v_kst 가
--    이미 들어 있어 변경 없음.
--
-- m_visit_date·m_access_date 는 timestamp without time zone (KST 기준 값) 컬럼이다.
-- DB 세션 TimeZone 이 UTC 라서 now() 를 그대로 넣으면 9시간 이른 값이 되므로
-- (now() at time zone 'Asia/Seoul') 로 한국 시간 값을 넣는다. (등록 RPC 의 v_kst 와 동일)
--
-- 적용: Supabase SQL Editor, 2026-12-15 (diverjenna0216 계정 / lessonnara 프로젝트)
-- 되돌리기: ln_visit_date_20261215_rollback.sql
-- =============================================================================
do $do$
declare
  d  text;
  nd text;
  n  int;
begin
  /* ── 1) ln_profile_update ─────────────────────────────────────────────── */
  d := pg_get_functiondef('public.ln_profile_update(text,text,jsonb,text,text)'::regprocedure);
  if position('m_visit_date = (now() at time zone ''Asia/Seoul'')' in d) > 0 then
    raise notice 'ln_profile_update: 이미 반영됨';
  else
    n := cardinality(regexp_split_to_array(d, 'm_profile_updated_at = now()')) - 1;
    if n <> 3 then
      raise exception 'ln_profile_update 기준 문구 개수가 예상(3)과 다릅니다: %', n;
    end if;
    nd := replace(d,
                  'm_profile_updated_at = now()',
                  'm_visit_date = (now() at time zone ''Asia/Seoul''), m_profile_updated_at = now()');
    execute nd;
  end if;

  /* ── 2) ln_teacher_login ──────────────────────────────────────────────── */
  d := pg_get_functiondef('public.ln_teacher_login(text,text)'::regprocedure);
  if position('m_visit_date = (now() at time zone ''Asia/Seoul'') where m_user_no = v_no' in d) > 0 then
    raise notice 'ln_teacher_login: 이미 반영됨';
  else
    if position('v_token := replace' in d) = 0 then
      raise exception 'ln_teacher_login 기준 문구(v_token := replace)를 찾지 못했습니다.';
    end if;
    nd := replace(d,
                  'v_token := replace',
                  'update public.t_member set m_visit_date = (now() at time zone ''Asia/Seoul'') where m_user_no = v_no;' || chr(10) ||
                  '  v_token := replace');
    execute nd;
  end if;
end
$do$;

-- 적용 확인
select p.proname,
       length(p.prosrc) as len,
       position('m_visit_date = (now() at time zone ''Asia/Seoul'')' in p.prosrc) as visit_patch_at
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('ln_profile_update', 'ln_teacher_login')
 order by 1;

-- =============================================================================
-- 2) 기존 '현행화 완료' 선생님 m_visit_date 일괄 동기화 (백필)
--    m_profile_updated_at(현행화 저장 시각)이 m_visit_date 보다 뒤인 행만 올린다.
--    앞당기지는 않는다(접속일을 뒤로 돌리지 않음).
--    실제 적용 2026-12-15: 대상 44행 = 갱신 44행, 남은 불일치 0행.
--    적용 전 값: db/backup-20261215/m_visit_date_before_20261215.csv (44행)
-- =============================================================================
with upd as (
  update public.t_member
     set m_visit_date = greatest(
           coalesce(m_visit_date, (m_profile_updated_at at time zone 'Asia/Seoul')),
           (m_profile_updated_at at time zone 'Asia/Seoul'))
   where m_profile_updated_at is not null
     and (m_visit_date is null or m_visit_date < (m_profile_updated_at at time zone 'Asia/Seoul'))
  returning m_user_no
)
select count(*) as updated_rows from upd;

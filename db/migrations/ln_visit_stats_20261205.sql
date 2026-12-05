-- =========================================================
-- 레슨나라 — 일별 방문자 집계 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클 — #/admin 요약 카드(오늘·누적 방문자)
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) public.ln_daily_visits — 날짜별 방문 수만 저장한다.
--    개인정보·IP·세션·브라우저 정보는 어떤 컬럼에도 저장하지 않는다.
--    RLS 활성 + 정책 없음 + anon/authenticated 권한 회수로 직접 접근을 차단하고,
--    아래 SECURITY DEFINER 함수 두 개로만 읽고 쓴다.
-- 2) public.ln_track_visit() — 한국 시간 기준 오늘 날짜 카운트 +1 (anon·authenticated 실행 허용)
-- 3) public.ln_admin_visit_stats() — 관리자 전용. today_count / yesterday_count / total_count 반환
--
-- 롤백: ln_visit_stats_20261205_rollback.sql
-- =========================================================
begin;

/* ---------- 1) 일별 집계 테이블 ---------- */
create table if not exists public.ln_daily_visits (
  visit_date  date        primary key,
  visit_count integer     not null default 0 check (visit_count >= 0),
  updated_at  timestamptz not null default now()
);

comment on table public.ln_daily_visits is
  '레슨나라 일별 방문자 수 집계 — 날짜 외 개인정보·IP·세션 정보를 저장하지 않는다';
comment on column public.ln_daily_visits.visit_date is
  '한국 시간(Asia/Seoul) 기준 방문 날짜';
comment on column public.ln_daily_visits.visit_count is
  '해당 날짜의 방문 수 (브라우저 1일 1회 집계)';

alter table public.ln_daily_visits enable row level security;
revoke all on public.ln_daily_visits from public, anon, authenticated;
-- 정책을 만들지 않는다: 원본 테이블은 관리자도 직접 읽지 않고 RPC 로만 본다.

/* ---------- 2) 방문 1회 기록 (공개 화면이 하루 한 번만 호출) ---------- */
create or replace function public.ln_track_visit()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_day date := (now() at time zone 'Asia/Seoul')::date;
begin
  insert into public.ln_daily_visits (visit_date, visit_count, updated_at)
  values (v_day, 1, now())
  on conflict (visit_date) do update
     set visit_count = public.ln_daily_visits.visit_count + 1,
         updated_at = now();

  /* 방문 수 자체는 공개 화면에 내보내지 않는다 — 성공 여부만 돌려준다 */
  return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.ln_track_visit() from public;
grant execute on function public.ln_track_visit() to anon, authenticated;

/* ---------- 3) 관리자용 방문 통계 ---------- */
create or replace function public.ln_admin_visit_stats()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_today_count integer := 0;
  v_yesterday_count integer := 0;
  v_total bigint := 0;
begin
  perform public.ln_assert_admin();

  select coalesce(sum(visit_count), 0) into v_total from public.ln_daily_visits;
  select visit_count into v_today_count from public.ln_daily_visits where visit_date = v_today;
  select visit_count into v_yesterday_count from public.ln_daily_visits where visit_date = v_today - 1;

  return jsonb_build_object(
    'today_count', coalesce(v_today_count, 0),
    'yesterday_count', coalesce(v_yesterday_count, 0),
    'total_count', coalesce(v_total, 0),
    'today_date', v_today,
    'updated_at', now()
  );
end;
$fn$;

revoke all on function public.ln_admin_visit_stats() from public, anon;
grant execute on function public.ln_admin_visit_stats() to authenticated;

commit;

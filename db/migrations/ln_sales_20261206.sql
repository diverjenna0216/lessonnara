-- =========================================================
-- 레슨나라 — `#/admin` 월 매출 탭 (2026-12-06)
-- 요청: 제이(@jei338) 님 피클
--   ① 월별 매출 현황: 총 레슨비(첫 달 레슨비 합계) / 레슨나라 입금액(fee_remaining 합계)
--      + 입금 완료·정산 대기 건수
--   ② 건별 상세에서 [×] 로 매출 집계에서만 제외(레슨 신청 자체는 그대로)
--   ③ 이관(2026년 이전)·예시/샘플·테스트 건 자동 배제
--
-- 데이터 모델
--   매출 단위 = 성사된 매칭 1건(ln_match_candidates.selected = true)
--     · 총 레슨비        = monthly_fee (첫 달 레슨비)
--     · 레슨나라 입금액  = fee_remaining (예치금 폐지 후 = fee_total - 12월 학부모 지원금)
--     · 입금 완료        = fee_settled_at is not null
--     · 정산 대기        = 그 밖(계산 전 포함)
--   월 귀속 = 정산 완료일(fee_settled_at) 우선, 없으면 매칭 확정일(selected_at)
--             → 입금된 달에 매출이 잡히고, 아직 안 들어온 건은 확정한 달에 ‘정산 대기’로 보입니다.
--
-- 자동 배제(집계에서만, 데이터 삭제 없음)
--   · bd_reg_date < 2026-01-01            (기존 이관 데이터)
--   · bd_admin_memo 에 ‘[예시’ 또는 ‘샘플’ (11~12월 예시 레슨)
--   · sales_excluded = true               (관리자 [×] 제외 · 테스트 건)
--
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
-- 되돌리기: ln_sales_20261206_rollback.sql
-- =========================================================
begin;

/* ---------- 1) 매출 제외 플래그 ---------- */
alter table public.ln_match_candidates
  add column if not exists sales_excluded boolean not null default false;
alter table public.ln_match_candidates
  add column if not exists sales_excluded_at timestamptz;
alter table public.ln_match_candidates
  add column if not exists sales_excluded_note text;

comment on column public.ln_match_candidates.sales_excluded is
  '월 매출 집계에서 제외(레슨 신청·매칭 자체는 유지). 관리자 [×] 또는 테스트 건 시드';

/* ---------- 2) 테스트 건 시드 (#1605 윤제이) ---------- */
update public.ln_match_candidates
   set sales_excluded = true,
       sales_excluded_at = coalesce(sales_excluded_at, now()),
       sales_excluded_note = coalesce(sales_excluded_note, '테스트 건')
 where lesson_no = 1605
   and sales_excluded = false;

/* ---------- 3) 월 매출 조회 ---------- */
create or replace function public.ln_admin_sales_month(
  p_year integer default null,
  p_month integer default null,
  p_include_excluded boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_year int;
  v_month int;
  v_start timestamptz;
  v_end timestamptz;
  r record;
  v_rows jsonb := '[]'::jsonb;
  v_tuition bigint := 0;
  v_net bigint := 0;
  v_settled_cnt int := 0;
  v_settled_amt bigint := 0;
  v_pending_cnt int := 0;
  v_pending_amt bigint := 0;
  v_uncalc_cnt int := 0;
  v_excl_cnt int := 0;
  v_excluded boolean;
  v_reason text;
  v_settled boolean;
  v_tuition_row bigint;
  v_net_row bigint;
begin
  perform public.ln_assert_admin();

  v_year := coalesce(p_year, extract(year from (now() at time zone 'Asia/Seoul'))::int);
  v_month := coalesce(p_month, extract(month from (now() at time zone 'Asia/Seoul'))::int);
  if v_year not between 2000 and 2100 then
    raise exception '연도를 확인해 주세요.';
  end if;
  if v_month not between 1 and 12 then
    raise exception '월을 확인해 주세요.';
  end if;

  v_start := (make_date(v_year, v_month, 1)::timestamp at time zone 'Asia/Seoul');
  v_end := ((make_date(v_year, v_month, 1) + interval '1 month')::timestamp at time zone 'Asia/Seoul');

  for r in
    select c.id as candidate_id, c.lesson_no, c.teacher_no, c.selected_at, c.created_at, c.fee_settled_at,
           c.monthly_fee, c.fee_total, c.fee_parent_support, c.fee_remaining,
           c.sales_excluded, c.sales_excluded_note,
           l.bd_writer, l.bd_addr_1, l.bd_subject_1, l.bd_subject_kind_1, l.bd_etc_data,
           l.bd_reg_date, l.bd_stage, l.bd_admin_memo,
           m.m_name as teacher_name
      from public.ln_match_candidates c
      join public.t_bbs_type_formail l on l.bd_idx = c.lesson_no
      left join public.t_member m on m.m_user_no = c.teacher_no
     where c.selected
       and coalesce(c.fee_settled_at, c.selected_at, c.created_at) >= v_start
       and coalesce(c.fee_settled_at, c.selected_at, c.created_at) < v_end
     order by coalesce(c.fee_settled_at, c.selected_at, c.created_at) desc, c.lesson_no desc
  loop
    v_settled := r.fee_settled_at is not null;
    v_tuition_row := coalesce(r.monthly_fee, 0)::bigint;
    v_net_row := coalesce(r.fee_remaining, 0)::bigint;

    /* 자동 배제 + 수동 제외 */
    v_excluded := r.sales_excluded;
    v_reason := case when r.sales_excluded
                     then coalesce(nullif(btrim(r.sales_excluded_note), ''), '관리자 제외')
                     else null end;
    if not v_excluded and r.bd_reg_date < timestamp '2026-01-01 00:00:00' then
      v_excluded := true;
      v_reason := '이관(2026년 이전) 데이터';
    end if;
    if not v_excluded
       and (position('[예시' in coalesce(r.bd_admin_memo, '')) > 0
            or position('샘플' in coalesce(r.bd_admin_memo, '')) > 0) then
      v_excluded := true;
      v_reason := '예시·샘플 레슨';
    end if;

    if v_excluded then
      v_excl_cnt := v_excl_cnt + 1;
    else
      v_tuition := v_tuition + v_tuition_row;
      v_net := v_net + v_net_row;
      if v_settled then
        v_settled_cnt := v_settled_cnt + 1;
        v_settled_amt := v_settled_amt + v_net_row;
      else
        v_pending_cnt := v_pending_cnt + 1;
        v_pending_amt := v_pending_amt + v_net_row;
        if r.monthly_fee is null or r.fee_remaining is null then
          v_uncalc_cnt := v_uncalc_cnt + 1;
        end if;
      end if;
    end if;

    if p_include_excluded or not v_excluded then
      v_rows := v_rows || jsonb_build_object(
        'candidate_id', r.candidate_id,
        'lesson_no', r.lesson_no,
        'parent', r.bd_writer,
        'addr', r.bd_addr_1,
        'subject_1', r.bd_subject_1,
        'subject_kind_1', r.bd_subject_kind_1,
        'etc_data', r.bd_etc_data,
        'reg_date', to_char(r.bd_reg_date, 'YYYY-MM-DD'),
        'teacher_no', r.teacher_no,
        'teacher_name', r.teacher_name,
        'tuition', v_tuition_row,
        'net', v_net_row,
        'fee_total', coalesce(r.fee_total, 0),
        'support', coalesce(r.fee_parent_support, 0),
        'settled', v_settled,
        'settled_at', case when v_settled then to_char(r.fee_settled_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') else null end,
        'basis_at', to_char(coalesce(r.fee_settled_at, r.selected_at, r.created_at) at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
        'stage', r.bd_stage,
        'excluded', v_excluded,
        'exclude_reason', v_reason,
        'calculated', (r.monthly_fee is not null and r.fee_remaining is not null)
      );
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'year', v_year,
    'month', v_month,
    'month_label', v_year::text || '년 ' || lpad(v_month::text, 2, '0') || '월',
    'totals', jsonb_build_object(
      'tuition_sum', v_tuition,
      'net_sum', v_net,
      'lesson_count', v_settled_cnt + v_pending_cnt,
      'settled_count', v_settled_cnt,
      'settled_amount', v_settled_amt,
      'pending_count', v_pending_cnt,
      'pending_amount', v_pending_amt,
      'uncalculated_count', v_uncalc_cnt,
      'excluded_count', v_excl_cnt
    ),
    'rows', v_rows
  );
end;
$fn$;

revoke all on function public.ln_admin_sales_month(integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.ln_admin_sales_month(integer, integer, boolean) to authenticated, service_role;
comment on function public.ln_admin_sales_month(integer, integer, boolean) is
  '월 매출 — 성사된 매칭 기준 총 레슨비/레슨나라 입금액 + 입금 완료·정산 대기. 이관·예시·수동 제외 건은 집계에서 뺀다';

/* ---------- 4) 매출 집계에서 제외/되살리기 ---------- */
create or replace function public.ln_admin_sales_exclude(
  p_lesson_no integer,
  p_candidate_id bigint default null,
  p_exclude boolean default true,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_on boolean := coalesce(p_exclude, true);
  c record;
begin
  perform public.ln_assert_admin();
  if p_lesson_no is null then
    raise exception '레슨 번호가 없습니다.';
  end if;

  select * into c from public.ln_match_candidates
   where (p_candidate_id is not null and id = p_candidate_id)
      or (p_candidate_id is null and lesson_no = p_lesson_no and selected)
   order by selected desc, selected_at desc nulls last
   limit 1;
  if not found then
    raise exception '매칭된 레슨을 찾을 수 없습니다.';
  end if;

  update public.ln_match_candidates
     set sales_excluded = v_on,
         sales_excluded_at = case when v_on then now() else null end,
         sales_excluded_note = case when v_on then nullif(btrim(coalesce(p_note, '')), '') else null end
   where id = c.id;

  return jsonb_build_object('ok', true, 'candidate_id', c.id, 'lesson_no', c.lesson_no, 'excluded', v_on);
end;
$fn$;

revoke all on function public.ln_admin_sales_exclude(integer, bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.ln_admin_sales_exclude(integer, bigint, boolean, text) to authenticated, service_role;
comment on function public.ln_admin_sales_exclude(integer, bigint, boolean, text) is
  '월 매출 집계에서만 제외(sales_excluded). 레슨 신청·매칭 데이터는 삭제하지 않는다';

/* ---------- 5) 확인 ---------- */
select (select count(*) from public.ln_match_candidates where sales_excluded) as excluded_rows,
       (select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'ln_admin_sales_month') as sales_fn;

commit;

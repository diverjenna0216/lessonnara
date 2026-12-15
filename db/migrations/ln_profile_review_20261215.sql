-- 레슨나라 — 관리자 ‘현행화 확인 완료’ (2026-12-15, v=20261215c)
-- 요청: 제이(@jei338) 님 피클 — 현행화가 끝난 선생님 목록을 관리자가 한 명씩/한 번에
--       ‘확인 완료’로 정리하고, 선생님이 다시 정보를 고치면 자동으로 다시 미확인으로 올라오게.
--
-- ■ 새 컬럼
--   t_member.m_profile_reviewed_at timestamptz — 관리자가 ‘현행화 확인 완료’를 누른 시각(한국 시간 아님, timestamptz).
--   · 미확인 판정:  m_profile_updated_at IS NOT NULL
--                  AND (m_profile_reviewed_at IS NULL OR m_profile_updated_at > m_profile_reviewed_at)
--   · 선생님이 현행화 링크(ln_profile_update)로 다시 저장하면 m_profile_updated_at = now() 가 갱신되어
--     자동으로 다시 ‘미확인’이 됩니다(트리거·추가 코드 없음 — 두 시각의 대소 비교만 씁니다).
--
-- ■ 함수
--   ln_admin_mark_profile_reviewed(p_member_ids int[]) — 관리자 전용. 단건·일괄 확인 완료.
--   ln_admin_profile_review_stats()                    — 관리자 전용. 대시보드 카드 숫자(미확인/전체 완료/미완료).
--
-- ■ 안전장치
--   · 두 함수 모두 public.ln_assert_admin() 로 관리자(is_lessonnara_admin)만 실행됩니다.
--     (security definer + search_path 고정, anon·비관리자 authenticated 는 EXECUTE 권한 없음)
--   · 확인 시각은 greatest(now(), m_profile_updated_at) 으로 기록합니다.
--     서버 시계·시간대 차이로 m_profile_updated_at 이 아주 조금 앞서 있어도
--     ‘확인했는데도 계속 미확인’으로 남지 않게 하기 위함입니다.
--   · m_profile_updated_at 이 없는(아직 현행화 전인) 행은 건드리지 않습니다.
--   · 기존 48명의 m_profile_updated_at·다른 컬럼은 전혀 수정하지 않습니다(컬럼 추가 + 함수 생성만).
--   · 되돌리기: db/migrations/ln_profile_review_20261215_rollback.sql
begin;

/* 1) 컬럼 */
alter table public.t_member add column if not exists m_profile_reviewed_at timestamptz;

comment on column public.t_member.m_profile_reviewed_at is
  '관리자 현행화 확인 완료 시각 — null 이거나 m_profile_updated_at 보다 이르면 미확인(관리자 화면 #/admin 전용)';

/* 2) 단건·일괄 ‘확인 완료’ */
create or replace function public.ln_admin_mark_profile_reviewed(p_member_ids int[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_ids int[];
  v_items jsonb;
begin
  perform public.ln_assert_admin();
  if p_member_ids is null or array_length(p_member_ids, 1) is null then
    raise exception '확인 완료로 표시할 선생님을 선택해 주세요.';
  end if;
  if array_length(p_member_ids, 1) > 500 then
    raise exception '한 번에 500명까지 확인 완료로 표시할 수 있습니다.';
  end if;

  select array_agg(distinct x) into v_ids from unnest(p_member_ids) x where x is not null;
  if v_ids is null then
    raise exception '확인 완료로 표시할 선생님을 선택해 주세요.';
  end if;

  with upd as (
    update public.t_member m
       set m_profile_reviewed_at = greatest(now(), coalesce(m.m_profile_updated_at, now()))
     where m.m_user_no = any (v_ids)
       and m.m_profile_updated_at is not null
       and (m.m_profile_reviewed_at is null or m.m_profile_updated_at > m.m_profile_reviewed_at)
    returning m.m_user_no, m.m_profile_reviewed_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'm_user_no', u.m_user_no,
           'm_profile_reviewed_at', u.m_profile_reviewed_at) order by u.m_user_no), '[]'::jsonb)
    into v_items
    from upd u;

  return jsonb_build_object(
    'ok', true,
    'count', jsonb_array_length(v_items),
    'items', v_items
  );
end;
$fn$;

/* 3) 대시보드 카드 숫자 — 선생님 관리 목록과 똑같은 모집단
      (활성 전체 + 비활성 중 과목·선생님 구분이 있는 계정) */
create or replace function public.ln_admin_profile_review_stats() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v jsonb;
begin
  perform public.ln_assert_admin();
  with pop as (
    select m.m_profile_updated_at, m.m_profile_reviewed_at
      from public.t_member m
     where m.m_lesson_yn = 1
        or (coalesce(m.m_lesson_yn, 0) <> 1
            and m.m_subject_1 is not null
            and m.m_teacher_type is not null)
  )
  select jsonb_build_object(
    'population', count(*),
    'done', count(*) filter (where m_profile_updated_at is not null),
    'undone', count(*) filter (where m_profile_updated_at is null),
    'unreviewed', count(*) filter (
      where m_profile_updated_at is not null
        and (m_profile_reviewed_at is null or m_profile_updated_at > m_profile_reviewed_at)),
    'reviewed', count(*) filter (
      where m_profile_updated_at is not null
        and m_profile_reviewed_at is not null
        and m_profile_updated_at <= m_profile_reviewed_at)
  ) into v from pop;
  return v;
end;
$fn$;

/* 4) 권한 — 관리자(authenticated + is_lessonnara_admin)만 실행 */
revoke all on function public.ln_admin_mark_profile_reviewed(int[]) from public, anon, authenticated;
revoke all on function public.ln_admin_profile_review_stats() from public, anon, authenticated;
grant execute on function public.ln_admin_mark_profile_reviewed(int[]) to authenticated, service_role;
grant execute on function public.ln_admin_profile_review_stats() to authenticated, service_role;

commit;

select 'ln_profile_review_20261215 ok' as step,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 't_member'
           and column_name = 'm_profile_reviewed_at') as col_added,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname in ('ln_admin_mark_profile_reviewed', 'ln_admin_profile_review_stats')) as fn_count,
       (select count(*) from public.t_member where m_profile_updated_at is not null) as profile_done_rows,
       (select count(*) from public.t_member where m_profile_reviewed_at is not null) as reviewed_rows;

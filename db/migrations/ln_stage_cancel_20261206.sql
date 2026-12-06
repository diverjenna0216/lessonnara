-- =============================================================
-- 2026-12-06 — 관리자 레슨 진행 상태에 ‘취소’ 단계 추가
--   관리자 목록·상세에서 ‘취소’를 고를 수 있게 하려면 ① ln_admin_stage 의 허용 목록과
--   ② bd_stage CHECK 제약(t_bbs_type_formail_bd_stage_chk)에 ‘취소’가 있어야 한다.
--   그 외 동작(단계 저장·bd_etc 동기화)은 기존과 동일하다.
--   데이터는 건드리지 않는다(함수 교체 + 제약 재정의만).
--   기존 행은 모두 허용 목록 안의 값이라 제약 재정의는 즉시 통과한다.
--   되돌리기: ln_stage_cancel_20261206_rollback.sql
-- =============================================================
begin;

/* ① bd_stage CHECK 제약에 ‘취소’ 추가 */
alter table public.t_bbs_type_formail drop constraint if exists t_bbs_type_formail_bd_stage_chk;
alter table public.t_bbs_type_formail
  add constraint t_bbs_type_formail_bd_stage_chk
  check (bd_stage = any (array['신규문의'::text,'상담완료'::text,'선생님 응답대기'::text,'학부모 선택대기'::text,'예치금 대기'::text,'방문상담 예정'::text,'첫수업/정산대기'::text,'완료'::text,'취소'::text]));

/* ② ln_admin_stage 허용 목록에 ‘취소’ 추가 */
create or replace function public.ln_admin_stage(p_lesson_no int, p_stage text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_stage text := btrim(coalesce(p_stage, ''));
begin
  perform public.ln_assert_admin();
  if v_stage not in ('신규문의','상담완료','선생님 응답대기','학부모 선택대기','예치금 대기','방문상담 예정','첫수업/정산대기','완료','취소') then
    raise exception '진행 단계를 확인해주세요.';
  end if;

  update public.t_bbs_type_formail
     set bd_stage = v_stage, bd_etc = public.ln_stage_etc(v_stage)
   where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;
  return jsonb_build_object('ok', true, 'stage', v_stage, 'etc', public.ln_stage_etc(v_stage));
end;
$fn$;

commit;

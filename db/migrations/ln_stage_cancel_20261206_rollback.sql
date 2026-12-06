-- 되돌리기 — ln_admin_stage 와 bd_stage CHECK 제약을 ‘취소’ 없는 원래 허용 목록으로 되돌린다.
-- (이미 ‘취소’로 저장된 행이 있다면 제약 재정의가 실패한다. 먼저 그 행의 단계를 바꾼 뒤 실행할 것)
begin;

alter table public.t_bbs_type_formail drop constraint if exists t_bbs_type_formail_bd_stage_chk;
alter table public.t_bbs_type_formail
  add constraint t_bbs_type_formail_bd_stage_chk
  check (bd_stage = any (array['신규문의'::text,'상담완료'::text,'선생님 응답대기'::text,'학부모 선택대기'::text,'예치금 대기'::text,'방문상담 예정'::text,'첫수업/정산대기'::text,'완료'::text]));

create or replace function public.ln_admin_stage(p_lesson_no int, p_stage text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_stage text := btrim(coalesce(p_stage, ''));
begin
  perform public.ln_assert_admin();
  if v_stage not in ('신규문의','상담완료','선생님 응답대기','학부모 선택대기','예치금 대기','방문상담 예정','첫수업/정산대기','완료') then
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

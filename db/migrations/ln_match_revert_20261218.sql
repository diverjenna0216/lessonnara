-- =============================================================================
-- 레슨나라 · 2026-12-18e
-- 관리자 매칭 확정 취소(ln_admin_match_revert)
--
--  제이(@jei338) 님 피클 요청:
--   · #/admin 레슨 상세 3단계 ‘최종 확정’(매칭 확정 완료) 화면에서 [매칭 확정 취소]
--   · 누르면 확정을 풀고 진행 단계를 다시 ‘선생님 추천중’(후보를 다시 찾는 단계 =
--     DB 값 ‘선생님 응답대기’)으로 되돌려 다른 선생님을 찾거나 재확정할 수 있게 한다.
--   · 선생님 응답(response·responded_at·proceed)·응답 링크(token)는 지우지 않는다.
--   · 정산 완료(fee_settled_at) 건은 막고 [정산 완료 취소]를 먼저 하도록 안내한다.
--
--  ln_admin_select_teacher(2026-12-06 예치금 폐지판)가 설정하는 값만 정확히 되돌린다:
--     selected = false, selected_at = null, deposit_status = 'none',
--     deposit_confirmed_at = null  + t_bbs_type_formail.bd_selected_teacher = null,
--     bd_stage/bd_etc = ‘선생님 응답대기’(ln_stage_etc)
--  ※ 선생님이 입력한 일정(report_at·consult_date·first_lesson_date)·정산 금액은 남긴다.
--     (일정 캘린더·매출 집계는 selected 인 후보만 보므로 화면에는 다시 뜨지 않고,
--      같은 선생님으로 재확정하면 그대로 이어진다.)
--  ※ 데이터 변경 없음 — 함수 생성만 한다. 테스트는 트랜잭션 안에서만 돌리고 롤백한다.
--
--  되돌리기: ln_match_revert_20261218_rollback.sql
-- =============================================================================
begin;

create or replace function public.ln_admin_match_revert(
  p_lesson_no integer, p_candidate_id bigint default null, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c record;
  v_prev_stage text;
  v_stage text := '선생님 응답대기';
begin
  perform public.ln_assert_admin();

  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and (
       (p_candidate_id is not null and id = p_candidate_id)
       or (p_candidate_id is null and selected)
     )
   order by selected desc, selected_at desc nulls last
   limit 1;
  if not found then
    raise exception '매칭이 확정된 선생님이 없습니다. 화면을 새로 고침한 뒤 다시 확인해 주세요.';
  end if;
  if not c.selected then
    raise exception '이 후보는 매칭 확정 상태가 아닙니다. 화면을 새로 고침한 뒤 다시 확인해 주세요.';
  end if;

  /* 정산 완료 건 보호 — 정산을 먼저 취소해야 매칭 확정을 풀 수 있다 */
  if c.fee_settled_at is not null then
    raise exception '정산 완료된 건은 매칭 확정을 취소할 수 없습니다. [정산 완료 취소]를 먼저 눌러 주세요.'
      using errcode = 'P0001', hint = 'settled';
  end if;

  select bd_stage into v_prev_stage
    from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then
    raise exception '레슨 신청을 찾을 수 없습니다.';
  end if;
  /* 취소된 레슨을 되살리지 않는다 */
  if btrim(coalesce(v_prev_stage, '')) = '취소' then
    raise exception '취소된 레슨은 매칭 확정을 취소할 수 없습니다. 필요하면 진행 상태를 먼저 바꿔 주세요.';
  end if;

  update public.ln_match_candidates
     set selected = false,
         selected_at = null,
         deposit_status = 'none',
         deposit_confirmed_at = null,
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = v_stage,
         bd_etc = public.ln_stage_etc(v_stage),
         bd_selected_teacher = null
   where bd_idx = p_lesson_no;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note, payload)
      values (c.teacher_no, '매칭 확정 취소',
              '레슨 #' || p_lesson_no
                || coalesce(' · 사유: ' || nullif(btrim(coalesce(p_reason, '')), ''), ''),
              jsonb_build_object('lesson_no', p_lesson_no, 'candidate_id', c.id,
                                 'previous_stage', v_prev_stage, 'stage', v_stage,
                                 'had_schedule', (c.consult_date is not null
                                                  or c.first_lesson_date is not null
                                                  or c.report_at is not null),
                                 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
  end if;

  return jsonb_build_object(
    'ok', true,
    'candidate_id', c.id,
    'teacher_no', c.teacher_no,
    'lesson_no', p_lesson_no,
    'stage', v_stage,
    'previous_stage', v_prev_stage,
    'deposit_status', 'none',
    'had_schedule', (c.consult_date is not null or c.first_lesson_date is not null
                     or c.report_at is not null),
    'response_kept', c.response
  );
end;
$function$;

comment on function public.ln_admin_match_revert(integer, bigint, text) is
  '2026-12-18e 매칭 확정 취소 — 정산 전 확정만 해제(selected·deposit_status 원복), 진행 단계는 선생님 응답대기로. 정산 완료 건은 거부.';

revoke all on function public.ln_admin_match_revert(integer, bigint, text) from public;
grant execute on function public.ln_admin_match_revert(integer, bigint, text) to authenticated, service_role;

commit;

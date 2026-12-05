-- =========================================================
-- 레슨나라 — 관리자 선생님 숨김(비공개)·삭제 기능 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클 — 관리자 화면에서 선생님을 직접 숨기거나 삭제
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
-- =========================================================

-- 1) 선생님 공개/숨김 전환 (m_lesson_yn 1 ↔ 0)
create or replace function public.ln_admin_teacher_visibility(p_teacher_no integer, p_visible boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_old public.t_member%rowtype;
  v_status text;
  v_yn integer;
begin
  perform public.ln_assert_admin();

  select * into v_old
    from public.t_member
   where m_user_no = p_teacher_no
     and m_subject_1 is not null;

  if not found then
    raise exception '선생님을 찾을 수 없습니다.';
  end if;

  v_yn := case when p_visible then 1 else 0 end;

  v_status := coalesce(nullif(btrim(v_old.m_status), ''), '활성');
  if p_visible and v_status in ('비활성', '탈퇴요청') then
    v_status := '활성';
  elsif not p_visible and v_status in ('활성', '미확인') then
    v_status := '비활성';
  end if;

  update public.t_member
     set m_lesson_yn = v_yn,
         m_status = v_status,
         m_profile_updated_at = case when p_visible then now() else m_profile_updated_at end
   where m_user_no = p_teacher_no;

  insert into public.ln_teacher_logs (teacher_no, action, note, payload)
    values (p_teacher_no,
            '관리자 공개 상태 변경',
            case when p_visible then '공개 전환' else '숨김(비공개) 처리' end,
            jsonb_build_object('lesson_yn', v_yn, 'status', v_status,
                               'before_lesson_yn', v_old.m_lesson_yn, 'before_status', v_old.m_status));

  return jsonb_build_object('ok', true, 'teacher_no', p_teacher_no,
                            'visible', p_visible, 'lesson_yn', v_yn, 'status', v_status);
end;
$function$;

revoke all on function public.ln_admin_teacher_visibility(integer, boolean) from public;
revoke all on function public.ln_admin_teacher_visibility(integer, boolean) from anon;
grant execute on function public.ln_admin_teacher_visibility(integer, boolean) to authenticated, service_role;

-- 2) 선생님 삭제
--    실제 매칭 이력(ln_match_candidates)이 있으면 p_purge_history=false 일 때 삭제하지 않고
--    확인용 요약(ok=false, needs_confirm=true)을 돌려준다. 관리자 화면은 이 값을 받아
--    "매칭 이력까지 함께 삭제" 확인을 한 번 더 받은 뒤 p_purge_history=true 로 다시 호출한다.
--    현행화 토큰·로그는 삭제 대상이지만 확인을 요구하지는 않는다(등록만 해도 토큰 1건이 생김).
--    선생님 계정이 남긴 레슨 신청 글·게시글·댓글은 회원 기록이므로 지우지 않고 그대로 둔다.
create or replace function public.ln_admin_delete_teacher(p_teacher_no integer, p_purge_history boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_name text;
  v_cand integer := 0;
  v_tok integer := 0;
  v_log integer := 0;
  v_lesson_post integer := 0;
  v_normal_post integer := 0;
  v_comment integer := 0;
begin
  perform public.ln_assert_admin();

  select m_name into v_name
    from public.t_member
   where m_user_no = p_teacher_no
     and m_subject_1 is not null;

  if not found then
    raise exception '선생님을 찾을 수 없습니다. (이미 삭제되었거나 선생님 계정이 아닙니다)';
  end if;

  select count(*) into v_cand from public.ln_match_candidates where teacher_no = p_teacher_no;
  select count(*) into v_tok from public.ln_teacher_tokens where teacher_no = p_teacher_no;
  select count(*) into v_log from public.ln_teacher_logs where teacher_no = p_teacher_no;
  select count(*) into v_lesson_post from public.t_bbs_type_formail where m_user_no = p_teacher_no;
  select count(*) into v_normal_post from public.t_bbs_type_normal where m_user_no = p_teacher_no;
  select count(*) into v_comment from public.t_bbs_comment where m_user_no = p_teacher_no;

  if v_cand > 0 and not p_purge_history then
    return jsonb_build_object(
      'ok', false,
      'needs_confirm', true,
      'teacher_no', p_teacher_no,
      'name', v_name,
      'match_candidates', v_cand,
      'tokens', v_tok,
      'logs', v_log,
      'lesson_posts', v_lesson_post,
      'normal_posts', v_normal_post,
      'comments', v_comment
    );
  end if;

  delete from public.ln_match_candidates where teacher_no = p_teacher_no;
  delete from public.ln_teacher_tokens where teacher_no = p_teacher_no;
  delete from public.ln_teacher_logs where teacher_no = p_teacher_no;
  -- 게시글·댓글 본문은 회원 기록이라 그대로 두되, 삭제된 회원번호를 가리키지 않도록 연결만 끊는다.
  -- (신규 등록 RPC가 max(m_user_no)+1 을 쓰므로 삭제 후 번호가 재사용될 수 있음)
  update public.t_bbs_type_formail set m_user_no = null where m_user_no = p_teacher_no;
  update public.t_bbs_type_normal set m_user_no = null where m_user_no = p_teacher_no;
  update public.t_bbs_comment set m_user_no = null where m_user_no = p_teacher_no;
  delete from public.t_member where m_user_no = p_teacher_no and m_subject_1 is not null;

  if not found then
    raise exception '선생님을 삭제하지 못했습니다.';
  end if;

  return jsonb_build_object(
    'ok', true,
    'deleted', p_teacher_no,
    'name', v_name,
    'removed', jsonb_build_object(
      'match_candidates', v_cand,
      'tokens', v_tok,
      'logs', v_log
    ),
    'kept', jsonb_build_object(
      'lesson_posts', v_lesson_post,
      'normal_posts', v_normal_post,
      'comments', v_comment
    )
  );
end;
$function$;

revoke all on function public.ln_admin_delete_teacher(integer, boolean) from public;
revoke all on function public.ln_admin_delete_teacher(integer, boolean) from anon;
grant execute on function public.ln_admin_delete_teacher(integer, boolean) to authenticated, service_role;

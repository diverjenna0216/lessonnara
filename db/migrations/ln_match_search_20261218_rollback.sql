-- 되돌리기: 레슨나라 관리자 ‘선생님 직접 검색’ 조건 확장 (2026-12-18, v=20261218g)
-- 4인자 함수를 지우고, ln_match_search_20261215.sql 의 원래 2인자 함수로 되돌립니다(데이터 변경 0건).
begin;

drop function if exists public.ln_admin_search_teachers(text, int, text, text);

create or replace function public.ln_admin_search_teachers(p_q text, p_lesson_no int default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_q text := btrim(coalesce(p_q, ''));
  v_digits text := regexp_replace(coalesce(p_q, ''), '[^0-9]', '', 'g');
  v_out jsonb;
begin
  perform public.ln_assert_admin();
  if v_q = '' then
    raise exception '이름이나 연락처를 입력해 주세요.';
  end if;
  if length(v_q) < 2 and length(v_digits) < 2 then
    raise exception '이름은 두 글자 이상, 연락처는 숫자 두 자리 이상으로 입력해 주세요.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'teacher_no', t.m_user_no,
           'name', t.m_name,
           'masked', public.ln_mask_name(t.m_name),
           'phone', nullif(btrim(concat_ws('-', t.m_cell_1, t.m_cell_2, t.m_cell_3)), ''),
           'sex', t.m_sex,
           'status', coalesce(t.m_status, '활성'),
           'inactive', (coalesce(t.m_lesson_yn, 0) <> 1),
           'verified', coalesce(t.m_verified, false),
           'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
           'subject_2', t.m_subject_2, 'kind_2', t.m_subject_kind_2,
           'instrument', t.m_instrument_name,
           'career', t.m_career, 'teacher_type', t.m_teacher_type,
           'area', t.m_introduction, 'days', t.m_lesson_days,
           'profile_updated_at', t.m_profile_updated_at,
           'candidate_id', t.candidate_id,
           'token', t.token,
           'response', t.cand_response,
           'selected', t.selected,
           'deposit_status', t.deposit_status
         ) order by t.name_rank, t.is_inactive, t.visit_rank, t.m_name), '[]'::jsonb)
    into v_out
    from (
      select m.m_user_no, m.m_name, m.m_sex, m.m_status, m.m_lesson_yn, m.m_verified,
             m.m_subject_1, m.m_subject_kind_1, m.m_subject_2, m.m_subject_kind_2,
             m.m_instrument_name, m.m_career, m.m_teacher_type, m.m_introduction, m.m_lesson_days,
             m.m_profile_updated_at, m.m_cell_1, m.m_cell_2, m.m_cell_3,
             (coalesce(m.m_lesson_yn, 0) <> 1) as is_inactive,
             (case when btrim(m.m_name) = v_q then 0
                   when m.m_name ilike v_q || '%' then 1
                   when m.m_name ilike '%' || v_q || '%' then 2
                   else 3 end) as name_rank,
             (case when m.m_visit_date is null then 1 else 0 end) as visit_rank,
             c.id as candidate_id, c.token, c.response as cand_response,
             c.selected, c.deposit_status
        from public.t_member m
        left join public.ln_match_candidates c
          on c.lesson_no = p_lesson_no and c.teacher_no = m.m_user_no
       where (coalesce(m.m_lesson_yn, 0) = 1 or m.m_subject_1 is not null)
         and coalesce(m.m_status, '활성') not in ('탈퇴', '탈퇴요청')
         and (
           (length(v_q) >= 2 and m.m_name ilike '%' || v_q || '%')
           or (length(v_digits) >= 2
               and regexp_replace(concat_ws('', m.m_cell_1, m.m_cell_2, m.m_cell_3), '[^0-9]', '', 'g')
                   like '%' || v_digits || '%')
         )
       order by name_rank, is_inactive, visit_rank, m.m_name
       limit 20
    ) t;

  return v_out;
end;
$fn$;

revoke all on function public.ln_admin_search_teachers(text, int) from public, anon, authenticated;
grant execute on function public.ln_admin_search_teachers(text, int) to authenticated, service_role;

commit;

select 'ln_match_search_20261218 rollback ok' as step,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'ln_admin_search_teachers') as fn_count;

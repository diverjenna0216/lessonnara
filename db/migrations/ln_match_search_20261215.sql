-- 레슨나라 — 관리자 매칭 ‘선생님 직접 검색 추가’ (2026-12-15, v=20261215c)
-- 요청: 제이(@jei338) 님 피클 — ‘조건 맞는 선생님 추천’에 없는 선생님을
--       이름·연락처로 찾아 그 레슨의 후보로 바로 추가하고 싶다(비활성·휴식·미확인 포함).
--
-- ■ 함수
--   ln_admin_search_teachers(p_q text, p_lesson_no int)  — 관리자 전용 검색. 이름/연락처(숫자 무관·뒤 4자리 포함).
--        · 공개 목록에 없는 비활성·휴식·미확인 선생님까지 포함(탈퇴·탈퇴요청 제외), 최대 20명.
--        · 이미 그 레슨의 후보면 candidate_id 를 함께 돌려주어 화면에서 ‘이미 후보’로 표시합니다.
--   ln_admin_add_candidate(p_lesson_no int, p_teacher_no int) — 관리자 전용. 후보 즉시 추가.
--        · 기존 추천 후보와 똑같이 ln_match_candidates 에 한 줄을 만들고 응답 토큰(기본값)이 생겨
--          [카톡 문구+링크]·[상세 보기]·[학부모 전달용 요약]·[매칭 확정]·일정·정산 흐름을 그대로 씁니다.
--        · 이미 후보면 새 줄을 만들지 않고 응답 링크만 살아 있게 두고 already=true 로 알려 줍니다.
--        · 진행 단계가 ‘신규문의’·‘상담완료’일 때만 ‘선생님 응답대기’로 올립니다(ln_admin_prepare_links 와 동일).
--
-- ■ 안전장치
--   · 두 함수 모두 public.ln_assert_admin() — 관리자만 실행(security definer + search_path 고정).
--   · anon·비관리자에게는 EXECUTE 권한을 주지 않습니다.
--   · 되돌리기: db/migrations/ln_match_search_20261215_rollback.sql
begin;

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

create or replace function public.ln_admin_add_candidate(p_lesson_no int, p_teacher_no int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_member record;
  v_already boolean;
  v_stage text;
  v_row record;
begin
  perform public.ln_assert_admin();
  if p_lesson_no is null or p_teacher_no is null then
    raise exception '레슨 신청과 선생님을 확인해 주세요.';
  end if;
  if not exists (select 1 from public.t_bbs_type_formail where bd_idx = p_lesson_no) then
    raise exception '레슨 신청을 찾을 수 없습니다.';
  end if;

  select m.m_user_no, m.m_name, coalesce(m.m_status, '활성') as m_status, coalesce(m.m_lesson_yn, 0) as m_lesson_yn
    into v_member
    from public.t_member m
   where m.m_user_no = p_teacher_no;
  if not found then
    raise exception '선생님을 찾을 수 없습니다.';
  end if;
  if v_member.m_status in ('탈퇴', '탈퇴요청') then
    raise exception '탈퇴한 회원은 후보로 추가할 수 없습니다.';
  end if;

  select exists (
    select 1 from public.ln_match_candidates
     where lesson_no = p_lesson_no and teacher_no = p_teacher_no
  ) into v_already;

  insert into public.ln_match_candidates (lesson_no, teacher_no, sent_at, created_by)
  values (p_lesson_no, p_teacher_no, now(), 'admin-direct')
  on conflict (lesson_no, teacher_no) do update
    set sent_at = coalesce(public.ln_match_candidates.sent_at, now()),
        updated_at = now();

  update public.t_bbs_type_formail
     set bd_stage = '선생님 응답대기'
   where bd_idx = p_lesson_no
     and bd_stage in ('신규문의', '상담완료');

  select bd_stage into v_stage from public.t_bbs_type_formail where bd_idx = p_lesson_no;

  select c.id as candidate_id, c.token, c.response, c.selected, c.deposit_status
    into v_row
    from public.ln_match_candidates c
   where c.lesson_no = p_lesson_no and c.teacher_no = p_teacher_no;

  if not v_already then
    insert into public.ln_teacher_logs (teacher_no, action, note, payload)
    values (p_teacher_no, '관리자 직접 후보 추가', '레슨 #' || p_lesson_no,
            jsonb_build_object('lesson_no', p_lesson_no, 'candidate_id', v_row.candidate_id));
  end if;

  return jsonb_build_object(
    'ok', true,
    'already', v_already,
    'stage', v_stage,
    'teacher_no', p_teacher_no,
    'name', v_member.m_name,
    'masked', public.ln_mask_name(v_member.m_name),
    'status', v_member.m_status,
    'inactive', (v_member.m_lesson_yn <> 1),
    'candidate_id', v_row.candidate_id,
    'token', v_row.token,
    'response', v_row.response,
    'selected', v_row.selected,
    'deposit_status', v_row.deposit_status
  );
end;
$fn$;

revoke all on function public.ln_admin_search_teachers(text, int) from public, anon, authenticated;
revoke all on function public.ln_admin_add_candidate(int, int) from public, anon, authenticated;
grant execute on function public.ln_admin_search_teachers(text, int) to authenticated, service_role;
grant execute on function public.ln_admin_add_candidate(int, int) to authenticated, service_role;

commit;

select 'ln_match_search_20261215 ok' as step,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname in ('ln_admin_search_teachers', 'ln_admin_add_candidate')) as fn_count;

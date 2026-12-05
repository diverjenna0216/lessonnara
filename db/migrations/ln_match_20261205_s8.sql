-- 레슨나라 비활성 선생님 1,473명 관리자·현행화 확장 (2026-12-05) — S8
-- 공개 목록(public_teachers_view, #/teachers)은 계속 m_lesson_yn = 1만 노출합니다.
-- 이 마이그레이션은 관리자 화면·매칭 추천·프로필 현행화·CSV 내보내기에서만 비활성 선생님을 다룹니다.
begin;

/* =========================================================
   1) 활동 상태에 '비활성' 추가
      - '비활성' = 예전 미승인·휴면 선생님 계정(공개 목록 미노출, m_lesson_yn = 0)
      - '휴식'   = 활동 중이던 선생님이 스스로 쉬기로 한 상태(현행화 링크/응답 링크에서 선택)
   ========================================================= */
alter table public.t_member drop constraint if exists t_member_m_status_chk;
alter table public.t_member add constraint t_member_m_status_chk
  check (m_status in ('활성','미확인','휴식','비활성','탈퇴요청'));

-- 2) 레거시 휴면 선생님(과목·선생님 구분이 있는 m_lesson_yn = 0)을 '휴식'에서 '비활성'으로 구분
--    (스스로 휴식한 이력이 있는 경우는 ln_teacher_logs에 남으므로 여기서는 대상이 없음)
update public.t_member m
   set m_status = '비활성'
 where coalesce(m.m_lesson_yn, 0) = 0
   and m.m_status = '휴식'
   and m.m_subject_1 is not null
   and m.m_teacher_type is not null
   and not exists (
     select 1 from public.ln_teacher_logs l
      where l.teacher_no = m.m_user_no and l.action in ('휴식 전환', '휴식 전환(응답 링크)')
   );

/* =========================================================
   3) ln_admin_recommend(lesson_no, include_inactive)
      - 기본: 지금처럼 활성/미확인 선생님만 추천(최대 40명)
      - p_include_inactive = true: 비활성 선생님도 점수순 최대 15명까지 함께 추천
        (비활성은 -30점, 화면에서 '비활성' 배지로 구분)
   ========================================================= */
drop function if exists public.ln_admin_recommend(int);

create function public.ln_admin_recommend(p_lesson_no int, p_include_inactive boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_lesson record;
  v_sido text;
  v_gu text;
  v_out jsonb;
begin
  perform public.ln_assert_admin();
  select * into v_lesson from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then
    raise exception '레슨 신청을 찾을 수 없습니다.';
  end if;
  v_sido := public.ln_sido(v_lesson.bd_addr_1);
  v_gu := public.ln_sigungu(v_lesson.bd_addr_1);

  with cand as (
    select
      m.m_user_no as teacher_no,
      m.m_name,
      public.ln_mask_name(m.m_name) as masked,
      m.m_sex,
      m.m_subject_1, m.m_subject_kind_1, m.m_subject_2, m.m_subject_kind_2,
      m.m_instrument_name, m.m_career, m.m_school_2 as school, m.m_school_3 as grad_school,
      m.m_major_1 as major, m.m_teacher_type, m.m_introduction as area, m.m_lesson_days as days,
      m.m_status, coalesce(m.m_verified, false) as verified, m.m_visit_date::date as reg_date,
      (coalesce(m.m_lesson_yn, 0) <> 1) as is_inactive,
      c.id as candidate_id, c.token, c.deposit_token, c.response as cand_response,
      c.selected, c.deposit_status, c.responded_at,
      (
        (case when m.m_subject_1 = v_lesson.bd_subject_1 and m.m_subject_kind_1 = v_lesson.bd_subject_kind_1 then 40
              when v_lesson.bd_subject_2 is not null and m.m_subject_1 = v_lesson.bd_subject_2
                   and m.m_subject_kind_1 = v_lesson.bd_subject_kind_2 then 34
              when m.m_subject_1 = v_lesson.bd_subject_1 then 22
              when m.m_subject_2 = v_lesson.bd_subject_1 then 14
              else 0 end)
        + (case when coalesce(v_gu, '') <> '' and coalesce(m.m_introduction, '') ilike '%' || v_gu || '%' then 30
                when coalesce(v_sido, '') <> '' and (m.m_sido_1 = v_sido
                     or coalesce(m.m_introduction, '') ilike '%' || v_sido || '%') then 14
                else 0 end)
        + (case when coalesce(m.m_lesson_days, '') <> '' and coalesce(v_lesson.bd_hope_day, '') <> ''
                 and exists (
                   select 1 from regexp_split_to_table(m.m_lesson_days, '\s*,\s*') d
                    where btrim(d) in (select btrim(x) from regexp_split_to_table(v_lesson.bd_hope_day, '\s*,\s*') x)
                 ) then 16 else 0 end)
        + (case when coalesce(m.m_verified, false) then 8 else 0 end)
        + (case when m.m_status = '활성' then 6 else 0 end)
        + least(coalesce(m.m_career, 0), 8)
        + (case when c.response = '가능' then 10 when c.response in ('어려움', '휴식') then -60 else 0 end)
        - (case when coalesce(m.m_lesson_yn, 0) = 1 then 0 else 30 end)
      ) as score
    from public.t_member m
    left join public.ln_match_candidates c
      on c.lesson_no = p_lesson_no and c.teacher_no = m.m_user_no
    where (
        (m.m_lesson_yn = 1 and m.m_status in ('활성', '미확인'))
        or (coalesce(p_include_inactive, false)
            and coalesce(m.m_lesson_yn, 0) <> 1
            and m.m_status = '비활성')
      )
      and m.m_subject_1 is not null
      and coalesce(m.m_school_1, '') <> '탈퇴'
  ),
  ranked as (
    select cand.*,
           row_number() over (partition by is_inactive order by score desc, reg_date desc nulls last) as rn
      from cand
  )
  select jsonb_build_object(
    'lesson', jsonb_build_object(
      'no', v_lesson.bd_idx,
      'writer', v_lesson.bd_writer,
      'sido', v_sido, 'sigungu', v_gu,
      'subject_1', v_lesson.bd_subject_1, 'kind_1', v_lesson.bd_subject_kind_1,
      'subject_2', v_lesson.bd_subject_2, 'kind_2', v_lesson.bd_subject_kind_2,
      'hope_day', v_lesson.bd_hope_day,
      'stage', v_lesson.bd_stage,
      'selected_teacher', v_lesson.bd_selected_teacher
    ),
    'include_inactive', coalesce(p_include_inactive, false),
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'teacher_no', t.teacher_no, 'name', t.m_name, 'masked', t.masked, 'sex', t.m_sex,
        'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
        'instrument', t.m_instrument_name, 'career', t.m_career,
        'school', nullif(t.school, '해당없음'), 'grad_school', nullif(t.grad_school, '해당없음'),
        'major', nullif(t.major, '해당없음'), 'teacher_type', t.m_teacher_type,
        'area', t.area, 'days', t.days, 'status', t.m_status, 'verified', t.verified,
        'inactive', t.is_inactive,
        'reg_date', t.reg_date,
        'candidate_id', t.candidate_id, 'token', t.token, 'deposit_token', t.deposit_token,
        'response', t.cand_response, 'selected', t.selected, 'deposit_status', t.deposit_status,
        'responded_at', t.responded_at,
        'score', t.score
      ) order by t.score desc, t.reg_date desc nulls last)
      from ranked t
     where (t.is_inactive and t.rn <= 15) or (not t.is_inactive and t.rn <= 40)
    ), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

/* =========================================================
   4) ln_admin_prepare_links(lesson_no, teacher_nos[], allow_inactive)
      - 기본: 활성 선생님만 응답 링크 발급
      - p_allow_inactive = true: 비활성 선생님도 후보로 등록·응답 링크 발급
   ========================================================= */
drop function if exists public.ln_admin_prepare_links(int, int[]);

create function public.ln_admin_prepare_links(p_lesson_no int, p_teacher_nos int[], p_allow_inactive boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_ok int[];
begin
  perform public.ln_assert_admin();
  if p_teacher_nos is null or array_length(p_teacher_nos, 1) is null then
    raise exception '선생님을 한 명 이상 선택해주세요.';
  end if;
  if array_length(p_teacher_nos, 1) > 30 then
    raise exception '한 번에 30명까지 만들 수 있습니다.';
  end if;
  if not exists (select 1 from public.t_bbs_type_formail where bd_idx = p_lesson_no) then
    raise exception '레슨 신청을 찾을 수 없습니다.';
  end if;

  select array_agg(distinct x) into v_ok from unnest(p_teacher_nos) x
   where exists (
     select 1 from public.t_member m
      where m.m_user_no = x
        and (m.m_lesson_yn = 1
             or (coalesce(p_allow_inactive, false) and coalesce(m.m_lesson_yn, 0) <> 1 and m.m_status = '비활성'))
   );
  if v_ok is null then
    raise exception '활동 중인 선생님이 아닙니다. 비활성 선생님에게 보내려면 [비활성 선생님 포함]을 켜고 선택해 주세요.';
  end if;

  insert into public.ln_match_candidates (lesson_no, teacher_no, sent_at)
  select p_lesson_no, x, now() from unnest(v_ok) x
  on conflict (lesson_no, teacher_no) do update
    set sent_at = coalesce(public.ln_match_candidates.sent_at, now()), updated_at = now();

  update public.t_bbs_type_formail
     set bd_stage = '선생님 응답대기'
   where bd_idx = p_lesson_no and bd_stage in ('신규문의', '상담완료');

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'teacher_no', c.teacher_no, 'name', m.m_name, 'masked', public.ln_mask_name(m.m_name),
      'token', c.token, 'response', c.response, 'selected', c.selected,
      'status', m.m_status, 'inactive', coalesce(m.m_lesson_yn, 0) <> 1
    ) order by m.m_name), '[]'::jsonb)
      from public.ln_match_candidates c join public.t_member m on m.m_user_no = c.teacher_no
     where c.lesson_no = p_lesson_no and c.teacher_no = any (v_ok)
  );
end;
$fn$;

/* =========================================================
   5) ln_admin_profile_tokens(status) — '비활성' 일괄 토큰 발급(CSV)
      선생님 프로필(과목)이 있는 계정만 대상으로 합니다.
   ========================================================= */
create or replace function public.ln_admin_profile_tokens(p_status text default '미확인') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_status text := btrim(coalesce(p_status, '미확인'));
  v_id int;
begin
  perform public.ln_assert_admin();
  if v_status not in ('활성','미확인','휴식','비활성','탈퇴요청') then
    raise exception '상태를 확인해주세요.';
  end if;

  for v_id in
    select m.m_user_no from public.t_member m
     where coalesce(m.m_status, '활성') = v_status
       and m.m_subject_1 is not null
       and not exists (select 1 from public.ln_teacher_tokens tk
                        where tk.teacher_no = m.m_user_no and tk.kind = 'profile' and not tk.revoked)
  loop
    insert into public.ln_teacher_tokens (teacher_no, kind) values (v_id, 'profile');
  end loop;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'teacher_no', m.m_user_no, 'name', m.m_name, 'masked', public.ln_mask_name(m.m_name),
      'phone', nullif(btrim(concat_ws('-', m.m_cell_1, m.m_cell_2, m.m_cell_3)), ''),
      'area', m.m_introduction, 'subject_1', m.m_subject_1, 'kind_1', m.m_subject_kind_1,
      'instrument', m.m_instrument_name, 'status', m.m_status,
      'inactive', coalesce(m.m_lesson_yn, 0) <> 1,
      'token', tk.token
    ) order by m.m_user_no), '[]'::jsonb)
      from public.t_member m
      join public.ln_teacher_tokens tk
        on tk.teacher_no = m.m_user_no and tk.kind = 'profile' and not tk.revoked
     where coalesce(m.m_status, '활성') = v_status
       and m.m_subject_1 is not null
  );
end;
$fn$;

/* =========================================================
   6) ln_admin_teacher_status — '비활성' 허용
      활성/미확인 → m_lesson_yn = 1, 휴식/비활성/탈퇴요청 → m_lesson_yn = 0
   ========================================================= */
create or replace function public.ln_admin_teacher_status(p_teacher_no int, p_status text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_status text := btrim(coalesce(p_status, ''));
begin
  perform public.ln_assert_admin();
  if v_status not in ('활성','미확인','휴식','비활성','탈퇴요청') then
    raise exception '선생님 상태를 확인해주세요.';
  end if;
  update public.t_member
     set m_status = v_status,
         m_lesson_yn = case when v_status in ('활성','미확인') then 1 else 0 end,
         m_profile_updated_at = case when v_status = '활성' then now() else m_profile_updated_at end
   where m_user_no = p_teacher_no
     and m_subject_1 is not null;
  if not found then raise exception '선생님을 찾을 수 없습니다.'; end if;
  insert into public.ln_teacher_logs (teacher_no, action, note)
    values (p_teacher_no, '관리자 상태 변경', v_status);
  return jsonb_build_object('ok', true, 'status', v_status,
    'lesson_yn', case when v_status in ('활성','미확인') then 1 else 0 end);
end;
$fn$;

revoke all on function public.ln_admin_recommend(int, boolean) from public, anon, authenticated;
revoke all on function public.ln_admin_prepare_links(int, int[], boolean) from public, anon, authenticated;
grant execute on function public.ln_admin_recommend(int, boolean) to authenticated, service_role;
grant execute on function public.ln_admin_prepare_links(int, int[], boolean) to authenticated, service_role;

select 'S8 ok' as step,
  (select count(*) from public.t_member where m_status = '비활성') as inactive_teachers,
  (select count(*) from public.t_member where m_status = '휴식') as rest_teachers,
  (select count(*) from public.t_member where m_lesson_yn = 1) as active_teachers;

commit;

-- 레슨나라 매칭·관리 고도화 (2026-12-05) — S5: 관리자 RPC
begin;

create or replace function public.ln_assert_admin() returns void
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if not public.is_lessonnara_admin() then
    raise exception '관리자 권한이 없습니다.' using errcode = '42501';
  end if;
end;
$fn$;

/* =========================================================
   ln_admin_settings_get / ln_admin_settings_set
   ========================================================= */
create or replace function public.ln_admin_settings_get() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.ln_assert_admin();
  return coalesce((select value from public.ln_settings where key = 'match'), '{}'::jsonb);
end;
$fn$;

create or replace function public.ln_admin_settings_set(p_value jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v jsonb := coalesce(p_value, '{}'::jsonb);
  v_cur jsonb;
  v_amount int;
  v_rate int;
begin
  perform public.ln_assert_admin();
  v_cur := coalesce((select value from public.ln_settings where key = 'match'), '{}'::jsonb);
  v := v_cur || v;

  v_amount := nullif(v->>'deposit_amount', '')::int;
  v_rate := nullif(v->>'fee_rate', '')::int;
  if v_amount is null or v_amount < 0 or v_amount > 200000 then
    raise exception '예치금은 0원 ~ 200,000원 사이로 정해주세요.';
  end if;
  if v_rate is null or v_rate < 0 or v_rate > 100 then
    raise exception '매칭 수수료율은 0 ~ 100 사이(퍼센트)로 정해주세요.';
  end if;
  if length(coalesce(v->>'bank_name', '')) > 40 or length(coalesce(v->>'bank_account', '')) > 60
     or length(coalesce(v->>'bank_holder', '')) > 40 or length(coalesce(v->>'deposit_policy', '')) > 1000 then
    raise exception '입금 계좌 정보를 확인해주세요.';
  end if;

  insert into public.ln_settings (key, value, updated_at) values ('match', v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return v;
end;
$fn$;

/* =========================================================
   ln_admin_recommend(lesson_no) — 조건 맞는 선생님 점수화 추천
   ========================================================= */
create or replace function public.ln_admin_recommend(p_lesson_no int) returns jsonb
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
      ) as score
    from public.t_member m
    left join public.ln_match_candidates c
      on c.lesson_no = p_lesson_no and c.teacher_no = m.m_user_no
    where m.m_lesson_yn = 1
      and m.m_status in ('활성', '미확인')
      and coalesce(m.m_school_1, '') <> '탈퇴'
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
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'teacher_no', t.teacher_no, 'name', t.m_name, 'masked', t.masked, 'sex', t.m_sex,
        'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
        'instrument', t.m_instrument_name, 'career', t.m_career,
        'school', nullif(t.school, '해당없음'), 'grad_school', nullif(t.grad_school, '해당없음'),
        'major', nullif(t.major, '해당없음'), 'teacher_type', t.m_teacher_type,
        'area', t.area, 'days', t.days, 'status', t.m_status, 'verified', t.verified,
        'reg_date', t.reg_date,
        'candidate_id', t.candidate_id, 'token', t.token, 'deposit_token', t.deposit_token,
        'response', t.cand_response, 'selected', t.selected, 'deposit_status', t.deposit_status,
        'responded_at', t.responded_at,
        'score', t.score
      ) order by t.score desc, t.reg_date desc nulls last)
      from (select * from cand order by score desc limit 40) t
    ), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

/* =========================================================
   ln_admin_prepare_links(lesson_no, teacher_nos[])
   후보 등록 + 응답 링크 토큰 발급
   ========================================================= */
create or replace function public.ln_admin_prepare_links(p_lesson_no int, p_teacher_nos int[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_teacher int;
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
   where exists (select 1 from public.t_member m where m.m_user_no = x and m.m_lesson_yn = 1);
  if v_ok is null then
    raise exception '활동 중인 선생님이 아닙니다.';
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
      'token', c.token, 'response', c.response, 'selected', c.selected
    ) order by m.m_name), '[]'::jsonb)
      from public.ln_match_candidates c join public.t_member m on m.m_user_no = c.teacher_no
     where c.lesson_no = p_lesson_no and c.teacher_no = any (v_ok)
  );
end;
$fn$;

/* =========================================================
   ln_admin_select_teacher(lesson_no, teacher_no) — 최종 선택 → 예치금 대기
   ========================================================= */
create or replace function public.ln_admin_select_teacher(p_lesson_no int, p_teacher_no int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  c record;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no and teacher_no = p_teacher_no;
  if not found then
    raise exception '후보로 등록된 선생님이 아닙니다. 먼저 응답 링크를 만들어 주세요.';
  end if;

  update public.ln_match_candidates set selected = false, selected_at = null, updated_at = now()
   where lesson_no = p_lesson_no and teacher_no <> p_teacher_no and selected;
  update public.ln_match_candidates
     set selected = true, selected_at = coalesce(selected_at, now()), updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = '예치금 대기', bd_selected_teacher = p_teacher_no
   where bd_idx = p_lesson_no;

  insert into public.ln_teacher_logs (teacher_no, action, note)
    values (p_teacher_no, '매칭 확정', '레슨 #' || p_lesson_no);

  return jsonb_build_object(
    'ok', true, 'teacher_no', p_teacher_no, 'lesson_no', p_lesson_no,
    'token', c.token, 'deposit_token', c.deposit_token, 'stage', '예치금 대기'
  );
end;
$fn$;

/* =========================================================
   ln_admin_deposit(lesson_no, teacher_no, action)
   action: confirm(입금확인·연락처 공개) / refund / forfeit / reset
   ========================================================= */
create or replace function public.ln_admin_deposit(p_lesson_no int, p_teacher_no int, p_action text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  c record;
  v_stage text;
  v_dep text;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no and teacher_no = p_teacher_no;
  if not found then raise exception '후보 정보를 찾을 수 없습니다.'; end if;
  if not c.selected and p_action = 'confirm' then
    raise exception '최종 선택된 선생님만 입금 확인할 수 있습니다.';
  end if;

  if p_action = 'confirm' then
    v_dep := '입금확인'; v_stage := '방문상담 예정';
  elsif p_action = 'refund' then
    v_dep := '환불'; v_stage := '학부모 선택대기';
  elsif p_action = 'forfeit' then
    v_dep := '몰수'; v_stage := '완료';
  elsif p_action = 'reset' then
    v_dep := 'none'; v_stage := '예치금 대기';
  else
    raise exception '처리 종류를 확인해주세요.';
  end if;

  update public.ln_match_candidates
     set deposit_status = v_dep,
         deposit_confirmed_at = case when p_action = 'confirm' then now() else deposit_confirmed_at end,
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail set bd_stage = v_stage where bd_idx = p_lesson_no;

  insert into public.ln_teacher_logs (teacher_no, action, note)
    values (p_teacher_no, '예치금 ' || v_dep, '레슨 #' || p_lesson_no);

  return jsonb_build_object('ok', true, 'deposit_status', v_dep, 'stage', v_stage);
end;
$fn$;

/* =========================================================
   ln_admin_stage(lesson_no, stage) — 파이프라인 단계 직접 변경
   ========================================================= */
create or replace function public.ln_admin_stage(p_lesson_no int, p_stage text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_stage text := btrim(coalesce(p_stage, ''));
  v_etc text;
begin
  perform public.ln_assert_admin();
  if v_stage not in ('신규문의','상담완료','선생님 응답대기','학부모 선택대기','예치금 대기','방문상담 예정','첫수업/정산대기','완료') then
    raise exception '진행 단계를 확인해주세요.';
  end if;
  v_etc := case v_stage when '신규문의' then '대기' when '상담완료' then '상담중'
                         when '완료' then '연결완료' else '상담중' end;

  update public.t_bbs_type_formail
     set bd_stage = v_stage, bd_etc = v_etc
   where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;
  return jsonb_build_object('ok', true, 'stage', v_stage);
end;
$fn$;

/* =========================================================
   ln_admin_profile_token(teacher_no) — 현행화 링크 토큰 발급/조회
   ========================================================= */
create or replace function public.ln_admin_profile_token(p_teacher_no int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  m record;
  v_token text;
begin
  perform public.ln_assert_admin();
  select * into m from public.t_member where m_user_no = p_teacher_no;
  if not found then raise exception '선생님을 찾을 수 없습니다.'; end if;

  select token into v_token from public.ln_teacher_tokens
   where teacher_no = p_teacher_no and kind = 'profile' and not revoked limit 1;
  if v_token is null then
    insert into public.ln_teacher_tokens (teacher_no, kind) values (p_teacher_no, 'profile')
    returning token into v_token;
  end if;

  return jsonb_build_object(
    'teacher_no', p_teacher_no, 'name', m.m_name, 'masked', public.ln_mask_name(m.m_name),
    'phone', nullif(btrim(concat_ws('-', m.m_cell_1, m.m_cell_2, m.m_cell_3)), ''),
    'status', m.m_status, 'token', v_token
  );
end;
$fn$;

/* =========================================================
   ln_admin_profile_tokens(status) — 상태별 토큰 일괄 발급(CSV 내보내기용)
   ========================================================= */
create or replace function public.ln_admin_profile_tokens(p_status text default '미확인') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_status text := btrim(coalesce(p_status, '미확인'));
  v_id int;
begin
  perform public.ln_assert_admin();
  if v_status not in ('활성','미확인','휴식','탈퇴요청') then
    raise exception '상태를 확인해주세요.';
  end if;

  for v_id in
    select m.m_user_no from public.t_member m
     where coalesce(m.m_status, '활성') = v_status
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
      'token', tk.token
    ) order by m.m_user_no), '[]'::jsonb)
      from public.t_member m
      join public.ln_teacher_tokens tk
        on tk.teacher_no = m.m_user_no and tk.kind = 'profile' and not tk.revoked
     where coalesce(m.m_status, '활성') = v_status
  );
end;
$fn$;

/* =========================================================
   ln_admin_teacher_status / ln_admin_verify
   ========================================================= */
create or replace function public.ln_admin_teacher_status(p_teacher_no int, p_status text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_status text := btrim(coalesce(p_status, ''));
begin
  perform public.ln_assert_admin();
  if v_status not in ('활성','미확인','휴식','탈퇴요청') then
    raise exception '선생님 상태를 확인해주세요.';
  end if;
  update public.t_member
     set m_status = v_status,
         m_lesson_yn = case when v_status in ('활성','미확인') then 1 else 0 end,
         m_profile_updated_at = case when v_status = '활성' then now() else m_profile_updated_at end
   where m_user_no = p_teacher_no;
  if not found then raise exception '선생님을 찾을 수 없습니다.'; end if;
  insert into public.ln_teacher_logs (teacher_no, action, note)
    values (p_teacher_no, '관리자 상태 변경', v_status);
  return jsonb_build_object('ok', true, 'status', v_status);
end;
$fn$;

create or replace function public.ln_admin_verify(p_teacher_no int, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.ln_assert_admin();
  update public.t_member
     set m_verified = coalesce(p_approve, false),
         m_verify_status = case when coalesce(p_approve, false) then 'approved' else 'rejected' end
   where m_user_no = p_teacher_no;
  if not found then raise exception '선생님을 찾을 수 없습니다.'; end if;
  insert into public.ln_teacher_logs (teacher_no, action, note)
    values (p_teacher_no, case when coalesce(p_approve, false) then '인증 승인' else '인증 해제' end, null);
  return jsonb_build_object('ok', true, 'verified', coalesce(p_approve, false));
end;
$fn$;

revoke all on function public.ln_assert_admin() from public, anon, authenticated;
revoke all on function public.ln_admin_settings_get() from public, anon, authenticated;
revoke all on function public.ln_admin_settings_set(jsonb) from public, anon, authenticated;
revoke all on function public.ln_admin_recommend(int) from public, anon, authenticated;
revoke all on function public.ln_admin_prepare_links(int, int[]) from public, anon, authenticated;
revoke all on function public.ln_admin_select_teacher(int, int) from public, anon, authenticated;
revoke all on function public.ln_admin_deposit(int, int, text) from public, anon, authenticated;
revoke all on function public.ln_admin_stage(int, text) from public, anon, authenticated;
revoke all on function public.ln_admin_profile_token(int) from public, anon, authenticated;
revoke all on function public.ln_admin_profile_tokens(text) from public, anon, authenticated;
revoke all on function public.ln_admin_teacher_status(int, text) from public, anon, authenticated;
revoke all on function public.ln_admin_verify(int, boolean) from public, anon, authenticated;

grant execute on function public.ln_admin_settings_get() to authenticated, service_role;
grant execute on function public.ln_admin_settings_set(jsonb) to authenticated, service_role;
grant execute on function public.ln_admin_recommend(int) to authenticated, service_role;
grant execute on function public.ln_admin_prepare_links(int, int[]) to authenticated, service_role;
grant execute on function public.ln_admin_select_teacher(int, int) to authenticated, service_role;
grant execute on function public.ln_admin_deposit(int, int, text) to authenticated, service_role;
grant execute on function public.ln_admin_stage(int, text) to authenticated, service_role;
grant execute on function public.ln_admin_profile_token(int) to authenticated, service_role;
grant execute on function public.ln_admin_profile_tokens(text) to authenticated, service_role;
grant execute on function public.ln_admin_teacher_status(int, text) to authenticated, service_role;
grant execute on function public.ln_admin_verify(int, boolean) to authenticated, service_role;

select 'S5 ok' as step;

commit;

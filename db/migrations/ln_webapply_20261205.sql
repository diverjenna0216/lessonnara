-- =========================================================
-- 레슨나라 — 레슨 상세 웹 지원 폼 + 관리자 매칭 파이프라인 통합 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) 공개 레슨 상세에서 선생님이 로그인 없이 바로 지원(이름·휴대폰·가능 요일/시간·한 줄 어필)
-- 2) ln_lesson_apply: 이름+휴대폰(정규화)으로 t_member 자동 매칭, 미등록은 teacher_no NULL
--    - 응답에는 성공 여부·중복 여부·지원 수만 반환 (회원 정보 절대 미반환)
-- 3) 관리자 매칭 파이프라인(ln_match_candidates)에 '웹 지원'·'수업 가능'으로 자동 합류
--    - teacher_no NULL 후보도 응답 토큰·프로필 요약 복사·최종 선택·예치금·정산 흐름 유지
-- =========================================================
begin;

/* =========================================================
   1) 후보 테이블: 미등록(비회원) 지원자 허용 + 웹 지원 필드
   ========================================================= */
alter table public.ln_match_candidates alter column teacher_no drop not null;

alter table public.ln_match_candidates add column if not exists apply_source text not null default 'admin';
alter table public.ln_match_candidates add column if not exists apply_name text;
alter table public.ln_match_candidates add column if not exists apply_phone text;          -- 숫자만 (중복 판정용)
alter table public.ln_match_candidates add column if not exists apply_phone_display text;  -- 입력한 표기 그대로 (관리자 표시용)
alter table public.ln_match_candidates add column if not exists apply_days text;
alter table public.ln_match_candidates add column if not exists apply_note text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ln_match_candidates_source_chk') then
    alter table public.ln_match_candidates add constraint ln_match_candidates_source_chk
      check (apply_source in ('admin', 'web'));
  end if;
end $$;

-- 같은 레슨에 같은 휴대폰 번호로 중복 지원 금지 (관리자 발급 후보는 apply_phone 이 없어 대상 아님)
create unique index if not exists ln_match_candidates_lesson_phone_uidx
  on public.ln_match_candidates (lesson_no, apply_phone) where apply_phone is not null;

-- 웹 지원 집계용
create index if not exists ln_match_candidates_web_idx
  on public.ln_match_candidates (lesson_no) where apply_source = 'web';

/* =========================================================
   2) 공개 레슨 상세 지원 RPC (로그인 없이)
      - 반환: ok · duplicate · count(댓글+웹 지원 합계) 만. 회원/연락처 정보 없음.
   ========================================================= */
create or replace function public.ln_lesson_apply(
  p_lesson_no int, p_name text, p_phone text, p_days text, p_note text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_display text := btrim(coalesce(p_phone, ''));
  v_days text := nullif(btrim(coalesce(p_days, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_hidden boolean;
  v_teacher int;
  v_exists boolean := false;
  v_count int;
begin
  if p_lesson_no is null then
    raise exception '레슨 번호를 확인해주세요.';
  end if;

  select coalesce(bd_hidden, false) into v_hidden
    from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found or v_hidden then
    raise exception '레슨을 찾을 수 없습니다. 이미 마감되었거나 삭제된 레슨일 수 있습니다.';
  end if;

  if length(v_name) < 1 or length(v_name) > 20 then
    raise exception '이름을 확인해주세요. (20자 이내)';
  end if;
  if v_digits !~ '^01[016789][0-9]{7,8}$' then
    raise exception '휴대폰 번호를 확인해주세요. (예: 010-0000-0000)';
  end if;
  if length(coalesce(v_days, '')) > 80 then
    raise exception '가능 요일·시간은 80자 이내로 적어주세요.';
  end if;
  if length(coalesce(v_note, '')) > 200 then
    raise exception '한 줄 어필은 200자 이내로 적어주세요.';
  end if;
  if v_display = '' then
    v_display := v_digits;
  end if;

  -- 한 레슨에 웹 지원 200건까지만 (단순 도배 완화)
  if (select count(*) from public.ln_match_candidates
       where lesson_no = p_lesson_no and apply_source = 'web') >= 200 then
    raise exception '이 레슨은 지원 접수가 마감되었습니다.';
  end if;

  -- 이름 + 휴대폰(하이픈 제거) 자동 매칭 — 번호가 같으면 연결, 이름까지 같으면 우선
  select m.m_user_no into v_teacher
    from public.t_member m
   where m.m_cell_digits = v_digits
     and m.m_subject_1 is not null
     and coalesce(m.m_school_1, '') <> '탈퇴'
   order by (case when btrim(coalesce(m.m_name, '')) = v_name then 0 else 1 end), m.m_user_no
   limit 1;

  -- 중복 지원 차단 (같은 번호 또는 같은 선생님)
  select exists (
    select 1 from public.ln_match_candidates c
     where c.lesson_no = p_lesson_no
       and (c.apply_phone = v_digits or (v_teacher is not null and c.teacher_no = v_teacher))
  ) into v_exists;

  if v_exists then
    select (select count(*) from public.t_bbs_comment where bd_idx = p_lesson_no and bm_bbs_code = 8)
         + (select count(*) from public.ln_match_candidates where lesson_no = p_lesson_no and apply_source = 'web')
      into v_count;
    return jsonb_build_object('ok', true, 'duplicate', true, 'count', v_count);
  end if;

  if v_teacher is not null then
    insert into public.ln_match_candidates
      (lesson_no, teacher_no, apply_source, apply_name, apply_phone, apply_phone_display,
       apply_days, apply_note, response, avail_days, avail_note, responded_at, sent_at, created_by)
    values
      (p_lesson_no, v_teacher, 'web', v_name, v_digits, v_display,
       v_days, v_note, '가능', v_days, v_note, now(), now(), 'web')
    on conflict (lesson_no, teacher_no) do update
      set apply_source = 'web',
          apply_name = excluded.apply_name,
          apply_phone = excluded.apply_phone,
          apply_phone_display = excluded.apply_phone_display,
          apply_days = excluded.apply_days,
          apply_note = excluded.apply_note,
          response = '가능',
          avail_days = coalesce(excluded.apply_days, public.ln_match_candidates.avail_days),
          avail_note = coalesce(excluded.apply_note, public.ln_match_candidates.avail_note),
          responded_at = coalesce(public.ln_match_candidates.responded_at, now()),
          sent_at = coalesce(public.ln_match_candidates.sent_at, now()),
          updated_at = now();
  else
    insert into public.ln_match_candidates
      (lesson_no, teacher_no, apply_source, apply_name, apply_phone, apply_phone_display,
       apply_days, apply_note, response, avail_days, avail_note, responded_at, sent_at, created_by)
    values
      (p_lesson_no, null, 'web', v_name, v_digits, v_display,
       v_days, v_note, '가능', v_days, v_note, now(), now(), 'web');
  end if;

  -- 첫 웹 지원이면 파이프라인을 '선생님 응답대기'로 (이미 진행된 레슨은 건드리지 않음)
  update public.t_bbs_type_formail
     set bd_stage = '선생님 응답대기'
   where bd_idx = p_lesson_no and bd_stage in ('신규문의', '상담완료');

  select (select count(*) from public.t_bbs_comment where bd_idx = p_lesson_no and bm_bbs_code = 8)
       + (select count(*) from public.ln_match_candidates where lesson_no = p_lesson_no and apply_source = 'web')
    into v_count;

  return jsonb_build_object('ok', true, 'duplicate', false, 'count', v_count);
end;
$fn$;

revoke all on function public.ln_lesson_apply(int, text, text, text, text) from public;
grant execute on function public.ln_lesson_apply(int, text, text, text, text) to anon, authenticated;

/* =========================================================
   3) 공개 레슨 목록/상세에 웹 지원 수 노출 (숫자만)
   ========================================================= */
create or replace view public.public_lessons_view as
 SELECT bd_idx AS lesson_no,
    "left"(bd_writer, 1) || 'OO'::text AS writer_masked,
    bd_reg_date AS reg_date,
    'OO'::text || substr(bd_subject, strpos(bd_subject, ' '::text)) AS title,
    bd_subject_1 AS subject_code_1,
    bd_subject_kind_1 AS subject_kind_code_1,
    bd_subject_2 AS subject_code_2,
    bd_subject_kind_2 AS subject_kind_code_2,
    bd_hope_place AS hope_place,
    bd_hope_place_etc AS hope_place_etc,
    bd_lesson_form AS lesson_form,
    bd_lesson_cnt AS lesson_cnt,
    bd_lesson_min AS lesson_min,
    bd_hope_day AS hope_day,
    bd_start_type AS start_type,
    bd_start_hour AS start_hour,
    bd_end_type AS end_type,
    bd_end_hour AS end_hour,
    bd_study_level AS study_level,
    bd_contact_time AS contact_time,
    ln_sido(bd_addr_1) AS sido,
    ln_sigungu(bd_addr_1) AS sigungu,
    bd_scholarship AS scholarship_code,
    (( SELECT count(*) AS count
           FROM t_bbs_comment c
          WHERE c.bd_idx = t_bbs_type_formail.bd_idx AND c.bm_bbs_code = 8))::integer AS comment_count,
    (( SELECT count(*) AS count
           FROM ln_match_candidates lm
          WHERE lm.lesson_no = t_bbs_type_formail.bd_idx AND lm.apply_source = 'web'))::integer AS web_apply_count
   FROM t_bbs_type_formail
  WHERE COALESCE(bd_hidden, false) = false;

/* =========================================================
   4) 관리자 매칭 현황 — 미등록(teacher_no NULL) 지원자 포함 + 웹 지원 정보
   ========================================================= */
create or replace function public.ln_admin_match_state(p_lesson_no int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_lesson record;
  v_out jsonb;
begin
  perform public.ln_assert_admin();
  select * into v_lesson from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;

  select jsonb_build_object(
    'lesson', jsonb_build_object(
      'no', v_lesson.bd_idx, 'writer', v_lesson.bd_writer,
      'sido', public.ln_sido(v_lesson.bd_addr_1), 'sigungu', public.ln_sigungu(v_lesson.bd_addr_1),
      'subject_1', v_lesson.bd_subject_1, 'kind_1', v_lesson.bd_subject_kind_1,
      'subject_2', v_lesson.bd_subject_2, 'kind_2', v_lesson.bd_subject_kind_2,
      'hope_day', v_lesson.bd_hope_day, 'stage', v_lesson.bd_stage,
      'selected_teacher', v_lesson.bd_selected_teacher,
      'inst_owned', v_lesson.bd_inst_owned, 'start_when', v_lesson.bd_start_when
    ),
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'teacher_no', c.teacher_no,
        'name', coalesce(m.m_name, c.apply_name),
        'masked', public.ln_mask_name(coalesce(m.m_name, c.apply_name)),
        'registered', c.teacher_no is not null,
        'apply_source', c.apply_source,
        'apply_phone', c.apply_phone_display,
        'apply_days', c.apply_days,
        'apply_note', c.apply_note,
        'applied_at', c.created_at,
        'sex', m.m_sex,
        'subject_1', coalesce(m.m_subject_1, v_lesson.bd_subject_1),
        'kind_1', coalesce(m.m_subject_kind_1, v_lesson.bd_subject_kind_1),
        'instrument', m.m_instrument_name,
        'career', m.m_career, 'school', nullif(m.m_school_2, '해당없음'), 'major', nullif(m.m_major_1, '해당없음'),
        'area', m.m_introduction, 'days', m.m_lesson_days, 'status', m.m_status,
        'verified', coalesce(m.m_verified, false),
        'token', c.token, 'deposit_token', c.deposit_token,
        'response', c.response, 'avail_days', c.avail_days, 'avail_note', c.avail_note,
        'responded_at', c.responded_at, 'sent_at', c.sent_at,
        'selected', c.selected, 'deposit_status', c.deposit_status,
        'consult_date', c.consult_date, 'first_lesson_date', c.first_lesson_date,
        'monthly_fee', c.monthly_fee, 'fee_total', c.fee_total, 'fee_remaining', c.fee_remaining,
        'report_at', c.report_at
      ) order by c.selected desc, c.responded_at desc nulls last, c.created_at)
        from public.ln_match_candidates c
        left join public.t_member m on m.m_user_no = c.teacher_no
       where c.lesson_no = p_lesson_no
    ), '[]'::jsonb),
    'settings', coalesce((select value from public.ln_settings where key = 'match'), '{}'::jsonb)
  ) into v_out;
  return v_out;
end;
$fn$;

/* =========================================================
   5) 최종 선택 — 미등록 지원자(teacher_no NULL)도 후보 id로 선택
   ========================================================= */
drop function if exists public.ln_admin_select_teacher(int, int);
create function public.ln_admin_select_teacher(p_lesson_no int, p_teacher_no int, p_candidate_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  c record;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and (
       (p_candidate_id is not null and id = p_candidate_id)
       or (p_candidate_id is null and teacher_no = p_teacher_no)
     )
   limit 1;
  if not found then
    raise exception '후보로 등록된 선생님이 아닙니다. 먼저 응답 링크를 만들어 주세요.';
  end if;

  update public.ln_match_candidates set selected = false, selected_at = null, updated_at = now()
   where lesson_no = p_lesson_no and id <> c.id and selected;
  update public.ln_match_candidates
     set selected = true, selected_at = coalesce(selected_at, now()), updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail
     set bd_stage = '예치금 대기', bd_selected_teacher = c.teacher_no
   where bd_idx = p_lesson_no;

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '매칭 확정', '레슨 #' || p_lesson_no);
  else
    insert into public.ln_teacher_logs (teacher_no, action, note)
      select m.m_user_no, '매칭 확정(미등록 직접지원)', '레슨 #' || p_lesson_no
        from public.t_member m
       where m.m_cell_digits = c.apply_phone and m.m_subject_1 is not null
       limit 1;
  end if;

  return jsonb_build_object(
    'ok', true, 'teacher_no', c.teacher_no, 'candidate_id', c.id, 'lesson_no', p_lesson_no,
    'token', c.token, 'deposit_token', c.deposit_token, 'stage', '예치금 대기'
  );
end;
$fn$;

revoke all on function public.ln_admin_select_teacher(int, int, bigint) from public, anon, authenticated;
grant execute on function public.ln_admin_select_teacher(int, int, bigint) to authenticated, service_role;

/* =========================================================
   6) 예치금 처리 — 미등록 지원자도 후보 id로 처리
   ========================================================= */
drop function if exists public.ln_admin_deposit(int, int, text);
create function public.ln_admin_deposit(p_lesson_no int, p_teacher_no int, p_action text, p_candidate_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  c record;
  v_stage text;
  v_dep text;
begin
  perform public.ln_assert_admin();
  select * into c from public.ln_match_candidates
   where lesson_no = p_lesson_no
     and (
       (p_candidate_id is not null and id = p_candidate_id)
       or (p_candidate_id is null and teacher_no = p_teacher_no)
     )
   limit 1;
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

  if c.teacher_no is not null then
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '예치금 ' || v_dep, '레슨 #' || p_lesson_no);
  end if;

  return jsonb_build_object('ok', true, 'deposit_status', v_dep, 'stage', v_stage);
end;
$fn$;

revoke all on function public.ln_admin_deposit(int, int, text, bigint) from public, anon, authenticated;
grant execute on function public.ln_admin_deposit(int, int, text, bigint) to authenticated, service_role;

/* =========================================================
   7) 선생님 응답 링크 — 미등록 지원자도 담당 선생님 표기(입력 이름)로 열람
   ========================================================= */
create or replace function public.ln_match_get(p_token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  t public.t_member%rowtype;   -- 미등록 지원자는 NULL (필드 조회 시 NULL)
  v_role text;
  v_contact jsonb;
  v_settings jsonb;
begin
  if v_token = '' or length(v_token) > 64 then
    raise exception '링크 주소가 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;

  select * into c from public.ln_match_candidates
   where token = v_token or deposit_token = v_token
   limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  v_role := case when c.token = v_token then 'teacher' else 'parent' end;

  select * into l from public.t_bbs_type_formail where bd_idx = c.lesson_no;
  if not found then
    raise exception '해당 레슨 신청을 찾을 수 없습니다.';
  end if;
  if c.teacher_no is not null then
    select * into t from public.t_member where m_user_no = c.teacher_no;
  end if;

  select value into v_settings from public.ln_settings where key = 'match';
  if v_settings is null then v_settings := '{}'::jsonb; end if;

  v_contact := case
    when v_role = 'teacher' and c.selected and c.deposit_status = '입금확인' then jsonb_build_object(
      'writer', l.bd_writer,
      'phone', l.bd_cell,
      'kakao', l.bd_kakao_id,
      'addr', nullif(btrim(concat_ws(' ', l.bd_addr_1, l.bd_addr_2)), ''),
      'post', l.bd_post_1
    )
    else null end;

  return jsonb_build_object(
    'role', v_role,
    'stage', coalesce(l.bd_stage, '신규문의'),
    'lesson', jsonb_build_object(
      'no', l.bd_idx,
      'writer', public.ln_mask_name(l.bd_writer),
      'sido', public.ln_sido(l.bd_addr_1),
      'sigungu', public.ln_sigungu(l.bd_addr_1),
      'scholarship', l.bd_scholarship,
      'purpose', l.bd_purpose,
      'subject_1', l.bd_subject_1, 'kind_1', l.bd_subject_kind_1,
      'subject_2', l.bd_subject_2, 'kind_2', l.bd_subject_kind_2,
      'lesson_form', l.bd_lesson_form,
      'lesson_cnt', l.bd_lesson_cnt, 'lesson_min', l.bd_lesson_min,
      'hope_day', l.bd_hope_day, 'hope_place', l.bd_hope_place,
      'start_type', l.bd_start_type, 'start_hour', l.bd_start_hour,
      'end_type', l.bd_end_type, 'end_hour', l.bd_end_hour,
      'study_level', l.bd_study_level, 'contact_time', l.bd_contact_time,
      'content', left(coalesce(l.bd_content, ''), 2000),
      'inst_owned', l.bd_inst_owned, 'start_when', l.bd_start_when,
      'reg_date', l.bd_reg_date::date
    ),
    'teacher', jsonb_build_object(
      'no', c.teacher_no,
      'registered', c.teacher_no is not null,
      'name', coalesce(t.m_name, c.apply_name),
      'masked', public.ln_mask_name(coalesce(t.m_name, c.apply_name)),
      'sex', t.m_sex,
      'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
      'subject_2', t.m_subject_2, 'kind_2', t.m_subject_kind_2,
      'instrument', t.m_instrument_name,
      'career', t.m_career,
      'school', nullif(t.m_school_2, '해당없음'),
      'grad_school', nullif(t.m_school_3, '해당없음'),
      'major', nullif(t.m_major_1, '해당없음'),
      'area', t.m_introduction,
      'days', coalesce(t.m_lesson_days, c.apply_days),
      'verified', coalesce(t.m_verified, false)
    ),
    'candidate', jsonb_build_object(
      'id', c.id,
      'response', c.response,
      'avail_days', c.avail_days,
      'avail_note', c.avail_note,
      'responded_at', c.responded_at,
      'selected', c.selected,
      'deposit_status', c.deposit_status,
      'deposit_requested_at', c.deposit_requested_at,
      'deposit_confirmed_at', c.deposit_confirmed_at,
      'consult_date', c.consult_date,
      'consult_time', c.consult_time,
      'first_lesson_date', c.first_lesson_date,
      'monthly_fee', c.monthly_fee,
      'fee_rate', coalesce(c.fee_rate, (v_settings->>'fee_rate')::int, 50),
      'fee_total', c.fee_total,
      'fee_deposit_deduct', c.fee_deposit_deduct,
      'fee_remaining', c.fee_remaining,
      'agree_at', c.agree_at,
      'report_at', c.report_at
    ),
    'settings', v_settings,
    'contact', v_contact
  );
end;
$fn$;

/* =========================================================
   8) 응답 링크 — 미등록 지원자(teacher_no NULL)의 '휴식' 응답은 회원 상태를 건드리지 않음
   ========================================================= */
create or replace function public.ln_match_respond(p_token text, p_response text, p_days text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_resp text := btrim(coalesce(p_response, ''));
  c record;
begin
  if v_resp not in ('가능', '어려움', '휴식') then
    raise exception '응답 내용을 확인해주세요.';
  end if;
  if length(coalesce(p_days, '')) > 200 or length(coalesce(p_note, '')) > 500 then
    raise exception '가능 시간은 200자, 남길 말은 500자 이내로 적어주세요.';
  end if;

  select * into c from public.ln_match_candidates where token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if c.selected then
    raise exception '이미 매칭이 확정된 건입니다. 일정 변경은 매니저에게 알려주세요.';
  end if;

  update public.ln_match_candidates
     set response = v_resp,
         avail_days = nullif(btrim(coalesce(p_days, '')), ''),
         avail_note = nullif(btrim(coalesce(p_note, '')), ''),
         responded_at = now(),
         sent_at = coalesce(sent_at, now()),
         updated_at = now()
   where id = c.id;

  if v_resp = '가능' then
    update public.t_bbs_type_formail
       set bd_stage = '학부모 선택대기'
     where bd_idx = c.lesson_no
       and bd_stage in ('신규문의', '상담완료', '선생님 응답대기');
  elsif v_resp = '휴식' and c.teacher_no is not null then
    update public.t_member
       set m_status = '휴식', m_lesson_yn = 0
     where m_user_no = c.teacher_no;
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '휴식 전환(응답 링크)', p_note);
  end if;

  return jsonb_build_object('ok', true, 'response', v_resp);
end;
$fn$;

select 'S9 web-apply ok' as step;
commit;

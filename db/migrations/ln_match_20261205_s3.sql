-- 레슨나라 매칭·관리 고도화 (2026-12-05) — S3: 토큰 링크 공개 RPC (로그인 없이)
begin;

-- 공통: 마스킹 이름
create or replace function public.ln_mask_name(p_name text) returns text
language sql immutable set search_path = public, pg_temp as $fn$
  select case when coalesce(btrim(p_name), '') = '' then 'OO' else left(btrim(p_name), 1) || 'OO' end
$fn$;

/* =========================================================
   ln_match_get(token)
   - 선생님 응답 링크(token) / 학부모 예치금 링크(deposit_token) 공통 조회
   - 연락처는 '예치금 입금확인 + 선택된 선생님'에게만 내려준다.
   ========================================================= */
create or replace function public.ln_match_get(p_token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  t record;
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
  select * into t from public.t_member where m_user_no = c.teacher_no;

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
      'no', t.m_user_no,
      'name', t.m_name,
      'masked', public.ln_mask_name(t.m_name),
      'sex', t.m_sex,
      'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
      'subject_2', t.m_subject_2, 'kind_2', t.m_subject_kind_2,
      'instrument', t.m_instrument_name,
      'career', t.m_career,
      'school', nullif(t.m_school_2, '해당없음'),
      'grad_school', nullif(t.m_school_3, '해당없음'),
      'major', nullif(t.m_major_1, '해당없음'),
      'area', t.m_introduction,
      'days', t.m_lesson_days,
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
   ln_match_respond(token, response, days, note)
   선생님 1분 응답: 가능 / 어려움 / 휴식
   ========================================================= */
create or replace function public.ln_match_respond(
  p_token text, p_response text, p_days text default null, p_note text default null
) returns jsonb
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
  elsif v_resp = '휴식' then
    update public.t_member
       set m_status = '휴식', m_lesson_yn = 0
     where m_user_no = c.teacher_no;
    insert into public.ln_teacher_logs (teacher_no, action, note)
      values (c.teacher_no, '휴식 전환(응답 링크)', p_note);
  end if;

  return jsonb_build_object('ok', true, 'response', v_resp);
end;
$fn$;

/* =========================================================
   ln_deposit_request(token, name, memo)
   학부모(또는 전달받은 사람)가 입금 후 확인 요청
   ========================================================= */
create or replace function public.ln_deposit_request(
  p_token text, p_name text default null, p_memo text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
begin
  if length(coalesce(p_name, '')) > 30 or length(coalesce(p_memo, '')) > 300 then
    raise exception '입금자명은 30자, 메모는 300자 이내로 적어주세요.';
  end if;
  select * into c from public.ln_match_candidates
   where token = v_token or deposit_token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if not c.selected then
    raise exception '아직 선생님 매칭이 확정되지 않았습니다. 매니저 안내를 기다려 주세요.';
  end if;
  if c.deposit_status = '입금확인' then
    raise exception '이미 입금 확인이 완료되었습니다.';
  end if;
  if c.deposit_status in ('환불', '몰수') then
    raise exception '이 건은 예치금 처리가 종료되었습니다. 매니저에게 문의해 주세요.';
  end if;

  update public.ln_match_candidates
     set deposit_status = '요청',
         deposit_depositor = nullif(btrim(coalesce(p_name, '')), ''),
         deposit_memo = nullif(btrim(coalesce(p_memo, '')), ''),
         deposit_requested_at = coalesce(deposit_requested_at, now()),
         updated_at = now()
   where id = c.id;

  return jsonb_build_object('ok', true, 'deposit_status', '요청');
end;
$fn$;

/* =========================================================
   ln_match_report(token, 방문상담일, 첫수업일, 월 수업료, 동의, 메모)
   확정 선생님이 일정·정산 정보를 직접 입력 (예치금 입금확인 후)
   ========================================================= */
create or replace function public.ln_match_report(
  p_token text, p_consult_date date, p_first_lesson date, p_monthly_fee int,
  p_agree boolean, p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  v_rate int;
  v_deduct int;
  v_total int;
  v_remaining int;
  v_stage text;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_settings jsonb;
begin
  select * into c from public.ln_match_candidates where token = v_token limit 1;
  if not found then
    raise exception '링크가 만료되었거나 올바르지 않습니다. 매니저에게 다시 받아 주세요.';
  end if;
  if not c.selected then
    raise exception '매칭이 확정된 뒤에 입력할 수 있습니다.';
  end if;
  if c.deposit_status <> '입금확인' then
    raise exception '학부모 예치금 입금 확인 후 입력할 수 있습니다.';
  end if;
  if p_agree is not true then
    raise exception '수수료 정산 및 직거래 금지 안내에 동의해 주세요.';
  end if;
  if p_monthly_fee is null or p_monthly_fee < 0 or p_monthly_fee > 2000000 then
    raise exception '월 수업료를 확인해주세요.';
  end if;
  if p_consult_date is not null and p_consult_date < v_today - 30 then
    raise exception '방문상담 날짜를 확인해주세요.';
  end if;
  if p_first_lesson is not null and (p_first_lesson < v_today - 30 or p_first_lesson > v_today + 400) then
    raise exception '첫 수업 시작일을 확인해주세요.';
  end if;
  if length(coalesce(p_note, '')) > 500 then
    raise exception '남길 말은 500자 이내로 적어주세요.';
  end if;

  select value into v_settings from public.ln_settings where key = 'match';
  v_rate := coalesce(nullif(v_settings->>'fee_rate', '')::int, 50);
  v_deduct := coalesce(nullif(v_settings->>'deposit_amount', '')::int, 20000);
  v_total := round(p_monthly_fee * v_rate / 100.0);
  v_remaining := greatest(v_total - v_deduct, 0);

  v_stage := case
    when p_first_lesson is not null and p_first_lesson <= v_today then '첫수업/정산대기'
    else '방문상담 예정' end;

  update public.ln_match_candidates
     set consult_date = p_consult_date,
         first_lesson_date = p_first_lesson,
         monthly_fee = p_monthly_fee,
         fee_rate = v_rate,
         fee_total = v_total,
         fee_deposit_deduct = v_deduct,
         fee_remaining = v_remaining,
         agree_at = now(),
         report_at = now(),
         avail_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), avail_note),
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail set bd_stage = v_stage where bd_idx = c.lesson_no;

  return jsonb_build_object(
    'ok', true, 'stage', v_stage,
    'fee_rate', v_rate, 'fee_total', v_total,
    'fee_deposit_deduct', v_deduct, 'fee_remaining', v_remaining
  );
end;
$fn$;

revoke all on function public.ln_mask_name(text) from public, anon, authenticated;
revoke all on function public.ln_match_get(text) from public, anon, authenticated;
revoke all on function public.ln_match_respond(text, text, text, text) from public, anon, authenticated;
revoke all on function public.ln_deposit_request(text, text, text) from public, anon, authenticated;
revoke all on function public.ln_match_report(text, date, date, int, boolean, text) from public, anon, authenticated;
grant execute on function public.ln_match_get(text) to anon, authenticated;
grant execute on function public.ln_match_respond(text, text, text, text) to anon, authenticated;
grant execute on function public.ln_deposit_request(text, text, text) to anon, authenticated;
grant execute on function public.ln_match_report(text, date, date, int, boolean, text) to anon, authenticated;

select 'S3 ok' as step;

commit;

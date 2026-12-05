-- =========================================================
-- 레슨나라 — 정산 계산기 12월 개편 이벤트 자동 적용 (2026-12-05)
-- 요청: 제이(@jei338) 님 피클
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
--
-- 1) 학부모 12월 이벤트 지원금
--    신청일(bd_reg_date)이 2026-12-01 ~ 2026-12-31 인 건
--      · 일반 신청        -10,000원
--      · 가족·친구 동반   -20,000원 (bd_companion_yn)
-- 2) 선생님 전공자 친구 추천 이벤트
--    추천인 정보(m_referrer_name)가 있는 선생님이 아직 추천 혜택을 쓰지 않았으면
--    첫 매칭 수수료 50% → 40% (관리자 수동 50%/40% 전환 가능)
--
-- 계산식
--    학부모 → 선생님 입금액 = 첫 달 레슨비 - 학부모 지원금
--    총 매칭 수수료        = 첫 달 레슨비 × 수수료율(%)
--    선생님 → 레슨나라 잔액 = 수수료 - 예치금 - 학부모 지원금 (0원 미만은 0원 처리)
--
-- 저장 컬럼은 기존 fee_* 구조(fee_rate/fee_total/fee_deposit_deduct/fee_remaining)와
-- 호환되며, 아래 컬럼만 추가한다.
-- =========================================================
begin;

/* ---------- 1) 정산 상세 컬럼 ---------- */
alter table public.ln_match_candidates add column if not exists fee_base_rate int;
alter table public.ln_match_candidates add column if not exists fee_parent_support int not null default 0;
alter table public.ln_match_candidates add column if not exists fee_parent_pays int;
alter table public.ln_match_candidates add column if not exists fee_ref_event boolean not null default false;
alter table public.ln_match_candidates add column if not exists fee_event_kind text;
alter table public.ln_match_candidates add column if not exists fee_calc_by text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ln_match_candidates_fee_parent_support_chk') then
    alter table public.ln_match_candidates add constraint ln_match_candidates_fee_parent_support_chk
      check (fee_parent_support >= 0 and fee_parent_support <= 100000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ln_match_candidates_fee_calc_by_chk') then
    alter table public.ln_match_candidates add constraint ln_match_candidates_fee_calc_by_chk
      check (fee_calc_by is null or fee_calc_by in ('teacher','admin'));
  end if;
end $$;

/* ---------- 2) 12월 이벤트 지원금 (신청일 기준) ---------- */
create or replace function public.ln_event_parent_support(p_reg_date date, p_companion boolean)
returns int
language sql immutable as $fn$
  select case
    when p_reg_date is null then 0
    when p_reg_date between date '2026-12-01' and date '2026-12-31'
      then case when coalesce(p_companion, false) then 20000 else 10000 end
    else 0 end;
$fn$;

create or replace function public.ln_event_kind(p_reg_date date, p_companion boolean, p_support int)
returns text
language sql immutable as $fn$
  select case
    when coalesce(p_support, 0) <= 0 then '없음'
    when p_reg_date between date '2026-12-01' and date '2026-12-31'
         and coalesce(p_companion, false) and p_support = 20000 then '12월 이벤트(동반)'
    when p_reg_date between date '2026-12-01' and date '2026-12-31'
         and p_support = 10000 then '12월 이벤트'
    else '수동 조정' end;
$fn$;

/* ---------- 3) 친구 추천(40%) 대상 여부 ----------
   추천인 정보가 있고, 같은 선생님의 다른 정산 건에서 추천 요율을 아직 쓰지 않았을 때 true.
   (관리자는 화면에서 수동으로 50%/40%를 바꿀 수 있다.) */
create or replace function public.ln_ref_eligible(p_teacher_no int, p_candidate_id bigint)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $fn$
  select case when p_teacher_no is null then false else
    exists (select 1 from public.t_member m
             where m.m_user_no = p_teacher_no
               and nullif(btrim(coalesce(m.m_referrer_name, '')), '') is not null)
    and not exists (select 1 from public.ln_match_candidates x
                     where x.teacher_no = p_teacher_no
                       and x.id <> coalesce(p_candidate_id, 0)
                       and x.selected
                       and coalesce(x.fee_ref_event, false))
  end;
$fn$;

/* ---------- 4) 관리자 정산 계산·저장 ---------- */
create or replace function public.ln_admin_settle_calc(
  p_lesson_no int,
  p_candidate_id bigint,
  p_monthly_fee int default null,
  p_rate int default null,
  p_parent_support int default null,
  p_save boolean default true
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  c record;
  l record;
  v jsonb;
  v_base int;
  v_dep int;
  v_fee int;
  v_rate int;
  v_support int;
  v_total int;
  v_pays int;
  v_raw int;
  v_remain int;
  v_ref boolean;
  v_kind text;
  v_saved boolean := coalesce(p_save, true);
begin
  perform public.ln_assert_admin();

  select * into c from public.ln_match_candidates
   where id = p_candidate_id and lesson_no = p_lesson_no;
  if not found then raise exception '매칭 후보를 찾을 수 없습니다.'; end if;
  if not c.selected then raise exception '최종 선택된 선생님만 정산할 수 있습니다.'; end if;

  select * into l from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then raise exception '레슨 신청을 찾을 수 없습니다.'; end if;

  select value into v from public.ln_settings where key = 'match';
  v_base := coalesce(nullif(v->>'fee_rate', '')::int, 50);
  v_dep := coalesce(nullif(v->>'deposit_amount', '')::int, 20000);

  v_fee := coalesce(p_monthly_fee, c.monthly_fee);
  if v_fee is null then raise exception '첫 달 레슨비를 입력해 주세요.'; end if;
  if v_fee < 0 or v_fee > 2000000 then raise exception '첫 달 레슨비를 확인해 주세요.'; end if;

  v_rate := coalesce(p_rate, c.fee_rate,
    case when public.ln_ref_eligible(c.teacher_no, c.id) then greatest(v_base - 10, 0) else v_base end);
  if v_rate < 0 or v_rate > 100 then raise exception '매칭 수수료율을 확인해 주세요.'; end if;

  v_support := coalesce(p_parent_support,
    case when coalesce(c.fee_calc_by, '') = 'admin' then coalesce(c.fee_parent_support, 0)
         else public.ln_event_parent_support(l.bd_reg_date::date, l.bd_companion_yn) end);
  if v_support < 0 or v_support > 100000 then raise exception '학부모 지원금을 확인해 주세요.'; end if;
  if v_support > v_fee then raise exception '학부모 지원금이 첫 달 레슨비보다 클 수 없습니다.'; end if;

  v_total := round(v_fee * v_rate / 100.0);
  v_pays := greatest(v_fee - v_support, 0);
  v_raw := v_total - v_dep - v_support;
  v_remain := greatest(v_raw, 0);
  v_ref := v_rate < v_base;
  v_kind := public.ln_event_kind(l.bd_reg_date::date, l.bd_companion_yn, v_support);

  if v_saved then
    update public.ln_match_candidates
       set monthly_fee = v_fee,
           fee_base_rate = v_base,
           fee_rate = v_rate,
           fee_parent_support = v_support,
           fee_parent_pays = v_pays,
           fee_total = v_total,
           fee_deposit_deduct = v_dep,
           fee_remaining = v_remain,
           fee_ref_event = v_ref,
           fee_event_kind = v_kind,
           fee_calc_by = 'admin',
           updated_at = now()
     where id = c.id;

    if c.teacher_no is not null then
      insert into public.ln_teacher_logs (teacher_no, action, note, payload)
      values (c.teacher_no, '정산 계산 저장',
              '레슨 #' || p_lesson_no || ' · 수수료 ' || v_rate || '%',
              jsonb_build_object('lesson_no', p_lesson_no, 'candidate_id', c.id,
                                 'monthly_fee', v_fee, 'rate', v_rate, 'parent_support', v_support,
                                 'parent_pays', v_pays, 'fee_total', v_total,
                                 'deposit', v_dep, 'remaining', v_remain, 'remaining_raw', v_raw,
                                 'ref_event', v_ref, 'event_kind', v_kind, 'calc_by', 'admin'));
    end if;
  end if;

  return jsonb_build_object(
    'ok', true, 'saved', v_saved,
    'candidate_id', c.id, 'lesson_no', p_lesson_no,
    'monthly_fee', v_fee,
    'base_rate', v_base, 'fee_rate', v_rate,
    'parent_support', v_support, 'parent_pays', v_pays,
    'fee_total', v_total, 'fee_deposit_deduct', v_dep,
    'fee_remaining', v_remain, 'fee_remaining_raw', v_raw,
    'ref_event', v_ref, 'ref_eligible', public.ln_ref_eligible(c.teacher_no, c.id),
    'event_kind', v_kind,
    'reg_date', l.bd_reg_date::date, 'companion_yn', coalesce(l.bd_companion_yn, false),
    'calc_by', case when v_saved then 'admin' else coalesce(c.fee_calc_by, '') end
  );
end;
$fn$;

/* ---------- 5) 선생님 링크(ln_match_get) — 이벤트 계산 정보 노출 ---------- */
create or replace function public.ln_match_get(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  t public.t_member%rowtype;   -- 미등록 지원자는 NULL (필드 조회 시 NULL)
  v_role text;
  v_contact jsonb;
  v_settings jsonb;
  v_base int;
  v_support int;
  v_ref boolean;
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

  v_base := coalesce(nullif(v_settings->>'fee_rate', '')::int, 50);
  v_support := public.ln_event_parent_support(l.bd_reg_date::date, l.bd_companion_yn);
  v_ref := public.ln_ref_eligible(c.teacher_no, c.id);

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
      'reg_date', l.bd_reg_date::date,
      'companion_yn', coalesce(l.bd_companion_yn, false),
      'parent_support_auto', v_support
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
      'fee_rate', coalesce(c.fee_rate,
        case when v_ref then greatest(v_base - 10, 0) else v_base end),
      'fee_base_rate', coalesce(c.fee_base_rate, v_base),
      'fee_parent_support', case when coalesce(c.fee_calc_by, '') = 'admin' then coalesce(c.fee_parent_support, 0) else v_support end,
      'fee_parent_pays', c.fee_parent_pays,
      'fee_total', c.fee_total,
      'fee_deposit_deduct', c.fee_deposit_deduct,
      'fee_remaining', c.fee_remaining,
      'fee_ref_event', coalesce(c.fee_ref_event, v_ref),
      'fee_event_kind', coalesce(c.fee_event_kind,
        public.ln_event_kind(l.bd_reg_date::date, l.bd_companion_yn, v_support)),
      'ref_eligible', v_ref,
      'agree_at', c.agree_at,
      'report_at', c.report_at
    ),
    'settings', v_settings,
    'contact', v_contact
  );
end;
$fn$;

/* ---------- 6) 선생님 일정·정산 입력 — 이벤트 자동 반영 ----------
   관리자가 이미 정산을 저장했다면(fee_calc_by='admin') 그 요율·지원금을 그대로 쓰고,
   아니면 신청일 기준 자동(일반 -1만/동반 -2만, 추천인 40%)을 적용한다. */
create or replace function public.ln_match_report(
  p_token text, p_consult_date date, p_first_lesson date, p_monthly_fee int,
  p_agree boolean, p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_token text := btrim(coalesce(p_token, ''));
  c record;
  l record;
  v_rate int;
  v_base int;
  v_support int;
  v_deduct int;
  v_total int;
  v_pays int;
  v_raw int;
  v_remaining int;
  v_stage text;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_settings jsonb;
  v_ref boolean;
  v_kind text;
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

  select * into l from public.t_bbs_type_formail where bd_idx = c.lesson_no;

  select value into v_settings from public.ln_settings where key = 'match';
  v_base := coalesce(nullif(v_settings->>'fee_rate', '')::int, 50);
  v_deduct := coalesce(nullif(v_settings->>'deposit_amount', '')::int, 20000);

  if coalesce(c.fee_calc_by, '') = 'admin' then
    v_rate := coalesce(c.fee_rate, v_base);
    v_support := coalesce(c.fee_parent_support, 0);
  else
    v_ref := public.ln_ref_eligible(c.teacher_no, c.id);
    v_rate := case when v_ref then greatest(v_base - 10, 0) else v_base end;
    v_support := public.ln_event_parent_support(l.bd_reg_date::date, l.bd_companion_yn);
  end if;

  v_total := round(p_monthly_fee * v_rate / 100.0);
  v_pays := greatest(p_monthly_fee - v_support, 0);
  v_raw := v_total - v_deduct - v_support;
  v_remaining := greatest(v_raw, 0);
  v_ref := v_rate < v_base;
  v_kind := public.ln_event_kind(l.bd_reg_date::date, l.bd_companion_yn, v_support);

  v_stage := case
    when p_first_lesson is not null and p_first_lesson <= v_today then '첫수업/정산대기'
    else '방문상담 예정' end;

  update public.ln_match_candidates
     set consult_date = p_consult_date,
         first_lesson_date = p_first_lesson,
         monthly_fee = p_monthly_fee,
         fee_base_rate = v_base,
         fee_rate = v_rate,
         fee_parent_support = v_support,
         fee_parent_pays = v_pays,
         fee_total = v_total,
         fee_deposit_deduct = v_deduct,
         fee_remaining = v_remaining,
         fee_ref_event = v_ref,
         fee_event_kind = v_kind,
         fee_calc_by = coalesce(nullif(c.fee_calc_by, ''), 'teacher'),
         agree_at = now(),
         report_at = now(),
         avail_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), avail_note),
         updated_at = now()
   where id = c.id;

  update public.t_bbs_type_formail set bd_stage = v_stage where bd_idx = c.lesson_no;

  return jsonb_build_object(
    'ok', true, 'stage', v_stage,
    'fee_rate', v_rate, 'fee_base_rate', v_base,
    'fee_parent_support', v_support, 'fee_parent_pays', v_pays,
    'fee_total', v_total,
    'fee_deposit_deduct', v_deduct, 'fee_remaining', v_remaining,
    'fee_remaining_raw', v_raw, 'fee_ref_event', v_ref, 'event_kind', v_kind
  );
end;
$fn$;

/* ---------- 7) 관리자 매칭 현황 — 이벤트·정산 정보 포함 ---------- */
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
      'inst_owned', v_lesson.bd_inst_owned, 'start_when', v_lesson.bd_start_when,
      'reg_date', v_lesson.bd_reg_date::date,
      'companion_yn', coalesce(v_lesson.bd_companion_yn, false),
      'companion_note', v_lesson.bd_companion_note,
      'parent_support_auto', public.ln_event_parent_support(v_lesson.bd_reg_date::date, v_lesson.bd_companion_yn),
      'event_kind', public.ln_event_kind(v_lesson.bd_reg_date::date, v_lesson.bd_companion_yn,
        public.ln_event_parent_support(v_lesson.bd_reg_date::date, v_lesson.bd_companion_yn))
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
        'referrer_name', m.m_referrer_name,
        'referrer_major', m.m_referrer_major,
        'ref_eligible', public.ln_ref_eligible(c.teacher_no, c.id),
        'token', c.token, 'deposit_token', c.deposit_token,
        'response', c.response, 'avail_days', c.avail_days, 'avail_note', c.avail_note,
        'responded_at', c.responded_at, 'sent_at', c.sent_at,
        'selected', c.selected, 'deposit_status', c.deposit_status,
        'consult_date', c.consult_date, 'first_lesson_date', c.first_lesson_date,
        'monthly_fee', c.monthly_fee,
        'fee_base_rate', c.fee_base_rate, 'fee_rate', c.fee_rate,
        'fee_parent_support', c.fee_parent_support, 'fee_parent_pays', c.fee_parent_pays,
        'fee_total', c.fee_total, 'fee_deposit_deduct', c.fee_deposit_deduct,
        'fee_remaining', c.fee_remaining,
        'fee_ref_event', c.fee_ref_event, 'fee_event_kind', c.fee_event_kind,
        'fee_calc_by', c.fee_calc_by,
        'agree_at', c.agree_at,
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

/* ---------- 8) 권한 ---------- */
revoke all on function public.ln_event_parent_support(date, boolean) from public, anon, authenticated;
revoke all on function public.ln_event_kind(date, boolean, int) from public, anon, authenticated;
revoke all on function public.ln_ref_eligible(int, bigint) from public, anon, authenticated;
revoke all on function public.ln_admin_settle_calc(int, bigint, int, int, int, boolean) from public, anon, authenticated;
grant execute on function public.ln_admin_settle_calc(int, bigint, int, int, int, boolean) to authenticated, service_role;

grant execute on function public.ln_event_parent_support(date, boolean) to service_role;

select 'ln_settle_event 20261205 ok' as step;

commit;

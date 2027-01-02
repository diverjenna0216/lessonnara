-- ============================================================================
-- 레슨나라 — ln_notify_log 알림톡 메타데이터 컬럼 추가 + 관리자 조회 RPC 보완
--   2027-01-02, v=20270102b (직전: ln_alimtalk_log_20270102a.sql)
--
-- 배경
--   v=20270102a `ln_admin_list_alimtalk_logs` 는 로그에 템플릿 키·받는 사람 컬럼이 없어
--   ref_id 접두사로 종류를 판별하고, match(선생님) 이름은 이 레슨 후보·마스킹 연락처가
--   일치하는 1명으로 ‘추정’(name_guess)해야 했다. 앞으로 발송되는 알림톡부터는 발송 함수가
--   메타데이터를 함께 저장해 접두사 판별·연락처 매칭·추정 없이 정확히 표시한다.
--
-- 원칙
--   · additive only — 기존 행(alimtalk 2,192행 포함)은 전혀 수정하지 않는다.
--     새 컬럼은 기본값 NULL 로 추가되며 과거 행은 NULL 로 남는다(소급 불가).
--   · 메타데이터가 NULL 인 과거 행은 기존 접두사 판별·조인·추정 로직 그대로(하위 호환).
--   · 메타데이터는 알림톡 발송 시점에 발송 함수가 채운다:
--       template_key   'profile_update' | 'verify_guide' | 'match' | 'parent_assigned' | 'parent_receipt'
--                      (send-alimtalk · notify-new-entry 코드의 templateKey 와 동일)
--       recipient_type 'teacher'(선생님) | 'applicant'(신청자)
--       recipient_no   받는 사람 번호 — 선생님은 t_member.m_user_no, 신청자는 레슨 bd_idx
--       recipient_name 발송 당시 받는 사람 이름 스냅샷(관리자 화면 표시용, 실명).
--                      메타 행은 이 스냅샷을 우선 쓰고, 비어 있으면 기존처럼 테이블을 조인해 채운다.
--       meta           부가 문맥 jsonb — 예: {"teacher_no":100123,"candidate_id":456}
--                      parent_assigned 는 받는 사람(신청자)과 배정된 선생님이 달라 teacher_no 를 meta 에 둔다.
--                      match 도 candidate_id 를 남긴다.
--   · 개인정보
--       - recipient_name 은 발송 기록에 남는 이름 스냅샷이다. 개인정보 영구 삭제 요청 시
--         ln_notify_log 의 해당 행 자체를 삭제하는 기존 절차(이윤미 #100770·배미정 #100743 각 1행)를
--         그대로 따르므로 행이 지워지면 이름 스냅샷도 함께 사라진다(별도 보존 없음).
--       - recipients(연락처)는 지금처럼 발송 함수가 마스킹한 값만 저장한다. 원문 번호는 저장하지 않는다.
--
-- 적용 범위: 컬럼 5개 추가 · 컬럼 comment · RPC 1개 CREATE OR REPLACE · GRANT 유지. 데이터 행 변경 0건.
-- ============================================================================

alter table public.ln_notify_log add column if not exists template_key text;
alter table public.ln_notify_log add column if not exists recipient_type text;
alter table public.ln_notify_log add column if not exists recipient_no bigint;
alter table public.ln_notify_log add column if not exists recipient_name text;
alter table public.ln_notify_log add column if not exists meta jsonb;

comment on column public.ln_notify_log.template_key is
  '알림톡 템플릿 키 — profile_update · verify_guide · match · parent_assigned · parent_receipt. 2027-01-02 이전 행은 NULL(과거: ref_id 접두사로 판별). kind=alimtalk 행에만 채운다.';
comment on column public.ln_notify_log.recipient_type is
  '받는 사람 구분 — teacher(선생님) · applicant(신청자). NULL 이면 과거 행(템플릿 키로 판별).';
comment on column public.ln_notify_log.recipient_no is
  '받는 사람 번호 — recipient_type=teacher면 t_member.m_user_no, applicant면 레슨 t_bbs_type_formail.bd_idx.';
comment on column public.ln_notify_log.recipient_name is
  '발송 당시 받는 사람 이름 스냅샷(실명, 관리자 화면 표시용). 개인정보 영구 삭제 시 해당 로그 행과 함께 삭제한다.';
comment on column public.ln_notify_log.meta is
  '알림톡 발송 부가 문맥 jsonb — 예: {"teacher_no":배정 선생님 번호, "candidate_id":후보 id} (parent_assigned · match).';

-- ----------------------------------------------------------------------------
-- 관리자 ‘알림톡 발송 내역’ 조회 RPC — 메타데이터 우선, 과거 NULL 행은 기존 규칙
-- ----------------------------------------------------------------------------
create or replace function public.ln_admin_list_alimtalk_logs(
  p_kind text default ''::text,
  p_status text default ''::text,
  p_q text default ''::text,
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_q text := btrim(coalesce(p_q, ''));
  v_digits text := regexp_replace(coalesce(p_q, ''), '[^0-9]', '', 'g');
  v_refno integer := null;
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_size integer := least(200, greatest(10, coalesce(p_page_size, 50)));
  v_out jsonb;
  v_overall jsonb;
begin
  perform public.ln_assert_admin();

  if v_kind in ('all', '전체') then v_kind := ''; end if;
  if v_status in ('all', '전체') then v_status := ''; end if;
  if v_kind not in ('', 'parent_receipt', 'match', 'parent_assigned', 'profile_update', 'verify_guide', 'other') then
    v_kind := '';
  end if;
  if v_status not in ('', 'sent', 'failed', 'blocked', 'skipped') then
    v_status := '';
  end if;
  /* 검색어가 ‘#3204’ 또는 ‘3204’(1~7자리 숫자)면 관련 번호(레슨·선생님 번호)로도 찾는다 */
  if v_q ~ '^#?[0-9]{1,7}$' then
    v_refno := ltrim(v_q, '#')::int;
  end if;

  with raw as (
    select
      l.id, l.created_at, l.ref_id, l.recipients, l.status, l.error,
      l.template_key, l.recipient_type, l.recipient_name, l.meta,
      case when l.recipient_no between 1 and 2147483647 then l.recipient_no::int end as recipient_no,
      /* 메타데이터가 하나라도 있는 행 = 새 규칙(2027-01-02 v=20270102b 이후 발송분) */
      (l.template_key is not null or l.recipient_type is not null
        or l.recipient_no is not null or l.recipient_name is not null) as has_meta,
      /* 과거 행 하위 호환 — ref_id 접두사로 종류 판별 */
      case
        when l.ref_id ~ '^p:[0-9]+$' then 'profile_update'
        when l.ref_id ~ '^v:[0-9]+$' then 'verify_guide'
        when l.ref_id ~ '^r:[0-9]+$' then 'parent_receipt'
        when l.ref_id ~ '^pa:[0-9]+$' then 'parent_assigned'
        when l.ref_id ~ '^[0-9]+$' then 'match'
        else 'other'
      end as legacy_tpl,
      case
        when l.ref_id ~ '^(p|v):[0-9]{1,9}$' then substring(l.ref_id from 3)::int
        when l.ref_id ~ '^(r|pa):[0-9]{1,9}$' then substring(l.ref_id from (strpos(l.ref_id, ':') + 1))::int
        when l.ref_id ~ '^[0-9]{1,9}$' then l.ref_id::int
        else null
      end as ref_no
    from public.ln_notify_log l
    where l.kind = 'alimtalk'
  ),
  classified as (
    select
      r.*,
      /* 종류: template_key 우선(모르는 키는 other), 없으면 과거 접두사 판별 */
      case
        when r.template_key is not null then
          case when r.template_key in ('parent_receipt', 'match', 'parent_assigned', 'profile_update', 'verify_guide')
               then r.template_key else 'other' end
        else r.legacy_tpl
      end as tpl,
      /* 받는 사람 구분: 저장된 recipient_type 우선, 없으면 템플릿 키로 판정 */
      coalesce(
        case when r.recipient_type in ('teacher', 'applicant') then r.recipient_type end,
        case
          when coalesce(r.template_key, r.legacy_tpl) in ('profile_update', 'verify_guide', 'match') then 'teacher'
          when coalesce(r.template_key, r.legacy_tpl) in ('parent_receipt', 'parent_assigned') then 'applicant'
        end
      ) as rtype
    from raw r
  ),
  resolved as (
    select
      c.*,
      /* 선생님 번호
         · 새 메타 행: teacher 면 recipient_no 그대로, applicant 라도 meta.teacher_no 가 있으면 그 값
           (parent_assigned — 배정된 선생님 링크용). 추정하지 않는다.
         · 과거(NULL) 행: p:/v: 는 ref_no, match(레슨번호)는 이 레슨 후보 중 마스킹 연락처가 같은 1명으로 추정 */
      case
        when c.has_meta and c.rtype = 'teacher' then c.recipient_no
        when c.has_meta and c.meta ? 'teacher_no' and (c.meta ->> 'teacher_no') ~ '^[0-9]{1,9}$' then (c.meta ->> 'teacher_no')::int
        when c.has_meta then null
        when c.legacy_tpl in ('profile_update', 'verify_guide') then c.ref_no
        else mc.teacher_no
      end as teacher_no,
      (not c.has_meta and c.legacy_tpl = 'match' and mc.teacher_no is not null) as name_guess,
      /* 레슨 번호: applicant 는 recipient_no(레슨 bd_idx), match 는 ref_no(레슨번호). 과거 행은 기존 규칙 그대로. */
      case
        when c.has_meta then
          case when c.rtype = 'applicant' then coalesce(c.recipient_no, c.ref_no)
               when c.tpl = 'match' then c.ref_no
               else null end
        when c.legacy_tpl in ('parent_receipt', 'parent_assigned', 'match') then c.ref_no
        else null
      end as lesson_no
    from classified c
    left join lateral (
      select k.teacher_no
        from public.ln_match_candidates k
        join public.t_member m on m.m_user_no = k.teacher_no
       where c.legacy_tpl = 'match'
         and not c.has_meta
         and k.lesson_no = c.ref_no
         and (left(regexp_replace(concat_ws('', m.m_cell_1, m.m_cell_2, m.m_cell_3), '[^0-9]', '', 'g'), 3)
              || '-****-' ||
              right(regexp_replace(concat_ws('', m.m_cell_1, m.m_cell_2, m.m_cell_3), '[^0-9]', '', 'g'), 4)) = coalesce(c.recipients, '')
       order by k.id desc
       limit 1
    ) mc on true
  ),
  joined as (
    select
      j.*,
      tm.m_name as teacher_name,
      lm.bd_writer as applicant_name,
      (tm.m_user_no is not null) as teacher_exists,
      (lm.bd_idx is not null) as lesson_exists,
      /* 이름: 발송 당시 스냅샷(recipient_name) 우선, 없으면 기존처럼 조인 값 */
      coalesce(
        nullif(btrim(j.recipient_name), ''),
        case when j.rtype = 'teacher' then tm.m_name
             when j.rtype = 'applicant' then lm.bd_writer
             else null end
      ) as r_name
    from resolved j
    left join public.t_member tm on tm.m_user_no = j.teacher_no
    left join public.t_bbs_type_formail lm on lm.bd_idx = j.lesson_no
  ),
  filtered as (
    select j.*
    from joined j
    where (v_kind = '' or j.tpl = v_kind)
      and (v_status = '' or j.status = v_status)
      and (v_q = '' or (
            (j.r_name is not null and j.r_name ilike '%' || v_q || '%')
            or (v_digits <> '' and regexp_replace(coalesce(j.recipients, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')
            or (v_refno is not null and j.ref_no = v_refno)
          ))
  ),
  paged as (
    select * from filtered
    order by created_at desc, id desc
    limit v_size offset (v_page - 1) * v_size
  )
  select jsonb_build_object(
    'ok', true,
    'kind', v_kind,
    'status', v_status,
    'q', v_q,
    'page', v_page,
    'page_size', v_size,
    'total', (select count(*) from filtered),
    'total_pages', greatest(1, ceil((select count(*) from filtered)::numeric / v_size)::int),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'created_at', p.created_at,
        'template', p.tpl,
        'template_label', case p.tpl
            when 'parent_receipt' then '레슨 신청 접수 안내'
            when 'match' then '레슨매칭 배정 안내'
            when 'parent_assigned' then '선생님 배정 안내'
            when 'profile_update' then '선생님 정보 업데이트 안내'
            when 'verify_guide' then '선생님 전공 인증 안내'
            else '알림톡(미분류)' end,
        'recipient_type', case p.rtype when 'teacher' then '선생님'
                                        when 'applicant' then '신청자'
                                        else '' end,
        'recipient_name', p.r_name,
        'name_guess', coalesce(p.name_guess, false),
        'phone', p.recipients,
        'status', p.status,
        'status_label', case p.status
            when 'sent' then '성공'
            when 'failed' then '실패'
            when 'blocked' then '차단'
            when 'skipped' then '건너뜀'
            else coalesce(p.status, '-') end,
        'error', p.error,
        'ref_id', p.ref_id,
        'lesson_no', p.lesson_no,
        'lesson_exists', coalesce(p.lesson_exists, false),
        'teacher_no', p.teacher_no,
        'teacher_exists', coalesce(p.teacher_exists, false)
      ) order by p.created_at desc, p.id desc)
      from paged p
    ), '[]'::jsonb)
  ) into v_out;

  /* 필터와 무관한 전체 현황(드롭다운 힌트용) */
  with raw as (
    select
      case
        when l.template_key is not null then
          case when l.template_key in ('parent_receipt', 'match', 'parent_assigned', 'profile_update', 'verify_guide')
               then l.template_key else 'other' end
        when l.ref_id ~ '^p:[0-9]+$' then 'profile_update'
        when l.ref_id ~ '^v:[0-9]+$' then 'verify_guide'
        when l.ref_id ~ '^r:[0-9]+$' then 'parent_receipt'
        when l.ref_id ~ '^pa:[0-9]+$' then 'parent_assigned'
        when l.ref_id ~ '^[0-9]+$' then 'match'
        else 'other'
      end as tpl,
      l.status
    from public.ln_notify_log l
    where l.kind = 'alimtalk'
  )
  select jsonb_build_object(
    'total', count(*),
    'by_kind', jsonb_build_object(
      'parent_receipt', count(*) filter (where tpl = 'parent_receipt'),
      'match', count(*) filter (where tpl = 'match'),
      'parent_assigned', count(*) filter (where tpl = 'parent_assigned'),
      'profile_update', count(*) filter (where tpl = 'profile_update'),
      'verify_guide', count(*) filter (where tpl = 'verify_guide'),
      'other', count(*) filter (where tpl = 'other')
    ),
    'by_status', jsonb_build_object(
      'sent', count(*) filter (where status = 'sent'),
      'failed', count(*) filter (where status = 'failed'),
      'blocked', count(*) filter (where status = 'blocked'),
      'skipped', count(*) filter (where status = 'skipped')
    )
  ) into v_overall
  from raw;

  return v_out || jsonb_build_object('overall', v_overall);
end;
$function$;

revoke all on function public.ln_admin_list_alimtalk_logs(text, text, text, integer, integer) from public;
revoke all on function public.ln_admin_list_alimtalk_logs(text, text, text, integer, integer) from anon;
grant execute on function public.ln_admin_list_alimtalk_logs(text, text, text, integer, integer) to authenticated;
grant execute on function public.ln_admin_list_alimtalk_logs(text, text, text, integer, integer) to service_role;

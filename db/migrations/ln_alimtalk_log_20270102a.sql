-- ============================================================================
-- 레슨나라 — 관리자 ‘알림톡 발송 내역’ 조회 RPC (2027-01-02, v=20270102a)
--   public.ln_admin_list_alimtalk_logs(p_kind, p_status, p_q, p_page, p_page_size)
--   · ln_notify_log(kind='alimtalk') 만 조회(자동 메일 로그 kind=apply/lesson/... 제외)
--   · ref_id 접두사로 알림톡 종류를 판별
--       p:<선생님번호>   → profile_update  ‘선생님 정보 업데이트 안내’  (받는 사람: 선생님)
--       v:<선생님번호>   → verify_guide     ‘선생님 전공 인증 안내’        (받는 사람: 선생님)
--       r:<레슨번호>     → parent_receipt   ‘레슨 신청 접수 안내’          (받는 사람: 신청자)
--       pa:<레슨번호>    → parent_assigned  ‘선생님 배정 안내’             (받는 사람: 신청자)
--       <레슨번호>       → match            ‘레슨매칭 배정 안내’           (받는 사람: 선생님 — 후보·연락처 일치로 이름 추정)
--       그 밖            → other            ‘알림톡(미분류)’
--   · recipients 는 발송 함수가 이미 마스킹(010-****-1234)한 값만 돌려준다. 원문 번호 없음.
--   · is_lessonnara_admin() 검증(ln_assert_admin) — 비인증·일반회원 차단.
--   · 읽기 전용(테이블 변경 없음). SQLSTATE 42501 로 권한 거부.
-- ============================================================================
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
      case
        when l.ref_id ~ '^p:[0-9]+$' then 'profile_update'
        when l.ref_id ~ '^v:[0-9]+$' then 'verify_guide'
        when l.ref_id ~ '^r:[0-9]+$' then 'parent_receipt'
        when l.ref_id ~ '^pa:[0-9]+$' then 'parent_assigned'
        when l.ref_id ~ '^[0-9]+$' then 'match'
        else 'other'
      end as tpl,
      case
        when l.ref_id ~ '^(p|v):[0-9]{1,9}$' then substring(l.ref_id from 3)::int
        when l.ref_id ~ '^(r|pa):[0-9]{1,9}$' then substring(l.ref_id from (strpos(l.ref_id, ':') + 1))::int
        when l.ref_id ~ '^[0-9]{1,9}$' then l.ref_id::int
        else null
      end as ref_no
    from public.ln_notify_log l
    where l.kind = 'alimtalk'
  ),
  resolved as (
    select
      r.*,
      /* 선생님 번호: p:/v: 는 ref_no 그대로, match(레슨번호)는 이 레슨 후보 중 마스킹 연락처가 같은 1명으로 추정 */
      case when r.tpl in ('profile_update', 'verify_guide') then r.ref_no
           when r.tpl = 'match' then mc.teacher_no
           else null end as teacher_no,
      (r.tpl = 'match' and mc.teacher_no is not null) as name_guess,
      case when r.tpl in ('parent_receipt', 'parent_assigned', 'match') then r.ref_no else null end as lesson_no
    from raw r
    left join lateral (
      select c.teacher_no
        from public.ln_match_candidates c
        join public.t_member m on m.m_user_no = c.teacher_no
       where r.tpl = 'match'
         and c.lesson_no = r.ref_no
         and (left(regexp_replace(concat_ws('', m.m_cell_1, m.m_cell_2, m.m_cell_3), '[^0-9]', '', 'g'), 3)
              || '-****-' ||
              right(regexp_replace(concat_ws('', m.m_cell_1, m.m_cell_2, m.m_cell_3), '[^0-9]', '', 'g'), 4)) = coalesce(r.recipients, '')
       order by c.id desc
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
      case
        when j.tpl in ('profile_update', 'verify_guide', 'match') then tm.m_name
        when j.tpl in ('parent_receipt', 'parent_assigned') then lm.bd_writer
        else null
      end as r_name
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
        'recipient_type', case when p.tpl in ('profile_update', 'verify_guide', 'match') then '선생님'
                               when p.tpl in ('parent_receipt', 'parent_assigned') then '신청자'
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

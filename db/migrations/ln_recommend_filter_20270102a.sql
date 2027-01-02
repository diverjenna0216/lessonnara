-- ============================================================================
-- 레슨나라 — 과목·악기 라벨 / 지역 문자열 시·도 판별 도우미 (2027-01-02, v=20270102a)
--   · public.ln_kind_label(subject, kind)  — t_member·t_bbs_type_formail 코드의 한글 라벨
--   · public.ln_admin_region_tokens(text)  — 글에서 ‘~구/~군/~시’ 토큰 추출(붙여 쓴 시·군명의 꼬리도 포함)
--   · public.ln_admin_txt_sido(text)       — 자유 문자열 안의 시·도 이름 판별
--   모두 IMMUTABLE · 읽기 전용 · 개인정보 없음.
-- ============================================================================
create or replace function public.ln_kind_label(p_subject integer, p_kind integer)
returns text
language sql
immutable
as $function$
  select case p_subject
    when 1 then case p_kind when 1 then '반주' when 2 then '오르간' when 3 then '피아노'
                            when 4 then '실용음악피아노' when 5 then '재즈피아노' when 6 then 'CCM피아노' end
    when 2 then case p_kind when 1 then '금관' when 2 then '더블베이스' when 3 then '리코더' when 4 then '마린바'
                            when 5 then '만돌린' when 6 then '바순' when 7 then '바이올린' when 8 then '비올라'
                            when 9 then '성악' when 10 then '오보에' when 11 then '오카리나' when 12 then '지휘'
                            when 13 then '첼로' when 14 then '콘트라바순' when 15 then '클라리넷' when 16 then '클래식기타'
                            when 17 then '타악기' when 18 then '트럼본' when 19 then '트럼펫' when 20 then '팬플룻'
                            when 21 then '퍼커션' when 22 then '플룻' when 23 then '하프' when 24 then '칼림바' end
    when 3 then case p_kind when 1 then '가야금' when 2 then '거문고' when 3 then '국악' when 4 then '단소'
                            when 5 then '대금' when 6 then '민요' when 7 then '사물놀이' when 8 then '소금'
                            when 9 then '아쟁' when 10 then '장구' when 11 then '태평소' when 12 then '판소리'
                            when 13 then '피리' when 14 then '해금' end
    when 4 then case p_kind when 1 then '드럼' when 2 then '랩' when 3 then '뮤지컬' when 4 then '미디'
                            when 5 then '베이스기타' when 6 then '보컬' when 7 then '색소폰' when 8 then '실용음악작곡'
                            when 9 then '아코디언' when 10 then '우쿨렐레' when 11 then '일렉기타' when 12 then '전자바이올린'
                            when 13 then '컴퓨터음악' when 14 then '통기타' when 15 then '하모니카' end
    when 5 then case p_kind when 1 then '시창청음' when 2 then '작곡' when 3 then '재즈화성' when 4 then '전통화성' end
  end
$function$;

create or replace function public.ln_admin_region_tokens(t text)
returns text[]
language sql
immutable
as $function$
  with base as (
    select m[1] as tok
      from regexp_matches(coalesce(t, ''), '([가-힣]{1,6}(?:구|군|시))', 'g') as m
  ), expanded as (
    select tok from base
    union
    select right(tok, 3) from base where length(tok) > 3
    union
    select right(tok, 2) from base where length(tok) > 2 and tok ~ '(구|군)$'
  )
  select coalesce(array_agg(distinct v), '{}'::text[]) from (select tok as v from expanded) u
$function$;

create or replace function public.ln_admin_txt_sido(t text)
returns text
language sql
immutable
as $function$
  select case
    when t is null or btrim(t) = '' then null
    when t ~ '서울' then '서울'
    when t ~ '부산' then '부산'
    when t ~ '대구' then '대구'
    when t ~ '인천' then '인천'
    when t ~ '대전' then '대전'
    when t ~ '울산' then '울산'
    when t ~ '세종' then '세종'
    when t ~ '경기' then '경기'
    when t ~ '강원' then '강원'
    when t ~ '충북|충청북' then '충북'
    when t ~ '충남|충청남' then '충남'
    when t ~ '전북|전라북' then '전북'
    when t ~ '전남|전라남' then '전남'
    when t ~ '경북|경상북' then '경북'
    when t ~ '경남|경상남' then '경남'
    when t ~ '광주시' then '경기'
    when t ~ '광주' then '광주'
    when t ~ '제주' then '제주'
    else null end
$function$;
-- ============================================================================
-- 레슨나라 — 관리자 [조건 맞는 선생님 추천] 정밀화 (2027-01-02, v=20270102a)
--   public.ln_admin_recommend(p_lesson_no, p_include_inactive, p_instrument_mode, p_region_mode)
--
--   기존(2026-12-05)은 악기·지역을 점수로만 더해 같은 대분류의 다른 악기나 다른 구·군이 섞였다.
--   이제 ‘악기’와 ‘지역’을 조건(필터)으로 먼저 좁힌다.
--     · p_instrument_mode  'exact'(기본) — 신청한 정확한 악기만
--          신청 1순위 악기(bd_subject_1/kind_1)가 선생님의 주전공(m_subject_1/kind_1),
--          부전공(m_subject_2/kind_2), 추가 가능 악기(m_extra_instruments) 중 하나와 코드가 같을 때
--          (신청 2순위 악기(bd_subject_2/kind_2)와 같으면 ‘신청 2번째 악기 일치’)
--                         'near'  — 정확 일치 + 인접 과목(같은 대분류의 다른 악기 또는 이름이 겹치는 악기)까지 포함
--     · p_region_mode      'sigungu'(기본) — 같은 구·군 일치만(선생님 등록 지역에 신청지 구·군이 있을 때)
--                          'sido'           — 같은 시·도 전체(구·군 일치 우선 정렬, 다른 구·군·시·도 전체 가능 포함)
--   매개변수 기본값으로 기존 두 인자 호출(ln_admin_recommend(레슨, 비활성포함))도 그대로 동작한다.
--   반환 후보마다: match(exact|near) · match_basis · match_label · match_instrument ·
--                  region_basis(gu|sido) · gu_list 추가.
--   is_lessonnara_admin() 검증(ln_assert_admin) · SECURITY DEFINER · 읽기 전용.
-- ============================================================================
drop function if exists public.ln_admin_recommend(integer, boolean);

create or replace function public.ln_admin_recommend(
  p_lesson_no integer,
  p_include_inactive boolean default false,
  p_instrument_mode text default 'exact',
  p_region_mode text default 'sigungu'
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_lesson record;
  v_instr_mode text := lower(btrim(coalesce(p_instrument_mode, '')));
  v_region_mode text := lower(btrim(coalesce(p_region_mode, '')));
  v_addr text;
  v_sido text := '';
  v_toks text[];
  v_i integer;
  v_first text;
  v_next text;
  v_gu_full text;
  v_gu_leaf text;
  v_gu_city text;
  v_s1 integer; v_k1 integer; v_s2 integer; v_k2 integer;
  v_lab1 text; v_lab2 text;
  v_out jsonb;
begin
  perform public.ln_assert_admin();
  select * into v_lesson from public.t_bbs_type_formail where bd_idx = p_lesson_no;
  if not found then
    raise exception '레슨 신청을 찾을 수 없습니다.';
  end if;

  if v_instr_mode not in ('exact', 'near') then v_instr_mode := 'exact'; end if;
  if v_region_mode not in ('sigungu', 'sido') then v_region_mode := 'sigungu'; end if;

  v_addr := btrim(coalesce(v_lesson.bd_addr_1, ''));
  v_sido := btrim(coalesce(public.ln_sido(v_addr), ''));

  /* 주소에서 구·군 뽑기: 시·도 다음 첫 ‘~시/~군/~구’ 토큰.
     ‘경기 성남시 분당구’처럼 시+구가 이어지면 v_gu_full='성남시 분당구', leaf='분당구', city='성남시' */
  v_toks := regexp_split_to_array(v_addr, '\s+');
  if coalesce(array_length(v_toks, 1), 0) >= 2 then
    for v_i in 2 .. array_length(v_toks, 1) loop
      if v_toks[v_i] ~ '(구|군|시)$' and length(v_toks[v_i]) <= 8 then
        v_first := v_toks[v_i];
        v_next := case when v_i < array_length(v_toks, 1) then v_toks[v_i + 1] else null end;
        exit;
      end if;
    end loop;
  end if;
  if v_first is not null then
    if v_first ~ '시$' and v_next is not null and v_next ~ '(구|군)$' and length(v_next) <= 6 then
      v_gu_full := v_first || ' ' || v_next; v_gu_city := v_first; v_gu_leaf := v_next;
    elsif v_first ~ '시$' then
      v_gu_full := v_first; v_gu_city := v_first; v_gu_leaf := v_first;
    else
      v_gu_full := v_first; v_gu_leaf := v_first; v_gu_city := null;
    end if;
  end if;

  v_s1 := v_lesson.bd_subject_1; v_k1 := v_lesson.bd_subject_kind_1;
  v_s2 := v_lesson.bd_subject_2; v_k2 := v_lesson.bd_subject_kind_2;
  v_lab1 := coalesce(nullif(btrim(substring(v_lesson.bd_etc_data from '"subject_name1"\s*:\s*"([^"]*)"')), ''),
                     public.ln_kind_label(v_s1, v_k1), '');
  v_lab2 := coalesce(nullif(btrim(substring(v_lesson.bd_etc_data from '"subject_name2"\s*:\s*"([^"]*)"')), ''),
                     public.ln_kind_label(v_s2, v_k2), '');

  with p as (
    select
      v_sido as sido, v_gu_full as gu_full, v_gu_leaf as gu_leaf, v_gu_city as gu_city,
      v_s1 as s1, v_k1 as k1, v_s2 as s2, v_k2 as k2, v_lab1 as lab1, v_lab2 as lab2,
      coalesce(p_include_inactive, false) as inc_inactive
  ),
  tm as (
    select
      m.m_user_no, m.m_user_no as teacher_no, m.m_name, public.ln_mask_name(m.m_name) as masked, m.m_sex,
      m.m_subject_1, m.m_subject_kind_1, m.m_subject_2, m.m_subject_kind_2,
      m.m_instrument_name, m.m_career, m.m_school_2 as school, m.m_school_3 as grad_school,
      coalesce(nullif(btrim(m.m_major_2), ''), m.m_major_1) as major, nullif(btrim(m.m_major_3), '') as grad_major,
      m.m_teacher_type, m.m_introduction as area, m.m_lesson_days as days,
      m.m_status, coalesce(m.m_verified, false) as verified, m.m_visit_date::date as reg_date,
      nullif(btrim(m.m_birth_year), '') as birth_year,
      nullif(btrim(m.m_birth_month), '') as birth_month,
      nullif(btrim(m.m_birth_day), '') as birth_day,
      (coalesce(m.m_lesson_yn, 0) <> 1) as is_inactive,
      btrim(coalesce(m.m_sido_1, '')) as t_sido,
      array_remove(array[
        nullif(btrim(coalesce(m.m_sigungu_1, '')), ''),
        nullif(btrim(coalesce(m.m_sigungu_2, '')), ''),
        nullif(btrim(coalesce(m.m_sigungu_3, '')), '')
      ], null) as t_struct,
      regexp_split_to_array(
        btrim(coalesce(m.m_introduction, '') || ' , ' || coalesce(m.m_lesson_addr, '')),
        '\s*[,/|;]\s*'
      ) as t_chunks,
      coalesce(m.m_extra_instruments, '{}'::text[]) as extras,
      c.id as candidate_id, c.token, c.deposit_token, c.response as cand_response,
      c.selected, c.deposit_status, c.responded_at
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
  /* 선생님이 가르칠 수 있는 악기 목록 — 주전공 / 부전공 / 추가 가능 악기(5종 코드 매핑) */
  instr as (
    select t.m_user_no, 'major'::text as pos, t.m_subject_1 as s, t.m_subject_kind_1 as k,
           coalesce(nullif(btrim(coalesce(t.m_instrument_name, '')), ''),
                    public.ln_kind_label(t.m_subject_1, t.m_subject_kind_1)) as label
      from tm t
    union all
    select t.m_user_no, 'secondary', t.m_subject_2, t.m_subject_kind_2,
           public.ln_kind_label(t.m_subject_2, t.m_subject_kind_2)
      from tm t
     where t.m_subject_2 is not null
    union all
    select t.m_user_no, 'extra', ex.s, ex.k, ex.label
      from tm t
      cross join unnest(t.extras) as e(label)
      join (values ('리코더', 2, 3), ('오카리나', 2, 11), ('칼림바', 2, 24), ('단소', 3, 4), ('우쿨렐레', 4, 10))
        as ex(label, s, k) on ex.label = e.label
  ),
  /* 후보별 악기 일치 판정 — 우선순위가 가장 높은 1개만 */
  cand as (
    select
      t.*, p.sido, p.gu_full, p.gu_leaf, p.gu_city, p.lab1, p.lab2,
      mb.basis, mb.instrument as match_instrument
    from tm t
    cross join p
    cross join lateral (
      select z.basis, z.instrument
      from (
        select 'major'::text as basis, i.label as instrument, 1 as prio
          from instr i
         where i.m_user_no = t.m_user_no and i.pos = 'major' and i.s = p.s1 and i.k = p.k1
        union all
        select 'secondary', i.label, 2
          from instr i
         where i.m_user_no = t.m_user_no and i.pos = 'secondary' and i.s = p.s1 and i.k = p.k1
        union all
        select 'extra', i.label, 3
          from instr i
         where i.m_user_no = t.m_user_no and i.pos = 'extra' and i.s = p.s1 and i.k = p.k1
        union all
        select 'request2', i.label, 4
          from instr i
         where i.m_user_no = t.m_user_no and p.s2 is not null and i.s = p.s2 and i.k = p.k2
        union all
        select 'near_subject', i.label, 5
          from instr i
         where i.m_user_no = t.m_user_no and i.s = p.s1 and i.k <> p.k1
        union all
        select 'near_name', i.label, 6
          from instr i
         where i.m_user_no = t.m_user_no
           and length(coalesce(i.label, '')) >= 2 and length(p.lab1) >= 2
           and (i.label ilike '%' || p.lab1 || '%' or p.lab1 ilike '%' || i.label || '%')
        order by 3
        limit 1
      ) z
    ) mb
  ),
  /* 후보별 지역 일치 판정 — 구조화 필드(m_sido_1·m_sigungu_1~3)와 소개글·레슨주소의 구·군 이름을 모두 본다 */
  reg as (
    select
      c.m_user_no,
      (
        nullif(c.t_sido, '') = c.sido and exists (
          select 1
          from unnest(c.t_struct) as g(val)
          cross join lateral (select public.ln_admin_region_tokens(g.val) as toks) gt
          where
            (c.gu_leaf is not null and c.gu_leaf = any(gt.toks))
            or (c.gu_full is not null and c.gu_full = any(gt.toks))
            or (c.gu_city is not null and c.gu_city = any(gt.toks))
            or (c.gu_city is not null and replace(g.val, ' ', '') like c.gu_city || '%')
        )
      ) as struct_gu,
      exists (
        select 1
        from unnest(c.t_chunks) as ch(txt)
        cross join lateral (select public.ln_admin_region_tokens(ch.txt) as toks) ct
        cross join lateral (select coalesce(public.ln_admin_txt_sido(ch.txt), nullif(c.t_sido, '')) as s) cs
        where cs.s = c.sido
          and (
            (c.gu_leaf is not null and c.gu_leaf = any(ct.toks))
            or (c.gu_full is not null and c.gu_full = any(ct.toks))
            or (c.gu_city is not null and c.gu_city = any(ct.toks))
          )
      ) as chunk_gu,
      exists (
        select 1 from unnest(c.t_chunks) as ch(txt)
        where public.ln_admin_txt_sido(ch.txt) = c.sido
      ) as chunk_sido
    from cand c
    where c.basis is not null
  ),
  scored as (
    select
      c.*,
      case when c.basis in ('major', 'secondary', 'extra', 'request2') then 'exact' else 'near' end as tier,
      case when (r.struct_gu or r.chunk_gu) then 'gu'
           when (nullif(c.t_sido, '') = c.sido or r.chunk_sido) then 'sido'
           else 'other' end as region_basis,
      (case c.basis
         when 'major' then 40 when 'secondary' then 34 when 'extra' then 34 when 'request2' then 30
         when 'near_subject' then 12 else 10 end)
      + (case when (r.struct_gu or r.chunk_gu) then 30
              when (nullif(c.t_sido, '') = c.sido or r.chunk_sido) then 14 else 0 end)
      + (case when coalesce(c.days, '') <> '' and coalesce(v_lesson.bd_hope_day, '') <> ''
               and exists (
                 select 1 from regexp_split_to_table(c.days, '\s*,\s*') d
                  where btrim(d) in (select btrim(x) from regexp_split_to_table(v_lesson.bd_hope_day, '\s*,\s*') x)
               ) then 16 else 0 end)
      + (case when c.verified then 8 else 0 end)
      + (case when c.m_status = '활성' then 6 else 0 end)
      + least(coalesce(c.m_career, 0), 8)
      + (case when c.cand_response = '가능' then 10 when c.cand_response in ('어려움', '휴식') then -60 else 0 end)
      - (case when c.is_inactive then 30 else 0 end) as score
    from cand c
    join reg r on r.m_user_no = c.m_user_no
  ),
  counts as (
    select
      count(*) filter (where tier = 'exact' and region_basis = 'gu') as exact_gu,
      count(*) filter (where tier = 'exact' and region_basis in ('gu', 'sido')) as exact_sido,
      count(*) filter (where tier in ('exact', 'near') and region_basis = 'gu') as near_gu,
      count(*) filter (where tier in ('exact', 'near') and region_basis in ('gu', 'sido')) as near_sido
    from scored
  ),
  eligible as (
    select s.*
    from scored s, p
    where (v_instr_mode = 'near' or s.tier = 'exact')
      and (
        (v_region_mode = 'sigungu' and s.region_basis = 'gu')
        or (v_region_mode = 'sido' and s.region_basis in ('gu', 'sido'))
      )
  ),
  ranked as (
    select e.*,
           row_number() over (partition by e.is_inactive order by e.score desc, e.reg_date desc nulls last) as rn
    from eligible e
  )
  select jsonb_build_object(
    'lesson', jsonb_build_object(
      'no', v_lesson.bd_idx,
      'writer', v_lesson.bd_writer,
      'addr', v_addr,
      'sido', v_sido, 'sigungu', v_gu_full, 'gu_leaf', v_gu_leaf, 'gu_city', v_gu_city,
      'subject_1', v_s1, 'kind_1', v_k1, 'subject_name_1', v_lab1,
      'subject_2', v_s2, 'kind_2', v_k2, 'subject_name_2', v_lab2,
      'hope_day', v_lesson.bd_hope_day,
      'stage', v_lesson.bd_stage,
      'selected_teacher', v_lesson.bd_selected_teacher
    ),
    'include_inactive', coalesce(p_include_inactive, false),
    'instrument_mode', v_instr_mode,
    'region_mode', v_region_mode,
    'counts', (select jsonb_build_object(
        'exact_gu', exact_gu, 'exact_sido', exact_sido, 'near_gu', near_gu, 'near_sido', near_sido
      ) from counts),
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'teacher_no', t.teacher_no, 'name', t.m_name, 'masked', t.masked, 'sex', t.m_sex,
        'subject_1', t.m_subject_1, 'kind_1', t.m_subject_kind_1,
        'subject_2', t.m_subject_2, 'kind_2', t.m_subject_kind_2,
        'extra_instruments', t.extras,
        'instrument', t.m_instrument_name, 'career', t.m_career,
        'school', nullif(t.school, '해당없음'), 'grad_school', nullif(t.grad_school, '해당없음'),
        'major', nullif(t.major, '해당없음'), 'teacher_type', t.m_teacher_type,
        'area', t.area, 'days', t.days, 'status', t.m_status, 'verified', t.verified,
        'birth_year', t.birth_year, 'birth_month', t.birth_month, 'birth_day', t.birth_day,
        'inactive', t.is_inactive,
        'reg_date', t.reg_date,
        'candidate_id', t.candidate_id, 'token', t.token, 'deposit_token', t.deposit_token,
        'response', t.cand_response, 'selected', t.selected, 'deposit_status', t.deposit_status,
        'responded_at', t.responded_at,
        'score', t.score,
        'match', t.tier,
        'match_basis', t.basis,
        'match_instrument', t.match_instrument,
        'match_label', case t.basis
            when 'major' then '정확 일치 · 주전공'
            when 'secondary' then '정확 일치 · 부전공'
            when 'extra' then '정확 일치 · 추가 가능 악기'
            when 'request2' then '정확 일치 · 신청 2번째 악기'
            when 'near_subject' then '인접 과목 · 같은 대분류'
            else '인접 과목 · 이름이 겹치는 악기' end,
        'match_badge', case t.basis
            when 'major' then '주전공 일치'
            when 'secondary' then '부전공 일치'
            when 'extra' then '추가 악기 일치'
            when 'request2' then '신청 2번째 악기'
            when 'near_subject' then '인접 과목'
            else '인접 악기' end,
        'region_basis', t.region_basis,
        'gu_list', to_jsonb(t.t_struct)
      ) order by t.score desc, t.reg_date desc nulls last)
      from (
        select * from ranked
        where (is_inactive and rn <= 15) or (not is_inactive and rn <= 40)
      ) t
    ), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$function$;

revoke all on function public.ln_admin_recommend(integer, boolean, text, text) from public;
revoke all on function public.ln_admin_recommend(integer, boolean, text, text) from anon;
grant execute on function public.ln_admin_recommend(integer, boolean, text, text) to authenticated;
grant execute on function public.ln_admin_recommend(integer, boolean, text, text) to service_role;

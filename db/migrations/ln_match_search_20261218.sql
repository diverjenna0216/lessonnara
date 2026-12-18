-- 레슨나라 — 관리자 매칭 ‘선생님 직접 검색’ 조건 확장 (2026-12-18, v=20261218g)
-- 요청: 제이(@jei338) 님 피클 — 이름·연락처뿐 아니라 **지역**·**과목**으로도 선생님을 찾고,
--       검색 결과 행에서 바로 [알림톡 발송] 원스텝(미등록이면 후보 등록→응답 링크 생성→모달)을 쓴다.
--
-- ■ 함수
--   ln_admin_search_teachers(p_q text default '', p_lesson_no int default null,
--                            p_area text default '', p_subject text default '')
--     · 기존 2인자 호출(p_q, p_lesson_no)은 새 파라미터 기본값('')으로 그대로 동작한다.
--       (같은 이름의 2인자 함수가 남아 있으면 PostgREST 호출이 모호해지므로 먼저 drop 후 재생성)
--     · 조건은 모두 AND 조합. p_q·p_area·p_subject 가 셋 다 비면 최소 조건 안내 후 거부.
--       · p_q      : 이름 부분일치(2글자 이상) 또는 연락처 숫자(2자리 이상, 하이픈 무관·뒤 4자리 포함) — 기존과 동일
--       · p_area   : 지역 부분일치. m_sido_1~3·m_sigungu_1~3·m_introduction(레슨 가능 지역 글)을 한 문자열로 이어
--                    입력한 낱말(공백·쉼표 구분)을 모두 포함하는 선생님. ‘서울특별시·경기도·수원시’처럼
--                    시·도 접미사가 붙으면 접미사를 뗀 형태로도 함께 비교한다. 2글자 이상.
--       · p_subject: 과목. 공식 과목·세부 악기 이름(피아노·클래식악기·국악·실용음악·음악이론,
--                    반주·오르간·바이올린·플룻·리코더·오카리나… 46종)으로 부분일치.
--                    m_subject_1/m_subject_kind_1, m_subject_2/m_subject_kind_2, m_instrument_name,
--                    m_extra_instruments 를 라벨로 풀어 한 문자열로 비교한다.
--                    코드도 허용: '3'(대과목 코드), '2:7'(과목:세부악기 코드 = 바이올린) 정확일치.
--     · 대상 상태: 비활성·휴식·미확인 포함, 탈퇴·탈퇴요청 제외(기존과 동일).
--     · 반환: 최대 50명(기존 20명 → 확장). 기존 정렬(이름 일치도 → 활성 우선 → 방문기록 있는 순 → 이름) 유지.
--       이미 그 레슨의 후보면 candidate_id 를 함께 돌려준다.
--     · 행에 extra_instruments(m_extra_instruments) 를 함께 돌려줘 과목 2·추가 악기로 찾힌 이유를 보여 준다.
--
-- ■ 안전장치
--   · public.ln_assert_admin() — 관리자만 실행(security definer + search_path 고정).
--   · anon·비관리자에게 EXECUTE 권한 없음. 데이터 변경 0건(함수 정의만 교체).
--   · 되돌리기: db/migrations/ln_match_search_20261218_rollback.sql (2인자 원래 함수 복원)
begin;

drop function if exists public.ln_admin_search_teachers(text, int);

create function public.ln_admin_search_teachers(
  p_q text default '',
  p_lesson_no int default null,
  p_area text default '',
  p_subject text default ''
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_q text := btrim(coalesce(p_q, ''));
  v_digits text := regexp_replace(coalesce(p_q, ''), '[^0-9]', '', 'g');
  v_area text := btrim(coalesce(p_area, ''));
  v_tokens text[];
  v_subject text := btrim(coalesce(p_subject, ''));
  v_sub_code int;
  v_sub_kind int;
  v_out jsonb;
  v_subjects jsonb := '{"1":"피아노","2":"클래식악기","3":"국악","4":"실용음악","5":"음악이론"}';
  v_kinds jsonb := '{
    "1":{"1":"반주","2":"오르간","3":"피아노","4":"실용음악피아노","5":"재즈피아노","6":"CCM피아노"},
    "2":{"1":"금관","2":"더블베이스","3":"리코더","4":"마린바","5":"만돌린","6":"바순","7":"바이올린","8":"비올라","9":"성악","10":"오보에","11":"오카리나","12":"지휘","13":"첼로","14":"콘트라바순","15":"클라리넷","16":"클래식기타","17":"타악기","18":"트럼본","19":"트럼펫","20":"팬플룻","21":"퍼커션","22":"플룻","23":"하프","24":"칼림바"},
    "3":{"1":"가야금","2":"거문고","3":"국악","4":"단소","5":"대금","6":"민요","7":"사물놀이","8":"소금","9":"아쟁","10":"장구","11":"태평소","12":"판소리","13":"피리","14":"해금"},
    "4":{"1":"드럼","2":"랩","3":"뮤지컬","4":"미디","5":"베이스기타","6":"보컬","7":"색소폰","8":"실용음악작곡","9":"아코디언","10":"우쿨렐레","11":"일렉기타","12":"전자바이올린","13":"컴퓨터음악","14":"통기타","15":"하모니카"},
    "5":{"1":"시창청음","2":"작곡","3":"재즈화성","4":"전통화성"}
  }'::jsonb;
begin
  perform public.ln_assert_admin();
  if v_q = '' and v_area = '' and v_subject = '' then
    raise exception '이름·연락처, 지역, 과목 중 하나 이상 입력해 주세요.';
  end if;
  if v_q <> '' and length(v_q) < 2 and length(v_digits) < 2 then
    raise exception '이름은 두 글자 이상, 연락처는 숫자 두 자리 이상으로 입력해 주세요.';
  end if;
  if v_area <> '' and length(v_area) < 2 then
    raise exception '지역은 두 글자 이상 입력해 주세요. (예: 인천, 연수구, 인천 연수구)';
  end if;
  if length(v_subject) > 40 then
    raise exception '과목 이름을 확인해 주세요.';
  end if;

  /* 지역 입력을 낱말로 나눈다 — 공백·쉼표·가운뎃점 기준 */
  v_tokens := array(
    select btrim(x)
      from regexp_split_to_table(v_area, '[[:space:],·/]+') as x
     where btrim(x) <> ''
  );

  /* 과목 코드 형태('3', '2:7')는 코드 정확일치로 푼다 */
  if v_subject ~ '^[1-5]$' then
    v_sub_code := v_subject::int;
  elsif v_subject ~ '^[1-5]:[0-9]{1,2}$' then
    v_sub_code := split_part(v_subject, ':', 1)::int;
    v_sub_kind := split_part(v_subject, ':', 2)::int;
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
           'extra_instruments', t.extra_instruments,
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
             m.m_instrument_name, coalesce(m.m_extra_instruments, '{}'::text[]) as extra_instruments,
             m.m_career, m.m_teacher_type, m.m_introduction, m.m_lesson_days,
             m.m_profile_updated_at, m.m_cell_1, m.m_cell_2, m.m_cell_3,
             s.subject_text,
             (coalesce(m.m_lesson_yn, 0) <> 1) as is_inactive,
             (case when v_q = '' then 3
                   when btrim(m.m_name) = v_q then 0
                   when m.m_name ilike v_q || '%' then 1
                   when m.m_name ilike '%' || v_q || '%' then 2
                   else 3 end) as name_rank,
             (case when m.m_visit_date is null then 1 else 0 end) as visit_rank,
             c.id as candidate_id, c.token, c.response as cand_response,
             c.selected, c.deposit_status
        from public.t_member m
        cross join lateral (
          select concat_ws(' ',
                   coalesce(v_subjects ->> m.m_subject_1::text, ''),
                   coalesce(v_kinds -> m.m_subject_1::text ->> m.m_subject_kind_1::text, ''),
                   coalesce(v_subjects ->> m.m_subject_2::text, ''),
                   coalesce(v_kinds -> m.m_subject_2::text ->> m.m_subject_kind_2::text, ''),
                   m.m_instrument_name,
                   array_to_string(coalesce(m.m_extra_instruments, '{}'::text[]), ' ')
                 ) as subject_text
        ) s
        left join public.ln_match_candidates c
          on c.lesson_no = p_lesson_no and c.teacher_no = m.m_user_no
       where (coalesce(m.m_lesson_yn, 0) = 1 or m.m_subject_1 is not null)
         and coalesce(m.m_status, '활성') not in ('탈퇴', '탈퇴요청')
         /* ① 이름·연락처 (비어 있으면 통과) */
         and (v_q = '' or (
           (length(v_q) >= 2 and m.m_name ilike '%' || v_q || '%')
           or (length(v_digits) >= 2
               and regexp_replace(concat_ws('', m.m_cell_1, m.m_cell_2, m.m_cell_3), '[^0-9]', '', 'g')
                   like '%' || v_digits || '%')
         ))
         /* ② 지역 — 입력한 낱말을 모두 포함(시·도 접미사 뗀 형태도 허용) */
         and (v_area = '' or not exists (
           select 1
             from unnest(v_tokens) as tk(tok)
            where not exists (
              select 1
                from unnest(array[
                       tk.tok,
                       nullif(regexp_replace(tk.tok, '(특별자치시|특별자치도|특별시|광역시|도|시)$', ''), '')
                     ]) as w(word)
               where length(w.word) >= 1
                 and concat_ws(' ',
                       btrim(coalesce(m.m_sido_1, '')), btrim(coalesce(m.m_sigungu_1, '')),
                       btrim(coalesce(m.m_sido_2, '')), btrim(coalesce(m.m_sigungu_2, '')),
                       btrim(coalesce(m.m_sido_3, '')), btrim(coalesce(m.m_sigungu_3, '')),
                       coalesce(m.m_introduction, '')
                     ) ilike '%' || w.word || '%'
            )
         ))
         /* ③ 과목 — 코드 정확일치 또는 라벨 부분일치 */
         and (v_subject = ''
              or (v_sub_code is not null and v_sub_kind is null
                  and (m.m_subject_1 = v_sub_code or m.m_subject_2 = v_sub_code))
              or (v_sub_code is not null and v_sub_kind is not null
                  and ((m.m_subject_1 = v_sub_code and m.m_subject_kind_1 = v_sub_kind)
                       or (m.m_subject_2 = v_sub_code and m.m_subject_kind_2 = v_sub_kind)
                       or coalesce(v_kinds -> v_sub_code::text ->> v_sub_kind::text, '###')
                          = any(coalesce(m.m_extra_instruments, '{}'::text[]))))
              or (v_sub_code is null and s.subject_text ilike '%' || v_subject || '%'))
       order by name_rank, is_inactive, visit_rank, m.m_name
       limit 50
    ) t;

  return v_out;
end;
$fn$;

revoke all on function public.ln_admin_search_teachers(text, int, text, text) from public, anon, authenticated;
grant execute on function public.ln_admin_search_teachers(text, int, text, text) to authenticated, service_role;

commit;

select 'ln_match_search_20261218 ok' as step,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname = 'ln_admin_search_teachers'
           and pg_get_function_identity_arguments(p.oid) = 'p_q text, p_lesson_no integer, p_area text, p_subject text') as fn_ok;

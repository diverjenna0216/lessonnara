-- 레슨나라 — 기존 데이터 정리: 신규 등록/승인 선생님을 ‘현행화 완료 · 미확인’에서 제외 (2026-12-15)
-- 요청: 제이(@jei338) 님 피클 — 이미 2차 인증 승인까지 끝난 신규 선생님(이경민 님 등)이
--       미확인 목록에 남아 있으면 정리해 달라.
--
-- ■ 대상 판정 (백업 CSV: db/backup-20261215/m_profile_review_before_20261215b.csv)
--   · 미확인 = m_profile_updated_at IS NOT NULL AND (m_profile_reviewed_at IS NULL OR m_profile_updated_at > m_profile_reviewed_at)
--   · 신규 등록 = 구 홈페이지 회원 백업(2026-12-04 이관, 최대 회원번호 102757)에 없는 회원번호.
--     구 회원이 현행화 링크로 직접 저장한 5명(김도우·박세연·안예린·황주희·박나윤)은 실제 현행화이므로 건드리지 않는다.
--   → 정리 대상 41명: m_profile_reviewed_at = greatest(now(), m_profile_updated_at)
--
-- ■ 이 파일은 기록용입니다. 실제 적용은 2026-12-15 임시 Edge Function(ln-db-20261215)으로
--   같은 문장을 실행했고, 적용 직후 아래 select 로 건수·대상을 남겼습니다.
begin;

with upd as (
  update public.t_member m
     set m_profile_reviewed_at = greatest(now(), m.m_profile_updated_at)
   where m.m_user_no = any (array[
     102758,102760,102761,102762,102763,102764,102765,102766,102767,102768,
     102769,102770,102771,102772,102773,102774,102775,102776,102777,102779,
     102780,102781,102782,102783,102784,102785,102786,102787,102788,102789,
     102790,102791,102792,102793,102794,102795,102796,102797,102798,102799,
     102800
   ]::int[])
     and m.m_profile_updated_at is not null
     and (m.m_profile_reviewed_at is null or m.m_profile_updated_at > m.m_profile_reviewed_at)
  returning m.m_user_no, m.m_name, m.m_verified, m.m_profile_updated_at, m.m_profile_reviewed_at
)
select count(*) as cleaned_rows from upd;

commit;

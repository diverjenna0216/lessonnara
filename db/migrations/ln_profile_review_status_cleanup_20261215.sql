-- 레슨나라 — 기존 데이터 정리(2): 휴식·탈퇴요청 상태인 선생님을 ‘현행화 완료 · 미확인’에서 제외 (2026-12-15b)
-- 요청: 제이(@jei338) 님 피클 — 미확인 목록에 남아 있는 안예린 선생님(#102249, 탈퇴요청) 건 정리.
--
-- ■ 대상 판정
--   · 미확인 = m_profile_updated_at IS NOT NULL AND (m_profile_reviewed_at IS NULL OR m_profile_updated_at > m_profile_reviewed_at)
--   · 그중 m_status IN ('휴식', '탈퇴요청') 인 행 → m_profile_reviewed_at = greatest(now(), m_profile_updated_at)
--   · 적용 시점 실DB 대상은 **1명(102249 안예린, 탈퇴요청)** 이었습니다.
--     같은 시점 미확인 2명 중 나머지 1명(102531 황주희, 활성)은 실제 현행화 건이라 그대로 두었습니다.
--     (김도우·박세연·박나윤 님은 제이 님이 #/admin 에서 이미 [확인] 처리해 미확인에서 빠져 있었습니다.)
--
-- ■ 백업
--   · 공개 저장소: db/backup-20261215/m_profile_review_before_20261215c_sanitized.csv (회원번호·상태·시각만)
--   · 이름 포함 상세본: db/backup-20261215/m_profile_review_20261215c_detail_local.csv (.gitignore, 로컬 보관)
--
-- ■ 이 파일은 기록용입니다. 실제 적용은 2026-12-15 임시 Edge Function(work/ln-db-20261215b)으로
--   같은 문장을 실행했고, 적용 직후 아래 select 로 건수를 남겼습니다.
begin;

with upd as (
  update public.t_member m
     set m_profile_reviewed_at = greatest(now(), m.m_profile_updated_at)
   where m.m_user_no = any (array[102249]::int[])
     and m.m_status in ('휴식', '탈퇴요청')
     and m.m_profile_updated_at is not null
     and (m.m_profile_reviewed_at is null or m.m_profile_updated_at > m.m_profile_reviewed_at)
  returning m.m_user_no, m.m_name, m.m_status, m.m_profile_updated_at, m.m_profile_reviewed_at
)
select count(*) as cleaned_rows from upd;

commit;

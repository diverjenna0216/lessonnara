-- =========================================================
-- 롤백: 구 홈페이지 학력·경력 서류 이관 되돌리기 (2026-12-10)
-- 1) DB: m_legacy_school_path 값 비우고 컬럼 제거
-- 2) Storage: school/ 폴더 객체는 service_role 로 별도 삭제
--    (아래 SQL 은 storage.objects 행만 지우지 않고 목록만 확인한다 — 삭제는 스크립트 사용)
-- =========================================================
begin;

comment on column public.t_member.m_legacy_school_path is null;

alter table public.t_member drop constraint if exists t_member_legacy_school_path_chk;
update public.t_member set m_legacy_school_path = null where m_legacy_school_path is not null;
alter table public.t_member drop column if exists m_legacy_school_path;

commit;

-- 확인용
select count(*) as school_objects from storage.objects
 where bucket_id = 'teacher-photos' and (storage.foldername(name))[1] = 'school';

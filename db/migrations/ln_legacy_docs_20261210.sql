-- =========================================================
-- 레슨나라 — 구 홈페이지(오케이토마토 백업) 학력·경력 서류 이관용 컬럼 (2026-12-10)
-- 배경: 오케이토마토가 보내온 업로드 백업(zip) 안의 선생님 학력·경력 증빙서류를
--       리뉴얼 비공개 버킷 teacher-photos 의 school/ 폴더로 옮기고 경로를 남긴다.
-- 적용: work/lessonnara-db-export/tools/apply_sql.py
--
-- 왜 m_verify_photo_path 를 쓰지 않는가
--   · m_verify_photo_path 는 리뉴얼 Step 2 인증 서류 전용이고, 값이 있으면
--     #/admin ‘서류 검토 대기’·‘인증 요청’ 목록 대상이 된다(hasVerifyDoc).
--   · 구 홈페이지 서류 2,200여 건을 그 컬럼에 넣으면 관리자 화면이 마비된다.
--   → 구 자료는 m_legacy_school_path 별도 컬럼·별도 폴더로 두고 상세 화면에서만 본다.
-- =========================================================
begin;

alter table public.t_member add column if not exists m_legacy_school_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_member_legacy_school_path_chk') then
    alter table public.t_member add constraint t_member_legacy_school_path_chk
      check (m_legacy_school_path is null
             or m_legacy_school_path ~ '^school/[0-9a-zA-Z_-]{16,64}\.(jpg|jpeg|png|webp)$');
  end if;
end $$;

comment on column public.t_member.m_legacy_school_path is
  '구 홈페이지(2026-12 이관) 학력·경력 증빙서류 경로 — 비공개 버킷 teacher-photos 의 school/…, 관리자만 서명 URL 열람';

commit;

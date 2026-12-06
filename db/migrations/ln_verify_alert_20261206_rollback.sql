-- =========================================================
-- 레슨나라 — 2차 학력증명 서류 업로드 메일 알림 되돌리기 (2026-12-06)
-- ln_verify_alert_20261206.sql 적용 전 상태로 되돌립니다.
--   · 트리거 ln_notify_verify_doc 삭제
--   · 함수 ln_notify_verify_doc 삭제
--   · 부분 인덱스 t_member_verify_queue_idx 삭제
--   · ln_notify_log 주석을 이전(3종) 표기로 복원
-- 데이터(t_member 행)는 건드리지 않습니다.
-- Edge Function 의 kind=verify_doc 분기는 그대로 두어도 무해하지만,
-- 완전히 되돌리려면 git 에서 이전 index.ts 를 다시 배포하세요.
-- =========================================================
begin;

drop trigger if exists ln_notify_verify_doc on public.t_member;
drop function if exists public.ln_notify_verify_doc();
drop index if exists public.t_member_verify_queue_idx;

comment on table public.ln_notify_log is
  '레슨나라 알림 발송 기록 (kind: lesson=레슨신청, teacher=선생님등록, apply=레슨상세 웹 지원)';

select 'rollback ok' as step;

commit;

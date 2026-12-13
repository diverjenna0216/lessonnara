-- =========================================================
-- 레슨나라 — 신규 선생님 알림을 '2차 인증 완료 시 1통'으로 통합 (2026-12-13)
-- 요청: 제이(@jei338) 님 피클
--   ① #/teacher-register 1차 간편 등록만 마친 시점에는 메일을 보내지 않는다.
--   ② 2차(전공 인증 · 학력증명 서류 업로드)까지 마친 선생님에 대해서만
--      1차 등록 정보(이름·연락처·전공·지역·학력·경력 …)와 2차 제출 내용을
--      합쳐 메일 '딱 1통'(kind=teacher_new)만 보낸다.
--   ③ 2차를 하지 않고 이탈한 선생님은 알림 0통.
--   ④ 기존 선생님이 #/profile-update 현행화에서 서류를 올리는 알림은 지금처럼
--      kind=verify_doc 으로 그대로 유지한다.
--
-- 경로: t_member BEFORE INSERT 트리거 → m_reg_mail_pending = true (메일 없음)
--       t_member AFTER UPDATE OF m_verify_status, m_verify_photo_path 트리거
--         → 신규(pending) : ln_post_notify('teacher_new', …) 1회 + pending 해제
--         → 기존         : ln_post_notify('verify_doc', …)  (2026-12-06 동작 유지)
--       → pg_net → Edge Function notify-new-entry → Gmail 웹훅 → 수신자
--
-- 신규 vs 현행화 구분
--   · 컬럼 m_reg_mail_pending (기본 false) — INSERT 시점에만 true 로 켠다.
--     → 켜져 있으면 '아직 1차 등록 알림을 한 번도 보내지 않은 신규 등록'이고,
--       이 선생님이 2차를 마치는 순간 통합 1통을 보내고 false 로 내린다.
--   · 기존 회원(이관 2,185명 포함)은 컬럼 기본값 false → 예전처럼 verify_doc.
--     (ln_notify_log 를 조회해 추정하지 않으므로 이관 회원도 오분류가 없다.)
--   · 관리자 승인(ln_match_20261205_s5 의 m_verify_status='approved'/'rejected')은
--     WHEN 조건(new='requested')에 걸리지 않아 알림이 나가지 않는다.
--
-- 안전장치
--   · 1차 등록(INSERT) 알림은 완전히 제거 — ln_notify_teacher_insert 트리거를
--     BEFORE INSERT '표시 전용' 트리거로 교체한다.
--   · 재저장(같은 verify/ 경로)·일반 프로필 수정·관리자 수정은 발송 없음.
--   · set_config('ln.notify','off',true) / ('ln.verify_notify','off',true) 스위치 유지.
--
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
-- 되돌리기: ln_signup_mail_20261213_rollback.sql
-- =========================================================
begin;

/* ---------- 1) 구분용 컬럼 ---------- */
alter table public.t_member add column if not exists m_reg_mail_pending boolean not null default false;
alter table public.t_member add column if not exists m_reg_mail_at timestamptz;

comment on column public.t_member.m_reg_mail_pending is
  '신규 등록 통합 알림 대기 — INSERT 시 true, 2차 인증 완료 시 통합 메일 1통 발송 후 false';
comment on column public.t_member.m_reg_mail_at is
  '신규 등록 통합 메일(kind=teacher_new) 발송 판단 시각';

comment on table public.ln_notify_log is
  '레슨나라 알림 발송 기록 (kind: lesson=레슨신청, teacher=선생님등록(구), teacher_new=신규 선생님 2차 인증 완료 통합, apply=레슨상세 웹 지원, verify_doc=기존 선생님 인증 서류 업로드)';

/* ---------- 2) 1차 등록 알림 제거 — INSERT 는 대기 표시만 ---------- */
drop trigger if exists ln_notify_teacher_insert on public.t_member;

create or replace function public.ln_mark_signup_mail_pending()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- 선생님 등록 행(m_lesson_yn = 1)만 대상. 일반 회원 행은 그대로 통과.
  if new.m_lesson_yn is distinct from 1 then
    return new;
  end if;
  -- 여기서는 메일을 보내지 않는다. 2차 인증 완료 시점에 통합 1통만 보낸다.
  new.m_reg_mail_pending := true;
  new.m_reg_mail_at := null;
  return new;
end;
$$;

revoke all on function public.ln_mark_signup_mail_pending() from public, anon, authenticated;

drop trigger if exists ln_mark_signup_mail_pending on public.t_member;
create trigger ln_mark_signup_mail_pending
  before insert on public.t_member
  for each row execute function public.ln_mark_signup_mail_pending();

/* ---------- 3) 2차 인증 완료 트리거 — 신규는 통합 1통, 기존은 verify_doc ---------- */
create or replace function public.ln_notify_verify_doc()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_new_doc    boolean;
  v_new_submit boolean;
begin
  -- 관리자 일괄 수정·점검용 스위치 (같은 트랜잭션에서만)
  if coalesce(current_setting('ln.verify_notify', true), 'on') = 'off' then
    return new;
  end if;

  -- 탈퇴·탈퇴요청 회원은 알림 대상 아님
  if coalesce(new.m_status, '') in ('탈퇴', '탈퇴요청') then
    return new;
  end if;

  -- 2차 학력증명 서류(verify/…)가 이번에 처음 저장된 경우
  v_new_doc := new.m_verify_photo_path is not null
               and new.m_verify_photo_path ~ '^verify/'
               and new.m_verify_photo_path is distinct from coalesce(old.m_verify_photo_path, '');
  -- 2차 인증 신청이 새로 접수된 경우 (서류 사진 없이 웹메일·링크·카카오톡으로 낸 경우 포함)
  v_new_submit := coalesce(new.m_verify_status, '') = 'requested'
                  and coalesce(old.m_verify_status, '') is distinct from 'requested';

  /* ① 신규 등록 — 1차 등록 알림을 아직 한 번도 보내지 않은 선생님이 2차를 마침
        → 1차 등록 정보 + 2차 제출 내용을 합친 통합 메일 1통 (그리고 대기 해제) */
  if coalesce(new.m_reg_mail_pending, false) and (v_new_doc or v_new_submit) then
    perform public.ln_post_notify(
      'teacher_new',
      to_jsonb(new),
      jsonb_build_object('stage', 'signup_verify')
    );
    update public.t_member
       set m_reg_mail_pending = false,
           m_reg_mail_at      = now()
     where m_user_no = new.m_user_no;
    return new;
  end if;

  /* ② 기존 선생님 현행화(#/profile-update) — 2026-12-06부터의 동작 그대로 */
  if v_new_doc then
    perform public.ln_post_notify('verify_doc', to_jsonb(new));
  end if;

  return new;
end;
$$;

revoke all on function public.ln_notify_verify_doc() from public, anon, authenticated;

drop trigger if exists ln_notify_verify_doc on public.t_member;
create trigger ln_notify_verify_doc
  after update of m_verify_status, m_verify_photo_path on public.t_member
  for each row
  when (  (coalesce(new.m_verify_status, '') = 'requested'
           and coalesce(old.m_verify_status, '') is distinct from 'requested')
       or (new.m_verify_photo_path is not null
           and new.m_verify_photo_path is distinct from coalesce(old.m_verify_photo_path, '')) )
  execute function public.ln_notify_verify_doc();

/* ---------- 4) 검토 대기 목록용 부분 인덱스(2026-12-06 것 유지) ---------- */
create index if not exists t_member_verify_queue_idx
  on public.t_member (m_verify_at desc nulls last, m_user_no desc)
  where m_verify_photo_path is not null and coalesce(m_verified, false) = false;

/* ---------- 5) 확인 ---------- */
select t.tgname, pg_get_triggerdef(t.oid) as def, t.tgenabled
  from pg_trigger t
 where t.tgrelid = 'public.t_member'::regclass and not t.tgisinternal
 order by 1;

commit;

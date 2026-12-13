-- =========================================================
-- 되돌리기: ln_signup_mail_20261213.sql (2026-12-13)
--   · 신규 선생님 2차 통합 알림(teacher_new)을 걷어내고
--   · 2026-12-06 상태(1차 등록 INSERT 알림 + 서류 업로드 verify_doc 알림)로 복구한다.
-- 적용: Management API database/query (work/lessonnara-db-export/tools/apply_sql.py)
-- =========================================================
begin;

/* ---------- 1) 통합 알림 트리거/함수 정리 ---------- */
drop trigger if exists ln_mark_signup_mail_pending on public.t_member;
drop function if exists public.ln_mark_signup_mail_pending();

drop trigger if exists ln_notify_verify_doc on public.t_member;

-- 2026-12-06 원래 트리거 함수 (서류 업로드만 verify_doc)
create or replace function public.ln_notify_verify_doc()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(current_setting('ln.verify_notify', true), 'on') = 'off' then
    return new;
  end if;

  if new.m_verify_photo_path is null
     or new.m_verify_photo_path !~ '^verify/' then
    return new;
  end if;

  if coalesce(new.m_status, '') in ('탈퇴', '탈퇴요청') then
    return new;
  end if;

  perform public.ln_post_notify('verify_doc', to_jsonb(new));
  return new;
end;
$$;

revoke all on function public.ln_notify_verify_doc() from public, anon, authenticated;

create trigger ln_notify_verify_doc
  after update of m_verify_photo_path on public.t_member
  for each row
  when (new.m_verify_photo_path is not null
        and new.m_verify_photo_path is distinct from coalesce(old.m_verify_photo_path, ''))
  execute function public.ln_notify_verify_doc();

/* ---------- 2) 1차 등록 INSERT 알림 복구 (2026-12-04 정의) ---------- */
create or replace function public.ln_notify_new_teacher()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- 선생님 등록만 알림 (m_lesson_yn = 1). 일반 회원 행은 조용히 통과.
  if new.m_lesson_yn is distinct from 1 then
    return new;
  end if;
  perform public.ln_post_notify('teacher', to_jsonb(new));
  return new;
end $$;

revoke all on function public.ln_notify_new_teacher() from public, anon, authenticated;

drop trigger if exists ln_notify_teacher_insert on public.t_member;
create trigger ln_notify_teacher_insert
  after insert on public.t_member
  for each row execute function public.ln_notify_new_teacher();

/* ---------- 3) 구분용 컬럼 제거 ---------- */
alter table public.t_member drop column if exists m_reg_mail_pending;
alter table public.t_member drop column if exists m_reg_mail_at;

comment on table public.ln_notify_log is
  '레슨나라 알림 발송 기록 (kind: lesson=레슨신청, teacher=선생님등록, apply=레슨상세 웹 지원, verify_doc=인증 서류 업로드)';

/* ---------- 4) 확인 ---------- */
select t.tgname, pg_get_triggerdef(t.oid) as def, t.tgenabled
  from pg_trigger t
 where t.tgrelid = 'public.t_member'::regclass and not t.tgisinternal
 order by 1;

commit;

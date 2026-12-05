-- 레슨나라 매칭·관리 고도화 (2026-12-05) — S2: 토큰·후보·로그 테이블
begin;

-- 1) 선생님 프로필 현행화 토큰 (로그인 없이 본인 프로필 수정)
create table if not exists public.ln_teacher_tokens (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  teacher_no int not null,
  kind text not null default 'profile',
  created_at timestamptz not null default now(),
  revoked boolean not null default false,
  last_used_at timestamptz,
  last_action text
);
create unique index if not exists ln_teacher_tokens_profile_uidx
  on public.ln_teacher_tokens (teacher_no) where kind = 'profile' and revoked = false;
create index if not exists ln_teacher_tokens_teacher_idx on public.ln_teacher_tokens (teacher_no);

-- 2) 레슨 신청 × 선생님 매칭 후보 (응답 토큰·예치금·일정·정산)
create table if not exists public.ln_match_candidates (
  id bigserial primary key,
  lesson_no int not null,
  teacher_no int not null,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  deposit_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  created_by text,
  sent_at timestamptz,
  response text,
  avail_days text,
  avail_note text,
  responded_at timestamptz,
  selected boolean not null default false,
  selected_at timestamptz,
  deposit_status text not null default 'none',
  deposit_requested_at timestamptz,
  deposit_depositor text,
  deposit_memo text,
  deposit_confirmed_at timestamptz,
  consult_date date,
  consult_time text,
  first_lesson_date date,
  monthly_fee int,
  fee_rate int,
  fee_total int,
  fee_deposit_deduct int,
  fee_remaining int,
  agree_at timestamptz,
  report_at timestamptz,
  admin_note text,
  updated_at timestamptz not null default now(),
  unique (lesson_no, teacher_no)
);
create index if not exists ln_match_candidates_lesson_idx on public.ln_match_candidates (lesson_no);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ln_match_candidates_response_chk') then
    alter table public.ln_match_candidates add constraint ln_match_candidates_response_chk
      check (response is null or response in ('가능','어려움','휴식'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ln_match_candidates_deposit_chk') then
    alter table public.ln_match_candidates add constraint ln_match_candidates_deposit_chk
      check (deposit_status in ('none','요청','입금확인','환불','몰수'));
  end if;
end $$;

-- 3) 선생님 활동 로그(현행화·응답 이력)
create table if not exists public.ln_teacher_logs (
  id bigserial primary key,
  teacher_no int not null,
  action text not null,
  note text,
  payload jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ln_teacher_logs_teacher_idx on public.ln_teacher_logs (teacher_no, created_at desc);

-- 4) RLS: anon 완전 차단, 관리자만 직접 조회·수정
alter table public.ln_teacher_tokens enable row level security;
alter table public.ln_match_candidates enable row level security;
alter table public.ln_teacher_logs enable row level security;

revoke all on public.ln_teacher_tokens, public.ln_match_candidates, public.ln_teacher_logs from anon, authenticated;
grant select, insert, update, delete on public.ln_teacher_tokens, public.ln_match_candidates, public.ln_teacher_logs to authenticated;
grant usage, select on sequence public.ln_match_candidates_id_seq to authenticated;
grant usage, select on sequence public.ln_teacher_logs_id_seq to authenticated;

drop policy if exists ln_admin_tokens on public.ln_teacher_tokens;
create policy ln_admin_tokens on public.ln_teacher_tokens for all to authenticated
  using (public.is_lessonnara_admin()) with check (public.is_lessonnara_admin());

drop policy if exists ln_admin_candidates on public.ln_match_candidates;
create policy ln_admin_candidates on public.ln_match_candidates for all to authenticated
  using (public.is_lessonnara_admin()) with check (public.is_lessonnara_admin());

drop policy if exists ln_admin_logs on public.ln_teacher_logs;
create policy ln_admin_logs on public.ln_teacher_logs for all to authenticated
  using (public.is_lessonnara_admin()) with check (public.is_lessonnara_admin());

select 'S2 ok' as step,
  (select count(*) from public.ln_teacher_tokens) as tokens,
  (select count(*) from public.ln_match_candidates) as candidates;

commit;

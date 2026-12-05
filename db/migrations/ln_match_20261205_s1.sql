-- 레슨나라 매칭·관리 고도화 (2026-12-05) — S1: 컬럼·설정·데이터 정리
begin;

-- 1) 레슨 신청: 진행 파이프라인 + 찔러보기 필터 항목
alter table public.t_bbs_type_formail add column if not exists bd_stage text not null default '신규문의';
alter table public.t_bbs_type_formail add column if not exists bd_inst_owned text;
alter table public.t_bbs_type_formail add column if not exists bd_start_when text;
alter table public.t_bbs_type_formail add column if not exists bd_selected_teacher int;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_bbs_type_formail_bd_stage_chk') then
    alter table public.t_bbs_type_formail add constraint t_bbs_type_formail_bd_stage_chk
      check (bd_stage in ('신규문의','상담완료','선생님 응답대기','학부모 선택대기','예치금 대기','방문상담 예정','첫수업/정산대기','완료'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 't_bbs_type_formail_bd_inst_chk') then
    alter table public.t_bbs_type_formail add constraint t_bbs_type_formail_bd_inst_chk
      check (bd_inst_owned is null or bd_inst_owned in ('보유','미보유','대여희망'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 't_bbs_type_formail_bd_start_when_chk') then
    alter table public.t_bbs_type_formail add constraint t_bbs_type_formail_bd_start_when_chk
      check (bd_start_when is null or bd_start_when in ('즉시','이번 달','다음 달','상담 후 결정'));
  end if;
end $$;

-- 2) 선생님: 활동 상태·가능 요일·인증 신청 상태
alter table public.t_member add column if not exists m_status text not null default '활성';
alter table public.t_member add column if not exists m_lesson_days text;
alter table public.t_member add column if not exists m_verify_status text not null default 'none';
alter table public.t_member add column if not exists m_verify_method text;
alter table public.t_member add column if not exists m_verify_note text;
alter table public.t_member add column if not exists m_verify_at timestamptz;
alter table public.t_member add column if not exists m_profile_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 't_member_m_status_chk') then
    alter table public.t_member add constraint t_member_m_status_chk
      check (m_status in ('활성','미확인','휴식','탈퇴요청'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 't_member_m_verify_status_chk') then
    alter table public.t_member add constraint t_member_m_verify_status_chk
      check (m_verify_status in ('none','requested','approved','rejected'));
  end if;
end $$;

-- 3) 기존 데이터 상태 정리 (1회성: 프로필 현행화를 한 번도 하지 않은 행만)
update public.t_member
   set m_status = case
     when coalesce(m_lesson_yn, 0) <> 1 then '휴식'
     when m_visit_date is null
       or m_visit_date < ((now() at time zone 'Asia/Seoul') - interval '18 months') then '미확인'
     else '활성' end
 where m_profile_updated_at is null
   and m_status = '활성'
   and (coalesce(m_lesson_yn, 0) <> 1
        or m_visit_date is null
        or m_visit_date < ((now() at time zone 'Asia/Seoul') - interval '18 months'));

update public.t_member
   set m_verify_status = case when coalesce(m_verified, false) then 'approved' else 'none' end
 where m_verify_status = 'none' and coalesce(m_verified, false);

-- 4) 기존 레슨 신청: bd_etc 값을 파이프라인 단계로 옮겨 호환 유지
update public.t_bbs_type_formail
   set bd_stage = case btrim(coalesce(bd_etc, ''))
     when '상담중' then '상담완료'
     when '연결완료' then '완료'
     when '보류' then '상담완료'
     else '신규문의' end
 where bd_stage = '신규문의' and coalesce(btrim(bd_etc), '') <> '';

-- 5) 매칭 설정(예치금·수수료·입금 계좌)
create table if not exists public.ln_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.ln_settings (key, value) values (
  'match',
  jsonb_build_object(
    'deposit_amount', 20000,
    'fee_rate', 50,
    'bank_name', '카카오뱅크',
    'bank_account', '3333170649855',
    'bank_holder', '송지애',
    'deposit_policy', '매칭 예치금은 수업이 시작되지 않으면 100% 환불 또는 다음 레슨으로 이월됩니다. 선생님의 무단 잠적·직거래가 확인되면 몰수될 수 있습니다.'
  )
) on conflict (key) do nothing;

alter table public.ln_settings enable row level security;
revoke all on public.ln_settings from anon, authenticated;
grant select, insert, update, delete on public.ln_settings to authenticated;

drop policy if exists ln_admin_settings on public.ln_settings;
create policy ln_admin_settings on public.ln_settings for all to authenticated
  using (public.is_lessonnara_admin()) with check (public.is_lessonnara_admin());

select 'S1 ok' as step,
  (select count(*) from public.t_member where m_status = '활성') as active_teachers,
  (select count(*) from public.t_member where m_status = '미확인') as unknown_teachers,
  (select count(*) from public.t_bbs_type_formail where bd_stage = '신규문의') as new_stage_lessons;

commit;

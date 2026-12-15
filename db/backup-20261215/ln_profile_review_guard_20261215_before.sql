-- 레슨나라 — 변경 전 실제 DB 함수 정의 (2026-12-15 오전 버전, pg_get_functiondef)
CREATE OR REPLACE FUNCTION public.ln_profile_review_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin boolean := false;
begin
  if tg_op = 'INSERT' then
    if coalesce(new.m_lesson_yn, 0) = 1 then
      new.m_profile_updated_at := coalesce(new.m_profile_updated_at, now());
      if new.m_profile_reviewed_at is null then
        new.m_profile_reviewed_at := new.m_profile_updated_at;
      end if;
    end if;
    return new;
  end if;

  if coalesce(new.m_verified, false) and not coalesce(old.m_verified, false) then
    new.m_profile_reviewed_at := greatest(now(), coalesce(new.m_profile_updated_at, now()));
    return new;
  end if;

  if coalesce(old.m_lesson_yn, 0) <> 1 and coalesce(new.m_lesson_yn, 0) = 1 then
    begin
      v_admin := public.is_lessonnara_admin();
    exception when others then
      v_admin := false;
    end;
    if v_admin then
      new.m_profile_reviewed_at := greatest(now(), coalesce(new.m_profile_updated_at, now()));
    end if;
  end if;

  return new;
end;
$function$


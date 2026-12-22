-- 20261221000200_qa_student_ratelimit_exemption.sql
-- Purpose:
--   1. Keep strict anti-spam caps for all normal campus users:
--        - max 3 reports per 60 minutes (found_items + lost_reports combined)
--        - max 5 open AWAITING_DEPOSIT found items
--        - max 2 feedback submissions per 24 hours (now enforced server-side too!)
--   2. Exempt ONLY QA test student LOWER(TRIM(email)) = 'nikhil.shanmukhi@gmail.com'
--      (single "i" — NOT SYSTEM_OWNER 'nikhil.shanmukhii@gmail.com', double "i")
--      from these three rate-limit / daily-cap checks for repeated testing.
--   3. Preserves existing ADMIN / SYSTEM_OWNER role behavior and ACTIVE-account checks.

create or replace function public.biet_guard_report_antispam()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.users;
  v_recent_count integer := 0;
  v_open_awaiting integer := 0;
begin
  -- Allow trusted server-side service_role scripts without auth.uid()
  if v_uid is null then
    return new;
  end if;

  select * into v_user
    from public.users
   where auth_user_id = v_uid
   limit 1;

  if not found or v_user.status <> 'ACTIVE' then
    raise exception 'Account is suspended or inactive — cannot submit reports.';
  end if;

  if v_user.role_code in ('ADMIN', 'SYSTEM_OWNER') then
    return new;
  end if;

  -- QA test student exemption (single "i" ONLY)
  if lower(trim(coalesce(v_user.email, ''))) = 'nikhil.shanmukhi@gmail.com' then
    return new;
  end if;

  select
    (select count(*) from public.found_items f
      where f.finder_id = v_user.id and f.created_at >= now() - interval '60 minutes')
    +
    (select count(*) from public.lost_reports l
      where l.reporter_id = v_user.id and l.created_at >= now() - interval '60 minutes')
  into v_recent_count;

  if v_recent_count >= 3 then
    raise exception 'Rate limit reached: max 3 reports per hour — please wait before posting another report.';
  end if;

  if tg_table_name = 'found_items' then
    select count(*) into v_open_awaiting
      from public.found_items f
     where f.finder_id = v_user.id
       and f.custody_status = 'AWAITING_DEPOSIT'
       and f.report_status <> 'ARCHIVED';
    if v_open_awaiting >= 5 then
      raise exception 'Open drop-off limit reached: max 5 pending found reports — please drop off existing items first.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.biet_guard_report_antispam() from public, anon, authenticated;

create or replace function public.biet_guard_feedback_antispam()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.users;
  v_daily_count integer := 0;
begin
  -- Allow trusted server-side service_role scripts without auth.uid()
  if v_uid is null then
    return new;
  end if;

  select * into v_user
    from public.users
   where auth_user_id = v_uid
   limit 1;

  if not found or v_user.status <> 'ACTIVE' then
    raise exception 'Account is suspended or inactive — cannot submit feedback.';
  end if;

  if v_user.role_code in ('ADMIN', 'SYSTEM_OWNER') then
    return new;
  end if;

  -- QA test student exemption (single "i" ONLY)
  if lower(trim(coalesce(v_user.email, ''))) = 'nikhil.shanmukhi@gmail.com' then
    return new;
  end if;

  select count(*) into v_daily_count
    from public.feedbacks fb
   where fb.user_id = v_user.id
     and fb.created_at >= now() - interval '24 hours';

  if v_daily_count >= 2 then
    raise exception 'Daily feedback limit reached (max 2 per day) — please try again tomorrow.';
  end if;

  return new;
end;
$$;

revoke all on function public.biet_guard_feedback_antispam() from public, anon, authenticated;

drop trigger if exists trg_zz_biet_antispam_feedback on public.feedbacks;
create trigger trg_zz_biet_antispam_feedback
  before insert on public.feedbacks
  for each row execute function public.biet_guard_feedback_antispam();

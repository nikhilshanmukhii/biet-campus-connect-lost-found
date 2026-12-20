-- Forward migration: Fix login_at timestamps backfilled with DEFAULT now()
-- when migration 20261220000500 added login_at at 2026-12-20 14:33:07+00.
-- Restores real started_at values into login_at and ensures exit_at >= login_at.

-- 1) Restore login_at from started_at wherever login_at was set later by DEFAULT now()
update public.user_sessions
   set login_at = started_at
 where started_at is not null
   and (login_at is null or login_at > started_at + interval '1 second');

-- 2) Ensure exit_at is never earlier than login_at
update public.user_sessions
   set exit_at = greatest(login_at, coalesce(ended_at, exit_at, last_seen_at))
 where exit_at is not null
   and exit_at < login_at;

-- 3) Ensure biet_list_user_sessions always returns consistent UTC ordering & clamped exit_at
drop function if exists public.biet_list_user_sessions(integer);
create or replace function public.biet_list_user_sessions(p_limit int default 500)
returns table (
  id uuid,
  user_id uuid,
  user_name text,
  user_email text,
  user_role text,
  full_name text,
  email text,
  phone text,
  institutional_id text,
  role_code text,
  device_type text,
  login_at timestamptz,
  started_at timestamptz,
  last_seen_at timestamptz,
  exit_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  end_reason text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.biet_current_role() <> 'SYSTEM_OWNER' then
    raise exception 'Forbidden: System Owner access required.';
  end if;

  return query
    with norm as (
      select
        s.*,
        least(coalesce(s.started_at, s.login_at), coalesce(s.login_at, s.started_at)) as real_login_at,
        coalesce(s.exit_at, s.ended_at) as raw_exit_at
      from public.user_sessions s
    )
    select
      s.id,
      s.user_id,
      coalesce(nullif(s.user_name, ''), u.full_name, 'Campus Member') as user_name,
      coalesce(nullif(s.user_email, ''), u.email, '') as user_email,
      coalesce(nullif(s.user_role, ''), u.role_code, 'STUDENT') as user_role,
      coalesce(u.full_name, nullif(s.user_name, ''), 'Campus Member') as full_name,
      coalesce(u.email, nullif(s.user_email, ''), '') as email,
      coalesce(u.phone, '') as phone,
      coalesce(u.institutional_id, '') as institutional_id,
      coalesce(u.role_code, nullif(s.user_role, ''), 'STUDENT') as role_code,
      coalesce(s.device_type, 'Desktop') as device_type,
      s.real_login_at as login_at,
      coalesce(s.started_at, s.real_login_at) as started_at,
      case when s.last_seen_at < s.real_login_at then s.real_login_at else s.last_seen_at end as last_seen_at,
      case when s.raw_exit_at is null then null else greatest(s.real_login_at, s.raw_exit_at) end as exit_at,
      case when s.raw_exit_at is null then null else greatest(s.real_login_at, s.raw_exit_at) end as ended_at,
      s.duration_seconds,
      coalesce(s.end_reason, case when s.raw_exit_at is null then 'ACTIVE' else 'EXIT_OR_HIDDEN' end) as end_reason
    from norm s
    left join public.users u on u.auth_user_id = s.user_id
    where upper(coalesce(s.user_role, u.role_code, '')) <> 'SYSTEM_OWNER'
      and upper(coalesce(u.role_code, s.user_role, '')) <> 'SYSTEM_OWNER'
      and lower(coalesce(s.user_email, u.email, '')) <> 'nikhil.shanmukhii@gmail.com'
      and lower(coalesce(u.email, s.user_email, '')) <> 'nikhil.shanmukhii@gmail.com'
    order by s.real_login_at desc
    limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end;
$$;

revoke all on function public.biet_list_user_sessions(int) from public, anon;
grant execute on function public.biet_list_user_sessions(int) to authenticated;

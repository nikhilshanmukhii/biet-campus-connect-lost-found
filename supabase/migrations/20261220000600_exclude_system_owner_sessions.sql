-- Forward migration: Exclude SYSTEM_OWNER (nikhil.shanmukhii@gmail.com) from
-- public.user_sessions Activity Tracker rows, inserts, and listing RPC.
-- Preserves all student/staff/admin session rows untouched.

-- 1) Delete any existing SYSTEM_OWNER rows from public.user_sessions
delete from public.user_sessions s
where upper(coalesce(s.user_role, '')) = 'SYSTEM_OWNER'
   or lower(coalesce(s.user_email, '')) = 'nikhil.shanmukhii@gmail.com'
   or exists (
     select 1
       from public.users u
      where u.auth_user_id = s.user_id
        and (
          upper(coalesce(u.role_code, '')) = 'SYSTEM_OWNER'
          or lower(coalesce(u.email, '')) = 'nikhil.shanmukhii@gmail.com'
        )
   );

-- 2) Guard BEFORE INSERT trigger so even stale/cached clients never log SYSTEM_OWNER
create or replace function public.biet_populate_user_session_meta()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_email text;
  v_role text;
begin
  select u.full_name, u.email, u.role_code
    into v_name, v_email, v_role
    from public.users u
   where u.auth_user_id = new.user_id
   limit 1;

  if upper(coalesce(v_role, new.user_role, '')) = 'SYSTEM_OWNER'
     or lower(coalesce(v_email, new.user_email, '')) = 'nikhil.shanmukhii@gmail.com' then
    return null;
  end if;

  new.user_name := coalesce(nullif(v_name, ''), 'Campus Member');
  new.user_email := coalesce(v_email, '');
  new.user_role := coalesce(nullif(v_role, ''), 'STUDENT');
  new.login_at := coalesce(new.login_at, new.started_at, now());
  new.started_at := coalesce(new.started_at, new.login_at, now());
  new.last_seen_at := coalesce(new.last_seen_at, now());
  new.duration_seconds := greatest(0, coalesce(new.duration_seconds, 0));
  new.end_reason := coalesce(new.end_reason, 'ACTIVE');
  return new;
end;
$$;

-- 3) Filter SYSTEM_OWNER out of biet_list_user_sessions RPC as well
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
      coalesce(s.login_at, s.started_at) as login_at,
      coalesce(s.started_at, s.login_at) as started_at,
      s.last_seen_at,
      coalesce(s.exit_at, s.ended_at) as exit_at,
      coalesce(s.ended_at, s.exit_at) as ended_at,
      s.duration_seconds,
      coalesce(s.end_reason, case when coalesce(s.exit_at, s.ended_at) is null then 'ACTIVE' else 'EXIT_OR_HIDDEN' end) as end_reason
    from public.user_sessions s
    left join public.users u on u.auth_user_id = s.user_id
    where upper(coalesce(s.user_role, u.role_code, '')) <> 'SYSTEM_OWNER'
      and upper(coalesce(u.role_code, s.user_role, '')) <> 'SYSTEM_OWNER'
      and lower(coalesce(s.user_email, u.email, '')) <> 'nikhil.shanmukhii@gmail.com'
      and lower(coalesce(u.email, s.user_email, '')) <> 'nikhil.shanmukhii@gmail.com'
    order by coalesce(s.login_at, s.started_at) desc
    limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end;
$$;

revoke all on function public.biet_list_user_sessions(int) from public, anon;
grant execute on function public.biet_list_user_sessions(int) to authenticated;

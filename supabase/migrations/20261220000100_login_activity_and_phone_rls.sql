-- Forward migration: Evolve user_sessions with device_type for Login Activity,
-- add phone_updated_at on public.users, lock pilot_config capacity to 5000,
-- and harden SECURITY DEFINER search_path to (public, pg_temp).
-- Non-destructive: preserves existing public.user_sessions rows, RLS policies, and auth.users FK.

-- 1) Track phone_updated_at privately on public.users
alter table public.users
  add column if not exists phone_updated_at timestamptz;

create or replace function public.biet_update_my_phone(p_phone text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_raw text := regexp_replace(coalesce(p_phone, ''), '[\s\-\(\)]', '', 'g');
  v_clean text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  if v_raw ~ '^\+91[0-9]{10}$' then
    v_clean := substring(v_raw from 4);
  elsif v_raw ~ '^91[0-9]{10}$' then
    v_clean := substring(v_raw from 3);
  else
    v_clean := v_raw;
  end if;

  if v_clean !~ '^[0-9]{10}$' then
    raise exception 'Please enter a valid 10-digit mobile number.';
  end if;

  update public.users
     set phone = v_clean,
         phone_updated_at = now()
   where auth_user_id = v_uid
     and status = 'ACTIVE';

  if not found then
    raise exception 'Active profile not found.';
  end if;

  return v_clean;
end;
$$;

revoke all on function public.biet_update_my_phone(text) from public, anon;
grant execute on function public.biet_update_my_phone(text) to authenticated;

-- 2) Add device_type to public.user_sessions (no raw IP or GPS columns)
alter table public.user_sessions
  add column if not exists device_type text not null default 'Desktop';

alter table public.user_sessions enable row level security;
revoke all on public.user_sessions from public, anon, authenticated;
grant select, insert, update on public.user_sessions to authenticated;

drop policy if exists "user_sessions_insert_self" on public.user_sessions;
create policy "user_sessions_insert_self"
  on public.user_sessions
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "user_sessions_update_self" on public.user_sessions;
create policy "user_sessions_update_self"
  on public.user_sessions
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_sessions_select_admin_only" on public.user_sessions;
create policy "user_sessions_select_admin_only"
  on public.user_sessions
  for select
  to authenticated
  using (public.biet_current_role() in ('ADMIN', 'SYSTEM_OWNER'));

-- 3) Harden heartbeat/end RPCs with search_path = public, pg_temp
create or replace function public.biet_heartbeat_user_session(
  p_session_id uuid,
  p_duration_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  update public.user_sessions
     set last_seen_at = now(),
         duration_seconds = greatest(0, coalesce(p_duration_seconds, 0)),
         end_reason = 'ACTIVE'
   where id = p_session_id
     and user_id = v_uid
     and ended_at is null;

  return found;
end;
$$;

revoke all on function public.biet_heartbeat_user_session(uuid, integer) from public, anon;
grant execute on function public.biet_heartbeat_user_session(uuid, integer) to authenticated;

create or replace function public.biet_end_user_session(
  p_session_id uuid,
  p_duration_seconds integer,
  p_end_reason text default 'EXIT_OR_HIDDEN'
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := case
    when p_end_reason in ('SIGN_OUT', 'EXIT_OR_HIDDEN', 'ACTIVE') then p_end_reason
    else 'EXIT_OR_HIDDEN'
  end;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  update public.user_sessions
     set last_seen_at = now(),
         ended_at = now(),
         duration_seconds = greatest(0, coalesce(p_duration_seconds, 0)),
         end_reason = v_reason
   where id = p_session_id
     and user_id = v_uid;

  return found;
end;
$$;

revoke all on function public.biet_end_user_session(uuid, integer, text) from public, anon;
grant execute on function public.biet_end_user_session(uuid, integer, text) to authenticated;

-- 4) Update Admin/Owner-only biet_list_user_sessions to return device_type
drop function if exists public.biet_list_user_sessions(integer);
create or replace function public.biet_list_user_sessions(p_limit int default 100)
returns table (
  id uuid,
  user_id uuid,
  full_name text,
  email text,
  phone text,
  institutional_id text,
  role_code text,
  device_type text,
  started_at timestamptz,
  last_seen_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  end_reason text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.biet_current_role() not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner access required.';
  end if;

  return query
    select
      s.id,
      s.user_id,
      coalesce(u.full_name, 'Campus Member') as full_name,
      coalesce(u.email, '') as email,
      coalesce(u.phone, '') as phone,
      coalesce(u.institutional_id, '') as institutional_id,
      coalesce(u.role_code, '') as role_code,
      coalesce(s.device_type, 'Desktop') as device_type,
      s.started_at,
      s.last_seen_at,
      s.ended_at,
      s.duration_seconds,
      coalesce(s.end_reason, case when s.ended_at is null then 'ACTIVE' else 'EXIT_OR_HIDDEN' end) as end_reason
    from public.user_sessions s
    left join public.users u on u.auth_user_id = s.user_id
    order by s.started_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200);
end;
$$;

revoke all on function public.biet_list_user_sessions(int) from public, anon;
grant execute on function public.biet_list_user_sessions(int) to authenticated;

-- 5) Lock default campus capacity at 5,000
update public.pilot_config
   set max_campus_accounts = 5000
 where id = 1;

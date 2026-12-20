-- Forward migration: Activity Tracker columns on public.user_sessions,
-- strict SYSTEM_OWNER-only SELECT RLS, 0 anon grants, server-side user metadata trigger,
-- and updated session lifecycle RPCs.
-- Non-destructive: preserves all existing rows and earlier columns (started_at, ended_at, device_type, end_reason).

-- 1) Ensure requested Activity Tracker columns exist on public.user_sessions
alter table public.user_sessions
  add column if not exists user_name text,
  add column if not exists user_email text,
  add column if not exists user_role text,
  add column if not exists login_at timestamptz not null default now(),
  add column if not exists exit_at timestamptz;

-- Backfill existing rows safely
update public.user_sessions s
   set login_at = coalesce(s.login_at, s.started_at, now()),
       exit_at = coalesce(s.exit_at, s.ended_at),
       user_name = coalesce(nullif(s.user_name, ''), u.full_name, 'Campus Member'),
       user_email = coalesce(nullif(s.user_email, ''), u.email, ''),
       user_role = coalesce(nullif(s.user_role, ''), u.role_code, 'STUDENT')
  from public.users u
 where u.auth_user_id = s.user_id
   and (s.user_name is null or s.user_email is null or s.user_role is null or s.exit_at is distinct from s.ended_at);

update public.user_sessions
   set login_at = coalesce(started_at, now())
 where login_at is null;

create index if not exists idx_user_sessions_login_at
  on public.user_sessions (login_at desc);

-- 2) Trigger to populate authoritative user metadata from public.users on INSERT
--    (prevents client tampering with user_name / user_email / user_role)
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

drop trigger if exists trg_biet_populate_user_session_meta on public.user_sessions;
create trigger trg_biet_populate_user_session_meta
  before insert on public.user_sessions
  for each row
  execute function public.biet_populate_user_session_meta();

-- 3) RLS & Grants: 0 anon grants; authenticated INSERT/UPDATE self only; SYSTEM_OWNER SELECT all
alter table public.user_sessions enable row level security;

revoke all on table public.user_sessions from public, anon, authenticated;
grant select, insert, update on table public.user_sessions to authenticated;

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
drop policy if exists "user_sessions_select_owner_only" on public.user_sessions;
create policy "user_sessions_select_owner_only"
  on public.user_sessions
  for select
  to authenticated
  using (public.biet_current_role() = 'SYSTEM_OWNER');

-- 4) Heartbeat RPC (self-scoped, updates last_seen_at & duration_seconds)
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
     and exit_at is null
     and ended_at is null;

  return found;
end;
$$;

revoke all on function public.biet_heartbeat_user_session(uuid, integer) from public, anon;
grant execute on function public.biet_heartbeat_user_session(uuid, integer) to authenticated;

-- 5) End session RPC (self-scoped, stamps exit_at, ended_at, final duration_seconds)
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
         exit_at = now(),
         duration_seconds = greatest(0, coalesce(p_duration_seconds, 0)),
         end_reason = v_reason
   where id = p_session_id
     and user_id = v_uid;

  return found;
end;
$$;

revoke all on function public.biet_end_user_session(uuid, integer, text) from public, anon;
grant execute on function public.biet_end_user_session(uuid, integer, text) to authenticated;

-- 6) SYSTEM_OWNER-only listing RPC for Activity Tracker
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
    order by coalesce(s.login_at, s.started_at) desc
    limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end;
$$;

revoke all on function public.biet_list_user_sessions(int) from public, anon;
grant execute on function public.biet_list_user_sessions(int) to authenticated;

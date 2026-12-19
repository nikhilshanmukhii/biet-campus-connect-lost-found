-- Forward migration: Private phone number update RPC + Admin/Owner-only user session tracking
-- Preserves all earlier migrations untouched.

-- 1) Ensure public.users.phone column exists (idempotent)
alter table public.users
  add column if not exists phone text;

-- 2) Safe self-service RPC so authenticated users can update ONLY their own phone number
--    without granting direct UPDATE access to role_code, status, email, or other users.
create or replace function public.biet_update_my_phone(p_phone text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_raw text := regexp_replace(coalesce(p_phone, ''), '[\s\-\(\)]', '', 'g');
  v_clean text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  -- Strip optional +91 or leading 91 prefix when 12 digits are supplied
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
     set phone = v_clean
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

-- 3) User session tracking table (open / last seen / exit / duration)
--    RLS: authenticated users can INSERT/UPDATE ONLY their own rows;
--         ONLY ADMIN and SYSTEM_OWNER can SELECT any rows.
create table if not exists public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  end_reason text check (end_reason is null or end_reason in ('SIGN_OUT', 'EXIT_OR_HIDDEN', 'ACTIVE'))
);

create index if not exists idx_user_sessions_user_started
  on public.user_sessions (user_id, started_at desc);

create index if not exists idx_user_sessions_started_at
  on public.user_sessions (started_at desc);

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

-- 4) Admin/Owner-only RPC joining sessions with user name, email, and private phone number
create or replace function public.biet_list_user_sessions(p_limit int default 100)
returns table (
  id uuid,
  user_id uuid,
  full_name text,
  email text,
  phone text,
  institutional_id text,
  role_code text,
  started_at timestamptz,
  last_seen_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  end_reason text
)
language plpgsql
security definer
set search_path = public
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

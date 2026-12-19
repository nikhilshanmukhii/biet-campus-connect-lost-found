-- Forward migration: Self-scoped SECURITY DEFINER RPCs for user_sessions heartbeat & exit
-- Keeps SELECT on public.user_sessions strictly restricted to ADMIN and SYSTEM_OWNER
-- (PostgreSQL UPDATE ... WHERE requires a SELECT policy; RPCs enforce auth.uid() = user_id directly).

create or replace function public.biet_heartbeat_user_session(
  p_session_id uuid,
  p_duration_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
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
set search_path = public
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

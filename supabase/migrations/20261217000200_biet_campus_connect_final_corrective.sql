-- ============================================================================
-- BIET Campus Connect — Lost & Found Portal
-- Final Corrective Migration v1.2 (Batches R, S, T, U, V, X — Idempotent & Rerunnable)
-- ============================================================================
-- RERUN & RECOVERY STRATEGY:
--   - Non-destructive: NEVER drops application tables or deletes user data.
--   - Idempotent: CREATE TABLE/INDEX IF NOT EXISTS, CREATE OR REPLACE
--     FUNCTION/VIEW, DROP TRIGGER IF EXISTS, DROP POLICY IF EXISTS on all tables
--     and storage.objects.
--   - Versioned: public.schema_migrations tracks applied migration versions.
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.schema_migrations (
  version text primary key,
  description text not null,
  applied_at timestamptz not null default now()
);

-- ============================================================================
-- 1. Core Tables & Invitation / Rate-Limit Tables (Batches R, S)
-- ============================================================================
create table if not exists public.users (
  id text primary key,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  institutional_id text unique not null,
  full_name text not null,
  email text unique not null,
  phone text,
  department text,
  role_code text not null check (role_code in ('STUDENT','TEACHING_STAFF','NON_TEACHING_STAFF','ADMIN','SYSTEM_OWNER')),
  status text not null default 'ACTIVE' check (status in ('INVITED','ACTIVE','SUSPENDED')),
  invited_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.users add column if not exists invited_at timestamptz;
alter table public.users add column if not exists activated_at timestamptz;

create unique index if not exists idx_users_single_active_admin
  on public.users (role_code)
  where role_code = 'ADMIN' and status = 'ACTIVE';

-- Batch R: Explicit invitation lifecycle table
create table if not exists public.user_invitations (
  id text primary key default ('inv-' || gen_random_uuid()::text),
  user_id text not null references public.users(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  invited_email text not null,
  target_role_code text not null check (target_role_code in ('STUDENT','TEACHING_STAFF','NON_TEACHING_STAFF','ADMIN')),
  status text not null default 'PENDING' check (status in ('PENDING','ACCEPTED','EXPIRED','REVOKED','FAILED')),
  invited_by_id text references public.users(id),
  expires_at timestamptz not null default (now() + interval '48 hours'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists idx_user_invitations_one_pending_per_user
  on public.user_invitations (user_id)
  where status = 'PENDING';

-- Batch S: Server-side login rate-limiting state (service-role only)
create table if not exists public.login_rate_limits (
  rate_key text primary key,
  attempt_count int not null default 0,
  window_start timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pilot_config (
  id int primary key default 1 check (id = 1),
  max_campus_accounts int not null default 26 check (max_campus_accounts >= 1),
  max_active_admins int not null default 1 check (max_active_admins = 1),
  invite_only_onboarding boolean not null default true,
  allowed_email_domain text not null default 'bietdvg.edu',
  updated_at timestamptz not null default now()
);
insert into public.pilot_config (id, max_campus_accounts, max_active_admins, invite_only_onboarding, allowed_email_domain)
values (1, 26, 1, true, 'bietdvg.edu')
on conflict (id) do nothing;

create table if not exists public.categories (
  id text primary key,
  name text not null unique,
  icon text default 'box',
  is_active boolean not null default true
);

create table if not exists public.campus_locations (
  id text primary key,
  name text not null unique,
  zone text,
  is_active boolean not null default true
);

create table if not exists public.storage_locations (
  id text primary key,
  name text not null unique,
  shelf_code text unique,
  is_active boolean not null default true
);

create table if not exists public.found_items (
  id text primary key,
  found_report_ref text unique not null,
  physical_item_id text unique,
  registration_source text not null default 'ONLINE_REPORT' check (registration_source in ('ONLINE_REPORT','ADMIN_MANUAL_INTAKE')),
  item_name text not null,
  category_id text references public.categories(id),
  found_location_id text references public.campus_locations(id),
  finder_id text not null references public.users(id),
  finder_auth_uid uuid not null references auth.users(id),
  depositor_name text,
  depositor_contact text,
  public_description text not null,
  private_clues jsonb not null default '[]'::jsonb,
  internal_notes text,
  photo_url text,
  custody_status text not null default 'AWAITING_DEPOSIT' check (custody_status in ('AWAITING_DEPOSIT','RECEIVED_BY_ADMIN','READY_FOR_COLLECTION','RETURNED','DISPOSED','ARCHIVED')),
  report_status text not null default 'OPEN' check (report_status in ('OPEN','FLAGGED','ARCHIVED','RESOLVED')),
  storage_location_id text references public.storage_locations(id),
  custody_history jsonb not null default '[]'::jsonb,
  received_at timestamptz,
  found_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.found_items add column if not exists depositor_name text;
alter table public.found_items add column if not exists received_at timestamptz;

create table if not exists public.lost_reports (
  id text primary key,
  report_ref text unique not null,
  item_name text not null,
  category_id text references public.categories(id),
  last_seen_location_id text references public.campus_locations(id),
  reporter_id text not null references public.users(id),
  reporter_auth_uid uuid not null references auth.users(id),
  description text not null,
  photo_url text,
  linked_found_ref text,
  report_status text not null default 'OPEN' check (report_status in ('OPEN','FLAGGED','MATCHED','RESOLVED','ARCHIVED')),
  lost_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.claims (
  id text primary key,
  claim_ref text unique not null,
  found_item_id text not null references public.found_items(id) on delete cascade,
  claimant_id text not null references public.users(id),
  claimant_auth_uid uuid not null references auth.users(id),
  ownership_proof text not null,
  evidence_object_path text,
  claim_status text not null default 'CLAIM_SUBMITTED' check (claim_status in ('CLAIM_SUBMITTED','UNDER_REVIEW','INFO_REQUESTED','VERIFICATION_PENDING','RETURNED','REJECTED','WITHDRAWN')),
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_claims_one_active_per_user_item
  on public.claims (found_item_id, claimant_auth_uid)
  where claim_status in ('CLAIM_SUBMITTED','UNDER_REVIEW','INFO_REQUESTED','VERIFICATION_PENDING');

create unique index if not exists idx_claims_one_approved_or_returned_per_item
  on public.claims (found_item_id)
  where claim_status in ('VERIFICATION_PENDING','RETURNED');

create table if not exists public.handover_receipts (
  id text primary key default ('rcpt-' || gen_random_uuid()::text),
  receipt_number text unique not null,
  claim_id text unique not null references public.claims(id),
  found_item_id text not null references public.found_items(id),
  claimant_id text not null references public.users(id),
  claimant_auth_uid uuid not null references auth.users(id),
  verified_by_admin_id text not null references public.users(id),
  verified_by_admin_auth_uid uuid not null references auth.users(id),
  id_card_checked text not null,
  handover_notes text,
  handed_over_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key default ('ntf-' || gen_random_uuid()::text),
  recipient_user_id text not null references public.users(id) on delete cascade,
  recipient_auth_uid uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  link_route text,
  delivery_channel text not null default 'IN_APP',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_read_state (
  notification_id text not null references public.notifications(id) on delete cascade,
  user_auth_uid uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_auth_uid)
);

create table if not exists public.feedbacks (
  id text primary key,
  user_id text not null references public.users(id),
  user_auth_uid uuid not null references auth.users(id),
  category text not null default 'GENERAL',
  rating int check (rating is null or (rating >= 1 and rating <= 5)),
  message text not null check (char_length(message) >= 15),
  status text not null default 'NEW' check (status in ('NEW','REVIEWED','MISUSE_BLOCKED')),
  created_at timestamptz not null default now()
);

create table if not exists public.report_flags (
  id text primary key,
  target_type text not null check (target_type in ('FOUND_ITEM','LOST_REPORT')),
  target_id text not null,
  reporter_id text not null references public.users(id),
  reporter_auth_uid uuid not null references auth.users(id),
  reason text not null,
  details text,
  status text not null default 'PENDING' check (status in ('PENDING','DISMISSED','FLAGGED_KEEP','ARCHIVED')),
  resolved_by_id text references public.users(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.report_flags add column if not exists resolved_by_id text references public.users(id);
alter table public.report_flags add column if not exists resolved_at timestamptz;

create table if not exists public.admin_logs (
  id text primary key default ('log-' || gen_random_uuid()::text),
  actor_id text references public.users(id),
  actor_auth_uid uuid references auth.users(id),
  actor_name text not null,
  action_type text not null,
  target_ref text,
  detail text,
  ts timestamptz not null default now()
);

create table if not exists public.reminder_dispatches (
  id text primary key default ('rem-' || gen_random_uuid()::text),
  found_item_id text not null references public.found_items(id) on delete cascade,
  rule_days int not null,
  dispatched_by text references public.users(id),
  dispatched_at timestamptz not null default now()
);

create table if not exists public.backup_snapshots (
  id text primary key,
  created_by text not null references public.users(id),
  row_count int not null default 0,
  sha256_hex text not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.rewards_catalog (
  id text primary key,
  title text not null,
  points_required int not null check (points_required > 0),
  is_active boolean not null default true
);

create table if not exists public.reward_redemptions (
  id text primary key,
  user_id text not null references public.users(id),
  user_auth_uid uuid not null references auth.users(id),
  reward_id text not null references public.rewards_catalog(id),
  voucher_code text unique not null,
  status text not null default 'ISSUED' check (status in ('ISSUED','REDEEMED','CANCELLED')),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 2. Canonical Identity Helpers & Invitation Activation (Batches L, R, S)
-- ============================================================================
create or replace function public.biet_current_role()
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select role_code from public.users where auth_user_id = auth.uid() and status = 'ACTIVE' limit 1;
$$;

create or replace function public.biet_current_user_id()
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select id from public.users where auth_user_id = auth.uid() and status = 'ACTIVE' limit 1;
$$;

create or replace function public.biet_require_active_profile()
returns public.users language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user public.users;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select * into v_user from public.users where auth_user_id = auth.uid() and status = 'ACTIVE' limit 1;
  if not found then
    raise exception 'No active BIET institutional profile linked to authenticated session';
  end if;
  return v_user;
end;
$$;

-- Batch R: Atomic server-side invitation activation (callable ONLY by service_role / Edge Function)
create or replace function public.biet_activate_invited_profile(
  p_auth_uid uuid,
  p_verified_email text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user public.users;
  v_inv public.user_invitations;
  v_email_norm text := lower(trim(coalesce(p_verified_email, '')));
begin
  if p_auth_uid is null or v_email_norm = '' then
    raise exception 'Verified auth_user_id and email are required';
  end if;

  select * into v_user from public.users where auth_user_id = p_auth_uid for update;
  if not found then
    raise exception 'No institutional profile matches this authenticated user';
  end if;
  if lower(trim(v_user.email)) <> v_email_norm then
    raise exception 'Authenticated email does not match invited institutional profile';
  end if;

  -- Idempotent return if already activated
  if v_user.status = 'ACTIVE' then
    return jsonb_build_object('ok', true, 'already_active', true, 'user_id', v_user.id, 'role_code', v_user.role_code);
  end if;
  if v_user.status <> 'INVITED' then
    raise exception 'Account cannot be activated from status %', v_user.status;
  end if;

  select * into v_inv
  from public.user_invitations
  where user_id = v_user.id and auth_user_id = p_auth_uid
  order by created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'No invitation record found for this account';
  end if;
  if v_inv.status = 'REVOKED' then
    raise exception 'Invitation has been revoked by BIET Administration';
  end if;
  if v_inv.status = 'ACCEPTED' then
    raise exception 'Invitation has already been used';
  end if;
  if v_inv.status <> 'PENDING' then
    raise exception 'Invitation is not pending (current status: %)', v_inv.status;
  end if;
  if v_inv.expires_at < now() then
    update public.user_invitations set status = 'EXPIRED', updated_at = now() where id = v_inv.id;
    raise exception 'Invitation link has expired; request a new invitation from BIET Admin Desk';
  end if;
  if lower(trim(v_inv.invited_email)) <> v_email_norm then
    raise exception 'Invitation email mismatch';
  end if;

  update public.user_invitations
  set status = 'ACCEPTED', accepted_at = now(), updated_at = now()
  where id = v_inv.id;

  update public.users
  set status = 'ACTIVE', activated_at = now(), updated_at = now()
  where id = v_user.id;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_user.id, p_auth_uid, v_user.full_name, 'USER_INVITATION_ACCEPTED', v_user.institutional_id, 'Completed invitation acceptance & profile activation.');

  return jsonb_build_object('ok', true, 'already_active', false, 'user_id', v_user.id, 'role_code', v_user.role_code, 'status', 'ACTIVE');
end;
$$;

-- Batch S: Sliding-window rate limit check (callable ONLY by service_role / Edge Function)
create or replace function public.biet_check_login_rate_limit(
  p_rate_key text,
  p_max_attempts int default 10,
  p_window_sec int default 300
) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.login_rate_limits;
begin
  select * into v_row from public.login_rate_limits where rate_key = p_rate_key for update;
  if not found then
    insert into public.login_rate_limits (rate_key, attempt_count, window_start, updated_at)
    values (p_rate_key, 1, now(), now());
    return true;
  end if;

  if v_row.window_start + make_interval(secs => p_window_sec) < now() then
    update public.login_rate_limits
    set attempt_count = 1, window_start = now(), updated_at = now()
    where rate_key = p_rate_key;
    return true;
  end if;

  if v_row.attempt_count >= p_max_attempts then
    return false;
  end if;

  update public.login_rate_limits
  set attempt_count = v_row.attempt_count + 1, updated_at = now()
  where rate_key = p_rate_key;
  return true;
end;
$$;

-- ============================================================================
-- 3. Identity-Binding & Immutability Triggers (Batch L)
-- ============================================================================
create or replace function public.biet_enforce_pilot_limits()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_max_campus int;
  v_campus_count int;
begin
  perform pg_advisory_xact_lock(74202601);
  if new.role_code <> 'SYSTEM_OWNER' then
    select max_campus_accounts into v_max_campus from public.pilot_config where id = 1;
    select count(*) into v_campus_count from public.users where role_code <> 'SYSTEM_OWNER';
    if tg_op = 'INSERT' and v_campus_count >= coalesce(v_max_campus, 26) then
      raise exception 'Pilot campus account capacity reached (% / %)', v_campus_count, coalesce(v_max_campus, 26);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_biet_enforce_pilot_limits on public.users;
create trigger trg_biet_enforce_pilot_limits
  before insert on public.users
  for each row execute function public.biet_enforce_pilot_limits();

create or replace function public.biet_bind_found_item_identity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.finder_auth_uid := auth.uid();
    new.finder_id := v_prof.id;
    if v_prof.role_code not in ('ADMIN','SYSTEM_OWNER') then
      new.custody_status := 'AWAITING_DEPOSIT';
      new.report_status := 'OPEN';
      new.registration_source := 'ONLINE_REPORT';
      new.physical_item_id := null;
      new.storage_location_id := null;
      new.internal_notes := null;
      new.private_clues := '[]'::jsonb;
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.finder_id is distinct from old.finder_id or new.finder_auth_uid is distinct from old.finder_auth_uid then
      raise exception 'Ownership identity of found_items cannot be reassigned';
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_biet_found_item_defaults on public.found_items;
drop trigger if exists trg_biet_bind_found_item_identity on public.found_items;
create trigger trg_biet_bind_found_item_identity
  before insert or update on public.found_items
  for each row execute function public.biet_bind_found_item_identity();

create or replace function public.biet_bind_lost_report_identity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.reporter_auth_uid := auth.uid();
    new.reporter_id := v_prof.id;
    new.report_status := 'OPEN';
    return new;
  elsif tg_op = 'UPDATE' then
    if new.reporter_id is distinct from old.reporter_id or new.reporter_auth_uid is distinct from old.reporter_auth_uid then
      raise exception 'Ownership identity of lost_reports cannot be reassigned';
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_biet_bind_lost_report_identity on public.lost_reports;
create trigger trg_biet_bind_lost_report_identity
  before insert or update on public.lost_reports
  for each row execute function public.biet_bind_lost_report_identity();

create or replace function public.biet_bind_claim_identity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.claimant_auth_uid := auth.uid();
    new.claimant_id := v_prof.id;
    new.claim_status := 'CLAIM_SUBMITTED';
    return new;
  elsif tg_op = 'UPDATE' then
    if new.claimant_id is distinct from old.claimant_id or new.claimant_auth_uid is distinct from old.claimant_auth_uid then
      raise exception 'Ownership identity of claims cannot be reassigned';
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_biet_claim_defaults on public.claims;
drop trigger if exists trg_biet_bind_claim_identity on public.claims;
create trigger trg_biet_bind_claim_identity
  before insert or update on public.claims
  for each row execute function public.biet_bind_claim_identity();

create or replace function public.biet_bind_feedback_identity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.user_auth_uid := auth.uid();
    new.user_id := v_prof.id;
    new.status := 'NEW';
    return new;
  elsif tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id or new.user_auth_uid is distinct from old.user_auth_uid then
      raise exception 'Ownership identity of feedbacks cannot be reassigned';
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_biet_bind_feedback_identity on public.feedbacks;
create trigger trg_biet_bind_feedback_identity
  before insert or update on public.feedbacks
  for each row execute function public.biet_bind_feedback_identity();

create or replace function public.biet_bind_flag_identity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.reporter_auth_uid := auth.uid();
    new.reporter_id := v_prof.id;
    new.status := 'PENDING';
    return new;
  elsif tg_op = 'UPDATE' then
    if new.reporter_id is distinct from old.reporter_id or new.reporter_auth_uid is distinct from old.reporter_auth_uid then
      raise exception 'Ownership identity of report_flags cannot be reassigned';
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_biet_bind_flag_identity on public.report_flags;
create trigger trg_biet_bind_flag_identity
  before insert or update on public.report_flags
  for each row execute function public.biet_bind_flag_identity();

create or replace function public.biet_bind_redemption_identity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.user_auth_uid := auth.uid();
    new.user_id := v_prof.id;
    new.status := 'ISSUED';
    return new;
  elsif tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id or new.user_auth_uid is distinct from old.user_auth_uid then
      raise exception 'Ownership identity of reward_redemptions cannot be reassigned';
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_biet_bind_redemption_identity on public.reward_redemptions;
create trigger trg_biet_bind_redemption_identity
  before insert or update on public.reward_redemptions
  for each row execute function public.biet_bind_redemption_identity();

-- ============================================================================
-- 4. Strict Explicit State-Transition Matrix RPCs (Batch U)
-- ============================================================================

-- U1: Owner edit of OPEN lost report
create or replace function public.biet_edit_lost_report(
  p_report_id text,
  p_item_name text,
  p_last_seen_location_id text,
  p_description text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_lr public.lost_reports;
begin
  select * into v_lr from public.lost_reports where id = p_report_id for update;
  if not found then raise exception 'Lost report not found'; end if;
  if v_lr.reporter_auth_uid <> auth.uid() then
    raise exception 'Forbidden: Only the original reporter can edit this lost report';
  end if;
  if v_lr.report_status <> 'OPEN' then
    raise exception 'Cannot edit lost report in status %', v_lr.report_status;
  end if;
  if char_length(trim(coalesce(p_item_name, ''))) < 3 or char_length(trim(coalesce(p_description, ''))) < 5 then
    raise exception 'Item name (min 3 chars) and description (min 5 chars) are required';
  end if;

  update public.lost_reports
  set item_name = trim(p_item_name),
      last_seen_location_id = p_last_seen_location_id,
      description = trim(p_description),
      updated_at = now()
  where id = p_report_id;

  return jsonb_build_object('ok', true, 'report_id', p_report_id);
end;
$$;

-- U2: Lost report status transition — EXPLICIT SOURCE->DEST MATRIX (no reopening RESOLVED/ARCHIVED)
create or replace function public.biet_transition_lost_report_status(
  p_report_id text,
  p_next_status text,
  p_note text default ''
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_lr public.lost_reports;
  v_is_admin boolean := v_prof.role_code in ('ADMIN','SYSTEM_OWNER');
  v_allowed boolean := false;
begin
  select * into v_lr from public.lost_reports where id = p_report_id for update;
  if not found then raise exception 'Lost report not found'; end if;

  -- Terminal states RESOLVED and ARCHIVED are strictly irreversible
  if v_lr.report_status in ('RESOLVED','ARCHIVED') then
    raise exception 'Terminal lost report status % cannot be reopened or transitioned', v_lr.report_status;
  end if;

  -- Explicit source -> destination transition matrix
  if v_lr.report_status = 'OPEN' and p_next_status in ('MATCHED','RESOLVED','ARCHIVED') then
    v_allowed := true;
  elsif v_lr.report_status = 'FLAGGED' and p_next_status in ('OPEN','ARCHIVED') then
    v_allowed := true;
  elsif v_lr.report_status = 'MATCHED' and p_next_status in ('RESOLVED','ARCHIVED') then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'Prohibited lost report transition: % -> %', v_lr.report_status, p_next_status;
  end if;

  if not v_is_admin then
    if v_lr.reporter_auth_uid <> auth.uid() then
      raise exception 'Forbidden: Only the reporter or Admin may change this lost report status';
    end if;
    if not (v_lr.report_status in ('OPEN','MATCHED') and p_next_status = 'RESOLVED') then
      raise exception 'Reporters may only mark their own OPEN/MATCHED report as RESOLVED';
    end if;
  end if;

  update public.lost_reports set report_status = p_next_status, updated_at = now() where id = p_report_id;

  if v_is_admin then
    insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
    values (v_prof.id, auth.uid(), v_prof.full_name, 'LOST_REPORT_' || p_next_status, v_lr.report_ref, coalesce(p_note, ''));
  end if;

  return jsonb_build_object('ok', true, 'report_id', p_report_id, 'from', v_lr.report_status, 'report_status', p_next_status);
end;
$$;

-- U3: Finder edit of pre-deposit found item (AWAITING_DEPOSIT only)
create or replace function public.biet_edit_found_item_predeposit(
  p_item_id text,
  p_item_name text,
  p_found_location_id text,
  p_public_description text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_it public.found_items;
begin
  select * into v_it from public.found_items where id = p_item_id for update;
  if not found then raise exception 'Found item not found'; end if;
  if v_it.finder_auth_uid <> auth.uid() then
    raise exception 'Forbidden: Only the original finder can edit this pre-deposit report';
  end if;
  if v_it.custody_status <> 'AWAITING_DEPOSIT' then
    raise exception 'Cannot edit found item once custody status is %', v_it.custody_status;
  end if;
  if char_length(trim(coalesce(p_item_name, ''))) < 3 or char_length(trim(coalesce(p_public_description, ''))) < 5 then
    raise exception 'Item name and description are required';
  end if;

  update public.found_items
  set item_name = trim(p_item_name),
      found_location_id = p_found_location_id,
      public_description = trim(p_public_description),
      updated_at = now()
  where id = p_item_id;

  return jsonb_build_object('ok', true, 'item_id', p_item_id);
end;
$$;

-- U4: Admin confirm physical deposit (AWAITING_DEPOSIT -> RECEIVED_BY_ADMIN ONLY)
create or replace function public.biet_admin_confirm_deposit(
  p_item_id text,
  p_physical_item_id text,
  p_storage_location_id text,
  p_depositor_name text default null,
  p_depositor_contact text default null,
  p_internal_notes text default null,
  p_clue_label text default null,
  p_clue_detail text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_it public.found_items;
  v_clues jsonb;
  v_hist jsonb;
begin
  if v_prof.role_code not in ('ADMIN','SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;
  select * into v_it from public.found_items where id = p_item_id for update;
  if not found then raise exception 'Found item not found'; end if;
  if v_it.custody_status <> 'AWAITING_DEPOSIT' then
    raise exception 'Prohibited custody transition: expected AWAITING_DEPOSIT, got %', v_it.custody_status;
  end if;
  if trim(coalesce(p_physical_item_id, '')) = '' then
    raise exception 'Physical inventory tag is required';
  end if;

  v_clues := coalesce(v_it.private_clues, '[]'::jsonb);
  if trim(coalesce(p_clue_label, '')) <> '' and trim(coalesce(p_clue_detail, '')) <> '' then
    v_clues := v_clues || jsonb_build_array(jsonb_build_object('label', trim(p_clue_label), 'detail', trim(p_clue_detail)));
  end if;

  v_hist := coalesce(v_it.custody_history, '[]'::jsonb) || jsonb_build_array(
    jsonb_build_object('ts', now(), 'actor', v_prof.full_name || ' (' || v_prof.institutional_id || ')', 'from', 'AWAITING_DEPOSIT', 'to', 'RECEIVED_BY_ADMIN', 'note', 'Physical deposit confirmed: ' || trim(p_physical_item_id))
  );

  update public.found_items
  set physical_item_id = trim(p_physical_item_id),
      storage_location_id = p_storage_location_id,
      custody_status = 'RECEIVED_BY_ADMIN',
      received_at = now(),
      depositor_name = nullif(trim(coalesce(p_depositor_name, '')), ''),
      depositor_contact = nullif(trim(coalesce(p_depositor_contact, '')), ''),
      internal_notes = nullif(trim(coalesce(p_internal_notes, '')), ''),
      private_clues = v_clues,
      custody_history = v_hist,
      updated_at = now()
  where id = p_item_id;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'CONFIRM_PHYSICAL_RECEIPT', trim(p_physical_item_id), 'Deposited ' || v_it.found_report_ref || ' into custody.');

  return jsonb_build_object('ok', true, 'item_id', p_item_id, 'physical_item_id', trim(p_physical_item_id), 'custody_status', 'RECEIVED_BY_ADMIN');
end;
$$;

-- U5: Admin move storage bin (only RECEIVED_BY_ADMIN or READY_FOR_COLLECTION)
create or replace function public.biet_admin_move_storage(
  p_item_id text,
  p_storage_location_id text,
  p_note text default ''
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_it public.found_items;
  v_hist jsonb;
begin
  if v_prof.role_code not in ('ADMIN','SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;
  select * into v_it from public.found_items where id = p_item_id for update;
  if not found then raise exception 'Found item not found'; end if;
  if v_it.custody_status not in ('RECEIVED_BY_ADMIN','READY_FOR_COLLECTION') then
    raise exception 'Cannot move storage bin for item in custody status %', v_it.custody_status;
  end if;

  v_hist := coalesce(v_it.custody_history, '[]'::jsonb) || jsonb_build_array(
    jsonb_build_object('ts', now(), 'actor', v_prof.full_name || ' (' || v_prof.institutional_id || ')', 'from', v_it.custody_status, 'to', v_it.custody_status, 'note', 'Moved storage location to ' || p_storage_location_id || ': ' || coalesce(p_note, ''))
  );

  update public.found_items set storage_location_id = p_storage_location_id, custody_history = v_hist, updated_at = now() where id = p_item_id;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'MOVE_STORAGE_BIN', coalesce(v_it.physical_item_id, v_it.found_report_ref), 'Moved to ' || p_storage_location_id);

  return jsonb_build_object('ok', true, 'item_id', p_item_id, 'storage_location_id', p_storage_location_id);
end;
$$;

-- U6: Admin add private verification clue (blocked in terminal RETURNED/DISPOSED/ARCHIVED states)
create or replace function public.biet_admin_add_private_clue(
  p_item_id text,
  p_label text,
  p_detail text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_it public.found_items;
begin
  if v_prof.role_code not in ('ADMIN','SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;
  if trim(coalesce(p_label, '')) = '' or trim(coalesce(p_detail, '')) = '' then
    raise exception 'Clue label and detail are required';
  end if;
  select * into v_it from public.found_items where id = p_item_id for update;
  if not found then raise exception 'Found item not found'; end if;
  if v_it.custody_status in ('RETURNED','DISPOSED','ARCHIVED') then
    raise exception 'Cannot modify private clues once item is in terminal status %', v_it.custody_status;
  end if;

  update public.found_items
  set private_clues = coalesce(private_clues, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('label', trim(p_label), 'detail', trim(p_detail))),
      updated_at = now()
  where id = p_item_id;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'ADD_PRIVATE_CLUE', coalesce(v_it.physical_item_id, v_it.found_report_ref), 'Added private clue "' || trim(p_label) || '"');

  return jsonb_build_object('ok', true, 'item_id', p_item_id);
end;
$$;

-- U7: Admin claim state transition — STRICT EXPLICIT MATRIX (cannot skip UNDER_REVIEW!)
create or replace function public.biet_admin_transition_claim(
  p_claim_id text,
  p_next_status text,
  p_note text default ''
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_claim public.claims;
  v_item public.found_items;
  v_conflict int;
  v_allowed boolean := false;
begin
  if v_prof.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;

  select * into v_claim from public.claims where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;

  if v_claim.claimant_auth_uid = auth.uid() then
    raise exception 'Forbidden: Administrators cannot adjudicate or approve their own ownership claim';
  end if;

  -- Terminal states are strictly irreversible
  if v_claim.claim_status in ('RETURNED','REJECTED','WITHDRAWN') then
    raise exception 'Claim is already closed in terminal status %', v_claim.claim_status;
  end if;

  -- Explicit source -> destination transition matrix (no skipping UNDER_REVIEW)
  if v_claim.claim_status = 'CLAIM_SUBMITTED' and p_next_status in ('UNDER_REVIEW','REJECTED') then
    v_allowed := true;
  elsif v_claim.claim_status = 'UNDER_REVIEW' and p_next_status in ('INFO_REQUESTED','VERIFICATION_PENDING','REJECTED') then
    v_allowed := true;
  elsif v_claim.claim_status = 'INFO_REQUESTED' and p_next_status in ('UNDER_REVIEW','REJECTED') then
    v_allowed := true;
  elsif v_claim.claim_status = 'VERIFICATION_PENDING' and p_next_status = 'REJECTED' then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'Prohibited claim transition: % -> % (claims must enter UNDER_REVIEW before VERIFICATION_PENDING; RETURNED requires handover RPC)', v_claim.claim_status, p_next_status;
  end if;

  select * into v_item from public.found_items where id = v_claim.found_item_id for update;
  if not found then raise exception 'Associated found item not found'; end if;

  if p_next_status = 'VERIFICATION_PENDING' then
    if v_item.custody_status <> 'RECEIVED_BY_ADMIN' then
      raise exception 'Item must be in RECEIVED_BY_ADMIN custody before approving claim (current: %)', v_item.custody_status;
    end if;
    select count(*) into v_conflict from public.claims
    where found_item_id = v_item.id and id <> p_claim_id and claim_status in ('VERIFICATION_PENDING','RETURNED');
    if v_conflict > 0 then
      raise exception 'Another claim for this item is already approved or returned';
    end if;
  end if;

  update public.claims set claim_status = p_next_status, updated_at = now() where id = p_claim_id;

  if p_next_status = 'VERIFICATION_PENDING' then
    update public.found_items
    set custody_status = 'READY_FOR_COLLECTION',
        custody_history = coalesce(custody_history, '[]'::jsonb) || jsonb_build_array(
          jsonb_build_object('ts', now(), 'actor', v_prof.full_name || ' (' || v_prof.institutional_id || ')', 'from', v_item.custody_status, 'to', 'READY_FOR_COLLECTION', 'note', 'Claim ' || v_claim.claim_ref || ' approved for in-person verification')
        ),
        updated_at = now()
    where id = v_item.id;
  elsif v_claim.claim_status = 'VERIFICATION_PENDING' and p_next_status = 'REJECTED' and v_item.custody_status = 'READY_FOR_COLLECTION' then
    -- Return item cleanly to RECEIVED_BY_ADMIN if an approved claim is rejected prior to handover
    update public.found_items
    set custody_status = 'RECEIVED_BY_ADMIN',
        custody_history = coalesce(custody_history, '[]'::jsonb) || jsonb_build_array(
          jsonb_build_object('ts', now(), 'actor', v_prof.full_name || ' (' || v_prof.institutional_id || ')', 'from', 'READY_FOR_COLLECTION', 'to', 'RECEIVED_BY_ADMIN', 'note', 'Approved claim ' || v_claim.claim_ref || ' rejected prior to handover')
        ),
        updated_at = now()
    where id = v_item.id;
  end if;

  insert into public.notifications (recipient_user_id, recipient_auth_uid, title, body, link_route)
  values (
    v_claim.claimant_id,
    v_claim.claimant_auth_uid,
    'Claim ' || v_claim.claim_ref || ' — ' || p_next_status,
    case p_next_status
      when 'VERIFICATION_PENDING' then 'Approved for in-person ID verification at BIET Admin Desk.'
      when 'REJECTED' then 'Claim rejected after verification review.'
      when 'INFO_REQUESTED' then coalesce(nullif(trim(p_note), ''), 'Additional proof requested by BIET Admin Desk.')
      else 'Your ownership claim is now under review.'
    end,
    '/my-claims'
  );

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'CLAIM_' || p_next_status, v_claim.claim_ref, coalesce(p_note, ''));

  return jsonb_build_object('ok', true, 'claim_id', p_claim_id, 'from', v_claim.claim_status, 'claim_status', p_next_status);
end;
$$;

-- U8: Admin complete physical handover (VERIFICATION_PENDING + READY_FOR_COLLECTION -> RETURNED ONLY)
create or replace function public.biet_admin_complete_handover(
  p_claim_id text,
  p_receipt_number text,
  p_id_card_checked text,
  p_notes text default ''
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_claim public.claims;
  v_item public.found_items;
begin
  if v_prof.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;
  if trim(coalesce(p_receipt_number, '')) = '' or trim(coalesce(p_id_card_checked, '')) = '' then
    raise exception 'Receipt number and verified ID card reference are required';
  end if;

  select * into v_claim from public.claims where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if v_claim.claimant_auth_uid = auth.uid() then
    raise exception 'Forbidden: Administrators cannot complete physical handover to themselves';
  end if;
  if v_claim.claim_status <> 'VERIFICATION_PENDING' then
    raise exception 'Handover requires claim in VERIFICATION_PENDING (current: %)', v_claim.claim_status;
  end if;

  select * into v_item from public.found_items where id = v_claim.found_item_id for update;
  if not found then raise exception 'Found item not found'; end if;
  if v_item.custody_status <> 'READY_FOR_COLLECTION' then
    raise exception 'Handover requires item in READY_FOR_COLLECTION (current: %)', v_item.custody_status;
  end if;

  update public.claims set claim_status = 'RETURNED', updated_at = now() where id = p_claim_id;
  update public.claims
  set claim_status = 'REJECTED', updated_at = now()
  where found_item_id = v_item.id and id <> p_claim_id and claim_status in ('CLAIM_SUBMITTED','UNDER_REVIEW','INFO_REQUESTED');

  update public.found_items
  set custody_status = 'RETURNED',
      report_status = 'RESOLVED',
      custody_history = coalesce(custody_history, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object('ts', now(), 'actor', v_prof.full_name || ' (' || v_prof.institutional_id || ')', 'from', 'READY_FOR_COLLECTION', 'to', 'RETURNED', 'note', 'Physical handover completed. Receipt ' || trim(p_receipt_number))
      ),
      updated_at = now()
  where id = v_item.id;

  insert into public.handover_receipts (
    receipt_number, claim_id, found_item_id, claimant_id, claimant_auth_uid,
    verified_by_admin_id, verified_by_admin_auth_uid, id_card_checked, handover_notes
  ) values (
    trim(p_receipt_number), v_claim.id, v_item.id, v_claim.claimant_id, v_claim.claimant_auth_uid,
    v_prof.id, auth.uid(), trim(p_id_card_checked), nullif(trim(coalesce(p_notes, '')), '')
  );

  insert into public.notifications (recipient_user_id, recipient_auth_uid, title, body, link_route)
  values (v_claim.claimant_id, v_claim.claimant_auth_uid, 'Receipt ' || trim(p_receipt_number) || ' Issued', 'Physical handover completed for ' || v_item.item_name || '.', '/my-claims');

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'CONFIRM_PHYSICAL_HANDOVER', trim(p_receipt_number), 'Handed over ' || coalesce(v_item.physical_item_id, v_item.found_report_ref) || ' for claim ' || v_claim.claim_ref);

  return jsonb_build_object('ok', true, 'receipt_number', trim(p_receipt_number), 'claim_status', 'RETURNED', 'custody_status', 'RETURNED');
end;
$$;

-- U9: Admin moderate report flag (PENDING -> DISMISSED | FLAGGED_KEEP | ARCHIVED ONLY)
create or replace function public.biet_moderate_report_flag(
  p_flag_id text,
  p_decision text,
  p_note text default ''
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_fl public.report_flags;
begin
  if v_prof.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;
  if p_decision not in ('DISMISSED','FLAGGED_KEEP','ARCHIVED') then
    raise exception 'Invalid moderation decision: %', p_decision;
  end if;

  select * into v_fl from public.report_flags where id = p_flag_id for update;
  if not found then raise exception 'Report flag not found'; end if;
  if v_fl.status <> 'PENDING' then
    raise exception 'Flag already resolved in terminal status %', v_fl.status;
  end if;

  update public.report_flags
  set status = p_decision, resolved_by_id = v_prof.id, resolved_at = now()
  where id = p_flag_id;

  if p_decision = 'ARCHIVED' then
    if v_fl.target_type = 'LOST_REPORT' then
      update public.lost_reports set report_status = 'ARCHIVED', updated_at = now() where id = v_fl.target_id;
    elsif v_fl.target_type = 'FOUND_ITEM' then
      update public.found_items set report_status = 'ARCHIVED', custody_status = 'ARCHIVED', updated_at = now() where id = v_fl.target_id;
    end if;
  end if;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'MODERATE_REPORT_FLAG', v_fl.target_id, 'Decision: ' || p_decision || ' ' || coalesce(p_note, ''));

  return jsonb_build_object('ok', true, 'flag_id', p_flag_id, 'status', p_decision);
end;
$$;

-- U10: Admin moderate feedback (NEW -> REVIEWED | MISUSE_BLOCKED ONLY)
create or replace function public.biet_moderate_feedback(
  p_feedback_id text,
  p_decision text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_fb public.feedbacks;
begin
  if v_prof.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;
  if p_decision not in ('REVIEWED','MISUSE_BLOCKED') then
    raise exception 'Invalid feedback moderation decision: %', p_decision;
  end if;

  select * into v_fb from public.feedbacks where id = p_feedback_id for update;
  if not found then raise exception 'Feedback not found'; end if;
  if v_fb.status <> 'NEW' then
    raise exception 'Feedback already moderated in status %', v_fb.status;
  end if;

  update public.feedbacks set status = p_decision where id = p_feedback_id;

  if p_decision = 'MISUSE_BLOCKED' then
    insert into public.notifications (recipient_user_id, recipient_auth_uid, title, body, link_route)
    values (v_fb.user_id, v_fb.user_auth_uid, 'Feedback Access Restricted', 'Your recent feedback submission was flagged as misuse by BIET Admin.', '/dashboard');
  end if;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'MODERATE_FEEDBACK', v_fb.id, 'Marked feedback ' || p_decision);

  return jsonb_build_object('ok', true, 'feedback_id', p_feedback_id, 'status', p_decision);
end;
$$;

-- U11: Recipient mark own notifications read
create or replace function public.biet_mark_notifications_read(p_notification_ids text[] default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_count int;
begin
  perform public.biet_require_active_profile();
  with updated as (
    update public.notifications
    set is_read = true
    where recipient_auth_uid = auth.uid()
      and is_read = false
      and (p_notification_ids is null or id = any(p_notification_ids))
    returning id
  )
  insert into public.notification_read_state (notification_id, user_auth_uid, read_at)
  select id, auth.uid(), now() from updated
  on conflict (notification_id, user_auth_uid) do nothing;

  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'marked_count', v_count);
end;
$$;

-- U12: Admin/Owner suspend or reactivate user status (cannot skip INVITED -> ACTIVE via this RPC)
create or replace function public.biet_admin_set_user_status(
  p_target_user_id text,
  p_new_status text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prof public.users := public.biet_require_active_profile();
  v_target public.users;
begin
  if v_prof.role_code not in ('ADMIN','SYSTEM_OWNER') then
    raise exception 'Forbidden: Admin or System Owner required';
  end if;
  if p_new_status not in ('ACTIVE','SUSPENDED') then
    raise exception 'Invalid target status: %', p_new_status;
  end if;
  select * into v_target from public.users where id = p_target_user_id for update;
  if not found then raise exception 'User not found'; end if;
  if v_target.id = v_prof.id then
    raise exception 'Cannot change your own account status';
  end if;
  if v_target.role_code = 'SYSTEM_OWNER' then
    raise exception 'System Owner account cannot be suspended or modified here';
  end if;
  if v_target.role_code = 'ADMIN' and v_prof.role_code <> 'SYSTEM_OWNER' then
    raise exception 'Only the System Owner can suspend or reactivate an Administrator';
  end if;
  if v_target.status = 'INVITED' and p_new_status = 'ACTIVE' then
    raise exception 'Invited accounts must activate via invitation acceptance; Admins cannot bypass onboarding';
  end if;

  update public.users set status = p_new_status, updated_at = now() where id = p_target_user_id;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_prof.id, auth.uid(), v_prof.full_name, 'USER_STATUS_' || p_new_status, v_target.institutional_id, 'Set user status to ' || p_new_status);

  return jsonb_build_object('ok', true, 'user_id', p_target_user_id, 'status', p_new_status);
end;
$$;

-- ============================================================================
-- 5. Views with security_invoker = true + Controlled Authenticated Catalog RPCs (Batch X)
--    NO view bypasses underlying table RLS!
-- ============================================================================
create or replace view public.public_found_items with (security_invoker = true, security_barrier = true) as
select
  id, found_report_ref, physical_item_id, registration_source, item_name,
  category_id, found_location_id, public_description, photo_url,
  custody_status, report_status, found_at, created_at
from public.found_items
where report_status <> 'ARCHIVED';

create or replace view public.public_lost_reports with (security_invoker = true, security_barrier = true) as
select
  id, report_ref, item_name, category_id, last_seen_location_id,
  description, photo_url, report_status, lost_at, created_at
from public.lost_reports
where report_status <> 'ARCHIVED';

create or replace view public.admin_item_custody_overview with (security_invoker = true, security_barrier = true) as
select
  id, found_report_ref, physical_item_id, item_name, custody_status,
  report_status, storage_location_id, received_at, created_at
from public.found_items;

-- Narrowly scoped authenticated catalog RPCs exposing ONLY non-sensitive campus browse columns
-- (never exposes private_clues, depositor_contact, internal_notes, emails, or USNs)
create or replace function public.biet_list_campus_found_catalog(p_limit int default 100, p_offset int default 0)
returns table (
  id text, found_report_ref text, physical_item_id text, registration_source text,
  item_name text, category_id text, found_location_id text, public_description text,
  photo_url text, custody_status text, report_status text, found_at timestamptz, created_at timestamptz
) language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.biet_require_active_profile();
  return query
  select f.id, f.found_report_ref, f.physical_item_id, f.registration_source,
         f.item_name, f.category_id, f.found_location_id, f.public_description,
         f.photo_url, f.custody_status, f.report_status, f.found_at, f.created_at
  from public.found_items f
  where f.report_status <> 'ARCHIVED'
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.biet_list_campus_lost_catalog(p_limit int default 100, p_offset int default 0)
returns table (
  id text, report_ref text, item_name text, category_id text,
  last_seen_location_id text, description text, photo_url text,
  report_status text, lost_at timestamptz, created_at timestamptz
) language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.biet_require_active_profile();
  return query
  select l.id, l.report_ref, l.item_name, l.category_id,
         l.last_seen_location_id, l.description, l.photo_url,
         l.report_status, l.lost_at, l.created_at
  from public.lost_reports l
  where l.report_status <> 'ARCHIVED'
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- ============================================================================
-- 6. Explicit Least-Privilege GRANT / REVOKE Posture (Batches K, N, X)
-- ============================================================================
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on public.public_found_items, public.public_lost_reports, public.admin_item_custody_overview from public, anon, authenticated;

-- Zero grants to anon. Authenticated receives only minimal required grants.
grant select on public.categories, public.campus_locations, public.storage_locations, public.rewards_catalog to authenticated;
grant select on public.public_found_items, public.public_lost_reports, public.admin_item_custody_overview to authenticated;
grant select, insert on public.found_items, public.lost_reports, public.claims, public.feedbacks, public.report_flags, public.reward_redemptions to authenticated;
grant select on public.notifications, public.notification_read_state, public.users, public.user_invitations, public.pilot_config, public.admin_logs, public.handover_receipts, public.reminder_dispatches, public.backup_snapshots to authenticated;

-- Note: biet_activate_invited_profile and biet_check_login_rate_limit are NOT granted to authenticated (service_role / Edge Function ONLY)
grant execute on function
  public.biet_current_role(),
  public.biet_current_user_id(),
  public.biet_list_campus_found_catalog(int, int),
  public.biet_list_campus_lost_catalog(int, int),
  public.biet_edit_lost_report(text, text, text, text),
  public.biet_transition_lost_report_status(text, text, text),
  public.biet_edit_found_item_predeposit(text, text, text, text),
  public.biet_admin_confirm_deposit(text, text, text, text, text, text, text, text),
  public.biet_admin_move_storage(text, text, text),
  public.biet_admin_add_private_clue(text, text, text),
  public.biet_admin_transition_claim(text, text, text),
  public.biet_admin_complete_handover(text, text, text, text),
  public.biet_moderate_report_flag(text, text, text),
  public.biet_moderate_feedback(text, text),
  public.biet_mark_notifications_read(text[]),
  public.biet_admin_set_user_status(text, text)
to authenticated;

-- ============================================================================
-- 7. Row-Level Security (RLS) — Idempotent DROP POLICY IF EXISTS + CREATE
-- ============================================================================
alter table public.schema_migrations enable row level security;
alter table public.users enable row level security;
alter table public.user_invitations enable row level security;
alter table public.login_rate_limits enable row level security;
alter table public.pilot_config enable row level security;
alter table public.categories enable row level security;
alter table public.campus_locations enable row level security;
alter table public.storage_locations enable row level security;
alter table public.found_items enable row level security;
alter table public.lost_reports enable row level security;
alter table public.claims enable row level security;
alter table public.handover_receipts enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_read_state enable row level security;
alter table public.feedbacks enable row level security;
alter table public.report_flags enable row level security;
alter table public.admin_logs enable row level security;
alter table public.reminder_dispatches enable row level security;
alter table public.backup_snapshots enable row level security;
alter table public.rewards_catalog enable row level security;
alter table public.reward_redemptions enable row level security;

drop policy if exists "users_select_self_or_admin" on public.users;
create policy "users_select_self_or_admin" on public.users for select to authenticated
  using (auth_user_id = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "invitations_select_self_or_admin" on public.user_invitations;
create policy "invitations_select_self_or_admin" on public.user_invitations for select to authenticated
  using (auth_user_id = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "pilot_config_select_auth" on public.pilot_config;
create policy "pilot_config_select_auth" on public.pilot_config for select to authenticated using (true);

drop policy if exists "categories_select_auth" on public.categories;
create policy "categories_select_auth" on public.categories for select to authenticated using (true);

drop policy if exists "campus_locations_select_auth" on public.campus_locations;
create policy "campus_locations_select_auth" on public.campus_locations for select to authenticated using (true);

drop policy if exists "storage_locations_select_auth" on public.storage_locations;
create policy "storage_locations_select_auth" on public.storage_locations for select to authenticated using (true);

drop policy if exists "rewards_catalog_select_auth" on public.rewards_catalog;
create policy "rewards_catalog_select_auth" on public.rewards_catalog for select to authenticated using (true);

drop policy if exists "found_items_select_finder_or_admin" on public.found_items;
create policy "found_items_select_finder_or_admin" on public.found_items for select to authenticated
  using (finder_auth_uid = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "found_items_insert_auth" on public.found_items;
create policy "found_items_insert_auth" on public.found_items for insert to authenticated
  with check (finder_auth_uid = auth.uid() and finder_id = public.biet_current_user_id());

drop policy if exists "lost_reports_select_owner_or_admin" on public.lost_reports;
create policy "lost_reports_select_owner_or_admin" on public.lost_reports for select to authenticated
  using (reporter_auth_uid = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "lost_reports_insert_auth" on public.lost_reports;
create policy "lost_reports_insert_auth" on public.lost_reports for insert to authenticated
  with check (reporter_auth_uid = auth.uid() and reporter_id = public.biet_current_user_id() and report_status = 'OPEN');

drop policy if exists "claims_select_claimant_or_admin" on public.claims;
create policy "claims_select_claimant_or_admin" on public.claims for select to authenticated
  using (claimant_auth_uid = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "claims_insert_claimant" on public.claims;
create policy "claims_insert_claimant" on public.claims for insert to authenticated
  with check (claimant_auth_uid = auth.uid() and claimant_id = public.biet_current_user_id() and claim_status = 'CLAIM_SUBMITTED');

drop policy if exists "receipts_select_claimant_or_admin" on public.handover_receipts;
create policy "receipts_select_claimant_or_admin" on public.handover_receipts for select to authenticated
  using (claimant_auth_uid = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "notifications_select_recipient" on public.notifications;
create policy "notifications_select_recipient" on public.notifications for select to authenticated
  using (recipient_auth_uid = auth.uid());

drop policy if exists "notification_read_state_self" on public.notification_read_state;
create policy "notification_read_state_self" on public.notification_read_state for select to authenticated
  using (user_auth_uid = auth.uid());

drop policy if exists "feedbacks_select_self_or_admin" on public.feedbacks;
create policy "feedbacks_select_self_or_admin" on public.feedbacks for select to authenticated
  using (user_auth_uid = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "feedbacks_insert_self" on public.feedbacks;
create policy "feedbacks_insert_self" on public.feedbacks for insert to authenticated
  with check (user_auth_uid = auth.uid() and user_id = public.biet_current_user_id() and status = 'NEW');

drop policy if exists "flags_select_self_or_admin" on public.report_flags;
create policy "flags_select_self_or_admin" on public.report_flags for select to authenticated
  using (reporter_auth_uid = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "flags_insert_self" on public.report_flags;
create policy "flags_insert_self" on public.report_flags for insert to authenticated
  with check (reporter_auth_uid = auth.uid() and reporter_id = public.biet_current_user_id() and status = 'PENDING');

drop policy if exists "admin_logs_select_admin" on public.admin_logs;
create policy "admin_logs_select_admin" on public.admin_logs for select to authenticated
  using (public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "reminders_select_admin" on public.reminder_dispatches;
create policy "reminders_select_admin" on public.reminder_dispatches for select to authenticated
  using (public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "backups_select_owner" on public.backup_snapshots;
create policy "backups_select_owner" on public.backup_snapshots for select to authenticated
  using (public.biet_current_role() = 'SYSTEM_OWNER');

drop policy if exists "redemptions_select_self_or_admin" on public.reward_redemptions;
create policy "redemptions_select_self_or_admin" on public.reward_redemptions for select to authenticated
  using (user_auth_uid = auth.uid() or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER'));

drop policy if exists "redemptions_insert_self" on public.reward_redemptions;
create policy "redemptions_insert_self" on public.reward_redemptions for insert to authenticated
  with check (user_auth_uid = auth.uid() and user_id = public.biet_current_user_id() and status = 'ISSUED');

-- ============================================================================
-- 8. Storage Buckets & Idempotent Policies (Batch V — Server-Validated Ingestion)
--    Direct browser INSERT into storage.objects is intentionally REMOVED;
--    all uploads go through Edge Function upload-validated-media (sb_secret_).
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('item-photos', 'item-photos', false, 5242880, array['image/jpeg','image/png','image/webp']),
  ('claim-evidence', 'claim-evidence', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "item_photos_owner_upload" on storage.objects;
drop policy if exists "claim_evidence_owner_upload" on storage.objects;

drop policy if exists "item_photos_auth_read" on storage.objects;
create policy "item_photos_auth_read" on storage.objects for select to authenticated
  using (bucket_id = 'item-photos' and public.biet_current_user_id() is not null);

drop policy if exists "item_photos_owner_or_admin_delete" on storage.objects;
create policy "item_photos_owner_or_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'item-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER')));

drop policy if exists "claim_evidence_owner_or_admin_read" on storage.objects;
create policy "claim_evidence_owner_or_admin_read" on storage.objects for select to authenticated
  using (bucket_id = 'claim-evidence' and ((storage.foldername(name))[1] = auth.uid()::text or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER')));

drop policy if exists "claim_evidence_owner_or_admin_delete" on storage.objects;
create policy "claim_evidence_owner_or_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'claim-evidence' and ((storage.foldername(name))[1] = auth.uid()::text or public.biet_current_role() in ('ADMIN','SYSTEM_OWNER')));

insert into public.schema_migrations (version, description)
values ('002_biet_campus_connect_final_corrective', 'Final Corrective Pass (Batches R-Z): invitation activation, login rate-limits, strict state matrices, server-only storage upload, security_invoker views')
on conflict (version) do nothing;

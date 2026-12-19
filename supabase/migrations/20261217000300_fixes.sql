-- =============================================================================
-- BIET Campus Connect — Migration 003: Security, Auth, Data & Realtime Fixes
-- Idempotent: Safe to run multiple times after 001 and 002.
-- Does NOT modify 001 or 002.
-- =============================================================================

BEGIN;

-- =============================================================================
-- ITEM 18: Tighten biet_current_role() and biet_current_user_id() so SUSPENDED
--          or INVITED users immediately lose all RLS/RPC access on next request
-- =============================================================================
create or replace function public.biet_current_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.role_code
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.status = 'ACTIVE'
  limit 1;
$$;

create or replace function public.biet_current_user_id()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.id
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.status = 'ACTIVE'
  limit 1;
$$;

-- =============================================================================
-- ITEM 1: Move private_clues & internal_notes out of found_items into an
--         admin-only table with strict RLS; drop old columns; scrub custody_history
-- =============================================================================
create table if not exists public.found_item_private_records (
  found_item_id text primary key references public.found_items(id) on delete cascade,
  private_clues jsonb not null default '[]'::jsonb,
  internal_notes text,
  updated_by_id text references public.users(id),
  updated_at timestamptz not null default now()
);

alter table public.found_item_private_records enable row level security;

revoke all on public.found_item_private_records from public, anon, authenticated;
grant select, insert, update, delete on public.found_item_private_records to authenticated;

drop policy if exists "found_item_private_records_admin_all" on public.found_item_private_records;
create policy "found_item_private_records_admin_all"
  on public.found_item_private_records
  for all
  to authenticated
  using (public.biet_current_role() in ('ADMIN', 'SYSTEM_OWNER'))
  with check (public.biet_current_role() in ('ADMIN', 'SYSTEM_OWNER'));

-- Migrate existing private_clues / internal_notes only if old columns still exist
do $$
declare
  v_has_clues boolean;
  v_has_notes boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'found_items' and column_name = 'private_clues'
  ) into v_has_clues;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'found_items' and column_name = 'internal_notes'
  ) into v_has_notes;

  if v_has_clues and v_has_notes then
    execute $mig$
      insert into public.found_item_private_records (found_item_id, private_clues, internal_notes, updated_at)
      select id, coalesce(private_clues, '[]'::jsonb), internal_notes, now()
      from public.found_items
      where coalesce(jsonb_array_length(private_clues), 0) > 0
         or (internal_notes is not null and btrim(internal_notes) <> '')
      on conflict (found_item_id) do update
        set private_clues = excluded.private_clues,
            internal_notes = excluded.internal_notes,
            updated_at = now();
    $mig$;
  end if;
end $$;

-- Drop dependent views before dropping columns, then recreate views cleanly
drop view if exists public.admin_item_custody_overview;
drop view if exists public.public_found_items;

alter table public.found_items
  drop column if exists private_clues,
  drop column if exists internal_notes;

-- Scrub any private clue or internal note text accidentally embedded in custody_history entries
update public.found_items
set custody_history = (
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'ts', coalesce(elem->>'ts', now()::text),
      'actor', coalesce(elem->>'actor', 'BIET Admin Desk'),
      'from', elem->>'from',
      'to', elem->>'to',
      'note', case
        when coalesce(elem->>'note', '') ~* '(clue|serial|imei|pin|password|internal|private)' then 'Custody status updated at BIET Admin Desk.'
        else coalesce(elem->>'note', 'Custody status updated.')
      end
    )
  ), '[]'::jsonb)
  from jsonb_array_elements(coalesce(custody_history, '[]'::jsonb)) as elem
)
where jsonb_typeof(custody_history) = 'array'
  and jsonb_array_length(custody_history) > 0;

-- Recreate views with security_invoker=true, security_barrier=true, zero anon grants
create or replace view public.public_found_items
with (security_invoker = true, security_barrier = true) as
select
  fi.id,
  fi.found_report_ref,
  fi.physical_item_id,
  fi.registration_source,
  fi.item_name,
  fi.category_id,
  fi.found_location_id,
  fi.public_description,
  fi.photo_url,
  fi.custody_status,
  fi.report_status,
  fi.found_at,
  fi.created_at
from public.found_items fi
where fi.report_status <> 'ARCHIVED';

create or replace view public.admin_item_custody_overview
with (security_invoker = true, security_barrier = true) as
select
  fi.id,
  fi.found_report_ref,
  fi.physical_item_id,
  fi.registration_source,
  fi.item_name,
  fi.category_id,
  fi.found_location_id,
  fi.finder_id,
  fi.depositor_name,
  fi.depositor_contact,
  fi.public_description,
  coalesce(pr.private_clues, '[]'::jsonb) as private_clues,
  pr.internal_notes,
  fi.photo_url,
  fi.custody_status,
  fi.report_status,
  fi.storage_location_id,
  fi.custody_history,
  fi.received_at,
  fi.found_at,
  fi.created_at,
  fi.updated_at
from public.found_items fi
left join public.found_item_private_records pr on pr.found_item_id = fi.id
where public.biet_current_role() in ('ADMIN', 'SYSTEM_OWNER');

revoke all on public.public_found_items from public, anon;
revoke all on public.public_lost_reports from public, anon;
revoke all on public.admin_item_custody_overview from public, anon;
grant select on public.public_found_items to authenticated;
grant select on public.public_lost_reports to authenticated;
grant select on public.admin_item_custody_overview to authenticated;

-- Update admin deposit & private clue RPCs to write to found_item_private_records ONLY
create or replace function public.biet_admin_confirm_deposit(
  p_item_id text,
  p_physical_item_id text,
  p_storage_location_id text,
  p_depositor_name text default null,
  p_depositor_contact text default null,
  p_internal_notes text default null,
  p_clue_label text default null,
  p_clue_detail text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_item public.found_items;
  v_clues jsonb := '[]'::jsonb;
  v_hist jsonb;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;

  select * into v_item from public.found_items where id = p_item_id for update;
  if not found then
    raise exception 'Found item not found.';
  end if;
  if v_item.custody_status <> 'AWAITING_DEPOSIT' then
    raise exception 'Item is already deposited or in terminal custody status (%).', v_item.custody_status;
  end if;

  if coalesce(btrim(p_clue_label), '') <> '' and coalesce(btrim(p_clue_detail), '') <> '' then
    v_clues := jsonb_build_array(jsonb_build_object(
      'label', btrim(p_clue_label),
      'detail', btrim(p_clue_detail),
      'addedBy', v_actor.institutional_id,
      'addedAt', now()
    ));
  end if;

  v_hist := coalesce(v_item.custody_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'ts', now(),
    'actor', v_actor.full_name || ' (' || v_actor.institutional_id || ')',
    'from', v_item.custody_status,
    'to', 'RECEIVED_BY_ADMIN',
    'note', 'Physical receipt confirmed at BIET Admin Desk.'
  ));

  update public.found_items
  set physical_item_id = p_physical_item_id,
      storage_location_id = p_storage_location_id,
      depositor_name = coalesce(nullif(btrim(p_depositor_name), ''), depositor_name),
      depositor_contact = coalesce(nullif(btrim(p_depositor_contact), ''), depositor_contact),
      custody_status = 'RECEIVED_BY_ADMIN',
      custody_history = v_hist,
      received_at = now(),
      updated_at = now()
  where id = p_item_id;

  insert into public.found_item_private_records (found_item_id, private_clues, internal_notes, updated_by_id, updated_at)
  values (p_item_id, v_clues, nullif(btrim(p_internal_notes), ''), v_actor.id, now())
  on conflict (found_item_id) do update
    set private_clues = coalesce(public.found_item_private_records.private_clues, '[]'::jsonb) || excluded.private_clues,
        internal_notes = coalesce(excluded.internal_notes, public.found_item_private_records.internal_notes),
        updated_by_id = v_actor.id,
        updated_at = now();

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'CONFIRM_PHYSICAL_RECEIPT', p_physical_item_id, 'Confirmed physical receipt into storage ' || p_storage_location_id);

  return jsonb_build_object('ok', true, 'item_id', p_item_id, 'physical_item_id', p_physical_item_id, 'custody_status', 'RECEIVED_BY_ADMIN');
end;
$$;

create or replace function public.biet_admin_add_private_clue(
  p_item_id text,
  p_label text,
  p_detail text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_entry jsonb;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;
  if coalesce(btrim(p_label), '') = '' or coalesce(btrim(p_detail), '') = '' then
    raise exception 'Both clue label and detail are required.';
  end if;
  if not exists (select 1 from public.found_items where id = p_item_id) then
    raise exception 'Found item not found.';
  end if;

  v_entry := jsonb_build_object(
    'label', btrim(p_label),
    'detail', btrim(p_detail),
    'addedBy', v_actor.institutional_id,
    'addedAt', now()
  );

  insert into public.found_item_private_records (found_item_id, private_clues, updated_by_id, updated_at)
  values (p_item_id, jsonb_build_array(v_entry), v_actor.id, now())
  on conflict (found_item_id) do update
    set private_clues = coalesce(public.found_item_private_records.private_clues, '[]'::jsonb) || jsonb_build_array(v_entry),
        updated_by_id = v_actor.id,
        updated_at = now();

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'ADD_PRIVATE_CLUE', p_item_id, 'Added admin-only private verification clue.');

  return jsonb_build_object('ok', true, 'item_id', p_item_id);
end;
$$;

-- =============================================================================
-- ITEM 2: Reject self-claim by finder in the database
-- =============================================================================
create or replace function public.biet_bind_claim_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_item public.found_items;
begin
  v_actor := public.biet_require_active_profile();

  select * into v_item from public.found_items where id = new.found_item_id;
  if not found then
    raise exception 'Target found item does not exist.';
  end if;

  -- ITEM 2: A finder cannot claim the item they reported
  if v_item.finder_id = v_actor.id or v_item.finder_auth_uid = v_actor.auth_user_id then
    raise exception 'A finder cannot submit an ownership claim on an item they reported.';
  end if;

  if v_item.custody_status in ('RETURNED', 'DISPOSED', 'ARCHIVED') then
    raise exception 'Cannot submit a claim for an item in terminal status (%).', v_item.custody_status;
  end if;

  new.claimant_id := v_actor.id;
  new.claimant_auth_uid := v_actor.auth_user_id;
  new.claim_status := 'CLAIM_SUBMITTED';
  new.messages := coalesce(new.messages, '[]'::jsonb);
  return new;
end;
$$;

-- =============================================================================
-- ITEMS 16 & 17: Canonical claim message persistence (claims.messages JSONB)
--                + request-info message persistence in biet_admin_transition_claim
-- =============================================================================
create or replace function public.biet_append_claim_message(
  p_claim_id text,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_claim public.claims;
  v_clean text;
  v_msg jsonb;
begin
  v_actor := public.biet_require_active_profile();
  v_clean := btrim(coalesce(p_message, ''));
  if char_length(v_clean) < 1 or char_length(v_clean) > 1000 then
    raise exception 'Claim message must be between 1 and 1000 characters.';
  end if;

  select * into v_claim from public.claims where id = p_claim_id for update;
  if not found then
    raise exception 'Claim not found.';
  end if;

  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') and v_claim.claimant_auth_uid <> v_actor.auth_user_id then
    raise exception 'Only the claimant or BIET Admin Desk can message on this claim.';
  end if;

  if v_claim.claim_status in ('RETURNED', 'REJECTED', 'WITHDRAWN') then
    raise exception 'Cannot post messages on a closed claim (%).', v_claim.claim_status;
  end if;

  v_msg := jsonb_build_object(
    'id', 'm-' || gen_random_uuid()::text,
    'senderId', v_actor.id,
    'senderRole', v_actor.role_code,
    'text', v_clean,
    'ts', now()
  );

  update public.claims
  set messages = coalesce(messages, '[]'::jsonb) || jsonb_build_array(v_msg),
      updated_at = now()
  where id = p_claim_id;

  if v_actor.role_code in ('ADMIN', 'SYSTEM_OWNER') then
    insert into public.notifications (recipient_user_id, recipient_auth_uid, title, body, link_route)
    values (v_claim.claimant_id, v_claim.claimant_auth_uid, 'New Message on ' || v_claim.claim_ref, v_clean, '/my-activity');
  end if;

  return jsonb_build_object('ok', true, 'message', v_msg);
end;
$$;

create or replace function public.biet_admin_transition_claim(
  p_claim_id text,
  p_next_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_claim public.claims;
  v_item public.found_items;
  v_allowed boolean := false;
  v_note text := btrim(coalesce(p_note, ''));
  v_msgs jsonb;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;

  select * into v_claim from public.claims where id = p_claim_id for update;
  if not found then
    raise exception 'Claim not found.';
  end if;

  if v_claim.claimant_auth_uid = v_actor.auth_user_id then
    raise exception 'Self-approval violation: administrator cannot review or approve their own claim.';
  end if;

  select * into v_item from public.found_items where id = v_claim.found_item_id for update;

  -- Explicit source -> destination transition matrix
  if v_claim.claim_status = 'CLAIM_SUBMITTED' and p_next_status in ('UNDER_REVIEW', 'REJECTED') then
    v_allowed := true;
  elsif v_claim.claim_status = 'UNDER_REVIEW' and p_next_status in ('INFO_REQUESTED', 'VERIFICATION_PENDING', 'REJECTED') then
    v_allowed := true;
  elsif v_claim.claim_status = 'INFO_REQUESTED' and p_next_status in ('UNDER_REVIEW', 'REJECTED') then
    v_allowed := true;
  elsif v_claim.claim_status = 'VERIFICATION_PENDING' and p_next_status in ('REJECTED') then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'Illegal claim transition: % -> % is not permitted.', v_claim.claim_status, p_next_status;
  end if;

  if p_next_status = 'VERIFICATION_PENDING' and v_item.custody_status = 'AWAITING_DEPOSIT' then
    raise exception 'Confirm physical receipt at BIET Admin Desk before approving for in-person verification.';
  end if;

  v_msgs := coalesce(v_claim.messages, '[]'::jsonb);
  if p_next_status = 'INFO_REQUESTED' then
    v_msgs := v_msgs || jsonb_build_array(jsonb_build_object(
      'id', 'm-' || gen_random_uuid()::text,
      'senderId', v_actor.id,
      'senderRole', v_actor.role_code,
      'text', coalesce(nullif(v_note, ''), 'Please provide additional details or proof for your ownership claim.'),
      'ts', now()
    ));
  elsif p_next_status = 'VERIFICATION_PENDING' then
    v_msgs := v_msgs || jsonb_build_array(jsonb_build_object(
      'id', 'm-' || gen_random_uuid()::text,
      'senderId', v_actor.id,
      'senderRole', v_actor.role_code,
      'text', coalesce(nullif(v_note, ''), 'Claim approved for in-person verification. Please visit BIET Admin Office with your institutional ID card.'),
      'ts', now()
    ));
  end if;

  update public.claims
  set claim_status = p_next_status,
      messages = v_msgs,
      updated_at = now()
  where id = p_claim_id;

  if p_next_status = 'VERIFICATION_PENDING' then
    update public.found_items
    set custody_status = 'READY_FOR_COLLECTION',
        updated_at = now()
    where id = v_item.id;
  end if;

  insert into public.notifications (recipient_user_id, recipient_auth_uid, title, body, link_route)
  values (
    v_claim.claimant_id,
    v_claim.claimant_auth_uid,
    'Claim ' || v_claim.claim_ref || ' — ' || p_next_status,
    coalesce(nullif(v_note, ''), 'Your claim status changed to ' || p_next_status || '.'),
    '/my-activity'
  );

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'CLAIM_TRANSITION_' || p_next_status, v_claim.claim_ref, coalesce(nullif(v_note, ''), 'Transitioned from ' || v_claim.claim_status || ' to ' || p_next_status));

  return jsonb_build_object('ok', true, 'claim_id', p_claim_id, 'claim_status', p_next_status);
end;
$$;

-- =============================================================================
-- ITEM 19: Seed reference tables with IDs matching the app + Admin-only RPCs
-- =============================================================================
insert into public.categories (id, name, icon, is_active) values
  ('1', 'Electronics & Calculators', 'cpu', true),
  ('2', 'ID Cards & Documents', 'id-card', true),
  ('3', 'Books & Lab Manuals', 'book', true),
  ('4', 'Keys & Access Cards', 'key', true),
  ('5', 'Bags & Wallets', 'briefcase', true),
  ('6', 'Water Bottles & Accessories', 'droplet', true),
  ('7', 'Other Personal Items', 'box', true)
on conflict (id) do nothing;

insert into public.campus_locations (id, name, zone, is_active) values
  ('1', 'Main Block Lobby', 'Academic Block A', true),
  ('2', 'CSE Department Corridor (2nd Floor)', 'CS & IS Block', true),
  ('3', 'Central Library Reading Hall', 'Library Building', true),
  ('4', 'BIET Auditorium & Seminar Hall', 'Cultural Complex', true),
  ('5', 'Campus Canteen & Food Court', 'Student Amenities', true),
  ('6', 'Mechanical Workshop Bay', 'Engineering Workshop', true),
  ('7', 'Sports Complex & Grounds', 'Outdoor Campus', true),
  ('8', 'Boys & Girls Hostel Gate', 'Residential Zone', true),
  ('9', 'Admin Block / Principal Office Reception', 'Administrative Block', true)
on conflict (id) do nothing;

insert into public.storage_locations (id, name, shelf_code, is_active) values
  ('1', 'Admin Office Cabinet A - Shelf 1 (Electronics & High-Value)', 'CAB-A1', true),
  ('2', 'Admin Office Cabinet A - Shelf 2 (ID Cards, Keys & Wallets)', 'CAB-A2', true),
  ('3', 'Admin Office Rack B - Shelf 1 (Books, Files & Lab Records)', 'RACK-B1', true),
  ('4', 'Admin Office Rack B - Shelf 2 (Bags, Bottles & Accessories)', 'RACK-B2', true),
  ('5', 'Locked Security Vault 1 (Cash, Jewellery & Sensitive Docs)', 'SAFE-V1', true)
on conflict (id) do nothing;

create or replace function public.biet_admin_upsert_category(p_id text, p_name text, p_icon text default 'box', p_is_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;
  insert into public.categories (id, name, icon, is_active)
  values (btrim(p_id), btrim(p_name), coalesce(nullif(btrim(p_icon), ''), 'box'), coalesce(p_is_active, true))
  on conflict (id) do update set name = excluded.name, icon = excluded.icon, is_active = excluded.is_active;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'CREATE_CATEGORY', p_id, 'Saved category: ' || btrim(p_name));
  return jsonb_build_object('ok', true, 'id', btrim(p_id));
end;
$$;

create or replace function public.biet_admin_upsert_campus_location(p_id text, p_name text, p_zone text default '', p_is_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;
  insert into public.campus_locations (id, name, zone, is_active)
  values (btrim(p_id), btrim(p_name), nullif(btrim(p_zone), ''), coalesce(p_is_active, true))
  on conflict (id) do update set name = excluded.name, zone = excluded.zone, is_active = excluded.is_active;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'CREATE_CAMPUS_LOCATION', p_id, 'Saved campus location: ' || btrim(p_name));
  return jsonb_build_object('ok', true, 'id', btrim(p_id));
end;
$$;

create or replace function public.biet_admin_upsert_storage_location(p_id text, p_name text, p_shelf_code text, p_is_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;
  insert into public.storage_locations (id, name, shelf_code, is_active)
  values (btrim(p_id), btrim(p_name), upper(btrim(p_shelf_code)), coalesce(p_is_active, true))
  on conflict (id) do update set name = excluded.name, shelf_code = excluded.shelf_code, is_active = excluded.is_active;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'CREATE_STORAGE_BIN', p_shelf_code, 'Saved storage shelf: ' || upper(btrim(p_shelf_code)));
  return jsonb_build_object('ok', true, 'id', btrim(p_id));
end;
$$;

create or replace function public.biet_admin_seed_reference_tables(
  p_categories jsonb default '[]'::jsonb,
  p_locations jsonb default '[]'::jsonb,
  p_storage jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_el jsonb;
  v_cnt int := 0;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;

  for v_el in select * from jsonb_array_elements(coalesce(p_categories, '[]'::jsonb)) loop
    insert into public.categories (id, name, icon, is_active)
    values (v_el->>'id', v_el->>'name', coalesce(v_el->>'icon', 'box'), coalesce((v_el->>'is_active')::boolean, true))
    on conflict (id) do update set name = excluded.name, is_active = excluded.is_active;
    v_cnt := v_cnt + 1;
  end loop;

  for v_el in select * from jsonb_array_elements(coalesce(p_locations, '[]'::jsonb)) loop
    insert into public.campus_locations (id, name, zone, is_active)
    values (v_el->>'id', v_el->>'name', v_el->>'zone', coalesce((v_el->>'is_active')::boolean, true))
    on conflict (id) do update set name = excluded.name, zone = excluded.zone, is_active = excluded.is_active;
    v_cnt := v_cnt + 1;
  end loop;

  for v_el in select * from jsonb_array_elements(coalesce(p_storage, '[]'::jsonb)) loop
    insert into public.storage_locations (id, name, shelf_code, is_active)
    values (v_el->>'id', v_el->>'name', v_el->>'shelf_code', coalesce((v_el->>'is_active')::boolean, true))
    on conflict (id) do update set name = excluded.name, shelf_code = excluded.shelf_code, is_active = excluded.is_active;
    v_cnt := v_cnt + 1;
  end loop;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'SEED_REFERENCE_TABLES', 'reference_tables', 'Upserted ' || v_cnt || ' reference rows.');

  return jsonb_build_object('ok', true, 'upserted_count', v_cnt);
end;
$$;

-- =============================================================================
-- ITEM 21: Persistence RPCs for Backups & Reminder Sweep (Owner/Admin only)
-- =============================================================================
create or replace function public.biet_owner_create_backup_snapshot(p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_id text := 'bkp-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(gen_random_uuid()::text, 1, 6);
  v_rows int;
  v_hash text;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code <> 'SYSTEM_OWNER' then
    raise exception 'System Owner authority required to create backup snapshots.';
  end if;

  select
    (select count(*) from public.users)
    + (select count(*) from public.found_items)
    + (select count(*) from public.lost_reports)
    + (select count(*) from public.claims)
  into v_rows;

  v_hash := encode(digest(v_id || ':' || v_rows::text || ':' || now()::text, 'sha256'), 'hex');

  insert into public.backup_snapshots (id, created_by, row_count, sha256_hex, note)
  values (v_id, v_actor.id, v_rows, v_hash, nullif(btrim(p_note), ''));

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'CREATE_DATABASE_BACKUP', v_id, 'Recorded backup snapshot (' || v_rows || ' core rows).');

  return jsonb_build_object('ok', true, 'id', v_id, 'row_count', v_rows, 'sha256_hex', v_hash);
end;
$$;

create or replace function public.biet_admin_run_reminder_sweep(p_days int default 14)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_item record;
  v_dispatched int := 0;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;

  for v_item in
    select id, found_report_ref, item_name
    from public.found_items
    where custody_status = 'RECEIVED_BY_ADMIN'
      and received_at is not null
      and received_at <= now() - make_interval(days => greatest(1, p_days))
  loop
    insert into public.reminder_dispatches (found_item_id, rule_days, dispatched_by)
    values (v_item.id, greatest(1, p_days), v_actor.id);
    v_dispatched := v_dispatched + 1;
  end loop;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'RUN_REMINDER_SWEEP', p_days::text || 'd', 'Dispatched ' || v_dispatched || ' unclaimed item reminders.');

  return jsonb_build_object('ok', true, 'dispatched_count', v_dispatched);
end;
$$;

grant execute on function
  public.biet_append_claim_message(text, text),
  public.biet_admin_upsert_category(text, text, text, boolean),
  public.biet_admin_upsert_campus_location(text, text, text, boolean),
  public.biet_admin_upsert_storage_location(text, text, text, boolean),
  public.biet_admin_seed_reference_tables(jsonb, jsonb, jsonb),
  public.biet_owner_create_backup_snapshot(text),
  public.biet_admin_run_reminder_sweep(int)
to authenticated;

-- =============================================================================
-- PRE-CONNECT FIX A: Update biet_bind_found_item_identity() after dropping
-- private_clues and internal_notes from public.found_items in Item 1.
-- =============================================================================
create or replace function public.biet_bind_found_item_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof public.users;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.finder_auth_uid := auth.uid();
    new.finder_id := v_prof.id;
    if v_prof.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
      new.custody_status := 'AWAITING_DEPOSIT';
      new.report_status := 'OPEN';
      new.registration_source := 'ONLINE_REPORT';
      new.physical_item_id := null;
      new.storage_location_id := null;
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

-- =============================================================================
-- PRE-CONNECT FIX B: Admin Manual Walk-In Found Item Registration RPC
-- Persists manual-reg-form submissions directly into public.found_items,
-- public.found_item_private_records, and public.admin_logs.
-- =============================================================================
create or replace function public.biet_admin_manual_register_item(
  p_item_id text,
  p_physical_item_id text,
  p_item_name text,
  p_category_id text,
  p_found_location_id text,
  p_storage_location_id text,
  p_public_description text,
  p_depositor_name text default null,
  p_depositor_contact text default null,
  p_clue_label text default null,
  p_clue_detail text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.users;
  v_id text;
  v_tag text;
  v_ref text;
  v_clues jsonb := '[]'::jsonb;
  v_hist jsonb;
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;

  v_tag := nullif(btrim(coalesce(p_physical_item_id, '')), '');
  if v_tag is null then
    raise exception 'Physical inventory tag is required.';
  end if;
  if nullif(btrim(coalesce(p_item_name, '')), '') is null then
    raise exception 'Item name is required.';
  end if;
  if nullif(btrim(coalesce(p_public_description, '')), '') is null then
    raise exception 'Public description is required.';
  end if;

  if exists (select 1 from public.found_items where lower(physical_item_id) = lower(v_tag)) then
    raise exception 'Physical inventory tag % is already in use.', v_tag;
  end if;

  v_id := coalesce(nullif(btrim(coalesce(p_item_id, '')), ''), 'itm-' || replace(gen_random_uuid()::text, '-', ''));
  v_ref := 'MAN-' || v_tag;

  if coalesce(btrim(p_clue_label), '') <> '' and coalesce(btrim(p_clue_detail), '') <> '' then
    v_clues := jsonb_build_array(jsonb_build_object(
      'label', btrim(p_clue_label),
      'detail', btrim(p_clue_detail),
      'addedBy', v_actor.institutional_id,
      'addedAt', now()
    ));
  end if;

  v_hist := jsonb_build_array(jsonb_build_object(
    'ts', now(),
    'actor', v_actor.full_name || ' (' || v_actor.institutional_id || ')',
    'from', null,
    'to', 'RECEIVED_BY_ADMIN',
    'note', 'Manual walk-in intake (ADMIN_MANUAL_INTAKE); tagged ' || v_tag || '.'
  ));

  insert into public.found_items (
    id,
    found_report_ref,
    physical_item_id,
    registration_source,
    item_name,
    category_id,
    found_location_id,
    finder_id,
    finder_auth_uid,
    depositor_name,
    depositor_contact,
    public_description,
    custody_status,
    report_status,
    storage_location_id,
    custody_history,
    received_at,
    found_at
  )
  values (
    v_id,
    v_ref,
    v_tag,
    'ADMIN_MANUAL_INTAKE',
    btrim(p_item_name),
    nullif(btrim(coalesce(p_category_id, '')), ''),
    nullif(btrim(coalesce(p_found_location_id, '')), ''),
    v_actor.id,
    v_actor.auth_user_id,
    coalesce(nullif(btrim(coalesce(p_depositor_name, '')), ''), 'Walk-in Depositor'),
    nullif(btrim(coalesce(p_depositor_contact, '')), ''),
    btrim(p_public_description),
    'RECEIVED_BY_ADMIN',
    'OPEN',
    nullif(btrim(coalesce(p_storage_location_id, '')), ''),
    v_hist,
    now(),
    now()
  );

  insert into public.found_item_private_records (found_item_id, private_clues, internal_notes, updated_by_id, updated_at)
  values (v_id, v_clues, 'Direct manual Admin Desk registration.', v_actor.id, now())
  on conflict (found_item_id) do update
    set private_clues = excluded.private_clues,
        internal_notes = excluded.internal_notes,
        updated_by_id = excluded.updated_by_id,
        updated_at = now();

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (v_actor.id, v_actor.auth_user_id, v_actor.full_name, 'REGISTER_MANUAL_ITEM', v_tag, 'Manual walk-in intake registered at BIET Admin Desk.');

  return jsonb_build_object('ok', true, 'id', v_id, 'physical_item_id', v_tag, 'found_report_ref', v_ref);
end;
$$;

grant execute on function
  public.biet_admin_manual_register_item(text, text, text, text, text, text, text, text, text, text, text)
to authenticated;

-- =============================================================================
-- ITEM 20: Enable Realtime on subscribed tables (RLS remains in force)
-- =============================================================================
do $$
declare
  v_tbl text;
  v_tables text[] := array['found_items', 'lost_reports', 'claims', 'notifications'];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_tbl in array v_tables loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_tbl);
      end if;
    end loop;
  end if;
end $$;

insert into public.schema_migrations (version, description)
values ('003_fixes', 'Admin-only private clues table, self-claim guard, active-only role/user helpers, claim messages RPC, reference seeds & RPCs, Realtime publication')
on conflict (version) do update
  set description = excluded.description,
      applied_at = now();

COMMIT;

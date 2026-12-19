-- 20261220000400_soft_delete_antispam_phone_guard.sql
-- Adds:
--   1. Soft-delete / Restore / List Archived RPCs (public.biet_soft_delete_report,
--      public.biet_restore_report, public.biet_list_archived_reports)
--   2. Anti-spam & suspended-account INSERT triggers on found_items, lost_reports, claims
--   3. 1-click Admin/Owner Delete & Suspend RPC (public.biet_admin_delete_and_suspend)
--   4. Strict Indian mobile validation in public.biet_update_my_phone

-- 1a. Soft-Delete Report (sets report_status = 'ARCHIVED')
create or replace function public.biet_soft_delete_report(
  p_kind text,
  p_id text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor public.users;
  v_kind text := upper(btrim(coalesce(p_kind, '')));
  v_id text := nullif(btrim(coalesce(p_id, '')), '');
  v_is_admin boolean;
  v_found public.found_items;
  v_lost public.lost_reports;
  v_ref text;
begin
  v_actor := public.biet_require_active_profile();
  v_is_admin := v_actor.role_code in ('ADMIN', 'SYSTEM_OWNER');

  if v_id is null then
    raise exception 'Report ID is required.';
  end if;

  if v_kind = 'FOUND' then
    select * into v_found from public.found_items where id = v_id;
    if not found then
      raise exception 'Found report not found.';
    end if;
    if not v_is_admin then
      if v_found.finder_id is distinct from v_actor.id or v_found.custody_status <> 'AWAITING_DEPOSIT' then
        raise exception 'You can only delete your own pending found reports before deposit.';
      end if;
    end if;
    update public.found_items
       set report_status = 'ARCHIVED',
           updated_at = now()
     where id = v_id;
    v_ref := coalesce(v_found.physical_item_id, v_found.found_report_ref, v_id);

  elsif v_kind = 'LOST' then
    select * into v_lost from public.lost_reports where id = v_id;
    if not found then
      raise exception 'Lost report not found.';
    end if;
    if not v_is_admin and v_lost.reporter_id is distinct from v_actor.id then
      raise exception 'You can only delete your own lost reports.';
    end if;
    update public.lost_reports
       set report_status = 'ARCHIVED',
           updated_at = now()
     where id = v_id;
    v_ref := coalesce(v_lost.report_ref, v_id);

  else
    raise exception 'Invalid report kind (expected FOUND or LOST).';
  end if;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (
    v_actor.id,
    v_actor.auth_user_id,
    v_actor.full_name,
    'SOFT_DELETE_' || v_kind,
    v_ref,
    'Soft-deleted ' || v_kind || ' report ' || v_ref || ' (moved to Trash).'
  );

  return jsonb_build_object('ok', true, 'kind', v_kind, 'id', v_id, 'ref', v_ref, 'report_status', 'ARCHIVED');
end;
$function$;

-- 1b. Restore Archived Report (sets report_status = 'OPEN')
create or replace function public.biet_restore_report(
  p_kind text,
  p_id text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor public.users;
  v_kind text := upper(btrim(coalesce(p_kind, '')));
  v_id text := nullif(btrim(coalesce(p_id, '')), '');
  v_is_admin boolean;
  v_found public.found_items;
  v_lost public.lost_reports;
  v_ref text;
begin
  v_actor := public.biet_require_active_profile();
  v_is_admin := v_actor.role_code in ('ADMIN', 'SYSTEM_OWNER');

  if v_id is null then
    raise exception 'Report ID is required.';
  end if;

  if v_kind = 'FOUND' then
    select * into v_found from public.found_items where id = v_id;
    if not found then
      raise exception 'Found report not found.';
    end if;
    if not v_is_admin and v_found.finder_id is distinct from v_actor.id then
      raise exception 'Not authorized to restore this found report.';
    end if;
    update public.found_items
       set report_status = 'OPEN',
           updated_at = now()
     where id = v_id;
    v_ref := coalesce(v_found.physical_item_id, v_found.found_report_ref, v_id);

  elsif v_kind = 'LOST' then
    select * into v_lost from public.lost_reports where id = v_id;
    if not found then
      raise exception 'Lost report not found.';
    end if;
    if not v_is_admin and v_lost.reporter_id is distinct from v_actor.id then
      raise exception 'Not authorized to restore this lost report.';
    end if;
    update public.lost_reports
       set report_status = 'OPEN',
           updated_at = now()
     where id = v_id;
    v_ref := coalesce(v_lost.report_ref, v_id);

  else
    raise exception 'Invalid report kind (expected FOUND or LOST).';
  end if;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (
    v_actor.id,
    v_actor.auth_user_id,
    v_actor.full_name,
    'RESTORE_' || v_kind,
    v_ref,
    'Restored archived ' || v_kind || ' report ' || v_ref || ' back to OPEN.'
  );

  return jsonb_build_object('ok', true, 'kind', v_kind, 'id', v_id, 'ref', v_ref, 'report_status', 'OPEN');
end;
$function$;

-- 1c. List Archived Reports (Admin/Owner sees all; student sees only own)
create or replace function public.biet_list_archived_reports()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor public.users;
  v_is_admin boolean;
  v_found jsonb;
  v_lost jsonb;
begin
  v_actor := public.biet_require_active_profile();
  v_is_admin := v_actor.role_code in ('ADMIN', 'SYSTEM_OWNER');

  select coalesce(jsonb_agg(row_to_json(t) order by t.updated_at desc), '[]'::jsonb)
    into v_found
    from (
      select
        f.id,
        'FOUND'::text as kind,
        f.found_report_ref,
        f.physical_item_id,
        f.item_name,
        f.category_id,
        f.found_location_id,
        f.finder_id,
        f.public_description,
        f.photo_url,
        f.custody_status,
        f.report_status,
        f.found_at,
        f.created_at,
        f.updated_at
      from public.found_items f
      where f.report_status = 'ARCHIVED'
        and (v_is_admin or f.finder_id = v_actor.id)
    ) t;

  select coalesce(jsonb_agg(row_to_json(t) order by t.updated_at desc), '[]'::jsonb)
    into v_lost
    from (
      select
        l.id,
        'LOST'::text as kind,
        l.report_ref,
        l.item_name,
        l.category_id,
        l.last_seen_location_id,
        l.reporter_id,
        l.description,
        l.photo_url,
        l.report_status,
        l.lost_at,
        l.created_at,
        l.updated_at
      from public.lost_reports l
      where l.report_status = 'ARCHIVED'
        and (v_is_admin or l.reporter_id = v_actor.id)
    ) t;

  return jsonb_build_object('ok', true, 'found_items', v_found, 'lost_reports', v_lost);
end;
$function$;

-- 2. Anti-Spam & Suspended-User Triggers on found_items, lost_reports, claims
create or replace function public.biet_guard_report_antispam()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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

  select
    (select count(*) from public.found_items f
      where f.finder_id = v_user.id and f.created_at >= now() - interval '60 minutes')
    +
    (select count(*) from public.lost_reports l
      where l.reporter_id = v_user.id and l.created_at >= now() - interval '60 minutes')
  into v_recent_count;

  if v_recent_count >= 3 then
    raise exception 'Rate limit reached — please wait before posting another report.';
  end if;

  if tg_table_name = 'found_items' then
    select count(*) into v_open_awaiting
      from public.found_items f
     where f.finder_id = v_user.id
       and f.custody_status = 'AWAITING_DEPOSIT'
       and f.report_status <> 'ARCHIVED';
    if v_open_awaiting >= 5 then
      raise exception 'Rate limit reached — please wait before posting another report.';
    end if;
  end if;

  return new;
end;
$function$;

create or replace function public.biet_guard_active_claimant()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_status text;
begin
  if v_uid is null then
    return new;
  end if;
  select status into v_status
    from public.users
   where auth_user_id = v_uid
   limit 1;
  if v_status is null or v_status <> 'ACTIVE' then
    raise exception 'Account is suspended or inactive — cannot submit claims.';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_zz_biet_antispam_found on public.found_items;
create trigger trg_zz_biet_antispam_found
  before insert on public.found_items
  for each row execute function public.biet_guard_report_antispam();

drop trigger if exists trg_zz_biet_antispam_lost on public.lost_reports;
create trigger trg_zz_biet_antispam_lost
  before insert on public.lost_reports
  for each row execute function public.biet_guard_report_antispam();

drop trigger if exists trg_zz_biet_active_claim on public.claims;
create trigger trg_zz_biet_active_claim
  before insert on public.claims
  for each row execute function public.biet_guard_active_claimant();

-- 3. 1-Click Admin/Owner Delete & Suspend User RPC
create or replace function public.biet_admin_delete_and_suspend(
  p_kind text,
  p_id text,
  p_reason text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor public.users;
  v_kind text := upper(btrim(coalesce(p_kind, '')));
  v_id text := nullif(btrim(coalesce(p_id, '')), '');
  v_target_user_id text;
  v_target_user public.users;
  v_ref text;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Spam or abusive report');
begin
  v_actor := public.biet_require_active_profile();
  if v_actor.role_code not in ('ADMIN', 'SYSTEM_OWNER') then
    raise exception 'Admin or System Owner authority required.';
  end if;
  if v_id is null then
    raise exception 'Report ID is required.';
  end if;

  if v_kind = 'FOUND' then
    select finder_id, coalesce(physical_item_id, found_report_ref, id)
      into v_target_user_id, v_ref
      from public.found_items
     where id = v_id;
    if not found then
      raise exception 'Found report not found.';
    end if;
    update public.found_items
       set report_status = 'ARCHIVED',
           updated_at = now()
     where id = v_id;
  elsif v_kind = 'LOST' then
    select reporter_id, coalesce(report_ref, id)
      into v_target_user_id, v_ref
      from public.lost_reports
     where id = v_id;
    if not found then
      raise exception 'Lost report not found.';
    end if;
    update public.lost_reports
       set report_status = 'ARCHIVED',
           updated_at = now()
     where id = v_id;
  else
    raise exception 'Invalid report kind (expected FOUND or LOST).';
  end if;

  if v_target_user_id is null then
    raise exception 'No reporter profile linked to this report.';
  end if;

  select * into v_target_user from public.users where id = v_target_user_id;
  if not found then
    raise exception 'Reporter user record not found.';
  end if;
  if v_target_user.role_code = 'SYSTEM_OWNER' then
    raise exception 'System Owner accounts cannot be suspended.';
  end if;

  update public.users
     set status = 'SUSPENDED',
         updated_at = now()
   where id = v_target_user.id;

  delete from public.push_subscriptions where user_id = v_target_user.id;

  insert into public.admin_logs (actor_id, actor_auth_uid, actor_name, action_type, target_ref, detail)
  values (
    v_actor.id,
    v_actor.auth_user_id,
    v_actor.full_name,
    'DELETE_AND_SUSPEND',
    v_ref,
    'Archived ' || v_kind || ' ' || v_ref || ' and suspended user ' || v_target_user.institutional_id || '. Reason: ' || v_reason
  );

  return jsonb_build_object(
    'ok', true,
    'kind', v_kind,
    'id', v_id,
    'ref', v_ref,
    'suspended_user_id', v_target_user.id
  );
end;
$function$;

-- 4. Strict Indian Mobile Validation in biet_update_my_phone
create or replace function public.biet_update_my_phone(p_phone text)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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

  if v_clean !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.';
  end if;

  if v_clean ~ '^(\d)\1{9}$'
     or v_clean in ('1234567890', '9876543210', '6789012345', '9012345678') then
    raise exception 'Please enter a real mobile number (repeating or sequential numbers are not allowed).';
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
$function$;

-- Strict execute grants (authenticated only; revoke public & anon)
revoke all on function public.biet_soft_delete_report(text, text) from public, anon;
grant execute on function public.biet_soft_delete_report(text, text) to authenticated;

revoke all on function public.biet_restore_report(text, text) from public, anon;
grant execute on function public.biet_restore_report(text, text) to authenticated;

revoke all on function public.biet_list_archived_reports() from public, anon;
grant execute on function public.biet_list_archived_reports() to authenticated;

revoke all on function public.biet_admin_delete_and_suspend(text, text, text) from public, anon;
grant execute on function public.biet_admin_delete_and_suspend(text, text, text) to authenticated;

revoke all on function public.biet_update_my_phone(text) from public, anon;
grant execute on function public.biet_update_my_phone(text) to authenticated;

revoke all on function public.biet_guard_report_antispam() from public, anon, authenticated;
revoke all on function public.biet_guard_active_claimant() from public, anon, authenticated;

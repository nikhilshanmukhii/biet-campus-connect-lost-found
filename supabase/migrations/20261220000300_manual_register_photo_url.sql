-- Add optional p_photo_url parameter to public.biet_admin_manual_register_item
-- Removes the legacy 11-arg overload so PostgREST/RPC resolution stays unambiguous.

drop function if exists public.biet_admin_manual_register_item(
  text, text, text, text, text, text, text, text, text, text, text
);

create or replace function public.biet_admin_manual_register_item(
  p_item_id text,
  p_physical_item_id text,
  p_item_name text,
  p_category_id text,
  p_found_location_id text,
  p_storage_location_id text,
  p_public_description text,
  p_depositor_name text default null::text,
  p_depositor_contact text default null::text,
  p_clue_label text default null::text,
  p_clue_detail text default null::text,
  p_photo_url text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor public.users;
  v_id text;
  v_tag text;
  v_ref text;
  v_photo_url text;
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

  v_photo_url := nullif(btrim(coalesce(p_photo_url, '')), '');
  if v_photo_url is not null and v_photo_url ~* '^(data:|javascript:|vbscript:)' then
    raise exception 'Invalid photo URL format; upload through validated storage.';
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
    photo_url,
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
    v_photo_url,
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

  return jsonb_build_object('ok', true, 'id', v_id, 'physical_item_id', v_tag, 'found_report_ref', v_ref, 'photo_url', v_photo_url);
end;
$function$;

revoke all on function public.biet_admin_manual_register_item(
  text, text, text, text, text, text, text, text, text, text, text, text
) from public, anon;

grant execute on function public.biet_admin_manual_register_item(
  text, text, text, text, text, text, text, text, text, text, text, text
) to authenticated;

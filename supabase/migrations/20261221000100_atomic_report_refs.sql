-- Forward migration: Atomic report reference sequences for found_items (FND-YYYY-XXXXX)
-- and lost_reports (LST-YYYY-XXXXX) so client STATE.seq resets can never cause 23505 collisions.
-- Preserves all existing rows, RLS policies, and anti-spam triggers untouched.

-- 1) Create atomic sequences initialized safely past any existing row numbers
create sequence if not exists public.biet_found_ref_seq start with 1 increment by 1 no cycle;
create sequence if not exists public.biet_lost_ref_seq  start with 1 increment by 1 no cycle;

do $$
declare
  v_max_fnd bigint;
  v_max_lst bigint;
begin
  select coalesce(max((regexp_match(found_report_ref, '([0-9]+)$'))[1]::bigint), 0)
    into v_max_fnd
    from public.found_items;
  select coalesce(max((regexp_match(report_ref, '([0-9]+)$'))[1]::bigint), 0)
    into v_max_lst
    from public.lost_reports;

  perform setval('public.biet_found_ref_seq', greatest(v_max_fnd, 20), true);
  perform setval('public.biet_lost_ref_seq',  greatest(v_max_lst, 10), true);
end;
$$;

-- 2) Helper RPC to allocate next unique reference atomically
create or replace function public.biet_next_report_ref(p_prefix text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_clean text := upper(trim(coalesce(p_prefix, '')));
  v_year text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY');
  v_next bigint;
  v_ref text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if v_clean = 'FND' then
    loop
      v_next := nextval('public.biet_found_ref_seq');
      v_ref := 'FND-' || v_year || '-' || lpad(v_next::text, 5, '0');
      exit when not exists (select 1 from public.found_items where found_report_ref = v_ref);
    end loop;
    return v_ref;
  elsif v_clean = 'LST' then
    loop
      v_next := nextval('public.biet_lost_ref_seq');
      v_ref := 'LST-' || v_year || '-' || lpad(v_next::text, 5, '0');
      exit when not exists (select 1 from public.lost_reports where report_ref = v_ref);
    end loop;
    return v_ref;
  else
    raise exception 'Unsupported report prefix: %', v_clean;
  end if;
end;
$$;

revoke all on function public.biet_next_report_ref(text) from public, anon;
grant execute on function public.biet_next_report_ref(text) to authenticated;

-- 3) Guard BEFORE INSERT triggers so even stale/cached clients (e.g. FND-2026-00005)
--    automatically receive the next unique server-generated ref instead of failing 23505.
create or replace function public.biet_bind_found_item_identity()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_prof public.users;
  v_year text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY');
  v_next bigint;
  v_ref  text;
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
    if new.found_report_ref is null
       or trim(new.found_report_ref) = ''
       or exists (select 1 from public.found_items f where f.found_report_ref = new.found_report_ref) then
      loop
        v_next := nextval('public.biet_found_ref_seq');
        v_ref := 'FND-' || v_year || '-' || lpad(v_next::text, 5, '0');
        exit when not exists (select 1 from public.found_items f where f.found_report_ref = v_ref);
      end loop;
      new.found_report_ref := v_ref;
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
$function$;

create or replace function public.biet_bind_lost_report_identity()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_prof public.users;
  v_year text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY');
  v_next bigint;
  v_ref  text;
begin
  if tg_op = 'INSERT' then
    v_prof := public.biet_require_active_profile();
    new.reporter_auth_uid := auth.uid();
    new.reporter_id := v_prof.id;
    new.report_status := 'OPEN';
    if new.report_ref is null
       or trim(new.report_ref) = ''
       or exists (select 1 from public.lost_reports l where l.report_ref = new.report_ref) then
      loop
        v_next := nextval('public.biet_lost_ref_seq');
        v_ref := 'LST-' || v_year || '-' || lpad(v_next::text, 5, '0');
        exit when not exists (select 1 from public.lost_reports l where l.report_ref = v_ref);
      end loop;
      new.report_ref := v_ref;
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.reporter_id is distinct from old.reporter_id or new.reporter_auth_uid is distinct from old.reporter_auth_uid then
      raise exception 'Ownership identity of lost_reports cannot be reassigned';
    end if;
    return new;
  end if;
  return new;
end;
$function$;

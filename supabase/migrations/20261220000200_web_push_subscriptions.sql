-- Forward migration: Web Push subscriptions table with strict per-user RLS
-- Preserves all earlier migrations untouched.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.users(id) on delete cascade,
  auth_uid uuid not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent_short text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user_id
  on public.push_subscriptions (user_id);

create index if not exists idx_push_subscriptions_auth_uid
  on public.push_subscriptions (auth_uid);

alter table public.push_subscriptions enable row level security;

revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

drop policy if exists "push_subs_select_self" on public.push_subscriptions;
create policy "push_subs_select_self"
  on public.push_subscriptions
  for select
  to authenticated
  using (auth_uid = auth.uid());

drop policy if exists "push_subs_insert_self" on public.push_subscriptions;
create policy "push_subs_insert_self"
  on public.push_subscriptions
  for insert
  to authenticated
  with check (auth_uid = auth.uid() and user_id = public.biet_current_user_id());

drop policy if exists "push_subs_update_self" on public.push_subscriptions;
create policy "push_subs_update_self"
  on public.push_subscriptions
  for update
  to authenticated
  using (auth_uid = auth.uid())
  with check (auth_uid = auth.uid() and user_id = public.biet_current_user_id());

drop policy if exists "push_subs_delete_self" on public.push_subscriptions;
create policy "push_subs_delete_self"
  on public.push_subscriptions
  for delete
  to authenticated
  using (auth_uid = auth.uid());

-- =========================================================================
-- Lifelogs — Supabase schema for account sync
-- Run this once in your Supabase project: Dashboard → SQL Editor → New query
-- → paste everything → Run. Safe to re-run.
-- =========================================================================

-- One row per synced item (a tracker, a single day's entry, or settings).
-- Small rows keep sync conflict-friendly: editing Monday's water on your phone
-- never overwrites Tuesday's run logged on your laptop.
create table if not exists public.pulse_items (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text        not null check (kind in ('tracker', 'entry', 'settings', 'task')),
  key        text        not null,
  data       jsonb,
  deleted    boolean     not null default false,   -- tombstone so deletions sync too
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);

create index if not exists pulse_items_user_updated_idx
  on public.pulse_items (user_id, updated_at);

-- Server-side timestamp on every write: devices pull "everything changed since X".
create or replace function public.pulse_items_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists pulse_items_touch on public.pulse_items;
create trigger pulse_items_touch
  before insert or update on public.pulse_items
  for each row execute function public.pulse_items_touch();

-- Row Level Security: every user can only ever see and change their own rows.
alter table public.pulse_items enable row level security;

drop policy if exists "pulse_items_select_own" on public.pulse_items;
drop policy if exists "pulse_items_insert_own" on public.pulse_items;
drop policy if exists "pulse_items_update_own" on public.pulse_items;
drop policy if exists "pulse_items_delete_own" on public.pulse_items;

create policy "pulse_items_select_own" on public.pulse_items
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "pulse_items_insert_own" on public.pulse_items
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pulse_items_update_own" on public.pulse_items
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pulse_items_delete_own" on public.pulse_items
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Only signed-in users may use the table through the API (RLS still applies).
revoke all on public.pulse_items from anon;
grant select, insert, update, delete on public.pulse_items to authenticated;

-- Live updates: changes made on one device are pushed to your other devices instantly.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pulse_items'
  ) then
    alter publication supabase_realtime add table public.pulse_items;
  end if;
end;
$$;

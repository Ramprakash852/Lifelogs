-- =============================================================================
-- Lifelogs — reminders (run in Supabase → SQL Editor)
--
-- Part 1 creates the tables for push subscriptions and to-do reminders, and
--        lets the sync table store to-do tasks.
-- Part 2 schedules the reminder job every minute.
--   First time only: before running Part 2, replace PASTE_REMINDER_CRON_SECRET_HERE
--   with the REMINDER_CRON_SECRET value from your local .secrets/push-secrets.txt file.
--   If you already ran this file before, you can re-run it as-is: the saved
--   secret is kept (the placeholder is only used when no secret exists yet).
-- Safe to re-run.
-- =============================================================================

-- ---------- Part 1: subscriptions table ----------
create table if not exists public.lifelogs_push (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint     text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh       text not null check (length(p256dh) between 80 and 100),
  auth         text not null check (length(auth) between 16 and 40),
  remind_at    time not null default '20:00',
  tz           text not null default 'UTC' check (length(tz) <= 64),
  last_sent_on date,
  daily        boolean not null default true,      -- false = device only gets to-do reminders
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.lifelogs_push add column if not exists daily boolean not null default true;
create index if not exists lifelogs_push_user_idx on public.lifelogs_push (user_id);

create or replace function public.lifelogs_push_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists lifelogs_push_touch on public.lifelogs_push;
create trigger lifelogs_push_touch before update on public.lifelogs_push
  for each row execute function public.lifelogs_push_touch();

alter table public.lifelogs_push enable row level security;
drop policy if exists "push: read own"   on public.lifelogs_push;
drop policy if exists "push: insert own" on public.lifelogs_push;
drop policy if exists "push: update own" on public.lifelogs_push;
drop policy if exists "push: delete own" on public.lifelogs_push;
create policy "push: read own"   on public.lifelogs_push for select to authenticated using ((select auth.uid()) = user_id);
create policy "push: insert own" on public.lifelogs_push for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "push: update own" on public.lifelogs_push for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "push: delete own" on public.lifelogs_push for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.lifelogs_push from anon;
grant select, insert, update, delete on public.lifelogs_push to authenticated;

-- ---------- Part 1b: to-do tasks ----------
-- Let the sync table store tasks (kind = 'task').
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.pulse_items'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%kind%tracker%'
  loop
    execute format('alter table public.pulse_items drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.pulse_items add constraint pulse_items_kind_check
  check (kind in ('tracker', 'entry', 'settings', 'task'));
-- Fast lookup of due task reminders.
create index if not exists pulse_items_task_remind_idx
  on public.pulse_items ((data->>'remindAt')) where kind = 'task' and deleted = false;

-- Which task reminders were already sent (so each goes out once). Only the reminder function uses it.
create table if not exists public.lifelogs_task_sent (
  user_id   uuid not null references auth.users (id) on delete cascade,
  task_key  text not null check (length(task_key) <= 64),
  remind_at text not null check (length(remind_at) <= 40),
  sent_at   timestamptz not null default now(),
  primary key (user_id, task_key, remind_at)
);
create index if not exists lifelogs_task_sent_at_idx on public.lifelogs_task_sent (sent_at);
alter table public.lifelogs_task_sent enable row level security;   -- no policies: app users can't read or write it
revoke all on public.lifelogs_task_sent from anon, authenticated;

-- ---------- Part 2: run the reminder function every minute ----------
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Store the project URL and the shared cron secret in Vault (encrypted at rest).
select vault.create_secret('https://uspmnftalvpjjfexnccc.supabase.co', 'lifelogs_project_url')
where not exists (select 1 from vault.secrets where name = 'lifelogs_project_url');
select vault.create_secret('PASTE_REMINDER_CRON_SECRET_HERE', 'lifelogs_reminder_secret')
where not exists (select 1 from vault.secrets where name = 'lifelogs_reminder_secret');

select cron.unschedule('lifelogs-reminders') where exists (select 1 from cron.job where jobname = 'lifelogs-reminders');
select cron.schedule(
  'lifelogs-reminders',
  '* * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'lifelogs_project_url') || '/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'lifelogs_reminder_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
  $$
);

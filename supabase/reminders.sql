-- =============================================================================
-- Lifelogs — daily reminders (run once in Supabase → SQL Editor)
--
-- Part 1 creates the table that stores each device's push subscription.
-- Part 2 schedules the reminder job every 10 minutes.
--   Before running Part 2, replace PASTE_REMINDER_CRON_SECRET_HERE with the
--   REMINDER_CRON_SECRET value from your local .secrets/push-secrets.txt file.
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
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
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

-- ---------- Part 2: run the reminder function every 10 minutes ----------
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
  '*/10 * * * *',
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

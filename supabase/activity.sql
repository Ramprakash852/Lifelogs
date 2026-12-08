-- =============================================================================
-- Lifelogs — trackers that update from LeetCode / Codeforces
-- (run in Supabase → SQL Editor after reminders.sql; safe to re-run)
--
-- Part 1 creates a small table where the activity-sync function remembers
--        what it last checked for each linked tracker.
-- Part 2 runs the activity-sync function every 15 minutes. It reuses the
--        project URL and cron secret that reminders.sql already saved in Vault,
--        so there is nothing to paste.
-- =============================================================================

-- ---------- Part 1: check state per linked tracker ----------
create table if not exists public.lifelogs_links (
  user_id     uuid not null references auth.users (id) on delete cascade,
  tracker_id  text not null check (length(tracker_id) <= 64),
  link_key    text not null check (length(link_key) <= 120),   -- e.g. leetcode:username
  mark        bigint,                                          -- newest solve already processed (unix seconds)
  checked_at  timestamptz,
  ok          boolean not null default true,
  error       text check (length(error) <= 200),
  active_days integer not null default 0,
  primary key (user_id, tracker_id)
);
alter table public.lifelogs_links enable row level security;   -- no policies: only the function uses it
revoke all on public.lifelogs_links from anon, authenticated;

-- Fast lookup of linked trackers.
create index if not exists pulse_items_linked_idx
  on public.pulse_items (user_id) where kind = 'tracker' and deleted = false and (data->'link') is not null;

-- ---------- Part 2: run the activity sync every 15 minutes ----------
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('lifelogs-activity') where exists (select 1 from cron.job where jobname = 'lifelogs-activity');
select cron.schedule(
  'lifelogs-activity',
  '*/15 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'lifelogs_project_url') || '/functions/v1/activity-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'lifelogs_reminder_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

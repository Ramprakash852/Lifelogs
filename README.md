# Lifelogs — Personal Tracker

A private, customizable personal tracker that runs on **any device** (phone, tablet, laptop, desktop) as an installable, offline-capable web app. There's no build step.

Use it on a single device with no account at all, or **sign in to sync across all your devices**: log water on your phone and your laptop updates within a second.

## Features

- **6 tracker types:** Habit (done/not done), Counter (with a daily goal), Duration (minutes), Measure (weight, steps…), Rating (1–5 mood/energy), Journal (notes)
- **Fully customizable:** name, emoji icon, color, goal, unit, step size, and schedule (e.g. weekdays only; rest days never break streaks)
- **Today dashboard:** progress ring, week strip, quick +/- controls, streaks, last-7-days dots, confetti when you finish everything
- **Insights:** completion rate vs. the previous period, perfect days, streaks, completion by tracker, a GitHub-style year heatmap, trend charts, day-of-week patterns, and a data-table view (7D / 30D / 90D / 1Y)
- **Smart insights:** a daily message on Today, a written summary on Insights and a write-up for each tracker, all generated on-device from your own data (nothing is sent anywhere) and revealed with a typing effect
- **Built-in timer:** start a timer on any duration tracker; it keeps counting if you close the app and logs the minutes when you stop
- **To-do list:** quick one-off tasks on the Today screen, each with its own optional reminder. Ticked tasks clear away the next day
- **Auto-update from LeetCode, Codeforces, CodeChef or GeeksforGeeks:** link a habit or counter tracker to your public profile and each day you get an accepted solve is filled in for you, including up to a year of history. Signed in, it updates in the background about once an hour (see *Set up auto-update*)
- **Reminders:** an optional daily nudge at your chosen time (only when something is still left to log), plus per-task reminders. With an account they arrive even when Lifelogs is closed (see *Set up reminders*); without one, Lifelogs reminds you while it's open
- **Personalization:** light/dark/auto theme, 8 accent colors, comfortable/compact density, week start day, toggles for the daily insight, celebrations and haptics
- **Accounts & live sync (optional):** email/password (or Google) sign-in through Supabase. Changes on one device show up on your others in real time. It keeps working offline and catches up when you reconnect.
- **Your data:** JSON backup/restore (move between devices), CSV export for Excel/Sheets, erase
- **16 one-tap templates**, drag-and-drop reordering (mouse, touch or arrow keys), archive, delete with undo
- **Keyboard shortcuts:** `1-4` switch pages, `←/→` change day, `T` today, `N` new tracker, `D` dark mode, `?` help

## Run it

**Quickest:** double-click `index.html`. Everything works except offline install.

**As an installable app (recommended):** serve the folder over HTTP:

```bash
python -m http.server 5173      # or: npx serve .
```

Then open http://localhost:5173 and use the browser's **Install** button (or *Settings → Install*).

## Set up accounts & sync (Supabase, free tier)

You only do this once (about 10 minutes). Every device then just signs in.

1. **Create a project:** go to https://supabase.com, sign up, and click **New project**. Pick any name and a database password, and choose the region closest to you.
2. **Create the database table:** in the dashboard open **SQL Editor → New query**, paste the whole of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**. It creates one table, locks it so each account can only read and write its own rows (Row Level Security), and enables live updates.
3. **Copy your keys into `js/config.js`:** click **Connect** at the top of the dashboard (or go to **Project Settings → API Keys**) and copy:
   - the **Project URL** into `supabaseUrl`
   - the **Publishable key** (`sb_publishable_…`), or the legacy **anon** key, into `supabaseKey`

   Both are meant to be public. **Never** paste the `service_role` or secret key.
4. **Allow your app's address** under **Authentication → URL Configuration**:
   - **Site URL:** where you host Lifelogs, e.g. `https://my-lifelogs.netlify.app`
   - **Redirect URLs:** add the same URL plus `http://localhost:5173/**` for local testing

   This is where the confirm-email and password-reset links send people.
5. **Email confirmation (your choice):** new accounts must confirm their email by default. Supabase's built-in mailer allows only a few emails per hour, which is fine for personal use. To skip confirmation, turn off **Confirm email** under **Authentication → Sign In / Providers → Email**.
6. **Optional, Google sign-in:** enable **Google** under **Authentication → Sign In / Providers** (it needs a Google Cloud OAuth client; Supabase links to the steps), then set `googleSignIn: true` in `js/config.js`.
7. **Deploy and sign in:** host the folder (see below), open it on each device, and go to **Settings → Account & sync → Create account / Sign in**.

### How sync behaves

- **Local-first.** Every tap saves instantly on the device; sync happens in the background. With no connection the status shows **Offline**, and your changes upload automatically when you're back online.
- **Live.** Devices that are open receive changes from your other devices in real time.
- **Conflicts are per item.** Each tracker and each day's entry syncs on its own, so editing Monday on your phone never overwrites Tuesday on your laptop. If the *same* item is edited on two devices while offline, the last one to sync wins.
- **Synced:** trackers, entries, and your name, accent color, week start, daily-insight and celebration settings. **Per-device:** theme (light/dark), density and haptics.
- **First sign-in on a device that already has data:** Lifelogs asks whether to **merge** both or **use the account's data**.
- **Signing out** removes the data from that device by default (good for shared devices); it stays safe in your account. Unsynced changes are flagged before you sign out.
- **Erase all data** affects the account on every device while you're signed in, and Lifelogs warns you before doing it.
- Free Supabase projects may be paused after a long period of inactivity; you can restore yours from the dashboard.

## Use it on your phone

Installing a PWA requires HTTPS (or localhost). The easiest options are free static hosts:

- **Netlify Drop:** drag this folder onto https://app.netlify.com/drop
- **GitHub Pages / Cloudflare Pages / Vercel:** push the folder and deploy as a static site

Open the URL on your phone, then:
- **iPhone/iPad (Safari):** Share → *Add to Home Screen*
- **Android (Chrome):** menu → *Install app*

Sign in with the same account on each device to keep them in sync. Without an account, each device keeps its own data and you can move it with *Settings → Export JSON / Import*.

## Project structure

```
index.html            App shell
css/styles.css        Design tokens (light/dark), layout, components
js/config.js          Your Supabase URL + publishable key (leave empty for offline-only)
js/vendor/supabase.js supabase-js v2.120.0 browser build (bundled so the app shell works offline)
js/store.js           Data model, localStorage persistence, streak & stats logic, templates
js/sync.js            Accounts + sync engine (local-first, per-item merge, realtime)
js/charts.js          Dependency-free SVG charts (heatmap, columns, line, sparkline, ring)
js/app.js             Views, interactions, editor, settings, PWA wiring
supabase/schema.sql   Database table, security policies and realtime setup (run once)
supabase/reminders.sql  Reminders + to-do tables and the every-minute job
supabase/activity.sql   Auto-update state table and the every-15-minutes job
supabase/functions/   Edge Functions: send-reminders, activity-sync
sw.js                 Service worker (network-first, works offline)
manifest.webmanifest  Install metadata, icons, app shortcuts
icons/                App icons (SVG + PNG + maskable + Apple touch)
```

**Updating:** after editing any file, bump `VERSION` in `sw.js` so installed copies refresh their offline cache.

**Adding a template:** append to `Store.TEMPLATES` in `js/store.js`.

## Set up reminders (optional)

Reminders are sent by a small Supabase Edge Function that runs every minute. One-time setup:

1. **Keys.** `js/config.js` holds the public push key (`vapidPublicKey`). The matching private key and a scheduler password are in your local `.secrets/push-secrets.txt` (never committed).
2. **Secrets.** Supabase → Edge Functions → Secrets: add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `REMINDER_CRON_SECRET` from that file. Optionally add `VAPID_SUBJECT` = `mailto:you@example.com`.
3. **Function.** Supabase → Edge Functions → Deploy a new function → Via editor. Name it `send-reminders`, paste `supabase/functions/send-reminders/index.ts`, deploy. Then open the function's settings and turn **off** "Verify JWT" (the function checks its own callers).
   With the CLI instead: `supabase functions deploy send-reminders --no-verify-jwt`.
4. **Database.** Open `supabase/reminders.sql`, replace `PASTE_REMINDER_CRON_SECRET_HERE` with your `REMINDER_CRON_SECRET`, and run it in the SQL Editor.
   Already set up before the to-do list existed? Re-run the file unchanged (the saved secret is kept) and redeploy the function. Until then, tasks stay on each device and don't sync.
5. **Try it.** Add a task on Today, tap its 🔔 and choose a time a few minutes ahead. The reminder arrives within a minute of that time, even with Lifelogs closed. On iPhone, add Lifelogs to the Home Screen first.

## Set up auto-update from coding sites (optional)

A second Edge Function reads public profile activity and fills in linked trackers. Set up reminders first (this reuses its saved scheduler secret), then:

1. **Function.** Supabase → Edge Functions → Deploy a new function → Via editor. Name it `activity-sync`, paste `supabase/functions/activity-sync/index.ts`, deploy, and turn **off** "Verify JWT".
   With the CLI instead: `supabase functions deploy activity-sync --no-verify-jwt`.
2. **Database.** Run `supabase/activity.sql` in the SQL Editor as-is (nothing to paste).
3. **Try it.** Edit a Habit or Counter tracker → *Update automatically* → choose LeetCode, Codeforces, CodeChef or GeeksforGeeks and enter your username (or paste your profile link) → Save.

How it behaves:
- A day counts when it has at least one **accepted** solve. Habits get ticked; counters get the number of problems solved that day (never lowered).
- It only adds. A day you un-tick stays un-ticked unless you solve something new that day.
- Signed in: checked about once an hour in the background (and right away when Lifelogs opens). Signed out: checked when Lifelogs opens.
- Days follow each site's own calendar so they match its heatmap: LeetCode = midnight UTC (5:30 AM in India); CodeChef and GeeksforGeeks = India time; Codeforces = your own time zone.
- Only Codeforces has an official API. For the others Lifelogs reads the same public data their profile pages show, so a site change can break it (the tracker then shows ⚠).
  - LeetCode: exact times for your last 20 accepted solves; older history comes from its activity calendar (counts any submission).
  - CodeChef: recent submissions with verdicts; older history comes from its activity calendar (counts any submission). CodeChef limits how fast it can be read, so a check can occasionally fail and is retried the next hour.
  - GeeksforGeeks: each solved problem counts once, on the day you first solved it (re-solving an old problem doesn't add a day).
- Cost: about 2,900 function runs a month, well inside the free plan.


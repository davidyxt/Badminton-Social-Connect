# Deployment

Getting the backend and both apps running in production. Nothing deploys
automatically: there's no CI, and a Git push changes nothing hosted.
Local development is in [SETUP.md](SETUP.md).

Commands below use `<project-ref>` for your Supabase project's id: the
part before `.supabase.co` in its URL (Dashboard → Project Settings →
General). Replace it everywhere.

## Contents

1. [Create the Supabase project](#1-create-the-supabase-project)
2. [Connect the CLI](#2-connect-the-cli)
3. [Push the schema](#3-push-the-schema)
4. [Load reference data](#4-load-reference-data)
5. [Auth settings](#5-auth-settings)
6. [Edge Functions and secrets](#6-edge-functions-and-secrets)
7. [Vault entries](#7-vault-entries)
8. [Email](#8-email)
9. [Host the player app](#9-host-the-player-app)
10. [Host the admin console](#10-host-the-admin-console)
11. [Smoke test](#11-smoke-test)

Also: [Before real users](#before-real-users) · [Day to day](#day-to-day) · [Troubleshooting](#troubleshooting)

## What you need

- A Supabase account (the free plan is enough to start; session limits and
  daily backups need a paid plan)
- `psql` and Docker (or add `--use-api` to `functions deploy`)
- A Resend account and a domain you can add DNS records to (for email)
- Hosting for two web apps (for example Vercel)

Run every command from the repo root, on the branch you're deploying.

## 1. Create the Supabase project

In the [Supabase dashboard](https://supabase.com/dashboard), create a new
project. Pick a region near the users (Sydney for Australia) and save the
**database password** in the team's password manager; you need it for
`link` and for loading data.

For staging and production, create two projects and run these steps for each.

## 2. Connect the CLI

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --dry-run           # lists every migration it would apply
```

The link is stored in `supabase/.temp/`, which is gitignored. On a project
that already has migrations, also run `npx supabase migration list --linked`
first: if it has migrations that aren't in the repo, stop and find out why.
Never rename or edit a migration that's been applied.

## 3. Push the schema

```bash
npx supabase db push
```

This creates every table, policy, function, trigger, scheduled job and the
`avatars` storage bucket. It loads **no data**.

## 4. Load reference data

`db push` never runs seeds, and `--include-seed` would also load the **test
data**, so load the production seeds by hand. Get the connection string from
Dashboard → **Connect** → Session pooler:

```bash
DB="postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres"
psql "$DB" -f supabase/seeds/production/01_states.sql
psql "$DB" -f supabase/seeds/production/02_suburbs.sql
psql "$DB" -f supabase/seeds/production/03_venues.sql
```

Safe to rerun. Expect 8 states, 18,087 suburbs and 142 venues. **Never** load
`supabase/seeds/dev/`.

## 5. Auth settings

Set these in the dashboard. **Don't** run `npx supabase config push`:
`config.toml` holds local values (localhost URLs, no SMTP) and would overwrite
them.

| Dashboard → Authentication → | Set |
|---|---|
| URL Configuration | **Site URL:** the player app's production URL. **Redirect URLs:** for each app domain, `/auth/callback`, `/auth/confirmed` and `/reset-password`. Previews can use a wildcard such as `https://*.vercel.app/**` |
| Sign In / Providers → Email | Confirm email on; minimum password length 8; lowercase, uppercase and digits |
| Sign In / Providers → Google | On, with the client id and secret. In Google Cloud, add `https://<project-ref>.supabase.co/auth/v1/callback` as a redirect URI |
| Emails → Templates | Paste `supabase/templates/confirmation.html` (Confirm signup) and `recovery.html` (Reset password), with the subjects from `config.toml` |
| Emails → SMTP Settings | See [step 8](#8-email). The built-in sender only allows a few emails an hour |
| Rate Limits | Defaults are fine; raise the email limit once SMTP is set |
| Sessions | 720 h time-box, 168 h inactivity (paid plan only; the app enforces 7 days idle itself) |
| Attack Protection | CAPTCHA, when the team turns it on: Cloudflare Turnstile secret key here, site key in `VITE_TURNSTILE_SITE_KEY` |

## 6. Edge Functions and secrets

Make two long random secrets (`openssl rand -hex 32`, twice) and put the real
values in `supabase/functions/.env` (gitignored):

```bash
EMAIL_WEBHOOK_SECRET=<secret 1>
GEOCODE_WEBHOOK_SECRET=<secret 2>
RESEND_API_KEY=<from Resend; empty = dry run, nothing sent>
EMAIL_FROM="Badminton Social Connect <noreply@<your verified domain>>"
APP_URL=https://<player app domain>
ADMIN_ALLOWED_ORIGINS=https://<admin domain>,https://<player app domain>
```

```bash
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy send-email-notification
npx supabase functions deploy geocode-venues
npx supabase functions deploy admin-api
```

`config.toml` sets `verify_jwt = false` for the two workers (they check their
secret instead); `admin-api` keeps JWT checks.

## 7. Vault entries

The database finds the two worker functions through Vault. In the SQL Editor,
with the secrets from step 6:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-email-notification', 'email_webhook_url');
select vault.create_secret('<secret 1>', 'email_webhook_secret');
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/geocode-venues', 'geocode_function_url');
select vault.create_secret('<secret 2>', 'geocode_function_secret');
```

Until these exist, no notification emails are sent and new venues get no
pins. Nothing else is affected.

Check the scheduled jobs exist: `select jobname, schedule, active from cron.job;`
should show `refresh-reliability`, `geocode-venues`, `expire-pending-results`
and `rate-confirmed-results`.

## 8. Email

Two kinds, both through [Resend](https://resend.com):

| Kind | Sent by | Configure |
|---|---|---|
| Account emails (verify email, reset password) | Supabase Auth, over SMTP | Dashboard → Authentication → Emails → SMTP Settings |
| Notification emails ("alice accepted your request") | The `send-email-notification` function | Steps 6 and 7 |

1. **Resend:** use a shared team account. Add a sending domain (a subdomain
   such as `mail.<domain>` keeps the main domain's email unaffected), add the
   SPF and DKIM records it shows, and wait for **Verified**. Create an API key
   with sending access to that domain and keep it in the team's password
   manager.
2. **SMTP:** host `smtp.resend.com`, port `465`, username `resend`, password =
   the API key, sender on the verified domain.
3. **Notifications:** set `RESEND_API_KEY` and `EMAIL_FROM` (on the verified
   domain) in step 6.

To stop notification emails, delete the `email_webhook_url` Vault entry. To
keep the calls but stop sending, `npx supabase secrets unset RESEND_API_KEY`.

## 9. Host the player app

A static single-page app. Settings, for example on Vercel:

| Setting | Value |
|---|---|
| Root directory | `frontend` |
| Build | `npm ci && npm run build` |
| Output | `dist` |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Dashboard → Project Settings → API: the anon / publishable key. **Never** the service-role key |
| `VITE_TURNSTILE_SITE_KEY` | Only when CAPTCHA is on |

**The host must serve `index.html` for every path** (an SPA rewrite).
Otherwise links from emails (`/auth/confirmed`, `/reset-password`), Google's
return to `/auth/callback`, and any page refresh give 404. For Vercel this is
already in the repo as `frontend/vercel.json`. On another host, add its
equivalent (for example, a Netlify `_redirects` line `/* /index.html 200`).

Then add the domain to the redirect URLs (step 5) and `ADMIN_ALLOWED_ORIGINS`
(step 6).

## 10. Host the admin console

A Next.js app: root directory `admin`, build `npm ci && npm run build`, start
`npm run start` on a Node host (Vercel needs no start command).

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_ADMIN_DATA_SOURCE` | `api` (anything else shows mock data) |
| `NEXT_PUBLIC_SUPABASE_URL` | Same project as above |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Its anon key |

These are baked in at build time; changing them needs a rebuild. Add the
console's exact origin to `ADMIN_ALLOWED_ORIGINS` (step 6). Make admins by
setting `app_metadata.role = "admin"` on their account (Dashboard →
Authentication → Users); there's no admin sign-up.

## 11. Smoke test

- [ ] Sign up with a real email: the confirmation email arrives and its link works. An under-18 date of birth is refused
- [ ] Sign in with Google: you land on `/complete-registration`, then the app
- [ ] Refresh a deep page such as `/find`: it loads (SPA rewrite works)
- [ ] Post a game; a second account finds it, requests, gets accepted. Both get a notification and an email
- [ ] Record a result as one player and confirm it as the other
- [ ] Upload, replace and remove a profile picture
- [ ] Block and report from a profile
- [ ] Add a venue without coordinates (SQL): within a few minutes it has a pin
- [ ] Admin console: "Live API" with real data; a non-admin account is refused
- [ ] Next morning: ratings updated, and `select * from cron.job_run_details order by start_time desc limit 10;` shows the jobs running

## Before real users

| Item | Status |
|---|---|
| Permission to use BadmintonHub's venue list (or an official list from Badminton Victoria) | Needed |
| Credits: "© GeoNames (CC BY 4.0)" for suburbs, "© OpenStreetMap contributors" on geocoded venues | Needed in the app |
| Terms of use and privacy pages, with version labels (`frontend/src/config/legal.js`) | Needed |
| Custom SMTP and Resend on a domain the client controls | Step 8 |
| CAPTCHA on | Step 5 |
| Separate staging and production projects | Recommended (step 1) |

## Day to day

| Change | Do |
|---|---|
| New migration | `npx supabase db push --dry-run`, then `db push` |
| Edge Function changed | `npx supabase functions deploy <name>` |
| Venue list regenerated | Rerun step 4 for `03_venues.sql` |
| Rotate a function secret | `npx supabase secrets set NAME=<new>`, then `select vault.update_secret((select id from vault.secrets where name = '<vault name>'), '<new>');` |
| Frontend changed | Redeploy the app on the host (or connect the host to the repo) |

## Troubleshooting

| Symptom | Check |
|---|---|
| 404 on email links or after refresh | The SPA rewrite (step 9) |
| Email links go to localhost | Site URL and redirect URLs (step 5); `APP_URL` (step 6) |
| No notification emails | Vault entries exist? `select name from vault.secrets;` Then `select status_code, content from net._http_response order by id desc limit 10;` (`401` = Vault secret and function secret differ) |
| Function runs, nothing sent | Function logs: `dry run` = no `RESEND_API_KEY`; `403` from Resend = `EMAIL_FROM` not on the verified domain |
| Account emails don't arrive | SMTP settings, Authentication → Logs, spam folder |
| Venues never get pins | `select status, attempts, last_error from venue_geocode_queue;` and the function logs |
| Admin console: CORS or 403 | Exact origin in `ADMIN_ALLOWED_ORIGINS`; the account has `app_metadata.role = "admin"` and signed in again |
| Picture upload refused by RLS | The path must be `avatars/<user id>/<file>`; 2 MB max; JPEG, PNG or WebP |
| `db push` refuses a migration | It's older than one already pushed. Don't rename applied ones; investigate first |
| "Database error saving new user" | Username taken or under 18: Dashboard → Logs → Postgres |

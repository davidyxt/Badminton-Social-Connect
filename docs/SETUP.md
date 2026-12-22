# Setup

Running everything on your machine. For how the pieces fit together, see
[ARCHITECTURE.md](ARCHITECTURE.md); for going live, [DEPLOYMENT.md](DEPLOYMENT.md).

## Contents

- [Prerequisites](#prerequisites)
- [First run](#first-run)
- [Everyday commands](#everyday-commands)
- [Env files](#env-files)
- [Test accounts and data](#test-accounts-and-data)
- [Optional: Google sign-in, email, map pins](#optional-google-sign-in-email-map-pins)
- [Tests](#tests)
- [Troubleshooting](#troubleshooting)

## Prerequisites

- **Node.js 20.19+ or 22.12+** (Vite needs it; Next.js needs 20.9+)
- **Docker Desktop**, running
- **Python 3** and **psql**, for the seed scripts, tests and API spec
- The Supabase CLI runs through `npx supabase`; nothing to install

## First run

```bash
# From the repo root. The first start downloads images and takes a few minutes.
npx supabase start

cd frontend
cp .env.example .env.development.local   # values below
npm ci
npm run dev                              # http://localhost:5173
```

Open **http://localhost:5173**, not `127.0.0.1`: the browser treats them as
different sites, and sign-in breaks if you switch. Sign in as
`alice@example.com` / `Passw0rd!`.

| Local tool | URL |
|---|---|
| Player app | http://localhost:5173 |
| Admin console (`cd admin && npm ci && npm run dev`) | http://localhost:3000 (mock mode; for real data see [ADMIN.md](ADMIN.md)) |
| Supabase Studio: tables, users, SQL editor | http://127.0.0.1:54323 |
| Mailpit: every email the app sends | http://127.0.0.1:54324 |
| Database | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |

## Everyday commands

From the repo root:

| Command | What it does |
|---|---|
| `npx supabase status` | Local URLs and keys |
| `npx supabase migration up` | Apply new migrations, **keeping your data**. Run after pulling |
| `npx supabase db reset` | **Wipe** the database, rerun every migration, load both seed folders |
| `npx supabase stop` / `start` | Stop or start the stack. Data is kept. Restart after editing `config.toml`, `supabase/.env` or an email template |
| `npx supabase migration new <name>` | Create a migration file. See [DATABASE.md](DATABASE.md#rules-for-changing-the-schema) |

## Env files

All real env files are gitignored; each folder has a `.env.example`.
`VITE_*` and `NEXT_PUBLIC_*` values end up in the browser, so they must only
ever hold the public anon key, never the service-role key or OAuth secrets.

| File | Needed for | Contents |
|---|---|---|
| `frontend/.env.development.local` | `npm run dev` | `VITE_SUPABASE_URL=http://127.0.0.1:54321` and `VITE_SUPABASE_ANON_KEY=<ANON_KEY from npx supabase status>` |
| `frontend/.env.hosted.local` | `npm run dev:hosted` (local app, hosted database) | The hosted URL and its anon/publishable key |
| `admin/.env.local` | Admin API mode | Written by `npm run setup:local`; see [ADMIN.md](ADMIN.md) |
| `supabase/.env` | Google sign-in | `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `_SECRET` |
| `supabase/functions/.env` | Serving Edge Functions locally | Webhook secrets, `RESEND_API_KEY`, `ADMIN_ALLOWED_ORIGINS` |

The local anon key is Supabase's standard demo key, the same on every
machine, and only works against your local stack. Vite reads env files at
startup, so restart `npm run dev` after changing one.

## Test accounts and data

`db reset` loads `supabase/seeds/production/` (states, suburbs, venues) and
then `supabase/seeds/dev/` (test data). Every account's password is
`Passw0rd!`.

| Email | Useful for |
|---|---|
| `admin@example.com` | Admin (`app_metadata.role = admin`) |
| `alice@example.com` | Organiser and group admin; has a result to confirm; blocked Frank |
| `bob@example.com` | Pending group request; a result waiting for Alice |
| `carol@example.com` | Group admin; a disputed result |
| `dan@example.com` | Hidden profile; a no-show |
| `grace@example.com` | Hasn't passed the age gate (sent to `/complete-registration`) |
| `ivy@example.com` | New player, no games |
| `rally01`–`rally30@example.com` | 450 rated singles matches, so leaderboards are full |

The full story of each account is at the top of
[`seeds/dev/01_accounts.sql`](../supabase/seeds/dev/01_accounts.sql).

**More data:** `python3 supabase/seeds/scripts/mock_data.py` resets the
database and adds about 150 players and 300 games covering every state of
every feature (`--players`, `--games`, `--seed` to change it). It prints an
account to sign in as for each case, and refuses to run against anything but
the local stack.

**Ratings** update overnight. To run the step now, in Studio's SQL editor:
`select private.rate_new_results();`

## Optional: Google sign-in, email, map pins

All three are off by default and the app works without them.

**Google sign-in.** Put the team's OAuth client id and secret in
`supabase/.env` (get them privately, never via Git or chat) and restart
Supabase. While the Google project is in testing mode, your Google account
must be added as a test user.

**Notification emails** (dry run: logged, not sent, unless `RESEND_API_KEY`
is set):

```bash
cp supabase/functions/.env.example supabase/functions/.env   # set EMAIL_WEBHOOK_SECRET
npx supabase functions serve --env-file supabase/functions/.env
```

```sql
-- In Studio's SQL editor, with the same secret
select vault.create_secret('http://host.docker.internal:54321/functions/v1/send-email-notification', 'email_webhook_url');
select vault.create_secret('<EMAIL_WEBHOOK_SECRET>', 'email_webhook_secret');
```

**Venue map pins** work the same way, with `GEOCODE_WEBHOOK_SECRET` and the
Vault names `geocode_function_url` (…`/functions/v1/geocode-venues`) and
`geocode_function_secret`.

`db reset` clears Vault, so repeat the SQL after a reset. Each call's result
is in `select * from net._http_response order by id desc limit 5;`.

## Tests

| What | Command |
|---|---|
| Player app | `cd frontend && npm run build && node --test tests/` |
| Admin console | `cd admin && npm test && npm run lint && npm run build` |
| Admin API | See [ADMIN.md](ADMIN.md#tests) |
| Venue geocoder | `npx deno test --no-check supabase/functions/geocode-venues/nominatim_test.ts` and `python3 -m unittest supabase/seeds/scripts/test_generate_venues.py` |
| Venue pins and Maps links | `python3 supabase/tests/venue_maps_check.py` (`--offline` skips Google) |
| Database functions, as the app calls them | `python3 supabase/tests/api_test.py` (writes `docs/api-test-report.md`) |
| Row-level security, through the REST API | `bash supabase/tests/rls_test.sh` |
| Rating engine checks | [`supabase/tests/rating/`](../supabase/tests/rating/): exploratory scripts, not a full suite |

`api_test.py` and `rls_test.sh` run against the local stack with the dev seed
loaded. They make their own throwaway accounts, so they can be run again
without a reset. Each takes about a minute, and adds to the tests when you
change a rule.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Blank page, console says `Missing VITE_SUPABASE_URL…` | The env file for that mode is missing or empty |
| Changed an env file, nothing happened | Restart `npm run dev` |
| Changed `config.toml`, `supabase/.env` or a template, nothing happened | `npx supabase stop && npx supabase start` |
| App starts on port 5174 | Something else is on 5173. Sign-in redirects only allow 5173 |
| Sign-in loops or loses the session | You opened `127.0.0.1` instead of `localhost` |
| "Database error saving new user" on sign-up | Username taken or under 18. Check Studio → Logs → Postgres |
| Errors about a missing function or column after pulling | `npx supabase migration up` |
| Google: "OAuth client was not found" | `supabase/.env` missing, or Supabase not restarted |
| Google: "Access blocked" | Your Google account isn't a test user |
| `supabase start` fails on the analytics container | Keep `[analytics] enabled = false` in `config.toml` |

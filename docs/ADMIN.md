# Admin console and admin API

The admin console ([`admin/`](../admin/), Next.js) and the `admin-api` Edge
Function it calls ([`supabase/functions/admin-api/`](../supabase/functions/admin-api/)).
For running the console and its screens, see also
[admin/README.md](../admin/README.md); for styling, [admin/DESIGN.md](../admin/DESIGN.md).

## Contents

- [Two modes](#two-modes)
- [Run it against the local database](#run-it-against-the-local-database)
- [How the API works](#how-the-api-works)
- [Endpoints](#endpoints)
- [What works and what doesn't](#what-works-and-what-doesnt)
- [Database work still needed](#database-work-still-needed)
- [Tests](#tests)

## Two modes

Chosen at build time by `NEXT_PUBLIC_ADMIN_DATA_SOURCE`:

| Mode | Data | Sign in |
|---|---|---|
| `mock` (default) | Sample data held in the browser ([`lib/mock-api/`](../admin/lib/mock-api/)). Nothing reaches Supabase | Any email and password; an email starting with `player` shows "access restricted" |
| `api` | The `admin-api` Edge Function | A real account with `app_metadata.role = "admin"` |

Mock mode is for demos. Changing modes or Supabase projects needs a rebuild,
because `NEXT_PUBLIC_*` values are baked in.

## Run it against the local database

```bash
# 1. Local Supabase running (see SETUP.md), then serve the function.
#    supabase/functions/.env must include ADMIN_ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
npx supabase functions serve admin-api --env-file supabase/functions/.env

# 2. In another terminal
cd admin
npm ci
npm run setup:local   # writes admin/.env.local for API mode, creates a local admin account in admin/.local/
npm run dev           # http://localhost:3000
```

Sign in with `admin@example.com` / `Passw0rd!` (from the dev seed), or with
the account `setup:local` saved in `admin/.local/access.txt`. The header shows
**Live API**. `setup:local` refuses to run against a hosted project.

To make any account an admin: Studio → Authentication → Users → the user →
set `app_metadata` to `{"role": "admin"}`, then sign in again.

## How the API works

```
Console ──HTTPS──▶ /functions/v1/admin-api/<path>
          apikey: <public anon key>
          Authorization: Bearer <admin's JWT>
```

1. **CORS:** the request's origin must be in `ADMIN_ALLOWED_ORIGINS` (exact
   origins, with port).
2. **Who:** the function checks the JWT with Supabase Auth and requires
   `app_metadata.role = "admin"`. It never trusts `user_metadata`.
3. **Data:** it queries the database **as that admin**, so RLS still applies.
   The service-role key is used only to search accounts by email.
4. **Replies:** `{ data, pagination? }`. Errors are
   `{ error: { code, message } }` with 400/401/403/404/409/422, 405 (refused
   on purpose) or 501 (not built yet).

Code: [`index.ts`](../supabase/functions/admin-api/index.ts) (entry),
`handler.mjs` (routing, auth, CORS), `console.mjs` and `reads.mjs` (console
endpoints), `contract.mjs` (older table-style adapter), `context.mjs`
(Supabase clients). On the console side:
[`lib/api/client.ts`](../admin/lib/api/client.ts).

## Endpoints

All `GET` unless noted. Lists take `page`, `limit` (max 100), `sort`,
`direction` and filters such as `q` and `status`; unknown parameters are
refused.

| Path | Returns |
|---|---|
| `/me`, `/capabilities` | The signed-in admin; what the API supports |
| `/overview`, `/overview/attention` | Dashboard counts; reports and results needing attention |
| `/analytics?start=&end=` | Daily new registrations and reports (Melbourne days, up to 90) |
| `/users`, `/users/{id}` and `/profile`, `/summary`, `/registration`, `/reports`, `/games`, `/matches`, `/rankings` | Player directory and detail |
| `/users/{id}/rating`, `/rating_trend`, `/rating_history` | The shared rating card, trend and history |
| `/rankings/leaderboard?scope=state\|nearby` | Same as the player app's leaderboard |
| `/reports`, `/reports/{id}`, `/reports/{id}/context` | Report queue, the stored evidence snapshot, and the target as it is now |
| `/games`, `/matches`, `/results`, `/matches/{id}/context`, `/result_flags` | Games and results, read only |
| `/notifications`, `/announcements` | Inbox and home-page announcements |
| `POST /admin_post`, `PATCH /admin_post?adminPostId=eq.<id>`, `DELETE` | Create, edit, publish and remove announcements. Edits send `expectedUpdatedAt`; a stale one gets 409 |
| `POST /notifications` | Send a notice to a player |
| `PATCH /reports/{id}`, `PATCH /disputes/{id}` | Status-only updates (no notes, no resolution) |

The full list, including the older camelCase table adapter, is in
[`handler.mjs`](../supabase/functions/admin-api/handler.mjs).

## What works and what doesn't

| Area | API mode |
|---|---|
| Sign in, access check, 30-minute idle sign-out | ✅ |
| Overview, users, reports with evidence, games, results, flags, rankings, deleted game posts | ✅ Read only, refreshed every 20 s |
| Home-page announcements | ✅ Create, edit, publish, reorder, remove. Image by URL only (no upload) |
| Analytics | ✅ New registrations and reports only; the rest shows "Not tracked yet" |
| Disputes | Read only by design: admins can't resolve them (405) |
| Scores, confirmations, ratings, game and league changes | Refused by design (405): they would change rankings |
| Suspend or restore accounts, hide or restore posts, resolve or dismiss reports, activity log | Not built (501). Needs database work, below |
| Mini Leagues | Hidden (out of scope) |

The console disables what the API can't do, with an explanation. The list
lives in [`admin/lib/api/capabilities.ts`](../admin/lib/api/capabilities.ts):
remove an entry once the backend supports it.

## Database work still needed

Each item needs a new migration, RLS, and the action logged with it. The
labels match the console's disabled-action messages.

| Id | Feature | What's missing |
|---|---|---|
| DB01 | Activity log | A table of admin actions (who, what, when, target, reason), written in the same transaction as the action |
| DB02 | Suspend or restore account | A suspension state that player functions actually enforce, plus reason, actor and time |
| DB03 | Hide or restore game post | A hidden flag, separate from cancelled or deleted, that discovery and joining respect |
| DB05 | Resolve or dismiss report | Private review note, outcome, reviewer and time, hidden from the reporter |
| DB06 | Delete a game listing but keep its results | A listing-only delete. The existing `admin_delete_game_post` also removes results from rankings, which the admin spec forbids |
| DB08 | Moderation notices | Notifications sent when the actions above succeed |
| DB11 | More analytics | Stored publication and filled dates for games |

## Tests

```bash
# Unit and contract tests for the function (no database needed)
node --test supabase/tests/admin-api.test.mjs supabase/tests/admin-api-contract.test.mjs \
  supabase/tests/admin-api-console.test.mjs supabase/tests/admin-api-updated.test.mjs

# Console
cd admin && npm test && npm run lint && npm run build

# Against the real local stack (function served, as above). Refuses hosted URLs,
# creates its own test accounts and removes them afterwards.
node supabase/tests/admin-api-live.test.mjs
```

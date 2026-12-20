# AGENTS.md

Guidance for AI coding assistants (and people) working in this repo.

## What this is

Badminton Social Connect: players find games, join them, record results and
get a singles rating. Three parts share one Supabase project:

| Folder | What | Stack |
|---|---|---|
| `frontend/` | Player app (single-page app) | React 19, Vite, React Router, plain CSS |
| `admin/` | Admin console | Next.js 16, TypeScript, Tailwind. Read `admin/AGENTS.md` before editing it |
| `supabase/` | Backend: migrations, Edge Functions, seeds, tests | Postgres, Supabase Auth/Storage/Edge Functions (Deno) |

## Read first

| For | Read |
|---|---|
| How it fits together | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Running it | [docs/SETUP.md](docs/SETUP.md) |
| Tables and security | [docs/DATABASE.md](docs/DATABASE.md) |
| Functions the app calls | [docs/API.md](docs/API.md); full detail in [docs/openapi.yaml](docs/openapi.yaml) |
| Product rules (limits, windows, formulas) | [docs/FEATURES.md](docs/FEATURES.md) |
| Admin console and its API | [docs/ADMIN.md](docs/ADMIN.md) |
| What's done, open and broken | [docs/STATUS.md](docs/STATUS.md) |
| Going live | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |

## Rules

1. **Business rules live in SQL.** Who can join, capacity, score validation,
   cancellation windows, ratings: all in `supabase/migrations/`. Don't
   re-implement them in the frontend; call the function and show its error
   `message`, which is written for players.
2. **Never edit an applied migration.** Add a new one
   (`npx supabase migration new <name>`). To change a function, redefine it
   with `create or replace` in the new migration. The current definition is
   in the newest file that defines it:
   `grep -l "function public.<name>" supabase/migrations/*.sql | tail -1`.
3. **Security is RLS.** Every table has row-level security. New tables need
   RLS and policies in the same migration. Player-facing functions are
   usually `security definer` with `set search_path = ''` and check the
   caller themselves (see `private.is_registered()`, `private.can_manage_post()`).
4. **Document every public function** with `comment on function`, add it to
   `RPCS` in `supabase/scripts/build_openapi.py`, then regenerate
   `docs/openapi.yaml`.
5. **Don't wipe data you didn't create.** Apply migrations with
   `npx supabase migration up`. `npx supabase db reset` deletes the whole
   local database; ask before running it.
6. **No secrets in the browser.** `VITE_*` and `NEXT_PUBLIC_*` values are
   public. Only the anon key goes there; the service-role key only in Edge
   Functions.
7. **Never load `supabase/seeds/dev/` into a hosted project.** Never
   `supabase config push` (it overwrites hosted auth settings with local
   ones).
8. **Update the docs with the code.** A changed rule → `docs/FEATURES.md`; a
   new table or policy → `docs/DATABASE.md`; a new function → `docs/API.md`
   and `openapi.yaml`; a finished or new gap → `docs/STATUS.md`.

## Where code goes

| Change | Where |
|---|---|
| A screen | `frontend/src/pages/<Name>Page.jsx`, styles in `frontend/src/styles/` |
| A database call from the player app | A function in `frontend/src/services/badmintonApi.js` (pages never call Supabase directly) |
| Shared UI | `frontend/src/components/common/` (`Notice`, `Spinner`, `ConfirmDialog`) |
| Auth and session | `frontend/src/services/authService.js`, `frontend/src/context/AuthContext.jsx` |
| A rule, table or function | A new migration in `supabase/migrations/` |
| Email wording | `supabase/functions/send-email-notification/` (notifications), `supabase/templates/` (account emails) |
| Admin screen | `admin/app/(admin)/`; data in `admin/lib/api/`; backend in `supabase/functions/admin-api/` |

## Commands

```bash
npx supabase start                         # local backend (Docker must be running)
npx supabase migration up                  # apply new migrations, keep data
cd frontend && npm run dev                 # player app, http://localhost:5173
cd admin && npm run dev                    # admin console, http://localhost:3000 (mock data)
python3 supabase/scripts/build_openapi.py  # regenerate docs/openapi.yaml
```

Check before calling work done:

```bash
cd frontend && npm run build && node --test tests/
cd admin && npm test && npm run lint && npm run build
```

Test accounts: `alice@example.com`, `bob@example.com`, `admin@example.com`,
all with password `Passw0rd!`. The database is at
`postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

## Conventions

- SQL: `snake_case`; function parameters start with `p_`; screen functions
  return camelCase JSON shaped for the screen.
- Error codes from the database: `23514` rule broken, `23505` already done,
  `42501` not allowed or not found, `22023` invalid value.
- Times are stored in UTC and shown in Melbourne time.
- User-facing text uses the username, never real names, except on the
  player's own profile.
- Player app formatting: Prettier (`npm run format`).

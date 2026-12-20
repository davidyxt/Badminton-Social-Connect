# Badminton Social Connect

A web app for badminton players in Australia to find games, meet players at
their level and track a singles rating. It has a player app, an admin console
for moderators, and a shared Supabase backend.

## What's in it

| Part | Folder | Built with | What it does |
|---|---|---|---|
| **Player app** | [`frontend/`](frontend/) | React 19, Vite, React Router | Sign up, find and post games, join requests and invitations, record and confirm results, rankings, notifications, profiles. Installable on phones (web app manifest). |
| **Admin console** | [`admin/`](admin/) | Next.js 16, TypeScript, Tailwind | Overview, users, reports, games and results, rankings, disputes and home-page announcements. Runs on mock data or against the live API. See [admin/README.md](admin/README.md). |
| **Backend** | [`supabase/`](supabase/) | Supabase (Postgres, Auth, Storage, Edge Functions, `pg_cron`) | Database schema and row-level security ([`migrations/`](supabase/migrations/)), three Edge Functions ([`functions/`](supabase/functions/)), reference and test data ([`seeds/`](supabase/seeds/)), email templates and tests. |
| **Docs** | [`docs/`](docs/) | Markdown, OpenAPI YAML | Setup, deployment, schema, security rules, API and feature guides (see below). |

The player app talks to Supabase directly from the browser, through the
Supabase client and SQL functions protected by row-level security. The admin
console goes through the `admin-api` Edge Function, which checks for the
admin role. The database calls the other two functions on a schedule:
`send-email-notification` (email through Resend) and `geocode-venues` (map
pins through OpenStreetMap).

## Run it locally

You need **Node.js 20.19+ or 22.12+** and **Docker Desktop** running. The
Supabase CLI runs through `npx`, so there's nothing else to install.

```bash
# 1. Start the local backend (from the repo root). The first run takes a few minutes.
npx supabase start

# 2. Player app
cd frontend
cp .env.example .env.development.local   # then fill in the two values (docs/SETUP.md, section 5)
npm ci
npm run dev                               # http://localhost:5173
```

Open the app at `localhost`, not `127.0.0.1`, or sign-in breaks.

The local database comes with test accounts, all with the password
`Passw0rd!`. For example, `alice@example.com` (organiser with a result to
confirm) and `admin@example.com` (admin). The full list is in
[SETUP.md](docs/SETUP.md#test-accounts-and-data).

| Local tool | URL |
|---|---|
| Player app | http://localhost:5173 |
| Admin console (`npm run dev` in `admin/`) | http://localhost:3000 |
| Supabase Studio (tables, users, SQL) | http://127.0.0.1:54323 |
| Mailpit (every email the app sends) | http://127.0.0.1:54324 |
| Database (psql, TablePlus, …) | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |

Database commands, from the repo root:

| Command | What it does |
|---|---|
| `npx supabase migration up` | Apply new migrations and keep your data |
| `npx supabase db reset` | **Wipe** the local database, then rerun every migration and seed |
| `npx supabase stop` | Stop the stack (data is kept) |

Google sign-in, bulk mock data, tests and troubleshooting are in
[docs/SETUP.md](docs/SETUP.md).

### Admin console

```bash
cd admin
npm ci
npm run dev        # http://localhost:3000
```

It starts in **mock mode**: in-browser sample data, no backend needed. Sign
in with any email and password (an email starting with `player` shows the
access-restricted screen). Nothing you do there reaches Supabase.

To use real data, set `NEXT_PUBLIC_ADMIN_DATA_SOURCE=api` in `admin/.env.local`
and follow [admin/README.md](admin/README.md#running-against-the-real-admin-api).

## Deploying

A Git push doesn't deploy anything. There's no CI yet. The database, Edge
Functions and both apps are deployed separately, by hand, following
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

Start with [AGENTS.md](AGENTS.md) if you're an AI assistant, or a developer
who wants the rules in one page.

| Doc | Read it for |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the apps, Supabase and background jobs fit together, with diagrams |
| [SETUP.md](docs/SETUP.md) | Running locally: env files, test accounts, optional services, tests |
| [DATABASE.md](docs/DATABASE.md) | Tables, who can see what (RLS), rules for changing the schema |
| [API.md](docs/API.md) | Every function the player app calls, grouped by screen |
| [openapi.yaml](docs/openapi.yaml) | Full request and response detail, generated from the database |
| [FEATURES.md](docs/FEATURES.md) | Product rules: limits, time windows, ratings, reliability |
| [ADMIN.md](docs/ADMIN.md) | The admin console and its API, and what's still missing |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Going live: Supabase, email, hosting both apps, smoke test |
| [STATUS.md](docs/STATUS.md) | What's built, what isn't, open decisions, known issues |

The requirements, technical design and sprint backlog documents are shared
outside Git.

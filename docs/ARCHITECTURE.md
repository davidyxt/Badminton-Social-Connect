# Architecture

How Badminton Social Connect fits together: the two web apps, the Supabase
backend, and the background jobs that run without anyone clicking anything.
For running it, see [SETUP.md](SETUP.md); for going live, see
[DEPLOYMENT.md](DEPLOYMENT.md).

## Contents

- [The big picture](#the-big-picture)
- [Design principles](#design-principles)
- [Player app](#player-app)
- [Admin console](#admin-console)
- [Backend](#backend)
- [Background work](#background-work)
- [Data model](#data-model)
- [Key flows](#key-flows)
- [Environments](#environments)
- [Where to find things](#where-to-find-things)

## The big picture

```mermaid
flowchart TB
    player(["Player<br/>phone or desktop browser"])
    admin(["Admin / moderator"])

    fe["Player app<br/>React + Vite · frontend/"]
    ad["Admin console<br/>Next.js · admin/"]

    subgraph sb["Supabase project"]
        direction TB
        auth["Auth<br/>email + password, Google"]
        rest["Database API<br/>PostgREST /rest/v1"]
        storage["Storage<br/>avatars bucket"]
        adminApi["Edge Function<br/>admin-api"]
        db[("Postgres<br/>tables · RLS · SQL functions<br/>triggers · pg_cron jobs")]
        email["Edge Function<br/>send-email-notification"]
        geo["Edge Function<br/>geocode-venues"]
    end

    subgraph ext["External services"]
        google["Google OAuth"]
        resend["Resend<br/>email delivery"]
        osm["OpenStreetMap<br/>Nominatim"]
    end

    player --> fe
    admin --> ad

    fe -- "sign in" --> auth
    fe -- "supabase.rpc() / select" --> rest
    fe -- "profile pictures" --> storage
    ad -- "sign in" --> auth
    ad -- "HTTPS + admin's JWT" --> adminApi

    rest --> db
    adminApi --> db
    db -- "new notification<br/>(pg_net)" --> email
    db -- "every minute<br/>(pg_cron + pg_net)" --> geo
    geo -- "write pin" --> db

    auth --- google
    email --> resend
    geo --> osm
```

There are **three deployable pieces**:

| Piece | Folder | Runs on | Deployed by |
|---|---|---|---|
| Player app | `frontend/` | Any static host (it's a single-page app) | `npm run build` → upload `dist/` |
| Admin console | `admin/` | A Next.js host such as Vercel, or Node | `npm run build` and `npm run start` |
| Backend | `supabase/` | One Supabase project | `supabase db push` and `supabase functions deploy` |

They share one Supabase project. Nothing else (no custom server) sits in
between.

## Design principles

These explain most of the decisions in the code.

1. **The database is the backend.** Business rules (who can join a game,
   when a game is full, score validation, cancellation penalties, ratings)
   live in Postgres, as SQL functions and triggers in
   [`supabase/migrations/`](../supabase/migrations/). The apps are thin: they
   call a function and show its result or its error message.
2. **Security is enforced in the database, not the app.** Every table has
   row-level security (RLS). Anything a browser can do, the database has
   already allowed or refused, so a modified frontend can't bypass the rules.
   See [DATABASE.md](DATABASE.md).
3. **Screen-shaped functions.** Most reads are a single call that returns
   exactly what a screen needs (for example `get_my_home`,
   `get_game_details`), already in camelCase, so a page doesn't stitch
   tables together.
4. **Errors are written for players.** Functions raise messages like "Games
   cannot be cancelled within 4 hours…", and the apps show them as they are.
5. **Nothing secret in the browser.** Both apps only hold the public
   (anon/publishable) key and the signed-in user's token. The service-role key
   exists only inside Edge Functions.
6. **Optional integrations switch off cleanly.** Email and venue geocoding
   only run once their secrets are in Supabase Vault. Without them, everything
   else works.

## Player app

React 19 single-page app built with Vite, in [`frontend/`](../frontend/). It's
installable on phones (web app manifest), but has no service worker, so it
needs a connection.

```mermaid
flowchart TB
    subgraph browser["Browser"]
        pages["pages/*.jsx<br/>one per screen"]
        comps["components/<br/>shared UI: Notice, Spinner,<br/>ConfirmDialog, VenuePicker…"]
        ctx["context/AuthContext<br/>session, player, idle sign-out"]
        guard["ProtectedRoute<br/>signed in? passed age gate?"]
        api["services/badmintonApi.js<br/>one function per database call"]
        core["services/api.js<br/>rpc(), unwrap(), ApiError"]
        authSvc["services/authService.js<br/>sign up / in / out, Google, reset"]
        client["services/supabase.js<br/>the one Supabase client (PKCE)"]
    end

    pages --> comps
    pages --> api
    guard --> ctx
    ctx --> client
    authSvc --> client
    api --> core --> client
    client --> supa[("Supabase")]
```

- **Routing.** [`App.jsx`](../frontend/src/App.jsx) uses React Router's
  `BrowserRouter`. Public routes cover landing, login, signup, the auth
  callbacks and password reset. Everything else is wrapped in
  `ProtectedRoute`.
- **The API layer.** Pages never call Supabase directly. They import
  [`badmintonApi.js`](../frontend/src/services/badmintonApi.js), whose
  functions each wrap one SQL function (`supabase.rpc`) or, in a few cases,
  a direct table query (posting a game is an `insert` into `game_post`,
  checked by RLS and triggers). Errors become an `ApiError` with a message
  safe to display.
- **Session handling.** `AuthContext` listens to Supabase Auth, loads the
  player record, and signs the player out after a period of inactivity
  (the free Supabase plan doesn't enforce one;
  [`config/session.js`](../frontend/src/config/session.js)).
- **Configuration.** Two build-time variables, `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY`, plus an optional `VITE_TURNSTILE_SITE_KEY` for
  CAPTCHA. They are baked into the JavaScript at build time, so changing them
  means rebuilding.

### A typical request

```mermaid
sequenceDiagram
    autonumber
    participant P as Page (e.g. FindGamesPage)
    participant A as badmintonApi.js
    participant S as Supabase client
    participant R as PostgREST (/rest/v1)
    participant F as SQL function<br/>(security definer)
    participant T as Tables (RLS)

    P->>A: api.searchGames(query, format)
    A->>S: supabase.rpc("search_games", { p_... })
    S->>R: POST /rpc/search_games<br/>apikey + user JWT
    R->>F: run as the signed-in user
    F->>F: checks: registered? blocked?<br/>visible? valid input?
    F->>T: read / write
    T-->>F: rows
    F-->>R: JSON shaped for the screen
    R-->>S: 200 + JSON, or 4xx + message
    S-->>A: { data, error }
    A-->>P: data, or throws ApiError(message)
```

### Sign-in and the age gate

Accounts are created by Supabase Auth. A trigger on `auth.users` creates the
matching `player` row. Until a player has a username and has confirmed they
are 18 or over, the database hides every other player and game from them, and
the app sends them to `/complete-registration`.

```mermaid
flowchart TD
    start([Open a protected page]) --> s{Signed in?}
    s -- no --> login["/login<br/>email + password or Google"]
    login --> how{How?}
    how -- "email sign-up" --> verify["Confirmation email<br/>→ /auth/confirmed"]
    how -- Google --> cb["/auth/callback<br/>exchange PKCE code"]
    how -- "email sign-in" --> s
    verify --> s
    cb --> s
    s -- yes --> r{"player.registered?<br/>(username + 18+)"}
    r -- no --> reg["/complete-registration"]
    reg --> r
    r -- yes --> page([The page])
```

Email sign-ups give their date of birth on the sign-up form, so they pass the
gate immediately. Google sign-ups go through `/complete-registration` once.
Details are in [FEATURES.md](FEATURES.md#registration-and-sign-in-m4).

## Admin console

Next.js 16 (App Router, TypeScript, Tailwind) in [`admin/`](../admin/). All
screens render in the browser; there is no server-side data fetching. It has
two data sources, chosen at build time by `NEXT_PUBLIC_ADMIN_DATA_SOURCE`:

| Mode | Data | Use |
|---|---|---|
| `mock` (default) | In-memory sample data in the browser ([`lib/mock-api/`](../admin/lib/mock-api/)) | Demos and UI work, no backend needed |
| `api` | The `admin-api` Edge Function | Real use |

Unlike the player app, the console doesn't call database functions directly.
It goes through the `admin-api` Edge Function, which checks the admin role
before doing anything.

```mermaid
sequenceDiagram
    autonumber
    participant C as Admin console<br/>(lib/api/client.ts)
    participant E as admin-api<br/>Edge Function
    participant Au as Supabase Auth
    participant D as Postgres

    C->>E: GET /functions/v1/admin-api/reports<br/>Authorization: Bearer <admin JWT>
    E->>E: CORS: origin in ADMIN_ALLOWED_ORIGINS?
    E->>Au: getUser(token)
    Au-->>E: user + app_metadata
    alt app_metadata.role != "admin"
        E-->>C: 403 forbidden
    else admin
        E->>D: query as that user (anon key + their JWT)
        D-->>E: rows (RLS lets admins see more)
        E-->>C: 200 JSON
    end
```

- **Admins** are ordinary Auth users with `app_metadata.role = "admin"`, set
  by a trusted process (Studio or the Auth admin API). There's no admin
  sign-up.
- **Service-role key.** The function holds it, but uses it only to search
  accounts by email. Everything else runs with the admin's own token, so RLS
  still applies.
- **Polling, not Realtime.** The console re-reads every 20 seconds.
- **Capabilities.** Actions the backend doesn't support yet (suspending
  accounts, resolving reports and others) are listed in
  [`lib/api/capabilities.ts`](../admin/lib/api/capabilities.ts) and disabled
  in the UI with an explanation. See [ADMIN.md](ADMIN.md).

## Backend

One Supabase project, defined entirely by files in [`supabase/`](../supabase/).

| Part | What it holds |
|---|---|
| [`migrations/`](../supabase/migrations/) | The whole schema, in order: tables, RLS policies, SQL functions, triggers, scheduled jobs, the `avatars` storage bucket. Never edit an applied migration; add a new one |
| [`functions/`](../supabase/functions/) | Three Edge Functions (below) |
| [`seeds/production/`](../supabase/seeds/production/) | Reference data that goes to every environment: 8 states, 18,087 suburbs, 142 venues |
| [`seeds/dev/`](../supabase/seeds/dev/) | Test accounts and sample data. **Local only** |
| [`templates/`](../supabase/templates/) | Confirmation and password-reset emails |
| [`config.toml`](../supabase/config.toml) | Local stack settings: ports, auth rules, rate limits, which functions check JWTs |
| [`tests/`](../supabase/tests/) | RLS, API and admin-api tests |

### Database layout

| Schema | Holds | Reachable from the browser? |
|---|---|---|
| `public` | Tables and the SQL functions the apps call | Yes, subject to RLS and function grants |
| `private` | Helper functions (`is_registered()`, score validation, notification dispatch) and internal state (the rating engine's tables, the geocoding lease) | No |
| `auth`, `storage`, `vault`, `cron`, `net` | Supabase-managed: accounts, files, secrets, schedules, outgoing HTTP | Only through Supabase's own APIs |

Most functions the apps call are `security definer` with an empty
`search_path`. They run with elevated rights but check the caller themselves
(signed in, registered, not blocked, allowed to see this game), which keeps
the rules in one place.

### Edge Functions

| Function | Called by | Auth | Does |
|---|---|---|---|
| `admin-api` | Admin console | Supabase JWT plus admin role check | Admin reads, announcements and notices |
| `send-email-notification` | Database trigger, via `pg_net` | Shared secret (`EMAIL_WEBHOOK_SECRET`) | Turns a notification into an email through Resend |
| `geocode-venues` | `pg_cron`, every minute, via `pg_net` | Shared secret (`GEOCODE_WEBHOOK_SECRET`) | Finds map pins for venues saved without coordinates |

The two workers have `verify_jwt = false` in `config.toml` because the
database calls them, not a user; each checks its own secret instead.

## Background work

The database starts these on its own. Nothing in either app triggers them.

### Notification emails

Every in-app notification (join request, acceptance, result to confirm,
rating change and so on) can also become an email.

```mermaid
flowchart LR
    n["New row in<br/>notification"] --> trg["Trigger<br/>private.email_notification()"]
    trg --> check{"Vault configured<br/>and player has<br/>emails on?"}
    check -- no --> stop([No email])
    check -- yes --> post["pg_net POST<br/>+ shared secret"]
    post --> ef["send-email-notification"]
    ef --> resend["Resend"] --> inbox([Player's inbox])
```

The POST is asynchronous, so creating a notification never waits for email.

### Venue map pins

```mermaid
flowchart LR
    v["Venue saved<br/>without coordinates"] -- trigger --> q[("venue_geocode_queue")]
    cron["pg_cron<br/>every minute"] -- "queue not empty?<br/>pg_net POST" --> ef["geocode-venues"]
    q -. "takes jobs<br/>(one worker at a time)" .-> ef
    ef -- "1 request/second" --> osm["OpenStreetMap<br/>Nominatim"]
    ef -- "write pin<br/>coordinates_source = openstreetmap" --> done([Venue has a pin])
```

A venue it can't place after 3 tries is marked `failed` for an admin to fix.

### Scheduled jobs

| Job | Schedule | What it does | Defined in |
|---|---|---|---|
| `geocode-venues` | Every minute | Starts the venue pin worker above | `20261007124054_venue_geocoding_queue.sql` |
| `refresh-reliability` | Hourly, at :05 | Refreshes each player's reliability from no-shows and late withdrawals | `20261007000305_bl052_reliability.sql` |
| `expire-pending-results` | Hourly, at :10 | Marks results unconfirmed for 7 days as `expired` | `20261012100300_bl056_bl058_disputes_checks_expiry.sql` |
| `rate-confirmed-results` | Daily 15:00 UTC (2 am Melbourne in daylight saving, 1 am otherwise) | Rates confirmed singles results, updates rankings and notifies players | `20261012100200_bl024_bl062_rating_engine.sql` |

Email and geocoding need four Vault entries per environment (the function URLs
and their secrets). Until they exist, those two paths do nothing and log
nothing. See [DEPLOYMENT.md step 7](DEPLOYMENT.md#7-vault-entries).

## Data model

The core tables and how they relate. Supporting tables (history, flags,
messages, check-ins, admin posts, leagues) are left out; the full list is in
[DATABASE.md](DATABASE.md).

**Players, places and games**

```mermaid
erDiagram
    player ||--|| player_profile : "public profile"
    player ||--o| player_private : "name, birth date"
    player ||--o{ game_post : "organises"
    player ||--o{ game_participant : "joins"
    game_post ||--o{ game_participant : "roster and requests"
    groups ||--o{ game_post : "can organise"
    groups ||--o{ group_member : "has"
    player ||--o{ group_member : "belongs to"
    venue |o--o{ game_post : "held at"
    suburb ||--o{ venue : "contains"
    state ||--o{ suburb : "contains"
```

**Results and ratings**

```mermaid
erDiagram
    game_post ||--o{ match : "holds"
    match ||--o{ match_participant : "sides"
    player ||--o{ match_participant : "plays in"
    match ||--o{ match_result : "has"
    match_result ||--o| dispute : "may be disputed"
    match_result ||--o{ rating_history : "rated into"
    player ||--o{ rating_history : "rating over time"
    player ||--o| ranking : "current rating and grade"
```

**Safety and messages**: `notification`, `blocks` and `report` each
point at `player`.

- **`player`** is one row per Auth user, created by a trigger. Public profile
  fields are in `player_profile`; private ones (real name, date of birth) are
  in `player_private`, which other players can't read.
- **`game_post`** is a game someone posted. Its status is `open`,
  `completed` or `cancelled`. Hosts cancel rather than delete, so history is
  kept.
- **`game_participant`** holds everyone attached to a game, with a status:
  `requested`, `invited`, `accepted`, `declined`, `withdrawn` or `no_show`.
  When the last place is taken, the game is marked full and outstanding
  requests close.
- **`match` → `match_result`** is a played game's score. Ratings come from
  confirmed singles results only.
- **`groups`** were called clubs until October 2026; some older migrations
  and docs still say *club*.

## Key flows

### A game, from post to rating

```mermaid
sequenceDiagram
    autonumber
    actor H as Host
    actor J as Player
    participant DB as Database
    participant N as Nightly rating job

    H->>DB: insert into game_post (listed or typed-in venue)<br/>RLS and triggers validate it
    J->>DB: search_games → request_to_join
    DB-->>H: notification (+ email)
    H->>DB: accept_request
    DB-->>J: notification (+ email)
    Note over DB: last place taken → game full,<br/>other requests closed
    Note over H,J: they play
    H->>DB: submit_result (scores checked:<br/>best of 3, to 21, win by 2, cap 30)
    DB-->>J: "confirm this result"
    J->>DB: confirm_result
    N->>DB: 15:00 UTC: rate confirmed singles results
    DB-->>H: rating update notification
    DB-->>J: rating update notification
```

### Result states

```mermaid
stateDiagram-v2
    [*] --> pending: submit_result
    pending --> confirmed: opponent runs confirm_result
    pending --> disputed: opponent runs raise_dispute
    pending --> expired: 7 days without an answer<br/>(hourly job)
    confirmed --> [*]: rated by the nightly job<br/>(singles only)
    disputed --> [*]: waits for review
    expired --> [*]
```

The table also allows a `rejected` status, but no current function sets it.
Admins can see disputes but can't resolve them yet. See
[STATUS.md](STATUS.md#not-built).

## Environments

| | Local | Hosted |
|---|---|---|
| Supabase | Docker, started with `npx supabase start` | A Supabase project (`https://<project-ref>.supabase.co`) |
| Schema | `migrations/`, applied by `migration up` or `db reset` | Same files, applied by `db push` |
| Data | Production seeds **and** dev seeds (test accounts) | Production seeds only, loaded by hand |
| Email | Caught by Mailpit (http://127.0.0.1:54324) | Real inboxes: SMTP for account emails, Resend for notifications |
| Player app | `npm run dev`, http://localhost:5173 | Static host (not set up yet) |
| Admin console | `npm run dev`, http://localhost:3000 | Next.js host (not set up yet) |
| Auth settings | `supabase/config.toml` | Supabase dashboard. Don't `config push`; it would overwrite them with local values |

There's no CI. Deploying is manual and covered step by step in
[DEPLOYMENT.md](DEPLOYMENT.md).

## Where to find things

| I want to… | Look in |
|---|---|
| Change what a screen shows | `frontend/src/pages/` and the matching function in `badmintonApi.js` |
| Change a rule (who can join, scoring, limits) | A **new** migration that replaces the SQL function. Find the current one with `grep -l "function public.<name>" supabase/migrations/*.sql \| tail -1` |
| Change who can see a table | RLS policies, in a new migration; document it in [DATABASE.md](DATABASE.md) |
| See what a SQL function takes and returns | [API.md](API.md), [openapi.yaml](openapi.yaml), or the `comment on function` text in its migration |
| Change an email's wording | Notification emails: `supabase/functions/send-email-notification/`. Account emails: `supabase/templates/` |
| Add an admin feature | `admin/app/(admin)/`, `admin/lib/api/`, and the `admin-api` function |
| Understand a feature's rules | [FEATURES.md](FEATURES.md) |

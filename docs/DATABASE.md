# Database

The Postgres schema and who can see what. The source of truth is
[`supabase/migrations/`](../supabase/migrations/); every table and function
there carries a `comment on` that explains it, and Studio shows those
comments. This page is the map.

## Contents

- [Rules for changing the schema](#rules-for-changing-the-schema)
- [Schemas](#schemas)
- [Who calls the database](#who-calls-the-database)
- [The age gate](#the-age-gate)
- [Tables](#tables)
- [Things enforced by triggers](#things-enforced-by-triggers)
- [Access helpers](#access-helpers)
- [Reference data and seeds](#reference-data-and-seeds)
- [Useful queries](#useful-queries)

## Rules for changing the schema

1. **Never edit a migration that has been applied** anywhere, including on a
   teammate's machine. Add a new one:
   `npx supabase migration new <what_it_does>`.
2. **Replace a function by redefining it** (`create or replace function`) in
   the new migration. To find the current version of a function, take the
   newest file that defines it:
   `grep -l "function public.<name>" supabase/migrations/*.sql | tail -1`.
3. **Every new table needs RLS on, and policies,** in the same migration.
4. **Every new public function** needs a `comment on function` that says how
   to call it, and an entry in `RPCS` in
   [`build_openapi.py`](../supabase/scripts/build_openapi.py). Then rebuild
   [openapi.yaml](openapi.yaml).
5. **Apply locally with `npx supabase migration up`**, which keeps your data.
   `db reset` wipes it.

Some older migrations' header comments mention docs that no longer exist
(for example `docs/features/M2-results-and-rankings.md`). Leave them: the
migrations are applied. That content is now in [FEATURES.md](FEATURES.md)
and this file.

Conventions: tables are singular and `snake_case` (except `groups` and
`blocks`, because `group` is a reserved word); keys are `uuid`; times are
`timestamptz`; most tables have `created_at`, `updated_at` and `updated_by`,
set by triggers.

## Schemas

| Schema | Holds | Reachable through the API? |
|---|---|---|
| `public` | App tables and the functions the apps call | Yes, through RLS and function grants |
| `private` | Access helpers, validation, notification dispatch, the rating engine's state, the geocoding lease | No |
| `auth`, `storage`, `vault`, `cron`, `net` | Supabase-managed: accounts, files, secrets, scheduled jobs, outgoing HTTP | Only through Supabase's own APIs |

## Who calls the database

| Caller | How it's identified | What it can do |
|---|---|---|
| Signed-out visitor | `anon` role | Read `state` and `suburb`; call `is_username_available`. Nothing else |
| Player | `authenticated` role, their JWT | Whatever RLS and the public functions allow, and only after passing the age gate |
| Admin | `authenticated` with `app_metadata.role = "admin"` in the JWT | Wider RLS reads and some writes (see the table below) |
| Edge Functions and jobs | `service_role` | Everything; bypasses RLS. Never sent to a browser |

`app_metadata` can only be set by a trusted process (Studio or the Auth admin
API), never by the user, so it's safe to check in policies.

## The age gate

A new account can't see any other player or game until it has a username and
has confirmed it's 18 or over. Every policy goes through
`private.is_registered()`, which admins always pass.

| Path | When | Under 18 |
|---|---|---|
| Sign-up metadata (`options.data`) | Email sign-up | Sign-up fails; no account is created |
| `register_player(...)` | Google sign-in, or any account that skipped it | Error `23514`; nothing is stored |

A minor's date of birth is never stored. Age is judged by the date in the
player's own state, not UTC.

## Tables

"Players" below means registered players. Writes not listed are refused.
Tables with no player write go through functions (see [API.md](API.md)).

### Players

| Table | What it is | Players can read | Players can write |
|---|---|---|---|
| `player` | One row per account (id = `auth.users.id`), with the public `username` | All rows, except the owner hides from players they blocked | Own row |
| `player_private` | Real name, date of birth, terms acceptance | Own row only (and admins) | Own row |
| `player_profile` | Suburb, bio, preferences, reliability copies, picture | Own, plus discoverable profiles, minus blocks either way | Own row |
| `blocks` | Who blocked whom. One-sided | Own blocks only | Through `block_player` / `unblock_player` |
| `report` | A report about a player, game, group or league, with a server-made evidence snapshot | Own reports | Through `report_*` functions |
| `notification` | In-app notifications | Own | Mark read, dismiss |

### Games

| Table | What it is | Players can read | Players can write |
|---|---|---|---|
| `game_post` | A posted game. `status`: `open`, `full`, `completed`, `cancelled`. `visibility`: `public` or `invite_only` | Public open games, minus blocks. Full and invite-only games: only the people in them | Insert as yourself or for your group; organiser edits |
| `game_participant` | Everyone attached to a game. `status`: `requested`, `invited`, `accepted`, `declined`, `withdrawn`, `no_show` | Accepted roster is public; requests are private to requester and host | Through functions (`request_to_join`, `accept_request`, …) |
| `game_participant_history` | Every status change, by trigger | Requester and host | None |
| `game_request_message` | The note sent with a join request | Requester and host | Through `request_to_join` |
| `cancellation_record` | One per cancelled game, with reason and whether anyone else was in it | Signed-in players | Through `cancel_game_post` |
| `groups`, `group_member` | Groups that can post games, and their members (`admin` or `member`, `pending` or `approved`) | All groups; approved members; own requests | Create a group; ask to join; group admins approve |

### Results and ratings

| Table | What it is | Players can read | Players can write |
|---|---|---|---|
| `match` | One contest between side `a` and side `b` within a game | Signed-in players | None. Created by `submit_result` |
| `match_participant` | Who played on which side | People in the match | None |
| `match_result` | Scores and `status`: `pending`, `confirmed`, `disputed`, `expired` (`rejected` is allowed but nothing sets it) | People in the match | Through `submit_result`, `confirm_result`, `raise_dispute` |
| `dispute` | A challenge to a pending result, with a reason | People in the match | Through `raise_dispute` |
| `result_flag` | Unusual patterns for an admin to review; never blocks a result | Admins only | None |
| `rating_history` | Rating and RD before and after each rated result | Own | None. Written by the nightly job |
| `ranking` | Current rating and grade | Signed-in players | None |
| `match_message`, `match_message_template` | Preset messages between the players of a match ("On my way") | The match's players | Insert as yourself |
| `check_in` | Self check-in at a match | People in the match | Check yourself in |

### Reference data and admin

| Table | What it is | Read | Write |
|---|---|---|---|
| `state`, `suburb` | 8 states, 18,087 suburbs (GeoNames, needs credit) | Everyone, even signed out | Seeds only |
| `venue` | 142 badminton venues with pins | Signed-in players | Admins |
| `venue_geocode_queue` | Venues waiting for a pin | Admins | Trigger and the `geocode-venues` function |
| `admin_post` | Home page announcements | Published ones | Admins |
| `mini_league`, `league_standing` | Mini Leagues. Read only in the app; out of scope | Signed-in players | Organiser or admin |

## Things enforced by triggers

Worth knowing, because they explain errors that seem to come from nowhere:

- **New account → player rows.** A trigger on `auth.users` creates `player`,
  `player_private` and `player_profile` from the sign-up metadata, and runs
  the age gate.
- **Capacity.** Accepted players plus unanswered invitations can't exceed
  `player_limit`. Accepting the last place sets the game to `full` and
  declines pending requests; someone leaving reopens it.
- **Game rules.** Start time in the future, duration 15–240 minutes, 2–64
  players, a listed venue sets the suburb.
- **History and audit.** Status changes are copied to
  `game_participant_history`; `updated_at` and `updated_by` are stamped
  automatically.
- **Reliability.** Participant and cancellation changes refresh the copies
  on `player_profile`.
- **Notifications.** Join, accept, decline, withdraw, cancel, no-show and
  result events insert `notification` rows; each insert can also send an
  email (see [ARCHITECTURE.md](ARCHITECTURE.md#background-work)).
- **Deleting an account** anonymises the player ("Deleted User") and keeps
  results and rankings.

## Access helpers

Policies call these, in `private`:

| Function | True when |
|---|---|
| `is_admin()` | The JWT has `app_metadata.role = "admin"` |
| `is_registered()` | The caller passed the age gate, or is an admin |
| `can_manage_post(post_id)` | The caller posted the game, or is an admin of the group that did |
| `can_post_for_group(group_id)` | The caller is an approved admin of the group |
| `is_game_participant(post_id)` | The caller is on the game's accepted roster |
| `is_match_participant(match_id)` | The caller played in the match |
| `block_relation(player_id)` | Returns `blocked_by_me`, `blocked_me` or null |

Most are `security definer` (they read tables without RLS), so a policy can
ask "are you in this match?" without looping back through the same policy.

## Reference data and seeds

| Folder | What | Where it goes |
|---|---|---|
| [`seeds/production/`](../supabase/seeds/production/) | States, suburbs, venues. Safe to rerun | Every environment. Hosted: load by hand ([DEPLOYMENT.md](DEPLOYMENT.md#4-load-reference-data)) |
| [`seeds/dev/`](../supabase/seeds/dev/) | Test accounts and sample data | **Local only.** Loaded by `db reset` |
| [`seeds/scripts/`](../supabase/seeds/scripts/) | Generators for suburbs and venues, and the bulk mock-data script | Run by hand |

Venues come from BadmintonHub (permission needed before real users) and
suburbs from GeoNames (credit needed). Regenerate with
`python3 supabase/seeds/scripts/generate_venues.py` or `generate_suburbs.py`.

## Useful queries

```sql
-- What a table or function is for
select obj_description('public.game_post'::regclass);
\df+ public.search_games              -- in psql

-- Which migrations are applied
select version from supabase_migrations.schema_migrations order by 1;

-- Policies on a table
select policyname, cmd from pg_policies where tablename = 'game_post';

-- Scheduled jobs and their recent runs
select jobname, schedule, active from cron.job;
select * from cron.job_run_details order by start_time desc limit 10;

-- Run the nightly rating step now (local)
select private.rate_new_results();
```

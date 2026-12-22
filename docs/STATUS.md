# Project status

Where things stand at handover, **20 December 2026**. Update this file when
any of it changes.

## Summary

- **Code:** the player app, admin console and backend are feature-complete
  for the agreed scope and run end to end locally (60 migrations, both apps
  build and their tests pass, 0 known dependency vulnerabilities). The
  database suites pass: `api_test.py` 359 of 359, `rls_test.sh` 350 of 350
  (22 December 2026).
- **Deployment:** **none.** Neither app is hosted, and there's no Supabase
  project to hand over: create a new one following
  [DEPLOYMENT.md](DEPLOYMENT.md).

## What's built

| Area | Player app | Backend | Admin console |
|---|---|---|---|
| Sign-up, sign-in, Google, age gate, password reset | ✅ | ✅ | – |
| Profiles, pictures, availability, privacy, account deletion | ✅ | ✅ | Read |
| Post, find, join, invite, cancel games; full games; unlisted venues | ✅ | ✅ | Read |
| My Games and game history | ✅ | ✅ | – |
| Record, confirm, dispute and expire results | ✅ | ✅ | Read |
| Singles ratings, grades, leaderboards, rating notifications | ✅ | ✅ | Read |
| Blocking and reporting | ✅ | ✅ | Read reports and evidence |
| Notifications (in-app, live) and email | ✅ | ✅ (email needs Resend) | Send a notice |
| No-shows, withdrawals, reliability | ✅ | ✅ | Read |
| Venue map pins (automatic geocoding) | – | ✅ (needs Vault setup) | – |
| Home-page announcements | ✅ Shown | ✅ | ✅ Manage |
| Installable on phones (web app manifest) | ✅ | – | – |

## Not built

| Item | Notes |
|---|---|
| Admin moderation: suspend accounts, hide posts, resolve reports, activity log | Needs database work: [ADMIN.md](ADMIN.md#database-work-still-needed) (DB01–DB08) |
| Resolving disputes | Admins can see them; no one can resolve them. Disputed results stay held |
| Groups screens | Backend complete; no player screens |
| Mini Leagues | Out of scope. Read-only pages; creating and joining show "unavailable" |
| Doubles ratings | Doubles results are recorded but not rated ("Doubles coming soon" on Rankings) |
| Suggest an unlisted venue to admins | Shows "Coming soon" (`VenuePicker.jsx`) |
| Pre-game quick messages ("Running late") | A match only exists after a result is recorded |
| Match reminders | No reminder notification yet |
| Distance to a game | Not calculated |
| Image upload for announcements | API mode takes image URLs only |

## Decisions still open

| Question | Current behaviour |
|---|---|
| Should hosts be able to delete games, and should that affect rankings? | Hosts can only cancel. `delete_game_post` exists but the app doesn't use it |
| Hide the exact venue until a player is accepted? | Venue shown to everyone |
| Reliability formula and the 24 h / 48 h windows | As in [FEATURES.md](FEATURES.md#notifications-and-reliability-m5), awaiting sign-off |
| Report categories and limits | As in FEATURES.md, awaiting sign-off |
| Result flag thresholds | Placeholders |
| Should the nightly rating run be 2 am Melbourne year-round? | `0 15 * * *` UTC: 2 am in daylight saving, 1 am otherwise |
| CAPTCHA | Built, off |

## Before going live

1. Create the Supabase project and deploy ([DEPLOYMENT.md](DEPLOYMENT.md)).
2. Get permission for the BadmintonHub venue list; add GeoNames and
   OpenStreetMap credits; publish terms and privacy pages.
3. Set up Resend on a domain the client controls; turn CAPTCHA on.
4. Use separate staging and production Supabase projects.

## Known issues and tech debt

- **No CI.** Builds, tests and deploys are manual.
- **`match_result.status = 'rejected'`** is allowed by the table but nothing
  sets it.
- **`delete_game_post`** is unused by the app but still callable.
- **The rating engine** has exploratory checks only
  ([`supabase/tests/rating/`](../supabase/tests/rating/)), not an automated
  suite.
- **Naming leftovers:** groups were "clubs" until October 2026; old
  migrations and some admin compatibility aliases still say club.
- **Ruby dependency:** the API spec generator shells out to Ruby for YAML.

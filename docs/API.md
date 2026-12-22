# API

What the player app can call. There's no custom server: the app calls
Supabase directly, mostly through SQL functions.

- **Full detail** (parameters, response shapes, examples, errors):
  [openapi.yaml](openapi.yaml), generated from the running database. Open it
  in https://editor.swagger.io.
- **A single function's contract:** its `comment on function` in the
  migration, or `\df+ public.<name>` in psql.
- **How the app calls them:**
  [`frontend/src/services/badmintonApi.js`](../frontend/src/services/badmintonApi.js),
  one JavaScript function per call.
- **Admin console:** it uses its own Edge Function; see [ADMIN.md](ADMIN.md).

## How calls work

```js
// A function. Parameters start with p_. The result is camelCase JSON shaped for the screen.
const { data, error } = await supabase.rpc("search_games", { p_query: "tonight" });

// A table, where no function exists. Columns are snake_case. RLS decides what you see.
const { data, error } = await supabase.from("game_post").insert({ ... }).select().single();
```

In the app, use `rpc()` and `unwrap()` from
[`services/api.js`](../frontend/src/services/api.js). They throw an `ApiError`
whose `message` is written for players and can be shown as it is.

| `error.code` | Meaning |
|---|---|
| `23514` | A rule was broken: 4-hour cutoff, game full, bad score, rate limit |
| `23505` | Already done or taken: already requested, username taken |
| `42501` | Not allowed: not yours, not registered, or not found (blocks show up as this, without saying so) |
| `22023` | An invalid value |

Until a player passes the age gate (`get_my_home().registered` is false),
lists come back empty and details null. Send them to
`/complete-registration`.

## Functions

### Account and profile

| Function | Does |
|---|---|
| `is_username_available` | Checks a username before sign-up. The only function open to signed-out visitors |
| `register_player` | Completes the 18+ age gate (Google sign-ups) |
| `get_my_home` | Home page: name, rating card, next games, unread count, `registered` |
| `get_my_profile` / `update_my_profile` | Own profile and settings, including the email opt-out. Send only what changed |
| `set_my_profile_picture` / `remove_my_profile_picture` | After uploading to `avatars/<your id>/…`. Return `previousPath` to delete |
| `delete_my_account` | Anonymises the account. Results and rankings stay as "Deleted User" |

### Finding and posting games

| Function | Does |
|---|---|
| `get_game_form_options` | Post a Game form: formats, styles, levels, limits, who you can post as |
| `search_venues` | Venue dropdown. Name, suburb, address or postcode; tolerates typos |
| *(table)* `game_post` insert | Posting a game. Use `venue_id`, or `venue_name` + `venue_address` + `suburb` for an unlisted venue |
| `search_games` | Find Games. `p_query` understands places, days ("tonight"), times ("6pm"), levels, formats |
| `search_players` | Find Games, Players tab. Discoverable players only |
| `get_game_details` | Game Details: card, host, players, `myStatus`, `hostActions`, `matches`, cancellation reason |
| `get_my_games` | My Games: upcoming and past games you host or play in. Hosts get `pendingRequests` |
| `get_my_game_history` | Game history in a date range, with results; includes cancelled games |

### Joining, invitations and hosting

| Function | Who | Does |
|---|---|---|
| `request_to_join` | Player | Ask to join, with an optional note (300 chars) |
| `withdraw_request` | Player | Withdraw a request or an accepted place. Within 24 h of the start it's a late withdrawal |
| `get_join_requests` | Host | Play Request screen: requests with each requester's level, rating, reliability |
| `accept_request` / `decline_request` | Host | Answer a request. A declined player can't ask again |
| `invite_to_game` / `withdraw_invite` | Host | Invite players to an open game; take an invitation back |
| `invite_player` | Player | Request Game: create a private singles game for one invited player |
| `accept_invite` / `decline_invite` | Invited player | Answer an invitation. Accepting joins straight away |
| `cancel_game_post` | Host | Cancel, with a reason. Not within 4 h of the start if others are in it |
| `mark_no_show` / `clear_no_show` | Host | From the start until 48 h after the game ends |
| `delete_game_post` | Host | Not used by the app: hosts cancel instead |

### Results and rankings

| Function | Does |
|---|---|
| `submit_result` | Record a result. Creates the match; the server checks scores and picks the winner |
| `confirm_result` / `raise_dispute` | The other side confirms, or disputes with a reason |
| `get_match` | Match Details and the result screens |
| `get_my_pending_results` | Results waiting for me, and mine waiting for others |
| `get_rating_summary` | Rating card: rating, grade, placement progress, ranks |
| `get_rating_trend` | Rating over time, for the chart |
| `get_leaderboard` | `p_scope`: `state` or `nearby`. Established players only |
| `get_match_messages` | Preset quick messages in a match. Send by inserting into `match_message` |

### Players, safety and notifications

| Function | Does |
|---|---|
| `get_player_profile` | Another player's profile; null when it's private to you |
| `get_player_history` | A player's confirmed matches |
| `block_player` / `unblock_player` / `get_blocked_players` | One-sided blocking, with an optional category and reason |
| `report_player` / `report_post` / `report_group` / `report_league` | Report, with a category and required details. 5 an hour, 20 a day |
| `get_notifications` / `mark_all_notifications_read` | The notification list. Mark one read with an `update` on `notification` |

### Admin and internal

| Function | Who calls it |
|---|---|
| `admin_rebuild_ratings`, `admin_delete_game_post`, `admin_game_post_deletion_impact` | Admins. Refused by the admin console's API (they change rankings) |
| `geocode_claim_batch`, `geocode_complete`, `geocode_release` | The `geocode-venues` Edge Function only |

## Direct table calls

The few places the app uses tables instead of functions:

| Table | Call | For |
|---|---|---|
| `game_post` | `insert` | Posting a game |
| `notification` | `select` with `count`, `update is_read` | Unread badge, marking one read |
| `match_message` / `match_message_template` | `insert` / `select` | Quick messages |
| `mini_league`, `league_standing` | `select` | Mini League pages (read only) |
| `storage.from("avatars")` | `upload`, `getPublicUrl`, `remove` | Profile pictures (2 MB, JPEG/PNG/WebP) |

## Realtime

| Channel | Gives |
|---|---|
| `postgres_changes` on `public.notification` | New notifications. RLS sends each player only their own |
| `match:{matchId}:messages` (private, event `message`) | Quick messages as they're sent |

## Adding or changing a function

1. Write it in a new migration, with `comment on function` describing how to
   call it and what it returns.
2. Add it to `RPCS` in
   [`supabase/scripts/build_openapi.py`](../supabase/scripts/build_openapi.py).
   Write functions get no sample calls.
3. `npx supabase migration up`, then
   `python3 supabase/scripts/build_openapi.py` to rebuild `openapi.yaml`.
4. Add a wrapper to `badmintonApi.js`.

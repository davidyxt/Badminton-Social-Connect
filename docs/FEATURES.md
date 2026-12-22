# Features

What the app does and the rules behind it. The rules are enforced in the
database, so the numbers here come from the SQL functions; if you change
one, change it there. Function names are listed in [API.md](API.md).

Modules (from the original requirements): M1 Find games, M2 Results and
rankings, M3 Reporting and blocking, M4 Registration and sign-in, M5 Trust and
reliability, M6 Groups. Backlog ids (BL-0xx) appear in migration names.

## Contents

- [Registration and sign-in (M4)](#registration-and-sign-in-m4)
- [Games (M1)](#games-m1)
- [Results and rankings (M2)](#results-and-rankings-m2)
- [Blocking and reporting (M3)](#blocking-and-reporting-m3)
- [Notifications and reliability (M5)](#notifications-and-reliability-m5)
- [Groups (M6)](#groups-m6)
- [Mini Leagues](#mini-leagues)

## Registration and sign-in (M4)

Handled by Supabase Auth; the app has no auth server.

- **Email sign-up:** name, username, email, date of birth, state, password,
  18+ and terms boxes. The player must verify their email before logging in.
- **Google:** first sign-in creates the account. Google gives no date of
  birth, so the player completes `/complete-registration` once.
- **Age gate:** under-18s are refused. Until a player passes the gate, the
  database hides every other player and game from them.
- **Username:** required, unique ignoring case, the only name other players
  see. Real names stay in `player_private`.
- **Password:** 8+ characters with lowercase, uppercase and a digit (checked
  by Supabase and by the forms in `utils/passwordPolicy.js`).
- **Reset password:** the link works once, for 1 hour, in any browser. The
  request page never reveals whether an account exists.
- **Idle sign-out:** after 7 days without activity (the free Supabase plan
  doesn't enforce this, so the app does: `config/session.js`). The admin
  console signs out after 30 minutes.
- **CAPTCHA** (Cloudflare Turnstile) is built but off. Turn it on before
  launch ([DEPLOYMENT.md](DEPLOYMENT.md#5-auth-settings)).
- **Delete account:** anonymises the player as "Deleted User"; their results
  and rankings stay.

Routes: `/login`, `/signup`, `/auth/callback` (Google returns here),
`/auth/confirmed` (email link), `/forgot-password`, `/reset-password`,
`/complete-registration`. Code: `services/authService.js`,
`context/AuthContext.jsx`, `components/auth/ProtectedRoute.jsx`.

## Games (M1)

**Posting.** Format `singles`, `doubles` or `mixed_doubles`; style `social` or
`competitive`; level `any`, `beginner`, `intermediate` or `advanced`; 15–240
minutes; 2–64 players including the host; start in the future; notes up to
300 characters; title up to 80 (shown as "Badminton game" when empty). The
venue is either from the list or typed in (name, address, suburb). Typed
venues aren't added to the list. A player can also post for a group they
admin.

**Visibility.** `public` games appear in Find Games. `invite_only` games
don't; only the people in them can see them. Full games are visible only to
their organisers and accepted players.

**Finding.** One search bar that understands a place (suburb, venue,
postcode), a day (`tonight`, `weekend`, `sat`), a time (`morning`, `6pm`), a
date (`10/10`, `oct`), a level, format or style, or title words. Times are
Melbourne time.

**Joining.**

- A player asks to join, with an optional note (300 characters) only the
  host sees. The host accepts or declines.
- A declined player can't ask again. One who withdrew can.
- Accepting the last place makes the game `full` and declines every pending
  request ("the game is full"). If someone leaves before the start, it
  reopens.

**Invitations.**

- The host can invite players to an open game. Each unanswered invitation
  holds a place, so the host can't accept requests into places held by
  invitations.
- Accepting an invitation joins straight away. The host can withdraw one.
- **Request Game** (from a player's profile) creates a private singles game
  for one invited player. At most 10 unanswered invitations at a time.
- Blocking either way closes open invitations between the two players.

**Cancelling.**

- Hosts cancel; they don't delete. Cancelled games stay in history.
- A game with other players in it can't be cancelled within 4 hours of the
  start.
- A game nobody else joined can be cancelled any time, as long as it has no
  result.
- The host gives a reason, which players see in the notice and on Game
  Details.
- Deleting is parked: it would remove results from rankings, and the team
  hasn't decided whether it should.

**My Games and history.** Upcoming and past games the player hosts or plays
in. Hosts see "Review 3 Requests". History takes a date range and includes
cancelled games and results.

## Results and rankings (M2)

**Recording.** Any accepted player records the result after the game has
started. The server checks:

- everyone in the match is accepted in the game;
- singles is 1 v 1; doubles has a partner and 2 opponents;
- 2 or 3 games to 21, win by 2, capped at 30, a third game only at one all;
- the same two sides are recorded only once per game.

The server works out the winner.

**Confirming.** Only the other side can confirm or dispute (with a reason).
After 7 days without an answer the result `expires`, never counts, and can be
recorded again. A disputed result never changes a rating; admins can see
disputes but can't resolve them yet.

**Ratings.**

- **Singles only.** Doubles results are recorded but never rated.
- **When:** once a night, by the `rate-confirmed-results` job at 15:00 UTC.
  Nothing changes when a result is confirmed; players are notified when their
  rating changes.
- **How:** a Bayesian score rating, so margins matter, not just the win.
- **Starting rating:** from the self-rated band at sign-up: Beginner 1100,
  Lower intermediate 1300, Intermediate 1500, Upper intermediate 1700,
  Advanced 1900. Uncertainty (RD) starts at 350 and falls with play.
- **Provisional until established:** 10 rated singles matches against at
  least 5 opponents, with RD ≤ 160. Until then there's no grade and no
  leaderboard place; the card shows placement progress.
- **Grades:** C5 (below 980) up to A1 (2020+), in 80-point steps.

Run the nightly step locally with `select private.rate_new_results();`.

**Leaderboards.** By state or by suburb ("nearby"). Established,
discoverable players only. Ties share a rank.

**Flags for admins.** Logged in `result_flag`; never blocks a result. The
thresholds are placeholders to confirm:

- `repeat_pairing`: 3+ results between the same players in 7 days;
- `unusual_win_pattern`: lopsided records between the same players;
- `rating_swing`: one match moved a rating by more than 150.

**Quick messages.** Preset only (`on_my_way`, `running_late_5`, `good_game`
and others), 20 per 10 minutes. A match exists only once a result is
recorded, so they can't be sent before the game.

## Blocking and reporting (M3)

**Blocking is one-sided.** If Pat blocks Quinn:

| | Pat (blocker) | Quinn (blocked) |
|---|---|---|
| Sees the other in search, rosters, profile | Yes, with a Blocked badge | No |
| Sees games the other organises | Yes, but can't join | No |
| Is told about the block | – | No. Pat just can't be found |

- Blocking closes requests and places between them in upcoming games either
  organises.
- A game both are already in keeps both.
- On leaderboards, the row shows without a picture and can't be clicked.
- Unblocking restores visibility; closed requests stay closed.

**Reporting.**

- A player, game, group or league can be reported.
- Categories: `harassment`, `inappropriate_content`, `fake_account`, `spam`,
  `safety_concern`, `underage`, `other`. Details are required (up to 1,000
  characters).
- The server stores a snapshot of what was reported, so moderators see it
  even if it's edited later.
- Limits: 5 an hour, 20 a day, one open report per item.

## Notifications and reliability (M5)

**Notifications** are created for:

- join requests, acceptances, declines and withdrawals;
- invitations and their answers;
- cancellations (with the reason) and removals;
- no-shows;
- results to confirm, confirmed, disputed and expired;
- rating changes.

Blocking never creates one. Each notification can also be emailed (players
can opt out). New ones arrive live over Realtime.

**Withdrawals and no-shows.**

| Who | Rule |
|---|---|
| Player | Can withdraw any time before the start. Giving up an accepted place within 24 h is a **late withdrawal** |
| Host | Cancelling within 24 h of the start, with other players in the game, is a **late cancellation** |
| Host | Marks no-shows from the start until 48 h after the game ends, and can undo them in the same window |

**Reliability** (0–100%, shown as "96% reliable"):

```
100 × (attended + 2) ÷ (attended + 2 + no-shows + ½ × (late withdrawals + late cancellations))
```

New players start at 100%. One no-show on a first game gives 67%. The
formula and windows await team sign-off.

## Groups (M6)

Backend only; the player app has no group screens yet.

- A group (formerly "club") can post games. Any player can create one and
  becomes its first admin.
- Players join only by asking; a group admin approves.
- Admins can rename the group, post for it and manage members. A group
  always keeps at least one admin.
- Groups are deactivated, not deleted.

## Mini Leagues

Out of scope. The tables exist and the player app shows leagues read-only;
creating and joining show "unavailable". The admin console hides them unless
`NEXT_PUBLIC_ENABLE_MINI_LEAGUES=true`.

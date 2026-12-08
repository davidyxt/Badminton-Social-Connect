// Player app adapter over the Supabase database API.
//
// Every page imports this module as `api`. Each function wraps one database
// function (supabase.rpc) or, where no function exists, one RLS-protected
// table query. RPC parameters are p_* snake_case; the RPCs already return
// camelCase objects shaped for the screens, so most functions pass them
// through. Errors are ApiError (see ./api.js) with a message safe to show.
//
// Contracts: docs/badminton-social-connect-api_v1.2.yaml and the
// `comment on function` text in supabase/migrations.

import { supabase } from "./supabase";
import { rpc, unwrap } from "./api";

const list = (value) => (Array.isArray(value) ? value : []);

// --------------------------------------------------------------------------
// Session and players
// --------------------------------------------------------------------------

export async function getCurrentUserId() {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

export const getMyHome = () => rpc("get_my_home");

export const getMyProfile = () => rpc("get_my_profile");

export const updateMyProfile = (draft) =>
  rpc("update_my_profile", {
    p_username: draft.username ?? null,
    p_first_name: draft.firstName ?? null,
    p_last_name: draft.lastName ?? null,
    p_self_rating_band: draft.selfRatingBand ?? null,
    p_bio: draft.bio ?? null,
    p_suburb: draft.suburb ?? null,
    p_is_discoverable: draft.isDiscoverable ?? null,
    p_preferred_format: draft.preferredFormat ?? null,
    p_email_notifications: draft.emailNotifications ?? null,
    // An empty list clears availability; null leaves it unchanged.
    p_availability: Array.isArray(draft.availability)
      ? draft.availability
      : null,
    // An empty string clears the note; null leaves it unchanged.
    p_availability_note:
      draft.availabilityNote === undefined ? null : draft.availabilityNote,
  });

// Another player's public profile. Null when it is private to the caller,
// either side blocked the other, or the account was deleted.
export const getPublicPlayerProfile = (playerId) =>
  rpc("get_player_profile", { p_player_id: playerId });

// A player's name and level for headers. Uses the caller's own profile for
// themselves and the public profile for anyone else, so it never reads
// another player's private rows.
export async function getPlayer(playerId) {
  const me = await getCurrentUserId();
  const p =
    playerId === me
      ? await getMyProfile()
      : await getPublicPlayerProfile(playerId);
  if (!p) return null;
  return {
    ...p,
    playerId: p.id ?? playerId,
    displayName: p.username || p.name || "Player",
    selfRatingBand: p.selfRatingBand ?? p.level ?? null,
  };
}

export const searchPlayers = async (query) =>
  list(await rpc("search_players", { p_query: query?.trim() || null }));

// Up to 100 discoverable players, as { playerId, displayName }, for pages
// that only need names.
export const listPlayers = async () =>
  list(await rpc("search_players", { p_query: null, p_limit: 100 })).map(
    (p) => ({
      ...p,
      playerId: p.id,
      displayName: p.name,
    }),
  );

export const mapPlayer = (p) => ({
  ...p,
  id: p.id ?? p.playerId,
  name: p.name ?? p.displayName ?? "Player",
  initials: p.initials ?? "P",
  rank: p.rank ?? p.level ?? "Unrated",
  location: p.location ?? null,
});

export const reportPlayer = (playerId, reason, category = "other") =>
  rpc("report_player", {
    p_player_id: playerId,
    p_category: category,
    p_reason: reason,
  });

// --------------------------------------------------------------------------
// Ratings and rankings (singles only)
// --------------------------------------------------------------------------

export const getRatingSummary = (playerId = null) =>
  rpc("get_rating_summary", { p_player_id: playerId });

export const getRatingTrend = (days = 30, playerId = null) =>
  rpc("get_rating_trend", { p_player_id: playerId, p_days: days });

export const getLeaderboard = (scope = "state") =>
  rpc("get_leaderboard", { p_scope: scope });

// --------------------------------------------------------------------------
// Games
// --------------------------------------------------------------------------

// Game cards from search_games / get_game_details already carry title,
// format, date, time, location and status. host is called organiser on
// search cards.
export const mapGame = (g) => {
  const host = g.host ?? g.organiser ?? null;
  return {
    ...g,
    id: g.id ?? g.postId,
    title: g.title || "Badminton game",
    format: g.format || "Badminton",
    date: g.date || "Date TBC",
    time: g.time || "Time TBC",
    location: g.location || g.suburb || "Location TBC",
    host: host && { ...host, isGroup: Boolean(host.isGroup ?? host.isClub) },
  };
};

export const searchGames = async (query, format = "all") => {
  const result = await rpc("search_games", {
    p_query: query?.trim() || null,
    p_format: format && format !== "all" ? format : null,
  });
  // The function returns the card array; tolerate an { open: [...] } wrapper.
  return list(Array.isArray(result) ? result : result?.open);
};

export async function getGame(postId) {
  const card = await rpc("get_game_details", { p_post_id: postId });
  if (!card) return null;
  return {
    ...mapGame(card),
    players: list(card.players).map(mapPlayer),
  };
}

// Post a Game. No RPC exists: the insert is checked by the game_post RLS
// policy "post as yourself or on behalf of your club".
// Where a game is played (form.place):
//   { mode: "listed", venue: { id, name, suburb, address } }   from searchVenues
//   { mode: "unlisted", name, address, suburb }                typed by the organiser
// An older form with only form.venue (a suburb) still works.
function placeColumns(form) {
  const place = form.place;
  if (place?.mode === "listed" && place.venue?.id) {
    // The backend sets the suburb from the venue.
    return { venue_id: place.venue.id, suburb: place.venue.suburb || null };
  }
  if (place?.mode === "unlisted") {
    const name = place.name?.trim();
    const address = place.address?.trim();
    const suburb = place.suburb?.trim();
    if (!name || !address || !suburb) {
      throw new Error("Enter the venue name, address and suburb.");
    }
    return { venue_name: name, venue_address: address, suburb };
  }
  if (form.venue?.trim()) return { suburb: form.venue.trim() };
  throw new Error("Choose a venue, or enter one that is not listed.");
}

export async function createGame(form) {
  if (!form.date || !form.startTime) {
    throw new Error("Date and time are required.");
  }
  const start = new Date(`${form.date}T${form.startTime}:00`);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid date or time.");
  const place = placeColumns(form);
  const organiserId = await getCurrentUserId();
  if (!organiserId) throw new Error("Please log in to post a game.");

  const row = await unwrap(
    supabase
      .from("game_post")
      .insert({
        organiser_id: organiserId,
        format: form.format,
        // The column defaults to 4, which is wrong for singles.
        player_limit: form.format === "singles" ? 2 : 4,
        // public: in Find Games, anyone can request. invite_only: not listed.
        visibility:
          form.visibility === "invite_only" ? "invite_only" : "public",
        ...place,
        proposed_time: start.toISOString(),
      })
      .select("post_id, format, suburb, proposed_time, status, visibility")
      .single(),
  );
  const venueName =
    form.place?.mode === "listed"
      ? form.place.venue.name
      : form.place?.mode === "unlisted"
        ? form.place.name.trim()
        : row.suburb;
  return { ...form, id: row.post_id, ...row, venue: venueName };
}

// Venues for the Post a Game picker: name, suburb, address or postcode,
// typos tolerated, best matches first.
export const searchVenues = async (query) =>
  list(
    await rpc("search_venues", {
      p_query: query?.trim() || null,
      p_state: null,
      p_limit: 8,
    }),
  );

export const requestToJoin = (postId, message = null) =>
  rpc("request_to_join", { p_post_id: postId, p_message: message });

export const withdrawRequest = (postId) =>
  rpc("withdraw_request", { p_post_id: postId });

// Invite players to one of your games. Each invitation holds a place until
// it is answered, withdrawn or the game starts. Returns how many were invited.
export const inviteToGame = (postId, playerIds, message = null) =>
  rpc("invite_to_game", {
    p_post_id: postId,
    p_player_ids: playerIds,
    p_message: message?.trim() || null,
  });

export const withdrawInvite = (postId, playerId) =>
  rpc("withdraw_invite", { p_post_id: postId, p_player_id: playerId });

// Accepting joins the game straight away: the organiser does not approve it.
export const acceptInvite = (postId) =>
  rpc("accept_invite", { p_post_id: postId });

export const declineInvite = (postId) =>
  rpc("decline_invite", { p_post_id: postId });

export const getJoinRequests = async (postId) =>
  list(await rpc("get_join_requests", { p_post_id: postId }));

export const acceptRequest = (postId, playerId) =>
  rpc("accept_request", { p_post_id: postId, p_player_id: playerId });

export const declineRequest = (postId, playerId) =>
  rpc("decline_request", { p_post_id: postId, p_player_id: playerId });

// --------------------------------------------------------------------------
// Matches and results
// --------------------------------------------------------------------------

// Null unless the caller played in the match.
export const getMatch = (matchId) => rpc("get_match", { p_match_id: matchId });

// games: [[mine, theirs], ...] from the submitter's side, 2 or 3 games.
export const submitResult = (postId, opponentIds, partnerId, games) =>
  rpc("submit_result", {
    p_post_id: postId,
    p_opponent_ids: opponentIds,
    p_partner_id: partnerId ?? null,
    p_games: games,
  });

export const confirmResult = (resultId) =>
  rpc("confirm_result", { p_result_id: resultId });

export const raiseDispute = (resultId, reason) =>
  rpc("raise_dispute", { p_result_id: resultId, p_reason: reason });

// --------------------------------------------------------------------------
// Notifications
// --------------------------------------------------------------------------

// Own notifications, newest first. The argument is ignored: the RPC runs
// with the caller's rights. isRead and notificationId are kept for older
// callers (TopMenuBar).
export const getNotifications = async () =>
  list(await rpc("get_notifications", { p_limit: 50 })).map((n) => ({
    ...n,
    notificationId: n.id,
    isRead: !n.unread,
  }));

export const markNotificationRead = (notificationId) =>
  unwrap(
    supabase
      .from("notification")
      .update({ is_read: true })
      .eq("notification_id", notificationId),
  );

export const markNotificationsRead = () => rpc("mark_all_notifications_read");

// --------------------------------------------------------------------------
// Mini Leagues (out of scope for this release: read-only)
// --------------------------------------------------------------------------

const LEAGUES_UNAVAILABLE = "Mini Leagues are not available yet.";

export const mapLeague = (l) => ({
  ...l,
  id: l.leagueId,
  availability: l.status,
});

const toLeague = (r) => ({
  leagueId: r.league_id,
  name: r.name,
  organiserId: r.organiser_id,
  status: r.status,
  startDate: r.start_date,
  endDate: r.end_date,
});

const toStanding = (r) => ({
  leagueId: r.league_id,
  playerId: r.player_id,
  position: r.position,
  points: r.points,
  wins: r.wins,
  losses: r.losses,
});

export const listLeagues = async () =>
  list(await unwrap(supabase.from("mini_league").select("*"))).map(toLeague);

export async function getLeague(leagueId) {
  const row = await unwrap(
    supabase
      .from("mini_league")
      .select("*")
      .eq("league_id", leagueId)
      .maybeSingle(),
  );
  return row ? toLeague(row) : null;
}

export const getStandings = async (leagueId) =>
  list(
    await unwrap(
      supabase
        .from("league_standing")
        .select("*")
        .eq("league_id", leagueId)
        .order("points", { ascending: false }),
    ),
  ).map(toStanding);

export const getMyStandings = async (playerId) =>
  list(
    await unwrap(
      supabase.from("league_standing").select("*").eq("player_id", playerId),
    ),
  ).map(toStanding);

export const getLeagueMatches = async () => [];

export async function createMiniLeague() {
  throw new Error(LEAGUES_UNAVAILABLE);
}

export async function joinMiniLeague() {
  throw new Error(LEAGUES_UNAVAILABLE);
}

// Past games the caller hosted or played in, latest first, with their
// results. from/to are Dates (default: the last 30 days); format is
// "singles", "doubles" or null for both.
export const getMyGameHistory = async ({
  from,
  to,
  format,
  limit = 200,
  includeCancelled = true,
} = {}) =>
  list(
    await rpc("get_my_game_history", {
      p_from: from ? from.toISOString() : null,
      p_to: to ? to.toISOString() : null,
      p_format: format && format !== "all" ? format : null,
      p_limit: limit,
      p_include_cancelled: includeCancelled,
    }),
  ).map((g) => mapGame(g));

// Upcoming games: hosting, going, requested or invited, soonest first.
export const getMyUpcomingGames = async () =>
  list(
    await rpc("get_my_games", {
      p_filter: "all",
      p_when: "upcoming",
      p_include_pending: true,
      p_limit: 50,
    }),
  ).map((g) => mapGame(g));

// Give up an accepted place (or a pending request) before the start. Within
// 24 hours of the start it counts as a late withdrawal.
export const leaveGame = (postId) =>
  rpc("withdraw_request", { p_post_id: postId });

// Host: cancel an upcoming game (not within 4 hours of the start). Players
// are notified; the game stays visible as cancelled.
export const cancelGame = (postId, reason = null) =>
  rpc("cancel_game_post", {
    p_post_id: postId,
    p_reason: reason?.trim() || null,
  });

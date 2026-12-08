import {
  AlarmClock,
  BarChart3,
  CheckCircle2,
  CircleDot,
  ClipboardList,
  Trophy,
  XCircle,
} from "lucide-react";

// Icon and destination for each notification type, shared by the
// Notifications page and the dashboard's Recent Activity.

export function getNotificationIcon(type) {
  if (
    [
      "join_request",
      "request_accepted",
      "match_invite",
      "invite_accepted",
    ].includes(type)
  )
    return CheckCircle2;
  if (["result_submitted", "result_confirmed", "result_expired"].includes(type))
    return ClipboardList;
  if (type === "league_update") return Trophy;
  if (type === "match_reminder") return AlarmClock;
  if (
    [
      "request_declined",
      "request_withdrawn",
      "invite_declined",
      "game_cancelled",
      "game_removed",
    ].includes(type)
  )
    return XCircle;
  if (String(type || "").startsWith("rating")) return BarChart3;
  return CircleDot;
}

export function notificationPath(n) {
  // Rating changes from the nightly run open the Rankings screen.
  if (String(n.type || "").startsWith("rating")) return "/rankings";
  // The organiser reviews all requests attached to this game post.
  if (
    [
      "join_request",
      "request_withdrawn",
      "invite_declined",
      "invite_accepted",
    ].includes(n.type) &&
    n.postId
  )
    return `/play-requests/${n.postId}`;
  if (
    [
      "result_submitted",
      "result_confirmed",
      "result_expired",
      "dispute_update",
      "match_reminder",
    ].includes(n.type) &&
    n.matchId
  )
    return `/matches/${n.matchId}`;
  if (n.type === "request_accepted" && n.matchId)
    return `/matches/${n.matchId}`;
  if (n.postId) return `/games/${n.postId}`;
  if (n.matchId) return `/matches/${n.matchId}`;
  return null;
}

import { handle } from "./text";

// Players in one match: singles 2, doubles (and mixed) 4.
export const matchSize = (format) =>
  /double/i.test(String(format || "")) ? 4 : 2;

// Action tones: "add" (orange) is something you create, "review" (blue) is
// answering someone else; no tone is a plain outline button.

// What a past game's result looks like to the caller, and what they can do.
//   kind:   confirm | add | pending | won | lost | split | disputed |
//           expired | cancelled | none
//   label:  short chip text (no score: the score is on the game page)
//   versus: "vs @bob" (or "with @dan vs @alice & @carol")
//   action: { label, path, tone } when there is something to do, else null
//           (tapping the card opens the game, results included)
export function describeResult(game) {
  if (game.status === "cancelled") {
    return { kind: "cancelled", label: "Cancelled", versus: "", action: null };
  }
  // A game can hold several matches: describe the one that matters most to
  // the caller (one to review, then one waiting, disputed, the latest
  // confirmed).
  const all = game.matches || [];
  const byStatus = (s) => all.filter((m) => m.result?.status === s);
  const confirmed = byStatus("confirmed");
  const match =
    all.find((m) => m.result?.canConfirm) ||
    byStatus("pending")[0] ||
    byStatus("disputed")[0] ||
    confirmed[confirmed.length - 1] ||
    all.find((m) => m.result) ||
    all[0];
  const result = match?.result;
  const mySide = match?.mySide || "a";
  const otherSide = mySide === "a" ? "b" : "a";
  const names = (side) =>
    (match?.sides?.[side] || [])
      .filter((p) => !p.isMe)
      .map((p) => handle(p.name));
  const partner = names(mySide);
  const opponents = names(otherSide);
  const versus = match
    ? `${partner.length ? `with ${partner.join(" & ")} ` : ""}vs ${opponents.join(" & ") || "opponent"}`
    : "";
  const reviewPath = match?.matchId
    ? `/games/${game.id}#match-${match.matchId}`
    : `/games/${game.id}#results`;
  const recordPath = `/games/${game.id}/record-result`;
  // Another match fits only if the game has more players than one match
  // uses (singles 2, doubles 4).
  const canAddAnother =
    game.canRecordResult && (game.maxPlayers ?? 2) > matchSize(game.format);

  if (result?.canConfirm) {
    return {
      kind: "confirm",
      label: "Confirm result",
      versus,
      action: { label: "Review Result", path: reviewPath, tone: "review" },
    };
  }
  if (result?.status === "pending") {
    return {
      kind: "pending",
      label: "Awaiting confirmation",
      versus,
      action: null,
    };
  }
  if (result?.status === "confirmed") {
    // Several confirmed matches: count them ("Won 2 of 3").
    const wins = confirmed.filter((m) => m.result.iWon).length;
    const n = confirmed.length;
    const kind =
      n < 2
        ? result.iWon
          ? "won"
          : "lost"
        : wins * 2 > n
          ? "won"
          : wins * 2 < n
            ? "lost"
            : "split";
    return {
      kind,
      label: n < 2 ? (result.iWon ? "Won" : "Lost") : `Won ${wins} of ${n}`,
      versus,
      action: canAddAnother
        ? { label: "Add Another Result", path: recordPath }
        : null,
    };
  }
  if (result?.status === "disputed") {
    return {
      kind: "disputed",
      label: "Disputed",
      versus,
      action: null,
    };
  }
  if (result && game.canRecordResult) {
    return {
      kind: "expired",
      label: "Result expired",
      versus,
      action: { label: "Add Result", path: recordPath, tone: "add" },
    };
  }
  if (game.canRecordResult) {
    return {
      kind: "add",
      label: "No result yet",
      versus,
      action: { label: "Add Result", path: recordPath, tone: "add" },
    };
  }
  return {
    kind: "none",
    label: "No result",
    versus,
    action: null,
  };
}

// Needs the caller to do something: add a result or confirm one.
export const needsAction = (kind) =>
  kind === "add" || kind === "confirm" || kind === "expired";

// An upcoming game: the caller's part in it and what they can do.
//   kind: hosting | going | requested | invited
export function describeUpcoming(game) {
  const status = String(game.myStatus || "").toLowerCase();
  const players = game.maxPlayers
    ? `${game.playerCount ?? 0} of ${game.maxPlayers} players`
    : "";
  if (game.myRole === "host") {
    return {
      kind: "hosting",
      label: "Hosting",
      versus: players,
      // Requests waiting: say how many, in the "review" colour.
      action: game.pendingRequests
        ? {
            label: `Review ${game.pendingRequests} ${game.pendingRequests === 1 ? "Request" : "Requests"}`,
            path: `/play-requests/${game.id}`,
            tone: "review",
          }
        : { label: "Manage Players", path: `/play-requests/${game.id}` },
    };
  }
  if (status === "invited") {
    return {
      kind: "invited",
      label: "Invited",
      versus: players,
      action: {
        label: "View Invite",
        path: `/games/${game.id}`,
        tone: "review",
      },
    };
  }
  if (status === "pending" || status === "requested") {
    return {
      kind: "requested",
      label: "Request sent",
      versus: players,
      action: { label: "View Game", path: `/games/${game.id}` },
    };
  }
  return {
    kind: "going",
    label: "Going",
    versus: players,
    action: { label: "View Game", path: `/games/${game.id}` },
  };
}

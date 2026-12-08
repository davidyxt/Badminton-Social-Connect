import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarDays,
  CheckCircle2,
  Crown,
  MapPin,
  TriangleAlert,
} from "lucide-react";
import * as api from "../../services/badmintonApi";
import { DOT, handle } from "../../utils/text";
import "../../styles/MatchResultFlow.css";
import Notice from "../common/Notice";

const initialsOf = (name) =>
  String(name || "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

// Set scores come as [[21,17],...] or as a "21-17 18-21" string, side A's
// points first.
const setsOf = (result) =>
  (Array.isArray(result?.games) && result.games.length
    ? result.games
    : String(result?.score || "")
        .split(/\s+/)
        .filter(Boolean)
        .map((s) => s.split("-").map(Number))
  ).filter((g) => g.length === 2);

const STATUS_LABEL = {
  pending: "Awaiting confirmation",
  confirmed: "Confirmed",
  disputed: "Disputed",
  rejected: "Rejected",
};

// One match and its result: both sides, the score, each set, the rating
// change, and Confirm / Dispute when it is the caller's turn. Used on Game
// Details (several per game) and on Match Details for league matches.
//   match:     a match card from get_match or get_game_details.matches
//   showMeta:  show date and place (Game Details already shows them)
//   onChanged: called after a dispute so the parent can reload
function MatchResultCard({ match, showMeta = false, onChanged }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const result = match.result;
  const a = match.sides?.a || [];
  const b = match.sides?.b || [];
  const sets = setsOf(result);
  const setsWon = (side) =>
    sets.filter(([x, y]) => (side === "a" ? x > y : y > x)).length;
  const status = String(result?.status || "none");
  const nameOf = (players) =>
    players.map((p) => handle(p.name)).join(" & ") || "Unknown";

  const confirm = async () => {
    setError("");
    setBusy(true);
    try {
      const card = await api.confirmResult(result.id);
      navigate(`/matches/${match.matchId}/result-confirmed`, {
        state: { result: card?.result || null },
      });
    } catch (e) {
      setError(e.message || "Could not confirm the result.");
      setBusy(false);
    }
  };

  const dispute = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.raiseDispute(result.id, reason.trim());
      setDisputing(false);
      setReason("");
      await onChanged?.();
    } catch (err) {
      setError(err.message || "Could not dispute the result.");
    } finally {
      setBusy(false);
    }
  };

  const side = (key) => {
    const players = key === "a" ? a : b;
    const won = result?.winningSide === key;
    return (
      <div className={`match-side ${won ? "winner" : ""}`}>
        <div className="match-side-avatars">
          {players.map((p) => (
            <div key={p.id} className="match-side-avatar">
              {p.initials || initialsOf(p.name)}
            </div>
          ))}
        </div>
        <strong>{nameOf(players)}</strong>
        {result && (
          <span className="match-side-tag">
            {won && <Crown size={12} />}
            {players.some((p) => p.isMe) ? `You ${DOT} ` : ""}
            {won ? "Winner" : "Runner-up"}
          </span>
        )}
      </div>
    );
  };

  const playedAt = match.playedAt
    ? new Date(match.playedAt).toLocaleString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Date TBC";
  const change = result?.ratingChange;

  return (
    <section
      className="match-flow-card match-hero-card match-result-card"
      id={`match-${match.matchId}`}
    >
      <div className="match-hero-top">
        <span className="match-format-chip">
          {match.format || "Badminton"} match
        </span>
        <span className={`match-status-pill status-${status}`}>
          {STATUS_LABEL[status] || "No result"}
        </span>
      </div>

      <div className="match-versus">
        {side("a")}
        <div className="match-versus-score">
          {sets.length ? (
            <>
              <strong>
                {setsWon("a")} - {setsWon("b")}
              </strong>
              <span>SETS</span>
            </>
          ) : (
            <strong className="match-versus-vs">VS</strong>
          )}
        </div>
        {side("b")}
      </div>

      {sets.length > 0 && (
        <div className="match-set-list">
          {sets.map(([x, y], i) => (
            <div key={i} className="match-set">
              <span>SET {i + 1}</span>
              <strong>
                <em className={x > y ? "won" : ""}>{x}</em>-
                <em className={y > x ? "won" : ""}>{y}</em>
              </strong>
            </div>
          ))}
        </div>
      )}

      {showMeta && (
        <div className="match-meta">
          <span>
            <CalendarDays size={14} />
            {playedAt}
          </span>
          <span>
            <MapPin size={14} />
            {match.location || "Location TBC"}
          </span>
        </div>
      )}

      {(change || result?.ratingPending || result?.submittedBy) && (
        <div className="match-result-notes">
          {result?.submittedBy && (
            <p>
              Submitted by{" "}
              {[...a, ...b].some(
                (p) => p.isMe && p.id === result.submittedBy.id,
              )
                ? "you"
                : handle(result.submittedBy.name)}
              {status === "pending" && !result.canConfirm
                ? ". Waiting for the other side to confirm."
                : "."}
            </p>
          )}
          {change && (
            <p>
              Your rating {change.before} to {change.after} (
              {change.change >= 0 ? `+${change.change}` : change.change})
            </p>
          )}
          {result?.ratingPending && (
            <p>Ratings update after the nightly calculation.</p>
          )}
        </div>
      )}

      {status === "disputed" && result?.dispute && (
        <div className="match-result-dispute">
          <TriangleAlert size={16} />
          <p>
            {result.dispute.raisedByMe ? "You disputed this" : "Disputed"}
            {result.dispute.reason ? `: ${result.dispute.reason}` : "."} An
            admin will review it.
          </p>
        </div>
      )}

      {result?.canConfirm && (
        <div className="match-result-review">
          <p>Check the score, then confirm it or dispute it.</p>
          <div className="match-confirm-actions">
            <button
              type="button"
              className="match-confirm-button"
              disabled={busy}
              onClick={confirm}
            >
              <CheckCircle2 size={18} /> Confirm
            </button>
            <button
              type="button"
              className="match-dispute-button"
              disabled={busy}
              onClick={() => setDisputing((v) => !v)}
            >
              <TriangleAlert size={18} /> Dispute
            </button>
          </div>
          {disputing && (
            <form className="match-dispute-form" onSubmit={dispute}>
              <label htmlFor={`dispute-${match.matchId}`}>
                What is wrong with this score?
              </label>
              <textarea
                id={`dispute-${match.matchId}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
              <button
                type="submit"
                className="match-dispute-button"
                disabled={busy || !reason.trim()}
              >
                Submit Dispute
              </button>
            </form>
          )}
        </div>
      )}

      <Notice className="match-result-notice">{error}</Notice>
    </section>
  );
}

export default MatchResultCard;

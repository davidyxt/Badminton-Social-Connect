import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Clock3,
  ExternalLink,
  Lock,
  MailOpen,
  MapPin,
  Star,
  StickyNote,
  TriangleAlert,
  UserRound,
  Users,
} from "lucide-react";
import * as api from "../services/badmintonApi";
import Spinner from "../components/common/Spinner";
import ConfirmDialog from "../components/common/ConfirmDialog";
import MatchResultCard from "../components/game/MatchResultCard";
import HostGameActions from "../components/game/HostGameActions";
import { photoFor } from "../utils/gamePhoto";
import { matchSize } from "../utils/gameResult";
import "../styles/GameDetailsPage.css";
import { handle, hostName } from "../utils/text";
import Notice from "../components/common/Notice";

const initialsOf = (name) =>
  String(name || "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
const capitalise = (value) =>
  value
    ? String(value).charAt(0).toUpperCase() + String(value).slice(1)
    : "Unknown";

// What the caller's own request looks like, shown above the actions.
const STATUS_NOTE = {
  pending: "Request sent. The organiser will accept or decline it.",
  accepted: "You're in. See you on court.",
  declined: "The organiser declined your request for this game.",
};

function GameDetailsPage() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { gameId } = useParams();
  const [game, setGame] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  // Leave / cancel / delete: which confirmation is open, and its state.
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const g = await api.getGame(gameId);
        if (!g) throw new Error("This game is not available to you.");
        if (active) setGame(g);
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [gameId]);

  // Review Result and old match links land on #match-<id> (or #results):
  // scroll there once the game has loaded.
  useEffect(() => {
    if (!game || !hash) return;
    const id = decodeURIComponent(hash.slice(1));
    const frame = requestAnimationFrame(() =>
      document
        .getElementById(id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [game, hash]);

  const reload = async () => setGame(await api.getGame(gameId));

  const goBack = () =>
    window.history.length > 1 ? navigate(-1) : navigate("/find");

  // Runs one join action, then reloads the game so the buttons update.
  const act = async (action) => {
    setError("");
    setRequesting(true);
    try {
      await action(gameId);
      setGame(await api.getGame(gameId));
    } catch (e) {
      setError(e.message);
    } finally {
      setRequesting(false);
    }
  };

  const request = async () => {
    setError("");
    setRequesting(true);
    try {
      await api.requestToJoin(gameId);
      navigate(`/games/${gameId}/request-confirmation`, {
        state: { player: game.host, confirmed: true },
      });
    } catch (e) {
      setError(e.message || "Could not send request.");
    } finally {
      setRequesting(false);
    }
  };

  const host = game?.host || {};
  const players = game?.players || [];
  const openSpots = Math.max(0, (game?.maxPlayers || 0) - players.length);
  const myStatus = String(game?.myStatus || "").toLowerCase();
  const status = String(game?.status || "").toLowerCase();
  const locationDetail = [game?.address, game?.suburb].find(
    (v) => v && v !== game.location,
  );
  const upcoming = ["open", "full"].includes(status);
  // Matches already played from this game, with any recorded result.
  const played = (game?.matches || []).filter((m) => m.matchId);
  const hasResult = played.some((m) => m.result);
  const confirmedCount = players.filter((p) => !p.invited).length;
  const invitedCount = players.filter((p) => p.invited).length;
  const inviteOnly = game?.visibility === "invite_only";
  // Leaving, cancelling and deleting.
  const startsAt = game?.startsAt ? new Date(game.startsAt) : null;
  const beforeStart = startsAt ? startsAt > new Date() : false;
  // Played (or at least started): the page becomes a recap with the result
  // on top and no joining, leaving or open spots.
  const isPast =
    status !== "cancelled" &&
    (status === "completed" || (startsAt != null && !beforeStart));
  const showRecord =
    game?.canRecordResult &&
    !(hasResult && (game.maxPlayers ?? 2) <= matchSize(game.format));
  const lateNow = startsAt ? startsAt - Date.now() < 24 * 3600 * 1000 : false;
  const canLeave =
    !game?.canManage && myStatus === "accepted" && upcoming && beforeStart;
  const waiting = game?.pendingRequests || 0;

  const leave = async () => {
    setBusy(true);
    setError("");
    try {
      await api.leaveGame(gameId);
      setNotice("You left this game. The host has been told.");
      setDialog(null);
      await reload();
    } catch (e) {
      setError(e.message || "That did not work. Try again.");
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  const canRequest =
    !game?.canManage &&
    !inviteOnly &&
    status === "open" &&
    !isPast &&
    !["pending", "accepted", "invited"].includes(myStatus);

  return (
    <div className="game-details-page">
      <header className="game-details-header">
        <button
          type="button"
          className="game-details-back"
          onClick={goBack}
          aria-label="Back"
        >
          <ArrowLeft size={22} />
        </button>
        <h1>Game Details</h1>
      </header>

      {loading && <Spinner label="Loading game" />}

      {!game && error && (
        <div className="details-empty-state">
          <TriangleAlert size={26} />
          <p role="alert">{error}</p>
          <button
            type="button"
            className="details-profile-button"
            onClick={() => navigate("/find")}
          >
            Find other games
          </button>
        </div>
      )}

      {game && (
        <>
          <section
            className="game-details-image"
            style={{
              backgroundImage: `url(${game.imageUrl || photoFor(game.id)})`,
            }}
          >
            <div className="game-details-badges">
              <span className="details-format-badge">{game.format}</span>
              {game.style && (
                <span className="details-style-badge">{game.style}</span>
              )}
              {game.rank && (
                <span className="details-format-badge">{game.rank}</span>
              )}
              {inviteOnly && (
                <span className="details-private-badge">
                  <Lock size={11} /> Invite only
                </span>
              )}
            </div>
          </section>

          <main className="game-details-content">
            <section className="details-card details-title-card">
              <h2>{game.title || "Badminton game"}</h2>
              <span
                className={`details-status-pill status-${isPast ? "completed" : status}`}
              >
                {isPast
                  ? confirmedCount > 1
                    ? "Played"
                    : "Not played"
                  : capitalise(game.status)}
              </span>
            </section>

            {isPast && (
              <section className="details-results" id="results">
                <div className="details-section-label">
                  {played.length > 1 ? "RESULTS" : "RESULT"}
                </div>
                {played.map((m) => (
                  <MatchResultCard
                    key={m.matchId}
                    match={m}
                    onChanged={reload}
                  />
                ))}
                {played.length === 0 && (
                  <div className="details-card details-no-result">
                    <p>
                      {confirmedCount > 1
                        ? "No result recorded yet."
                        : "Nobody else joined this game."}
                    </p>
                    <span>
                      {confirmedCount <= 1
                        ? "There is no result to add."
                        : game.canRecordResult
                          ? "Add the score so everyone's ratings can update."
                          : "A player from this game can add it."}
                    </span>
                  </div>
                )}
                {showRecord && (
                  <button
                    type="button"
                    className="details-request-button"
                    onClick={() => navigate(`/games/${gameId}/record-result`)}
                  >
                    {hasResult ? "Add Another Result" : "Add Result"}
                  </button>
                )}
              </section>
            )}

            <section className="details-card details-info-card">
              <div className="details-info-row">
                <div className="details-info-icon">
                  <Clock3 size={18} />
                </div>
                <div className="details-info-text">
                  <strong>
                    {game.date}, {game.time}
                  </strong>
                  {game.duration && <span>{game.duration}</span>}
                </div>
              </div>
              <div className="details-divider" />
              <div className="details-info-row">
                <div className="details-info-icon">
                  <MapPin size={18} />
                </div>
                <div className="details-info-text">
                  <strong>{game.location}</strong>
                  {locationDetail && <span>{locationDetail}</span>}
                  {game.mapsUrl && (
                    <a
                      className="details-maps-link"
                      href={game.mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open in Maps <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            </section>

            {game.notes && (
              <section className="details-card">
                <div className="details-section-label">NOTES</div>
                <div className="details-notes">
                  <StickyNote size={16} />
                  <p>{game.notes}</p>
                </div>
              </section>
            )}

            <section className="details-card">
              <div className="details-section-label">POSTED BY</div>
              <div className="details-host-row">
                <div className="details-host-avatar">
                  {host.initials || initialsOf(host.name)}
                </div>
                <div className="details-host-info">
                  <strong>{hostName(host) || "Not available"}</strong>
                  {host.rating != null && (
                    <div className="details-host-rating">
                      <Star size={13} fill="currentColor" />
                      <span>
                        Rating {host.rating}
                        {host.verifiedMatches != null
                          ? ` \u00B7 ${host.verifiedMatches} verified matches`
                          : ""}
                      </span>
                    </div>
                  )}
                  {host.reliability != null && (
                    <div className="details-reliability-row">
                      <div className="details-reliability-track">
                        <div
                          className="details-reliability-fill"
                          style={{ width: `${host.reliability}%` }}
                        />
                      </div>
                      <strong>{host.reliability}% reliable</strong>
                    </div>
                  )}
                </div>
              </div>
              {host.id && !host.isGroup && (
                <button
                  type="button"
                  className="details-profile-button"
                  onClick={() => navigate(`/players/${host.id}`)}
                >
                  View Full Profile
                </button>
              )}
            </section>

            <section className="details-card">
              <div className="details-card-header">
                <div className="details-section-label">
                  {upcoming && !isPast ? "PLAYERS GOING" : "PLAYERS"}
                </div>
                <div className="details-player-count">
                  <Users size={14} />
                  <strong>
                    {confirmedCount}
                    {game.maxPlayers ? ` of ${game.maxPlayers}` : ""} confirmed
                    {invitedCount > 0 ? ` \u00b7 ${invitedCount} invited` : ""}
                  </strong>
                </div>
              </div>
              <div className="details-player-list">
                {players.map((p) => (
                  <button
                    type="button"
                    className={`details-player${p.invited ? " details-player--invited" : ""}`}
                    key={p.id}
                    onClick={() => navigate(`/players/${p.id}`)}
                  >
                    <div className="details-player-avatar">
                      {p.initials || initialsOf(p.name)}
                    </div>
                    <strong>{handle(p.name)}</strong>
                    {p.host && <span className="details-host-badge">Host</span>}
                    {p.invited && (
                      <span className="details-invited-badge">Invited</span>
                    )}
                  </button>
                ))}
                {Array.from({ length: isPast ? 0 : openSpots }).map((_, i) => (
                  <div className="details-player" key={`open-${i}`}>
                    <div className="details-open-avatar">
                      <UserRound size={22} />
                    </div>
                    <strong>Open spot</strong>
                  </div>
                ))}
              </div>
            </section>

            <Notice reveal>{error}</Notice>

            {STATUS_NOTE[myStatus] &&
              !game.canManage &&
              upcoming &&
              !isPast && (
                <Notice tone="info">{STATUS_NOTE[myStatus]}</Notice>
              )}

            <Notice tone="success">{notice}</Notice>

            {status === "cancelled" && (
              <Notice tone="error">
                <p>This game was cancelled.</p>
                {game.cancellation?.reason && (
                  <p className="details-cancelled-reason">
                    Reason: {game.cancellation.reason}
                  </p>
                )}
              </Notice>
            )}

            {game.canManage && status !== "cancelled" && !isPast && (
              <button
                type="button"
                className="details-request-button"
                onClick={() => navigate(`/play-requests/${gameId}`)}
              >
                {waiting > 0
                  ? `Manage Players (${waiting} ${waiting === 1 ? "request" : "requests"})`
                  : "Manage Players"}
              </button>
            )}

            {myStatus === "invited" && !isPast && (
              <div className="details-invite-actions">
                <div className="details-invite-head">
                  <span className="details-invite-icon">
                    <MailOpen size={20} />
                  </span>
                  <div>
                    <strong>You're invited</strong>
                    <p>
                      {hostName(host) || "The organiser"} invited you to this
                      game. Accept to join straight away, no approval needed.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="details-request-button"
                  disabled={requesting}
                  onClick={() => act(api.acceptInvite)}
                >
                  Accept Invitation
                </button>
                <button
                  type="button"
                  className="details-profile-button"
                  disabled={requesting}
                  onClick={() => act(api.declineInvite)}
                >
                  Decline Invitation
                </button>
              </div>
            )}

            {canRequest && (
              <>
                <Notice tone="info">
                  The organiser reviews requests before you can join.
                </Notice>
                <button
                  type="button"
                  className="details-request-button"
                  disabled={requesting}
                  onClick={request}
                >
                  {requesting ? (
                    <Spinner inline label="Requesting" />
                  ) : (
                    "Request to Play"
                  )}
                </button>
              </>
            )}

            {myStatus === "pending" && !isPast && (
              <button
                type="button"
                className="details-request-button details-withdraw-button"
                disabled={requesting}
                onClick={() => act(api.withdrawRequest)}
              >
                Withdraw Request
              </button>
            )}

            {canLeave && (
              <button
                type="button"
                className="danger-button"
                onClick={() => setDialog("leave")}
              >
                Leave Game
              </button>
            )}
            <HostGameActions
              game={game}
              onCancelled={async () => {
                setNotice("Game cancelled. Every player has been told.");
                await reload();
              }}
            />
          </main>

          <ConfirmDialog
            open={dialog === "leave"}
            title="Leave this game?"
            message="Your place will open up for someone else and the host will be told."
            warning={
              lateNow
                ? "The game starts within 24 hours, so leaving now counts as a late withdrawal and lowers your reliability."
                : null
            }
            confirmLabel="Leave Game"
            cancelLabel="Stay in"
            tone="danger"
            busy={busy}
            onConfirm={leave}
            onCancel={() => setDialog(null)}
          />
        </>
      )}
    </div>
  );
}

export default GameDetailsPage;

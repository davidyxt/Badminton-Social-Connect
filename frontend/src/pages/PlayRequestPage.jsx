import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Lock, UserPlus } from "lucide-react";
import * as api from "../services/badmintonApi";
import Spinner from "../components/common/Spinner";
import InvitePicker from "../components/game/InvitePicker";
import HostGameActions from "../components/game/HostGameActions";
import "../styles/PlayRequestPage.css";
import { DOT, handle } from "../utils/text";
import Notice from "../components/common/Notice";

const statusLabel = (status) =>
  status
    ? String(status).charAt(0).toUpperCase() +
      String(status).slice(1).replaceAll("_", " ")
    : "Unknown";

// Organiser's page for one game: requests, invitations and who has joined.
function PlayRequestPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { requestId } = useParams();
  const initialRequest = location.state?.request;
  // Supports a game ID from Notifications and the older postId:playerId links.
  const postId =
    initialRequest?.postId ||
    initialRequest?.game?.postId ||
    initialRequest?.game?.id ||
    requestId?.split(":")[0];

  const [requests, setRequests] = useState([]);
  const [game, setGame] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(null);
  const [inviting, setInviting] = useState(false);
  const [invites, setInvites] = useState([]);
  const [inviteMessage, setInviteMessage] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const [rows, details] = await Promise.all([
      api.getJoinRequests(postId),
      api.getGame(postId),
    ]);
    setRequests(Array.isArray(rows) ? rows : []);
    setGame(details || rows?.[0]?.game || null);
  }, [postId]);

  useEffect(() => {
    let live = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        if (!postId) throw new Error("Missing game post ID.");
        await load();
      } catch (e) {
        if (live) setError(e.message || "Could not load this game.");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [postId, load]);

  // Runs one organiser action, then reloads the lists.
  const run = async (key, action, done = "") => {
    setSaving(key);
    setError("");
    setNotice("");
    try {
      await action();
      await load();
      if (done) setNotice(done);
    } catch (e) {
      setError(e.message || "That did not work. Try again.");
    } finally {
      setSaving(null);
    }
  };

  const respond = (request, accept) => {
    const playerId = request?.requester?.id;
    if (!playerId) return;
    run(request.id, () =>
      accept
        ? api.acceptRequest(postId, playerId)
        : api.declineRequest(postId, playerId),
    );
  };

  const withdraw = (request) =>
    run(
      request.id,
      () => api.withdrawInvite(postId, request.requester.id),
      `Invite to ${handle(request.requester.name)} withdrawn.`,
    );

  const sendInvites = () =>
    run(
      "invite",
      async () => {
        await api.inviteToGame(
          postId,
          invites.map((p) => p.id),
          inviteMessage,
        );
        setInvites([]);
        setInviteMessage("");
        setInviting(false);
      },
      `${invites.length} ${invites.length === 1 ? "invite" : "invites"} sent.`,
    );

  const byStatus = (status) => requests.filter((r) => r.status === status);
  const pendingRequests = byStatus("pending");
  const invited = byStatus("invited");
  const joined = byStatus("accepted");
  const earlier = requests.filter(
    (r) => !["pending", "invited", "accepted"].includes(r.status),
  );

  const max = game?.maxPlayers ?? 0;
  const acceptedCount = game?.playerCount ?? joined.length + 1;
  const invitedCount = game?.invitedCount ?? invited.length;
  const free = Math.max(0, max - acceptedCount - invitedCount);
  const upcoming =
    game?.status === "open" &&
    (!game?.startsAt || new Date(game.startsAt) > new Date());
  const inGameIds = requests
    .filter((r) => ["pending", "invited", "accepted"].includes(r.status))
    .map((r) => r.requester?.id);

  const card = (request, actions) => {
    const requester = request.requester || {};
    return (
      <section className="play-request-card" key={request.id || requester.id}>
        <div className="requester-main-row">
          <div className="requester-avatar">{requester.initials || "P"}</div>
          <div className="requester-info">
            <strong>
              {requester.name ? handle(requester.name) : "Player"}
            </strong>
            <div className="requester-rating">
              {requester.level || "Level unavailable"}
              {requester.rating != null
                ? ` ${DOT} ${requester.rating} rating`
                : ""}
            </div>
            <span
              className={`pending-pill status-${String(request.status || "unknown").toLowerCase()}`}
            >
              {statusLabel(request.status)}
            </span>
          </div>
        </div>
        {requester.message && (
          <div className="requester-message">{requester.message}</div>
        )}
        {actions}
      </section>
    );
  };

  return (
    <div className="play-request-page">
      <header className="play-request-header">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <h1>Manage Players</h1>
      </header>

      {loading && <Spinner label="Loading players" />}

      {!loading && (
        <main className="play-request-content">
          <section className="play-request-card">
            <div className="manage-title-row">
              <h2>{game?.title || "Your game"}</h2>
              {game?.visibility === "invite_only" && (
                <span className="manage-visibility">
                  <Lock size={12} /> Invite only
                </span>
              )}
            </div>
            <p className="manage-meta">
              {game?.format || "Badminton"}
              {game?.date ? ` ${DOT} ${game.date}` : ""}
              {game?.time ? ` ${DOT} ${game.time}` : ""}
            </p>
            {max > 0 && (
              <div className="manage-capacity" aria-label="Places">
                <div className="manage-capacity-bar">
                  <span
                    className="joined"
                    style={{ width: `${(acceptedCount / max) * 100}%` }}
                  />
                  <span
                    className="invited"
                    style={{ width: `${(invitedCount / max) * 100}%` }}
                  />
                </div>
                <div className="manage-capacity-legend">
                  <span>
                    <i className="joined" /> {acceptedCount} joined
                  </span>
                  <span>
                    <i className="invited" /> {invitedCount} invited
                  </span>
                  <span>
                    <i /> {free} free
                  </span>
                  <strong>of {max}</strong>
                </div>
              </div>
            )}
            <div className="play-request-card-header">
              <strong>
                {game?.status === "full"
                  ? "Full"
                  : `${pendingRequests.length} pending ${pendingRequests.length === 1 ? "request" : "requests"}`}
              </strong>
              <div className="manage-header-actions">
                {upcoming && free > 0 && !inviting && (
                  <button
                    type="button"
                    className="requester-secondary-button manage-invite-button"
                    onClick={() => setInviting(true)}
                  >
                    <UserPlus size={14} /> Invite
                  </button>
                )}
                <button
                  type="button"
                  className="requester-secondary-button"
                  onClick={() => navigate(`/games/${postId}`)}
                >
                  View Game
                </button>
              </div>
            </div>
          </section>

          <Notice className="manage-message" reveal>
            {error}
          </Notice>
          <Notice tone="success" className="manage-message">
            {notice}
          </Notice>

          {game?.status === "full" && (
            <p className="play-request-full-note">
              This game is full, so the remaining requests were closed and those
              players were told. If someone drops out, the game opens again.
            </p>
          )}

          {inviting && (
            <section className="play-request-card manage-invite-panel">
              <h3>Invite players</h3>
              <p className="manage-hint">
                Invited players hold a place and join as soon as they accept.
              </p>
              <InvitePicker
                selected={invites}
                onChange={setInvites}
                max={free}
                excludeIds={inGameIds}
              />
              <textarea
                className="manage-invite-message"
                placeholder="Add a message (optional)"
                maxLength={300}
                value={inviteMessage}
                onChange={(e) => setInviteMessage(e.target.value)}
              />
              <div className="requester-actions">
                <button
                  type="button"
                  className="decline-request-button"
                  onClick={() => {
                    setInviting(false);
                    setInvites([]);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="accept-request-button"
                  disabled={!invites.length || saving === "invite"}
                  onClick={sendInvites}
                >
                  {saving === "invite" ? (
                    <Spinner inline label="Sending invites" />
                  ) : (
                    `Send ${invites.length || ""} ${invites.length === 1 ? "Invite" : "Invites"}`
                  )}
                </button>
              </div>
            </section>
          )}

          {pendingRequests.length > 0 && (
            <>
              <h3 className="manage-section-title">Requests</h3>
              {free === 0 && invitedCount > 0 && (
                <p className="manage-hint manage-hint--card">
                  Invited players hold the remaining places. Withdraw an invite
                  to accept a request.
                </p>
              )}
              {pendingRequests.map((request) =>
                card(
                  request,
                  <div className="requester-actions">
                    <button
                      type="button"
                      className="decline-request-button"
                      disabled={!!saving}
                      onClick={() => respond(request, false)}
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      className="accept-request-button"
                      disabled={!!saving || free === 0}
                      onClick={() => respond(request, true)}
                    >
                      {saving === request.id ? (
                        <Spinner inline label="Saving" />
                      ) : (
                        "Accept"
                      )}
                    </button>
                  </div>,
                ),
              )}
            </>
          )}

          {invited.length > 0 && (
            <>
              <h3 className="manage-section-title">Invited</h3>
              {invited.map((request) =>
                card(
                  request,
                  <div className="requester-actions requester-actions--single">
                    <button
                      type="button"
                      className="decline-request-button"
                      disabled={!!saving}
                      onClick={() => withdraw(request)}
                    >
                      {saving === request.id ? (
                        <Spinner inline label="Withdrawing" />
                      ) : (
                        "Withdraw Invite"
                      )}
                    </button>
                  </div>,
                ),
              )}
            </>
          )}

          {joined.length > 0 && (
            <>
              <h3 className="manage-section-title">Joined</h3>
              {joined.map((request) => card(request, null))}
            </>
          )}

          {earlier.length > 0 && (
            <>
              <h3 className="manage-section-title">Earlier</h3>
              {earlier.map((request) => card(request, null))}
            </>
          )}

          {requests.length === 0 && !inviting && (
            <section className="play-request-card manage-empty">
              <h2>No players yet</h2>
              <p>
                {game?.visibility === "invite_only"
                  ? "This game is invite-only. Invite players to fill it."
                  : "Requests from Find Games show up here. You can also invite players."}
              </p>
            </section>
          )}
          {game && (
            <div className="manage-host-actions">
              <HostGameActions
                game={game}
                onCancelled={async () => {
                  await load();
                  setNotice("Game cancelled. Every player has been told.");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            </div>
          )}
        </main>
      )}
    </div>
  );
}

export default PlayRequestPage;

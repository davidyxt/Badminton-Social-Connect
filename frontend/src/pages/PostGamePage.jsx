import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Globe, Lock } from "lucide-react";

import { createGame } from "../services/gameService";
import { inviteToGame } from "../services/badmintonApi";
import InvitePicker from "../components/game/InvitePicker";
import VenuePicker from "../components/game/VenuePicker";

import "../styles/PostGamePage.css";
import Spinner from "../components/common/Spinner";
import { handle } from "../utils/text";
import Notice from "../components/common/Notice";

function PostGamePage() {
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    format: "singles",
    date: "",
    startTime: "",
    venue: "",
    visibility: "public",
  });
  // Where it is played: a listed venue, or a typed name + address + suburb.
  const [place, setPlace] = useState(null);
  // Players to invite once the game is posted. Each holds a place.
  const [invites, setInvites] = useState([]);
  // The organiser takes one place, so singles has 1 to give and doubles 3.
  const freePlaces = formData.format === "singles" ? 1 : 3;

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => {
    const { name, value } = event.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const setOption = (field, value) => {
    setFormData((previous) => ({
      ...previous,
      [field]: value,
    }));
    // Switching to singles leaves one place to invite.
    if (field === "format" && value === "singles") {
      setInvites((current) => current.slice(0, 1));
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");

    if (!formData.date) {
      setError("Please choose a date.");
      return;
    }

    if (!formData.startTime) {
      setError("Please choose a start time.");
      return;
    }

    if (!place) {
      setError("Choose a venue, or add one that is not listed.");
      return;
    }

    if (
      place.mode === "unlisted" &&
      !(place.name?.trim() && place.address?.trim() && place.suburb?.trim())
    ) {
      setError("Enter the venue name, address and suburb.");
      return;
    }

    if (formData.visibility === "invite_only" && invites.length === 0) {
      setError("Invite at least one player, or make the game public.");
      return;
    }

    try {
      setLoading(true);

      const game = await createGame({ ...formData, place });

      // The confirmation page shows the form's own fields (date, startTime,
      // durationMinutes, venue...). Pass those, with the new game's id: the
      // database row uses other names (proposed_time, venue_id...).
      const gameId = game.id ?? game.post_id;

      // The game exists now: if the invites fail, say so on the
      // confirmation page instead of losing the posted game.
      let inviteError = "";
      if (invites.length) {
        try {
          await inviteToGame(
            gameId,
            invites.map((p) => p.id),
          );
        } catch (e) {
          inviteError = e.message || "The invites could not be sent.";
        }
      }

      navigate(`/post-game/confirmation/${gameId}`, {
        state: {
          game: {
            ...formData,
            id: gameId,
            venue: game.venue,
            suburb: game.suburb,
            address:
              place.mode === "listed" ? place.venue.address : place.address,
            invited: inviteError ? [] : invites.map((p) => handle(p.name)),
            inviteError,
          },
        },
      });
    } catch (err) {
      setError(err.message || "Something went wrong while creating the game.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="post-game-page">
      <header className="post-game-header">
        <button
          type="button"
          className="post-game-back-button"
          onClick={() => navigate("/dashboard")}
          aria-label="Back to dashboard"
        >
          <ArrowLeft size={24} />
        </button>

        <h1>Post a Game</h1>
      </header>

      <form className="post-game-form" onSubmit={handleSubmit}>
        <div className="post-game-card">
          {/* FORMAT */}

          <div className="post-game-section">
            <label className="post-game-label">FORMAT</label>

            <div className="post-game-options">
              <button
                type="button"
                className={`post-game-option ${
                  formData.format === "singles" ? "selected" : ""
                }`}
                onClick={() => setOption("format", "singles")}
              >
                Singles
              </button>

              <button
                type="button"
                className={`post-game-option ${
                  formData.format === "doubles" ? "selected" : ""
                }`}
                onClick={() => setOption("format", "doubles")}
              >
                Doubles
              </button>
            </div>
          </div>

          {/* DATE */}

          <div className="post-game-field">
            <label htmlFor="date">DATE</label>

            <input
              id="date"
              type="date"
              name="date"
              value={formData.date}
              onChange={handleChange}
              required
            />
          </div>

          {/* START TIME */}

          <div className="post-game-field">
            <label htmlFor="startTime">START TIME</label>

            <input
              id="startTime"
              type="time"
              name="startTime"
              value={formData.startTime}
              onChange={handleChange}
              required
            />
          </div>

          {/* VENUE: game_post.venue_id, or an unlisted venue's name + address + suburb */}
          <div className="post-game-section">
            <label className="post-game-label">VENUE</label>
            <VenuePicker value={place} onChange={setPlace} />
          </div>

          {/* VISIBILITY */}

          <div className="post-game-section">
            <label className="post-game-label">WHO CAN JOIN</label>
            <div className="post-game-visibility" role="radiogroup">
              <button
                type="button"
                role="radio"
                aria-checked={formData.visibility === "public"}
                className={`post-game-visibility-option ${
                  formData.visibility === "public" ? "selected" : ""
                }`}
                onClick={() => setOption("visibility", "public")}
              >
                <Globe size={18} />
                <span>
                  <strong>Public</strong>
                  <small>Listed in Find Games. Anyone can request.</small>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={formData.visibility === "invite_only"}
                className={`post-game-visibility-option ${
                  formData.visibility === "invite_only" ? "selected" : ""
                }`}
                onClick={() => setOption("visibility", "invite_only")}
              >
                <Lock size={18} />
                <span>
                  <strong>Invite only</strong>
                  <small>Hidden. Only players you invite can join.</small>
                </span>
              </button>
            </div>
          </div>

          {/* INVITES */}

          <div className="post-game-section">
            <label className="post-game-label">
              INVITE PLAYERS{" "}
              {formData.visibility === "public" && (
                <span className="post-game-optional">(optional)</span>
              )}
            </label>
            <p className="post-game-hint">
              Invited players hold a place and join as soon as they accept.
            </p>
            <InvitePicker
              selected={invites}
              onChange={setInvites}
              max={freePlaces}
            />
          </div>

          <Notice className="post-game-notice" reveal>
            {error}
          </Notice>
        </div>

        <div className="post-game-submit-area">
          <button
            type="submit"
            className="post-game-submit-button"
            disabled={loading}
          >
            {loading ? <Spinner inline label="Posting" /> : "Post Game"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default PostGamePage;

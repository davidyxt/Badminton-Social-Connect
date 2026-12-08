import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

import { Check, CalendarDays, Clock3, MapPin, Users } from "lucide-react";

import ConfirmationPage from "../components/common/ConfirmationPage";

import "../styles/PostGameConfirmation.css";
import Notice from "../components/common/Notice";

function formatDate(dateValue) {
  if (!dateValue) {
    return "Date not set";
  }

  const [year, month, day] = dateValue.split("-");

  const date = new Date(Number(year), Number(month) - 1, Number(day));

  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatTime(timeValue) {
  if (!timeValue) {
    return "Time not set";
  }

  const [hours, minutes] = timeValue.split(":");

  const date = new Date();

  date.setHours(Number(hours), Number(minutes));

  return new Intl.DateTimeFormat("en-AU", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function PostGameConfirmationPage() {
  const navigate = useNavigate();

  const location = useLocation();

  const { gameId } = useParams();

  const game = location.state?.game;
  // Opened without a just-posted game (refresh, shared link): show the game.
  if (!game?.postId && !game?.id) {
    return <Navigate to={gameId ? `/games/${gameId}` : "/find"} replace />;
  }

  return (
    <ConfirmationPage
      icon={<Check size={42} strokeWidth={2.5} />}

      title="Game Posted!"

      description={
        game.visibility === "invite_only" ? (
          <>
            Your invite-only game is set up. Invited players join as soon as
            they accept.
          </>
        ) : (
          <>
            Your game has been created. Players will be able to find and join
            your game.
          </>
        )
      }

      primaryLabel="Back to Dashboard"

      onPrimary={() => navigate("/dashboard")}

      secondaryLabel="Post Another Game"

      onSecondary={() => navigate("/post-game")}
    >
      {game && (
        <div className="posted-game-summary">
          <div className="posted-game-heading">
            <div>
              <strong>
                {game.format === "singles" ? "Singles" : "Doubles"}
              </strong>

              <span>{game.suburb || game.venue || "Suburb not specified"}</span>
            </div>

            <span className="posted-game-status">
              {game.visibility === "invite_only" ? "Invite only" : "Posted"}
            </span>
          </div>

          <div className="posted-game-divider" />

          <div className="posted-game-detail">
            <CalendarDays size={19} />

            <span>{formatDate(game.date)}</span>
          </div>

          <div className="posted-game-detail">
            <Clock3 size={19} />

            <span>{formatTime(game.startTime)}</span>
          </div>

          <div className="posted-game-detail">
            <MapPin size={19} />

            <span>
              {game.venue}
              {game.address && (
                <small className="posted-game-address">{game.address}</small>
              )}
            </span>
          </div>

          {game.invited?.length > 0 && (
            <div className="posted-game-detail">
              <Users size={19} />
              <span>Invited: {game.invited.join(", ")}</span>
            </div>
          )}

          {game.inviteError && (
            <Notice tone="warning" className="posted-game-invite-notice">
              The game was posted, but the invites were not sent:{" "}
              {game.inviteError} You can invite players from Manage Players.
            </Notice>
          )}
        </div>
      )}
    </ConfirmationPage>
  );
}

export default PostGameConfirmationPage;

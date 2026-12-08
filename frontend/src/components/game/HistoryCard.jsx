import { useNavigate } from "react-router-dom";
import { ChevronRight, Clock3, MapPin } from "lucide-react";
import { describeResult } from "../../utils/gameResult";
import { DOT } from "../../utils/text";
import "./HistoryCard.css";

// One game in My Games (or the dashboard's Last game): date, title, who or
// how many, venue, a status chip and the next action.
//   describe: describeResult for past games (default), describeUpcoming for
//             upcoming ones
function HistoryCard({ game, describe = describeResult, showTime = false }) {
  const navigate = useNavigate();
  const r = describe(game);
  const start = game.startsAt ? new Date(game.startsAt) : null;
  const day = start ? start.getDate() : "";
  const month = start
    ? start.toLocaleString("en-AU", { month: "short" }).toUpperCase()
    : "";

  return (
    <article className="history-card">
      <button
        type="button"
        className="history-main"
        onClick={() => navigate(`/games/${game.id}`)}
      >
        <div className="history-date">
          <strong>{day}</strong>
          <span>{month}</span>
        </div>
        <div className="history-info">
          <strong>{game.title}</strong>
          <span className="history-meta">
            {game.format}
            {r.versus ? ` ${DOT} ${r.versus}` : ""}
          </span>
          {showTime && game.time && (
            <span className="history-place">
              <Clock3 size={12} /> {game.date}, {game.time}
            </span>
          )}
          <span className="history-place">
            <MapPin size={12} /> {game.location}
          </span>
        </div>
        <ChevronRight size={18} className="history-chevron" />
      </button>
      <div className="history-foot">
        <span className={`history-chip history-chip--${r.kind}`}>
          {r.label}
        </span>
        {r.action?.path && (
          <button
            type="button"
            className={`history-action${r.action.tone ? ` history-action--${r.action.tone}` : ""}`}
            onClick={() => navigate(r.action.path)}
          >
            {r.action.label}
          </button>
        )}
      </div>
    </article>
  );
}

export default HistoryCard;

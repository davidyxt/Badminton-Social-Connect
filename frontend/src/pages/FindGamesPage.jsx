import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Clock3, MapPin, Users } from "lucide-react";
import * as api from "../services/badmintonApi";
import { useAuth } from "../context/AuthContext";
import { photoFor } from "../utils/gamePhoto";
import "../styles/FindGamesPage.css";
import Spinner from "../components/common/Spinner";
import { handle } from "../utils/text";
import Notice from "../components/common/Notice";

const SEARCH_DELAY_MS = 300;

// The main button on a game card depends on the caller's part in the game.
function primaryAction(game, myId) {
  const status = String(game.myStatus || "").toLowerCase();
  if (game.host?.id && game.host.id === myId) {
    return { label: "Manage Game", path: `/play-requests/${game.id}` };
  }
  if (status === "accepted") return { label: "You're In", path: null };
  if (status === "pending") return { label: "Request Sent", path: null };
  if (status === "invited") return { label: "View Invite", path: null };
  return { label: "Request to Play", path: null };
}

// Waits until the value has stopped changing, so typing sends one search.
function useDebounced(value, delay) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

function FindGamesPage() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const myId = session?.user?.id;
  const [games, setGames] = useState([]);
  const [players, setPlayers] = useState([]);
  const [tab, setTab] = useState("matches");
  const [search, setSearch] = useState("");
  const [format, setFormat] = useState("all");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const query = useDebounced(search, SEARCH_DELAY_MS);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    (async () => {
      try {
        if (tab === "matches") {
          const found = await api.searchGames(query, format);
          if (active) setGames(found.map(api.mapGame));
        } else {
          const found = await api.searchPlayers(query);
          if (active) setPlayers(found.map(api.mapPlayer));
        }
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [tab, query, format]);

  return (
    <div className="find-games-page">
      <section className="find-games-header">
        <h1>Find Games</h1>
        <div className="find-search-wrapper">
          <Search size={18} />
          <input
            type="search"
            placeholder={
              tab === "matches"
                ? "Search games or suburbs"
                : "Search players or suburbs"
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="find-tab-switcher">
          <button
            type="button"
            className={tab === "matches" ? "active" : ""}
            onClick={() => setTab("matches")}
          >
            Find Games
          </button>
          <button
            type="button"
            className={tab === "players" ? "active" : ""}
            onClick={() => setTab("players")}
          >
            Find Players
          </button>
        </div>
        {tab === "matches" && (
          <div className="find-filter-row">
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="all">All Formats</option>
              <option value="singles">Singles</option>
              <option value="doubles">Doubles</option>
            </select>
          </div>
        )}
      </section>

      <Notice inset>{error}</Notice>

      {loading ? (
        <Spinner label="Loading" />
      ) : tab === "matches" ? (
        <section className="find-results">
          {games.map((game) => {
            const action = primaryAction(game, myId);
            const joined = action.label !== "Request to Play";
            return (
              <article className="game-card" key={game.id}>
                <div
                  className="game-image game-image-empty"
                  style={{
                    backgroundImage: `url(${game.imageUrl || photoFor(game.id)})`,
                  }}
                >
                  <div className="game-badges">
                    <span className="game-format-badge">{game.format}</span>
                    {game.style && (
                      <span className="game-format-badge">{game.style}</span>
                    )}
                    {game.visibility === "invite_only" && (
                      <span className="game-format-badge game-private-badge">
                        Invite only
                      </span>
                    )}
                  </div>
                  <h2>{game.title}</h2>
                </div>
                <div className="game-card-content">
                  <div className="game-info-row">
                    <Clock3 size={17} />
                    <span>
                      {game.date}, {game.time}
                    </span>
                  </div>
                  <div className="game-info-row">
                    <MapPin size={17} />
                    <span>{game.location}</span>
                  </div>
                  {game.maxPlayers > 0 && (
                    <div className="game-info-row">
                      <Users size={17} />
                      <span>
                        {game.playerCount ?? 0} of {game.maxPlayers} players
                        {game.invitedCount > 0
                          ? ` (${game.invitedCount} invited)`
                          : ""}
                        {game.rank ? ` \u00b7 ${game.rank}` : ""}
                      </span>
                    </div>
                  )}
                  <div className="game-card-actions">
                    <button
                      type="button"
                      className={`game-primary-button${joined ? " game-primary-button--joined" : ""}`}
                      onClick={() =>
                        navigate(action.path || `/games/${game.id}`)
                      }
                    >
                      {action.label}
                    </button>
                    <button
                      type="button"
                      className="game-secondary-button"
                      onClick={() => navigate(`/games/${game.id}`)}
                    >
                      View Details
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
          {!games.length && (
            <div className="find-empty-state">
              <Search size={28} />
              <h3>No open games found</h3>
              <p>Try another suburb or format.</p>
            </div>
          )}
        </section>
      ) : (
        <section className="find-results">
          {players.map((player) => (
            <article className="player-card" key={player.id}>
              <button
                type="button"
                className="player-main-row"
                onClick={() => navigate(`/players/${player.id}`)}
              >
                <div className="player-avatar">{player.initials}</div>
                <div className="player-information">
                  <h2>{handle(player.name)}</h2>
                  <span className="player-rank">{player.rank}</span>
                  <span className="player-location">
                    <MapPin size={11} />
                    {player.location || "Location not shared"}
                  </span>
                </div>
                {player.reliability != null && (
                  <div className="player-reliability">
                    <strong>{player.reliability}%</strong>
                    <span>reliable</span>
                  </div>
                )}
              </button>
            </article>
          ))}
          {!players.length && (
            <div className="find-empty-state">
              <Users size={28} />
              <h3>No players found</h3>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default FindGamesPage;

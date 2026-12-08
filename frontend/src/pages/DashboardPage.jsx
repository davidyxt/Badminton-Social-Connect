import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search,
  Plus,
  Trophy,
  MapPin,
  CalendarDays,
  ChevronRight,
} from "lucide-react";
import * as api from "../services/badmintonApi";
import "../styles/DashboardPage.css";
import Spinner from "../components/common/Spinner";
import { getNotificationIcon, notificationPath } from "../utils/notifications";
import { hostName } from "../utils/text";
import { describeResult } from "../utils/gameResult";
// The date block (history-date) and result chips are shared with My Games.
import "../components/game/HistoryCard.css";
import Notice from "../components/common/Notice";

const label = (value) =>
  value
    ? String(value)
        .replaceAll("_", " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : "Unrated";
const dateText = (value) => {
  if (!value) return "Date TBC";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date TBC"
    : date.toLocaleDateString("en-AU", {
        // Short weekday ("Wed 9 Dec") leaves room for the game's name.
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "Australia/Melbourne",
      });
};
// Day of the month and short month for the date block ("9", "DEC").
const melbourneParts = (value) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return null;
  return {
    day: date.toLocaleDateString("en-AU", {
      day: "numeric",
      timeZone: "Australia/Melbourne",
    }),
    month: date
      .toLocaleDateString("en-AU", {
        month: "short",
        timeZone: "Australia/Melbourne",
      })
      .toUpperCase(),
  };
};
const dayNumber = (value) => melbourneParts(value)?.day ?? "-";
const monthShort = (value) => melbourneParts(value)?.month ?? "";
const weekdayShort = (value) => {
  const date = new Date(value);
  return !value || Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-AU", {
        weekday: "short",
        timeZone: "Australia/Melbourne",
      });
};
const DOT_SEP = String.fromCharCode(0xb7);

const timeText = (value) => {
  if (!value) return "Time TBC";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time TBC"
    : date.toLocaleTimeString("en-AU", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Australia/Melbourne",
      });
};
const ago = (value) => {
  if (!value) return "";
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 60) return minutes < 1 ? "Just now" : `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
};

function DashboardPage() {
  const navigate = useNavigate();
  const [home, setHome] = useState(null),
    [summary, setSummary] = useState(null);
  const [leagues, setLeagues] = useState([]),
    [notifications, setNotifications] = useState([]);
  // Your most recent past game (last 90 days), for the Last game card.
  const [lastGame, setLastGame] = useState(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const id = await api.getCurrentUserId();
        if (!id) throw new Error("Please log in to see your dashboard.");
        const results = await Promise.allSettled([
          api.getMyHome(),
          api.getRatingSummary(),
          api.listLeagues(),
          api.getMyStandings(id),
          api.getNotifications(id),
          api.getMyGameHistory({
            from: new Date(Date.now() - 90 * 864e5),
            limit: 1,
            includeCancelled: false,
          }),
        ]);
        if (!active) return;
        const value = (index, fallback) =>
          results[index].status === "fulfilled"
            ? (results[index].value ?? fallback)
            : fallback;
        const allLeagues = value(2, []),
          memberships = value(3, []);
        const mine = allLeagues
          .filter(
            (l) =>
              l.organiserId === id ||
              memberships.some((m) => m.leagueId === l.leagueId),
          )
          .map((l) => ({
            ...l,
            standing: memberships.find((m) => m.leagueId === l.leagueId),
          }))
          .sort(
            (a, b) =>
              (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1),
          );
        setHome(value(0, null));
        setSummary(value(1, null));
        setLastGame(value(5, []).find((g) => g.status !== "cancelled") || null);
        setLeagues(mine);
        setNotifications(
          value(4, [])
            .sort(
              (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
            )
            .slice(0, 3),
        );
        if (!value(0, null))
          setError(
            "Home information is unavailable. Check that get_my_home is installed in Supabase.",
          );
      } catch (e) {
        if (active) setError(e.message || "Unable to load dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const card = home?.ratingCard || {};
  const upcoming = Array.isArray(home?.nextGames)
    ? home.nextGames[0]
    : home?.nextGame;
  const featuredLeague = leagues[0];
  const rating = summary?.rating ?? card.rating;
  const change = summary?.change30Days;
  const stateRank =
    summary?.status === "Established" ? summary?.stateRank : null;
  const name = home?.greetingName || home?.username || "Player";
  const hosting = Boolean(upcoming?.isHost || upcoming?.myRole === "host");
  // The game's own name leads; who hosts it goes underneath.
  const upcomingTitle = upcoming?.title || "Badminton game";
  const byline = hosting
    ? "Hosted by you"
    : `Hosted by ${hostName(upcoming?.host) || "another player"}`;
  // Last game: laid out like the upcoming game, with its result and the
  // next step (add or review a result).
  const last = lastGame ? describeResult(lastGame) : null;
  const lastTitle = lastGame?.title || "Badminton game";
  const lastByline =
    last?.versus ||
    (lastGame?.myRole === "host"
      ? "Hosted by you"
      : `Hosted by ${hostName(lastGame?.host) || "another player"}`);

  return (
    <div className="dashboard-page">
      <section className="dashboard-hero">
        <p className="dashboard-greeting">Welcome back,</p>
        <h1 className="dashboard-name">
          {name} <span aria-hidden="true">&#x1F3F8;</span>
        </h1>
        <p className="dashboard-subtitle">Ready for a game?</p>
        <div className="dashboard-actions">
          <button
            type="button"
            className="dashboard-action-button primary"
            onClick={() => navigate("/find")}
          >
            <Search size={20} />
            Find a Match
          </button>
          <button
            type="button"
            className="dashboard-action-button secondary"
            onClick={() => navigate("/post-game")}
          >
            <Plus size={21} />
            Post a Game
          </button>
        </div>
      </section>

      {loading ? (
        <Spinner label="Loading dashboard" />
      ) : (
        <main className="dashboard-content">
          <Notice>{error}</Notice>

          <section className="dashboard-card rating-card">
            <div className="dashboard-card-heading">
              <span>YOUR RATING</span>
              <button
                className="dashboard-link"
                type="button"
                onClick={() => navigate("/rankings")}
              >
                View Rankings <ChevronRight size={16} />
              </button>
            </div>
            <div className="rating-number">
              {rating == null
                ? "\u2013"
                : Number(rating).toLocaleString("en-AU")}
            </div>
            <div className="rating-details">
              <strong>
                {summary?.grade
                  ? `Grade ${summary.grade}`
                  : label(card.band || home?.level)}
              </strong>
              {change != null && (
                <span
                  className={`rating-change ${change < 0 ? "negative" : "positive"}`}
                >
                  {change < 0 ? "\u2198" : "\u2197"} {change > 0 ? "+" : ""}
                  {change} this month
                </span>
              )}
            </div>
            <div className="rating-divider" />
            <div className="rating-stats">
              <div>
                <strong>{card.matches ?? "\u2013"}</strong>
                <span>Matches</span>
              </div>
              <div>
                <strong>
                  {card.winRate == null ? "\u2013" : `${card.winRate}%`}
                </strong>
                <span>Win Rate</span>
              </div>
              <div>
                <strong>
                  {stateRank == null ? "\u2013" : `#${stateRank}`}
                </strong>
                <span>{summary?.state || "State"} Rank</span>
              </div>
            </div>
            {summary?.status === "Provisional" && (
              <p className="rating-footnote">
                Provisional &#xB7; {summary.placement?.played ?? 0}/
                {summary.placement?.required ?? 10} trusted singles matches
                completed
              </p>
            )}
          </section>

          <section className="dashboard-card upcoming-card">
            <div className="dashboard-card-heading">
              <span>UPCOMING GAME</span>
              <button
                type="button"
                className="dashboard-link"
                onClick={() => navigate("/my-games")}
              >
                View all <ChevronRight size={16} />
              </button>
            </div>
            {upcoming ? (
              <>
                <div className="upcoming-main upcoming-main--dated">
                  <div className="history-date" aria-hidden="true">
                    <strong>{dayNumber(upcoming.startsAt)}</strong>
                    <span>{monthShort(upcoming.startsAt)}</span>
                  </div>
                  <div className="game-person">
                    <strong className="upcoming-title" title={upcomingTitle}>
                      {upcomingTitle}
                    </strong>
                    <span className="upcoming-when">
                      {weekdayShort(upcoming.startsAt)},{" "}
                      {upcoming.time || timeText(upcoming.startsAt)}
                    </span>
                    <span className="upcoming-byline">
                      {byline} {DOT_SEP} {label(upcoming.format)}
                    </span>
                  </div>
                </div>
                <div className="game-location">
                  <MapPin size={18} />
                  <span>
                    {upcoming.location || upcoming.suburb || "Location TBC"}
                  </span>
                </div>
                <div className="dashboard-two-buttons">
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => navigate(`/games/${upcoming.id}`)}
                  >
                    View Game
                  </button>
                  <button
                    type="button"
                    className="muted-button"
                    onClick={() => navigate("/find")}
                  >
                    Find Games
                  </button>
                </div>
              </>
            ) : (
              <div className="dashboard-empty">
                <CalendarDays size={26} />
                <p>No upcoming games confirmed.</p>
                <button
                  className="dashboard-small-button"
                  onClick={() => navigate("/find")}
                >
                  Find a Game <ChevronRight size={16} />
                </button>
              </div>
            )}
          </section>

          <section className="dashboard-card upcoming-card last-game-card">
            <div className="dashboard-card-heading">
              <span>LAST GAME</span>
              <button
                type="button"
                className="dashboard-link"
                onClick={() => navigate("/my-games?tab=past")}
              >
                Full history <ChevronRight size={16} />
              </button>
            </div>
            {lastGame ? (
              <>
                <div className="upcoming-main upcoming-main--dated">
                  <div className="history-date" aria-hidden="true">
                    <strong>{dayNumber(lastGame.startsAt)}</strong>
                    <span>{monthShort(lastGame.startsAt)}</span>
                  </div>
                  <div className="game-person">
                    <strong className="upcoming-title" title={lastTitle}>
                      {lastTitle}
                    </strong>
                    <span className="upcoming-when">
                      {weekdayShort(lastGame.startsAt)},{" "}
                      {lastGame.time || timeText(lastGame.startsAt)}
                    </span>
                    <span className="upcoming-byline">
                      {lastByline} {DOT_SEP} {label(lastGame.format)}
                    </span>
                  </div>
                </div>
                <div className="game-location">
                  <MapPin size={18} />
                  <span>
                    {lastGame.location || lastGame.suburb || "Location TBC"}
                  </span>
                  <em className={`history-chip history-chip--${last.kind}`}>
                    {last.label}
                  </em>
                </div>
                <div
                  className={`dashboard-two-buttons${last.action ? "" : " dashboard-two-buttons--single"}`}
                >
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => navigate(`/games/${lastGame.id}`)}
                  >
                    View Game
                  </button>
                  {last.action && (
                    <button
                      type="button"
                      className={`dashboard-result-button${last.action.tone ? ` dashboard-result-button--${last.action.tone}` : ""}`}
                      onClick={() => navigate(last.action.path)}
                    >
                      {last.action.label}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="last-game-empty">
                No games in the last 90 days. Your played games and results show
                up here.
              </p>
            )}
          </section>

          <section className="dashboard-card mini-league-card">
            <div className="dashboard-card-heading">
              <span>MINI LEAGUE</span>
              <button
                type="button"
                className="dashboard-link"
                onClick={() => navigate("/leagues")}
              >
                View <ChevronRight size={16} />
              </button>
            </div>
            {featuredLeague ? (
              <>
                <div className="mini-league-main">
                  <div className="league-icon">
                    <Trophy size={26} />
                  </div>
                  <div className="league-info">
                    <strong>{featuredLeague.name}</strong>
                    <span>
                      {label(featuredLeague.status)} &#xB7;{" "}
                      {dateText(featuredLeague.startDate)} &#x2013;{" "}
                      {dateText(featuredLeague.endDate)}
                    </span>
                  </div>
                </div>
                <div className="mini-league-bottom">
                  <div className="league-position">
                    <strong>
                      {featuredLeague.standing?.position != null
                        ? `#${featuredLeague.standing.position}`
                        : "\u2013"}
                    </strong>
                    <span>Your Position</span>
                  </div>
                  <div className="league-record">
                    <strong>
                      {featuredLeague.standing
                        ? `${featuredLeague.standing.wins ?? 0}W \u00B7 ${featuredLeague.standing.losses ?? 0}L`
                        : "Your league"}
                    </strong>
                    <span>
                      {featuredLeague.standing
                        ? "League record"
                        : "View league details"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="dashboard-small-button"
                    onClick={() =>
                      navigate(`/leagues/${featuredLeague.leagueId}`)
                    }
                  >
                    View League
                  </button>
                </div>
              </>
            ) : (
              <div className="dashboard-empty">
                <Trophy size={26} />
                <p>You haven't joined a mini league yet.</p>
                <button
                  className="dashboard-small-button"
                  onClick={() => navigate("/leagues")}
                >
                  Explore Leagues <ChevronRight size={16} />
                </button>
              </div>
            )}
          </section>

          <section className="activity-section">
            <h2>RECENT ACTIVITY</h2>
            {notifications.length ? (
              <div className="activity-list">
                {notifications.map((item) => {
                  const Icon = getNotificationIcon(item.type);
                  const path = notificationPath(item);
                  return (
                    <button
                      type="button"
                      className="activity-card"
                      key={item.notificationId}
                      disabled={!path}
                      onClick={() => path && navigate(path)}
                    >
                      <div className="activity-icon">
                        <Icon size={22} />
                      </div>
                      <div className="activity-text">
                        <strong>{item.title || item.message}</strong>
                        <span>{label(item.type)}</span>
                      </div>
                      <span className="activity-time">
                        {ago(item.createdAt)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="activity-empty">No recent activity yet.</div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}

export default DashboardPage;

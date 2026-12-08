import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, History } from "lucide-react";
import * as api from "../services/badmintonApi";
import Spinner from "../components/common/Spinner";
import HistoryCard from "../components/game/HistoryCard";
import {
  describeResult,
  describeUpcoming,
  needsAction,
} from "../utils/gameResult";
import { DOT } from "../utils/text";
import "../styles/GameHistoryPage.css";
import Notice from "../components/common/Notice";

const RANGES = [
  ["30", "30 days"],
  ["60", "60 days"],
  ["90", "90 days"],
  ["365", "1 year"],
  ["custom", "Custom"],
];
const FORMATS = [
  ["all", "All"],
  ["singles", "Singles"],
  ["doubles", "Doubles"],
];
const RESULTS = [
  ["all", "All"],
  ["action", "Needs action"],
  ["won", "Won"],
  ["lost", "Lost"],
];

const isoDay = (d) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const daysAgo = (n) => new Date(Date.now() - n * 864e5);

const UPCOMING_FILTERS = [
  ["all", "All"],
  ["hosting", "Hosting"],
  ["going", "Going"],
  ["pending", "Pending"],
];

const chipButtons = (options, value, onChange) =>
  options.map(([key, text]) => (
    <button
      type="button"
      key={key}
      className={`history-filter${value === key ? " active" : ""}`}
      aria-pressed={value === key}
      onClick={() => onChange(key)}
    >
      {text}
    </button>
  ));

// My Games: every game you host, play in, asked to join or were invited to.
// Upcoming (soonest first) and Past (with results) are two tabs.
function MyGamesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "past" ? "past" : "upcoming";
  const setTab = (next) => setParams({ tab: next }, { replace: true });

  return (
    <div className="game-history-page">
      <header className="game-history-header">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft size={21} />
        </button>
        <h1>My Games</h1>
      </header>
      <div className="my-games-tabs" role="tablist">
        {[
          ["upcoming", "Upcoming"],
          ["past", "Past"],
        ].map(([key, text]) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "active" : ""}
            onClick={() => setTab(key)}
          >
            {text}
          </button>
        ))}
      </div>
      {tab === "upcoming" ? <UpcomingGames /> : <PastGames />}
    </div>
  );
}

// Upcoming: hosting, going, requested or invited, soonest first.
function UpcomingGames() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState("all");
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const found = await api.getMyUpcomingGames();
        if (active) setGames(found);
      } catch (e) {
        if (active) setError(e.message || "Could not load your games.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const described = games.map((g) => ({ game: g, r: describeUpcoming(g) }));
  const shown = described.filter(({ r }) =>
    filter === "all"
      ? true
      : filter === "pending"
        ? r.kind === "requested" || r.kind === "invited"
        : r.kind === filter,
  );
  const count = (kind) => described.filter(({ r }) => r.kind === kind).length;

  return (
    <>
      <section className="history-controls">
        <div className="history-filter-row" role="group" aria-label="Show">
          {chipButtons(UPCOMING_FILTERS, filter, setFilter)}
        </div>
      </section>
      <main className="history-list">
        {!loading && !error && games.length > 0 && (
          <p className="history-summary">
            {games.length} upcoming
            {count("hosting") ? ` ${DOT} ${count("hosting")} hosting` : ""}
            {count("invited") ? ` ${DOT} ${count("invited")} invited` : ""}
            {count("requested")
              ? ` ${DOT} ${count("requested")} waiting for the host`
              : ""}
          </p>
        )}
        {loading && <Spinner label="Loading your games" />}
        <Notice>{error}</Notice>
        {!loading &&
          !error &&
          shown.map(({ game }) => (
            <HistoryCard
              key={game.id}
              game={game}
              describe={describeUpcoming}
              showTime
            />
          ))}
        {!loading && !error && shown.length === 0 && (
          <div className="history-empty">
            <CalendarDays size={28} />
            <strong>No upcoming games</strong>
            <span>
              {games.length
                ? "Nothing matches this filter."
                : "Find a game to join, or post your own."}
            </span>
            {!games.length && (
              <div className="history-empty-actions">
                <button type="button" onClick={() => navigate("/find")}>
                  Find Games
                </button>
                <button type="button" onClick={() => navigate("/post-game")}>
                  Post a Game
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </>
  );
}

// Past: every past game you hosted or played in, with its result.
function PastGames() {
  const [range, setRange] = useState("30");
  const [from, setFrom] = useState(isoDay(daysAgo(30)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [format, setFormat] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // The dates to ask for: a preset, or the custom range (whole days).
  const window_ = useMemo(() => {
    if (range === "custom") {
      const start = from ? new Date(`${from}T00:00:00`) : daysAgo(30);
      const end = to ? new Date(`${to}T23:59:59`) : new Date();
      return { from: start, to: end };
    }
    return { from: daysAgo(Number(range)), to: new Date() };
  }, [range, from, to]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    (async () => {
      try {
        const found = await api.getMyGameHistory({ ...window_, format });
        if (active) setGames(found);
      } catch (e) {
        if (active) setError(e.message || "Could not load your games.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [window_, format]);

  const described = games.map((g) => ({ game: g, r: describeResult(g) }));
  const shown = described.filter(({ r }) =>
    resultFilter === "all"
      ? true
      : resultFilter === "action"
        ? needsAction(r.kind)
        : r.kind === resultFilter,
  );

  const chips = chipButtons;

  return (
    <>
      <section className="history-controls">
        <div
          className="history-filter-row history-period"
          role="group"
          aria-label="Period"
        >
          {chips(RANGES, range, setRange)}
        </div>
        {range === "custom" && (
          <div className="history-dates">
            <label>
              <span>From</span>
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="date"
                value={to}
                min={from || undefined}
                max={isoDay(new Date())}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
          </div>
        )}
        <div className="history-filter-group">
          <span>Format</span>
          <div className="history-filter-row" role="group" aria-label="Format">
            {chips(FORMATS, format, setFormat)}
          </div>
        </div>
        <div className="history-filter-group">
          <span>Result</span>
          <div className="history-filter-row" role="group" aria-label="Result">
            {chips(RESULTS, resultFilter, setResultFilter)}
          </div>
        </div>
      </section>

      <main className="history-list">
        {loading && <Spinner label="Loading your games" />}
        <Notice>{error}</Notice>
        {!loading &&
          !error &&
          shown.map(({ game }) => <HistoryCard key={game.id} game={game} />)}
        {!loading && !error && shown.length === 0 && (
          <div className="history-empty">
            <History size={28} />
            <strong>No games here</strong>
            <span>
              {games.length
                ? "Nothing matches these filters."
                : "No games in this period. Try a longer one."}
            </span>
          </div>
        )}
      </main>
    </>
  );
}

export default MyGamesPage;

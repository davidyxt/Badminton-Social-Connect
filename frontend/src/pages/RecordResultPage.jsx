import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Info, Plus } from "lucide-react";
import * as api from "../services/badmintonApi";
import "../styles/MatchResultFlow.css";
import Spinner from "../components/common/Spinner";
import Notice from "../components/common/Notice";
import { DOT, handle } from "../utils/text";
import { checkScores } from "../utils/scoreRules";
// BL-021: submit_result creates a new match from a *game post* and accepted
// players. It is not a score update on an already-existing match ID.
const initialsOf = (name) =>
  String(name || "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
function RecordResultPage() {
  const navigate = useNavigate(),
    { gameId, matchId } = useParams();
  const [game, setGame] = useState(null),
    [me, setMe] = useState(null),
    [opponents, setOpponents] = useState([]),
    [partner, setPartner] = useState("");
  const [sets, setSets] = useState([
      { a: "", b: "" },
      { a: "", b: "" },
    ]),
    [loadError, setLoadError] = useState(""),
    [submitError, setSubmitError] = useState(""),
    // After the first Submit, problems show (and update) next to each part.
    [tried, setTried] = useState(false),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const id = await api.getCurrentUserId();
        let postId = gameId;
        if (!postId && matchId) {
          const match = await api.getMatch(matchId);
          postId = match?.gameId;
        }
        if (!postId)
          throw new Error("This result form requires an original game post.");
        const card = await api.getGame(postId);
        if (!card?.canRecordResult)
          throw new Error(
            "You cannot record a result for this game yet. It must have started, and you must be an accepted player.",
          );
        if (live) {
          setMe(id);
          setGame(card);
          // Singles against the only other player: nothing to choose.
          const others = (card.players || []).filter((p) => p.id !== id);
          const doubles = /double/i.test(String(card.format || ""));
          if (!doubles && others.length === 1) setOpponents([others[0].id]);
        }
      } catch (e) {
        if (live) setLoadError(e.message);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [gameId, matchId]);
  const players = (game?.players || []).filter((p) => p.id !== me);
  const isDoubles = String(game?.format || "")
    .toLowerCase()
    .includes("doubles");
  const maxOpponents = isDoubles ? 2 : 1;
  const toggleOpponent = (id) =>
    setOpponents((list) =>
      list.includes(id)
        ? list.filter((x) => x !== id)
        : list.length < maxOpponents
          ? [...list, id]
          : list,
    );
  const choosePartner = (id) => {
    setPartner((old) => (old === id ? "" : id));
    setOpponents((old) => old.filter((x) => x !== id));
  };
  const update = (index, field, value) =>
    setSets((old) =>
      old.map((s, i) => (i === index ? { ...s, [field]: value } : s)),
    );

  // What still needs fixing, per part of the form.
  const partnerProblem = isDoubles && !partner ? "Choose your partner." : "";
  const opponentProblem =
    opponents.length !== maxOpponents
      ? maxOpponents === 1
        ? "Choose your opponent."
        : `Choose your two opponents (${opponents.length} of 2 chosen).`
      : "";
  const scores = checkScores(sets);
  const ready = !partnerProblem && !opponentProblem && !scores.problems.length;

  const submit = async () => {
    setSubmitError("");
    setTried(true);
    if (!ready) {
      // Bring the first problem into view.
      requestAnimationFrame(() =>
        document
          .querySelector(".record-result-content .notice--error")
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      );
      return;
    }
    const games = sets.map((s) => [Number(s.a), Number(s.b)]);
    setSaving(true);
    try {
      const result = await api.submitResult(
        game.id,
        opponents,
        isDoubles ? partner : null,
        games,
      );
      if (!result?.matchId)
        throw new Error(
          "Result was submitted but a match ID was not returned.",
        );
      navigate(`/matches/${result.matchId}/result-submitted`, {
        state: {
          result: {
            ...result,
            score: games.map((g) => g.join("-")).join(" "),
            games,
          },
        },
      });
    } catch (e) {
      setSubmitError(e.message || "Result submission failed.");
    } finally {
      setSaving(false);
    }
  };
  const chip = (p, selected, onClick) => (
    <button
      type="button"
      key={p.id}
      className={`record-player-chip ${selected ? "selected" : ""}`}
      onClick={onClick}
    >
      <span className="record-player-avatar">
        {selected ? <Check size={18} /> : p.initials || initialsOf(p.name)}
      </span>
      <strong>{handle(p.name)}</strong>
    </button>
  );
  return (
    <div className="match-flow-page">
      <header className="match-flow-header">
        <button
          type="button"
          onClick={() =>
            navigate(game?.id ? `/games/${game.id}` : "/dashboard")
          }
          aria-label="Back"
        >
          <ArrowLeft size={20} />
        </button>
        <h1>Record Result</h1>
      </header>
      {loading && <Spinner label="Loading accepted players" />}
      {loadError && !game && (
        <div className="record-empty-state">
          <Info size={26} />
          <p role="alert">{loadError}</p>
          <button
            type="button"
            className="match-flow-secondary"
            onClick={() => navigate(gameId ? `/games/${gameId}` : "/dashboard")}
          >
            {gameId ? "Back to Game" : "Back to Home"}
          </button>
        </div>
      )}
      {game && (
        <main className="match-flow-content record-result-content">
          <section className="match-flow-card">
            <span className="record-label">MATCH</span>
            <h2 className="record-game-title">{game.title}</h2>
            <p className="record-game-meta">
              {game.format}
              {game.date ? ` ${DOT} ${game.date}` : ""}
              {game.location ? ` ${DOT} ${game.location}` : ""}
            </p>
            {isDoubles && (
              <>
                <span className="record-label">YOUR PARTNER</span>
                <div className="record-player-list">
                  {players.map((p) =>
                    chip(p, partner === p.id, () => choosePartner(p.id)),
                  )}
                </div>
                {tried && partnerProblem && (
                  <Notice className="record-field-notice">
                    {partnerProblem}
                  </Notice>
                )}
              </>
            )}
            <span className="record-label">
              {maxOpponents > 1 ? "YOUR OPPONENTS" : "YOUR OPPONENT"}
            </span>
            <div className="record-player-list">
              {players
                .filter((p) => p.id !== partner)
                .map((p) =>
                  chip(p, opponents.includes(p.id), () => toggleOpponent(p.id)),
                )}
            </div>
            {tried && opponentProblem && (
              <Notice className="record-field-notice">{opponentProblem}</Notice>
            )}
          </section>
          <section className="match-flow-card">
            <span className="record-label">GAME SCORES</span>
            <p className="record-help">
              From your side's point of view. Best of three, to 21 (win by 2, up
              to 30).
            </p>
            <div className="score-row score-row-head">
              <span />
              <em>You</em>
              <span />
              <em>Them</em>
            </div>
            <div className="score-list">
              {sets.map((s, i) => {
                const bad = tried && scores.badGames.has(i);
                return (
                  <div
                    className={`score-row${bad ? " score-row--bad" : ""}`}
                    key={i}
                  >
                    <span>Game {i + 1}</span>
                    <input
                      aria-label={`Game ${i + 1} your side`}
                      aria-invalid={bad || undefined}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="30"
                      value={s.a}
                      onChange={(e) => update(i, "a", e.target.value)}
                    />
                    <strong>-</strong>
                    <input
                      aria-label={`Game ${i + 1} opponents`}
                      aria-invalid={bad || undefined}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="30"
                      value={s.b}
                      onChange={(e) => update(i, "b", e.target.value)}
                    />
                  </div>
                );
              })}
            </div>
            {tried && scores.problems.length > 0 && (
              <Notice className="record-field-notice">
                {scores.problems.length === 1 ? (
                  scores.problems[0]
                ) : (
                  <>
                    <p>Check the scores:</p>
                    <ul>
                      {scores.problems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </>
                )}
              </Notice>
            )}
            {sets.length === 2 && (
              <button
                className="add-set-button"
                type="button"
                onClick={() => setSets((old) => [...old, { a: "", b: "" }])}
              >
                <Plus size={15} /> Add third game
              </button>
            )}
            {sets.length === 3 && (
              <button
                className="add-set-button"
                type="button"
                onClick={() => setSets((old) => old.slice(0, 2))}
              >
                Remove third game
              </button>
            )}
          </section>
          <Notice tone="info">
            Your opponent must confirm the result before it is rated.
          </Notice>
          <Notice reveal>{submitError}</Notice>
          <button
            className="match-confirm-button record-submit-button"
            type="button"
            disabled={saving}
            onClick={submit}
          >
            {saving ? <Spinner inline label="Submitting" /> : "Submit Result"}
          </button>
        </main>
      )}
    </div>
  );
}
export default RecordResultPage;

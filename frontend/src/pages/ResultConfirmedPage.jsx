import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Trophy } from "lucide-react";
import * as api from "../services/badmintonApi";
import "../styles/MatchResultFlow.css";

// result.status is the confirmation state (pending, confirmed, disputed,
// expired). verificationStatus is a separate trust label (verified, ...).
const statusOf = (result) => String(result?.status || "").toLowerCase();

function ResultConfirmedPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { matchId } = useParams();
  const [result, setResult] = useState(location.state?.result || null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (result) return undefined;
    let active = true;
    api
      .getMatch(matchId)
      .then((match) => {
        if (active) setResult(match?.result || null);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [matchId, result]);

  const confirmed = statusOf(result) === "confirmed";
  const change = result?.ratingChange;

  return (
    <div className="result-confirmed-page">
      <main className="result-confirmed-content">
        <div className="result-medal">
          <Trophy size={42} />
        </div>
        <span className="result-confirmed-label">MATCH RESULT</span>
        <h1>{confirmed ? "RESULT CONFIRMED" : "RESULT STATUS"}</h1>
        {error && <p role="alert">{error}</p>}
        {result ? (
          <section className="rating-update-card">
            <h2>Recorded result</h2>
            <p>Score: {result.score || "Not provided"}</p>
            <p>Status: {result.status || "Unknown"}</p>
            {change ? (
              <p>
                Rating: {change.before} to {change.after}
              </p>
            ) : (
              result.ratingPending && <p>Your rating updates overnight.</p>
            )}
          </section>
        ) : (
          <p>View the match to check its current result.</p>
        )}
        <button
          type="button"
          className="confirmed-ranking-button"
          onClick={() => navigate("/rankings")}
        >
          View Rankings
        </button>
        <button
          type="button"
          className="confirmed-find-button"
          onClick={() => navigate(`/matches/${matchId}`)}
        >
          View Match
        </button>
      </main>
    </div>
  );
}

export default ResultConfirmedPage;

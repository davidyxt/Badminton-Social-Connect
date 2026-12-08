import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import * as api from "../services/badmintonApi";
import "../styles/MatchResultFlow.css";
import Spinner from "../components/common/Spinner";
import MatchResultCard from "../components/game/MatchResultCard";
import Notice from "../components/common/Notice";

// A match from a game lives on that game's page (its Result section), so
// old links and notifications that point here go there instead. Only a
// match with no game (a league match) is shown on its own.
function MatchDetailsPage() {
  const navigate = useNavigate();
  const { matchId } = useParams();
  const [match, setMatch] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const m = await api.getMatch(matchId);
    if (!m)
      throw new Error("Match not found or you are not allowed to view it.");
    if (m.gameId) {
      navigate(`/games/${m.gameId}#match-${m.matchId}`, { replace: true });
      return false;
    }
    setMatch(m);
    return true;
  };

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const m = await api.getMatch(matchId);
        if (!m)
          throw new Error("Match not found or you are not allowed to view it.");
        if (!live) return;
        if (m.gameId) {
          navigate(`/games/${m.gameId}#match-${m.matchId}`, { replace: true });
          return;
        }
        setMatch(m);
      } catch (e) {
        if (live) setError(e.message);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [matchId, navigate]);

  return (
    <div className="match-flow-page">
      <header className="match-flow-header">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <h1>Match Details</h1>
      </header>
      <Notice inset>{error}</Notice>
      {loading && <Spinner label="Loading match" />}
      {match && (
        <main className="match-flow-content">
          <MatchResultCard
            match={match}
            showMeta
            onChanged={() => load().catch((e) => setError(e.message))}
          />
        </main>
      )}
    </div>
  );
}
export default MatchDetailsPage;

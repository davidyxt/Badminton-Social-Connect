import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Flag, Pencil, ShieldCheck } from "lucide-react";
import * as api from "../services/badmintonApi";
import { useAuth } from "../context/AuthContext";
import Spinner from "../components/common/Spinner";
import {
  AboutCard,
  LeagueCard,
  PlayingCard,
  ProfileHero,
  ProfileStats,
  RecentFormCard,
  ReliabilityCard,
} from "../components/profile/ProfileSections";
import "../styles/PlayerProfilePage.css";
import { handle } from "../utils/text";
import Notice from "../components/common/Notice";

function PlayerProfilePage() {
  const navigate = useNavigate();
  const { playerId } = useParams();
  const { session } = useAuth();
  const isMe = session?.user?.id === playerId;
  const [profile, setProfile] = useState(null);
  const [rating, setRating] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  const [reported, setReported] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        // The server RPC enforces discoverability and block relationships. Do
        // not bypass it by fetching raw player/player_profile rows for others.
        const p = await api.getPublicPlayerProfile(playerId);
        if (!p) throw new Error("This profile is unavailable or private.");
        const s = await api.getRatingSummary(playerId).catch(() => null);
        if (live) {
          setProfile(p);
          setRating(s);
        }
      } catch (e) {
        if (live) setError(e.message || "Unable to view this profile.");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [playerId]);

  const report = async (e) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.reportPlayer(playerId, reason.trim());
      setReported(true);
      setReporting(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const p = profile || {};
  const where = [p.area, rating?.state].filter(Boolean).join(", ");

  return (
    <div className="player-profile-page">
      <header className="player-profile-header">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft size={21} />
        </button>
        <h1>{isMe ? "Your Public Profile" : "Player Profile"}</h1>
        {profile && !isMe && (
          <button
            type="button"
            className="player-report-button"
            onClick={() => setReporting((v) => !v)}
            aria-label="Report player"
          >
            <Flag size={18} />
          </button>
        )}
        {profile && isMe && (
          <button
            type="button"
            onClick={() => navigate("/profile")}
            aria-label="Edit your profile"
          >
            <Pencil size={18} />
          </button>
        )}
      </header>

      {loading && <Spinner label="Loading player" />}

      {!profile && error && (
        <div className="pp-empty">
          <ShieldCheck size={26} />
          <p role="alert">{error}</p>
        </div>
      )}

      {profile && (
        <>
          <ProfileHero
            initials={p.initials}
            title={p.name ? handle(p.name) : "Player"}
            level={p.level}
            isVerified={p.isVerified}
            where={where}
          />
          <ProfileStats profile={p} rating={rating} />

          <main className="pp-content">
            <Notice reveal>{error}</Notice>

            {reporting && (
              <form className="pp-card player-report-form" onSubmit={report}>
                <h3>Report {p.name ? handle(p.name) : "this player"}</h3>
                <label htmlFor="reportReason">
                  What happened? Our team reviews every report.
                </label>
                <textarea
                  id="reportReason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
                <div className="player-report-actions">
                  <button
                    type="button"
                    className="player-report-cancel"
                    onClick={() => setReporting(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="player-report-submit"
                    disabled={busy || !reason.trim()}
                  >
                    {busy ? (
                      <Spinner inline label="Submitting" />
                    ) : (
                      "Submit report"
                    )}
                  </button>
                </div>
              </form>
            )}
            {reported && (
              <Notice tone="success">
                Thanks. Your report has been sent to our team.
              </Notice>
            )}

            <RecentFormCard form={p.recentForm} />
            <PlayingCard
              preferredFormat={p.preferredFormat}
              availability={p.availability}
              availabilityNote={p.availabilityNote}
            />
            <LeagueCard
              league={p.league}
              onOpen={() => navigate(`/leagues/${p.league.id}`)}
            />
            <ReliabilityCard profile={p} />
            <AboutCard bio={p.bio} />

            <Notice tone="info" icon={ShieldCheck}>
              {isMe
                ? "This is how other players see your profile. Change what you share in Edit Profile."
                : `You only see what ${p.name ? handle(p.name) : "this player"} chooses to share. Use the flag at the top to report anyone who makes you feel unsafe.`}
            </Notice>
          </main>
        </>
      )}
    </div>
  );
}

export default PlayerProfilePage;

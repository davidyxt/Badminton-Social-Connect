import {
  BadgeCheck,
  CalendarClock,
  ChevronRight,
  MapPin,
  MessageSquareQuote,
  Trophy,
  Users,
} from "lucide-react";
import AvailabilityGrid from "./AvailabilityGrid";
import { DOT } from "../../utils/text";
import "./ProfileSections.css";

// The sections of a player's profile, shared by Profile (your own) and
// Player Profile (anyone's), so both pages look the same.

const DASH = "-";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Blue header: avatar, name, an optional second line, badges and location.
//   chips: [{ label, tone }] replaces the default level + Verified badges
//          (tone: "good", "warn" or "muted"; none is the plain white badge)
//   top:   an optional full-width row above, e.g. a page heading
export function ProfileHero({
  initials,
  title,
  subtitle,
  level,
  isVerified,
  where,
  chips,
  top,
}) {
  const badges = chips || [
    { label: level || "Unrated" },
    isVerified
      ? { label: "Verified", tone: "good", icon: true }
      : { label: "Not verified", tone: "muted" },
  ];
  return (
    <section className={`pp-hero${top ? " pp-hero--with-top" : ""}`}>
      {top && <div className="pp-hero-top">{top}</div>}
      <div className="pp-avatar">{initials || "P"}</div>
      <div className="pp-identity">
        <h2>{title}</h2>
        {subtitle && <span className="pp-subtitle">{subtitle}</span>}
        <div className="pp-chips">
          {badges
            .filter((b) => b && b.label)
            .map((b) => (
              <span
                key={b.label}
                className={`pp-chip${b.tone ? ` pp-chip--${b.tone}` : ""}`}
              >
                {b.icon && <BadgeCheck size={13} />} {b.label}
              </span>
            ))}
        </div>
        {where && (
          <span className="pp-where">
            <MapPin size={13} /> {where}
          </span>
        )}
      </div>
    </section>
  );
}

// Four equal stat tiles overlapping the header.
//   items: [{ value, label, sub, tone }] (tone: "good", "bad")
export function StatTiles({ items, label = "Key stats" }) {
  return (
    <section className="pp-stats" aria-label={label}>
      {items.map((item) => (
        <div key={item.label}>
          <strong className={item.tone ? `pp-${item.tone}` : ""}>
            {item.value ?? DASH}
          </strong>
          <span>{item.label}</span>
          <small>{item.sub || ""}</small>
        </div>
      ))}
    </section>
  );
}

// A player's key stats.
//   profile: wins, losses, reliability, noShows, rating, grade
//   rating:  get_rating_summary (rating, grade, status, state, stateRank, stateTotal)
export function ProfileStats({ profile = {}, rating }) {
  const played = (profile.wins ?? 0) + (profile.losses ?? 0);
  const winRate = played
    ? Math.round(((profile.wins ?? 0) / played) * 100)
    : null;
  const grade = rating?.grade || profile.grade;
  const reliability = profile.reliability;
  return (
    <StatTiles
      items={[
        {
          label: "Rating",
          value: rating?.rating ?? profile.rating,
          sub: grade ? `Grade ${grade}` : rating?.status,
        },
        {
          label: "Win rate",
          value: winRate == null ? null : `${winRate}%`,
          sub: `${profile.wins ?? 0}W ${DOT} ${profile.losses ?? 0}L`,
        },
        {
          label: "Reliable",
          value: reliability == null ? null : `${reliability}%`,
          sub: plural(profile.noShows ?? 0, "no-show"),
          tone:
            reliability >= 90
              ? "good"
              : reliability != null && reliability < 70
                ? "bad"
                : undefined,
        },
        {
          label: `${rating?.state || "State"} rank`,
          value: rating?.stateRank ? `#${rating.stateRank}` : null,
          sub: rating?.stateTotal ? `of ${rating.stateTotal}` : "Unranked",
        },
      ]}
    />
  );
}

export function RecentFormCard({ form }) {
  if (!form?.length) return null;
  return (
    <section className="pp-card">
      <div className="pp-card-head">
        <h3>Recent form</h3>
        <span>Last {form.length}</span>
      </div>
      <div className="pp-form">
        {form.map((r, i) => (
          <span key={i} className={r === "W" ? "win" : "loss"}>
            {r}
          </span>
        ))}
      </div>
    </section>
  );
}

const FORMAT_LABELS = {
  singles: "Singles",
  doubles: "Doubles",
  mixed_doubles: "Mixed doubles",
  any: "Any format",
};

export function PlayingCard({
  preferredFormat,
  availability,
  availabilityNote,
}) {
  const format =
    FORMAT_LABELS[preferredFormat] || preferredFormat || "Any format";
  return (
    <section className="pp-card">
      <h3>Playing</h3>
      <div className="pp-row">
        <span className="pp-row-icon">
          <Users size={16} />
        </span>
        <div>
          <small>Prefers</small>
          <strong>{format}</strong>
        </div>
      </div>
      <div className="pp-row">
        <span className="pp-row-icon">
          <CalendarClock size={16} />
        </span>
        <div>
          <small>Usually free</small>
          <strong>
            {availability?.length
              ? plural(availability.length, "time") + " a week"
              : "Not shared"}
          </strong>
        </div>
      </div>
      {availability?.length > 0 && (
        <div className="pp-availability">
          <AvailabilityGrid value={availability} />
        </div>
      )}
      {availabilityNote && (
        <p className="pp-note">
          <MessageSquareQuote size={14} />
          <span>{availabilityNote}</span>
        </p>
      )}
    </section>
  );
}

export function LeagueCard({ league, onOpen }) {
  if (!league) return null;
  return (
    <button type="button" className="pp-card pp-league" onClick={onOpen}>
      <span className="pp-league-icon">
        <Trophy size={20} />
      </span>
      <div>
        <small>Mini League</small>
        <strong>{league.name}</strong>
      </div>
      {league.position != null && (
        <span className="pp-league-pos">#{league.position}</span>
      )}
      <ChevronRight size={18} />
    </button>
  );
}

export function ReliabilityCard({ profile = {} }) {
  if (profile.reliability == null) return null;
  const played = (profile.wins ?? 0) + (profile.losses ?? 0);
  return (
    <section className="pp-card">
      <div className="pp-card-head">
        <h3>Reliability</h3>
        <strong className={profile.reliability >= 90 ? "pp-good" : undefined}>
          {profile.reliability}%
        </strong>
      </div>
      <div className="pp-bar">
        <div style={{ width: `${profile.reliability}%` }} />
      </div>
      <div className="pp-mini-stats">
        <div>
          <strong>{profile.matches ?? played}</strong>
          <span>Matches</span>
        </div>
        <div>
          <strong>{profile.noShows ?? 0}</strong>
          <span>No-shows</span>
        </div>
        <div>
          <strong>{profile.lateCancellations ?? 0}</strong>
          <span>Late cancels</span>
        </div>
        <div>
          <strong>{profile.lateWithdrawals ?? 0}</strong>
          <span>Late withdrawals</span>
        </div>
      </div>
      <p className="pp-footnote">
        Late means within 24 hours of the start: cancelling a game you
        organised, or pulling out of one you joined.
      </p>
    </section>
  );
}

export function AboutCard({ bio }) {
  if (!bio) return null;
  return (
    <section className="pp-card">
      <h3>About</h3>
      <p className="pp-bio">{bio}</p>
    </section>
  );
}

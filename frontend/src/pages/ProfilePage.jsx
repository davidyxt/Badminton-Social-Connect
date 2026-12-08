import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronRight,
  Eye,
  CalendarDays,
  Pencil,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import * as api from "../services/badmintonApi";
import { signOut } from "../services/authService";
import "../styles/PlayerProfilePage.css";
import "../styles/ProfilePage.css";
import Spinner from "../components/common/Spinner";
import AvailabilityGrid from "../components/profile/AvailabilityGrid";
import {
  AboutCard,
  LeagueCard,
  PlayingCard,
  ProfileHero,
  ProfileStats,
  RecentFormCard,
  ReliabilityCard,
} from "../components/profile/ProfileSections";
import Notice from "../components/common/Notice";

const LEVELS = [
  "beginner",
  "lower_intermediate",
  "intermediate",
  "upper_intermediate",
  "advanced",
];

const FORMATS = [
  ["singles", "Singles"],
  ["doubles", "Doubles"],
  ["any", "Any"],
];

const label = (value) =>
  String(value || "Unrated")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

const toDraft = (p) => ({
  username: p?.username || "",
  firstName: p?.firstName || "",
  lastName: p?.lastName || "",
  selfRatingBand: p?.selfRatingBand || "beginner",
  suburb: p?.suburb || "",
  bio: p?.bio || "",
  isDiscoverable: p?.isDiscoverable ?? true,
  // Mixed doubles shows as Doubles here; it is kept unless changed.
  preferredFormat: p?.preferredFormat || "any",
  availability: Array.isArray(p?.availability) ? p.availability : [],
  availabilityNote: p?.availabilityNote || "",
  emailNotifications: p?.emailNotifications ?? true,
});

// Registration (the 18+ age gate) is handled by /complete-registration:
// ProtectedRoute never lets an unregistered player reach this page.
function ProfilePage() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [rating, setRating] = useState(null);
  // Your public profile: wins, losses, recent form and league, as others see them.
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(toDraft(null));

  const load = async () => {
    const [profile, score, publicProfile] = await Promise.allSettled([
      api.getMyProfile(),
      api.getRatingSummary(),
      api.getCurrentUserId().then((id) => api.getPublicPlayerProfile(id)),
    ]);
    if (profile.status === "rejected") throw profile.reason;
    setUser(profile.value);
    setDraft(toDraft(profile.value));
    if (score.status === "fulfilled") setRating(score.value);
    if (publicProfile.status === "fulfilled") setStats(publicProfile.value);
  };

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        await load();
      } catch (e) {
        if (live) setError(e.message || "Unable to load your profile.");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const setField = (field) => (e) => {
    const value =
      e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setDraft((previous) => ({ ...previous, [field]: value }));
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api.updateMyProfile({
        ...draft,
        username: draft.username.trim(),
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        suburb: draft.suburb.trim(),
        bio: draft.bio.trim(),
        availabilityNote: draft.availabilityNote.trim(),
      });
      await load();
      setEditing(false);
      setMessage("Profile updated.");
    } catch (e) {
      setError(e.message || "Could not save your profile.");
    } finally {
      setSaving(false);
    }
  };

  const logout = async () => {
    setError("");
    try {
      await signOut();
      navigate("/login", { replace: true });
    } catch (e) {
      setError(e.message);
    }
  };

  const displayName =
    user?.name || user?.firstName || user?.username || "Player";
  // Your own live reliability counts, over the public profile's copy.
  const me = user
    ? {
        reliability: user.reliability,
        noShows: user.noShows,
        lateCancellations: user.lateCancellations,
        lateWithdrawals: user.lateWithdrawals,
      }
    : {};

  return (
    <div className="player-profile-page my-profile-page">
      <header className="player-profile-header my-profile-header">
        <span />
        <h1>Profile</h1>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          aria-label={editing ? "Close editing" : "Edit your profile"}
        >
          {editing ? <X size={20} /> : <Pencil size={18} />}
        </button>
      </header>

      {loading && <Spinner label="Loading profile" />}

      {user && (
        <>
          <ProfileHero
            initials={user.initials}
            title={displayName}
            subtitle={user.username ? `@${user.username}` : ""}
            level={label(user.selfRatingBand)}
            isVerified={user.isVerified}
            where={[user.suburb, user.state].filter(Boolean).join(", ")}
          />
          <ProfileStats profile={{ ...stats, ...me }} rating={rating} />

          <main className="pp-content">
            <Notice reveal>{error}</Notice>
            <Notice tone="success">{message}</Notice>

            <div className="profile-menu-card">
              <button
                type="button"
                className="profile-menu-row"
                onClick={() => setEditing((v) => !v)}
              >
                <span className="profile-menu-icon">
                  <UserRound size={19} />
                </span>
                <div className="profile-menu-text">
                  <strong>Edit Profile</strong>
                  <span>Name, level, availability and visibility</span>
                </div>
                <ChevronRight size={18} className="profile-menu-chevron" />
              </button>
              <button
                type="button"
                className="profile-menu-row"
                onClick={() => navigate(`/players/${user.id}`)}
              >
                <span className="profile-menu-icon">
                  <Eye size={19} />
                </span>
                <div className="profile-menu-text">
                  <strong>View Public Profile</strong>
                  <span>What other players see</span>
                </div>
                <ChevronRight size={18} className="profile-menu-chevron" />
              </button>
              <button
                type="button"
                className="profile-menu-row"
                onClick={() => navigate("/my-games")}
              >
                <span className="profile-menu-icon">
                  <CalendarDays size={19} />
                </span>
                <div className="profile-menu-text">
                  <strong>My Games</strong>
                  <span>Upcoming games and past results</span>
                </div>
                <ChevronRight size={18} className="profile-menu-chevron" />
              </button>
              <button
                type="button"
                className="profile-menu-row"
                onClick={() => navigate("/notifications")}
              >
                <span className="profile-menu-icon">
                  <Bell size={19} />
                </span>
                <div className="profile-menu-text">
                  <strong>Notifications</strong>
                  <span>View received alerts</span>
                </div>
                <ChevronRight size={18} className="profile-menu-chevron" />
              </button>
            </div>

            {editing && (
              <form className="profile-edit-form" onSubmit={save}>
                <h3 className="profile-section-label">Edit profile</h3>
                <label className="profile-field">
                  <span>Username</span>
                  <input
                    required
                    pattern="[A-Za-z0-9_.]{3,20}"
                    value={draft.username}
                    onChange={setField("username")}
                  />
                  <small>3-20 letters, numbers, _ or .</small>
                </label>
                <div className="profile-field-row">
                  <label className="profile-field">
                    <span>First name</span>
                    <input
                      required
                      value={draft.firstName}
                      onChange={setField("firstName")}
                    />
                  </label>
                  <label className="profile-field">
                    <span>Last name</span>
                    <input
                      value={draft.lastName}
                      onChange={setField("lastName")}
                    />
                  </label>
                </div>
                <label className="profile-field">
                  <span>Playing level</span>
                  <select
                    value={draft.selfRatingBand}
                    onChange={setField("selfRatingBand")}
                  >
                    {LEVELS.map((v) => (
                      <option value={v} key={v}>
                        {label(v)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="profile-field">
                  <span>Suburb</span>
                  <input
                    value={draft.suburb}
                    onChange={setField("suburb")}
                    placeholder="e.g. Carlton"
                  />
                </label>
                <label className="profile-field">
                  <span>Bio</span>
                  <textarea
                    value={draft.bio}
                    onChange={setField("bio")}
                    placeholder="When and how you like to play"
                  />
                </label>
                <div className="profile-field">
                  <span>Preferred format</span>
                  <div className="profile-segmented" role="radiogroup">
                    {FORMATS.map(([value, text]) => {
                      const on =
                        draft.preferredFormat === value ||
                        (value === "doubles" &&
                          draft.preferredFormat === "mixed_doubles");
                      return (
                        <button
                          type="button"
                          key={value}
                          role="radio"
                          aria-checked={on}
                          className={on ? "selected" : ""}
                          onClick={() =>
                            setDraft((d) => ({ ...d, preferredFormat: value }))
                          }
                        >
                          {text}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="profile-field">
                  <span>Usually free</span>
                  <small>Tap the times you can usually play.</small>
                  <AvailabilityGrid
                    value={draft.availability}
                    onChange={(availability) =>
                      setDraft((d) => ({ ...d, availability }))
                    }
                  />
                </div>
                <label className="profile-field">
                  <span>Availability note</span>
                  <input
                    value={draft.availabilityNote}
                    onChange={setField("availabilityNote")}
                    maxLength={200}
                    placeholder="e.g. Most weeknights after 6"
                  />
                </label>
                <label className="profile-toggle">
                  <div>
                    <strong>Email notifications</strong>
                    <small>Also send my notifications by email</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.emailNotifications}
                    onChange={setField("emailNotifications")}
                  />
                </label>
                <label className="profile-toggle">
                  <div>
                    <strong>Discoverable</strong>
                    <small>Let other players find you in search</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.isDiscoverable}
                    onChange={setField("isDiscoverable")}
                  />
                </label>
                <div className="profile-form-actions">
                  <button
                    type="button"
                    className="profile-cancel-button"
                    onClick={() => {
                      setDraft(toDraft(user));
                      setEditing(false);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="profile-save-button"
                    disabled={saving}
                  >
                    {saving ? (
                      <Spinner inline label="Saving" />
                    ) : (
                      "Save Changes"
                    )}
                  </button>
                </div>
              </form>
            )}

            {!editing && (
              <>
                <RecentFormCard form={stats?.recentForm} />
                <PlayingCard
                  preferredFormat={user.preferredFormat}
                  availability={user.availability}
                  availabilityNote={user.availabilityNote}
                />
                <LeagueCard
                  league={stats?.league}
                  onOpen={() => navigate(`/leagues/${stats.league.id}`)}
                />
                <ReliabilityCard profile={{ ...stats, ...me }} />
                <AboutCard bio={user.bio} />
              </>
            )}

            <Notice tone="info" icon={ShieldCheck}>
              Other players can find you in search while Discoverable is on.
              Turn it off in Edit Profile to hide your profile.
            </Notice>
            <button
              className="profile-signout-button"
              type="button"
              onClick={logout}
            >
              Sign Out
            </button>
          </main>
        </>
      )}
    </div>
  );
}

export default ProfilePage;

import { useEffect, useState } from "react";
import { Check, Search, UserPlus, X } from "lucide-react";
import * as api from "../../services/badmintonApi";
import Spinner from "../common/Spinner";
import "./InvitePicker.css";
import { DOT, handle } from "../../utils/text";
import Notice from "../common/Notice";

const SEARCH_DELAY_MS = 300;

// Pick players to invite to a game. Search lists discoverable players; the
// backend checks again (blocks, registration) when the invites are sent.
//   selected:   [{ id, name, initials, rank }]
//   onChange:   (nextSelected) => void
//   max:        how many can be picked (the game's free places)
//   excludeIds: players already in the game (accepted, invited, requested)
function InvitePicker({ selected, onChange, max, excludeIds = [] }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const found = await api.searchPlayers(query);
        if (active) {
          setResults(found.map(api.mapPlayer));
          setError("");
        }
      } catch (e) {
        if (active) setError(e.message || "Could not search players.");
      } finally {
        if (active) setLoading(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const isPicked = (id) => selected.some((p) => p.id === id);
  const full = selected.length >= max;
  const toggle = (player) => {
    if (isPicked(player.id))
      onChange(selected.filter((p) => p.id !== player.id));
    else if (!full) onChange([...selected, player]);
  };
  const visible = results.filter((p) => !excludeIds.includes(p.id));

  return (
    <div className="invite-picker">
      <div className="invite-picker-head">
        <span>
          {selected.length} of {max} {max === 1 ? "place" : "places"}
        </span>
        {full && <small>All free places are taken by invites</small>}
      </div>

      {selected.length > 0 && (
        <div className="invite-chips">
          {selected.map((p) => (
            <span className="invite-chip" key={p.id}>
              {handle(p.name)}
              <button
                type="button"
                aria-label={`Remove ${handle(p.name)}`}
                onClick={() => toggle(p)}
              >
                <X size={14} />
              </button>
            </span>
          ))}
        </div>
      )}

      <label className="invite-search">
        <Search size={16} />
        <input
          type="search"
          placeholder="Search players by name or suburb"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      <Notice>{error}</Notice>

      <div className="invite-results">
        {loading ? (
          <Spinner label="Searching players" />
        ) : visible.length === 0 ? (
          <p className="invite-empty">No players found.</p>
        ) : (
          visible.slice(0, 8).map((p) => {
            const picked = isPicked(p.id);
            return (
              <button
                type="button"
                key={p.id}
                className={`invite-row${picked ? " picked" : ""}`}
                disabled={!picked && full}
                onClick={() => toggle(p)}
              >
                <span className="invite-avatar">{p.initials}</span>
                <span className="invite-info">
                  <strong>{handle(p.name)}</strong>
                  <small>
                    {[p.rank, p.location].filter(Boolean).join(` ${DOT} `)}
                  </small>
                </span>
                <span className="invite-action">
                  {picked ? <Check size={16} /> : <UserPlus size={16} />}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export default InvitePicker;

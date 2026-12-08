import { useEffect, useState } from "react";
import { Building2, MapPin, Search } from "lucide-react";
import * as api from "../../services/badmintonApi";
import Spinner from "../common/Spinner";
import "./VenuePicker.css";
import Notice from "../common/Notice";

const SEARCH_DELAY_MS = 300;

// Where the game is played: a venue from the list, or one typed in.
//   value: { mode: "listed", venue } | { mode: "unlisted", name, address, suburb } | null
//   onChange(nextValue)
function VenuePicker({ value, onChange }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const mode = value?.mode || "search";

  useEffect(() => {
    if (mode !== "search") return undefined;
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const found = await api.searchVenues(query);
        if (active) {
          setResults(found);
          setError("");
        }
      } catch (e) {
        if (active) setError(e.message || "Could not search venues.");
      } finally {
        if (active) setLoading(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, mode]);

  if (mode === "listed") {
    const v = value.venue;
    return (
      <div className="venue-chosen">
        <span className="venue-chosen-icon">
          <Building2 size={18} />
        </span>
        <div className="venue-chosen-text">
          <strong>{v.name}</strong>
          <span>
            {v.address || [v.suburb, v.state].filter(Boolean).join(" ")}
          </span>
        </div>
        <button type="button" onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );
  }

  if (mode === "unlisted") {
    const set = (field) => (e) =>
      onChange({ ...value, [field]: e.target.value });
    return (
      <div className="venue-unlisted">
        <label className="venue-field">
          <span>Venue name</span>
          <input
            value={value.name || ""}
            onChange={set("name")}
            maxLength={120}
            placeholder="e.g. Southbank Community Hall"
          />
        </label>
        <label className="venue-field">
          <span>Address</span>
          <input
            value={value.address || ""}
            onChange={set("address")}
            maxLength={200}
            placeholder="e.g. 12 Grey St, South Brisbane QLD 4101"
          />
        </label>
        <label className="venue-field">
          <span>Suburb</span>
          <input
            value={value.suburb || ""}
            onChange={set("suburb")}
            placeholder="e.g. South Brisbane"
          />
          <small>Players search Find Games by suburb.</small>
        </label>
        {/*
          TODO (not built yet): suggest an unlisted venue to the admins.
          When ticked, posting the game should also send the typed name,
          address and suburb to the admins, who can add it to the shared
          venue list (public.venue) so others can pick it next time. Needs:
          a venue_suggestion table or a report category for it, an RPC to
          submit it, an Admin console queue to approve/merge suggestions,
          and then enabling this checkbox. Until then it is shown disabled
          with a "Coming soon" badge.
        */}
        <label className="venue-suggest" aria-disabled="true">
          <input type="checkbox" disabled />
          <span className="venue-suggest-text">
            <strong>Suggest adding this venue</strong>
            <small>Our team reviews it so other players can pick it too.</small>
          </span>
          <em className="venue-soon">Coming soon</em>
        </label>
        <button
          type="button"
          className="venue-link"
          onClick={() => onChange(null)}
        >
          Search the venue list instead
        </button>
      </div>
    );
  }

  return (
    <div className="venue-search">
      <label className="venue-search-box">
        <Search size={16} />
        <input
          type="search"
          placeholder="Search venues by name, suburb or postcode"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <Notice>{error}</Notice>
      <div className="venue-results">
        {loading ? (
          <Spinner label="Searching venues" />
        ) : results.length === 0 ? (
          <p className="venue-empty">No venues match. Add it below.</p>
        ) : (
          results.map((v) => (
            <button
              type="button"
              key={v.id}
              className="venue-row"
              onClick={() => onChange({ mode: "listed", venue: v })}
            >
              <MapPin size={16} />
              <span>
                <strong>{v.name}</strong>
                <small>{[v.suburb, v.state].filter(Boolean).join(" ")}</small>
              </span>
            </button>
          ))
        )}
      </div>
      <button
        type="button"
        className="venue-link"
        onClick={() =>
          onChange({
            mode: "unlisted",
            name: query.trim(),
            address: "",
            suburb: "",
          })
        }
      >
        My venue isn't listed
      </button>
    </div>
  );
}

export default VenuePicker;

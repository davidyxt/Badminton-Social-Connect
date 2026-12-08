import "./AvailabilityGrid.css";

// The 21 slots player_profile.availability allows: day_part, e.g. "sat_morning".
const DAYS = [
  ["mon", "M", "Monday"],
  ["tue", "T", "Tuesday"],
  ["wed", "W", "Wednesday"],
  ["thu", "T", "Thursday"],
  ["fri", "F", "Friday"],
  ["sat", "S", "Saturday"],
  ["sun", "S", "Sunday"],
];
const PARTS = [
  ["morning", "Morning", "AM"],
  ["afternoon", "Afternoon", "PM"],
  ["evening", "Evening", "Eve"],
];

// A week grid of when a player is usually free.
//   value:    ["sat_morning", ...]
//   onChange: pass it to make the grid editable (cells become toggles)
function AvailabilityGrid({ value = [], onChange }) {
  const editable = typeof onChange === "function";
  const chosen = new Set(value);
  const toggle = (slot) => {
    const next = new Set(chosen);
    if (next.has(slot)) next.delete(slot);
    else next.add(slot);
    onChange([...next]);
  };

  return (
    <div
      className={`availability-grid${editable ? " availability-grid--edit" : ""}`}
      role="group"
      aria-label="Usually free"
    >
      <span className="availability-corner" />
      {DAYS.map(([key, short, long]) => (
        <span className="availability-day" key={key} title={long}>
          {short}
        </span>
      ))}
      {PARTS.map(([part, label, short]) => (
        <div className="availability-row" key={part}>
          <span className="availability-part">
            <span className="availability-part-long">{label}</span>
            <span className="availability-part-short">{short}</span>
          </span>
          {DAYS.map(([day, , long]) => {
            const slot = `${day}_${part}`;
            const on = chosen.has(slot);
            const name = `${long} ${label.toLowerCase()}`;
            return editable ? (
              <button
                type="button"
                key={slot}
                className={`availability-cell${on ? " on" : ""}`}
                aria-pressed={on}
                aria-label={name}
                onClick={() => toggle(slot)}
              />
            ) : (
              <span
                key={slot}
                className={`availability-cell${on ? " on" : ""}`}
                role="img"
                aria-label={`${name}: ${on ? "free" : "not free"}`}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default AvailabilityGrid;

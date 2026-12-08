// Characters the screens use that are not plain ASCII. Built with
// String.fromCharCode so source files stay ASCII (Prettier turns
// \u escapes back into the literal character).

// Middle dot, as in "Doubles . Sun 6 Dec".
export const DOT = String.fromCharCode(0xb7);

// A player's handle as other players see it: "@alice". Only real usernames
// (3-20 letters, digits, _ or .) get the @: group names, "Deleted User",
// "No username yet" and fallbacks like "Player" are returned unchanged.
const NOT_HANDLES = new Set(["Player", "You", "Unknown", "Organiser"]);
export function handle(name) {
  const value = String(name || "");
  return /^[A-Za-z0-9_.]{3,20}$/.test(value) && !NOT_HANDLES.has(value)
    ? `@${value}`
    : value;
}

// The host line: groups keep their name, players get their handle.
export const hostName = (host) =>
  host?.isGroup ? host.name || "" : handle(host?.name);

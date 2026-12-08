// Version labels recorded when a player accepts the terms of use and the
// privacy notice (BL-007). Placeholders until the team chooses the labels and
// publishes the documents (items-to-confirm 11). Change both here when a new
// version is published.
export const TERMS_VERSION = "2026-10";
export const PRIVACY_VERSION = "2026-10";

export const MINIMUM_AGE = 18;

// True when someone born on dateOfBirth ("YYYY-MM-DD") is 18 or over today.
// The database makes the final decision using the player's state; this is
// only so the form can say so before submitting.
export function isOldEnough(dateOfBirth) {
  if (!dateOfBirth) return false;
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  const today = new Date();
  const eighteenth = new Date(y + MINIMUM_AGE, m - 1, d);
  return eighteenth <= today;
}

// The latest date of birth that is 18 or over today, as "YYYY-MM-DD" in the
// device's local time (toISOString would use UTC and can be a day behind).
// Used as the date pickers' starting value and upper limit. 29 Feb becomes
// 28 Feb in a non-leap year, so isOldEnough still accepts it.
export function latestAdultBirthDate(today = new Date()) {
  const year = today.getFullYear() - MINIMUM_AGE;
  const month = today.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  const day = Math.min(today.getDate(), lastDay);
  const pad = (n) => String(n).padStart(2, "0");
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

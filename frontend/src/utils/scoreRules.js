// Badminton scoring, the same rules submit_result checks on the server:
// a game goes to 21, win by 2, capped at 30 (30-29 wins); a match is best of
// three. Used to explain a wrong score before it is sent.

// A finished game: 21 to 19 or less, 22-20 up to 29-27, or 30-28 / 30-29.
export const isLegalGame = (a, b) => {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (
    (hi === 21 && lo <= 19) ||
    (hi >= 22 && hi <= 29 && lo === hi - 2) ||
    (hi === 30 && (lo === 28 || lo === 29))
  );
};

// What is wrong with one game's score, in plain words (null if fine).
const gameProblem = (a, b) => {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  if (hi > 30) return "no game goes past 30";
  if (hi < 21) return "nobody reached 21";
  if (hi === 21 && lo === 20)
    return "at 20-all, play goes on until someone leads by 2";
  if (hi === 21 && lo === 21) return "a game can't end level";
  if (hi > 21 && hi < 30 && lo !== hi - 2)
    return `past 21, the winner leads by exactly 2 (e.g. ${hi}-${hi - 2})`;
  if (hi === 30 && lo < 28) return "a game only reaches 30 at 30-28 or 30-29";
  return "that isn't a finished game";
};

// Checks the sets entered as [{ a, b }] (strings from the inputs).
// Returns { problems: [text], badGames: Set(index) }; no problems means the
// score can be sent.
export function checkScores(sets) {
  const problems = [];
  const badGames = new Set();
  const games = [];

  sets.forEach((s, i) => {
    if (s.a === "" || s.b === "") {
      problems.push(`Game ${i + 1}: enter both scores.`);
      badGames.add(i);
      return;
    }
    const a = Number(s.a);
    const b = Number(s.b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) {
      problems.push(`Game ${i + 1}: scores are whole numbers.`);
      badGames.add(i);
      return;
    }
    if (!isLegalGame(a, b)) {
      problems.push(`Game ${i + 1} (${a}-${b}): ${gameProblem(a, b)}.`);
      badGames.add(i);
      return;
    }
    games.push([a, b, i]);
  });

  if (problems.length) return { problems, badGames };

  // Best of three: stop as soon as a side has two games.
  let you = 0;
  let them = 0;
  for (const [a, b, i] of games) {
    if (you === 2 || them === 2) {
      problems.push(
        `The match was over after game ${i}, so remove game ${i + 1}.`,
      );
      badGames.add(i);
      break;
    }
    if (a > b) you += 1;
    else them += 1;
  }
  if (!problems.length && you < 2 && them < 2) {
    problems.push("It's one game each, so add the third game.");
  }
  return { problems, badGames };
}

// Badminton scoring rules (BWF rally-point scoring). Pure functions, no DOM.
//   - A game is won at 21 with a 2-point lead; at 29-all the next point wins (cap 30).
//   - Best of 3 games.
//   - The rally winner serves the next rally.
//   - The winner of a game serves first in the next game.
//   - Server serves from the right court on an even score, left on an odd score.

export const POINTS_TO_WIN = 21;
export const POINT_CAP = 30;
export const GAMES_TO_WIN = 2;

export function isGameOver(a, b) {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  if (hi >= POINT_CAP) return true;
  return hi >= POINTS_TO_WIN && hi - lo >= 2;
}

/** True if `side` would win the game by winning the next rally. */
export function isGamePointFor(side, me, opp) {
  const next = side === 'me' ? [me + 1, opp] : [me, opp + 1];
  return isGameOver(next[0], next[1]);
}

const other = (s) => (s === 'me' ? 'opponent' : 'me');

export const sortRallies = (rallies) => [...rallies].sort((a, b) => a.seq - b.seq);

/**
 * Replay a match's rallies and derive the full scoring state.
 * @param {{firstServer?: 'me'|'opponent', status?: string}} match
 * @param {Array<{seq:number, pointWinner:'me'|'opponent'}>} rallies
 */
export function computeMatchState(match, rallies) {
  const games = [{ me: 0, opp: 0, winner: null }];
  const gamesWon = { me: 0, opponent: 0 };
  let server = match.firstServer || 'me';
  let matchWinner = null;
  let lastEvent = null; // 'game' | 'match' | 'interval' | 'change-ends' | null

  for (const r of sortRallies(rallies)) {
    if (matchWinner) break;
    const g = games[games.length - 1];
    if (r.pointWinner === 'me') g.me++;
    else g.opp++;
    server = r.pointWinner;
    lastEvent = null;
    const leader = Math.max(g.me, g.opp);
    if (leader === 11 && Math.min(g.me, g.opp) < 11) {
      lastEvent = games.length === 3 ? 'change-ends' : 'interval';
    }
    if (isGameOver(g.me, g.opp)) {
      g.winner = g.me > g.opp ? 'me' : 'opponent';
      gamesWon[g.winner]++;
      lastEvent = 'game';
      if (gamesWon[g.winner] >= GAMES_TO_WIN) {
        matchWinner = g.winner;
        lastEvent = 'match';
      } else {
        games.push({ me: 0, opp: 0, winner: null });
        server = g.winner;
      }
    }
  }

  const current = games[games.length - 1];
  const serverScore = server === 'me' ? current.me : current.opp;
  const ended = !!matchWinner || match.status === 'complete';
  const gp = (s) => !ended && isGamePointFor(s, current.me, current.opp);
  const won = (s) => gamesWon[s] === GAMES_TO_WIN - 1;

  return {
    games,
    gameNumber: games.length,
    score: { me: current.me, opp: current.opp },
    server,
    serviceCourt: serverScore % 2 === 0 ? 'right' : 'left',
    gamesWon,
    matchWinner,
    isComplete: ended,
    lastEvent,
    // At 29-all (or 20-all with cap logic) both sides can be on game point: show the server first.
    gamePoint: [server, other(server)].find((s) => gp(s)) || null,
    matchPoint: [server, other(server)].find((s) => gp(s) && won(s)) || null,
  };
}

/** Final game scores for storage on the match record (drops an empty trailing game). */
export function finalGames(state) {
  return state.games
    .filter((g) => g.me + g.opp > 0)
    .map((g) => ({ me: g.me, opp: g.opp }));
}

/** Who won the match from final game scores; null if undecided/tied in games. */
export function matchResult(games) {
  let me = 0;
  let opp = 0;
  for (const g of games) {
    if (!isGameOver(g.me, g.opp)) continue;
    if (g.me > g.opp) me++;
    else opp++;
  }
  if (me > opp) return 'me';
  if (opp > me) return 'opponent';
  return null;
}

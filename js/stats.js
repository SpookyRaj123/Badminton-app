// Stats over rallies. Pure functions, no DOM — unit tested in tests/stats.test.js.
import { SHOTS, ZONES, LENGTHS, shotKind } from './constants.js';

export const won = (r) => r.pointWinner === 'me';
export const lost = (r) => r.pointWinner !== 'me';
export const isError = (r) => r.endType === 'forced' || r.endType === 'unforced';
/** An error on my side (in doubles: by me or my partner). */
export const mySideError = (r) => lost(r) && isError(r);
export const partnerError = (r) => mySideError(r) && r.whoErred === 'partner';
/** An error I made myself (singles errors always count as mine). */
export const myError = (r) => mySideError(r) && r.whoErred !== 'partner';
export const myUnforced = (r) => myError(r) && r.endType === 'unforced';
/** The final shot was struck by me: my winners and my own errors. */
export const myShotEnded = (r) => (won(r) && r.endType === 'winner') || myError(r);
export const isClutch = (r) => r.myScore >= 18 || r.oppScore >= 18;

const rate = (n, k) => ({ n, won: k, rate: n ? k / n : null });

/**
 * Join rallies to their match, apply filters and annotate each rally with
 * `streakBefore`: how many points in a row I had lost (within the game) before it.
 * @param {Array} matches
 * @param {Array} rallies
 * @param {{mode?: 'all'|'singles'|'doubles', from?: string, to?: string}} f  dates as YYYY-MM-DD
 */
export function prepare(matches, rallies, f = {}) {
  const mById = new Map(matches.map((m) => [m.id, m]));
  const byMatch = new Map();
  for (const r of rallies) {
    const m = mById.get(r.matchId);
    if (!m) continue;
    if (f.mode && f.mode !== 'all' && m.mode !== f.mode) continue;
    if (f.from && m.date < f.from) continue;
    if (f.to && m.date > f.to) continue;
    if (!byMatch.has(m.id)) byMatch.set(m.id, []);
    byMatch.get(m.id).push(r);
  }
  const out = [];
  for (const [id, list] of byMatch) {
    const m = mById.get(id);
    list.sort((a, b) => a.seq - b.seq);
    let streak = 0;
    let game = null;
    for (const r of list) {
      if (r.gameNumber !== game) {
        streak = 0;
        game = r.gameNumber;
      }
      out.push({ ...r, mode: m.mode, date: m.date, streakBefore: streak });
      streak = won(r) ? 0 : streak + 1;
    }
  }
  return out;
}

export function filterMatches(matches, f = {}) {
  return matches.filter(
    (m) =>
      (!f.mode || f.mode === 'all' || m.mode === f.mode) &&
      (!f.from || m.date >= f.from) &&
      (!f.to || m.date <= f.to)
  );
}

export function overview(rs, matches = []) {
  const done = matches.filter((m) => m.status === 'complete');
  return {
    rallies: rs.length,
    won: rs.filter(won).length,
    winRate: rs.length ? rs.filter(won).length / rs.length : null,
    winners: rs.filter((r) => won(r) && r.endType === 'winner').length,
    unforced: rs.filter(myUnforced).length,
    forced: rs.filter((r) => myError(r) && r.endType === 'forced').length,
    partnerErrors: rs.filter(partnerError).length,
    oppWinners: rs.filter((r) => lost(r) && r.endType === 'winner').length,
    oppErrors: rs.filter((r) => won(r) && isError(r)).length,
    matches: done.length,
    matchWins: done.filter((m) => m.winner === 'me').length,
  };
}

export function serveReceive(rs) {
  const serve = rs.filter((r) => r.server === 'me');
  const recv = rs.filter((r) => r.server !== 'me');
  return { serve: rate(serve.length, serve.filter(won).length), receive: rate(recv.length, recv.filter(won).length) };
}

export function unforcedByShot(rs) {
  return SHOTS.map((s) => {
    const on = rs.filter((r) => r.finalShot === s.key && r.endType === 'unforced' && mySideError(r));
    return {
      key: s.key,
      label: s.label,
      me: on.filter((r) => r.whoErred !== 'partner').length,
      partner: on.filter((r) => r.whoErred === 'partner').length,
    };
  });
}

export function zoneLosses(rs) {
  const totalLost = rs.filter(lost).length;
  return ZONES.map((z) => {
    const inZone = rs.filter((r) => r.zone === z.key);
    const l = inZone.filter(lost);
    return {
      key: z.key,
      label: z.label,
      n: inZone.length,
      lost: l.length,
      unforced: l.filter((r) => r.endType === 'unforced').length,
      beaten: l.filter((r) => r.endType === 'winner').length,
      lossRate: inZone.length ? l.length / inZone.length : null,
      share: totalLost ? l.length / totalLost : 0,
    };
  });
}

export function byLength(rs) {
  return LENGTHS.map((l) => {
    const on = rs.filter((r) => r.rallyLength === l.key);
    return { key: l.key, label: `${l.label} (${l.range})`, ...rate(on.length, on.filter(won).length) };
  });
}

export function clutch(rs) {
  const late = rs.filter(isClutch);
  const after = rs.filter((r) => r.streakBefore >= 3);
  return {
    overall: rate(rs.length, rs.filter(won).length),
    late: rate(late.length, late.filter(won).length),
    afterStreak: rate(after.length, after.filter(won).length),
  };
}

/** Of the rallies ended by MY shot, how many were attacking / defensive / serve. */
export function shotMix(rs) {
  const mine = rs.filter(myShotEnded);
  const part = (kind) => {
    const on = mine.filter((r) => shotKind(r.finalShot) === kind);
    return { n: on.length, share: mine.length ? on.length / mine.length : 0, ...rate(on.length, on.filter(won).length) };
  };
  return { total: mine.length, attacking: part('attacking'), defensive: part('defensive'), serve: part('serve') };
}

/** Score lead (me − opp) after each rally, per game, for momentum charts. */
export function momentum(rallies) {
  const games = new Map();
  for (const r of [...rallies].sort((a, b) => a.seq - b.seq)) {
    if (!games.has(r.gameNumber)) games.set(r.gameNumber, [{ i: 0, lead: 0, me: 0, opp: 0 }]);
    const g = games.get(r.gameNumber);
    const me = r.myScore + (won(r) ? 1 : 0);
    const opp = r.oppScore + (won(r) ? 0 : 1);
    g.push({ i: g.length, lead: me - opp, me, opp });
  }
  return [...games.entries()].map(([game, points]) => ({ game, points }));
}

/** Longest run of consecutive points won by me / by opponent. */
export function longestRuns(rallies) {
  let best = { me: 0, opponent: 0 };
  let cur = 0;
  let who = null;
  for (const r of [...rallies].sort((a, b) => a.seq - b.seq)) {
    cur = r.pointWinner === who ? cur + 1 : 1;
    who = r.pointWinner;
    best[who] = Math.max(best[who], cur);
  }
  return best;
}

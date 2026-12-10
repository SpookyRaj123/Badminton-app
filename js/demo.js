// Demo data generator: realistic-looking matches with a few built-in weaknesses
// (back-left corner, net shots, long rallies) that slowly improve over the weeks.
// Every demo match is flagged `demo: true` so it can be removed in one go.
import { computeMatchState, finalGames } from './scoring.js';
import { uid } from './db.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rand, weights) => {
  const entries = Object.entries(weights);
  let x = rand() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) if ((x -= w) <= 0) return k;
  return entries[entries.length - 1][0];
};

const SHOTS_BY_ROW = {
  front: { 'net-shot': 5, 'net-kill': 3, lift: 3, push: 2, block: 1, serve: 1 },
  mid: { drive: 3, block: 3, push: 2, smash: 1, lift: 1, drop: 1 },
  back: { clear: 4, smash: 4, drop: 3, drive: 1 },
};

export function generateDemo({ matches = 24, weeks = 10, seed = 7 } = {}) {
  const rand = rng(seed);
  const out = { matches: [], rallies: [] };
  const opps = ['Demo · Jordan', 'Demo · Priya', 'Demo · Sam', 'Demo · Wei', 'Demo · Kofi'];
  const today = new Date();
  for (let k = 0; k < matches; k++) {
    const daysAgo = Math.round(((matches - 1 - k) / Math.max(1, matches - 1)) * (weeks * 7 - 1));
    const d = new Date(today.getTime() - daysAgo * 86400000);
    const date = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const progress = k / Math.max(1, matches - 1); // 0 -> 1: weaknesses fade
    const doubles = rand() < 0.25;
    const m = {
      id: uid(),
      demo: true,
      date,
      mode: doubles ? 'doubles' : 'singles',
      opponents: doubles ? [opps[k % 5], opps[(k + 2) % 5]] : [opps[k % 5]],
      partner: doubles ? 'Demo · Ana' : '',
      firstServer: rand() < 0.5 ? 'me' : 'opponent',
      games: [],
      notes: 'Generated demo match.',
      status: 'in-progress',
      winner: null,
      createdAt: d.toISOString(),
      updatedAt: d.toISOString(),
    };
    const rs = [];
    for (let i = 0; i < 200; i++) {
      const st = computeMatchState(m, rs);
      if (st.isComplete) break;
      const zone = pick(rand, { 'front-left': 2, 'front-right': 2, 'mid-left': 1.5, 'mid-right': 1.5, 'back-left': 2.2, 'back-right': 2 });
      const row = zone.split('-')[0];
      const shot = pick(rand, SHOTS_BY_ROW[row]);
      const length = pick(rand, { short: 4, medium: 4, long: 2 });
      const side = zone.endsWith('left') ? (rand() < 0.7 ? 'backhand' : 'forehand') : rand() < 0.8 ? 'forehand' : 'backhand';
      let p = 0.57;
      const fade = 1 - 0.6 * progress;
      if (zone === 'back-left') p -= 0.17 * fade;
      if (shot === 'net-shot') p -= 0.14 * fade;
      if (length === 'long') p -= 0.14 * fade;
      if (st.score.me >= 18 || st.score.opp >= 18) p -= 0.06;
      if (shot === 'smash' || shot === 'net-kill') p += 0.12;
      if (st.server === 'me') p -= 0.03;
      const win = rand() < p;
      let endType;
      if (win) endType = pick(rand, { winner: 45, forced: 25, unforced: 30 });
      else endType = pick(rand, { winner: 35, forced: 30, unforced: shot === 'net-shot' || zone === 'back-left' ? 50 : 30 });
      const mySideErr = !win && endType !== 'winner';
      rs.push({
        id: uid(),
        matchId: m.id,
        seq: i + 1,
        gameNumber: st.gameNumber,
        server: st.server,
        pointWinner: win ? 'me' : 'opponent',
        endType,
        finalShot: shot,
        side,
        zone,
        rallyLength: length,
        myScore: st.score.me,
        oppScore: st.score.opp,
        whoErred: mySideErr ? (doubles && rand() < 0.4 ? 'partner' : 'me') : null,
        createdAt: new Date(d.getTime() + i * 30000).toISOString(),
      });
    }
    const st = computeMatchState(m, rs);
    m.games = finalGames(st);
    m.status = 'complete';
    m.winner = st.matchWinner;
    out.matches.push(m);
    out.rallies.push(...rs);
  }
  return out;
}

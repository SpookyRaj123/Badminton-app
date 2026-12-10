// Weakness ranking. Pure functions, unit tested in tests/weakness.test.js.
//
// Every category (shot type, zone, rally length, serve/receive, clutch) gets a score:
//   weighted points lost = losses, with my unforced errors counted 1.5x
//   score = weighted points lost per rally in that category, shrunk toward my overall
//           rate by PRIOR rallies so a small sample can't top the list by luck.
// Only categories with at least MIN_RALLIES rallies are ranked.
// Partner errors (doubles) are left out: they are not my weakness.
import { SHOTS, ZONES, LENGTHS } from './constants.js';
import { won, partnerError, isClutch } from './stats.js';

export const MIN_RALLIES = 15;
export const UE_WEIGHT = 1.5;
export const PRIOR = 20;

export const CATEGORIES = [
  ...SHOTS.map((s) => ({ key: `shot:${s.key}`, group: 'Shot', label: `${s.label}`, long: `Rallies ending on a ${s.label.toLowerCase()}`, test: (r) => r.finalShot === s.key })),
  ...ZONES.map((z) => ({ key: `zone:${z.key}`, group: 'Zone', label: `${z.label} zone`, long: `Rallies decided in your ${z.label.toLowerCase()} zone`, test: (r) => r.zone === z.key })),
  ...LENGTHS.map((l) => ({ key: `length:${l.key}`, group: 'Rally length', label: `${l.label} rallies`, long: `${l.label} rallies (${l.range} shots)`, test: (r) => r.rallyLength === l.key })),
  { key: 'phase:serve', group: 'Serve/receive', label: 'On my serve', long: 'Rallies where you served', test: (r) => r.server === 'me' },
  { key: 'phase:receive', group: 'Serve/receive', label: 'On receive', long: 'Rallies where you received', test: (r) => r.server !== 'me' },
  { key: 'clutch:late', group: 'Clutch', label: 'Clutch (18+)', long: 'Rallies with either score at 18 or more', test: isClutch },
  { key: 'clutch:bounce', group: 'Clutch', label: 'After 3+ lost', long: 'Rallies right after losing 3+ points in a row', test: (r) => r.streakBefore >= 3 },
];
export const categoryByKey = (k) => CATEGORIES.find((c) => c.key === k);

export const lossWeight = (r) => (won(r) ? 0 : r.endType === 'unforced' ? UE_WEIGHT : 1);

function measure(rs, baseline) {
  const lostList = rs.filter((r) => !won(r));
  const weighted = rs.reduce((s, r) => s + lossWeight(r), 0);
  const n = rs.length;
  return {
    n,
    lost: lostList.length,
    unforced: lostList.filter((r) => r.endType === 'unforced').length,
    forced: lostList.filter((r) => r.endType === 'forced').length,
    beaten: lostList.filter((r) => r.endType === 'winner').length,
    weighted,
    rate: n ? weighted / n : null,
    lossRate: n ? lostList.length / n : null,
    score: (weighted + PRIOR * baseline) / (n + PRIOR),
  };
}

/** Rank weaknesses for one set of (already mode-filtered, prepared) rallies. */
export function analyze(prepared) {
  const rs = prepared.filter((r) => !partnerError(r));
  const baseline = rs.length ? rs.reduce((s, r) => s + lossWeight(r), 0) / rs.length : 0;
  const categories = CATEGORIES.map((c) => {
    const m = measure(rs.filter(c.test), baseline);
    return { ...c, ...m, eligible: m.n >= MIN_RALLIES, vsBaseline: m.rate === null ? null : m.rate - baseline };
  });
  const ranked = categories.filter((c) => c.eligible).sort((a, b) => b.score - a.score);
  return { baseline, total: rs.length, excludedPartner: prepared.length - rs.length, categories, ranked, top: ranked.slice(0, 3) };
}

/** ISO-ish week start (Monday) as YYYY-MM-DD. */
export function weekStart(isoDate) {
  const d = new Date(isoDate + 'T12:00:00Z');
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

/** Every Monday from the first to the last week in the data (so gaps show as gaps). */
export function weekRange(dates) {
  if (!dates.length) return [];
  const sorted = [...dates].sort();
  const out = [];
  const d = new Date(weekStart(sorted[0]) + 'T12:00:00Z');
  const end = weekStart(sorted[sorted.length - 1]);
  while (d.toISOString().slice(0, 10) <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

/**
 * Weekly weighted-loss rate for one category.
 * Weeks with fewer than `minN` rallies in the category return null (a gap in the line).
 */
export function weekly(prepared, catKey, { minN = 3 } = {}) {
  const cat = categoryByKey(catKey);
  const rs = prepared.filter((r) => !partnerError(r));
  const weeks = weekRange(rs.map((r) => r.date));
  return weeks.map((w) => {
    const on = rs.filter((r) => weekStart(r.date) === w && cat.test(r));
    const weighted = on.reduce((s, r) => s + lossWeight(r), 0);
    const lost = on.filter((r) => !won(r)).length;
    const ok = on.length >= minN;
    return { week: w, n: on.length, lost, rate: ok ? weighted / on.length : null, lossRate: ok ? lost / on.length : null };
  });
}

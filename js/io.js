// Export / import. JSON = full backup; CSV = one row per rally for spreadsheets.
import { SHOTS, ZONES, LENGTHS, SIDES } from './constants.js';

export const FORMAT = 'shuttle-stats';
export const FORMAT_VERSION = 1;

export function toJSON({ matches, rallies }) {
  return JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, exportedAt: new Date().toISOString(), matches, rallies }, null, 2);
}

const oneOf = (v, list) => list.includes(v);
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e6 ? v : undefined);
const int = (v) => (Number.isInteger(v) && v >= 0 && v <= 99 ? v : null);
const KEYS = {
  shot: SHOTS.map((s) => s.key),
  zone: ZONES.map((z) => z.key),
  length: LENGTHS.map((l) => l.key),
  side: SIDES.map((s) => s.key),
};

/** Validate + normalise imported data. Returns { matches, rallies, skipped }. */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!data || data.format !== FORMAT || !Array.isArray(data.matches) || !Array.isArray(data.rallies)) {
    throw new Error('That file is not a Shuttle Stats backup.');
  }
  let skipped = 0;
  const matches = [];
  for (const m of data.matches) {
    if (!m || typeof m.id !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(m.date) || !oneOf(m.mode, ['singles', 'doubles'])) {
      skipped++;
      continue;
    }
    matches.push({
      id: str(m.id, 80),
      date: m.date,
      mode: m.mode,
      opponents: Array.isArray(m.opponents) ? m.opponents.map((o) => str(o, 60)).filter(Boolean).slice(0, 2) : [],
      partner: str(m.partner, 60),
      firstServer: m.firstServer === 'opponent' ? 'opponent' : 'me',
      games: Array.isArray(m.games) ? m.games.filter((g) => g && int(g.me) !== null && int(g.opp) !== null).map((g) => ({ me: g.me, opp: g.opp })).slice(0, 3) : [],
      notes: str(m.notes, 2000),
      status: m.status === 'complete' ? 'complete' : 'in-progress',
      winner: oneOf(m.winner, ['me', 'opponent']) ? m.winner : null,
      endedEarly: m.endedEarly === true,
      demo: m.demo === true,
      source: m.source === 'video' ? 'video' : 'live',
      video: m.video && typeof m.video.name === 'string'
        ? { name: str(m.video.name, 255), size: Number.isFinite(m.video.size) ? m.video.size : 0, type: str(m.video.type, 60), lastModified: Number.isFinite(m.video.lastModified) ? m.video.lastModified : 0, ...(Number.isFinite(m.video.duration) ? { duration: m.video.duration } : {}) }
        : undefined,
      videoPos: time(m.videoPos),
      createdAt: str(m.createdAt, 40) || new Date().toISOString(),
      updatedAt: str(m.updatedAt, 40) || new Date().toISOString(),
    });
  }
  const ids = new Set(matches.map((m) => m.id));
  const rallies = [];
  for (const r of data.rallies) {
    const ok =
      r && typeof r.id === 'string' && ids.has(r.matchId) && Number.isFinite(r.seq) &&
      oneOf(r.pointWinner, ['me', 'opponent']) && oneOf(r.server, ['me', 'opponent']) &&
      oneOf(r.endType, ['winner', 'forced', 'unforced']) && oneOf(r.finalShot, KEYS.shot) &&
      oneOf(r.zone, KEYS.zone) && oneOf(r.rallyLength, KEYS.length) && int(r.myScore) !== null && int(r.oppScore) !== null;
    if (!ok) {
      skipped++;
      continue;
    }
    rallies.push({
      id: str(r.id, 80),
      matchId: r.matchId,
      seq: r.seq,
      gameNumber: [1, 2, 3].includes(r.gameNumber) ? r.gameNumber : 1,
      server: r.server,
      pointWinner: r.pointWinner,
      endType: r.endType,
      finalShot: r.finalShot,
      side: oneOf(r.side, KEYS.side) ? r.side : 'forehand',
      zone: r.zone,
      rallyLength: r.rallyLength,
      myScore: r.myScore,
      oppScore: r.oppScore,
      whoErred: oneOf(r.whoErred, ['me', 'partner']) ? r.whoErred : null,
      createdAt: str(r.createdAt, 40),
      ...(time(r.videoTime) !== undefined ? { videoTime: r.videoTime } : {}),
    });
  }
  return { matches, rallies, skipped };
}

const CSV_COLS = ['date', 'mode', 'opponents', 'partner', 'matchId', 'gameNumber', 'rallyNo', 'server', 'pointWinner', 'endType', 'finalShot', 'side', 'zone', 'rallyLength', 'myScore', 'oppScore', 'whoErred', 'videoTime'];

function cell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheets treating text as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV({ matches, rallies }) {
  const mById = new Map(matches.map((m) => [m.id, m]));
  const rows = rallies
    .filter((r) => mById.has(r.matchId))
    .sort((a, b) => {
      const ma = mById.get(a.matchId);
      const mb = mById.get(b.matchId);
      return (ma.date + ma.createdAt).localeCompare(mb.date + mb.createdAt) || a.seq - b.seq;
    })
    .map((r) => {
      const m = mById.get(r.matchId);
      const rec = { ...r, date: m.date, mode: m.mode, opponents: (m.opponents || []).join(' & '), partner: m.partner || '', rallyNo: r.seq };
      return CSV_COLS.map((c) => cell(rec[c])).join(',');
    });
  return [CSV_COLS.join(','), ...rows].join('\r\n') + '\r\n';
}

export function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

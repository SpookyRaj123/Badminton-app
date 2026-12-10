import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepare, serveReceive, unforcedByShot, zoneLosses, byLength, clutch, shotMix, overview, momentum, longestRuns } from '../js/stats.js';
import { toCSV, parseBackup, toJSON } from '../js/io.js';

let seq = 0;
const R = (o) => ({
  id: 'r' + ++seq, matchId: 'm1', seq, gameNumber: 1, server: 'me', pointWinner: 'me', endType: 'winner',
  finalShot: 'smash', side: 'forehand', zone: 'back-right', rallyLength: 'short', myScore: 0, oppScore: 0, whoErred: null, ...o,
});
const matches = [
  { id: 'm1', date: '2026-11-01', mode: 'singles', opponents: ['=Evil'], status: 'complete', winner: 'me', createdAt: 'a' },
  { id: 'm2', date: '2026-12-01', mode: 'doubles', opponents: ['A', 'B'], partner: 'P', status: 'complete', winner: 'opponent', createdAt: 'b' },
];

test('prepare filters by mode/date and annotates losing streaks per game', () => {
  const rallies = [
    R({ pointWinner: 'opponent', endType: 'unforced', whoErred: 'me' }),
    R({ pointWinner: 'opponent' }),
    R({ pointWinner: 'opponent' }),
    R({ pointWinner: 'me' }),
    R({ gameNumber: 2, pointWinner: 'opponent' }),
    R({ matchId: 'm2', pointWinner: 'opponent', endType: 'unforced', whoErred: 'partner' }),
  ];
  const all = prepare(matches, rallies);
  assert.equal(all.length, 6);
  const singles = prepare(matches, rallies, { mode: 'singles' });
  assert.equal(singles.length, 5);
  assert.deepEqual(singles.map((r) => r.streakBefore), [0, 1, 2, 3, 0]);
  assert.equal(prepare(matches, rallies, { from: '2026-11-15' }).length, 1);

  const c = clutch(singles);
  assert.equal(c.afterStreak.n, 1);
  assert.equal(c.afterStreak.won, 1);

  const ue = unforcedByShot(all).find((u) => u.key === 'smash');
  assert.equal(ue.me, 1);
  assert.equal(ue.partner, 1);
  const ov = overview(all, matches);
  assert.equal(ov.unforced, 1);
  assert.equal(ov.partnerErrors, 1);
  assert.equal(ov.matchWins, 1);
});

test('serve/receive, zones, lengths, clutch 18+', () => {
  const rs = prepare(matches, [
    R({ server: 'me', pointWinner: 'me' }),
    R({ server: 'me', pointWinner: 'opponent', zone: 'back-left' }),
    R({ server: 'opponent', pointWinner: 'opponent', zone: 'back-left', rallyLength: 'long', myScore: 18 }),
    R({ server: 'opponent', pointWinner: 'me', rallyLength: 'long', oppScore: 19 }),
  ]);
  const sr = serveReceive(rs);
  assert.deepEqual([sr.serve.n, sr.serve.won, sr.receive.n, sr.receive.won], [2, 1, 2, 1]);
  const bl = zoneLosses(rs).find((z) => z.key === 'back-left');
  assert.equal(bl.lost, 2);
  assert.equal(bl.share, 1);
  const long = byLength(rs).find((l) => l.key === 'long');
  assert.equal(long.rate, 0.5);
  assert.equal(clutch(rs).late.n, 2);
});

test('shot mix counts only rallies ended by my own shot', () => {
  const rs = prepare(matches, [
    R({ finalShot: 'smash', pointWinner: 'me', endType: 'winner' }), // mine, attacking, won
    R({ finalShot: 'clear', pointWinner: 'opponent', endType: 'unforced', whoErred: 'me' }), // mine, defensive
    R({ finalShot: 'drop', pointWinner: 'opponent', endType: 'winner' }), // opponent's shot
    R({ finalShot: 'lift', pointWinner: 'me', endType: 'unforced' }), // opponent's error
  ]);
  const mix = shotMix(rs);
  assert.equal(mix.total, 2);
  assert.equal(mix.attacking.n, 1);
  assert.equal(mix.defensive.n, 1);
  assert.equal(mix.attacking.rate, 1);
});

test('momentum and longest runs', () => {
  const rs = [R({ pointWinner: 'me' }), R({ pointWinner: 'me', myScore: 1 }), R({ pointWinner: 'opponent', myScore: 2 })];
  const mom = momentum(rs);
  assert.deepEqual(mom[0].points.map((p) => p.lead), [0, 1, 2, 1]);
  assert.deepEqual(longestRuns(rs), { me: 2, opponent: 1 });
});

test('CSV export escapes and neutralises formulas; JSON round-trips', () => {
  const rallies = [R({})];
  const csv = toCSV({ matches, rallies });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^2026-11-01,singles,'=Evil,/);
  const back = parseBackup(toJSON({ matches, rallies }));
  assert.equal(back.rallies.length, 1);
  assert.equal(back.matches.length, 2);
  const bad = JSON.parse(toJSON({ matches, rallies }));
  bad.rallies.push({ id: 'x', matchId: 'nope' });
  assert.equal(parseBackup(JSON.stringify(bad)).skipped, 1);
  assert.throws(() => parseBackup('{"foo":1}'), /not a Shuttle Stats backup/);
});

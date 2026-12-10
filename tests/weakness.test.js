import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, lossWeight, MIN_RALLIES, weekly, weekStart, CATEGORIES } from '../js/weakness.js';
import { drillsFor, PLAN, DRILLS } from '../js/drills.js';
import { prepare } from '../js/stats.js';
import { generateDemo } from '../js/demo.js';

let seq = 0;
const R = (o) => ({
  id: 'r' + ++seq, matchId: 'm1', seq, gameNumber: 1, server: 'me', pointWinner: 'me', endType: 'winner',
  finalShot: 'smash', side: 'forehand', zone: 'back-right', rallyLength: 'short', myScore: 0, oppScore: 0, whoErred: null, ...o,
});
const M = [{ id: 'm1', date: '2026-11-02', mode: 'singles' }, { id: 'm2', date: '2026-11-10', mode: 'doubles' }];

test('unforced errors weigh 1.5x, other losses 1x, wins 0', () => {
  assert.equal(lossWeight(R({ pointWinner: 'opponent', endType: 'unforced' })), 1.5);
  assert.equal(lossWeight(R({ pointWinner: 'opponent', endType: 'forced' })), 1);
  assert.equal(lossWeight(R({ pointWinner: 'opponent', endType: 'winner' })), 1);
  assert.equal(lossWeight(R({})), 0);
});

test(`only categories with ${MIN_RALLIES}+ rallies are ranked; net errors rise to the top`, () => {
  const rallies = [];
  // interleaved like a real match, so there are no long losing streaks
  for (let i = 0; i < 40; i++) {
    rallies.push(R({ finalShot: 'clear', zone: 'back-right', pointWinner: i >= 30 ? 'opponent' : 'me' }));
    if (i < 20) rallies.push(R({ finalShot: 'net-shot', zone: 'front-left', pointWinner: i < 12 ? 'opponent' : 'me', endType: i < 12 ? 'unforced' : 'winner', whoErred: i < 12 ? 'me' : null }));
  }
  // a tiny category that loses every point must not be ranked
  for (let i = 0; i < 5; i++) rallies.push(R({ finalShot: 'block', zone: 'mid-left', pointWinner: 'opponent', endType: 'unforced', whoErred: 'me' }));
  const a = analyze(prepare(M, rallies));
  const keys = a.ranked.map((c) => c.key);
  assert.ok(!keys.includes('shot:block'));
  assert.equal(a.categories.find((c) => c.key === 'shot:block').eligible, false);
  assert.ok(['shot:net-shot', 'zone:front-left'].includes(a.top[0].key));
  const net = a.categories.find((c) => c.key === 'shot:net-shot');
  assert.equal(net.weighted, 18);
  assert.equal(net.unforced, 12);
});

test('partner errors are left out of my weaknesses', () => {
  const rallies = [];
  for (let i = 0; i < 20; i++) rallies.push(R({ matchId: 'm2', pointWinner: 'opponent', endType: 'unforced', whoErred: 'partner' }));
  for (let i = 0; i < 20; i++) rallies.push(R({ matchId: 'm2' }));
  const a = analyze(prepare(M, rallies, { mode: 'doubles' }));
  assert.equal(a.excludedPartner, 20);
  assert.equal(a.total, 20);
  assert.equal(a.baseline, 0);
});

test('drills: shot weaknesses pick error vs defend drills; every plan entry exists', () => {
  for (const c of CATEGORIES) assert.ok(PLAN[c.key], `plan for ${c.key}`);
  for (const p of Object.values(PLAN)) for (const id of Object.values(p).flat()) assert.ok(DRILLS[id], `drill ${id}`);
  const errs = drillsFor({ key: 'shot:net-shot', unforced: 10, forced: 2, beaten: 3 });
  assert.equal(errs.focus, 'error');
  assert.equal(errs.drills[0].id, 'spinning-net');
  assert.equal(errs.drills.length, 3);
  const def = drillsFor({ key: 'shot:smash', unforced: 1, forced: 1, beaten: 9 });
  assert.equal(def.focus, 'defend');
  assert.equal(def.drills[0].id, 'smash-defence');
  const bl = drillsFor({ key: 'zone:back-left' });
  assert.deepEqual(bl.drills.map((d) => d.id), ['bh-corner-footwork', 'around-the-head', 'bh-clear']);
  const long = drillsFor({ key: 'length:long' });
  assert.equal(long.drills[0].id, 'multi-shuttle');
});

test('weekly series groups by Monday weeks with gaps for thin weeks', () => {
  assert.equal(weekStart('2026-12-10'), '2026-12-07'); // Thursday -> Monday
  assert.equal(weekStart('2026-12-07'), '2026-12-07');
  const M2 = [{ id: 'a', date: '2026-11-02', mode: 'singles' }, { id: 'b', date: '2026-11-18', mode: 'singles' }];
  const rallies = [
    ...Array.from({ length: 4 }, () => R({ matchId: 'a', pointWinner: 'opponent', endType: 'unforced', whoErred: 'me' })),
    ...Array.from({ length: 4 }, () => R({ matchId: 'b' })),
  ];
  const w = weekly(prepare(M2, rallies), 'shot:smash');
  assert.deepEqual(w.map((x) => x.week), ['2026-11-02', '2026-11-09', '2026-11-16']);
  assert.deepEqual(w.map((x) => x.rate), [1.5, null, 0]);
});

test('demo data: complete legal matches and the planted weaknesses surface', () => {
  const d = generateDemo({ matches: 20, seed: 3 });
  assert.equal(d.matches.length, 20);
  assert.ok(d.matches.every((m) => m.status === 'complete' && m.winner));
  const a = analyze(prepare(d.matches, d.rallies, { mode: 'singles' }));
  const top = a.top.map((c) => c.key);
  assert.ok(top.some((k) => ['zone:back-left', 'shot:net-shot', 'length:long'].includes(k)), top.join(','));
});

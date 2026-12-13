import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecks, linkFlights, residuals, analyseShuttle, grayBlur } from '../lab/shuttle-core.js';

// small deterministic PRNG so the noise is the same on every run
const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

test('detectSpecks finds the speck that moved, not the one that stayed', () => {
  const w = 200, h = 120;
  const frame = (sx, sy) => {
    const g = new Float32Array(w * h).fill(60);
    for (const [x, y] of [[sx, sy], [150, 30]]) // the second one never moves (a logo)
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) g[(y + dy) * w + x + dx] = 200;
    return g;
  };
  const found = detectSpecks(frame(20, 80), frame(30, 70), frame(40, 60), w, h);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0], [30.5, 70.5, 4]);
  // a busy frame (a cut) is not trusted
  const noise = new Float32Array(w * h).map((_, i) => (i % 3 ? 255 : 0));
  assert.equal(detectSpecks(new Float32Array(w * h), noise, new Float32Array(w * h), w, h), null);
});

test('grayBlur keeps a flat image flat', () => {
  const w = 8, h = 6;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(100);
  const out = grayBlur(rgba, w, h, new Float32Array(w * h), new Float32Array(w * h));
  for (const v of out) assert.ok(Math.abs(v - 100) < 1e-3);
});

test('residuals of an exact cubic are zero', () => {
  const xs = [100, 101, 102, 104, 105, 107, 108, 110];
  const ys = xs.map((x) => 0.01 * (x - 100) ** 3 - 0.5 * (x - 100) ** 2 + 3 * x);
  for (const r of residuals(xs, ys, 3)) assert.ok(Math.abs(r) < 1e-6, r);
});

// one flight: a 25-frame arc from x0 to x1 starting at frame k0 (reference pixels)
const arc = (k0, x0, x1, lift = 120, n = 25) =>
  Array.from({ length: n }, (_, i) => {
    const u = i / (n - 1);
    return [k0 + i, x0 + (x1 - x0) * u, 300 - lift * 4 * u * (1 - u)];
  });

test('linkFlights pulls a smooth flight out of noise', () => {
  const r = rng(7);
  const N = 60;
  const C = Array.from({ length: N }, () => Array.from({ length: 4 }, () => [r() * 854, r() * 480, 0]));
  for (const [k, x, y] of arc(20, 250, 600)) C[k].push([x + (r() - 0.5) * 0.6, y + (r() - 0.5) * 0.6, 0]);
  const flights = linkFlights(C);
  assert.equal(flights.length, 1);
  assert.ok(flights[0].length >= 23, `only ${flights[0].length} points`);
  assert.equal(flights[0][0][0], 20);
  // the same arc inside a player's box is a racket swing, not a flight
  const D = Array.from({ length: N }, () => []);
  for (const [k, x, y] of arc(20, 250, 600)) D[k].push([x, y, 1]);
  assert.equal(linkFlights(D).length, 0);
});

test('analyseShuttle: rallies, shots and who hit them', () => {
  const fps = 30, r = rng(3);
  // near player on the left, far player on the right; 8 shots, a 4 s break, then 4 shots
  const plan = [];
  let k = 15;
  for (const [count, gapAfter] of [[8, 120], [4, 0]]) {
    for (let i = 0; i < count; i++) {
      const right = i % 2 === 0; // near player hits first, towards the far player
      plan.push(arc(k, right ? 230 : 620, right ? 620 : 230, 100 + 10 * (i % 3)));
      k += 28;
    }
    k += gapAfter;
  }
  const N = k + 30;
  const det = { times: [], cands: [] };
  const byFrame = new Map(plan.flat().map(([f, x, y]) => [f, [x, y]]));
  for (let f = 0; f < N; f++) {
    const c = [[r() * 854, r() * 480, 3]];
    const p = byFrame.get(f);
    if (p) c.push([p[0] + (r() - 0.5) * 0.5, p[1] + (r() - 0.5) * 0.5, 4]);
    det.times.push(f / fps);
    det.cands.push(c);
  }
  const records = [], frames = [];
  for (let t = 0; t <= N / fps; t += 0.1) {
    records.push({ t, view: true, near: { box: [170, 250, 50, 120] }, far: { box: [640, 230, 30, 70] } });
    frames.push({ t, view: true, p: [{ half: 'near' }, { half: 'far' }] });
  }
  const out = analyseShuttle(det, { records, frames, width: 854 });
  assert.ok(Math.abs(out.dt - 1 / fps) < 1e-4);
  assert.equal(out.rallies.length, 2, JSON.stringify(out.rallies.map((x) => [x.t0, x.t1])));
  assert.deepEqual(out.rallies.map((x) => x.shots.length), [8, 4]);
  assert.deepEqual(out.rallies[0].shots.map((s) => s.pid), [0, 1, 0, 1, 0, 1, 0, 1]);
  // shots are timed at the start of each flight
  assert.ok(Math.abs(out.rallies[0].shots[1].t - (15 + 28) / fps) < 0.1);
  // a cut splits a rally (segments from the player tracker)
  const cut = (15 + 4 * 28) / fps;
  const split = analyseShuttle(det, { records, frames, width: 854, segments: [[0, cut - 0.05], [cut, 1e9]] });
  assert.equal(split.rallies.length, 3);
});

test('analyseShuttle copes with nothing to go on', () => {
  assert.equal(analyseShuttle({ times: [], cands: [] }, { records: [], frames: [], width: 854 }), null);
});

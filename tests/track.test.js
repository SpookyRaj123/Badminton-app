import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitHomography, applyH, calibrate, project, assignIdentity, ownHalf, zoneOf, buildReplay, liftJoints } from '../lab/track-core.js';

// A synthetic camera: 1.5 m high, 3 m outside the X = 0 sideline, 9 m behind the net on the near side.
function lookAt(C, target, f, W, H) {
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const nrm = (a) => a.map((v) => v / Math.hypot(...a));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = nrm(sub(target, C));
  const x = nrm(cross(z, [0, 0, 1])); // image right
  const y = cross(z, x); // image down
  const R = [x, y, z];
  const t = R.map((row) => -(row[0] * C[0] + row[1] * C[1] + row[2] * C[2]));
  return { f, cx: W / 2, cy: H / 2, R, t };
}
const W = 1280, HH = 720;
const truth = lookAt([-3, 9, 1.5], [3.05, -1, 0], 1000, W, HH);
const tap = (X, Y) => {
  const [u, v] = project(truth, [X, Y, 0]);
  return { X, Y, u, v };
};
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('homography fit reproduces exact correspondences', () => {
  const src = [[0, 0], [6.1, 0], [6.1, 6.7], [0, 6.7], [3.05, 1.98]];
  const dst = src.map(([X, Y]) => project(truth, [X, Y, 0]));
  const H = fitHomography(src, dst);
  src.forEach((p, i) => {
    const q = applyH(H, p);
    close(q[0], dst[i][0], 1e-6, 'u');
    close(q[1], dst[i][1], 1e-6, 'v');
  });
});

test('calibration recovers focal length and camera position', () => {
  const pts = [tap(0, 5.94), tap(0, 1.98), tap(6.1, 5.94), tap(6.1, 1.98), tap(6.1, -1.98), tap(6.1, -5.94)];
  const cal = calibrate(pts, W, HH);
  close(cal.camera.f, 1000, 1, 'f');
  [-3, 9, 1.5].forEach((v, i) => close(cal.camera.C[i], v, 0.01, 'C' + i));
  assert.deepEqual(cal.flips, []);
  assert.ok(cal.error < 1e-6);
});

test('a mirrored or turned-around picture of the court is fixed automatically', () => {
  const base = [tap(0, 5.94), tap(0, 1.98), tap(6.1, 5.94), tap(6.1, 1.98), tap(6.1, -5.94)];
  const mirrored = base.map((p) => ({ ...p, X: 6.1 - p.X }));
  const turned = base.map((p) => ({ ...p, X: 6.1 - p.X, Y: -p.Y }));
  const flipped = base.map((p) => ({ ...p, Y: -p.Y }));
  for (const [pts, flips] of [[mirrored, ['mirror']], [turned, ['turn']], [flipped, ['mirror', 'turn']]]) {
    const cal = calibrate(pts, W, HH);
    assert.deepEqual(cal.flips, flips);
    [-3, 9, 1.5].forEach((v, i) => close(cal.camera.C[i], v, 0.01, `C${i} after ${flips}`));
  }
});

test('lifted joints stand on the floor at the tracked spot', () => {
  const world = Array.from({ length: 33 }, (_, k) => [0, -0.8 + k * 0.03, 0]); // a vertical line of joints, y down
  const lm = Array.from({ length: 33 }, () => [640, 360, 1]);
  const J = liftJoints(truth, world, lm, [2, 3]);
  const feet = [27, 28, 29, 30, 31, 32].map((k) => J[k]);
  close(Math.min(...feet.map((p) => p[2])), 0, 1e-9, 'lowest foot on the floor');
  close(feet.reduce((s, p) => s + p[0], 0) / 6, 2, 1e-3, 'feet X');
  close(feet.reduce((s, p) => s + p[1], 0) / 6, 3, 1e-3, 'feet Y');
  assert.ok(J[0][2] > J[32][2], 'head above feet');
});

test('own-half view and zones match the app (net at the top, player’s left on the left)', () => {
  assert.deepEqual(ownHalf([1, 2], 'near'), [5.1, 2]);
  assert.deepEqual(ownHalf([1, -2], 'far'), [1, 2]);
  assert.equal(zoneOf([1, 1]), 'front-left');
  assert.equal(zoneOf([4, 3]), 'mid-right');
  assert.equal(zoneOf([2, 6]), 'back-left');
});

test('identity follows shirt colours through an end change', () => {
  const yellow = [230, 200, 40], white = [210, 210, 215];
  const rec = (t, nearShirt, farShirt) => ({ t, view: true, near: { shirt: nearShirt, court: [2, 3], src: 'pose' }, far: { shirt: farShirt, court: [4, -3], src: 'pose' } });
  const records = [];
  for (let i = 0; i < 50; i++) records.push(rec(i * 0.1, yellow, white));
  records.push({ t: 5, view: false });
  for (let i = 0; i < 50; i++) records.push(rec(5.1 + i * 0.1, white, yellow));
  records[20].near.shirt = white; // one bad colour reading
  const { nearIs0, separated } = assignIdentity(records, 0.1);
  assert.ok(separated);
  assert.ok(nearIs0.slice(0, 50).every(Boolean), 'yellow near at first');
  assert.ok(nearIs0.slice(51).every((v) => !v), 'after the change, yellow is far');

  const replay = buildReplay(records, { dt: 0.1, camera: truth, names: ['A', 'B'] });
  assert.equal(replay.frames[10].p[0].half, 'near');
  assert.equal(replay.frames[80].p[0].half, 'far');
  assert.equal(replay.summary[0].zones['mid-right'], 1); // near at X=2 and far at X=4 are both mid-right on their own half
});

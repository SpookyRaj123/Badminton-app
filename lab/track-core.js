// Pure maths for the in-browser video tracker (no DOM): court calibration, camera solve,
// player identity, and turning raw per-frame detections into replay data.
//
// Court frame (metres): X across the court 0..6.10 (doubles sidelines), Y = distance from the net
// (the half nearer the camera is +Y, the other half −Y), Z up. Right-handed.

export const COURT_W = 6.1;
export const HALF = 6.7;
const ZONE_FRONT = 1.98, ZONE_BACK = 4.6;

/** Points the user can tap to calibrate: line crossings that are easy to see on any court. */
export const CAL_POINTS = (() => {
  const pts = [];
  const across = [
    [6.7, 'baseline'],
    [5.94, 'doubles long service line'],
    [1.98, 'short service line'],
  ];
  const along = [
    [0, 'left doubles sideline'],
    [0.46, 'left singles sideline'],
    [5.64, 'right singles sideline'],
    [6.1, 'right doubles sideline'],
  ];
  for (const sgn of [1, -1])
    for (const [y, yl] of across) {
      for (const [x, xl] of along) pts.push({ id: `${x}:${sgn * y}`, X: x, Y: sgn * y, label: `${sgn > 0 ? 'Near' : 'Far'} ${yl} × ${xl}` });
      if (y !== 5.94) pts.push({ id: `3.05:${sgn * y}`, X: 3.05, Y: sgn * y, label: `${sgn > 0 ? 'Near' : 'Far'} ${yl} × centre line` });
    }
  pts.push({ id: '0:0', X: 0, Y: 0, label: 'Left net post (floor)' }, { id: '6.1:0', X: 6.1, Y: 0, label: 'Right net post (floor)' });
  return pts;
})();

// ---------------------------------------------------------------- small linear algebra
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const scale = (a, s) => a.map((v) => v * s);
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
export const mul3 = (A, B) => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
export const mulv = (A, v) => A.map((row) => dot(row, v));
const transpose = (A) => [0, 1, 2].map((i) => [A[0][i], A[1][i], A[2][i]]);
export function inv3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}
/** Solve M x = y (square, Gaussian elimination with partial pivoting). */
function solve(M, y) {
  const n = y.length;
  const A = M.map((r, i) => [...r, y[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) return null;
    for (let r = c + 1; r < n; r++) {
      const k = A[r][c] / A[c][c];
      for (let j = c; j <= n; j++) A[r][j] -= k * A[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = A[r][n];
    for (let j = r + 1; j < n; j++) s -= A[r][j] * x[j];
    x[r] = s / A[r][r];
  }
  return x;
}

// ---------------------------------------------------------------- homography
/** Apply a 3x3 homography to a 2D point. */
export function applyH(H, [x, y]) {
  const p = mulv(H, [x, y, 1]);
  return [p[0] / p[2], p[1] / p[2]];
}
function normaliser(pts) {
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const d = pts.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / pts.length || 1;
  const k = Math.SQRT2 / d;
  return [
    [k, 0, -k * mx],
    [0, k, -k * my],
    [0, 0, 1],
  ];
}
/** Least-squares homography taking src[i] → dst[i] (at least 4 pairs; normalised DLT with h33 = 1). */
export function fitHomography(src, dst) {
  if (src.length < 4) return null;
  const Ts = normaliser(src), Td = normaliser(dst);
  const s = src.map((p) => applyH(Ts, p)), d = dst.map((p) => applyH(Td, p));
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  const addRow = (row, b) => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += row[i] * b;
      for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
    }
  };
  s.forEach(([x, y], i) => {
    const [u, v] = d[i];
    addRow([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    addRow([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  });
  const h = solve(AtA, Atb);
  if (!h || h.some((v) => !Number.isFinite(v))) return null;
  const Hn = [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1],
  ];
  const H = mul3(mul3(inv3(Td), Hn), Ts);
  return H.map((r) => r.map((v) => v / H[2][2]));
}

// ---------------------------------------------------------------- camera
/**
 * Camera from a floor homography (court metres → pixels), assuming square pixels and the principal
 * point at the image centre. Focal length comes from the two right-angle/equal-length conditions on
 * the court's axes; if they are degenerate (e.g. a camera square-on to the court) a 60° lens is assumed.
 */
export function solveCamera(H, W, Hh) {
  const cx = W / 2, cy = Hh / 2;
  const G = mul3([[1, 0, -cx], [0, 1, -cy], [0, 0, 1]], H);
  const h1 = [G[0][0], G[1][0], G[2][0]], h2 = [G[0][1], G[1][1], G[2][1]];
  const f2 = [
    -(h1[0] * h2[0] + h1[1] * h2[1]) / (h1[2] * h2[2]),
    -(h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2) / (h1[2] ** 2 - h2[2] ** 2),
  ];
  const ok = f2.filter((v) => Number.isFinite(v) && v > 0).map(Math.sqrt).filter((f) => f > 0.3 * W && f < 5 * W);
  const fGuessed = !ok.length;
  const f = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : W / 2 / Math.tan(Math.PI / 6);
  const b = [0, 1, 2].map((j) => [G[0][j] / f, G[1][j] / f, G[2][j]]); // columns of K⁻¹H
  let lam = 2 / (norm(b[0]) + norm(b[1]));
  // The court must be in front of the camera: depth of the court centre > 0.
  if (lam * (3.05 * b[0][2] + b[2][2]) < 0) lam = -lam;
  let r1 = scale(b[0], lam), r2 = scale(b[1], lam);
  const t = scale(b[2], lam);
  // nearest orthonormal pair, symmetric in r1 and r2
  const c = scale(add(r1, r2), 1 / norm(add(r1, r2))), d = scale(sub(r1, r2), 1 / norm(sub(r1, r2)));
  r1 = scale(add(c, d), Math.SQRT1_2);
  r2 = scale(sub(c, d), Math.SQRT1_2);
  const r3 = cross(r1, r2);
  const R = [0, 1, 2].map((i) => [r1[i], r2[i], r3[i]]); // rows; camera = R·world + t
  const C = scale(mulv(transpose(R), t), -1);
  return { f, cx, cy, W, H: Hh, R, t, C, fGuessed };
}
/** Court point (X, Y, Z) → pixel, through the solved camera. */
export function project(cam, [X, Y, Z]) {
  const p = add(mulv(cam.R, [X, Y, Z]), cam.t);
  return [cam.f * (p[0] / p[2]) + cam.cx, cam.f * (p[1] / p[2]) + cam.cy];
}

/**
 * Calibrate from tapped points [{X, Y, u, v}]. The user may picture the court mirrored or turned
 * around; we fix both, so the camera ends up above the floor and on the +Y (near) side.
 * Returns { H, Hinv, camera, error (mean px), flipped } or null.
 */
export function calibrate(points, W, Hh) {
  if (points.length < 4) return null;
  let pts = points.map((p) => ({ ...p }));
  const fit = () => {
    const H = fitHomography(pts.map((p) => [p.X, p.Y]), pts.map((p) => [p.u, p.v]));
    return H && { H, camera: solveCamera(H, W, Hh) };
  };
  let r = fit();
  if (!r) return null;
  const flips = [];
  if (r.camera.C[2] < 0) {
    pts = pts.map((p) => ({ ...p, X: COURT_W - p.X }));
    flips.push('mirror');
    r = fit();
  }
  if (r.camera.C[1] < 0) {
    pts = pts.map((p) => ({ ...p, X: COURT_W - p.X, Y: -p.Y }));
    flips.push('turn');
    r = fit();
  }
  const error = pts.reduce((s, p) => s + Math.hypot(...sub2(applyH(r.H, [p.X, p.Y]), [p.u, p.v])), 0) / pts.length;
  return { H: r.H, Hinv: inv3(r.H), camera: r.camera, error, flips, points: pts };
}
const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];

// ---------------------------------------------------------------- 3D joints
/** Rotation taking the optical axis to the ray through pixel (u, v). MediaPipe's world joints for a
 *  crop are expressed as seen along that crop's viewing direction, not the full frame's centre. */
function rayRotation(cam, u, v) {
  const d0 = [(u - cam.cx) / cam.f, (v - cam.cy) / cam.f, 1];
  const d = scale(d0, 1 / norm(d0));
  const ax0 = cross([0, 0, 1], d);
  const s = norm(ax0), c = d[2];
  if (s < 1e-9) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const a = scale(ax0, 1 / s);
  const K = [[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]];
  const K2 = mul3(K, K);
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) + K[i][j] * s + K2[i][j] * (1 - c)));
}
const FEET = [27, 28, 29, 30, 31, 32];
/** World joints (camera axes, hip-centred metres) → court axes, feet on the floor at courtXY. */
export function liftJoints(cam, world, landmarks, courtXY) {
  const hip = [(landmarks[23][0] + landmarks[24][0]) / 2, (landmarks[23][1] + landmarks[24][1]) / 2];
  const M = mul3(transpose(cam.R), rayRotation(cam, hip[0], hip[1]));
  const J = world.map((w) => mulv(M, w));
  const floor = Math.min(...FEET.map((k) => J[k][2]));
  const fx = FEET.reduce((s, k) => s + J[k][0], 0) / FEET.length;
  const fy = FEET.reduce((s, k) => s + J[k][1], 0) / FEET.length;
  return J.map(([x, y, z]) => [round(x - fx + courtXY[0], 3), round(y - fy + courtXY[1], 3), round(z - floor, 3)]);
}
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

// ---------------------------------------------------------------- identity + analysis
/** Court (X, Y) → (across, depth) on that player's own half, seen from behind them facing the net. */
export function ownHalf([X, Y], half) {
  return half === 'near' ? [COURT_W - X, Y] : [X, -Y];
}
export function zoneOf([across, depth]) {
  const row = depth < ZONE_FRONT ? 'front' : depth < ZONE_BACK ? 'mid' : 'back';
  return `${row}-${across < COURT_W / 2 ? 'left' : 'right'}`;
}
const cdist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Who is who. Player 0 = whoever starts on the near half. Shirt colours are clustered into two
 * groups; each sample votes on whether the near player is player 0, and a ±windowS majority keeps
 * the answer steady while still following end changes. Returns { nearIs0: bool[], colours, separated }.
 */
export function assignIdentity(records, dt, windowS = 1.5) {
  const both = records.filter((r) => r.view && r.near?.shirt && r.far?.shirt).slice(0, 40);
  const nearIs0 = records.map(() => true);
  if (!both.length) return { nearIs0, colours: null, separated: false };
  const mean = (list) => [0, 1, 2].map((k) => list.reduce((s, c) => s + c[k], 0) / list.length);
  let c0 = mean(both.map((r) => r.near.shirt)), c1 = mean(both.map((r) => r.far.shirt));
  const all = records.flatMap((r) => (r.view ? [r.near?.shirt, r.far?.shirt].filter(Boolean) : []));
  for (let it = 0; it < 8; it++) {
    const g0 = all.filter((c) => cdist(c, c0) <= cdist(c, c1)), g1 = all.filter((c) => cdist(c, c0) > cdist(c, c1));
    if (!g0.length || !g1.length) break;
    c0 = mean(g0);
    c1 = mean(g1);
  }
  const sep = cdist(c0, c1);
  const separated = sep > 40;
  if (!separated) return { nearIs0, colours: [c0, c1], separated };
  const vote = records.map((r) => {
    if (!r.view) return 0;
    const n = r.near?.shirt, f = r.far?.shirt;
    let v = 0;
    if (n) v += cdist(n, c1) - cdist(n, c0);
    if (f) v += cdist(f, c0) - cdist(f, c1);
    return Math.max(-1, Math.min(1, v / sep));
  });
  const k = Math.max(1, Math.round(windowS / dt));
  // prefix sums for the rolling window
  const ps = [0];
  vote.forEach((v, i) => ps.push(ps[i] + v));
  for (let i = 0; i < records.length; i++) {
    const a = Math.max(0, i - k), b = Math.min(records.length, i + k + 1);
    nearIs0[i] = ps[b] - ps[a] >= 0;
  }
  return { nearIs0, colours: [c0, c1], separated };
}

/** Split into continuous stretches of court view; a big jump of both players, or an end change, starts a new one. */
function shots(records, dt, nearIs0) {
  const runs = [];
  let cur = [], prev = null;
  records.forEach((r, i) => {
    if (!r.view) {
      if (cur.length) runs.push(cur);
      cur = [];
      prev = null;
      return;
    }
    if (prev !== null) {
      const p = records[prev];
      const jumps = ['near', 'far'].filter((h) => r[h] && p[h]).map((h) => Math.hypot(r[h].court[0] - p[h].court[0], r[h].court[1] - p[h].court[1]));
      if ((jumps.length && Math.min(...jumps) > (2.5 * dt) / 0.2) || nearIs0[i] !== nearIs0[prev]) {
        runs.push(cur);
        cur = [];
      }
    }
    cur.push(i);
    prev = i;
  });
  if (cur.length) runs.push(cur);
  return runs;
}

const GX = 13, GY = 14;
/**
 * Raw detections → the replay file the 3D page reads (same shape as lab/tracker/analyze.py writes).
 * records: [{ t, view, near?: {px, court, box, src, shirt}, near_landmarks?, near_world?, far?: ... }]
 */
export function buildReplay(records, { dt, camera, names = ['Player 1', 'Player 2'] }) {
  const { nearIs0, colours, separated } = assignIdentity(records, dt);
  const runs = shots(records, dt, nearIs0);
  const frames = records.map((r, i) => {
    const fr = { t: r.t, view: !!r.view, p: [null, null] };
    for (const h of ['near', 'far']) {
      if (!r[h]) continue;
      const pid = (h === 'near') === nearIs0[i] ? 0 : 1;
      const xy = r[h].court;
      const entry = { half: h, xy, own: ownHalf(xy, h).map((v) => round(v, 2)), src: r[h].src };
      if (r[h + '_world'] && r[h + '_landmarks']) entry.j = liftJoints(camera, r[h + '_world'], r[h + '_landmarks'], xy);
      fr.p[pid] = entry;
    }
    return fr;
  });
  // 3-sample moving average of own-half positions within a shot
  for (const run of runs)
    for (const pid of [0, 1]) {
      const idx = run.filter((i) => frames[i].p[pid]);
      idx.forEach((i, k) => {
        const nb = idx.slice(Math.max(0, k - 1), k + 2).filter((j) => Math.abs(frames[j].t - frames[i].t) < 3 * dt).map((j) => frames[j].p[pid].own);
        frames[i].p[pid].smooth = [0, 1].map((c) => round(nb.reduce((s, q) => s + q[c], 0) / nb.length, 2));
      });
    }
  const summary = [0, 1].map((pid) => {
    const pts = frames.filter((f) => f.p[pid] && f.p[pid].src === 'pose').map((f) => f.p[pid].smooth);
    const zones = {};
    const grid = Array.from({ length: GY }, () => new Array(GX).fill(0));
    let n = 0;
    for (const [a, d] of pts) {
      if (!(a >= -0.3 && a <= 6.4 && d >= 0 && d <= 7.6)) continue;
      const z = zoneOf([a, d]);
      zones[z] = (zones[z] || 0) + 1;
      n++;
      const gx = Math.min(GX - 1, Math.max(0, Math.floor((a / COURT_W) * GX)));
      const gy = Math.min(GY - 1, Math.max(0, Math.floor((d / HALF) * (GY - 1))));
      grid[gy][gx]++;
    }
    let dist = 0;
    for (const run of runs) {
      let prev = null;
      for (const i of run) {
        const p = frames[i].p[pid];
        if (!p) {
          prev = null;
          continue;
        }
        if (prev) {
          const step = Math.hypot(p.smooth[0] - prev[0], p.smooth[1] - prev[1]);
          if (step < 8 * dt) dist += step; // faster than 8 m/s = tracking glitch
        }
        prev = p.smooth;
      }
    }
    const secs = frames.filter((f) => f.p[pid]).length * dt;
    return {
      name: names[pid],
      samples: pts.length,
      seconds: round(secs, 1),
      distance_m: Math.round(dist),
      m_per_min: secs ? round((dist / secs) * 60, 1) : 0,
      zones: Object.fromEntries(Object.entries(zones).map(([k, v]) => [k, round(v / (n || 1), 3)])),
      grid,
      avg_depth: pts.length ? round(pts.reduce((s, p) => s + p[1], 0) / pts.length, 2) : 0,
    };
  });
  return {
    dt,
    camera,
    players: names,
    colours: displayColours(colours, separated),
    summary,
    shots: runs.map((r) => [frames[r[0]].t, frames[r[r.length - 1]].t]),
    frames,
  };
}

/** Shirt colours, nudged so both show up on the dark 3D scene and differ from each other. */
export function displayColours(colours, separated) {
  const fallback = ['#338ced', '#e76624'];
  if (!colours || !separated) return fallback;
  const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const lift = (c) => (lum(c) < 0.35 ? c.map((v) => v + (255 - v) * 0.45) : c);
  const out = colours.map(lift);
  return cdist(out[0], out[1]) < 60 ? fallback : out.map(hex);
}

// Shuttle tracking (experimental): pure functions, no DOM, so they run in tests and workers.
//   1. detectSpecks: three-frame differencing. The shuttle is a small bright speck that is brighter
//      than the same pixels one frame before AND one frame after (it has moved on in both).
//   2. linkFlights: seed-and-grow. Three specks in a row at a steady velocity start a flight (noise
//      rarely lines up like that), which then grows both ways with a constant-acceleration prediction.
//      Only smooth curves that travel and are not mostly inside a player (racket swings) are kept.
//   3. analyseShuttle: rallies = stretches where the shuttle keeps being seen; shots = runs of flights
//      heading the same way along the line between the two players.
// Pixel thresholds were tuned on 854×480 video at 30 fps; positions are rescaled to that width first.
export const REF_W = 854;

/** RGBA → grey, then the 3×3 [1 2 1] blur (as OpenCV's 3×3 Gaussian). out and tmp: Float32Array(w*h). */
export function grayBlur(rgba, w, h, out, tmp) {
  for (let i = 0, o = 0; i < w * h; i++, o += 4) out[i] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const l = out[r + (x > 0 ? x - 1 : 1)], c = out[r + x], rr = out[r + (x < w - 1 ? x + 1 : w - 2)];
      tmp[r + x] = (l + 2 * c + rr) / 4;
    }
  }
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : 1) * w, dn = (y < h - 1 ? y + 1 : h - 2) * w, r = y * w;
    for (let x = 0; x < w; x++) out[r + x] = (tmp[up + x] + 2 * tmp[r + x] + tmp[dn + x]) / 4;
  }
  return out;
}

/**
 * Bright specks in `cur` that are not in `prev` or `next` (grey frames from grayBlur).
 * Returns [[x, y, area], …] in these frames' pixels, or null when the frame is too busy to trust
 * (a cut, a camera bump, a flash).
 */
export function detectSpecks(prev, cur, next, w, h, { diff = 14, maxCount = 40 } = {}) {
  const k = w / REF_W;
  const maxArea = 80 * k * k, maxSide = 25 * k;
  const m = new Uint8Array(w * h);
  let on = 0;
  for (let i = 0; i < w * h; i++) {
    const c = cur[i];
    if (c - prev[i] > diff && c - next[i] > diff) {
      m[i] = 1;
      on++;
    }
  }
  if (on > w * h * 0.01) return null;
  const out = [];
  const stack = [];
  for (let i = 0; i < w * h; i++) {
    if (m[i] !== 1) continue;
    let area = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    m[i] = 2;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop();
      const x = j % w, y = (j - x) / w;
      area++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const n = yy * w + xx;
          if (m[n] === 1) {
            m[n] = 2;
            stack.push(n);
          }
        }
    }
    if (area < 2 || area > maxArea || x1 - x0 + 1 > maxSide || y1 - y0 + 1 > maxSide) continue;
    out.push([sx / area, sy / area, area]);
    if (out.length > maxCount) return null;
  }
  return out;
}

const hyp = Math.hypot;

/**
 * Seed-and-grow flight linking.
 * C[k] = [[x, y, inside], …] for frame k (reference pixels; inside = 1 if within a player's box).
 * Frames that were not looked at simply have no candidates. Returns flights: [[k, x, y], …][].
 */
export function linkFlights(C) {
  const N = C.length;
  // candidates sorted by x (with their original index), so each search only looks at a narrow band
  const S = C.map((list) => list.map((c, i) => [c[0], c[1], c[2], i]).sort((p, q) => p[0] - q[0]));
  const from = (list, x) => {
    let lo = 0, hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid][0] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const seeds = [];
  for (let k = 1; k < N - 1; k++) {
    const A = S[k - 1], B = S[k], Cn = S[k + 1];
    if (!A.length || !B.length || !Cn.length) continue;
    const found = [];
    for (const a of A)
      for (let ib = from(B, a[0] - 60); ib < B.length && B[ib][0] < a[0] + 60; ib++) {
        const b = B[ib];
        const v1x = b[0] - a[0], v1y = b[1] - a[1], s1 = hyp(v1x, v1y);
        if (!(s1 > 2 && s1 < 60)) continue;
        // |v2 − v1| ≤ max(3, 0.25·s2) ≤ 15, so c lies within 15 px of b + v1
        const px = b[0] + v1x;
        for (let ic = from(Cn, px - 15); ic < Cn.length && Cn[ic][0] <= px + 15; ic++) {
          const c = Cn[ic];
          const v2x = c[0] - b[0], v2y = c[1] - b[1], s2 = hyp(v2x, v2y);
          if (!(s2 > 2 && s2 < 60)) continue;
          if (hyp(v2x - v1x, v2y - v1y) > Math.max(3, 0.25 * s2)) continue;
          if (a[2] && b[2] && c[2]) continue; // all inside a player: likely a racket or limb
          found.push([a[3], b[3], c[3], [[k - 1, a[0], a[1], a[2]], [k, b[0], b[1], b[2]], [k + 1, c[0], c[1], c[2]]]]);
        }
      }
    found.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]); // same order as a plain triple loop
    for (const f of found) seeds.push(f[3]);
  }

  const grow = (tr, dir) => {
    const pts = dir > 0 ? tr.slice() : tr.slice().reverse();
    let miss = 0;
    while (miss <= 3) {
      const [k2, x2, y2] = pts[pts.length - 3], [k1, x1, y1] = pts[pts.length - 2], [k0, x0, y0] = pts[pts.length - 1];
      const dt1 = (k1 - k2) * dir, dt0 = (k0 - k1) * dir;
      const vx = (x0 - x1) / dt0, vy = (y0 - y1) / dt0;
      let ax = vx - (x1 - x2) / dt1, ay = vy - (y1 - y2) / dt1;
      const am = hyp(ax, ay), capA = 2 + 0.35 * hyp(vx, vy);
      if (am > capA) {
        ax *= capA / am; // noisy acceleration: clamp
        ay *= capA / am;
      }
      const k = k0 + dir * (miss + 1);
      if (k < 0 || k >= N) break;
      const g = miss + 1;
      const px = x0 + vx * g + 0.5 * ax * g * g, py = y0 + vy * g + 0.5 * ay * g * g;
      const gate = (3 + 0.12 * hyp(vx, vy)) * g;
      let best = null, be = Infinity;
      for (const c of C[k]) {
        const e = hyp(c[0] - px, c[1] - py);
        if (e <= gate && e < be) {
          be = e;
          best = c;
        }
      }
      if (best) {
        pts.push([k, best[0], best[1], best[2]]);
        miss = 0;
      } else miss++;
    }
    return dir > 0 ? pts : pts.reverse();
  };

  const key = (p) => (p[0] * 2048 + Math.round(p[1])) * 2048 + Math.round(p[2]); // frame, x, y
  const claimed = new Set();
  const flights = [];
  for (const s of seeds) {
    if (s.filter((p) => claimed.has(key(p))).length >= 2) continue;
    const tr = grow(grow(s, 1), -1);
    if (tr.length < 6 || !smoothFlight(tr)) continue;
    flights.push(tr);
    for (const p of tr) claimed.add(key(p));
  }
  // drop flights that are mostly part of a longer one
  flights.sort((a, b) => b.length - a.length);
  const final = [], owner = new Map(); // point key → indices of kept flights that contain it
  for (const tr of flights) {
    const keys = new Set(tr.map(key));
    const overlap = new Map();
    for (const q of keys) for (const o of owner.get(q) || []) overlap.set(o, (overlap.get(o) || 0) + 1);
    if ([...overlap.values()].some((c) => c > 0.5 * keys.size)) continue;
    for (const q of keys) owner.set(q, [...(owner.get(q) || []), final.length]);
    final.push(tr);
  }
  return final.sort((a, b) => a[0][0] - b[0][0]).map((tr) => tr.map(([k, x, y]) => [k, x, y]));
}

/** A shuttle flight is a smooth curve in time: every point close to a cubic through its neighbours. */
function smoothFlight(tr) {
  const r = localResiduals(tr);
  const sorted = [...r].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n % 2 ? sorted[n >> 1] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  if (median > 1.8 || sorted[n - 1] > 6) return false;
  if (hyp(tr[n - 1][1] - tr[0][1], tr[n - 1][2] - tr[0][2]) <= 25) return false; // it must actually travel
  const inside = tr.reduce((s, p) => s + (p[3] ? 1 : 0), 0);
  return inside < 0.5 * n; // mostly inside a player's outline = a racket or arm swinging
}

/**
 * Distance of each point from a smooth curve through its neighbours. Short flights: one cubic
 * (quadratic under 8 points). Long ones (a high lift in HD video can be 40+ frames): cubics over
 * overlapping 12-point windows, because a long flight slowed by air drag is not one cubic. Each
 * point takes the window it sits most centrally in.
 */
const WIN = 12;
function localResiduals(tr) {
  const n = tr.length;
  const fit = (a, b) => {
    const part = tr.slice(a, b), ks = part.map((p) => p[0]), deg = part.length >= 8 ? 3 : 2;
    const res = [1, 2].map((j) => residuals(ks, part.map((p) => p[j]), deg));
    return res[0].map((v, i) => hyp(v, res[1][i]));
  };
  if (n <= WIN) return fit(0, n);
  const r = new Array(n).fill(Infinity), centrality = new Array(n).fill(-1);
  const starts = [];
  for (let a = 0; a + WIN < n; a += WIN / 2) starts.push(a);
  starts.push(n - WIN);
  for (const a of starts)
    fit(a, a + WIN).forEach((v, i) => {
      const c = Math.min(i, WIN - 1 - i);
      if (c > centrality[a + i]) {
        centrality[a + i] = c;
        r[a + i] = v;
      }
    });
  return r;
}

/** Least-squares polynomial fit residuals (x centred and scaled for a well-conditioned solve). */
export function residuals(xs, ys, deg) {
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sc = Math.max(1, ...xs.map((x) => Math.abs(x - mx)));
  const u = xs.map((x) => (x - mx) / sc);
  const m = deg + 1;
  const A = Array.from({ length: m }, () => new Array(m + 1).fill(0));
  u.forEach((x, i) => {
    const pw = [1];
    for (let d = 1; d < m; d++) pw.push(pw[d - 1] * x);
    for (let r = 0; r < m; r++) {
      for (let c = 0; c < m; c++) A[r][c] += pw[r] * pw[c];
      A[r][m] += pw[r] * ys[i];
    }
  });
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) continue;
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= m; k++) A[r][k] -= f * A[c][k];
    }
  }
  const coef = A.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[m] / row[i]));
  return u.map((x, i) => {
    let v = 0;
    for (let d = m - 1; d >= 0; d--) v = v * x + coef[d];
    return ys[i] - v;
  });
}

const median = (a) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
};

/** Index of the record nearest to time t (records sorted by t). */
function nearestIndex(list, t) {
  let lo = 0, hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(list[lo - 1].t - t) <= Math.abs(list[lo].t - t)) lo--;
  return lo;
}

/**
 * Detections → flights, rallies and shots.
 *   det: { times: number[], cands: [[x, y, area], …][] } — every frame that was looked at, video pixels
 *   records: the player tracker's samples ({ t, view, near?: { box }, far?: { box }, others?: box[] })
 *   frames: buildReplay's frames (index-aligned with records), to turn near/far into player 0/1
 *   width: the video's width in pixels
 *   segments: optional [t0, t1][] stretches with no cut or end change (buildReplay's `shots`)
 * Returns { dt, looked, flights: [[t, x, y], …][], rallies: [{ t0, t1, shots: [{ t, pid }] }] } or null.
 */
export function analyseShuttle(det, { records, frames, width, segments = null }) {
  const n = det.times.length;
  if (n < 30 || !records.length) return null;
  const s = REF_W / width;
  // frame step: the most common gap between frames that were looked at (low percentile: robust to drops)
  const gaps = [];
  for (let i = 1; i < n; i++) if (det.times[i] > det.times[i - 1]) gaps.push(det.times[i] - det.times[i - 1]);
  gaps.sort((a, b) => a - b);
  const dt = gaps[Math.floor(gaps.length * 0.2)] || 1 / 30;
  const tStart = det.times[0];
  const N = Math.round((det.times[n - 1] - tStart) / dt) + 1;
  const C = Array.from({ length: N }, () => []);
  const looked = new Uint8Array(N);
  const tOf = (k) => tStart + k * dt;

  // hot cells: specks that keep firing in one spot are a flickering logo, scoreboard or light, not a shuttle
  const CELL = 16;
  const cols = Math.ceil(REF_W / CELL) + 1;
  const hits = new Map();
  const entries = [];
  for (let i = 0; i < n; i++) {
    const k = Math.round((det.times[i] - tStart) / dt);
    if (k < 0 || k >= N || looked[k]) continue;
    const r = records[nearestIndex(records, det.times[i])];
    if (!r.view) continue; // title card, replay or cut
    looked[k] = 1;
    // the players, and anyone else moving about (a coach, a passer-by): arms and legs are not the shuttle
    const boxes = ['near', 'far'].filter((h) => r[h]).map((h) => r[h].box).concat(r.others || []);
    const e = 4 / s; // 4 px at the reference width
    const seen = new Set();
    for (const [x, y] of det.cands[i]) {
      const inside = boxes.some(([bx, by, bw, bh]) => x >= bx - e && x <= bx + bw + e && y >= by - e && y <= by + bh + e) ? 1 : 0;
      const p = [x * s, y * s, inside];
      const cell = Math.floor(p[1] / CELL) * cols + Math.floor(p[0] / CELL);
      // players move about in the same spots for long spells, so only specks outside them count here
      if (!inside && !seen.has(cell)) {
        hits.set(cell, (hits.get(cell) || 0) + 1);
        seen.add(cell);
      }
      entries.push([k, p, cell]);
    }
  }
  const nLooked = looked.reduce((a, b) => a + b, 0);
  if (nLooked < 30) return null;
  for (const [k, p, cell] of entries) if ((hits.get(cell) || 0) <= Math.max(8, 0.04 * nLooked)) C[k].push(p);

  const flights = linkFlights(C);

  // ---- rallies: the shuttle is seen in more than a third of the frames looked at within ±1 s
  const has = new Uint8Array(N);
  for (const f of flights) for (const [k] of f) has[k] = 1;
  const w = Math.max(3, Math.round(2 / dt));
  const ps = [0], pl = [0];
  for (let k = 0; k < N; k++) {
    ps.push(ps[k] + has[k]);
    pl.push(pl[k] + looked[k]);
  }
  const segs = [];
  let open = -1;
  for (let k = 0; k <= N; k++) {
    let active = false;
    if (k < N) {
      const a = Math.max(0, k - (w >> 1)), b = Math.min(N, k + w - (w >> 1));
      const lk = pl[b] - pl[a];
      active = lk > 0.3 * (b - a) && (ps[b] - ps[a]) / lk > 0.35;
    }
    if (active && open < 0) open = k;
    if (!active && open >= 0) {
      segs.push([open, k]);
      open = -1;
    }
  }
  const merged = [];
  for (const sg of segs) {
    if (merged.length && sg[0] - merged[merged.length - 1][1] < 1.5 / dt) merged[merged.length - 1][1] = sg[1];
    else merged.push(sg);
  }
  // a rally can't span a cut or an end change (segments: the player tracker's continuous stretches)
  const segOf = (t) => (segments ? segments.findIndex(([a, b]) => t >= a - 0.051 && t <= b + 0.051) : 0);
  const pieces = [];
  for (const [a, b] of merged) {
    let start = a, id = segOf(tOf(a));
    for (let k = a + 1; k <= b; k++) {
      const nid = k < b ? segOf(tOf(k)) : -2;
      if (nid === id) continue;
      if (id >= 0) pieces.push([start, k]);
      start = k;
      id = nid;
    }
  }
  const rallySegs = pieces.filter(([a, b]) => (b - a) * dt > 2.5);

  // ---- shots, along the line from the near player to the far player in the picture
  const both = records.filter((r) => r.view && r.near && r.far);
  const centre = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];
  const axisOf = (list) => {
    if (!list.length) return null;
    const ax = median(list.map((r) => centre(r.far.box)[0] - centre(r.near.box)[0]));
    const ay = median(list.map((r) => centre(r.far.box)[1] - centre(r.near.box)[1]));
    const l = hyp(ax, ay);
    return l > 1 ? [ax / l, ay / l] : null;
  };
  const allAxis = axisOf(both) || [1, 0];
  const pidOf = (t, half) => {
    const i = nearestIndex(frames, t);
    for (let d = 0; d < 15; d++)
      for (const j of [i - d, i + d]) {
        const f = frames[j];
        if (!f) continue;
        const pid = f.p.findIndex((p) => p?.half === half);
        if (pid >= 0) return pid;
      }
    return null;
  };
  const rallies = rallySegs.map(([a, b]) => {
    const t0 = tOf(a), t1 = tOf(b - 1);
    const axis = axisOf(both.filter((r) => r.t >= t0 && r.t <= t1)) || allAxis;
    const runs = [];
    for (const f of flights) {
      const fa = tOf(f[0][0]), fb = tOf(f[f.length - 1][0]);
      if (fa < t0 || fa > t1) continue;
      const d = (f[f.length - 1][1] - f[0][1]) * axis[0] + (f[f.length - 1][2] - f[0][2]) * axis[1];
      if (Math.abs(d) < 25) continue;
      const dir = Math.sign(d);
      const last = runs[runs.length - 1];
      if (last && last.dir === dir && fa - last.t1 < 1.0) {
        last.t1 = fb;
        last.d += d;
        continue;
      }
      runs.push({ t0: fa, t1: fb, dir, d });
    }
    // weak runs (little travel, very brief) are noise between two real shots the same way
    const strong = runs.filter((r) => Math.abs(r.d) >= 60 && r.t1 - r.t0 >= 0.2);
    const shots = [];
    const mergeSameWay = () => {
      for (let j = 1; j < shots.length; j++)
        if (shots[j].dir === shots[j - 1].dir) {
          shots[j - 1].d += shots[j].d;
          shots.splice(j--, 1);
        }
    };
    for (const r of strong) shots.push({ ...r });
    mergeSameWay();
    // two shots under 0.3 s apart can't both be real: the one that travelled less is noise
    for (let i = 1; i < shots.length; i++) {
      if (shots[i].t0 - shots[i - 1].t0 >= 0.3) continue;
      shots.splice(Math.abs(shots[i].d) < Math.abs(shots[i - 1].d) ? i : i - 1, 1);
      mergeSameWay();
      i = 0;
    }
    return {
      t0: round(t0, 2),
      t1: round(t1, 2),
      shots: shots.map((r) => ({ t: round(r.t0, 2), pid: pidOf(r.t0, r.dir > 0 ? 'near' : 'far') })),
    };
  });

  return {
    dt: round(dt, 5),
    looked: round(nLooked / Math.max(1, N), 3),
    flights: flights.map((f) => f.map(([k, x, y]) => [round(tOf(k), 3), round(x / s, 1), round(y / s, 1)])),
    rallies,
  };
}
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// In-browser video tracker: the same pipeline as lab/tracker/*.py, running locally.
//   1. background = per-pixel median of frames spread over the video (fixed camera)
//   2. each sample: a person detector (EfficientDet-Lite0) finds the people standing on the court;
//      moving blobs fill in when it misses someone. Then the best candidate on each half.
//   3. MediaPipe Pose on a crop around each candidate → feet (for the floor position) and 3D joints
//   4. track-core.buildReplay → identity, own-half positions, heatmaps, 3D skeletons
//   5. meanwhile every frame goes to the shuttle detector (shuttle-core.js) → flights, rallies, shots
import { FilesetResolver, ObjectDetector, PoseLandmarker } from './vendor/mediapipe/vision_bundle.mjs';
import { applyH, buildReplay } from './track-core.js';
import { grayBlur, detectSpecks, analyseShuttle } from './shuttle-core.js';

const BASE = new URL('./vendor/mediapipe/', import.meta.url).href;
const FEET = [27, 28, 29, 30, 31, 32];
const TORSO = [11, 12, 23, 24];
const SMALL_W = 640; // working width for background subtraction (smaller videos use their own width)
const FULL_MAX = 1280; // pose crops come from a frame at most this wide
const SHUTTLE_W = 960; // working width for the shuttle (it is only a few pixels across)

let modelsPromise = null;
/**
 * Two pose models (one per half, so each keeps its own tracking state), GPU if possible, else CPU,
 * plus the person detector. The detector is a help, not a must: without it the tracker uses moving blobs only.
 */
export function loadModels() {
  modelsPromise ||= (async () => {
    const fileset = await FilesetResolver.forVisionTasks(BASE + 'wasm');
    const res = await fetch(BASE + 'pose_landmarker_full.task');
    if (!res.ok) throw new Error('Could not load the pose model');
    const buf = new Uint8Array(await res.arrayBuffer());
    let people = null;
    try {
      const r = await fetch(BASE + 'efficientdet_lite0.tflite');
      if (!r.ok) throw new Error(r.status);
      const model = new Uint8Array(await r.arrayBuffer());
      // CPU: this quantised model is quick there (~25 ms a frame) and it leaves the GPU to the pose models
      people = await ObjectDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
        runningMode: 'VIDEO',
        categoryAllowlist: ['person'],
        scoreThreshold: 0.3,
        maxResults: 10,
      });
    } catch (e) {
      console.warn('Person detector unavailable, using motion only', e);
    }
    const make = (delegate) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: buf.slice(), delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.4,
        minPosePresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      });
    for (const delegate of ['GPU', 'CPU']) {
      try {
        return { near: await make(delegate), far: await make(delegate), people, delegate };
      } catch (e) {
        if (delegate === 'CPU') throw e;
      }
    }
  })();
  modelsPromise.catch(() => (modelsPromise = null));
  return modelsPromise;
}

export function seekTo(video, t) {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.currentTime = Math.abs(video.currentTime - t) < 1e-4 ? t + 1e-3 : t;
  });
}

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/**
 * Track both players through [start, end] at `rate` samples per second.
 * cal = calibrate() result (H, Hinv, camera) in the video's own pixel coordinates.
 * shuttle: also look for the shuttle in every frame (plays at 1× instead of 4×, so never faster than real time).
 * Calls onProgress({ done, total, t, eta }) and onSample(record, frameCanvas, scale).
 * Resolves to { replay, thumbs }.
 */
export async function trackVideo(video, cal, { start = 0, end = video.duration, rate = 10, shuttle = true, names, signal, onProgress, onSample } = {}) {
  const models = await loadModels();
  const vw = video.videoWidth, vh = video.videoHeight;
  const sw = Math.min(SMALL_W, vw), sh = Math.round((sw * vh) / vw);
  const fScale = Math.min(1, FULL_MAX / vw);
  const full = canvas(Math.round(vw * fScale), Math.round(vh * fScale));
  const fctx = full.getContext('2d', { willReadFrequently: true });
  const small = canvas(sw, sh);
  const sctx = small.getContext('2d', { willReadFrequently: true });
  const crop = canvas(64, 64);
  const cctx = crop.getContext('2d');
  const step = 1 / rate;
  const toCourt = (u, v) => applyH(cal.Hinv, [u, v]);
  const cam = cal.camera;
  const belowHorizon = (u, v) => {
    // the pixel's viewing ray points down, so it meets the floor in front of the camera
    const d = [(u - cam.cx) / cam.f, (v - cam.cy) / cam.f, 1];
    return cam.R[0][2] * d[0] + cam.R[1][2] * d[1] + cam.R[2][2] * d[2] < 0;
  };

  // ---- 1. background (median of up to 31 frames) and the floor mask
  const N = 31;
  const shots = [];
  for (let k = 0; k < N; k++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    await seekTo(video, start + ((end - start) * (k + 0.5)) / N);
    sctx.drawImage(video, 0, 0, sw, sh);
    shots.push(sctx.getImageData(0, 0, sw, sh).data);
    onProgress?.({ phase: 'background', done: k + 1, total: N });
  }
  const bg = new Uint8ClampedArray(sw * sh * 4);
  const vals = new Uint8Array(N);
  for (let i = 0; i < sw * sh * 4; i++) {
    if ((i & 3) === 3) {
      bg[i] = 255;
      continue;
    }
    for (let k = 0; k < N; k++) vals[k] = shots[k][i];
    vals.sort();
    bg[i] = vals[N >> 1];
  }
  shots.length = 0;
  const floor = new Uint8Array(sw * sh);
  let floorCount = 0;
  for (let y = 0; y < sh; y += 2)
    for (let x = 0; x < sw; x += 2) {
      const u = ((x + 0.5) / sw) * vw, v = ((y + 0.5) / sh) * vh;
      if (!belowHorizon(u, v)) continue;
      const [X, Y] = toCourt(u, v);
      if (X > -2 && X < 8.1 && Y > -8.7 && Y < 8.7) {
        floor[y * sw + x] = 1;
        floorCount++;
      }
    }

  // ---- shuttle: three-frame differencing on every frame the browser hands us while playing
  const dw = Math.min(SHUTTLE_W, vw), dh = Math.round((dw * vh) / vw);
  const dcan = canvas(dw, dh);
  const dctx = dcan.getContext('2d', { willReadFrequently: true });
  const greyTmp = new Float32Array(dw * dh);
  const win = []; // the last three frames: { t, g }
  const det = { times: [], cands: [] };
  function shuttleFrame(t) {
    if (win.length && t <= win[win.length - 1].t + 1e-4) return; // same frame again (after a pause)
    dctx.drawImage(video, 0, 0, dw, dh);
    const g = win.length === 3 ? win.shift().g : new Float32Array(dw * dh);
    grayBlur(dctx.getImageData(0, 0, dw, dh).data, dw, dh, g, greyTmp);
    win.push({ t, g });
    if (win.length < 3) return;
    const d0 = win[1].t - win[0].t, d1 = win[2].t - win[1].t;
    if (d0 > 0.1 || d1 > 0.1 || d0 > 1.6 * d1 || d1 > 1.6 * d0) return; // frames dropped: not comparable
    const found = detectSpecks(win[0].g, win[1].g, win[2].g, dw, dh);
    if (!found) return;
    det.times.push(win[1].t);
    det.cands.push(found.map(([x, y, a]) => [round((x * vw) / dw, 1), round((y * vh) / dh, 1), a]));
  }

  // ---- 2. per-sample detection
  const fg = new Uint8Array(sw * sh), tmp = new Uint8Array(sw * sh), labels = new Int32Array(sw * sh);
  const minArea = 0.00061 * sw * sh, minH = 0.0625 * sh;
  const closeX = Math.max(1, Math.round((2 * sw) / 854)), closeY = Math.max(2, Math.round((4 * sw) / 854));
  const lastTs = { near: -1, far: -1 };
  const records = [];
  const thumbs = {};

  function morph(src, dst, rx, ry, isMax) {
    // separable box max (dilate) / min (erode)
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        let v = isMax ? 0 : 1;
        for (let dx = -rx; dx <= rx; dx++) {
          const xx = x + dx;
          const s = xx < 0 || xx >= sw ? 0 : src[y * sw + xx];
          if (isMax ? s > v : s < v) v = s;
        }
        tmp[y * sw + x] = v;
      }
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        let v = isMax ? 0 : 1;
        for (let dy = -ry; dy <= ry; dy++) {
          const yy = y + dy;
          const s = yy < 0 || yy >= sh ? 0 : tmp[yy * sw + x];
          if (isMax ? s > v : s < v) v = s;
        }
        dst[y * sw + x] = v;
      }
  }

  /**
   * People the detector sees standing on the court itself (with a little margin for lunges), so the
   * umpire, line judges and the crowd never count. A person need not move: a feeder standing still
   * is absorbed into the median background and has no blob.
   */
  let peopleTs = -1;
  function people(t) {
    if (!models.people) return [];
    peopleTs = Math.max(peopleTs + 1, Math.round(t * 1000));
    let res;
    try {
      res = models.people.detectForVideo(full, peopleTs);
    } catch (e) {
      console.warn('Person detector failed, using motion only', e);
      models.people = null;
      return [];
    }
    const out = [];
    for (const d of res.detections || []) {
      const bb = d.boundingBox;
      const box = [bb.originX / fScale, bb.originY / fScale, bb.width / fScale, bb.height / fScale];
      if (box[3] < 0.04 * vh) continue;
      const foot = [box[0] + box[2] / 2, box[1] + box[3]];
      if (!belowHorizon(foot[0], foot[1])) continue;
      const [X, Y] = toCourt(foot[0], foot[1]);
      if (X < -0.7 || X > 6.8 || Math.abs(Y) > 7.5) continue;
      // in the same units as a blob's area (pixels of the small frame; a blob fills about half its box)
      const area = (0.5 * box[2] * box[3] * sw * sw) / (vw * vw);
      out.push({ area, court: [X, Y], box, foot, person: true });
    }
    return out;
  }
  // does a moving blob belong to this person? (its middle is inside the person's box)
  const within = (b, p) => {
    const cx = b.box[0] + b.box[2] / 2, cy = b.box[1] + b.box[3] / 2;
    return cx >= p.box[0] && cx <= p.box[0] + p.box[2] && cy >= p.box[1] && cy <= p.box[1] + p.box[3];
  };

  function blobs() {
    labels.fill(0);
    const out = [];
    const stack = [];
    let next = 0;
    for (let i = 0; i < sw * sh; i++) {
      if (!fg[i] || labels[i]) continue;
      next++;
      let area = 0, x0 = sw, y0 = sh, x1 = 0, y1 = 0;
      const pix = [];
      stack.push(i);
      labels[i] = next;
      while (stack.length) {
        const j = stack.pop();
        const x = j % sw, y = (j / sw) | 0;
        area++;
        pix.push(j);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        for (const n of [j - 1, j + 1, j - sw, j + sw]) {
          if (n < 0 || n >= sw * sh || labels[n] || !fg[n]) continue;
          if ((n === j - 1 && x === 0) || (n === j + 1 && x === sw - 1)) continue;
          labels[n] = next;
          stack.push(n);
        }
      }
      if (area < minArea || y1 - y0 + 1 < minH) continue;
      const bottomXs = pix.filter((j) => ((j / sw) | 0) > y1 - 3).map((j) => j % sw).sort((a, b) => a - b);
      const footU = ((bottomXs[bottomXs.length >> 1] + 0.5) / sw) * vw, footV = ((y1 + 1) / sh) * vh;
      const box = [(x0 / sw) * vw, (y0 / sh) * vh, ((x1 - x0 + 1) / sw) * vw, ((y1 - y0 + 1) / sh) * vh];
      let court = null;
      if (belowHorizon(footU, footV)) {
        const [X, Y] = toCourt(footU, footV);
        if (X >= -1.5 && X <= 7.6 && Y >= -8.2 && Y <= 8.2) court = [X, Y]; // feet on or near the court
      }
      out.push({ area, court, box, foot: [footU, footV] });
    }
    return out.sort((a, b) => b.area - a.area);
  }

  /**
   * One blob per half. A player at the net can have their feet just over the line, so each half
   * accepts blobs up to 1 m past the net. Among the possible pairings, prefer big blobs that are
   * close to where each player was a moment ago.
   */
  const last = { near: null, far: null };
  function assign(cands, t) {
    const maxA = cands[0]?.area || 1;
    const score = (b, half) => {
      if (!b) return 0;
      const ok = half === 'near' ? b.court[1] > -1 : b.court[1] < 1;
      if (!ok) return -Infinity;
      let s = 1 + b.area / maxA; // any plausible blob beats none, unless it jumped implausibly far
      const prev = last[half];
      if (b.person && !b.moving) {
        // Someone standing still: a feeder waiting, or an official in a chair by the net. Only take them
        // where this player just was, or when there is no recent position to go by.
        if (prev && t - prev.t < 1 && Math.hypot(b.court[0] - prev.xy[0], b.court[1] - prev.xy[1]) > 1) return -Infinity;
        s -= 0.3;
      }
      // history only ranks candidates (capped penalty): it never throws a player away
      if (prev && t - prev.t < 1) s -= 0.6 * Math.min(1.5, Math.hypot(b.court[0] - prev.xy[0], b.court[1] - prev.xy[1]));
      else if ((half === 'near') !== (b.court[1] >= 0)) s -= 1; // no history: trust the net line
      return s;
    };
    let best = { s: 0, near: null, far: null };
    for (const n of [null, ...cands])
      for (const f of [null, ...cands]) {
        if (n && n === f) continue;
        const s = score(n, 'near') + score(f, 'far');
        if (s > best.s) best = { s, near: n, far: f };
      }
    return best;
  }

  function meanColour(x0, y0, x1, y1) {
    const sx = Math.max(0, Math.floor(Math.min(x0, x1) * fScale)), sy = Math.max(0, Math.floor(Math.min(y0, y1) * fScale));
    const ex = Math.min(full.width, Math.ceil(Math.max(x0, x1) * fScale) + 1), ey = Math.min(full.height, Math.ceil(Math.max(y0, y1) * fScale) + 1);
    if (ex <= sx || ey <= sy) return null;
    const d = fctx.getImageData(sx, sy, ex - sx, ey - sy).data;
    const c = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) {
      c[0] += d[i];
      c[1] += d[i + 1];
      c[2] += d[i + 2];
    }
    const n = d.length / 4;
    return c.map((v) => Math.round(v / n));
  }

  function pose(half, blob, t, rec) {
    const [bx, by, bw, bh] = blob.box;
    const padX = bw * 0.6 + 0.012 * vw, padY = bh * 0.25 + 0.02 * vh;
    const x0 = Math.max(0, bx - padX), y0 = Math.max(0, by - padY);
    const x1 = Math.min(vw, bx + bw + padX), y1 = Math.min(vh, by + bh + padY);
    const cw = (x1 - x0) * fScale, ch = (y1 - y0) * fScale;
    const k = Math.max(1, 256 / ch);
    crop.width = Math.max(8, Math.round(cw * k));
    crop.height = Math.max(8, Math.round(ch * k));
    cctx.drawImage(full, x0 * fScale, y0 * fScale, cw, ch, 0, 0, crop.width, crop.height);
    const ts = Math.max(lastTs[half] + 1, Math.round(t * 1000));
    lastTs[half] = ts;
    const res = models[half].detectForVideo(crop, ts);
    let feet = blob.foot, src = 'blob', shirt = null;
    let lm = res.landmarks?.[0];
    if (lm) {
      // Sanity check: the pose's feet must be on the floor near the blob's feet. Otherwise the model
      // has latched onto someone else in the crop (often the other player near the net): ignore it.
      const pts = lm.map((p) => [x0 + p.x * (x1 - x0), y0 + p.y * (y1 - y0)]);
      const ys = FEET.map((j) => pts[j][1]), xs = FEET.map((j) => pts[j][0]);
      const fu = xs.reduce((a, b) => a + b, 0) / xs.length, fv = Math.max(...ys);
      const a = toCourt(fu, fv), b = toCourt(blob.foot[0], blob.foot[1]);
      if (!belowHorizon(fu, fv) || Math.hypot(a[0] - b[0], a[1] - b[1]) > 1.5) lm = null;
    }
    if (lm) {
      const pts = lm.map((p) => [x0 + p.x * (x1 - x0), y0 + p.y * (y1 - y0), p.visibility ?? 1]);
      const vis = FEET.filter((j) => pts[j][2] > 0.5);
      if (vis.length >= 2) {
        feet = [vis.reduce((s, j) => s + pts[j][0], 0) / vis.length, Math.max(...vis.map((j) => pts[j][1]))];
        src = 'pose';
      }
      const tx = TORSO.map((j) => pts[j][0]), ty = TORSO.map((j) => pts[j][1]);
      shirt = meanColour(Math.min(...tx), Math.min(...ty), Math.max(...tx), Math.max(...ty));
      rec[half + '_landmarks'] = pts.map(([x, y, v]) => [round(x, 1), round(y, 1), round(v, 2)]);
      const w = res.worldLandmarks?.[0];
      if (w) rec[half + '_world'] = w.map((p) => [round(p.x, 3), round(p.y, 3), round(p.z, 3)]);
    }
    const court = toCourt(feet[0], feet[1]);
    rec[half] = { px: [round(feet[0], 1), round(feet[1], 1)], court: [round(court[0], 2), round(court[1], 2)], box: (blob.motion || blob).box.map(Math.round), src, shirt };
    return src === 'pose' ? [x0, y0, x1, y1] : null;
  }

  function thumb([x0, y0, x1, y1]) {
    const c = canvas(Math.max(1, Math.round(((x1 - x0) / (y1 - y0)) * 96)), 96);
    c.getContext('2d').drawImage(full, x0 * fScale, y0 * fScale, (x1 - x0) * fScale, (y1 - y0) * fScale, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  }

  async function handle(t) {
    fctx.drawImage(video, 0, 0, full.width, full.height);
    sctx.drawImage(full, 0, 0, sw, sh);
    const px = sctx.getImageData(0, 0, sw, sh).data;
    // court view? (an edited video can cut to title cards or replays)
    let view = true;
    if (floorCount > 50) {
      const diffs = [];
      for (let i = 0; i < sw * sh; i++) {
        if (!floor[i]) continue;
        const o = i * 4;
        diffs.push(Math.max(Math.abs(px[o] - bg[o]), Math.abs(px[o + 1] - bg[o + 1]), Math.abs(px[o + 2] - bg[o + 2])));
      }
      diffs.sort((a, b) => a - b);
      view = diffs[diffs.length >> 1] < 18;
    }
    const rec = { t: round(t, 2), view };
    if (view) {
      for (let i = 0; i < sw * sh; i++) {
        const o = i * 4;
        fg[i] = Math.max(Math.abs(px[o] - bg[o]), Math.abs(px[o + 1] - bg[o + 1]), Math.abs(px[o + 2] - bg[o + 2])) > 40 ? 1 : 0;
      }
      morph(fg, fg, 1, 1, false); // open: remove speckle
      morph(fg, fg, 1, 1, true);
      morph(fg, fg, closeX, closeY, true); // close: join a body split by shirt/shorts edges
      morph(fg, fg, closeX, closeY, false);
      const all = blobs();
      const ppl = people(t);
      for (const p of ppl) {
        // the box grows to take in this person's motion (a racket arm reaching out of the box), so the
        // pose crop holds all of them
        const mine = all.filter((b) => within(b, p));
        p.moving = mine.length > 0;
        p.motion = mine[0]; // their biggest moving blob: what the shuttle finder masks out (tuned on blobs)
        // A fast move blurs the legs and the detector's box can stop short of the feet, while a blob can
        // stop at the ankles: the lower of the two is nearer the floor. Pose (below) refines it.
        if (p.motion && p.motion.foot[1] > p.foot[1]) p.foot = p.motion.foot;
        for (const m of mine) {
          const x0 = Math.min(p.box[0], m.box[0]), y0 = Math.min(p.box[1], m.box[1]);
          const x1 = Math.max(p.box[0] + p.box[2], m.box[0] + m.box[2]), y1 = Math.max(p.box[1] + p.box[3], m.box[1] + m.box[3]);
          p.box = [x0, y0, x1 - x0, y1 - y0];
        }
      }
      const loose = all.filter((b) => !ppl.some((p) => within(b, p))); // motion the detector missed
      const cands = [...ppl, ...loose.filter((b) => b.court)].sort((a, b) => b.area - a.area).slice(0, 6);
      const found = assign(cands, t);
      // anyone else moving about (off court, or a third person): the shuttle finder ignores specks there.
      // Still people are left out on purpose: a seated crowd would hide the shuttle flying past it.
      const others = [...ppl.filter((p) => p.moving), ...loose].filter((b) => b !== found.near && b !== found.far && !(found.near && within(b, found.near)) && !(found.far && within(b, found.far))).slice(0, 4);
      if (others.length) rec.others = others.map((b) => b.box.map(Math.round));
      const crops = {};
      for (const half of ['near', 'far'])
        if (found[half]) {
          crops[half] = pose(half, found[half], t, rec);
          last[half] = { t, xy: rec[half].court };
        }
      if (!thumbs.near && crops.near && crops.far && records.length > 5) {
        thumbs.near = thumb(crops.near);
        thumbs.far = thumb(crops.far);
        thumbs.index = records.length;
      }
    }
    records.push(rec);
    onSample?.(rec, full, fScale);
  }

  // ---- 3. walk through the video: play fast, pause on each sample frame (no seeking)
  const total = Math.max(1, Math.round((end - start) * rate));
  const t0 = performance.now();
  const progress = (t) => {
    const done = records.length;
    const el = (performance.now() - t0) / 1000;
    onProgress?.({ phase: 'tracking', done, total, t, eta: done > 3 ? (el / done) * (total - done) : null });
  };
  await seekTo(video, start);
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) {
    for (let t = start; t <= end; t += step) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      await seekTo(video, t);
      await handle(t);
      progress(t);
    }
  } else {
    const wasMuted = video.muted, wasRate = video.playbackRate;
    video.muted = true;
    video.playbackRate = shuttle ? 1 : 4; // the shuttle needs every frame; faster play skips some
    let next = start;
    try {
      await new Promise((resolve, reject) => {
        const finish = () => {
          video.removeEventListener('ended', finish);
          resolve();
        };
        video.addEventListener('ended', finish);
        const onFrame = async (_now, meta) => {
          try {
            if (signal?.aborted) {
              video.pause();
              return reject(new DOMException('Cancelled', 'AbortError'));
            }
            const t = meta.mediaTime;
            if (shuttle && t >= start - 0.002 && t <= end + 0.002) shuttleFrame(t);
            if (t >= next - 0.002 && t <= end + 0.002) {
              video.pause();
              await handle(t);
              progress(t);
              while (next <= t + 0.002) next += step;
            }
            if (t >= end - 0.002) {
              video.pause();
              return finish();
            }
            video.requestVideoFrameCallback(onFrame);
            if (video.paused) await video.play();
          } catch (e) {
            reject(e);
          }
        };
        video.requestVideoFrameCallback(onFrame);
        video.play().catch(reject);
      });
    } finally {
      video.pause();
      video.muted = wasMuted;
      video.playbackRate = wasRate;
    }
  }

  // ---- 4. analysis
  onProgress?.({ phase: 'analysis', done: total, total });
  const replay = buildReplay(records, { dt: step, camera: cal.camera, names });
  replay.source = 'browser';
  replay.calibration = { points: cal.points, error: cal.error };
  if (shuttle) {
    try {
      replay.shuttle = analyseShuttle(det, { records, frames: replay.frames, width: vw, segments: replay.shots });
    } catch (e) {
      console.warn('Shuttle analysis failed', e); // an experiment: never lose the player tracking over it
      replay.shuttle = null;
    }
  }
  if (thumbs.near) {
    const f = replay.frames[thumbs.index];
    const nearIs0 = f?.p[0]?.half === 'near';
    replay.thumbs = nearIs0 ? [thumbs.near, thumbs.far] : [thumbs.far, thumbs.near];
  }
  return replay;
}
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

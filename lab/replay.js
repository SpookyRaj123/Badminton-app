// 3D rally replay (lab prototype).
// Reads a tracking file from the offline video tracker: per-sample floor positions for both players,
// 3D joints already turned into court axes, and the camera solved from the court lines.
// Court axes in the file: X across (0..6.10 m), Y from the net (near half +, far half −), Z up.
import * as THREE from './vendor/three.js';
import { heatColor, initTooltips, tipRow, tableView } from '../js/charts.js';
import { esc } from '../js/ui.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pct = (v) => Math.round(v * 100) + '%';

// Court (X, Y, Z) → three.js (x right, y up, z toward the viewer). Right-handed both ways.
const toV = (X, Y, Z = 0) => new THREE.Vector3(X - 3.05, Z, -Y);
const PLAYER_COLORS = ['#f2c12e', '#e9eef4'];     // files from the Python tracker: the test clip's shirts
const BONES = [
  [11, 12], [11, 23], [12, 24], [23, 24],          // torso
  [11, 13], [13, 15], [15, 19], [12, 14], [14, 16], [16, 20], // arms to the index finger
  [23, 25], [25, 27], [24, 26], [26, 28],          // legs
  [27, 29], [29, 31], [31, 27], [28, 30], [30, 32], [32, 28], // feet
];
const ZONE_ROWS = [['front', 0, 1.98], ['mid', 1.98, 4.6], ['back', 4.6, 6.7]];

let data, frames, dt, duration, colors, t0;
const DEFAULT_COLORS = PLAYER_COLORS;
const state = { t: 0, playing: false, speed: 1, last: 0, video: null, view: 'camera' };
initTooltips();

/** Show a replay (the tracker's output) in #app. Safe to call again with new data. */
export function showReplay(d) {
  data = d;
  dt = d.dt;
  colors = d.colours || DEFAULT_COLORS;
  frames = smooth(d.frames);
  duration = frames[frames.length - 1].t;
  t0 = frames[0].t; // a replay can cover just part of a video
  $('#app').hidden = false;
  $('#seek').min = t0;
  $('#seek').max = duration;
  setPlaying(false);
  drawStrip();
  renderSide();
  initScene();
  setView('camera');
  seek(firstViewTime());
}
/** Play a video file in sync with the replay (picture-in-picture over the 3D view). */
export function attachVideo(file) {
  const v = $('#video');
  if (v.src) URL.revokeObjectURL(v.src);
  v.src = URL.createObjectURL(file);
  v.hidden = false;
  state.video = v;
  v.currentTime = state.t;
}
const firstViewTime = () => (frames.find((f) => f.view && f.p[0] && f.p[1]) || frames[0]).t;

/** Weighted 1-2-1 average of each player's floor spot and joints with the neighbouring samples
 *  (same half, no gap) — removes most of the frame-to-frame pose jitter. */
function smooth(src) {
  const near = (a, b, pid) => a && b && a.p[pid] && b.p[pid] && a.p[pid].half === b.p[pid].half && Math.abs(a.t - b.t) < dt * 1.6 &&
    Math.hypot(a.p[pid].xy[0] - b.p[pid].xy[0], a.p[pid].xy[1] - b.p[pid].xy[1]) < 1.5;
  return src.map((f, i) => ({
    ...f,
    p: f.p.map((p, pid) => {
      if (!p) return null;
      const nb = [src[i - 1], src[i + 1]].filter((g) => near(f, g, pid)).map((g) => g.p[pid]);
      const w = 2 + nb.length;
      const xy = [0, 1].map((k) => (2 * p.xy[k] + nb.reduce((s, q) => s + q.xy[k], 0)) / w);
      let j = p.j;
      const nj = nb.filter((q) => q.j);
      if (j && nj.length) j = j.map((pt, n) => pt.map((v, k) => (2 * v + nj.reduce((s, q) => s + q.j[n][k], 0)) / (2 + nj.length)));
      return { ...p, xy, j, jRaw: p.j };
    }),
  }));
}

/** Player state at time t, interpolated between the two surrounding samples. */
function sampleAt(t) {
  let lo = 0, hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t) lo = mid; else hi = mid - 1;
  }
  const a = frames[lo], b = frames[lo + 1];
  if (!b) return a;
  const u = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  const p = [0, 1].map((pid) => {
    const pa = a.p[pid], pb = b.p[pid];
    if (!pa || !pb) return u < 0.5 ? pa : pb;
    if (pa.half !== pb.half || b.t - a.t > dt * 1.6 || Math.hypot(pa.xy[0] - pb.xy[0], pa.xy[1] - pb.xy[1]) > 1.5) return u < 0.5 ? pa : pb;
    const lerp = (x, y) => x + (y - x) * u;
    const xy = [lerp(pa.xy[0], pb.xy[0]), lerp(pa.xy[1], pb.xy[1])];
    let j = null;
    if (pa.j && pb.j) j = pa.j.map((pt, n) => pt.map((v, k) => lerp(v, pb.j[n][k])));
    else j = (u < 0.5 ? pa.j : pb.j) || pa.j || pb.j || null;
    return { ...pa, xy, j };
  });
  return { t, view: u < 0.5 ? a.view : b.view, p };
}

// ---------------------------------------------------------------- scene
let renderer, scene, camera, controls, players, resizeObs;
function initScene() {
  if (renderer) {
    for (const P of players) {
      scene.remove(P.g, P.pawn, P.ring, P.trail);
      P.label.remove();
    }
    players = [0, 1].map((pid) => buildPlayer(colors[pid], data.players[pid]));
    return;
  }
  const canvas = $('#three');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#0e1512');
  scene.fog = new THREE.Fog('#0e1512', 30, 60);
  camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200);
  controls = new THREE.OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.addEventListener('start', () => {
    state.view = null;
    $$('.views button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  });

  scene.add(new THREE.HemisphereLight('#dfe9ff', '#203a2a', 1.4));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.position.set(4, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 9, bottom: -9, near: 1, far: 40 });
  scene.add(sun);

  buildCourt();
  players = [0, 1].map((pid) => buildPlayer(colors[pid], data.players[pid]));

  resizeObs = new ResizeObserver(resize);
  resizeObs.observe($('#viewport'));
  resize();
  requestAnimationFrame(loop);
}

function resize() {
  const el = $('#viewport');
  renderer.setSize(el.clientWidth, el.clientHeight, false);
  camera.aspect = el.clientWidth / el.clientHeight;
  if (state.view === 'camera') camera.fov = videoFov();
  camera.updateProjectionMatrix();
}
/** Vertical field of view that shows at least the whole video frame, whatever the panel's shape. */
function videoFov() {
  const { f, W, H } = data.camera;
  const v = Math.atan(H / 2 / f), h = Math.atan(W / 2 / f);
  return (2 * Math.max(v, Math.atan(Math.tan(h) / camera.aspect)) * 180) / Math.PI;
}

function flat(w, d, color, y = 0, opts = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...opts }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.receiveShadow = true;
  return m;
}
function buildCourt() {
  scene.add(flat(60, 60, '#16241c', -0.01));                  // hall floor
  const run = flat(10.1, 17.4, '#2f6a49', -0.005);            // court mat with run-off
  scene.add(run);
  const lineMat = new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.6 });
  const W = 0.04;
  const line = (x0, y0, x1, y1) => {
    const a = toV(x0, y0), b = toV(x1, y1);
    const len = a.distanceTo(b) + W;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x0 === x1 ? W : len, x0 === x1 ? len : W), lineMat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(a.clone().add(b).multiplyScalar(0.5)).setY(0.002);
    m.receiveShadow = true;
    scene.add(m);
  };
  for (const y of [6.7, 5.94, 1.98, -1.98, -5.94, -6.7]) line(0, y, 6.1, y);
  for (const x of [0, 0.46, 5.64, 6.1]) line(x, -6.7, x, 6.7);
  line(3.05, 1.98, 3.05, 6.7);
  line(3.05, -1.98, 3.05, -6.7);

  // Net: posts on the doubles sidelines, 1.55 m; tape at the top; translucent mesh 0.76 m deep.
  const postMat = new THREE.MeshStandardMaterial({ color: '#d0d4d8', metalness: 0.3, roughness: 0.4 });
  for (const x of [0, 6.1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.55, 12), postMat);
    post.position.copy(toV(x, 0, 0.775));
    post.castShadow = true;
    scene.add(post);
  }
  const net = new THREE.Mesh(new THREE.PlaneGeometry(6.1, 0.76), new THREE.MeshStandardMaterial({
    color: '#0c0c0c', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false,
  }));
  net.position.copy(toV(3.05, 0, 1.524 - 0.38));
  scene.add(net);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.075, 0.01), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
  tape.position.copy(toV(3.05, 0, 1.524 - 0.0375));
  scene.add(tape);
}

function buildPlayer(color, name) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
  const g = new THREE.Group();
  const unit = new THREE.CylinderGeometry(1, 1, 1, 10);
  const bones = BONES.map(([a]) => {
    const m = new THREE.Mesh(unit, mat);
    m.castShadow = true;
    m.userData.r = a === 11 || a === 12 || a === 23 ? 0.05 : a >= 27 ? 0.025 : 0.035;
    g.add(m);
    return m;
  });
  const neck = new THREE.Mesh(unit, mat);
  neck.castShadow = true;
  neck.userData.r = 0.04;
  g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), mat);
  head.castShadow = true;
  g.add(head);
  const joints = [13, 14, 15, 16, 25, 26, 27, 28].map(() => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), mat);
    s.castShadow = true;
    g.add(s);
    return s;
  });
  // stand-in when the tracker found the player but not their pose
  const pawn = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.25, 6, 16), new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.45 }));
  pawn.castShadow = true;
  scene.add(pawn);
  // floor marker + 2 s trail
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.33, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  const N = 64;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.7 }));
  scene.add(trail);
  scene.add(g);
  const label = document.createElement('div');
  label.className = 'plabel';
  label.innerHTML = `<i style="background:${color}"></i>${esc(name)}`;
  $('#labels').append(label);
  return { g, bones, neck, head, joints, pawn, ring, trail, N, label };
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
function placeBone(m, a, b) {
  const d = b.clone().sub(a);
  const len = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  m.scale.set(m.userData.r, Math.max(len, 0.001), m.userData.r);
  m.quaternion.setFromUnitVectors(Y_AXIS, d.normalize());
}

function updatePlayer(P, p, pid, t, view) {
  const show = !!p && view;
  P.ring.visible = P.trail.visible = show;
  P.label.hidden = !show;
  if (!show) {
    P.g.visible = P.pawn.visible = false;
    return;
  }
  const floor = toV(p.xy[0], p.xy[1]);
  P.ring.position.copy(floor).setY(0.006);
  let top;
  if (p.j) {
    P.g.visible = true;
    P.pawn.visible = false;
    const J = p.j.map(([x, y, z]) => toV(x, y, z));
    BONES.forEach(([a, b], k) => placeBone(P.bones[k], J[a], J[b]));
    const shoulders = J[11].clone().add(J[12]).multiplyScalar(0.5);
    const headC = J[7].clone().add(J[8]).multiplyScalar(0.5);
    placeBone(P.neck, shoulders, headC);
    P.head.position.copy(headC);
    [13, 14, 15, 16, 25, 26, 27, 28].forEach((n, k) => P.joints[k].position.copy(J[n]));
    top = headC.clone().setY(headC.y + 0.25);
  } else {
    P.g.visible = false;
    P.pawn.visible = true;
    P.pawn.position.copy(floor).setY(0.85);
    top = floor.clone().setY(1.95);
  }
  // trail: the last 2 seconds on this half
  const pos = P.trail.geometry.attributes.position;
  let n = 0;
  for (let s = t; s > t - 2 && n < P.N; s -= dt / 2) {
    const q = sampleAt(s).p[pid];
    if (!q || q.half !== p.half) break;
    const v = toV(q.xy[0], q.xy[1]);
    if (n && Math.hypot(v.x - pos.getX(n - 1), v.z - pos.getZ(n - 1)) > 0.6) break; // tracking glitch: stop the trail
    pos.setXYZ(n++, v.x, 0.008, v.z);
  }
  pos.needsUpdate = true;
  P.trail.geometry.setDrawRange(0, n);
  // screen label
  const s = top.project(camera);
  const el = $('#viewport');
  P.label.style.left = ((s.x + 1) / 2) * el.clientWidth + 'px';
  P.label.style.top = ((1 - s.y) / 2) * el.clientHeight + 'px';
  P.label.hidden = s.z > 1;
}

// ---------------------------------------------------------------- viewpoints
function setView(name) {
  state.view = name;
  $$('.views button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
  const target = toV(3.05, 0, 0.6);
  if (name === 'camera' && data.camera) {
    // Recreate the filming camera: centre C, looking along R's third row, image "up" = −(second row).
    const { R, C } = data.camera;
    const fwd = new THREE.Vector3(...R[2]);           // camera z axis in court coordinates
    const down = new THREE.Vector3(...R[1]);
    const pos = toV(...C);
    const dir = toV(fwd.x, fwd.y, fwd.z).sub(toV(0, 0, 0));
    const up = toV(-down.x, -down.y, -down.z).sub(toV(0, 0, 0));
    camera.position.copy(pos);
    camera.up.copy(up);
    camera.fov = videoFov();
    camera.updateProjectionMatrix();
    controls.target.copy(pos.clone().addScaledVector(dir, 9));
    camera.lookAt(controls.target);
    controls.update();
    camera.up.set(0, 1, 0);
    return;
  }
  camera.fov = 40;
  camera.updateProjectionMatrix();
  camera.up.set(0, 1, 0);
  if (name === 'behind') camera.position.copy(toV(3.05, 14.5, 4.2));
  if (name === 'side') camera.position.copy(toV(-11, 0, 4.5));
  if (name === 'top') camera.position.copy(toV(3.05, 0.01, 21));
  controls.target.copy(name === 'top' ? toV(3.05, 0, 0) : target);
  controls.update();
}
$$('.views button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

// ---------------------------------------------------------------- playback
function seek(t) {
  state.t = Math.max(t0, Math.min(duration, t));
  if (state.video && Math.abs(state.video.currentTime - state.t) > 0.05) state.video.currentTime = state.t;
}
function setPlaying(on) {
  state.playing = on;
  $('#play').textContent = on ? '❚❚' : '▶';
  $('#play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  if (state.video) {
    state.video.playbackRate = state.speed;
    if (on) state.video.play().catch(() => {});
    else state.video.pause();
  }
}
$('#play').addEventListener('click', () => setPlaying(!state.playing));
$('#seek').addEventListener('input', (e) => seek(+e.target.value));
$$('.speed button').forEach((b) =>
  b.addEventListener('click', () => {
    state.speed = +b.dataset.speed;
    $$('.speed button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    if (state.video) state.video.playbackRate = state.speed;
  }),
);
$('#video').addEventListener('click', (e) => e.currentTarget.classList.toggle('big'));
document.addEventListener('keydown', (e) => {
  if (!data || $('#app').hidden || e.target.closest('input, textarea, select, button')) return;
  const k = e.key;
  if (k === ' ') setPlaying(!state.playing);
  else if (k === 'ArrowRight') seek(state.t + 5);
  else if (k === 'ArrowLeft') seek(state.t - 5);
  else if (k === '.') (setPlaying(false), seek(state.t + dt));
  else if (k === ',') (setPlaying(false), seek(state.t - dt));
  else if ('1234'.includes(k) && k.length === 1) setView(['camera', 'behind', 'side', 'top'][+k - 1]);
  else return;
  e.preventDefault();
});

function loop(now) {
  const step = state.last ? (now - state.last) / 1000 : 0;
  state.last = now;
  if (state.playing) {
    if (state.video && !state.video.paused) state.t = state.video.currentTime;
    else if (!state.video) state.t += step * state.speed;
    if (state.t >= duration) setPlaying(false);
  }
  const s = sampleAt(state.t);
  players.forEach((P, pid) => updatePlayer(P, s.p[pid], pid, state.t, s.view));
  $('#noView').hidden = s.view;
  $('#seek').value = state.t;
  $('#time').textContent = `${fmt(state.t)} / ${fmt(duration)}`;
  updateDots(s);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- timeline strip
function drawStrip() {
  // light segments = court view (tracked); gaps = title cards and cuts
  const svg = $('#strip');
  svg.setAttribute('viewBox', `0 0 1000 8`);
  let html = `<rect width="1000" height="8" fill="var(--surface-3)"/>`;
  const span = Math.max(0.1, duration - t0);
  for (const [a, b] of data.shots) html += `<rect x="${((a - t0) / span) * 1000}" width="${Math.max(1, ((b - a) / span) * 1000)}" height="8" fill="var(--text-2)" opacity="0.55"/>`;
  svg.innerHTML = html;
}

// ---------------------------------------------------------------- side panel
// Own-half maps: net at the top, the player's left on the left (same as the app's heatmap).
const MAP_W = 6.1, MAP_D = 6.7, PADM = 0.25, SC = 30;
const mx = (a) => (a + PADM) * SC, my = (d) => (d + PADM) * SC;
function courtLines() {
  const L = (x0, y0, x1, y1) => `<line x1="${mx(x0)}" y1="${my(y0)}" x2="${mx(x1)}" y2="${my(y1)}"/>`;
  return `<g class="map-lines" stroke="var(--court-line)" stroke-width="1.2" fill="none" opacity="0.75">
    <rect x="${mx(0)}" y="${my(0)}" width="${MAP_W * SC}" height="${MAP_D * SC}"/>
    ${L(0.46, 0, 0.46, 6.7)}${L(5.64, 0, 5.64, 6.7)}${L(0, 1.98, 6.1, 1.98)}${L(0, 5.94, 6.1, 5.94)}${L(3.05, 1.98, 3.05, 6.7)}
    <line x1="${mx(0) - 4}" y1="${my(0)}" x2="${mx(6.1) + 4}" y2="${my(0)}" stroke-width="3" stroke="var(--text)"/></g>`;
}
const vb = `0 0 ${(MAP_W + PADM * 2) * SC} ${(MAP_D + PADM * 2) * SC}`;

function heatSVG(s, pid) {
  const grid = s.grid;
  const rows = grid.length, cols = grid[0].length;
  const total = grid.flat().reduce((a, b) => a + b, 0) || 1;
  const max = Math.max(...grid.flat());
  const cw = MAP_W / cols, ch = MAP_D / (rows - 1);
  let cells = '';
  grid.forEach((row, gy) =>
    row.forEach((v, gx) => {
      if (!v) return;
      const { fill } = heatColor(Math.sqrt(v / max));
      const tip = tipRow(pct(v / total), 'of tracked time here') + `<div class="muted">${(gy * ch).toFixed(1)}–${((gy + 1) * ch).toFixed(1)} m from the net</div>`;
      cells += `<rect x="${mx(gx * cw)}" y="${my(gy * ch)}" width="${cw * SC + 0.5}" height="${ch * SC + 0.5}" fill="${fill}" data-tip="${esc(tip)}"/>`;
    }),
  );
  return `<svg viewBox="${vb}" role="img" aria-label="${esc(s.name)} movement heatmap, net at the top">
    <rect x="${mx(0)}" y="${my(0)}" width="${MAP_W * SC}" height="${MAP_D * SC}" fill="var(--court)"/>${cells}${courtLines()}
    <circle class="now" data-pid="${pid}" r="6" fill="${colors[pid]}" stroke="#0b0b0b" stroke-width="2" visibility="hidden"/></svg>`;
}
function zoneSVG(s) {
  // The app's six zones, coloured by share of time.
  const max = Math.max(...Object.values(s.zones));
  let cells = '';
  for (const [row, d0, d1] of ZONE_ROWS)
    for (const [side, a0, a1] of [['left', 0, 3.05], ['right', 3.05, 6.1]]) {
      const v = s.zones[`${row}-${side}`] || 0;
      const { fill, ink } = heatColor(v / max);
      const tip = tipRow(pct(v), `${row}-${side}`);
      cells += `<g data-tip="${esc(tip)}"><rect x="${mx(a0)}" y="${my(d0)}" width="${(a1 - a0) * SC}" height="${(d1 - d0) * SC}" fill="${fill}"/>
        <text x="${mx((a0 + a1) / 2)}" y="${my((d0 + d1) / 2) + 5}" text-anchor="middle" font-size="15" font-weight="600" fill="${ink}">${pct(v)}</text></g>`;
    }
  return `<svg viewBox="${vb}" role="img" aria-label="${esc(s.name)} time by zone">${cells}
    <rect x="${mx(0)}" y="${my(0)}" width="${MAP_W * SC}" height="${MAP_D * SC}" fill="none" stroke="var(--court-line)" stroke-width="1.2"/>
    <line x1="${mx(0) - 4}" y1="${my(0)}" x2="${mx(6.1) + 4}" y2="${my(0)}" stroke-width="3" stroke="var(--text)"/></svg>`;
}

function renderSide() {
  const side = $('#side');
  side.innerHTML =
    data.summary
      .map(
        (s, pid) => `<div class="card">
      <h2>${data.thumbs?.[pid] ? `<img class="thumb" src="${esc(data.thumbs[pid])}" alt="">` : ''}<span class="swatch" style="background:${colors[pid]}"></span>${esc(s.name)}</h2>
      <div class="pstats">
        <div><b>${s.distance_m.toLocaleString()} m</b><span>covered</span></div>
        <div><b>${s.m_per_min}</b><span>m per min</span></div>
        <div><b>${s.avg_depth} m</b><span>avg from net</span></div>
      </div>
      <div class="maps">
        <figure><figcaption>Where they stood</figcaption>${heatSVG(s, pid)}</figure>
        <figure><figcaption>Time by zone</figcaption>${zoneSVG(s)}</figure>
      </div>
      ${tableView(['Zone', 'Time'], ZONE_ROWS.flatMap(([r]) => ['left', 'right'].map((sd) => [`${r}-${sd}`, pct(s.zones[`${r}-${sd}`] || 0)])))}
    </div>`,
      )
      .join('') +
    `<p class="muted note">Both maps use each player's own half, net at the top and their left on the left, like the app.
    Positions come from the feet, so a lunge counts where the front foot lands. ${Math.round(data.dt * 100) / 100 === 0.1 ? '10' : Math.round(1 / data.dt)} samples a second.</p>`;
}
function updateDots(s) {
  $$('.now').forEach((c) => {
    const p = s.p[+c.dataset.pid];
    if (!p || !s.view) return c.setAttribute('visibility', 'hidden');
    const [a, d] = p.half === 'near' ? [6.1 - p.xy[0], p.xy[1]] : [p.xy[0], -p.xy[1]];
    c.setAttribute('cx', mx(Math.max(-0.2, Math.min(6.3, a))));
    c.setAttribute('cy', my(Math.max(-0.2, Math.min(6.9, d))));
    c.setAttribute('visibility', 'visible');
  });
}

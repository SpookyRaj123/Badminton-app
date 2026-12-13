// Court-marking screen: pick a clear frame, then match diagram points to the video by tapping.
import { CAL_POINTS, calibrate, applyH, project } from './track-core.js';
import { esc } from '../js/ui.js';

const $ = (s, r = document) => r.querySelector(s);
const seekTo = (video, t) =>
  new Promise((resolve) => {
    video.addEventListener('seeked', resolve, { once: true });
    video.currentTime = Math.abs(video.currentTime - t) < 1e-4 ? t + 1e-3 : t;
  });
const K = 26; // diagram px per metre
const PAD = 14;
const dx = (X) => PAD + X * K;
const dy = (Y) => PAD + (Y + 6.7) * K; // far half at the top, near half (+Y) at the bottom

/**
 * Mount the marking UI in `el` for `video` (metadata loaded). Resolves with the calibration when the
 * user presses Continue. `initial` = earlier points [{id, u, v}] to start from.
 */
export function markCourt(el, video, { initial = [], onCancel } = {}) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const placed = new Map(initial.map((p) => [p.id, { u: p.u, v: p.v }]));
  let selected = null, cal = null, drag = null, hover = null;

  el.innerHTML = `
    <h2>Mark the court</h2>
    <p class="muted">Pick a frame where the lines are clear. Then <b>tap a dot on the diagram</b> and <b>the same spot on the video</b>.
    Use at least 4 points, spread over both halves; 6 or more is better. Any line crossing you can see works. If you picture the court the other way round, that's fine.</p>
    <div class="calib">
      <div class="calib-frame">
        <canvas class="cal-canvas" aria-label="Video frame: tap to place the selected point"></canvas>
        <canvas class="loupe" width="160" height="160" hidden></canvas>
      </div>
      <div class="calib-side">
        <svg class="cal-diagram" viewBox="0 0 ${6.1 * K + PAD * 2} ${13.4 * K + PAD * 2 + 14}" role="group" aria-label="Court diagram: choose a point"></svg>
        <p class="cal-pick muted small" aria-live="polite"></p>
      </div>
    </div>
    <label class="field cal-time"><span>Frame <span class="tnum" data-tlabel></span></span>
      <input type="range" min="0" max="${video.duration}" step="0.1" value="${Math.min(video.duration / 3, 5)}" data-frame></label>
    <p class="cal-status" aria-live="polite"></p>
    <div class="row wrap">
      <button class="btn" type="button" data-undo>Remove point</button>
      <button class="btn ghost" type="button" data-clear>Clear all</button>
      <span class="grow"></span>
      ${onCancel ? '<button class="btn ghost" type="button" data-cancel>Cancel</button>' : ''}
      <button class="btn primary" type="button" data-go disabled>Continue</button>
    </div>`;

  const cv = $('.cal-canvas', el), ctx = cv.getContext('2d');
  const loupe = $('.loupe', el), lctx = loupe.getContext('2d');
  const svg = $('.cal-diagram', el);
  const frame = document.createElement('canvas');
  frame.width = vw;
  frame.height = vh;
  const fctx = frame.getContext('2d');
  cv.width = vw;
  cv.height = vh;

  async function grab(t) {
    await seekTo(video, t);
    fctx.drawImage(video, 0, 0, vw, vh);
    $('[data-tlabel]', el).textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    draw();
  }
  $('[data-frame]', el).addEventListener('input', (e) => grab(+e.target.value));

  // ---- diagram
  function diagram() {
    const line = (x0, y0, x1, y1, w = 1.5) => `<line x1="${dx(x0)}" y1="${dy(y0)}" x2="${dx(x1)}" y2="${dy(y1)}" stroke-width="${w}"/>`;
    let g = `<rect x="${dx(0)}" y="${dy(-6.7)}" width="${6.1 * K}" height="${13.4 * K}" fill="var(--court)"/>
      <g stroke="var(--court-line)" fill="none">`;
    for (const y of [6.7, 5.94, 1.98, -1.98, -5.94, -6.7]) g += line(0, y, 6.1, y);
    for (const x of [0, 0.46, 5.64, 6.1]) g += line(x, -6.7, x, 6.7);
    g += line(3.05, 1.98, 3.05, 6.7) + line(3.05, -1.98, 3.05, -6.7) + line(-0.15, 0, 6.25, 0, 3.5);
    g += `</g><text x="${dx(3.05)}" y="${dy(6.7) + PAD + 10}" text-anchor="middle" font-size="11" fill="var(--text-2)">nearer the camera</text>`;
    for (const p of CAL_POINTS) {
      const on = placed.has(p.id), sel = selected === p.id;
      g += `<g class="cal-dot${on ? ' on' : ''}${sel ? ' sel' : ''}" data-id="${p.id}" tabindex="0" role="button" aria-pressed="${sel}" aria-label="${esc(p.label)}${on ? ' (placed)' : ''}">
        <circle cx="${dx(p.X)}" cy="${dy(p.Y)}" r="11" fill="transparent"/>
        <circle cx="${dx(p.X)}" cy="${dy(p.Y)}" r="${sel ? 6.5 : 4.5}"/></g>`;
    }
    svg.innerHTML = g;
    const sp = CAL_POINTS.find((p) => p.id === selected);
    $('.cal-pick', el).innerHTML = sp ? `Now tap <b>${esc(sp.label.toLowerCase())}</b> on the video.` : 'Choose a point on the diagram.';
  }
  const choose = (id) => {
    selected = selected === id ? null : id;
    diagram();
    draw();
  };
  svg.addEventListener('click', (e) => {
    const d = e.target.closest('[data-id]');
    if (d) choose(d.dataset.id);
  });
  svg.addEventListener('keydown', (e) => {
    const d = e.target.closest('[data-id]');
    if (d && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      choose(d.dataset.id);
    }
  });

  // ---- frame canvas
  const toPx = (e) => {
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * vw, ((e.clientY - r.top) / r.height) * vh];
  };
  const pxPerCss = () => vw / cv.getBoundingClientRect().width;
  const nearest = ([u, v]) => {
    let best = null, bd = 14 * pxPerCss();
    for (const [id, p] of placed) {
      const d = Math.hypot(p.u - u, p.v - v);
      if (d < bd) [best, bd] = [id, d];
    }
    return best;
  };
  cv.addEventListener('pointerdown', (e) => {
    const pt = toPx(e);
    if (selected) {
      placed.set(selected, { u: pt[0], v: pt[1] });
      drag = selected;
      selected = null;
    } else {
      drag = nearest(pt);
      if (!drag) {
        $('.cal-pick', el).innerHTML = '<b>Choose a point on the diagram first</b>, then tap it here.';
        return;
      }
    }
    cv.setPointerCapture(e.pointerId);
    refit();
  });
  cv.addEventListener('pointermove', (e) => {
    hover = toPx(e);
    if (drag) placed.set(drag, { u: hover[0], v: hover[1] });
    if (drag) refit();
    else draw();
  });
  cv.addEventListener('pointerup', () => {
    drag = null;
    draw();
  });
  cv.addEventListener('pointerleave', () => {
    hover = null;
    loupe.hidden = true;
    draw();
  });

  function refit() {
    const pts = [...placed].map(([id, p]) => {
      const c = CAL_POINTS.find((q) => q.id === id);
      return { id, X: c.X, Y: c.Y, u: p.u, v: p.v };
    });
    cal = pts.length >= 4 ? calibrate(pts, vw, vh) : null;
    const st = $('.cal-status', el);
    const go = $('[data-go]', el);
    if (pts.length < 4) {
      st.innerHTML = `${pts.length} of at least 4 points placed.`;
      go.disabled = true;
    } else if (!cal) {
      st.innerHTML = `<b>These points don't fit a court.</b> Check they match the diagram, and that they aren't all on one line.`;
      go.disabled = true;
    } else {
      const warn = [];
      if (cal.error > 6) warn.push(`some points disagree by ${cal.error.toFixed(0)} px on average; check the ones furthest from the yellow lines`);
      if (cal.camera.fGuessed) warn.push('the lens could not be worked out from these points, so a typical one is assumed; add points on both halves');
      const h = cal.camera.C[2];
      if (h < 0.3 || h > 25) warn.push(`the camera comes out ${h.toFixed(1)} m high, which looks wrong`);
      st.innerHTML = `${pts.length} points · fit within ${cal.error.toFixed(1)} px · camera about ${h.toFixed(1)} m high.
        ${warn.length ? `<br><b>Check:</b> ${esc(warn.join('; '))}.` : ' The yellow court should sit on the real lines.'}`;
      go.disabled = false;
    }
    diagram();
    draw();
  }

  function draw() {
    ctx.drawImage(frame, 0, 0);
    const lw = Math.max(1.5, vw / 600);
    if (cal) {
      ctx.strokeStyle = 'rgba(255, 214, 10, 0.9)';
      ctx.lineWidth = lw;
      const seg = (x0, y0, x1, y1) => {
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const [u, v] = applyH(cal.H, [x0 + ((x1 - x0) * i) / 24, y0 + ((y1 - y0) * i) / 24]);
          i ? ctx.lineTo(u, v) : ctx.moveTo(u, v);
        }
        ctx.stroke();
      };
      for (const y of [6.7, 5.94, 1.98, -1.98, -5.94, -6.7]) seg(0, y, 6.1, y);
      for (const x of [0, 0.46, 5.64, 6.1]) seg(x, -6.7, x, 6.7);
      seg(3.05, 1.98, 3.05, 6.7);
      seg(3.05, -1.98, 3.05, -6.7);
      // the net, in 3D: posts 1.55 m, tape 1.524 m in the middle
      ctx.strokeStyle = 'rgba(255, 80, 80, 0.9)';
      const pole = (x) => {
        const a = project(cal.camera, [x, 0, 0]), b = project(cal.camera, [x, 0, 1.55]);
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.stroke();
      };
      pole(0);
      pole(6.1);
      ctx.beginPath();
      ctx.moveTo(...project(cal.camera, [0, 0, 1.55]));
      ctx.lineTo(...project(cal.camera, [3.05, 0, 1.524]));
      ctx.lineTo(...project(cal.camera, [6.1, 0, 1.55]));
      ctx.stroke();
    }
    const r = Math.max(5, vw / 150);
    for (const [id, p] of placed) {
      ctx.fillStyle = drag === id ? '#ffffff' : '#b6ec3c';
      ctx.strokeStyle = '#0b0b0b';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(p.u, p.v, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // magnifier, in the corner away from the pointer
    if (hover) {
      loupe.hidden = false;
      const z = 4, s = 160 / z;
      lctx.imageSmoothingEnabled = false;
      lctx.fillStyle = '#000';
      lctx.fillRect(0, 0, 160, 160);
      lctx.drawImage(cv, hover[0] - s / 2, hover[1] - s / 2, s, s, 0, 0, 160, 160);
      lctx.strokeStyle = '#ff3b30';
      lctx.lineWidth = 1;
      lctx.beginPath();
      lctx.moveTo(80, 60);
      lctx.lineTo(80, 100);
      lctx.moveTo(60, 80);
      lctx.lineTo(100, 80);
      lctx.stroke();
      loupe.classList.toggle('right', hover[0] < vw / 2);
    }
  }

  $('[data-undo]', el).addEventListener('click', () => {
    const last = selected && placed.has(selected) ? selected : [...placed.keys()].pop();
    if (last) placed.delete(last);
    selected = null;
    refit();
  });
  $('[data-clear]', el).addEventListener('click', () => {
    placed.clear();
    selected = null;
    refit();
  });

  grab(+$('[data-frame]', el).value).then(refit);
  return new Promise((resolve) => {
    $('[data-go]', el).addEventListener('click', () => {
      if (cal) resolve({ ...cal, ids: [...placed].map(([id, p]) => ({ id, ...p })) });
    });
    $('[data-cancel]', el)?.addEventListener('click', () => {
      onCancel();
      resolve(null);
    });
  });
}

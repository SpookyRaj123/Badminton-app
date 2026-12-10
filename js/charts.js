// Tiny SVG chart kit + one shared tooltip. Every chart also offers a table view.
import { esc } from './ui.js';

// ---------------- tooltip ----------------
// Any element with data-tip="<html>" gets a tooltip on hover, focus and tap.
// Tip HTML is built by our own code with esc() around every data value.
let tipEl;
function place(x, y) {
  const r = tipEl.getBoundingClientRect();
  let left = x + 14;
  let top = y - r.height - 10;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (left < 8) left = 8;
  if (top < 8) top = y + 18;
  tipEl.style.left = left + 'px';
  tipEl.style.top = top + 'px';
}
export function showTip(html, x, y) {
  tipEl.innerHTML = html;
  tipEl.hidden = false;
  place(x, y);
}
export function hideTip() {
  if (tipEl) tipEl.hidden = true;
}
export function initTooltips() {
  tipEl = document.getElementById('tooltip');
  const target = (e) => e.target.closest?.('[data-tip]');
  document.addEventListener('pointermove', (e) => {
    const t = target(e);
    if (t) showTip(t.dataset.tip, e.clientX, e.clientY);
    else if (!e.target.closest?.('[data-xhair]')) hideTip();
  });
  document.addEventListener('pointerdown', (e) => {
    const t = target(e);
    if (t) showTip(t.dataset.tip, e.clientX, e.clientY);
    else if (!e.target.closest?.('[data-xhair]')) hideTip();
  });
  document.addEventListener('focusin', (e) => {
    const t = target(e);
    if (!t) return hideTip();
    const r = t.getBoundingClientRect();
    showTip(t.dataset.tip, r.left + r.width / 2, r.top);
  });
  document.addEventListener('focusout', hideTip);
  addEventListener('scroll', hideTip, { passive: true });
  addEventListener('hashchange', hideTip);
}

export const tipRow = (value, name, color) =>
  `<div class="tt-row">${color ? `<span class="tt-key" style="background:${color}"></span>` : ''}<strong>${esc(value)}</strong> <span class="muted">${esc(name)}</span></div>`;

// ---------------- helpers ----------------
const isLight = () => document.documentElement.dataset.theme === 'light';
export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const fmtPct = (v) => (v === null || v === undefined ? '—' : Math.round(v * 100) + '%');

/** Bar path: square at the baseline (x0), 4px rounded data-end (x1). */
function barPath(x0, x1, y, h, round = true) {
  const r = round ? Math.min(4, (x1 - x0) / 2, h / 2) : 0;
  if (x1 - x0 <= 0.5) return '';
  return `M${x0},${y}H${x1 - r}${r ? `Q${x1},${y} ${x1},${y + r}` : ''}V${y + h - r}${r ? `Q${x1},${y + h} ${x1 - r},${y + h}` : ''}H${x0}Z`;
}

export function tableView(headers, rows, caption = 'Show table') {
  return `<details class="table-view"><summary>${esc(caption)}</summary><table>
    <thead><tr>${headers.map((h, i) => `<th class="${i ? 'n' : ''}">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'n' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></details>`;
}

export function legend(items) {
  return `<div class="legend">${items
    .map((it) => `<span><i class="${it.line ? 'line' : ''}" style="background:${it.color}"></i>${esc(it.label)}</span>`)
    .join('')}</div>`;
}

/**
 * Horizontal bars. rows: [{ label, segments: [{value, color, name}], display, tip }]
 * One baseline at the left; value printed at the bar tip.
 */
export function hbars(rows, { max, width = 340, labelW = 104, rowH = 30, barH = 16, ariaLabel = '' } = {}) {
  const totals = rows.map((r) => r.segments.reduce((s, x) => s + x.value, 0));
  const m = max ?? Math.max(1, ...totals);
  const plotW = width - labelW - 44;
  const h = rows.length * rowH + 4;
  const body = rows
    .map((r, i) => {
      const y = i * rowH + (rowH - barH) / 2;
      let x = labelW;
      const segs = r.segments.filter((s) => s.value > 0);
      const marks = segs
        .map((s, j) => {
          const w = (s.value / m) * plotW;
          const last = j === segs.length - 1;
          const x0 = x + (j ? 1 : 0); // 2px surface gap between stacked segments (1px each side)
          const x1 = x + w - (last ? 0 : 1);
          x += w;
          return `<path class="mark" d="${barPath(x0, x1, y, barH, last)}" fill="${s.color}"/>`;
        })
        .join('');
      const end = labelW + (totals[i] / m) * plotW;
      return `<g tabindex="0" data-tip="${esc(r.tip || '')}" aria-label="${esc(r.label + ': ' + r.display)}">
        <rect class="hit" x="0" y="${i * rowH}" width="${width}" height="${rowH}"/>
        <text class="lbl" x="0" y="${y + barH / 2}" dominant-baseline="central">${esc(r.label)}</text>
        ${marks}
        <text class="val" x="${end + 6}" y="${y + barH / 2}" dominant-baseline="central">${esc(r.display)}</text>
      </g>`;
    })
    .join('');
  return `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="${esc(ariaLabel)}">
    <line class="axis" x1="${labelW}" x2="${labelW}" y1="0" y2="${h - 4}"/>
    ${body}
  </svg>`;
}

/** Tall segmented bar: one whole split into parts, share printed inside each wide-enough block. */
export function segmentedBar(parts, { ariaLabel = '' } = {}) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const W = 340;
  const H = 28;
  let x = 0;
  const shown = parts.filter((p) => p.value > 0);
  const blocks = shown
    .map((p, i) => {
      const w = (p.value / total) * W;
      const x0 = x + (i ? 1 : 0);
      const x1 = x + w - (i < shown.length - 1 ? 1 : 0);
      x += w;
      const share = Math.round((p.value / total) * 100) + '%';
      const fits = x1 - x0 > 40;
      return `<g tabindex="0" data-tip="${esc(p.tip || '')}" aria-label="${esc(p.name + ': ' + share)}">
        <rect x="${x0}" y="0" width="${Math.max(0, x1 - x0)}" height="${H}" rx="4" fill="${p.color}"/>
        ${fits ? `<text x="${x0 + 8}" y="${H / 2}" dominant-baseline="central" style="fill:${p.ink || '#fff'};font-size:12px;font-weight:700">${share}</text>` : ''}
      </g>`;
    })
    .join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">${blocks}</svg>`;
}

// ---------------- heat scale (single hue, light → dark on light theme, dim → bright on dark) ----------------
function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const A = hex(a);
  const B = hex(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const luminance = (c) => {
  const [r, g, b] = hex(c).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function heatRamp() {
  return isLight() ? ['#fde4d6', '#b93f0a'] : ['#3a2417', '#ff7b3a'];
}
export function heatColor(t) {
  const [lo, hi] = heatRamp();
  const c = mix(lo, hi, Math.max(0, Math.min(1, t)));
  return { fill: c, ink: luminance(c) > 0.4 ? '#0b0b0b' : '#ffffff' };
}

// ---------------- line chart (mounted: needs listeners for the crosshair) ----------------
/**
 * @param {HTMLElement} el
 * @param {object} spec
 *   xLabels: string[]           category labels along x (e.g. weeks)
 *   series: [{ name, color, values: (number|null)[], notes?: string[] }]
 *   yMin, yMax, yTicks: number[], yFormat: (v)=>string, zero?: boolean (draw a 0 baseline)
 *   ref?: { value, label }      a hairline reference value
 */
export function mountLine(el, spec) {
  const W = 340;
  const H = spec.height || 180;
  const L = 36;
  const R = 12;
  const T = 10;
  const B = 24;
  const n = spec.xLabels.length;
  const px = (i) => (n <= 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (n - 1));
  const py = (v) => T + (1 - (v - spec.yMin) / (spec.yMax - spec.yMin || 1)) * (H - T - B);
  const fmt = spec.yFormat || ((v) => String(v));

  const grid = (spec.yTicks || [])
    .map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${py(v)}" y2="${py(v)}"/><text class="tick" x="${L - 6}" y="${py(v)}" text-anchor="end" dominant-baseline="central">${esc(fmt(v))}</text>`)
    .join('');
  const step = Math.max(1, Math.ceil(n / 6));
  const xt = spec.xLabels
    .map((lab, i) => ((i % step === 0 && (n - 1 - i >= step * 0.6 || i === n - 1)) || i === n - 1 ? `<text class="tick" x="${px(i)}" y="${H - 6}" text-anchor="${n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle'}">${esc(lab)}</text>` : ''))
    .join('');
  const lines = spec.series
    .map((s) => {
      let d = '';
      let pen = false;
      s.values.forEach((v, i) => {
        if (v === null || v === undefined) {
          pen = false;
          return;
        }
        d += `${pen ? 'L' : 'M'}${px(i).toFixed(1)},${py(v).toFixed(1)}`;
        pen = true;
      });
      const dense = s.values.length > 16;
      const lastI = s.values.reduce((acc, v, i) => (v === null || v === undefined ? acc : i), -1);
      const dots = s.values
        .map((v, i) => (v === null || v === undefined || (dense && i !== lastI) ? '' : `<circle cx="${px(i)}" cy="${py(v)}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`))
        .join('');
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
    })
    .join('');
  const ref = spec.ref
    ? `<line x1="${L}" x2="${W - R}" y1="${py(spec.ref.value)}" y2="${py(spec.ref.value)}" stroke="var(--axis)" stroke-width="1"/>
       <text class="tick" x="${W - R}" y="${py(spec.ref.value) - 6}" text-anchor="end">${esc(spec.ref.label)}</text>`
    : '';
  const zero = spec.zero ? `<line class="axis" x1="${L}" x2="${W - R}" y1="${py(0)}" y2="${py(0)}"/>` : '';

  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.ariaLabel || '')}">
    ${grid}${zero}${ref}${xt}${lines}
    <line class="xhair" y1="${T}" y2="${H - B}" x1="0" x2="0" visibility="hidden"/>
    <rect data-xhair="1" x="${L - 10}" y="0" width="${W - L - R + 20}" height="${H}" fill="transparent" style="touch-action: pan-y"/>
  </svg>`;
  const svg = el.querySelector('svg');
  const hair = svg.querySelector('.xhair');
  const overlay = svg.querySelector('[data-xhair]');
  const move = (e) => {
    const box = svg.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    let i = n <= 1 ? 0 : Math.round(((x - L) / (W - L - R)) * (n - 1));
    i = Math.max(0, Math.min(n - 1, i));
    hair.setAttribute('x1', px(i));
    hair.setAttribute('x2', px(i));
    hair.setAttribute('visibility', 'visible');
    const rows = spec.series
      .map((s) => tipRow(s.values[i] === null || s.values[i] === undefined ? '—' : fmt(s.values[i]), s.name + (s.notes?.[i] ? ` · ${s.notes[i]}` : ''), s.color))
      .join('');
    showTip(`<div class="muted small">${esc(spec.xLabels[i])}</div>${rows}`, e.clientX, e.clientY);
  };
  overlay.addEventListener('pointermove', move);
  overlay.addEventListener('pointerdown', move);
  overlay.addEventListener('pointerleave', () => {
    hair.setAttribute('visibility', 'hidden');
    hideTip();
  });
}

export { fmtPct };

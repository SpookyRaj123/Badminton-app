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

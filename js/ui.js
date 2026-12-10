// Small DOM + formatting helpers shared by the views.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape any user- or data-supplied text before it goes into an HTML string. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const pct = (x, digits = 0) =>
  x === null || x === undefined || Number.isNaN(x) ? '—' : (x * 100).toFixed(digits) + '%';
export const ratio = (a, b) => (b ? a / b : null);

export function fmtDate(iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return d.toLocaleDateString(undefined, opts);
}
export const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export function opponentText(m) {
  const opp = (m.opponents || []).filter(Boolean).join(' & ') || 'Opponent';
  return m.mode === 'doubles' && m.partner ? `${opp} (w/ ${m.partner})` : opp;
}
export const gamesText = (games) => (games || []).map((g) => `${g.me}–${g.opp}`).join(', ');

let toastTimer = null;
/** Show a toast. `action` = { label, onClick } adds a button (e.g. Undo). */
export function toast(message, action) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.addEventListener('click', () => {
      el.classList.remove('show');
      action.onClick();
    });
    el.appendChild(b);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? 4000 : 2200);
}

export function haptic(ms = 12) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

/** Top-left "back to home" button used on screens without the Home tab in view. */
export const backHome = () => `<a class="back-btn" href="#/" aria-label="Back to home">← Home</a>`;

export function emptyState(title, body, cta) {
  return `<div class="empty card"><h3>${esc(title)}</h3><p class="muted">${esc(body)}</p>${
    cta ? `<a class="btn primary" href="${cta.href}">${esc(cta.label)}</a>` : ''
  }</div>`;
}

export function resultBadge(m) {
  if (m.status !== 'complete') return '<span class="badge live">● Live</span>';
  if (m.winner === 'me') return '<span class="badge win" aria-label="Won">✓ W</span>';
  if (m.winner === 'opponent') return '<span class="badge loss" aria-label="Lost">✕ L</span>';
  return '<span class="badge">–</span>';
}

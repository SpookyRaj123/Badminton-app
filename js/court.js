// SVG diagram of MY half of the court, seen from my side facing the net (net at top).
// Used by the logger (tap a zone) and by the heatmaps (colored zones).
import { ZONES } from './constants.js';
import { esc } from './ui.js';

const S = 30; // px per metre
const PAD = 8;
const W = 6.1 * S; // doubles width
const L = 6.7 * S; // net to back line
const SHORT = 1.98 * S; // short service line
const LONG_D = (6.7 - 0.76) * S; // doubles long service line
const SIDE = 0.46 * S; // singles sideline inset
const NET_H = 10;

// Zone rows: front = net..short service line, mid = up to ~4.6 m, back = rest.
const ROWS = { front: [0, SHORT], mid: [SHORT, 4.6 * S], back: [4.6 * S, L] };

export const COURT_VIEWBOX = `0 0 ${W + PAD * 2} ${L + PAD * 2 + NET_H}`;

export function zoneRect(key) {
  const [row, col] = key.split('-');
  const [y0, y1] = ROWS[row];
  const x0 = col === 'left' ? 0 : W / 2;
  return { x: PAD + x0, y: PAD + NET_H + y0, w: W / 2, h: y1 - y0 };
}

function lines(outlineOnly = false) {
  const x = PAD;
  const y = PAD + NET_H;
  const l = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  return `
    <g class="court-lines" stroke="var(--court-line)" stroke-width="1.5" fill="none" pointer-events="none">
      <rect x="${x}" y="${y}" width="${W}" height="${L}"/>
      ${outlineOnly ? '' : `${l(x + SIDE, y, x + SIDE, y + L)}
      ${l(x + W - SIDE, y, x + W - SIDE, y + L)}
      ${l(x, y + SHORT, x + W, y + SHORT)}
      ${l(x, y + LONG_D, x + W, y + LONG_D)}
      ${l(x + W / 2, y + SHORT, x + W / 2, y + L)}`}
    </g>
    <g pointer-events="none">
      <rect x="${x - 4}" y="${PAD}" width="${W + 8}" height="${NET_H - 3}" fill="url(#net)" stroke="var(--court-line)" stroke-width="1"/>
    </g>`;
}

/**
 * @param {object} o
 * @param {boolean} [o.interactive]  zones are buttons
 * @param {string}  [o.selected]     selected zone key
 * @param {Object<string,string>} [o.fills]   zone -> fill color
 * @param {Object<string,{text:string,sub?:string,ink?:string}>} [o.labels]
 * @param {Object<string,string>} [o.tips]    zone -> tooltip html
 * @param {string}  [o.className]
 * @param {string}  [o.title]
 */
export function courtSVG(o = {}) {
  const zones = ZONES.map((z) => {
    const r = zoneRect(z.key);
    const fill = o.fills?.[z.key];
    const lab = o.labels?.[z.key] || (o.interactive ? { text: z.short } : null);
    const ink = lab?.ink || '#fff';
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const attrs = o.interactive
      ? `role="button" tabindex="0" aria-label="${esc(z.label)}" aria-pressed="${o.selected === z.key}" data-zone="${z.key}"`
      : `tabindex="0" data-zone-cell="${z.key}" ${o.tips?.[z.key] ? `data-tip="${esc(o.tips[z.key])}"` : ''} aria-label="${esc(z.label)}${lab ? ': ' + esc(lab.text) : ''}"`;
    const inset = fill ? 1 : 0; // 2px surface gap between filled cells
    return `<rect class="zone ${fill ? 'cell' : ''}" ${attrs} x="${r.x + inset}" y="${r.y + inset}" width="${r.w - inset * 2}" height="${r.h - inset * 2}" ${fill ? `style="fill:${fill}" rx="3"` : ''}/>
      ${lab ? `<text x="${cx}" y="${cy - (lab.sub ? 7 : 0)}" fill="${ink}" style="fill:${ink}">${esc(lab.text)}</text>` : ''}
      ${lab?.sub ? `<text x="${cx}" y="${cy + 9}" style="fill:${ink};font-size:10px;font-weight:500;opacity:.85">${esc(lab.sub)}</text>` : ''}`;
  }).join('');
  return `<svg class="court ${o.className || ''}" viewBox="${COURT_VIEWBOX}" ${o.title ? `role="group" aria-label="${esc(o.title)}"` : ''}>
    <defs><pattern id="net" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 0L4 4M4 0L0 4" stroke="var(--court-line)" stroke-width=".6" opacity=".6"/></pattern></defs>
    <rect x="${PAD}" y="${PAD + NET_H}" width="${W}" height="${L}" fill="${o.fills ? 'var(--surface-2)' : 'var(--court)'}" rx="2"/>
    ${o.fills ? zones + lines(true) : lines() + zones}
  </svg>`;
}

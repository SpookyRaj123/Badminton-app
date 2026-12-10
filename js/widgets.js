// Stat cards shared by the dashboard and the match summary.
import { hbars, segmentedBar, tableView, legend, heatColor, heatRamp, tipRow } from './charts.js';
import { courtSVG } from './court.js';
import { esc, pct } from './ui.js';

const C1 = 'var(--series-1)';
const C2 = 'var(--series-2)';
const C3 = 'var(--series-3)';
const card = (title, sub, body) =>
  `<section class="card"><h3>${esc(title)}</h3>${sub ? `<p class="muted small">${sub}</p>` : ''}${body}</section>`;
const rateText = (x) => (x.n ? `${pct(x.rate)}` : '—');
const nText = (x) => `${x.won}/${x.n}`;

export function tiles(ov, { showMatches = true } = {}) {
  const t = (lbl, val, sub) => `<div class="tile"><div class="lbl">${esc(lbl)}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  return `<div class="tiles">
    ${t('Points won', pct(ov.winRate), `${ov.won} of ${ov.rallies} rallies`)}
    ${showMatches ? t('Matches', `${ov.matchWins}–${ov.matches - ov.matchWins}`, 'won–lost') : ''}
    ${t('My winners', ov.winners, `vs ${ov.oppWinners} conceded`)}
    ${t('My unforced errors', ov.unforced, ov.partnerErrors ? `+ ${ov.partnerErrors} partner errors` : `${ov.forced} forced errors`)}
  </div>`;
}

function rateBars(rows, aria) {
  return hbars(
    rows.map((r) => ({
      label: r.label,
      segments: [{ value: r.n ? r.rate : 0, color: C1 }],
      display: r.n ? `${pct(r.rate)}` : 'no data',
      tip: tipRow(rateText(r), `${r.label} · won ${nText(r)}`, C1),
    })),
    { max: 1, ariaLabel: aria }
  );
}

export function serveReceiveCard(sr) {
  const rows = [
    { label: 'On my serve', ...sr.serve },
    { label: 'On receive', ...sr.receive },
  ];
  return card(
    'Points won: serve vs receive',
    'Share of rallies won, by who served.',
    rateBars(rows, 'Points won on serve versus receive') +
      tableView(['Situation', 'Won', 'Rallies', 'Win %'], rows.map((r) => [r.label, r.won, r.n, rateText(r)]))
  );
}

export function unforcedCard(ue) {
  const hasPartner = ue.some((u) => u.partner > 0);
  const rows = [...ue].sort((a, b) => b.me + b.partner - (a.me + a.partner)).filter((u) => u.me + u.partner > 0);
  if (!rows.length) return card('Unforced errors by shot', '', '<p class="muted">No unforced errors logged in this range.</p>');
  const chart = hbars(
    rows.map((u) => ({
      label: u.label,
      segments: [
        { value: u.me, color: C2 },
        ...(hasPartner ? [{ value: u.partner, color: C3 }] : []),
      ],
      display: String(u.me + (hasPartner ? u.partner : 0)),
      tip: tipRow(u.me, `${u.label} · my unforced errors`, C2) + (hasPartner ? tipRow(u.partner, 'partner', C3) : ''),
    })),
    { ariaLabel: 'Unforced errors by shot type' }
  );
  return card(
    'Unforced errors by shot',
    'Errors on your side with no pressure from the opponent.',
    (hasPartner ? legend([{ label: 'Me', color: C2 }, { label: 'Partner', color: C3 }]) : '') +
      chart +
      tableView(hasPartner ? ['Shot', 'Me', 'Partner'] : ['Shot', 'Unforced errors'], rows.map((u) => (hasPartner ? [u.label, u.me, u.partner] : [u.label, u.me])))
  );
}

export function heatmapCard(zones, title = 'Where I lose points') {
  const max = Math.max(1, ...zones.map((z) => z.lost));
  const fills = {};
  const labels = {};
  const tips = {};
  for (const z of zones) {
    const c = heatColor(z.lost / max);
    fills[z.key] = c.fill;
    labels[z.key] = { text: String(z.lost), sub: z.lost ? pct(z.share) + ' of lost' : '', ink: c.ink };
    tips[z.key] = `<div class="muted small">${esc(z.label)}</div>` + tipRow(`${z.lost} lost`, `of ${z.n} rallies (${pct(z.lossRate)})`) + tipRow(z.unforced, 'unforced errors') + tipRow(z.beaten, 'beaten by a winner');
  }
  const [lo, hi] = heatRamp();
  return card(
    title,
    'Your half, facing the net. Number = points lost in that zone.',
    `<div style="max-width:300px;margin:0 auto">${courtSVG({ fills, labels, tips, className: 'heat', title: 'Points lost by court zone' })}</div>
     <div class="heat-scale"><span>0</span><div class="bar" style="background:linear-gradient(90deg, ${lo}, ${hi})"></div><span>${max} lost</span></div>` +
      tableView(['Zone', 'Lost', 'Rallies', 'Loss %', 'Unforced'], zones.map((z) => [z.label, z.lost, z.n, pct(z.lossRate), z.unforced]))
  );
}

export function lengthCard(rows) {
  return card(
    'Win rate by rally length',
    'Short 1–4 shots · medium 5–10 · long 11+.',
    rateBars(rows, 'Win rate by rally length') + tableView(['Length', 'Won', 'Rallies', 'Win %'], rows.map((r) => [r.label, r.won, r.n, rateText(r)]))
  );
}

export function clutchCard(c) {
  const rows = [
    { label: 'All rallies', ...c.overall },
    { label: 'Either on 18+', ...c.late },
    { label: 'After 3+ lost', ...c.afterStreak },
  ];
  return card(
    'Clutch',
    'Win rate late in games (either score 18+) and right after losing 3+ points in a row, against your overall rate.',
    rateBars(rows, 'Clutch win rates') + tableView(['Situation', 'Won', 'Rallies', 'Win %'], rows.map((r) => [r.label, r.won, r.n, rateText(r)]))
  );
}

export function shotMixCard(mix) {
  if (!mix.total) return card('Shot mix', '', '<p class="muted">No rallies ended by your own shot yet.</p>');
  const parts = [
    { name: 'Attacking', value: mix.attacking.n, color: C1, tip: tipRow(pct(mix.attacking.share), `attacking · won ${nText(mix.attacking)}`, C1) },
    { name: 'Defensive', value: mix.defensive.n, color: C2, tip: tipRow(pct(mix.defensive.share), `defensive · won ${nText(mix.defensive)}`, C2) },
    { name: 'Serve', value: mix.serve.n, color: C3, tip: tipRow(pct(mix.serve.share), `serve · won ${nText(mix.serve)}`, C3) },
  ];
  return card(
    'Shot mix',
    `Of ${mix.total} rallies ended by your own shot (your winners and your errors).`,
    legend(parts.filter((p) => p.value).map((p) => ({ label: p.name, color: p.color }))) +
      segmentedBar(parts, { ariaLabel: 'Shot mix of rallies ended by my shots' }) +
      `<p class="small muted" style="margin-top:8px">Attacking shots won <b style="color:var(--text)">${rateText(mix.attacking)}</b> of the time · defensive <b style="color:var(--text)">${rateText(mix.defensive)}</b>.</p>
       <p class="caveat">Attacking: smash, drop, net kill, drive, push. Defensive: clear, lift, net shot, block.</p>` +
      tableView(['Kind', 'Rallies', 'Share', 'Won'], [
        ['Attacking', mix.attacking.n, pct(mix.attacking.share), nText(mix.attacking)],
        ['Defensive', mix.defensive.n, pct(mix.defensive.share), nText(mix.defensive)],
        ['Serve', mix.serve.n, pct(mix.serve.share), nText(mix.serve)],
      ])
  );
}

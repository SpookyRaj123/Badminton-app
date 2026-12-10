// "Work on this": top 3 weaknesses with the numbers behind them and drills.
import { getAll } from '../db.js';
import { prepare } from '../stats.js';
import { analyze, MIN_RALLIES, UE_WEIGHT } from '../weakness.js';
import { drillsFor } from '../drills.js';
import { loadFilter, resolve, mountFilters } from '../filters.js';
import { tableView } from '../charts.js';
import { $, esc, pct, emptyState } from '../ui.js';

const fmtScore = (x) => (x === null || x === undefined ? '—' : x.toFixed(2));

export function weaknessCard(c, i, a) {
  const { focus, drills } = drillsFor(c);
  const focusText =
    focus === 'error'
      ? 'Most of these points are your own errors, so the drills fix the shot itself.'
      : focus === 'defend'
        ? "Most of these points are the opponent's winners, so the drills train your response."
        : '';
  const width = Math.min(100, (c.rate / UE_WEIGHT) * 100);
  return `<section class="card weak-card">
    <div class="row" style="align-items:flex-start">
      <div class="rank" style="flex:none;width:30px;height:30px;border-radius:50%;background:var(--surface-3);display:grid;place-items:center;font-weight:700">${i + 1}</div>
      <div class="grow">
        <h3 style="margin:2px 0 0">${esc(c.label)}</h3>
        <div class="muted small">${esc(c.long)}</div>
      </div>
      <span class="chip">${esc(c.group)}</span>
    </div>
    <div class="numbers">
      <span>Lost <b>${c.lost}</b> of <b>${c.n}</b> (${pct(c.lossRate)})</span>
      <span><b>${c.unforced}</b> unforced · <b>${c.forced}</b> forced · <b>${c.beaten}</b> to winners</span>
    </div>
    <div class="meter" role="img" aria-label="Weighted loss ${fmtScore(c.rate)} per rally against your average ${fmtScore(a.baseline)}"><div style="width:${width}%"></div><span class="base" style="left:${Math.min(100, (a.baseline / UE_WEIGHT) * 100)}%"></span></div>
    <div class="muted small">Weighted loss <b style="color:var(--text)">${fmtScore(c.rate)}</b> per rally vs your average <b style="color:var(--text)">${fmtScore(a.baseline)}</b> (${c.vsBaseline >= 0 ? '+' : ''}${pct(c.vsBaseline / (a.baseline || 1))})</div>
    ${focusText ? `<p class="small" style="margin-top:8px">${focusText}</p>` : ''}
    ${drills.map((d) => `<div class="drill"><h4>${esc(d.name)}</h4><p>${esc(d.how)}</p><div class="dose">${esc(d.dose)}</div></div>`).join('')}
  </section>`;
}

export async function render(root) {
  const { matches, rallies } = await getAll();
  root.innerHTML = `<h1>Work on this</h1><div id="flt"></div><div id="out"></div>`;
  const f = loadFilter('work', { mode: 'singles' });
  if (f.mode === 'all') f.mode = 'singles';

  const draw = () => {
    const rs = prepare(matches, rallies, resolve(f));
    const a = analyze(rs);
    const out = $('#out', root);
    if (!a.top.length) {
      out.innerHTML = emptyState(
        `Not enough ${f.mode} data yet`,
        `A category is ranked once it has ${MIN_RALLIES}+ rallies. You have ${a.total} ${f.mode} rallies in this range. Log a couple more matches.`,
        { href: '#/new', label: 'New match' }
      );
      return;
    }
    const sorted = [...a.categories].sort((x, y) => (y.eligible - x.eligible) || y.score - x.score);
    out.innerHTML = `
      <p class="muted small">Your top ${a.top.length} ${f.mode} weaknesses from ${a.total} rallies${a.excludedPartner ? ` (${a.excludedPartner} partner errors left out)` : ''}.</p>
      ${a.top.map((c, i) => weaknessCard(c, i, a)).join('')}
      <section class="card">
        <h3>How it's scored</h3>
        <p class="muted small">Each category is scored by points lost per rally, with your unforced errors counted ${UE_WEIGHT}×. Small samples are pulled toward your average, and a category needs at least ${MIN_RALLIES} rallies to be ranked. Singles and doubles are ranked separately.</p>
        ${tableView(
          ['Category', 'Rallies', 'Lost', 'Unforced', 'Score'],
          sorted.map((c) => [c.label + (c.eligible ? '' : ` (needs ${MIN_RALLIES - c.n} more)`), c.n, c.lost, c.unforced, c.eligible ? fmtScore(c.score) : '—']),
          'All categories'
        )}
      </section>`;
  };
  mountFilters($('#flt', root), 'work', f, draw, { modes: [['singles', 'Singles'], ['doubles', 'Doubles']] });
  draw();
}

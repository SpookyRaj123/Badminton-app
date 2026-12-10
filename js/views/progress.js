// Progress: week-by-week trend of each current top weakness (plus overall points won).
import { getAll } from '../db.js';
import { prepare, won } from '../stats.js';
import { analyze, weekly, weekRange, weekStart } from '../weakness.js';
import { loadFilter, resolve, mountFilters } from '../filters.js';
import { mountLine, tableView } from '../charts.js';
import { $, esc, pct, fmtDate, emptyState } from '../ui.js';

const weekLabel = (w) => fmtDate(w, { day: 'numeric', month: 'short' });
const pctTick = (v) => Math.round(v * 100) + '%';

/** Average of the first two and last two plotted weeks: the honest "then vs now". */
function trend(values) {
  const pts = values.filter((v) => v !== null);
  if (pts.length < 3) return null;
  const k = Math.min(2, Math.floor(pts.length / 2));
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return { from: avg(pts.slice(0, k)), to: avg(pts.slice(-k)) };
}

export async function render(root) {
  const { matches, rallies } = await getAll();
  root.innerHTML = `<h1>Progress</h1><div id="flt"></div><div id="out"></div>`;
  const f = loadFilter('progress', { mode: 'singles' });
  if (f.mode === 'all') f.mode = 'singles';

  const draw = () => {
    const rs = prepare(matches, rallies, resolve(f));
    const a = analyze(rs);
    const out = $('#out', root);
    const weeks = weekRange(rs.map((r) => r.date));
    if (!a.top.length || weeks.length < 2) {
      out.innerHTML = emptyState(
        'Not enough history yet',
        weeks.length < 2
          ? `Progress needs ${f.mode} matches in at least two different weeks.`
          : `Weaknesses appear once a category has 15+ ${f.mode} rallies.`,
        { href: '#/new', label: 'New match' }
      );
      return;
    }

    // overall points won per week
    const overall = weeks.map((w) => {
      const on = rs.filter((r) => weekStart(r.date) === w);
      return { week: w, n: on.length, rate: on.length >= 5 ? on.filter(won).length / on.length : null };
    });

    const series = a.top.map((c) => ({ cat: c, data: weekly(rs, c.key) }));
    const avgLoss = rs.length ? rs.filter((r) => !won(r)).length / rs.length : 0;
    out.innerHTML = `
      <p class="muted small">Your current top ${a.top.length} ${esc(f.mode)} weaknesses, week by week. Lower is better. Weeks with fewer than 3 rallies in a category are left as gaps.</p>
      <section class="card"><h3>Points won per week</h3><p class="muted small">All ${esc(f.mode)} rallies. Higher is better.</p><div id="ch-overall"></div>
        ${tableView(['Week', 'Rallies', 'Won %'], overall.map((o) => [weekLabel(o.week), o.n, pct(o.rate)]))}</section>
      ${series
        .map(({ cat, data }, i) => {
          const t = trend(data.map((d) => d.lossRate));
          const delta = t ? Math.round((t.to - t.from) * 100) : null;
          const deltaText =
            delta === null
              ? '<span class="muted">Not enough weeks for a trend yet</span>'
              : delta < 0
                ? `<span style="color:var(--win)">▼ ${-delta} pts</span> <span class="muted">less often lost (${pct(t.from)} → ${pct(t.to)})</span>`
                : delta > 0
                  ? `<span style="color:#ff8a8a">▲ ${delta} pts</span> <span class="muted">more often lost (${pct(t.from)} → ${pct(t.to)})</span>`
                  : '<span class="muted">No change</span>';
          return `<section class="card">
            <div class="row spread"><h3>${i + 1}. ${esc(cat.label)}</h3><span class="chip">${esc(cat.group)}</span></div>
            <p class="small">${deltaText}</p>
            <p class="caveat" style="margin:0 0 4px">Share of these rallies lost each week · grey line = your average across all rallies (${pct(avgLoss)})</p>
            <div id="ch-${i}"></div>
            ${tableView(['Week', 'Rallies', 'Lost', 'Lost %'], data.map((d) => [weekLabel(d.week), d.n, d.lost, pct(d.lossRate)]))}
          </section>`;
        })
        .join('')}`;

    const xLabels = weeks.map(weekLabel);
    mountLine($('#ch-overall', out), {
      xLabels,
      series: [{ name: 'points won', color: 'var(--series-1)', values: overall.map((o) => o.rate), notes: overall.map((o) => `${o.n} rallies`) }],
      yMin: 0,
      yMax: 1,
      yTicks: [0, 0.5, 1],
      yFormat: pctTick,
      ariaLabel: 'Points won per week',
    });
    series.forEach(({ cat, data }, i) => {
      mountLine($(`#ch-${i}`, out), {
        xLabels,
        series: [{ name: 'lost', color: 'var(--series-2)', values: data.map((d) => d.lossRate), notes: data.map((d) => `${d.lost}/${d.n} rallies`) }],
        yMin: 0,
        yMax: 1,
        yTicks: [0, 0.5, 1],
        yFormat: pctTick,
        ref: { value: avgLoss },
        ariaLabel: `Share of ${cat.label} rallies lost per week`,
      });
    });
  };
  mountFilters($('#flt', root), 'progress', f, draw, { modes: [['singles', 'Singles'], ['doubles', 'Doubles']] });
  draw();
}

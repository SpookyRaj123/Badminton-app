// Match summary: result, key numbers, momentum per game, heatmap and error breakdown.
import { getMatch, getRallies, putMatch, deleteMatch } from '../db.js';
import { overview, serveReceive, unforcedByShot, zoneLosses, byLength, clutch, shotMix, momentum, longestRuns, won } from '../stats.js';
import { tiles, serveReceiveCard, unforcedCard, heatmapCard, lengthCard, clutchCard, shotMixCard } from '../widgets.js';
import { mountLine } from '../charts.js';
import { shotLabel, zoneLabel } from '../constants.js';
import { $, esc, fmtDate, opponentText, resultBadge, toast } from '../ui.js';

export async function render(root, matchId) {
  const match = await getMatch(matchId);
  if (!match) {
    root.innerHTML = `<div class="card"><h3>Match not found</h3><a class="btn" href="#/">Home</a></div>`;
    return;
  }
  const rs = (await getRallies(matchId)).map((r) => ({ ...r, mode: match.mode, date: match.date }));
  // streak annotation for the clutch card
  let streak = 0;
  let game = null;
  for (const r of rs) {
    if (r.gameNumber !== game) (streak = 0), (game = r.gameNumber);
    r.streakBefore = streak;
    streak = won(r) ? 0 : streak + 1;
  }
  const ov = overview(rs);
  const runs = longestRuns(rs);
  const mom = momentum(rs);
  const result =
    match.status !== 'complete' ? 'In progress' : match.winner === 'me' ? 'Won' : match.winner === 'opponent' ? 'Lost' : 'Ended';

  // Biggest leak in this match: the shot+zone pair that cost the most points.
  const leaks = new Map();
  for (const r of rs.filter((x) => !won(x))) {
    const k = `${r.finalShot}|${r.zone}`;
    leaks.set(k, (leaks.get(k) || 0) + (r.endType === 'unforced' ? 1.5 : 1));
  }
  const topLeak = [...leaks.entries()].sort((a, b) => b[1] - a[1])[0];

  root.innerHTML = `
    <a href="#/" class="muted small">← Home</a>
    <div class="row spread" style="align-items:flex-start"><h1>${esc(opponentText(match))}</h1>${resultBadge(match)}</div>
    <p class="muted">${esc(fmtDate(match.date))} · ${match.mode === 'doubles' ? 'Doubles' : 'Singles'}${match.endedEarly ? ' · ended early' : ''}</p>
    <section class="card">
      <div class="muted small">${result}</div>
      <div class="hero tnum games-hero">${(match.games || []).length ? match.games.map((g) => `<span class="${g.me > g.opp ? 'gw' : ''}">${g.me}–${g.opp}</span>`).join('') : '0–0'}</div>
      <p class="muted small" style="margin-top:8px">Longest run: you ${runs.me} · them ${runs.opponent}${
        topLeak ? ` · Biggest leak: <b style="color:var(--text)">${esc(shotLabel(topLeak[0].split('|')[0]))} from ${esc(zoneLabel(topLeak[0].split('|')[1]).toLowerCase())}</b>` : ''
      }</p>
    </section>
    ${rs.length ? tiles(ov, { showMatches: false }) : '<p class="muted">No rallies logged for this match.</p>'}
    ${mom.length ? `<section class="card"><h3>Momentum</h3><p class="muted small">Your lead (+) or deficit (−) through each game.</p><div id="mom"></div></section>` : ''}
    ${
      rs.length
        ? [heatmapCard(zoneLosses(rs)), unforcedCard(unforcedByShot(rs)), serveReceiveCard(serveReceive(rs)), lengthCard(byLength(rs)), clutchCard(clutch(rs)), shotMixCard(shotMix(rs))].join('')
        : ''
    }
    <section class="card">
      <label class="field"><span>Notes</span><textarea id="notes" maxlength="2000">${esc(match.notes || '')}</textarea></label>
      <button class="btn" id="save-notes">Save notes</button>
    </section>
    <div class="row wrap">
      <a class="btn" href="#/log/${esc(match.id)}">${match.status === 'complete' ? 'Fix rallies' : 'Resume logging'}</a>
      <button class="btn danger" id="del">Delete match</button>
    </div>`;

  if (mom.length) {
    const box = $('#mom', root);
    const maxAbs = Math.max(3, ...mom.flatMap((g) => g.points.map((p) => Math.abs(p.lead))));
    const lim = Math.ceil(maxAbs / 3) * 3;
    box.innerHTML = mom.map((g) => `<div class="small muted" style="margin-top:6px">Game ${g.game} · ${g.points.at(-1).me}–${g.points.at(-1).opp}</div><div data-g="${g.game}"></div>`).join('');
    for (const g of mom) {
      mountLine(box.querySelector(`[data-g="${g.game}"]`), {
        height: 120,
        xLabels: g.points.map((p) => (p.i === 0 ? 'Start' : `${p.me}–${p.opp}`)),
        series: [{ name: 'lead', color: 'var(--series-1)', values: g.points.map((p) => p.lead) }],
        yMin: -lim,
        yMax: lim,
        yTicks: [-lim, 0, lim],
        yFormat: (v) => (v > 0 ? '+' + v : String(v)),
        zero: true,
        ariaLabel: `Score lead through game ${g.game}`,
      });
    }
  }

  $('#save-notes', root).addEventListener('click', async () => {
    match.notes = $('#notes', root).value.trim();
    await putMatch(match);
    toast('Notes saved');
  });
  $('#del', root).addEventListener('click', async () => {
    if (!confirm('Delete this match and all its rallies? This cannot be undone.')) return;
    await deleteMatch(match.id);
    location.hash = '#/';
  });
}

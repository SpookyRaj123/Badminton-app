import { getAll } from '../db.js';
import { prepare } from '../stats.js';
import { analyze, MIN_RALLIES } from '../weakness.js';
import { esc, pct, fmtDate, opponentText, gamesText, resultBadge, emptyState } from '../ui.js';

export async function render(root) {
  const { matches, rallies } = await getAll();
  const live = matches.filter((m) => m.status !== 'complete');
  const done = matches.filter((m) => m.status === 'complete');
  const countBy = rallies.reduce((acc, r) => ((acc[r.matchId] = (acc[r.matchId] || 0) + 1), acc), {});
  const wins = done.filter((m) => m.winner === 'me').length;

  const item = (m) => `
    <li><a href="${m.status === 'complete' ? '#/match/' : '#/log/'}${esc(m.id)}">
      ${resultBadge(m)}
      <div class="meta">
        <div class="opp">${esc(opponentText(m))}</div>
        <div class="sub">${esc(fmtDate(m.date))} · <span class="chip">${m.mode === 'doubles' ? 'Doubles' : 'Singles'}</span> · ${countBy[m.id] || 0} rallies</div>
      </div>
      <div class="tnum small">${esc(gamesText(m.games)) || '<span class="muted">0–0</span>'}</div>
    </a></li>`;

  // Top-3 weaknesses: singles first (main game); fall back to doubles if singles has too little data.
  let mode = 'singles';
  let a = analyze(prepare(matches, rallies, { mode }));
  if (!a.top.length) {
    const d = analyze(prepare(matches, rallies, { mode: 'doubles' }));
    if (d.top.length) (a = d), (mode = 'doubles');
  }
  const weak = a.top.length
    ? `<h2>Top weaknesses <span class="chip">${mode}</span></h2>
       <div class="card"><ol class="weak-list">${a.top
         .map(
           (c, i) => `<li><span class="rank">${i + 1}</span><div class="grow"><b>${esc(c.label)}</b>
              <div class="muted small">Lost ${c.lost}/${c.n} (${pct(c.lossRate)}) · ${c.unforced} unforced</div></div></li>`
         )
         .join('')}</ol>
         <a class="btn block" href="#/work">See drills →</a></div>`
    : rallies.length
      ? `<h2>Top weaknesses</h2><p class="muted small card">Ranking starts once a category has ${MIN_RALLIES}+ rallies. Keep logging.</p>`
      : '';

  root.innerHTML = `
    <div class="row spread"><h1>Shuttle Stats</h1>${done.length ? `<span class="muted small">${wins}–${done.length - wins} W–L</span>` : ''}</div>
    <a class="btn primary big block" href="#/new">+ New match</a>
    <a class="btn block home-replay" href="lab/replay.html"><span aria-hidden="true">🎥</span> 3D replay from a video <span class="chip">beta</span></a>
    ${live.length ? `<h2>In progress</h2><div class="card" style="padding:4px 12px"><ul class="match-list">${live.map(item).join('')}</ul></div>` : ''}
    ${weak}
    <h2>Past matches</h2>
    ${
      done.length
        ? `<div class="card" style="padding:4px 12px"><ul class="match-list">${done.map(item).join('')}</ul></div>`
        : emptyState('No matches yet', 'Log your first match rally by rally — your stats and training plan build up from there.')
    }`;
}

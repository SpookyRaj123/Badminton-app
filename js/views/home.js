import { getAll } from '../db.js';
import { esc, fmtDate, opponentText, gamesText, resultBadge, emptyState } from '../ui.js';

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

  root.innerHTML = `
    <div class="row spread"><h1>Shuttle Stats</h1>${done.length ? `<span class="muted small">${wins}–${done.length - wins} W–L</span>` : ''}</div>
    <a class="btn primary big block" href="#/new">+ New match</a>
    ${live.length ? `<h2>In progress</h2><div class="card" style="padding:4px 12px"><ul class="match-list">${live.map(item).join('')}</ul></div>` : ''}
    <section id="home-weak"></section>
    <h2>Past matches</h2>
    ${
      done.length
        ? `<div class="card" style="padding:4px 12px"><ul class="match-list">${done.map(item).join('')}</ul></div>`
        : emptyState('No matches yet', 'Log your first match rally by rally — your stats and training plan build up from there.')
    }`;
  return { matches, rallies };
}

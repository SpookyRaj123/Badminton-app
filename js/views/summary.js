import { getMatch, getRallies, putMatch, deleteMatch } from '../db.js';
import { $, esc, fmtDate, opponentText, gamesText, resultBadge, toast } from '../ui.js';

export async function render(root, matchId) {
  const match = await getMatch(matchId);
  if (!match) {
    root.innerHTML = `<div class="card"><h3>Match not found</h3><a class="btn" href="#/">Home</a></div>`;
    return;
  }
  const rallies = await getRallies(matchId);
  const won = rallies.filter((r) => r.pointWinner === 'me').length;
  root.innerHTML = `
    <a href="#/" class="muted small">← Home</a>
    <div class="row spread"><h1>${esc(opponentText(match))}</h1>${resultBadge(match)}</div>
    <p class="muted">${esc(fmtDate(match.date))} · ${match.mode === 'doubles' ? 'Doubles' : 'Singles'} · <span class="tnum">${esc(gamesText(match.games))}</span></p>
    <div class="tiles">
      <div class="tile"><div class="lbl">Points won</div><div class="val">${won}/${rallies.length}</div></div>
    </div>
    <div id="summary-body"></div>
    <div class="card">
      <label class="field"><span>Notes</span><textarea id="notes" maxlength="2000">${esc(match.notes || '')}</textarea></label>
      <button class="btn" id="save-notes">Save notes</button>
    </div>
    <div class="row wrap">
      <a class="btn" href="#/log/${esc(match.id)}">${match.status === 'complete' ? 'Edit rallies' : 'Resume logging'}</a>
      <button class="btn danger" id="del">Delete match</button>
    </div>`;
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
  return { match, rallies };
}

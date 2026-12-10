// Quick logger: zone -> shot -> outcome. Three taps per rally.
import { getMatch, getRallies, addRally, deleteRally, putMatch, uid, getPref, setPref } from '../db.js';
import { computeMatchState, finalGames, matchResult } from '../scoring.js';
import { SHOTS, OUTCOMES, LENGTHS, SIDES, shotLabel, zoneLabel } from '../constants.js';
import { courtSVG } from '../court.js';
import { $, $$, esc, toast, haptic } from '../ui.js';

export async function render(root, matchId) {
  let match = await getMatch(matchId);
  if (!match) {
    root.innerHTML = `<div class="card"><h3>Match not found</h3><a class="btn" href="#/">Home</a></div>`;
    return;
  }
  let rallies = await getRallies(matchId);
  const doubles = match.mode === 'doubles';
  const sel = { zone: null, shot: null };
  let side = getPref('side', 'forehand');
  let length = getPref('length', 'medium');
  let busy = false;
  let lastMsg = '';

  const oppName = (match.opponents || []).filter(Boolean).join(' & ') || 'Opp';
  const meName = doubles ? (match.partner ? 'Us' : 'My side') : 'Me';

  root.innerHTML = `
    <div class="logger">
      <div class="scorebar" aria-live="polite">
        <div class="who" style="grid-column:1/3">${esc(meName)}</div>
        <div></div>
        <div class="who" style="grid-column:4/6">${esc(oppName)}</div>
        <div class="games"><span class="muted">Games</span><br><b id="g-me">0</b></div>
        <div id="me-box"><div class="pts" id="s-me">0</div></div>
        <div class="dash">–</div>
        <div id="opp-box"><div class="pts" id="s-opp">0</div></div>
        <div class="games"><span class="muted">Games</span><br><b id="g-opp">0</b></div>
      </div>
      <div class="status-line"><span id="st-left"></span><span id="st-right"></span></div>

      <div class="court-wrap">
        <div class="grow" id="court-slot"></div>
        <div class="toggles">
          <div class="seg" role="group" aria-label="Forehand or backhand" id="side-seg">
            ${SIDES.map((s) => `<button type="button" data-side="${s.key}">${s.short}</button>`).join('')}
          </div>
          <div class="seg" role="group" aria-label="Rally length" id="len-seg">
            ${LENGTHS.map((l) => `<button type="button" data-len="${l.key}" title="${l.range} shots">${l.label[0]}<small class="muted">${l.range}</small></button>`).join('')}
          </div>
        </div>
      </div>

      <div class="shots" role="group" aria-label="Final shot">
        ${SHOTS.map((s) => `<button type="button" data-shot="${s.key}" aria-pressed="false">${s.label}</button>`).join('')}
      </div>

      <div class="hint" id="hint" aria-live="polite"></div>

      <div class="outcomes" role="group" aria-label="Outcome">
        <div class="grp"><span>I won the point</span></div>
        ${OUTCOMES.slice(0, 3).map((o) => `<button type="button" class="won" data-out="${o.key}">${o.label}</button>`).join('')}
        <div class="grp"><span>I lost the point</span></div>
        ${OUTCOMES.slice(3).map((o) => `<button type="button" class="lost" data-out="${o.key}">${o.label}</button>`).join('')}
      </div>

      <div class="logger-actions">
        <button class="btn" id="undo" type="button">↶ Undo</button>
        <button class="btn" id="end" type="button">End match</button>
        <a class="btn" href="#/">Exit</a>
      </div>
    </div>`;

  const courtSlot = $('#court-slot', root);

  function drawCourt() {
    courtSlot.innerHTML = courtSVG({ interactive: true, selected: sel.zone, title: 'Tap the zone on your half where the rally ended' });
  }

  function update() {
    const st = computeMatchState(match, rallies);
    $('#s-me', root).textContent = st.score.me;
    $('#s-opp', root).textContent = st.score.opp;
    $('#g-me', root).textContent = st.gamesWon.me;
    $('#g-opp', root).textContent = st.gamesWon.opponent;
    $('#me-box', root).classList.toggle('serving', st.server === 'me' && !st.isComplete);
    $('#opp-box', root).classList.toggle('serving', st.server === 'opponent' && !st.isComplete);

    const serverName = st.server === 'me' ? meName : oppName;
    $('#st-left', root).textContent = st.isComplete
      ? 'Match complete'
      : `Game ${st.gameNumber} · ${serverName} serving from ${st.serviceCourt}`;
    const alerts = [];
    if (st.matchPoint) alerts.push(`Match point ${st.matchPoint === 'me' ? meName : oppName}`);
    else if (st.gamePoint) alerts.push(`Game point ${st.gamePoint === 'me' ? meName : oppName}`);
    if (st.lastEvent === 'interval') alerts.push('Interval (11)');
    if (st.lastEvent === 'change-ends') alerts.push('Interval · change ends');
    if (st.lastEvent === 'game') alerts.push('New game · change ends');
    const right = $('#st-right', root);
    right.textContent = alerts.join(' · ');
    right.className = alerts.length ? 'alert' : '';

    $$('[data-zone]', root).forEach((z) => z.setAttribute('aria-pressed', String(z.dataset.zone === sel.zone)));
    $$('[data-shot]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.shot === sel.shot)));
    $$('[data-side]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === side)));
    $$('[data-len]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.len === length)));
    $$('[data-out]', root).forEach((b) => (b.disabled = st.isComplete));
    $('#undo', root).disabled = rallies.length === 0;
    $('#end', root).textContent = st.isComplete ? 'Summary' : 'End match';

    const hint = $('#hint', root);
    hint.classList.remove('need');
    if (st.isComplete) hint.textContent = 'Match over — undo to keep logging, or view the summary.';
    else if (!sel.zone && !sel.shot) hint.textContent = lastMsg || '① Tap the zone  ② the final shot  ③ the outcome';
    else if (!sel.zone) hint.textContent = '① Tap the zone on your half';
    else if (!sel.shot) hint.textContent = `${zoneLabel(sel.zone)} · ② Tap the final shot`;
    else hint.textContent = `${zoneLabel(sel.zone)} · ${shotLabel(sel.shot)} · ③ Tap the outcome`;
    return st;
  }

  function askWhoErred() {
    return new Promise((resolve) => {
      const bd = document.createElement('div');
      bd.className = 'sheet-backdrop';
      bd.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Who made the error?">
        <h3>Who made the error?</h3>
        <div class="grid2">
          <button class="btn big" data-who="me">Me</button>
          <button class="btn big" data-who="partner">${esc(match.partner || 'Partner')}</button>
        </div>
        <button class="btn ghost block" data-who="" style="margin-top:8px">Cancel</button>
      </div>`;
      document.body.appendChild(bd);
      bd.querySelector('[data-who=me]').focus();
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-who]');
        if (!b && e.target !== bd) return;
        bd.remove();
        resolve(b ? b.dataset.who || null : null);
      });
    });
  }

  async function saveMatchFromState(st) {
    match.games = finalGames(st);
    if (st.matchWinner) {
      match.status = 'complete';
      match.winner = st.matchWinner;
    } else if (match.status === 'complete' && match.endedEarly !== true) {
      match.status = 'in-progress';
      match.winner = null;
    }
    await putMatch(match);
  }

  async function logOutcome(outKey) {
    if (busy) return;
    const out = OUTCOMES.find((o) => o.key === outKey);
    const st = computeMatchState(match, rallies);
    if (st.isComplete) return;
    if (!sel.zone || !sel.shot) {
      const hint = $('#hint', root);
      hint.textContent = !sel.zone ? 'Pick a zone on the court first' : 'Pick the final shot first';
      hint.classList.add('need');
      haptic(40);
      return;
    }
    let whoErred = null;
    const myError = out.pointWinner === 'opponent' && out.endType !== 'winner';
    if (doubles && myError) {
      whoErred = await askWhoErred();
      if (!whoErred) return;
    } else if (myError) {
      whoErred = 'me';
    }
    busy = true;
    try {
      const rally = {
        id: uid(),
        matchId: match.id,
        seq: rallies.length ? rallies[rallies.length - 1].seq + 1 : 1,
        gameNumber: st.gameNumber,
        server: st.server,
        pointWinner: out.pointWinner,
        endType: out.endType,
        finalShot: sel.shot,
        side,
        zone: sel.zone,
        rallyLength: length,
        myScore: st.score.me,
        oppScore: st.score.opp,
        whoErred,
        createdAt: new Date().toISOString(),
      };
      await addRally(rally);
      rallies.push(rally);
      sel.zone = null;
      sel.shot = null;
      haptic();
      const won = out.pointWinner === 'me';
      lastMsg = `✓ ${won ? 'Won' : 'Lost'} · ${out.label} · ${shotLabel(rally.finalShot)} (${zoneLabel(rally.zone)})`;
      const after = update();
      await saveMatchFromState(after);
      if (after.matchWinner) {
        toast(after.matchWinner === 'me' ? 'Match won! 🏆' : 'Match lost', {
          label: 'Undo',
          onClick: undo,
        });
        setTimeout(() => {
          if (location.hash === `#/log/${match.id}` && computeMatchState(match, rallies).matchWinner) {
            location.hash = `#/match/${match.id}`;
          }
        }, 1800);
      }
    } finally {
      busy = false;
    }
  }

  async function undo() {
    if (busy || !rallies.length) return;
    busy = true;
    try {
      const last = rallies.pop();
      await deleteRally(last.id);
      if (match.status === 'complete') {
        match.status = 'in-progress';
        match.winner = null;
        match.endedEarly = false;
      }
      sel.zone = last.zone;
      sel.shot = last.finalShot;
      lastMsg = '';
      const st = update();
      await saveMatchFromState(st);
      toast(`Undid last rally (${last.pointWinner === 'me' ? 'won' : 'lost'} · ${shotLabel(last.finalShot)})`);
    } finally {
      busy = false;
    }
  }

  async function endMatch() {
    const st = computeMatchState(match, rallies);
    if (st.isComplete) {
      location.hash = `#/match/${match.id}`;
      return;
    }
    if (!confirm('End this match now? Unfinished games are kept as they are.')) return;
    match.games = finalGames(st);
    match.status = 'complete';
    match.endedEarly = true;
    match.winner = matchResult(match.games);
    await putMatch(match);
    location.hash = `#/match/${match.id}`;
  }

  // ---- events ----
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-zone],[data-shot],[data-side],[data-len],[data-out]');
    if (!t) return;
    lastMsg = '';
    if (t.dataset.zone) sel.zone = t.dataset.zone;
    else if (t.dataset.shot) sel.shot = t.dataset.shot;
    else if (t.dataset.side) setPref('side', (side = t.dataset.side));
    else if (t.dataset.len) setPref('length', (length = t.dataset.len));
    else if (t.dataset.out) return void logOutcome(t.dataset.out);
    haptic(8);
    update();
  });
  root.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.zone) {
      e.preventDefault();
      e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
  $('#undo', root).addEventListener('click', undo);
  $('#end', root).addEventListener('click', endMatch);

  drawCourt();
  update();
  // Keep summaries readable in exported data even before the match finishes.
  if (!match.games?.length && rallies.length) await saveMatchFromState(computeMatchState(match, rallies));
}

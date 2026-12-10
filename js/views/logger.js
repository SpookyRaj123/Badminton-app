// Quick logger: zone -> shot -> outcome. Three taps per rally.
import { getMatch, getRallies, addRally, deleteRally, putMatch, uid, getPref, setPref } from '../db.js';
import { computeMatchState, finalGames, matchResult } from '../scoring.js';
import { SHOTS, OUTCOMES, LENGTHS, SIDES, shotLabel, zoneLabel } from '../constants.js';
import { courtSVG } from '../court.js';
import { $, $$, esc, toast, haptic, backHome } from '../ui.js';
import { mountPlayer, pickVideoFile, fileMeta, sameFile, fmtTime, playerKey, ignoreKey } from '../video.js';

// Keyboard shortcuts (laptop logging from video). Zones follow the court grid.
const ZONE_KEYS = { q: 'front-left', w: 'front-right', a: 'mid-left', s: 'mid-right', z: 'back-left', x: 'back-right' };
const SHOT_KEYS = { v: 'serve', c: 'clear', d: 'drop', m: 'smash', n: 'net-shot', k: 'net-kill', l: 'lift', r: 'drive', p: 'push', b: 'block' };
const LEN_KEYS = { 7: 'short', 8: 'medium', 9: 'long' };
const keyFor = (map, value) => Object.keys(map).find((k) => map[k] === value);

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
  // video state
  let videoMode = !!match.video || match.source === 'video';
  let player = null;
  let markTime = null; // video time when this rally was first tapped
  let autoPaused = false;
  let autoPause = getPref('autoPause', true);

  const oppName = (match.opponents || []).filter(Boolean).join(' & ') || 'Opp';
  const meName = doubles ? (match.partner ? 'Us' : 'My side') : 'Me';

  root.innerHTML = `
    <div class="logger-layout">
    <section id="video-pane" hidden></section>
    <div class="logger">
      <div class="status-line">${backHome()}<span id="st-left"></span><span id="st-right"></span>
        <button type="button" class="help-btn" id="help" aria-label="What do these buttons mean?" title="What do these mean? (?)">?</button></div>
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

      <div class="court-wrap">
        <div class="grow" id="court-slot"></div>
        <div class="toggles">
          <div class="tg-label" id="side-label">Final shot side</div>
          <div class="seg" role="group" aria-labelledby="side-label" id="side-seg">
            ${SIDES.map((s) => `<button type="button" data-side="${s.key}">${s.label}</button>`).join('')}
          </div>
          <div class="tg-label" id="len-label">Rally length</div>
          <div class="seg" role="group" aria-labelledby="len-label" id="len-seg">
            ${LENGTHS.map((l) => `<button type="button" data-len="${l.key}" aria-label="${l.label}, ${l.range} shots">${l.label}<small class="muted">${l.range} shots</small></button>`).join('')}
          </div>
        </div>
      </div>

      <div class="shots" role="group" aria-label="Final shot">
        ${SHOTS.map((s) => `<button type="button" data-shot="${s.key}" aria-pressed="false">${s.label}<kbd>${keyFor(SHOT_KEYS, s.key)}</kbd></button>`).join('')}
      </div>

      <div class="hint" id="hint" aria-live="polite"></div>

      <div class="outcomes" role="group" aria-label="Outcome">
        <div class="grp"><span>I won the point</span></div>
        ${OUTCOMES.slice(0, 3).map((o, i) => `<button type="button" class="won" data-out="${o.key}">${o.label}<kbd>${i + 1}</kbd></button>`).join('')}
        <div class="grp"><span>I lost the point</span></div>
        ${OUTCOMES.slice(3).map((o, i) => `<button type="button" class="lost" data-out="${o.key}">${o.label}<kbd>${i + 4}</kbd></button>`).join('')}
      </div>

      <div class="logger-actions">
        <button class="btn" id="undo" type="button">↶ Undo</button>
        <button class="btn" id="end" type="button">End match</button>
        <button class="btn" id="vid-toggle" type="button">🎬 Video</button>
      </div>
    </div>
    </div>`;

  const courtSlot = $('#court-slot', root);
  const pane = $('#video-pane', root);
  const layout = $('.logger-layout', root);

  const SHORTCUTS = `<details class="shortcuts"><summary>Keyboard shortcuts</summary>
    <table><tbody>
      <tr><td>Space</td><td>Play / pause</td></tr>
      <tr><td>← →</td><td>∓1 s (Shift: 5 s)</td></tr>
      <tr><td>, .</td><td>Frame back / forward</td></tr>
      <tr><td>[ ]</td><td>Slower / faster</td></tr>
      <tr><td>Q W / A S / Z X</td><td>Zone: front, mid, back (left / right)</td></tr>
      <tr><td>Letter on shot</td><td>Shot (V serve, C clear, D drop, M smash, N net, K kill, L lift, R drive, P push, B block)</td></tr>
      <tr><td>1–3 · 4–6</td><td>Won / lost outcome</td></tr>
      <tr><td>F</td><td>Toggle forehand / backhand</td></tr>
      <tr><td>7 8 9</td><td>Short / medium / long rally</td></tr>
      <tr><td>U or Backspace</td><td>Undo</td></tr>
      <tr><td>?</td><td>What the buttons mean</td></tr>
    </tbody></table></details>`;

  function showVideoPane() {
    videoMode = true;
    pane.hidden = false;
    layout.classList.add('with-video');
    root.classList.add('wide');
    if (player) return;
    const known = match.video;
    pane.innerHTML = `<div class="card video-pick">
      <h3>${known ? 'Continue from the video' : 'Log from a video'}</h3>
      <p class="muted small">${
        known
          ? `Select <b>${esc(known.name)}</b> again to carry on${match.videoPos ? ` from ${fmtTime(match.videoPos)}` : ''}. The video stays on your device.`
          : 'Pick a match video from your device. It plays here while you log, and each rally is stamped with its time so you can rewatch it from the match summary. The video stays on your device.'
      }</p>
      <button class="btn primary block" type="button" id="vid-pick">Choose video file</button>
      ${SHORTCUTS}
    </div>`;
    $('#vid-pick', pane).addEventListener('click', chooseVideo);
    update();
  }

  function hideVideoPane() {
    if (player) {
      player.destroy();
      player = null;
    }
    videoMode = false;
    pane.hidden = true;
    pane.innerHTML = '';
    layout.classList.remove('with-video');
    root.classList.remove('wide');
    if ($('#vid-toggle', root)) update();
  }

  async function chooseVideo() {
    const file = await pickVideoFile();
    if (!file) return;
    if (match.video && !sameFile(match.video, file) &&
        !confirm(`This isn't the file you used before (${match.video.name}). Timestamps from earlier rallies may not line up. Use it anyway?`)) return;
    const startAt = match.video && sameFile(match.video, file) ? match.videoPos || 0 : 0;
    match.video = fileMeta(file);
    match.source = 'video';
    await putMatch(match);
    player = mountPlayer(pane, file, {
      startAt,
      extraTools: `<label class="small muted autopause"><input type="checkbox" id="vid-autopause" ${autoPause ? 'checked' : ''}> Pause while tagging</label>`,
    });
    pane.insertAdjacentHTML('beforeend', SHORTCUTS);
    $('#vid-autopause', pane).addEventListener('change', (e) => setPref('autoPause', (autoPause = e.target.checked)));
    player.video.addEventListener('loadedmetadata', () => {
      match.video.duration = player.video.duration;
      putMatch(match);
    });
    player.video.addEventListener('pause', () => {
      match.videoPos = player.video.currentTime;
      putMatch(match);
    });
    player.video.addEventListener('error', () => toast("This browser can't play that video format. Try an MP4 (H.264) file."));
  }

  /** First tap of a rally: remember the video time, and optionally pause to tag. */
  function markRally() {
    if (!player || markTime !== null) return;
    markTime = player.video.currentTime;
    if (autoPause && !player.video.paused) {
      player.video.pause();
      autoPaused = true;
    }
  }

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
    $('#vid-toggle', root).textContent = videoMode ? 'Hide video' : '🎬 Video';

    const hint = $('#hint', root);
    hint.classList.remove('need');
    if (st.isComplete) hint.textContent = 'Match over — undo to keep logging, or view the summary.';
    else if (!sel.zone && !sel.shot) hint.textContent = lastMsg || '① Tap the zone  ② the final shot  ③ the outcome';
    else if (!sel.zone) hint.textContent = '① Tap the zone on your half';
    else if (!sel.shot) hint.textContent = `${zoneLabel(sel.zone)} · ② Tap the final shot`;
    else hint.textContent = `${zoneLabel(sel.zone)} · ${shotLabel(sel.shot)} · ③ Tap the outcome`;
    return st;
  }

  function showHelp() {
    if (document.querySelector('.sheet-backdrop')) return;
    const bd = document.createElement('div');
    bd.className = 'sheet-backdrop';
    const row = (term, text) => `<dt>${term}</dt><dd>${text}</dd>`;
    bd.innerHTML = `<div class="sheet help-sheet" role="dialog" aria-modal="true" aria-labelledby="help-title">
      <h3 id="help-title">What the buttons mean</h3>
      <p class="muted small">Log each rally in three taps: zone, final shot, outcome. Then check the two toggles.</p>
      <dl>
        ${row('Zone (court)', 'Where <b>you</b> were on your half of the court when the rally ended, as you face the net. Front = near the net, back = near the back line.')}
        ${row('Final shot', 'The <b>last shot of the rally</b>. That\'s the shot that won the point, or the one that went out or into the net. It can be yours or your opponent\'s.')}
        ${row('Forehand / Backhand', 'The side you played the final shot on, or tried to. <b>Forehand</b> = your racket side. <b>Backhand</b> = across your body, the non-racket side. It stays set until you change it.')}
        ${row('Rally length', 'How many shots the rally had, <b>counting the serve</b>. <b>Short</b> = 1–4 shots, <b>Medium</b> = 5–10, <b>Long</b> = 11 or more. It stays set until you change it.')}
      </dl>
      <h4>Outcome: I won the point</h4>
      <dl>
        ${row('My winner', 'Your shot won the point outright. They didn\'t get it back.')}
        ${row('Opp forced err', 'You put them under pressure and they made an error.')}
        ${row('Opp error', 'They missed with no pressure from you (an unforced error).')}
      </dl>
      <h4>Outcome: I lost the point</h4>
      <dl>
        ${row('Opp winner', 'Their shot won the point outright. You couldn\'t get it back.')}
        ${row('My forced err', 'You made an error because their shot put you under pressure.')}
        ${row('My error', 'You missed with no pressure (an unforced error). These count 1.5× in your weaknesses.')}
      </dl>
      ${doubles ? '<p class="muted small">Doubles: when your side makes an error, you\'ll be asked whether it was you or your partner.</p>' : ''}
      <button class="btn primary block" type="button" data-close>Got it</button>
    </div>`;
    const close = () => {
      bd.remove();
      document.removeEventListener('keydown', onEsc);
      $('#help', root)?.focus();
    };
    const onEsc = (e) => e.key === 'Escape' && close();
    bd.addEventListener('click', (e) => (e.target === bd || e.target.closest('[data-close]')) && close());
    document.addEventListener('keydown', onEsc);
    document.body.appendChild(bd);
    const sheet = bd.querySelector('.help-sheet');
    sheet.tabIndex = -1;
    sheet.focus({ preventScroll: true });
    sheet.scrollTop = 0;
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
      if (player) {
        rally.videoTime = Math.round((markTime ?? player.video.currentTime) * 100) / 100;
        match.videoPos = player.video.currentTime;
      }
      await addRally(rally);
      rallies.push(rally);
      sel.zone = null;
      sel.shot = null;
      markTime = null;
      haptic();
      const won = out.pointWinner === 'me';
      lastMsg = `✓ ${won ? 'Won' : 'Lost'} · ${out.label} · ${shotLabel(rally.finalShot)} (${zoneLabel(rally.zone)})`;
      const after = update();
      // Resume the video we paused for tagging (unless the match just ended).
      if (autoPaused && player && !after.isComplete) player.video.play().catch(() => {});
      autoPaused = false;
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
      markTime = typeof last.videoTime === 'number' ? last.videoTime : null;
      if (player && markTime !== null) {
        player.video.pause();
        player.seek(markTime);
      }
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
  // Handlers live on this view's own elements (not on the shared #view container),
  // so re-opening the logger never stacks a second set of listeners.
  function select(kind, value) {
    lastMsg = '';
    if (kind === 'zone' || kind === 'shot') markRally();
    if (kind === 'zone') sel.zone = value;
    else if (kind === 'shot') sel.shot = value;
    else if (kind === 'side') setPref('side', (side = value));
    else if (kind === 'len') setPref('length', (length = value));
    haptic(8);
    update();
  }
  layout.addEventListener('click', (e) => {
    const t = e.target.closest('[data-zone],[data-shot],[data-side],[data-len],[data-out]');
    if (!t) return;
    if (t.dataset.out) return void logOutcome(t.dataset.out);
    if (t.dataset.zone) select('zone', t.dataset.zone);
    else if (t.dataset.shot) select('shot', t.dataset.shot);
    else if (t.dataset.side) select('side', t.dataset.side);
    else if (t.dataset.len) select('len', t.dataset.len);
  });
  layout.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.zone) {
      e.preventDefault();
      e.stopPropagation();
      select('zone', e.target.dataset.zone);
    }
  });
  const onKey = (e) => {
    if (ignoreKey(e) || document.querySelector('.sheet-backdrop')) return;
    // Space on a focused button/zone activates it; don't also toggle the video.
    if (e.key === ' ' && e.target.closest?.('button,[data-zone],summary,label')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    let used = playerKey(player, e);
    if (!used && ZONE_KEYS[k]) select('zone', ZONE_KEYS[k]), (used = true);
    else if (!used && SHOT_KEYS[k]) select('shot', SHOT_KEYS[k]), (used = true);
    else if (!used && LEN_KEYS[k]) select('len', LEN_KEYS[k]), (used = true);
    else if (!used && k === 'f') select('side', side === 'forehand' ? 'backhand' : 'forehand'), (used = true);
    else if (!used && /^[1-6]$/.test(k)) logOutcome(OUTCOMES[Number(k) - 1].key), (used = true);
    else if (!used && (k === 'u' || k === 'Backspace')) undo(), (used = true);
    else if (!used && k === '?') showHelp(), (used = true);
    if (used) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  $('#undo', root).addEventListener('click', undo);
  $('#help', root).addEventListener('click', showHelp);
  $('#end', root).addEventListener('click', endMatch);
  $('#vid-toggle', root).addEventListener('click', () => (videoMode && pane.hidden === false ? hideVideoPane() : showVideoPane()));

  drawCourt();
  update();
  if (videoMode) showVideoPane();
  // Keep summaries readable in exported data even before the match finishes.
  if (!match.games?.length && rallies.length) await saveMatchFromState(computeMatchState(match, rallies));

  return () => {
    document.removeEventListener('keydown', onKey);
    if (player) {
      match.videoPos = player.video.currentTime;
      putMatch(match);
    }
    hideVideoPane();
  };
}

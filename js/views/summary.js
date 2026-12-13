// Match summary: result, key numbers, momentum per game, heatmap and error breakdown.
import { getMatch, getRallies, putMatch, deleteMatch, getTrack } from '../db.js';
import { overview, serveReceive, unforcedByShot, zoneLosses, byLength, clutch, shotMix, momentum, longestRuns, won } from '../stats.js';
import { tiles, serveReceiveCard, unforcedCard, heatmapCard, lengthCard, clutchCard, shotMixCard } from '../widgets.js';
import { mountLine } from '../charts.js';
import { shotLabel, zoneLabel, ZONES, SHOTS, OUTCOMES } from '../constants.js';
import { clipsFor, mountPlayer, pickVideoFile, sameFile, fmtTime, playerKey, ignoreKey } from '../video.js';
import { myError, myUnforced } from '../stats.js';
import { $, esc, fmtDate, opponentText, resultBadge, toast, backHome } from '../ui.js';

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
  const clips = clipsFor(rs);

  root.innerHTML = `
    ${backHome()}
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
    ${
      clips.length
        ? `<section class="card" id="clips-card"><h3>Rally clips</h3><p class="muted small">${clips.length} of ${rs.length} rallies have video timestamps. Tap a zone on the heatmap below to see its rallies.</p><div id="clips"></div></section>`
        : ''
    }
    ${mom.length ? `<section class="card"><h3>Momentum</h3><p class="muted small">Your lead (+) or deficit (−) through each game.</p><div id="mom"></div></section>` : ''}
    ${
      rs.length
        ? [heatmapCard(zoneLosses(rs)), unforcedCard(unforcedByShot(rs)), serveReceiveCard(serveReceive(rs)), lengthCard(byLength(rs)), clutchCard(clutch(rs)), shotMixCard(shotMix(rs))].join('')
        : ''
    }
    ${
      match.mode === 'singles'
        ? `<section class="card" id="replay-card"><h3>3D replay <span class="chip">beta</span></h3>
      <p class="muted small" data-replay-text>Track both players from ${match.video ? `the match video (${esc(match.video.name)})` : 'a video of this match'}: 3D poses, movement heatmap, time in each zone and distance covered.</p>
      <a class="btn" data-replay-link href="lab/replay.html?match=${encodeURIComponent(match.id)}">Make 3D replay</a></section>`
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

  // A saved 3D replay: say so, and show the headline movement numbers.
  if (match.mode === 'singles')
    getTrack(match.id)
      .then((tr) => {
        const card = $('#replay-card', root);
        if (!tr || !card) return;
        $('[data-replay-link]', card).textContent = 'Open 3D replay';
        const s = tr.data.summary?.[tr.meIndex ?? -1];
        const ral = tr.data.shuttle?.rallies || [];
        const shots = ral.reduce((n, r) => n + r.shots.length, 0);
        const rallyText = ral.length ? ` The shuttle tracker found ${ral.length} rallies, about ${(shots / ral.length).toFixed(1)} shots each.` : '';
        $('[data-replay-text]', card).textContent =
          (s
            ? `You covered ${s.distance_m.toLocaleString()} m (${s.m_per_min} m a minute) and stood ${s.avg_depth} m from the net on average.`
            : 'Tracked from the match video. Open it to see both players in 3D, their heatmaps and distance covered.') + rallyText;
      })
      .catch(() => {});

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

  const cleanupClips = clips.length ? mountClips($('#clips', root), match, clips) : null;
  if (cleanupClips) {
    root.querySelector('.heat')?.addEventListener('click', (e) => {
      const cell = e.target.closest('[data-zone-cell]');
      if (!cell) return;
      cleanupClips.filterZone(cell.dataset.zoneCell);
      $('#clips-card', root).scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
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
  return () => cleanupClips?.destroy();
}

const OUT_FILTERS = [
  ['all', 'All rallies', () => true],
  ['won', 'Points won', (r) => r.pointWinner === 'me'],
  ['lost', 'Points lost', (r) => r.pointWinner !== 'me'],
  ['my-errors', 'My errors', myError],
  ['my-unforced', 'My unforced errors', myUnforced],
  ['opp-winners', "Opponent's winners", (r) => r.pointWinner !== 'me' && r.endType === 'winner'],
];

/** Clip browser: load the match video, filter rallies, play one or all. */
function mountClips(el, match, clips) {
  const f = { out: 'all', zone: 'all', shot: 'all' };
  let player = null;
  let queue = [];
  let current = null;

  el.innerHTML = `
    <div class="clip-player"></div>
    <button class="btn primary block" type="button" data-load>Load video${match.video ? ` (${esc(match.video.name)})` : ''}</button>
    <div class="clip-filters">
      <select aria-label="Outcome" data-f="out">${OUT_FILTERS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
      <select aria-label="Zone" data-f="zone"><option value="all">All zones</option>${ZONES.map((z) => `<option value="${z.key}">${esc(z.label)}</option>`).join('')}</select>
      <select aria-label="Shot" data-f="shot"><option value="all">All shots</option>${SHOTS.map((x) => `<option value="${x.key}">${esc(x.label)}</option>`).join('')}</select>
    </div>
    <button class="btn block" type="button" data-all>▶ Play all</button>
    <ol class="clip-list"></ol>`;
  const list = el.querySelector('.clip-list');

  const visible = () => {
    const test = OUT_FILTERS.find((o) => o[0] === f.out)[2];
    return clips.filter((c) => test(c.rally) && (f.zone === 'all' || c.rally.zone === f.zone) && (f.shot === 'all' || c.rally.finalShot === f.shot));
  };
  const outcomeLabel = (r) => (OUTCOMES.find((o) => o.pointWinner === r.pointWinner && o.endType === r.endType) || {}).label || '';

  function draw() {
    const v = visible();
    el.querySelector('[data-all]').textContent = `▶ Play all (${v.length})`;
    el.querySelector('[data-all]').disabled = !v.length;
    list.innerHTML = v.length
      ? v
          .map(
            (c) => `<li><button type="button" data-clip="${c.rally.id}" aria-current="${current === c.rally.id}">
          <span class="badge ${c.rally.pointWinner === 'me' ? 'win' : 'loss'}">${c.rally.pointWinner === 'me' ? '✓ W' : '✕ L'}</span>
          <span class="grow"><b>${esc(outcomeLabel(c.rally))}</b> · ${esc(shotLabel(c.rally.finalShot))} · ${esc(zoneLabel(c.rally.zone))}
            <span class="muted small">G${c.rally.gameNumber} ${c.rally.myScore}–${c.rally.oppScore}</span></span>
          <span class="tnum muted small">${fmtTime(c.rally.videoTime)}</span></button></li>`
          )
          .join('')
      : '<li class="muted small" style="padding:8px 0">No rallies match these filters.</li>';
  }

  function play(c, rest = []) {
    if (!player) return void loadVideo().then(() => player && play(c, rest));
    current = c.rally.id;
    queue = rest;
    draw();
    player.playClip(c.start, c.end, () => {
      const next = queue.shift();
      if (next) play(next, queue);
      else (current = null), draw();
    });
  }

  async function loadVideo() {
    const file = await pickVideoFile();
    if (!file) return;
    if (match.video && !sameFile(match.video, file) && !confirm(`This isn't the file logged with this match (${match.video.name}). Clips may not line up. Use it anyway?`)) return;
    player?.destroy();
    player = mountPlayer(el.querySelector('.clip-player'), file);
    el.querySelector('[data-load]').textContent = 'Change video';
    el.querySelector('[data-load]').classList.remove('primary');
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-load]')) return void loadVideo();
    if (e.target.closest('[data-all]')) {
      const v = visible();
      if (v.length) play(v[0], v.slice(1));
      return;
    }
    const b = e.target.closest('[data-clip]');
    if (b) play(clips.find((c) => c.rally.id === b.dataset.clip));
  });
  el.addEventListener('change', (e) => {
    const s = e.target.closest('[data-f]');
    if (!s) return;
    f[s.dataset.f] = s.value;
    queue = [];
    draw();
  });
  const onKey = (e) => {
    if (ignoreKey(e) || (e.key === ' ' && e.target.closest?.('button,summary,label'))) return;
    if (playerKey(player, e)) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  draw();

  return {
    filterZone(zone) {
      f.zone = zone;
      el.querySelector('[data-f=zone]').value = zone;
      draw();
    },
    destroy() {
      document.removeEventListener('keydown', onKey);
      player?.destroy();
    },
  };
}

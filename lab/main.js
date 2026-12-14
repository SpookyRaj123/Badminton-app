// 3D replay page controller.
//   lab/replay.html               → make a replay from any video, or open a tracking file
//   lab/replay.html?match=<id>    → the replay saved with that match, or track its video now
//   lab/replay.html?data=<url>    → open a tracking file by URL (testing)
import { showReplay, attachVideo } from './replay.js';
import { markCourt } from './calib.js';
import { getMatch, getTrack, putTrack } from '../js/db.js';
import { fileMeta, sameFile, fmtTime, NO_PICTURE } from '../js/video.js';
import { esc, fmtDate, opponentText } from '../js/ui.js';

const $ = (s) => document.querySelector(s);
// The tracker (and the 15 MB pose engine) only loads when someone tracks a video.
const tracker = () => import('./tracker.js');
const params = new URLSearchParams(location.search);
const SECTIONS = ['start', 'calib', 'setup', 'progress', 'who', 'app'];
const show = (id) => SECTIONS.forEach((s) => ($('#' + s).hidden = s !== id));

let match = null, track = null, videoFile = null, current = null;

async function init() {
  if (params.get('data')) {
    const res = await fetch(params.get('data'));
    return open(await res.json());
  }
  const id = params.get('match');
  if (id) {
    match = await getMatch(id);
    if (!match) {
      $('#start').innerHTML = `<h2>Match not found</h2><p><a class="btn" href="../index.html">Back to the app</a></p>`;
      return show('start');
    }
    $('#back').href = `../index.html#/match/${encodeURIComponent(id)}`;
    $('#back').textContent = '← Match';
    $('#matchLine').hidden = false;
    $('#matchLine').textContent = `${opponentText(match)} · ${fmtDate(match.date)}${match.mode === 'doubles' ? ' · doubles' : ''}`;
    track = await getTrack(id);
    if (track) return open(track.data, true);
  }
  startScreen();
}

function startScreen() {
  const doubles = match?.mode === 'doubles';
  $('#start').innerHTML = `
    <h2>${match ? "Track this match's video" : 'Make a 3D replay from a video'}</h2>
    <p>Choose ${match?.video ? `the video you logged this match from (<b>${esc(match.video.name)}</b>)` : 'a video of a singles game'}.
    You'll mark a few court lines on it. The app then follows both players through the video.
    It works out their 3D poses, a movement heatmap, time in each zone, and distance covered.</p>
    ${doubles ? '<p class="warn-text"><b>Doubles isn’t supported yet:</b> the tracker follows one player per half.</p>' : ''}
    <ul class="muted tips">
      <li>Best with a fixed camera (on a tripod) that sees the whole court, ideally from behind or high up at the side.</li>
      <li>Everything runs on this device. Nothing is uploaded.</li>
      <li>Expect it to take roughly as long as the video, more on older phones.</li>
    </ul>
    <div class="row wrap">
      <label class="btn primary">Choose video<input type="file" accept="video/*" id="pickSource" hidden></label>
      ${match ? '' : '<label class="btn">Open tracking file<input type="file" accept=".json,application/json" id="pickData" hidden></label>'}
    </div>`;
  show('start');
  $('#pickSource').addEventListener('change', (e) => e.target.files[0] && useVideo(e.target.files[0]));
  $('#pickData')?.addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      open(JSON.parse(await f.text()));
    } catch {
      alert("That file isn't a tracking file.");
    }
  });
}

async function useVideo(file) {
  if (match?.video && !sameFile(match.video, file) && !confirm(`This isn't the file logged with this match (${match.video.name}). Use it anyway?`)) return;
  videoFile = file;
  tracker().then((m) => m.loadModels()).catch(() => {}); // fetch the pose model while the user marks the court
  const v = $('#srcVideo');
  if (v.src) URL.revokeObjectURL(v.src);
  v.src = URL.createObjectURL(file);
  await new Promise((resolve, reject) => {
    v.onloadedmetadata = () => (v.videoWidth ? resolve() : reject(new Error(NO_PICTURE)));
    v.onerror = () => reject(new Error('This browser cannot play that video.'));
  }).catch((e) => {
    alert(e.message);
    throw e;
  });
  calibrateStep(track?.calibration || []);
}

async function calibrateStep(initial) {
  show('calib');
  const v = $('#srcVideo');
  const cal = await markCourt($('#calib'), v, { initial, onCancel: () => (current ? open(current, !!track) : startScreen()) });
  if (cal) setupStep(cal);
}

function setupStep(cal) {
  const v = $('#srcVideo');
  const dur = v.duration;
  $('#setup').innerHTML = `
    <h2>What to track</h2>
    <div class="row wrap">
      <label class="field"><span>From</span><input type="text" inputmode="numeric" id="from" value="0:00" aria-describedby="rangeHint"></label>
      <label class="field"><span>To</span><input type="text" inputmode="numeric" id="to" value="${fmtTime(dur)}"></label>
    </div>
    <p class="muted small" id="rangeHint">Minutes:seconds. The whole video is ${fmtTime(dur)}.</p>
    <div class="field"><span>Samples per second</span>
      <div class="seg" role="group" aria-label="Samples per second">
        <button type="button" data-rate="5" aria-pressed="false">5 · quicker</button>
        <button type="button" data-rate="10" aria-pressed="true">10 · smoother</button>
      </div></div>
    <div class="field"><span>Shuttle: rallies and shots <span class="chip">beta</span></span>
      <div class="seg" role="group" aria-label="Track the shuttle">
        <button type="button" data-shuttle="1" aria-pressed="true">On</button>
        <button type="button" data-shuttle="0" aria-pressed="false">Off · quicker</button>
      </div></div>
    <p class="muted small">With the shuttle on, tracking can't run faster than the video plays (an 11-minute video takes at least 11 minutes).
      Shot counts are approximate: fast, flat shots are often missed.</p>
    <div class="row wrap"><button class="btn ghost" type="button" id="back2">Back to court marks</button><span class="grow"></span>
      <button class="btn primary" type="button" id="go">Start tracking</button></div>`;
  show('setup');
  let rate = 10, shuttle = true;
  const pick = (attr, set) =>
    $('#setup').querySelectorAll(`[${attr}]`).forEach((b) =>
      b.addEventListener('click', () => {
        set(b.getAttribute(attr));
        $('#setup').querySelectorAll(`[${attr}]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }),
    );
  pick('data-rate', (v) => (rate = +v));
  pick('data-shuttle', (v) => (shuttle = v === '1'));
  $('#back2').addEventListener('click', () => calibrateStep(cal.ids));
  $('#go').addEventListener('click', () => {
    const from = parseTime($('#from').value), to = parseTime($('#to').value);
    if (from === null || to === null || to - from < 2) return alert('Check the times: use minutes:seconds, at least 2 seconds apart.');
    run(cal, Math.max(0, from), Math.min(dur, to), rate, shuttle);
  });
}
function parseTime(s) {
  const m = String(s).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? (+m[1] || 0) * 60 + +m[2] : null;
}

async function run(cal, start, end, rate, shuttle) {
  show('progress');
  const ctrl = new AbortController();
  $('#cancel').onclick = () => ctrl.abort();
  const prev = $('#preview'), pctx = prev.getContext('2d');
  const v = $('#srcVideo');
  prev.width = Math.min(640, v.videoWidth);
  prev.height = Math.round((prev.width * v.videoHeight) / v.videoWidth);
  const k = prev.width / v.videoWidth;
  prev.hidden = true;
  let replay;
  try {
    const { trackVideo } = await tracker();
    replay = await trackVideo(v, cal, {
      start,
      end,
      rate,
      shuttle,
      names: ['Player 1', 'Player 2'],
      signal: ctrl.signal,
      onProgress: ({ phase, done, total, t, eta }) => {
        $('#bar').value = done / total;
        $('#progText').textContent =
          phase === 'background'
            ? 'Learning the empty court…'
            : phase === 'analysis'
              ? 'Putting it together…'
              : `${fmtTime(t - start)} of ${fmtTime(end - start)} tracked${eta ? ` · about ${Math.max(1, Math.round(eta / 60))} min left` : ''}`;
      },
      onSample: (rec, frame) => {
        prev.hidden = false;
        pctx.drawImage(frame, 0, 0, prev.width, prev.height);
        for (const half of ['near', 'far']) {
          const p = rec[half];
          if (!p) continue;
          pctx.strokeStyle = half === 'near' ? '#b6ec3c' : '#338ced';
          pctx.lineWidth = 2;
          pctx.strokeRect(p.box[0] * k, p.box[1] * k, p.box[2] * k, p.box[3] * k);
          const lm = rec[half + '_landmarks'];
          pctx.fillStyle = '#ffffff';
          lm?.forEach(([x, y, vis]) => vis > 0.5 && pctx.fillRect(x * k - 1.5, y * k - 1.5, 3, 3));
          pctx.fillStyle = '#ff3b30';
          pctx.beginPath();
          pctx.arc(p.px[0] * k, p.px[1] * k, 4, 0, Math.PI * 2);
          pctx.fill();
        }
      },
    });
  } catch (e) {
    if (e.name === 'AbortError') return calibrateStep(cal.ids);
    $('#progText').textContent = `Tracking stopped: ${e.message || e}`;
    throw e;
  }
  replay.video = fileMeta(videoFile);
  replay.range = [start, end];
  if (!replay.frames.some((f) => f.p[0] || f.p[1])) {
    $('#progText').textContent = 'No players were found. Check the court marks, and that the camera stays still.';
    return;
  }
  const finish = async (meIndex) => {
    if (match) {
      const names = [0, 1].map((i) => (meIndex === null ? `Player ${i + 1}` : i === meIndex ? 'You' : opponentText(match)));
      replay.players = names;
      replay.summary.forEach((s, i) => (s.name = names[i]));
      track = { matchId: match.id, data: replay, calibration: cal.ids, meIndex, createdAt: new Date().toISOString() };
      await putTrack(track);
    }
    open(replay, !!match);
    attachVideo(videoFile);
  };
  if (!match) return finish(null);
  whoStep(replay, finish);
}

function whoStep(replay, finish) {
  const sw = (i) =>
    `<button class="who-btn" type="button" data-me="${i}">
      ${replay.thumbs?.[i] ? `<img src="${esc(replay.thumbs[i])}" alt="">` : ''}
      <span><span class="swatch" style="background:${esc(replay.colours[i])}"></span>Player ${i + 1}</span>
      <small class="muted">${replay.frames.find((f) => f.p[i])?.p[i].half === 'near' ? 'starts nearer the camera' : 'starts at the far end'}</small>
    </button>`;
  $('#who').innerHTML = `<h2>Which one is you?</h2>
    <p class="muted">So your heatmap is labelled “You”.</p>
    <div class="who">${sw(0)}${sw(1)}</div>
    <button class="btn ghost" type="button" data-me="">Skip</button>`;
  show('who');
  $('#who').querySelectorAll('[data-me]').forEach((b) => b.addEventListener('click', () => finish(b.dataset.me === '' ? null : +b.dataset.me)));
}

function open(data, saved = false) {
  current = data;
  show('app');
  $('#actions').hidden = false;
  $('#retrack').hidden = !match;
  showReplay(data);
  const line = $('#matchLine');
  if (saved && !videoFile && match && !line.dataset.hinted) {
    line.dataset.hinted = '1';
    line.textContent += ' · use “Add video” to watch it side by side';
  }
}

$('#pickVideo').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (match?.video && !sameFile(match.video, f) && !confirm(`This isn't the file logged with this match (${match.video.name}). Use it anyway?`)) return;
  videoFile = f;
  attachVideo(f);
});
$('#retrack').addEventListener('click', () => {
  if (videoFile) useVideo(videoFile);
  else startScreen();
});
$('#download').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(current)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `shuttle-stats-3d-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

init();

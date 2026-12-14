// Video support: a player with frame stepping, speed and clip playback, plus pure helpers.
// The video file never leaves the device and is not stored in IndexedDB (match videos are
// often several GB). We remember name/size so the same file can be re-selected later.
import { esc, toast } from './ui.js';

/** Shown when a browser decodes a video's sound but not its picture (typically iPhone HEVC in Chrome). */
export const NO_PICTURE =
  "This browser can play this video's sound but not its picture. iPhone videos are usually HEVC: open Shuttle Stats in Safari, convert the video to MP4 (H.264), or set Settings → Camera → Formats → Most Compatible before filming.";

const FRAME = 1 / 30; // approximate frame step; phone videos are usually 30 or 60 fps
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2];

export function fmtTime(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '–:––';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export const fileMeta = (f) => ({ name: f.name, size: f.size, type: f.type || '', lastModified: f.lastModified || 0 });
export const sameFile = (meta, f) => !!meta && meta.name === f.name && meta.size === f.size;

// How far back a clip reaches before the moment you tagged the rally, by rally length.
const LOOKBACK = { short: 8, medium: 15, long: 30 };
export const CLIP_TAIL = 1.5;

/**
 * The clip for a rally: from shortly before the rally started to just after you tagged it.
 * Never reaches back past the previous rally's tag, never shorter than 3 s.
 */
export function clipRange(rally, prev) {
  const end = rally.videoTime + CLIP_TAIL;
  let start = rally.videoTime - (LOOKBACK[rally.rallyLength] || 15);
  if (prev && typeof prev.videoTime === 'number' && prev.videoTime < rally.videoTime) start = Math.max(start, prev.videoTime + 0.5);
  start = Math.max(0, Math.min(start, rally.videoTime - 3));
  return { start, end };
}

/** Rallies that carry a timestamp, each with its clip range. */
export function clipsFor(rallies) {
  const timed = rallies.filter((r) => typeof r.videoTime === 'number').sort((a, b) => a.seq - b.seq);
  return timed.map((r, i) => ({ rally: r, ...clipRange(r, timed[i - 1]) }));
}

/** A hidden <input type=file> opened from a user gesture; resolves with the File or null. */
export function pickVideoFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.addEventListener('change', () => resolve(input.files[0] || null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

/**
 * Mount a video player with a transport bar into `el`.
 * Returns an API: { video, seek, toggle, nudge, frame, setSpeed, cycleSpeed, playClip, stopClip, destroy }.
 */
export function mountPlayer(el, file, { startAt = 0, extraTools = '' } = {}) {
  const url = URL.createObjectURL(file);
  el.innerHTML = `
    <div class="player">
      <video playsinline controls preload="metadata" src="${url}"></video>
      <div class="transport" role="group" aria-label="Video controls">
        <button type="button" data-v="back5" title="Back 5 s (Shift+←)">−5s</button>
        <button type="button" data-v="back1" title="Back 1 s (←)">−1s</button>
        <button type="button" data-v="fback" title="Previous frame (,)">‹</button>
        <button type="button" data-v="play" class="play" title="Play / pause (Space)">▶</button>
        <button type="button" data-v="ffwd" title="Next frame (.)">›</button>
        <button type="button" data-v="fwd1" title="Forward 1 s (→)">+1s</button>
        <button type="button" data-v="fwd5" title="Forward 5 s (Shift+→)">+5s</button>
        <button type="button" data-v="speed" title="Playback speed ([ and ])">1×</button>
      </div>
      <div class="player-meta"><span class="muted small" data-v-time></span>${extraTools}</div>
    </div>`;
  const video = el.querySelector('video');
  const playBtn = el.querySelector('[data-v=play]');
  const speedBtn = el.querySelector('[data-v=speed]');
  const timeEl = el.querySelector('[data-v-time]');
  let clip = null; // { end, onEnd }
  let programmatic = false;

  const showTime = () => {
    timeEl.textContent = `${fmtTime(video.currentTime)} / ${fmtTime(video.duration)} · ${esc(file.name)}`;
  };
  const sync = () => {
    playBtn.textContent = video.paused ? '▶' : '❚❚';
    playBtn.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
  };

  const api = {
    video,
    seek(t) {
      programmatic = true;
      video.currentTime = Math.max(0, Math.min(t, (video.duration || t) - 0.05));
    },
    toggle() {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    },
    nudge(dt) {
      api.stopClip();
      api.seek(video.currentTime + dt);
    },
    frame(dir) {
      video.pause();
      api.nudge(dir * FRAME);
    },
    setSpeed(s) {
      video.playbackRate = s;
      speedBtn.textContent = `${s}×`;
    },
    cycleSpeed(dir = 1) {
      const i = SPEEDS.indexOf(video.playbackRate);
      const next = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 3 : i) + dir))];
      api.setSpeed(next);
    },
    /** Play [start, end) then pause and call onEnd. */
    playClip(start, end, onEnd) {
      clip = { end, onEnd };
      api.seek(start);
      video.play().catch(() => {});
    },
    stopClip() {
      clip = null;
    },
    destroy() {
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    },
  };

  video.addEventListener('loadedmetadata', () => {
    if (!video.videoWidth) toast(NO_PICTURE);
    if (startAt > 0 && startAt < video.duration) api.seek(startAt);
    showTime();
  });
  video.addEventListener('timeupdate', () => {
    showTime();
    if (clip && video.currentTime >= clip.end) {
      const done = clip.onEnd;
      clip = null;
      video.pause();
      if (done) done();
    }
  });
  video.addEventListener('seeking', () => {
    // A manual scrub cancels clip playback; our own seeks don't.
    if (!programmatic) clip = null;
    programmatic = false;
  });
  video.addEventListener('play', sync);
  video.addEventListener('pause', sync);
  el.querySelector('.transport').addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const a = b.dataset.v;
    if (a === 'play') api.toggle();
    else if (a === 'back5') api.nudge(-5);
    else if (a === 'back1') api.nudge(-1);
    else if (a === 'fwd1') api.nudge(1);
    else if (a === 'fwd5') api.nudge(5);
    else if (a === 'fback') api.frame(-1);
    else if (a === 'ffwd') api.frame(1);
    else if (a === 'speed') api.cycleSpeed(video.playbackRate >= 2 ? -5 : 1);
  });
  sync();
  return api;
}

/** Keyboard handling for the player; returns true if the key was used. */
export function playerKey(api, e) {
  if (!api) return false;
  switch (e.key) {
    case ' ':
      api.toggle();
      return true;
    case 'ArrowLeft':
      api.nudge(e.shiftKey ? -5 : -1);
      return true;
    case 'ArrowRight':
      api.nudge(e.shiftKey ? 5 : 1);
      return true;
    case ',':
      api.frame(-1);
      return true;
    case '.':
      api.frame(1);
      return true;
    case '[':
      api.cycleSpeed(-1);
      return true;
    case ']':
      api.cycleSpeed(1);
      return true;
    default:
      return false;
  }
}

/** True when a keyboard shortcut should be ignored (typing in a field, modifier keys). */
export const ignoreKey = (e) =>
  e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;

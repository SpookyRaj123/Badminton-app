import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtTime, clipRange, clipsFor, sameFile, CLIP_TAIL } from '../js/video.js';
import { parseBackup, toJSON, toCSV } from '../js/io.js';

test('fmtTime', () => {
  assert.equal(fmtTime(0), '0:00');
  assert.equal(fmtTime(75.9), '1:15');
  assert.equal(fmtTime(3725), '1:02:05');
  assert.equal(fmtTime(NaN), '–:––');
});

test('clip ranges look back by rally length, never past the previous rally, min 3 s', () => {
  assert.deepEqual(clipRange({ videoTime: 100, rallyLength: 'short' }), { start: 92, end: 100 + CLIP_TAIL });
  assert.deepEqual(clipRange({ videoTime: 100, rallyLength: 'long' }), { start: 70, end: 100 + CLIP_TAIL });
  // previous rally tagged 10 s earlier caps the look-back
  assert.equal(clipRange({ videoTime: 100, rallyLength: 'long' }, { videoTime: 90 }).start, 90.5);
  // tagged almost on top of the previous rally: still at least 3 s
  assert.equal(clipRange({ videoTime: 100, rallyLength: 'medium' }, { videoTime: 99.5 }).start, 97);
  assert.equal(clipRange({ videoTime: 2, rallyLength: 'long' }).start, 0);
});

test('clipsFor skips untimed rallies and orders by seq', () => {
  const c = clipsFor([
    { seq: 2, videoTime: 40, rallyLength: 'short' },
    { seq: 1, videoTime: 20, rallyLength: 'short' },
    { seq: 3, rallyLength: 'short' },
  ]);
  assert.deepEqual(c.map((x) => x.rally.seq), [1, 2]);
  assert.equal(c[1].start, 32);
});

test('sameFile matches on name and size', () => {
  assert.equal(sameFile({ name: 'a.mp4', size: 10 }, { name: 'a.mp4', size: 10 }), true);
  assert.equal(sameFile({ name: 'a.mp4', size: 10 }, { name: 'a.mp4', size: 11 }), false);
  assert.equal(sameFile(undefined, { name: 'a.mp4', size: 10 }), false);
});

test('video fields survive export/import; bad values are dropped', () => {
  const matches = [{ id: 'm', date: '2026-12-01', mode: 'singles', opponents: ['X'], source: 'video', video: { name: 'match.mp4', size: 5, duration: 600 }, videoPos: 12.5, createdAt: 'a' }];
  const R = { id: 'r', matchId: 'm', seq: 1, gameNumber: 1, server: 'me', pointWinner: 'me', endType: 'winner', finalShot: 'smash', side: 'forehand', zone: 'back-left', rallyLength: 'short', myScore: 0, oppScore: 0, whoErred: null };
  const back = parseBackup(toJSON({ matches, rallies: [{ ...R, videoTime: 33.2 }, { ...R, id: 'r2', seq: 2, videoTime: -4 }] }));
  assert.equal(back.matches[0].video.name, 'match.mp4');
  assert.equal(back.matches[0].video.duration, 600);
  assert.equal(back.matches[0].videoPos, 12.5);
  assert.equal(back.matches[0].source, 'video');
  assert.equal(back.rallies[0].videoTime, 33.2);
  assert.equal('videoTime' in back.rallies[1], false);
  assert.match(toCSV({ matches, rallies: [{ ...R, videoTime: 33.2 }] }).split('\r\n')[1], /,33\.2$/);
});

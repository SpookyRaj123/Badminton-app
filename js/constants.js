// Shared vocabulary for the whole app. Keep keys stable: they are stored in the DB.

export const SHOTS = [
  { key: 'serve', label: 'Serve', kind: 'serve' },
  { key: 'clear', label: 'Clear', kind: 'defensive' },
  { key: 'drop', label: 'Drop', kind: 'attacking' },
  { key: 'smash', label: 'Smash', kind: 'attacking' },
  { key: 'net-shot', label: 'Net shot', kind: 'defensive' },
  { key: 'net-kill', label: 'Net kill', kind: 'attacking' },
  { key: 'lift', label: 'Lift', kind: 'defensive' },
  { key: 'drive', label: 'Drive', kind: 'attacking' },
  { key: 'push', label: 'Push', kind: 'attacking' },
  { key: 'block', label: 'Block', kind: 'defensive' },
];

export const ZONES = [
  { key: 'front-left', label: 'Front-left', short: 'FL' },
  { key: 'front-right', label: 'Front-right', short: 'FR' },
  { key: 'mid-left', label: 'Mid-left', short: 'ML' },
  { key: 'mid-right', label: 'Mid-right', short: 'MR' },
  { key: 'back-left', label: 'Back-left', short: 'BL' },
  { key: 'back-right', label: 'Back-right', short: 'BR' },
];

export const LENGTHS = [
  { key: 'short', label: 'Short', range: '1–4' },
  { key: 'medium', label: 'Medium', range: '5–10' },
  { key: 'long', label: 'Long', range: '11+' },
];

export const SIDES = [
  { key: 'forehand', label: 'Forehand', short: 'FH' },
  { key: 'backhand', label: 'Backhand', short: 'BH' },
];

export const END_TYPES = [
  { key: 'winner', label: 'Winner' },
  { key: 'forced', label: 'Forced error' },
  { key: 'unforced', label: 'Unforced error' },
];

// The six outcome buttons on the logger. `pointWinner` + `endType` fully describe it.
// The "final shot" is always the last shot struck in the rally:
//   winner  -> the shot that landed in / wasn't returned
//   error   -> the shot that went out / into the net
export const OUTCOMES = [
  { key: 'my-winner', pointWinner: 'me', endType: 'winner', label: 'My winner' },
  { key: 'opp-forced', pointWinner: 'me', endType: 'forced', label: 'Opp forced err' },
  { key: 'opp-unforced', pointWinner: 'me', endType: 'unforced', label: 'Opp error' },
  { key: 'opp-winner', pointWinner: 'opponent', endType: 'winner', label: 'Opp winner' },
  { key: 'my-forced', pointWinner: 'opponent', endType: 'forced', label: 'My forced err' },
  { key: 'my-unforced', pointWinner: 'opponent', endType: 'unforced', label: 'My error' },
];

export const label = (list, key) => (list.find((x) => x.key === key) || {}).label || key || '—';
export const shotLabel = (k) => label(SHOTS, k);
export const zoneLabel = (k) => label(ZONES, k);
export const lengthLabel = (k) => label(LENGTHS, k);
export const shotKind = (k) => (SHOTS.find((s) => s.key === k) || {}).kind;

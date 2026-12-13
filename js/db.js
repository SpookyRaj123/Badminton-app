// IndexedDB persistence. Stores: matches, rallies (indexed by matchId), and tracks (3D video tracking,
// one per match, keyed by matchId; large, so it is left out of JSON backups).

const DB_NAME = 'shuttle-stats';
const DB_VERSION = 2;
let dbPromise = null;

export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('matches')) {
        const m = db.createObjectStore('matches', { keyPath: 'id' });
        m.createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains('rallies')) {
        const r = db.createObjectStore('rallies', { keyPath: 'id' });
        r.createIndex('matchId', 'matchId');
      }
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'matchId' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab (or the 3D replay page) is upgrading the database: let it, and reopen next time.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
const result = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function store(name, mode = 'readonly') {
  const db = await open();
  const tx = db.transaction(name, mode);
  return { tx, os: tx.objectStore(name) };
}

// ---- matches ----
export async function getMatches() {
  const { os } = await store('matches');
  const all = await result(os.getAll());
  return all.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
}
export async function getMatch(id) {
  const { os } = await store('matches');
  return result(os.get(id));
}
export async function putMatch(match) {
  const { tx, os } = await store('matches', 'readwrite');
  os.put({ ...match, updatedAt: new Date().toISOString() });
  await done(tx);
  return match;
}
export async function deleteMatch(id) {
  const db = await open();
  const tx = db.transaction(['matches', 'rallies', 'tracks'], 'readwrite');
  tx.objectStore('matches').delete(id);
  tx.objectStore('tracks').delete(id);
  const idx = tx.objectStore('rallies').index('matchId');
  const keys = await result(idx.getAllKeys(id));
  keys.forEach((k) => tx.objectStore('rallies').delete(k));
  await done(tx);
}

// ---- rallies ----
export async function getRallies(matchId) {
  const { os } = await store('rallies');
  const list = await result(os.index('matchId').getAll(matchId));
  return list.sort((a, b) => a.seq - b.seq);
}
export async function getAllRallies() {
  const { os } = await store('rallies');
  return result(os.getAll());
}
export async function addRally(rally) {
  const { tx, os } = await store('rallies', 'readwrite');
  os.put(rally);
  await done(tx);
  return rally;
}
export async function deleteRally(id) {
  const { tx, os } = await store('rallies', 'readwrite');
  os.delete(id);
  await done(tx);
}

// ---- bulk ----
export async function getAll() {
  const [matches, rallies] = await Promise.all([getMatches(), getAllRallies()]);
  return { matches, rallies };
}
export async function clearAll() {
  const db = await open();
  const tx = db.transaction(['matches', 'rallies', 'tracks'], 'readwrite');
  tx.objectStore('matches').clear();
  tx.objectStore('rallies').clear();
  tx.objectStore('tracks').clear();
  await done(tx);
}
export async function bulkPut({ matches = [], rallies = [] }) {
  const db = await open();
  const tx = db.transaction(['matches', 'rallies'], 'readwrite');
  matches.forEach((m) => tx.objectStore('matches').put(m));
  rallies.forEach((r) => tx.objectStore('rallies').put(r));
  await done(tx);
}

// ---- 3D tracking (one per match) ----
export async function getTrack(matchId) {
  const { os } = await store('tracks');
  return result(os.get(matchId));
}
export async function putTrack(track) {
  const { tx, os } = await store('tracks', 'readwrite');
  os.put({ ...track, updatedAt: new Date().toISOString() });
  await done(tx);
}
export async function deleteTrack(matchId) {
  const { tx, os } = await store('tracks', 'readwrite');
  os.delete(matchId);
  await done(tx);
}

// ---- small UI prefs (sticky toggles etc.) live in localStorage ----
export function getPref(key, fallback) {
  try {
    const v = localStorage.getItem('ss:' + key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
export function setPref(key, value) {
  try {
    localStorage.setItem('ss:' + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: prefs are optional */
  }
}

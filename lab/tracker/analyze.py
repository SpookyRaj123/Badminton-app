# Turn raw tracks into per-player movement data and 3D skeletons on the court.
#   identity: shirt saturation (yellow shirt vs white shirt), smoothed within continuous shots
#   own-half view: the app's orientation — net at the top, the player's left on the left
#   3D: MediaPipe world joints rotated from camera axes into court axes using the solved camera
import json, sys, numpy as np
src = sys.argv[1] if len(sys.argv) > 1 else 'proto/tracks.json'
out_path = sys.argv[2] if len(sys.argv) > 2 else 'proto/replay.json'
D = json.load(open(src)); recs = D['records']; dt = D['step'] / D['fps']
cam = json.load(open('proto/camera.json'))
R = np.array(cam['R']); f, cx, cy = cam['f'], cam['cx'], cam['cy']
NAMES = ['Yellow shirt', 'White shirt']
FEET = [27, 28, 29, 30, 31, 32]

# ---- 1. identity per sample, then majority vote within each continuous shot ----
def shots(recs):
    """Split into runs of consecutive court-view samples; a big jump of both players means a cut."""
    runs, cur, prev = [], [], None
    for i, r in enumerate(recs):
        if not r.get('view'):
            if cur: runs.append(cur); cur = []
            prev = None; continue
        if prev is not None:
            jumps = [np.hypot(*np.subtract(r[h]['court'], prev[h]['court'])) for h in ('near', 'far') if h in r and h in prev]
            if jumps and min(jumps) > 2.5 * dt / 0.2:   # both moved implausibly far: new shot
                runs.append(cur); cur = []
        cur.append(i); prev = r
    if cur: runs.append(cur)
    return runs
# Per sample: whichever half's shirt is more saturated is the yellow player. Then a ~2 s rolling
# majority removes flicker while still following real end changes and cuts between rallies.
raw = []
for r in recs:
    a, b = r.get('near', {}).get('shirt'), r.get('far', {}).get('shirt')
    raw.append(0 if not r.get('view') else (1 if a[1] > b[1] else -1) if a and b else (1 if a[1] > 140 else -1) if a else 0)
k = max(1, int(round(1.0 / dt)))
near_yellow = []
for i in range(len(recs)):
    win = [raw[j] for j in range(max(0, i - k), min(len(recs), i + k + 1)) if recs[j].get('view')]
    near_yellow.append(sum(win) >= 0)
who = {}
for i in range(len(recs)):
    who[(i, 'near')] = 0 if near_yellow[i] else 1
    who[(i, 'far')] = 1 if near_yellow[i] else 0
runs = []
for run in shots(recs):          # also split a shot wherever the players swap ends
    cur = [run[0]]
    for i in run[1:]:
        if near_yellow[i] != near_yellow[cur[-1]]: runs.append(cur); cur = []
        cur.append(i)
    runs.append(cur)

def own_half(X, Y, half):
    """Court (X, Y) -> (across, depth) on that player's own half, seen from behind them facing the net.
    across 0 = their left doubles sideline, depth 0 = net."""
    return (6.10 - X, Y) if half == 'near' else (X, -Y)

# ---- 2. camera-axes joints -> court-axes joints ----
def ray_rotation(u, v):
    """Rotation taking the optical axis to the ray through pixel (u, v): MediaPipe's world joints are
    expressed as seen along the crop's own viewing direction, not the full frame's centre."""
    d = np.array([(u - cx) / f, (v - cy) / f, 1.0]); d /= np.linalg.norm(d)
    z = np.array([0, 0, 1.0]); ax = np.cross(z, d); s = np.linalg.norm(ax); c = d @ z
    if s < 1e-9: return np.eye(3)
    ax /= s; Kx = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return np.eye(3) + Kx * s + Kx @ Kx * (1 - c)
def lift(world, lm, court_xy):
    Wc = np.array(world)                                   # 33 x 3, camera axes, hip-centred
    hip_px = np.mean([lm[23][:2], lm[24][:2]], axis=0)
    J = (R.T @ ray_rotation(*hip_px) @ Wc.T).T             # court axes (X across, Y from net, Z up)
    feet = J[FEET]
    J[:, 2] -= feet[:, 2].min()                            # lowest foot point on the floor
    J[:, :2] += np.array(court_xy) - feet[:, :2].mean(axis=0)  # stand the feet on the tracked spot
    return np.round(J, 3).tolist()

# ---- 3. frames ----
frames = []
for i, r in enumerate(recs):
    fr = {'t': r['t'], 'view': bool(r.get('view')), 'p': [None, None]}
    for h in ('near', 'far'):
        if h not in r: continue
        pid = who[(i, h)]; X, Y = r[h]['court']
        entry = {'half': h, 'xy': [X, Y], 'own': [round(v, 2) for v in own_half(X, Y, h)], 'src': r[h]['src']}
        if h + '_world' in r and h + '_landmarks' in r:
            entry['j'] = lift(r[h + '_world'], r[h + '_landmarks'], (X, Y))
        fr['p'][pid] = entry
    frames.append(fr)

# light smoothing of floor positions within a shot (3-sample moving average), for distance + playback
for run in runs:
    for pid in (0, 1):
        idx = [i for i in run if frames[i]['p'][pid]]
        for k, i in enumerate(idx):
            nb = [frames[j]['p'][pid]['own'] for j in idx[max(0, k - 1):k + 2] if abs(frames[j]['t'] - frames[i]['t']) < 3 * dt]
            frames[i]['p'][pid]['smooth'] = np.round(np.mean(nb, axis=0), 2).tolist()

# ---- 4. summaries: zone time, heat grid (0.5 m cells), distance ----
def zone(across, depth):
    row = 'front' if depth < 1.98 else 'mid' if depth < 4.6 else 'back'
    return f"{row}-{'left' if across < 3.05 else 'right'}"
GX, GY = 13, 14   # 6.1 m / 13 ~ 0.47 m across, 6.7 m / 14 ~ 0.48 m deep (+ a run-off row)
summary = []
for pid in (0, 1):
    pts = [fr['p'][pid]['smooth'] for fr in frames if fr['p'][pid] and fr['p'][pid]['src'] == 'pose']
    zones = {}
    grid = np.zeros((GY, GX))
    for a, d in pts:
        if not (-0.3 <= a <= 6.4 and 0 <= d <= 7.6): continue
        zones[zone(a, d)] = zones.get(zone(a, d), 0) + 1
        gx = int(np.clip(a / 6.10 * GX, 0, GX - 1)); gy = int(np.clip(d / 6.70 * (GY - 1), 0, GY - 1))
        grid[gy, gx] += 1
    n = sum(zones.values())
    dist = 0.0
    for run in runs:
        prev = None
        for i in run:
            p = frames[i]['p'][pid]
            if not p: prev = None; continue
            if prev is not None:
                step = np.hypot(*np.subtract(p['smooth'], prev))
                if step < 8.0 * dt: dist += step      # faster than 8 m/s = tracking glitch, skip
            prev = p['smooth']
    secs = sum(1 for fr in frames if fr['p'][pid]) * dt
    summary.append(dict(name=NAMES[pid], samples=len(pts), seconds=round(secs, 1), distance_m=round(dist),
                        m_per_min=round(dist / secs * 60, 1) if secs else 0,
                        zones={k: round(v / n, 3) for k, v in sorted(zones.items())}, grid=grid.astype(int).tolist(),
                        avg_depth=round(float(np.mean([d for a, d in pts])), 2)))
    print(NAMES[pid], {k: v for k, v in summary[-1].items() if k != 'grid'})

json.dump(dict(dt=dt, camera=cam, players=NAMES, summary=summary, shots=[[frames[r[0]]['t'], frames[r[-1]]['t']] for r in runs],
               frames=frames), open(out_path, 'w'), separators=(',', ':'))
print(len(runs), 'continuous shots;', sum('j' in (p or {}) for fr in frames for p in fr['p']), 'skeletons;', out_path)

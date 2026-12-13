# Player tracking prototype: fixed-camera background subtraction finds each player,
# MediaPipe Pose refines the feet, and the court homography maps feet to metres.
import cv2, numpy as np, json, sys, mediapipe as mp
VIDEO = 'clip/clip.mp4'
H = np.load('proto/H.npy'); Hinv = np.linalg.inv(H)
STEP = int(sys.argv[1]) if len(sys.argv) > 1 else 6          # 30 fps / 6 = 5 samples per second
LIMIT = float(sys.argv[2]) if len(sys.argv) > 2 else 1e9      # seconds to process
cap = cv2.VideoCapture(VIDEO); fps = cap.get(cv2.CAP_PROP_FPS); N = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
ref = cv2.imread('proto/frame2.png')

def to_court(px):
    p = cv2.perspectiveTransform(np.array([[px]], np.float32), Hinv)[0, 0]; return float(p[0]), float(p[1])
def to_img(x, y):
    return cv2.perspectiveTransform(np.array([[[x, y]]], np.float32), H)[0, 0]

# Floor mask: the whole 13.4 x 6.1 m court plus a 2 m run-off, in image space.
poly = np.array([to_img(x, y) for x, y in [(-2, -8.7), (8.1, -8.7), (8.1, 8.7), (-2, 8.7)]], np.int32)
floor = np.zeros(ref.shape[:2], np.uint8); cv2.fillPoly(floor, [poly], 255)
floor[400:, :140] = 0; floor[410:, 700:] = 0   # channel watermarks
small = lambda im: cv2.resize(im, (213, 120))
ref_small = small(ref).astype(np.int16); floor_small = small(floor) > 0
def is_court_view(frame):
    d = np.abs(small(frame).astype(np.int16) - ref_small).max(axis=2)
    return float(np.median(d[floor_small])) < 18

# 1) Background = per-pixel median of court-view frames spread over the video.
bg_frames = []
for idx in np.linspace(0, min(N - 1, LIMIT * fps), 60).astype(int):
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx)); ok, f = cap.read()
    if ok and is_court_view(f): bg_frames.append(f)
bg = np.median(np.array(bg_frames), axis=0).astype(np.uint8)
cv2.imwrite('proto/background.png', bg)

pose = {half: mp.solutions.pose.Pose(static_image_mode=False, model_complexity=1, min_detection_confidence=0.4, min_tracking_confidence=0.4) for half in ('near', 'far')}
FEET = [27, 28, 29, 30, 31, 32]  # ankles, heels, foot index
TORSO = [11, 12, 23, 24]

def detect(frame):
    diff = cv2.absdiff(frame, bg).max(axis=2)
    fg = (diff > 40).astype(np.uint8) * 255
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((9, 5), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(fg)
    best = {}
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if area < 250 or h < 30: continue
        ys, xs = np.where(lab[y:y + h, x:x + w] == i)
        bottom = int(y + ys.max()); foot_x = x + float(np.median(xs[ys > ys.max() - 6]))
        cx, cy = to_court((foot_x, bottom))
        if not (-1.5 <= cx <= 7.6 and -8.2 <= cy <= 8.2): continue   # feet must be on/near the court
        half = 'near' if cy >= 0 else 'far'
        if half not in best or area > best[half][0]:
            best[half] = (area, (x, y, w, h), (foot_x, bottom))
    out = {}
    for half, (area, (x, y, w, h), foot) in best.items():
        # 2) Pose on a padded crop around the blob, for the feet and the shirt colour.
        pad_x, pad_y = int(w * 0.6) + 10, int(h * 0.25) + 10
        x0, y0 = max(0, x - pad_x), max(0, y - pad_y); x1, y1 = min(frame.shape[1], x + w + pad_x), min(frame.shape[0], y + h + pad_y)
        crop = frame[y0:y1, x0:x1]; scale = max(1.0, 256 / crop.shape[0])
        crop_big = cv2.resize(crop, None, fx=scale, fy=scale)
        res = pose[half].process(cv2.cvtColor(crop_big, cv2.COLOR_BGR2RGB))
        src = 'blob'; feet_px = foot; shirt = None
        if res.pose_landmarks:
            lm = res.pose_landmarks.landmark
            pts = [(x0 + lm[k].x * crop_big.shape[1] / scale, y0 + lm[k].y * crop_big.shape[0] / scale) for k in range(33)]
            vis = [k for k in FEET if lm[k].visibility > 0.5]
            if len(vis) >= 2:
                feet_px = (float(np.mean([pts[k][0] for k in vis])), float(max(pts[k][1] for k in vis))); src = 'pose'
            tx = [int(pts[k][0]) for k in TORSO]; ty = [int(pts[k][1]) for k in TORSO]
            tb = frame[max(0, min(ty)):max(ty) + 1, max(0, min(tx)):max(tx) + 1]
            if tb.size: shirt = [float(v) for v in cv2.cvtColor(tb, cv2.COLOR_BGR2HSV).reshape(-1, 3).mean(axis=0)]
            out[half + '_landmarks'] = [[round(p[0], 1), round(p[1], 1), round(lm[k].visibility, 2)] for k, p in enumerate(pts)]
            if res.pose_world_landmarks:  # metric 3D joints, hip-centred, in camera axes (x right, y down, z away)
                out[half + '_world'] = [[round(w.x, 3), round(w.y, 3), round(w.z, 3)] for w in res.pose_world_landmarks.landmark]
        cx, cy = to_court(feet_px)
        out[half] = dict(px=[round(float(feet_px[0]), 1), round(float(feet_px[1]), 1)], court=[round(cx, 2), round(cy, 2)], box=[int(x), int(y), int(w), int(h)], src=src, shirt=shirt)
    return out

records = []
for idx in range(0, min(N, int(LIMIT * fps)), STEP):
    cap.set(cv2.CAP_PROP_POS_FRAMES, idx); ok, frame = cap.read()
    if not ok: break
    t = idx / fps
    if not is_court_view(frame):
        records.append(dict(t=round(t, 2), view=False)); continue
    records.append(dict(t=round(t, 2), view=True, **detect(frame)))
json.dump(dict(fps=fps, step=STEP, size=[int(ref.shape[1]), int(ref.shape[0])], records=records), open(sys.argv[3] if len(sys.argv) > 3 else 'proto/tracks.json', 'w'))
v = [r for r in records if r.get('view')]
print(f'{len(records)} samples, {len(v)} court-view, near found {sum("near" in r for r in v)}, far found {sum("far" in r for r in v)}, '
      f'pose feet near {sum(r.get("near",{}).get("src")=="pose" for r in v)}, far {sum(r.get("far",{}).get("src")=="pose" for r in v)}')

# Fit a homography from court coordinates (metres) to image pixels using detected lines.
# Court frame for the near (yellow) half: X across (0 = camera-side doubles sideline, 6.10 = far
# doubles sideline), Y = distance from the net (0 = net, 6.70 = baseline). The other half has Y < 0.
import json, itertools, numpy as np, cv2
L = json.load(open('proto/lines.json'))
def homog_line(l):
    (x0,y0),(vx,vy) = l['p'], l['d']; return np.cross([x0,y0,1.0],[x0+vx,y0+vy,1.0])
def inter(a, b):
    p = np.cross(homog_line(L[a]), homog_line(L[b])); return p[:2]/p[2]
def line_err(H, model_pts, li):
    # mean distance (px) of projected model segment points to detected image line li
    pts = cv2.perspectiveTransform(np.array([model_pts], np.float32), H)[0]
    l = homog_line(L[li]); l = l/np.hypot(l[0], l[1])
    return float(np.mean(np.abs(pts @ l[:2] + l[2])))
X = {1: 0.0, 8: 6.10}                     # doubles sidelines
best = None
for long_l, base_l in itertools.permutations([7, 4, 3], 2):
    Y = {5: 1.98, long_l: 5.94, base_l: 6.70}
    src, dst = [], []
    for xl, xv in X.items():
        for yl, yv in Y.items():
            src.append([xv, yv]); dst.append(inter(xl, yl))
    H, _ = cv2.findHomography(np.array(src, np.float32), np.array(dst, np.float32), 0)
    seg = lambda x0,y0,x1,y1: [[x0+(x1-x0)*t, y0+(y1-y0)*t] for t in np.linspace(0,1,9)]
    checks = {
        'centre line (2)': line_err(H, seg(3.05,1.98,3.05,6.70), 2),
        'near singles sideline (0)': line_err(H, seg(0.46,0,0.46,6.70), 0),
        'far singles sideline (6)': line_err(H, seg(5.64,0,5.64,6.70), 6),
        'fit points': float(np.mean(np.linalg.norm(cv2.perspectiveTransform(np.array([src],np.float32),H)[0]-np.array(dst),axis=1))),
    }
    score = sum(checks.values())
    print(f'long service=line {long_l}, baseline=line {base_l}:', {k: round(v,1) for k,v in checks.items()})
    if best is None or score < best[0]: best = (score, long_l, base_l, H)
score, long_l, base_l, H = best
print('BEST: long service line', long_l, 'baseline', base_l)
np.save('proto/H.npy', H)

# Draw the full 13.4 m court model back onto the frame to eyeball the calibration.
img = cv2.imread('proto/frame2.png')
def draw(x0,y0,x1,y1,col=(0,255,255),w=1):
    pts = cv2.perspectiveTransform(np.array([seg(x0,y0,x1,y1)], np.float32), H)[0].astype(int)
    cv2.polylines(img, [pts], False, col, w)
seg = lambda x0,y0,x1,y1: [[x0+(x1-x0)*t, y0+(y1-y0)*t] for t in np.linspace(0,1,40)]
for y in (6.70, 5.94, 1.98, -1.98, -5.94, -6.70): draw(0, y, 6.10, y)
for x in (0, 0.46, 5.64, 6.10): draw(x, -6.70, x, 6.70)
draw(3.05, 1.98, 3.05, 6.70); draw(3.05, -1.98, 3.05, -6.70)
draw(0, 0, 6.10, 0, (0,0,255), 2)  # net line on the floor
cv2.imwrite('proto/calib_overlay.png', cv2.resize(img, None, fx=1.5, fy=1.5))

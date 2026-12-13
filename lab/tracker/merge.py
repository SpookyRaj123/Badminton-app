import cv2, numpy as np, sys, json
img = cv2.imread('proto/frame2.png'); H, W = img.shape[:2]
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
mask = ((hsv[:,:,1] < 60) & (hsv[:,:,2] > 170)).astype(np.uint8) * 255
mask[:int(H*0.52)] = 0
mask[400:, 0:140] = 0      # channel watermark bottom-left
mask[410:, 700:] = 0       # channel watermark bottom-right
mask[230:290, 50:260] = 0  # advertising board text
segs = cv2.HoughLinesP(mask, 1, np.pi/720, 50, minLineLength=50, maxLineGap=15)[:,0].astype(float)
# represent each segment as a normalised line (angle, signed distance from origin)
def line_of(s):
    x1,y1,x2,y2 = s; a = np.arctan2(y2-y1, x2-x1) % np.pi
    n = np.array([-np.sin(a), np.cos(a)]); return a, n @ np.array([x1,y1]), np.hypot(x2-x1,y2-y1)
L = [line_of(s) for s in segs]
used = [False]*len(L); groups = []
for i in np.argsort([-l[2] for l in L]):
    if used[i]: continue
    g = [j for j in range(len(L)) if not used[j] and abs(((L[j][0]-L[i][0]+np.pi/2)%np.pi)-np.pi/2) < np.radians(2.0) and abs(L[j][1]-L[i][1]) < 6]
    for j in g: used[j] = True
    groups.append(g)
lines = []
for g in groups:
    pts = np.vstack([segs[g][:, :2], segs[g][:, 2:]])
    total = sum(L[j][2] for j in g)
    if total < 90: continue
    vx, vy, x0, y0 = cv2.fitLine(pts.astype(np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
    lines.append(dict(p=[float(x0), float(y0)], d=[float(vx), float(vy)], len=float(total), xs=[float(pts[:,0].min()), float(pts[:,0].max())]))
out = img.copy()
for k, l in enumerate(lines):
    (x0,y0),(vx,vy) = l['p'], l['d']
    p1 = (int(x0-vx*1500), int(y0-vy*1500)); p2 = (int(x0+vx*1500), int(y0+vy*1500))
    cv2.line(out, p1, p2, (0,0,255), 1)
    cx = (l['xs'][0]+l['xs'][1])/2; cy = y0 + (cx-x0)*vy/vx if abs(vx)>1e-6 else y0
    cv2.putText(out, str(k), (int(cx), int(cy)-3), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0,255,255), 2)
out = cv2.resize(out, None, fx=1.5, fy=1.5)
cv2.imwrite('proto/lines_labeled.png', out)
json.dump(lines, open('proto/lines.json','w'), indent=1)
for k,l in enumerate(lines): print(k, 'angle', round(np.degrees(np.arctan2(l['d'][1], l['d'][0]))%180,1), 'len', round(l['len']), 'x-range', [round(v) for v in l['xs']])

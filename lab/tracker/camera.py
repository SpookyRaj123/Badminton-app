# Refine the camera: for each focal length, solve the full pose with solvePnP from court-floor points
# (projected by the fitted homography) plus the near net-post top seen in the frame (808,179) at 1.55 m.
import numpy as np, cv2, json
H = np.load('proto/H.npy'); Hh, W = cv2.imread('proto/frame2.png').shape[:2]
floor = np.array([[x, y, 0] for x in (0, 0.46, 3.05, 5.64, 6.10) for y in (0, 1.98, 5.94, 6.70)], float)
img = cv2.perspectiveTransform(floor[None, :, :2].astype(np.float32), H)[0].astype(float)
# Extra clue: the top of the net post on the X = 0 sideline (1.55 m) as seen in frame2.png. Set to None to skip.
POST_PX = (808.0, 179.0)   # test clip
post3d, post2d = np.array([[0, 0, 1.55]]), np.array([POST_PX or (0, 0)], float)
def solve(f, use_post=POST_PX is not None):
    K = np.array([[f, 0, W/2], [0, f, Hh/2], [0, 0, 1.0]])
    P3 = np.vstack([floor, post3d]) if use_post else floor
    P2 = np.vstack([img, post2d]) if use_post else img
    ok, rv, tv = cv2.solvePnP(P3, P2, K, None, flags=cv2.SOLVEPNP_ITERATIVE)
    pr = cv2.projectPoints(P3, rv, tv, K, None)[0][:, 0]
    e = np.linalg.norm(pr - P2, axis=1)
    return e, K, rv, tv
def f_from_H():
    # Without the post: the court's two directions must be at right angles in 3D (r1 . r2 = 0).
    G = np.array([[1, 0, -W/2], [0, 1, -Hh/2], [0, 0, 1.0]]) @ H; h1, h2 = G[:, 0], G[:, 1]
    return float(np.sqrt(-(h1[0]*h2[0] + h1[1]*h2[1]) / (h1[2]*h2[2])))
if POST_PX is None: f = f_from_H()
else: f = min(((solve(f)[0].sum(), f) for f in np.arange(350, 1600, 5)))[1]
e, K, rv, tv = solve(f)
R = cv2.Rodrigues(rv)[0]; t = tv[:, 0]; C = -R.T @ t
print('f', f, 'HFOV', round(np.degrees(2*np.arctan(W/2/f)), 1), 'floor err mean', e[:-1].mean().round(2), 'post err', e[-1].round(2) if POST_PX else '-')
print('camera position', C.round(2))
pr = lambda P: cv2.projectPoints(np.array([P], float), rv, tv, K, None)[0][0, 0].round(1)
print('far post top (6.1,0,1.55) ->', pr([6.1, 0, 1.55]), ' net centre top (3.05,0,1.524) ->', pr([3.05, 0, 1.524]))
json.dump(dict(f=float(f), cx=W/2, cy=Hh/2, R=R.tolist(), t=t.tolist(), C=C.tolist(), W=W, H=Hh), open('proto/camera.json', 'w'), indent=1)
# Draw a 3D check: net posts, net top, and a 1.75 m vertical pole at each corner.
im = cv2.imread('proto/frame2.png')
def line3(a, b, col):
    p = cv2.projectPoints(np.array([a, b], float), rv, tv, K, None)[0][:, 0].astype(int)
    cv2.line(im, tuple(p[0]), tuple(p[1]), col, 2)
for x in (0, 6.1): line3([x, 0, 0], [x, 0, 1.55], (0, 0, 255))
line3([0, 0, 1.55], [3.05, 0, 1.524], (0, 0, 255)); line3([3.05, 0, 1.524], [6.1, 0, 1.55], (0, 0, 255))
for x, y in ((0, 6.7), (6.1, 6.7), (0, -6.7), (6.1, -6.7)): line3([x, y, 0], [x, y, 1.75], (255, 0, 255))
cv2.imwrite('proto/camera_check.png', im)

# Calibrate any fixed-camera video by hand: give the pixel positions of the four outer (doubles)
# court corners as you see them in a frame, and this writes proto/H.npy for track.py.
#   python calibrate.py NEAR_LEFT NEAR_RIGHT FAR_RIGHT FAR_LEFT      (each as x,y in pixels)
# "Near" = the half closer to the camera; left/right as seen in the image. Works for a camera behind
# the near baseline. For a side-on camera, use fit.py's approach (line detection) or swap corners so
# the near half is still the one on the camera's side.
import sys, numpy as np, cv2
if len(sys.argv) != 5:
    sys.exit('usage: calibrate.py NEAR_LEFT NEAR_RIGHT FAR_RIGHT FAR_LEFT   (each x,y in pixels)')
px = np.array([[float(v) for v in a.split(',')] for a in sys.argv[1:]], np.float32)
# Court frame: X across 0..6.10, Y from the net (near half positive), camera looking toward -Y.
court = np.array([[6.10, 6.70], [0.0, 6.70], [0.0, -6.70], [6.10, -6.70]], np.float32)
H, _ = cv2.findHomography(court, px)
np.save('proto/H.npy', H)
print('saved proto/H.npy')

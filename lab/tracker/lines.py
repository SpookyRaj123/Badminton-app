import cv2, numpy as np, sys
img = cv2.imread(sys.argv[1]); H, W = img.shape[:2]
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
# court lines: bright, unsaturated pixels on the green floor (lower part of frame)
mask = ((hsv[:,:,1] < 60) & (hsv[:,:,2] > 170)).astype(np.uint8) * 255
mask[:int(H*0.52)] = 0                     # ignore stands/walls above the floor
mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((2,2), np.uint8))
cv2.imwrite('proto/mask.png', mask)
segs = cv2.HoughLinesP(mask, 1, np.pi/360, 60, minLineLength=60, maxLineGap=12)
out = img.copy()
for i,(x1,y1,x2,y2) in enumerate(segs[:,0]):
    cv2.line(out,(x1,y1),(x2,y2),(0,0,255),1)
cv2.imwrite('proto/segs.png', out)
print(len(segs), 'segments')

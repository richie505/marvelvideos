#!/usr/bin/env python3
"""Pick where to aim the camera in each shot, so a full-screen (cover) crop lands on the
figures, faces and speech bubbles instead of cutting them in half.

For every shot it builds a detail map of the panel (edge strength, blurred; the outer
border and flat paper ignored), slides the 16:9 window that a full-screen crop shows,
and keeps the window holding the most detail (with a light pull toward the centre).
Writes shot["focus"] = [fx, fy], the panel point to put at screen centre.

Usage: python3 tools/focus.py <project dir with shots.json> [--width 1920 --height 1080]
"""
import argparse, json
import cv2
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("project"); ap.add_argument("--width", type=int, default=1920); ap.add_argument("--height", type=int, default=1080)
a = ap.parse_args()
W, H = a.width, a.height
path = f"{a.project}/shots.json"
data = json.load(open(path))

for i, s in enumerate(data["shots"]):
    img = cv2.imread(f"{a.project}/{s['file']}")
    h0, w0 = img.shape[:2]
    k = 480 / max(h0, w0)
    small = cv2.resize(img, (max(1, int(w0 * k)), max(1, int(h0 * k))), interpolation=cv2.INTER_AREA)
    h, w = small.shape[:2]
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32)
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0); gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1)
    detail = np.sqrt(gx * gx + gy * gy)
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV).astype(np.float32)
    detail *= 0.6 + 0.4 * (hsv[..., 1] / 255)  # colour art counts more than bare linework/paper
    m = max(2, int(0.03 * min(h, w)))
    detail[:m, :] = 0; detail[-m:, :] = 0; detail[:, :m] = 0; detail[:, -m:] = 0  # panel borders
    detail = cv2.GaussianBlur(detail, (0, 0), 0.04 * max(h, w))

    cover = max(W / w, H / h)
    ww, wh = min(w, W / cover / 0.92), min(h, H / cover / 0.92)  # window a little smaller: push-ins zoom ~8%
    ww, wh = max(1, int(ww)), max(1, int(wh))
    ii = cv2.integral(detail)
    best, bx, by = -1e18, 0, 0
    total = ii[-1, -1] + 1e-6
    for y in range(0, h - wh + 1, max(1, (h - wh) // 40 or 1)):
        for x in range(0, w - ww + 1, max(1, (w - ww) // 40 or 1)):
            sc = (ii[y + wh, x + ww] - ii[y, x + ww] - ii[y + wh, x] + ii[y, x]) / total
            cx, cy = (x + ww / 2) / w - 0.5, (y + wh / 2) / h - 0.5
            sc -= 0.08 * abs(cx)  # light pull to the centre horizontally
            sc -= 0.25 * (cy + 0.5) * (1 - wh / h)  # vertically, favour the top: heads sit above the bodies

            if sc > best:
                best, bx, by = sc, x, y
    s["focus"] = [round((bx + ww / 2) / w, 3), round((by + wh / 2) / h, 3)]

json.dump(data, open(path, "w"))
print(len(data["shots"]), "shots focused")

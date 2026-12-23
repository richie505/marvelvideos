#!/usr/bin/env python3
"""Pick where to aim the camera in each shot, so a full-screen (cover) crop lands on the
characters and their action, not on speech bubbles or captions, and doesn't cut figures in half.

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

def text_mask(small, hsv):
    """1 where a speech balloon or caption box is, 0 elsewhere (float, softened at the edges).

    Caption: a near-rectangular pale box with lettering. Balloon: a white, unshaded shape with
    lettering. Pale skin fails both (it is neither boxy nor colourless), so faces stay in."""
    h, w = small.shape[:2]
    sat, val = hsv[..., 1], hsv[..., 2]
    raw = ((val > 185) & (sat < 110)).astype(np.uint8)
    k = max(3, int(0.012 * max(h, w)) | 1)
    closed = cv2.morphologyEx(raw, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    dark = (val < 95).astype(np.uint8)
    out = np.zeros((h, w), np.uint8)
    for pale in (raw, closed):  # closing joins broken outlines but can glue a box to a face
        for c in cv2.findContours(pale, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]:
            area = cv2.contourArea(c)
            if area < 0.002 * h * w or area > 0.45 * h * w:
                continue
            x, y, bw, bh = cv2.boundingRect(c)
            fill = area / (bw * bh)
            blob = np.zeros((h, w), np.uint8)
            cv2.drawContours(blob, [c], -1, 1, -1)
            ink = (dark & blob).sum() / max(1, blob.sum())
            paper = (blob > 0) & (dark == 0)
            caption = fill >= 0.85 and 0.04 < ink < 0.45
            balloon = (fill >= 0.45 and 0.02 < ink < 0.4
                       and np.median(sat[paper]) < 45 and np.median(val[paper]) > 210)
            if caption or balloon:
                out |= blob
    out = cv2.dilate(out, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    return cv2.GaussianBlur(out.astype(np.float32), (0, 0), k / 2)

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
    # Lettering has the strongest edges on a page, so an edge map alone aims at speech bubbles
    # and captions. Find them (pale, flat boxes holding dark strokes) and nearly mute them, then
    # give skin tones and saturated art extra weight, so the camera lands on the characters.
    detail *= 1 - 0.92 * text_mask(small, hsv)
    hue, sat, val = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    skin = (((hue <= 16) | (hue >= 168)) & (sat > 45) & (sat < 210) & (val > 80)).astype(np.float32)
    skin = cv2.GaussianBlur(skin, (0, 0), 0.01 * max(h, w))
    detail *= 1 + 0.9 * skin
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
            sc -= 0.12 * (cy + 0.5) * (1 - wh / h)  # vertically, favour the top: heads sit above the bodies

            if sc > best:
                best, bx, by = sc, x, y
    s["focus"] = [round((bx + ww / 2) / w, 3), round((by + wh / 2) / h, 3)]

json.dump(data, open(path, "w"))
print(len(data["shots"]), "shots focused")

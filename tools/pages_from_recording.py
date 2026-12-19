#!/usr/bin/env python3
"""Pull clean comic pages out of a screen recording of the Marvel app.

Usage:
    python3 tools/pages_from_recording.py <recording.mp4> <out_pages_dir> [--debug]
        [--crop X,Y,W,H] [--min-hold 0.8] [--fps 6]

How it works:
  1. Samples the video (--fps per second) and measures how much each frame changes.
  2. A run of nearly identical frames lasting at least --min-hold seconds is one page
     on screen; page turns, swipes and fades fall between runs and are skipped.
  3. From the middle of each run it keeps the sharpest frame (least motion blur).
  4. Drops a run that shows the same page as the one before (e.g. a toolbar popped up).
  5. Crops away the app's background and bars: finds the page as the large area that
     differs from the screen's border colour. --crop overrides this with a fixed box.

Writes 01.png, 02.png, ... into the output folder, ready for extract_panels.py.
With --debug it also writes _contact.jpg: every kept page side by side, to check order.
"""
import argparse
import sys
from pathlib import Path

import cv2
import numpy as np


def small(gray):
    return cv2.resize(gray, (160, 90), interpolation=cv2.INTER_AREA).astype(np.float32)


def sharpness(gray):
    return cv2.Laplacian(gray, cv2.CV_64F).var()


def find_page(frame):
    """Bounding box of the page: the biggest region unlike the screen border colour."""
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape
    b = max(4, h // 100)
    border = np.concatenate([gray[:b].ravel(), gray[-b:].ravel(), gray[:, :b].ravel(), gray[:, -b:].ravel()])
    bg = np.median(border)
    mask = (np.abs(gray.astype(np.int16) - bg) > 18).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
    n, _, stats, _ = cv2.connectedComponentsWithStats(mask)
    if n <= 1:
        return 0, 0, w, h
    i = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    x, y, bw, bh, area = stats[i]
    if area < 0.15 * w * h:  # nothing convincing: keep the whole frame
        return 0, 0, w, h
    return x, y, bw, bh


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("out_dir")
    ap.add_argument("--fps", type=float, default=6)
    ap.add_argument("--min-hold", type=float, default=0.8, help="seconds a page must stay still")
    ap.add_argument("--still", type=float, default=2.0, help="max mean pixel change for 'still' frames")
    ap.add_argument("--same-page", type=float, default=6.0, help="max change to treat two runs as one page")
    ap.add_argument("--crop", help="fixed X,Y,W,H crop instead of automatic page detection")
    ap.add_argument("--debug", action="store_true")
    a = ap.parse_args()

    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        sys.exit(f"cannot open {a.video}")
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30
    step = max(1, round(src_fps / a.fps))

    # 1-2: sample frames, split into still runs
    runs, cur, prev, idx = [], [], None, 0
    while True:
        ok = cap.grab()
        if not ok:
            break
        if idx % step == 0:
            ok, frame = cap.retrieve()
            if not ok:
                break
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            s = small(gray)
            diff = 999.0 if prev is None else float(np.mean(np.abs(s - prev)))
            prev = s
            if diff <= a.still and cur:
                cur.append((idx, frame, gray))
            else:
                if cur:
                    runs.append(cur)
                cur = [(idx, frame, gray)]
        idx += 1
    if cur:
        runs.append(cur)
    cap.release()

    min_len = max(2, int(a.min_hold * a.fps))
    runs = [r for r in runs if len(r) >= min_len]
    if not runs:
        sys.exit("no still pages found: hold each page longer, or lower --min-hold")

    # 3-4: sharpest frame from the middle of each run, skipping repeats of the same page
    pages, last = [], None
    for r in runs:
        lo, hi = len(r) // 5, max(len(r) // 5 + 1, len(r) - len(r) // 5)
        best = max(r[lo:hi], key=lambda t: sharpness(t[2]))
        s = small(best[2])
        if last is not None and float(np.mean(np.abs(s - last))) <= a.same_page:
            # same page again: keep whichever capture is sharper
            if sharpness(best[2]) > sharpness(pages[-1][2]):
                pages[-1] = best
            continue
        pages.append(best)
        last = s

    # 5: crop and save
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    fixed = [int(v) for v in a.crop.split(",")] if a.crop else None
    thumbs = []
    for n, (fi, frame, _) in enumerate(pages, 1):
        x, y, w, h = fixed or find_page(frame)
        page = frame[y:y + h, x:x + w]
        cv2.imwrite(str(out / f"{n:02d}.png"), page)
        thumbs.append(cv2.resize(page, (int(300 * page.shape[1] / page.shape[0]), 300)))
        print(f"{n:02d}.png  from {fi / src_fps:6.1f}s  {w}x{h}")
    if a.debug and thumbs:
        rows = [np.hstack(thumbs[i:i + 8]) for i in range(0, len(thumbs), 8)]
        width = max(r.shape[1] for r in rows)
        rows = [cv2.copyMakeBorder(r, 0, 0, 0, width - r.shape[1], cv2.BORDER_CONSTANT) for r in rows]
        cv2.imwrite(str(out / "_contact.jpg"), np.vstack(rows))
    print(f"{len(pages)} pages -> {out}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Cut comic pages into single panels, in reading order.

Usage:
    python3 tools/extract_panels.py <pages_dir> <out_dir> [--debug]

Pages are read in filename order (name them 01.jpg, 02.jpg, ...).
Writes <out_dir>/p01_01.png, p01_02.png, ... plus <out_dir>/panels.json,
and with --debug a preview of each page with the detected boxes drawn on it.

Detection: estimate the gutter colour from the page border, mark every pixel
that differs from it as artwork, close small gaps, and take each large
connected blob as a panel. Splash pages come out as one panel. Anything odd
can be fixed by hand: edit panels.json or crop the file yourself.
"""
import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

IMG_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def gutter_colour(gray: np.ndarray) -> float:
    b = max(4, min(gray.shape) // 100)
    border = np.concatenate([gray[:b].ravel(), gray[-b:].ravel(),
                             gray[:, :b].ravel(), gray[:, -b:].ravel()])
    return float(np.median(border))


def detect(page: np.ndarray, min_frac: float = 0.02):
    gray = cv2.cvtColor(page, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape
    bg = gutter_colour(gray)
    art = (np.abs(gray.astype(np.int16) - bg) > 30).astype(np.uint8) * 255
    k = max(3, min(h, w) // 250)
    art = cv2.morphologyEx(art, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
    contours, _ = cv2.findContours(art, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    boxes = []
    for c in contours:
        x, y, bw, bh = cv2.boundingRect(c)
        if bw * bh >= min_frac * w * h and bw > w * 0.08 and bh > h * 0.05:
            boxes.append([x, y, bw, bh])
    # drop boxes that sit inside another box (e.g. balloons breaking out)
    boxes = [b for b in boxes if not any(
        o is not b and o[0] <= b[0] and o[1] <= b[1] and
        o[0] + o[2] >= b[0] + b[2] and o[1] + o[3] >= b[1] + b[3] for o in boxes)]
    if not boxes:
        boxes = [[0, 0, w, h]]
    return reading_order(boxes)


def reading_order(boxes):
    """Group into rows by vertical overlap, then left to right within a row."""
    boxes = sorted(boxes, key=lambda b: b[1])
    rows = []
    for b in boxes:
        for row in rows:
            top = min(r[1] for r in row)
            bottom = max(r[1] + r[3] for r in row)
            overlap = min(bottom, b[1] + b[3]) - max(top, b[1])
            if overlap > 0.5 * min(b[3], bottom - top):
                row.append(b)
                break
        else:
            rows.append([b])
    return [b for row in rows for b in sorted(row, key=lambda r: r[0])]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pages_dir")
    ap.add_argument("out_dir")
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--pad", type=int, default=6)
    a = ap.parse_args()

    pages = sorted(p for p in Path(a.pages_dir).iterdir()
                   if p.suffix.lower() in IMG_EXT and not p.name.startswith("_"))
    if not pages:
        sys.exit(f"no page images in {a.pages_dir}")
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    manifest = []
    for pi, path in enumerate(pages, 1):
        page = cv2.imread(str(path))
        if page is None:
            print(f"skip unreadable {path.name}")
            continue
        h, w = page.shape[:2]
        boxes = detect(page)
        preview = page.copy()
        for ni, (x, y, bw, bh) in enumerate(boxes, 1):
            x0, y0 = max(0, x - a.pad), max(0, y - a.pad)
            x1, y1 = min(w, x + bw + a.pad), min(h, y + bh + a.pad)
            name = f"p{pi:02d}_{ni:02d}.png"
            cv2.imwrite(str(out / name), page[y0:y1, x0:x1])
            manifest.append({"id": name[:-4], "file": name, "page": path.name,
                             "box": [x0, y0, x1 - x0, y1 - y0],
                             "width": x1 - x0, "height": y1 - y0})
            cv2.rectangle(preview, (x0, y0), (x1, y1), (0, 0, 255), max(3, w // 300))
            cv2.putText(preview, str(ni), (x0 + 10, y0 + 60), cv2.FONT_HERSHEY_SIMPLEX,
                        max(1.5, w / 800), (0, 0, 255), max(3, w // 300))
        if a.debug:
            cv2.imwrite(str(out / f"_debug_{path.stem}.jpg"), preview)
        print(f"{path.name}: {len(boxes)} panels")
    (out / "panels.json").write_text(json.dumps(manifest, indent=2))
    print(f"{len(manifest)} panels -> {out}")


if __name__ == "__main__":
    main()

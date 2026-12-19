#!/usr/bin/env python3
"""Contact sheet of every shot in order, with its narration, to check framing before rendering.

Usage: python3 tools/shot_sheet.py <project_public_dir> <out.jpg> [--per-row 6]
(reads <project_public_dir>/shots.json written by make_voice.py)
"""
import argparse
import json
import textwrap
from pathlib import Path

import cv2
import numpy as np

TW, TH = 320, 180  # each cell is a 16:9 thumbnail, framed like the video does


def cell(img, label, text):
    h, w = img.shape[:2]
    s = max(TW / w, TH / h)  # "cover" framing, as in the renderer
    r = cv2.resize(img, (max(TW, round(w * s)), max(TH, round(h * s))), interpolation=cv2.INTER_AREA)
    y0, x0 = (r.shape[0] - TH) // 2, (r.shape[1] - TW) // 2
    thumb = r[y0:y0 + TH, x0:x0 + TW]
    box = np.full((TH + 70, TW, 3), 30, np.uint8)
    box[:TH] = thumb
    cv2.putText(box, label, (6, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 4)
    cv2.putText(box, label, (6, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1)
    for i, ln in enumerate(textwrap.wrap(text, 52)[:4]):
        cv2.putText(box, ln, (4, TH + 16 + i * 16), cv2.FONT_HERSHEY_SIMPLEX, 0.38, (230, 230, 230), 1)
    return box


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("project_dir")
    ap.add_argument("out")
    ap.add_argument("--per-row", type=int, default=6)
    a = ap.parse_args()
    d = Path(a.project_dir)
    shots = json.loads((d / "shots.json").read_text())["shots"]
    cells = [cell(cv2.imread(str(d / s["file"])), f"{i + 1} {s['motion']} {s['end'] - s['start']:.1f}s", s["text"])
             for i, s in enumerate(shots)]
    blank = np.zeros_like(cells[0])
    rows = []
    for i in range(0, len(cells), a.per_row):
        row = cells[i:i + a.per_row]
        row += [blank] * (a.per_row - len(row))
        rows.append(np.hstack(row))
    cv2.imwrite(a.out, np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(f"{len(shots)} shots -> {a.out}")


if __name__ == "__main__":
    main()

"""Shrink panel images to the most pixels they can ever fill on screen, to speed up rendering.

Usage: python3 tools/shrink_panels.py video/public/<project> [--margin 1.5]

Each panel is drawn at `cover` scale (fill 1920x1080) times at most ~1.4 zoom, so a file
larger than that only costs decode time. Files are resized in place; shot width/height in
shots.json are left as they are, because the composition lays panels out from those numbers,
not from the file's pixels, so the framing does not change.
"""
import argparse, json, os
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("dir")
ap.add_argument("--margin", type=float, default=1.5)
a = ap.parse_args()

W, H = 1920, 1080
shots = json.load(open(os.path.join(a.dir, "shots.json")))["shots"]
need = {}
for s in shots:
    cover = max(W / s["width"], H / s["height"])
    scale = min(1.0, cover * a.margin)  # never upscale the file
    need[s["file"]] = max(need.get(s["file"], 0), scale)

before = after = 0
for f, scale in need.items():
    p = os.path.join(a.dir, f)
    before += os.path.getsize(p)
    if scale < 0.97:
        im = Image.open(p)
        nw, nh = round(im.width * scale), round(im.height * scale)
        im.resize((nw, nh), Image.LANCZOS).save(p, optimize=False, compress_level=3)
    after += os.path.getsize(p)
print(f"{len(need)} panels: {before/1e6:.0f} MB -> {after/1e6:.0f} MB")

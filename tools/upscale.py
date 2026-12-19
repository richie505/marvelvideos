#!/usr/bin/env python3
"""AI-upscale comic pages (Real-ESRGAN, anime/line-art model) so panels stay sharp at 1080p.

Usage:
    python3 tools/upscale.py <pages_dir> <out_dir> [--scale 3] [--model models/RealESRGAN_x4plus_anime_6B.pth]

Runs the 4x model in tiles (CPU-friendly), then resizes to --scale. Skips pages already done.
Model download (17 MB):
  https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.2.4/RealESRGAN_x4plus_anime_6B.pth
"""
import argparse
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from spandrel import ModelLoader

IMG_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def run_tiled(model, img, tile=256, pad=16):
    """img: HxWx3 float32 RGB 0..1 -> upscaled by model.scale."""
    s = model.scale
    h, w = img.shape[:2]
    out = np.zeros((h * s, w * s, 3), np.float32)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            y0, x0 = max(0, y - pad), max(0, x - pad)
            y1, x1 = min(h, y + tile + pad), min(w, x + tile + pad)
            t = torch.from_numpy(img[y0:y1, x0:x1].transpose(2, 0, 1)).unsqueeze(0)
            with torch.inference_mode():
                r = model(t).squeeze(0).clamp(0, 1).numpy().transpose(1, 2, 0)
            ty, tx = (y - y0) * s, (x - x0) * s
            th, tw = (min(y + tile, h) - y) * s, (min(x + tile, w) - x) * s
            out[y * s:y * s + th, x * s:x * s + tw] = r[ty:ty + th, tx:tx + tw]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pages_dir")
    ap.add_argument("out_dir")
    ap.add_argument("--scale", type=float, default=3)
    ap.add_argument("--grain", type=float, default=0.25,
                    help="share of a plain Lanczos enlargement blended back in to keep the art's texture (0-1)")
    ap.add_argument("--model", default=str(Path(__file__).resolve().parent.parent / "models/RealESRGAN_x4plus_anime_6B.pth"))
    a = ap.parse_args()

    torch.set_num_threads(max(1, torch.get_num_threads()))
    model = ModelLoader().load_from_file(a.model).eval()
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    pages = sorted(p for p in Path(a.pages_dir).iterdir() if p.suffix.lower() in IMG_EXT and not p.name.startswith("_"))
    for p in pages:
        dst = out / (p.stem + ".png")
        if dst.exists():
            continue
        t0 = time.time()
        bgr = cv2.imread(str(p))
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255
        up = run_tiled(model.model, rgb)
        h, w = bgr.shape[:2]
        size = (round(w * a.scale), round(h * a.scale))
        up = cv2.resize(up, size, interpolation=cv2.INTER_AREA)
        if a.grain > 0:
            plain = cv2.resize(rgb, size, interpolation=cv2.INTER_LANCZOS4)
            up = np.clip(up * (1 - a.grain) + plain * a.grain, 0, 1)
        cv2.imwrite(str(dst), cv2.cvtColor((up * 255).round().astype(np.uint8), cv2.COLOR_RGB2BGR))
        print(f"{p.name}: {w}x{h} -> {up.shape[1]}x{up.shape[0]} in {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()

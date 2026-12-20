#!/usr/bin/env python3
"""Fit the visuals to the narrator's voice. Writes into shots.json:
  env        loudness envelope of voice.mp3, one 0..1 value per video frame (30 fps)
  per shot:  mood  - the narrator's tone tag on that line ([dramatic], [ominous], [wry], ...)
             wps   - speaking pace of the line, words per second
             pause - seconds of silence before the line starts
             fx    - optional extras from fx.json (only {"match", "type": "cover3d"})
No text is put on screen; ComicVideo turns these into camera, grade and transition choices.

Usage: python3 tools/add_fx.py <beats.txt> <project dir with shots.json + voice.mp3> [--fx x.fx.json]
"""
import argparse, json, re, subprocess
import numpy as np

FPS = 30
ap = argparse.ArgumentParser()
ap.add_argument("beats"); ap.add_argument("project"); ap.add_argument("--fx")
a = ap.parse_args()
shots_path = f"{a.project}/shots.json"

# --- moods from the beats file, carried within each paragraph (voice take)
TAG = re.compile(r"\[([a-z ]+)\]")
moods = []
for line in open(a.beats):
    line = line.strip()
    if not line or line.startswith("#"):
        continue
    tags = [t for t in TAG.findall(line.split("|", 2)[2]) if t != "beat"]  # [beat] is a pause, not a tone
    moods.append(tags[-1] if tags else "neutral")

# --- loudness envelope
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f"{a.project}/voice.mp3", "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                     capture_output=True, check=True).stdout
x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
hop = 16000 // FPS
n = len(x) // hop
rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-10)
db = 20 * np.log10(rms)
lin = np.clip((db + 45) / 33, 0, 1)
env = np.zeros_like(lin); v = 0.0
for i, t in enumerate(lin):  # fast attack, slow release
    v = v + (t - v) * (0.6 if t > v else 0.12)
    env[i] = v
silent = lin < 0.12

data = json.load(open(shots_path))
shots = data["shots"]
if len(shots) != len(moods):
    raise SystemExit(f"{len(shots)} shots but {len(moods)} beat lines")

norm = lambda t: re.sub(r"[^a-z0-9 ]", "", TAG.sub("", t.lower()))
for s, mood in zip(shots, moods):
    for k in ("section", "sectionStart", "sectionIndex", "fx"):
        s.pop(k, None)
    s["mood"] = mood
    s["wps"] = round(len(norm(s["text"]).split()) / max(0.5, s["end"] - s["start"]), 2)
    # silence run that ends around the shot start
    f = min(n - 1, int(s["start"] * FPS) + 6)
    while f > 0 and not silent[f]:
        f -= 1
    run = 0
    while f > 0 and silent[f]:
        run += 1; f -= 1
    s["pause"] = round(run / FPS, 2) if int(s["start"] * FPS) + 6 - (f + run) < 15 else 0.0

if a.fx:
    for f in json.load(open(a.fx)):
        f = dict(f); key = norm(f.pop("match"))
        hit = next(s for s in shots if key in norm(s["text"]))
        hit.setdefault("fx", []).append(f)

data["env"] = [round(float(e), 2) for e in env]
json.dump(data, open(shots_path, "w"))
from collections import Counter
print(Counter(moods).most_common())
print("pauses >0.6s:", sum(s["pause"] > 0.6 for s in shots), " pace range:", min(s["wps"] for s in shots), max(s["wps"] for s in shots))

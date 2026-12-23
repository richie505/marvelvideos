#!/usr/bin/env python3
"""Fit the visuals to the narrator's voice. Writes into shots.json:
  env        loudness envelope of voice.mp3, one 0..1 value per video frame (30 fps)
  per shot:  mood  - the narrator's tone tag on that line ([dramatic], [ominous], [wry], ...)
             wps   - speaking pace of the line, words per second
             pause - seconds of silence before the line starts
             scene - true where a new scene ("# --- NAME ---" in the beats) starts; no title is shown
             fx    - from fx.json ({"match": narration words, "type": ...}): cover3d title, counter, stamp,
                     swap (shot/reverse-shot: "dir" ltr|rtl, glide at "atPhrase"), focus (lock aim x,y)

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
moods, scene_starts, new_scene = [], [], False
for line in open(a.beats):
    line = line.strip()
    if re.match(r"#\s*---", line):
        new_scene = True; continue
    if not line or line.startswith("#"):
        continue
    scene_starts.append(new_scene); new_scene = False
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
for i, (s, mood) in enumerate(zip(shots, moods)):
    for k in ("section", "sectionStart", "sectionIndex", "fx", "scene", "action"):
        s.pop(k, None)
    if scene_starts[i] and i > 0:
        s["scene"] = True  # a new scene starts here: gets a wipe + light leak, never a title card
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
        if f.get("type") == "recap":  # {"type": "recap", "shots": [1-based]}: flashback to earlier issues
            for n in f["shots"]:
                shots[n - 1]["recap"] = True
            for k, s in enumerate(shots):
                prev = shots[k - 1].get("recap") if k else False
                if s.get("recap") and not prev:
                    s["recapEdge"] = "in"
                elif prev and not s.get("recap"):
                    s["recapEdge"] = "out"
            continue
        if f.get("type") == "action":  # {"type": "action", "shots": [1-based shot numbers]}: fight runs get whips
            for n in f["shots"]:
                shots[n - 1]["action"] = True
            continue
        f = dict(f); key = norm(f.pop("match"))
        hit = next(s for s in shots if key in norm(s["text"]))
        if "atPhrase" in f:  # the moment this phrase starts, by its share of the line
            words = norm(hit["text"]).split(); ph = norm(f.pop("atPhrase")).split()
            i = next((k for k in range(len(words)) if words[k:k + len(ph)] == ph), None)
            if i is None:
                raise SystemExit(f"phrase not in line: {' '.join(ph)}")
            wt = hit.get("words")
            f["at"] = round(wt[i] if wt and len(wt) == len(words) else i / max(1, len(words)) * (hit["end"] - hit["start"]), 2)
        if "atWord" in f:  # place the overlay where that word falls, by its share of the line
            words = norm(hit["text"]).split(); w = norm(f.pop("atWord")).split()[0]
            i = words.index(w) if w in words else 0
            wt = hit.get("words")
            if wt and len(wt) == len(words):  # real word timing from the voice take
                f["at"] = round(max(0.0, wt[i] - (0.0 if f["type"] == "sfx" else 0.12)), 2)
            else:
                f["at"] = round(max(0.1, i / max(1, len(words)) * (hit["end"] - hit["start"]) - 0.2), 2)
        hit.setdefault("fx", []).append(f)
        print("fx", f["type"], "->", hit["text"][:50])

data["env"] = [round(float(e), 2) for e in env]
json.dump(data, open(shots_path, "w"))
from collections import Counter
print(Counter(moods).most_common())
print("pauses >0.6s:", sum(s["pause"] > 0.6 for s in shots), " pace range:", min(s["wps"] for s in shots), max(s["wps"] for s in shots))

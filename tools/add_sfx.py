#!/usr/bin/env python3
"""Sound-design layer: builds <project>/sfx.wav, timed to the visuals, and writes the camera-kick
impact frames into shots.json (ComicVideo shakes on them).

Cues come from two places:
  * automatic, from the same transition rules as ComicVideo.tsx (transIn): whoosh on whips and slides,
    soft swoosh on scene changes / wipes / swap glides, rewind on recap edges, stamp slam, counter ticks,
    riser + boom under the 3D cover.
  * hand-placed, from fx.json entries {"type": "sfx", "match": ..., "atWord"/"atPhrase": ..., "sound": "gunshot",
    "gain": dB (optional), "kick": 0..1 (optional camera shake)} (add_fx.py copies them into shot.fx).

Sounds live in sfx/<name>.mp3 (ElevenLabs sound effects, kept out of git).

Usage: python3 tools/add_sfx.py video/public/<project> [--sfx sfx] [--level 0]
Mix it under the loudness-normalised voice (see the render script), before the music.
"""
import argparse, json, subprocess
from pathlib import Path
import numpy as np

SR, FPS = 48000, 30
ap = argparse.ArgumentParser()
ap.add_argument("project"); ap.add_argument("--sfx", default="sfx"); ap.add_argument("--level", type=float, default=0.0)
a = ap.parse_args()

# default level (dB under full scale after peak-normalising), max length (s), camera kick
SOUND = {
    "whoosh": (-17, 1.2, 0), "swoosh_soft": (-20, 1.6, 0), "rewind": (-18, 1.4, 0), "riser": (-17, 2.1, 0),
    "stamp": (-12, 0.9, 0.6), "tick": (-24, 2.0, 0), "boom": (-11, 3.5, 0.9), "gunshot": (-12, 1.6, 0.7),
    "glass": (-14, 2.2, 0.4), "stab": (-12, 1.2, 0.6), "explosion": (-10, 4.5, 1.0), "demon": (-17, 3.0, 0),
    "heartbeat": (-14, 2.5, 0.25), "blade": (-16, 1.4, 0), "thud": (-13, 1.5, 0.5),
    # from the user's Drive "Comic Audio Library/SFX"
    "murmur": (-26, 6.0, 0), "monster_roar": (-15, 3.0, 0.3), "zombie_snarl": (-18, 3.0, 0),
    "explosion_distant": (-12, 2.2, 0.6), "rifle_echo": (-13, 3.0, 0.5), "autogun": (-15, 2.5, 0.3),
}
HOT = {"dramatic", "intense"}; DARK = {"ominous", "menacing", "grim"}
ENERGY = HOT | {"excited", "angry"}

cache = {}
def load(name):
    if name not in cache:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f"{a.sfx}/{name}.mp3", "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
                             capture_output=True, check=True).stdout
        x = np.frombuffer(raw, np.float32).copy()
        x /= max(1e-6, np.abs(x).max())
        n = int(SOUND[name][1] * SR)
        if len(x) > n:
            x = x[:n]; f = min(len(x), int(0.4 * SR)); x[-f:] *= np.linspace(1, 0, f)
        cache[name] = x
    return cache[name]

def trans_in(s, i, scene_no):  # mirror of transIn in ComicVideo.tsx
    p = s.get("pause", 0); mood = s.get("mood", "")
    if i == 0: return "cut"
    if s.get("recapEdge"): return "rewind"
    if s.get("recap"): return "fade"
    if s.get("scene"): return ["wipe", "spin", "iris", "split", "zoom"][scene_no % 5]
    if (s.get("action") or mood in ENERGY) and p < 0.6: return "punch" if i % 3 == 2 else "whip"
    if p < 0.2: return "slide" if i % 4 == 1 else "cut"
    if p < 0.6: return "zoom" if mood in DARK else ("slide" if i % 2 else "fade")
    return "wipe" if (mood in HOT or mood in DARK) else ("split" if i % 2 else "fade")

data = json.load(open(f"{a.project}/shots.json"))
shots = data["shots"]
dur = data.get("duration") or shots[-1]["end"] + 2
cues = []  # (time s, sound, gain dB, kick)
scene_no = 0
for i, s in enumerate(shots):
    scene_no += 1 if s.get("scene") else 0
    t0 = s["start"]; kind = trans_in(s, i, scene_no)
    if kind == "rewind": cues.append((t0 - 0.25, "rewind", 0, 0))
    elif kind in ("whip", "slide"): cues.append((t0 - 0.12, "whoosh", -2 if kind == "slide" else 0, 0))
    elif kind == "punch": cues.append((t0 - 0.05, "whoosh", -3, 0)); cues.append((t0 + 0.12, "thud", -6, 0.35))
    elif kind in ("spin", "iris", "split", "wipe") or (kind == "zoom" and s.get("scene")):
        cues.append((t0 - 0.2, "swoosh_soft", 0, 0))
    if s.get("motion") == "swap":
        sw = next((f for f in s.get("fx", []) if f["type"] == "swap"), {})
        cues.append((t0 + sw.get("at", (s["end"] - t0) / 2) - 0.25, "swoosh_soft", -3, 0))
    for f in s.get("fx", []):
        at = t0 + f.get("at", 0.2)
        if f["type"] == "stamp": cues.append((at + 0.05, "stamp", 0, None))
        elif f["type"] == "counter": cues.append((at, "tick", 0, 0)); cues.append((at + 1.6, "stamp", -4, 0.4))
        elif f["type"] == "cover3d": cues.append((t0 + 0.2, "riser", 0, 0)); cues.append((t0 + 2.0, "boom", -3, 0.5))
        elif f["type"] == "sfx": cues.append((at, f["sound"], f.get("gain", 0), f.get("kick")))

# thin out transition whooshes that pile up (keep hand-placed hits)
cues.sort()
out, last = [], {}
for t, name, g, k in cues:
    soft = name in ("whoosh", "swoosh_soft")
    if soft and t - last.get("soft", -9) < 0.45: continue
    if soft: last["soft"] = t
    out.append((max(0.0, t), name, g, k))

n = int((dur + 1) * SR)
track = np.zeros(n, np.float32)
impacts = []
for t, name, g, k in out:
    x = load(name) * 10 ** ((SOUND[name][0] + g + a.level) / 20)
    s0 = int(t * SR); e = min(n, s0 + len(x))
    track[s0:e] += x[: e - s0]
    kick = SOUND[name][2] if k is None else k
    if kick: impacts.append({"f": int(round(t * FPS)), "amp": round(float(kick), 2)})
peak = np.abs(track).max()
if peak > 0.9: track *= 0.9 / peak
pcm = (np.clip(track, -1, 1) * 32767).astype(np.int16).tobytes()
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", f"{a.project}/sfx.wav"],
               input=pcm, check=True)
data["impacts"] = impacts
json.dump(data, open(f"{a.project}/shots.json", "w"))
from collections import Counter
print(len(out), "cues", dict(Counter(c[1] for c in out)), "| impacts", len(impacts))

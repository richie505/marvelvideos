#!/usr/bin/env python3
"""Lay background music under a finished video without re-rendering it.

Usage:
    python3 tools/add_music.py <video.mp4> <out.mp4> <track> [track ...] [--volume 0.16] [--duck]
        tracks play one after another, looping to cover the video
    python3 tools/add_music.py <video.mp4> <out.mp4> --cues 0=a.mp3 150=b.mp3 262=c.mp3 ... [--duck]
        each cue (seconds=track) plays until the next cue; a track picks up where it last stopped
Every track is loudness-matched first, cues crossfade over 2 s, the music fades in over 2 s and out over 4 s.
With --duck it dips further while the narration speaks. The picture is copied untouched.
"""
import argparse, subprocess

ap = argparse.ArgumentParser()
ap.add_argument("video"); ap.add_argument("out"); ap.add_argument("tracks", nargs="*")
ap.add_argument("--cues", nargs="+", help="START=FILE pairs")
ap.add_argument("--volume", type=float, default=0.16, help="music level after loudness-matching to -16 LUFS")
ap.add_argument("--duck", action="store_true")
a = ap.parse_args()

def length(f):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f],
                                capture_output=True, text=True, check=True).stdout)

dur = length(a.video)
if a.cues:
    cues = sorted((float(c.split("=", 1)[0]), c.split("=", 1)[1]) for c in a.cues)
else:  # back-to-back playlist, repeated until the video is covered
    cues, t, k = [], 0.0, 0
    while t < dur:
        f = a.tracks[k % len(a.tracks)]
        cues.append((t, f)); t += length(f); k += 1
files = sorted({f for _, f in cues})
XF = 2.0
inputs, chain = ["-i", a.video], ""
for i, f in enumerate(files):
    inputs += ["-stream_loop", "-1", "-i", f]
pos = {f: 0.0 for f in files}  # where each track continues from
parts = []
for n, (start, f) in enumerate(cues):
    end = cues[n + 1][0] if n + 1 < len(cues) else dur
    seg = end - start + (XF if n + 1 < len(cues) else 0)
    k = files.index(f) + 1
    src = pos[f]
    pos[f] += end - start
    fade_in = 2.0 if n == 0 else XF
    chain += (f"[{k}:a]atrim={src:.3f}:{src + seg:.3f},asetpts=PTS-STARTPTS,aresample=44100,"
              f"aformat=channel_layouts=stereo,afade=t=in:d={fade_in},"
              f"afade=t=out:st={seg - (4 if n + 1 == len(cues) else XF):.3f}:d={4 if n + 1 == len(cues) else XF},"
              f"adelay={int(start * 1000)}:all=1[s{n}];")
    parts.append(f"[s{n}]")
# split each input when used by several cues
uses = {}
for n, (_, f) in enumerate(cues):
    uses.setdefault(files.index(f) + 1, []).append(n)
pre = ""
for k, ns in uses.items():
    if len(ns) > 1:
        pre += f"[{k}:a]loudnorm=I=-16:TP=-2,asplit={len(ns)}" + "".join(f"[in{k}_{j}]" for j in range(len(ns))) + ";"
        for j, n in enumerate(ns):
            chain = chain.replace(f"[{k}:a]atrim", f"[in{k}_{j}]atrim", 1)
    else:
        pre += f"[{k}:a]loudnorm=I=-16:TP=-2[in{k}_0];"
        chain = chain.replace(f"[{k}:a]atrim", f"[in{k}_0]atrim", 1)
chain = pre + chain
chain += "".join(parts) + f"amix=inputs={len(parts)}:normalize=0,atrim=0:{dur:.3f},volume={a.volume}[music];"
chain += "[0:a]aresample=44100,aformat=channel_layouts=stereo,asplit=2[voice][key];"
if a.duck:
    chain += "[music][key]sidechaincompress=threshold=0.03:ratio=3:attack=30:release=500[bed];"
else:
    chain += "[key]anullsink;[music]anull[bed];"
chain += "[voice][bed]amix=inputs=2:duration=first:normalize=0[aout]"
subprocess.run(["ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex", chain, "-map", "0:v", "-map", "[aout]",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", a.out], check=True)
print(len(cues), "cues ->", a.out)

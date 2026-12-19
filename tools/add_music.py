#!/usr/bin/env python3
"""Lay background music under a finished video without re-rendering it.

Usage: python3 tools/add_music.py <video.mp4> <out.mp4> <track1> [track2 ...] [--volume 0.12] [--duck]
Tracks play one after another and loop to cover the whole video. The music fades in over 2 s
and out over 4 s. With --duck, it dips further while the narration is speaking.
The picture is copied untouched.
"""
import argparse, subprocess

ap = argparse.ArgumentParser()
ap.add_argument("video"); ap.add_argument("out"); ap.add_argument("tracks", nargs="+")
ap.add_argument("--volume", type=float, default=0.12)
ap.add_argument("--duck", action="store_true")
a = ap.parse_args()

dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.video],
                           capture_output=True, text=True, check=True).stdout)
inputs = ["-i", a.video]
for t in a.tracks:
    inputs += ["-i", t]
n = len(a.tracks)
chain = "".join(f"[{k + 1}:a]aresample=44100,aformat=channel_layouts=stereo[m{k}];" for k in range(n))
chain += "".join(f"[m{k}]" for k in range(n)) + f"concat=n={n}:v=0:a=1,aloop=loop=-1:size=2e9,"
chain += f"atrim=0:{dur:.3f},volume={a.volume},afade=t=in:d=2,afade=t=out:st={max(0, dur - 4):.3f}:d=4[music];"
chain += "[0:a]aresample=44100,aformat=channel_layouts=stereo,asplit=2[voice][key];"
if a.duck:
    chain += "[music][key]sidechaincompress=threshold=0.03:ratio=4:attack=20:release=400[bed];"
else:
    chain += "[key]anullsink;[music]anull[bed];"
chain += "[voice][bed]amix=inputs=2:duration=first:normalize=0[aout]"
subprocess.run(["ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex", chain, "-map", "0:v", "-map", "[aout]",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", a.out], check=True)
print("->", a.out)

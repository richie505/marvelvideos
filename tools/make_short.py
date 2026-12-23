"""Cut a vertical Short project out of a rendered long-form project.

Usage: python3 tools/make_short.py <src_project> <start> <end> <short_name> "<hook text>"

Takes the shots of video/public/<src>/shots.json that start in [start, end), the matching slice of
voice.mp3 (loudness-normalised), and word timings from faster-whisper for captions. Writes
video/public/<short_name>/{shots.json, voice.mp3, panels/}. Render with the ComicShort composition.
"""
import json, shutil, subprocess, sys
from pathlib import Path
import numpy as np
from faster_whisper import WhisperModel

src, start, end, name, hook = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4], sys.argv[5]
pub = Path(__file__).resolve().parent.parent / "video" / "public"
s_dir, d_dir = pub / src, pub / name
(d_dir / "panels").mkdir(parents=True, exist_ok=True)

data = json.load(open(s_dir / "shots.json"))
shots = [dict(s) for s in data["shots"] if start - 0.6 <= s["start"] < end - 0.05]
dur = round(end - start, 3)
for s in shots:
    s["start"] = round(max(0, s["start"] - start), 3)
    s["end"] = round(min(dur, s["end"] - start), 3)
    shutil.copy(s_dir / s["file"], d_dir / s["file"])
shots[-1]["end"] = dur
shots[0]["start"] = 0.0

voice = d_dir / "voice.mp3"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-t", str(dur), "-i", str(s_dir / "voice.mp3"),
                "-af", "loudnorm=I=-15:TP=-1.5:LRA=11", "-ar", "44100", "-b:a", "192k", str(voice)], check=True)

pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(voice), "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                     capture_output=True, check=True).stdout
audio = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768
model = WhisperModel("base.en", device="cpu", compute_type="int8")
segs, _ = model.transcribe(audio, word_timestamps=True, beam_size=5)
heard = [{"text": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)} for sg in segs for w in sg.words]

# Captions use the script's own words (names spelled right, nothing dropped), timed by matching them to what whisper heard.
import difflib, re
norm = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())
script = " ".join(s["text"] for s in shots).split()
sm = difflib.SequenceMatcher(None, [norm(t) for t in script], [norm(w["text"]) for w in heard], autojunk=False)
times = [None] * len(script)
for a, b, n in sm.get_matching_blocks():
    for k in range(n):
        times[a + k] = (heard[b + k]["start"], heard[b + k]["end"])
known = [i for i, t in enumerate(times) if t]
for i in range(len(script)):  # spread unmatched words evenly between their matched neighbours
    if times[i]:
        continue
    lo = max([k for k in known if k < i], default=None)
    hi = min([k for k in known if k > i], default=None)
    t0 = times[lo][1] if lo is not None else 0.0
    t1 = times[hi][0] if hi is not None else dur
    span = (hi if hi is not None else len(script)) - (lo if lo is not None else -1)
    pos = i - (lo if lo is not None else -1)
    st = t0 + (t1 - t0) * (pos - 1) / span
    times[i] = (round(st, 3), round(st + (t1 - t0) / span, 3))
words = [{"text": t, "start": a, "end": b} for t, (a, b) in zip(script, times)]
print(f"matched {len(known)}/{len(script)} script words; heard first/last: {heard[0]['text']!r} {heard[-1]['text']!r} at {heard[-1]['end']}")

fps = 30
impacts = [{"f": i["f"] - round(start * fps), "amp": i["amp"]} for i in data.get("impacts", []) if start * fps <= i["f"] < end * fps]
# Sound effects: the matching slice of the long video's timed SFX track, mixed in after rendering.
if (s_dir / "sfx.wav").exists():
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-t", str(dur), "-i", str(s_dir / "sfx.wav"), str(d_dir / "sfx.wav")], check=True)
json.dump({"duration": dur, "hook": hook, "shots": shots, "words": words, "impacts": impacts}, open(d_dir / "shots.json", "w"), indent=1)
print(f"{name}: {len(shots)} shots, {dur:.1f}s, {len(words)} words")
print(" ".join(w["text"] for w in words))

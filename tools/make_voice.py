#!/usr/bin/env python3
"""Turn a beats file into narration audio plus a timed shot list for Remotion.

Usage:
    ELEVENLABS_API_KEY=... python3 tools/make_voice.py <beats.txt> <art_dir> <out_dir> --voice <voice_id>
    python3 tools/make_voice.py <beats.txt> <art_dir> <out_dir> --dry-run   # no API: silent audio, estimated timings
    python3 tools/make_voice.py <beats.txt> <art_dir> <out_dir> --takes DIR  # use takes made elsewhere
--takes: DIR holds para_00.mp3, para_01.mp3, ... (one per paragraph, in order) and
para_NN.json word timings [{"text","start","end"}, ...] as the ElevenLabs app/connector returns
them, or as tools/align_words.py makes them from the audio.

Beats file: one beat per line, "shot | motion | narration".
    p01_02          | push | [quietly] He ran from America with his face destroyed.
    10@0,0,0.65,0.6 | cut  | And he thought the worst was behind him.
A shot is either a panel id from <art_dir>/panels.json, or a region of a page:
PAGE@x,y,w,h with fractions of the page (0-1), PAGE being the page file's name without
extension (e.g. 10 or 03_spread). Regions are cut from the page images in <art_dir>.
A blank line starts a new paragraph (a new request to ElevenLabs, and a short breath).
Lines starting with # are comments. Motion: cut, push, pull, pan, hold, auto.
Text in [square brackets] is an Eleven v3 audio tag: it shapes delivery and is not spoken.

Writes <out_dir>/voice.mp3 and <out_dir>/shots.json; puts every shot's image in <out_dir>/panels/.
"""
import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

API = "https://api.elevenlabs.io/v1/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_128"
MOTIONS = {"cut", "push", "pull", "pan", "hold", "auto", "swap"}
TAG = re.compile(r"\[[^\]]*\]")
REGION = re.compile(r"^(\S+?)@([\d.]+),([\d.]+),([\d.]+),([\d.]+)$")
IMG_EXT = (".png", ".jpg", ".jpeg", ".webp")


def resolve_shot(spec, art_dir, manifest, panels_out, cache={}):
    """Return (file name inside panels_out, width, height) for a panel id or page region."""
    if spec in manifest:
        p = manifest[spec]
        shutil.copy(art_dir / p["file"], panels_out / p["file"])
        return p["file"], p["width"], p["height"]
    m = REGION.match(spec)
    if not m:
        sys.exit(f"unknown shot '{spec}': not a panel id and not PAGE@x,y,w,h")
    page = m.group(1)
    x, y, w, h = (float(v) for v in m.groups()[1:])
    if page not in cache:
        found = [art_dir / (page + e) for e in IMG_EXT if (art_dir / (page + e)).exists()]
        if not found:
            sys.exit(f"no page image '{page}' in {art_dir}")
        import cv2
        cache[page] = cv2.imread(str(found[0]))
    import cv2
    img = cache[page]
    H, W = img.shape[:2]
    x0, y0 = int(round(x * W)), int(round(y * H))
    x1, y1 = min(W, int(round((x + w) * W))), min(H, int(round((y + h) * H)))
    name = "r_" + re.sub(r"[^0-9A-Za-z]+", "_", spec).strip("_") + ".png"
    crop = img[y0:y1, x0:x1]
    cv2.imwrite(str(panels_out / name), crop)
    return name, crop.shape[1], crop.shape[0]
GAP = 0.45  # seconds of silence between paragraphs


def parse(path):
    paras, cur = [], []
    for n, raw in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if line.startswith("#"):
            continue
        if not line:
            if cur:
                paras.append(cur)
                cur = []
            continue
        line = line.split(" # ")[0].rstrip()  # trailing "# note" is a note, not narration
        parts = [p.strip() for p in line.split("|", 2)]
        if len(parts) != 3 or parts[1] not in MOTIONS or not parts[2]:
            sys.exit(f"line {n}: expected 'panel | motion | text', got: {raw}")
        cur.append({"panel": parts[0], "motion": parts[1], "text": parts[2]})
    if cur:
        paras.append(cur)
    return paras


def tts(text, voice, key, settings):
    body = json.dumps({"text": text, "model_id": settings["model"],
                       "voice_settings": {"stability": settings["stability"],
                                          "similarity_boost": settings["similarity"],
                                          "style": settings["style"],
                                          "use_speaker_boost": True}}).encode()
    req = urllib.request.Request(API.format(voice=voice), data=body, method="POST",
                                 headers={"xi-api-key": key, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        d = json.load(r)
    a = d.get("alignment") or d.get("normalized_alignment")
    return base64.b64decode(d["audio_base64"]), a["character_start_times_seconds"]


def fake_tts(text, wpm):
    """Estimated timings and silent audio, for testing the edit without the API."""
    in_tag = [False] * len(text)
    for m in TAG.finditer(text):
        for k in range(m.start(), m.end()):
            in_tag[k] = True
    sec_per_char = 60 / wpm / 5.8
    starts, t = [], 0.0
    for k, ch in enumerate(text):
        starts.append(t)
        if not in_tag[k]:
            t += sec_per_char * (6 if ch in ".!?" else 3 if ch in ",;:" else 1)
    return None, starts, t


def norm(w):
    return re.sub(r"[^a-z0-9]", "", w.lower())


def take_starts(text, words):
    """Per-character start times for text, from a take's word timings (matched by word)."""
    import difflib
    words = [w for w in words if not TAG.fullmatch(w["text"].strip()) and norm(w["text"])]
    clean = list(text)
    for m in TAG.finditer(text):
        clean[m.start():m.end()] = " " * (m.end() - m.start())
    clean = "".join(clean)
    toks = [(m.start(), norm(m.group())) for m in re.finditer(r"\S+", clean) if norm(m.group())]
    sm = difflib.SequenceMatcher(None, [t for _, t in toks], [norm(w["text"]) for w in words], autojunk=False)
    tok_time = [None] * len(toks)
    for blk in sm.get_matching_blocks():
        for k in range(blk.size):
            tok_time[blk.a + k] = words[blk.b + k]["start"]
    # fill unmatched words by interpolating between matched neighbours
    known = [k for k, t in enumerate(tok_time) if t is not None]
    if not known:
        sys.exit("take does not match the script text")
    for k in range(len(toks)):
        if tok_time[k] is None:
            prev = max((j for j in known if j < k), default=None)
            nxt = min((j for j in known if j > k), default=None)
            if prev is None:
                tok_time[k] = tok_time[nxt]
            elif nxt is None:
                tok_time[k] = tok_time[prev]
            else:
                tok_time[k] = tok_time[prev] + (tok_time[nxt] - tok_time[prev]) * (k - prev) / (nxt - prev)
    starts, ti = [], 0
    for c in range(len(text)):
        while ti + 1 < len(toks) and toks[ti + 1][0] <= c:
            ti += 1
        starts.append(tok_time[ti] if c >= toks[0][0] else 0.0)
    return starts, len(known) / len(toks)


def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                          "-of", "csv=p=0", str(path)], capture_output=True, text=True)
    return float(out.stdout.strip())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("beats")
    ap.add_argument("art_dir", help="folder with page images and/or panels.json")
    ap.add_argument("out_dir")
    ap.add_argument("--voice")
    ap.add_argument("--model", default="eleven_v3")
    ap.add_argument("--stability", type=float, default=0.35)
    ap.add_argument("--similarity", type=float, default=0.8)
    ap.add_argument("--style", type=float, default=0.3)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--wpm", type=float, default=165)
    ap.add_argument("--takes", help="folder of para_NN.mp3 + para_NN.json made elsewhere")
    a = ap.parse_args()

    key = os.environ.get("ELEVENLABS_API_KEY", "")
    if not a.dry_run and not a.takes and not (key and a.voice):
        sys.exit("need ELEVENLABS_API_KEY and --voice (or use --dry-run)")

    paras = parse(a.beats)
    art_dir, out = Path(a.art_dir), Path(a.out_dir)
    mf = art_dir / "panels.json"
    manifest = {p["id"]: p for p in json.loads(mf.read_text())} if mf.exists() else {}
    (out / "panels").mkdir(parents=True, exist_ok=True)
    for para in paras:  # check every shot before spending anything on narration
        for b in para:
            b["file"], b["width"], b["height"] = resolve_shot(b["panel"], art_dir, manifest, out / "panels")
    tmp = out / "_chunks"
    tmp.mkdir(exist_ok=True)
    settings = {"model": a.model, "stability": a.stability, "similarity": a.similarity, "style": a.style}

    shots, chunk_files, offset = [], [], 0.0
    for i, para in enumerate(paras):
        text, spans = "", []
        for b in para:
            if text:
                text += " "
            spans.append(len(text))
            text += b["text"]
        f = tmp / f"{i:03d}.mp3"
        if a.dry_run:
            _, starts, length = fake_tts(text, a.wpm)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                            "anullsrc=r=44100:cl=mono", "-t", f"{length:.3f}", "-q:a", "9", str(f)], check=True)
        elif a.takes:
            src = Path(a.takes) / f"para_{i:02d}"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src) + ".mp3", "-ac", "1",
                            "-ar", "44100", "-b:a", "192k", str(f)], check=True)
            starts, matched = take_starts(text, json.loads(Path(str(src) + ".json").read_text()))
            print(f"paragraph {i + 1}/{len(paras)}: {matched:.0%} of words matched")
        else:
            print(f"paragraph {i + 1}/{len(paras)}: {len(text)} chars")
            audio, starts = tts(text, a.voice, key, settings)
            f.write_bytes(audio)
        chunk_files.append(f)
        length = duration(f)
        for j, b in enumerate(para):
            s = starts[spans[j]] if spans[j] < len(starts) else 0
            e = starts[spans[j + 1]] if j + 1 < len(para) else length
            shot = {**b, "start": round(offset + s, 3), "end": round(offset + e, 3)}
            if a.takes:  # each spoken word's start, relative to the shot (overlays and SFX hit on the word)
                bt = TAG.sub(lambda m: " " * len(m.group()), b["text"])
                shot["words"] = [round(starts[spans[j] + m.start()] - s, 2) for m in re.finditer(r"\S+", bt)
                                 if norm(m.group()) and spans[j] + m.start() < len(starts)]
            shots.append(shot)
        offset += length + GAP

    # concatenate chunks with a short breath between paragraphs
    gap = tmp / "gap.mp3"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
                    "-t", str(GAP), "-q:a", "9", str(gap)], check=True)
    lst = tmp / "list.txt"
    lst.write_text("".join(f"file '{c.resolve()}'\nfile '{gap.resolve()}'\n" for c in chunk_files))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                    "-ac", "1", "-ar", "44100", "-b:a", "160k", str(out / "voice.mp3")], check=True)

    # make shots back-to-back so a panel stays until the next one starts
    for k in range(len(shots) - 1):
        shots[k]["end"] = shots[k + 1]["start"]
    shots[-1]["end"] = round(offset, 3)
    for s in shots:
        s["file"] = f"panels/{s['file']}"
        s["text"] = TAG.sub("", s["text"]).strip()
    (out / "shots.json").write_text(json.dumps({"duration": round(offset, 3), "shots": shots}, indent=2))
    shutil.rmtree(tmp)
    print(f"{len(shots)} shots, {offset:.1f}s -> {out}")


if __name__ == "__main__":
    main()

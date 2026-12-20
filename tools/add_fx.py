#!/usr/bin/env python3
"""Annotate shots.json with chapter sections (from "# --- NAME ---" lines in the beats file)
and motion-graphics overlays (from an fx.json list keyed by narration text).

Usage: python3 tools/add_fx.py <beats.txt> <shots.json> [--fx projects/x.fx.json]

fx.json: [{"match": "words from a shot's narration", "type": "counter"|"stamp"|"cover3d", ...}]
Shots are matched to beat lines in order, so run it right after make_voice.py.
"""
import argparse, json, re

ap = argparse.ArgumentParser()
ap.add_argument("beats"); ap.add_argument("shots"); ap.add_argument("--fx")
a = ap.parse_args()

sections = []  # section name per beat line
cur = None
for line in open(a.beats):
    line = line.strip()
    m = re.match(r"#\s*---\s*(.+?)\s*---", line)
    if m:
        cur = m.group(1); continue
    if not line or line.startswith("#"):
        continue
    sections.append(cur)

data = json.load(open(a.shots))
shots = data["shots"]
if len(shots) != len(sections):
    raise SystemExit(f"{len(shots)} shots but {len(sections)} beat lines")

order = []
for s, sec in zip(shots, sections):
    s.pop("sectionStart", None); s.pop("fx", None)
    s["section"] = sec
    if sec and (not order or order[-1] != sec):
        order.append(sec)
        s["sectionStart"] = True
for s in shots:
    # HOOK is the cold open: no chapter number; chapters count from 1 after it
    if s.get("section") and s["section"] != "HOOK":
        names = [n for n in order if n != "HOOK"]
        s["sectionIndex"] = names.index(s["section"]) + 1
    else:
        s.pop("sectionIndex", None)

norm = lambda t: re.sub(r"[^a-z0-9 ]", "", re.sub(r"\[[^]]*\]", "", t.lower()))
if a.fx:
    for f in json.load(open(a.fx)):
        f = dict(f); key = norm(f.pop("match"))
        hits = [s for s in shots if key in norm(s["text"])]
        if not hits:
            raise SystemExit(f"fx match not found: {key}")
        s0 = hits[0]
        if "atWord" in f:  # place the overlay where that word falls, by its share of the line
            words = norm(s0["text"]).split(); w = norm(f.pop("atWord")).split()[0]
            i = words.index(w) if w in words else 0
            f["at"] = round(max(0.1, i / max(1, len(words)) * (s0["end"] - s0["start"]) - 0.2), 2)
        s0.setdefault("fx", []).append(f)
        print("fx", f["type"], "->", hits[0]["text"][:60])

json.dump(data, open(a.shots, "w"), indent=1)
print(len(order), "sections:", ", ".join(order))

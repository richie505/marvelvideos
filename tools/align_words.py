"""Word timings for a narration take, in the same format ElevenLabs returns.

Usage: python3 tools/align_words.py <take.mp3> <out.json> [--model base.en]
Uses faster-whisper on CPU. Writes [{"text","start","end"}, ...].
"""
import argparse, json, subprocess
import numpy as np
from faster_whisper import WhisperModel

ap = argparse.ArgumentParser()
ap.add_argument("audio"); ap.add_argument("out")
ap.add_argument("--model", default="base.en")
a = ap.parse_args()
m = WhisperModel(a.model, device="cpu", compute_type="int8")
pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", a.audio, "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                     capture_output=True, check=True).stdout
audio = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768
segs, _ = m.transcribe(audio, word_timestamps=True, beam_size=5)
words = [{"text": w.word.strip(), "type": "word", "start": round(w.start, 3), "end": round(w.end, 3)}
         for s in segs for w in s.words]
json.dump(words, open(a.out, "w"))
print(len(words), "words")

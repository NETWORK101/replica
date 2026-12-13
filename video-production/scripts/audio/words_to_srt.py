#!/usr/bin/env python3
"""Turn word timings from a transcript into readable SRT captions.

Usage: words_to_srt.py <words.json> <out.srt>

words.json is a list of {"text", "start", "end"} in seconds (ElevenLabs speech-to-text and Whisper both give
this). Cues break at sentence ends, then at commas, and never run past two lines of 42 characters or 6 s.
"""
import json, sys

MAX_CHARS, MAX_SECONDS = 84, 6.0

def stamp(t):
    ms = round(t * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"

def wrap(text, width=42):
    words, lines, line = text.split(), [], ""
    for w in words:
        if line and len(line) + 1 + len(w) > width:
            lines.append(line); line = w
        else:
            line = f"{line} {w}".strip()
    lines.append(line)
    if len(lines) > 2:  # rebalance into two lines
        mid = len(words) // 2
        lines = [" ".join(words[:mid]), " ".join(words[mid:])]
    return "\n".join(lines)

def main():
    words = [w for w in json.load(open(sys.argv[1], encoding="utf-8")) if w["text"].strip()]
    cues, cur = [], []
    for w in words:
        if cur:
            text = " ".join(x["text"].strip() for x in cur + [w])
            if len(text) > MAX_CHARS or w["end"] - cur[0]["start"] > MAX_SECONDS:
                cues.append(cur); cur = []
        cur.append(w)
        t = w["text"].strip()
        if t.endswith((".", "?", "!")) or (t.endswith(",") and len(" ".join(x["text"] for x in cur)) > 40):
            cues.append(cur); cur = []
    if cur:
        cues.append(cur)
    out = []
    for i, c in enumerate(cues, 1):
        text = " ".join(x["text"].strip() for x in c)
        out.append(f"{i}\n{stamp(c[0]['start'])} --> {stamp(c[-1]['end'])}\n{wrap(text)}")
    open(sys.argv[2], "w", encoding="utf-8").write("\n\n".join(out) + "\n")
    print(f"{len(cues)} cues")

if __name__ == "__main__":
    main()

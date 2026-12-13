#!/usr/bin/env python3
"""Derive scene boundaries and caption cues from a timed SRT for the narration.

Usage: derive_timeline.py <captions.srt> <audio file> <out timeline.json> [--end-hold SECONDS]

narration.txt holds one paragraph per scene. Cues are assigned to scenes in order by matching the
running word count, so the SRT must follow the narration text. Scene 1 starts at 0; each later scene
starts at its first cue; the last scene ends after the audio plus the end-card hold.
"""
import json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def seconds(stamp):
    h, m, rest = stamp.split(":")
    s, ms = rest.split(",")
    return int(h) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000

def parse_srt(path):
    cues = []
    for block in re.split(r"\n\s*\n", Path(path).read_text(encoding="utf-8").strip()):
        lines = block.strip().splitlines()
        start, end = [seconds(x.strip()) for x in lines[1].split("-->")]
        cues.append({"start": start, "end": end, "text": " ".join(lines[2:]).strip()})
    return cues

def words(text):
    return len(re.findall(r"[\w’'-]+", text))

def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         check=True, capture_output=True, text=True).stdout
    return float(out)

def main():
    args = sys.argv[1:]
    hold = 3.5
    if "--end-hold" in args:
        i = args.index("--end-hold"); hold = float(args[i + 1]); del args[i:i + 2]
    srt, audio, out = args
    paras = [p.strip() for p in (ROOT / "narration.txt").read_text(encoding="utf-8").split("\n\n") if p.strip()]
    cues = parse_srt(srt)
    bounds, total, scene, acc = [0], 0, 0, 0
    limits = []
    for p in paras:
        acc += words(p); limits.append(acc)
    for cue in cues:
        while scene < len(paras) - 1 and total >= limits[scene]:
            scene += 1; bounds.append(cue["start"])
        cue["scene"] = scene
        total += words(cue["text"])
    if len(bounds) != len(paras):
        raise SystemExit(f"Matched {len(bounds)} scenes for {len(paras)} paragraphs; check the SRT text")
    audio_len = duration(audio)
    end = round(audio_len + hold, 3)
    scenes = [{"index": i, "start": round(b, 3), "end": round(bounds[i + 1] if i + 1 < len(bounds) else end, 3)}
              for i, b in enumerate(bounds)]
    data = {"audio": str(Path(audio).resolve().relative_to(ROOT)), "audio_duration": round(audio_len, 3),
            "duration": end, "scenes": scenes, "cues": cues}
    Path(out).write_text(json.dumps(data, indent=2) + "\n")
    for s in scenes:
        print(f"scene {s['index'] + 1}: {s['start']:6.2f} – {s['end']:6.2f}")
    print(f"total {end:.2f}s")

if __name__ == "__main__":
    main()

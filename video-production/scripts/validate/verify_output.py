#!/usr/bin/env python3
"""Check a rendered film against the delivery spec: 1920×1080, H.264 video, AAC audio, under 90 seconds.

Usage: verify_output.py <video.mp4> [captions.srt]
"""
import json, re, subprocess, sys

def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                          "format=duration:stream=codec_type,codec_name,width,height,pix_fmt",
                          "-of", "json", path], check=True, capture_output=True, text=True).stdout
    return json.loads(out)

def main():
    video = sys.argv[1]
    info = probe(video)
    v = [s for s in info["streams"] if s["codec_type"] == "video"]
    a = [s for s in info["streams"] if s["codec_type"] == "audio"]
    dur = float(info["format"]["duration"])
    checks = [
        ("one video stream", len(v) == 1),
        ("one audio stream", len(a) == 1),
        ("1920×1080", bool(v) and (v[0]["width"], v[0]["height"]) == (1920, 1080)),
        ("H.264, yuv420p", bool(v) and v[0]["codec_name"] == "h264" and v[0].get("pix_fmt") == "yuv420p"),
        ("AAC audio", bool(a) and a[0]["codec_name"] == "aac"),
        (f"under 90 s ({dur:.2f} s)", dur < 90),
    ]
    if len(sys.argv) > 2:
        last = re.findall(r"--> (\d\d):(\d\d):(\d\d),(\d{3})", open(sys.argv[2], encoding="utf-8").read())[-1]
        end = int(last[0]) * 3600 + int(last[1]) * 60 + int(last[2]) + int(last[3]) / 1000
        checks.append((f"captions end inside the film ({end:.2f} s)", end <= dur))
    for name, ok in checks:
        print(("PASS " if ok else "FAIL ") + name)
    sys.exit(0 if all(ok for _, ok in checks) else 1)

if __name__ == "__main__":
    main()

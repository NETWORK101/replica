#!/usr/bin/env python3
"""Check that the script, storyboard, captions and composition use the build's naming and lockup.

Usage: check_brand.py [extra files...]

Rules come from brand.json, which records the NETWORK101/replica build. Fails on a banned variant, on an end
card or scene header without the "Replica × Agents and Humans" lockup, on closing narration that drifts from
the attribution lines, and on footage whose provenance isn't the live site.
"""
import json, re, sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
brand = json.loads((ROOT / "brand.json").read_text())
problems = []

files = [ROOT / "narration.txt", ROOT / "storyboard.json", ROOT / "storyboard.md", ROOT / "index.html",
         *sorted((ROOT / "compositions").glob("*/index.html")), *sorted((ROOT / "captions").glob("*.srt")),
         *[Path(a) for a in sys.argv[1:]]]
for f in files:
    if not f.exists():
        continue
    text = f.read_text(encoding="utf-8")
    for rule in brand["banned"]:
        flags = 0 if rule.get("case_sensitive") else re.IGNORECASE
        for m in re.finditer(rule["pattern"], text, flags):
            line = text.count("\n", 0, m.start()) + 1
            problems.append(f"{f.relative_to(ROOT) if f.is_relative_to(ROOT) else f}:{line}: '{m.group(0)}', use '{rule['use']}'")

# Closing narration must carry the three attribution lines in order.
closing = [p for p in (ROOT / "narration.txt").read_text(encoding="utf-8").split("\n\n") if p.strip()][-1]
if not closing.startswith(" ".join(brand["attribution"]["narration"])):
    problems.append("narration.txt: closing paragraph must open with: " + " ".join(brand["attribution"]["narration"]))

# Every generated scene shows the lockup, either drawn or inside live footage of the site.
lock = brand["lockup"]["aria_label"]
for comp in sorted((ROOT / "compositions").glob("*/index.html")):
    html = comp.read_text(encoding="utf-8")
    if lock not in html and "<video" not in html:
        problems.append(f"{comp.relative_to(ROOT)}: no '{lock}' lockup")
if brand["url"]["display"] not in (ROOT / "compositions/closing/index.html").read_text(encoding="utf-8"):
    problems.append("compositions/closing/index.html: end card is missing " + brand["url"]["display"])

# Every slide uses the Storybook ASCII Gradient plate, and the plate says where it came from.
plate = ROOT / brand["slides"]["plate"]
side = plate.with_suffix(".source.json")
if not plate.exists() or not side.exists():
    problems.append(f"{brand['slides']['plate']}: missing plate or its .source.json")
elif brand["slides"]["story_id"] not in json.loads(side.read_text()).get("url", ""):
    problems.append(f"{side.relative_to(ROOT)}: url does not name story {brand['slides']['story_id']}")
for comp in sorted((ROOT / "compositions").glob("*/index.html")):
    html = comp.read_text(encoding="utf-8")
    if 'class="scene slide"' in html and brand["slides"]["plate"] not in html:
        problems.append(f"{comp.relative_to(ROOT)}: slide without the ASCII Gradient plate")
    if "dither" in html:
        problems.append(f"{comp.relative_to(ROOT)}: hand-made dither field; use the Storybook plate")

# Footage and screenshots must come from the live site.
for media in [*(ROOT / "assets/footage").glob("*"), *(ROOT / "assets/screenshots").glob("*")]:
    if media.suffix.lower() not in {".mp4", ".mov", ".webm", ".png", ".jpg", ".jpeg"}:
        continue
    side = media.with_suffix(".source.json")
    host = urlparse(json.loads(side.read_text()).get("url", "")).hostname if side.exists() else None
    if host != brand["url"]["footage_host"]:
        problems.append(f"{media.relative_to(ROOT)}: provenance is {host or 'missing'}, must be {brand['url']['footage_host']}")

for p in problems:
    print("FAIL " + p)
print(f"{'PASS' if not problems else 'FAIL'}: brand check, {len(files)} files")
sys.exit(1 if problems else 0)

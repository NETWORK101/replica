#!/usr/bin/env python3
"""Generate the HyperFrames composition from timeline.json, storyboard.json and brand.json.

Usage: build_composition.py [--timeline timeline.json]

Writes index.html (root timeline: scenes, narration, captions) and one sub-composition per scene in
compositions/<scene>/index.html. The look follows the NETWORK101 build as recorded in brand.json: the
"GitHub mark · Replica × Agents and Humans" lockup and Mona Sans. Every slide sits on Replica's ASCII Gradient,
recorded from the published Replica Storybook (brand.json "slides").

Footage is used only when it was captured from the live site: the clip needs a sidecar
<clip>.source.json whose url is on brand.json's footage_host. Anything else renders a placeholder card that
says so on screen. Rerun this after the narration, the timeline, the footage or the brand changes.
"""
import html
import json
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
W, H = 1920, 1080
BRAND = json.loads((ROOT / "brand.json").read_text())
C = BRAND["colors"]
LOCK = BRAND["lockup"]

# Octicons mark-github (MIT), the glyph the build's lockup uses.
MARK = ("M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 "
        "1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 "
        "0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 "
        "3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 "
        "1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z")


def esc(text):
    return html.escape(text, quote=True)


def lockup(cls):
    """The build's lockup: GitHub mark, Replica, a muted ×, Agents and Humans."""
    return (f'<p class="lockup {cls}" aria-label="{esc(LOCK["aria_label"])}">'
            f'<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="{MARK}"/></svg>'
            f'<span>{esc(LOCK["product"])}</span><span class="lockx">{esc(LOCK["joiner"])}</span>'
            f'<span>{esc(LOCK["partner"])}</span></p>')


SLIDES = BRAND["slides"]
PLATE_OFFSETS = [0, 6, 12, 3, 9, 1]  # where each slide starts in the plate, so neighbouring slides don't repeat


def plate(index, length):
    """The slide background: Replica's ASCII Gradient recorded from the published Storybook (see brand.json)."""
    src = ROOT / SLIDES["plate"]
    offset = PLATE_OFFSETS[index % len(PLATE_OFFSETS)]
    run = min(length, media_duration(src) - offset)
    return (f'<video id="plate-{index}" class="clip plate" src="../../{esc(SLIDES["plate"])}" muted playsinline data-start="0" '
            f'data-duration="{run:.3f}" data-media-start="{offset}" data-track-index="0"></video>'
            f'<div class="clip scrim" aria-hidden="true"></div>')


FONT_FACE = """
      @font-face { font-family: "Mona Sans"; src: url("{prefix}assets/fonts/mona-sans.woff2") format("woff2");
        font-weight: 200 900; font-stretch: 75% 125%; }"""

BASE_CSS = f"""
      :root {{ --ground: {C['ground']}; --ink: {C['ink']}; --muted: {C['muted']};
        --green: {C['green']}; --accent: {C['accent']}; --line: {C['line']};
        --font: "Mona Sans", -apple-system, "Segoe UI", sans-serif;
        --slide-ground: {BRAND['slides']['args']['backgroundColor']}; --slide-text: {BRAND['slides']['text']};
        --slide-muted: {BRAND['slides']['muted']}; --slide-accent: {BRAND['slides']['args']['highlightColor']}; }}
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ width: 1920px; height: 1080px; overflow: hidden; background: var(--ground); }}
      body {{ font-family: var(--font); color: var(--ink); -webkit-font-smoothing: antialiased; }}
      .clip {{ position: absolute; inset: 0; }}
      .lockup {{ display: inline-flex; align-items: center; gap: 14px; font-weight: {BRAND['type']['lockup_weight']};
        letter-spacing: -0.01em; white-space: nowrap; }}
      .lockup svg {{ flex: none; }}
      .lockup .lockx {{ color: var(--muted); font-weight: 400; }}"""


def media_duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         check=True, capture_output=True, text=True).stdout
    return float(out)


def media_size(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                          "-of", "csv=p=0", str(path)], check=True, capture_output=True, text=True).stdout
    return tuple(int(v) for v in out.strip().split(","))


def footage_status(footage):
    """Return (usable, reason). Footage must exist and carry a sidecar naming a URL on the live site."""
    if not footage:
        return False, "none planned"
    path = ROOT / footage
    if not path.exists():
        return False, "missing"
    sidecar = path.with_suffix(".source.json")
    if not sidecar.exists():
        return False, f"no {sidecar.name}: provenance unknown"
    url = json.loads(sidecar.read_text()).get("url", "")
    host = urlparse(url).hostname
    if host != BRAND["url"]["footage_host"]:
        return False, f"source {host or 'unknown'} is not {BRAND['url']['footage_host']}"
    return True, url


def scene_html(scene, scene_index, length):
    sid = scene["id"]
    prefix = "../../"
    usable, _ = footage_status(scene.get("footage"))
    parts, script = [], []
    full_bleed = False

    if sid == "closing":
        a = BRAND["attribution"]
        parts.append(f"""
        {plate(scene_index, length)}
        <section class="endcard" data-hold>
          {lockup("lg")}
          <p class="end-line l1">{esc(a['narration'][1])}</p>
          <p class="end-line l2">{esc(a['narration'][2])}</p>
          <p class="end-url">{esc(BRAND['url']['display'])}</p>
          <p class="end-note">{esc(a['build_footer'])}. {esc(a['not_official'])}</p>
        </section>""")
        script += [
            'tl.from(".lockup.lg", { opacity: 0, y: 24, duration: 0.9, ease: "power3.out" }, 0.2);',
            'tl.from(".end-line.l1", { opacity: 0, y: 16, duration: 0.7, ease: "power2.out" }, 1.4);',
            'tl.from(".end-line.l2", { opacity: 0, y: 16, duration: 0.7, ease: "power2.out" }, 2.6);',
            'tl.from(".end-url", { opacity: 0, duration: 0.8, ease: "power1.out" }, 4.0);',
            'tl.from(".end-note", { opacity: 0, duration: 0.8, ease: "power1.out" }, 4.6);',
        ]
    elif usable:
        path = ROOT / scene["footage"]
        clip_len = min(length, media_duration(path))
        full_bleed = media_size(path) == (W, H)
        video = (f'<video id="footage-{sid}" class="clip footage" src="{prefix}{esc(scene["footage"])}" muted playsinline '
                 f'data-start="0" data-duration="{clip_len:.3f}" data-track-index="1"></video>')
        if full_bleed:
            # Native 1920×1080 capture of the live site: show it whole; its own lockup stays on screen.
            parts.append(f"\n        {video}")
            script.append('tl.from("#footage-' + sid + '", { opacity: 0, duration: 0.5, ease: "power1.out" }, 0);')
        else:
            parts.append(f'\n        {plate(scene_index, length)}<div class="frame">{video}</div>')
            script.append('tl.from(".frame", { opacity: 0, scale: 0.985, duration: 0.6, ease: "power2.out" }, 0);')
    else:
        _, reason = footage_status(scene.get("footage"))
        parts.append(f"""
        {plate(scene_index, length)}
        <section class="card" data-hold>
          <h1 class="title">{esc(scene['title'])}</h1>
          <p class="kicker">{esc(scene['kicker'])}</p>
          <div class="slot">
            <p class="slot-tag">Placeholder · footage from {esc(BRAND['url']['footage_host'])} pending</p>
            <p class="slot-shot">{esc(scene['shot'])}</p>
          </div>
        </section>""")
        script += [
            'tl.from(".title", { opacity: 0, y: 20, duration: 0.8, ease: "power3.out" }, 0.2);',
            'tl.from(".kicker", { opacity: 0, y: 12, duration: 0.6, ease: "power2.out" }, 0.7);',
            'tl.from(".slot", { opacity: 0, duration: 0.6, ease: "power1.out" }, 1.2);',
        ]

    if sid != "closing" and not full_bleed:
        parts.insert(0, f"""
        <header class="top">{lockup("sm")}<span class="sep" aria-hidden="true">/</span><span class="label">{esc(scene['label'])}</span></header>""")
        script.insert(0, 'tl.from(".top", { opacity: 0, y: -12, duration: 0.6, ease: "power2.out" }, 0.1);')

    css = FONT_FACE.replace("{prefix}", prefix) + BASE_CSS + """
      .top { position: absolute; top: 52px; left: 96px; display: flex; align-items: center; gap: 20px; }
      .top .sep { font-size: 30px; color: var(--slide-muted); }
      .lockup.sm { font-size: 30px; }
      .lockup.sm svg { width: 38px; height: 38px; }
      .top .label { font-size: 28px; color: var(--muted); letter-spacing: 0.02em; }
      .frame { position: absolute; left: 96px; top: 132px; width: 1728px; height: 820px; border-radius: 16px;
        overflow: hidden; border: 1px solid var(--line); background: #fff;
        box-shadow: 0 24px 64px rgba(31, 35, 40, 0.14); }
      .frame .footage { width: 100%; height: 100%; object-fit: contain; }
      .scene { position: absolute; inset: 0; }
      .plate { z-index: 0; object-fit: cover; }
      .scrim { z-index: 1; }
      .top, .card, .endcard, .frame { z-index: 2; }
      .slide { background: var(--slide-ground); color: var(--slide-text); }
      .slide .lockup .lockx, .slide .top .label { color: var(--slide-muted); }
      .scrim { background: linear-gradient(90deg, var(--slide-ground) 0%, var(--slide-ground) 40%,
        rgba(18, 22, 19, 0.75) 52%, rgba(18, 22, 19, 0) 66%); }
      .card { position: absolute; left: 96px; top: 230px; width: 1000px; }
      .title { font-size: 88px; font-weight: 600; letter-spacing: -0.03em; line-height: 1.05; }
      .kicker { margin-top: 28px; font-size: 38px; color: var(--slide-muted); font-weight: 450; }
      .slot { margin-top: 64px; width: 960px; padding: 30px 36px; border: 2px dashed rgba(200, 152, 253, 0.45);
        border-radius: 16px; background: rgba(18, 22, 19, 0.7); }
      .slot-tag { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 28px; text-transform: uppercase;
        letter-spacing: 0.06em; color: var(--slide-accent); }
      .slot-shot { margin-top: 16px; font-size: 30px; line-height: 1.4; color: var(--slide-text); }
      .endcard { position: absolute; left: 140px; top: 260px; width: 1100px; }
      .lockup.lg { font-size: 64px; gap: 22px; }
      .lockup.lg svg { width: 76px; height: 76px; }
      .end-line { margin-top: 18px; font-size: 46px; font-weight: 450; }
      .end-line.l1 { margin-top: 52px; }
      .end-url { margin-top: 60px; font-size: 44px; font-weight: 600; color: var(--slide-accent); }
      .end-note { margin-top: 24px; max-width: 880px; font-size: 28px; line-height: 1.4; color: var(--slide-muted); }"""

    body_js = "\n      ".join(script)
    return f"""<!doctype html>
<!-- Generated by scripts/render/build_composition.py. Edit storyboard.json, brand.json or the script, then rebuild. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <script src="{prefix}assets/vendor/gsap-3.15.0.min.js"></script>
    <style>{css}
    </style>
  </head>
  <body>
    <div id="scene-{sid}" data-composition-id="{sid}" data-start="0" data-duration="{length:.3f}"
      data-width="{W}" data-height="{H}">
      <div class="{'scene' if full_bleed else 'scene slide'}">{''.join(parts)}
      </div>
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      {body_js}
      window.__timelines["{sid}"] = tl;
    </script>
  </body>
</html>
"""


def root_html(storyboard, timeline):
    mounts, caps = [], []
    for scene, info in zip(storyboard["scenes"], timeline["scenes"]):
        length = info["end"] - info["start"]
        mounts.append(f"""
      <div id="mount-{scene['id']}" class="clip" data-composition-id="{scene['id']}"
        data-composition-src="compositions/{scene['id']}/index.html"
        data-start="{info['start']:.3f}" data-duration="{length:.3f}" data-track-index="1"></div>""")
    for i, cue in enumerate(timeline["cues"]):
        caps.append(f"""
      <p id="cap-{i}" class="clip cap" data-start="{cue['start']:.3f}" data-duration="{cue['end'] - cue['start']:.3f}"
        data-track-index="3"><span>{esc(cue['text'])}</span></p>""")
    css = FONT_FACE.replace("{prefix}", "") + BASE_CSS + """
      .cap { z-index: 10; top: auto; bottom: 48px; height: auto; display: flex; justify-content: center; pointer-events: none; }
      .cap span { max-width: 1400px; padding: 12px 24px; border-radius: 10px; background: rgba(31, 35, 40, 0.88);
        font-size: 38px; line-height: 1.3; text-align: center; color: #ffffff; }"""
    return f"""<!doctype html>
<!-- Generated by scripts/render/build_composition.py. Edit storyboard.json, brand.json or the script, then rebuild. -->
<html lang="en" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width={W}, height={H}" />
    <script src="assets/vendor/gsap-3.15.0.min.js"></script>
    <style>{css}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{timeline['duration']:.3f}"
      data-width="{W}" data-height="{H}">{''.join(mounts)}
      <audio id="narration" src="{esc(timeline['audio'])}" data-start="0" data-duration="{timeline['audio_duration']:.3f}"
        data-track-index="2"></audio>{''.join(caps)}
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
"""


def main():
    args = sys.argv[1:]
    tpath = ROOT / (args[args.index("--timeline") + 1] if "--timeline" in args else "timeline.json")
    timeline = json.loads(tpath.read_text())
    storyboard = json.loads((ROOT / "storyboard.json").read_text())
    if len(storyboard["scenes"]) != len(timeline["scenes"]):
        raise SystemExit("storyboard.json and the timeline disagree on the number of scenes")
    for scene, info in zip(storyboard["scenes"], timeline["scenes"]):
        out = ROOT / "compositions" / scene["id"] / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(scene_html(scene, timeline["scenes"].index(info), info["end"] - info["start"]))
        usable, why = footage_status(scene.get("footage"))
        kind = "card" if scene["id"] == "closing" else ("live footage" if usable else f"placeholder ({why})")
        print(f"{scene['id']:22} {info['start']:6.2f}–{info['end']:6.2f}  {kind}")
    (ROOT / "index.html").write_text(root_html(storyboard, timeline))
    print(f"index.html: {timeline['duration']:.2f}s, {len(timeline['cues'])} captions")


if __name__ == "__main__":
    main()

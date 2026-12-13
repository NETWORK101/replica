#!/usr/bin/env python3
"""Generate the HyperFrames composition from timeline.json and storyboard.json.

Usage: build_composition.py [--timeline timeline.json]

Writes index.html (the root timeline: scenes, narration, captions) and one sub-composition per scene in
compositions/<scene>/index.html. Each scene plays its footage when the file named in storyboard.json exists.
Otherwise it shows a placeholder card that is labeled on screen as a placeholder, never as product footage.
Rerun this after the narration, the timeline or the footage changes.
"""
import html
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
W, H = 1920, 1080

FONT_FACE = """
      @font-face { font-family: "Mona Sans"; src: url("{prefix}assets/fonts/mona-sans.woff2") format("woff2");
        font-weight: 200 900; font-stretch: 75% 125%; }"""

BASE_CSS = """
      :root { --ground: #0d1117; --panel: #161b22; --line: #30363d; --ink: #f0f6fc; --muted: #9198a1;
        --accent: #4493f8; --mint: #3fb950; --font: "Mona Sans", system-ui, sans-serif; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1920px; height: 1080px; overflow: hidden; background: var(--ground); }
      body { font-family: var(--font); color: var(--ink); -webkit-font-smoothing: antialiased; }
      .clip { position: absolute; inset: 0; }"""


def esc(text):
    return html.escape(text, quote=True)


def media_duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         check=True, capture_output=True, text=True).stdout
    return float(out)


def scene_html(scene, info, length, url):
    """One scene as a standalone sub-composition."""
    sid = scene["id"]
    footage = scene.get("footage")
    has_footage = bool(footage) and (ROOT / footage).exists()
    prefix = "../../"
    parts = []
    script = []

    # Header: wordmark and scene label, on every scene but the closing card.
    if sid != "closing":
        parts.append(f"""
        <header class="top">
          <span class="mark">Replica</span><span class="sep">/</span><span class="label">{esc(scene['label'])}</span>
        </header>""")
        script.append('tl.from(".top", { opacity: 0, y: -12, duration: 0.6, ease: "power2.out" }, 0.1);')

    if sid == "closing":
        parts.append(f"""
        <section class="endcard" data-hold>
          <h1 class="end-title">Replica.</h1>
          <p class="end-line l1">Open-sourced by GitHub Design.</p>
          <p class="end-line l2">Enhanced by Agents and Humans.</p>
          <p class="end-url">{esc(url)}</p>
          <p class="end-note">Agents and Humans' enhancements are not an official GitHub product.</p>
        </section>""")
        script += [
            'tl.from(".end-title", { opacity: 0, y: 24, duration: 0.9, ease: "power3.out" }, 0.2);',
            'tl.from(".end-line.l1", { opacity: 0, y: 16, duration: 0.7, ease: "power2.out" }, 1.4);',
            'tl.from(".end-line.l2", { opacity: 0, y: 16, duration: 0.7, ease: "power2.out" }, 2.6);',
            'tl.from(".end-url", { opacity: 0, duration: 0.8, ease: "power1.out" }, 4.0);',
            'tl.from(".end-note", { opacity: 0, duration: 0.8, ease: "power1.out" }, 4.6);',
        ]
    elif has_footage:
        clip_len = min(length, media_duration(ROOT / footage))
        parts.append(f"""
        <div class="frame">
          <video id="footage-{sid}" class="clip footage" src="{prefix}{esc(footage)}" muted playsinline
            data-start="0" data-duration="{clip_len:.3f}" data-track-index="1"></video>
        </div>""")
        script.append('tl.from(".frame", { opacity: 0, scale: 0.985, duration: 0.6, ease: "power2.out" }, 0);')
    else:
        title_extra = ""
        if sid == "introduction":
            title_extra = '<p class="kicker k2">Enhanced by Agents and Humans</p>'
        parts.append(f"""
        <section class="card" data-hold>
          <h1 class="title">{esc(scene['title'])}</h1>
          <p class="kicker">{esc(scene['kicker'])}</p>{title_extra}
          <div class="slot">
            <p class="slot-tag">Placeholder · product footage pending</p>
            <p class="slot-shot">{esc(scene['shot'])}</p>
          </div>
        </section>""")
        script += [
            'tl.from(".title", { opacity: 0, y: 20, duration: 0.8, ease: "power3.out" }, 0.2);',
            'tl.from(".kicker", { opacity: 0, y: 12, duration: 0.6, ease: "power2.out", stagger: 0.5 }, 0.7);',
            'tl.from(".slot", { opacity: 0, duration: 0.6, ease: "power1.out" }, 1.2);',
        ]

    css = FONT_FACE.replace("{prefix}", prefix) + BASE_CSS + """
      .top { position: absolute; top: 56px; left: 96px; display: flex; gap: 16px; align-items: baseline;
        font-size: 26px; letter-spacing: 0.02em; color: var(--muted); }
      .top .mark { color: var(--ink); font-weight: 650; }
      .frame { position: absolute; left: 96px; top: 120px; width: 1728px; height: 820px; border-radius: 16px;
        overflow: hidden; border: 1px solid var(--line); background: var(--panel);
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45); }
      .frame .footage { width: 100%; height: 100%; object-fit: contain; }
      .card { position: absolute; left: 96px; top: 200px; width: 1728px; }
      .title { font-size: 104px; font-weight: 650; letter-spacing: -0.03em; line-height: 1.05; }
      .kicker { margin-top: 28px; font-size: 40px; color: var(--muted); font-weight: 450; }
      .kicker.k2 { margin-top: 12px; color: var(--accent); }
      .slot { margin-top: 72px; width: 1280px; padding: 32px 40px; border: 2px dashed var(--line);
        border-radius: 16px; }
      .slot-tag { font-size: 28px; text-transform: uppercase; letter-spacing: 0.12em; color: #d29922;
        font-weight: 600; }
      .slot-shot { margin-top: 16px; font-size: 30px; line-height: 1.4; color: #c9d1d9; }
      .endcard { position: absolute; left: 160px; top: 230px; }
      .end-title { font-size: 168px; font-weight: 700; letter-spacing: -0.04em; }
      .end-line { margin-top: 18px; font-size: 52px; font-weight: 450; color: #c9d1d9; }
      .end-url { margin-top: 72px; font-size: 44px; font-weight: 600; color: var(--accent); }
      .end-note { margin-top: 20px; font-size: 28px; color: var(--muted); }"""

    return f"""<!doctype html>
<!-- Generated by scripts/render/build_composition.py. Edit storyboard.json or the script, then rebuild. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <script src="{prefix}assets/vendor/gsap-3.15.0.min.js"></script>
    <style>{css}
    </style>
  </head>
  <body>
    <div id="scene-{sid}" data-composition-id="{sid}" data-start="0" data-duration="{length:.3f}"
      data-width="{W}" data-height="{H}">{''.join(parts)}
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      {chr(10).join('      ' + s if i else s for i, s in enumerate(script))}
      window.__timelines["{sid}"] = tl;
    </script>
  </body>
</html>
"""


def root_html(storyboard, timeline):
    total = timeline["duration"]
    mounts, caps, script = [], [], []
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
    audio = timeline["audio"]
    css = FONT_FACE.replace("{prefix}", "") + BASE_CSS + """
      .cap { top: auto; bottom: 56px; height: auto; display: flex; justify-content: center; pointer-events: none; }
      .cap span { max-width: 1400px; padding: 12px 24px; border-radius: 10px; background: rgba(1, 4, 9, 0.82);
        font-size: 38px; line-height: 1.3; text-align: center; color: #f0f6fc; }"""
    return f"""<!doctype html>
<!-- Generated by scripts/render/build_composition.py. Edit storyboard.json or the script, then rebuild. -->
<html lang="en" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width={W}, height={H}" />
    <script src="assets/vendor/gsap-3.15.0.min.js"></script>
    <style>{css}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{total:.3f}"
      data-width="{W}" data-height="{H}">{''.join(mounts)}
      <audio id="narration" src="{esc(audio)}" data-start="0" data-duration="{timeline['audio_duration']:.3f}"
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
        out.write_text(scene_html(scene, info, info["end"] - info["start"], storyboard["url"]))
        has = scene.get("footage") and (ROOT / scene["footage"]).exists()
        print(f"{scene['id']:22} {info['start']:6.2f}–{info['end']:6.2f}  {'footage' if has else 'placeholder' if scene['footage'] else 'card'}")
    (ROOT / "index.html").write_text(root_html(storyboard, timeline))
    print(f"index.html: {timeline['duration']:.2f}s, {len(timeline['cues'])} captions")


if __name__ == "__main__":
    main()

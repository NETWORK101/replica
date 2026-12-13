# Replica demo film: production workspace

This folder holds the editable HyperFrames project for the Replica × Agents and Humans demo film, plus the narration, storyboard, scripts and reports. The film is built from `narration.txt`, `storyboard.json` and a timeline derived from the narration audio. Product footage goes into `assets/footage/` with the filenames named in `storyboard.json`. A scene without its footage renders a card that is labeled on screen as a placeholder.

The original handoff (rough cut, temporary voiceover, scene cards, capability grid and briefs) lives on the `demo-production-assets` branch. It is restored locally, never committed here.

## Brand and footage rules

Branding matches the NETWORK101 build, as recorded in `brand.json`: the "GitHub mark · Replica × Agents and Humans" lockup on every scene and the end card, Mona Sans, and the build's light ground, gold field and footer attribution. All product footage and screenshots come from replica.agentsandhumans.ai, each with a `.source.json` sidecar naming its URL. `npm run brand` checks both.

## Current state

The workspace renders a draft: 1920×1080, 73.5 seconds. Scene 1 is live footage of the signed-out entry screen and the end card is final. Scenes 2–5 are labeled placeholders, and the audio is still the temporary synthetic voiceover. Live footage and the ElevenLabs narration are still to come; see [production-plan.md](production-plan.md) and [reports/capture-log.md](reports/capture-log.md).

## Build

Requires Node 22, Python 3 and ffmpeg. HyperFrames runs through `npx` at a pinned version.

```sh
npm run restore                     # restore the original handoff into assets/original/ (checksum verified)
npm run capture:entry               # re-record scene 1 from the live, signed-out entry screen
python3 scripts/audio/derive_timeline.py <captions.srt> <narration audio> timeline.json
npm run build                       # write index.html and compositions/<scene>/index.html
npm run check                       # HyperFrames lint, runtime, layout and contrast checks
npm run brand                       # naming, lockup and footage provenance against brand.json
npm run render                      # output/replica-final.mp4
python3 scripts/validate/verify_output.py output/replica-final.mp4 captions/replica-final.srt
```

When the final narration exists:

1. Master it: `scripts/audio/master_voiceover.sh <raw.mp3> assets/audio/replica-voiceover.mp3`.
2. Transcribe it to word timings (ElevenLabs speech-to-text), then `scripts/audio/words_to_srt.py words.json captions/replica-final.srt`.
3. Rerun `derive_timeline.py` with that SRT and audio, then build, check and render.

## Layout

| Path | Contents |
|---|---|
| `narration.txt` | Approved narration, one paragraph per scene |
| `storyboard.json` · `storyboard.md` | Scene titles, shots, footage filenames and what to verify |
| `timeline.json` | Scene boundaries and caption cues, generated from the narration audio |
| `index.html` · `compositions/` | Generated HyperFrames composition; edit the generator, not these files |
| `assets/` | Fonts (Mona Sans, OFL), GSAP, footage, audio and restored originals |
| `scripts/` | Restore, audio, render and validation scripts |
| `reports/` | Capture log, quality assurance and production manifest |

GSAP is vendored from npm because the composition must render without network access.

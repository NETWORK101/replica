# Capture and verification log

| Date | Item | Result |
|---|---|---|
| 2026-12-13 | Handoff archive | Restored from `demo-production-assets` (5e6eaf0); size and SHA-256 match |
| 2026-12-13 | Google Drive copy | `replica-production-assets.zip` found (5,984,979 bytes); the branch copy was used |
| 2026-12-13 | ChatGPT Library links | Not reachable from the cloud session; the branch copies were used |
| 2026-12-13 | Deployed app | First blocked by the network policy; reachable after Daniel approved the personal "replica" environment |
| 2026-12-13 | Source branch | `copilot/poc-demo` exists; `copilot-poc/` on `main` (7b40c7e) is newer and was used for source checks |
| 2026-12-13 | `public/media/welcome-frame.jpg` | Not used: it shows a real person on camera and personal browser bookmarks |
| 2026-12-13 | Placeholder draft | Rendered `output/replica-draft-placeholder.mp4`; 1920×1080, H.264/AAC, 73.53 s; passes `verify_output.py` |

## Departures from the storyboard

- End card adds "Agents and Humans' enhancements are not an official GitHub product.", from the copilot-poc README, so the film can't be read as a GitHub endorsement.

## Decisions from Daniel (2026-12-13)

- ElevenLabs spend approved: two auditions, then one full read in the chosen voice.
- Footage: Daniel records the shots on his Mac after signing in privately.
- Scene 5: labeled card and narration fix. The first sentence is now "When it’s ready, Create PR sends the brief, plan, and prototype to her GitHub repository." The card reads "Documented flow · not shown live".

## Voice auditions

Opening paragraph, `eleven_multilingual_v2`, one take each, 83 credits each, on ElevenLabs flow "Replica demo narration".

| Voice | Duration | Notes |
|---|---|---|
| Matilda (premade, American alto) | 10.73 s | "Replica," and "GitHub" read cleanly in the word timings |
| Eric (premade, American tenor) | 10.77 s | Slightly longer pause before "with GitHub Copilot" |

The audio files are on the ElevenLabs flow. Downloading them into this session needs Daniel's approval.

## Live captures (2026-12-13)

| File | Source | Notes |
|---|---|---|
| `assets/footage/01-introduction.mp4` | replica.agentsandhumans.ai/copilot/, signed out | 13.5 s at 1920×1080, isolated Playwright context with no profile or cookies. Cursor drifts toward Sign in and never clicks. The dither field changes color on its own, as on the live site |
| `assets/screenshots/live-entry-signed-out@2x.png` | same | 1440×900 @2x reference still |

The live page confirms the build's lockup ("GitHub Replica × Agents and Humans") and footer ("Powered by GitHub Copilot · Replica is an open-source project from a GitHub team · enhanced by Agents and Humans"). The page `<title>` reads "Replica Copilot", which doesn't match the lockup. That's a build change for Daniel to decide; the film follows the lockup.

## Slide theme and URL (2026-12-13, at Daniel's request)

- **Slide theme.** The hand-drawn gold squares on the end card are gone. Every slide (scenes 2–6) now sits on Replica's own `AsciiGradient`, recorded from the published Replica Storybook on the `gh-pages` branch (e48e440, built from `main` 79838f6), story `Components/ASCII Gradient`. Palette: purple #8534F3 with #C898FD highlights (the "Animated palette cycle" story) on #121613 (the "Neutral dark" story). Only the story's corner pause button is hidden. Source: `assets/brand/ascii-gradient-purple-dark.source.json`.
- **Scene 1.** Re-recorded so the live sign-in field is on its purple palette (#7a4fe0, one of the eight it cycles through) for the whole clip. Previous take was yellow and orange.
- **URL.** The on-screen URL is now `replica.agentsandhumans.ai`. Checked: it returns 302 to `/copilot/`, then 200.
- **Alternatives** if purple is too strong: Forest mint (dark green) or Lavender light, both stories in the same Storybook. Change `slides.args` in `brand.json` and run `npm run capture:plate`.

## Brand alignment

- Scene headers and the end card use the build's lockup instead of a plain "Replica" wordmark.
- The end card carries the build's footer attribution verbatim, plus "Not an official GitHub product."
- The narration says "Open-sourced by GitHub Design"; the build says "an open-source project from a GitHub team". Both are accurate (the repository README credits GitHub Design and Microsoft CoreAI Design), so the approved narration stands.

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

## Brand alignment

- Scene headers and the end card now use the build's lockup and palette instead of a plain "Replica" wordmark on GitHub dark.
- The end card carries the build's footer attribution verbatim, plus "Not an official GitHub product."
- The narration says "Open-sourced by GitHub Design"; the build says "an open-source project from a GitHub team". Both are accurate (the repository README credits GitHub Design and Microsoft CoreAI Design), so the approved narration stands.

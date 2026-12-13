# Capture and verification log

| Date | Item | Result |
|---|---|---|
| 2026-12-13 | Handoff archive | Restored from `demo-production-assets` (5e6eaf0); size and SHA-256 match |
| 2026-12-13 | Google Drive copy | `replica-production-assets.zip` found (5,984,979 bytes); the branch copy was used |
| 2026-12-13 | ChatGPT Library links | Not reachable from the cloud session; the branch copies were used |
| 2026-12-13 | Deployed app | Not reachable: this environment's network policy blocks replica.agentsandhumans.ai. No footage captured |
| 2026-12-13 | Source branch | `copilot/poc-demo` exists; `copilot-poc/` on `main` (7b40c7e) is newer and was used for source checks |
| 2026-12-13 | `public/media/welcome-frame.jpg` | Not used: it shows a real person on camera and personal browser bookmarks |
| 2026-12-13 | Placeholder draft | Rendered `output/replica-draft-placeholder.mp4`; 1920×1080, H.264/AAC, 73.53 s; passes `verify_output.py` |

## Departures from the storyboard

- End card adds "Agents and Humans' enhancements are not an official GitHub product.", from the copilot-poc README, so the film can't be read as a GitHub endorsement.

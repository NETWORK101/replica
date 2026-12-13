# Replica video production — Duet handoff

Start with [replica-demo-implementation.md](replica-demo-implementation.md). This is the latest production direction: a verified live Pactora walkthrough, under 90 seconds, with authorized ElevenLabs narration, synchronized captions, and accurate GitHub attribution. The older HyperFrames and positioning documents are background only where they conflict.

## Restore all original assets

Clone this branch, then run from the repository root:

```sh
python3 video-production/restore_assets.py
```

The script concatenates nine binary parts, checks the exact byte size and SHA-256 of the original complete ZIP, and extracts all six original files to `video-production/restored/`. It also extracts the inner production assets ZIP to `video-production/restored/production-assets/`. No external service, credentials, or proprietary tool is required for restoration.

Original package: 7,540,470 bytes; SHA-256: `45f4557672ceae9bf0cd7a69f3b351b699102b70d82ddd3c136a489a0c580f04`.

The six original files:
- replica-demo-implementation.md
- replica-production-assets.zip (narration, captions, scenes, capture plan, images, temporary audio, rendering code)
- replica-rough-cut.mp4
- replica-demo-script-and-capability-grid.docx
- replica-hyperframes-system-prompt.md
- replica-agents-and-humans-positioning.md

The included rough cut is illustrative, not finished live footage. Do not record credentials or claim simulated functionality is real. Authenticate privately, use sample data, verify live behavior and do not create a real pull request or publish without authorization. Keep ElevenLabs API keys in the local environment. This branch is a production handoff only, not a release or deployment.

If the original handoff links to private ChatGPT Library files, use the restored local copies instead.

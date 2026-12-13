# Production plan

Goal: a narrated demo film under 90 seconds, 1920×1080, built from verified footage of the deployed app and an ElevenLabs narration, with captions timed to that narration.

## Status by phase

| Phase | Status |
|---|---|
| A. Discovery and preflight | Done in the cloud session. Handoff restored from `demo-production-assets` (SHA-256 verified). Rough cut inspected: 70.0 s, 1920×1080, still cards and temporary audio. HyperFrames 0.10.42 works. |
| B. Editorial | Narration and storyboard locked from the handoff. Capabilities checked against source (below); still to check against the deployed build. |
| C. Audio | Waiting for approval to spend ElevenLabs credits on two auditions and one final read. |
| D. Capture | Blocked. The cloud session can't reach the deployed app, and capture needs Daniel's signed-in Chrome with his passkey. |
| E. Composition | Pipeline built and proven: placeholder draft renders and passes the delivery checks. |
| F. QA · G. Delivery | After footage and narration. |

## Capabilities: source evidence (copilot-poc on `main`, commit 7b40c7e)

| Narration claim | Source evidence | Film treatment |
|---|---|---|
| Bring in a GitHub issue and repository files | `+` menu: `@` files, `#` issues | Show if it works live |
| Shape the brief with Copilot · Build it | Brief check, plan, answer chips, Build it | Show live; the build is sample code labeled in the app |
| Share a prototype for feedback | View-only link, invite issue | Show live |
| Copilot suggests memories; you choose what to save | Suggested memories with "Save to memory" | Show live with a sample memory |
| Memory graph links decisions to sources | Memories tab, list or graph view | Show live |
| Lenses, skills, guardrails, hooks | Four lens files; guardrails, skills and hooks in Customize | Hooks print "Sample result: no issues found". Show only with an on-screen "sample" label, or cut "and hooks" from the narration |
| Mark an area and ask Copilot | Pick & polish | Show live. The edit after the note is a sample edit in this build: label it |
| Opens a pull request | Create PR is off unless the GitHub App is configured | Needs a configured app and confirmed demo repository. Otherwise a labeled card and the narration change below |

## Narration fallback for scene 5

If Create PR can't be shown for real, replace the first sentence of scene 5 with: "When it's ready, Create PR sends the brief, plan, and prototype to her GitHub repository." Show it on a card labeled "Documented flow · not shown live". The film only states that a pull request opened if the footage shows one.

## Capture path

1. On the Mac, Daniel signs in to Replica in Chrome himself, with capture paused.
2. Daniel records each shot in `storyboard.md` with Shift–Command–5 (window capture, 1440×900 or larger), saving clips as the filenames in `storyboard.json`.
3. The clips go into `assets/footage/` by pushing to this branch or attaching them to the session. Then rebuild, check and render.

Two other routes are possible: allowing `replica.agentsandhumans.ai` in this environment's network settings, or running `copilot-poc` locally with `wrangler dev`. Neither works on its own here. The live app needs the passkey sign-in, and a local run needs a Copilot-enabled GitHub token and shows the source build, not the deployed one.

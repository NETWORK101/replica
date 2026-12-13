# Production plan

Goal: a narrated demo film under 90 seconds, 1920×1080, built from verified footage of the deployed app and an ElevenLabs narration, with captions timed to that narration.

## Status by phase

| Phase | Status |
|---|---|
| A. Discovery and preflight | Done in the cloud session. Handoff restored from `demo-production-assets` (SHA-256 verified). Rough cut inspected: 70.0 s, 1920×1080, still cards and temporary audio. HyperFrames 0.10.42 works. |
| B. Editorial | Narration and storyboard locked from the handoff. Capabilities checked against source (below); still to check against the deployed build. |
| C. Audio | Waiting for approval to spend ElevenLabs credits on two auditions and one final read. |
| D. Capture | Scene 1 captured from the live site, signed out (`scripts/capture/record_entry.cjs`). Signed-in scenes 2–4 need Daniel's Chrome and passkey. |
| E. Composition | Pipeline built and proven: placeholder draft renders and passes the delivery checks. |
| F. QA · G. Delivery | After footage and narration. |

## Capabilities: source evidence (copilot-poc on `main`, commit 7b40c7e)

| Narration claim | Source evidence | Film treatment |
|---|---|---|
| Bring in a GitHub issue and repository files | `+` menu: `@` files, `#` issues | Show if it works live |
| Shape the brief with Copilot · Build it | Brief check, plan, answer chips, Build it | Show live; the build is sample code labeled in the app |
| Share a prototype for feedback | View-only link, invite issue | Show live |
| Changes shows what the build did | Changes pane: each Build step is a revision (template, feature, tests) with +/− counts, All changes, and a file diff | Show live after Build it. The app says the preview and diff are a sample build: keep its Sample data label and add a "Sample build" tag |
| Product lens | Lenses menu: Product first ("Who is this for, what job are they doing, and how will we know it worked?"); Edit lens files opens product.md | Show live with sample lens text |
| Copilot suggests memories; you choose what to save | Suggested memories with "Save to memory" | Show live with a sample memory |
| Memory graph links decisions to sources | Memories tab, list or graph view (choice kept on the device) | Show live: save a suggested memory, then switch list → graph |
| Lenses, skills, guardrails, hooks | Four lens files; guardrails, skills and hooks in Customize | Hooks print "Sample result: no issues found". Show only with an on-screen "sample" label, or cut "and hooks" from the narration |
| Mark an area and ask Copilot | Pick & polish | Show live. The edit after the note is a sample edit in this build: label it |
| Opens a pull request | Create PR is off unless the GitHub App is configured | Needs a configured app and confirmed demo repository. Otherwise a labeled card and the narration change below |

## Narration fallback for scene 5

If Create PR can't be shown for real, replace the first sentence of scene 5 with: "When it's ready, Create PR sends the brief, plan, and prototype to her GitHub repository." Show it on a card labeled "Documented flow · not shown live". The film only states that a pull request opened if the footage shows one.

## Capture rules

- Every screenshot and clip of the product comes from **replica.agentsandhumans.ai/copilot/**: no local builds, upstream Replica Hub, mockups or older recordings.
- Each file in `assets/footage/` or `assets/screenshots/` needs a sidecar `<name>.source.json` with at least `url` (on replica.agentsandhumans.ai), `captured` (date) and `state`. The build script won't use a clip without one, and `npm run brand` fails on it.
- Branding follows the NETWORK101 build, recorded in `brand.json`: the "GitHub mark · Replica × Agents and Humans" lockup, Mona Sans and the build's footer attribution. Slides use the ASCII Gradient from the Replica Storybook in purple on dark. The on-screen URL is replica.agentsandhumans.ai. `npm run brand` checks the narration, storyboard, captions and composition against it.

## Capture path

1. On the Mac, Daniel signs in to Replica in Chrome himself, with capture paused.
2. Daniel records each shot in `storyboard.md` with Shift–Command–5 (window capture, 1440×900 or larger), saving clips as the filenames in `storyboard.json`.
3. The clips go into `assets/footage/` by pushing to this branch or attaching them to the session. Then rebuild, check and render.

The cloud session can reach replica.agentsandhumans.ai (personal "replica" environment) for signed-out captures only. A local `copilot-poc` run is not a footage source: it isn't the live site.

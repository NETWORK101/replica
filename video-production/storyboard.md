# Storyboard

Timings come from `timeline.json` (currently the temporary voiceover) and move with the final narration. Every frame of product footage comes from replica.agentsandhumans.ai, and every slide sits on the ASCII Gradient from the Replica Storybook; see "Capture rules" in [production-plan.md](production-plan.md).

## 01 · Open source: Replica (0.0–9.3 s)

**Narration.** GitHub Design open-sourced Replica, an agentic harness that helps developers turn ideas into interactive prototypes with GitHub Copilot and their team’s design system.

**Shot.** Live, signed-out entry screen at replica.agentsandhumans.ai (redirects to /copilot/), held while the live ASCII field shows its purple palette. Captured by scripts/capture/record_entry.cjs. Cut before sign-in.

**Verify.** Public entry screen only. Pause capture through GitHub sign-in and passkey prompts.

**Footage file.** `assets/footage/01-introduction.mp4`

## 02 · Browser workspace: From issue to prototype (9.3–22.7 s)

**Narration.** Agents and Humans, an agent-first design system and pattern library, builds on Replica with a collaborative workspace in the browser. Bring in a GitHub issue and repository files, shape the brief with Copilot, and share a prototype for feedback.

**Shot.** Pick the demo repository and the Issue tracker template, attach donor-notes.md, reference the test issue with #, send the brief, Use all recommended, Build it. Then open Changes: the revision list (Start from the template, Add the feature, Update the tests) with +/− counts, All changes, and one file's diff with added lines highlighted.

**Verify.** Use the build's actual labels. The app calls this a sample build (the preview and diff are made up): keep its Sample data label in frame and add an on-screen 'Sample build' tag over the diff.

**Footage file.** `assets/footage/02-prototype.mp4`

## 03 · Team guidance: Keep the decisions that matter (22.7–36.9 s)

**Narration.** Copilot suggests decisions worth remembering. You choose what to save, and the memory graph links decisions to their sources. Customizable lenses, skills, guardrails, and hooks help uphold your team’s design system and accessibility standards and a high bar for engineering craft.

**Shot.** Lens menu with Product ticked first ("Who is this for, what job are they doing, and how will we know it worked?"), then Design and Content added. Edit lens files opens product.md. Then a Copilot-suggested memory, the developer choosing Save to memory, and the Memories view switched from list to graph, linking the saved decision to its source.

**Verify.** Sample memory and sample lens text only. Keep private memory distinct from team lens files. Skills, guardrails and hooks only if verified; hooks print sample results.

**Footage file.** `assets/footage/03-collective-expertise.mp4`

## 04 · Pactora: Make overdue calls visible (36.9–48.7 s)

**Narration.** On Pactora, a developer shares a prototype in a walkthrough. A teammate points out that the overdue call count is obscured. She marks it and asks Copilot to make it prominent. Now coordinators can see the count at a glance.

**Shot.** Pactora dashboard before. A teammate has to open the list to find the overdue count. Pick & polish on the area with the note. Revised dashboard with the count in view.

**Verify.** One session, sample data, same overdue count before and after. Label the walkthrough as illustrative.

**Footage file.** `assets/footage/04-pactora-walkthrough.mp4`

## 05 · GitHub review: Review with context (48.7–58.1 s)

**Narration.** When it’s ready, Create PR sends the brief, plan, and prototype to her GitHub repository. Her team can see what changed and why, and give feedback where they already review their work.

**Shot.** Labeled card: Create PR sends the brief, plan and prototype to the developer's repository. Shown as documented because the Replica GitHub App isn't configured in the deployed build.

**Verify.** Never show a pull request that didn't open. Card stays labeled as documented.

**Footage file.** None: slide on the ASCII Gradient plate.

## 06 · Replica: Build, review, iterate (58.1–73.5 s)

**Narration.** Replica. Open-sourced by GitHub Design. Enhanced by Agents and Humans. Build interactive prototypes with your team’s design system and templates, track what changes, and iterate faster with team feedback in GitHub.

**Shot.** End card.

**Verify.** Credit GitHub Design and Agents and Humans. Hold long enough to read replica.agentsandhumans.ai (it redirects to /copilot/).

**Footage file.** None: slide on the ASCII Gradient plate.

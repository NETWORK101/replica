# Project rules: what Copilot is told, and what is checked

The full list of default guardrails, skills, hooks and project defaults is on the
[docs page](https://agentsandhumans-ai.github.io/replica/copilot/#project-rules). `DEFAULT_CUSTOM` in `src/index.ts` is the
source. `tests/project-rules.test.mjs` fails when the two differ.

## What went wrong (2026-12-13)

- Guardrails and skills went with the plan only. Builds, Pick & polish fixes and chat replies never had them.
- Hooks never ran, and the accessibility check was a sample step.
- The brief and the rules shared one limit, so long briefs lost text and long rules were cut.

## The rules

1. **One way in.** `teamSetup()` in `CopilotSeat` builds the setup for every plan, build, fix and chat reply. Don't add a
   setting to one request by hand. Spec drafts get project defaults, lenses, learnings and memories.
2. **Its own room.** The brief and the setup are separate fields. Each kind of setting has its own limit (`SETUP_PARTS`).
   An item is sent whole or not at all, and the receipt says how many didn't fit.
3. **Receipts are checked.** Each item has a ref (`[G1]`, `[M2]`). Copilot answers with the refs it applied and why, and the
   server drops any ref it didn't send. The page says "Copilot says it applied", because it is Copilot's own account.
4. **Hooks report what happened.** A before-brief step goes to Copilot with the request. After-build and before-PR steps run
   on the built screen: accessibility steps run axe in the preview, and Copilot reviews the others in one extra ask. A step
   that can't run says so. It never shows a pass it didn't measure.
5. **An automated pass is not a WCAG 2.2 AA claim.** Keyboard and screen reader testing stay with the team.
6. **Private stays private.** Agents connected over MCP don't get receipts, which name memories, and a chat reply written for
   an agent is asked without them. Plans and builds an agent starts still follow saved memories.
7. **Say it in the app.** Customize explains where each kind goes and what it can't do (`KIND_NOTE`). A build with no saved
   receipt is from before these rules, so its conversation says so and offers to build it again (`oldBuildNote()`).
8. **Chips narrow, never widen.** A guardrail or skill can be limited to some of plan, build, fix and chat (`stages`),
   and a skill can be sent only when a message names it or marked to use every time (`use`). `teamSetup()` applies
   both, so no request filters by hand. An item saved without chips means all four requests and "when it fits".
9. **Docs change with the rules.** A change to a default updates the docs page in the same pull request.

`node tests/team-setup.mjs` checks these against the real seat and container code, with a stand-in for Copilot.

## Limits

- Copilot reads guardrails. Nothing forces it to follow them.
- Skills are text. Copilot has no tools here, so `/variations` gets two directions in words.
- axe runs in the preview, so a prototype built over MCP isn't checked until someone builds or fixes it in the app.

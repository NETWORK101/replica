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
7. **Say it in the docs.** Where each kind goes and what it can't do is on the docs page. Customize itself stays short: a
   name, its text and a switch. A build with no saved receipt is from before these rules, so its conversation says so and
   offers to build it again (`oldBuildNote()`).
8. **On means every request.** A guardrail or skill that is on goes with every plan, build, fix and chat reply. The
   per-request choices (`stages`, `use`) were removed with their chips, and saved ones are ignored.
9. **A file is added whole or refused.** An uploaded `.md` file fills the Add form, and nothing is saved until the person
   chooses Add. The limits are `CUSTOM_TEXT_MAX` in `src/index.ts` and `max` in `KIND_COPY`; keep them the same.
10. **Docs change with the rules.** A change to a default updates the docs page in the same pull request.

`node tests/team-setup.mjs` checks these against the real seat and container code, with a stand-in for Copilot.

## Inbox and channels

Copilot is also in Notifications, and notifications can go to Slack or Microsoft Teams. Two more rules apply there.

- **Copilot proposes, the person applies.** "Tidy with Copilot" returns a plan as data, and the app shows each step as a
  ticked line. No Copilot request changes the inbox, forwards or sends. A forward always goes through the Forward dialog,
  to a username the person confirms. "Ask Copilot" on each notification was removed from the page; its route
  (`/api/notes/ask`) is still there and follows the same rules.
- **Copilot sees the row, not the work.** It gets what the notification shows, plus the linked conversation's title,
  repository and pull request link, and the team setup through `teamSetup()`. It never gets the brief, the messages, the
  screen or other notifications. Tidy sends at most 40 notifications, as refs (`[N1]`), and says when it stopped there.
- **The server checks every proposal.** A step the row can't take, a ref that wasn't sent or an id that isn't in the
  person's inbox is dropped. Tidy applies only archive and mark read, keeps the earlier state, and can be undone once.
- **A channel gets what the row shows.** A Slack or Teams message carries the title, the project name and a link back.
  Never the text line (it can quote a brief or a teammate's message), rules or memories. A forward links to the inbox,
  not to what was forwarded. "Agent" notifications are never sent.
- **A webhook address is a secret.** It is sealed with `TOKEN_KEY`, left out of exports, never returned by the API and
  never logged. The page shows its host and last 4 characters. Only `hooks.slack.com/services/…`,
  `*.environment.api.powerplatform.com` and `*.logic.azure.com` are accepted, over https on the default port, so the
  Worker can't be pointed at another address. Redirects aren't followed and a call has 4 seconds.
- **Delivery never costs the notification.** The note is saved first. A failed delivery is recorded on the channel
  ("Last delivery failed") and nothing is retried.

`node tests/inbox-copilot.mjs` checks these with a stand-in for Copilot and for the network. Nothing is sent to Slack or
Teams.

## Limits

- Copilot reads guardrails. Nothing forces it to follow them.
- Skills are text. Copilot has no tools here, so `/variations` gets two directions in words.
- axe runs in the preview, so a prototype built over MCP isn't checked until someone builds or fixes it in the app.
- In the inbox Copilot can't open a build, a pull request or a spec. Its advice comes from the row's own words.
- A channel is the person's own webhook. There is no team-wide channel, no retry and no delivery to a Slack or Teams app.

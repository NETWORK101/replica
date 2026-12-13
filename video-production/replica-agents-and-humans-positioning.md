# Replica × Agents and Humans
## Product positioning, repository analysis, and revised film direction

**Move quickly while keeping the work up to your team’s design standards.** GitHub Replica brings the team’s design system into prototyping. Agents and Humans builds on it with one browser-based prototyping harness that carries the developer’s brief, template, design guidance, and review feedback from ideation through design and prototype build. The developer keeps control of what to explore and what to revise.

## What GitHub Replica already delivers

| Layer | What upstream provides | Why a team would use it |
|---|---|---|
| Design-system guidance | Teams supply components, patterns, documentation, and approved instructions. Designers shape the guidance. | Product, design, and engineering can explore ideas that reflect how their product works. The team can discuss the proposed interaction without first translating an unfamiliar visual system. |
| Local prototyping | Starter apps and a GitHub Copilot canvas put a running prototype alongside the conversation. An individual can start without a Hub. | A developer can work in a local prototype checkout, inspect the result, and refine it before asking anyone to review it. |
| Shared review | An optional self-hosted Hub brings repository-backed Builds, previews, and team review together. A GitHub Actions build path supplies published artifacts. Hub supports feedback on specific parts of a prototype. | Teammates can try the same build and talk about the exact interaction that needs attention. |
| Approved learning | Upstream’s learning preview can turn review comments or agent sessions into proposed guidance for a person to approve. Agents can recall the accepted guidance on later work. | Recurring feedback can improve the next prototype as well as the current one. |

GitHub’s launch emphasizes participation across roles, design-system fidelity, and earlier feedback. The current upstream README also distinguishes local authoring from the optional Hub. Preserve that distinction when describing the fork. Upstream is already a collaborative prototyping tool with agent assistance.

Sources: [GitHub launch](https://blog.github.com/changelog/2026-10-28-introducing-replica-an-open-source-ai-prototyping-tool/) · [Current upstream README](https://github.com/github/replica) · [Local prototyping](https://github.com/github/replica/blob/main/docs/local-prototyping.md) · [Replica Hub](https://github.com/github/replica/tree/main/hub) · [Upstream learning preview](https://github.com/github/replica/tree/main/packages/learning)

## What shipped with the original Replica

GitHub’s October 28 Replica announcement describes authoring in the GitHub Copilot app, a local Replica canvas, and an optional self-hosted Hub for publishing and review. That launch material does not describe a Replica-hosted browser authoring runtime. GitHub separately announced its own Copilot cloud experience the same day. The contribution to claim is **hosted Copilot authoring inside the Agents and Humans Replica workspace**, alongside a local connector. The hosted path brings the brief, design template, scope questions, generated screen, and revision into one browser workflow.

Sources: [Replica launch](https://blog.github.com/changelog/2026-10-28-introducing-replica-an-open-source-ai-prototyping-tool/) · [GitHub Copilot cloud launch](https://blog.github.com/changelog/2026-10-28-work-from-anywhere-with-a-new-connected-copilot-cloud-experience/) · [Replica local workflow](https://github.com/github/replica/blob/main/docs/local-prototyping.md)

## What Agents and Humans adds

| Moment | Fork contribution | What the developer gains | What to show |
|---|---|---|---|
| Start | A browser workspace with a hosted Copilot path and a separate local connector path, both designed around the developer’s Copilot account. | Start a browser-led exploration and choose how Copilot work runs. | Show one successful path in the film. Give the other a brief, verified cutaway. |
| Frame the work | Templates and specs give the brief a starting point. Editable Product, Engineering, Design, and Content lenses shape Copilot’s questions. | Spend time choosing the right interaction and settling scope before generating the first screen. | Show one question and a deliberate answer. Use a template, a spec, or a verified Figma frame, whichever best supports the story. |
| Make the idea visible | **Build it** generates a first screen rendered by Replica. | Get something concrete to inspect and share while the idea is still easy to change. | Reveal the generated screen with sample data. Capture a real screen generation. |
| Close the feedback loop | A view-only preview can travel to a teammate. The developer records feedback against an element with **Pick & polish** and asks Copilot to revise the screen. | Turn a review comment into the next iteration while keeping the decision with the developer. | Show a teammate’s feedback in its actual channel, then show the developer pinning it, requesting a revision, and inspecting the result. |
| Bring an existing agent into the workflow | The MCP interface lets an authorized external client start a prototype, reply to scope questions, and request or inspect a screen. Agent turns can be attributed in the conversation. | Start work from a tool the developer already uses and pick up the same prototype in the browser. | In a technical cut, show one genuine, attributed handoff from an MCP client to the browser. |
| Hand off a decision | The fork contains a conditional GitHub App path that can package the brief, plan, screen JSON, and optional PRD in a pull request. | Give engineering a reviewable record of the proposed experience and the decisions behind it. | Show only if the target install supports it and a real test PR is verified. Describe the files the PR actually contains. |

The narrower first-screen scope matters. Upstream’s local project can be a running app in a checkout, while the fork’s browser prototype is a generated screen rendered from structured data. The strongest case for the fork is the ease of moving between a question, a screen, and a revision. A verified application build or code handoff would support a broader claim.

## How one harness carries design craft through the work

- **Ideation.** The developer starts with a real product question and picks a template that fits it. Together, the brief and template make it easier to compare ideas against the same structure.
- **Design.** The template supplies a starting layout. Team-authored guidance and the available component patterns carry decisions about hierarchy, spacing, labels, and states into the first pass. The developer and designer can focus their review on what this particular experience needs.
- **Prototype build and review.** Copilot generates a first screen, the developer shares it, and a teammate gives concrete feedback. The developer applies a targeted revision and checks whether the result still follows the relevant standards. Show one such check in the film, such as an overdue label that remains readable without relying on color.
- **Engineering handoff.** When the GitHub App is configured, a PR can carry the brief, plan, and prototype artifacts into code review. The team owns production implementation and validation.

Templates are the starting structure. Component patterns and team guidance shape the result. Human review is how the team verifies the quality of the result, including accessibility.

## Close the designer–developer handoff and learn from users sooner

The designer’s template and guidance carry design intent into the developer’s prototype. Both can point to the same screen, discuss the same behavior, and see the revision. That reduces the interpretation developers otherwise have to do when translating a static handoff into an interaction. The brief, reviewed screen, and decision give implementation a clearer starting point.

Put a shared preview in front of a representative user while the work is still easy to change. Give them a task, observe where they hesitate, capture the finding against the relevant element, and share the revision for another pass. Use an allowed share channel and sample data. Collect feedback in the actual research or review channel, then bring it into Pick & polish. Shorter cycles can help teams ship sooner by resolving questions before implementation and reducing rework. Treat faster time to ship as a hypothesis until measured.

## How Copilot helps between decisions

| Point in the loop | What Copilot handles | What the developer decides |
|---|---|---|
| Brief to scope | Uses the brief and selected lenses to propose a plan and surface a question. | Which assumption to test and what belongs in the first pass. |
| Scope to first screen | Generates a screen from the scoped brief, template and applicable guidance. | Whether it reflects the design intent and is ready to share. |
| Feedback to revision | Uses the developer’s targeted note to propose and render a screen revision. | Which feedback to act on, whether the change works, and what to take into implementation. |

The practical benefit is continuity. The selected starting point, scope decisions and revision request stay with the prototype session. The developer can spend less time reconstructing context between steps and more time trying an idea, reviewing the result and learning from users. This is how Copilot can help accelerate the loop while the developer directs it.

## What the developer can do earlier

The developer can turn an open design question into a small experiment before committing to implementation. They choose where to run Copilot, use the designer’s template to explore within the team’s standards, and put a reviewable screen in front of a user. The workspace gives them a way to act on what they observe: target a single revision, try the task again, and bring a decision backed by the prototype and the feedback into implementation.

## Messaging

**Homepage headline**  
Move ideas forward. Keep your design standards.

**Homepage subhead**  
Carry the designer’s intent into a prototype, get feedback from teammates and users, and resolve design questions before implementation. Start with a template and use GitHub Copilot to revise the screen in the same workspace.

**Developer pitch**  
“Start with the issue you’re trying to solve. Copilot asks what needs to be decided first, and you choose what makes the cut. Share the first screen, hear where a teammate gets stuck, and revise the part that needs to change.”

**Upstream maintainer pitch**  
“GitHub Replica brings design-system guidance and shared review to prototyping. Agents and Humans is testing a complementary browser workflow that ties scope questions, screen generation, and targeted revision together. The question is whether that guided path gets more developers to a useful team review with fewer handoffs.”

**Attribution for the end card or description**  
“Replica × Agents and Humans. An independent prototype built on GitHub’s open-source Replica and powered by GitHub Copilot.”

**What earns screen time**

- **Creative range.** The developer can try a different layout while the question is still open. Show a choice between two plausible ways to surface overdue work.
- **Iteration speed.** The developer can go from a scoped question to a generated screen and revise one part after review. Show the before and after. Use timing claims only when measured.
- **Team collaboration.** Everyone reacts to the same screen. Show whose feedback changed the decision and how.
- **Developer control.** Show the developer choosing the runtime, answering a scope question, and reviewing the revision. Keep Copilot’s activity visually secondary to those choices.

## Revised HyperFrames talk track

Use this in place of the earlier storyboard narration. Target 97 seconds including the end card. Write with the pace of reported feature writing: open on a specific problem, let each action explain the capability, and finish on a visible change.

| Time | Picture | Voiceover |
|---|---|---|
| 0:00–0:11 | Open on the Pactora brief. Hold on the question the developer writes. Label sample data. | “A developer on Pactora spots a decision the team can make before they build the donor dashboard. How quickly can staff tell which calls are overdue?” |
| 0:11–0:25 | Credit upstream Replica. Follow her choice of Cloud in the browser. Show the local connector briefly if verified. | “She opens Replica, GitHub’s open-source prototyping tool. In the Agents and Humans workspace, she chooses hosted Copilot to start the prototype. A local connector gives her another way to work.” |
| 0:25–0:42 | She selects the designer’s list-and-detail template and answers a scope question. Show the relevant team pattern. | “She picks the designer’s template to carry the team’s layout and component choices into the first pass. Copilot asks what to build first. She narrows the brief to one task: finding overdue calls.” |
| 0:42–0:57 | She clicks **Build it**, inspects the first screen with the designer, and shares the preview for a user walkthrough. | “She asks Copilot to turn that scoped brief into a first screen. She reviews it with the designer, then asks a fundraising staff member to show her where they’d start.” |
| 0:57–1:14 | Show the staff member opening the list to find the count. Label illustrative feedback as needed. She pins the finding to the tab. | “The staff member opens the list just to find the number. She sees a chance to save them a step. She pins the observation to the tab. Copilot uses her note to revise the screen, and she decides if the change is ready to test again.” |
| 1:14–1:32 | Follow her as she checks the revision against the original task and the team’s design guidance. End on the decision she records. | “She checks the same task again. The count is visible from the dashboard. She brings the revised screen and the reason for the change into implementation, so the team knows what to build and why.” |
| 1:32–1:37 | End card with open-source attribution and the demo URL. | No narration. |

## Capture and claim checks

- Run the real preview and revision sequence using sample data. If the voiceover mentions local execution, verify the connector on the capture build. The connector runs on the developer’s machine and communicates with the hosted workspace. Avoid implying offline operation or local inference.
- Keep the review action faithful to the link type. The fork documents a view-only link. Show external or separately authorized teammate feedback and the developer turning it into an in-workspace revision note. Verify any invite-issue flow independently.
- Confirm that the sample revision visibly changes the tab. If the generated screen cannot render that exact detail, change the brief and script to a revision the demo can reproduce.
- Keep the experimental Ensemble mode out of the flagship film. The fork documents it as a disabled-by-default, multi-seat experiment. MCP shows a different capability: an authorized client working in a prototype session.
- Keep simulated build steps, diffs, tests, PR mechanics, and demo team memory visibly labeled if they appear. The source supports a conditional PR implementation, while the POC product notes classify demo PR mechanics as simulated. Verify the specific deployment before filming any GitHub handoff.

## How to test the positioning

Give developers the same small design-system problem in the upstream workflow and the browser POC. Compare time to first reviewable screen, time to first actionable teammate comment, and time from that comment to an accepted revision. Also track time to first representative user feedback, revisions before design and engineering agree on the direction, and elapsed time from that agreement to shipment. Track implementation rework tied to issues found late. Ask developers what decision they were able to make at the end. Record setup time separately from repeat-use time. This tests the proposed benefit without conflating browser screen generation with application development.

## Evidence reviewed

Upstream research used the current public README and supporting GitHub docs. Fork research used the local NETWORK101/replica checkout at `e80de8d`, including its changelog, POC implementation and product notes, and the standalone POC at `a0cfc86`. The changelog identifies `67b1583` as the original fork baseline. “Upstream” in this brief refers to the current public project, since the original branch point predates capabilities now listed on upstream main. The hosted POC was unreachable from this environment. Fork claims describe repository evidence and documented behavior, and the production checks cover deployment verification.
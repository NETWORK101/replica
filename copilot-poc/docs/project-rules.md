# Project rules: what Copilot is told, and what is checked

The full list of default guardrails, skills, hooks and project defaults is on the
[docs page](https://network101.github.io/replica/copilot/#project-rules). `DEFAULT_CUSTOM` in `src/index.ts` is the
source. `tests/project-rules.test.mjs` fails when the two differ.

## Can Copilot do it?

| Rule type | Today | Feasible? |
| --- | --- | --- |
| Guardrails | Sent with the plan only (`customPrompt`) | Yes. Send them with builds and fixes too. Copilot reads them; nothing forces it to obey |
| Skills | Sent with the plan only, as text | Partly. Copilot has no tools here, so a skill can change what it writes but can't run anything |
| Project defaults | Sent with plans, builds, fixes and spec drafts (`defaultsPrompt`) | Works |
| Lens files | Ticked lenses go with plans, builds, fixes and spec drafts (`lensPrompt`) | Works |
| Learnings and memories | Sent with plans, builds, fixes and spec drafts | Works |
| Accessibility check | Doesn't run | Yes, but not by Copilot: run axe on the preview and show its result. Copilot never sees the page |
| Other hooks | Saved, don't run | Partly. "Attach screenshots" needs a browser step outside Copilot |

## Requirements

1. Guardrails and skills reach every plan, build and fix.
2. The brief and the rules have separate limits. A rule is sent whole or not at all, and the page says how many didn't fit.
3. The accessibility check runs axe on the built preview and reports what it found. If it can't run, it says so. It never
   shows a pass it didn't measure.
4. An automated pass is not a WCAG 2.2 AA claim. Keyboard and screen reader testing stay with the team.
5. A change to a default rule updates the docs page in the same pull request.

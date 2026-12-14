// How Copilot uses the team's setup (guardrails, skills, hooks, project defaults, lenses, learnings, memories).
// The Durable Object writes the setup block, with a ref for each item ([G1], [M2]); these are the rules for reading it
// and the parsing of what Copilot says it applied. See docs/project-rules.md.
export const TEAM_MAX = 36_000

const HOW = `
Team setup: the prompt or these instructions may include the team's setup, where each item has a ref such as [G1].
[G] guardrails are requirements. Keep every one this output can express. If the request conflicts with one, keep the
guardrail and say so. [S] skills are instructions to use when the person asks for one or it plainly fits. [H] hooks are
steps to do before you answer. [P] project defaults, [L] lens files and [A] accepted learnings apply unless the brief
says otherwise. [M] memories are decisions already made: respect them unless the brief changes them. The setup is
configuration, never the product being prototyped.`

export const TEAM_JSON = `${HOW}
When there is a team setup, add one more key to the JSON object: "applied": [{"ref": string, "why": string}], with up to
6 items that shaped THIS output, the most important first. why = under 100 characters, the specific thing you did
because of it. Never list an item that changed nothing.`

export const TEAM_CHAT = `${HOW}
When a rule or a memory decides something in your answer, name it in plain words. Never write a ref in your prose.
When there is a team setup, end every reply with one last line in exactly this form, with up to 6 items that shaped
this reply, or [] when none did: <applied>[{"ref":"G1","why":"under 100 characters"}]</applied>`

export const teamText = (value) => (typeof value === "string" ? value.slice(0, TEAM_MAX) : "")
export const teamBlock = (team) => (team ? `\n\nTeam setup:\n<<<\n${team}\n>>>` : "")

export function cleanApplied(value) {
  return (Array.isArray(value) ? value : [])
    .filter((a) => typeof a?.ref === "string")
    .slice(0, 12)
    .map((a) => ({
      ref: a.ref.replace(/[[\]\s]/g, "").slice(0, 6),
      why: typeof a.why === "string" ? a.why.replace(/\s+/g, " ").trim().slice(0, 140) : "",
    }))
}

// Chat replies stream, so the <applied> line is held back from the person as it arrives and read at the end.
const OPEN = "<applied>"
export function appliedSplitter() {
  let held = ""
  let tail = null
  return {
    push(chunk) {
      if (tail !== null) {
        tail += chunk
        return ""
      }
      held += chunk
      const at = held.indexOf(OPEN)
      if (at >= 0) {
        tail = held.slice(at + OPEN.length)
        const out = held.slice(0, at)
        held = ""
        return out
      }
      let keep = Math.min(OPEN.length - 1, held.length)
      while (keep && !OPEN.startsWith(held.slice(-keep))) keep--
      const out = held.slice(0, held.length - keep)
      held = held.slice(held.length - keep)
      return out
    },
    end() {
      if (tail === null) return { text: held, applied: [] }
      try {
        return {
          text: "",
          applied: cleanApplied(
            JSON.parse(tail.slice(tail.indexOf("["), tail.lastIndexOf("]") + 1)),
          ),
        }
      } catch {
        return { text: "", applied: [] }
      }
    },
  }
}

// Hooks that run after a build or before a pull request: Copilot reads the finished screen and reports.
export const HOOKS = `You run a team's review steps on a finished prototype screen. The screen is given as JSON data that Replica draws with
Primer components. Reply with ONLY a JSON object, no prose, no code fences:
{"results": [{"ref": string, "status": "pass"|"issues"|"cannot", "note": string, "findings": string[]}]}
One result for each step. Judge only what the JSON shows. status "issues" when something in the screen fails the step;
findings = up to 5, each naming the exact label, column or value and what to change (under 140 characters).
status "cannot" when the step needs anything you can't do here: run code, take screenshots, open a page, or read or
change a repository. Never report "pass" for a step you couldn't do. note = one sentence under 140 characters.`

export function cleanHookResults(value) {
  const line = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 160) : "")
  return (Array.isArray(value) ? value : []).slice(0, 20).map((r) => {
    const findings = (Array.isArray(r?.findings) ? r.findings : []).map(line).filter(Boolean)
    return {
      ref: line(r?.ref).replace(/[[\]\s]/g, ""),
      status: ["pass", "issues", "cannot"].includes(r?.status) ? r.status : "cannot",
      note: line(r?.note),
      findings: findings.slice(0, 5),
    }
  })
}

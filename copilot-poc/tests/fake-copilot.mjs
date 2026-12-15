// Stands in for @github/copilot-sdk so tests/team-setup.mjs can run the real container code without a Copilot ask.
// It records the full instructions and prompt of every request, and "applies" the refs named in FAKE_APPLY.
//   node --import ./tests/fake-copilot.mjs container/server.mjs
import { registerHooks } from "node:module"
const source = `
import { appendFileSync } from "node:fs"
const log = (entry) => appendFileSync(process.env.FAKE_LOG, JSON.stringify(entry) + "\\n")
const applied = (process.env.FAKE_APPLY ?? "").split(",").filter(Boolean).map((ref) => ({ ref, why: "because of " + ref }))
const screen = { app: "Pactora", icon: "heart", nav: [{ label: "Follow-ups", icon: "note", count: 3 }, { label: "Donors", icon: "people" }],
  page: { title: "Follow-ups", description: "Overdue first.", action: "View donor" }, metrics: [{ label: "Overdue", value: "3" }],
  filters: [{ label: "All", count: 7 }, { label: "Overdue", count: 3 }],
  table: { columns: [{ label: "Donor", kind: "person" }, { label: "Status", kind: "status" }], rows: [["Mara Ellison", "Overdue"], ["Evan Calder", "Due today"]], statuses: { Overdue: "danger", "Due today": "attention" } },
  inspector: { title: "Mara Ellison", action: "Log call", items: [{ label: "Last gift", value: "$1,250" }] } }
// Inbox asks: the answers deliberately include steps the server must drop (a ref that was never sent, an unknown step).
const tidy = (prompt) => ({
  summary: "Two can go.",
  lines: [
    ...[...prompt.matchAll(/^\\[(N\\d+)\\]$/gm)].map((m, i) => ({ ref: m[1], do: ["archive", "read", "forward"][i] ?? "keep", to: i === 2 ? "octocat" : null, why: "because of " + m[1] })),
    { ref: "N99", do: "archive", to: null, why: "never sent" },
  ],
  applied,
})
const item = {
  reply: "A newer build replaced this one.",
  note: "Could you look at this build?",
  actions: [{ do: "archive", why: "Superseded" }, { do: "forward", to: "octocat", why: "Needs a review" }, { do: "delete", why: "not a real step" }, { do: "archive", why: "twice" }],
  applied,
}
const answer = (system, prompt) =>
  system.includes("You are tidying the inbox")
    ? tidy(prompt)
    : system.includes("You help one person with their Replica notifications")
      ? item
      : system.startsWith("You run a team's review steps")
        ? { results: [...prompt.matchAll(/^\\[(H\\d+)\\]/gm)].map((m) => ({ ref: m[1], status: "issues", note: "Checked the labels.", findings: ["Status: say who owns it"] })) }
        : system.includes('"willBuild"')
        ? { willBuild: ["A list of follow-ups"], wontTouch: [], productPoints: [], scopeClear: true, suggestions: [], applied }
        : { ...screen, applied }
export class CopilotClient {
  async start() {}
  async stop() {}
  async getAuthStatus() { return { isAuthenticated: true } }
  async listModels() { return [{}] }
  async createSession({ systemMessage }) {
    const on = {}
    const system = systemMessage.content
    log({ session: true })
    return {
      on: (type, fn) => ((on[type] = fn), () => delete on[type]),
      disconnect: async () => {},
      sendAndWait: async ({ prompt }) => (log({ system, prompt }), { data: { content: JSON.stringify(answer(system, prompt)) } }),
      send: async ({ prompt }) => {
        log({ system, prompt })
        const text = "The tab shows the overdue count.\\n\\n<applied>" + JSON.stringify(applied) + "</applied>"
        for (let i = 0; i < text.length; i += 5) on["assistant.message_delta"]?.({ data: { deltaContent: text.slice(i, i + 5) } })
        on["session.idle"]?.()
      },
    }
  }
}`
registerHooks({
  resolve: (name, context, next) =>
    name === "@github/copilot-sdk"
      ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
      : next(name, context),
})

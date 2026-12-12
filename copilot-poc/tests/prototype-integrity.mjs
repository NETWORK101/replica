// Regression test for docs/prototype-integrity.md: a built prototype never reverts to the template wireframe.
// Runs against LOCAL dev only (wrangler dev on :8799 with the dev sign-in), on a throwaway conversation it deletes.
//   node tests/prototype-integrity.mjs
// It uses three Copilot asks (plan, chat, screen).
import { chromium } from "playwright-core"
const B = process.env.REPLICA_LOCAL ?? "http://127.0.0.1:8799/copilot/"
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(B))
  throw new Error("Local dev only: this test writes data.")
const b = await chromium.launch()
const ctx = await b.newContext()
const p = await ctx.newPage()
await p.goto(B + "auth/dev")
await p.goto(B)
const call = (path, body) =>
  p.evaluate(
    async ([u, body]) => {
      const r = await fetch(u, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      return { status: r.status, text: await r.text() }
    },
    [B + path, body],
  )
const id = "itest-" + Math.random().toString(36).slice(2, 12)
let failed = 0
const check = (ok, label) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`)
  if (!ok) failed++
}
try {
  const plan = await call("api/message", {
    sessionId: id,
    repo: "github/prototype",
    message: "A simple issue tracker for a small team: a list of issues with status and owner.",
    lenses: ["Product"],
  })
  check(plan.status === 200, `plan checked (${plan.status})`)
  // The race: a long chat reply loads the conversation BEFORE the screen is saved and saves AFTER it.
  const chat = call("api/message", {
    sessionId: id,
    message: "While you build, write a 400-word note on how teams triage issues. Plain prose.",
    lenses: ["Product"],
  })
  await p.waitForTimeout(800)
  const screen = await call("api/screen", { sessionId: id })
  check(screen.status === 200, `screen built (${screen.status})`)
  const chatDone = await chat
  check(chatDone.status === 200, `chat finished after the screen (${chatDone.status})`)
  const saved = await p.evaluate(async (u) => (await fetch(u)).json(), B + `api/sessions/${id}`)
  check(
    Boolean(saved.screen),
    "rule 1: the screen survives a slower request that loaded the conversation before it",
  )
  check(Boolean(saved.builtAt), "rule 3: the build time is recorded with the screen")
  check(
    saved.messages.some((m) => m.role === "copilot" && /triage/i.test(m.text ?? "")),
    "rule 1: the slower request's own reply is kept too",
  )
  // A browser that never saw the build (no local list) still shows the built screen, not the template.
  const fresh = await (await b.newContext()).newPage()
  await fresh.goto(B + "auth/dev")
  await fresh.goto(B + `#/s/${id}`)
  await fresh.waitForTimeout(2500)
  const state = JSON.parse((await fresh.locator("#preview").getAttribute("data-state")) ?? "{}")
  check(
    state.built === true && Boolean(state.screen),
    "rule 4: a fresh browser shows the built screen",
  )
} finally {
  await call(`api/sessions/${id}/delete`, {})
  await b.close()
}
console.log(failed ? `${failed} failed` : "all passed")
process.exit(failed ? 1 : 0)

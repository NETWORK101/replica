// Regression test for docs/project-rules.md: what a person sets in Customize, Lenses and Memories reaches Copilot on
// every request, and the receipt names only what was really sent. No Copilot asks, no network, no data touched.
//   node tests/team-setup.mjs
import { startSeat } from "./seat-harness.mjs"

const REPO = "github/prototype"
const sessionId = "setup-test-0001"
let failed = 0
const check = (ok, label) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`)
  if (!ok) failed++
}
// G99 was never sent, so it must never appear in a receipt.
const { seat, asks, call, stop } = await startSeat({ apply: "G1,M1,G99" })
try {
  const custom = await seat.getCustom()
  const add = (kind, name, text, extra) =>
    custom.push({ id: `t-${custom.length}`, kind, name, text, on: true, ...extra })
  add("guardrail", "Test rule", "ZEBRA-GUARDRAIL")
  add("guardrail", "Off rule", "ZEBRA-OFF", { on: false })
  add("skill", "/zebra", "ZEBRA-SKILL")
  // Chips: a guardrail for plans only, a skill sent only when named, a skill used every build and fix.
  add("guardrail", "Plan only", "ZEBRA-PLANONLY", { stages: ["plan"] })
  add("skill", "/giraffe", "ZEBRA-ASKED", { use: "asked" })
  add("skill", "/lion", "ZEBRA-ALWAYS", { use: "always", stages: ["build", "fix"] })
  add("hook", "Before", "ZEBRA-BEFORE", { when: "before-brief" })
  add("hook", "Names", "ZEBRA-AFTER", { when: "after-build" })
  check(await seat.saveCustom(custom), "the test setup saves")
  await seat.saveLenses({ Product: "ZEBRA-LENS", Design: "ZEBRA-UNTICKED" })
  const memory = await seat.addMemory(REPO, { text: "ZEBRA-MEMORY", topics: [] })
  await seat.addMemory("other/repo", { text: "ZEBRA-OTHER-REPO", topics: [] })

  const sent = () => {
    const { system, prompt } = asks().findLast((a) => a.prompt)
    return `${system}\n${prompt}`
  }
  const everything = (label) => {
    const text = sent()
    for (const key of ["GUARDRAIL", "SKILL", "BEFORE", "LENS", "MEMORY"])
      check(text.includes(`ZEBRA-${key}`), `${label}: ${key.toLowerCase()} reaches Copilot`)
    for (const key of ["OFF", "UNTICKED", "OTHER-REPO", "AFTER"])
      check(!text.includes(`ZEBRA-${key}`), `${label}: ${key.toLowerCase()} stays out`)
  }
  const names = (receipt) => receipt?.applied?.map((a) => a.ref).join()

  const brief = `BRIEF-START ${"Coordinators follow up with donors each week. ".repeat(80)} BRIEF-END`
  const plan = await (
    await call("/message", { sessionId, repo: REPO, message: brief, lenses: ["Product"] })
  ).json()
  everything("plan")
  check(
    sent().includes("BRIEF-START") && sent().includes("BRIEF-END"),
    "plan: a long brief arrives whole",
  )
  check(names(plan.setup) === "G1,M1", "plan: the receipt drops a ref that was never sent")
  check(sent().includes("ZEBRA-PLANONLY"), "chips: a plan-only guardrail goes with the plan")
  check(!sent().includes("ZEBRA-ALWAYS"), "chips: a build-and-fix skill stays out of the plan")
  check(!sent().includes("ZEBRA-ASKED"), "chips: an only-when-asked skill isn't sent unnamed")

  const built = await (await call("/screen", { sessionId })).json()
  everything("build")
  check(names(built.setup) === "G1,M1", "build: has a receipt")
  check(!sent().includes("ZEBRA-PLANONLY"), "chips: a plan-only guardrail stays out of the build")
  check(
    /used every time[^\n]*\/lion/.test(sent()) && sent().includes("ZEBRA-ALWAYS"),
    "chips: an every-time skill is sent with the build and marked to use now",
  )
  check(!("applied" in built.screen), "build: the receipt isn't saved inside the screen")

  await call("/screen", { sessionId, change: "Show the overdue count on the tab" })
  everything("Pick & polish")
  check(sent().includes("Show the overdue count on the tab"), "Pick & polish: the note is sent")
  check(sent().includes("ZEBRA-ALWAYS"), "chips: a build-and-fix skill goes with a fix")

  const chat = async (message) =>
    (await call("/message", { sessionId, message, lenses: ["Product"] })).text()
  const reply = await chat("Thanks. Try /zebra on this.")
  everything("chat")
  check(
    /asked for this skill by name[^\n]*\/zebra/.test(sent()),
    "chat: a skill asked for by name is marked",
  )
  check(
    !sent().includes("ZEBRA-ALWAYS") && !sent().includes("ZEBRA-ASKED"),
    "chips: chat gets neither the build-only skill nor the unnamed one",
  )
  await chat("Now /giraffe please.")
  check(
    sent().includes("ZEBRA-ASKED") && /asked for this skill by name[^\n]*\/giraffe/.test(sent()),
    "chips: an only-when-asked skill is sent once a message names it",
  )
  const kept = (await seat.getCustom()).find((i) => i.name === "/lion")
  check(
    kept.use === "always" && kept.stages.join() === "build,fix",
    "chips: the choices are saved with the item",
  )
  const shown = [...reply.matchAll(/event: delta\ndata: (.+)/g)]
    .map((m) => JSON.parse(m[1]).text)
    .join("")
  check(
    shown.trim() === "The tab shows the overdue count.",
    "chat: the applied line never shows in the reply",
  )
  const saved = (await seat.getSession(sessionId)).messages.at(-1)
  check(
    names(saved.setup) === "G1,M1" && !saved.text.includes("applied"),
    "chat: the receipt is saved with the reply",
  )

  await (
    await call("/message", { sessionId, message: "What do you remember?", via: "Some agent" })
  ).text()
  check(
    sent().includes("ZEBRA-GUARDRAIL") && !sent().includes("ZEBRA-MEMORY"),
    "chat for a connected agent: rules are sent, private memories aren't",
  )
  await chat("Back to me.")

  const sessions = () => asks().filter((a) => a.session).length
  const before = sessions()
  await chat("And the donors page?")
  check(sessions() === before, "chat: the same setup keeps the same Copilot session")
  await seat.updateMemory(memory.id, { status: "forgotten" })
  await chat("What now?")
  check(
    sessions() === before + 1 && !sent().includes("ZEBRA-MEMORY"),
    "chat: a dismissed memory is gone from the next reply",
  )

  const axe = {
    passes: 30,
    review: 1,
    violations: [{ help: "Buttons must have discernible text", count: 2, where: ".iconbtn" }],
  }
  const hooks = async (a) =>
    (await (await seat.runHooks(sessionId, "after-build", a)).json()).results
  const [a11y, named] = await hooks(axe)
  check(sent().includes("ZEBRA-AFTER"), "hooks: an after-build hook is sent with the built screen")
  check(
    a11y.by === "axe" && a11y.status === "issues",
    "hooks: the accessibility hook reports axe's failures",
  )
  check(
    named.status === "issues" && named.findings.length === 1,
    "hooks: Copilot's findings come back",
  )
  check(
    (await hooks(null))[0].status === "cannot",
    "hooks: no preview means not checked, never a pass",
  )

  // Room for everything: forty rules at full length can't push out the memories.
  await seat.saveCustom(
    Array.from({ length: 40 }, (_, i) => ({
      id: `r${i}`,
      kind: "guardrail",
      name: `Rule ${i}`,
      text: "x".repeat(600),
      on: true,
    })),
  )
  await seat.addMemory(REPO, { text: "ZEBRA-STILL-HERE", topics: [] })
  const full = await (
    await call("/plan", { sessionId, lenses: ["Product", "Engineering", "Design", "Content"] })
  ).json()
  check(sent().includes("ZEBRA-STILL-HERE"), "room: many long rules don't push out memories")
  check(full.setup.left > 0, "room: the receipt says how many items didn't fit")
} finally {
  stop()
}
console.log(failed ? `${failed} failed` : "All passed")
process.exit(failed ? 1 : 0)

// What Copilot is told about a conversation (src/conversation.ts). No network, no Copilot asks.
//   node --experimental-strip-types --test tests/conversation.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { briefFrom, chatHistory, isFix } from "../src/conversation.ts"

const BRIEF = "Build a dashboard to track executive flights. " + "Detail. ".repeat(100)
const person = (text) => ({ role: "user", text })
const copilot = (text) => ({ role: "copilot", text })
const oldFix = (n) =>
  person(
    `Fix this improvement note from Pick & polish:\n1. Change ${n} (Page title, /)\n\nReplica will now revise the prototype's screen. ${"x".repeat(250)}`,
  )

test("after fifty fixes the brief still says what the product is", () => {
  const messages = [person(BRIEF), person("Assistants can edit.")]
  for (let n = 0; n < 50; n++) messages.push(oldFix(n), copilot("Done."))
  for (const fixes of [true, false]) {
    const brief = briefFrom(messages, 4000, { fixes })
    assert.ok(brief.startsWith(BRIEF.trim().slice(0, 500)))
    assert.ok(brief.length <= 4000)
  }
  assert.match(briefFrom(messages, 4000, { fixes: false }), /Assistants can edit/)
  assert.doesNotMatch(briefFrom(messages, 4000, { fixes: false }), /improvement note/)
  assert.match(briefFrom(messages, 4000, { fixes: true }), /Change 49/) // a rebuild keeps the newest changes
})

test("a short conversation is sent whole and in order", () => {
  assert.equal(briefFrom([person("One"), copilot("no"), person("Two")], 4000), "One\n\nTwo")
})

test("one very long first message still fits", () => {
  assert.equal(briefFrom([person("a".repeat(9000)), person("latest")], 4000).length, 4000)
  assert.match(briefFrom([person("a".repeat(9000)), person("latest")], 4000), /latest$/)
})

test("chat history always fits the container's 32,000 character limit", () => {
  const messages = Array.from({ length: 60 }, (_, n) => person(`${n} ${'"\n'.repeat(2000)}`))
  const history = chatHistory(messages)
  assert.ok(JSON.stringify(history).length < 25_000)
  assert.match(history.at(-1).text, /^59 /)
})

test("fix messages are recognised", () => {
  assert.ok(isFix(oldFix(1)))
  assert.ok(isFix(person("Fix these 3 improvement notes from Pick & polish:\n1. a")))
  assert.ok(!isFix(copilot("Fix this improvement note from Pick & polish:")))
  assert.ok(!isFix(person("Fix the title")))
})

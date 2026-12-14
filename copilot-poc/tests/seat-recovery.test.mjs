// Recovery rules for the Copilot seat (src/seat-recovery.ts). No network, no Copilot asks.
//   node --experimental-strip-types --test tests/seat-recovery.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { withRecovery } from "../src/seat-recovery.ts"

const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const ANSWER =
  frame("delta", { text: "Olá 👋" }) + frame("delta", { text: "!" }) + frame("done", {})

// A stream that delivers exactly these chunks, then ends (or breaks, when the last one is an Error).
const stream = (...chunks) =>
  new Response(
    new ReadableStream({
      pull(controller) {
        const next = chunks.shift()
        if (next === undefined) controller.close()
        else if (next instanceof Error) controller.error(next)
        else controller.enqueue(typeof next === "string" ? new TextEncoder().encode(next) : next)
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  )
const refusal = (code) => stream(frame("error", { code }))
const gone = () => new Response("Container suddenly disconnected, try again", { status: 500 })

// `outcomes` holds one function per try; it returns the container's reply or throws.
function seat(...outcomes) {
  const steps = []
  return {
    steps,
    sent: () => steps.filter((step) => step === "send").length,
    ready: async () => void steps.push("ready"),
    send: async () => {
      steps.push("send")
      const outcome = outcomes.shift()
      assert.ok(outcome, "asked more often than expected")
      return outcome()
    },
    replace: async () => void steps.push("replace"),
    now: () => 0,
  }
}

const bytes = new TextEncoder().encode(ANSWER)
for (const [name, chunks] of [
  // One byte at a time also splits the emoji and the blank line that ends an event.
  ["split inside events and characters", () => Array.from(bytes, (byte) => Uint8Array.of(byte))],
  ["delivered as several events in one chunk", () => [bytes]],
])
  test(`an answer ${name} arrives byte for byte`, async () => {
    const s = seat(() => stream(...chunks()))
    const reply = await withRecovery(s)
    assert.deepEqual(new Uint8Array(await reply.arrayBuffer()), bytes)
    assert.match(reply.headers.get("content-type"), /^text\/event-stream/)
    assert.deepEqual(s.steps, ["ready", "send"])
  })

test("the first words arrive while Copilot is still writing, and cancelling stops it", async () => {
  let cancelled = false
  const upstream = new ReadableStream({
    start: (controller) =>
      controller.enqueue(new TextEncoder().encode(frame("delta", { text: "a" }))),
    cancel: () => void (cancelled = true),
  })
  const headers = { "content-type": "text/event-stream" }
  const reply = await withRecovery(seat(() => new Response(upstream, { headers })))
  const reader = reply.body.getReader()
  assert.equal(new TextDecoder().decode((await reader.read()).value), frame("delta", { text: "a" }))
  await reader.cancel()
  assert.equal(cancelled, true)
})

for (const [name, outcome] of [
  ["is gone (the library's plain text)", gone],
  [
    "cannot be reached",
    () => {
      throw new Error("no instance")
    },
  ],
  ["ends the stream before any event", () => stream()],
  ["ends the stream inside its first event", () => stream("event: delta\ndata: {")],
  ["breaks the stream before any event", () => stream(new Error("reset"))],
  [
    "reports a refused sign-in in pieces",
    () => stream("event: err", 'or\ndata: {"code":"copilot-auth"}\n\n'),
  ],
  [
    "has no Copilot access for its token",
    () => Response.json({ error: "no-copilot" }, { status: 403 }),
  ],
  ["reports an unspecified Copilot failure", () => refusal("copilot")],
  ["fails without saying why", () => Response.json({ error: "failed" }, { status: 500 })],
])
  test(`a container that ${name} is replaced before asking again`, async () => {
    const s = seat(outcome, () => stream(ANSWER))
    assert.equal(await (await withRecovery(s)).text(), ANSWER)
    assert.deepEqual(s.steps, ["ready", "send", "replace", "ready", "send"])
  })

test("a container that fails to start is replaced, even when ending the old one fails", async () => {
  const s = seat(() => stream(ANSWER))
  let starts = 0
  s.ready = async () => {
    if (++starts === 1) throw new Error("did not start")
  }
  s.replace = async () => {
    throw new Error("cannot stop")
  }
  assert.equal(await (await withRecovery(s)).text(), ANSWER)
})

test("never asks again once words have been shown", async () => {
  // One chunk, so the failure is already known when the words are handed on.
  const cutShort = frame("delta", { text: "half" }) + frame("error", { code: "copilot" })
  const s = seat(() => stream(cutShort))
  assert.equal(await (await withRecovery(s)).text(), cutShort)
  assert.deepEqual(s.steps, ["ready", "send"])
})

for (const code of ["quota", "rate-limited", "timeout", "unreadable", "too-long", "policy"])
  test(`${code} is reported with its own code, not repeated`, async () => {
    const asJson = seat(() => Response.json({ error: code }, { status: 502 }))
    assert.deepEqual(await (await withRecovery(asJson)).json(), { error: code })
    assert.deepEqual(asJson.steps, ["ready", "send"])
    const asEvent = seat(() => refusal(code))
    assert.equal(await (await withRecovery(asEvent)).text(), frame("error", { code }))
    assert.deepEqual(asEvent.steps, ["ready", "send"])
  })

test("a bad request keeps its own status and code, and is not repeated", async () => {
  const s = seat(() => Response.json({ error: "bad-brief" }, { status: 400 }))
  const reply = await withRecovery(s)
  assert.equal(reply.status, 400)
  assert.deepEqual(await reply.json(), { error: "bad-brief" })
  assert.deepEqual(s.steps, ["ready", "send"])
})

for (const code of ["copilot-auth", "no-copilot"])
  test(`${code} is tried once more, then reported`, async () => {
    const s = seat(...Array(4).fill(() => refusal(code)))
    assert.equal(await (await withRecovery(s)).text(), frame("error", { code }))
    assert.equal(s.sent(), 2)
  })

test("a Copilot failure that persists is reported as an event after three tries", async () => {
  const s = seat(...Array(4).fill(() => refusal("copilot")))
  assert.equal(await (await withRecovery(s)).text(), frame("error", { code: "copilot" }))
  assert.equal(s.sent(), 3)
})

for (const [name, outcome] of [
  ["stays gone", gone],
  ["only sends empty streams", () => stream()],
])
  test(`a container that ${name} ends in a readable error after three tries`, async () => {
    const s = seat(...Array(4).fill(outcome))
    const reply = await withRecovery(s)
    assert.ok(reply.status >= 500)
    assert.deepEqual(await reply.json(), { error: "seat-down" })
    assert.equal(s.sent(), 3)
  })

for (const [seconds, tries] of [
  [30, 2],
  [60, 1],
])
  test(`a failure after ${seconds} seconds means ${tries} ${tries > 1 ? "tries" : "try"}`, async () => {
    let time = 0
    const slow = () => {
      time += seconds * 1000
      return gone()
    }
    const s = seat(slow, slow, slow)
    s.now = () => time
    assert.deepEqual(await (await withRecovery(s)).json(), { error: "seat-down" })
    assert.equal(s.sent(), tries)
  })

test("neither logs nor the final error repeat what a failure said", async (t) => {
  const logged = []
  for (const level of ["log", "info", "warn", "error", "debug"])
    t.mock.method(console, level, (...args) => void logged.push(...args.map(String)))
  const secret = "fake-token for: my private idea"
  const thrown = () => {
    throw new Error(secret)
  }
  const s = seat(thrown, () => new Response(secret, { status: 500 }), thrown)
  const text = await (await withRecovery(s)).text()
  assert.doesNotMatch(logged.join("\n") + text, /fake-token|private idea/)
})

// How the seat's container process (container/server.mjs) stops, and what it answers without reaching Copilot.
// Starts the real server on a free port with a fake token; no request here gets as far as a Copilot ask.
//   node --test tests/seat-shutdown.test.mjs
// Run outside Docker, so this can't show PID 1 ignoring SIGTERM. Exit code 0 with no signal shows it is handled.
import test from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { request } from "node:http"
import { connect, createServer } from "node:net"
import { setTimeout as wait } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const SERVER = fileURLToPath(new URL("../container/server.mjs", import.meta.url))
const PROMPT = 5000 // ms; far below the 120 seconds an answer in progress may take

async function accepts(port) {
  const socket = connect(port, "127.0.0.1")
  try {
    await once(socket, "connect")
    return true
  } catch {
    return false
  } finally {
    socket.destroy()
  }
}
async function until(check, what) {
  const end = Date.now() + 10_000
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`)
    await wait(20)
  }
}
async function startServer(t) {
  const probe = createServer().listen(0, "127.0.0.1")
  await once(probe, "listening")
  const { port } = probe.address()
  probe.close()
  await once(probe, "close")
  const child = spawn(process.execPath, [SERVER], {
    env: { PATH: process.env.PATH, PORT: String(port), COPILOT_GITHUB_TOKEN: "fake-token" },
    stdio: "ignore",
  })
  const exited = once(child, "exit").then(([code, signal]) => ({ code, signal }))
  t.after(async () => {
    child.kill("SIGKILL")
    await exited
  })
  await until(() => accepts(port), "the server listens")
  return { child, port, exited }
}
const promptly = (exited) => Promise.race([exited, wait(PROMPT, "still running", { ref: false })])

// A request the server has accepted and is still waiting on: its body hasn't been sent.
async function openRequest(t, port) {
  const req = request({
    port,
    host: "127.0.0.1",
    method: "POST",
    path: "/brief",
    agent: false,
    headers: { expect: "100-continue" },
  })
  req.on("error", () => {}) // the server may end it
  t.after(() => req.destroy())
  req.flushHeaders()
  await once(req, "continue")
  return req
}

test("SIGTERM ends an idle server cleanly", async (t) => {
  const { child, exited } = await startServer(t)
  child.kill("SIGTERM")
  assert.deepEqual(await promptly(exited), { code: 0, signal: null })
})

test("a connection that asks nothing doesn't keep the server running", async (t) => {
  const { child, port, exited } = await startServer(t)
  const socket = connect(port, "127.0.0.1")
  socket.on("error", () => {})
  t.after(() => socket.destroy())
  await once(socket, "connect")
  child.kill("SIGTERM")
  assert.deepEqual(await promptly(exited), { code: 0, signal: null })
})

test("a request in progress is answered before the server ends", async (t) => {
  const { child, port, exited } = await startServer(t)
  const req = await openRequest(t, port)
  child.kill("SIGTERM")
  await until(async () => !(await accepts(port)), "the server takes no new requests")
  assert.deepEqual([child.exitCode, child.signalCode], [null, null], "ended during a request")
  const answered = once(req, "response")
  req.end(JSON.stringify({ brief: "" })) // refused as too short, so Copilot is never asked
  const [res] = await answered
  assert.equal(res.statusCode, 400)
  assert.deepEqual(JSON.parse((await res.toArray()).join("")), { error: "bad-brief" })
  assert.deepEqual(await promptly(exited), { code: 0, signal: null })
})

test("a second signal ends the server at once, even during a request", async (t) => {
  const { child, port, exited } = await startServer(t)
  await openRequest(t, port)
  child.kill("SIGTERM")
  await until(async () => !(await accepts(port)), "the server takes no new requests")
  assert.deepEqual([child.exitCode, child.signalCode], [null, null], "ended during a request")
  child.kill("SIGTERM")
  assert.deepEqual(await promptly(exited), { code: 0, signal: null })
})

test("a conversation over the size limit gets its own error, not a dropped connection", async (t) => {
  const { port } = await startServer(t)
  const history = Array.from({ length: 450 }, () => ({ role: "user", text: "x".repeat(1000) }))
  const reply = await fetch(`http://127.0.0.1:${port}/chat`, {
    method: "POST",
    body: JSON.stringify({ conversationId: "test-conversation", message: "", history }),
  })
  assert.ok(reply.status >= 400 && reply.status < 500)
  assert.match((await reply.json()).error, /^too-/)
})

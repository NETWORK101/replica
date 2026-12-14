// Connects the real connector to the real app code with a code, and checks every way the connection can end.
// Copilot is the scripted one from tests/fake-copilot.mjs.
//   npm install --prefix container && node tests/connect-local.mjs      (Node 24)
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { startWorker } from "./worker-harness.mjs"

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const app = await startWorker()
const config = mkdtempSync(path.join(tmpdir(), "replica-key-"))
const keyDir = path.join(config, "store")
const asks = path.join(config, "asks.jsonl")
writeFileSync(asks, "")
const DAY = 86_400_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let cookie = ""
async function signIn() {
  const r = await fetch(`${app.url}/auth/dev`, { redirect: "manual" })
  cookie = r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
}
const web = async (where, body, origin = app.origin) => {
  const r = await fetch(`${app.url}/${where}`, {
    method: body ? "POST" : "GET",
    headers: { cookie, ...(body ? { origin, "content-type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
  })
  return { status: r.status, body: await r.json() }
}
const machine = async (where, body, key, headers = {}) => {
  const r = await fetch(`${app.url}/local/${where}`, {
    method: "POST",
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers },
    body: JSON.stringify(body ?? {}),
  })
  return { status: r.status, body: await r.json().catch(() => null) }
}
function connector(...args) {
  const child = spawn(process.execPath, ["connector/replica-local.mjs", ...args], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      HOME: config,
      REPLICA_URL: app.url,
      REPLICA_CONFIG_DIR: keyDir,
      FAKE_LOG: asks,
      NODE_OPTIONS: `--import=${pathToFileURL(path.join(root, "tests/fake-copilot.mjs")).href}`,
    },
  })
  let out = ""
  child.stdout.on("data", (d) => (out += d))
  child.stderr.on("data", (d) => (out += d))
  return {
    child,
    out: () => out,
    clear: () => (out = ""),
    exit: new Promise((r) => child.on("exit", r)),
    see: async (pattern, ms = 20_000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
        const hit = pattern.exec(out)
        if (hit) return hit
      }
      throw new Error(`The connector never said ${pattern}. It said:\n${out}`)
    },
  }
}
const CODE = /Your code: {2}([A-F0-9]{5}-[A-F0-9]{5})/
const saved = () => JSON.parse(readFileSync(path.join(keyDir, readdirSync(keyDir)[0]), "utf8"))
const log = async () => (await web("api/security")).body.events.map((e) => e.what)
const step = (name) => console.log(`✔ ${name}`)
const childOf = (pid) => {
  const line = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" })
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number))
    .find(([, parent]) => parent === pid)
  assert.ok(line, "the connector has its runtime")
  return line[0]
}
let running
try {
  running = connector()
  let [, code] = await running.see(CODE)
  assert.equal((await web("api/local/request", { code })).status, 401)
  step("a code can't be looked up or approved while signed out")

  await signIn()
  assert.equal((await web("api/local/approve", { code }, "https://elsewhere.example")).status, 403)
  assert.equal((await web("api/local/request", { code: "0000000000" })).status, 404)
  const found = await web("api/local/request", { code })
  assert.equal(found.status, 200)
  assert.ok(found.body.name)
  assert.ok(!JSON.stringify(found.body).includes("deviceHash"))
  step("the page shows whose code it is, and other sites can't approve it")

  app.github.user = null
  assert.equal((await web("api/local/approve", { code })).status, 401)
  app.github.user = { login: "demo", id: 1 }
  step("nothing is approved when GitHub doesn't confirm the account")

  await web("api/agent-mode", { mode: "local" })
  assert.equal((await web("api/local/approve", { code })).status, 200)
  assert.equal((await web("api/local/approve", { code })).status, 404)
  await running.see(/Connected to Replica as @demo/)
  await running.see(/Copilot is running on this machine/)
  step("approving works once, and the connector starts")

  const keys = saved()
  if (process.platform !== "win32") {
    assert.equal(statSync(keyDir).mode & 0o777, 0o700)
    assert.equal(statSync(path.join(keyDir, readdirSync(keyDir)[0])).mode & 0o777, 0o600)
  }
  assert.ok(!JSON.stringify([...app.store()]).includes(keys.access.slice(-64)))
  assert.ok(!JSON.stringify([...app.store()]).includes(keys.refresh.slice(-64)))
  assert.ok(!running.out().includes(keys.access.slice(-64)))
  step("the key is in an owner-only file, and the server and terminal never hold it in the clear")

  await sleep(300)
  const reply = await app.seat().copilotFetch(new Request("https://seat/check"))
  assert.equal(reply.status, 200)
  assert.equal((await web("api/local-status")).body.online, true)
  step("Copilot work reaches the computer and comes back")

  assert.equal((await machine("poll", {}, keys.access, { origin: app.origin })).status, 403)
  assert.equal((await machine("poll", {}, keys.refresh)).status, 404)
  assert.equal((await machine("renew", {}, keys.access)).status, 404)
  assert.equal((await machine("poll", {}, `rlc_demo_${"0".repeat(64)}`)).status, 401)
  step("a browser, the wrong kind of key or a guessed key gets nothing")

  const edit = (change) => {
    const grant = app.store().get("local-grant")
    app.store().set("local-grant", { ...grant, ...change })
  }
  edit({ accessUntil: Date.now() - 1 })
  for (let i = 0; i < 700 && saved().access === keys.access; i++) await sleep(50)
  const second = saved()
  assert.notEqual(second.access, keys.access)
  assert.notEqual(second.refresh, keys.refresh)
  assert.equal((await machine("poll", {}, keys.access)).body.error, "bad-key")
  step("an expired key is renewed without a person, and the old one stops working")

  await web("auth/logout", {})
  await running.see(/You're signed out of Replica/, 40_000)
  assert.equal((await machine("renew", {}, second.refresh)).body.error, "signed-out")
  await signIn()
  await web("api/agent-mode", { mode: "local" })
  await running.see(/Signed in again\. Ready\./, 60_000)
  step("signing out pauses the computer, and signing in carries on")

  // Someone copied the first key file. Their copy is already replaced, so using it ends the connection.
  const third = (await machine("renew", {}, second.refresh)).body
  assert.ok(third.refresh)
  running.clear()
  const runtime = process.platform === "win32" ? null : childOf(running.child.pid)
  assert.equal((await machine("renew", {}, keys.refresh)).body.error, "bad-key")
  assert.equal((await web("api/local-status")).body.connection, null)
  assert.equal((await machine("poll", {}, third.access)).status, 401)
  assert.ok((await log()).includes("key-reused"))
  ;[, code] = await running.see(CODE, 60_000)
  step("a copied key used again disconnects everyone and shows in the activity")

  await web("api/local/refuse", { code })
  await running.see(/refused in Replica/)
  assert.equal(await running.exit, 1)
  if (runtime) {
    await sleep(500)
    assert.throws(() => process.kill(runtime, 0), { code: "ESRCH" })
  }
  step("refusing a code stops the connector, and leaves nothing running")

  running = connector()
  ;[, code] = await running.see(CODE)
  await web("api/local/approve", { code })
  await running.see(/Copilot is running/)
  running.clear()
  assert.equal((await web("api/local/disconnect", {})).body.disconnected, true)
  await running.see(CODE)
  step("Disconnect in Settings works right away")

  running.child.kill()
  await running.exit
  running = connector()
  ;[, code] = await running.see(CODE)
  await web("api/local/approve", { code })
  await running.see(/Copilot is running/)
  running.child.kill()
  await running.exit
  running = connector()
  await running.see(/Copilot is running/)
  assert.doesNotMatch(running.out(), CODE)
  step("starting again needs no new code")
  running.child.kill()
  await running.exit
  running = connector("--disconnect")
  assert.equal(await running.exit, 0)
  assert.match(running.out(), /no longer works/)
  assert.equal(readdirSync(keyDir).length, 0)
  assert.equal((await web("api/local-status")).body.connection, null)
  step("--disconnect ends it from the computer")

  const pair = async () => (await machine("pair", { name: "Test" })).body
  const claim = (p) => machine("pair/claim", { deviceCode: p.deviceCode })
  const first = await pair()
  assert.equal((await claim(first)).status, 202)
  await web("api/local/approve", { code: first.code })
  app.github.user = null
  assert.equal((await claim(first)).status, 202)
  app.github.user = { login: "demo", id: 1 }
  const got = await claim(first)
  assert.equal(got.body.status, "approved")
  assert.deepEqual((await claim(first)).body, got.body)
  assert.equal((await machine("renew", {}, got.body.refresh)).status, 200)
  step("a lost reply or a GitHub hiccup doesn't use up the approval")

  await web("api/local/disconnect", {})
  assert.equal((await claim(first)).status, 410)
  const next = await pair()
  await web("api/local/approve", { code: next.code })
  const replaced = (await claim(next)).body
  assert.equal((await claim(first)).status, 410)
  assert.equal((await machine("renew", {}, replaced.refresh)).status, 200)
  await web("api/local/disconnect", {})
  step("an approval never brings back a connection that ended")

  const token = (await web("api/agent-tokens", { name: "Agent" })).body
  assert.match(token.token, /^rpk_demo_/)
  const listed = (await web("api/agent-tokens")).body.tokens[0]
  assert.equal(Math.round((listed.expires - listed.created) / DAY), 30)
  assert.ok((await log()).includes("token-created"))
  app
    .store()
    .set("agent-tokens", [
      { id: "old", name: "old", hash: "x", created: Date.now(), owner: 1, purpose: "local" },
    ])
  assert.equal((await web("api/agent-tokens")).body.tokens.length, 0)
  step("agent tokens last 30 days, and old connector tokens are gone")

  app.github.user = { login: "mona_corp", id: 2 }
  await signIn()
  const managed = await pair()
  assert.equal((await web("api/local/approve", { code: managed.code })).status, 200)
  const theirs = (await claim(managed)).body
  assert.equal(theirs.login, "mona_corp")
  const renewed = await machine("renew", {}, theirs.refresh)
  assert.equal(renewed.status, 200)
  assert.equal((await machine("disconnect", {}, renewed.body.refresh)).body.disconnected, true)
  step("a company-managed account, with _ in its name, can connect")

  let busy = 0
  for (let i = 0; i < 12; i++) if ((await machine("pair", { name: "x" })).status === 429) busy++
  assert.ok(busy > 0)
  step("one network can't ask for endless codes")
  console.log("\nAll passed")
} finally {
  running?.child.kill()
  app.stop()
  rmSync(config, { recursive: true, force: true })
}
process.exit(0)

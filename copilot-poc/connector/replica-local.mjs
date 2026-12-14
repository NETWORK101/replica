#!/usr/bin/env node
// replica-local: the Local agent connector for Replica × Agents and Humans.
//
// It runs GitHub Copilot on this machine, signed in as your own Copilot login, and does the Copilot work for your
// Replica conversations when your agent is set to Local. It only makes outgoing requests: it asks Replica for work
// (a long poll) and posts the results back. It accepts only Replica's Copilot steps (plan check, chat answer,
// screen, PRD draft, learnings, memory suggestions, availability check), never runs commands, and talks only to
// Replica and to 127.0.0.1.
//
//   npm install --prefix container        # once, from the copilot-poc folder
//   node connector/replica-local.mjs      # shows a code; approve it in Replica
//   node connector/replica-local.mjs --disconnect
//
// The first run connects this computer with a code. The key it gets renews itself and is kept in
// ~/.config/replica/copilot, in a file only your account can read (the same store the Replica canvas uses).
import { spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { hostname, homedir } from "node:os"
import { fileURLToPath } from "node:url"
import path from "node:path"
import net from "node:net"
import { createPrivateStore } from "../../.github/extensions/replica-prototype/private-store/index.mjs"

const BASE = (process.env.REPLICA_URL ?? "https://replica.agentsandhumans.ai/copilot").replace(
  /\/+$/,
  "",
)
const DAY = 86_400_000
const STEPS = new Set([
  "/brief",
  "/chat",
  "/screen",
  "/prd",
  "/check",
  "/learn",
  "/remember",
  "/hooks",
])
const say = (line) => console.log(`[replica-local] ${line}`)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

if (!/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(`${BASE}/`)) {
  say("REPLICA_URL must be https (or a local http address for testing).")
  process.exit(1)
}

// ---- The key, one file per Replica address ----
const store = createPrivateStore(
  process.env.REPLICA_CONFIG_DIR || path.join(homedir(), ".config", "replica", "copilot"),
)
const FILE = `connection-${createHash("sha256").update(BASE).digest("hex").slice(0, 16)}.json`
const keep = (keys) =>
  store.write(FILE, {
    login: keys.login,
    access: keys.access,
    refresh: keys.refresh,
    accessUntil: keys.accessUntil,
  })
let keys = null
try {
  keys = await store.read(FILE)
} catch (error) {
  say(
    `Can't use the saved key: ${error?.message ?? "the file can't be read"} Make sure only your account can open ~/.config/replica/copilot, or delete that folder and connect again.`,
  )
  process.exit(1)
}

// A request to Replica: never follows a redirect, so a key only ever goes to this address. It gives up after a while;
// Replica holds a poll open for 25 seconds.
const PATIENCE = { poll: 45_000, result: 60_000 }
const ask = (where, body, key) =>
  fetch(`${BASE}/local/${where}`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(PATIENCE[where] ?? 15_000),
    headers: {
      "content-type": "application/json",
      "user-agent": "replica-local/0.2",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  }).catch(() => null)
const reason = async (r) => (await r.json().catch(() => ({}))).error

if (process.argv.includes("--disconnect")) {
  if (!keys) {
    say("This computer isn't connected.")
    process.exit(0)
  }
  const r = await ask("disconnect", {}, keys.refresh)
  await store.remove(FILE)
  say(
    r?.ok
      ? "Disconnected. The saved key is deleted and no longer works."
      : "The saved key is deleted, but Replica couldn't be reached. Also choose Disconnect in Settings → Copilot connection.",
  )
  process.exit(0)
}
if (process.env.REPLICA_TOKEN?.startsWith("rlc_"))
  say("REPLICA_TOKEN isn't used any more. You connect with a code instead, so you can delete it.")

// ---- Connect with a code ----
async function connect() {
  for (;;) {
    const started = await ask("pair", { name: hostname().replace(/\.local$/, "") })
    if (started?.status === 429) {
      say("Too many codes were asked for. Trying again in a minute.")
      await wait(60_000)
      continue
    }
    const pairing = started?.ok ? await started.json().catch(() => null) : null
    if (!pairing) {
      say("Can't reach Replica. Trying again in 10 seconds.")
      await wait(10_000)
      continue
    }
    console.log(
      [
        "",
        `  Your code:  ${pairing.code.slice(0, 5)}-${pairing.code.slice(5)}`,
        "",
        `  1. Open ${pairing.url}`,
        "  2. Check that the code matches, then choose Approve.",
        "",
        "  The code works for 10 minutes. Don't share it.",
        "",
      ].join("\n"),
    )
    // Counted on this computer's own timer, because its clock may be wrong.
    const until = performance.now() + pairing.expiresInSeconds * 1000 + 5_000
    while (performance.now() < until) {
      await wait(pairing.intervalSeconds * 1000)
      const r = await ask("pair/claim", { deviceCode: pairing.deviceCode })
      if (!r || r.status === 202 || r.status >= 500) continue
      const claim = await r.json().catch(() => ({}))
      if (claim.status === "approved") {
        keys = claim
        await store.lock(FILE, () => keep(claim))
        say(`Connected to Replica as @${claim.login}. If that isn't you, stop now with Ctrl+C.`)
        return
      }
      if (claim.status === "refused") {
        say("The connection was refused in Replica. Nothing was connected.")
        process.exit(1)
      }
      break
    }
    say("That code ended. Here's a new one.")
  }
}

// ---- Renew ----
// Only one connector on this computer renews at a time; the others pick up the key it saved.
// Anything that goes wrong on the way (a dropped connection, a busy file) is tried again later.
let retryAt = 0
async function renew() {
  retryAt = Date.now() + 60_000
  return renewOnce().catch(() => "later")
}
async function renewOnce() {
  return store.lock(FILE, async () => {
    const saved = await store.read(FILE)
    if (saved && saved.access !== keys.access) {
      keys = saved
      return "ok"
    }
    const r = await ask("renew", {}, keys.refresh)
    if (r?.ok) {
      const next = await r.json()
      await keep(next)
      keys = next
      retryAt = Date.now() + 3_600_000
      return "ok"
    }
    return r?.status === 401 && (await reason(r)) === "bad-key" ? "ended" : "later"
  })
}

if (!keys) await connect()

// ---- The Copilot runtime on this machine ----
// A free port on 127.0.0.1 for it.
const port = await new Promise((resolve, reject) => {
  const srv = net
    .createServer()
    .once("error", reject)
    .listen(0, "127.0.0.1", () => {
      const p = srv.address().port
      srv.close(() => resolve(p))
    })
})
const KEY = randomBytes(32).toString("hex") // only this connector can use the runtime it starts
const keyed = { "x-replica-local-key": KEY }
const runtimePath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "container",
  "server.mjs",
)
const runtime = spawn(process.execPath, [runtimePath], {
  env: {
    ...process.env,
    REPLICA_LOCAL: "1",
    REPLICA_LOCAL_KEY: KEY,
    PORT: String(port),
    REPLICA_TOKEN: "",
  },
  stdio: ["ignore", "ignore", "inherit"],
})
process.on("exit", () => runtime.kill()) // never leave it running, however the connector stops
runtime.on("exit", (code) => {
  say(`The Copilot runtime stopped (${code ?? "signal"}). Exiting.`)
  process.exit(1)
})
const stop = () => {
  runtime.kill()
  process.exit(0)
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)

const local = `http://127.0.0.1:${port}`
for (let i = 0; ; i++) {
  const r = await fetch(`${local}/health`, { headers: keyed }).catch(() => null)
  if (r?.ok) break
  if (r && r.status !== 404) {
    const body = await r.json().catch(() => ({}))
    say(
      body.error === "no-copilot"
        ? "This machine's GitHub login doesn't have Copilot. Run `copilot` once and sign in with an account that has a Copilot seat."
        : `Copilot didn't start (${body.error ?? r.status}). Run \`copilot\` once and sign in, then try again.`,
    )
    stop()
  }
  if (i > 60) {
    say("The Copilot runtime didn't start. Did you run `npm install --prefix container`?")
    stop()
  }
  await wait(1000)
}
say(`Copilot is running on this machine, for @${keys.login} on ${BASE}.`)
say(
  "In Replica, choose Local agent under Copilot connection. Copilot work for your conversations now happens here. Ctrl+C to stop.",
)

async function run(job) {
  const started = Date.now()
  let result
  if (!STEPS.has(job.path) || !["GET", "POST"].includes(job.method))
    result = {
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "unsupported-step" }),
    }
  else {
    const r = await fetch(`${local}${job.path}`, {
      method: job.method,
      headers: job.method === "POST" ? { ...keyed, "content-type": "application/json" } : keyed,
      body: job.method === "POST" ? job.body : undefined,
    }).catch(() => null)
    result = r
      ? {
          status: r.status,
          contentType: (r.headers.get("content-type") ?? "").startsWith("text/event-stream")
            ? "text/event-stream"
            : "application/json",
          body: await r.text(),
        }
      : { status: 502, contentType: "application/json", body: JSON.stringify({ error: "failed" }) }
  }
  // The key may have been renewed while Copilot worked, so use the newest one, and try once more if it just changed.
  for (let i = 0; i < 2; i++) {
    const used = keys.access
    const r = await ask("result", { id: job.id, ...result }, used)
    if (r?.ok || used === keys.access) break
  }
  say(`${job.path.slice(1)} → ${result.status} in ${((Date.now() - started) / 1000).toFixed(1)}s`)
}

let backoff = 1000
let waiting = false
for (;;) {
  if (keys.accessUntil - Date.now() < DAY && Date.now() > retryAt) await renew()
  const r = await ask("poll", {}, keys.access)
  if (!r) {
    await wait(backoff)
    backoff = Math.min(backoff * 2, 30_000)
    continue
  }
  backoff = 1000
  if (r.status === 401) {
    const why = await reason(r)
    if (why === "signed-out") {
      if (!waiting)
        say("You're signed out of Replica. Sign in there and this carries on by itself.")
      waiting = true
      await wait(5000)
      continue
    }
    // An expired or replaced key is renewed. Anything else means the connection ended: show a new code.
    const renewed = why === "expired-key" || why === "bad-key" ? await renew() : "later"
    if (renewed === "ended") {
      await store.lock(FILE, () => store.remove(FILE))
      say(
        "This computer was disconnected from Replica: in Settings, by connecting another computer, after 30 days without use, or because its key was used twice.",
      )
      await connect()
    } else if (renewed === "later") await wait(30_000)
    continue
  }
  if (waiting) say("Signed in again. Ready.")
  waiting = false
  if (r.status === 204) continue
  if (!r.ok) {
    await wait(5000)
    continue
  }
  const job = await r.json().catch(() => null)
  if (job?.id) run(job) // in parallel, so one long step doesn't block the next
}

// Runs the real CopilotSeat class in Node with in-memory storage, talking to the real container server over HTTP with
// a fake Copilot behind it. Used by tests/team-setup.mjs.
import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
export async function startSeat({ apply = "" } = {}) {
  const port = await freePort()
  const dir = mkdtempSync(path.join(tmpdir(), "replica-seat-"))
  const log = path.join(dir, "asks.jsonl")
  writeFileSync(log, "")
  const stub = path.join(dir, "stub.mjs")
  writeFileSync(
    stub,
    "export class Container { constructor(ctx, env) { this.ctx = ctx; this.env = env } }\nexport const getContainer = () => ({})\nexport default {}\n",
  )
  const wrangler = createRequire(path.join(root, "package.json")).resolve("wrangler/package.json")
  const esbuild = createRequire(wrangler)("esbuild")
  const outfile = path.join(dir, "seat.mjs")
  await esbuild.build({
    entryPoints: [path.join(root, "src/index.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    logLevel: "error",
    alias: { "@cloudflare/containers": stub, "@cloudflare/puppeteer": stub },
  })
  const { CopilotSeat } = await import(pathToFileURL(outfile))
  const server = spawn(
    process.execPath,
    [
      "--import",
      pathToFileURL(path.join(root, "tests/fake-copilot.mjs")).href,
      "container/server.mjs",
    ],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        COPILOT_GITHUB_TOKEN: "fake",
        FAKE_LOG: log,
        FAKE_APPLY: apply,
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  )
  for (let i = 0; i < 50; i++) {
    if (
      await fetch(`http://127.0.0.1:${port}/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    await new Promise((r) => setTimeout(r, 100))
  }
  const data = new Map()
  const copy = (v) => (v === undefined ? undefined : structuredClone(v))
  const storage = {
    get: async (k) => copy(data.get(k)),
    put: async (k, v) =>
      void (typeof k === "object" ? Object.entries(k) : [[k, v]]).forEach(([a, b]) =>
        data.set(a, copy(b)),
      ),
    delete: async (k) => void [k].flat().forEach((x) => data.delete(x)),
    list: async ({ prefix = "" } = {}) => new Map([...data].filter(([k]) => k.startsWith(prefix))),
    transaction: async (f) => f(storage),
  }
  const seat = new CopilotSeat({ storage }, {})
  Object.assign(seat, {
    token: async () => "fake",
    readySeat: async () => {},
    retireSeat: async () => {},
    takeAsk: async () => true,
    containerFetch: async (req) => {
      const url = new URL(req.url)
      return fetch(`http://127.0.0.1:${port}${url.pathname}`, {
        method: req.method,
        body: await req.text(),
      })
    },
  })
  return {
    seat,
    asks: () =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l)),
    call: (p, body) =>
      seat.fetch(new Request(`https://seat${p}`, { method: "POST", body: JSON.stringify(body) })),
    stop: () => (server.kill(), rmSync(dir, { recursive: true, force: true })),
  }
}

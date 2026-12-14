// Serves the whole app (the Worker, the seats and the pages) in Node with in-memory storage and a pretend GitHub, for
// tests that need real requests. Used by tests/connect-local.mjs.
import { randomBytes } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import http from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
}
export async function startWorker({ port = 0 } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "replica-worker-"))
  const stub = path.join(dir, "stub.mjs")
  writeFileSync(
    stub,
    "export class Container { constructor(ctx, env) { this.ctx = ctx; this.env = env } }\nexport const getContainer = (_n, name) => globalThis.__replicaSeat(name)\nexport default {}\n",
  )
  const wrangler = createRequire(path.join(root, "package.json")).resolve("wrangler/package.json")
  const outfile = path.join(dir, "worker.mjs")
  await createRequire(wrangler)("esbuild").build({
    entryPoints: [path.join(root, "src/index.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    logLevel: "error",
    alias: { "@cloudflare/containers": stub, "@cloudflare/puppeteer": stub },
  })
  // GitHub as the app sees it. Set github.user to null to make GitHub refuse the stored sign-in.
  const github = { user: { login: "demo", id: 1 } }
  const real = globalThis.fetch
  globalThis.fetch = (input, init) => {
    const url = String(input?.url ?? input)
    if (!url.startsWith("https://api.github.com/")) return real(input, init)
    return Promise.resolve(
      url.endsWith("/user") && github.user
        ? Response.json(github.user)
        : Response.json({}, { status: 401 }),
    )
  }
  const worker = await import(pathToFileURL(outfile))
  const stores = new Map()
  const seats = new Map()
  const copy = (v) => (v === undefined ? undefined : structuredClone(v))
  globalThis.__replicaSeat = (name) => {
    if (seats.has(name)) return seats.get(name)
    const data = new Map()
    const storage = {
      get: async (k) =>
        Array.isArray(k)
          ? new Map(k.filter((x) => data.has(x)).map((x) => [x, copy(data.get(x))]))
          : copy(data.get(k)),
      put: async (k, v) =>
        void (typeof k === "object" ? Object.entries(k) : [[k, v]]).forEach(([a, b]) =>
          data.set(a, copy(b)),
        ),
      delete: async (k) => void [k].flat().forEach((x) => data.delete(x)),
      list: async ({ prefix = "" } = {}) =>
        new Map([...data].filter(([k]) => k.startsWith(prefix))),
      transaction: async (f) => f(storage),
    }
    const seat = new worker.CopilotSeat({ storage }, env)
    Object.assign(seat, { readySeat: async () => {}, retireSeat: async () => {} })
    stores.set(name, data)
    seats.set(name, seat)
    return seat
  }
  const env = {
    DEV_LOGIN: "true",
    DEV_GITHUB_TOKEN: "fake",
    ALLOWED_LOGINS: "*",
    FEEDBACK_READERS: "",
    GITHUB_CLIENT_ID: "",
    GITHUB_CLIENT_SECRET: "",
    SESSION_SECRET: randomBytes(32).toString("base64"),
    TOKEN_KEY: randomBytes(32).toString("base64"),
    COPILOT_SEAT: {},
    ASSETS: {
      fetch: async (request) => {
        let name = decodeURIComponent(new URL(request.url ?? request).pathname)
        if (name.endsWith("/")) name += "index.html"
        const file = path.join(root, "public", name)
        if (!file.startsWith(path.join(root, "public")) || !existsSync(file))
          return new Response("not found", { status: 404 })
        if (statSync(file).isDirectory()) return new Response("not found", { status: 404 })
        return new Response(readFileSync(file), {
          headers: { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" },
        })
      },
    },
  }
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const reply = await worker.default
      .fetch(
        new Request(`http://localhost:${server.address().port}${req.url}`, {
          method: req.method,
          headers: req.headers,
          body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
        }),
        env,
      )
      .catch((error) => (console.error(error), new Response("error", { status: 500 })))
    const headers = Object.fromEntries(reply.headers)
    const cookies = reply.headers.getSetCookie()
    if (cookies.length) headers["set-cookie"] = cookies
    res.writeHead(reply.status, headers)
    res.end(Buffer.from(await reply.arrayBuffer()))
  })
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve))
  return {
    url: `http://localhost:${server.address().port}/copilot`,
    origin: `http://localhost:${server.address().port}`,
    github,
    seat: () => globalThis.__replicaSeat("seat:demo"),
    store: () => stores.get("seat:demo"),
    stop: () => {
      server.closeAllConnections()
      server.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

import { Container, getContainer } from "@cloudflare/containers"
import {
  USAGE_DAYS_KEPT,
  dayOf,
  reportHtml,
  shortHash,
  summarize,
  tallyKeys,
  tallyWrites,
  type Tally,
} from "./usage"
import { briefFrom, chatHistory } from "./conversation"
import { idledOut } from "./idle"
import {
  allowedUrl,
  briefAfterEdit,
  briefWithContext,
  detailText,
  fitsImageLimit,
  IMAGE_LIMIT,
  isTimeout,
  neutraliseFences,
  repoHomepage,
  runSourceImport,
  settledStatus,
  sourceFields,
  withDeadline,
} from "./source-link"
import { fetchSourceImage, folderSuggestions, readRepoSource } from "./source-repo"
import {
  AIC_KEY_RE,
  CUSTOM_PROJECT,
  CUSTOM_TOKEN_RE,
  customAppUrl,
  customClient,
  AIC_MESSAGES,
  aicClient,
  aicOrigin,
  planApply,
  reviewWorkspace,
  type AicChoice,
  type AicClient,
  type AicFail,
  type AicItem,
  type AicTemplate,
} from "./aicreatives"
import { withRecovery } from "./seat-recovery"
import {
  CHANNEL_TYPES,
  TIDY_MAX,
  channelPayload,
  channelUrl,
  channelView,
  cleanKinds,
  cleanProposals,
  cleanTidy,
  linkBack,
  noteFacts,
  superseded,
  type ChannelMeta,
  type ChannelType,
  type Outgoing,
} from "./inbox"

interface Env {
  COPILOT_SEAT: DurableObjectNamespace<CopilotSeat>
  BROWSER?: Fetcher
  ASSETS: Fetcher
  PREVIEWS: KVNamespace // short view-only preview links, keyed by content hash
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  SESSION_SECRET: string
  TOKEN_KEY: string // base64, 32 bytes
  ALLOWED_LOGINS: string // comma-separated GitHub logins
  FEEDBACK_READERS: string // comma-separated GitHub logins who can read GET /api/feedback
  DEV_LOGIN?: string // "true" only in .dev.vars; honoured on localhost only
  DEV_GITHUB_TOKEN?: string
  ADMIN_TOKEN?: string // owner-only maintenance routes; unset = off
  GITHUB_APP_ID?: string // Create PR: all three set = on; any unset = off
  GITHUB_APP_SLUG?: string
  GITHUB_APP_PRIVATE_KEY?: string // PKCS#8 PEM, a secret
  AICREATIVES_API?: string // origin of the AI Creatives studio API; unset = the connection is off
  AICREATIVES_WEB?: string // origin of the studio web app, for links only
  AICREATIVES?: Fetcher // service binding to the studio's API; used instead of the network when it is set
}

const SESSION_HOURS = 8 // matches GitHub's 8-hour expiring user tokens; signing in again refreshes the seat's token
// The app is served at the root (workers.dev, localhost) and under /copilot on replica.agentsandhumans.ai,
// where a Cloudflare route sends only /copilot* here and the Hub keeps the rest of the hostname.
const BASE = "/copilot"
const ASKS_PER_HOUR = 20
const encoder = new TextEncoder()

// ---------- small crypto helpers ----------
const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
const fromB64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function hmac(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  return b64url(await crypto.subtle.sign("HMAC", key, encoder.encode(value)))
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
async function aesKey(env: Env) {
  return crypto.subtle.importKey("raw", fromB64(env.TOKEN_KEY), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ])
}

// ---------- sessions ----------
// The session carries the numeric GitHub id too; each request checks it against the seat's owner, so a cookie from
// before a login changed hands can't reach the new owner's seat.
async function makeSession(env: Env, login: string, id: number, generation: string) {
  const body = b64url(
    encoder.encode(
      JSON.stringify({
        l: login,
        i: id,
        g: generation,
        e: Date.now() + SESSION_HOURS * 3600_000,
      }),
    ),
  )
  return `${body}.${await hmac(env.SESSION_SECRET, body)}`
}
async function readSession(
  env: Env,
  request: Request,
  { allowExpired = false } = {},
): Promise<string | null> {
  const raw = cookie(request, "cps")
  if (!raw) return null
  const [body, sig] = raw.split(".")
  if (!body || !sig || !safeEqual(sig, await hmac(env.SESSION_SECRET, body))) return null
  try {
    const { l, i, e, g } = JSON.parse(new TextDecoder().decode(fromB64url(body)))
    if (
      typeof l !== "string" ||
      typeof i !== "number" ||
      typeof e !== "number" ||
      typeof g !== "string" ||
      (!allowExpired && e < Date.now())
    )
      return null
    if (!allowed(env, l)) return null // removing someone from the list signs them out
    return (await seat(env, l).validSession(i, g)) ? l : null
  } catch {
    return null
  }
}
function allowed(env: Env, login: string) {
  if (env.ALLOWED_LOGINS.trim() === "*") return true // open to anyone; Copilot access is still checked on their own seat
  return env.ALLOWED_LOGINS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(login.toLowerCase())
}
function cookie(request: Request, name: string) {
  for (const part of (request.headers.get("cookie") ?? "").split(/;\s*/)) {
    const i = part.indexOf("=")
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1)
  }
  return null
}
function setCookie(name: string, value: string, maxAge: number, secure: boolean, path = "/") {
  return `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`
}

// ---------- responses ----------
const json = (status: number, value: unknown, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    },
  })
const redirect = (location: string, cookies: string[] = []) => {
  const headers = new Headers({ location, "cache-control": "no-store" })
  cookies.forEach((c) => headers.append("set-cookie", c))
  return new Response(null, { status: 302, headers })
}
const SECURITY_HEADERS = {
  "content-security-policy":
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-src 'self' https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
}

// ---------- GitHub ----------
// The login names the seat; the numeric id never changes, so a seat can tell when a login has changed hands.
async function githubUser(token: string): Promise<{ login: string; id: number } | null> {
  const r = await fetch("https://api.github.com/user", {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "copilot-poc",
    },
  })
  if (!r.ok) return null
  const user = (await r.json()) as { login?: string; id?: number }
  return user.login && typeof user.id === "number" ? { login: user.login, id: user.id } : null
}
// One shared inbox for feedback. It's a Durable Object of the seat class that never starts a container.
// Usage totals for the people who run this deployment: counts only (src/usage.ts).
function metricsInbox(env: Env) {
  return getContainer(env.COPILOT_SEAT, "inbox:metrics")
}
function feedbackInbox(env: Env) {
  return getContainer(env.COPILOT_SEAT, "inbox:feedback")
}
const FEEDBACK_PER_HOUR = 5
const FEEDBACK_KEPT_PER_LOGIN = 20
const FEEDBACK_KEPT_TOTAL = 1000
interface FeedbackNote {
  login: string
  kind: string
  text: string
  page: string | null
  at: number
}
import { handleMcp, TEMPLATES } from "./mcp"
import puppeteer, { TimeoutError } from "@cloudflare/puppeteer"
import { appCanPush, appReposFor, openPullRequest, type AppConfig, type PrFile } from "./github-app"
import "../public/prd-template.js"
const PRD = (
  globalThis as unknown as {
    REPLICA_PRD: { key: string; title: string; hint: string }[]
  }
).REPLICA_PRD

function seat(env: Env, login: string) {
  return getContainer(env.COPILOT_SEAT, `seat:${login.toLowerCase()}`)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const secure = url.protocol === "https:"
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1"
    // The bare domain opens the latest prototype app. Only "/" is routed here; the Replica Hub API keeps every other path.
    if (url.pathname === "/" && !local) return redirect(`${BASE}/${url.search}`)
    if (url.pathname === BASE) return redirect(`${BASE}/${url.search}`)
    const base = url.pathname.startsWith(`${BASE}/`) ? BASE : ""
    const path = url.pathname.slice(base.length) || "/"
    const home = `${base}/`
    const cookiePath = base || "/"

    if (path === "/auth/login") {
      const state = b64url(crypto.getRandomValues(new Uint8Array(24)))
      const target = new URL("https://github.com/login/oauth/authorize")
      target.searchParams.set("client_id", env.GITHUB_CLIENT_ID)
      target.searchParams.set("redirect_uri", `${url.origin}${base}/auth/callback`)
      target.searchParams.set("state", state)
      target.searchParams.set("allow_signup", "false")
      return redirect(target.toString(), [setCookie("cps_state", state, 600, secure, cookiePath)])
    }

    if (path === "/auth/callback") {
      const state = url.searchParams.get("state")
      const expected = cookie(request, "cps_state")
      const code = url.searchParams.get("code")
      if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
        console.log("signin: oauth app not configured")
        return redirect(`${home}?signin=failed`)
      }
      if (url.searchParams.get("error")) {
        console.log("signin: github returned", url.searchParams.get("error"))
        return redirect(`${home}?signin=failed`)
      }
      if (!code || !state || !expected || !safeEqual(state, expected)) {
        console.log("signin: state mismatch or missing code")
        return redirect(`${home}?signin=failed`)
      }
      const exchange = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "copilot-poc",
        },
        body: new URLSearchParams({
          client_id: env.GITHUB_CLIENT_ID,
          client_secret: env.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: `${url.origin}${base}/auth/callback`,
        }),
      })
      const { access_token: token, error } = (await exchange.json().catch(() => ({}))) as {
        access_token?: string
        error?: string
      }
      const user = token ? await githubUser(token) : null
      const login = user?.login ?? null
      if (!token || !user || !login) {
        console.log("signin: token exchange failed", error ?? (token ? "user lookup" : "no token"))
        return redirect(`${home}?signin=failed`, [
          setCookie("cps_state", "", 0, secure, cookiePath),
        ])
      }
      if (!allowed(env, login)) {
        console.log("signin: not on the invite list")
        return redirect(`${home}?signin=not-invited`, [
          setCookie("cps_state", "", 0, secure, cookiePath),
        ])
      }
      const generation = await seat(env, login).setToken(token, user.id)
      if (generation === "held")
        return redirect(`${home}?signin=held`, [setCookie("cps_state", "", 0, secure, cookiePath)])
      return redirect(home, [
        setCookie("cps_state", "", 0, secure, cookiePath),
        setCookie(
          "cps",
          await makeSession(env, login, user.id, generation),
          SESSION_HOURS * 3600,
          secure,
          cookiePath,
        ),
      ])
    }

    // Local-only shortcut so the app can be tried before the OAuth app exists.
    if (path === "/auth/dev" && env.DEV_LOGIN === "true" && local && env.DEV_GITHUB_TOKEN) {
      const user = await githubUser(env.DEV_GITHUB_TOKEN)
      const login = user?.login ?? null
      if (!user || !login || !allowed(env, login)) return redirect(`${home}?signin=not-invited`)
      const generation = await seat(env, login).setToken(env.DEV_GITHUB_TOKEN, user.id)
      if (generation === "held") return redirect(`${home}?signin=held`)
      return redirect(home, [
        setCookie(
          "cps",
          await makeSession(env, login, user.id, generation),
          SESSION_HOURS * 3600,
          secure,
          cookiePath,
        ),
      ])
    }

    // Owner-only maintenance. Off unless the ADMIN_TOKEN secret is set; POST with a bearer token, never a cookie.
    if (path.startsWith("/admin/") && request.method === "POST") {
      const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "")
      if (!env.ADMIN_TOKEN || !bearer || !safeEqual(bearer, env.ADMIN_TOKEN))
        return json(404, { error: "not-found" })
      const body = (await request.json().catch(() => ({}))) as {
        login?: string
        githubId?: number
        backup?: string
      }
      if (!body.login || !/^[A-Za-z0-9-]{1,39}$/.test(body.login))
        return json(400, { error: "login" })
      const target = seat(env, body.login)
      if (path === "/admin/audit") return json(200, await target.adminAudit())
      if (path === "/admin/backup") {
        // A restricted copy: a separate object that no user route can address (user seats are "seat:<login>").
        const name = `backup:${body.login.toLowerCase()}:${new Date().toISOString().replace(/[:.]/g, "-")}`
        const entries = await target.adminExport()
        const copied = await getContainer(env.COPILOT_SEAT, name).adminImport(entries)
        const check = await getContainer(env.COPILOT_SEAT, name).adminAudit()
        return json(200, {
          backup: name,
          copied,
          conversations: check.conversations,
        })
      }
      if (path === "/admin/adopt" && typeof body.githubId === "number") {
        const r = await target.adminAdopt(body.githubId)
        return json(r.adopted ? 200 : 409, {
          ...r,
          audit: await target.adminAudit(),
        })
      }
      return json(400, { error: "action" })
    }

    if (path === "/auth/logout" && request.method === "POST") {
      if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
      const login = await readSession(env, request, { allowExpired: true })
      if (login) await seat(env, login).forget()
      return json(200, { ok: true }, { "set-cookie": setCookie("cps", "", 0, secure, cookiePath) })
    }

    // MCP: any agent (Claude Code, Codex, Kiro…) works with Copilot here using a personal token from Settings.
    if (path === "/mcp") {
      const origin = request.headers.get("origin")
      if (origin && origin !== url.origin) return json(403, { error: "bad-origin" })
      const m = /^Bearer (rpk_([A-Za-z0-9-]{1,39})_[0-9a-f]{64})$/.exec(
        request.headers.get("authorization") ?? "",
      )
      const unauthorized = () =>
        json(
          401,
          { error: "Create a token in Replica: Settings, Agent access (MCP)." },
          { "www-authenticate": 'Bearer realm="replica-copilot"' },
        )
      if (!m) return unauthorized()
      const owner = m[2]
      if (!allowed(env, owner)) return unauthorized()
      const via = await seat(env, owner).checkAgentToken(await sha256Hex(m[1]))
      if (!via) return unauthorized()
      return handleMcp(
        request,
        seat(env, owner) as unknown as Parameters<typeof handleMcp>[1],
        via,
        url.origin,
        env.BROWSER ? (u, w) => renderPng(env, u, w) : undefined,
      )
    }

    // Local agent connector: the person's own machine asks for Copilot work and posts results, with the same tokens as MCP.
    if (path === "/local/poll" || path === "/local/result") {
      if (request.method !== "POST") return json(405, { error: "method" })
      if (request.headers.get("origin")) return json(403, { error: "bad-origin" })
      const m = /^Bearer (rlc_([A-Za-z0-9-]{1,39})_[0-9a-f]{64})$/.exec(
        request.headers.get("authorization") ?? "",
      )
      if (!m || !allowed(env, m[2])) return json(401, { error: "bad-token" })
      const owner = seat(env, m[2])
      const hash = await sha256Hex(m[1])
      const via = await owner.checkAgentToken(hash, "local")
      if (!via) return json(401, { error: "bad-token" })
      if (path === "/local/poll") {
        const job = await owner.localPoll(via, hash)
        return job ? json(200, job) : new Response(null, { status: 204 })
      }
      const text = await request.text()
      if (text.length > 1_100_000) return json(413, { error: "too-large" })
      let body: {
        id?: unknown
        status?: unknown
        contentType?: unknown
        body?: unknown
      } = {}
      try {
        body = JSON.parse(text)
      } catch {
        return json(400, { error: "bad-json" })
      }
      return json(200, {
        accepted: typeof body.id === "string" && (await owner.localResult(body.id, body, via)),
      })
    }

    if (path.startsWith("/api/")) {
      const login = await readSession(env, request)
      // A cookie that no longer checks out (signed in elsewhere, or a sign-out) says so, rather than looking
      // like a first visit.
      if (!login)
        return json(401, { error: cookie(request, "cps") ? "session-ended" : "signed-out" })
      // The browser reports that the person is still there (see src/idle.ts).
      if (path === "/api/active" && request.method === "POST") {
        await seat(env, login).active()
        return json(200, { ok: true })
      }
      if (path === "/api/me")
        return json(200, {
          login,
          devLogin: env.DEV_LOGIN === "true" && local,
        })
      if (request.method === "GET" && path === "/api/sessions")
        return json(200, { sessions: await seat(env, login).listSessions() })
      const meta = /^\/api\/sessions\/([\w-]{8,64})\/(meta|delete)$/.exec(path)
      if (meta) {
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const input = ((await request.json().catch(() => null)) ?? {}) as {
          project?: unknown
          archived?: unknown
        }
        const done =
          meta[2] === "delete"
            ? await seat(env, login).deleteSession(meta[1])
            : await seat(env, login).updateSessionMeta(meta[1], input)
        if (done === "stale") return json(409, { error: "stale-build" })
        return done ? json(200, { ok: true }) : json(404, { error: "not-found" })
      }
      // Figma imports: the frame image (owner only, same-origin <img>), the template list, and removing a template.
      const figImg = /^\/api\/figma\/([\w-]{8,64})\/image$/.exec(path)
      if (request.method === "GET" && figImg) {
        const img = await seat(env, login).getFigmaImage(figImg[1])
        if (!img) return json(404, { error: "not-found" })
        const bytes = Uint8Array.from(atob(img.data), (c) => c.charCodeAt(0))
        return new Response(bytes, {
          headers: {
            "content-type": img.mime,
            "cache-control": "private, max-age=86400",
            "x-content-type-options": "nosniff",
          },
        })
      }
      if (request.method === "GET" && path === "/api/figma/templates")
        return json(200, {
          templates: await seat(env, login).listFigmaTemplates(),
        })
      // Default templates ship with the app, so archiving one is saved per account and can be undone.
      if (path === "/api/templates/archived") {
        if (request.method === "GET")
          return json(200, { archived: await seat(env, login).archivedTemplates() })
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = (await request.json().catch(() => null)) as {
          slug?: unknown
          archived?: unknown
          restoreAll?: unknown
        } | null
        if (body?.restoreAll === true)
          return json(200, { archived: await seat(env, login).restoreTemplates() })
        const slug = TEMPLATES.find((t) => t.slug === body?.slug)?.slug
        if (!slug) return json(404, { error: "not-found" })
        if (typeof body?.archived !== "boolean") return json(400, { error: "bad-request" })
        return json(200, { archived: await seat(env, login).archiveTemplate(slug, body.archived) })
      }
      // Figma connection (personal access token, sealed in the seat) and link imports.
      if (path === "/api/figma/connection" && request.method === "GET")
        return json(200, await seat(env, login).figmaConnection())
      const figPost =
        /^\/api\/figma\/(disconnect|import-image|import-source)$|^\/api\/figma\/templates\/([\w-]{8,64})\/(edit|refresh|change|undo|start)$/.exec(
          path,
        )
      if (figPost) {
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        const s = seat(env, login)
        const out = (r: { error: string; status?: number } | object) =>
          "error" in r
            ? json((r as { status?: number }).status ?? 400, { error: r.error })
            : json(200, r)
        const [, act, id, op] = figPost
        if (act === "disconnect") return (await s.disconnectFigma(), json(200, { ok: true }))
        if (act === "import-image") return out(await s.importImage(body))
        if (act === "import-source") return out(await importSource(env, s, body))
        if (op === "edit") {
          const t = await s.updateFigmaTemplate(id, body)
          return t ? out(t) : json(404, { error: "not-found" })
        }
        if (op === "refresh") return out(await s.refreshFigmaTemplate(id))
        if (op === "change") return await s.changeFigmaTemplate(id, body.change)
        if (op === "start") return out(await s.startFromTemplate(id, body.repo))
        const t = await s.undoFigmaTemplate(id)
        return t ? json(200, { template: t }) : json(400, { error: "nothing-to-undo" })
      }
      const figDel = /^\/api\/figma\/templates\/([\w-]{8,64})\/delete$/.exec(path)
      if (figDel) {
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        return (await seat(env, login).deleteFigmaTemplate(figDel[1]))
          ? json(200, { ok: true })
          : json(404, { error: "not-found" })
      }
      const one = /^\/api\/sessions\/([\w-]{8,64})$/.exec(path)
      if (request.method === "GET" && one) {
        const session = await seat(env, login).getSession(one[1])
        return session ? json(200, session) : json(404, { error: "not-found" })
      }
      if (request.method === "GET" && path === "/api/feedback") {
        const readers = (env.FEEDBACK_READERS ?? "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
        if (!readers.includes(login.toLowerCase())) return json(404, { error: "not-found" })
        return json(200, { feedback: await feedbackInbox(env).listFeedback() })
      }
      if (request.method === "GET" && path === "/api/usage") {
        const readers = (env.FEEDBACK_READERS ?? "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
        if (!readers.includes(login.toLowerCase())) return json(404, { error: "not-found" })
        return json(200, await metricsInbox(env).usage())
      }
      // The same totals as a page to open each day, with the newest feedback notes under them.
      if (request.method === "GET" && path === "/api/usage/report") {
        const readers = (env.FEEDBACK_READERS ?? "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
        if (!readers.includes(login.toLowerCase())) return json(404, { error: "not-found" })
        const [usage, feedback] = await Promise.all([
          metricsInbox(env).usage(),
          feedbackInbox(env).listFeedback(),
        ])
        return new Response(reportHtml(usage, feedback), {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
            "x-content-type-options": "nosniff",
          },
        })
      }
      if (request.method === "GET" && path === "/api/copilot-check")
        return json(200, await seat(env, login).checkCopilot())
      // The repository picker: names only, through the person's own sign-in (no repository scope, so public repositories).
      if (request.method === "GET" && path === "/api/repo-info")
        return json(200, await seat(env, login).repoInfo(url.searchParams.get("repo") ?? ""))
      // Notifications: an inbox per person, grouped by project; read, archive, forward to someone who uses Replica.
      if (path === "/api/notes" && request.method === "GET")
        return json(200, await seat(env, login).listNotes())
      if (
        (path === "/api/notes/update" || path === "/api/notes/forward") &&
        request.method === "POST"
      ) {
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = (await request.json().catch(() => ({}))) as {
          ids?: unknown
          read?: unknown
          archived?: unknown
          delete?: unknown
          id?: unknown
          to?: unknown
          message?: unknown
        }
        if (path === "/api/notes/update") {
          const ids = Array.isArray(body.ids)
            ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 200)
            : []
          return json(
            200,
            await seat(env, login).updateNotes(
              ids,
              typeof body.read === "boolean" ? body.read : undefined,
              typeof body.archived === "boolean" ? body.archived : undefined,
              (body as { delete?: unknown }).delete === true,
            ),
          )
        }
        const target = await forwardTarget(env, login, body.to)
        if ("error" in target) return json(target.status, { error: target.error })
        const to = target.login
        const message = typeof body.message === "string" ? body.message.trim().slice(0, 500) : ""
        const prepared = (await seat(env, login).prepareForward(
          typeof body.id === "string" ? body.id : "",
          `${url.origin}${base}`,
        )) as unknown as
          | {
              title: string
              text: string
              href: string | null
              preview?: unknown
              doc?: ForwardDoc
            }
          | { error: string }
        if ("error" in prepared) return json(prepared.error === "rate" ? 429 : 404, prepared)
        const out = prepared
        // Delivered as a pending item the recipient opens or saves themselves; their own limits and blocks apply.
        const delivered = await seat(env, to).receiveForward(login, {
          title: out.title,
          text: message || out.text,
          href: out.href,
          preview: out.preview ?? null,
          doc: out.doc ?? null,
        })
        if (delivered !== "ok")
          return json(delivered === "blocked" ? 404 : 429, {
            error: delivered === "blocked" ? "not-a-member" : "recipient-full",
          })
        if (out.preview) await seat(env, login).track("prototype_forwarded", null)
        return json(200, { forwarded: true, to })
      }
      // Copilot in the inbox: it proposes, the person applies (docs/project-rules.md, "Inbox and channels").
      if (/^\/api\/notes\/(ask|tidy|tidy\/apply|tidy\/undo)$/.test(path)) {
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        if (path === "/api/notes/ask")
          return seat(env, login).askOnNote(
            typeof body.id === "string" ? body.id.slice(0, 40) : "",
            typeof body.ask === "string" ? body.ask.slice(0, 2000) : "",
          )
        if (path === "/api/notes/tidy")
          return seat(env, login).tidyInbox(
            Array.isArray(body.ids)
              ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 200)
              : [],
          )
        if (path === "/api/notes/tidy/apply")
          return json(200, await seat(env, login).applyTidy(body.lines))
        const undone = await seat(env, login).undoTidy(
          typeof body.token === "string" ? body.token.slice(0, 40) : "",
        )
        return json("error" in undone ? 409 : 200, undone)
      }
      // Notification channels: a Slack or Teams webhook the person pastes. The address is never sent back.
      if (path === "/api/channels" && request.method === "GET")
        return json(200, await seat(env, login).listChannels())
      if (/^\/api\/channels(\/remove|\/test)?$/.test(path)) {
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        const type = body.type === "slack" || body.type === "teams" ? body.type : null
        if (!type) return json(400, { error: "bad-type" })
        const home = `${url.origin}${base}/`
        if (path === "/api/channels/remove")
          return json(200, await seat(env, login).removeChannel(type))
        const out =
          path === "/api/channels/test"
            ? await seat(env, login).testChannel(type, home)
            : await seat(env, login).saveChannel(type, body.url, body.kinds, home)
        return json(
          "error" in out ? (out.error === "rate" ? 429 : path.endsWith("/test") ? 502 : 400) : 200,
          out,
        )
      }
      const fwd = /^\/api\/forwards\/([\w-]{8,40})(?:\/(save|block))?$/.exec(path)
      if (fwd) {
        if (request.method === "GET" && !fwd[2]) {
          const item = await seat(env, login).getForward(fwd[1])
          return item ? json(200, item) : json(404, { error: "not-found" })
        }
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        if (fwd[2] === "save") {
          const r = await seat(env, login).saveForwardDoc(fwd[1])
          return "error" in r ? json(r.error === "full" ? 409 : 404, r) : json(200, r)
        }
        if (fwd[2] === "block") return json(200, await seat(env, login).blockForwardSender(fwd[1]))
        return json(400, { error: "action" })
      }

      // Documents: PRDs and uploaded documents, saved with the person's projects. Copilot can draft sections.
      if (path === "/api/docs" && request.method === "GET")
        return json(200, { docs: await seat(env, login).listDocs() })
      const docPath = /^\/api\/docs\/([\w-]{8,64})(?:\/(delete|draft|review))?$/.exec(path)
      if (docPath || (path === "/api/docs" && request.method === "POST")) {
        if (request.method === "GET" && docPath && !docPath[2]) {
          const d = await seat(env, login).getDoc(docPath[1])
          return d ? json(200, d) : json(404, { error: "not-found" })
        }
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        if (!docPath) {
          const d = await seat(env, login).saveDoc(body)
          return d ? json(200, d) : json(400, { error: "bad-doc" })
        }
        if (docPath[2] === "delete")
          return json(200, {
            deleted: await seat(env, login).deleteDoc(docPath[1]),
          })
        if (docPath[2] === "review") {
          const to = await forwardTarget(env, login, body.to)
          if ("error" in to) return json(to.status, { error: to.error })
          const out = (await seat(env, login).specForReview(docPath[1], to.login)) as unknown as
            { doc: ForwardDoc; title: string } | { error: string }
          if ("error" in out) return json(out.error === "rate" ? 429 : 404, out)
          const message = typeof body.message === "string" ? body.message.trim().slice(0, 500) : ""
          const delivered = await seat(env, to.login).receiveForward(login, {
            title: `Review: ${out.title}`,
            text: message || `@${login} asked you to review this spec.`,
            href: null,
            preview: null,
            doc: out.doc,
          })
          if (delivered !== "ok")
            return json(delivered === "blocked" ? 404 : 429, {
              error: delivered === "blocked" ? "not-a-member" : "recipient-full",
            })
          await seat(env, login).markReviewSent(docPath[1], to.login)
          return json(200, { forwarded: true, to: to.login })
        }
        if (docPath[2] === "draft")
          return seat(env, login).draftDoc(
            docPath[1],
            typeof body.only === "string" ? body.only : null,
            Array.isArray(body.lenses)
              ? body.lenses.filter((l): l is string => typeof l === "string")
              : ["Product"],
          )
        const d = await seat(env, login).saveDoc({ ...body, id: docPath[1] })
        return d ? json(200, d) : json(400, { error: "bad-doc" })
      }

      // Create PR: an explicit click opens a pull request through the GitHub App, only on a repository the person can
      // push to themselves (checked with their own sign-in), and only once the app is installed there.
      if (request.method === "POST" && path === "/api/create-pr") {
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        if (!env.GITHUB_APP_ID || !env.GITHUB_APP_SLUG || !env.GITHUB_APP_PRIVATE_KEY)
          return json(501, { error: "not-enabled" })
        const input = (await request.json().catch(() => ({}))) as {
          sessionId?: string
          repo?: string
        }
        const repo = String(input.repo ?? ""),
          sessionId = String(input.sessionId ?? "")
        if (!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(repo)) return json(404, { error: "no-repo" })
        // A pull request only for a build the person said is ready (Ready for PR); a new build or revision resets it.
        // Checked before any GitHub call.
        {
          const s = /^[\w-]{8,64}$/.test(sessionId)
            ? await seat(env, login).getSession(sessionId)
            : null
          const built = (s as { builtAt?: number } | null)?.builtAt
          if (
            s &&
            !(s as { pr?: unknown }).pr &&
            (!built || (s as { prReady?: number }).prReady !== built)
          )
            return json(409, { error: "not-ready" })
        }
        const access = await seat(env, login).repoInfo(repo)
        if (access.error === "signed-out") return json(401, { error: "signed-out" })
        if (access.error && access.error !== "not-found") return json(502, { error: "github" })
        if (!access.exists || !access.push) {
          // Sign-in has no repository access, so private repositories are checked through the app instead,
          // and only while the person is signed in right now. Without push, the answer doesn't reveal whether
          // a private repository exists.
          const id = (await seat(env, login).signedInNow())
            ? await seat(env, login).ownerId()
            : null
          const viaApp =
            id === null
              ? null
              : await appCanPush(appConfig(env)!, repo, login, id).catch(() => null)
          if (!viaApp?.push)
            return access.exists ? json(403, { error: "no-push" }) : json(404, { error: "no-repo" })
        }
        const session = /^[\w-]{8,64}$/.test(sessionId)
          ? await seat(env, login).getSession(sessionId)
          : null
        const screen = (session as { screen?: unknown } | null)?.screen
        if (!session || !screen) return json(400, { error: "not-built" })
        // Checked again on the very copy the pull request is made from, so a build that landed after the first
        // check can't ship without its own Ready.
        {
          const s = session as { pr?: unknown; builtAt?: number; prReady?: number }
          if (!s.pr && (!s.builtAt || s.prReady !== s.builtAt))
            return json(409, { error: "not-ready" })
        }
        const done = (session as { pr?: { repo: string; url: string; number: number } }).pr
        if (done && done.repo === repo) return json(200, { ...done, reused: true })
        const docId = (session as { docId?: string }).docId
        const doc = docId ? await seat(env, login).getDoc(docId) : null
        const pr = await prContent(session, screen, login, env, `${url.origin}${base}`, doc)
        const result = await openPullRequest(
          appConfig(env)!,
          repo,
          pr.branch,
          pr.title,
          pr.body,
          pr.files,
          pr.message,
        )
        if (!result.ok) {
          console.log("create-pr:", result.error, result.detail ?? "")
          return json(result.error === "not-installed" ? 409 : 502, result)
        }
        await seat(env, login).setSessionPr(sessionId, {
          repo,
          url: result.url,
          number: result.number,
        })
        if (!result.reused) await seat(env, login).track("pull_request_opened", sessionId, repo)
        if (!result.reused)
          await seat(env, login).addNote({
            kind: "pr",
            title: `Pull request #${result.number} opened`,
            text: `In ${repo}. Review and merge it on GitHub.`,
            href: result.url,
            project: {
              id: sessionId,
              title: String((session as { title?: string }).title ?? ""),
            },
          })
        return json(200, {
          repo,
          url: result.url,
          number: result.number,
          reused: result.reused,
        })
      }
      if (request.method === "GET" && path === "/api/repo-context")
        return json(
          200,
          await seat(env, login).repoContext(
            url.searchParams.get("repo") ?? "",
            ["files", "folders"].includes(url.searchParams.get("kind") ?? "")
              ? (url.searchParams.get("kind") as string)
              : "issues",
            url.searchParams.get("q") ?? "",
          ),
        )
      if (path === "/api/analytics" && request.method === "GET")
        return json(200, await seat(env, login).analytics())
      if (path === "/api/memories" && request.method === "GET") {
        const repo = url.searchParams.get("repo") ?? ""
        return REPO_RE.test(repo)
          ? json(200, await seat(env, login).listMemories(repo))
          : json(400, { error: "bad-repo" })
      }
      const mem = /^\/api\/memories(?:\/(suggest|[\w-]{8,40}))?(\/delete)?$/.exec(path)
      if (mem && request.method === "POST") {
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const input = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
        if (!mem[1]) {
          const m = await seat(env, login).addMemory(
            typeof input.repo === "string" ? input.repo : "",
            input,
          )
          return m ? json(200, m) : json(400, { error: "bad-memory" })
        }
        if (mem[1] === "suggest")
          return seat(env, login).suggestMemories(
            typeof input.repo === "string" ? input.repo : "",
            typeof input.kind === "string" ? input.kind : "",
            typeof input.id === "string" ? input.id : "",
          )
        if (mem[2])
          return json(200, {
            deleted: await seat(env, login).deleteMemory(mem[1]),
          })
        const hit = await seat(env, login).updateMemory(mem[1], input)
        return hit ? json(200, hit) : json(404, { error: "not-found" })
      }
      if (mem) return json(405, { error: "method" })
      if (path === "/api/learnings" && request.method === "GET")
        return json(200, await seat(env, login).listLearnings())
      const learn = /^\/api\/learnings\/(run|[\w-]{8,40})(\/delete)?$/.exec(path)
      if (learn) {
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        if (learn[1] === "run") return seat(env, login).runLearnings()
        if (learn[2])
          return json(200, {
            deleted: await seat(env, login).deleteLearning(learn[1]),
          })
        const input = ((await request.json().catch(() => null)) ?? {}) as {
          status?: unknown
          title?: unknown
          guidance?: unknown
        }
        const hit = await seat(env, login).decideLearning(learn[1], input)
        return hit ? json(200, hit) : json(404, { error: "not-found" })
      }
      if (path === "/api/local-status" && request.method === "GET")
        return json(200, await seat(env, login).localStatus())
      if (path === "/api/agent-mode") {
        if (request.method === "GET")
          return json(200, { mode: await seat(env, login).getAgentMode() })
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = (await request.json().catch(() => ({}))) as {
          mode?: unknown
        }
        return json(200, await seat(env, login).setAgentMode(body.mode))
      }
      if (request.method === "GET" && path === "/api/repos") {
        const q = url.searchParams.get("q") ?? ""
        const listed = await seat(env, login).listRepos(q)
        // Private repositories come from the Create PR app: the ones it's installed on where this person can push.
        const cfg = appConfig(env)
        if (!cfg || listed.error || !(await seat(env, login).signedInNow()))
          return json(200, listed)
        const id = await seat(env, login).ownerId()
        if (id === null) return json(200, listed)
        const viaApp = await cachedAppRepos(cfg, login, id).catch(() => [])
        const needle = q.trim().toLowerCase()
        const extra = viaApp
          .filter((r) => !needle || r.name.toLowerCase().includes(needle))
          .filter((r) => !listed.repos.some((x) => x.name.toLowerCase() === r.name.toLowerCase()))
        return json(200, { ...listed, repos: [...extra, ...listed.repos] })
      }
      // AI Creatives: the studio's design system, patterns and product model, as proposals a person reviews.
      if (path === "/api/aicreatives" && request.method === "GET")
        return json(200, await seat(env, login).aicStatus())
      if (path === "/api/aicreatives/projects" && request.method === "GET")
        return json(200, await seat(env, login).aicProjects())
      if (path === "/api/aicreatives/templates" && request.method === "GET")
        return json(200, { templates: await seat(env, login).aicTemplates() })
      const aicPost =
        /^\/api\/aicreatives\/(connect|connect-custom|disconnect|review|apply|check|report|remove-templates)$/.exec(
          path,
        )
      if (aicPost) {
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const raw = await request.text()
        if (raw.length > 16_000) return json(413, { error: "too-large" })
        let body: Record<string, unknown> = {}
        try {
          body = (JSON.parse(raw || "{}") ?? {}) as Record<string, unknown>
        } catch {
          return json(400, { error: "bad-request" })
        }
        const s = seat(env, login)
        const answer = (out: object) =>
          json(
            "error" in out ? 400 : 200,
            "error" in out
              ? { ...out, message: AIC_MESSAGES[(out as { error: string }).error] }
              : out,
          )
        if (aicPost[1] === "connect") return answer(await s.aicConnect(body.key))
        if (aicPost[1] === "connect-custom")
          return answer(await s.aicConnectCustom(body.url, body.token, local))
        if (aicPost[1] === "disconnect") return answer(await s.aicDisconnect())
        if (aicPost[1] === "review") return answer(await s.aicReview(body.project, body.repo))
        if (aicPost[1] === "apply")
          return answer(await s.aicApply(body.project, body.hash, body.repo, body.choice))
        if (aicPost[1] === "check") return answer(await s.aicCheck())
        if (aicPost[1] === "remove-templates") return answer(await s.aicRemoveTemplates())
        // Report a build: the link is made here, from the stored session, never taken from the request.
        const sid = typeof body.session === "string" ? body.session : ""
        const session = /^[\w-]{8,64}$/.test(sid) ? await s.getSession(sid) : null
        const screen = (session as { screen?: unknown } | null)?.screen
        if (!session || !screen) return answer({ error: "aic-not-built" })
        const built = session as unknown as Session
        const branch = `copilot/${(await sha256Hex(JSON.stringify([login.toLowerCase(), built.id]))).slice(0, 32)}`
        const planned = [...built.messages].reverse().find((m) => m.plan)?.plan
        const link = await previewUrl(env, `${url.origin}${base}`, {
          built: true,
          title: built.title,
          items: planned?.willBuild ?? [],
          branch,
          screen,
        })
        return answer(await s.aicReport(link, body.repo, `${url.origin}${base}/preview/p/`))
      }
      // Lens files: how Copilot reads a brief through each lens. Only the ticked lenses' files go into a brief.
      if (path === "/api/lenses") {
        if (request.method === "GET") return json(200, await seat(env, login).getLenses())
        if (request.method !== "PUT") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = await request.text()
        if (body.length > 16_000) return json(413, { error: "too-large" })
        let parsed: unknown = null
        try {
          parsed = JSON.parse(body || "null")
        } catch {
          return json(400, { error: "bad-lenses" })
        }
        const saved = await seat(env, login).saveLenses(parsed)
        return saved ? json(200, saved) : json(400, { error: "bad-lenses" })
      }
      if (path === "/api/agent-tokens" || path === "/api/agent-tokens/revoke") {
        if (request.method === "GET" && path === "/api/agent-tokens")
          return json(200, {
            tokens: await seat(env, login).listAgentTokens(),
            url: `${url.origin}${base}/mcp`,
          })
        if (request.method !== "POST") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const input = (await request.json().catch(() => null)) as {
          name?: unknown
          id?: unknown
          purpose?: unknown
        } | null
        if (path === "/api/agent-tokens/revoke")
          return json(200, {
            revoked:
              typeof input?.id === "string" && (await seat(env, login).revokeAgentToken(input.id)),
          })
        const name =
          typeof input?.name === "string"
            ? input.name
                .replace(/[^\w .()-]/g, "")
                .trim()
                .slice(0, 40)
            : ""
        if (!name) return json(400, { error: "bad-name" })
        const secret = [...crypto.getRandomValues(new Uint8Array(32))]
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("")
        const purpose: TokenPurpose = input?.purpose === "local" ? "local" : "mcp"
        const token = `${purpose === "local" ? "rlc" : "rpk"}_${login}_${secret}`
        const record = await seat(env, login).createAgentToken(
          name,
          await sha256Hex(token),
          purpose,
        )
        return record ? json(200, { token, record }) : json(409, { error: "too-many" })
      }
      if (path === "/api/customize") {
        if (request.method === "GET") return json(200, await seat(env, login).getCustom())
        if (request.method !== "PUT") return json(405, { error: "method" })
        if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
        const body = await request.text()
        if (body.length > 32_000) return json(413, { error: "too-large" })
        const saved = await seat(env, login).saveCustom(JSON.parse(body || "null"))
        return saved ? json(200, saved) : json(400, { error: "bad-customization" })
      }
      if (request.method !== "POST") return json(405, { error: "method" })
      if (request.headers.get("origin") !== url.origin) return json(403, { error: "bad-origin" })
      if (path === "/api/feedback") {
        const input = (await request.json().catch(() => null)) as {
          kind?: unknown
          text?: unknown
          page?: unknown
        } | null
        const kind =
          typeof input?.kind === "string" && ["idea", "problem", "praise"].includes(input.kind)
            ? input.kind
            : null
        const text = typeof input?.text === "string" ? input.text.trim().slice(0, 2000) : ""
        // Keep only the route name (#/create, #/s, …): session ids never leave the person's own seat.
        const page =
          typeof input?.page === "string"
            ? (/^#\/([a-z-]{1,24})/.exec(input.page)?.[1] ?? null)
            : null
        if (!kind || !text) return json(400, { error: "bad-feedback" })
        // Each person can send a few notes an hour (tracked in their own seat), so nobody can flood the shared inbox.
        if (!(await seat(env, login).takeFeedbackSlot())) return json(429, { error: "capped" })
        await feedbackInbox(env).saveFeedback({
          login,
          kind,
          text,
          page,
          at: Date.now(),
        })
        console.log("feedback received", kind) // no login or text in logs; readers use GET /api/feedback
        return json(200, { ok: true })
      }
      if (request.method === "POST" && path === "/api/hooks") {
        const text = await request.text()
        if (text.length > 32_000) return json(413, { error: "too-large" })
        let body: { sessionId?: unknown; when?: unknown; axe?: unknown }
        try {
          body = JSON.parse(text)
        } catch {
          return json(400, { error: "bad-request" })
        }
        const id = String(body?.sessionId ?? "")
        if (!/^[\w-]{8,64}$/.test(id)) return json(400, { error: "bad-session" })
        if (body.when !== "after-build" && body.when !== "before-pr")
          return json(400, { error: "bad-when" })
        return seat(env, login).runHooks(id, body.when, body.axe)
      }
      if (path === "/api/message" || path === "/api/plan" || path === "/api/screen") {
        const body = await request.text()
        if (body.length > 16_000) return json(413, { error: "too-large" })
        return seat(env, login).fetch(
          new Request(`https://seat${path.slice(4)}`, {
            method: "POST",
            body,
            headers: { "content-type": "application/json" },
          }),
        )
      }
      return json(404, { error: "not-found" })
    }

    if (path === "/auth/options") {
      return json(200, {
        github: Boolean(env.GITHUB_CLIENT_ID),
        dev: env.DEV_LOGIN === "true" && local && Boolean(env.DEV_GITHUB_TOKEN),
      })
    }

    // A short, durable view-only link. The whole state would otherwise ride in the URL fragment, which is long
    // and brittle; here it lives in KV, keyed by content hash, and is handed to the preview page as a <meta> tag
    // (an inline script would need a CSP exception). A miss renders the starter page under a 404.
    const shortPreview = /^\/preview\/p\/([a-f0-9]{16})$/.exec(path)
    if (shortPreview && request.method === "GET") {
      const stored = await env.PREVIEWS.get(shortPreview[1])
      const index = await env.ASSETS.fetch(new Request(new URL("/preview/", url.origin), request))
      let html = await index.text()
      if (stored) {
        const attr = stored
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
        html = html.replace(
          "</head>",
          `  <meta name="preview-state" content="${attr}" />\n  </head>`,
        )
      }
      const res = new Response(html, { status: stored ? 200 : 404 })
      res.headers.set("content-type", "text/html; charset=utf-8")
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v)
      res.headers.set(
        "content-security-policy",
        SECURITY_HEADERS["content-security-policy"].replace(
          "frame-ancestors 'none'",
          "frame-ancestors 'self'",
        ),
      )
      return res
    }

    const asset = await env.ASSETS.fetch(
      new Request(new URL(`${path}${url.search}`, url.origin), request),
    )
    const response = new Response(asset.body, asset)
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v)
    // The prototype preview is the one page allowed in a frame, and only inside this site's own pages.
    if (path.startsWith("/preview/")) {
      response.headers.set(
        "content-security-policy",
        SECURITY_HEADERS["content-security-policy"].replace(
          "frame-ancestors 'none'",
          "frame-ancestors 'self'",
        ),
      )
    }
    return response
  },
} satisfies ExportedHandler<Env>

// One per person: holds their encrypted token, their hourly cap and their Copilot container.
export class CopilotSeat extends Container<Env> {
  defaultPort = 8080
  sleepAfter = "3m"
  enableInternet = true

  async setToken(token: string, githubId: number) {
    // A GitHub login can be renamed and later taken by someone else. If a different account signs in to this seat,
    // the previous owner's conversations, settings and agent tokens go before the new token is stored.
    // A seat from before ids were recorded is adopted only if its stored sign-in still belongs to this account.
    // Nothing is ever cleared here: a seat whose owner can't be confirmed is held, and the site owner resolves it
    // through the admin routes (audit, backup, adopt) after checking a trusted record.
    const owner = await this.ctx.storage.get<number>("github-id")
    if (owner !== githubId) {
      let same = false
      if (owner === undefined) {
        const previous = await this.token().catch(() => null)
        same = previous ? (await githubUser(previous))?.id === githubId : false
      }
      if (!same && (await this.hasUserData())) {
        await this.ctx.storage.put("held-signin", {
          githubId,
          at: Date.now(),
          reason: owner === undefined ? "unverified-legacy" : "different-account",
        })
        console.log(
          "signin: held for owner review",
          owner === undefined ? "unverified-legacy" : "different-account",
        )
        return "held" as const
      }
    }
    await this.ctx.storage.delete("held-signin")
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(this.env),
      encoder.encode(token),
    )
    const generation = crypto.randomUUID()
    await this.ctx.storage.put({
      "github-id": githubId,
      "signed-in-until": Date.now() + SESSION_HOURS * 3600_000,
      "last-active": Date.now(),
      "session-generation": generation,
      token: `${b64url(iv)}.${b64url(sealed)}`,
    })
    await this.retireSeat() // the next request starts a container with the new token
    return generation
  }

  // Only the app's own keys count as someone's data. Platform bookkeeping (container state, outbound config) and an
  // earlier hold do not, so an unused seat can't be locked by being touched.
  async hasUserData() {
    const keys = [...(await this.ctx.storage.list()).keys()]
    return keys.some(
      (k) =>
        k === "sessions" ||
        k.startsWith("session:") ||
        [
          "token",
          "agent-tokens",
          "customize",
          "lenses",
          "github-id",
          "docs",
          "notes",
          "learnings",
          "events",
          "memories",
          "archived-templates",
        ].includes(k),
    )
  }

  // ---- Owner-only maintenance (reached only through /admin with ADMIN_TOKEN) ----
  async adminAudit() {
    const all = await this.ctx.storage.list()
    const keys = [...all.keys()]
    let tokenCheck: { id?: number; login?: string; error?: string } = {
      error: "no stored sign-in",
    }
    const previous = await this.token().catch(() => null)
    if (previous) {
      const r = await fetch("https://api.github.com/user", {
        headers: {
          authorization: `Bearer ${previous}`,
          accept: "application/vnd.github+json",
          "user-agent": "copilot-poc",
        },
      })
      if (r.ok) {
        const u = (await r.json()) as { id?: number; login?: string }
        tokenCheck = { id: u.id, login: u.login }
      } else tokenCheck = { error: `GitHub answered ${r.status}` }
    }
    return {
      githubId: (all.get("github-id") as number | undefined) ?? null,
      held: all.get("held-signin") ?? null,
      signedInUntil: (all.get("signed-in-until") as number | undefined) ?? null,
      conversations: keys.filter((k) => k.startsWith("session:")).length,
      agentTokens: ((all.get("agent-tokens") as unknown[] | undefined) ?? []).length,
      keyCount: keys.length,
      tokenCheck,
    }
  }
  // Everything except the sealed GitHub sign-in, which is never copied.
  async adminExport(): Promise<[string, unknown][]> {
    return [...(await this.ctx.storage.list()).entries()].filter(([k]) => !CREDENTIAL_KEYS.has(k))
  }
  async adminImport(entries: [string, unknown][]) {
    if ((await this.ctx.storage.list({ limit: 1 })).size)
      throw new Error("backup target is not empty")
    for (let i = 0; i < entries.length; i += 100)
      await this.ctx.storage.put(Object.fromEntries(entries.slice(i, i + 100)))
    return entries.length
  }
  // Adopt only when a trusted record (the seat's recorded id, or its stored GitHub sign-in as GitHub answers for it
  // now) names this same account. Credentials don't carry over: the owner signs in again and makes new agent tokens.
  async adminAdopt(githubId: number): Promise<{ adopted: boolean; reason?: string }> {
    const audit = await this.adminAudit()
    const confirmed = audit.githubId ?? audit.tokenCheck.id ?? null
    if (confirmed !== githubId)
      return {
        adopted: false,
        reason: confirmed === null ? "unverified" : "different-account",
      }
    this.localCancel()
    await this.ctx.storage.delete([
      "token",
      "signed-in-until",
      "agent-tokens",
      "held-signin",
      "session-generation",
      "figma-token",
      "figma-user",
      "aic-key",
      "aic-link",
      "app-custom",
      "channel-slack",
      "channel-teams",
      "note-channels",
      "tidy-undo",
    ])
    await this.retireSeat()
    await this.ctx.storage.put("github-id", githubId)
    return { adopted: true }
  }

  // Signed in right now: a stored GitHub token and an unexpired sign-in window (logout clears both).
  async signedInNow(): Promise<boolean> {
    const until = await this.ctx.storage.get<number>("signed-in-until")
    return (
      Boolean(await this.ctx.storage.get("token")) &&
      typeof until === "number" &&
      until > Date.now()
    )
  }
  // ---- Local agent connector ----
  // With the Local agent chosen, each Copilot step goes to the person's own connector (replica-local), which runs the
  // same Copilot runtime on their machine, signed in as them. The connector only makes outgoing requests: it asks for
  // work (long poll) and posts results back. Nothing falls back to the cloud silently.
  private localJobs: LocalJob[] = []
  private localWaiters = new Map<string, (r: LocalResult) => void>()
  private localHolder = new Map<string, string>() // job id → the connector token that took it
  private localWake: (() => void) | null = null
  private localSeen = 0
  private localVia = ""
  private localOnline() {
    return Date.now() - this.localSeen < 45_000
  }
  // ---- Cloud container ----
  // A container keeps the GitHub token it started with, and those tokens expire. So each container is stamped with
  // the sign-in it was started for, and one from any other sign-in is replaced before it is asked anything.
  private seatGate: Promise<unknown> = Promise.resolve()
  private cloudAsks = 0
  private async readySeat() {
    const turn = this.seatGate.then(async () => {
      const token = await this.token()
      if (!token) throw new Error("signed-out")
      const signIn = (await this.ctx.storage.get<string>("session-generation")) ?? "none"
      if (this.ctx.container?.running) {
        if ((await this.ctx.storage.get<string>("seat-generation")) !== signIn) {
          console.log("seat: replacing a container from another sign-in")
          await this.retireSeat()
        }
      }
      const fresh = !this.ctx.container?.running
      await this.startAndWaitForPorts({
        ports: 8080,
        startOptions: { envVars: { COPILOT_GITHUB_TOKEN: token } },
      })
      await this.ctx.storage.put("seat-generation", signIn)
      if (fresh) await this.report("container_started")
    })
    this.seatGate = turn.catch(() => {})
    await turn
  }
  // Ends the container for certain (SIGKILL). It keeps nothing: conversations live in this object's storage.
  private async retireSeat() {
    await this.ctx.storage.delete("seat-generation")
    if (!this.ctx.container?.running) return
    await Promise.race([
      this.destroy().catch((error) =>
        console.error("seat: destroy failed", error?.name ?? "error"),
      ),
      new Promise((resolve) => setTimeout(resolve, 10_000)),
    ])
  }
  // The library only sends SIGTERM here, which a container can ignore forever while holding an instance and a token.
  override async onActivityExpired() {
    console.log("seat: idle, ending the container")
    await this.retireSeat()
    await this.idleOut()
  }
  // ---- Inactivity (src/idle.ts) ----
  async active() {
    await this.ctx.storage.put("last-active", Date.now())
  }
  // True when the person has been inactive too long; signs them out (and ends the container) the first time.
  private async idleOut(): Promise<boolean> {
    const last = await this.ctx.storage.get<number>("last-active")
    if (last === undefined) await this.active()
    if (this.cloudAsks > 0 || !idledOut(last, Date.now())) return false
    if (await this.ctx.storage.get("token")) {
      console.log("seat: signed out after inactivity")
      await this.forget()
    }
    return true
  }
  private async cloudFetch(req: Request, port: number): Promise<Response> {
    const body = req.method === "POST" ? await req.text() : undefined
    this.cloudAsks++
    await this.active()
    let streaming = false
    let waited = false
    try {
      const reply = await withRecovery({
        ready: () => this.readySeat(),
        send: () =>
          this.containerFetch(
            new Request(req.url, { method: req.method, headers: req.headers, body }),
            port,
          ),
        replace: async (code) => {
          console.log("seat: recovering from", code)
          // Another answer is being written in this container: ask once more before ending it for both.
          if (this.cloudAsks > 1 && !waited && code !== "seat-down") {
            waited = true
            await new Promise((resolve) => setTimeout(resolve, 1000))
          } else await this.retireSeat()
        },
      })
      if (!reply.body) return reply
      // The ask lasts until its last word, not its first.
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      streaming = true
      reply.body
        .pipeTo(writable)
        .catch(() => {})
        .finally(() => (this.cloudAsks--, this.active()))
      return new Response(readable, reply)
    } finally {
      if (!streaming) this.cloudAsks--
    }
  }
  async copilotFetch(req: Request, port = 8080): Promise<Response> {
    if ((await this.getAgentMode()) !== "local") return this.cloudFetch(req, port)
    if (!this.localOnline()) return json(503, { error: "local-offline" })
    await this.active()
    const id = crypto.randomUUID()
    const job: LocalJob = {
      id,
      path: new URL(req.url).pathname,
      method: req.method,
      body: req.method === "POST" ? await req.text() : "",
    }
    const result = new Promise<LocalResult>((resolve) => {
      this.localWaiters.set(id, resolve)
      setTimeout(() => {
        if (this.localWaiters.delete(id))
          (this.localHolder.delete(id),
            (this.localJobs = this.localJobs.filter((j) => j.id !== id)),
            resolve({
              status: 504,
              contentType: "application/json",
              body: JSON.stringify({ error: "local-timeout" }),
            }))
      }, 180_000)
    })
    this.localJobs.push(job)
    this.localWake?.()
    const r = await result
    return new Response(r.body, {
      status: r.status,
      headers: { "content-type": r.contentType },
    })
  }
  async localPoll(via: string, hash: string): Promise<LocalJob | null> {
    this.localSeen = Date.now()
    this.localVia = via
    if (!this.localJobs.length) {
      await new Promise<void>((resolve) => {
        this.localWake = resolve
        setTimeout(resolve, 25_000)
      })
      this.localWake = null
    }
    // Check again after the wait: the token may have been revoked, or the person may have switched back to Cloud.
    if (!(await this.checkAgentToken(hash, "local")) || (await this.getAgentMode()) !== "local") {
      this.localSeen = 0
      return null
    }
    this.localSeen = Date.now()
    if (!this.localJobs.length) return null
    const job = this.localJobs.shift()
    if (!job) return null
    this.localHolder.set(job.id, via)
    return job
  }
  async localResult(
    id: string,
    raw: { status?: unknown; contentType?: unknown; body?: unknown },
    via: string,
  ) {
    const resolve = this.localWaiters.get(id)
    if (!resolve || this.localHolder.get(id) !== via) return false // only the connector that took the job can answer it
    this.localWaiters.delete(id)
    this.localHolder.delete(id)
    const status =
      typeof raw.status === "number" && raw.status >= 200 && raw.status < 600 ? raw.status : 502
    const contentType =
      raw.contentType === "text/event-stream" ? "text/event-stream" : "application/json"
    resolve({
      status,
      contentType,
      body: typeof raw.body === "string" ? raw.body.slice(0, 1_000_000) : "",
    })
    return true
  }
  // Stop all connector work: queued jobs fail with local-offline, and the connector shows as not running.
  private localCancel() {
    for (const resolve of this.localWaiters.values())
      resolve({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "local-offline" }),
      })
    this.localWaiters.clear()
    this.localHolder.clear()
    this.localJobs = []
    this.localSeen = 0
    this.localWake?.()
  }
  async localStatus() {
    return {
      online: this.localOnline(),
      via: this.localOnline() ? this.localVia : null,
      lastSeen: this.localSeen || null,
      mode: await this.getAgentMode(),
    }
  }
  // Where Copilot works for this person (chosen in the app): MCP calls follow the same choice.
  async getAgentMode(): Promise<"cloud" | "local"> {
    return (await this.ctx.storage.get<string>("agent-mode")) === "local" ? "local" : "cloud"
  }
  async setAgentMode(mode: unknown) {
    const value = mode === "local" ? "local" : "cloud"
    await this.ctx.storage.put("agent-mode", value)
    if (value !== "local") this.localCancel()
    return { mode: value }
  }
  // show_screen renders: 30 an hour per person, separate from Copilot asks.
  async takeRender(): Promise<boolean> {
    const hour = Math.floor(Date.now() / 3_600_000)
    const used = (await this.ctx.storage.get<{ hour: number; n: number }>("renders")) ?? {
      hour,
      n: 0,
    }
    const n = used.hour === hour ? used.n : 0
    if (n >= 30) return false
    await this.ctx.storage.put("renders", { hour, n: n + 1 })
    return true
  }
  // Add a source imports: 10 an hour per person. Taken before any outside request, so failures count too.
  async takeSourceImport(): Promise<boolean> {
    const hour = Math.floor(Date.now() / 3_600_000)
    const used = (await this.ctx.storage.get<{ hour: number; n: number }>("source-imports")) ?? {
      hour,
      n: 0,
    }
    const n = used.hour === hour ? used.n : 0
    if (n >= 10) return false
    await this.ctx.storage.put("source-imports", { hour, n: n + 1 })
    return true
  }
  async ownerId(): Promise<number | null> {
    return (await this.ctx.storage.get<number>("github-id")) ?? null
  }

  async validSession(id: number, generation: string): Promise<boolean> {
    if (await this.idleOut()) return false
    const values = await this.ctx.storage.get(["github-id", "session-generation"])
    return values.get("github-id") === id && values.get("session-generation") === generation
  }

  async forget() {
    await this.ctx.storage.delete([
      "token",
      "figma-token",
      "figma-user",
      "signed-in-until",
      "session-generation",
    ])
    await this.retireSeat()
  }

  private async token(): Promise<string | null> {
    const sealed = (await this.ctx.storage.get<string>("token")) ?? null
    if (!sealed) return null
    const [iv, data] = sealed.split(".")
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64url(iv) },
      await aesKey(this.env),
      fromB64url(data),
    )
    return new TextDecoder().decode(plain)
  }

  private async takeAsk(): Promise<boolean> {
    const now = Date.now()
    const recent = ((await this.ctx.storage.get<number[]>("asks")) ?? []).filter(
      (t) => t > now - 3600_000,
    )
    if (recent.length >= ASKS_PER_HOUR) return false
    recent.push(now)
    await this.ctx.storage.put("asks", recent)
    return true
  }

  // ---------- saved conversations ----------
  async listSessions(): Promise<SessionSummary[]> {
    return (await this.ctx.storage.get<SessionSummary[]>("sessions")) ?? []
  }

  // ---- Analytics ----
  private async pruneEvents(event?: AnalyticsEvent) {
    return this.ctx.storage.transaction(async (tx) => {
      const cutoff = Date.now() - EVENT_RETENTION_MS
      const previous = (await tx.get<AnalyticsEvent[]>("events")) ?? []
      const events = previous.filter((item) => item.at >= cutoff)
      if (event) events.push(event)
      const kept = events.slice(-EVENT_LIMIT)
      if (event || kept.length !== previous.length) await tx.put("events", kept)
      return kept
    })
  }

  private async ensureEventExpiry(events: AnalyticsEvent[]) {
    if (!events.length || (await this.ctx.storage.get("event-expiry-scheduled"))) return
    await this.ctx.storage.put("event-expiry-scheduled", true)
    try {
      const due = Math.min(...events.map((event) => event.at)) + EVENT_RETENTION_MS + 1
      await this.schedule(new Date(Math.max(Date.now() + 1000, due)), "expireEvents")
    } catch (error) {
      await this.ctx.storage.delete("event-expiry-scheduled")
      throw error
    }
  }

  async expireEvents() {
    await this.ctx.storage.delete("event-expiry-scheduled")
    const events = await this.pruneEvents()
    await this.ensureEventExpiry(events)
  }

  async track(n: EventName, o: string | null = null, repo: string | null = null) {
    try {
      const events = await this.pruneEvents({ n, at: Date.now(), o: o ? o.slice(0, 64) : null })
      await this.ensureEventExpiry(events)
    } catch {
      /* analytics never breaks the action it records */
    }
    await this.report(n, repo)
  }
  // The deployment's totals get a name, this seat's opaque id and a hash of the repository: no login, no repository
  // name, nothing from the event itself. A failure here never breaks what it counts.
  private async report(n: string, repo: string | null = null) {
    try {
      await metricsInbox(this.env).tally({
        n,
        who: this.ctx.id.toString().slice(0, 20),
        at: Date.now(),
        repo: repo ? await shortHash(repo) : null,
      })
    } catch {
      /* totals are best effort */
    }
  }

  // ---- Usage totals: these two run only on the shared "inbox:metrics" object ----
  async tally(t: Tally) {
    const stored = await this.ctx.storage.get(tallyKeys(t))
    await this.ctx.storage.put(tallyWrites(t, stored))
  }
  async usage() {
    const stored = await this.ctx.storage.list({ prefix: "m" })
    const oldest = dayOf(Date.now() - USAGE_DAYS_KEPT * 86_400_000)
    const old = [...stored.keys()].filter((k) => /^m[xu]:/.test(k) && k.slice(3, 13) < oldest)
    for (let i = 0; i < old.length; i += 128) await this.ctx.storage.delete(old.slice(i, i + 128))
    for (const k of old) stored.delete(k)
    return summarize(stored, Date.now())
  }

  async analytics() {
    const events = await this.pruneEvents()
    await this.ensureEventExpiry(events)
    return { retentionDays: 90, events, names: EVENT_NAMES, delivery: "disabled" }
  }

  // ---- Learnings ----
  async listLearnings() {
    return {
      learnings: (await this.ctx.storage.get<Learning[]>("learnings")) ?? [],
      activity: (await this.ctx.storage.get<Record<string, LearningDay>>("learning-days")) ?? {},
    }
  }
  // Accepted learnings go to Copilot with the lens files when it checks a plan, builds a screen or drafts a spec.
  async learningsPrompt(): Promise<string> {
    const active = ((await this.ctx.storage.get<Learning[]>("learnings")) ?? [])
      .filter((l) => l.status === "active")
      .slice(0, 20)
    if (!active.length) return ""
    return `\n\nThe team's accepted learnings (guidance from earlier prototypes; follow them unless the brief says otherwise):\n${active
      .map((l) => `- ${l.title}: ${l.guidance}`)
      .join("\n")
      .slice(0, 2400)}`
  }
  async decideLearning(
    id: string,
    input: { status?: unknown; title?: unknown; guidance?: unknown },
  ) {
    const all = (await this.ctx.storage.get<Learning[]>("learnings")) ?? []
    const hit = all.find((l) => l.id === id)
    if (!hit) return null
    if (typeof input.title === "string" && input.title.trim())
      hit.title = input.title.replace(/\s+/g, " ").trim().slice(0, 80)
    if (typeof input.guidance === "string" && input.guidance.trim())
      hit.guidance = input.guidance.trim().slice(0, 280)
    if (input.status === "suggested" || input.status === "active" || input.status === "rejected") {
      if (hit.status !== input.status && input.status !== "suggested")
        await this.track(
          input.status === "active" ? "learning_accepted" : "learning_rejected",
          hit.id,
        )
      hit.status = input.status
      hit.decidedAt = input.status === "suggested" ? null : Date.now()
    }
    await this.ctx.storage.put("learnings", all)
    return hit
  }
  // Everything the person configured, for one Copilot request. The only way setup reaches a plan, build, fix or chat.
  private async teamSetup(
    repo: string | undefined,
    lenses: string[],
    message = "",
    withMemories = true,
    stage: Stage = "plan",
  ): Promise<TeamSetup> {
    // A guardrail or skill limited to some requests (its chips in Customize) goes only with those.
    const custom = (await this.getCustom()).filter(
      (i) =>
        i.on &&
        (i.kind !== "hook" || i.when === "before-brief") &&
        (!i.stages || i.stages.includes(stage)),
    )
    const files = await this.getLenses()
    const learnings = ((await this.ctx.storage.get<Learning[]>("learnings")) ?? []).filter(
      (l) => l.status === "active",
    )
    const memories =
      repo && withMemories
        ? (await this.readMemories()).filter((m) => m.repo === repo && m.status === "saved")
        : []
    return buildSetup(
      [
        ...custom,
        ...(lenses.length ? lenses : ["Product"])
          .filter((l) => LENSES.includes(l))
          .map((l) => ({
            kind: "lens" as const,
            name: `${l} lens`,
            text: files[l] ?? DEFAULT_LENSES[l],
          })),
        ...memories.map((m) => ({ kind: "memory" as const, name: m.text, text: m.text })),
        ...learnings.map((l) => ({ kind: "learning" as const, name: l.title, text: l.guidance })),
      ],
      message,
    )
  }
  // Hooks set to run at `when`, on the built screen. Accessibility hooks use axe's result from the rendered preview;
  // the rest are one Copilot ask. Saved with the build they checked.
  async runHooks(id: string, when: HookWhen, axe: unknown): Promise<Response> {
    const session = await this.getSession(id)
    if (!session?.screen) return json(400, { error: "not-built" })
    const hooks = (await this.getCustom()).filter(
      (i) => i.on && i.kind === "hook" && i.when === when,
    )
    const byAxe = hooks.filter(isAccessibilityHook)
    const byCopilot = hooks.filter((h) => !byAxe.includes(h))
    const results = byAxe.map((h) => axeResult(h, axe))
    if (byCopilot.length) {
      const refs = new Map(byCopilot.map((h, i) => [`H${i + 1}`, h]))
      const failed = (note: string) =>
        byCopilot.map((h) => ({
          id: h.id,
          name: h.name,
          by: "copilot" as const,
          status: "cannot" as const,
          note,
          findings: [],
        }))
      const token = await this.token()
      if (!token) return json(401, { error: "signed-out" })
      if (!(await this.takeAsk()))
        results.push(...failed("Not run: you've reached this hour's Copilot limit."))
      else {
        const reply = await this.copilotFetch(
          new Request("https://seat/hooks", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              screen: session.screen,
              brief: briefFrom(session.messages, 4000),
              hooks: [...refs].map(([ref, h]) => ({ ref, name: h.name, text: h.text })),
            }),
          }),
          8080,
        )
        const out = reply.ok
          ? ((await reply.json()) as { results?: (HookResult & { ref: string })[] }).results
          : null
        if (!out) results.push(...failed("Not run: Copilot didn't finish the check."))
        else
          for (const [ref, h] of refs) {
            const hit = out.find((x) => x.ref === ref)
            results.push({
              id: h.id,
              name: h.name,
              by: "copilot",
              status: hit?.status ?? "cannot",
              note: hit?.note ?? "Copilot didn't report a result for this step.",
              findings: hit?.findings ?? [],
            })
          }
      }
    }
    if (when === "after-build")
      await this.ctx.storage.transaction(async (tx) => {
        const latest = await tx.get<Session>(`session:${id}`)
        // A newer build landed while the check ran: its own hooks will report on it.
        if (!latest || latest.builtAt !== session.builtAt) return
        latest.buildSetup = { ...latest.buildSetup, hooks: results }
        await tx.put(`session:${id}`, latest)
      })
    return json(200, { results })
  }
  // ---- Memories ----
  private async readMemories(): Promise<Memory[]> {
    const all = (await this.ctx.storage.get<Memory[]>("memories")) ?? []
    // A saved memory past its expiry is forgotten: Copilot stops using it, and the person can bring it back.
    for (const m of all)
      if (m.status === "saved" && m.expiresAt && m.expiresAt < Date.now()) m.status = "forgotten"
    return all
  }
  private async writeMemories(all: Memory[]) {
    // Over the limit, drop dismissed and forgotten ones first, then the oldest suggestions; saved memories go last.
    const rank = (m: Memory) => (m.status === "saved" ? 2 : m.status === "suggested" ? 1 : 0)
    const kept =
      all.length <= MEMORY_LIMIT
        ? all
        : [...all]
            .sort((a, b) => rank(b) - rank(a) || b.createdAt - a.createdAt)
            .slice(0, MEMORY_LIMIT)
    await this.ctx.storage.put(
      "memories",
      all.filter((m) => kept.includes(m)),
    )
  }
  async listMemories(repo: string) {
    return {
      memories: (await this.readMemories()).filter((m) => m.repo === repo),
      scope: "private" as const,
    }
  }
  async memoriesPrompt(repo: string | undefined): Promise<string> {
    if (!repo) return ""
    const saved = (await this.readMemories())
      .filter((m) => m.repo === repo && m.status === "saved")
      .slice(0, 30)
    if (!saved.length) return ""
    return `\n\nSaved memories for ${repo} (lasting facts and decisions; respect them unless the brief changes them, and say which ones applied):\n${saved
      .map((m) => `- ${m.text}`)
      .join("\n")
      .slice(0, 2400)}`
  }
  async addMemory(repo: string, input: { text?: unknown; topics?: unknown }) {
    const text =
      typeof input.text === "string" ? input.text.replace(/\s+/g, " ").trim().slice(0, 200) : ""
    if (!REPO_RE.test(repo) || text.length < 3) return null
    const all = await this.readMemories()
    const memory: Memory = {
      id: crypto.randomUUID().slice(0, 12),
      repo,
      text,
      topics: cleanTopics(input.topics),
      source: "manual",
      from: { id: null, title: "added by you" },
      status: "saved",
      createdAt: Date.now(),
      expiresAt: Date.now() + MEMORY_DAYS * 86_400_000,
    }
    all.unshift(memory)
    await this.writeMemories(all)
    await this.track("memory_added", memory.id)
    return memory
  }
  async updateMemory(
    id: string,
    input: {
      status?: unknown
      text?: unknown
      topics?: unknown
      keep?: unknown
    },
  ) {
    const all = await this.readMemories()
    const hit = all.find((m) => m.id === id)
    if (!hit) return null
    if (typeof input.text === "string" && input.text.trim())
      hit.text = input.text.replace(/\s+/g, " ").trim().slice(0, 200)
    if (input.topics !== undefined) hit.topics = cleanTopics(input.topics)
    if (input.status === "saved" || input.status === "forgotten" || input.status === "suggested") {
      if (input.status !== hit.status)
        await this.track(input.status === "saved" ? "memory_saved" : "memory_forgotten", hit.id)
      hit.status = input.status
      if (input.status === "saved") hit.expiresAt = Date.now() + MEMORY_DAYS * 86_400_000
    }
    if (input.keep === true && hit.status === "saved")
      hit.expiresAt = Date.now() + MEMORY_DAYS * 86_400_000
    await this.writeMemories(all)
    return hit
  }
  async deleteMemory(id: string) {
    const all = await this.readMemories()
    const left = all.filter((m) => m.id !== id)
    await this.ctx.storage.put("memories", left)
    return left.length < all.length
  }
  private memoryRunning = false
  // Copilot reads one spec or one conversation and suggests up to three memories for its repository (one ask).
  async suggestMemories(repo: string, kind: string, id: string): Promise<Response> {
    if (!REPO_RE.test(repo)) return json(400, { error: "bad-repo" })
    if (this.memoryRunning) return json(409, { error: "memory-busy" })
    this.memoryRunning = true
    try {
      let title = "",
        text = "",
        from: Memory["from"]
      if (kind === "spec") {
        const doc = await this.getDoc(id)
        if (!doc) return json(404, { error: "not-found" })
        title = doc.title
        text = docMarkdown(doc)
        from = { id: doc.id, title: doc.title }
      } else if (kind === "session") {
        const session = await this.ctx.storage.get<Session>(`session:${id}`)
        if (!session) return json(404, { error: "not-found" })
        title = session.title
        text = session.messages
          .map((m) => `${m.role === "user" ? "Person" : "Copilot"}: ${m.text}`)
          .join("\n\n")
          .slice(-24000)
        from = { id: session.id, title: session.title }
      } else return json(400, { error: "bad-kind" })
      if (text.trim().length < 20) return json(422, { error: "no-evidence" })
      const token = await this.token()
      if (!token) return json(401, { error: "signed-out" })
      if (!(await this.takeAsk())) return json(429, { error: "capped" })
      const existing = (await this.readMemories())
        .filter((m) => m.repo === repo && m.status !== "forgotten")
        .map((m) => m.text)
      const reply = await this.copilotFetch(
        new Request("https://seat/remember", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind, title, text, existing }),
        }),
        8080,
      )
      if (!reply.ok) return new Response(reply.body, reply)
      const raw = (await reply.json().catch(() => null)) as {
        suggestions?: unknown[]
      } | null
      // Re-read after the Copilot call so changes made meanwhile are kept; no await between this read and the write.
      const all = await this.readMemories()
      const known = new Set(all.filter((m) => m.repo === repo).map((m) => m.text.toLowerCase()))
      const added: Memory[] = []
      for (const x of Array.isArray(raw?.suggestions) ? raw!.suggestions.slice(0, 3) : []) {
        const r = x as Record<string, unknown>
        const t = typeof r.text === "string" ? r.text.replace(/\s+/g, " ").trim().slice(0, 200) : ""
        if (!t || known.has(t.toLowerCase())) continue
        known.add(t.toLowerCase())
        added.push({
          id: crypto.randomUUID().slice(0, 12),
          repo,
          text: t,
          topics: cleanTopics(r.topics),
          source: kind === "spec" ? "spec" : "session",
          from: from!,
          status: "suggested",
          createdAt: Date.now(),
          expiresAt: null,
        })
      }
      all.unshift(...added)
      await this.writeMemories(all)
      await this.track("memory_suggestions", from!.id)
      return json(200, {
        added: added.length,
        memories: all.filter((m) => m.repo === repo),
      })
    } finally {
      this.memoryRunning = false
    }
  }

  async deleteLearning(id: string) {
    const all = (await this.ctx.storage.get<Learning[]>("learnings")) ?? []
    const left = all.filter((l) => l.id !== id)
    await this.ctx.storage.put("learnings", left)
    return left.length < all.length
  }
  // A learning run: Copilot reads the person's own requests across their recent prototypes (one ask) and proposes learnings.
  private learnRunning = false
  async runLearnings(): Promise<Response> {
    if (this.learnRunning) return json(409, { error: "learning-busy" })
    this.learnRunning = true
    try {
      return await this.runLearningsOnce()
    } finally {
      this.learnRunning = false
    }
  }
  private async runLearningsOnce(): Promise<Response> {
    const token = await this.token()
    if (!token) return json(401, { error: "signed-out" })
    const index = (await this.listSessions()).slice(0, 30)
    const evidence: { id: string; text: string }[] = []
    const where = new Map<string, { session: string; title: string }>()
    for (const summary of index) {
      const session = await this.getSession(summary.id)
      session?.messages.forEach((m, i) => {
        if (m.role !== "user" || evidence.length >= 60) return
        const id = `${summary.id.slice(0, 8)}-${i}`
        evidence.push({
          id,
          text: m.text.split("\n\nAttached ")[0].slice(0, 400),
        })
        where.set(id, { session: summary.id, title: summary.title })
      })
      if (evidence.length >= 60) break
    }
    if (!evidence.length) return json(400, { error: "no-evidence" })
    if (!(await this.takeAsk())) return json(429, { error: "capped" })
    const before = (await this.ctx.storage.get<Learning[]>("learnings")) ?? []
    const reply = await this.copilotFetch(
      new Request("https://seat/learn", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          evidence,
          existing: before.map((l) => l.title),
        }),
      }),
      8080,
    )
    if (!reply.ok) return new Response(reply.body, reply)
    // Copilot's answer (or a Local connector's) is untrusted: check every field again here.
    const raw = (await reply.json().catch(() => null)) as {
      categorized?: unknown
      suggestions?: unknown
    } | null
    const known = new Set(before.map((l) => l.title.toLowerCase()))
    const added: Learning[] = []
    for (const x of Array.isArray(raw?.suggestions) ? raw!.suggestions.slice(0, 5) : []) {
      const r = x as Record<string, unknown>
      const title =
        typeof r.title === "string" ? r.title.replace(/\s+/g, " ").trim().slice(0, 80) : ""
      const guidance = typeof r.guidance === "string" ? r.guidance.trim().slice(0, 280) : ""
      const sources = (Array.isArray(r.sources) ? r.sources : []).filter(
        (id): id is string => typeof id === "string" && where.has(id),
      )
      if (!title || !guidance || !sources.length || known.has(title.toLowerCase())) continue
      known.add(title.toLowerCase())
      const seen = new Map<string, { session: string; title: string }>()
      for (const id of sources) {
        const w = where.get(id)!
        seen.set(w.session, w)
      }
      added.push({
        id: crypto.randomUUID().slice(0, 12),
        title,
        guidance,
        theme: THEMES.includes(r.theme as Theme) ? (r.theme as Theme) : "Product",
        status: "suggested",
        sources: [...seen.values()].slice(0, 8),
        createdAt: Date.now(),
        decidedAt: null,
      })
    }
    const categorized =
      typeof raw?.categorized === "number" && Number.isFinite(raw.categorized)
        ? Math.max(0, Math.min(evidence.length, Math.round(raw.categorized)))
        : 0
    // Keep decided learnings first when trimming, so accepted guidance is never pushed out by new suggestions.
    // Re-read after the Copilot call: a person may have accepted, rejected or deleted learnings while it ran, and
    // their decisions must win. No await sits between this read and the put, so the write is based on current state.
    const current = (await this.ctx.storage.get<Learning[]>("learnings")) ?? []
    const currentTitles = new Set(current.map((l) => l.title.toLowerCase()))
    const fresh = added.filter((l) => !currentTitles.has(l.title.toLowerCase()))
    added.length = 0
    added.push(...fresh)
    const merged = [...added, ...current]
    const kept = [
      ...merged.filter((l) => l.status !== "suggested"),
      ...merged.filter((l) => l.status === "suggested"),
    ].slice(0, LEARNING_LIMIT)
    await this.ctx.storage.put(
      "learnings",
      merged.filter((l) => kept.includes(l)),
    )
    const day = new Date().toISOString().slice(0, 10)
    const days = (await this.ctx.storage.get<Record<string, LearningDay>>("learning-days")) ?? {}
    const d = days[day] ?? {
      analyzed: 0,
      categorized: 0,
      suggestions: 0,
      runs: 0,
    }
    days[day] = {
      analyzed: d.analyzed + evidence.length,
      categorized: d.categorized + categorized,
      suggestions: d.suggestions + added.length,
      runs: d.runs + 1,
    }
    for (const k of Object.keys(days))
      if (k < `${new Date().getUTCFullYear() - 1}-01-01`) delete days[k]
    await this.ctx.storage.put("learning-days", days)
    await this.track("learning_run", null)
    await this.addNote({
      kind: "agent",
      title: added.length
        ? `${added.length} learning${added.length === 1 ? "" : "s"} suggested`
        : "No new learnings",
      text: added.length
        ? "Review them in Learnings: accept, edit or reject each one."
        : `Copilot read ${evidence.length} requests and found nothing new to suggest.`,
      href: "#/learnings",
      project: null,
    })
    return json(200, {
      analyzed: evidence.length,
      categorized,
      added: added.length,
      ...(await this.listLearnings()),
    })
  }

  // Prototypes: grouped into projects, archived, or deleted (the conversation and its screen; a pull request stays on GitHub).
  async updateSessionMeta(
    id: string,
    input: { project?: unknown; archived?: unknown; ready?: unknown; builtAt?: unknown },
  ): Promise<boolean | "stale"> {
    const index = await this.listSessions()
    const hit = index.find((s) => s.id === id)
    if (!hit) return false
    // Ready for PR: recorded against the current build, so the next build or revision asks again.
    if (typeof input.ready === "boolean") {
      // One transaction on the stored copy, so it can't race a build that is saving at the same time.
      // Ready marks only the build the person was looking at: a newer build in the meantime is "stale".
      const ready = input.ready
      const seen = input.builtAt
      return this.ctx.storage.transaction(async (tx): Promise<boolean | "stale"> => {
        const session = await tx.get<Session & { prReady?: number }>(`session:${id}`)
        if (!session?.builtAt) return false
        if (ready && seen !== session.builtAt) return "stale"
        session.prReady = ready ? session.builtAt : 0 // 0, not deleted: a stale save can't bring it back
        await tx.put(`session:${id}`, session)
        return true
      })
    }
    if (typeof input.project === "string")
      hit.project = input.project.replace(/\s+/g, " ").trim().slice(0, 60)
    if (
      typeof input.archived === "boolean" &&
      input.archived !== Boolean(hit.archived) &&
      input.archived
    )
      await this.track("prototype_archived", id)
    if (typeof input.archived === "boolean") hit.archived = input.archived
    await this.ctx.storage.put("sessions", index)
    return true
  }
  // ---- Figma imports ----
  // The image is stored once per import; prototypes and templates point at it by id.
  async putFigmaImage(mime: string, data: string): Promise<string | null> {
    if (
      !/^image\/(png|jpeg)$/.test(mime) ||
      typeof data !== "string" ||
      !data.length ||
      data.length > FIGMA_IMAGE_MAX ||
      !/^[A-Za-z0-9+/=]+$/.test(data)
    )
      return null
    const ids = (await this.ctx.storage.get<string[]>("figma-images")) ?? []
    const id = crypto.randomUUID()
    await this.ctx.storage.put(`figma-img:${id}`, { mime, data })
    ids.push(id)
    for (const old of ids.splice(0, Math.max(0, ids.length - FIGMA_LIMIT * 2)))
      await this.ctx.storage.delete(`figma-img:${old}`)
    await this.ctx.storage.put("figma-images", ids)
    return id
  }
  async getFigmaImage(id: string): Promise<{ mime: string; data: string } | null> {
    return /^[\w-]{8,64}$/.test(id)
      ? ((await this.ctx.storage.get<{ mime: string; data: string }>(`figma-img:${id}`)) ?? null)
      : null
  }
  private async dropFigmaImage(id: string) {
    if ((await this.listFigmaTemplates()).some((t) => t.imageId === id)) return
    await this.ctx.storage.delete(`figma-img:${id}`)
    await this.ctx.storage.put(
      "figma-images",
      ((await this.ctx.storage.get<string[]>("figma-images")) ?? []).filter((x) => x !== id),
    )
  }
  // Only a ref to an image this seat actually holds is accepted, so a client can't point a prototype at anything else.
  async figmaRef(value: unknown): Promise<FigmaRef | null> {
    const v = value as Partial<FigmaRef> | null
    if (
      !v ||
      typeof v.imageId !== "string" ||
      typeof v.url !== "string" ||
      (v.url !== "" && !FIGMA_URL_RE.test(v.url)) ||
      !(await this.getFigmaImage(v.imageId))
    )
      return null
    return {
      name: String(v.name ?? "Figma frame")
        .replace(/[\u0000-\u001f]/g, "")
        .slice(0, 120),
      url: v.url.slice(0, 400),
      imageId: v.imageId,
      importedAt: Number(v.importedAt) || Date.now(),
    }
  }
  async archivedTemplates(): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>("archived-templates")) ?? []
  }
  async archiveTemplate(slug: string, archived: boolean): Promise<string[]> {
    const others = (await this.archivedTemplates()).filter((s) => s !== slug)
    const next = archived ? [...others, slug] : others
    await this.ctx.storage.put("archived-templates", next)
    return next
  }
  async restoreTemplates(): Promise<string[]> {
    await this.ctx.storage.delete("archived-templates")
    return []
  }
  async listFigmaTemplates(): Promise<FigmaTemplate[]> {
    return (await this.ctx.storage.get<FigmaTemplate[]>("figma-templates")) ?? []
  }
  async addFigmaTemplate(ref: FigmaRef, brief: string, repo?: string): Promise<FigmaTemplate> {
    const t: FigmaTemplate = {
      ...ref,
      id: crypto.randomUUID(),
      brief: brief.slice(0, 3000),
      ...(repo && REPO_RE.test(repo) ? { repo } : {}),
    }
    const list = [t, ...(await this.listFigmaTemplates())]
    for (const dropped of list.splice(FIGMA_LIMIT))
      await this.ctx.storage.delete(`figma-img:${dropped.imageId}`)
    await this.ctx.storage.put("figma-templates", list)
    await this.track("figma_imported", t.id)
    return t
  }
  async deleteFigmaTemplate(id: string): Promise<boolean> {
    const list = await this.listFigmaTemplates()
    const gone = list.find((t) => t.id === id)
    if (!gone) return false
    await this.ctx.storage.put(
      "figma-templates",
      list.filter((t) => t.id !== id),
    )
    const sessions = await this.listSessions()
    if (!sessions.some((s) => s.figma === gone.imageId)) await this.dropFigmaImage(gone.imageId)
    return true
  }
  // ---- Figma connection: a personal access token, sealed with TOKEN_KEY like the GitHub token ----
  private async figmaToken(): Promise<string | null> {
    const sealed = (await this.ctx.storage.get<string>("figma-token")) ?? null
    if (!sealed) return null
    const [iv, data] = sealed.split(".")
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64url(iv) },
      await aesKey(this.env),
      fromB64url(data),
    )
    return new TextDecoder().decode(plain)
  }
  async figmaConnection(): Promise<{
    connected: boolean
    handle?: string
    since?: number
  }> {
    const who = await this.ctx.storage.get<{ handle: string; since: number }>("figma-user")
    return who && (await this.ctx.storage.get("figma-token"))
      ? { connected: true, ...who }
      : { connected: false }
  }
  async connectFigma(token: unknown): Promise<{ ok: true; handle: string } | { error: string }> {
    if (typeof token !== "string" || !FIGMA_TOKEN_RE.test(token.trim()))
      return { error: "figma-bad-token" }
    const r = await fetch(`${FIGMA_API}/me`, {
      headers: { "X-Figma-Token": token.trim() },
    }).catch(() => null)
    if (!r) return { error: "figma-unreachable" }
    if (r.status === 403 || r.status === 401) return { error: "figma-bad-token" }
    if (!r.ok) return { error: "figma-unreachable" }
    const me = (await r.json().catch(() => ({}))) as {
      handle?: string
      email?: string
    }
    const handle = String(me.handle || "Figma account").slice(0, 60)
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(this.env),
      encoder.encode(token.trim()),
    )
    await this.ctx.storage.put("figma-token", `${b64url(iv)}.${b64url(sealed)}`)
    await this.ctx.storage.put("figma-user", { handle, since: Date.now() })
    return { ok: true, handle }
  }
  async disconnectFigma(): Promise<void> {
    await this.ctx.storage.delete("figma-token")
    await this.ctx.storage.delete("figma-user")
  }
  // ---- AI Creatives connection (src/aicreatives.ts): the person's own studio key, sealed with TOKEN_KEY ----
  // The key stays through sign-out, like agent tokens, so an idle sign-out doesn't mean pasting it again. It is
  // never exported or backed up (CREDENTIAL_KEYS) and goes when the person disconnects or the seat changes hands.
  private async customApp(): Promise<CustomApp | null> {
    return (await this.ctx.storage.get<CustomApp>("app-custom")) ?? null
  }
  private async aicClientFor(): Promise<AicClient | { error: "aic-off" | "aic-not-connected" }> {
    const custom = await this.customApp()
    const origin = aicOrigin(this.env.AICREATIVES_API)
    if (!custom && !origin) return { error: "aic-off" }
    const sealed = (await this.ctx.storage.get<string>("aic-key")) ?? null
    if (!sealed) return { error: "aic-not-connected" }
    const [iv, data] = sealed.split(".")
    const plain = await crypto.subtle
      .decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await aesKey(this.env), fromB64url(data))
      .catch(() => null)
    if (!plain) return { error: "aic-not-connected" }
    const secret = new TextDecoder().decode(plain)
    // A custom app's token is optional; an empty one is stored as "-".
    if (custom) return customClient(custom.url, secret === "-" ? null : secret)
    return aicClient(origin!, secret, this.aicFetch(origin!))
  }
  // The studio's API is a Worker on the same account, so the live app calls it over a service binding. A loopback
  // origin (local development) always goes over the network.
  private aicFetch(origin: string) {
    const studio = this.env.AICREATIVES
    return studio && origin.startsWith("https:")
      ? (url: string, init?: RequestInit) => studio.fetch(url, init)
      : undefined
  }
  private async aicLink(): Promise<AicLink | null> {
    return (await this.ctx.storage.get<AicLink>("aic-link")) ?? null
  }
  async aicTemplates(): Promise<AicTemplate[]> {
    return (await this.ctx.storage.get<AicTemplate[]>("aic-templates")) ?? []
  }
  async aicStatus() {
    const configured = !!aicOrigin(this.env.AICREATIVES_API)
    const custom = await this.customApp()
    const link =
      (configured || custom) && (await this.ctx.storage.get("aic-key"))
        ? await this.aicLink()
        : null
    return {
      configured,
      connected: !!link,
      // Which app the connection belongs to. One design system is applied at a time.
      app: link ? (custom ? ("custom" as const) : ("aicreatives" as const)) : null,
      custom: link && custom ? { name: custom.name, host: custom.host, token: custom.token } : null,
      studio: aicOrigin(this.env.AICREATIVES_WEB) ?? "https://aicreatives.io",
      key: link ? { name: link.name, prefix: link.prefix, since: link.since } : null,
      canWrite: !!link?.scopes.includes("write"),
      project: link?.project ?? null,
      applied: link?.applied ?? null,
      // The studio's kit no longer matches what was applied here: a review is waiting.
      stale: !!(link?.applied && link.seen && link.seen.hash !== link.applied.hash),
      templates: (await this.aicTemplates()).length,
    }
  }
  async aicConnect(key: unknown) {
    const origin = aicOrigin(this.env.AICREATIVES_API)
    if (!origin) return { error: "aic-off" as const }
    if (typeof key !== "string" || !AIC_KEY_RE.test(key.trim()))
      return { error: "aic-bad-key" as const }
    if (await this.customApp()) return { error: "app-in-use" as const }
    const me = await aicClient(origin, key.trim(), this.aicFetch(origin)).me()
    if ("error" in me) return me
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(this.env),
      encoder.encode(key.trim()),
    )
    await this.ctx.storage.put("aic-key", `${b64url(iv)}.${b64url(sealed)}`)
    // Swapping keys (say, to one that can also record builds) keeps the record of what was applied here.
    const was = (await this.ctx.storage.get<AicLink>("aic-link")) ?? null
    const before = was?.prefix ? was : null // a custom app's record (no key prefix) doesn't carry over
    const link: AicLink = {
      name: me.name,
      prefix: me.prefix.slice(0, 16),
      scopes: me.scopes,
      since: Date.now(),
      project: before?.project ?? null,
      applied: before?.applied ?? null,
      seen: before?.seen ?? null,
    }
    await this.ctx.storage.put("aic-link", link)
    await this.track("aicreatives_connected")
    return this.aicStatus()
  }
  // Forgets the key. What the person already applied (lens text, Customize items, memories, templates) is theirs
  // and stays; templates can be removed separately.
  async aicDisconnect() {
    // The link stays without a key behind it only as the record of what was applied; a later key picks it up.
    await this.ctx.storage.delete(["aic-key", "app-custom"])
    return this.aicStatus()
  }
  // Connects a custom app: one https address that returns a workspace file, with an optional bearer token.
  // The file is read once here, so a wrong address or token fails now and not at review time.
  async aicConnectCustom(rawUrl: unknown, rawToken: unknown, allowLocal: boolean) {
    const url = customAppUrl(rawUrl, allowLocal)
    if (!url) return { error: "app-bad-url" as const }
    const token = typeof rawToken === "string" ? rawToken.trim() : ""
    if (token && !CUSTOM_TOKEN_RE.test(token)) return { error: "app-bad-token" as const }
    if ((await this.ctx.storage.get("aic-key")) && !(await this.customApp()))
      return { error: "app-in-use" as const }
    const me = await customClient(url, token || null).me()
    if ("error" in me)
      return { error: me.error === "aic-no-workspace" ? ("app-no-workspace" as const) : me.error }
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(this.env),
      encoder.encode(token || "-"),
    )
    const app: CustomApp = { url, host: new URL(url).host, name: me.name, token: !!token }
    await this.ctx.storage.put("aic-key", `${b64url(iv)}.${b64url(sealed)}`)
    await this.ctx.storage.put("app-custom", app)
    const link: AicLink = {
      name: me.name,
      prefix: "",
      scopes: ["read"],
      since: Date.now(),
      project: { id: CUSTOM_PROJECT, name: me.name },
      applied: null,
      seen: null,
    }
    await this.ctx.storage.put("aic-link", link)
    await this.track("aicreatives_connected")
    return this.aicStatus()
  }
  async aicRemoveTemplates() {
    await this.ctx.storage.delete("aic-templates")
    return this.aicStatus()
  }
  async aicProjects(): Promise<
    { projects: { id: string; name: string }[] } | { error: string; message?: string }
  > {
    const client = await this.aicClientFor()
    if ("error" in client) return { ...client, message: AIC_MESSAGES[client.error] }
    const projects = await client.projects()
    return "error" in projects
      ? { ...projects, message: AIC_MESSAGES[projects.error] }
      : { projects }
  }
  private async aicState(repo: string) {
    return {
      lenses: await this.getLenses(),
      items: (await this.getCustom()) as AicItem[],
      memories: (await this.readMemories())
        .filter((m) => m.repo === repo && m.status !== "forgotten")
        .map((m) => m.text),
      templates: await this.aicTemplates(),
    }
  }
  // Reads the kit and sets its proposals against what this person has. Writes only the project choice.
  async aicReview(project: unknown, repo: unknown) {
    const client = await this.aicClientFor()
    if ("error" in client) return client
    if (typeof project !== "string") return { error: "aic-not-found" as AicFail }
    const kit = await client.kit(project)
    if ("error" in kit) return kit
    const forRepo = typeof repo === "string" && REPO_RE.test(repo) ? repo : ""
    // Everything below is read after the studio answered, so it reflects the seat as it is now.
    const link = await this.aicLink()
    if (link) {
      link.project = kit.workspace.project
      link.seen = { hash: kit.hash, at: Date.now() }
      await this.ctx.storage.put("aic-link", link)
    }
    return {
      hash: kit.hash,
      project: kit.workspace.project,
      readiness: kit.readiness,
      repo: forRepo,
      applied: link?.applied ?? null,
      review: reviewWorkspace(kit.workspace, await this.aicState(forRepo)),
    }
  }
  // Applies exactly what the person ticked on the review they saw. If the kit changed since, nothing is written.
  async aicApply(project: unknown, hash: unknown, repo: unknown, choice: unknown) {
    const client = await this.aicClientFor()
    if ("error" in client) return client
    if (typeof project !== "string" || typeof hash !== "string")
      return { error: "aic-not-found" as AicFail }
    const c = (choice && typeof choice === "object" ? choice : {}) as Partial<AicChoice>
    const list = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 60) : []
    const wanted: AicChoice = {
      lenses: list(c.lenses),
      items: list(c.items),
      memories: list(c.memories),
      templates: list(c.templates),
    }
    const forRepo = typeof repo === "string" && REPO_RE.test(repo) ? repo : ""
    const kit = await client.kit(project)
    if ("error" in kit) return kit
    if (kit.hash !== hash) return { error: "aic-changed" as const }
    // No awaits on anything outside the seat from here on: read the state, plan and write in one go.
    const plan = planApply(kit.workspace, await this.aicState(forRepo), wanted)
    if ("error" in plan) return plan
    if (plan.counts.lenses && !(await this.saveLenses(plan.lenses)))
      return { error: "aic-too-many" as const }
    if (plan.counts.items && !(await this.saveCustom(plan.items)))
      return { error: "aic-too-many" as const }
    let memories = 0
    if (forRepo && plan.memories.length) {
      const all = await this.readMemories()
      for (const m of plan.memories) {
        all.unshift({
          id: crypto.randomUUID().slice(0, 12),
          repo: forRepo,
          text: m.text,
          topics: cleanTopics(m.topics),
          source: "manual",
          from: { id: null, title: "AI Creatives handoff" },
          status: "saved",
          createdAt: Date.now(),
          expiresAt: Date.now() + MEMORY_DAYS * 86_400_000,
        })
        memories++
      }
      await this.writeMemories(all)
    }
    if (plan.counts.templates) await this.ctx.storage.put("aic-templates", plan.templates)
    const counts = { ...plan.counts, memories }
    const link = await this.aicLink()
    if (link) {
      link.project = kit.workspace.project
      link.applied = { hash: kit.hash, at: Date.now(), counts, repo: forRepo }
      link.seen = { hash: kit.hash, at: Date.now() }
      await this.ctx.storage.put("aic-link", link)
    }
    await this.track("aicreatives_applied", kit.hash)
    return { applied: counts, status: await this.aicStatus() }
  }
  // Asks the studio for the kit's current hash (no file contents) at most once every five minutes.
  async aicCheck() {
    const link = await this.aicLink()
    if (!link?.project || !link.applied) return this.aicStatus()
    if (link.seen && Date.now() - link.seen.at < 5 * 60_000) return this.aicStatus()
    const client = await this.aicClientFor()
    if ("error" in client) return this.aicStatus()
    const now = await client.hash(link.project.id)
    const fresh = await this.aicLink()
    if (fresh && !("error" in now)) {
      fresh.seen = { hash: now.hash, at: Date.now() }
      await this.ctx.storage.put("aic-link", fresh)
    }
    return this.aicStatus()
  }
  // Records a preview of a build on the studio handoff that matches the applied kit, so the creative team sees
  // what was built. Only a link to this Replica's own preview page, and only on a handoff a person saved.
  async aicReport(url: unknown, repo: unknown, ownPreviews: string) {
    const client = await this.aicClientFor()
    if ("error" in client) return client
    const link = await this.aicLink()
    if (!link?.project || !link.applied) return { error: "aic-no-handoff" as const }
    if (typeof url !== "string" || url.length > 500 || !url.startsWith(ownPreviews))
      return { error: "aic-bad-link" as const }
    const handoffs = await client.handoffs(link.project.id)
    if ("error" in handoffs) return handoffs
    const match = handoffs.find((h) => h.hash === link.applied!.hash)
    if (!match) return { error: "aic-no-handoff" as const }
    const done = await client.recordBuild(match.id, {
      url,
      ...(typeof repo === "string" && REPO_RE.test(repo) ? { repository: repo } : {}),
      note: "Reported from Replica Copilot",
    })
    if ("error" in done) return done
    await this.track("aicreatives_build_reported", match.id)
    return { reported: true, handoff: match.id }
  }
  // Reads one frame by link through Figma's REST API: its outline and a PNG (JPEG if the PNG is too big).
  private async readFigmaFrame(link: string): Promise<
    | {
        url: string
        name: string
        structure: string
        regions: string[]
        outline: FigmaBox[]
        ratio: number
        mime: string
        data: string
      }
    | { error: string; status: number }
  > {
    const ref = parseFigmaLink(link)
    if (!ref) return { error: "figma-bad-link", status: 400 }
    const token = await this.figmaToken()
    if (!token) return { error: "figma-not-connected", status: 400 }
    const get = async (path: string) => {
      const r = await fetch(`${FIGMA_API}${path}`, {
        headers: { "X-Figma-Token": token },
      }).catch(() => null)
      if (!r) throw { error: "figma-unreachable", status: 502 }
      if (r.status === 401 || r.status === 403) throw { error: "figma-no-access", status: 403 }
      if (r.status === 404) throw { error: "figma-not-found", status: 404 }
      if (r.status === 429) throw { error: "figma-rate", status: 429 }
      if (!r.ok) throw { error: "figma-unreachable", status: 502 }
      return r.json() as Promise<Record<string, unknown>>
    }
    try {
      const ids = encodeURIComponent(ref.nodeId)
      const nodes = (await get(`/files/${ref.fileKey}/nodes?ids=${ids}&depth=5`)) as {
        nodes?: Record<string, { document?: FigmaNode } | null>
      }
      const doc = nodes.nodes?.[ref.nodeId]?.document
      if (!doc) return { error: "figma-not-found", status: 404 }
      if (!FIGMA_FRAME_TYPES.includes(String(doc.type)))
        return { error: "figma-not-frame", status: 400 }
      let mime = "image/png",
        data = ""
      for (const [format, scale] of [
        ["png", 1],
        ["png", 0.5],
        ["jpg", 0.5],
      ] as const) {
        const imgs = (await get(
          `/images/${ref.fileKey}?ids=${ids}&format=${format}&scale=${scale}`,
        )) as {
          images?: Record<string, string | null>
        }
        const src = imgs.images?.[ref.nodeId]
        if (!src || !/^https:\/\//.test(src)) return { error: "figma-no-image", status: 502 }
        const img = await fetch(src).catch(() => null)
        if (!img?.ok) return { error: "figma-no-image", status: 502 }
        const b64 = bytesToB64(new Uint8Array(await img.arrayBuffer()))
        if (b64.length <= FIGMA_IMAGE_MAX) {
          mime = format === "png" ? "image/png" : "image/jpeg"
          data = b64
          break
        }
      }
      if (!data) return { error: "figma-too-big", status: 413 }
      const regions = (doc.children ?? [])
        .filter((c) => c.visible !== false)
        .map((c) => String(c.name ?? "").slice(0, 60))
        .filter(Boolean)
        .slice(0, 12)
      return {
        url: ref.url,
        name: String(doc.name || "Figma frame")
          .replace(/[\u0000-\u001f]/g, "")
          .slice(0, 120),
        structure: figmaOutline(doc).join("\n").slice(0, 6000),
        ...figmaBoxes(doc),
        regions,
        mime,
        data,
      }
    } catch (e) {
      const err = e as { error?: string; status?: number }
      return {
        error: err.error ?? "figma-unreachable",
        status: err.status ?? 502,
      }
    }
  }
  async importFigmaLink(
    link: unknown,
  ): Promise<{ template: FigmaTemplate } | { error: string; status: number }> {
    if (typeof link !== "string") return { error: "figma-bad-link", status: 400 }
    const frame = await this.readFigmaFrame(link)
    if ("error" in frame) return frame
    const imageId = await this.putFigmaImage(frame.mime, frame.data)
    if (!imageId) return { error: "figma-too-big", status: 413 }
    const t = await this.addFigmaTemplate(
      { name: frame.name, url: frame.url, imageId, importedAt: Date.now() },
      "",
    )
    return {
      template: (await this.patchFigmaTemplate(t.id, (x) => {
        x.source = "link"
        x.structure = frame.structure
        x.regions = frame.regions
        x.outline = frame.outline
        x.outlineV = 2
        x.ratio = frame.ratio
        x.brief = templateBrief(x)
      })) as FigmaTemplate,
    }
  }
  // Import image: a screenshot or mock-up becomes a template; Copilot reads its layout from the picture. Add a source
  // also comes here, with the link (`from`), the repository (`fromRepo`) and the project's context for the brief in
  // `source`, which only the Worker's importSource passes: the public import-image route never sets it.
  async importImage(
    body: Record<string, unknown>,
    source: Record<string, unknown> = {},
  ): Promise<{ template: FigmaTemplate } | { error: string; status: number }> {
    const name = neutraliseFences(String(body.name ?? "").replace(/[\u0000-\u001f]/g, ""))
      .trim()
      .slice(0, 120)
    if (!name) return { error: "image-no-name", status: 400 }
    const imageId = await this.putFigmaImage(String(body.mime ?? ""), String(body.data ?? ""))
    if (!imageId) return { error: "image-bad", status: 400 }
    const { from, fromRepo, context } = sourceFields(source)
    const t = await this.addFigmaTemplate({ name, url: "", imageId, importedAt: Date.now() }, "")
    await this.track(from || fromRepo ? "source_added" : "image_imported", t.id)
    return {
      template: (await this.patchFigmaTemplate(t.id, (x) => {
        x.source = "image"
        x.brief = briefWithContext(
          `${name}: recreate the attached screen as closely as possible.`,
          context ?? "",
        )
        if (from) x.from = from
        if (fromRepo) x.fromRepo = fromRepo
      })) as FigmaTemplate,
    }
  }
  async getFigmaTemplate(id: string): Promise<FigmaTemplate | null> {
    return (await this.listFigmaTemplates()).find((t) => t.id === id) ?? null
  }
  private async patchFigmaTemplate(
    id: string,
    change: (t: FigmaTemplate) => void,
  ): Promise<FigmaTemplate | null> {
    const list = await this.listFigmaTemplates()
    const t = list.find((x) => x.id === id)
    if (!t) return null
    change(t)
    await this.ctx.storage.put("figma-templates", list)
    return t
  }
  async updateFigmaTemplate(
    id: string,
    input: unknown,
  ): Promise<FigmaTemplate | null | { error: string }> {
    const v = (input ?? {}) as {
      name?: unknown
      description?: unknown
      brief?: unknown
      regions?: unknown
    }
    const clean = (x: unknown, n: number) =>
      typeof x === "string"
        ? x
            .replace(/[\u0000-\u0008\u000b-\u001f]/g, "")
            .trim()
            .slice(0, n)
        : undefined
    // The name and description reach Copilot's brief: delimiter runs are neutralised, as on import.
    const name = detailText(v.name, 120)
    if (name !== undefined && !name) return { error: "bad-name" }
    return this.patchFigmaTemplate(id, (t) => {
      if (name) t.name = name
      const description = detailText(v.description, 600)
      if (description !== undefined) t.description = description
      if (Array.isArray(v.regions)) {
        t.regions = v.regions
          .map((r) => clean(r, 60))
          .filter((r): r is string => Boolean(r))
          .slice(0, 12)
        t.regionsEdited = true
      }
      // A brief someone wrote themselves, or an imported one, is kept; otherwise it follows the details.
      const brief = clean(v.brief, 3000)
      if (brief) t.briefEdited = true
      t.brief = briefAfterEdit(t, brief, () => templateBrief(t))
    })
  }
  // Re-reads the same link. Edits (name, description, brief, edited regions) and Copilot's screen are kept.
  async refreshFigmaTemplate(
    id: string,
  ): Promise<{ template: FigmaTemplate } | { error: string; status: number }> {
    const before = await this.getFigmaTemplate(id)
    if (!before) return { error: "not-found", status: 404 }
    const frame = await this.readFigmaFrame(before.url)
    if ("error" in frame) return frame
    const imageId = await this.putFigmaImage(frame.mime, frame.data)
    if (!imageId) return { error: "figma-too-big", status: 413 }
    const oldImage = before.imageId
    const t = (await this.patchFigmaTemplate(id, (x) => {
      x.imageId = imageId
      x.structure = frame.structure
      if (!x.regionsEdited) x.regions = frame.regions
      x.outline = frame.outline
      x.outlineV = 2
      x.ratio = frame.ratio
      x.refreshedAt = Date.now()
    })) as FigmaTemplate
    const sessions = await this.listSessions()
    if (!sessions.some((s) => s.figma === oldImage)) await this.dropFigmaImage(oldImage)
    return { template: t }
  }
  // Copilot builds the template's screen from the frame, or changes the current one; earlier screens are kept for undo.
  async changeFigmaTemplate(id: string, instruction: unknown): Promise<Response> {
    const t = await this.getFigmaTemplate(id)
    if (!t) return json(404, { error: "not-found" })
    const change = typeof instruction === "string" ? instruction.trim().slice(0, 1000) : ""
    if (t.screen && !change) return json(400, { error: "bad-change" })
    const token = await this.token()
    if (!token) return json(401, { error: "signed-out" })
    if (!(await this.takeAsk())) return json(429, { error: "capped" })
    const brief =
      (t.brief || templateBrief(t)) +
      defaultsPrompt(await this.getCustom()) +
      (await this.learningsPrompt())
    // Copilot also sees the design itself: the Figma frame's picture or the imported image.
    const image = await this.getFigmaImage(t.imageId)
    const reply = await this.copilotFetch(
      new Request("https://seat/screen", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brief: brief.slice(0, 7500),
          plan: null,
          ...(figmaFrameFor(t) ? { figma: figmaFrameFor(t) } : {}),
          ...(t.screen ? { current: t.screen, change } : change ? { change } : {}),
          ...(image ? { image } : {}),
        }),
      }),
      8080,
    )
    if (!reply.ok) return new Response(reply.body, reply)
    const screen = (await reply.json()) as Record<string, unknown>
    const saved = await this.patchFigmaTemplate(id, (x) => {
      if (x.screen)
        x.history = [
          {
            screen: x.screen,
            change: x.changes?.[0]?.text ?? "First screen",
            at: Date.now(),
          },
          ...(x.history ?? []),
        ].slice(0, 5)
      x.screen = screen
      x.changes = [
        {
          text:
            change ||
            (t.source === "image" ? "Built from the image" : "Built from the Figma frame"),
          at: Date.now(),
        },
        ...(x.changes ?? []),
      ].slice(0, 20)
    })
    await this.track("figma_template_changed", id)
    return json(200, { template: saved })
  }
  async undoFigmaTemplate(id: string): Promise<FigmaTemplate | null> {
    const t = await this.getFigmaTemplate(id)
    if (!t?.history?.length) return null
    return this.patchFigmaTemplate(id, (x) => {
      const [prev, ...rest] = x.history ?? []
      x.screen = prev.screen
      x.history = rest
      x.changes = [{ text: "Undid the last change", at: Date.now() }, ...(x.changes ?? [])].slice(
        0,
        20,
      )
    })
  }
  async deleteSession(id: string) {
    const gone = await this.ctx.storage.transaction(async (tx) => {
      const index = (await tx.get<SessionSummary[]>("sessions")) ?? []
      if (!index.some((session) => session.id === id)) return null
      const session = await tx.get<Session>(`session:${id}`)
      await tx.put(`deleted-session:${id}`, true)
      await tx.delete(`session:${id}`)
      await tx.put(
        "sessions",
        index.filter((item) => item.id !== id),
      )
      return { figma: session?.figma }
    })
    if (!gone) return false
    if (gone.figma) await this.dropFigmaImage(gone.figma.imageId)
    await this.track("prototype_deleted", id)
    return true
  }
  async getSession(id: string): Promise<Session | null> {
    return (await this.ctx.storage.get<Session>(`session:${id}`)) ?? null
  }

  // ---- Notifications ----
  // Best-effort: a notification can never break the build, draft, pull request or message that caused it.
  async addNote(input: {
    kind: NoteKind
    title: string
    text: string
    href: string | null
    project: { id: string; title: string } | null
    from?: string
    forwardId?: string
  }) {
    try {
      const notes = await this.notes()
      const href = input.href && input.href.length <= 500 ? input.href : null
      notes.unshift({
        ...input,
        id: crypto.randomUUID().slice(0, 12),
        at: Date.now(),
        read: false,
        archived: false,
        title: input.title.slice(0, 140),
        text: input.text.slice(0, 600),
        href,
        project: input.project
          ? {
              id: input.project.id.slice(0, 64),
              title: input.project.title.slice(0, 140),
            }
          : null,
      })
      const evicted = notes.slice(NOTE_LIMIT)
      await this.ctx.storage.put("notes", notes.slice(0, NOTE_LIMIT))
      const gone = evicted
        .map((n) => n.forwardId)
        .filter((x): x is string => Boolean(x))
        .map((id) => `fwd:${id}`)
      if (gone.length) await this.ctx.storage.delete(gone)
      // The note is saved; Slack and Teams hear about it afterwards, and a failure there changes nothing here.
      const sending = this.deliverNote(notes[0]).catch(() => {})
      const later = (this.ctx as { waitUntil?: (p: Promise<unknown>) => void }).waitUntil
      if (later) later.call(this.ctx, sending)
      else await sending
    } catch (error) {
      console.log("note: not saved", (error as Error)?.name ?? "error")
    }
  }
  private async notes(): Promise<Note[]> {
    const stored = await this.ctx.storage.get<Note[]>("notes")
    if (stored) return stored
    // First visit: earlier builds become notes, so the inbox doesn't start empty for people who already built things.
    const seeded: Note[] = []
    for (const summary of (await this.listSessions()).slice(0, 30)) {
      const session = await this.getSession(summary.id)
      if ((session as { screen?: unknown } | null)?.screen)
        seeded.push({
          id: crypto.randomUUID().slice(0, 12),
          kind: "build",
          title: "Build ready",
          text: `"${summary.title}" is ready to review and share.`,
          href: `#/s/${summary.id}`,
          project: { id: summary.id, title: summary.title },
          at: summary.updatedAt,
          read: true,
          archived: false,
        })
    }
    await this.ctx.storage.put("notes", seeded)
    return seeded
  }
  async listNotes() {
    const notes = await this.notes()
    const projects = new Map<string, { id: string; title: string; count: number; unread: number }>()
    for (const n of notes) {
      if (!n.project || n.archived) continue
      const p = projects.get(n.project.id) ?? {
        id: n.project.id,
        title: n.project.title,
        count: 0,
        unread: 0,
      }
      p.count++
      if (!n.read) p.unread++
      projects.set(n.project.id, p)
    }
    return {
      notes,
      projects: [...projects.values()],
      unread: notes.filter((n) => !n.read && !n.archived).length,
    }
  }
  async updateNotes(ids: string[], read?: boolean, archived?: boolean, remove = false) {
    let notes = await this.notes()
    const set = new Set(ids)
    if (remove) {
      // Only archived notes can be deleted; a deleted forward takes its pending item with it.
      const dropping = notes.filter((n) => set.has(n.id) && n.archived)
      notes = notes.filter((n) => !dropping.includes(n))
      const fwds = dropping
        .map((n) => n.forwardId)
        .filter((x): x is string => Boolean(x))
        .map((id) => `fwd:${id}`)
      if (fwds.length) await this.ctx.storage.delete(fwds)
    } else
      for (const n of notes)
        if (set.has(n.id)) {
          if (read !== undefined) n.read = read
          if (archived !== undefined) {
            n.archived = archived
            if (archived) n.read = true
          }
        }
    await this.ctx.storage.put("notes", notes)
    return this.listNotes()
  }
  // ---- Copilot in the inbox (src/inbox.ts; docs/project-rules.md, "Inbox and channels") ----
  // Copilot is told what one row shows and proposes next steps. Nothing is changed, forwarded or sent here: each
  // proposal comes back as data, and the app shows it as a button the person presses.
  private async inboxCopilot(
    path: "/inbox/ask" | "/inbox/tidy",
    body: Record<string, unknown>,
    repo: string | undefined,
    message: string,
  ): Promise<
    { ok: true; data: Record<string, unknown>; setup: TeamSetup } | { ok: false; reply: Response }
  > {
    const token = await this.token()
    if (!token) return { ok: false, reply: json(401, { error: "signed-out" }) }
    if (!(await this.takeAsk())) return { ok: false, reply: json(429, { error: "capped" }) }
    const setup = await this.teamSetup(repo, ["Product"], message)
    const reply = await this.copilotFetch(
      new Request(`https://seat${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...body,
          team: [setup.text, setup.use].filter(Boolean).join("\n\n"),
        }),
      }),
      8080,
    )
    if (!reply.ok) return { ok: false, reply: new Response(reply.body, reply) }
    const data = (await reply.json().catch(() => null)) as Record<string, unknown> | null
    return data
      ? { ok: true, data, setup }
      : { ok: false, reply: json(502, { error: "unreadable" }) }
  }
  private async linkedSession(n: Note) {
    const s = n.project ? await this.getSession(n.project.id) : null
    return s as (Session & { repo?: string }) | null
  }
  async askOnNote(id: string, ask: string): Promise<Response> {
    const question = ask.replace(/\s+/g, " ").trim().slice(0, 600)
    const note = (await this.notes()).find((n) => n.id === id)
    if (!note) return json(404, { error: "not-found" })
    if (!question) return json(400, { error: "bad-ask" })
    const linked = await this.linkedSession(note)
    const out = await this.inboxCopilot(
      "/inbox/ask",
      { item: noteFacts(note, linked), ask: question },
      linked?.repo,
      question,
    )
    if (!out.ok) return out.reply
    // The note may have changed while Copilot answered: proposals are checked against it as it is now.
    const now = (await this.notes()).find((n) => n.id === id)
    if (!now) return json(404, { error: "not-found" })
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "")
    return json(200, {
      id,
      reply: text(out.data.reply, 900),
      note: now.forwardId ? "" : text(out.data.note, 500),
      actions: cleanProposals(out.data.actions, now, question),
      setup: receiptOf(out.setup, out.data.applied),
    })
  }
  // One ask over the notifications the person is looking at: the newest TIDY_MAX of their own inbox. Ids that
  // aren't in the inbox are ignored, and Copilot only ever sees refs ([N1]…), never the ids.
  async tidyInbox(ids: string[]): Promise<Response> {
    const wanted = new Set(ids)
    const all = (await this.notes()).filter((n) => !n.archived)
    const mine = all.filter((n) => wanted.has(n.id))
    if (!mine.length) return json(400, { error: "nothing-to-tidy" })
    const sent = mine.slice(0, TIDY_MAX)
    const hints = superseded(all)
    const items = []
    for (const [i, n] of sent.entries())
      items.push({
        ref: `N${i + 1}`,
        facts: noteFacts(n, await this.linkedSession(n)),
        ...(hints.has(n.id) ? { hint: hints.get(n.id) } : {}),
      })
    const out = await this.inboxCopilot("/inbox/tidy", { items }, undefined, "")
    if (!out.ok) return out.reply
    const still = new Set((await this.notes()).filter((n) => !n.archived).map((n) => n.id))
    return json(200, {
      summary: typeof out.data.summary === "string" ? out.data.summary.trim().slice(0, 200) : "",
      lines: cleanTidy(out.data.lines, sent).filter((l) => still.has(l.id)),
      sent: sent.length,
      total: mine.length,
      setup: receiptOf(out.setup, out.data.applied),
    })
  }
  // The person's ticks, applied in one go. Only archive and mark read happen here (forwarding is always its own
  // dialog), only to notes in this inbox, and the earlier state is kept so the batch can be undone.
  async applyTidy(lines: unknown) {
    const wanted = new Map<string, "archive" | "read">()
    for (const l of Array.isArray(lines) ? lines.slice(0, 200) : []) {
      const { id, do: what } = (l ?? {}) as { id?: unknown; do?: unknown }
      if (typeof id === "string" && (what === "archive" || what === "read")) wanted.set(id, what)
    }
    const notes = await this.notes()
    const before: { id: string; read: boolean; archived: boolean }[] = []
    let archived = 0
    for (const n of notes) {
      const what = wanted.get(n.id)
      if (!what || n.archived || (what === "read" && n.read)) continue
      before.push({ id: n.id, read: n.read, archived: n.archived })
      if (what === "archive") ((n.archived = true), archived++)
      n.read = true
    }
    if (!before.length)
      return { applied: 0, archived: 0, read: 0, undo: null, ...(await this.listNotes()) }
    const undo = crypto.randomUUID().slice(0, 12)
    await this.ctx.storage.put("notes", notes)
    await this.ctx.storage.put("tidy-undo", { token: undo, at: Date.now(), before })
    return {
      applied: before.length,
      archived,
      read: before.length - archived,
      undo,
      ...(await this.listNotes()),
    }
  }
  async undoTidy(token: string) {
    const kept = await this.ctx.storage.get<{
      token: string
      before: { id: string; read: boolean; archived: boolean }[]
    }>("tidy-undo")
    if (!kept || kept.token !== token) return { error: "nothing-to-undo" }
    const was = new Map(kept.before.map((b) => [b.id, b]))
    const notes = await this.notes()
    let restored = 0
    for (const n of notes) {
      const b = was.get(n.id)
      if (!b) continue
      n.read = b.read
      n.archived = b.archived
      restored++
    }
    await this.ctx.storage.put("notes", notes)
    await this.ctx.storage.delete("tidy-undo")
    return { restored, ...(await this.listNotes()) }
  }

  // ---- Notification channels: Slack and Microsoft Teams webhooks (src/inbox.ts; same rules) ----
  // The address is a secret: sealed with TOKEN_KEY like the Figma token, never returned and never logged. What the
  // person sees afterwards is its host and last 4 characters.
  private async seal(text: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(this.env),
      encoder.encode(text),
    )
    return `${b64url(iv)}.${b64url(sealed)}`
  }
  private async unseal(sealed: string) {
    const [iv, data] = sealed.split(".")
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64url(iv) },
      await aesKey(this.env),
      fromB64url(data),
    )
    return new TextDecoder().decode(plain)
  }
  private async channels(): Promise<Partial<Record<ChannelType, ChannelMeta>>> {
    return (await this.ctx.storage.get("note-channels")) ?? {}
  }
  async listChannels() {
    const all = await this.channels()
    return { slack: channelView(all.slack), teams: channelView(all.teams) }
  }
  // A new address, or new kinds for the one already saved.
  async saveChannel(type: ChannelType, url: unknown, kinds: unknown, base: string) {
    const all = await this.channels()
    if (typeof url === "string" && url.trim()) {
      const checked = channelUrl(type, url)
      if ("error" in checked) return checked
      await this.ctx.storage.put(`channel-${type}`, await this.seal(checked.url))
      all[type] = {
        host: checked.host,
        tail: checked.tail,
        kinds: cleanKinds(kinds),
        base,
        since: Date.now(),
      }
    } else if (all[type]) all[type] = { ...all[type]!, kinds: cleanKinds(kinds), base }
    else return { error: "bad-url" }
    await this.ctx.storage.put("note-channels", all)
    return this.listChannels()
  }
  async removeChannel(type: ChannelType) {
    const all = await this.channels()
    delete all[type]
    await this.ctx.storage.delete(`channel-${type}`)
    await this.ctx.storage.put("note-channels", all)
    return this.listChannels()
  }
  // The only place a webhook is called. Tests replace this with a stand-in; nothing else reaches the network.
  channelFetch(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, init)
  }
  // One POST: no redirects followed, 4 seconds at most. Returns a short reason on failure, never the address.
  private async postToChannel(type: ChannelType, message: Outgoing): Promise<string | null> {
    try {
      const sealed = await this.ctx.storage.get<string>(`channel-${type}`)
      if (!sealed) return "not-set"
      const checked = channelUrl(type, await this.unseal(sealed))
      if ("error" in checked) return "not-allowed"
      const r = await this.channelFetch(checked.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(channelPayload(type, message)),
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
      })
      if (r.status >= 300 && r.status < 400) return "redirect"
      return r.ok ? null : `status-${r.status}`
    } catch (error) {
      return (error as Error)?.name === "TimeoutError" ? "timeout" : "unreachable"
    }
  }
  private async recordDeliveries(results: [ChannelType, string | null][]) {
    if (!results.length) return
    const all = await this.channels()
    for (const [type, failed] of results) {
      const m = all[type]
      if (!m) continue
      if (failed) m.lastFail = { at: Date.now(), reason: failed }
      else ((m.lastOk = Date.now()), delete m.lastFail)
    }
    await this.ctx.storage.put("note-channels", all)
  }
  // What goes out is the row's title, its project name and a link back. Never the text line, which can quote a
  // brief or a teammate's message. A forward links to the inbox, not to what was forwarded.
  private async deliverNote(note: Note) {
    const all = await this.channels()
    const results: [ChannelType, string | null][] = []
    await Promise.all(
      CHANNEL_TYPES.map(async (type) => {
        const m = all[type]
        if (!m || !(m.kinds as string[]).includes(note.kind)) return
        results.push([
          type,
          await this.postToChannel(type, {
            title: note.title,
            project: note.project?.title ?? "",
            link: linkBack(m.base, note.kind === "forward" ? null : note.href),
          }),
        ])
      }),
    )
    await this.recordDeliveries(results)
  }
  async testChannel(type: ChannelType, base: string) {
    if (!(await this.channels())[type]) return { error: "not-set" }
    const hour = Math.floor(Date.now() / 3600_000)
    const used = (await this.ctx.storage.get<{ hour: number; n: number }>("channel-tests")) ?? {
      hour,
      n: 0,
    }
    const count = used.hour === hour ? used.n : 0
    if (count >= 10) return { error: "rate" }
    await this.ctx.storage.put("channel-tests", { hour, n: count + 1 })
    const failed = await this.postToChannel(type, {
      title: "Test message from Replica",
      project: "",
      link: linkBack(base, "#/settings/channels"),
    })
    await this.recordDeliveries([[type, failed]])
    return failed ? { error: failed, ...(await this.listChannels()) } : await this.listChannels()
  }

  // Forwards arrive as pending items, under the recipient's own limits: 50 waiting, 10 a day from one sender, 60 KB each.
  async receiveForward(
    from: string,
    item: {
      title: string
      text: string
      href: string | null
      preview: unknown
      doc: ForwardDoc | null
    },
  ): Promise<"ok" | "blocked" | "full"> {
    const blocked = (await this.ctx.storage.get<string[]>("blocked-senders")) ?? []
    if (blocked.includes(from.toLowerCase())) return "blocked"
    const waiting = await this.ctx.storage.list({ prefix: "fwd:" })
    if (waiting.size >= 50) return "full"
    const day = Math.floor(Date.now() / 86_400_000)
    const counts = (await this.ctx.storage.get<{
      day: number
      by: Record<string, number>
    }>("forward-counts")) ?? { day, by: {} }
    const by = counts.day === day ? counts.by : {}
    if ((by[from.toLowerCase()] ?? 0) >= 10) return "full"
    const id = crypto.randomUUID().slice(0, 16)
    const record = {
      id,
      from,
      at: Date.now(),
      title: item.title.slice(0, 140),
      preview: item.preview ?? null,
      doc: item.doc,
    }
    if (JSON.stringify(record).length > 60_000) return "full"
    await this.ctx.storage.put(`fwd:${id}`, record)
    await this.ctx.storage.put("forward-counts", {
      day,
      by: { ...by, [from.toLowerCase()]: (by[from.toLowerCase()] ?? 0) + 1 },
    })
    await this.addNote({
      kind: "forward",
      title: `@${from} forwarded: ${item.title}`,
      text: item.text,
      href: item.href,
      project: null,
      from,
      forwardId: id,
    })
    return "ok"
  }
  async getForward(id: string) {
    return (
      (await this.ctx.storage.get<{
        id: string
        from: string
        at: number
        title: string
        preview: unknown
        doc: ForwardDoc | null
      }>(`fwd:${id}`)) ?? null
    )
  }
  async saveForwardDoc(id: string): Promise<{ docId: string } | { error: string }> {
    const item = await this.getForward(id)
    if (!item?.doc) return { error: "not-found" }
    const copy = await this.saveDoc({
      kind: item.doc.kind,
      title: `${item.doc.title} (from @${item.from})`.slice(0, 120),
      sections: item.doc.sections,
      source: "",
      names: item.doc.names ?? {},
      removed: item.doc.names ? PRD.map((p) => p.key).filter((k) => !(k in item.doc!.names!)) : [],
    })
    return copy ? { docId: copy.id } : { error: "full" }
  }
  async blockForwardSender(id: string) {
    const item = await this.getForward(id)
    if (!item) return { blocked: null }
    const blocked = (await this.ctx.storage.get<string[]>("blocked-senders")) ?? []
    if (!blocked.includes(item.from.toLowerCase()))
      await this.ctx.storage.put(
        "blocked-senders",
        [...blocked, item.from.toLowerCase()].slice(-200),
      )
    return { blocked: item.from }
  }
  // What a forward carries: a link the recipient can open (a view-only preview or the pull request), or a PRD copy.
  async prepareForward(
    id: string,
    _appBase: string,
  ): Promise<
    | {
        title: string
        text: string
        href: string | null
        preview?: unknown
        doc?: ForwardDoc
      }
    | { error: string }
  > {
    const note = (await this.notes()).find((n) => n.id === id)
    if (!note) return { error: "not-found" }
    const hour = Math.floor(Date.now() / 3_600_000)
    const used = (await this.ctx.storage.get<{ hour: number; n: number }>("forwards")) ?? {
      hour,
      n: 0,
    }
    const count = used.hour === hour ? used.n : 0
    if (count >= 30) return { error: "rate" }
    await this.ctx.storage.put("forwards", { hour, n: count + 1 })
    const href: string | null = /^https:\/\/github\.com\//.test(note.href ?? "") ? note.href : null
    // Only the PRD's title, kind and sections travel: never the source notes, uploaded text or file name.
    let doc: ForwardDoc | undefined
    if (note.kind === "prd" && note.project) {
      const full = await this.getDoc(note.project.id)
      if (full) doc = forwardDoc(full)
    }
    let preview: unknown
    if (!href && note.project && note.kind !== "prd") {
      const session = await this.getSession(note.project.id)
      const screen = (session as { screen?: unknown } | null)?.screen
      if (session && screen) {
        const planned = [...session.messages].reverse().find((m) => m.plan)?.plan
        preview = {
          built: true,
          title: session.title,
          items: planned?.willBuild ?? [],
          branch: `copilot/${session.id.slice(0, 8)}`,
          screen,
        }
      }
    }
    const title = note.project ? note.project.title : note.title
    return {
      title,
      text: note.text,
      href,
      ...(preview ? { preview } : {}),
      ...(doc ? { doc } : {}),
    }
  }

  async listDocs(): Promise<DocSummary[]> {
    return (await this.ctx.storage.get<DocSummary[]>("docs")) ?? []
  }
  async getDoc(id: string): Promise<Doc | null> {
    return (await this.ctx.storage.get<Doc>(`doc:${id}`)) ?? null
  }
  async putDoc(doc: Doc) {
    doc.updatedAt = Date.now()
    await this.ctx.storage.put(`doc:${doc.id}`, doc)
    const index = (await this.listDocs()).filter((d) => d.id !== doc.id)
    await this.ctx.storage.put("docs", [
      {
        id: doc.id,
        title: doc.title,
        kind: doc.kind,
        updatedAt: doc.updatedAt,
        sessionId: doc.sessionId ?? null,
        project: doc.project ?? "",
        archived: Boolean(doc.archived),
        reviews: (doc.reviews ?? []).slice(-5),
      },
      ...index,
    ])
  }
  // Create or update. Unknown sections are dropped; everything is length-capped.
  async saveDoc(input: Record<string, unknown>): Promise<Doc | null> {
    const id =
      typeof input.id === "string" && /^[\w-]{8,64}$/.test(input.id)
        ? input.id
        : crypto.randomUUID()
    const existing = await this.getDoc(id)
    if (!existing && (await this.listDocs()).length >= DOC_LIMIT) return null
    const title =
      typeof input.title === "string" ? input.title.trim().slice(0, 120) : existing?.title
    const sections: Record<string, string> = { ...(existing?.sections ?? {}) }
    if (input.sections && typeof input.sections === "object") {
      for (const [k, v] of Object.entries(input.sections as Record<string, unknown>))
        if (PRD.some((p) => p.key === k) && typeof v === "string")
          sections[k] = v.slice(0, DOC_SECTION_MAX)
    }
    const source =
      typeof input.source === "string"
        ? input.source.slice(0, DOC_SOURCE_MAX)
        : (existing?.source ?? "")
    const doc: Doc = {
      id,
      kind: input.kind === "upload" || existing?.kind === "upload" ? "upload" : "prd",
      title: title || "Untitled spec",
      sections,
      source,
      fileName:
        typeof input.fileName === "string" ? input.fileName.slice(0, 120) : existing?.fileName,
      sessionId: existing?.sessionId,
      project:
        typeof input.project === "string"
          ? input.project.replace(/\s+/g, " ").trim().slice(0, 60)
          : (existing?.project ?? ""),
      archived: typeof input.archived === "boolean" ? input.archived : Boolean(existing?.archived),
      reviews: existing?.reviews ?? [],
      names:
        input.names && typeof input.names === "object"
          ? cleanNames(input.names as Record<string, unknown>)
          : (existing?.names ?? {}),
      removed: Array.isArray(input.removed)
        ? PRD.map((p) => p.key).filter((k) => (input.removed as unknown[]).includes(k))
        : (existing?.removed ?? []),
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    }
    await this.putDoc(doc)
    if (!existing) await this.track("spec_created", doc.id)
    return doc
  }
  // A spec sent for review: only its title, kind and sections travel (never notes or uploaded text); 30 forwards an hour.
  async specForReview(
    id: string,
    to: string,
  ): Promise<{ doc: ForwardDoc; title: string } | { error: string }> {
    const doc = await this.getDoc(id)
    if (!doc) return { error: "not-found" }
    const hour = Math.floor(Date.now() / 3_600_000)
    const used = (await this.ctx.storage.get<{ hour: number; n: number }>("forwards")) ?? {
      hour,
      n: 0,
    }
    const count = used.hour === hour ? used.n : 0
    if (count >= 30) return { error: "rate" }
    await this.ctx.storage.put("forwards", { hour, n: count + 1 })
    return { doc: forwardDoc(doc), title: doc.title }
  }
  async markReviewSent(id: string, to: string) {
    const doc = await this.getDoc(id)
    if (!doc) return
    doc.reviews = [...(doc.reviews ?? []), { to, at: Date.now() }].slice(-10)
    await this.putDoc(doc)
    await this.track("spec_forwarded", id)
  }
  async deleteDoc(id: string) {
    if (!(await this.getDoc(id))) return false
    await this.ctx.storage.delete(`doc:${id}`)
    await this.ctx.storage.put(
      "docs",
      (await this.listDocs()).filter((d) => d.id !== id),
    )
    return true
  }
  // Copilot drafts the empty sections (or rewrites one) from the notes, the uploaded text and what's already written.
  async draftDoc(id: string, only: string | null, lenses: string[]): Promise<Response> {
    const before = await this.getDoc(id)
    if (!before) return json(404, { error: "not-found" })
    if (only && !PRD.some((p) => p.key === only)) return json(400, { error: "bad-section" })
    const token = await this.token()
    if (!token) return json(401, { error: "signed-out" })
    if (!(await this.takeAsk())) return json(429, { error: "capped" })
    const linked = before.sessionId
      ? await this.ctx.storage.get<Session>(`session:${before.sessionId}`)
      : null
    const extra = (
      defaultsPrompt(await this.getCustom()) +
      (await this.learningsPrompt()) +
      (await this.memoriesPrompt((linked as { repo?: string } | null)?.repo))
    ).slice(0, 2400)
    const team =
      lensPrompt(await this.getLenses(), lenses.length ? lenses : ["Product"]).slice(
        0,
        4000 - extra.length,
      ) + extra
    const reply = await this.copilotFetch(
      new Request("https://seat/prd", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: before.title,
          source: before.source,
          sections: before.sections,
          only,
          template: docTemplate(before),
          team,
        }),
      }),
      8080,
    )
    if (!reply.ok) return new Response(reply.body, reply)
    const { sections } = (await reply.json()) as {
      sections: Record<string, string>
    }
    // Copilot takes a while: merge into the document as it is now, so edits and links made meanwhile survive.
    const latest = await this.getDoc(id)
    if (!latest) return json(404, { error: "not-found" })
    const doc = latest
    for (const [k, v] of Object.entries(sections ?? {})) {
      if (!PRD.some((p) => p.key === k) || doc.removed?.includes(k) || typeof v !== "string")
        continue
      if (only && k === only && (doc.sections[k] ?? "") !== (before.sections[k] ?? ""))
        return json(409, { error: "stale-draft" })
      if (only ? k === only : !(doc.sections[k] ?? "").trim())
        doc.sections[k] = v.slice(0, DOC_SECTION_MAX)
    }
    await this.putDoc(doc)
    await this.track("spec_drafted", id)
    await this.addNote({
      kind: "prd",
      title: only ? "Copilot rewrote a spec section" : "Copilot drafted your spec",
      text: only
        ? `"${PRD.find((p) => p.key === only)?.title}" in ${doc.title}.`
        : `Empty sections of ${doc.title} are filled in. Review and edit them.`,
      href: `#/docs/${doc.id}`,
      project: { id: doc.id, title: doc.title },
    })
    return json(200, doc)
  }

  // Create a prototype from a template that already has Copilot's screen: a new conversation that starts built,
  // showing that screen, with no planning questions and no rebuild. Its next step is asking for changes.
  // It is built from the start, so it never falls back to the template (docs/prototype-integrity.md).
  async startFromTemplate(id: string, repo: unknown) {
    const t = (await this.listFigmaTemplates()).find((x) => x.id === id)
    if (!t) return { error: "not-found", status: 404 }
    if (!t.screen) return { error: "not-built", status: 409 }
    const now = Date.now()
    const frame = figmaFrameFor(t)
    const session: Session = {
      id: crypto.randomUUID(),
      title: t.name,
      updatedAt: now,
      messages: [
        { role: "user", text: t.brief },
        {
          role: "copilot",
          text: `This prototype starts from the template "${t.name}", with its screen already built. Tell me what to change.`,
          plan: {
            willBuild: [`The ${t.name} screen, as built in its template`],
            wontTouch: [],
            productPoints: [],
            scopeClear: true,
          },
        },
      ],
      screen: structuredClone(t.screen),
      builtAt: now,
      figma: { name: t.name, url: t.url, imageId: t.imageId, importedAt: t.importedAt },
    }
    if (frame) (session as { figmaFrame?: unknown }).figmaFrame = frame
    if (typeof repo === "string" && REPO_RE.test(repo)) (session as { repo?: string }).repo = repo
    if (!(await this.saveSession(session, 0))) return { error: "not-saved", status: 500 } // 0: a new conversation
    await this.track("prototype_built", session.id)
    return { sessionId: session.id }
  }

  async setSessionPr(id: string, pr: { repo: string; url: string; number: number }) {
    const session = await this.getSession(id)
    if (!session) return
    ;(session as { pr?: unknown }).pr = pr
    await this.saveSession(session)
  }

  private async saveSession(session: Session, loadedCount?: number) {
    return this.ctx.storage.transaction(async (tx) => {
      if (await tx.get(`deleted-session:${session.id}`)) return false
      const stored = await tx.get<Session>(`session:${session.id}`)
      if (!stored && loadedCount !== 0) return false

      const next = stored ?? structuredClone(session)
      if (stored && loadedCount !== undefined) {
        next.messages.push(...session.messages.slice(loadedCount))
        const mine = session as unknown as Record<string, unknown>
        const theirs = next as unknown as Record<string, unknown>
        // A slower request that loaded an older build must not put that build back.
        const newer = (session.builtAt ?? 0) > (stored.builtAt ?? 0)
        for (const key of ["title", ...KEPT_SESSION_FIELDS]) {
          if (
            mine[key] != null &&
            (theirs[key] == null ||
              key === "title" ||
              (newer && ["screen", "builtAt", "buildSetup"].includes(key)))
          )
            theirs[key] = mine[key]
        }
      } else if (stored && session.pr) {
        next.pr = session.pr
      }
      next.updatedAt = Date.now()
      const all = (await tx.get<SessionSummary[]>("sessions")) ?? []
      const prev = all.find((item) => item.id === next.id)
      const index = all.filter((item) => item.id !== next.id)
      const extra = next as { figma?: FigmaRef; template?: string }
      index.unshift({
        id: next.id,
        title: next.title,
        updatedAt: next.updatedAt,
        project: prev?.project ?? "",
        archived: Boolean(prev?.archived),
        ...(extra.figma ? { figma: extra.figma.imageId } : {}),
        ...(extra.template ? { template: extra.template } : {}),
      })
      await tx.put({ [`session:${next.id}`]: next, sessions: index })
      return true
    })
  }

  // Sender side: at most FEEDBACK_PER_HOUR notes an hour per person.
  async takeFeedbackSlot(): Promise<boolean> {
    const now = Date.now()
    const recent = ((await this.ctx.storage.get<number[]>("feedback-sent")) ?? []).filter(
      (t) => t > now - 3600_000,
    )
    if (recent.length >= FEEDBACK_PER_HOUR) return false
    recent.push(now)
    await this.ctx.storage.put("feedback-sent", recent)
    return true
  }
  // Inbox side: one key per note, keyed by time so the newest are read with a bounded, reversed list.
  // Limits: FEEDBACK_KEPT_PER_LOGIN per sender (a busy sender only drops their own oldest notes, via a small
  // per-sender index) and FEEDBACK_KEPT_TOTAL overall (oldest go first). A count avoids listing to find the size.
  async saveFeedback(item: FeedbackNote) {
    const owner = encodeURIComponent(item.login.toLowerCase())
    const key = `fb:${String(item.at).padStart(15, "0")}:${crypto.randomUUID()}`
    const index = (await this.ctx.storage.get<string[]>(`fbi:${owner}`)) ?? []
    let count = ((await this.ctx.storage.get<number>("fb-count")) ?? 0) + 1
    index.push(key)
    await this.ctx.storage.put({ [key]: item })
    while (index.length > FEEDBACK_KEPT_PER_LOGIN)
      if (await this.ctx.storage.delete(index.shift()!)) count--
    if (count > FEEDBACK_KEPT_TOTAL) {
      const oldest = await this.ctx.storage.list({
        prefix: "fb:",
        limit: count - FEEDBACK_KEPT_TOTAL,
      })
      count -= await this.ctx.storage.delete([...oldest.keys()])
    }
    await this.ctx.storage.put({ [`fbi:${owner}`]: index, "fb-count": count })
  }
  async listFeedback(): Promise<FeedbackNote[]> {
    const newest = await this.ctx.storage.list<FeedbackNote>({
      prefix: "fb:",
      reverse: true,
      limit: 200,
    })
    return [...newest.values()]
  }
  async checkCopilot(): Promise<{
    ok: boolean
    reason?: string
    models?: number
  }> {
    const token = await this.token()
    if (!token) return { ok: false, reason: "signed-out" }
    try {
      const reply = await this.copilotFetch(new Request("https://seat/check"), 8080)
      return reply.ok
        ? ((await reply.json()) as {
            ok: boolean
            reason?: string
            models?: number
          })
        : { ok: false, reason: "unavailable" }
    } catch {
      return { ok: false, reason: "unavailable" }
    }
  }
  // Whether a repository exists for this person, and what they may do there (GitHub includes permissions for the
  // signed-in user), so Share only offers GitHub links that will open.
  async repoInfo(repo: string): Promise<{
    exists: boolean
    error?: string
    url?: string
    hasIssues?: boolean
    admin?: boolean
    push?: boolean
    private?: boolean
  }> {
    const token = await this.token()
    if (!token) return { exists: false, error: "signed-out" }
    if (!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(repo)) return { exists: false, error: "bad-repo" }
    const r = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "user-agent": "replica-copilot-poc",
        "x-github-api-version": "2022-11-28",
      },
    })
    if (r.status === 404) return { exists: false, error: "not-found" }
    if (r.status === 401) return { exists: false, error: "signed-out" }
    if (!r.ok)
      return {
        exists: false,
        error: r.status === 403 || r.status === 429 ? "rate-limited" : "unavailable",
      }
    const b = (await r.json()) as {
      html_url?: string
      has_issues?: boolean
      private?: boolean
      permissions?: { admin?: boolean; push?: boolean }
    }
    return {
      exists: true,
      url: b.html_url,
      hasIssues: b.has_issues !== false,
      admin: Boolean(b.permissions?.admin),
      push: Boolean(b.permissions?.push),
      private: Boolean(b.private),
    }
  }

  // Context for the + menu: a repository's files (@) or its issues and pull requests (#), names and titles only. Add a
  // source's Folder field asks for `folders`: the same tree, folders only.
  async repoContext(
    repo: string,
    kind: string,
    q: string,
  ): Promise<{ items: { label: string; detail: string }[]; error?: string }> {
    const token = await this.token()
    if (!token) return { items: [], error: "signed-out" }
    if (!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(repo)) return { items: [], error: "bad-repo" }
    const query = q
      .replace(/[^\w./ #-]/g, "")
      .trim()
      .slice(0, 80)
      .toLowerCase()
    const headers = {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "replica-copilot-poc",
      "x-github-api-version": "2022-11-28",
    }
    const api =
      kind === "files" || kind === "folders"
        ? `https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`
        : query
          ? `https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${repo} ${query.replace(/^#/, "")}`)}&per_page=20`
          : `https://api.github.com/repos/${repo}/issues?state=all&per_page=30`
    const r = await fetch(api, { headers })
    if (!r.ok)
      return {
        items: [],
        error:
          r.status === 404
            ? "not-found"
            : r.status === 403 || r.status === 429
              ? "rate-limited"
              : "unavailable",
      }
    const body = (await r.json()) as
      { tree?: { path?: unknown; type?: unknown }[]; items?: unknown[] } | unknown[]
    if (kind === "folders")
      return { items: folderSuggestions((body as { tree?: unknown }).tree, query) }
    if (kind === "files") {
      const tree = (
        Array.isArray((body as { tree?: unknown[] }).tree)
          ? (body as { tree: { path?: unknown; type?: unknown }[] }).tree
          : []
      ).filter(
        (t) => typeof t.path === "string" && !/(^|\/)(node_modules|\.git)\//.test(t.path as string),
      )
      const items = tree
        .filter((t) => !query || (t.path as string).toLowerCase().includes(query))
        .slice(0, 30)
        .map((t) => ({
          label: (t.path as string).slice(0, 200),
          detail: t.type === "tree" ? "folder" : "file",
        }))
      return { items }
    }
    const list = (Array.isArray(body) ? body : ((body as { items?: unknown[] }).items ?? [])) as {
      number?: unknown
      title?: unknown
      pull_request?: unknown
      state?: unknown
    }[]
    return {
      items: list
        .filter((x) => typeof x.number === "number" && typeof x.title === "string")
        .slice(0, 30)
        .map((x) => ({
          label: `#${x.number} ${(x.title as string).slice(0, 140)}`,
          detail: `${x.pull_request ? "pull request" : "issue"} · ${x.state === "closed" ? "closed" : "open"}`,
        })),
    }
  }
  // Add a source: what a public repository folder says about a project (source-repo.ts readRepoSource, with this
  // seat's token).
  async readRepoSource(
    repo: string,
    folder: string,
    opts: { ref?: string; wantPicture: boolean } = { wantPicture: true },
  ): Promise<
    | { context: string; picture?: { mime: string; data: string }; homepage?: string }
    | { error: string; status: number }
  > {
    return readRepoSource(repo, folder, opts, {
      fetch: (input, init) => fetch(input, init),
      token: () => this.token(),
      fences: neutraliseFences,
      homepage: (raw) => repoHomepage(raw)?.url,
      toBase64: bytesToB64,
    })
  }
  async listRepos(q: string): Promise<{
    repos: { name: string; description: string }[]
    error?: string
  }> {
    const token = await this.token()
    if (!token) return { repos: [], error: "signed-out" }
    const query = q
      .replace(/[^\w./ -]/g, "")
      .trim()
      .slice(0, 80)
    const api = query
      ? `https://api.github.com/search/repositories?q=${encodeURIComponent(`${query} in:name`)}&per_page=20`
      : "https://api.github.com/user/repos?per_page=30&sort=pushed"
    const r = await fetch(api, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "user-agent": "replica-copilot-poc",
        "x-github-api-version": "2022-11-28",
      },
    })
    if (!r.ok)
      return {
        repos: [],
        error:
          r.status === 401
            ? "signed-out"
            : r.status === 403 || r.status === 429
              ? "rate-limited"
              : "unavailable",
      }
    const body = (await r.json()) as unknown
    const items = (query ? (body as { items?: unknown[] }).items : body) ?? []
    const repos = (Array.isArray(items) ? items : [])
      .slice(0, 30)
      .map((x) => x as { full_name?: unknown; description?: unknown })
      .filter(
        (x) =>
          typeof x.full_name === "string" && /^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(x.full_name),
      )
      .map((x) => ({
        name: x.full_name as string,
        description: typeof x.description === "string" ? x.description.slice(0, 120) : "",
      }))
    return { repos }
  }
  // ---------- agent access (MCP) tokens: stored as SHA-256 hashes, at most five ----------
  async listAgentTokens(): Promise<(Omit<AgentToken, "hash"> & { expires: number })[]> {
    return ((await this.ctx.storage.get<AgentToken[]>("agent-tokens")) ?? []).map(
      ({ hash: _h, ...t }) => ({
        ...t,
        expires: t.created + AGENT_TOKEN_DAYS * 86_400_000,
      }),
    )
  }
  async createAgentToken(
    name: string,
    hash: string,
    purpose: TokenPurpose = "mcp",
  ): Promise<Omit<AgentToken, "hash"> | null> {
    // One connector token at a time: a new one replaces the old.
    const tokens = ((await this.ctx.storage.get<AgentToken[]>("agent-tokens")) ?? []).filter(
      (t) => purpose !== "local" || t.purpose !== "local",
    )
    if (tokens.length >= 5) return null
    const owner = await this.ctx.storage.get<number>("github-id")
    if (owner === undefined) return null
    const record: AgentToken = {
      id: crypto.randomUUID().slice(0, 8),
      name,
      hash,
      created: Date.now(),
      lastUsed: null,
      owner,
      purpose,
    }
    await this.ctx.storage.put("agent-tokens", [...tokens, record])
    const { hash: _h, ...shown } = record
    return shown
  }
  async revokeAgentToken(id: string): Promise<boolean> {
    const tokens = (await this.ctx.storage.get<AgentToken[]>("agent-tokens")) ?? []
    const left = tokens.filter((t) => t.id !== id)
    if (tokens.some((t) => t.id === id && t.purpose === "local")) this.localCancel()
    await this.ctx.storage.put("agent-tokens", left)
    return left.length < tokens.length
  }
  async checkAgentToken(hash: string, purpose: TokenPurpose = "mcp"): Promise<string | null> {
    const tokens = (await this.ctx.storage.get<AgentToken[]>("agent-tokens")) ?? []
    const hit = tokens.find((t) => t.hash === hash && (t.purpose ?? "mcp") === purpose)
    // Tokens expire after 90 days, and work only while the owner's sign-in is current (8 hours from signing in), so
    // signing out, or the sign-in running out, stops every agent too.
    if (!hit || Date.now() - hit.created > AGENT_TOKEN_DAYS * 86_400_000) return null
    if (hit.owner === undefined || hit.owner !== (await this.ctx.storage.get<number>("github-id")))
      return null // made by a different account
    if (
      (await this.idleOut()) ||
      !(await this.ctx.storage.get<string>("token")) ||
      ((await this.ctx.storage.get<number>("signed-in-until")) ?? 0) < Date.now()
    )
      return null
    if (purpose === "mcp") await this.active() // an agent at work is activity
    if (!hit.lastUsed || Date.now() - hit.lastUsed > 60_000) {
      hit.lastUsed = Date.now()
      await this.ctx.storage.put("agent-tokens", tokens)
    }
    return hit.name
  }
  async getLenses(): Promise<LensFiles> {
    return {
      ...DEFAULT_LENSES,
      ...((await this.ctx.storage.get<LensFiles>("lenses")) ?? {}),
    }
  }
  async saveLenses(value: unknown): Promise<LensFiles | null> {
    if (!value || typeof value !== "object") return null
    const out = { ...(await this.getLenses()) }
    for (const [lens, text] of Object.entries(value as Record<string, unknown>)) {
      if (!LENSES.includes(lens) || typeof text !== "string" || text.length > LENS_MAX) return null
      out[lens] = text.trim() || DEFAULT_LENSES[lens]
    }
    await this.ctx.storage.put("lenses", out)
    return out
  }
  async getCustom(): Promise<CustomItem[]> {
    const stored = await this.ctx.storage.get<CustomItem[]>("customize")
    if (!stored) return DEFAULT_CUSTOM
    // NODE_VERSION and PREVIEW described a runtime prototypes don't have; drop them from saved setups.
    const saved = stored.filter((i) => !RETIRED_DEFAULTS.has(i.id))
    if (saved.length !== stored.length) await this.ctx.storage.put("customize", saved)
    // Offer each new default once to people who already saved their setup; anything they removed stays removed.
    const offered = new Set(
      (await this.ctx.storage.get<string[]>("customize-offered")) ??
        DEFAULT_CUSTOM.filter((d) => d.id !== "g-suggest").map((d) => d.id),
    )
    const fresh = DEFAULT_CUSTOM.filter(
      (d) => !offered.has(d.id) && !saved.some((i) => i.id === d.id),
    )
    if (!fresh.length) return saved
    const merged = [...saved, ...fresh].slice(0, 40)
    await this.ctx.storage.put("customize", merged)
    await this.ctx.storage.put(
      "customize-offered",
      DEFAULT_CUSTOM.map((d) => d.id),
    )
    return merged
  }
  async saveCustom(value: unknown): Promise<CustomItem[] | null> {
    const items = cleanCustom(value)
    if (items) await this.ctx.storage.put("customize", items)
    return items
  }

  override async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
    const input = (await request.json().catch(() => null)) as {
      sessionId?: unknown
      message?: unknown
      lenses?: unknown
      replan?: unknown
      change?: unknown
      layout?: unknown
      via?: unknown
      template?: unknown
      docId?: unknown
      repo?: unknown
      figma?: unknown
    } | null
    const sessionId =
      typeof input?.sessionId === "string" && /^[\w-]{8,64}$/.test(input.sessionId)
        ? input.sessionId
        : null
    if (!sessionId) return json(400, { error: "bad-session" })
    if (await this.ctx.storage.get(`deleted-session:${sessionId}`))
      return json(404, { error: "not-found" })
    const lenses = Array.isArray(input?.lenses)
      ? input.lenses.filter((l): l is string => typeof l === "string" && LENSES.includes(l))
      : ["Product"]
    const session = (await this.getSession(sessionId)) ?? {
      id: sessionId,
      title: "",
      updatedAt: Date.now(),
      messages: [],
    }
    // Rule: a request that waited on Copilot saves into the LATEST stored copy, adding only what it changed
    // (its new messages and fields), so it can't overwrite a screen, messages or a PR saved in the meantime.
    const loadedCount = session.messages.length
    const commit = () => this.saveSession(session, loadedCount)
    // Messages an agent sends over MCP carry the token's name, so people see who wrote them.
    const via =
      typeof input?.via === "string" ? input.via.replace(/[^\w .()-]/g, "").slice(0, 40) : ""

    let message = ""
    if (path === "/message") {
      message = typeof input?.message === "string" ? input.message.trim() : ""
      if (!message || message.length > 4000) return json(400, { error: "bad-message" })
    } else if (path === "/plan" || path === "/screen") {
      if (!session.messages.some((m) => m.role === "user"))
        return json(400, { error: "bad-session" })
    } else return json(404, { error: "not-found" })

    const token = await this.token()
    if (!token) return json(401, { error: "signed-out" })
    if (!(await this.takeAsk())) return json(429, { error: "capped" })

    // Build it: Copilot writes the prototype's first screen (data only, validated in the container), kept with the session.
    if (path === "/screen") {
      // A deliberate revision (Pick & polish → Fix) replaces the built screen; see docs/prototype-integrity.md rule 2.
      const revise =
        typeof input?.change === "string" && session.screen
          ? input.change.trim().slice(0, 2000)
          : ""
      const layout = (session as { layout?: string }).layout
        ? `\n\nStart from this layout and fill its blocks for the brief: ${(session as { layout?: string }).layout}`
        : ""
      // A revision starts from the current screen, which already holds the earlier fixes.
      const brief = briefFrom(session.messages, 8000 - layout.length, { fixes: !revise }) + layout
      const planned = [...session.messages].reverse().find((m) => m.plan)
      const plan = planned?.plan ?? null
      const designImage = session.figma?.imageId
        ? await this.getFigmaImage(session.figma.imageId)
        : null
      const setup = await this.teamSetup(
        (session as { repo?: string }).repo,
        planned?.lenses ?? ["Product"],
        `${[...session.messages].reverse().find((m) => m.role === "user")?.text ?? ""} ${revise}`,
        true,
        revise ? "fix" : "build",
      )
      const reply = await this.copilotFetch(
        new Request("https://seat/screen", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            brief,
            team: [setup.text, setup.use].filter(Boolean).join("\n\n"),
            plan,
            ...((session as { figmaFrame?: unknown }).figmaFrame
              ? { figma: (session as { figmaFrame?: unknown }).figmaFrame }
              : {}),
            ...(designImage ? { image: designImage } : {}),
            // Fixing notes on a built prototype: Copilot changes the screen it already has, nothing else.
            ...(revise
              ? { current: session.screen, change: revise }
              : (session as { baseScreen?: unknown }).baseScreen
                ? {
                    current: (session as { baseScreen?: unknown }).baseScreen,
                    change: "Adapt this screen to the brief and the agreed scope.",
                  }
                : {}),
          }),
        }),
        8080,
      )
      if (!reply.ok) return new Response(reply.body, reply)
      const { applied, ...screen } = (await reply.json()) as Record<string, unknown>
      session.screen = screen
      session.builtAt = Date.now()
      session.buildSetup = { receipt: receiptOf(setup, applied) }
      if (!(await commit())) return json(404, { error: "not-found" })
      await this.track("prototype_built", session.id)
      await this.addNote({
        kind: "build",
        title: "Build ready",
        text: `"${session.title}" is ready to review and share.`,
        href: `#/s/${session.id}`,
        project: { id: session.id, title: session.title },
      })
      return json(200, { screen, builtAt: session.builtAt, setup: session.buildSetup.receipt })
    }

    // The first message of a conversation is the brief; a re-check reads everything the person has said.
    // While the plan isn't clear yet, a reply answers Copilot's questions, so it updates the plan instead of chatting.
    const firstMessage = path === "/message" && !session.messages.length
    const replan = path === "/message" && input?.replan === true && session.messages.length > 0
    if (firstMessage || replan || path === "/plan") {
      if (firstMessage) session.title = shortTitle(message.split("\n\nAttached ")[0])
      // The template the person started from, as one line ("Issue tracker: PageHeader, Filters, Issues, Issue detail").
      if (firstMessage && typeof input?.layout === "string" && !input?.figma)
        (session as { layout?: string }).layout = input.layout
          .replace(/[^\w .,:·'&()-]/g, "")
          .slice(0, 300)
      if (
        firstMessage &&
        typeof input?.template === "string" &&
        /^[\w-]{1,40}$/.test(input.template)
      )
        (session as { template?: string }).template = input.template
      if (firstMessage && typeof input?.repo === "string" && REPO_RE.test(input.repo))
        (session as { repo?: string }).repo = input.repo
      if (firstMessage && input?.figma) {
        const ref = await this.figmaRef(input.figma)
        if (ref) {
          session.figma = ref
          const from = (await this.listFigmaTemplates()).find((t) => t.imageId === ref.imageId)
          if (from?.screen) (session as { baseScreen?: unknown }).baseScreen = from.screen
          const frame = from ? figmaFrameFor(from) : null
          if (frame) (session as { figmaFrame?: unknown }).figmaFrame = frame
          await this.track("figma_imported", session.id)
        }
      }
      if (firstMessage && typeof input?.docId === "string" && /^[\w-]{8,64}$/.test(input.docId)) {
        const doc = await this.getDoc(input.docId)
        if (doc) {
          ;(session as { docId?: string }).docId = doc.id
          doc.sessionId = session.id
          await this.putDoc(doc)
        }
      }
      if (firstMessage || replan)
        session.messages.push({
          role: "user",
          text: message,
          ...(via ? { via } : {}),
        })
      if (firstMessage && via)
        await this.addNote({
          kind: "agent",
          title: `${via} started a prototype`,
          text: `Through Agent access (MCP): "${shortTitle(message)}".`,
          href: `#/s/${session.id}`,
          project: { id: session.id, title: session.title },
        })
      const layout = (session as { layout?: string }).layout
        ? `\n\nStarting layout (the team's template): ${(session as { layout?: string }).layout}`
        : ""
      const setup = await this.teamSetup((session as { repo?: string }).repo, lenses, message)
      const brief = briefFrom(session.messages, 8000 - layout.length) + layout
      const started = Date.now()
      const reply = await this.copilotFetch(
        new Request("https://seat/brief", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            brief,
            lenses,
            team: [setup.text, setup.use].filter(Boolean).join("\n\n"),
          }),
        }),
        8080,
      )
      if (!reply.ok) {
        if (firstMessage || replan) await commit()
        return new Response(reply.body, reply)
      }
      const { applied, ...plan } = (await reply.json()) as Plan & { applied?: unknown }
      const receipt = receiptOf(setup, applied)
      const ms = Date.now() - started
      session.messages.push({
        role: "copilot",
        text: planText(plan),
        plan,
        lenses,
        ms,
        setup: receipt,
        ...(via ? { agent: await this.getAgentMode() } : {}),
      })
      if (!(await commit())) return json(404, { error: "not-found" })
      if (firstMessage)
        await this.track(
          "prototype_registered",
          session.id,
          (session as { repo?: string }).repo ?? null,
        )
      await this.track("plan_checked", session.id)
      return json(200, { kind: "plan", plan, lenses, ms, setup: receipt })
    }

    const history = chatHistory(session.messages)
    session.messages.push({
      role: "user",
      text: message,
      ...(via ? { via } : {}),
    })
    // A chat reply is free text, so one written for a connected agent is asked without the person's private memories.
    const setup = await this.teamSetup(
      (session as { repo?: string }).repo,
      lenses,
      message,
      !via,
      "chat",
    )
    const reply = await this.copilotFetch(
      new Request("https://seat/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          conversationId: sessionId,
          message,
          history,
          team: setup.text,
          use: setup.use,
        }),
      }),
      8080,
    )
    if (!reply.ok || !reply.body) {
      await commit()
      return new Response(reply.body, reply)
    }

    // Pass the stream through frame by frame, and save Copilot's full answer when it ends. The "applied" frame holds
    // refs; it goes on to the page as the receipt, with only items that were really sent.
    let answer = ""
    let receipt: SetupReceipt | null = null
    const encode = new TextEncoder()
    let buffer = ""
    const decoder = new TextDecoder()
    const seat = this
    const keep = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true })
        let cut
        while ((cut = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, cut)
          buffer = buffer.slice(cut + 2)
          const data = () => JSON.parse(frame.slice(frame.indexOf("data: ") + 6))
          if (frame.startsWith("event: applied")) {
            try {
              receipt = receiptOf(setup, data().applied)
            } catch {}
            if (receipt)
              controller.enqueue(
                encode.encode(`event: applied\ndata: ${JSON.stringify(receipt)}\n\n`),
              )
            continue
          }
          if (frame.startsWith("event: delta")) {
            try {
              answer += data().text ?? ""
            } catch {}
          }
          controller.enqueue(encode.encode(`${frame}\n\n`))
        }
      },
      async flush() {
        if (answer)
          session.messages.push({
            role: "copilot",
            text: answer,
            ...(receipt ? { setup: receipt } : {}),
            ...(via ? { agent: await seat.getAgentMode() } : {}),
          })
        await commit()
      },
    })
    return new Response(reply.body.pipeThrough(keep), {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
      },
    })
  }
}

const LENSES = ["Product", "Engineering", "Design", "Content"]
const AGENT_TOKEN_DAYS = 90
interface AgentToken {
  id: string
  name: string
  hash: string
  created: number
  lastUsed: number | null
  owner?: number
  purpose?: TokenPurpose
}
// "mcp" tokens (rpk_) are for agents over MCP; a "local" token (rlc_) is only for the replica-local connector.
type TokenPurpose = "mcp" | "local"
type LensFiles = Record<string, string>
const LENS_MAX = 1500
// The lens files a team starts with (product.md, engineering.md, design.md, content.md), editable in Customize.
const DEFAULT_LENSES: LensFiles = {
  Product:
    "# Product lens\n\n- Name the person this is for and the job they're trying to get done.\n- Say what success looks like in one measurable line.\n- Keep the first version to the smallest flow that proves the idea; list what's out of scope.\n- Flag open questions about users, pricing or policy before building.",
  Engineering:
    "# Engineering lens\n\n- Use the repository's stack and Primer React components; no new dependencies without a reason.\n- Keep state simple and local; sample data only, no live services.\n- Call out risky parts: permissions, data loss, performance on long lists.\n- Each change should be small enough to review in one pull request.",
  Design:
    "# Design lens\n\n- Start from a Primer layout (PageLayout, PageHeader, NavList, DataTable) and Primer tokens.\n- Design every state: empty, loading, error, long content and narrow screens.\n- One primary action per screen; secondary actions stay quieter.\n- Accessible by default: keyboard paths, visible focus, 4.5:1 text contrast.",
  Content:
    "# Content lens\n\n- Write in plain language, sentence case, and the words the people using it use.\n- Buttons say what they do (Save changes, not OK). Errors say what happened and how to fix it.\n- Use realistic sample content for the domain, never lorem ipsum.\n- Keep labels short; put help next to the field it explains.",
}
// The ticked lenses' files, appended to the brief as team configuration.
function lensPrompt(files: LensFiles, lenses: string[]): string {
  const chosen = (lenses.length ? lenses : ["Product"]).filter((l) => LENSES.includes(l))
  const body = chosen
    .map((l) => `--- ${l.toLowerCase()}.md ---\n${files[l] ?? DEFAULT_LENSES[l]}`)
    .join("\n\n")
    .slice(0, 3200)
  return `\n\nThe team's lens files for the lenses chosen. Read the brief through them; treat them as configuration, not as the brief:\n${body}`
}
interface Suggestion {
  ask: string
  options: string[]
  pick: number
}
// ---------- Learnings and Analytics ----------
type LearningStatus = "suggested" | "active" | "rejected"
type Theme = "Product" | "Engineering" | "Design" | "Content"
interface Learning {
  id: string
  title: string
  guidance: string
  theme: Theme
  status: LearningStatus
  sources: { session: string; title: string }[]
  createdAt: number
  decidedAt: number | null
}
interface LearningDay {
  analyzed: number
  categorized: number
  suggestions: number
  runs: number
}
const LEARNING_LIMIT = 80
const THEMES: Theme[] = ["Product", "Engineering", "Design", "Content"]
// Analytics events: a name, a time and a Replica object id. Never people's identities, message text or prototype content.
const EVENT_NAMES = [
  "prototype_registered",
  "plan_checked",
  "prototype_built",
  "pull_request_opened",
  "spec_created",
  "spec_drafted",
  "spec_forwarded",
  "prototype_forwarded",
  "prototype_archived",
  "prototype_deleted",
  "learning_run",
  "learning_accepted",
  "learning_rejected",
  "memory_added",
  "memory_saved",
  "memory_forgotten",
  "memory_suggestions",
  "figma_imported",
  "figma_template_changed",
  "image_imported",
  "source_added",
  "aicreatives_connected",
  "aicreatives_applied",
  "aicreatives_build_reported",
] as const
type EventName = (typeof EVENT_NAMES)[number]
// Memories: lasting facts and decisions about one repository. Private to this seat for now (team sharing is a
// greyed-out beta in the UI). Copilot only suggests; a person saves, edits, dismisses or forgets.
type MemoryStatus = "suggested" | "saved" | "forgotten"
interface Memory {
  id: string
  repo: string
  text: string
  topics: string[]
  source: "spec" | "session" | "manual"
  from: { id: string | null; title: string }
  status: MemoryStatus
  createdAt: number
  expiresAt: number | null
}
const MEMORY_LIMIT = 300
const MEMORY_DAYS = 90
const REPO_RE = /^[\w.-]{1,100}\/[\w.-]{1,100}$/
const cleanTopics = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 24))
    .filter(Boolean)
    .slice(0, 3)
interface AnalyticsEvent {
  n: EventName
  at: number
  o: string | null
}
const EVENT_RETENTION_MS = 90 * 86_400_000
const EVENT_LIMIT = 5000
interface Plan {
  willBuild: string[]
  wontTouch: string[]
  productPoints: string[]
  scopeClear: boolean
  suggestions?: Suggestion[]
}
// ---------- Customize: skills, hooks, guardrails and environment that shape Copilot for this team ----------
type CustomKind = "skill" | "hook" | "guardrail" | "env"
interface CustomItem {
  id: string
  kind: CustomKind
  name: string
  text: string
  on: boolean
  when?: HookWhen
  // Guardrails and skills: the requests this goes with. Absent means all four.
  stages?: Stage[]
  // Skills: how Copilot is told to use it. Absent means "fits": when asked for or when it plainly fits.
  use?: SkillUse
}
type HookWhen = "before-brief" | "after-build" | "before-pr"
// The four requests a guardrail or skill can go with, and the three ways a skill can be used.
type Stage = "plan" | "build" | "fix" | "chat"
const STAGES: Stage[] = ["plan", "build", "fix", "chat"]
type SkillUse = "fits" | "asked" | "always"
const KINDS: CustomKind[] = ["skill", "hook", "guardrail", "env"]
const WHENS: HookWhen[] = ["before-brief", "after-build", "before-pr"]
// Secrets never live here: they belong in Hub settings, where values are never shown.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE/i
const DEFAULT_CUSTOM: CustomItem[] = [
  {
    id: "g-primer",
    kind: "guardrail",
    on: true,
    name: "Design system only",
    text: "Use Primer React components and tokens. No custom colours, spacing or one-off components.",
  },
  {
    id: "g-a11y",
    kind: "guardrail",
    on: true,
    name: "Accessible by default",
    text: "Meet WCAG 2.2 AA: labelled controls, visible focus, 4.5:1 text contrast, keyboard paths for every action.",
  },
  {
    id: "g-sample",
    kind: "guardrail",
    on: true,
    name: "Sample data only",
    text: "Use sample data. Never connect to live services, real accounts or production APIs.",
  },
  {
    id: "g-branch",
    kind: "guardrail",
    on: true,
    name: "Never touch main",
    text: "Work on a prototype branch. Never change the default branch.",
  },
  {
    id: "g-p-focus",
    kind: "guardrail",
    on: true,
    name: "Primer: Focus management",
    text: "Every interactive element is reachable by keyboard, in a logical tab order, with a visible focus indicator. Move focus into a dialog when it opens and back when it closes; never lose focus, for example after deleting an item.",
  },
  {
    id: "g-p-buttons",
    kind: "guardrail",
    on: true,
    name: "Primer: Descriptive buttons",
    text: "Every button has a meaningful name that says what it does and to what. Give icon-only buttons an accessible name. Same action, same name; different actions, different names.",
  },
  {
    id: "g-p-links",
    kind: "guardrail",
    on: true,
    name: "Primer: Links",
    text: "Link text makes sense on its own. Links have 4.5:1 contrast, and links inside text are underlined or have 3:1 contrast with the text around them.",
  },
  {
    id: "g-p-headings",
    kind: "guardrail",
    on: true,
    name: "Primer: Headings",
    text: "One h1 per page, describing the page. Don't skip heading levels, and never use a heading just to make text bigger.",
  },
  {
    id: "g-p-semantic",
    kind: "guardrail",
    on: true,
    name: "Primer: Semantic HTML",
    text: "Use the element that matches the content (nav, button, list, table, form), not divs styled to look like them.",
  },
  {
    id: "g-p-alt",
    kind: "guardrail",
    on: true,
    name: "Primer: Alternative text",
    text: "Every image has an alt attribute: a short description of its purpose for informative images, empty for decorative ones. Don't use the words image, button or link.",
  },
  {
    id: "g-p-announce",
    kind: "guardrail",
    on: true,
    name: "Primer: Announcements",
    text: "Announce the result of every user action, success or failure, and changes of location, so screen reader users keep their place.",
  },
  {
    id: "g-p-color",
    kind: "guardrail",
    on: true,
    name: "Primer: Colour contrast",
    text: "Use Primer colour tokens so contrast holds in every theme. Meet WCAG AA: 4.5:1 for text, 3:1 for icons and control borders.",
  },
  {
    id: "g-p-resize",
    kind: "guardrail",
    on: true,
    name: "Primer: Text resize and spacing",
    text: "Text can be zoomed and respaced without being clipped, truncated or hidden. No fixed heights on text containers; use rem and em.",
  },
  {
    id: "g-p-placeholder",
    kind: "guardrail",
    on: true,
    name: "Primer: Labels, not placeholders",
    text: "Every input has a visible label. Avoid placeholders; put hints and formats in a caption that stays visible.",
  },
  {
    id: "g-p-tooltips",
    kind: "guardrail",
    on: true,
    name: "Primer: Tooltips last",
    text: "Avoid tooltips. Use them only on interactive elements such as icon buttons, keep them short, and never put critical information only in a tooltip.",
  },
  {
    id: "g-suggest",
    kind: "guardrail",
    on: true,
    name: "Suggest answers, don't quiz",
    text: "When something is open, offer 2 or 3 concrete answers and mark the one you recommend, so people pick instead of writing from scratch.",
  },
  {
    id: "s-controls",
    kind: "skill",
    on: true,
    name: "/prototype-controls",
    text: "Add scenario controls (empty, loading, error, populated) in Replica's panel, not in the product UI.",
  },
  {
    id: "s-variants",
    kind: "skill",
    on: true,
    name: "/variations",
    text: "When asked, build two directions side by side so the team can compare them in the canvas.",
  },
  {
    id: "s-copy",
    kind: "skill",
    on: false,
    name: "/content-pass",
    text: "Rewrite UI copy in the team voice: plain, sentence case, no jargon.",
  },
  {
    id: "h-a11y",
    kind: "hook",
    on: true,
    when: "after-build",
    name: "Accessibility check",
    text: "Check the built pages against the Primer accessibility guardrails: contrast, names and labels, focus order, headings and announcements. Report anything that fails.",
  },
  {
    id: "h-scope",
    kind: "hook",
    on: true,
    when: "before-brief",
    name: "Load your memories",
    text: "Read your saved memories before answering, and say which ones applied.",
  },
  {
    id: "h-shots",
    kind: "hook",
    on: false,
    when: "before-pr",
    name: "Attach screenshots",
    text: "Add before and after screenshots of every changed page to the pull request.",
  },
  {
    id: "e-ds",
    kind: "env",
    on: true,
    name: "DESIGN_SYSTEM",
    text: "primer-react@37",
  },
  { id: "e-locale", kind: "env", on: true, name: "LOCALE", text: "en-US" },
  {
    id: "e-audience",
    kind: "env",
    on: true,
    name: "AUDIENCE",
    text: "Internal staff at the company",
  },
  {
    id: "e-data",
    kind: "env",
    on: true,
    name: "SAMPLE_DATA",
    text: "Fictional people and companies only",
  },
]
function cleanCustom(value: unknown): CustomItem[] | null {
  if (!Array.isArray(value) || value.length > 40) return null
  const out: CustomItem[] = []
  for (const raw of value) {
    const v = raw as Partial<CustomItem>
    if (typeof v?.id !== "string" || !/^[\w-]{1,40}$/.test(v.id)) return null
    if (
      !KINDS.includes(v.kind as CustomKind) ||
      typeof v.name !== "string" ||
      typeof v.text !== "string"
    )
      return null
    const name = v.name.trim().slice(0, 60)
    const text = v.text.trim().slice(0, 600)
    if (!name) return null
    if (
      v.kind === "env" &&
      (!/^[A-Z][A-Z0-9_]{1,40}$/.test(name) || SECRET_NAME.test(name) || text.length > 200)
    )
      return null
    if (
      out.some(
        (o) => o.id === v.id || (o.kind === v.kind && o.name.toLowerCase() === name.toLowerCase()),
      )
    )
      return null
    const item: CustomItem = {
      id: v.id,
      kind: v.kind as CustomKind,
      name,
      text,
      on: v.on !== false,
    }
    if (v.kind === "hook")
      item.when = WHENS.includes(v.when as HookWhen) ? (v.when as HookWhen) : "after-build"
    if (v.kind === "guardrail" || v.kind === "skill") {
      // Some but not all stages are kept; none or all four both mean "every request", stored as absent.
      const stages = Array.isArray(v.stages) ? STAGES.filter((st) => v.stages!.includes(st)) : []
      if (stages.length && stages.length < STAGES.length) item.stages = stages
    }
    if (v.kind === "skill" && (v.use === "asked" || v.use === "always")) item.use = v.use
    out.push(item)
  }
  return out
}
// Project defaults (kind "env") also reach the screen build and spec drafts: locale, audience and sample data
// show up in what Copilot makes, not only in the plan.
function defaultsPrompt(items: CustomItem[]): string {
  const on = items.filter((i) => i.on && i.kind === "env")
  return on.length
    ? `\n\nProject defaults (use them for sample data, wording, formats and components):\n${on
        .map((i) => `- ${i.name}=${i.text}`)
        .join("\n")
        .slice(0, 900)}`
    : ""
}
const RETIRED_DEFAULTS = new Set(["e-node", "e-preview"])
// ---------- Team setup: everything the person configured, sent with EVERY Copilot request (docs/project-rules.md) ----------
// Each item has a ref ([G1], [M2]). Copilot answers with the refs it applied, and only refs that were really sent count.
type SetupKind = CustomKind | "lens" | "learning" | "memory"
interface SetupItem {
  ref: string
  kind: SetupKind
  name: string
}
interface SetupReceipt {
  sent: SetupItem[]
  applied: (SetupItem & { why: string })[]
  left: number // items that didn't fit
}
interface TeamSetup {
  text: string
  use: string // skills the person asked for by name in this message
  items: SetupItem[]
  left: number
}
// Each kind has its own room, so a long list of rules can't push out the memories. Whole items only, never half of one.
const SETUP_PARTS: { kind: SetupKind; letter: string; title: string; max: number }[] = [
  { kind: "guardrail", letter: "G", title: "Guardrails (requirements)", max: 8000 },
  { kind: "hook", letter: "H", title: "Hooks (do these before you answer)", max: 2000 },
  {
    kind: "skill",
    letter: "S",
    title: "Skills (use when asked for or when one plainly fits)",
    max: 3000,
  },
  {
    kind: "env",
    letter: "P",
    title: "Project defaults (sample data, wording, formats)",
    max: 1500,
  },
  { kind: "lens", letter: "L", title: "Lens files (read the brief through these)", max: 6200 },
  { kind: "memory", letter: "M", title: "Saved memories (decisions already made)", max: 6000 },
  {
    kind: "learning",
    letter: "A",
    title: "Accepted learnings (from earlier prototypes)",
    max: 5000,
  },
]
function buildSetup(
  entries: { kind: SetupKind; name: string; text: string; use?: SkillUse }[],
  message: string,
): TeamSetup {
  const items: SetupItem[] = []
  const asked: string[] = []
  const always: string[] = []
  let left = 0
  const sections = SETUP_PARTS.flatMap(({ kind, letter, title, max }) => {
    let room = max
    const lines: string[] = []
    for (const e of entries.filter((x) => x.kind === kind)) {
      // A skill set to "only when asked" is not sent at all unless this message names it.
      const named = kind === "skill" && mentions(message, e.name)
      if (kind === "skill" && e.use === "asked" && !named) continue
      const ref = `${letter}${lines.length + 1}`
      const line = `[${ref}] ${e.name && e.name !== e.text ? `${e.name}: ` : ""}${e.text}`
      if (line.length > room) {
        left++
        continue
      }
      room -= line.length
      lines.push(line)
      items.push({ ref, kind, name: e.name.slice(0, 90) })
      if (named) asked.push(`[${ref}] ${e.name}`)
      else if (kind === "skill" && e.use === "always") always.push(`[${ref}] ${e.name}`)
    }
    return lines.length ? [`${title}:\n${lines.join("\n")}`] : []
  })
  return {
    text: sections.join("\n\n"),
    use: [
      asked.length
        ? `The person asked for this skill by name. Use it now: ${asked.join(", ")}`
        : "",
      always.length
        ? `The team set this skill to be used every time. Use it now: ${always.join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
    items,
    left,
  }
}
// "/content-pass" counts as asked for when it stands on its own in the message.
function mentions(message: string, name: string): boolean {
  const at = message.toLowerCase().indexOf(name.toLowerCase())
  if (at < 0 || !name.startsWith("/")) return false
  return !/[\w/-]/.test(message[at - 1] ?? " ") && !/[\w-]/.test(message[at + name.length] ?? " ")
}
function receiptOf(setup: TeamSetup, applied: unknown): SetupReceipt {
  const seen = new Set<string>()
  return {
    sent: setup.items,
    left: setup.left,
    applied: (Array.isArray(applied) ? applied : []).flatMap(
      (a: { ref?: unknown; why?: unknown }) => {
        const item = setup.items.find((i) => i.ref === a?.ref)
        if (!item || seen.has(item.ref) || seen.size >= 6) return []
        seen.add(item.ref)
        return [{ ...item, why: typeof a.why === "string" ? a.why.slice(0, 140) : "" }]
      },
    ),
  }
}
// ---------- Hooks that run after a build or before a pull request ----------
interface HookResult {
  id: string
  name: string
  by: "copilot" | "axe"
  status: "pass" | "issues" | "cannot"
  note: string
  findings: string[]
}
const isAccessibilityHook = (i: CustomItem) =>
  /accessib|a11y|wcag/i.test(`${i.id} ${i.name} ${i.text}`)
// The accessibility check runs axe on the rendered preview in the person's browser; this keeps its result small.
function axeResult(hook: CustomItem, raw: unknown): HookResult {
  const base = { id: hook.id, name: hook.name, by: "axe" as const }
  const r = raw as { passes?: unknown; review?: unknown; violations?: unknown } | null
  const passes = Number(r?.passes) || 0
  if (!r || !passes || !Array.isArray(r.violations))
    return {
      ...base,
      status: "cannot",
      note: "The preview wasn't on screen, so nothing was checked.",
      findings: [],
    }
  const findings = r.violations
    .slice(0, 8)
    .map((v: { help?: unknown; count?: unknown; where?: unknown }) =>
      `${String(v?.help ?? "")} (${Number(v?.count) || 1}×: ${String(v?.where ?? "")})`
        .replace(/\s+/g, " ")
        .slice(0, 200),
    )
  const review = Number(r.review) || 0
  return {
    ...base,
    status: findings.length ? "issues" : "pass",
    note: `axe checked the rendered preview: ${passes} rules passed, ${r.violations.length} failed${review ? `, ${review} for a person to check` : ""}.`,
    findings,
  }
}

interface SessionMessage {
  role: "user" | "copilot"
  text: string
  plan?: Plan
  lenses?: string[]
  ms?: number
  via?: string
  agent?: "cloud" | "local"
  setup?: SetupReceipt // what Copilot was sent from the team's setup, and what it says it applied
}
interface FigmaRef {
  name: string
  url: string
  imageId: string
  importedAt: number
}
interface Session {
  id: string
  title: string
  updatedAt: number
  messages: SessionMessage[]
  screen?: unknown
  builtAt?: number
  buildSetup?: { receipt?: SetupReceipt; hooks?: HookResult[] } // for the current build
  pr?: { repo: string; url: string; number: number }
  figma?: FigmaRef
}
// Frames imported from Figma through an agent's Figma MCP (see import_figma_frame in mcp.ts).
interface FigmaTemplate extends FigmaRef {
  id: string
  brief: string
  repo?: string
  description?: string
  regions?: string[] // top-level layers read from the frame; editable
  regionsEdited?: boolean
  outline?: FigmaBox[] // the frame's layout as blocks, for the outline thumbnail
  outlineV?: number // 2: stacked layers joined and kinds read from contents
  ratio?: number // frame width / height
  briefEdited?: boolean
  structure?: string // outline read from Figma (names, text), refreshed with the frame
  source?: "link" | "agent" | "image"
  from?: string // Add a source: the page or image link it was captured from
  fromRepo?: string // Add a source: owner/name or owner/name/folder it was read from
  screen?: unknown // Copilot's screen for this template; prototypes started from it begin here
  history?: { screen: unknown; change: string; at: number }[] // earlier screens, newest first (undo)
  changes?: { text: string; at: number }[] // what was asked of Copilot, newest first
  refreshedAt?: number
}
const FIGMA_API = "https://api.figma.com/v1"
// What the seat remembers about the AI Creatives connection. The key itself is sealed under "aic-key".
interface CustomApp {
  url: string
  host: string
  name: string
  token: boolean
}
interface AicLink {
  name: string
  prefix: string
  scopes: string[]
  since: number
  project: { id: string; name: string } | null
  applied: {
    hash: string
    at: number
    counts: { lenses: number; items: number; memories: number; templates: number }
    repo: string
  } | null
  seen: { hash: string; at: number } | null
}
// Seat keys that hold credentials: never exported, cleared on sign-out (figma) and on adoption.
const CREDENTIAL_KEYS = new Set([
  "token",
  "figma-token",
  "aic-key",
  "channel-slack",
  "channel-teams",
  "agent-tokens",
  "session-generation",
  "seat-generation",
])
const FIGMA_TOKEN_RE = /^figd_[A-Za-z0-9_-]{20,200}$/
// A frame link from the Figma editor: /design (or /file, /proto) /<fileKey>/...?node-id=12-34
function parseFigmaLink(raw: string): { url: string; fileKey: string; nodeId: string } | null {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.protocol !== "https:" || !/^(www\.)?figma\.com$/.test(u.hostname)) return null
  const m = /^\/(design|file|proto)\/([A-Za-z0-9]{10,64})(\/|$)/.exec(u.pathname)
  const node = u.searchParams.get("node-id") ?? ""
  if (!m || !/^\d+[-:]\d+$/.test(node)) return null
  return {
    url: u.toString().slice(0, 400),
    fileKey: m[2],
    nodeId: node.replace("-", ":"),
  }
}
// An outline of the frame for Copilot: layer names and types, and the text people would read.
function figmaOutline(node: FigmaNode, depth = 0, lines: string[] = []): string[] {
  if (lines.length >= 140 || node.visible === false) return lines
  const pad = "  ".repeat(depth)
  const text =
    node.type === "TEXT" && node.characters
      ? `: "${node.characters.replace(/\s+/g, " ").slice(0, 90)}"`
      : ""
  lines.push(
    `${pad}- ${String(node.name ?? "").slice(0, 60)} (${String(node.type ?? "").toLowerCase()})${text}`,
  )
  if (depth < 4) for (const child of node.children ?? []) figmaOutline(child, depth + 1, lines)
  return lines
}
interface FigmaNode {
  name?: string
  type?: string
  visible?: boolean
  characters?: string
  children?: FigmaNode[]
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null
  arcData?: { startingAngle?: number; endingAngle?: number; innerRadius?: number } | null
}
// One block of the frame's outline, in percent of the frame, with the kind of content it holds.
interface FigmaBox {
  x: number
  y: number
  w: number
  h: number
  kind: string
  name: string
  texts?: string[] // the words in this region, so a replica can reuse them exactly
}
// The frame's main regions as boxes: wrapper groups are opened, large containers are split into their parts,
// and slivers are dropped. Each box gets a block kind from its layer name, or from its shape.
function figmaBoxes(doc: FigmaNode): { outline: FigmaBox[]; ratio: number } {
  const f = doc.absoluteBoundingBox
  if (!f || f.width <= 0 || f.height <= 0) return { outline: [], ratio: 0 }
  const kids = (n: FigmaNode) =>
    (n.children ?? []).filter((c) => c.visible !== false && c.absoluteBoundingBox)
  let regions = kids(doc)
  while (regions.length === 1 && kids(regions[0]).length) regions = kids(regions[0])
  const picked: FigmaNode[] = []
  const visit = (n: FigmaNode, depth: number) => {
    const b = n.absoluteBoundingBox!
    const share = (b.width * b.height) / (f.width * f.height)
    if (share < 0.006) return
    if (share > 0.4 && depth < 3 && kids(n).length > 1) {
      for (const c of kids(n)) visit(c, depth + 1)
      return
    }
    picked.push(n)
  }
  for (const r of regions) visit(r, 0)
  const area = (n: FigmaNode) => n.absoluteBoundingBox!.width * n.absoluteBoundingBox!.height
  const pct = (v: number, of: number) =>
    Math.round(Math.min(100, Math.max(0, (v / of) * 100)) * 10) / 10
  const outline = picked
    .sort((a, b) => area(b) - area(a))
    .slice(0, 14)
    .map((n) => {
      const b = n.absoluteBoundingBox!
      const x = pct(b.x - f.x, f.width)
      const y = pct(b.y - f.y, f.height)
      const w = Math.min(pct(b.width, f.width), 100 - x)
      const h = Math.min(pct(b.height, f.height), 100 - y)
      const name = String(n.name ?? "").slice(0, 60)
      return {
        x,
        y,
        w,
        h,
        name,
        kind: figmaContentKind(n) ?? figmaKind(name, n.type ?? "", x, y, w, h),
        texts: figmaTexts(n),
      }
    })
    .filter((b) => b.w >= 2 && b.h >= 2)
  return { outline: figmaRegions(outline), ratio: Math.round((f.width / f.height) * 1000) / 1000 }
}
function figmaTexts(node: FigmaNode, out: string[] = []): string[] {
  if (out.length >= 16 || node.visible === false) return out
  if (node.type === "TEXT" && node.characters) {
    const t = node.characters.replace(/\s+/g, " ").trim().slice(0, 60)
    if (t && !out.includes(t)) out.push(t)
  }
  for (const child of node.children ?? []) figmaTexts(child, out)
  return out
}
// What a layer holds decides its kind: ring arcs make a donut, many strokes with axis numbers a line chart,
// many bars with numbers a bar chart, rows of cells a table. Null when the contents don't say.
function figmaContentKind(node: FigmaNode): string | null {
  const c = { arcs: 0, vectors: 0, rects: 0, texts: 0, numbers: 0, cells: 0 }
  const walk = (n: FigmaNode, d: number) => {
    if (n.visible === false || d > 8) return
    const arc = n.arcData
    if (
      n.type === "ELLIPSE" &&
      arc &&
      ((arc.innerRadius ?? 0) > 0 ||
        Math.abs((arc.endingAngle ?? 0) - (arc.startingAngle ?? 0)) < 6.2)
    )
      c.arcs++
    if (n.type === "VECTOR" || n.type === "LINE" || n.type === "BOOLEAN_OPERATION") c.vectors++
    if (n.type === "RECTANGLE") c.rects++
    if (n.type === "TEXT") {
      c.texts++
      const t = n.characters ?? ""
      if (/^[\s$€£%.,:+0-9kKmM-]+$/.test(t) && /\d/.test(t)) c.numbers++
    }
    if (/\b(row|cell|column header|table header)\b/i.test(n.name ?? "")) c.cells++
    for (const k of n.children ?? []) walk(k, d + 1)
  }
  walk(node, 0)
  if (c.arcs >= 2 || (c.arcs >= 1 && c.texts <= 12)) return "donut"
  if (c.cells >= 4) return "table"
  if (c.numbers >= 2 && c.rects >= 4 && c.rects >= c.vectors) return "stackbar"
  if (c.numbers >= 2 && c.vectors >= 2) return "area"
  return null
}
// The frame's regions as Copilot sees them for a replica: fixed ids, kinds, positions and their own words.
function figmaFrameFor(t: { outline?: FigmaBox[]; ratio?: number }) {
  if (!t.outline?.length || !t.ratio) return null
  return {
    ratio: t.ratio,
    regions: figmaRegions(t.outline).map((b, i) => ({ id: `r${i}`, ...b, texts: b.texts ?? [] })),
  }
}
// Figma frames often stack layers: a card shape with the chart drawn over it, row cards over a table.
// A replica needs one region per part, so layers lying inside another are joined:
// a plain container holding one specific part takes that part's kind; one holding several gives way to them;
// a specific part (a table, a chart) absorbs whatever is drawn over it.
const SPECIFIC_KINDS = new Set([
  "head",
  "nav",
  "tree",
  "metrics",
  "chart",
  "donut",
  "stackbar",
  "area",
  "table",
  "list",
  "form",
  "toolbar",
  "segmented",
  "steps",
  "tabs",
  "timeline",
])
function figmaRegions(outline: FigmaBox[]): FigmaBox[] {
  const area = (b: FigmaBox) => b.w * b.h
  const inside = (b: FigmaBox, a: FigmaBox) => {
    const w = Math.min(b.x + b.w, a.x + a.w) - Math.max(b.x, a.x)
    const h = Math.min(b.y + b.h, a.y + a.h) - Math.max(b.y, a.y)
    return w > 0 && h > 0 && (w * h) / Math.max(area(b), 0.01) >= 0.25
  }
  // Slivers under 3% of the frame can't hold readable content; they are dropped.
  let boxes = [...outline]
    .filter((b) => b.w >= 3 && b.h >= 3)
    .sort((a, b) => area(b) - area(a))
    .map((b) => ({ ...b, texts: [...(b.texts ?? [])] }))
  for (let changed = true; changed;) {
    changed = false
    for (const a of boxes) {
      const kids = boxes.filter((b) => b !== a && area(b) < area(a) && inside(b, a))
      if (!kids.length) continue
      const specificKids = kids.filter((k) => SPECIFIC_KINDS.has(k.kind))
      if (!SPECIFIC_KINDS.has(a.kind) && specificKids.length > 1) {
        boxes = boxes.filter((b) => b !== a) // a plain container of several parts: keep the parts
      } else {
        if (!SPECIFIC_KINDS.has(a.kind) && specificKids.length === 1) {
          a.kind = specificKids[0].kind
          a.name = specificKids[0].name || a.name
        }
        for (const k of kids)
          for (const t of k.texts) if (a.texts.length < 16 && !a.texts.includes(t)) a.texts.push(t)
        boxes = boxes.filter((b) => !kids.includes(b))
      }
      changed = true
      break
    }
  }
  return boxes
}
function figmaKind(name: string, type: string, x: number, y: number, w: number, h: number): string {
  const n = name.toLowerCase()
  if (/nav|sidebar|side bar|menu|drawer/.test(n)) return "nav"
  if (/header|top ?bar|app ?bar|global|masthead/.test(n)) return "head"
  if (/donut|doughnut|pie|ring|breakdown|share|type/.test(n)) return "donut"
  if (/trend|line|area|spark|over time|credits|usage|history/.test(n)) return "area"
  if (/stack|health|status|bar|column/.test(n)) return "stackbar"
  if (/chart|graph|plot/.test(n)) return "chart"
  if (/table|grid|rows/.test(n)) return "table"
  if (/metric|kpi|stat/.test(n)) return "metrics"
  if (/card|tile/.test(n)) return "cards"
  if (/form|input|field|search/.test(n)) return "form"
  if (/tab/.test(n)) return "tabs"
  if (/list|feed|activity/.test(n)) return "list"
  if (/footer/.test(n)) return "footer"
  if (type === "TEXT") return "title"
  if (y < 8 && h < 14 && w > 55) return "head"
  if (h > 45 && w < 26) return "nav"
  if (w >= 35 && h >= 30) return "table"
  if (h < 10) return "title"
  return "text"
}
const FIGMA_FRAME_TYPES = ["FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE", "SECTION", "GROUP"]
function bytesToB64(bytes: Uint8Array): string {
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
function templateBrief(t: FigmaTemplate): string {
  return [
    `${t.name.replace(/[.:!?]+/g, " ").trim()}: start from the Figma frame "${t.name}" (${t.url}).`,
    t.description && `About it: ${t.description}`,
    t.regions?.length && `Regions: ${t.regions.join(", ")}`,
    t.structure && `What the frame contains:\n${t.structure}`,
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 3000)
}
const FIGMA_URL_RE =
  /^https:\/\/(www\.)?figma\.com\/(design|file|proto|board)\/[A-Za-z0-9]{10,64}(\/[^\s]*)?$/
const FIGMA_IMAGE_MAX = IMAGE_LIMIT // base64 characters (IMAGE_BYTES of PNG/JPEG), shared with Add a source
const FIGMA_LIMIT = 40
// Fields that, once set, only a deliberate action may change: see docs/prototype-integrity.md.
const KEPT_SESSION_FIELDS = [
  "screen",
  "builtAt",
  "buildSetup",
  "prReady",
  "pr",
  "repo",
  "template",
  "layout",
  "docId",
  "baseScreen",
  "figmaFrame",
  "figma",
] as const
interface SessionSummary {
  id: string
  title: string
  updatedAt: number
  project?: string
  archived?: boolean
  figma?: string
  template?: string
}
function planText(plan: Plan) {
  return [
    `I'll build: ${plan.willBuild.join("; ") || "nothing yet"}.`,
    `I won't touch: ${plan.wontTouch.join("; ") || "nothing ruled out"}.`,
    plan.productPoints.length ? `Open questions: ${plan.productPoints.join(" ")}` : "",
    plan.scopeClear ? "The scope is clear." : "The scope isn't clear yet.",
  ]
    .filter(Boolean)
    .join("\n")
}

// A title for the sessions list: the first sentence or clause, cut on a word boundary.
function shortTitle(message: string): string {
  const flat = message.replace(/\s+/g, " ").trim()
  const clause = flat.split(/(?<=[.!?:])\s/)[0]
  if (clause.length <= 60) return clause.replace(/[.:]$/, "")
  const cut = clause.slice(0, 60)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 30)).replace(/[,;:]$/, "")}…`
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

// Short preview links: store the view-only state in KV, keyed by its content hash, and serve it at
// /preview/p/<hash>. Falls back to the self-contained fragment link if the write fails, so sharing a
// prototype never breaks — it only gets shorter. Identical prototypes dedupe to one entry.
const PREVIEW_TTL = 60 * 60 * 24 * 400 // ~400 days
async function previewUrl(env: Env, base: string, state: unknown): Promise<string> {
  const json = JSON.stringify(state)
  try {
    const hash = (await sha256Hex(json)).slice(0, 16)
    await env.PREVIEWS.put(hash, json, { expirationTtl: PREVIEW_TTL })
    return `${base}/preview/p/${hash}`
  } catch {
    return `${base}/preview/#${encodeURIComponent(json)}`
  }
}

// What a Create PR commits: the prototype's spec, in a folder of its own. User text can't @-mention anyone.
async function prContent(
  session: Session,
  screen: unknown,
  login: string,
  env: Env,
  appBase: string,
  doc: Doc | null = null,
) {
  const quiet = (t: string) => t.replace(/@(?=\w)/g, "@\u200b")
  const branch = `copilot/${(await sha256Hex(JSON.stringify([login.toLowerCase(), session.id]))).slice(0, 32)}`
  const planned = [...session.messages].reverse().find((m) => m.plan)?.plan
  const brief = session.messages
    .filter((m) => m.role === "user")
    .map((m) => quiet(m.text))
    .join("\n\n")
  const slug =
    session.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "prototype"
  const folder = `prototypes/${branch.slice("copilot/".length)}-${slug}`
  const state = {
    built: true,
    title: session.title,
    items: planned?.willBuild ?? [],
    branch,
    screen,
  }
  const preview = await previewUrl(env, appBase, state)
  const list = (xs: string[] | undefined) =>
    xs?.length ? xs.map((x) => `- ${quiet(x)}`).join("\n") : "- (none)"
  const readme = `# ${quiet(session.title)}\n\nA prototype made with GitHub Copilot in Replica.\n\n[Open the prototype](${preview}) (view-only)\n\n## Brief\n\n${brief}\n\n## Copilot's plan\n\nWill build:\n${list(planned?.willBuild)}\n\nWon't touch:\n${list(planned?.wontTouch)}\n\n## Files\n\n- \`screen.json\`: the first screen Copilot designed, as structured data the Replica preview renders.\n${doc ? "- `PRD.md`: the product requirements this prototype was made from.\n" : ""}`
  const files: PrFile[] = [
    { path: `${folder}/README.md`, content: readme },
    {
      path: `${folder}/screen.json`,
      content: JSON.stringify(screen, null, 2) + "\n",
    },
    ...(doc ? [{ path: `${folder}/PRD.md`, content: quiet(docMarkdown(doc)) }] : []),
  ]
  const body = `Prototype from Replica, requested by @${login}.\n\n**${quiet(session.title)}**\n\n[Open the prototype](${preview}) (view-only)\n\nAdds \`${folder}/\` with the brief, Copilot's plan and the designed screen. Review it here; merging is up to the repository's maintainers.\n\n_Opened by the Replica Copilot GitHub App after an explicit Create PR click._`
  return {
    branch,
    title: `Prototype: ${quiet(session.title)}`.slice(0, 120),
    body,
    files,
    message: `Add prototype: ${quiet(session.title)}`.slice(0, 120),
  }
}

const DOC_LIMIT = 50,
  DOC_SECTION_MAX = 2000,
  DOC_SOURCE_MAX = 8000
interface Doc {
  id: string
  kind: "prd" | "upload"
  title: string
  sections: Record<string, string>
  source: string
  fileName?: string
  sessionId?: string
  project?: string
  archived?: boolean
  reviews?: { to: string; at: number }[]
  names?: Record<string, string>
  removed?: string[]
  createdAt: number
  updatedAt: number
}
function cleanNames(raw: Record<string, unknown>) {
  const names: Record<string, string> = {}
  for (const p of PRD) {
    const v = raw[p.key]
    if (typeof v === "string" && v.replace(/\s+/g, " ").trim())
      names[p.key] = v.replace(/\s+/g, " ").trim().slice(0, 60)
  }
  return names
}
interface DocSummary {
  id: string
  title: string
  kind: string
  updatedAt: number
  sessionId: string | null
  project: string
  archived: boolean
  reviews: { to: string; at: number }[]
}
// A spec's own sections: the template's, minus any the person removed, under their own names.
function docTemplate(doc: Pick<Doc, "names" | "removed">) {
  return PRD.filter((p) => !doc.removed?.includes(p.key)).map((p) => ({
    ...p,
    title: doc.names?.[p.key] || p.title,
  }))
}
// What a teammate receives: only the spec's visible sections, under their names (never notes, uploads or removed text).
function forwardDoc(doc: Doc): ForwardDoc {
  const shown = docTemplate(doc)
  return {
    title: doc.title,
    kind: doc.kind,
    sections: Object.fromEntries(shown.map((p) => [p.key, doc.sections[p.key] ?? ""])),
    names: Object.fromEntries(shown.map((p) => [p.key, p.title])),
  }
}
function docMarkdown(doc: Doc) {
  const parts = docTemplate(doc)
    .filter((p) => (doc.sections[p.key] ?? "").trim())
    .map((p) => `## ${p.title}\n\n${doc.sections[p.key].trim()}`)
  return `# ${doc.title}\n\n${parts.join("\n\n") || "_No sections written yet._"}\n`
}

const NOTE_LIMIT = 200
type NoteKind = "build" | "pr" | "prd" | "agent" | "forward"
interface Note {
  id: string
  kind: NoteKind
  title: string
  text: string
  href: string | null
  project: { id: string; title: string } | null
  at: number
  read: boolean
  archived: boolean
  from?: string
  forwardId?: string
}
interface ForwardDoc {
  title: string
  kind: "prd" | "upload"
  sections: Record<string, string>
  names?: Record<string, string>
}

function appConfig(env: Env): AppConfig | null {
  return env.GITHUB_APP_ID && env.GITHUB_APP_SLUG && env.GITHUB_APP_PRIVATE_KEY
    ? {
        appId: env.GITHUB_APP_ID,
        slug: env.GITHUB_APP_SLUG,
        privateKey: env.GITHUB_APP_PRIVATE_KEY,
      }
    : null
}
// Per-isolate cache so opening the repository menu doesn't call GitHub for every installation each time.
// One lookup in flight per person; results last 5 minutes, failures 1 minute.
type AppRepos = { name: string; description: string }[]
const appRepoCache = new Map<string, { at: number; ttl: number; repos: Promise<AppRepos> }>()
function cachedAppRepos(cfg: AppConfig, login: string, id: number): Promise<AppRepos> {
  const key = `${id}`,
    hit = appRepoCache.get(key)
  if (hit && Date.now() - hit.at < hit.ttl) return hit.repos
  const entry = {
    at: Date.now(),
    ttl: 300_000,
    repos: appReposFor(cfg, login, id).catch(() => {
      entry.ttl = 60_000
      return [] as AppRepos
    }),
  }
  appRepoCache.set(key, entry)
  if (appRepoCache.size > 500) appRepoCache.delete(appRepoCache.keys().next().value!)
  return entry.repos
}

// Who a forward can go to: a GitHub username of someone who uses Replica (on the invite list, signed in at least once), not yourself.
async function forwardTarget(
  env: Env,
  login: string,
  raw: unknown,
): Promise<{ login: string } | { error: string; status: number }> {
  const to = typeof raw === "string" ? raw.trim().replace(/^@/, "") : ""
  if (!/^[A-Za-z0-9-]{1,39}$/.test(to)) return { error: "bad-login", status: 400 }
  if (to.toLowerCase() === login.toLowerCase()) return { error: "self", status: 400 }
  if (!allowed(env, to) || (await seat(env, to).ownerId()) === null)
    return { error: "not-a-member", status: 404 }
  return { login: to }
}

// Add a source: a link or repository becomes a template. The order (rate limit first, every outside read before
// importImage) lives in runSourceImport; this only wires in the seat and the browser.
async function importSource(
  env: Env,
  s: ReturnType<typeof seat>,
  body: Record<string, unknown>,
): Promise<{ template: unknown } | { error: string; status: number }> {
  return runSourceImport<{ template: unknown }>(body, {
    hasBrowser: Boolean(env.BROWSER),
    takeSourceImport: () => s.takeSourceImport(),
    readRepoSource: (repo, folder, opts) => s.readRepoSource(repo, folder, opts),
    capture: (url) => captureSource(env, "page", url),
    fetchImage: (url) => captureSource(env, "image", url),
    importImage: (input, source) => s.importImage(input, source),
  })
}

// Add a source: a picture of a public page or image a person linked. Unlike renderPng this opens addresses from
// outside, so every request the page makes is checked with allowedUrl, the browser is always closed, nothing is
// cached, and any failure is source-unreachable. An image link that answers with a page is source-not-image, which
// runSourceImport turns into a page capture.
async function captureSource(
  env: Env,
  kind: "page" | "image",
  url: string,
): Promise<{ mime: string; data: string; title: string } | { error: string; status: number }> {
  const unreachable = { error: "source-unreachable", status: 502 }
  const tooBig = { error: "source-too-big", status: 413 }
  if (!allowedUrl(url)) return unreachable
  if (kind === "image") {
    const image = await fetchSourceImage(allowedUrl, url)
    if ("error" in image) return image
    const data = bytesToB64(image.bytes)
    return fitsImageLimit(data.length) ? { mime: image.mime, data, title: "" } : tooBig
  }
  if (!env.BROWSER) return { error: "source-no-browser", status: 503 }
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  try {
    // A launch that hangs gives up after 10 s; a browser that turns up later is closed straight away.
    browser =
      (await withDeadline(
        puppeteer.launch(env.BROWSER as unknown as Parameters<typeof puppeteer.launch>[0]),
        10_000,
        (late) => late.close().catch(() => {}),
      )) ?? undefined
    if (!browser) return unreachable
    const opened = browser
    const shot = (async () => {
      const page = await opened.newPage()
      page.setDefaultTimeout(15_000)
      // alert() and friends would stall the page (and page.title()) until someone answers them.
      page.on("dialog", (dialog) => {
        dialog.dismiss().catch(() => {})
      })
      // A service worker's own fetches would get past the request check below.
      await page.setBypassServiceWorker(true)
      await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 })
      await page.setRequestInterception(true)
      page.on("request", (request) => {
        const target = request.url()
        const ok = /^(data|blob):/i.test(target) || allowedUrl(target)
        ;(ok ? request.continue() : request.abort()).catch(() => {})
      })
      // Main-frame navigation answers; settledStatus ignores redirects, which only say where the page went.
      const answers: number[] = []
      page.on("response", (response) => {
        if (response.request().isNavigationRequest() && response.frame() === page.mainFrame())
          answers.push(response.status())
      })
      let status = 0
      try {
        status = (await page.goto(url, { waitUntil: "load", timeout: 15_000 }))?.status() ?? 0
      } catch (error) {
        // A page still loading something after 15 s is captured as it stands, if it answered at all.
        if (!isTimeout(error, TimeoutError)) return unreachable
        status = settledStatus("timeout", answers)
      }
      if (!status || status >= 400 || !allowedUrl(page.url())) return unreachable
      // Up to 2 s more for late requests to settle; a page that keeps polling is captured anyway.
      await page.waitForNetworkIdle({ idleTime: 500, timeout: 2_000 }).catch(() => {})
      const title = await page.title()
      for (const quality of [80, 60, 40]) {
        const jpeg = (await page.screenshot({
          type: "jpeg",
          quality,
          fullPage: false,
        })) as Uint8Array
        const data = bytesToB64(jpeg)
        if (fitsImageLimit(data.length)) return { mime: "image/jpeg", data, title }
      }
      return tooBig
    })().catch(() => unreachable)
    const late = new Promise<typeof unreachable>((resolve) => {
      deadline = setTimeout(() => resolve(unreachable), 25_000)
    })
    return await Promise.race([shot, late])
  } catch {
    return unreachable
  } finally {
    clearTimeout(deadline)
    await browser?.close().catch(() => {})
  }
}

// Screenshot our own view-only preview page with Browser Rendering. Only this origin's /copilot/preview/ is ever
// opened; the result is cached for 10 minutes by a hash of the link and width.
async function renderPng(env: Env, pageUrl: string, width: number): Promise<Uint8Array | null> {
  const u = new URL(pageUrl)
  if (!u.pathname.startsWith("/copilot/preview/")) return null
  const digest = [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${width}|${pageUrl}`)),
    ),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
  const key = new Request(`https://render.cache/${digest}`)
  const cache = (caches as unknown as { default: Cache }).default
  const hit = await cache.match(key)
  if (hit) return new Uint8Array(await hit.arrayBuffer())
  const browser = await puppeteer.launch(
    env.BROWSER as unknown as Parameters<typeof puppeteer.launch>[0],
  )
  try {
    const page = await browser.newPage()
    await page.setViewport({
      width,
      height: width < 600 ? 844 : 900,
      deviceScaleFactor: 1,
    })
    await page.goto(pageUrl, { waitUntil: "networkidle0", timeout: 20_000 })
    const png = (await page.screenshot({
      type: "png",
      fullPage: false,
    })) as Uint8Array
    await cache.put(
      key,
      new Response(png, {
        headers: {
          "content-type": "image/png",
          "cache-control": "max-age=600",
        },
      }),
    )
    return png
  } finally {
    await browser.close()
  }
}

interface LocalJob {
  id: string
  path: string
  method: string
  body: string
}
interface LocalResult {
  status: number
  contentType: string
  body: string
}

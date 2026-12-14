// AI Creatives connection: a team's design system, patterns and product model, made in the AI Creatives studio,
// arrive here as proposals a person reviews. Replica reads one file of the studio's handoff kit
// (design/aicreatives/copilot/workspace.json) over the studio's API with the person's own read-only key.
//
// Rules this file keeps:
// - Nothing is applied for the person. review() only reads; apply() writes exactly what they ticked.
// - The studio's origin comes from configuration (AICREATIVES_API), never from a request, so a key can only
//   ever be sent to the server the operator named.
// - Everything read from the studio is treated as untrusted text: sized, typed and filtered here before it
//   reaches a lens, Customize, Memories or a template.
//
// No Durable Object or Worker types in here, so the logic runs under plain Node in tests/aicreatives.mjs.

export const AIC_KEY_RE = /^aic_live_[A-Za-z0-9]{32}$/
export const AIC_WORKSPACE_PATH = "design/aicreatives/copilot/workspace.json"
export const AIC_FORMAT = "aicreatives.replica-workspace"
export const AIC_LENSES = ["Product", "Engineering", "Design", "Content"] as const
export type AicLens = (typeof AIC_LENSES)[number]
// The block a lens addition lives in, so applying again replaces it instead of stacking a second copy.
export const AIC_BLOCK_START = "<!-- from AI Creatives -->"
export const AIC_BLOCK_END = "<!-- end AI Creatives -->"
const LENS_MAX = 1500
const ITEM_MAX = 40
export const AIC_TEMPLATE_MAX = 12
const WIREFRAME_KINDS = new Set([
  "head",
  "nav",
  "metrics",
  "chart",
  "table",
  "list",
  "form",
  "text",
  "toolbar",
  "aside",
  "column",
  "tabs",
  "timeline",
])
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE/i
const PROJECT_ID = /^[A-Za-z0-9_-]{1,64}$/

export interface AicItem {
  id: string
  kind: "skill" | "hook" | "guardrail" | "env"
  name: string
  text: string
  on: boolean
  when?: "before-brief" | "after-build" | "before-pr"
}
export interface AicTemplate {
  slug: string
  name: string
  blurb: string
  uses: string
  cols: string
  rows: string
  areas: string[]
  blocks: Record<string, [string, string, number?]>
}
export interface AicTheme {
  background: string
  foreground: string
  primary: string
  primaryForeground: string
  border: string
  fontSans: string
  fontHeading: string
}
export interface AicWorkspace {
  project: { id: string; name: string }
  lenses: Record<AicLens, string>
  items: AicItem[]
  memories: { text: string; topics: string[] }[]
  templates: AicTemplate[]
  theme: AicTheme | null
}

const line = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : ""
// Lens text keeps its line breaks; control characters and our own block markers are removed.
const block = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/\r/g, "")
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
        .split(AIC_BLOCK_START)
        .join("")
        .split(AIC_BLOCK_END)
        .join("")
        .trim()
        .slice(0, max)
    : ""

// The studio's API origin from configuration. https only, except a loopback host for local development.
export function aicOrigin(raw: string | undefined): string | null {
  if (!raw) return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== ""))
    return null
  const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost"
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) return null
  return u.origin
}

export type AicFail =
  | "aic-bad-key"
  | "aic-unreachable"
  | "aic-not-found"
  | "aic-no-workspace"
  | "aic-forbidden"
  | "aic-rate"
export interface AicClient {
  me(): Promise<{ name: string; prefix: string; scopes: string[] } | { error: AicFail }>
  projects(): Promise<{ id: string; name: string }[] | { error: AicFail }>
  hash(project: string): Promise<{ hash: string } | { error: AicFail }>
  kit(
    project: string,
  ): Promise<
    | { hash: string; readiness: { ready: number; attention: number }; workspace: AicWorkspace }
    | { error: AicFail }
  >
  handoffs(project: string): Promise<{ id: string; hash: string }[] | { error: AicFail }>
  recordBuild(
    handoff: string,
    build: { url: string; repository?: string; note?: string },
  ): Promise<{ ok: true } | { error: AicFail }>
}

const failFor = (status: number): AicFail =>
  status === 401
    ? "aic-bad-key"
    : status === 403
      ? "aic-forbidden"
      : status === 404
        ? "aic-not-found"
        : status === 429
          ? "aic-rate"
          : "aic-unreachable"

// A client for the studio's headless API. `fetcher` is injected so tests can stand in for the network.
export function aicClient(
  origin: string,
  key: string,
  fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch,
): AicClient {
  const call = async (
    path: string,
    init?: { method?: string; body?: unknown },
  ): Promise<{ data: unknown } | { error: AicFail }> => {
    const r = await fetcher(`${origin}/api/v1/headless${path}`, {
      method: init?.method ?? "GET",
      headers: {
        authorization: `Bearer ${key}`,
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      // A redirect must never carry the key to another host. "manual" hands back the 3xx, which counts as a
      // failure below (the Workers runtime does not support "error").
      redirect: "manual",
    }).catch(() => null)
    if (!r) return { error: "aic-unreachable" }
    if (!r.ok) return { error: failFor(r.status) }
    const data = await r.json().catch(() => null)
    return data === null ? { error: "aic-unreachable" } : { data }
  }
  const manifestHash = (data: unknown) =>
    line((data as { manifest?: { content_hash?: unknown } })?.manifest?.content_hash, 64)
  return {
    async me() {
      const r = await call("/me")
      if ("error" in r) return r
      const d = r.data as { name?: unknown; prefix?: unknown; scopes?: unknown; key?: unknown }
      const k = (d.key && typeof d.key === "object" ? d.key : d) as typeof d
      return {
        name: line(k.name, 60) || "AI Creatives key",
        prefix: line(k.prefix, 20),
        scopes: Array.isArray(k.scopes) ? k.scopes.map((s) => line(s, 20)).filter(Boolean) : [],
      }
    },
    async projects() {
      const r = await call("/projects")
      if ("error" in r) return r
      const list = (r.data as { projects?: unknown })?.projects
      if (!Array.isArray(list)) return []
      return list
        .filter(
          (p) => p && typeof p === "object" && (p as { status?: unknown }).status !== "archived",
        )
        .map((p) => ({
          id: line((p as { id?: unknown }).id, 64),
          name: line((p as { name?: unknown }).name, 120) || "Untitled project",
        }))
        .filter((p) => PROJECT_ID.test(p.id))
        .slice(0, 100)
    },
    async hash(project) {
      if (!PROJECT_ID.test(project)) return { error: "aic-not-found" }
      const r = await call(`/projects/${project}/replica/kit?files=0`)
      if ("error" in r) return r
      const hash = manifestHash(r.data)
      return hash ? { hash } : { error: "aic-unreachable" }
    },
    async kit(project) {
      if (!PROJECT_ID.test(project)) return { error: "aic-not-found" }
      // The same request as hash() apart from file contents, so both report the same content hash (the one a
      // saved handoff carries too).
      const r = await call(`/projects/${project}/replica/kit`)
      if ("error" in r) return r
      const d = r.data as {
        manifest?: { readiness?: { status?: unknown }[] }
        files?: { path?: unknown; content?: unknown }[]
      }
      const hash = manifestHash(d)
      const file = Array.isArray(d.files)
        ? d.files.find((f) => f?.path === AIC_WORKSPACE_PATH)
        : undefined
      if (!hash) return { error: "aic-unreachable" }
      if (!file || typeof file.content !== "string") return { error: "aic-no-workspace" }
      let parsed: unknown = null
      try {
        parsed = JSON.parse(file.content)
      } catch {
        return { error: "aic-no-workspace" }
      }
      const workspace = cleanWorkspace(parsed)
      if (!workspace) return { error: "aic-no-workspace" }
      const checks = Array.isArray(d.manifest?.readiness) ? d.manifest.readiness : []
      return {
        hash,
        readiness: {
          ready: checks.filter((c) => c?.status === "ready").length,
          attention: checks.filter((c) => c?.status === "attention" || c?.status === "missing")
            .length,
        },
        workspace,
      }
    },
    async handoffs(project) {
      if (!PROJECT_ID.test(project)) return { error: "aic-not-found" }
      const r = await call(`/projects/${project}/replica/handoffs`)
      if ("error" in r) return r
      const list = (r.data as { handoffs?: unknown })?.handoffs
      if (!Array.isArray(list)) return []
      return list
        .map((h) => ({
          id: line((h as { id?: unknown }).id, 64),
          hash: line((h as { content_hash?: unknown }).content_hash, 64),
        }))
        .filter((h) => /^[A-Za-z0-9_-]{8,64}$/.test(h.id) && h.hash)
    },
    async recordBuild(handoff, build) {
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(handoff)) return { error: "aic-not-found" }
      const r = await call(`/replica/handoffs/${handoff}/builds`, { method: "POST", body: build })
      return "error" in r ? r : { ok: true }
    },
  }
}

// Turns whatever the studio sent into the shape Replica stores, dropping anything outside Replica's own limits.
// A custom app is any service that returns one workspace file (the open format above) from one https address.
// The address comes from a person, so it is held to stricter rules than the operator-set studio origin: https
// only, a real host name (no IP addresses, no local or internal names), no credentials or fragment. With
// allowLocal (local development) plain http to a loopback host is accepted too.
export const CUSTOM_TOKEN_RE = /^[\x21-\x7e]{1,200}$/
const CUSTOM_MAX_BYTES = 512_000
export function customAppUrl(raw: unknown, allowLocal = false): string | null {
  if (typeof raw !== "string" || raw.length > 300) return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.username || u.password || u.hash) return null
  const host = u.hostname.toLowerCase()
  const loopback = host === "127.0.0.1" || host === "localhost"
  if (u.protocol === "http:" && loopback && allowLocal) return u.toString()
  if (u.protocol !== "https:" || loopback) return null
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null // no IPv4/IPv6 literals, no single-label names
  if (/\.(local|localhost|internal|lan|home|corp|test|invalid)$/.test(host)) return null
  return u.toString()
}
function fnv(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}
// Reads a body up to a limit and stops there, so a custom app can't fill memory. null when it's over or unreadable.
async function readCapped(r: Response, max: number): Promise<string | null> {
  const reader = r.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let text = ""
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.byteLength
      if (size > max) {
        await reader.cancel().catch(() => {})
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
  } catch {
    return null
  }
}
export const CUSTOM_PROJECT = "custom"
/** The same client shape as the studio's, over one workspace file. Read only: no handoffs, no build reports. */
export function customClient(
  url: string,
  token: string | null,
  fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch,
): AicClient {
  const read = async (): Promise<
    { hash: string; workspace: AicWorkspace } | { error: AicFail }
  > => {
    const r = await fetcher(url, {
      headers: {
        accept: "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      redirect: "manual", // a redirect must never carry the token to another host
    }).catch(() => null)
    if (!r) return { error: "aic-unreachable" }
    if (!r.ok) return { error: failFor(r.status) }
    const text = await readCapped(r, CUSTOM_MAX_BYTES)
    if (!text) return { error: "aic-no-workspace" }
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text)
    } catch {
      return { error: "aic-no-workspace" }
    }
    const workspace = cleanWorkspace(parsed)
    if (!workspace) return { error: "aic-no-workspace" }
    return { hash: fnv(JSON.stringify(workspace)), workspace }
  }
  return {
    async me() {
      const r = await read()
      return "error" in r ? r : { name: r.workspace.project.name, prefix: "", scopes: ["read"] }
    },
    async projects() {
      const r = await read()
      return "error" in r ? r : [{ id: CUSTOM_PROJECT, name: r.workspace.project.name }]
    },
    async hash() {
      const r = await read()
      return "error" in r ? r : { hash: r.hash }
    },
    async kit() {
      const r = await read()
      return "error" in r ? r : { ...r, readiness: { ready: 0, attention: 0 } }
    },
    async handoffs() {
      return []
    },
    async recordBuild() {
      return { error: "aic-forbidden" }
    },
  }
}

export function cleanWorkspace(raw: unknown): AicWorkspace | null {
  const w = raw as {
    format?: unknown
    version?: unknown
    project?: { id?: unknown; name?: unknown }
    lenses?: Record<string, unknown>
    items?: unknown
    memories?: unknown
    templates?: unknown
    theme?: Record<string, unknown>
  } | null
  if (!w || typeof w !== "object" || w.format !== AIC_FORMAT || w.version !== 1) return null
  const id = line(w.project?.id, 64)
  if (!PROJECT_ID.test(id)) return null
  const lenses = Object.fromEntries(
    AIC_LENSES.map((l) => [l, block(w.lenses?.[l.toLowerCase()], 700)]),
  ) as Record<AicLens, string>
  const items: AicItem[] = []
  for (const v of Array.isArray(w.items) ? (w.items as Partial<AicItem>[]) : []) {
    if (items.length >= 12) break
    const kind = v?.kind
    if (kind !== "skill" && kind !== "hook" && kind !== "guardrail" && kind !== "env") continue
    const idv = line(v.id, 40)
    const name = line(v.name, 60)
    const text = line(v.text, 600)
    if (!/^[\w-]{1,40}$/.test(idv) || !name || !text) continue
    if (
      kind === "env" &&
      (!/^[A-Z][A-Z0-9_]{1,40}$/.test(name) || SECRET_NAME.test(name) || text.length > 200)
    )
      continue
    if (
      items.some(
        (o) => o.id === idv || (o.kind === kind && o.name.toLowerCase() === name.toLowerCase()),
      )
    )
      continue
    const item: AicItem = { id: idv, kind, name, text, on: true }
    if (kind === "hook")
      item.when =
        v.when === "before-brief" || v.when === "before-pr" || v.when === "after-build"
          ? v.when
          : "after-build"
    items.push(item)
  }
  const memories: AicWorkspace["memories"] = []
  for (const m of Array.isArray(w.memories)
    ? (w.memories as { text?: unknown; topics?: unknown }[])
    : []) {
    if (memories.length >= 20) break
    const text = line(m?.text, 200)
    if (text.length < 3 || memories.some((o) => o.text === text)) continue
    memories.push({
      text,
      topics: (Array.isArray(m.topics) ? m.topics : [])
        .map((t) => line(t, 24).toLowerCase())
        .filter(Boolean)
        .slice(0, 3),
    })
  }
  const templates: AicTemplate[] = []
  for (const t of Array.isArray(w.templates) ? w.templates : []) {
    if (templates.length >= AIC_TEMPLATE_MAX) break
    const clean = cleanTemplate(t)
    if (clean && !templates.some((o) => o.slug === clean.slug)) templates.push(clean)
  }
  const hex = (v: unknown) =>
    typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : ""
  const font = (v: unknown) => line(v, 60).replace(/[^\w ,.'-]/g, "")
  const th = w.theme
  const theme =
    th && hex(th.background) && hex(th.foreground) && hex(th.primary)
      ? {
          background: hex(th.background),
          foreground: hex(th.foreground),
          primary: hex(th.primary),
          primaryForeground: hex(th.primaryForeground) || "#ffffff",
          border: hex(th.border) || hex(th.foreground),
          fontSans: font(th.fontSans),
          fontHeading: font(th.fontHeading),
        }
      : null
  return {
    project: { id, name: line(w.project?.name, 120) || "Untitled project" },
    lenses,
    items,
    memories,
    templates,
    theme,
  }
}

// One template in the shape templates.js draws: a CSS grid of named areas, each a known wireframe block.
// Grid tracks and area names go into style properties in the browser, so only a narrow alphabet is allowed.
export function cleanTemplate(raw: unknown): AicTemplate | null {
  const t = raw as Partial<AicTemplate> | null
  if (!t || typeof t !== "object") return null
  const slug = line(t.slug, 40)
  if (!/^aic-[a-z0-9-]{1,36}$/.test(slug)) return null
  const name = line(t.name, 60)
  const track = /^(?:(?:auto|\d{1,2}(?:\.\d)?fr)(?: |$)){1,6}$/
  const cols = line(t.cols, 60)
  const rows = line(t.rows, 60)
  if (!name || !track.test(cols) || !track.test(rows)) return null
  if (!Array.isArray(t.areas) || t.areas.length !== rows.split(" ").length) return null
  const width = cols.split(" ").length
  const letters = new Set<string>()
  const areas: string[] = []
  for (const row of t.areas) {
    if (typeof row !== "string" || !/^[a-z.](?: [a-z.])*$/.test(row)) return null
    const cells = row.split(" ")
    if (cells.length !== width) return null
    for (const c of cells) if (c !== ".") letters.add(c)
    areas.push(row)
  }
  const blocks: AicTemplate["blocks"] = {}
  const given = t.blocks && typeof t.blocks === "object" ? t.blocks : {}
  for (const letter of letters) {
    const b = (given as Record<string, unknown>)[letter]
    if (!Array.isArray(b) || !WIREFRAME_KINDS.has(b[0] as string)) return null
    const caption = line(b[1], 60)
    if (!caption) return null
    const count = Number.isInteger(b[2]) ? Math.min(8, Math.max(1, b[2] as number)) : undefined
    blocks[letter] = count ? [b[0] as string, caption, count] : [b[0] as string, caption]
  }
  if (!letters.size) return null
  return {
    slug,
    name,
    blurb: line(t.blurb, 160),
    uses: line(t.uses, 80),
    cols,
    rows,
    areas,
    blocks,
  }
}

// A lens file with the AI Creatives block added or replaced. null when the result would pass the lens limit.
export function mergeLens(current: string, addition: string): string | null {
  const base = stripLens(current)
  const next = `${base}\n\n${AIC_BLOCK_START}\n${addition.trim()}\n${AIC_BLOCK_END}`
  return next.length <= LENS_MAX ? next : null
}
// The lens file without the AI Creatives block (a block missing its end marker runs to the end of the file).
export function stripLens(current: string): string {
  const start = current.indexOf(AIC_BLOCK_START)
  if (start < 0) return current.trim()
  const end = current.indexOf(AIC_BLOCK_END, start)
  const after = end < 0 ? "" : current.slice(end + AIC_BLOCK_END.length)
  return `${current.slice(0, start).trim()}${after.trim() ? `\n\n${after.trim()}` : ""}`.trim()
}
export function lensBlock(current: string): string {
  const start = current.indexOf(AIC_BLOCK_START)
  if (start < 0) return ""
  const end = current.indexOf(AIC_BLOCK_END, start)
  return current.slice(start + AIC_BLOCK_START.length, end < 0 ? undefined : end).trim()
}

export type AicStatus = "new" | "applied" | "changed" | "duplicate" | "too-long" | "empty"
export interface AicReview {
  lenses: { lens: AicLens; text: string; status: AicStatus; room: number }[]
  items: (AicItem & { status: AicStatus })[]
  memories: { text: string; topics: string[]; status: AicStatus }[]
  templates: (AicTemplate & { status: AicStatus })[]
  theme: AicTheme | null
}
export interface AicState {
  lenses: Record<string, string>
  items: AicItem[]
  // Memory texts this person already holds for the chosen repository (anything not forgotten).
  memories: string[]
  templates: AicTemplate[]
}

// What the kit proposes, set against what this person already has. Reads only.
export function reviewWorkspace(w: AicWorkspace, state: AicState): AicReview {
  return {
    lenses: AIC_LENSES.map((lens) => {
      const text = w.lenses[lens]
      const current = state.lenses[lens] ?? ""
      const had = lensBlock(current)
      const room =
        LENS_MAX - stripLens(current).length - AIC_BLOCK_START.length - AIC_BLOCK_END.length - 4
      const status: AicStatus = !text
        ? "empty"
        : had === text
          ? "applied"
          : mergeLens(current, text) === null
            ? "too-long"
            : had
              ? "changed"
              : "new"
      return { lens, text, status, room: Math.max(0, room) }
    }),
    items: w.items.map((i) => {
      const same = state.items.find((o) => o.id === i.id)
      const named = state.items.find(
        (o) => o.id !== i.id && o.kind === i.kind && o.name.toLowerCase() === i.name.toLowerCase(),
      )
      const status: AicStatus = same
        ? same.text === i.text && same.name === i.name && same.when === i.when
          ? "applied"
          : "changed"
        : named
          ? "duplicate"
          : "new"
      return { ...i, status }
    }),
    memories: w.memories.map((m) => ({
      ...m,
      status: state.memories.includes(m.text) ? ("applied" as const) : ("new" as const),
    })),
    templates: w.templates.map((t) => {
      const had = state.templates.find((o) => o.slug === t.slug)
      const status: AicStatus = !had
        ? "new"
        : JSON.stringify(had) === JSON.stringify(t)
          ? "applied"
          : "changed"
      return { ...t, status }
    }),
    theme: w.theme,
  }
}

export interface AicChoice {
  lenses: string[]
  items: string[]
  memories: string[]
  templates: string[]
}
export interface AicPlan {
  lenses: Record<string, string>
  items: AicItem[]
  memories: { text: string; topics: string[] }[]
  templates: AicTemplate[]
  counts: { lenses: number; items: number; memories: number; templates: number }
}

// The writes for exactly what the person ticked. Anything already in place, a duplicate or too long is left
// out, so applying twice changes nothing the second time. { error } when the result would break a limit.
export function planApply(
  w: AicWorkspace,
  state: AicState,
  choice: AicChoice,
): AicPlan | { error: "aic-too-many" } {
  const review = reviewWorkspace(w, state)
  const wants = (list: string[], id: string) => Array.isArray(list) && list.includes(id)
  const lenses: Record<string, string> = {}
  for (const l of review.lenses) {
    if (!wants(choice.lenses, l.lens) || (l.status !== "new" && l.status !== "changed")) continue
    const merged = mergeLens(state.lenses[l.lens] ?? "", l.text)
    if (merged) lenses[l.lens] = merged
  }
  const picked = review.items.filter(
    (i) => wants(choice.items, i.id) && (i.status === "new" || i.status === "changed"),
  )
  const items = state.items.map((o) => {
    const hit = picked.find((p) => p.id === o.id)
    // A changed item keeps the person's on/off choice.
    return hit
      ? {
          id: hit.id,
          kind: hit.kind,
          name: hit.name,
          text: hit.text,
          on: o.on,
          ...(hit.when ? { when: hit.when } : {}),
        }
      : o
  })
  for (const p of picked)
    if (!state.items.some((o) => o.id === p.id))
      items.push({
        id: p.id,
        kind: p.kind,
        name: p.name,
        text: p.text,
        on: true,
        ...(p.when ? { when: p.when } : {}),
      })
  if (items.length > ITEM_MAX) return { error: "aic-too-many" }
  const memories = review.memories
    .filter((m) => wants(choice.memories, m.text) && m.status === "new")
    .map(({ text, topics }) => ({ text, topics }))
  const chosen = review.templates.filter(
    (t) => wants(choice.templates, t.slug) && (t.status === "new" || t.status === "changed"),
  )
  const templates = [
    ...state.templates.map((o) => {
      const hit = chosen.find((c) => c.slug === o.slug)
      return hit ? stripStatus(hit) : o
    }),
    ...chosen.filter((c) => !state.templates.some((o) => o.slug === c.slug)).map(stripStatus),
  ]
  if (templates.length > AIC_TEMPLATE_MAX) return { error: "aic-too-many" }
  return {
    lenses,
    items,
    memories,
    templates,
    counts: {
      lenses: Object.keys(lenses).length,
      items: picked.length,
      memories: memories.length,
      templates: chosen.length,
    },
  }
}
const stripStatus = ({ status: _status, ...t }: AicTemplate & { status: AicStatus }): AicTemplate =>
  t

// What a person hears when something fails. Kept here so the page and the MCP tool say the same thing.
export const AIC_MESSAGES: Record<string, string> = {
  "app-bad-url":
    "Use an https address with a public host name that returns a workspace file. Addresses with sign-in details, IP addresses or local names aren't accepted.",
  "app-no-workspace":
    "That address didn't return a Replica workspace file (format “aicreatives.replica-workspace”, version 1).",
  "app-bad-token":
    "That token has spaces or unusual characters. Paste it again, or leave it empty.",
  "app-in-use":
    "Another app is connected. Disconnect it first: one design system is applied at a time.",
  "aic-off": "AI Creatives isn't set up on this Replica yet.",
  "aic-bad-key":
    "AI Creatives didn't accept that key. Create a read-only key in the studio and paste it here.",
  "aic-unreachable": "AI Creatives couldn't be reached. Try again in a minute.",
  "aic-not-found": "That project wasn't found for this key.",
  "aic-no-workspace":
    "This AI Creatives server doesn't offer the Replica workspace file yet. It needs a newer version of the studio.",
  "aic-forbidden":
    "This key isn't allowed to do that. Recording a build needs a key with write access.",
  "aic-rate": "AI Creatives is limiting requests for this key. Try again shortly.",
  "aic-not-connected": "Connect AI Creatives first.",
  "aic-changed": "The kit changed in AI Creatives while you were reviewing. Review it again.",
  "aic-too-many":
    "That would pass the limit of 40 Customize items or 12 templates. Untick a few, or remove some first.",
  "aic-no-handoff":
    "No saved handoff matches the kit you applied. Someone saves the handoff in AI Creatives first; then the build can be recorded on it.",
  "aic-bad-link": "Only a preview link from this Replica can be recorded.",
  "aic-not-built": "Build the prototype first. A build is what gets recorded.",
}

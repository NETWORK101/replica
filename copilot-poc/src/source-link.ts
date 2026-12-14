// Add a source: what a pasted link is, and which hosts the Worker may open. Only public https pages on the default
// port are fetched; this computer, private networks and anything with credentials are refused before any request.
export type SourceKind = "page" | "image" | "github" | "figma" | "local" | "bad"
export type SourceGuess = { kind: SourceKind; url?: string; repo?: string; folder?: string }

const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/
const PRIVATE_SUFFIXES = [".local", ".internal", ".localhost", ".localdomain", ".home.arpa"]
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g

// Validates what the dialog's repository fields send. The folder has no leading or trailing slash.
export function repoSource(repo: string, folder = ""): { repo: string; folder: string } | null {
  if (!REPO.test(repo) || repo.split("/").some((part) => part === "." || part === "..")) return null
  const dir = folder.replace(/^\/+|\/+$/g, "")
  if (dir.length > 300 || dir.includes("\\") || dir.split("/").includes("..")) return null
  return { repo, folder: dir }
}

function privateIPv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  )
}

// `host` is URL.hostname, so numeric forms (2130706433, 0x7f.1) have already become dotted IPv4.
function blockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "")
  if (!h || h.startsWith("[")) return true
  if (!h.includes(".")) return true
  if (PRIVATE_SUFFIXES.some((s) => h.endsWith(s))) return true
  return privateIPv4(h)
}

export function allowedUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return (
      u.protocol === "https:" &&
      u.port === "" &&
      !u.username &&
      !u.password &&
      !blockedHost(u.hostname)
    )
  } catch {
    return false
  }
}

export function classifySource(input: string): SourceGuess {
  const text = input.trim()
  if (!text) return { kind: "bad" }
  if (/^(file:|[/~\\]|\.{1,2}[/\\]|[a-z]:[/\\])/i.test(text)) return { kind: "local" }
  let u: URL
  try {
    u = new URL(text.includes("://") ? text : `https://${text}`)
  } catch {
    return { kind: "bad" }
  }
  if (blockedHost(u.hostname)) return { kind: "local" }
  const host = u.hostname.toLowerCase()
  if (host === "figma.com" || host.endsWith(".figma.com")) return { kind: "figma" }
  if (host === "github.com") {
    const parts = u.pathname.split("/").filter(Boolean)
    const repo = parts.slice(0, 2).join("/")
    const whole = parts.length === 2
    const tree = parts.length >= 4 && parts[2] === "tree"
    const found = whole || tree ? repoSource(repo, tree ? parts.slice(4).join("/") : "") : null
    if (found) return { kind: "github", ...found }
  }
  if (!allowedUrl(u.href)) return { kind: "bad" }
  return { kind: /\.(png|jpe?g)$/i.test(u.pathname) ? "image" : "page", url: u.href }
}

// The trimmed title, otherwise host plus path with separators as spaces. Never empty, at most 120 characters.
export function sourceName(url: string, title?: string): string {
  const clean = (s: string) => s.replace(CONTROL, "").trim().slice(0, 120).trim()
  const fromTitle = clean(title ?? "")
  if (fromTitle) return fromTitle
  let text = url
  try {
    const u = new URL(url)
    text = `${u.hostname} ${u.pathname}`
  } catch {
    // not a URL: name it by the text itself
  }
  return clean(text.replace(/[/\-_]+/g, " ").replace(/\s+/g, " ")) || "Source"
}

// The stored picture's limit, in base64 characters: the same as Import image.
export const IMAGE_LIMIT = 1_500_000
export function fitsImageLimit(base64Length: number): boolean {
  return base64Length <= IMAGE_LIMIT
}

export type SourceLink = { kind: "page" | "image"; url: string }
export type SourceRequest = { link?: SourceLink; repo?: string; folder: string; name: string }
type SourceRefusal = { error: "source-figma" | "source-local" | "source-bad"; status: 400 }

// The import route's body: fields of any other type count as absent. A GitHub link becomes the repository.
export function sourceRequest(body: Record<string, unknown>): SourceRequest | SourceRefusal {
  const text = (v: unknown) => (typeof v === "string" ? v : "")
  const bad: SourceRefusal = { error: "source-bad", status: 400 }
  const out: SourceRequest = { folder: "", name: text(body.name).replace(CONTROL, "").trim() }
  const link = text(body.link).trim()
  if (link) {
    if (link.length > 2000) return bad
    const guess = classifySource(link)
    if (guess.kind === "figma") return { error: "source-figma", status: 400 }
    if (guess.kind === "local") return { error: "source-local", status: 400 }
    if (guess.kind === "github") {
      out.repo = guess.repo
      out.folder = guess.folder ?? ""
    } else if ((guess.kind === "page" || guess.kind === "image") && guess.url)
      out.link = { kind: guess.kind, url: guess.url }
    else return bad
  }
  const repo = text(body.repo).trim()
  if (repo && !out.repo) {
    const found = repoSource(repo, text(body.folder))
    if (!found) return bad
    out.repo = found.repo
    out.folder = found.folder
  }
  if (!out.link && !out.repo) return bad
  return out
}

// Which picture the template gets: the link, else the repository's own picture, else a capture of its website.
export function pictureSource(
  link: SourceLink | undefined,
  repo: { picture?: { mime: string; data: string }; homepage?: string } | undefined,
): { capture: SourceLink } | { picture: { mime: string; data: string } } | null {
  if (link) return { capture: link }
  if (repo?.picture) return { picture: repo.picture }
  if (repo?.homepage && allowedUrl(repo.homepage))
    return { capture: { kind: "page", url: repo.homepage } }
  return null
}

const FROM_REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}(\/.{1,300})?$/
// eslint-disable-next-line no-control-regex
const CONTROL_BUT_LINES = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
// eslint-disable-next-line no-control-regex
const HAS_CONTROL = /[\u0000-\u001f\u007f-\u009f]/

// What the seat keeps from an import: fields that fail their checks are dropped, not refused.
export function sourceFields(body: Record<string, unknown>): {
  from?: string
  fromRepo?: string
  context?: string
} {
  const out: { from?: string; fromRepo?: string; context?: string } = {}
  const { from, fromRepo, context } = body
  if (typeof from === "string" && from.length <= 2000 && allowedUrl(from)) out.from = from
  if (
    typeof fromRepo === "string" &&
    FROM_REPO.test(fromRepo) &&
    !HAS_CONTROL.test(fromRepo) &&
    !fromRepo.split("/").some((part) => part === "." || part === "..")
  )
    out.fromRepo = fromRepo
  if (typeof context === "string") {
    const clean = context.replace(CONTROL_BUT_LINES, "").trim().slice(0, 1800).trim()
    if (clean) out.context = clean
  }
  return out
}

// The brief, a blank line, then the project's context; the whole held to the brief's 3,000 characters.
export function briefWithContext(brief: string, context: string): string {
  return (context ? `${brief}\n\n${context}` : brief).slice(0, 3000)
}

// Add a source: what a pasted link is, and which hosts the Worker may open. Only public https pages on the default
// port are fetched; this computer, private networks and anything with credentials are refused before any request.
export type SourceKind = "page" | "image" | "github" | "figma" | "local" | "bad"
export type SourceGuess = {
  kind: SourceKind
  url?: string
  repo?: string
  folder?: string
  ref?: string
}

const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/
const REF = /^[\w.-]{1,100}$/
// First path segments on github.com that are GitHub's own pages, not owners.
const NOT_OWNERS = new Set(
  "orgs topics features settings marketplace explore sponsors about pricing login search notifications pulls issues collections enterprise apps".split(
    " ",
  ),
)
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
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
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
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return { kind: "bad" }
  }
  if (blockedHost(u.hostname)) return { kind: "local" }
  const host = u.hostname.toLowerCase()
  if (host === "figma.com" || host.endsWith(".figma.com")) return { kind: "figma" }
  const parts = u.pathname.split("/").filter(Boolean)
  if (
    (host === "github.com" || host === "www.github.com") &&
    !NOT_OWNERS.has(parts[0]?.toLowerCase())
  ) {
    const repo = parts.slice(0, 2).join("/")
    const whole = parts.length === 2
    // A tree link's branch is one segment: a branch with a slash can't be told from a folder.
    const tree = parts.length >= 4 && parts[2] === "tree"
    const found = whole || tree ? repoSource(repo, tree ? parts.slice(4).join("/") : "") : null
    if (found)
      return { kind: "github", ...found, ...(tree && REF.test(parts[3]) ? { ref: parts[3] } : {}) }
  }
  if (!allowedUrl(u.href)) return { kind: "bad" }
  return { kind: /\.(png|jpe?g)$/i.test(u.pathname) ? "image" : "page", url: u.href }
}

// The container wraps a brief in <<< and >>>: text that reaches a brief (a name, a page title, a repository's
// context) never carries a run of three, so it can't close the block. The one implementation; source-repo.ts takes it
// as a parameter.
export function neutraliseFences(text: string): string {
  return text.replace(/<{3,}/g, "‹").replace(/>{3,}/g, "›")
}

// The trimmed title, otherwise host plus path with separators as spaces. Never empty, at most 120 characters. A
// control character is a space, so "A\nB" reads "A B".
export function sourceName(url: string, title?: string): string {
  const clean = (s: string) =>
    neutraliseFences(s.replace(CONTROL, " ").replace(/\s+/g, " ")).trim().slice(0, 120).trim()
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

// The stored picture's limit, in base64 characters: the same as Import image (SQLite-backed DO values allow 2 MB).
export const IMAGE_LIMIT = 1_500_000
// The same limit in bytes: what may be read before encoding (1,125,000).
export const IMAGE_BYTES = (IMAGE_LIMIT / 4) * 3
export function fitsImageLimit(base64Length: number): boolean {
  return base64Length <= IMAGE_LIMIT
}

export type SourceLink = { kind: "page" | "image"; url: string }
export type SourceRequest = {
  link?: SourceLink
  repo?: string
  folder: string
  ref?: string
  name: string
}
type SourceRefusal = {
  error: "source-figma" | "source-local" | "source-bad" | "source-repo-bad"
  status: 400
}

// The repository field: owner/name, or a GitHub repository or folder link pasted into it.
function repoField(text: string): { repo: string; folder: string; ref?: string } | null {
  if (repoSource(text)) return { repo: text, folder: "" }
  if (text.length > 2000) return null
  const guess = classifySource(text)
  if (guess.kind !== "github" || !guess.repo) return null
  return { repo: guess.repo, folder: guess.folder ?? "", ...(guess.ref ? { ref: guess.ref } : {}) }
}

// The import route's body: fields of any other type count as absent. A GitHub link becomes the repository; the
// Folder field fills in a folder the link or repository field doesn't name.
export function sourceRequest(body: Record<string, unknown>): SourceRequest | SourceRefusal {
  const text = (v: unknown) => (typeof v === "string" ? v : "")
  const bad: SourceRefusal = { error: "source-bad", status: 400 }
  const repoBad: SourceRefusal = { error: "source-repo-bad", status: 400 }
  const out: SourceRequest = {
    folder: "",
    name: neutraliseFences(text(body.name).replace(CONTROL, "")).trim(),
  }
  let github: { repo: string; folder: string; ref?: string } | undefined
  const link = text(body.link).trim()
  if (link) {
    if (link.length > 2000) return bad
    const guess = classifySource(link)
    if (guess.kind === "figma") return { error: "source-figma", status: 400 }
    if (guess.kind === "local") return { error: "source-local", status: 400 }
    if (guess.kind === "github" && guess.repo)
      github = {
        repo: guess.repo,
        folder: guess.folder ?? "",
        ...(guess.ref ? { ref: guess.ref } : {}),
      }
    else if ((guess.kind === "page" || guess.kind === "image") && guess.url)
      out.link = { kind: guess.kind, url: guess.url }
    else return bad
  }
  const folderText = text(body.folder).trim()
  // One rule, whichever box the link is in: a filled Folder field wins over the link's own folder.
  if (github && folderText) github.folder = folderText
  const repoText = text(body.repo).trim()
  if (repoText) {
    const field = repoField(repoText)
    if (!field) return repoBad
    // A GitHub link and a different repository in the field: which one was meant is unclear.
    if (github && github.repo.toLowerCase() !== field.repo.toLowerCase()) return repoBad
    github ??= { ...field, folder: folderText || field.folder }
  }
  if (github) {
    const found = repoSource(github.repo, github.folder)
    if (!found || (folderText && !repoSource(github.repo, folderText))) return repoBad
    out.repo = found.repo
    out.folder = found.folder
    if (github.ref) out.ref = github.ref
  }
  if (!out.link && !out.repo) return bad
  return out
}

// A repository's homepage, read like a pasted link: a bare domain gets https and http is upgraded.
export function repoHomepage(raw: string): SourceLink | undefined {
  const text = raw.trim().replace(/^http:\/\//i, "https://")
  if (!text || text.length > 2000) return undefined
  const guess = classifySource(text)
  return (guess.kind === "page" || guess.kind === "image") && guess.url
    ? { kind: guess.kind, url: guess.url }
    : undefined
}

// Which picture the template gets: the link, else the repository's own picture, else a capture of its website.
export function pictureSource(
  link: SourceLink | undefined,
  repo: { picture?: { mime: string; data: string }; homepage?: string } | undefined,
): { capture: SourceLink } | { picture: { mime: string; data: string } } | null {
  if (link) return { capture: link }
  if (repo?.picture) return { picture: repo.picture }
  const home = repo?.homepage ? repoHomepage(repo.homepage) : undefined
  return home ? { capture: home } : null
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

// The brief, a blank line, then the project's context; the whole held to the brief's 3,000 characters and free of
// delimiter runs, whatever the name, title or context held.
export function briefWithContext(brief: string, context: string): string {
  return neutraliseFences(context ? `${brief}\n\n${context}` : brief).slice(0, 3000)
}

// Save details: a name or description as stored. Control characters but tab and newline go, delimiter runs are
// neutralised (the container wraps briefs in <<< and >>>), and the text is held to `max`. Not a string: undefined.
export function detailText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined
  return neutraliseFences(value.replace(CONTROL_BUT_LINES, "")).trim().slice(0, max).trim()
}

// Save details: a brief sent with the details replaces the stored one. Otherwise an imported template (image or Add a
// source) and one whose brief was written by hand keep theirs; a Figma template's brief follows its details.
export function briefAfterEdit(
  t: { source?: string; brief?: string; briefEdited?: boolean },
  sent: string | undefined,
  derived: () => string,
): string {
  if (sent) return sent
  if (t.source === "image" || t.briefEdited) return t.brief ?? ""
  return derived()
}

type Failure = { error: string; status: number }
type Picture = { mime: string; data: string }
// What an import needs from the seat and the browser, passed in so the order can be tested without a Worker.
export type SourceImportDeps<T> = {
  hasBrowser: boolean
  takeSourceImport: () => Promise<boolean>
  readRepoSource: (
    repo: string,
    folder: string,
    opts: { ref?: string; wantPicture: boolean },
  ) => Promise<{ context: string; picture?: Picture; homepage?: string } | Failure>
  capture: (url: string) => Promise<(Picture & { title: string }) | Failure>
  fetchImage: (url: string) => Promise<Picture | Failure>
  importImage: (
    input: { name: string } & Picture,
    source: { from?: string; fromRepo?: string; context?: string },
  ) => Promise<T | Failure>
}

// A picture of a link. An image link that turns out to be a web page is captured as a page instead.
async function linkPicture<T>(
  link: SourceLink,
  deps: SourceImportDeps<T>,
): Promise<(Picture & { title: string }) | Failure> {
  if (link.kind === "image") {
    const image = await deps.fetchImage(link.url)
    if (!("error" in image)) return { ...image, title: "" }
    if (image.error !== "source-not-image") return image
  }
  if (!deps.hasBrowser) return { error: "source-no-browser", status: 503 }
  return deps.capture(link.url)
}

// Add a source: a link or repository becomes a template. The rate limit is taken before any outside read, so failures
// count against it; every outside read happens before importImage, so a failed import leaves no template behind.
export async function runSourceImport<T>(
  body: Record<string, unknown>,
  deps: SourceImportDeps<T>,
): Promise<T | Failure> {
  const req = sourceRequest(body)
  if ("error" in req) return req
  if (!(await deps.takeSourceImport())) return { error: "source-rate", status: 429 }
  const repo = req.repo
    ? await deps.readRepoSource(req.repo, req.folder, {
        ...(req.ref ? { ref: req.ref } : {}),
        wantPicture: !req.link,
      })
    : undefined
  if (repo && "error" in repo) return repo
  const noPicture = { error: "source-repo-no-picture", status: 422 }
  const choice = pictureSource(req.link, repo)
  if (!choice) return noPicture
  let picture: Picture
  let title = ""
  if ("capture" in choice) {
    const shot = await linkPicture(choice.capture, deps)
    // Without a link, the repository's website was the last chance for a picture.
    if ("error" in shot) return req.link ? shot : noPicture
    picture = { mime: shot.mime, data: shot.data }
    title = shot.title
  } else picture = choice.picture
  const fromRepo = req.repo && (req.folder ? `${req.repo}/${req.folder}` : req.repo)
  const name =
    req.name ||
    (req.link
      ? sourceName(req.link.url, title)
      : req.folder.split("/").pop() || req.repo?.split("/")[1] || "Source")
  return deps.importImage(
    { name, mime: picture.mime, data: picture.data },
    {
      ...(req.link ? { from: req.link.url } : {}),
      ...(fromRepo ? { fromRepo } : {}),
      ...(repo ? { context: repo.context } : {}),
    },
  )
}

// A capture's page status: goto's own, or, when goto timed out, the last main-frame answer that was not a redirect.
// 0 means the page never answered (a redirect alone is not an answer), so nothing is captured.
export function settledStatus(goto: number | "timeout", answers: number[]): number {
  if (goto !== "timeout") return goto
  return answers.findLast((s) => s < 300 || s >= 400) ?? 0
}

// The work's value, or null once `ms` pass first. A value that arrives after the deadline goes to `abandon` (to close
// a browser nobody will use); a late failure is ignored.
export async function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  abandon: (late: T) => unknown,
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let late = false
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      late = true
      resolve(null)
    }, ms)
  })
  work.then(
    (value) => {
      if (late) abandon(value)
    },
    () => {},
  )
  try {
    return await Promise.race([work, deadline])
  } finally {
    clearTimeout(timer)
  }
}

// Puppeteer's TimeoutError, or anything that names itself so (a second copy of the class would fail instanceof).
export function isTimeout(
  error: unknown,
  kind: abstract new (...args: never[]) => unknown,
): boolean {
  return (
    error instanceof kind ||
    (typeof error === "object" &&
      error !== null &&
      (error as { name?: unknown }).name === "TimeoutError")
  )
}

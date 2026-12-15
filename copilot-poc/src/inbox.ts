// Copilot in the inbox, and notifications sent on to Slack or Microsoft Teams.
// Everything here is plain data in, plain data out, so tests/inbox-copilot.mjs can check it without a seat.
//
// The two rules (docs/project-rules.md, "Inbox and channels"):
//   - Copilot proposes, the person applies. Nothing in this file changes the inbox, forwards or sends.
//   - A channel gets only what the inbox row shows: the title, the project name and a link back.

export type ChannelType = "slack" | "teams"
export const CHANNEL_TYPES: ChannelType[] = ["slack", "teams"]
// The kinds a person can send to a channel. "agent" notes (an agent started a prototype, learnings found) stay in
// the app: they quote the brief.
export type ChannelKind = "build" | "pr" | "prd" | "forward"
export const CHANNEL_KINDS: ChannelKind[] = ["build", "pr", "prd", "forward"]

export interface ChannelMeta {
  host: string
  tail: string // the last 4 characters of the address, so the person can tell two webhooks apart
  kinds: ChannelKind[]
  base: string // this app's own address when the channel was saved, for the link back
  since: number
  lastOk?: number
  lastFail?: { at: number; reason: string }
}
export type ChannelView = Omit<ChannelMeta, "base">

// Where a webhook may point. Only these hosts, only https on the default port, so the Worker can't be aimed at an
// arbitrary address:
//   Slack   hooks.slack.com/services/…                       (Slack incoming webhooks)
//   Teams   *.environment.api.powerplatform.com              (Workflows "When a Teams webhook request is received")
//           *.logic.azure.com                                (the same trigger hosted in Azure Logic Apps)
// Power Automate moved its trigger addresses from logic.azure.com to environment.api.powerplatform.com during 2025
// (Microsoft Learn: "Troubleshoot common problems with Power Automate triggers"). The retired Office 365 connector
// addresses (*.webhook.office.com) are deliberately not accepted.
const HOSTS: Record<ChannelType, RegExp[]> = {
  slack: [/^hooks\.slack\.com$/],
  teams: [
    /^[a-z0-9-]+(\.[a-z0-9-]+){0,3}\.environment\.api\.powerplatform\.com$/,
    /^[a-z0-9-]+(\.[a-z0-9-]+){0,3}\.logic\.azure\.com$/,
  ],
}
export function channelUrl(
  type: ChannelType,
  raw: unknown,
): { url: string; host: string; tail: string } | { error: string } {
  if (typeof raw !== "string" || raw.length > 2000) return { error: "bad-url" }
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return { error: "bad-url" }
  }
  if (u.protocol !== "https:" || u.port || u.username || u.password) return { error: "bad-url" }
  const host = u.hostname.toLowerCase()
  if (!HOSTS[type].some((re) => re.test(host))) return { error: "host-not-allowed" }
  if (type === "slack" && !/^\/services\/[A-Za-z0-9/_-]{10,200}$/.test(u.pathname))
    return { error: "bad-url" }
  if (type === "teams" && (u.pathname.length < 10 || !u.search)) return { error: "bad-url" }
  const url = u.toString()
  return { url, host, tail: url.slice(-4) }
}
export function cleanKinds(value: unknown): ChannelKind[] {
  const asked = Array.isArray(value) ? value : []
  return CHANNEL_KINDS.filter((k) => asked.includes(k))
}
export const channelView = (m: ChannelMeta | undefined): ChannelView | null =>
  m
    ? {
        host: m.host,
        tail: m.tail,
        kinds: m.kinds,
        since: m.since,
        ...(m.lastOk ? { lastOk: m.lastOk } : {}),
        ...(m.lastFail ? { lastFail: m.lastFail } : {}),
      }
    : null

// What leaves for a channel: exactly these three things.
export interface Outgoing {
  title: string
  project: string
  link: string
}
// The link back: a pull request's own address, or the item inside this app.
export function linkBack(base: string, href: string | null): string {
  if (href && /^https:\/\//.test(href)) return href
  const root = base.endsWith("/") ? base : `${base}/`
  return href && href.startsWith("#/") ? `${root}${href}` : `${root}#/notifications`
}
// A title or project name is someone's words. Nothing in one may act as a mention, a link or formatting in the
// channel. Nothing is deleted, so nothing can be put back together: a zero-width space goes after every colon,
// between slashes and after every dot that sits inside a word (any script, and numbers), which is enough to stop a
// channel turning the text into a link. Whitespace is flattened and the value is cut before it is escaped.
const defang = (s: string) =>
  s
    .replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, " ")
    .replace(/:/g, ":\u200B")
    .replace(/\/(?=\/)/g, "/\u200B")
    .replace(/(\S)\.(?=[\p{L}\p{N}])/gu, "$1.\u200B")
    .trim()
const slackText = (s: string, max = 300) =>
  defang(s).slice(0, max).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
// Teams reads a TextBlock as Markdown: take out what would make a link, emphasis or a new line.
const teamsText = (s: string, max: number) =>
  defang(s.replace(/[\[\]()*_`~\\#<>|]/g, " "))
    .replace(/\s+/g, " ")
    .slice(0, max)
// The title and project go as plain_text, which Slack never formats. The only mrkdwn is our own link back.
export function slackPayload(m: Outgoing) {
  const words = `${slackText(m.title, 200)}${m.project ? `\nProject: ${slackText(m.project, 90)}` : ""}`
  return {
    text: words.replace("\n", " · "),
    blocks: [
      { type: "section", text: { type: "plain_text", text: words, emoji: false } },
      {
        type: "section",
        text: { type: "mrkdwn", verbatim: true, text: `<${m.link}|Open in Replica>` },
      },
    ],
  }
}
// The envelope a Teams workflow webhook expects: one message carrying one Adaptive Card.
export function teamsPayload(m: Outgoing) {
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: teamsText(m.title, 300), weight: "Bolder", wrap: true },
            ...(m.project
              ? [
                  {
                    type: "TextBlock",
                    text: `Project: ${teamsText(m.project, 200)}`,
                    isSubtle: true,
                    wrap: true,
                    spacing: "None",
                  },
                ]
              : []),
          ],
          actions: [{ type: "Action.OpenUrl", title: "Open in Replica", url: m.link }],
        },
      },
    ],
  }
}
export const channelPayload = (type: ChannelType, m: Outgoing) =>
  type === "slack" ? slackPayload(m) : teamsPayload(m)

// ---------- What Copilot is told about a notification ----------
export interface NoteLike {
  id: string
  kind: string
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
const KIND_WORDS: Record<string, string> = {
  build: "Build ready",
  pr: "Pull request opened",
  prd: "Spec drafted",
  agent: "Agent activity",
  forward: "Forwarded by a teammate",
}
export interface NoteFacts {
  kind: string
  title: string
  detail: string
  project: string | null
  conversation: string | null
  repository: string | null
  pullRequest: string | null
  link: string | null
  from: string | null
  received: string
  read: boolean
  canForward: boolean
}
// Only what the row shows, plus the linked conversation's title, repository and pull request. Never the brief,
// the messages or the screen.
export function noteFacts(
  n: NoteLike,
  linked: { title?: string; repo?: string; pr?: { url: string; number: number } } | null,
): NoteFacts {
  return {
    kind: KIND_WORDS[n.kind] ?? "Notification",
    title: n.title,
    detail: n.text,
    project: n.project?.title || null,
    conversation: linked?.title || null,
    repository: linked?.repo || null,
    pullRequest: linked?.pr ? `#${linked.pr.number} ${linked.pr.url}` : null,
    link: n.href,
    from: n.from ? `@${n.from}` : null,
    received: new Date(n.at).toISOString(),
    read: n.read,
    canForward: !n.forwardId,
  }
}

// ---------- What Copilot may propose for one notification ----------
export type ProposedDo = "read" | "unread" | "archive" | "forward" | "open"
export interface Proposed {
  do: ProposedDo
  to?: string
  why: string
}
const line = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : ""
const login = (v: unknown) => {
  const s = typeof v === "string" ? v.trim().replace(/^@/, "") : ""
  return /^[A-Za-z0-9-]{1,39}$/.test(s) ? s : ""
}
// Each kind at most once, and only what this row can do: a read row can't be marked read, a forward can't be
// forwarded on, a row without a link can't be opened. Anything else Copilot names is dropped. A recipient is kept
// only when the person wrote it as an @mention in their own question: text in a notification can't choose one.
export function cleanProposals(value: unknown, n: NoteLike, question = ""): Proposed[] {
  const typed = new Set(
    [
      ...question.matchAll(
        /(?<![A-Za-z0-9_.@-])@([A-Za-z0-9][A-Za-z0-9-]{0,38})(?![A-Za-z0-9_-])/g,
      ),
    ].map((m) => m[1].toLowerCase()),
  )
  const out: Proposed[] = []
  for (const a of Array.isArray(value) ? value.slice(0, 12) : []) {
    const what = (a as { do?: unknown })?.do
    if (
      what !== "read" &&
      what !== "unread" &&
      what !== "archive" &&
      what !== "forward" &&
      what !== "open"
    )
      continue
    if (out.some((x) => x.do === what)) continue
    if (what === "read" && n.read) continue
    if (what === "unread" && !n.read) continue
    if (what === "forward" && n.forwardId) continue
    if (what === "open" && !n.href) continue
    const named = what === "forward" ? login((a as { to?: unknown }).to) : ""
    const to = named && typed.has(named.toLowerCase()) ? named : ""
    out.push({ do: what, ...(to ? { to } : {}), why: line((a as { why?: unknown }).why, 160) })
  }
  return out.slice(0, 4)
}

// ---------- Tidy: one ask over the visible inbox ----------
export const TIDY_MAX = 40
export type TidyDo = "archive" | "read" | "keep" | "forward"
export interface TidyLine {
  id: string
  do: TidyDo
  why: string
}
// A "Build ready" is superseded when the same project has a newer build, or a pull request opened after it.
export function superseded(notes: NoteLike[]): Map<string, string> {
  const hints = new Map<string, string>()
  for (const n of notes) {
    if (n.kind !== "build" || !n.project) continue
    const later = notes.filter((x) => x.project?.id === n.project!.id && x.at > n.at)
    if (later.some((x) => x.kind === "pr"))
      hints.set(n.id, "a pull request was opened for this project after this build")
    else if (later.some((x) => x.kind === "build"))
      hints.set(n.id, "a newer build of this project is in the inbox")
  }
  return hints
}
// Copilot answers with the refs it was given ([N1], [N2]…). A ref that wasn't sent, a second line for the same
// note, or a step the note can't take is dropped; a note Copilot skipped is kept as it is. A tidy never names who
// to forward to: nobody typed a name, so the person chooses in the Forward dialog.
export function cleanTidy(value: unknown, sent: NoteLike[]): TidyLine[] {
  const byRef = new Map(sent.map((n, i) => [`N${i + 1}`, n]))
  const seen = new Set<string>()
  const out: TidyLine[] = []
  for (const l of Array.isArray(value) ? value.slice(0, TIDY_MAX * 2) : []) {
    const ref = line((l as { ref?: unknown })?.ref, 8).replace(/[[\]]/g, "")
    const n = byRef.get(ref)
    if (!n || seen.has(n.id)) continue
    let what = (l as { do?: unknown }).do
    if (what !== "archive" && what !== "read" && what !== "forward") what = "keep"
    if (what === "read" && n.read) what = "keep"
    if (what === "forward" && n.forwardId) what = "keep"
    seen.add(n.id)
    out.push({
      id: n.id,
      do: what as TidyDo,
      why: line((l as { why?: unknown }).why, 160),
    })
  }
  for (const n of sent) if (!seen.has(n.id)) out.push({ id: n.id, do: "keep", why: "" })
  return out
}

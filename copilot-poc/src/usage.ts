// Usage totals across every seat, for the people who run this deployment (GET /api/usage, FEEDBACK_READERS only).
// Counts only: an event name, a day, an opaque seat id and, for two events, a hash of the repository name.
// Never a login, a repository name, message text or prototype content. Kept in the shared "inbox:metrics" object.
export const USAGE_DAYS_KEPT = 400
// The events that say a repository is in use: one with a prototype started in it, one that received a pull request.
export const REPO_EVENTS = ["prototype_registered", "pull_request_opened"] as const

export const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)

/** A short one-way hash, so a repository can be counted once without its name being stored. */
export async function shortHash(text: string): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text.toLowerCase())),
  )
  return [...bytes.slice(0, 10)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export interface Tally {
  n: string
  who: string
  at: number
  repo?: string | null
}

/** What one event writes, given what is already stored under those keys. */
export function tallyWrites(
  t: Tally,
  stored: Map<string, unknown>,
): Record<string, number | string> {
  const day = dayOf(t.at)
  const count = `mx:${day}:${t.n}`
  const out: Record<string, number | string> = {
    [count]: (Number(stored.get(count)) || 0) + 1,
    [`mu:${day}:${t.who}`]: 1,
  }
  if (!stored.has(`mp:${t.who}`)) out[`mp:${t.who}`] = day
  if (
    t.repo &&
    (REPO_EVENTS as readonly string[]).includes(t.n) &&
    !stored.has(`mr:${t.n}:${t.repo}`)
  )
    out[`mr:${t.n}:${t.repo}`] = day
  return out
}
export const tallyKeys = (t: Tally) => {
  const day = dayOf(t.at)
  return [`mx:${day}:${t.n}`, `mp:${t.who}`, ...(t.repo ? [`mr:${t.n}:${t.repo}`] : [])]
}

export const STARTED = "container_started"

/** The report, from every stored key. */
export function summarize(stored: Map<string, unknown>, now: number) {
  const since = (days: number) => dayOf(now - (days - 1) * 86_400_000)
  const active = { today: new Set<string>(), week: new Set<string>(), month: new Set<string>() }
  const events: Record<string, { last30: number; total: number }> = {}
  const days: Record<string, { seats: number; starts: number; events: number }> = {}
  const repos = { withPrototype: 0, withPullRequest: 0 }
  const starts = { today: 0, last7Days: 0, last30Days: 0, total: 0 }
  let seats = 0
  for (let i = 29; i >= 0; i--)
    days[dayOf(now - i * 86_400_000)] = { seats: 0, starts: 0, events: 0 }
  for (const [key, value] of stored) {
    const [kind, a, b] = key.split(":")
    const n = Number(value) || 0
    if (kind === "mp") seats++
    else if (kind === "mr") {
      if (a === "pull_request_opened") repos.withPullRequest++
      else repos.withPrototype++
    } else if (kind === "mu") {
      if (a >= since(1)) active.today.add(b)
      if (a >= since(7)) active.week.add(b)
      if (a >= since(30)) active.month.add(b)
      if (days[a]) days[a].seats++
    } else if (kind === "mx" && b === STARTED) {
      starts.total += n
      if (a >= since(1)) starts.today += n
      if (a >= since(7)) starts.last7Days += n
      if (a >= since(30)) starts.last30Days += n
      if (days[a]) days[a].starts += n
    } else if (kind === "mx") {
      const e = (events[b] ??= { last30: 0, total: 0 })
      e.total += n
      if (a >= since(30)) e.last30 += n
      if (days[a]) days[a].events += n
    }
  }
  return {
    asOf: new Date(now).toISOString(),
    seats: {
      everUsed: seats,
      activeToday: active.today.size,
      active7Days: active.week.size,
      active30Days: active.month.size,
    },
    instancesStarted: starts,
    repositories: repos,
    events,
    days,
    note: "Counted from the day this was deployed, in UTC days. A workspace is one signed-in GitHub account's seat; an instance is the container a seat starts when it asks Copilot, which sleeps after 3 idle minutes. Replica opens pull requests in repositories that exist; it does not create repositories.",
  }
}

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The daily page: the totals, 30 days by day, and the newest feedback notes. Every value is escaped. */
export function reportHtml(
  u: ReturnType<typeof summarize>,
  feedback: Array<{ login: string; kind: string; text: string; page: string | null; at: number }>,
): string {
  const tile = (n: number, label: string) =>
    `<div class="t"><b>${n}</b><span>${esc(label)}</span></div>`
  const dayRows = Object.entries(u.days)
    .reverse()
    .map(
      ([d, v]) =>
        `<tr><th scope="row">${esc(d)}</th><td>${v.seats}</td><td>${v.starts}</td><td>${v.events}</td></tr>`,
    )
    .join("")
  const eventRows = Object.entries(u.events)
    .sort((a, b) => b[1].last30 - a[1].last30)
    .map(
      ([n, v]) =>
        `<tr><th scope="row">${esc(n.replace(/_/g, " "))}</th><td>${v.last30}</td><td>${v.total}</td></tr>`,
    )
    .join("")
  const notes = feedback
    .slice(0, 50)
    .map(
      (f) =>
        `<li><p class="m">${esc(new Date(f.at).toISOString().slice(0, 16).replace("T", " "))} UTC · ${esc(f.kind)} · ${esc(f.login)}${f.page ? ` · ${esc(f.page)}` : ""}</p><p>${esc(f.text)}</p></li>`,
    )
    .join("")
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Replica usage</title>
<style>body{font:16px/1.5 system-ui,sans-serif;color:#1f2328;background:#fff;max-width:860px;margin:0 auto;padding:32px 20px 64px}h1{font-size:26px;margin:0}h2{font-size:18px;margin:36px 0 10px}.m{color:#59636e;font-size:14px;margin:0}
.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:12px}.t{border:1px solid #d1d9e0;border-radius:8px;padding:12px 14px}.t b{display:block;font-size:28px;line-height:1.2}.t span{color:#59636e;font-size:14px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:6px 12px 6px 0;border-top:1px solid #d1d9e0;font-weight:400}thead th{border-top:0;color:#59636e;font-size:14px}td{text-align:right}thead th:not(:first-child){text-align:right}
ul{list-style:none;padding:0;margin:0}li{border-top:1px solid #d1d9e0;padding:10px 0}li p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}</style>
<h1>Replica usage</h1><p class="m">As of ${esc(u.asOf.slice(0, 16).replace("T", " "))} UTC. Reload for the latest.</p>
<h2>Instances started</h2><div class="g">${tile(u.instancesStarted.today, "today")}${tile(u.instancesStarted.last7Days, "last 7 days")}${tile(u.instancesStarted.last30Days, "last 30 days")}${tile(u.instancesStarted.total, "since counting began")}</div>
<h2>Workspaces</h2><div class="g">${tile(u.seats.activeToday, "active today")}${tile(u.seats.active7Days, "active in 7 days")}${tile(u.seats.active30Days, "active in 30 days")}${tile(u.seats.everUsed, "ever used")}</div>
<h2>Repositories</h2><div class="g">${tile(u.repositories.withPrototype, "with a prototype")}${tile(u.repositories.withPullRequest, "with a pull request")}</div>
<h2>Last 30 days</h2><table><thead><tr><th scope="col">Day (UTC)</th><th scope="col">Active workspaces</th><th scope="col">Instances started</th><th scope="col">Events</th></tr></thead><tbody>${dayRows}</tbody></table>
<h2>Events</h2>${eventRows ? `<table><thead><tr><th scope="col">Event</th><th scope="col">Last 30 days</th><th scope="col">Total</th></tr></thead><tbody>${eventRows}</tbody></table>` : `<p class="m">None yet.</p>`}
<h2>Feedback (${feedback.length})</h2>${notes ? `<ul>${notes}</ul>` : `<p class="m">No notes yet.</p>`}
<p class="m" style="margin-top:36px">${esc(u.note)}</p></html>`
}

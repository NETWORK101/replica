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

/** The report, from every stored key. */
export function summarize(stored: Map<string, unknown>, now: number) {
  const since = (days: number) => dayOf(now - (days - 1) * 86_400_000)
  const active = { today: new Set<string>(), week: new Set<string>(), month: new Set<string>() }
  const events: Record<string, { last30: number; total: number }> = {}
  const days: Record<string, { seats: number; events: number }> = {}
  const repos = { withPrototype: 0, withPullRequest: 0 }
  let seats = 0
  const day = (d: string) => (days[d] ??= { seats: 0, events: 0 })
  for (const [key, value] of stored) {
    const [kind, a, b] = key.split(":")
    if (kind === "mp") seats++
    else if (kind === "mr")
      a === "pull_request_opened" ? repos.withPullRequest++ : repos.withPrototype++
    else if (kind === "mu") {
      if (a >= since(1)) active.today.add(b)
      if (a >= since(7)) active.week.add(b)
      if (a >= since(30)) active.month.add(b)
      if (a >= since(30)) day(a).seats++
    } else if (kind === "mx") {
      const e = (events[b] ??= { last30: 0, total: 0 })
      e.total += Number(value) || 0
      if (a >= since(30)) {
        e.last30 += Number(value) || 0
        day(a).events += Number(value) || 0
      }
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
    repositories: repos,
    events,
    days: Object.fromEntries(Object.entries(days).sort()),
    note: "Counted from the day this was deployed. A seat is one signed-in GitHub account's workspace. Replica opens pull requests in repositories that exist; it does not create repositories.",
  }
}

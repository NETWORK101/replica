// The rules for connecting a computer to the Local agent: a short code the person approves, then a key that renews
// itself. They match how Replica Hub connects its canvas (hub/server/domains/canvas). No storage or network here, so
// tests/local-connection.test.mjs can check every rule.

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
export const PAIR_MS = 10 * MINUTE // a code works for ten minutes
export const ACCESS_MS = 7 * DAY // the key the connector uses day to day
export const INACTIVE_MS = 30 * DAY // a connection ends after this long without Copilot work
const PAIRINGS_PER_CLIENT = 10 // codes one network can ask for in ten minutes
const PAIRINGS_TOTAL = 500
const PENDING_MAX = 10 // renewal keys handed out but not used yet
const RETIRED_MAX = 1000 // used renewal keys remembered, to notice one being used again

export interface Pairing {
  code: string
  deviceHash: string
  name: string
  client: string // a keyed hash of the network address, only for the limit above
  created: number
  expires: number
  denied?: boolean
  approved?: { login: string; generation: string }
}
export interface Grant {
  id: string
  name: string
  owner: number // the permanent GitHub id
  created: number
  accessHash: string
  accessUntil: number
  refreshHash: string
  pending: string[]
  retired: { hash: string; at: number }[]
  lastWork: number // the last time Copilot work went to this computer; inactivity counts from here
  lastSeen: number | null
}

// "abcde-12345" and "ABCDE12345" are the same code.
export function normalizeCode(raw: unknown): string | null {
  const code = typeof raw === "string" ? raw.replace(/[\s-]/g, "").toUpperCase() : ""
  return /^[A-F0-9]{10}$/.test(code) ? code : null
}
export function cleanName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.replace(/[^\w .()-]/g, "").trim() : ""
  return name.slice(0, 40) || "A computer"
}

// ---- Codes ----
// One connection often has a whole range of IPv6 addresses (a /64), so the limit counts the range as one.
export function networkOf(address: string): string {
  if (!address.includes(":")) return address
  const [head, tail] = address.split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  return [...left, ...Array<string>(gap).fill("0"), ...right]
    .slice(0, 4)
    .map((group) => group.toLowerCase().replace(/^0+(?=.)/, ""))
    .join(":")
}
export function livePairings(pairings: Pairing[], now: number) {
  return pairings.filter((p) => p.expires > now)
}
export function addPairing(
  pairings: Pairing[],
  next: Omit<Pairing, "created" | "expires">,
  now: number,
): { pairings: Pairing[]; pairing: Pairing } | "busy" | "taken" {
  const live = livePairings(pairings, now)
  if (
    live.length >= PAIRINGS_TOTAL ||
    live.filter((p) => p.client === next.client).length >= PAIRINGS_PER_CLIENT
  )
    return "busy"
  if (live.some((p) => p.code === next.code)) return "taken"
  const pairing = { ...next, created: now, expires: now + PAIR_MS }
  return { pairings: [...live, pairing], pairing }
}
// A code can be approved or refused once.
export const openPairing = (pairings: Pairing[], code: string, now: number) =>
  livePairings(pairings, now).find((p) => p.code === code && !p.approved && !p.denied)

// ---- Keys ----
export function newGrant(
  input: Pick<Grant, "id" | "name" | "owner" | "accessHash" | "refreshHash">,
  now: number,
): Grant {
  return {
    ...input,
    created: now,
    accessUntil: now + ACCESS_MS,
    pending: [],
    retired: [],
    lastWork: now,
    lastSeen: null,
  }
}
export const inactiveAt = (grant: Grant) => grant.lastWork + INACTIVE_MS

export function checkAccess(grant: Grant | undefined, hash: string, now: number) {
  if (!grant || grant.accessHash !== hash || inactiveAt(grant) <= now) return "unknown" as const
  return grant.accessUntil <= now ? ("expired" as const) : ("ok" as const)
}

// Renewing with the current key hands out another one and keeps the current key working, so a lost reply can be
// retried. The first use of a handed-out key makes it current and retires the rest. A retired key used again means
// two parties hold it, so the connection ends for both.
export function renewGrant(
  grant: Grant | undefined,
  presented: string,
  next: { accessHash: string; refreshHash: string },
  now: number,
): { status: "ok"; grant: Grant } | { status: "reused" | "unknown" | "limited" } {
  if (!grant || inactiveAt(grant) <= now) return { status: "unknown" }
  if (grant.retired.some((r) => r.hash === presented)) return { status: "reused" }
  const promoted = grant.pending.includes(presented)
  if (!promoted && grant.refreshHash !== presented) return { status: "unknown" }
  let { refreshHash, pending, retired } = grant
  if (promoted) {
    retired = [
      ...retired.filter((r) => r.at > now - INACTIVE_MS),
      ...[refreshHash, ...pending.filter((h) => h !== presented)].map((hash) => ({
        hash,
        at: now,
      })),
    ]
    if (retired.length > RETIRED_MAX) return { status: "limited" }
    refreshHash = presented
    pending = []
  } else if (pending.length >= PENDING_MAX) return { status: "limited" }
  return {
    status: "ok",
    grant: {
      ...grant,
      refreshHash,
      retired,
      pending: [...pending, next.refreshHash],
      accessHash: next.accessHash,
      accessUntil: Math.min(now + ACCESS_MS, inactiveAt(grant)),
    },
  }
}
// Whether this renewal key belongs to the connection, in any state (a disconnect can come with an old one).
export const holdsKey = (grant: Grant | undefined, hash: string) =>
  Boolean(
    grant &&
    (grant.refreshHash === hash ||
      grant.pending.includes(hash) ||
      grant.retired.some((r) => r.hash === hash)),
  )

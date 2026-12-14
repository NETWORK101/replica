// Usage totals (src/usage.ts): what one event writes and what the report says. No network.
//   node --experimental-strip-types --test tests/usage.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { tallyWrites, summarize, shortHash, dayOf, reportHtml } from "../src/usage.ts"

const NOW = Date.parse("2026-12-14T12:00:00Z")
const DAY = 86_400_000
function store(...tallies) {
  const stored = new Map()
  for (const t of tallies)
    for (const [k, v] of Object.entries(tallyWrites(t, stored))) stored.set(k, v)
  return stored
}

test("a repository is hashed, and the same name in another case is the same repository", async () => {
  const a = await shortHash("Octo/Site")
  assert.equal(a, await shortHash("octo/site"))
  assert.match(a, /^[0-9a-f]{20}$/)
  assert.notEqual(a, await shortHash("octo/other"))
})

test("seats, repositories and events are each counted once where they should be", () => {
  const stored = store(
    { n: "prototype_registered", who: "s1", at: NOW, repo: "r1" },
    { n: "prototype_registered", who: "s1", at: NOW, repo: "r1" },
    { n: "pull_request_opened", who: "s1", at: NOW, repo: "r1" },
    { n: "plan_checked", who: "s2", at: NOW - 3 * DAY, repo: "r2" },
    { n: "prototype_registered", who: "s3", at: NOW - 40 * DAY, repo: "r3" },
  )
  const r = summarize(stored, NOW)
  assert.deepEqual(r.seats, { everUsed: 3, activeToday: 1, active7Days: 2, active30Days: 2 })
  assert.deepEqual(r.repositories, { withPrototype: 2, withPullRequest: 1 })
  assert.deepEqual(r.events.prototype_registered, { last30: 2, total: 3 })
  assert.deepEqual(r.events.pull_request_opened, { last30: 1, total: 1 })
  assert.deepEqual(r.days[dayOf(NOW)], { seats: 1, starts: 0, events: 3 })
  assert.equal(Object.keys(r.days).length, 30)
  // plan_checked is not a repository event: its repository is not counted.
  assert.ok(![...stored.keys()].some((k) => k.includes("r2")))
})

test("nothing stored names a person or a repository", () => {
  const stored = store({ n: "pull_request_opened", who: "abc123", at: NOW, repo: "ffee" })
  for (const k of stored.keys()) assert.match(k, /^m[xupr]:[\w:-]+$/)
})

test("instances started are counted by day, apart from the events", () => {
  const r = summarize(
    store(
      { n: "container_started", who: "s1", at: NOW },
      { n: "container_started", who: "s1", at: NOW },
      { n: "container_started", who: "s2", at: NOW - 2 * DAY },
      { n: "container_started", who: "s2", at: NOW - 45 * DAY },
    ),
    NOW,
  )
  assert.deepEqual(r.instancesStarted, { today: 2, last7Days: 3, last30Days: 3, total: 4 })
  assert.equal(r.days[dayOf(NOW)].starts, 2)
  assert.equal(r.events.container_started, undefined)
})

test("the report page escapes what people wrote", () => {
  const html = reportHtml(summarize(new Map(), NOW), [
    {
      login: "octo",
      kind: "idea",
      text: '<script>alert(1)</script> & "more"',
      page: "#/x",
      at: NOW,
    },
  ])
  assert.ok(!html.includes("<script>"))
  assert.match(html, /&#60;script&#62;/)
  assert.match(html, /Feedback \(1\)/)
})

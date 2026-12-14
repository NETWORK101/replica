// The AI Creatives connection (src/aicreatives.ts): what Replica accepts from the studio and what it writes.
//   node --experimental-strip-types --test tests/aicreatives.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import {
  AIC_BLOCK_END,
  AIC_BLOCK_START,
  AIC_KEY_RE,
  AIC_WORKSPACE_PATH,
  aicClient,
  aicOrigin,
  cleanTemplate,
  cleanWorkspace,
  lensBlock,
  mergeLens,
  planApply,
  reviewWorkspace,
  stripLens,
} from "../src/aicreatives.ts"

const template = (over = {}) => ({
  slug: "aic-enrolments-list",
  name: "Enrolments",
  blurb: "Designed list screen for enrolments.",
  uses: "Enrolment · Name · Status",
  cols: "1fr",
  rows: "auto auto 1fr",
  areas: ["h", "b", "t"],
  blocks: {
    h: ["head", "Enrolments"],
    b: ["toolbar", "Search · filters"],
    t: ["table", "Name · Status", 6],
  },
  ...over,
})
const workspace = (over = {}) => ({
  format: "aicreatives.replica-workspace",
  version: 1,
  project: { id: "tutoring", name: "Tutoring app" },
  lenses: {
    product: "From the AI Creatives handoff:\n- For programme staff.",
    engineering: "",
    design: "- Use tokens.css.",
    content: "- Plain voice.",
  },
  items: [
    {
      id: "aic-g-tokens",
      kind: "guardrail",
      name: "Brand tokens only",
      text: "Use the tokens in tokens.css.",
      on: true,
    },
    {
      id: "aic-h-pass",
      kind: "hook",
      name: "Brand pass",
      text: "Check each screen against the tokens.",
      on: true,
      when: "after-build",
    },
    { id: "aic-e-name", kind: "env", name: "PRODUCT_NAME", text: "Tutoring app", on: true },
  ],
  memories: [{ text: "Brand voice: plain and warm.", topics: ["Brand", "content"] }],
  templates: [template()],
  theme: {
    background: "#ffffff",
    foreground: "#111111",
    primary: "#3355ff",
    primaryForeground: "#ffffff",
    border: "#dddddd",
    radius: 8,
    fontSans: "Inter",
    fontHeading: "Inter",
  },
  ...over,
})
const state = (over = {}) => ({
  lenses: {
    Product: "# Product lens\n\n- Name the person.",
    Engineering: "# Engineering lens",
    Design: "# Design lens",
    Content: "# Content lens",
  },
  items: [{ id: "g-a11y", kind: "guardrail", name: "Accessible", text: "Meet WCAG AA.", on: true }],
  memories: [],
  templates: [],
  ...over,
})

test("the studio origin is configuration: https, or loopback http for local work", () => {
  assert.equal(aicOrigin("https://api.example.com"), "https://api.example.com")
  assert.equal(aicOrigin("https://api.example.com/"), "https://api.example.com")
  assert.equal(aicOrigin("http://127.0.0.1:8787"), "http://127.0.0.1:8787")
  assert.equal(aicOrigin("http://localhost:8787"), "http://localhost:8787")
  for (const bad of [
    undefined,
    "",
    "http://api.example.com",
    "https://u:p@api.example.com",
    "https://api.example.com/path",
    "https://api.example.com?x=1",
    "ftp://x",
    "not a url",
  ])
    assert.equal(aicOrigin(bad), null, String(bad))
})

test("only a studio API key is accepted as a key", () => {
  assert.ok(AIC_KEY_RE.test(`aic_live_${"a".repeat(32)}`))
  for (const bad of [
    "",
    "aic_live_short",
    `aic_test_${"a".repeat(32)}`,
    `aic_live_${"a".repeat(31)}!`,
    `x aic_live_${"a".repeat(32)}`,
  ])
    assert.equal(AIC_KEY_RE.test(bad), false, bad)
})

test("a workspace of another format or version is refused", () => {
  assert.equal(cleanWorkspace(null), null)
  assert.equal(cleanWorkspace(workspace({ format: "something-else" })), null)
  assert.equal(cleanWorkspace(workspace({ version: 2 })), null)
  assert.equal(cleanWorkspace(workspace({ project: { id: "../etc", name: "x" } })), null)
})

test("proposals are cut to Replica's limits and unsafe entries are dropped", () => {
  const w = cleanWorkspace(
    workspace({
      lenses: {
        product: `x${AIC_BLOCK_START}y${AIC_BLOCK_END}z`.padEnd(2000, "p"),
        engineering: 7,
        design: "d",
        content: "c",
      },
      items: [
        { id: "ok", kind: "guardrail", name: "N".repeat(100), text: "T".repeat(900) },
        { id: "bad id!", kind: "guardrail", name: "x", text: "y" },
        { id: "k", kind: "plugin", name: "x", text: "y" },
        { id: "s", kind: "env", name: "API_TOKEN", text: "abc" },
        { id: "l", kind: "env", name: "lowercase", text: "abc" },
        { id: "dup", kind: "guardrail", name: "n".repeat(100), text: "again" },
        { id: "h", kind: "hook", name: "Hook", text: "t", when: "on-deploy" },
      ],
      memories: [
        { text: "ok memory", topics: ["A".repeat(60), "b", "c", "d"] },
        { text: "x" },
        { text: "ok memory" },
      ],
    }),
  )
  assert.equal(w.lenses.Product.length, 700)
  assert.ok(
    !w.lenses.Product.includes(AIC_BLOCK_START) && !w.lenses.Product.includes(AIC_BLOCK_END),
  )
  assert.equal(w.lenses.Engineering, "")
  assert.deepEqual(
    w.items.map((i) => i.id),
    ["ok", "h"],
  )
  assert.equal(w.items[0].name.length, 60)
  assert.equal(w.items[0].text.length, 600)
  assert.equal(w.items[1].when, "after-build")
  assert.deepEqual(w.memories, [{ text: "ok memory", topics: ["a".repeat(24), "b", "c"] }])
})

test("a template must be a well-formed grid of known blocks, with nothing that could reach a style or script", () => {
  assert.deepEqual(cleanTemplate(template()), template())
  for (const bad of [
    template({ slug: "default" }),
    template({ slug: "aic-UPPER" }),
    template({ cols: "1fr; background:url(x)" }),
    template({ rows: "auto 1fr" }),
    template({ areas: ["h", "b", 't"; x'] }),
    template({ areas: ["h h", "b", "t"] }),
    template({ blocks: { h: ["head", "x"], b: ["script", "x"], t: ["table", "x"] } }),
    template({ blocks: { h: ["head", "x"], b: ["toolbar", "x"] } }),
    template({ name: "" }),
  ])
    assert.equal(cleanTemplate(bad), null, JSON.stringify(bad).slice(0, 80))
  assert.equal(
    cleanTemplate(
      template({ blocks: { h: ["head", "x"], b: ["toolbar", "x"], t: ["table", "x", 99] } }),
    ).blocks.t[2],
    8,
  )
  const many = cleanWorkspace(
    workspace({ templates: Array.from({ length: 20 }, (_, i) => template({ slug: `aic-s${i}` })) }),
  )
  assert.equal(many.templates.length, 12)
})

test("a lens addition goes into one marked block, replaced on the next apply, never past 1500 characters", () => {
  const once = mergeLens("# Design lens", "- Use tokens.css.")
  assert.equal(once, `# Design lens\n\n${AIC_BLOCK_START}\n- Use tokens.css.\n${AIC_BLOCK_END}`)
  const twice = mergeLens(once, "- New rule.")
  assert.equal(twice.split(AIC_BLOCK_START).length, 2)
  assert.equal(lensBlock(twice), "- New rule.")
  assert.equal(stripLens(twice), "# Design lens")
  assert.equal(stripLens(`before\n${AIC_BLOCK_START}\nunclosed`), "before")
  assert.equal(stripLens(`a\n${AIC_BLOCK_START}\nx\n${AIC_BLOCK_END}\nb`), "a\n\nb")
  assert.equal(mergeLens("x".repeat(1480), "y".repeat(100)), null)
})

test("review sets each proposal against what the person has, and writes nothing", () => {
  const w = cleanWorkspace(workspace())
  const s = state({
    items: [
      ...state().items,
      { id: "mine", kind: "env", name: "product_name".toUpperCase(), text: "Mine", on: true },
    ],
  })
  const before = JSON.stringify(s)
  const r = reviewWorkspace(w, s)
  assert.equal(JSON.stringify(s), before)
  assert.deepEqual(
    r.lenses.map((l) => [l.lens, l.status]),
    [
      ["Product", "new"],
      ["Engineering", "empty"],
      ["Design", "new"],
      ["Content", "new"],
    ],
  )
  assert.deepEqual(
    r.items.map((i) => [i.id, i.status]),
    [
      ["aic-g-tokens", "new"],
      ["aic-h-pass", "new"],
      ["aic-e-name", "duplicate"],
    ],
  )
  assert.equal(r.memories[0].status, "new")
  assert.equal(r.templates[0].status, "new")
  const full = reviewWorkspace(
    w,
    state({ lenses: { ...state().lenses, Design: "x".repeat(1490) } }),
  )
  assert.equal(full.lenses.find((l) => l.lens === "Design").status, "too-long")
})

test("apply writes only what was ticked, and applying again changes nothing", () => {
  const w = cleanWorkspace(workspace())
  const s = state()
  const plan = planApply(w, s, {
    lenses: ["Design"],
    items: ["aic-g-tokens"],
    memories: [],
    templates: ["aic-enrolments-list"],
  })
  assert.deepEqual(Object.keys(plan.lenses), ["Design"])
  assert.deepEqual(
    plan.items.map((i) => i.id),
    ["g-a11y", "aic-g-tokens"],
  )
  assert.deepEqual(plan.memories, [])
  assert.deepEqual(
    plan.templates.map((t) => t.slug),
    ["aic-enrolments-list"],
  )
  assert.equal("status" in plan.templates[0], false)
  assert.deepEqual(plan.counts, { lenses: 1, items: 1, memories: 0, templates: 1 })
  const after = {
    lenses: { ...s.lenses, ...plan.lenses },
    items: plan.items,
    memories: [],
    templates: plan.templates,
  }
  const again = planApply(w, after, {
    lenses: ["Design"],
    items: ["aic-g-tokens"],
    memories: [],
    templates: ["aic-enrolments-list"],
  })
  assert.deepEqual(again.counts, { lenses: 0, items: 0, memories: 0, templates: 0 })
  assert.deepEqual(again.items, after.items)
})

test("a changed item keeps the person's on/off choice; nothing unticked is touched; limits hold", () => {
  const w = cleanWorkspace(workspace())
  const s = state({
    items: [
      {
        id: "aic-g-tokens",
        kind: "guardrail",
        name: "Brand tokens only",
        text: "Old text.",
        on: false,
      },
    ],
  })
  const plan = planApply(w, s, {
    lenses: [],
    items: ["aic-g-tokens"],
    memories: ["Brand voice: plain and warm."],
    templates: [],
  })
  assert.deepEqual(plan.items, [
    {
      id: "aic-g-tokens",
      kind: "guardrail",
      name: "Brand tokens only",
      text: "Use the tokens in tokens.css.",
      on: false,
    },
  ])
  assert.equal(plan.memories.length, 1)
  assert.deepEqual(plan.lenses, {})
  const crowded = state({
    items: Array.from({ length: 40 }, (_, i) => ({
      id: `x${i}`,
      kind: "guardrail",
      name: `Rule ${i}`,
      text: "t",
      on: true,
    })),
  })
  assert.deepEqual(
    planApply(w, crowded, { lenses: [], items: ["aic-g-tokens"], memories: [], templates: [] }),
    { error: "aic-too-many" },
  )
})

test("the client sends the key only to the configured origin, refuses redirects, and maps failures", async () => {
  const calls = []
  const key = `aic_live_${"k".repeat(32)}`
  const kit = {
    manifest: {
      content_hash: "abc123",
      readiness: [{ status: "ready" }, { status: "attention" }, { status: "optional" }],
    },
    files: [{ path: AIC_WORKSPACE_PATH, content: JSON.stringify(workspace()) }],
  }
  const routes = {
    "/api/v1/headless/me": [
      200,
      { key: { name: "Replica", prefix: "aic_live_kkkkkkk", scopes: ["read"] } },
    ],
    "/api/v1/headless/projects": [
      200,
      {
        projects: [
          { id: "tutoring", name: "Tutoring app", status: "active" },
          { id: "old", name: "Old", status: "archived" },
          { id: "bad id", name: "x" },
        ],
      },
    ],
    "/api/v1/headless/projects/tutoring/replica/kit?files=0": [
      200,
      { manifest: { content_hash: "abc123" } },
    ],
    "/api/v1/headless/projects/tutoring/replica/kit": [200, kit],
    "/api/v1/headless/projects/empty/replica/kit": [
      200,
      { manifest: { content_hash: "zzz" }, files: [] },
    ],
    "/api/v1/headless/projects/gone/replica/kit?files=0": [404, {}],
    "/api/v1/headless/projects/tutoring/replica/handoffs": [
      200,
      {
        handoffs: [
          { id: "handoff-0001", content_hash: "abc123" },
          { id: "x", content_hash: "y" },
        ],
      },
    ],
    "/api/v1/headless/replica/handoffs/handoff-0001/builds": [403, {}],
  }
  const fetcher = async (url, init) => {
    calls.push({ url, init })
    const hit = routes[url.replace("https://studio.example", "")]
    return hit
      ? new Response(JSON.stringify(hit[1]), { status: hit[0] })
      : new Response("{}", { status: 401 })
  }
  const c = aicClient("https://studio.example", key, fetcher)
  assert.deepEqual(await c.me(), { name: "Replica", prefix: "aic_live_kkkkkkk", scopes: ["read"] })
  assert.deepEqual(await c.projects(), [{ id: "tutoring", name: "Tutoring app" }])
  assert.deepEqual(await c.hash("tutoring"), { hash: "abc123" })
  const got = await c.kit("tutoring")
  assert.equal(got.hash, "abc123")
  assert.deepEqual(got.readiness, { ready: 1, attention: 1 })
  assert.equal(got.workspace.templates.length, 1)
  assert.deepEqual(await c.kit("empty"), { error: "aic-no-workspace" })
  assert.deepEqual(await c.hash("gone"), { error: "aic-not-found" })
  assert.deepEqual(await c.hash("../x"), { error: "aic-not-found" })
  assert.deepEqual(await c.handoffs("tutoring"), [{ id: "handoff-0001", hash: "abc123" }])
  assert.deepEqual(await c.recordBuild("handoff-0001", { url: "https://r.example/p/1" }), {
    error: "aic-forbidden",
  })
  assert.ok(calls.length > 0)
  for (const { url, init } of calls) {
    assert.ok(url.startsWith("https://studio.example/api/v1/headless/"), url)
    assert.equal(init.headers.authorization, `Bearer ${key}`)
    assert.equal(init.redirect, "manual")
  }
  const moved = aicClient(
    "https://studio.example",
    key,
    async () =>
      new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } }),
  )
  assert.deepEqual(await moved.me(), { error: "aic-unreachable" })
  const down = aicClient("https://studio.example", key, async () => {
    throw new Error("offline")
  })
  assert.deepEqual(await down.me(), { error: "aic-unreachable" })
})

test("a custom app: strict address rules, optional token, read only, same review pipeline", async () => {
  const { customAppUrl, customClient, CUSTOM_TOKEN_RE } = await import("../src/aicreatives.ts")
  assert.equal(
    customAppUrl("https://design.example.com/replica/workspace.json"),
    "https://design.example.com/replica/workspace.json",
  )
  for (const bad of [
    "http://design.example.com/w.json",
    "https://user:pw@design.example.com/w.json",
    "https://10.0.0.5/w.json",
    "https://[::1]/w.json",
    "https://localhost/w.json",
    "https://intranet/w.json",
    "https://build.internal/w.json",
    "http://127.0.0.1:9000/w.json",
    "ftp://design.example.com/w.json",
    "not a url",
    42,
  ])
    assert.equal(customAppUrl(bad), null, String(bad))
  assert.equal(customAppUrl("http://127.0.0.1:9000/w.json", true), "http://127.0.0.1:9000/w.json")
  assert.equal(customAppUrl("http://example.com/w.json", true), null)
  assert.ok(CUSTOM_TOKEN_RE.test("abc_123-XYZ"))
  assert.ok(!CUSTOM_TOKEN_RE.test("has space"))

  const file = {
    format: "aicreatives.replica-workspace",
    version: 1,
    project: { id: "p1", name: "Northfold kit" },
    lenses: { product: "Tutors first." },
    items: [],
    memories: [],
    templates: [],
    theme: null,
  }
  const seen = []
  const client = customClient("https://design.example.com/w.json", "tok", async (url, init) => {
    seen.push({ url, init })
    return new Response(JSON.stringify(file), { status: 200 })
  })
  const me = await client.me()
  assert.equal(me.name, "Northfold kit")
  assert.deepEqual(me.scopes, ["read"])
  assert.equal(seen[0].init.headers.authorization, "Bearer tok")
  assert.equal(seen[0].init.redirect, "manual")
  const a = await client.kit("custom")
  const b = await client.hash("custom")
  assert.equal(a.hash, b.hash)
  assert.deepEqual(await client.handoffs("custom"), [])
  assert.deepEqual(await client.recordBuild("h", { url: "https://x.example/" }), {
    error: "aic-forbidden",
  })
  const open = customClient("https://design.example.com/w.json", null, async (_u, init) => {
    assert.equal(init.headers.authorization, undefined)
    return new Response("{}", { status: 200 })
  })
  assert.deepEqual(await open.me(), { error: "aic-no-workspace" })
  const moved = customClient(
    "https://design.example.com/w.json",
    "tok",
    async () =>
      new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } }),
  )
  assert.deepEqual(await moved.me(), { error: "aic-unreachable" })
})

test("a custom app's file is read only up to the limit", async () => {
  const { customClient } = await import("../src/aicreatives.ts")
  let sent = 0
  let stopped = false
  const endless = new ReadableStream({
    pull(c) {
      sent += 100_000
      c.enqueue(new Uint8Array(100_000).fill(32))
    },
    cancel() {
      stopped = true
    },
  })
  const big = customClient(
    "https://design.example.com/w.json",
    null,
    async () => new Response(endless),
  )
  assert.deepEqual(await big.me(), { error: "aic-no-workspace" })
  assert.equal(stopped, true)
  assert.ok(sent <= 800_000)
})

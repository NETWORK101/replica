// Add a source: what a pasted link is, and which hosts the Worker may open (src/source-link.ts).
//   node --experimental-strip-types --test tests/source-link.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import {
  classifySource,
  allowedUrl,
  sourceName,
  repoSource,
  fitsImageLimit,
  sourceRequest,
  pictureSource,
  sourceFields,
  briefWithContext,
} from "../src/source-link.ts"

const kind = (s) => classifySource(s).kind

test("a public https page is a page", () => {
  assert.deepEqual(classifySource(" https://example.com/pricing "), {
    kind: "page",
    url: "https://example.com/pricing",
  })
  assert.equal(kind("https://storybook.example.com/iframe.html?id=button--primary"), "page")
})
test("a bare domain gets https", () =>
  assert.deepEqual(classifySource("example.com/pricing"), {
    kind: "page",
    url: "https://example.com/pricing",
  }))
test("a link to a PNG or JPEG is an image", () => {
  for (const u of [
    "https://example.com/a.png",
    "https://example.com/a.JPG?v=2",
    "https://example.com/b.jpeg",
  ])
    assert.equal(kind(u), "image")
})
test("a GitHub repository or folder link is a repository, not a page", () => {
  assert.deepEqual(classifySource("https://github.com/primer/react"), {
    kind: "github",
    repo: "primer/react",
    folder: "",
  })
  assert.deepEqual(classifySource("github.com/primer/react/tree/main/packages/react/src/"), {
    kind: "github",
    repo: "primer/react",
    folder: "packages/react/src",
  })
  // Other GitHub pages (issues, a file view) are ordinary pages.
  assert.equal(kind("https://github.com/primer/react/issues/1"), "page")
  assert.equal(kind("https://github.com/features"), "page")
})
test("repository fields are validated", () => {
  assert.deepEqual(repoSource("primer/react", "/docs/"), { repo: "primer/react", folder: "docs" })
  assert.deepEqual(repoSource("primer/react"), { repo: "primer/react", folder: "" })
  for (const [r, f] of [
    ["primer", ""],
    ["a/b/c", ""],
    ["primer/react", "../secrets"],
    ["primer/react", "a\\b"],
    ["../..", ""],
    ["./react", ""],
    ["primer/..", ""],
    ["../react", ""],
  ])
    assert.equal(repoSource(r, f), null)
})
test("Figma links are named, not imported", () => {
  assert.equal(kind("https://www.figma.com/design/AbCdEfGhIjKl/Name?node-id=1-2"), "figma")
  assert.equal(kind("figma.com/file/AbCdEfGhIjKl"), "figma")
})
test("this computer and private networks are local", () => {
  for (const s of [
    "/Users/me/designs",
    "~/designs",
    "./stories",
    "C:\\designs",
    "file:///Users/me/a.png",
    "http://localhost:6006",
    "localhost:6006/?path=/story/button",
    "https://127.0.0.1/",
    "https://10.0.0.4/",
    "https://172.16.9.1/",
    "https://192.168.1.10/",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/",
    "https://2130706433/",
    "https://0x7f.1/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://printer.local/",
    "https://build.internal/",
    "https://intranet/",
  ])
    assert.equal(kind(s), "local", s)
})
test("anything else is bad", () => {
  for (const s of [
    "",
    "   ",
    "http://example.com/",
    "ftp://example.com/a.png",
    "https://user:pw@example.com/",
    "https://example.com:8443/",
    "javascript:alert(1)",
    "not a link",
  ])
    assert.equal(kind(s), "bad", s)
})
test("allowedUrl agrees with classifySource, hop by hop", () => {
  assert.equal(allowedUrl("https://example.com/a"), true)
  assert.equal(allowedUrl("https://192.168.1.10/a"), false)
  assert.equal(allowedUrl("http://example.com/a"), false)
  assert.equal(allowedUrl("https://example.com:8443/a"), false)
  assert.equal(allowedUrl("data:text/html,hi"), false)
})
test("a name comes from the title, or from the link", () => {
  assert.equal(
    sourceName("https://example.com/pricing", "  Pricing · Example  "),
    "Pricing · Example",
  )
  assert.equal(sourceName("https://example.com/docs/get-started"), "example.com docs get started")
  assert.equal(sourceName("https://example.com/", "x".repeat(300)).length, 120)
  assert.equal(sourceName("https://example.com/", "\u0000\u0007"), "example.com")
})

test("the stored picture has the same limit as Import image", () => {
  assert.equal(fitsImageLimit(1_500_000), true)
  assert.equal(fitsImageLimit(1_500_001), false)
})

test("an import request is a link, a repository, or both", () => {
  assert.deepEqual(sourceRequest({ link: " https://example.com/a " }), {
    link: { kind: "page", url: "https://example.com/a" },
    folder: "",
    name: "",
  })
  assert.deepEqual(sourceRequest({ link: "https://example.com/a.png", name: "  Hero  " }), {
    link: { kind: "image", url: "https://example.com/a.png" },
    folder: "",
    name: "Hero",
  })
  // A GitHub link becomes the repository and is no longer a link.
  assert.deepEqual(sourceRequest({ link: "https://github.com/primer/react/tree/main/docs" }), {
    repo: "primer/react",
    folder: "docs",
    name: "",
  })
  assert.deepEqual(sourceRequest({ repo: "primer/react", folder: "/docs/" }), {
    repo: "primer/react",
    folder: "docs",
    name: "",
  })
  assert.deepEqual(sourceRequest({ link: "https://example.com/", repo: "primer/react" }), {
    link: { kind: "page", url: "https://example.com/" },
    repo: "primer/react",
    folder: "",
    name: "",
  })
})
test("an import request is refused with the table's codes", () => {
  const code = (body) => {
    const r = sourceRequest(body)
    return "error" in r ? `${r.status} ${r.error}` : "ok"
  }
  assert.equal(code({ link: "https://www.figma.com/design/AbCdEfGhIjKl/x" }), "400 source-figma")
  assert.equal(code({ link: "http://localhost:6006" }), "400 source-local")
  assert.equal(code({ link: "https://169.254.169.254/" }), "400 source-local")
  assert.equal(code({ link: "http://example.com/" }), "400 source-bad")
  assert.equal(code({ repo: "primer" }), "400 source-bad")
  assert.equal(code({ repo: "primer/react", folder: "../x" }), "400 source-bad")
  assert.equal(code({}), "400 source-bad")
  assert.equal(code({ link: "", repo: "" }), "400 source-bad")
  // Fields of the wrong type count as absent.
  assert.equal(code({ link: 42, repo: ["primer/react"] }), "400 source-bad")
  assert.equal(code({ repo: "primer/react", folder: { a: 1 }, name: 7 }), "ok")
  assert.deepEqual(sourceRequest({ repo: "primer/react", folder: 3, name: 7 }), {
    repo: "primer/react",
    folder: "",
    name: "",
  })
  // A name of only control characters is no name: the route derives one instead.
  assert.equal(sourceRequest({ repo: "primer/react", name: " \u0000\u0007 " }).name, "")
  // A link longer than 2,000 characters is not classified.
  assert.equal(code({ link: `https://example.com/${"a".repeat(1990)}` }), "400 source-bad")
  assert.equal(code({ link: `https://example.com/${"a".repeat(1980)}` }), "ok")
})

test("the picture comes from the link, then the repository, then its website", () => {
  const link = { kind: "page", url: "https://example.com/" }
  const picture = { mime: "image/png", data: "AAAA" }
  const homepage = "https://primer.style/"
  assert.deepEqual(pictureSource(link, { picture, homepage }), { capture: link })
  assert.deepEqual(pictureSource(undefined, { picture, homepage }), { picture })
  assert.deepEqual(pictureSource(undefined, { homepage }), {
    capture: { kind: "page", url: homepage },
  })
  assert.equal(pictureSource(undefined, {}), null)
  assert.equal(pictureSource(undefined, undefined), null)
  // A homepage that fails allowedUrl is never opened.
  assert.equal(pictureSource(undefined, { homepage: "https://10.0.0.1/" }), null)
})

test("the seat keeps only clean source fields", () => {
  assert.deepEqual(
    sourceFields({
      from: "https://example.com/a",
      fromRepo: "primer/react/docs",
      context: "Line one\n\tTabbed\u0000\u0007\u001b done",
    }),
    {
      from: "https://example.com/a",
      fromRepo: "primer/react/docs",
      context: "Line one\n\tTabbed done",
    },
  )
  assert.deepEqual(sourceFields({}), {})
  assert.deepEqual(sourceFields({ from: 1, fromRepo: {}, context: [] }), {})
  // Dropped, not refused.
  for (const from of [
    "http://example.com/",
    "https://192.168.1.1/",
    `https://example.com/${"a".repeat(2000)}`,
  ])
    assert.deepEqual(sourceFields({ from }), {}, from)
  for (const fromRepo of [
    "primer",
    "primer/react/../../x",
    "../react",
    "primer/..",
    "primer/react/a\u0000b",
    "primer/react/a\nb",
    `primer/react/${"a".repeat(301)}`,
  ])
    assert.deepEqual(sourceFields({ fromRepo }), {}, fromRepo)
  assert.equal(sourceFields({ fromRepo: `primer/react/${"a".repeat(300)}` }).fromRepo.length, 313)
  assert.equal(sourceFields({ context: "x".repeat(5000) }).context.length, 1800)
  assert.deepEqual(sourceFields({ context: " \u0000 " }), {})
})
test("context follows the brief after a blank line, within 3,000 characters", () => {
  assert.equal(briefWithContext("Brief.", ""), "Brief.")
  assert.equal(briefWithContext("Brief.", "About it."), "Brief.\n\nAbout it.")
  assert.equal(briefWithContext("b".repeat(2000), "c".repeat(1800)).length, 3000)
})

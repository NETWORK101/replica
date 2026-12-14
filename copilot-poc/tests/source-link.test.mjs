// Add a source: what a pasted link is, and which hosts the Worker may open (src/source-link.ts).
//   node --experimental-strip-types --test tests/source-link.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { classifySource, allowedUrl, sourceName, repoSource } from "../src/source-link.ts"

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

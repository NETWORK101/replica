// The docs page lists every default rule word for word, so the docs and the app can't drift apart.
// Run: node --test tests/project-rules.test.mjs
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
const source = read("src/index.ts")
const start = "const DEFAULT_CUSTOM: CustomItem[] = "
const from = source.indexOf(start) + start.length
const rules = (0, eval)(source.slice(from, source.indexOf("\n]\n", from) + 2))

const page = read("docs-site/index.html")
const section = page.slice(page.indexOf('<section id="project-rules">'))
const text = section
  .slice(0, section.indexOf("</section>"))
  .replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&")
  .replace(/\s+/g, " ")

test("the docs list every default rule", () => {
  assert.ok(rules.length > 20)
  for (const rule of rules) {
    assert.ok(text.includes(rule.name), `missing name: ${rule.name}`)
    assert.ok(text.includes(rule.text), `missing or changed text: ${rule.name}`)
  }
})

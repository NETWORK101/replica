// The inactivity rule (src/idle.ts).
//   node --experimental-strip-types --test tests/idle.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { IDLE_MS, idledOut } from "../src/idle.ts"

test("three minutes is the limit", () => assert.equal(IDLE_MS, 180_000))
test("activity inside the limit, or an answer during the countdown, keeps the sign-in", () => {
  assert.equal(idledOut(0, 60_000), false)
  assert.equal(idledOut(0, IDLE_MS + 70_000), false)
})
test("no activity past the limit ends the sign-in", () =>
  assert.equal(idledOut(0, IDLE_MS + 80_000), true))
test("a sign-in from before the rule isn't ended on its first request", () =>
  assert.equal(idledOut(undefined, 1e12), false))

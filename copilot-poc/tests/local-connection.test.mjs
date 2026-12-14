// The rules for connecting a computer (src/local-connection.ts).
//   node --experimental-strip-types --test tests/local-connection.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import {
  ACCESS_MS,
  INACTIVE_MS,
  PAIR_MS,
  addPairing,
  checkAccess,
  cleanName,
  networkOf,
  newGrant,
  normalizeCode,
  openPairing,
  renewGrant,
} from "../src/local-connection.ts"

const ask = (code, client = "a") => ({ code, client, deviceHash: `d-${code}`, name: "Laptop" })
const code = (i) => i.toString(16).toUpperCase().padStart(10, "0")
const grant = () =>
  newGrant({ id: "g", name: "Laptop", owner: 1, accessHash: "a0", refreshHash: "r0" }, 0)
const renew = (g, key, n, now = 1) =>
  renewGrant(g, key, { accessHash: `a${n}`, refreshHash: `r${n}` }, now)

test("a code can be typed with a dash, spaces or small letters, and nothing else", () => {
  assert.equal(normalizeCode(" abcde-12345 "), "ABCDE12345")
  for (const bad of ["ABCDE1234", "ABCDE12345F", "GHIJK12345", null, 5])
    assert.equal(normalizeCode(bad), null)
})
test("a computer's name can't carry markup or run long", () => {
  assert.equal(cleanName("<b>Dana's Mac</b>"), "bDanas Macb")
  assert.equal(cleanName("x".repeat(90)).length, 40)
  assert.equal(cleanName("\n"), "A computer")
})
test("the limit on new codes counts one connection once, however many addresses it has", () => {
  assert.equal(networkOf("203.0.113.7"), "203.0.113.7")
  assert.equal(networkOf("2001:db8:1:2:aaaa::1"), "2001:db8:1:2")
  assert.equal(networkOf("2001:0DB8:1:2:3:4:5:6"), "2001:db8:1:2")
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0")
  assert.notEqual(networkOf("2001:db8:1:3::1"), networkOf("2001:db8:1:2::1"))
})
test("a code ends after ten minutes, and works once", () => {
  const { pairings } = addPairing([], ask("ABCDE12345"), 0)
  assert.ok(openPairing(pairings, "ABCDE12345", PAIR_MS - 1))
  assert.equal(openPairing(pairings, "ABCDE12345", PAIR_MS), undefined)
  pairings[0].approved = { login: "dana", generation: "g" }
  assert.equal(openPairing(pairings, "ABCDE12345", 1), undefined)
})
test("one network can't ask for endless codes, or take a code in use", () => {
  let list = []
  for (let i = 0; i < 10; i++) list = addPairing(list, ask(code(i)), 0).pairings
  assert.equal(addPairing(list, ask(code(11)), 1), "busy")
  assert.equal(addPairing(list, ask(code(3), "b"), 1), "taken")
  assert.equal(addPairing(list, ask(code(11)), PAIR_MS).pairings.length, 1)
})
test("the day-to-day key lasts seven days, and the connection 30 days without work", () => {
  assert.equal(checkAccess(grant(), "a0", ACCESS_MS - 1), "ok")
  assert.equal(checkAccess(grant(), "a0", ACCESS_MS), "expired")
  assert.equal(checkAccess(grant(), "a0", INACTIVE_MS), "unknown")
  assert.equal(checkAccess(grant(), "other", 1), "unknown")
  assert.equal(renew(grant(), "r0", 1, INACTIVE_MS).status, "unknown")
})
test("renewing doesn't push back the 30 days", () => {
  const late = INACTIVE_MS - 1000
  assert.equal(renew(grant(), "r0", 1, late).grant.accessUntil, INACTIVE_MS)
})
test("a lost reply can be retried with the same key", () => {
  const first = renew(grant(), "r0", 1).grant
  const again = renew(first, "r0", 2)
  assert.equal(again.status, "ok")
  assert.equal(checkAccess(again.grant, "a1", 2), "unknown")
  assert.equal(checkAccess(again.grant, "a2", 2), "ok")
  assert.equal(renew(again.grant, "r1", 3).status, "ok")
})
test("a key used again after its replacement was used is caught", () => {
  const moved = renew(renew(grant(), "r0", 1).grant, "r1", 2).grant
  assert.equal(renew(moved, "r0", 3).status, "reused")
  assert.equal(renew(moved, "r2", 3).status, "ok")
})
test("an unknown key isn't a reused one, so a stranger can't disconnect anyone", () => {
  assert.equal(renew(grant(), "nope", 1).status, "unknown")
})

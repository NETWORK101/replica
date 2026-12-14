// Sign-out after inactivity. The browser reports activity (typing, clicking) about every 30 seconds while there is
// any; Copilot work and agent calls count too. With none for IDLE_MS the browser asks whether to stay signed in and
// counts down 30 seconds. This is the server's own limit, for a closed tab or a browser that never answers: the
// person is signed out and their container ends.
export const IDLE_MS = 3 * 60_000
const GRACE_MS = 75_000 // the 30-second countdown, a report up to 30 seconds late, and the network

// `last` is when activity was last recorded; never recorded counts as active now (sign-ins from before this rule).
export const idledOut = (last: number | undefined, now: number): boolean =>
  typeof last === "number" && now - last > IDLE_MS + GRACE_MS

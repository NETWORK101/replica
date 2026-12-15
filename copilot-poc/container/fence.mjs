// Prompts wrap what people and repositories wrote in <<< and >>>. Text placed between them never carries a run of
// three or more of either, so it can't close its block or open another: each run becomes one ‹ or ›. The same rule as
// src/source-link.ts neutraliseFences. Anything but a string is "".
export function fenced(text) {
  return typeof text === "string" ? text.replace(/<{3,}/g, "‹").replace(/>{3,}/g, "›") : ""
}

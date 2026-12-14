// What Copilot is told about a conversation, kept to a size it accepts however long the conversation gets.

export interface Said {
  role: string
  text: string
}

const FIX_RE = /^Fix (this improvement note|these \d+ improvement notes) from Pick & polish:/
export const isFix = (m: Said): boolean => m.role === "user" && FIX_RE.test(m.text)

// The brief: what the person asked for first, always, then as many of their newest messages as fit. Fixes are left
// out when revising, because the current screen already contains them.
export function briefFrom(messages: Said[], max: number, { fixes = true } = {}): string {
  const said = messages.filter((m) => m.role === "user" && (fixes || !isFix(m))).map((m) => m.text)
  const whole = said.join("\n\n")
  if (whole.length <= max) return whole
  const [first = "", ...rest] = said
  const later = rest.join("\n\n")
  const half = Math.floor(max / 2)
  const head = first.slice(0, Math.max(half, max - later.length - 2))
  const room = max - head.length - 2
  return later && room > 0 ? `${head}\n\n${later.slice(-room)}` : head
}

// The container rebuilds a conversation from this after a restart. It accepts 32,000 characters of JSON in all.
export function chatHistory(messages: Said[], max = 24_000): { role: string; text: string }[] {
  const kept: { role: string; text: string }[] = []
  let size = 2
  for (const m of messages.slice(-20).reverse()) {
    const item = { role: m.role, text: m.text.slice(0, 2000) }
    size += JSON.stringify(item).length + 1
    if (size > max) break
    kept.unshift(item)
  }
  return kept
}

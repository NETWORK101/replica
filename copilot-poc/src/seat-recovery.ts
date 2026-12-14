// What to do when a person's Copilot container can't answer: replace it and ask again, but only while nothing has
// been shown yet and only for failures that a new container can fix. See README, "When the container fails".

// A refused sign-in is tried once more in a new container (an old one may hold an expired token).
const ONE_MORE = new Set(["copilot-auth", "no-copilot", "no-token"])
const RETRY = new Set([...ONE_MORE, "copilot", "failed", "seat-down"])
const MAX_TRIES = 3
const GIVE_UP_AFTER = 45_000 // ms; past this the person has waited long enough to be told

export interface Seat {
  ready(): Promise<void>
  send(): Promise<Response>
  replace(code: string): Promise<void>
  now?(): number
}

const errorOf = (text: string): string => {
  try {
    const { error } = JSON.parse(text) as { error?: unknown }
    return typeof error === "string" ? error : "failed"
  } catch {
    return "seat-down" // the container library answers in plain text when the container is gone
  }
}

// Reads just enough of a reply to know whether it failed. A stream is held until its first event, then handed on whole.
async function inspect(reply: Response): Promise<{ code: string | null; reply: Response }> {
  if (!reply.ok) {
    const code = errorOf(await reply.text())
    return { code, reply: Response.json({ error: code }, { status: reply.status }) }
  }
  if (!reply.body || !reply.headers.get("content-type")?.startsWith("text/event-stream"))
    return { code: null, reply }
  const reader = reply.body.getReader()
  const decoder = new TextDecoder()
  const held: Uint8Array[] = []
  let text = ""
  while (!text.includes("\n\n")) {
    const { value, done } = await reader.read()
    if (done) break
    held.push(value)
    text += decoder.decode(value, { stream: true })
  }
  const first = text.split("\n\n")[0]
  let code: string | null = null
  if (!text.includes("\n\n")) code = "seat-down"
  else if (first.startsWith("event: error")) {
    try {
      code =
        (JSON.parse(first.slice(first.indexOf("data: ") + 6)) as { code?: string }).code ?? "failed"
    } catch {
      code = "failed"
    }
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = held.shift()
      if (next) return controller.enqueue(next)
      const { value, done } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel: (reason) => reader.cancel(reason),
  })
  return { code, reply: new Response(body, reply) }
}

export async function withRecovery(seat: Seat): Promise<Response> {
  const now = seat.now ?? Date.now
  const began = now()
  for (let tries = 1; ; tries++) {
    let code: string | null = "seat-down"
    let reply: Response | null = null
    try {
      await seat.ready()
      ;({ code, reply } = await inspect(await seat.send()))
    } catch (error) {
      console.error("seat: no answer", (error as Error)?.name ?? "error")
    }
    if (!code && reply) return reply
    const failure = code ?? "failed"
    const limit = ONE_MORE.has(failure) ? 2 : MAX_TRIES
    if (!RETRY.has(failure) || tries >= limit || now() - began > GIVE_UP_AFTER) {
      console.error("seat: gave up", failure, `tries=${tries}`)
      if (reply && failure !== "seat-down") return reply
      return Response.json({ error: failure }, { status: 503 })
    }
    await reply?.body?.cancel().catch(() => {})
    await seat.replace(failure).catch(() => {})
  }
}

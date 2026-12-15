// Replica · Copilot proof of concept: one conversation per prototype, one composer.
// Everything Copilot says comes from the signed-in person's own seat and is rendered as text nodes, never HTML.
const $ = (id) => document.getElementById(id)
const el = (tag, props = {}, ...children) => {
  // Object.assign can't set "aria-label" or "data-x": those are attributes, so set them as attributes.
  const attrs = {},
    plain = {}
  for (const [k, v] of Object.entries(props ?? {})) (k.includes("-") ? attrs : plain)[k] = v
  const node = Object.assign(document.createElement(tag), plain)
  for (const [k, v] of Object.entries(attrs))
    if (v !== undefined && v !== null) node.setAttribute(k, String(v))
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false))
  return node
}

const REFUSALS = {
  "empty-reply": [
    "Copilot's answer was cut off.",
    "Nothing came back, usually because Copilot was restarting. Send your message again.",
  ],
  "signed-out": ["You're signed out.", "Sign in again to keep working with Copilot."],
  capped: [
    "Copilot is paused for now.",
    "You've used your 20 asks this hour. They come back gradually.",
  ],
  "no-copilot": [
    "Your GitHub account doesn't have Copilot.",
    "Copilot answers on your own seat. Ask your organization for a Copilot seat, then sign in again.",
  ],
  "bad-origin": ["That request was refused.", "Reload the page and try again."],
  unreadable: ["Copilot answered in a form we couldn't read.", "Try again, or say it another way."],
  failed: ["Copilot couldn't answer just now.", "Try again in a moment."],
  copilot: [
    "Copilot couldn't answer just now.",
    "Replica restarted your Copilot agent and asked again, with no luck. Try again in a minute.",
  ],
  "seat-down": [
    "Your Copilot agent didn't start.",
    "Replica tried to restart it. Your work is saved; try again in a minute.",
  ],
  "copilot-auth": [
    "GitHub didn't accept your Copilot sign-in.",
    "Sign out and sign in again to renew it. Your work is saved.",
  ],
  quota: [
    "You've used your Copilot allowance.",
    "Check your usage in GitHub's Copilot settings. Your work is saved.",
  ],
  "rate-limited": [
    "GitHub is limiting your Copilot requests.",
    "Wait a few minutes, then try again.",
  ],
  timeout: ["Copilot took too long to answer.", "Try again, or ask for less at once."],
  "too-long": ["This conversation is too long for Copilot.", "Start a new prototype to continue."],
  policy: [
    "Your Copilot settings don't allow this request.",
    "Ask whoever manages your Copilot plan, or check its policies on GitHub.",
  ],
  "local-offline": [
    "Your Local agent isn't running.",
    "Start replica-local on your computer (Settings → Copilot connection shows how), or switch to the Cloud agent.",
  ],
  "local-timeout": [
    "Your Local agent didn't answer in time.",
    "Check the replica-local window on your computer, then try again.",
  ],
}

// Memories: lasting facts and decisions for the current repository, private to you. Copilot reads the saved ones
// before it plans, builds or drafts a spec. They come from a spec, from a conversation (Copilot suggests, you save) or
// from you. Loaded per repository; memData holds the current repository's list.
let memData = [],
  memRepo = null,
  memLoading = null
async function loadMemories(force = false) {
  if (!force && memRepo === currentRepo) return memData
  if (memLoading && !force) return memLoading
  const repo = currentRepo
  memLoading = fetch(`api/memories?repo=${encodeURIComponent(repo)}`)
    .then((r) => (r.ok ? r.json() : { memories: [] }))
    .catch(() => ({ memories: [] }))
    .then((body) => {
      if (repo === currentRepo) {
        memData = body.memories ?? []
        memRepo = repo
      }
      memLoading = null
      return memData
    })
  return memLoading
}
const savedMemories = () => memData.filter((m) => m.status === "saved")
const memDays = (m) =>
  Math.max(0, Math.ceil(((m.expiresAt ?? Date.now()) - Date.now()) / 86_400_000))
const memSource = (m) =>
  m.source === "manual"
    ? "added by you"
    : `${m.source === "spec" ? "spec" : "conversation"} “${m.from?.title || "Untitled"}”`
async function memApi(path, body) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  }).catch(() => null)
  const out = r ? await r.json().catch(() => ({})) : {}
  return r?.ok ? out : { error: out.error || "unavailable" }
}
const MEM_ERRORS = {
  capped: "You've used your 20 Copilot asks this hour. Try again later.",
  "no-evidence": "There isn't enough written yet for Copilot to find anything to remember.",
  "memory-busy": "Copilot is already looking for memories. Wait for it to finish.",
  "signed-out": "Sign in again to use Copilot.",
  unreadable: "Copilot's answer didn't come through. Try again.",
  "local-offline":
    "Your Local agent isn't running. Start replica-local, or switch to the Cloud agent.",
  "local-timeout": "Your Local agent didn't answer in time. Try again.",
}
// One Copilot ask: suggest memories from a spec or a conversation. Suggestions wait in the Memories tab to be saved.
async function suggestMemoriesFrom(kind, id, title) {
  if (!agent() && !(await connect())) return null
  const ok = await confirmDialog({
    title: "Suggest memories?",
    body: `Copilot reads the ${kind === "spec" ? "spec" : "conversation"} “${title || "Untitled"}” and suggests up to three lasting facts or decisions for ${currentRepo}. It uses one Copilot ask. Nothing is saved until you choose Save.`,
    confirmLabel: "Suggest memories",
    closeLabel: "Close memory suggestions",
    tone: "primary",
  })
  if (!ok) return null
  toast("Copilot is looking for memories…")
  const out = await memApi("api/memories/suggest", {
    repo: currentRepo,
    kind,
    id,
  })
  if (out.error) {
    toast(MEM_ERRORS[out.error] ?? "Copilot couldn't suggest memories just now. Try again.")
    return null
  }
  memData = out.memories
  memRepo = currentRepo
  toast(
    out.added
      ? `${out.added} memor${out.added === 1 ? "y" : "ies"} suggested. Review ${out.added === 1 ? "it" : "them"} in Memories.`
      : "Copilot found nothing new to remember.",
  )
  refreshMemoryViews()
  return out
}
function refreshMemoryViews() {
  $("memcount").textContent = savedMemories().length ? String(savedMemories().length) : ""
  if (!$("memoriespanel").hidden) renderMemoriesPanel()
}

// The templates that ship with the standard version, drawn as low-fidelity blocks (templates.js, wireframe.css).
const TEMPLATES = window.REPLICA_TEMPLATES
function thumbFor(t) {
  const thumb = el("div", { className: "thumb wfthumb" }, window.replicaWireframe(t))
  thumb.setAttribute("aria-hidden", "true")
  return thumb
}
// Team templates applied from AI Creatives (aicreatives.js) are looked up first; their slugs start "aic-".
const templateBy = (slug) =>
  window.aicTemplateBy?.(slug) ?? TEMPLATES.find((t) => t.slug === slug) ?? TEMPLATES[1]

let current = null // { id, title, messages, template }
let busy = false

// ---------- safe markdown (headings, lists, code, bold, inline code) ----------
function inline(text) {
  const parts = []
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push(document.createTextNode(text.slice(last, match.index)))
    const token = match[0]
    parts.push(
      token.startsWith("`")
        ? el("code", { textContent: token.slice(1, -1) })
        : el("strong", { textContent: token.slice(2, -2) }),
    )
    last = match.index + token.length
  }
  if (last < text.length) parts.push(document.createTextNode(text.slice(last)))
  return parts
}
function markdown(source) {
  const root = el("div", { className: "copilot" })
  const lines = source.replace(/\r/g, "").split("\n")
  let list = null
  let para = []
  const flush = () => {
    if (para.length) {
      root.append(el("p", {}, ...inline(para.join(" "))))
      para = []
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith("```")) {
      flush()
      list = null
      const code = []
      while (++i < lines.length && !lines[i].startsWith("```")) code.push(lines[i])
      root.append(el("pre", {}, el("code", { textContent: code.join("\n") })))
      continue
    }
    const bullet = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line)
    if (bullet) {
      flush()
      const ordered = /^\s*\d/.test(line)
      if (!list || (list.tagName === "OL") !== ordered) {
        list = el(ordered ? "ol" : "ul")
        root.append(list)
      }
      list.append(el("li", {}, ...inline(bullet[1])))
      continue
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      list = null
      root.append(el("h3", {}, ...inline(heading[1])))
      continue
    }
    if (!line.trim()) {
      flush()
      list = null
      continue
    }
    list = null
    para.push(line.trim())
  }
  flush()
  return root
}

// ---------- rendering ----------
function lensesNow() {
  return [...document.querySelectorAll("#lenses input:checked")].map((i) => i.value)
}
function updateLensLabel() {
  const chosen = lensesNow()
  $("lens-label").textContent = chosen.length ? chosen.join(", ") : "none"
  $("lens-label").closest("summary").title = `Lenses: ${chosen.length ? chosen.join(", ") : "none"}`
}
function scrollDown() {
  $("thread").scrollTop = $("thread").scrollHeight
}
// While Copilot works, keep its newest step in view just above Build it and the message box. If you've scrolled up to
// read (more than ~200px from the end), the thread stays where you are.
function followThread() {
  const thread = $("thread")
  let pinned = true
  thread.addEventListener(
    "scroll",
    () => {
      pinned = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 200
    },
    { passive: true },
  )
  const follow = () => {
    if (pinned) requestAnimationFrame(scrollDown)
  }
  new MutationObserver(follow).observe(thread, {
    childList: true,
    subtree: true,
    characterData: true,
  })
  // Build it / Create PR appearing shrinks the thread; keep the end in view when it does.
  new ResizeObserver(follow).observe(thread)
}

// The team memories Copilot read, shown inside the "Read team memories" row. Demo data.
// Team memories as a list (default) or as a graph of how they connect. The choice is remembered on this device.
const MEMORY_VIEW_KEY = "replica-poc-memory-view"
function memoryList({
  prefer = "list",
  size = { width: 400, height: 300 },
  onChange,
  fill = false,
  actions = false,
} = {}) {
  const box = el("div", { className: `mems${fill ? " fill" : ""}` })
  let view = prefer
  try {
    view = localStorage.getItem(MEMORY_VIEW_KEY) || prefer
  } catch {}
  // The card that just changed: the next draw lands it with a ring (motion.cards).
  let changed = null
  let first = true
  // `card` and `how` ("save" or "dismiss") play the card out before the list is redrawn.
  const set = async (m, body, redraw, card, how) => {
    const buttons = card ? [...card.querySelectorAll("button")] : []
    buttons.forEach((b) => (b.disabled = true))
    const out = await memApi(`api/memories/${m.id}`, body)
    if (out.error) {
      buttons.forEach((b) => (b.disabled = false))
      toast("That didn't save. Try again.")
      return
    }
    if (card && how === "save") {
      card.classList.add("saving")
      const lead = card.querySelector(".act.lead")
      if (lead && m.status === "suggested") lead.textContent = "Saved"
    }
    if (card && how) await motion.leave(card, how)
    Object.assign(m, out)
    changed = m.id
    refreshMemoryViews()
    redraw()
  }
  const memoryCard = (memory, redraw) => {
    const meta = el("small", {
      textContent:
        memory.status === "forgotten"
          ? "Forgotten. Copilot won't use this."
          : memory.status === "suggested"
            ? `Suggested by Copilot from ${memSource(memory)}. Not used until you save it.`
            : `You · from ${memSource(memory)} · expires in ${memDays(memory)} days`,
    })
    const topics = memory.topics?.length
      ? el(
          "div",
          { className: "memtopics" },
          ...memory.topics.map((t) => el("span", { className: "memtopic", textContent: t })),
        )
      : ""
    const item = el(
      "div",
      {
        className: `mem${memory.status === "forgotten" ? " gone" : ""}${memory.status === "suggested" ? " suggested" : ""}`,
      },
      el("div", { className: "memtext", textContent: memory.text }),
      topics,
      meta,
    )
    item.dataset.id = memory.id
    const edit = () => {
      const input = el("textarea", {
        rows: 2,
        maxLength: 200,
        value: memory.text,
        "aria-label": "Memory",
      })
      const tags = el("input", {
        type: "text",
        value: (memory.topics ?? []).join(", "),
        placeholder: "Topics, comma separated",
        "aria-label": "Topics",
      })
      item.replaceChildren(
        el(
          "div",
          { className: "memedit" },
          input,
          tags,
          el(
            "div",
            { className: "row" },
            el("button", {
              type: "button",
              className: "link",
              textContent: "Cancel",
              onclick: redraw,
            }),
            el("button", {
              type: "button",
              className: "link",
              textContent: memory.status === "suggested" ? "Save to memory" : "Save",
              onclick: () =>
                set(
                  memory,
                  {
                    text: input.value,
                    topics: tags.value.split(","),
                    ...(memory.status === "suggested" ? { status: "saved" } : {}),
                  },
                  redraw,
                ),
            }),
          ),
        ),
      )
      input.focus()
    }
    // The first action of a card is its lead (a bordered button); the rest are quiet.
    const b = (label, fn, lead = false) => {
      const btn = el("button", {
        type: "button",
        className: `act${lead ? " lead" : ""}`,
        textContent: label,
        onclick: fn,
      })
      motion.press(btn)
      return btn
    }
    item.append(
      el(
        "div",
        { className: "row" },
        ...(memory.status === "forgotten"
          ? [
              b("Restore", () => set(memory, { status: "saved" }, redraw, item, "save"), true),
              b("Delete", async () => {
                if (
                  !(await confirmDialog({
                    title: "Delete this memory?",
                    body: "This can't be undone.",
                    confirmLabel: "Delete memory",
                  }))
                )
                  return
                await memApi(`api/memories/${memory.id}/delete`)
                memData = memData.filter((x) => x.id !== memory.id)
                refreshMemoryViews()
                redraw()
              }),
            ]
          : memory.status === "suggested"
            ? [
                b(
                  "Save to memory",
                  () => set(memory, { status: "saved" }, redraw, item, "save"),
                  true,
                ),
                b("Edit", edit),
                b("Dismiss", () => set(memory, { status: "forgotten" }, redraw, item, "dismiss")),
              ]
            : [
                b("Keep 90 more days", () => set(memory, { keep: true }, redraw), true),
                b("Edit", edit),
                b("Forget", () => set(memory, { status: "forgotten" }, redraw, item, "dismiss")),
              ]),
      ),
    )
    return item
  }
  const toggle = el("div", {
    className: "mview",
    role: "group",
    ariaLabel: "Memory view",
  })
  const draw = () => {
    toggle.replaceChildren(
      ...["list", "graph"].map((v) => {
        const btn = el("button", {
          type: "button",
          textContent: v === "list" ? "List" : "Graph",
          onclick: () => {
            view = v
            try {
              localStorage.setItem(MEMORY_VIEW_KEY, v)
            } catch {}
            draw()
          },
        })
        btn.setAttribute("aria-pressed", String(view === v))
        return btn
      }),
    )
    // Private now; Team is a visible, disabled beta so people know it's coming.
    const scope = el(
      "div",
      {
        className: "mview mscope",
        role: "group",
        ariaLabel: "Who can see these memories",
      },
      el("button", {
        type: "button",
        textContent: "Private",
        "aria-pressed": "true",
        title: "Only you can see and use these memories",
      }),
      el(
        "button",
        {
          type: "button",
          disabled: true,
          "aria-disabled": "true",
          title: "Team memories are in beta and not available yet",
        },
        "Team",
        el("span", { className: "beta", textContent: "Beta" }),
      ),
    )
    const shown = memData.filter((m) => m.status !== "forgotten")
    const forgotten = memData.filter((m) => m.status === "forgotten")
    const suggested = shown.filter((m) => m.status === "suggested")
    const head = el(
      "div",
      { className: "mhead" },
      scope,
      el("span", { className: "grow" }),
      view === "graph" && shown.length
        ? el("button", {
            type: "button",
            className: "link mexpand",
            textContent: "Expand",
            onclick: () => openMemoryGraph(memoryCard, draw),
          })
        : null,
      toggle,
    )
    const bar = actions ? memoryActions(draw) : ""
    if (!memData.length) {
      box.replaceChildren(
        head,
        bar,
        el(
          "div",
          { className: "memempty" },
          el("b", { textContent: "No memories yet" }),
          el("span", {
            className: "muted",
            textContent: `Add one, or ask Copilot to suggest some from this conversation or a spec.`,
          }),
        ),
      )
      onChange?.()
      return
    }
    if (view === "list" || !shown.length) {
      const section = (label, list) =>
        list.length
          ? [
              el("h3", {
                className: "memsection",
                textContent: `${label} · ${list.length}`,
              }),
              el("div", { className: "memgrid" }, ...list.map((m) => memoryCard(m, draw))),
            ]
          : []
      const before = new Map(
        [...box.querySelectorAll(".mem[data-id]")].map((c) => [
          c.dataset.id,
          c.getBoundingClientRect(),
        ]),
      )
      box.replaceChildren(
        head,
        bar,
        ...section("Suggested", suggested),
        ...section(
          "Saved",
          shown.filter((m) => m.status === "saved"),
        ),
        ...section("Forgotten", forgotten),
      )
      motion.cards(box, { before, changed, first })
      first = false
      changed = null
      onChange?.()
      return
    }
    const { graph, detail } = graphWithDetail(memoryCard, draw, size)
    box.replaceChildren(
      head,
      bar,
      ...(fill ? [el("div", { className: "gstage" }, graph, detail)] : [graph, detail]),
    )
    onChange?.()
  }
  draw()
  return box
}
// Add a memory by hand, or ask Copilot to suggest some from the open conversation.
function memoryActions(redraw) {
  const bar = el("div", { className: "memactions" })
  const add = el("button", {
    type: "button",
    className: "btn small",
    textContent: "Add memory",
    onclick: () => {
      const input = el("textarea", {
        rows: 2,
        maxLength: 200,
        placeholder:
          "A lasting fact or decision, e.g. “Guest checkout must stay; legal confirmed it.”",
        "aria-label": "New memory",
      })
      const tags = el("input", {
        type: "text",
        placeholder: "Topics, comma separated (optional)",
        "aria-label": "Topics",
      })
      const save = el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Save memory",
        onclick: async () => {
          if (input.value.trim().length < 3) {
            input.focus()
            return
          }
          const out = await memApi("api/memories", {
            repo: currentRepo,
            text: input.value,
            topics: tags.value.split(","),
          })
          if (out.error) {
            toast("That didn't save. Try again.")
            return
          }
          memData.unshift(out)
          refreshMemoryViews()
          redraw()
        },
      })
      bar.replaceChildren(
        el(
          "div",
          { className: "memedit" },
          input,
          tags,
          el(
            "div",
            { className: "row" },
            el("button", {
              type: "button",
              className: "btn small",
              textContent: "Cancel",
              onclick: redraw,
            }),
            save,
          ),
        ),
      )
      input.focus()
    },
  })
  const suggest = current?.id
    ? el("button", {
        type: "button",
        className: "btn small",
        textContent: "Suggest from this conversation",
        onclick: () => suggestMemoriesFrom("session", current.id, current.title),
      })
    : null
  bar.append(add, suggest ?? "")
  return bar
}
function graphWithDetail(memoryCard, redraw, size) {
  const detail = el(
    "div",
    { className: "mdetail" },
    el("p", {
      className: "faint",
      textContent: "Select a dot to see the memory, or what links to it.",
    }),
  )
  // The graph links each memory to who owns it, where it came from and its topics.
  const shown = memData
    .filter((m) => m.status !== "forgotten")
    .map((m) => ({ ...m, owner: "You", source: memSource(m), ref: m }))
  const graph = memoryGraph(shown, {
    ...size,
    onSelect: (n) => {
      if (n.kind === "memory") detail.replaceChildren(memoryCard(n.data.ref, redraw))
      else {
        const linked = shown.filter(
          (m) => m.owner === n.label || m.source === n.label || m.topics?.includes(n.label),
        )
        detail.replaceChildren(
          el("small", {
            className: "faint",
            textContent: `${linked.length} ${linked.length === 1 ? "memory links" : "memories link"} to ${n.label}`,
          }),
          ...linked.map((m) => memoryCard(m.ref, redraw)),
        )
      }
    },
  })
  return { graph, detail }
}
// Primer Dialog: every dialog has a close button in its title row (like the Hub's CanvasDialog). Dialogs built
// before this existed get one added: it presses the dialog's own Cancel/Close, so each dialog keeps its cleanup.
// Every icon-only control gets a spoken name: from its visible label when the label is hidden (collapsed sidebar,
// phone), or "Close" for dialog X buttons.
function nameIconControls(root = document) {
  root.querySelectorAll("a.nav, button.nav, #accountbtn, .iconbtn, .dlgclose").forEach((n) => {
    if (n.getAttribute("aria-label")) return
    const label = n.querySelector(".lbl")?.textContent?.trim().split("\n")[0]
    const name =
      label ||
      n.title ||
      (n.classList.contains("dlgclose") || n.closest(".confirmhead") ? "Close" : "")
    if (name) n.setAttribute("aria-label", n.id === "accountbtn" ? `Account: ${name}` : name)
  })
}
let nameQueued = false
new MutationObserver(() => {
  if (nameQueued) return
  nameQueued = true
  requestAnimationFrame(() => {
    nameQueued = false
    nameIconControls()
  })
}).observe(document.documentElement, { childList: true, subtree: true })
document.addEventListener("DOMContentLoaded", () => nameIconControls())
const X_ICON =
  '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>'
function addDialogClose(sheet) {
  if (sheet.querySelector(":scope > .dlgclose, .confirmhead")) return
  const title = sheet.querySelector("h2")
  if (!title || title.querySelector("button")) return
  const btn = el("button", {
    type: "button",
    className: "iconbtn dlgclose",
    "aria-label": "Close",
    onclick: () => {
      const own = [...sheet.querySelectorAll("button")].find(
        (b) =>
          b !== btn && /^(cancel|close|not now|done|skip for now)$/i.test(b.textContent.trim()),
      )
      if (own) return own.click()
      if (sheet.tagName === "DIALOG") return sheet.close()
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    },
  })
  btn.innerHTML = X_ICON
  sheet.prepend(btn)
}
new MutationObserver(() => document.querySelectorAll(".sheet").forEach(addDialogClose)).observe(
  document.body,
  { childList: true, subtree: true },
)
document.querySelectorAll(".sheet").forEach(addDialogClose)

// The full graph opens over the page, like Obsidian's graph view, and closes back to the conversation.
function openMemoryGraph(memoryCard, redrawInline) {
  const back = document.activeElement
  const scrim = el("div", { className: "scrim" })
  const close = () => {
    scrim.remove()
    document.removeEventListener("keydown", onKey)
    redrawInline()
    back?.focus?.()
  }
  const onKey = (e) => {
    if (e.key === "Escape") close()
  }
  const sheet = el("div", {
    className: "sheet gsheet",
    role: "dialog",
    ariaModal: "true",
    ariaLabel: "Memory graph",
  })
  const draw = () => {
    const { graph, detail } = graphWithDetail(memoryCard, draw, {
      width: 820,
      height: 560,
    })
    sheet.replaceChildren(
      el(
        "h2",
        {},
        el("span", { textContent: `Memories for ${currentRepo}` }),
        el("button", {
          type: "button",
          className: "btn small",
          textContent: "Close",
          onclick: close,
        }),
      ),
      graph,
      detail,
    )
  }
  draw()
  scrim.append(sheet)
  scrim.addEventListener("click", (e) => {
    if (e.target === scrim) close()
  })
  document.addEventListener("keydown", onKey)
  document.body.append(scrim)
  motion.enter(sheet, { from: 12 })
  sheet.querySelector(".mgraph .node")?.focus()
}
const lensText = (lenses) => (lenses?.length ? lenses : ["Product"]).join(", ")
function memoryTool(running) {
  const n = savedMemories().length
  return parts.tool({
    icon: "memory",
    title: "Read your memories",
    detail: n ? `${n} saved` : "none saved yet",
    running,
    ms: 120,
    body: memoryList(),
  })
}
// What Copilot was sent from the team's setup with one request, and what it says it applied (message.setup).
const SETUP_KINDS = {
  guardrail: "Guardrails",
  skill: "Skills",
  hook: "Hooks",
  env: "Project defaults",
  lens: "Lenses",
  memory: "Memories",
  learning: "Learnings",
}
function setupTool(setup) {
  const { sent = [], applied = [], left = 0 } = setup
  const used = applied.map((a) =>
    el(
      "div",
      { className: "mem" },
      el("div", { textContent: a.name }),
      el("small", { textContent: a.why || SETUP_KINDS[a.kind] }),
    ),
  )
  const kinds = Object.entries(SETUP_KINDS).flatMap(([kind, label]) => {
    const names = sent.filter((i) => i.kind === kind).map((i) => i.name)
    return names.length
      ? [
          el(
            "div",
            {},
            el("dt", { textContent: `${label} · ${names.length}` }),
            el("dd", { textContent: names.join(" · ") }),
          ),
        ]
      : []
  })
  const row = parts.tool({
    icon: "tool",
    title: "Apply your customizations",
    detail: `${applied.length} applied · ${sent.length} sent`,
    running: false,
    body: el(
      "div",
      { className: "setup" },
      el("h4", { textContent: "Copilot says it applied" }),
      used.length
        ? el("div", { className: "mems" }, ...used)
        : el("p", { className: "tempty", textContent: "Nothing in particular for this reply." }),
      el("h4", { textContent: "Sent with this request" }),
      el("dl", {}, ...kinds),
      left
        ? el("p", {
            className: "tempty",
            textContent: `${left} ${left === 1 ? "item" : "items"} didn't fit and weren't sent. Shorten or switch off some in Customize.`,
          })
        : null,
    ),
  })
  return untimed(row)
}
// A receipt isn't a step that took time, so it shows no duration.
function untimed(row) {
  row.querySelector(".tlabel").textContent = ""
  return row
}
// The same, in one line under the reply, so you can see it without opening anything.
function appliedLine(setup) {
  if (!setup?.applied?.length) return null
  return el(
    "p",
    { className: "applied" },
    el("span", { textContent: "Applied" }),
    ...setup.applied.map((a) => el("b", { textContent: a.name, title: a.why })),
  )
}
const HOOK_BY = { axe: "", copilot: "Checked by Copilot. " }
function hookTool(result) {
  const row = parts.tool({
    icon: result.status === "pass" ? "check" : "run",
    title: `Hook: ${result.name}`,
    detail:
      result.status === "pass"
        ? "no issues found"
        : result.status === "issues"
          ? `${result.findings.length} to look at`
          : "couldn't run",
    running: false,
    ms: result.ms ?? 0,
    open: result.status === "issues",
    body: el(
      "div",
      { className: "setup" },
      el("p", {
        className: "tempty",
        textContent: (result.status === "cannot" ? "" : HOOK_BY[result.by]) + result.note,
      }),
      result.findings.length
        ? el("ul", {}, ...result.findings.map((f) => el("li", { textContent: f })))
        : null,
    ),
  })
  return result.ms ? row : untimed(row)
}
// Asks the preview frame to run axe on the page it's showing now. Null when it can't answer in time.
function checkPreview(timeout = 15_000) {
  const frame = $("preview")
  // axe skips what it can't see, so a hidden preview would give a partial result that looks like a full one.
  if (!frame.offsetWidth) return Promise.resolve(null)
  // The version of the page on screen; previewVersion can move on without a reload.
  const wanted = frame.dataset.version
  return new Promise((resolve) => {
    const finish = (value) => {
      clearInterval(ask)
      clearTimeout(stop)
      window.removeEventListener("message", hear)
      resolve(value)
    }
    const hear = (event) => {
      if (event.source !== frame.contentWindow) return
      const d = event.data
      if (d?.replica === "preview" && d.type === "a11y" && d.version === wanted) finish(d)
    }
    window.addEventListener("message", hear)
    const send = () => frame.contentWindow?.postMessage({ replica: "hooks", type: "a11y" }, "*")
    const ask = setInterval(send, 400)
    const stop = setTimeout(() => finish(null), timeout)
    send()
  })
}
// Runs the hooks set for this moment and shows a row for each result. Never stops the build or the pull request.
async function runHooks(when, group, sid) {
  const hooks = (await customization()).filter((i) => i.on && i.kind === "hook" && i.when === when)
  if (!hooks.length) return
  const waiting = hooks.map((h) =>
    parts.tool({
      icon: "run",
      title: `Hook: ${h.name}`,
      detail: when === "before-pr" ? "before the pull request" : "after the build",
      running: true,
    }),
  )
  waiting.forEach((row) => {
    group.append(row)
    reveal(row)
  })
  scrollDown()
  const started = Date.now()
  try {
    const axe = await checkPreview()
    const { results } = await (await post("api/hooks", { sessionId: sid, when, axe })).json()
    const ms = Date.now() - started
    waiting.forEach((row) => row.remove())
    group.append(...results.map((r) => hookTool({ ...r, ms })))
    if (when === "after-build" && current?.id === sid)
      current.buildSetup = { ...current.buildSetup, hooks: results }
  } catch {
    waiting.forEach((row) => row.fail("The check didn't run. The prototype is unchanged."))
  }
  scrollDown()
}
function briefTool(lenses, running, ms) {
  return parts.tool({
    icon: "check",
    title: "Check the brief",
    detail: lensText(lenses),
    running,
    ms,
  })
}

// Copilot's plan, written the way the Copilot app writes: plain text in the thread, no card.
function planMarkdown(plan) {
  const list = (items) => items.map((t) => `- ${t}`).join("\n")
  return [
    plan.willBuild.length
      ? `Here's what I'd build:\n\n${list(plan.willBuild)}`
      : "I don't have enough to build from yet.",
    plan.wontTouch.length ? `I'll leave alone:\n\n${list(plan.wontTouch)}` : "",
    plan.suggestions?.length
      ? `${plan.scopeClear ? "Worth deciding as we go" : "Before I start"}, pick an answer for each. I've marked the one I'd choose:`
      : plan.productPoints.length
        ? `${plan.scopeClear ? "Worth deciding as we go" : "Before I start"}:\n\n${list(plan.productPoints)}`
        : "",
    plan.scopeClear
      ? "The scope is clear. Press **Build it** when you're ready, or tell me what to change."
      : plan.suggestions?.length
        ? ""
        : "Answer here and I'll update the plan.",
  ]
    .filter(Boolean)
    .join("\n\n")
}

// Suggested answers (from the "Suggest answers" guardrail): pick one per question, or take every recommendation at once.
function suggestionPicker(plan, active) {
  if (!plan.suggestions?.length) return null
  const chosen = new Map()
  const groups = plan.suggestions.map((s, qi) => {
    const options = s.options.map((option, oi) => {
      const b = el(
        "button",
        {
          type: "button",
          className: `sugg${oi === s.pick ? " rec" : ""}`,
          disabled: !active,
        },
        el("span", { textContent: option }),
        oi === s.pick ? el("span", { className: "recbadge", textContent: "Recommended" }) : null,
      )
      b.setAttribute("aria-pressed", "false")
      b.addEventListener("click", () => {
        chosen.set(qi, option)
        b.parentElement
          .querySelectorAll(".sugg")
          .forEach((x) => x.setAttribute("aria-pressed", String(x === b)))
        motion.pop?.(b)
        if (chosen.size === plan.suggestions.length) answer()
        else send_.textContent = `Send ${chosen.size} of ${plan.suggestions.length}`
        send_.disabled = false
      })
      return b
    })
    return el(
      "div",
      { className: "sgroup", role: "group", ariaLabel: s.ask },
      el("p", { className: "sask", textContent: s.ask }),
      el("div", { className: "sopts" }, ...options),
    )
  })
  const answer = () => {
    const lines = plan.suggestions
      .map((s, i) => (chosen.has(i) ? `${s.ask} ${chosen.get(i)}` : null))
      .filter(Boolean)
    if (!lines.length || busy) return
    box.querySelectorAll("button").forEach((b) => {
      b.disabled = true
    })
    $("msg").value = lines.join("\n")
    $("composer").requestSubmit()
  }
  const all = el("button", {
    type: "button",
    className: "btn small primary",
    textContent: "Use all recommended",
    disabled: !active,
    onclick: () => {
      plan.suggestions.forEach((s, i) => chosen.set(i, s.options[s.pick]))
      box
        .querySelectorAll(".sgroup")
        .forEach((g, i) =>
          g
            .querySelectorAll(".sugg")
            .forEach((x, oi) =>
              x.setAttribute("aria-pressed", String(oi === plan.suggestions[i].pick)),
            ),
        )
      answer()
    },
  })
  const send_ = el("button", {
    type: "button",
    className: "btn small",
    textContent: "Send answers",
    disabled: true,
    onclick: answer,
  })
  const box = el(
    "div",
    { className: "suggest" },
    ...groups,
    el(
      "div",
      { className: "row" },
      all,
      plan.suggestions.length > 1 ? send_ : null,
      el("span", {
        className: "faint",
        textContent: "or type your own answer",
      }),
    ),
  )
  return box
}

// On Copilot's replies to an agent's input: which Copilot agent did the work.
const byCopilot = (message) =>
  message.agent
    ? el("small", {
        className: "via by",
        textContent: `GitHub Copilot · ${message.agent === "local" ? "Local agent" : "Cloud agent"}`,
      })
    : null
function renderTurn(message, active = false) {
  if (message.role === "user")
    return el(
      "div",
      { className: "turn me" },
      el("div", { className: "bubble", textContent: message.text }),
      message.via
        ? el("small", {
            className: "via",
            textContent: `via ${message.via} (MCP)`,
          })
        : null,
    )
  if (message.plan) {
    return el(
      "div",
      { className: "turn" },
      parts.group(
        message.setup ? setupTool(message.setup) : memoryTool(false),
        briefTool(message.lenses, false, message.ms ?? 0),
      ),
      el("div", { className: "body" }, markdown(planMarkdown(message.plan))),
      appliedLine(message.setup),
      byCopilot(message),
      suggestionPicker(message.plan, active),
    )
  }
  if (message.steps) {
    return el(
      "div",
      { className: "turn" },
      parts.group(...message.steps.map((step) => parts.tool({ ...step, running: false }))),
      el("div", { className: "body" }, markdown(message.text)),
    )
  }
  return el(
    "div",
    { className: "turn" },
    el("div", { className: "body" }, markdown(message.text)),
    appliedLine(message.setup),
    message.setup ? parts.group(setupTool(message.setup)) : null,
    byCopilot(message),
  )
}
function refusalTurn(code) {
  const [title, detail] = REFUSALS[code] ?? REFUSALS.failed
  return el(
    "div",
    { className: "turn" },
    el(
      "div",
      { className: "refusal", role: "alert" },
      el("strong", { textContent: title }),
      detail,
    ),
  )
}

// Bring a freshly added turn on stage.
function reveal(turn, delay = 0) {
  motion.enter(turn, { delay })
  return turn
}

// Types finished text into `body` as if it were streaming, with the caret riding the end.
function typeInto(body, text) {
  const caret = parts.caret()
  const words = text.split(/(\s+)/)
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
  if (reduce) {
    body.replaceChildren(markdown(text))
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    let n = 0
    const step = () => {
      n = Math.min(words.length, n + 3)
      const md = markdown(words.slice(0, n).join(""))
      ;(md.lastElementChild ?? md).append(caret)
      caret.bump()
      body.replaceChildren(md)
      scrollDown()
      if (n < words.length) setTimeout(step, 28)
      else {
        body.replaceChildren(markdown(text))
        resolve()
      }
    }
    step()
  })
}

function latestPlan() {
  return [...(current?.messages ?? [])].reverse().find((m) => m.plan)?.plan ?? null
}
// Template mode is Replica's template page: the starter in the canvas and one composer. The first message turns the
// same page into the session: Copilot's panel opens beside the canvas and the composer moves into it. No hand-off.
function setMode(session, animate = true) {
  const shell = document.querySelector(".shell")
  if (shell.classList.contains("session") === session) return
  const moving = [$("composer"), document.querySelector(".canvas")]
  const before = moving.map((node) => node.getBoundingClientRect())
  shell.classList.toggle("session", session)
  if (animate) motion.flip(moving, before, [false, true])
}
// Every build saves a record of the setup it was sent (buildSetup). A build without one is from before guardrails went
// with builds and hooks really ran, when the page still showed an accessibility check passing.
function oldBuildNote() {
  const pr = current.pr
  return el(
    "div",
    { className: "memnudge oldbuild", role: "note" },
    el(
      "span",
      {},
      el("strong", { textContent: "Built with an earlier version of Replica. " }),
      "Your guardrails were sent with the plan, but not with the build or any fixes. Any accessibility check shown then was a sample, so this prototype hasn't been checked." +
        (pr ? "" : " Build it again to use your guardrails and run the check."),
    ),
    pr
      ? null
      : el("button", {
          type: "button",
          className: "btn small",
          textContent: "Build it again",
          onclick: (event) => {
            if (busy) return
            event.currentTarget.closest(".oldbuild").remove()
            build({ again: true })
          },
        }),
  )
}
function renderSession() {
  const link = $("doclink")
  link.hidden = !current?.docId
  if (current?.docId) {
    link.href = `#/docs/${current.docId}`
    link.textContent = "PRD"
    link.title = "Open the spec this prototype was made from"
  }
  const thread = $("thread")
  thread.replaceChildren()
  const session = Boolean(current?.messages.length)
  setMode(session, false)
  if (session) {
    const turns = current.messages.map((m, i) => renderTurn(m, i === current.messages.length - 1))
    if (current.figma) thread.append(figmaFrameCard(current.figma))
    thread.append(...turns)
    const last = isBuilt(current) ? current.buildSetup : null
    if (last?.receipt || last?.hooks?.length)
      thread.append(
        el(
          "div",
          { className: "turn" },
          el("p", { className: "tempty", textContent: "The current build" }),
          parts.group(
            ...(last.receipt ? [setupTool(last.receipt)] : []),
            ...(last.hooks ?? []).map(hookTool),
          ),
          appliedLine(last.receipt),
        ),
      )
    if (isBuilt(current) && !last) thread.append(oldBuildNote())
    turns.slice(-6).forEach((turn, i) => motion.enter(turn, { from: 6, delay: i * 40 }))
  }
  $("title").textContent = current?.title || templateBy(current?.template).name
  refreshBuild()
  scrollDown()
}

// ---------- canvas preview ----------
let previewVersion = 0
// Rule: "built" comes from the server's record (a saved screen or build time), never only from this browser.
// The local list is a fallback for the moment between Build finishing and the server copy arriving.
const isBuilt = (s) =>
  Boolean(s?.id) && (Boolean(s.screen || s.builtAt) || builtSessions().includes(s.id))
function previewState() {
  const built = isBuilt(current)
  if (!built && current?.baseScreen)
    return {
      built: true,
      title: current.title,
      items: [],
      branch: branchName(),
      screen: current.baseScreen,
    }
  // Not built yet, from a Figma frame: the starter is that frame's outline.
  if (!built && current?.figma) {
    if (!figmaTemplateList.length && !figmaTemplatesLoading)
      figmaTemplatesLoading = loadFigmaTemplates().then(() => current && setPreview(previewState()))
    const f = figmaTemplateFor({ figma: current.figma.imageId, title: current.figma.name })
    if (f.outline?.length)
      return {
        built: false,
        template: {
          slug: "figma",
          name: f.name ?? current.figma.name,
          blurb:
            f.description || `The layout of the Figma frame "${f.name ?? current.figma.name}".`,
          outline: f.outline,
          ratio: f.ratio,
        },
      }
  }
  if (!built) {
    const t = templateBy(current?.template)
    return {
      built: false,
      template: { slug: t.slug, name: t.name, blurb: t.blurb },
    }
  }
  return {
    built: true,
    title: current.title,
    items: latestPlan()?.willBuild ?? [],
    branch: branchName(),
    screen: current.screen ?? null,
  }
}
const branchName = () => `copilot/${current.id.slice(0, 8)}`
function setPreview(state, { flash = false } = {}) {
  const frame = $("preview")
  const src = `preview/?v=${++previewVersion}#${encodeURIComponent(JSON.stringify(state))}`
  if (frame.dataset.state === JSON.stringify(state) && !flash) return
  frame.dataset.state = JSON.stringify(state)
  frame.dataset.version = previewVersion
  if (flash) {
    $("rebuild").hidden = false
    frame.addEventListener(
      "load",
      () =>
        setTimeout(() => {
          $("rebuild").hidden = true
        }, 250),
      { once: true },
    )
  }
  // Assigning src again would add a browser-history entry each time, so Back would need pressing twice (or once
  // per rebuild) to leave a prototype. Replacing the frame's location keeps history to the app's own pages.
  try {
    frame.contentWindow.location.replace(new URL(src, location.href).href)
  } catch {
    frame.src = src
  }
  $("url").textContent = state.built
    ? `replica.agentsandhumans.ai/repositories/${repoShort()}/builds/${state.branch}`
    : `replica.agentsandhumans.ai/repositories/${repoShort()}/templates/${state.template.slug}`
  // The branch only exists once Copilot has built something; then the chip copies its name.
  $("branch").hidden = !state.built
  if (state.built) {
    $("branchname").textContent = $("branchname").dataset.branch = state.branch
    $("branch").setAttribute("aria-label", `Copy branch name ${state.branch}`)
    $("branch").title = "Copy branch name"
  }
}

async function loadSessions() {
  const { sessions } = await fetch("api/sessions")
    .then((r) => r.json())
    .catch(() => ({ sessions: [] }))
  return sessions
}
// Prototypes: grouped by project, active or archived; deleting removes the conversation and its screen.
let protoBox = "active"
async function protoMeta(id, body) {
  const r = await fetch(`api/sessions/${id}/meta`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null)
  if (!r?.ok) toast("That didn't save. Try again.")
}
function protoProject(s, projects) {
  const input = el("input", {
    type: "text",
    id: "protoproj",
    maxLength: 60,
    value: s.project ?? "",
    placeholder: "e.g. Checkout redesign",
    autocomplete: "off",
  })
  input.setAttribute("list", "protoprojlist")
  const save = async () => {
    await protoMeta(s.id, { project: input.value })
    dialog.close()
    renderPrototypes()
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault()
      save()
    }
  })
  const dialog = el(
    "dialog",
    { className: "sheet fwdsheet", "aria-labelledby": "protoprojtitle" },
    el("h2", { id: "protoprojtitle", textContent: "Add to a project" }),
    el("p", {
      className: "muted",
      textContent: `"${s.title || "Untitled"}". Pick an existing project or type a new name. Leave it empty to take it out of its project.`,
    }),
    el("label", {
      className: "fblabel",
      htmlFor: "protoproj",
      textContent: "Project",
    }),
    input,
    el("datalist", { id: "protoprojlist" }, ...projects.map((p) => el("option", { value: p }))),
    el(
      "div",
      { className: "actions" },
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Cancel",
        onclick: () => dialog.close(),
      }),
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Save",
        onclick: save,
      }),
    ),
  )
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  input.focus()
}
let figmaTemplateList = []
let figmaTemplatesLoading = null
async function loadFigmaTemplates() {
  const r = await fetch("api/figma/templates").catch(() => null)
  figmaTemplateList = r?.ok ? ((await r.json()).templates ?? []) : []
  return figmaTemplateList
}
// A prototype made from a Figma frame borrows the outline of the template it came from.
function figmaTemplateFor(s) {
  return (
    figmaTemplateList.find((t) => t.imageId === s.figma) ??
    figmaTemplateList.find((t) => t.name === s.title) ?? { imageId: s.figma }
  )
}
async function renderPrototypes() {
  const [sessions] = await Promise.all([loadSessions(), loadFigmaTemplates()])
  const query = $("protosearch").value.trim().toLowerCase()
  document
    .querySelectorAll("#prototabs [data-box]")
    .forEach((b) => b.setAttribute("aria-selected", String(b.dataset.box === protoBox)))
  const archivedCount = sessions.filter((s) => s.archived).length
  $("prototabs").querySelector('[data-box="archived"]').textContent = archivedCount
    ? `Archived (${archivedCount})`
    : "Archived"
  const shown = sessions.filter(
    (s) =>
      (protoBox === "archived" ? s.archived : !s.archived) &&
      `${s.title || "Untitled"} ${s.project ?? ""}`.toLowerCase().includes(query),
  )
  $("nosessions").hidden = sessions.length > 0
  const projects = [...new Set(sessions.map((s) => s.project).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  )
  const built = builtSessions()
  const card = (s) => {
    const name = s.title || "Untitled"
    return el(
      "div",
      { className: "protocard" },
      el(
        "a",
        { className: "card", href: `#/s/${s.id}` },
        s.figma ? figmaOutlineThumb(figmaTemplateFor(s)) : thumbFor(templateBy(s.template)),
        el("strong", { textContent: name, title: name }),
        el("small", {
          textContent: built.includes(s.id)
            ? `Built · copilot/${s.id.slice(0, 8)}`
            : "Conversation · not built yet",
        }),
        s.figma ? figmaTag() : null,
      ),
      el(
        "div",
        { className: "protoactions" },
        protoBox === "active"
          ? el("button", {
              type: "button",
              className: "btn small",
              textContent: s.project ? "Move" : "Add to project",
              onclick: () => protoProject(s, projects),
            })
          : null,
        el("button", {
          type: "button",
          className: "btn small",
          textContent: s.archived ? "Restore" : "Archive",
          onclick: async () => {
            await protoMeta(s.id, { archived: !s.archived })
            renderPrototypes()
          },
        }),
        el("button", {
          type: "button",
          className: "btn small danger",
          textContent: "Delete",
          onclick: async () => {
            if (
              !(await confirmDialog({
                title: `Delete “${name}”?`,
                body: "Its conversation and screen are removed. A pull request already opened stays on GitHub. This can't be undone.",
                confirmLabel: "Delete prototype",
              }))
            )
              return
            const r = await fetch(`api/sessions/${s.id}/delete`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: "{}",
            }).catch(() => null)
            if (!r?.ok) {
              toast("Couldn't delete it. Try again.")
              return
            }
            toast(`Deleted "${name}"`)
            renderPrototypes()
          },
        }),
      ),
    )
  }
  if (!shown.length) {
    $("protogrid").replaceChildren(
      protoBox === "active" && !query ? ((await figmaTemplatesSection()) ?? "") : "",
      sessions.length
        ? el("p", {
            className: "emptynote",
            textContent: query
              ? "No prototypes match that search."
              : protoBox === "archived"
                ? "Nothing archived."
                : "Everything is archived. Open the Archived tab to restore one.",
          })
        : "",
    )
    return
  }
  const groups = new Map()
  for (const s of shown) {
    const k = s.project || ""
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(s)
  }
  const order = [...groups.keys()].sort((a, b) =>
    a === "" ? 1 : b === "" ? -1 : a.localeCompare(b),
  )
  const single = order.length === 1 && order[0] === ""
  const figmaSection = protoBox === "active" && !query ? await figmaTemplatesSection() : null
  $("protogrid").replaceChildren(
    figmaSection ?? "",
    ...order.map((k) =>
      el(
        "section",
        { className: "protogroup" },
        single
          ? null
          : el(
              "h2",
              { className: "specgrouphead" },
              el("span", { textContent: k || "No project" }),
              el("span", {
                className: "faint",
                textContent: String(groups.get(k).length),
              }),
            ),
        el("div", { className: "cards" }, ...groups.get(k).map(card)),
      ),
    ),
  )
  motion.stagger?.($("protogrid").querySelectorAll(".protocard"))
}
async function openSession(id) {
  const response = await fetch(`api/sessions/${encodeURIComponent(id)}`)
  if (!response.ok) {
    location.hash = "#/create"
    return
  }
  current = await response.json()
  loadMemories(true).then(refreshMemoryViews)
  if (current.screen && !builtSessions().includes(current.id)) markBuilt(current.id)
  renderSession()
}
function newSession(template = "welcome") {
  current = { id: crypto.randomUUID(), title: "", messages: [], template }
  renderSession()
}

// ---------- talking to Copilot ----------
async function post(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({ error: "failed" }))
    throw new Error(error ?? "failed")
  }
  return response
}
function setBusy(value) {
  busy = value
  $("send").disabled = value
  // Whenever Copilot is working, its conversation is on screen: show it, and leave full-screen preview.
  if (value) {
    setChatHidden(false)
    if (document.fullscreenElement) setCanvasFull(false)
  }
}

const BUILD_INTENT =
  /^\s*(please\s+)?(re-?build|build|create|make|generate)(\s+(it|this|that|again|now|the\s+(prototype|screen|app|page)))*\s*(please)?\s*[.!]*\s*$/i
async function send(event) {
  event.preventDefault()
  const target = current
  const routeAtStart = location.hash
  const typed = $("msg").value.trim()
  if ((!typed && !attachments.length) || busy) return
  if (!agent() && !(await connect())) return
  if (current !== target || location.hash !== routeAtStart) return
  // "build it", "create the prototype", "rebuild"…: do the build, don't chat about it.
  if (
    current.messages.length &&
    !attachments.length &&
    BUILD_INTENT.test(typed) &&
    (isBuilt(current) || latestPlan()?.scopeClear)
  ) {
    $("msg").value = ""
    autosize()
    return build({ again: isBuilt(current) })
  }
  const text = withAttachments(typed || "Here are some files for context.")
  $("msg").value = ""
  autosize()
  setBusy(true)
  const first = !current.messages.length
  if (first) {
    $("thread").replaceChildren()
    setMode(true)
  }
  current.messages.push({ role: "user", text })
  $("thread").append(reveal(renderTurn({ role: "user", text })))
  const turn = el("div", { className: "turn" })
  const thinking = parts.thinking()
  turn.append(thinking)
  $("thread").append(turn)
  scrollDown()
  try {
    const replan = !first && Boolean(latestPlan()) && !latestPlan().scopeClear
    if (first || replan) {
      // Copilot's steps run in front of you: read memories, then check the brief through the lenses.
      const lenses = lensesNow()
      const request = post("api/message", {
        sessionId: current.id,
        repo: currentRepo,
        message: text,
        layout: window.replicaLayoutLine(templateBy(current.template)),
        lenses,
        replan,
        ...(current.docId ? { docId: current.docId } : {}),
        ...(first && current.figma ? { figma: current.figma } : {}),
      })
      await new Promise((r) => setTimeout(r, 350))
      await thinking.stop()
      const team = await customization()
      const on = team.filter((i) => i.on)
      // One row while Copilot works; its receipt (what was sent, what was applied) replaces it with the reply.
      const sending = parts.tool({
        icon: "tool",
        title: "Apply your customizations",
        detail: setupDetail(on),
        running: true,
        body: setupList(on),
      })
      const group = parts.group(sending)
      turn.append(group)
      reveal(group)
      const brief = briefTool(lenses, true)
      group.append(brief)
      reveal(brief)
      scrollDown()
      let response
      try {
        response = await request
      } catch (error) {
        sending.fail()
        brief.fail()
        throw error
      }
      const { plan, ms, setup } = await response.json()
      brief.done(ms)
      if (setup) sending.replaceWith(setupTool(setup))
      else sending.done(ms)
      const message = { role: "copilot", plan, lenses, ms, setup }
      target.messages.push(message)
      if (first) target.title = (typed || text).replace(/\s+/g, " ").slice(0, 60)
      const body = el("div", { className: "body" })
      turn.append(body)
      await typeInto(body, planMarkdown(plan))
      const line = appliedLine(setup)
      if (line) turn.append(line)
      const picker = suggestionPicker(plan, true)
      if (picker) {
        turn.append(picker)
        motion.enter(picker, { from: 6 })
        picker
          .querySelectorAll(".sugg")
          .forEach((b, i) => motion.enter(b, { from: 4, delay: i * 40 }))
      }
    } else {
      const response = await post("api/message", {
        sessionId: current.id,
        repo: currentRepo,
        message: text,
        layout: window.replicaLayoutLine(templateBy(current.template)),
        lenses: lensesNow(),
      })
      await stream(response, turn, thinking, target)
    }
  } catch (error) {
    await thinking.stop()
    turn.append(refusalTurn(error.message).firstChild)
    if (error.message === "signed-out") setTimeout(() => location.reload(), 1500)
  } finally {
    setBusy(false)
    if (current === target && location.hash === routeAtStart) {
      $("title").textContent = target.title || templateBy(target.template).name
      refreshBuild()
      history.replaceState(null, "", `#/s/${target.id}`)
      routeMarks("prototypes")
      scrollDown()
      $("msg").focus()
    }
  }
}

// Streams a chat reply into `turn`: "Thinking" until the first words, then text with the caret.
async function stream(response, turn, thinking, target = current) {
  const body = el("div", { className: "body" })
  const caret = parts.caret()
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  let text = ""
  let setup = null
  let started = false
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    let cut
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      const type = /^event: (.+)$/m.exec(frame)?.[1]
      const data = JSON.parse(/^data: (.+)$/m.exec(frame)?.[1] ?? "{}")
      if (type === "delta") {
        if (!started) {
          started = true
          await thinking.stop()
          turn.append(body)
        }
        text += data.text
        const md = markdown(text)
        ;(md.lastElementChild ?? md).append(caret)
        caret.bump()
        body.replaceChildren(md)
        scrollDown()
      }
      if (type === "applied") setup = data
      if (type === "error") throw new Error(data.code ?? "failed")
    }
  }
  if (!started) {
    await thinking.stop()
    turn.append(body)
  }
  // An empty reply means the answer was cut off (for example the container restarted); say so and offer a retry.
  if (!text.trim()) throw new Error("empty-reply")
  body.replaceChildren(markdown(text))
  if (setup) {
    const line = appliedLine(setup)
    if (line) turn.append(line)
    turn.append(parts.group(setupTool(setup)))
    scrollDown()
  }
  target.messages.push({ role: "copilot", text, ...(setup ? { setup } : {}) })
}

// ---------- build + Changes pane (sample) ----------
// The real build happens on a branch in the Hub. Here "Build it" shows what the result looks like,
// with a made-up diff that is clearly labelled as a sample.
const BUILT_KEY = "replica-poc-built"
function builtSessions() {
  try {
    return JSON.parse(localStorage.getItem(BUILT_KEY) ?? "[]")
  } catch {
    return []
  }
}
function markBuilt(id) {
  try {
    localStorage.setItem(
      BUILT_KEY,
      JSON.stringify([...new Set([...builtSessions(), id])].slice(-30)),
    )
  } catch {}
}

function sampleFiles() {
  const plan = latestPlan() ?? { willBuild: [] }
  const title = current.title || "New session"
  return [
    {
      path: "src/routes/home/home-page.tsx",
      text: [
        "@@ -1 +1 @@",
        ' import { Heading, Text } from "@primer/react"',
        '+import { Stack } from "@primer/react"',
        " ",
        " export function HomePage() {",
        "   return (",
        "     <main>",
        '-      <Heading as="h1">Replica Starter</Heading>',
        "-      <Text>Edit src/routes/home to start.</Text>",
        `+      <Heading as="h1">${title}</Heading>`,
        '+      <Stack gap="normal">',
        ...plan.willBuild.map((item) => `+        {/* ${item} */}`),
        "+      </Stack>",
        "     </main>",
        "   )",
        " }",
      ].join("\n"),
    },
    {
      path: "src/app/router.test.tsx",
      text: [
        "@@ -21 +21 @@",
        "     render(<RouterProvider router={router} />)",
        " ",
        '     await router.navigate({ to: "/" })',
        '-    expect(await screen.findByRole("heading", { name: "Replica Starter" })).toBeInTheDocument()',
        `+    expect(await screen.findByRole("heading", { name: "${title}" })).toBeInTheDocument()`,
        " ",
      ].join("\n"),
    },
  ]
}

function diffRows(text) {
  const rows = []
  let o = 0
  let n = 0
  for (const line of text.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
    if (hunk) {
      o = Number(hunk[1])
      n = Number(hunk[2])
      rows.push({ kind: "hunk", text: line })
      continue
    }
    const sign = line[0]
    const body = line.slice(1)
    if (sign === "+") rows.push({ kind: "add", n: n++, sign, text: body })
    else if (sign === "-") rows.push({ kind: "del", o: o++, sign, text: body })
    else rows.push({ kind: "ctx", o: o++, n: n++, sign: " ", text: body })
  }
  return rows
}

// Word-level highlight for a removed line followed by its replacement: mark only the part that changed.
function wordMarks(before, after) {
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let end = 0
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++
  const cut = (text) => [
    text.slice(0, start),
    text.slice(start, text.length - end),
    text.slice(text.length - end),
  ]
  return [cut(before), cut(after)]
}
function codeCell(parts) {
  if (!parts) return null
  const [head, mid, tail] = parts
  return [head, mid ? el("mark", { textContent: mid }) : "", tail]
}

// Copilot's revisions: each Build step is a revision. "All changes" shows them together, like the Copilot app's Changes.
let revisionPick = "all"
function revisionsFor() {
  const files = sampleFiles()
  const plan = latestPlan() ?? { willBuild: [] }
  const t = templateBy(current?.template)
  const feature = plan.willBuild[0] || "the first screen"
  return [
    { id: "r1", title: `Start from the ${t.name} template`, files: [files[0]] },
    {
      id: "r2",
      title: `Add ${feature.charAt(0).toLowerCase()}${feature.slice(1)}`,
      files: [summaryFile(feature)],
    },
    { id: "r3", title: "Update the tests", files: files.slice(1) },
  ].map((r, i) => ({
    ...r,
    n: i + 1,
    stat: r.files.reduce(
      (acc, f) => {
        for (const line of f.text.split("\n")) {
          if (line.startsWith("+")) acc.add++
          else if (line.startsWith("-")) acc.del++
        }
        return acc
      },
      { add: 0, del: 0 },
    ),
  }))
}
function summaryFile(feature) {
  return {
    path: "src/routes/home/summary-card.tsx",
    text: [
      "@@ -0,0 +1,13 @@",
      '+import { Box, Heading, Label, Text } from "@primer/react"',
      "+",
      "+// Sample data only. No live services.",
      "+export function SummaryCard() {",
      "+  return (",
      '+    <Box borderWidth={1} borderStyle="solid" borderColor="border.default" borderRadius={2} p={3}>',
      `+      <Heading as="h2" sx={{ fontSize: 2 }}>${feature.replace(/[<>{}]/g, "").slice(0, 60)}</Heading>`,
      '+      <Text as="p" color="fg.muted">Updated a minute ago</Text>',
      '+      <Label variant="success">Sample data</Label>',
      "+    </Box>",
      "+  )",
      "+}",
    ].join("\n"),
  }
}
function renderRevisions() {
  const revs = revisionsFor()
  const pick = (id) => {
    revisionPick = id
    renderRevisions()
  }
  const item = (id, label, sub) => {
    const b = el(
      "button",
      { type: "button", className: "rev", onclick: () => pick(id) },
      el("strong", { textContent: label }),
      sub ? el("small", { textContent: sub }) : null,
    )
    b.setAttribute("aria-pressed", String(revisionPick === id))
    return b
  }
  $("revisions").replaceChildren(
    item("all", "All changes", `${revs.length} revisions`),
    ...revs.map((r) =>
      item(r.id, `r${r.n} · ${r.title}`, `Copilot · +${r.stat.add} −${r.stat.del}`),
    ),
  )
  const chosen = revisionPick === "all" ? revs : revs.filter((r) => r.id === revisionPick)
  renderChanges(
    chosen.flatMap((r) => r.files),
    revisionPick === "all",
  )
}
function renderChanges(files, totals = true) {
  let adds = 0
  let dels = 0
  $("diff").replaceChildren(
    ...files.map((file) => {
      const rows = diffRows(file.text)
      for (let i = 0; i < rows.length - 1; i++) {
        if (rows[i].kind === "del" && rows[i + 1].kind === "add") {
          const [d, a] = wordMarks(rows[i].text, rows[i + 1].text)
          rows[i].marks = d
          rows[i + 1].marks = a
        }
      }
      const add = rows.filter((r) => r.kind === "add").length
      const del = rows.filter((r) => r.kind === "del").length
      adds += add
      dels += del
      const slash = file.path.lastIndexOf("/") + 1
      return el(
        "section",
        { className: "file" },
        el(
          "div",
          { className: "fhead" },
          el(
            "span",
            { className: "path" },
            el("span", {
              className: "dir",
              textContent: file.path.slice(0, slash),
            }),
            el("strong", { textContent: file.path.slice(slash) }),
          ),
          el(
            "span",
            { className: "stat" },
            el("span", { className: "add", textContent: `+${add}` }),
            el("span", { className: "del", textContent: `-${del}` }),
          ),
        ),
        el(
          "table",
          {},
          el(
            "tbody",
            {},
            ...rows
              .map((r) => {
                if (r.kind === "hunk") {
                  const hidden = Number(/^@@ -(\d+)/.exec(r.text)?.[1] ?? 1) - 1
                  return hidden > 0
                    ? el(
                        "tr",
                        { className: "fold" },
                        el("td", {
                          colSpan: 4,
                          textContent: `${hidden} unmodified lines`,
                        }),
                      )
                    : null
                }
                const cell = el("td", { className: "code" })
                cell.append(...(codeCell(r.marks) ?? [r.text]))
                return el(
                  "tr",
                  { className: r.kind },
                  el("td", { className: "num", textContent: r.o ?? "" }),
                  el("td", { className: "num", textContent: r.n ?? "" }),
                  el("td", {
                    className: "sign",
                    textContent: r.kind === "ctx" ? "" : r.sign,
                  }),
                  cell,
                )
              })
              .filter(Boolean),
          ),
        ),
      )
    }),
  )
  $("filecount").textContent = String(adds + dels)
  if (!totals) return
  motion.count($("chipadd"), adds, "+")
  motion.count($("chipdel"), dels, "-")
}

// The canvas has three tabs: the prototype preview, Copilot's changes and the team memories it can use.
let canvas = "preview"
function setCanvas(which) {
  canvas = which
  $("previewpanel").hidden = which !== "preview"
  $("changes").hidden = which !== "changes"
  $("memoriespanel").hidden = which !== "memories"
  $("tabpreview").setAttribute("aria-selected", String(which === "preview"))
  $("changeschip").setAttribute("aria-selected", String(which === "changes"))
  $("changeschip").setAttribute("aria-expanded", String(which === "changes"))
  $("tabmemories").setAttribute("aria-selected", String(which === "memories"))
  if (which === "memories") renderMemoriesPanel()
  motion.enter(
    $(
      {
        preview: "previewpanel",
        changes: "changes",
        memories: "memoriespanel",
      }[which],
    ),
    { from: 6 },
  )
}
const setChanges = (open) => setCanvas(open ? "changes" : "preview")
function memoryCount() {
  return savedMemories().length
}
// The Memories tab is the graph, filling the pane: search, zoom and pan in place, details float over it.
let memoriesResize = null
function renderMemoriesPanel() {
  const panel = $("memoriespanel")
  if (memRepo !== currentRepo) {
    loadMemories().then(() => {
      if (!panel.hidden) renderMemoriesPanel()
      $("memcount").textContent = memoryCount() ? String(memoryCount()) : ""
    })
  }
  const draw = () => {
    const width = Math.max(320, panel.clientWidth - 32)
    const height = Math.max(320, panel.clientHeight - 120)
    panel.replaceChildren(
      el("p", {
        className: "memhead",
        textContent: `Lasting facts and decisions Copilot reads for ${currentRepo} before it plans, builds or drafts a spec. Only you can see them.`,
      }),
      memoryList({
        prefer: "graph",
        fill: true,
        actions: true,
        size: { width, height },
        onChange: () => {
          $("memcount").textContent = memoryCount() ? String(memoryCount()) : ""
        },
      }),
    )
  }
  draw()
  memoriesResize?.disconnect()
  let last = panel.clientWidth + "x" + panel.clientHeight,
    timer
  memoriesResize = new ResizeObserver(() => {
    const now = panel.clientWidth + "x" + panel.clientHeight
    if (now === last || panel.hidden) return
    last = now
    clearTimeout(timer)
    timer = setTimeout(draw, 150)
  })
  memoriesResize.observe(panel)
}

function refreshBuild() {
  const built = isBuilt(current)
  const button = $("build")
  const label = $("buildlabel")
  const becameBuilt = built && !/PR/.test(label.textContent)
  const pr = current?.pr
  label.textContent = built ? (pr ? `View PR #${pr.number}` : "Create PR") : "Build it"
  // Build it / Create PR live just above the message box, and only when there's something to do: once the scope is
  // clear (Build it) and after a build (Create PR, which needs a connected repository this proof of concept lacks).
  const plan = latestPlan()
  // Create PR waits for the build's improvement notes: none may still be open, being fixed or awaiting review.
  const waiting = built && !pr ? (polish?.unresolved() ?? 0) : 0
  // After each build or revision Copilot asks whether it's ready; Create PR shows only after "Ready for PR".
  const ready = Boolean(
    current?.prReadyNow ?? (current?.prReady && current.prReady === current.builtAt),
  )
  const asking = built && !pr && !ready
  $("prask").hidden = !asking || Boolean(current?.prMore)
  $("buildwrap").hidden = asking
  $("changespr").hidden = !built || Boolean(pr)
  $("nextstep").hidden =
    !plan || (!built && !plan.scopeClear) || (asking && Boolean(current?.prMore))
  $("nextline").textContent = asking
    ? "Want more changes, or is this ready for a pull request?"
    : waiting
      ? `${waiting === 1 ? "1 improvement note needs" : `${waiting} improvement notes need`} resolving before you open a pull request. Review ${waiting === 1 ? "it" : "them"} in Pick & polish.`
      : built
        ? pr
          ? `Pull request #${pr.number} is open in ${pr.repo}. Review and merge it on GitHub.`
          : `The prototype is ready. Create PR adds its brief, plan and screen to ${currentRepo}.`
        : "The scope is clear. Copilot can build this now."
  button.disabled = (!built && !latestPlan()?.scopeClear) || waiting > 0
  button.title = waiting
    ? "Resolve the improvement notes first"
    : built
      ? pr
        ? "Open the pull request on GitHub"
        : `Open a pull request in ${currentRepo}`
      : "Available once the scope is clear"
  $("changeschip").hidden = !built
  if (becameBuilt) {
    motion.pop(button)
    motion.pop($("changeschip"))
  }
  if (built) renderRevisions()
  setChanges(false)
  setPreview(previewState())
  $("viewpreview").hidden = !current?.messages.length
  polish?.refresh()
}

// ---------- Pick & polish ----------
// Notes picked in the preview go to Copilot on the person's own seat (a real reply), then a sample edit runs on the
// branch like Build it does. If the turn stops, polish.js shows "Fix was interrupted" with Resume.
let polish = null
// Why a revision failed, in words (the container and Worker error codes).
const REVISE_ERRORS = {
  unreadable: "Copilot's revised screen couldn't be read, or it took too long.",
  "bad-brief": "The conversation was too long to send with the revision.",
  capped: "You've used your 20 Copilot asks this hour.",
  "signed-out": "Your Copilot sign-in has expired. Sign in again.",
  network: "The connection dropped before Copilot finished.",
  "not-built": "Build the prototype first, then fix notes.",
}
// Failures that would stop the revision too, so the fix stops at once and says why.
const FIX_STOPS = new Set([
  "signed-out",
  "session-ended",
  "capped",
  "no-copilot",
  "copilot-auth",
  "quota",
  "local-offline",
])
async function fixNotes(notes) {
  if (busy) throw new Error("busy")
  if (!agent() && !(await connect())) throw new Error("not-connected")
  setBusy(true)
  // A note fixed before and sent back with follow-ups asks for the follow-ups, not the first request again.
  const wanted = (n) => {
    const thread = n.thread ?? []
    const since = thread.slice(thread.findLastIndex((m) => m.who === "copilot") + 1)
    const more = since.filter((m) => m.who !== "copilot").map((m) => m.text)
    return more.length ? `${more.join(" ")} (follow-up to an earlier note: ${n.body})` : n.body
  }
  const list = notes
    .map((n, i) => `${i + 1}. ${wanted(n)} (${n.target}, ${n.route})`)
    .join("\n")
    .slice(0, 2000)
  const text = `Fix ${notes.length === 1 ? "this improvement note" : `these ${notes.length} improvement notes`} from Pick & polish:\n${list}`
  current.messages.push({ role: "user", text })
  $("thread").append(reveal(renderTurn({ role: "user", text })))
  const turn = el("div", { className: "turn" })
  const thinking = parts.thinking()
  turn.append(thinking)
  $("thread").append(turn)
  scrollDown()
  try {
    // Copilot's description of the change is a courtesy; the revision below is the fix. If only the description
    // fails, the fix still runs.
    try {
      const response = await post("api/message", {
        sessionId: current.id,
        message: `${text}\n\nReplica will now revise the prototype's screen (its preview, not repository files) for these notes. Say in a sentence or two what will change on the screen for each note.`,
        lenses: lensesNow(),
      })
      await stream(response, turn, thinking)
    } catch (error) {
      if (FIX_STOPS.has(error.message)) throw error
      await thinking.stop()
      turn.append(
        el("p", {
          className: "faint",
          textContent: "Copilot didn't describe the change this time. Revising the screen anyway.",
        }),
      )
    }
    const group = parts.group()
    turn.append(group)
    reveal(group)
    // Copilot revises the built screen for the notes, so the preview really changes.
    const fixSid = current.id
    const revised = isBuilt(current)
      ? post("api/screen", { sessionId: fixSid, change: list })
          .then(async (r) => {
            const j = await r.json().catch(() => ({}))
            return r.ok && j.screen
              ? { screen: j.screen, builtAt: j.builtAt, setup: j.setup }
              : { error: j.error ?? `http-${r.status}` }
          })
          .catch((error) => ({ error: error instanceof TypeError ? "network" : error.message }))
      : Promise.resolve({ error: "not-built" })
    const redesign = parts.tool({
      icon: "edit",
      title: "Revise the screen",
      detail: notes.length === 1 ? "1 note" : `${notes.length} notes`,
      running: true,
      body: el(
        "ol",
        { className: "tempty" },
        ...notes.map((n) => el("li", { textContent: `${n.body} (${n.target})` })),
      ),
    })
    group.append(redesign)
    reveal(redesign)
    scrollDown()
    const t0 = Date.now()
    const result = await revised
    if (current?.id !== fixSid) return
    if (result.screen) {
      current.screen = result.screen
      if (result.builtAt) current.builtAt = result.builtAt
      redesign.done(Date.now() - t0)
    } else {
      redesign.fail(
        `${REVISE_ERRORS[result.error] ?? REFUSALS[result.error]?.join(" ") ?? `Copilot couldn't revise the screen (${result.error}).`} The preview is unchanged; your notes are still open.`,
      )
      // The notes weren't fixed, so they stay open (Pick & polish offers Resume) rather than "Ready to review".
      throw Object.assign(new Error(result.error), { shown: true })
    }
    current.prReadyNow = false
    current.prMore = false
    markBuilt(current.id)
    setPreview(previewState(), { flash: true })
    refreshBuild()
    if (result.screen) {
      current.buildSetup = { receipt: result.setup }
      if (result.setup) {
        group.append(setupTool(result.setup))
        const line = appliedLine(result.setup)
        if (line) turn.append(line)
      }
      await runHooks("after-build", group, fixSid)
      if (current?.id !== fixSid) return
    }
    // After each build, offer to keep what was decided. One Copilot ask, only if the person chooses it.
    const sid = current.id,
      stitle = current.title
    const nudge = el(
      "div",
      { className: "memnudge" },
      el("span", {
        textContent: "Anything from this conversation worth remembering for next time?",
      }),
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Suggest memories",
        onclick: async () => {
          if (await suggestMemoriesFrom("session", sid, stitle)) {
            nudge.remove()
            setCanvas("memories")
          }
        },
      }),
      el("button", {
        type: "button",
        className: "link",
        textContent: "Not now",
        onclick: () => nudge.remove(),
      }),
    )
    turn.append(nudge)
    scrollDown()
  } catch (error) {
    await thinking.stop()
    if (!error.shown) turn.append(refusalTurn(error.message).firstChild)
    throw error
  } finally {
    setBusy(false)
    $("title").textContent = current.title || templateBy(current.template).name
    history.replaceState(null, "", `#/s/${current.id}`)
    routeMarks("prototypes")
    scrollDown()
  }
}
function showCanvasOnPhone() {
  if (!matchMedia("(max-width: 900px)").matches) return
  document.querySelector(".shell").classList.add("show-canvas")
  $("viewpreview").setAttribute("aria-pressed", "true")
}

// ---------- Customize ----------
let custom = null
async function customization() {
  if (!custom)
    custom = await fetch("api/customize")
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
  return custom
}
function setupDetail(on) {
  const n = (kind) => on.filter((i) => i.kind === kind).length
  return `${n("guardrail")} guardrails · ${n("skill")} skills · ${n("hook")} hooks`
}
function setupList(on) {
  return el(
    "div",
    { className: "mems" },
    ...on
      .filter((i) => i.kind !== "hook")
      .map((i) =>
        el(
          "div",
          { className: "mem" },
          el("div", {
            textContent: i.kind === "env" ? `${i.name}=${i.text}` : i.name,
          }),
          i.kind === "env" ? null : el("small", { textContent: i.text }),
        ),
      ),
  )
}
// Lenses: four ways Copilot reads a brief, each backed by a team file in Customize (product.md and so on).
const LENS_GUIDE = [
  {
    lens: "Product",
    icon: "person",
    asks: "Who is this for, what job are they doing, and how will we know it worked?",
    when: "Start here for any new idea.",
  },
  {
    lens: "Engineering",
    icon: "code",
    asks: "What data and permissions does it touch, what could break, how small can the change be?",
    when: "Add it when the plan touches data, roles or integrations.",
  },
  {
    lens: "Design",
    icon: "layout",
    asks: "Which Primer layout, which states (empty, error, long), is it accessible?",
    when: "Add it before Build it, so the first screen is right.",
  },
  {
    lens: "Content",
    icon: "note",
    asks: "Are the words plain, are buttons and errors clear, is the sample content real?",
    when: "Add it before sharing a prototype for feedback.",
  },
]
const LENS_INTRO_KEY = "replica-poc-lens-intro"
function openLensIntro() {
  try {
    localStorage.setItem(LENS_INTRO_KEY, "1")
  } catch {}
  $("lenses").open = false
  const back = document.activeElement
  const scrim = el("div", { className: "scrim" })
  const close = () => {
    scrim.remove()
    document.removeEventListener("keydown", onKey)
    back?.focus?.()
  }
  const onKey = (e) => {
    if (e.key === "Escape") close()
  }
  const chosen = new Set(lensesNow())
  const sheet = el(
    "div",
    {
      className: "sheet lenssheet",
      role: "dialog",
      ariaModal: "true",
      ariaLabelledBy: "lenstitle",
    },
    el("h2", {
      id: "lenstitle",
      textContent: "Lenses: how Copilot reads your brief",
    }),
    el("p", {
      className: "muted",
      textContent:
        "Tick the lenses you want. Copilot checks your brief against each lens file and asks about anything that's missing.",
    }),
    el(
      "ol",
      { className: "lensguide" },
      ...LENS_GUIDE.map((g) => {
        const box = el("input", {
          type: "checkbox",
          value: g.lens,
          checked: chosen.has(g.lens),
        })
        box.addEventListener("change", () => {
          const menu = document.querySelector(`#lenses input[value="${g.lens}"]`)
          menu.checked = box.checked
          updateLensLabel()
        })
        return el(
          "li",
          {},
          el(
            "label",
            { className: "lenshead" },
            box,
            el("b", { textContent: g.lens }),
            el("code", { textContent: `${g.lens.toLowerCase()}.md` }),
          ),
          el("p", { textContent: g.asks }),
          el("small", { className: "faint", textContent: g.when }),
        )
      }),
    ),
    el("p", {
      className: "lenstip",
      textContent: "Start with Product, then add the others as the prototype takes shape.",
    }),
    el(
      "div",
      { className: "actions" },
      el("a", {
        className: "btn small",
        href: "#/customize/lenses",
        textContent: "Edit lens files",
        onclick: close,
      }),
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Got it",
        onclick: close,
      }),
    ),
  )
  scrim.append(sheet)
  scrim.addEventListener("click", (e) => {
    if (e.target === scrim) close()
  })
  document.addEventListener("keydown", onKey)
  document.body.append(scrim)
  motion.enter(sheet, { from: 12 })
  sheet.querySelector("input")?.focus()
}
let lensFiles = null
async function renderLensFiles() {
  lensFiles =
    lensFiles ??
    (await fetch("api/lenses")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null))
  if (!lensFiles) {
    $("kintro").replaceChildren(
      el("p", {
        className: "kdesc",
        textContent: "Lens files couldn't be loaded. Try again in a moment.",
      }),
    )
    $("klist").replaceChildren()
    return
  }
  $("kintro").replaceChildren(
    el(
      "p",
      { className: "kdesc" },
      "What Copilot checks your brief for. It uses only the lenses ticked under the message box. ",
      el("button", {
        type: "button",
        className: "link",
        textContent: "How lenses work",
        onclick: openLensIntro,
      }),
    ),
  )
  $("klist").replaceChildren(
    ...LENS_GUIDE.map((g) => {
      const file = `${g.lens.toLowerCase()}.md`
      const area = el("textarea", {
        className: "lensfile",
        rows: 8,
        maxLength: 1500,
        value: lensFiles[g.lens] ?? "",
        spellcheck: true,
      })
      area.setAttribute("aria-label", file)
      const status = el("span", { className: "faint", role: "status" })
      const save = el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Save",
        onclick: async () => {
          save.disabled = true
          status.textContent = "Saving…"
          const r = await fetch("api/lenses", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ [g.lens]: area.value }),
          }).catch(() => null)
          save.disabled = false
          if (r?.ok) {
            lensFiles = await r.json()
            area.value = lensFiles[g.lens]
            status.textContent = `Saved. Used in the next brief with the ${g.lens} lens.`
          } else status.textContent = "That couldn't be saved. Keep it under 1,500 characters."
        },
      })
      return el(
        "li",
        { className: "kitem lensitem" },
        el(
          "div",
          { className: "kmain" },
          el(
            "div",
            { className: "kname" },
            el("code", { textContent: file }),
            el("span", { className: "faint", textContent: g.asks }),
          ),
          area,
          el("div", { className: "row" }, save, status),
        ),
      )
    }),
  )
}
const KIND_COPY = {
  lens: { tab: "Lenses", desc: "" },
  guardrail: {
    tab: "Guardrails",
    add: "Add a guardrail",
    desc: "Rules for every prototype, such as design-system and accessibility rules.",
    text: "The rule",
  },
  skill: {
    tab: "Skills",
    add: "Add a skill",
    desc: "Named instructions Copilot can use, such as /variations for two directions.",
    text: "What the skill does",
  },
  hook: {
    tab: "Hooks",
    add: "Add a hook",
    desc: "Steps for a set moment, such as a check after each build.",
    text: "What runs",
  },
  env: {
    tab: "Project defaults",
    add: "Add a default",
    desc: "Facts Copilot uses when it plans, builds a screen or drafts a spec: who it's for, the language and formats, and what sample data may contain. Don't put secrets here.",
    text: "Value",
  },
}
// Chips on a guardrail or skill: which requests it goes with, and (skills) how Copilot is told to use it.
// All four requests and "When it fits" are the defaults, and are what an item saved before the chips means.
const RULE_STAGES = [
  ["plan", "Plan"],
  ["build", "Build"],
  ["fix", "Fix"],
  ["chat", "Chat"],
]
const SKILL_USES = [
  ["fits", "When it fits", "Copilot uses it when asked for by name or when it plainly fits."],
  [
    "asked",
    "Only when asked",
    "Copilot sees it only when a message names it, such as /variations.",
  ],
  ["always", "Every time", "Copilot is told to use it on every request it goes with."],
]
const ruleStages = (item) => (item.stages?.length ? item.stages : RULE_STAGES.map(([id]) => id))
// "plan, build and fix": the requests an item goes with, for the hint under the form.
const stageWords = (stages) => {
  const words = RULE_STAGES.filter(([id]) => stages.includes(id)).map(([id]) =>
    id === "chat" ? "chat reply" : id,
  )
  return words.length > 1
    ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`
    : words[0]
}
// One row of chips. `multi` chips toggle on their own (at least one stays on); the others pick one.
function chipRow(label, options, picked, onPick, { multi = false } = {}) {
  return el(
    "div",
    { className: "chiprow", role: "group", ariaLabel: label },
    el("span", { className: "chiplabel", textContent: label }),
    ...options.map(([id, text, title]) => {
      const on = multi ? picked.includes(id) : picked === id
      const chip = el("button", { type: "button", className: "chip", textContent: text })
      if (title) chip.title = title
      chip.setAttribute("aria-pressed", String(on))
      chip.addEventListener("click", () => {
        if (!multi) return on || onPick(id)
        const next = on ? picked.filter((x) => x !== id) : [...picked, id]
        if (next.length) onPick(RULE_STAGES.map(([s]) => s).filter((s) => next.includes(s)))
      })
      motion.press(chip)
      return chip
    }),
  )
}
// The chips for one item: "Use during" for guardrails and skills, "Copilot uses it" for skills.
function ruleChips(item, change) {
  return [
    chipRow("Use during", RULE_STAGES, ruleStages(item), (stages) => change({ stages }), {
      multi: true,
    }),
    ...(item.kind === "skill"
      ? [chipRow("Copilot uses it", SKILL_USES, item.use ?? "fits", (use) => change({ use }))]
      : []),
  ]
}
// What the Add form will save: reset whenever the tab changes or an item is added.
let newRule = {}
function renderNewRuleChips() {
  const chips = customKind === "guardrail" || customKind === "skill"
  $("kchips").hidden = !chips
  if (!chips) return
  $("kchips").replaceChildren(
    ...ruleChips({ kind: customKind, ...newRule }, (change) => {
      newRule = { ...newRule, ...change }
      renderNewRuleChips()
    }),
  )
  $("khint").textContent =
    newRule.use === "asked"
      ? `Applies to the next ${stageWords(ruleStages(newRule))} that names it.`
      : `Applies to the next ${stageWords(ruleStages(newRule))}.`
}
// Ready-made project defaults: what each one changes in a prototype, so the value of a setting is visible up front.
const DEFAULT_PRESETS = [
  {
    name: "LOCALE",
    value: "en-GB",
    affects: "Dates, currency, number formats and spelling in the screen and sample data.",
  },
  {
    name: "AUDIENCE",
    value: "Internal staff at the company",
    affects: "Who the screen is written for: wording, level of detail and which actions are shown.",
  },
  {
    name: "SAMPLE_DATA",
    value: "Fictional people and companies only",
    affects: "What names, companies and figures Copilot may put in the prototype.",
  },
  {
    name: "DESIGN_SYSTEM",
    value: "primer-react@37",
    affects: "Which components and patterns Copilot builds the screen with.",
  },
  {
    name: "PRODUCT_NAME",
    value: "Acme Deals",
    affects: "The product name in headers, empty states and copy.",
  },
  {
    name: "TONE",
    value: "Plain and direct, no exclamation marks",
    affects: "How labels, messages and the spec are worded.",
  },
]
const presetFor = (name) => DEFAULT_PRESETS.find((p) => p.name === name)
const KIND_NOTE = {
  guardrail:
    "Sent to Copilot with every plan, build, fix and chat reply. Copilot is asked to follow them, but nothing enforces them, so check the result.",
  skill:
    "Sent with every plan, build, fix and chat reply. Type its name in a message to ask for it. Copilot reads a skill as text and can't run anything.",
  hook: "The accessibility check runs axe on the preview. Copilot reviews the screen against any other step, which uses one ask. A step that can't run says so.",
}
let customKind = "guardrail"
async function renderCustom(enter = false) {
  const items = await customization()
  $("ktabs").replaceChildren(
    ...Object.entries(KIND_COPY).map(([kind, copy]) =>
      el(
        "button",
        {
          type: "button",
          role: "tab",
          className: "ktab",
          onclick: () => {
            customKind = kind
            renderCustom(true)
          },
        },
        copy.tab,
        el("span", {
          className: "n",
          textContent: String(kind === "lens" ? 4 : items.filter((i) => i.kind === kind).length),
        }),
      ),
    ),
  )
  $("ktabs")
    .querySelectorAll(".ktab")
    .forEach((tab, i) =>
      tab.setAttribute("aria-selected", String(Object.keys(KIND_COPY)[i] === customKind)),
    )
  $("kadd").hidden = customKind === "lens"
  if (customKind === "lens") {
    await renderLensFiles()
    if (enter) motion.enter($("klist"), { from: 6 })
    return
  }
  const copy = KIND_COPY[customKind]
  const list = items.filter((i) => i.kind === customKind)
  $("kintro").replaceChildren(
    el("p", { className: "kdesc", textContent: copy.desc }),
    ...(KIND_NOTE[customKind]
      ? [
          el(
            "p",
            { className: "knote" },
            svgUse("#i-info"),
            el("span", { textContent: KIND_NOTE[customKind] }),
          ),
        ]
      : []),
  )
  $("klist").replaceChildren(
    ...list.map((item) => {
      const toggle = el("button", {
        type: "button",
        className: "switch",
        role: "switch",
        ariaLabel: `${item.name} on`,
      })
      toggle.setAttribute("aria-checked", String(item.on))
      toggle.setAttribute("aria-label", `Use ${item.name}`)
      toggle.addEventListener("click", () =>
        saveCustom(items.map((i) => (i.id === item.id ? { ...i, on: !i.on } : i))),
      )
      const remove = el("button", {
        type: "button",
        className: "link",
        textContent: "Remove",
        onclick: () => saveCustom(items.filter((i) => i.id !== item.id)),
      })
      const name =
        item.kind === "skill" || item.kind === "env"
          ? el("code", { textContent: item.name })
          : el("span", { textContent: item.name })
      return el(
        "li",
        { className: `kitem${item.on ? "" : " off"}` },
        toggle,
        el(
          "div",
          { className: "kmain" },
          el(
            "div",
            { className: "kname" },
            name,
            item.when
              ? el("span", {
                  className: "kwhen",
                  textContent: {
                    "before-brief": "Before the brief",
                    "after-build": "After a build",
                    "before-pr": "Before a PR",
                  }[item.when],
                })
              : null,
          ),
          el("div", { className: "ktext", textContent: item.text }),
          ...(item.kind === "guardrail" || item.kind === "skill"
            ? [
                el(
                  "div",
                  { className: "kchips" },
                  ...ruleChips(item, (change) =>
                    saveCustom(items.map((i) => (i.id === item.id ? { ...i, ...change } : i))),
                  ),
                ),
              ]
            : []),
          item.kind === "env"
            ? el("div", {
                className: "kaffects",
                textContent:
                  presetFor(item.name)?.affects ??
                  "Used when Copilot plans, builds the screen and drafts a spec.",
              })
            : null,
        ),
        remove,
      )
    }),
  )
  $("kaddtitle").textContent = copy.add
  $("ktextlabel").textContent = copy.text
  $("kwhenlabel").hidden = customKind !== "hook"
  $("kname").placeholder = {
    guardrail: "Use our spacing scale",
    skill: "/empty-states",
    hook: "Lint the copy",
    env: "PRODUCT_NAME",
  }[customKind]
  $("khint").textContent =
    customKind === "env"
      ? "Applies to the next plan, build and spec. Names like API_KEY or TOKEN are refused."
      : customKind === "hook"
        ? "Applies the next time that moment comes."
        : "Applies to the next plan, build, fix and chat reply."
  if (!$("kchips").dataset.kind || $("kchips").dataset.kind !== customKind) newRule = {}
  $("kchips").dataset.kind = customKind
  renderNewRuleChips()
  // Suggested defaults the project doesn't have yet: one click fills the form.
  $("kadd").querySelector(".kpresets")?.remove()
  if (customKind === "env") {
    const missing = DEFAULT_PRESETS.filter((p) => !list.some((i) => i.name === p.name))
    if (missing.length)
      $("kaddtitle").after(
        el(
          "div",
          { className: "kpresets" },
          el("p", {
            className: "faint",
            textContent: "Start from a common default:",
          }),
          el(
            "div",
            { className: "kpresetrow" },
            ...missing.map((p) =>
              el("button", {
                type: "button",
                className: "btn small",
                title: p.affects,
                textContent: p.name
                  .replace(/_/g, " ")
                  .toLowerCase()
                  .replace(/^./, (c) => c.toUpperCase()),
                onclick: () => {
                  $("kname").value = p.name
                  $("ktext").value = p.value
                  $("ktext").focus()
                  $("ktext").select()
                },
              }),
            ),
          ),
        ),
      )
  }
  if (enter) motion.enter($("klist"), { from: 6 })
}
async function saveCustom(items) {
  const response = await fetch("api/customize", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(items),
  }).catch(() => null)
  if (!response?.ok) {
    $("kerr").textContent = !response
      ? "That couldn't be saved: the connection dropped. Try again."
      : customKind === "env"
        ? "Use a new UPPER_CASE name that isn't for a secret, such as a key or token."
        : "That couldn't be saved. Use a name that isn't already in the list."
    $("kerr").hidden = false
    return false
  }
  $("kerr").hidden = true
  custom = await response.json()
  renderCustom()
  return true
}
async function addCustom(event) {
  event.preventDefault()
  const name = $("kname").value.trim()
  const text = $("ktext").value.trim()
  if (!name || !text) return
  const item = {
    id: `u-${crypto.randomUUID().slice(0, 8)}`,
    kind: customKind,
    name: customKind === "env" ? name.toUpperCase() : name,
    text,
    on: true,
  }
  if (customKind === "hook") item.when = $("kwhen").value
  if (customKind === "guardrail" || customKind === "skill") Object.assign(item, newRule)
  if (await saveCustom([...(await customization()), item])) {
    $("kname").value = ""
    $("ktext").value = ""
    newRule = {}
    renderNewRuleChips()
  }
}

// Create PR: only on an explicit click, through the Replica GitHub App, on a repository you can push to.
const PR_ERRORS = {
  "not-enabled": "Create PR isn't switched on here yet.",
  "not-ready":
    "Choose Ready for PR first. Copilot opens a pull request only for a build you've said is ready.",
  "no-repo": () =>
    currentRepo === DEMO_REPO
      ? `${currentRepo} is the built-in example. Choose one of your repositories at the top left, then try again.`
      : `Couldn't find ${currentRepo}. Choose one of your repositories at the top left.`,
  "no-push": () =>
    `You don't have write access to ${currentRepo}, so Copilot can't open a pull request there for you.`,
  "not-built": "Build it first, then open a pull request.",
  "bad-origin": "Reload the page and try again.",
}
async function createPr() {
  if (current?.pr) {
    window.open(current.pr.url, "_blank", "noopener")
    return
  }
  if (busy) return
  // The checks take a while. The pull request is for what was on screen when the person chose Create PR.
  const target = current
  const repo = currentRepo
  setBusy(true)
  const label = $("buildlabel"),
    was = label.textContent
  label.textContent = "Opening…"
  try {
    const checks = parts.group()
    const holder = el("div", { className: "turn" }, checks)
    $("thread").append(holder)
    await runHooks("before-pr", checks, target.id)
    if (current !== target || currentRepo !== repo) return
    if (!checks.childElementCount) holder.remove()
    const r = await fetch("api/create-pr", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: target.id, repo }),
    })
    const body = await r.json().catch(() => ({}))
    const turn = el("div", { className: "turn" })
    if (r.ok) {
      target.pr = { repo: body.repo, url: body.url, number: body.number }
      turn.append(
        el(
          "p",
          {},
          `${body.reused ? "Pull request" : "Opened pull request"} `,
          el("a", {
            href: body.url,
            target: "_blank",
            rel: "noopener",
            textContent: `#${body.number} in ${body.repo}`,
          }),
          ". Review and merge it on GitHub.",
        ),
      )
    } else if (body.error === "not-installed") {
      turn.append(
        el(
          "p",
          {},
          `The Replica app isn't installed on ${repo} yet. `,
          el("a", {
            href: body.install,
            target: "_blank",
            rel: "noopener",
            textContent: "Install it on this repository",
          }),
          ", then click Create PR again.",
        ),
      )
    } else {
      const m = PR_ERRORS[body.error]
      turn.append(
        el("p", {
          textContent:
            (typeof m === "function" ? m() : m) ||
            "GitHub didn't open the pull request. Try again in a moment.",
        }),
      )
    }
    if (current === target) $("thread").append(reveal(turn))
  } finally {
    label.textContent = was
    setBusy(false)
    refreshBuild()
  }
}

async function build(options) {
  // The Build button builds first, then opens a PR. Typing "build it" again on a built prototype rebuilds the screen.
  if (isBuilt(current) && options?.again !== true) return createPr()
  if (!current?.messages.length || busy) return
  setBusy(true)
  $("build").disabled = true
  const files = sampleFiles()
  const branch = `copilot/${current.id.slice(0, 8)}`
  const local = agent() === "local"
  const steps = [
    ...(local
      ? [
          {
            icon: "tool",
            title: "Send to your computer",
            detail: "replica-local",
            ms: 900,
            body: el("p", {
              className: "tempty",
              textContent:
                "The replica-local connector passes the brief and plan to Copilot on your computer, and sends the screen back here.",
            }),
          },
        ]
      : []),
    {
      icon: "branch",
      title: "Create branch",
      detail: `sample · ${branch}`,
      ms: 640,
    },
    ...files.map((file) => ({
      icon: "edit",
      title: "Edit file",
      detail: `sample · ${file.path}`,
      ms: 900 + file.text.length,
      body: el("pre", { className: "tcode", textContent: file.text }),
    })),
    {
      icon: "run",
      title: "Run tests",
      detail: "sample · npm test",
      ms: 2300,
      body: el("pre", {
        className: "tcode",
        textContent: "Test Files  4 passed (4)\n     Tests  23 passed (23)",
      }),
    },
  ]
  // Copilot designs the first screen (app, navigation, table of domain data) while the build runs.
  const buildSid = current.id
  const screenRequest = post("api/screen", { sessionId: current.id })
    .then((r) => r.json())
    .then((j) => {
      if (j.builtAt && current?.id === buildSid) {
        current.builtAt = j.builtAt
        current.buildSetup = { receipt: j.setup }
      }
      return j.screen ?? null
    })
    .catch(() => null)
  const turn = el("div", { className: "turn" })
  const group = parts.group()
  turn.append(group)
  $("thread").append(reveal(turn))
  const design = parts.tool({
    icon: "edit",
    title: "Design the first screen",
    detail: "Primer layout",
    running: true,
  })
  group.append(design)
  reveal(design)
  const started = Date.now()
  current.screen = await screenRequest
  if (current.screen) design.done(Date.now() - started)
  else design.fail("Copilot couldn't design the screen, so the preview uses a starter layout.")
  const receipt = current.screen && current.id === buildSid ? current.buildSetup?.receipt : null
  if (receipt) group.append(setupTool(receipt))
  for (const step of steps) {
    const row = parts.tool({ ...step, running: true })
    group.append(row)
    reveal(row)
    scrollDown()
    await new Promise((r) => setTimeout(r, Math.min(1400, step.ms)))
    row.done(step.ms)
  }
  current.prReadyNow = false
  current.prMore = false
  markBuilt(current.id)
  showCanvasOnPhone()
  setPreview(previewState(), { flash: true })
  if (current.screen) await runHooks("after-build", group, buildSid)
  if (current?.id !== buildSid) return setBusy(false)
  const text =
    (local ? "Built on your computer. " : "Built in the cloud. ") +
    "Your prototype is in the preview, filled with sample data. The steps marked sample and the diff in **Changes** show what a code build would look like; no code was written. **Create PR** adds the brief, plan and screen to your repository."
  const body = el("div", { className: "body" })
  turn.append(body)
  await typeInto(body, text)
  const line = appliedLine(receipt)
  if (line) turn.append(line)
  current.messages.push({
    role: "copilot",
    text,
    steps: steps.map(({ body: _b, ...rest }) => rest),
  })
  setBusy(false)
  refreshBuild()
  renderNotes()
  scrollDown()
}

function autosize() {
  const box = $("msg")
  box.style.height = "auto"
  box.style.height = `${Math.min(box.scrollHeight, 200)}px`
}

// ---------- agent connection: cloud (streamlined) or local (Copilot app) ----------
const AGENT_KEY = "replica-poc-agent"
function agent() {
  try {
    return localStorage.getItem(AGENT_KEY)
  } catch {
    return null
  }
}
function setAgent(value) {
  try {
    value ? localStorage.setItem(AGENT_KEY, value) : localStorage.removeItem(AGENT_KEY)
  } catch {}
  // The server keeps the same choice, so agents using MCP get the same Copilot agent.
  if (value)
    fetch("api/agent-mode", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: value }),
    }).catch(() => {})
  const label = { cloud: "Cloud agent", local: "Local agent" }[value]
  $("agentchip").hidden = !value
  $("agentchiplabel").textContent = label ?? ""
  $("agentnote").textContent = value
    ? `Copilot · ${label}`
    : "You'll pick where Copilot works when you start"
  renderAgentSettings()
  renderNotes()
}
const AGENTS = {
  cloud: {
    name: "Cloud agent",
    icon: "#i-cloud",
    tag: "Recommended",
    lede: "Copilot runs in a private cloud container, signed in as you.",
    points: ["Nothing to install.", "Uses your own Copilot seat."],
  },
  local: {
    name: "Local agent",
    icon: "#i-computer",
    lede: "Copilot runs on your computer, signed in as you, through the replica-local connector.",
    points: [
      "Needs Node 24 and a Copilot sign-in on your computer.",
      "Works while the connector is running. It never switches to the cloud for you.",
    ],
  },
}
function agentCard(kind, onPick) {
  const a = AGENTS[kind]
  const card = el(
    "button",
    {
      type: "button",
      className: "agent",
      role: "radio",
      onclick: () => onPick(kind),
    },
    el(
      "h3",
      {},
      el("span", { className: "ico" }, svgUse(a.icon)),
      a.name,
      a.tag ? el("span", { className: "tag", textContent: a.tag }) : null,
    ),
    el("p", { textContent: a.lede }),
    el("ul", {}, ...a.points.map((t) => el("li", { textContent: t }))),
  )
  card.setAttribute("aria-checked", String(agent() === kind))
  return card
}
function svgUse(href) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("class", "ic")
  svg.setAttribute("aria-hidden", "true")
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use")
  use.setAttribute("href", href)
  svg.append(use)
  return svg
}
function command(text) {
  const copy = el("button", {
    type: "button",
    className: "link",
    textContent: "Copy",
  })
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text)
      copy.textContent = "Copied"
    } catch {
      copy.textContent = "Select and copy"
    }
  })
  return el("div", { className: "cmd" }, el("code", { textContent: text }), copy)
}
// Connect is a short walkthrough: 1 choose, 2 set up, 3 ready. Cloud runs real checks; if the person has no
// Copilot yet, it says so and links to Copilot Free, then lets them check again. Local lists the one-time installs,
// each with a download link, and never blocks on them.
const LINKS = {
  getCopilot: "https://github.com/features/copilot/plans",
  copilotSettings: "https://github.com/settings/copilot",
  cli: "https://github.com/github/copilot-cli",
}
const ext = (href, text) =>
  el("a", {
    href,
    target: "_blank",
    rel: "noopener noreferrer",
    textContent: `${text} ↗`,
  })
async function runCloudChecks(into) {
  const me = window.__me
  const group = parts.group()
  into.replaceChildren(group)
  const row = (step) => {
    const r = parts.tool({ ...step, running: true })
    group.append(r)
    motion.enter(r, { from: 4 })
    return r
  }
  const signed = row({
    icon: "check",
    title: `Signed in as @${me.login}`,
    detail: "your GitHub sign-in",
  })
  await new Promise((r) => setTimeout(r, 250))
  signed.done(250)
  const started = performance.now()
  const seat = row({
    icon: "check",
    title: "Check Copilot",
    detail: "your Copilot plan and organization policy",
  })
  const result = await fetch("api/copilot-check")
    .then((r) =>
      r.ok
        ? r.json()
        : {
            ok: false,
            reason: r.status === 401 ? "signed-out" : "unavailable",
          },
    )
    .catch(() => ({ ok: false, reason: "unavailable" }))
  if (!result.ok) {
    seat.fail(result.reason === "no-copilot" ? "No Copilot yet" : "Couldn't check")
    return result
  }
  seat.done(Math.round(performance.now() - started))
  const repo = row({
    icon: "branch",
    title: "Choose repository",
    detail: currentRepo,
  })
  await new Promise((r) => setTimeout(r, 300))
  repo.done(300)
  return result
}
function noCopilotHelp(reason, onRetry) {
  const box = el("div", { className: "helpbox", role: "alert" })
  if (reason === "no-copilot")
    box.append(
      el("strong", {
        textContent: `@${window.__me.login} doesn't have Copilot yet`,
      }),
      el("p", {
        textContent:
          "Copilot Free costs nothing. Turn it on in GitHub, then check again. If your company provides Copilot, ask an admin for a seat.",
      }),
      el(
        "div",
        { className: "row" },
        ext(LINKS.getCopilot, "Get Copilot Free"),
        ext(LINKS.copilotSettings, "Open your Copilot settings"),
        el("button", {
          type: "button",
          className: "btn small",
          textContent: "Check again",
          onclick: onRetry,
        }),
      ),
    )
  else
    box.append(
      el("strong", {
        textContent: reason === "signed-out" ? "Your sign-in has expired" : "Copilot didn't answer",
      }),
      el("p", {
        textContent:
          reason === "signed-out"
            ? "Sign in with GitHub again, then reconnect."
            : "It can take a few seconds to start the first time. Try again.",
      }),
      el(
        "div",
        { className: "row" },
        el("button", {
          type: "button",
          className: "btn small",
          textContent: "Try again",
          onclick: onRetry,
        }),
      ),
    )
  return box
}
function localSteps(into, onDone) {
  const done = el("button", {
    type: "button",
    className: "btn small primary",
    textContent: "Use the local agent",
    onclick: onDone,
  })
  into.replaceChildren(
    el(
      "ol",
      { className: "steplist" },
      el(
        "li",
        {},
        el(
          "div",
          {},
          el("h4", { textContent: "Get the connector" }),
          el("p", { textContent: "You need Node 24. Run these in a terminal." }),
          command("git clone https://github.com/NETWORK101/replica"),
          el("div", { style: "height:8px" }),
          command("npm install --prefix replica/copilot-poc/container"),
        ),
      ),
      el(
        "li",
        {},
        el(
          "div",
          {},
          el("h4", { textContent: "Sign in to Copilot" }),
          el("p", {}, "Install the ", ext(LINKS.cli, "Copilot CLI"), ", run it once and sign in."),
          command("copilot"),
        ),
      ),
      el(
        "li",
        {},
        el(
          "div",
          {},
          el("h4", { textContent: "Start the connector" }),
          el("p", {
            textContent:
              "Create a connector token in Settings → Copilot connection. The command to start the connector is there too.",
          }),
        ),
      ),
    ),
    el("div", { className: "actions" }, done),
  )
  done.focus()
}
function connect(startKind = null) {
  return new Promise((resolve) => {
    const scrim = $("connect"),
      body = $("connectbody"),
      actions = $("connectactions")
    const finish = (ok) => {
      scrim.hidden = true
      document.removeEventListener("keydown", onKey)
      resolve(ok)
    }
    const onKey = (e) => {
      if (e.key === "Escape") finish(false)
    }
    const stepTo = (n) =>
      $("connectstepper")
        .querySelectorAll("li")
        .forEach((li, i) => {
          li.classList.toggle("done", i < n)
          if (i === n) li.setAttribute("aria-current", "step")
          else li.removeAttribute("aria-current")
        })
    const notNow = el("button", {
      type: "button",
      className: "btn small",
      textContent: "Not now",
      onclick: () => finish(false),
    })
    const choose = () => {
      stepTo(0)
      $("connecttitle").textContent = "How should Copilot build your prototypes?"
      $("connectlede").textContent =
        "You can switch later in Settings. Your conversations stay here either way."
      body.replaceChildren(
        el("div", { className: "agents" }, agentCard("cloud", setUp), agentCard("local", setUp)),
        el(
          "p",
          { className: "getcopilot" },
          "Don't have Copilot yet? ",
          ext(LINKS.getCopilot, "Get Copilot Free"),
        ),
      )
      actions.replaceChildren(notNow)
      body.querySelector(".agent").focus()
    }
    const back = el("button", {
      type: "button",
      className: "btn small",
      textContent: "Back",
      onclick: () => choose(),
    })
    async function setUp(kind) {
      stepTo(1)
      $("connecttitle").textContent =
        kind === "cloud" ? "Setting up the cloud agent" : "Set up the local agent"
      $("connectlede").textContent =
        kind === "cloud"
          ? "Replica is checking your sign-in, Copilot seat and repository."
          : "Three steps on your computer."
      const steps = el("div")
      body.replaceChildren(steps)
      actions.replaceChildren(back, notNow)
      if (kind === "local") {
        localSteps(steps, () => ready("local"))
        return
      }
      const result = await runCloudChecks(steps)
      if (result.ok) {
        ready("cloud")
        return
      }
      steps.append(noCopilotHelp(result.reason, () => setUp("cloud")))
    }
    function ready(kind) {
      setAgent(kind)
      stepTo(2)
      $("connecttitle").textContent = kind === "cloud" ? "You're connected" : "Local agent selected"
      $("connectlede").textContent =
        kind === "cloud"
          ? "Copilot builds in the cloud and shows the preview here."
          : "Copilot answers once replica-local is running. Settings shows when it's connected."
      const go = el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Start prototyping",
        onclick: () => finish(true),
      })
      // The local agent isn't connected until replica-local runs, so only the cloud agent gets the green line.
      body.replaceChildren(
        ...(kind === "cloud"
          ? [
              el(
                "div",
                { className: "readyline" },
                el("span", { className: "dotok" }),
                el("strong", { textContent: `Connected · ${AGENTS.cloud.name}` }),
              ),
            ]
          : []),
      )
      actions.replaceChildren(go)
      if (body.firstChild) motion.pop?.(body.firstChild)
      go.focus()
    }
    scrim.hidden = false
    document.addEventListener("keydown", onKey)
    motion.enter(scrim.querySelector(".sheet"), { from: 12 })
    if (startKind) setUp(startKind)
    else choose()
  })
}
function renderAgentSettings() {
  const now = agent()
  $("agentstatus").replaceChildren(
    now
      ? el(
          "div",
          { className: "status" },
          el("span", { className: "dotok" }),
          el("span", { textContent: `Connected · ${AGENTS[now].name}` }),
          el("span", { className: "grow" }),
          el("button", {
            type: "button",
            className: "link",
            textContent: "Disconnect",
            onclick: () => setAgent(null),
          }),
        )
      : el(
          "div",
          { className: "status" },
          el("span", {
            textContent:
              "Not connected. Pick an agent below, or Replica asks when you create a prototype.",
          }),
          el("span", { className: "grow" }),
          el("button", {
            type: "button",
            className: "btn small primary",
            textContent: "Connect Copilot",
            onclick: () => connect().then(() => renderAgentSettings()),
          }),
        ),
  )
  const pick = (kind) => connect(kind).then(() => renderAgentSettings())
  $("agentcards").replaceChildren(agentCard("cloud", pick), agentCard("local", pick))
  renderLocalSetup()
}
// The Local agent: live connector status and the three setup steps.
async function renderLocalSetup() {
  const box = $("localsetup")
  if (!box) return
  box.hidden = agent() !== "local"
  if (box.hidden) return
  const r = await fetch("api/local-status").catch(() => null)
  const st = r?.ok ? await r.json() : null
  const code = (t) => el("pre", { className: "tcode", textContent: t })
  const tokOut = el("input", {
    className: "mono",
    readOnly: true,
    hidden: true,
    "aria-label": "Your connector token",
  })
  const tokBtn = el("button", {
    type: "button",
    className: "btn small",
    textContent: "Create connector token",
    onclick: async () => {
      const r = await fetch("api/agent-tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "replica-local", purpose: "local" }),
      }).catch(() => null)
      const body = r ? await r.json().catch(() => ({})) : {}
      if (!r?.ok) {
        tokBtn.textContent =
          body.error === "too-many"
            ? "You have five tokens: revoke one"
            : "Couldn't create it, try again"
        return
      }
      tokOut.value = body.token
      tokOut.hidden = false
      tokOut.select()
      tokBtn.textContent = "Copy"
      tokBtn.onclick = () => copyText(tokOut.value, tokBtn)
    },
  })
  box.replaceChildren(
    el("h3", { textContent: "Local agent connector" }),
    el(
      "div",
      { className: "status" },
      el("span", { className: st?.online ? "dotok" : "dotoff" }),
      el("span", {
        textContent: st?.online
          ? `Connected · replica-local (token "${st.via}")`
          : "Not running. Copilot can't answer until you start it.",
      }),
      el("span", { className: "grow" }),
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Check again",
        onclick: renderLocalSetup,
      }),
    ),
    el(
      "ol",
      { className: "localsteps" },
      el(
        "li",
        {},
        "Create a connector token and put it in your shell. A new token replaces the old one.",
        el("div", { className: "localtok" }, tokBtn, tokOut),
        code("export REPLICA_TOKEN=<your connector token>"),
      ),
      el(
        "li",
        {},
        "Make sure Copilot is signed in on this computer (run ",
        el("code", { textContent: "copilot" }),
        " once), and install the runtime from the copilot-poc folder:",
        code("npm install --prefix container"),
      ),
      el(
        "li",
        {},
        "Start the connector and leave it running:",
        code("node connector/replica-local.mjs"),
      ),
    ),
    el("p", {
      className: "muted small",
      textContent:
        "The connector only sends requests out to Replica and runs only Replica's Copilot steps. Stop it with Ctrl+C.",
    }),
  )
}

// ---------- feedback ----------
function wireFeedback() {
  const scrim = $("feedback"),
    form = $("feedbackform"),
    status = $("fbstatus"),
    send = $("fbsend")
  let back = null
  const close = () => {
    scrim.hidden = true
    document.removeEventListener("keydown", onKey)
    back?.focus?.()
  }
  const onKey = (e) => {
    if (e.key === "Escape") close()
  }
  $("feedbackbtn").addEventListener("click", () => {
    back = document.activeElement
    form.reset()
    status.textContent = ""
    send.disabled = false
    send.textContent = "Send feedback"
    scrim.hidden = false
    document.addEventListener("keydown", onKey)
    motion.enter(form, { from: 12 })
    $("fbtext").focus()
  })
  $("fbcancel").addEventListener("click", close)
  scrim.addEventListener("click", (e) => {
    if (e.target === scrim) close()
  })
  form.addEventListener("submit", async (e) => {
    e.preventDefault()
    const text = $("fbtext").value.trim()
    if (!text) {
      status.textContent = "Write a sentence or two first."
      $("fbtext").focus()
      return
    }
    send.disabled = true
    send.textContent = "Sending…"
    const body = {
      kind: form.elements.kind.value,
      text,
      page: $("fbpage").checked ? location.hash.split("?")[0].slice(0, 80) : null,
    }
    const code = await fetch("api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
      .then((r) => r.status)
      .catch(() => 0)
    if (code !== 200) {
      status.textContent =
        code === 429
          ? "You've sent several notes this hour. Thank you! Please try again later."
          : "That didn't send. Check your connection and try again."
      send.disabled = false
      send.textContent = "Send feedback"
      return
    }
    status.textContent = "Thanks. We've got your feedback."
    send.textContent = "Sent"
    setTimeout(close, 1200)
  })
}

// ---------- notifications ----------
// ---------- Notifications: an inbox grouped by project; read, archive, forward ----------
let noteBox = "inbox",
  noteProject = "all",
  noteData = null,
  noteAsk = null, // { id, panel }: the row Copilot is being asked about
  noteTidy = null // Copilot's tidy plan while it is on screen
const NOTE_ICON = {
  build: "#i-build",
  pr: "#i-pr",
  prd: "#i-file",
  agent: "#i-message",
  forward: "#i-share",
}
async function loadNotes() {
  const r = await fetch("api/notes").catch(() => null)
  noteData = r?.ok ? await r.json() : null
  const link = $("notelink")
  link.querySelector(".badge")?.remove()
  if (noteData?.unread)
    link.append(
      el("span", {
        className: "badge",
        textContent: String(noteData.unread),
        title: `${noteData.unread} unread`,
      }),
    )
  return noteData
}
async function noteUpdate(ids, change) {
  const r = await fetch("api/notes/update", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids, ...change }),
  }).catch(() => null)
  if (r?.ok) {
    noteData = await r.json()
    drawNotes()
    await loadNotes()
  }
}
async function renderNotes() {
  if (!location.hash.startsWith("#/notifications")) return loadNotes()
  $("notes").replaceChildren(el("li", { className: "muted", textContent: "Loading…" }))
  await loadNotes()
  drawNotes()
}
function drawNotes() {
  if (!noteData) {
    $("notes").replaceChildren(
      el("li", {
        className: "muted",
        textContent: "Couldn't load notifications.",
      }),
    )
    return
  }
  document
    .querySelectorAll("#notetabs [data-box]")
    .forEach((b) => b.setAttribute("aria-selected", String(b.dataset.box === noteBox)))
  const inBox = noteData.notes.filter((n) => (noteBox === "archived" ? n.archived : !n.archived))
  const shown =
    noteProject === "all"
      ? inBox
      : noteProject === "none"
        ? inBox.filter((n) => !n.project)
        : inBox.filter((n) => n.project?.id === noteProject)
  // Projects are a dropdown in the bar, so the list keeps the same width as every other page.
  const opt = (id, title, count, unread) =>
    el("option", {
      value: id,
      selected: noteProject === id,
      textContent: `${title} · ${unread ? `${unread} unread` : count}`,
    })
  const unreadAll = noteData.notes.filter((n) => !n.archived && !n.read).length
  const loose = noteData.notes.filter((n) => !n.archived && !n.project)
  const select = $("noteproject")
  select.replaceChildren(
    opt("all", "All projects", noteData.notes.filter((n) => !n.archived).length, unreadAll),
    ...noteData.projects.map((p) =>
      opt(p.id, (p.title || "Untitled").slice(0, 60), p.count, p.unread),
    ),
    ...(loose.length
      ? [opt("none", "From your team", loose.length, loose.filter((n) => !n.read).length)]
      : []),
  )
  select.onchange = () => {
    noteProject = select.value
    drawNotes()
  }
  $("notecount").textContent =
    `${shown.length} ${noteBox === "archived" ? "archived" : "notification"}${shown.length === 1 ? "" : "s"}`
  // The Copilot panel belongs to a row in the inbox; it closes when that row leaves the list.
  if (noteAsk && !(noteBox === "inbox" && shown.some((n) => n.id === noteAsk.id))) noteAsk = null
  $("notestidy").hidden = noteBox === "archived" || !shown.length
  $("notestidy").setAttribute("aria-expanded", String(Boolean(noteTidy)))
  $("notetidy").hidden = noteBox === "archived" || !noteTidy
  if (noteTidy) drawTidy()
  $("notesread").hidden = noteBox === "archived" || !shown.some((n) => !n.read)
  $("notesarchive").hidden = noteBox === "archived" || !shown.some((n) => n.read)
  const when = (t) =>
    new Date(t).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    })
  $("notes").replaceChildren(
    ...(shown.length
      ? shown.map((n) => {
          const external = /^https?:/.test(n.href ?? "")
          const body = el(
            "a",
            {
              className: "notebody",
              href: n.href || "#/notifications",
              ...(external ? { target: "_blank", rel: "noopener" } : {}),
              onclick: () => {
                if (!n.read) noteUpdate([n.id], { read: true })
              },
            },
            el("strong", { textContent: n.title }),
            el("small", { textContent: n.text }),
            el(
              "span",
              { className: "notemeta" },
              n.project
                ? el("span", {
                    className: "chip",
                    textContent: n.project.title || "Untitled",
                  })
                : null,
              el("span", { className: "faint", textContent: when(n.at) }),
            ),
          )
          const act = (label, fn, cls = "") =>
            el("button", {
              type: "button",
              className: `btn small ${cls}`,
              textContent: label,
              onclick: fn,
            })
          const asking = noteAsk?.id === n.id
          const askBtn =
            noteBox === "archived"
              ? null
              : el(
                  "button",
                  {
                    type: "button",
                    className: "btn small askbtn",
                    "aria-expanded": String(asking),
                    "aria-controls": `ask-${n.id}`,
                    onclick: () => toggleAsk(n),
                  },
                  svgUse("#i-sparkle"),
                  "Ask Copilot",
                )
          if (askBtn) motion.press(askBtn)
          return el(
            "li",
            { className: `note${n.read ? "" : " unread"}${asking ? " asking" : ""}` },
            el("span", { className: "notedot", "aria-hidden": "true" }),
            svgUse(NOTE_ICON[n.kind] ?? "#i-message"),
            body,
            el(
              "div",
              { className: "noteacts" },
              askBtn,
              n.forwardId && noteBox !== "archived" ? act("Open", () => openForwarded(n)) : null,
              noteBox === "archived"
                ? act("Restore", () => noteUpdate([n.id], { archived: false }))
                : act(n.read ? "Mark unread" : "Mark read", () =>
                    noteUpdate([n.id], { read: !n.read }),
                  ),
              noteBox === "archived" || n.forwardId ? null : act("Forward", () => openForward(n)),
              noteBox === "archived"
                ? act(
                    "Delete",
                    async () => {
                      if (
                        await confirmDialog({
                          title: "Delete this notification?",
                          body: "This can't be undone.",
                          confirmLabel: "Delete notification",
                        })
                      )
                        noteUpdate([n.id], { delete: true })
                    },
                    "danger",
                  )
                : act("Archive", () => noteUpdate([n.id], { archived: true })),
            ),
            asking ? noteAsk.panel : null,
          )
        })
      : [
          el("li", {
            className: "emptynote",
            textContent: noteBox === "archived" ? "Nothing archived." : "You're all caught up.",
          }),
        ]),
  )
}
// ---------- Copilot in the inbox: it proposes, the person applies (docs/project-rules.md, "Inbox and channels") ----------
// One panel at a time, under the row it is about. The panel is kept across redraws so Copilot's answer stays put
// (and stays announced) while the list around it changes.
const QUICK_ASKS = ["Review this", "What should I do next?", "Draft a note to forward"]
const OPEN_WORDS = { build: "Open the build", pr: "Open the pull request", prd: "Open the spec" }
const askError = (code) =>
  code === "not-found"
    ? "That notification is no longer in your inbox."
    : (REFUSALS[code]?.join(" ") ?? "Copilot couldn't answer. Try again.")
function toggleAsk(n) {
  if (noteAsk?.id === n.id) {
    noteAsk = null
    drawNotes()
    document.querySelector(`[aria-controls="ask-${n.id}"]`)?.focus()
    return
  }
  noteAsk = { id: n.id, panel: askPanel(n.id) }
  drawNotes()
  motion.enter(noteAsk.panel, { from: 6 })
  noteAsk.panel.querySelector("input")?.focus()
}
function askPanel(id) {
  const current = () => noteData?.notes.find((n) => n.id === id)
  const first = current()
  const input = el("input", {
    type: "text",
    id: `askq-${id}`,
    className: "askinput",
    maxLength: 600,
    autocomplete: "off",
    placeholder: "Ask about this notification",
  })
  const send = el("button", { type: "submit", className: "btn small primary", textContent: "Ask" })
  // Replies land here. It is a live region, so a screen reader hears "Copilot says…" when the answer arrives.
  const out = el("div", { className: "askout", "aria-live": "polite" })
  const chips = el(
    "div",
    { className: "askchips", role: "group", "aria-label": "Quick asks" },
    ...QUICK_ASKS.filter((q) => !(first?.forwardId && /forward/.test(q))).map((q) => {
      const chip = el("button", {
        type: "button",
        className: "sugg",
        textContent: q,
        onclick: () => ask(q),
      })
      motion.press(chip)
      return chip
    }),
  )
  // While Copilot answers, the controls ignore presses but stay focusable, so keyboard focus isn't dropped.
  let busy = false
  const controls = () => [send, ...chips.querySelectorAll("button")]
  const setBusy = (on) => {
    busy = on
    controls().forEach((c) => c.setAttribute("aria-disabled", String(on)))
  }
  async function ask(text) {
    const question = text.trim()
    if (busy) return
    if (!question) return input.focus()
    setBusy(true)
    out.replaceChildren(
      el("p", { className: "askbusy", textContent: "Copilot is reading this notification…" }),
    )
    const r = await fetch("api/notes/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, ask: question }),
    }).catch(() => null)
    const body = r ? await r.json().catch(() => ({})) : {}
    setBusy(false)
    if (!r?.ok) {
      out.replaceChildren(el("p", { className: "kerr", textContent: askError(body.error) }))
      return
    }
    input.value = ""
    const answer = answerBlock(question, body)
    out.replaceChildren(answer)
    motion.enter(answer, { from: 6 })
  }
  // Every step Copilot proposes is a button. Pressing it is the only thing that changes the inbox or sends anything.
  const step = (a, note) => {
    const n = current()
    if (!n) return null
    const why = a.why ? el("span", { className: "askwhy", textContent: a.why }) : null
    const button = (label, fn) => {
      const b = el("button", { type: "button", className: "btn small", textContent: label })
      b.onclick = fn
      motion.press(b)
      return b
    }
    const control =
      a.do === "open"
        ? el("a", {
            className: "btn small",
            href: n.href,
            textContent: OPEN_WORDS[n.kind] ?? "Open it",
            ...(/^https?:/.test(n.href ?? "") ? { target: "_blank", rel: "noopener" } : {}),
          })
        : a.do === "forward"
          ? button(a.to ? `Forward to @${a.to}…` : "Forward…", () =>
              openForward(current() ?? n, { to: a.to ?? "", message: note }),
            )
          : a.do === "archive"
            ? button("Archive", () => {
                noteUpdate([id], { archived: true })
                toast("Archived")
              })
            : button(a.do === "read" ? "Mark read" : "Mark unread", (e) => {
                e.currentTarget.disabled = true
                noteUpdate([id], { read: a.do === "read" })
              })
    return el("li", {}, control, why)
  }
  const answerBlock = (question, body) => {
    const names = (body.setup?.applied ?? []).map((a) => a.name).filter(Boolean)
    const steps = (body.actions ?? []).map((a) => step(a, body.note)).filter(Boolean)
    const n = current()
    return el(
      "div",
      { className: "askanswer" },
      el("p", { className: "askasked faint", textContent: `You asked: ${question}` }),
      el("h4", { textContent: "Copilot says" }),
      el("p", { className: "askreply", textContent: body.reply || "Copilot had nothing to add." }),
      body.note && n && !n.forwardId
        ? el(
            "div",
            { className: "asknote" },
            el("h5", { textContent: "A note you could send" }),
            el("p", { textContent: body.note }),
            el("button", {
              type: "button",
              className: "btn small",
              textContent: "Forward with this note…",
              onclick: () => openForward(current() ?? n, { message: body.note }),
            }),
          )
        : null,
      steps.length
        ? el(
            "div",
            {},
            el("h5", { textContent: "Copilot suggests" }),
            el("ul", { className: "asksteps" }, ...steps),
          )
        : null,
      names.length
        ? el(
            "p",
            { className: "applied" },
            "Copilot says it applied",
            ...names.slice(0, 4).map((name) => el("b", { textContent: name })),
          )
        : null,
    )
  }
  return el(
    "section",
    { className: "askpanel", id: `ask-${id}`, "aria-label": "Ask Copilot about this notification" },
    chips,
    el(
      "form",
      {
        className: "askform",
        onsubmit: (e) => {
          e.preventDefault()
          ask(input.value)
        },
      },
      el("label", { className: "sr", htmlFor: `askq-${id}`, textContent: "Your question" }),
      input,
      send,
    ),
    out,
    el("p", {
      className: "askfoot faint",
      textContent:
        "Copilot sees only what this row shows. Nothing is changed, forwarded or sent until you press a button.",
    }),
  )
}

// Tidy with Copilot: one ask over the notifications on screen. Copilot returns a plan; the person edits the ticks
// and presses Apply. Archive and mark read are applied together and can be undone; a forward is always its own dialog.
const TIDY_GROUPS = [
  ["archive", "Archive"],
  ["read", "Mark read"],
  ["forward", "Forward to a teammate"],
  ["keep", "Keep in the inbox"],
]
const shownNotes = () => {
  const inBox = (noteData?.notes ?? []).filter((n) => !n.archived)
  return noteProject === "all"
    ? inBox
    : noteProject === "none"
      ? inBox.filter((n) => !n.project)
      : inBox.filter((n) => n.project?.id === noteProject)
}
const tidySay = (text) => {
  $("tidystatus").textContent = text
}
async function startTidy() {
  const ids = shownNotes().map((n) => n.id)
  if (!ids.length) return
  noteTidy = { phase: "busy", count: ids.length }
  $("notestidy").disabled = true
  tidySay("Copilot is reading your inbox.")
  drawNotes()
  motion.enter($("notetidy"), { from: 6 })
  const r = await fetch("api/notes/tidy", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids }),
  }).catch(() => null)
  const body = r ? await r.json().catch(() => ({})) : {}
  $("notestidy").disabled = false
  if (!noteTidy) return // dismissed while Copilot was reading
  if (!r?.ok) {
    noteTidy = { phase: "error", message: askError(body.error) }
    tidySay(noteTidy.message)
  } else {
    const lines = body.lines ?? []
    noteTidy = {
      phase: "plan",
      summary: body.summary,
      lines,
      sent: body.sent,
      total: body.total,
      applied: (body.setup?.applied ?? []).map((a) => a.name).filter(Boolean),
      // Ticked to start with: what Copilot proposed. The person changes them freely.
      ticks: new Set(lines.filter((l) => l.do === "archive" || l.do === "read").map((l) => l.id)),
    }
    const changes = noteTidy.ticks.size
    tidySay(
      changes
        ? `Copilot proposes ${changes} ${changes === 1 ? "change" : "changes"}. Review the plan, then apply.`
        : "Copilot suggests leaving the inbox as it is.",
    )
  }
  drawNotes()
  $("tidyh")?.focus()
}
function closeTidy() {
  noteTidy = null
  tidySay("")
  drawNotes()
  $("notestidy").focus()
}
async function applyTidy() {
  const t = noteTidy
  const lines = t.lines.filter((l) => t.ticks.has(l.id)).map((l) => ({ id: l.id, do: l.do }))
  if (!lines.length) return
  const r = await fetch("api/notes/tidy/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ lines }),
  }).catch(() => null)
  if (!r?.ok) return toast("Couldn't apply the plan. Nothing was changed.")
  const body = await r.json()
  noteData = { notes: body.notes, projects: body.projects, unread: body.unread }
  const parts = [
    body.archived ? `archived ${body.archived}` : "",
    body.read ? `marked ${body.read} read` : "",
  ].filter(Boolean)
  const said = parts.length ? parts.join(" and ") : "nothing needed changing"
  noteTidy = { ...t, phase: "done", undo: body.undo, said: said[0].toUpperCase() + said.slice(1) }
  tidySay(`${noteTidy.said}.${body.undo ? " You can undo this." : ""}`)
  drawNotes()
  loadNotes()
  $("tidyundo")?.focus()
}
async function undoTidy() {
  const t = noteTidy
  const r = await fetch("api/notes/tidy/undo", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: t.undo }),
  }).catch(() => null)
  if (!r?.ok) return toast("That can no longer be undone.")
  const body = await r.json()
  noteData = { notes: body.notes, projects: body.projects, unread: body.unread }
  noteTidy = { ...t, phase: "plan", undo: null }
  tidySay(`Restored ${body.restored} ${body.restored === 1 ? "notification" : "notifications"}.`)
  drawNotes()
  loadNotes()
  $("tidyh")?.focus()
}
function drawTidy() {
  const t = noteTidy
  const root = $("notetidy")
  $("notestidy").setAttribute("aria-expanded", "true")
  const head = (title) =>
    el(
      "header",
      { className: "tidyhead" },
      svgUse("#i-sparkle"),
      el("h2", { id: "tidyh", tabIndex: -1, textContent: title }),
      el("button", {
        type: "button",
        className: "btn small",
        textContent: t.phase === "done" ? "Done" : "Dismiss",
        onclick: closeTidy,
      }),
    )
  if (t.phase === "busy")
    return root.replaceChildren(
      head("Tidy with Copilot"),
      el("p", {
        className: "askbusy",
        textContent: `Copilot is reading ${Math.min(t.count, 40)} ${t.count === 1 ? "notification" : "notifications"}…`,
      }),
    )
  if (t.phase === "error")
    return root.replaceChildren(
      head("Tidy with Copilot"),
      el("p", { className: "kerr", textContent: t.message }),
    )
  const byId = new Map((noteData?.notes ?? []).map((n) => [n.id, n]))
  const text = (l) => {
    const n = byId.get(l.id)
    return el(
      "span",
      { className: "tidytext" },
      el("strong", { textContent: n.title }),
      n.project
        ? el("span", { className: "chip", textContent: n.project.title || "Untitled" })
        : null,
      l.why ? el("small", { textContent: l.why }) : null,
    )
  }
  if (t.phase === "done") {
    const forwards = t.lines.filter(
      (l) => l.do === "forward" && byId.get(l.id) && !byId.get(l.id).archived,
    )
    return root.replaceChildren(
      ...[
        head("Inbox tidied"),
        el(
          "div",
          { className: "tidydone" },
          el("p", { textContent: `${t.said}.` }),
          t.undo
            ? el("button", {
                type: "button",
                className: "btn small",
                id: "tidyundo",
                textContent: "Undo",
                onclick: undoTidy,
              })
            : null,
        ),
        forwards.length ? tidyForwards(forwards, byId, text) : null,
      ].filter(Boolean),
    )
  }
  const apply = el("button", {
    type: "button",
    className: "btn small primary",
    id: "tidyapply",
    onclick: applyTidy,
  })
  const count = () => {
    const live = t.lines.filter(
      (l) => t.ticks.has(l.id) && byId.get(l.id) && !byId.get(l.id).archived,
    ).length
    apply.textContent = live
      ? `Apply ${live} ${live === 1 ? "change" : "changes"}`
      : "Nothing ticked"
    apply.disabled = !live
  }
  const groups = TIDY_GROUPS.map(([what, title]) => {
    const lines = t.lines.filter((l) => l.do === what && byId.get(l.id) && !byId.get(l.id).archived)
    if (!lines.length) return null
    if (what === "forward") return tidyForwards(lines, byId, text)
    if (what === "keep")
      return el(
        "details",
        { className: "tidygroup" },
        el("summary", { textContent: `${title} · ${lines.length}` }),
        el(
          "ul",
          { className: "tidylines" },
          ...lines.map((l) => el("li", { className: "tidyline" }, text(l))),
        ),
      )
    return el(
      "fieldset",
      { className: "tidygroup" },
      el("legend", { textContent: `${title} · ${lines.length}` }),
      ...lines.map((l) => {
        const box = el("input", { type: "checkbox", checked: t.ticks.has(l.id) })
        box.onchange = () => {
          box.checked ? t.ticks.add(l.id) : t.ticks.delete(l.id)
          count()
        }
        return el("label", { className: "tidyline" }, box, text(l))
      }),
    )
  })
  count()
  root.replaceChildren(
    ...[
      head("Copilot's tidy plan"),
      t.summary ? el("p", { className: "tidysummary", textContent: t.summary }) : null,
      t.total > t.sent
        ? el("p", {
            className: "faint",
            textContent: `Copilot read the newest ${t.sent} of the ${t.total} notifications shown. Tidy again for the rest.`,
          })
        : null,
      ...groups,
      t.applied?.length
        ? el(
            "p",
            { className: "applied" },
            "Copilot says it applied",
            ...t.applied.slice(0, 4).map((name) => el("b", { textContent: name })),
          )
        : null,
      el(
        "div",
        { className: "tidyfoot" },
        apply,
        el("span", {
          className: "faint",
          textContent:
            "Only ticked lines change, and you can undo them. Nothing is forwarded for you.",
        }),
      ),
    ].filter(Boolean),
  )
}
function tidyForwards(lines, byId, text) {
  return el(
    "div",
    { className: "tidygroup", role: "group", "aria-label": "Forward to a teammate" },
    el("p", { className: "tidylegend", textContent: `Forward to a teammate · ${lines.length}` }),
    el(
      "ul",
      { className: "tidylines" },
      ...lines.map((l) =>
        el(
          "li",
          { className: "tidyline" },
          text(l),
          el("button", {
            type: "button",
            className: "btn small",
            textContent: "Forward…",
            onclick: () => openForward(byId.get(l.id)),
          }),
        ),
      ),
    ),
  )
}

// ---------- Notification channels: Slack and Microsoft Teams (docs/project-rules.md, "Inbox and channels") ----------
// The person pastes a webhook address. It is sealed on the server and never comes back: afterwards the page shows
// only its host and last 4 characters.
const CHANNELS = {
  slack: {
    name: "Slack",
    label: "Slack incoming webhook address",
    hint: "In Slack, add an incoming webhook to the channel and copy its address. It starts with https://hooks.slack.com/services/.",
    wrong:
      "That isn't a Slack incoming webhook address. It starts with https://hooks.slack.com/services/.",
  },
  teams: {
    name: "Microsoft Teams",
    label: "Teams workflow webhook address",
    hint: 'In Teams, add the workflow "Send webhook alerts to a channel" and copy the address it gives you.',
    wrong:
      "That isn't a Teams workflow address. Copy it from the workflow's \"When a Teams webhook request is received\" step.",
  },
}
const CHANNEL_KINDS = [
  ["build", "Build ready"],
  ["pr", "Pull request opened"],
  ["prd", "Spec drafted"],
  ["forward", "Forwarded to me"],
]
const channelFailure = (name, reason) =>
  /^status-\d+$/.test(reason)
    ? `${name} answered ${reason.slice(7)}`
    : ({
        timeout: `${name} didn't answer within 4 seconds`,
        unreachable: `${name} couldn't be reached`,
        redirect: `${name} answered with a redirect, which Replica doesn't follow`,
        "not-allowed": "the saved address is no longer accepted",
        "not-set": "no address is saved",
        rate: "you've sent 10 test messages this hour",
      }[reason] ?? "the message wasn't delivered")
let channelData = null
const channelEditing = new Set()
async function renderChannels() {
  const root = $("chbody")
  if (!channelData) root.replaceChildren(el("p", { className: "muted", textContent: "Loading…" }))
  const r = await fetch("api/channels").catch(() => null)
  channelData = r?.ok ? await r.json() : null
  drawChannels()
}
function drawChannels(note = {}) {
  const root = $("chbody")
  if (!channelData)
    return root.replaceChildren(
      el("p", { className: "kerr", textContent: "Couldn't load your notification channels." }),
    )
  const when = (t) =>
    new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
  const post = async (path, body) => {
    const r = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null)
    const out = r ? await r.json().catch(() => ({})) : {}
    if (out.slack !== undefined) channelData = { slack: out.slack, teams: out.teams }
    return { ok: Boolean(r?.ok), error: out.error }
  }
  root.replaceChildren(
    ...Object.entries(CHANNELS).map(([type, c]) => {
      const saved = channelData[type]
      const editing = !saved || channelEditing.has(type)
      const picked = new Set(saved ? saved.kinds : CHANNEL_KINDS.map(([k]) => k))
      const err = el("p", { className: "kerr", role: "alert", hidden: !note[type] })
      err.textContent = note[type] ?? ""
      const chips = el(
        "div",
        { className: "chkinds", role: "group", "aria-label": `Send to ${c.name}` },
        ...CHANNEL_KINDS.map(([kind, label]) => {
          const chip = el("button", {
            type: "button",
            className: "sugg chkind",
            "aria-pressed": String(picked.has(kind)),
            textContent: label,
          })
          chip.onclick = async () => {
            picked.has(kind) ? picked.delete(kind) : picked.add(kind)
            chip.setAttribute("aria-pressed", String(picked.has(kind)))
            if (!saved) return
            // A saved channel keeps its address: only the kinds are sent.
            const done = await post("api/channels", { type, kinds: [...picked] })
            toast(done.ok ? `${c.name}: saved` : "Couldn't save that. Try again.")
          }
          motion.press(chip)
          return chip
        }),
      )
      const input = el("input", {
        type: "password",
        id: `churl-${type}`,
        className: "churl",
        autocomplete: "off",
        spellcheck: false,
        maxLength: 2000,
        placeholder: type === "slack" ? "https://hooks.slack.com/services/…" : "https://…",
      })
      const save = el("button", {
        type: "submit",
        className: "btn small primary",
        textContent: saved ? "Replace address" : `Connect ${c.name}`,
      })
      const form = el(
        "form",
        {
          className: "chform",
          onsubmit: async (e) => {
            e.preventDefault()
            if (!input.value.trim()) return input.focus()
            save.disabled = true
            const done = await post("api/channels", { type, url: input.value, kinds: [...picked] })
            input.value = ""
            if (done.ok) {
              channelEditing.delete(type)
              toast(`${c.name} connected`)
              return drawChannels()
            }
            save.disabled = false
            err.textContent =
              done.error === "host-not-allowed" || done.error === "bad-url"
                ? c.wrong
                : "Couldn't save that address. Try again."
            err.hidden = false
            input.focus()
          },
        },
        el("label", { className: "fblabel", htmlFor: `churl-${type}`, textContent: c.label }),
        el(
          "div",
          { className: "chrow" },
          input,
          save,
          saved
            ? el("button", {
                type: "button",
                className: "btn small",
                textContent: "Cancel",
                onclick: () => (channelEditing.delete(type), drawChannels()),
              })
            : null,
        ),
        el("p", {
          className: "faint",
          textContent: `${c.hint} It is stored encrypted and never shown again.`,
        }),
      )
      const status = saved
        ? saved.lastFail
          ? el("p", {
              className: "chstatus bad",
              textContent: `Last delivery failed: ${channelFailure(c.name, saved.lastFail.reason)} (${when(saved.lastFail.at)}). The notification is still in your inbox.`,
            })
          : el("p", {
              className: "chstatus",
              textContent: saved.lastOk
                ? `Last delivered ${when(saved.lastOk)}.`
                : "Nothing sent yet.",
            })
        : null
      const test = el("button", {
        type: "button",
        className: "btn small",
        textContent: "Send test message",
      })
      test.onclick = async () => {
        test.disabled = true
        test.textContent = "Sending…"
        const done = await post("api/channels/test", { type })
        toast(
          done.ok
            ? `Test message sent to ${c.name}`
            : `Test failed: ${channelFailure(c.name, done.error)}`,
        )
        drawChannels()
      }
      const card = el(
        "article",
        { className: `chcard${saved ? " on" : ""}`, "aria-labelledby": `chname-${type}` },
        el(
          "header",
          { className: "chhead" },
          el("h3", { id: `chname-${type}`, textContent: c.name }),
          saved
            ? el("span", { className: "chaddr", textContent: `${saved.host} ····${saved.tail}` })
            : el("span", { className: "faint", textContent: "Not connected" }),
        ),
        el("p", {
          className: "chlabel",
          textContent: saved ? "Send these notifications" : "Notifications to send",
        }),
        chips,
        status,
        editing ? form : null,
        err,
        saved && !editing
          ? el(
              "div",
              { className: "chacts" },
              test,
              el("button", {
                type: "button",
                className: "btn small",
                textContent: "Replace address",
                onclick: () => {
                  channelEditing.add(type)
                  drawChannels()
                  $(`churl-${type}`)?.focus()
                },
              }),
              el("button", {
                type: "button",
                className: "btn small danger",
                textContent: "Remove",
                onclick: async () => {
                  if (
                    !(await confirmDialog({
                      title: `Remove the ${c.name} channel?`,
                      body: "Notifications stop going there. Your inbox is unchanged.",
                      confirmLabel: "Remove channel",
                    }))
                  )
                    return
                  await post("api/channels/remove", { type })
                  toast(`${c.name} removed`)
                  drawChannels()
                },
              }),
            )
          : null,
      )
      return card
    }),
  )
}

// A short confirmation, announced politely to screen readers.
// Confirm Dialog (Replica Storybook: Components/Confirm Dialog, hub-confirm-dialog). The title asks the question;
// a short optional line says what follows; Cancel takes focus first; the confirm button names the action and is red.
// Escape, the close button and a click outside all cancel. Replaces the browser's confirm(), which ignores the app theme.
function confirmDialog({
  title,
  body = "",
  confirmLabel,
  cancelLabel = "Cancel",
  closeLabel = cancelLabel,
  tone = "danger",
}) {
  return new Promise((resolve) => {
    const back = document.activeElement
    const titleId = `cd-${Math.random().toString(36).slice(2, 8)}`
    const dialog = el("dialog", {
      className: "sheet confirmsheet",
      "aria-labelledby": titleId,
      ...(body ? { "aria-describedby": `${titleId}-d` } : {}),
    })
    const done = (ok) => {
      if (!dialog.open) return
      dialog.close()
      dialog.remove()
      back?.focus?.()
      resolve(ok)
    }
    const x = el("button", {
      type: "button",
      className: "iconbtn",
      "aria-label": closeLabel,
      onclick: () => done(false),
    })
    x.innerHTML =
      '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>'
    const cancel = el("button", {
      type: "button",
      className: "btn",
      textContent: cancelLabel,
      onclick: () => done(false),
    })
    dialog.append(
      el("header", { className: "confirmhead" }, el("h2", { id: titleId, textContent: title }), x),
      body ? el("p", { id: `${titleId}-d`, textContent: body }) : "",
      el(
        "div",
        { className: "confirmactions" },
        cancel,
        el("button", {
          type: "button",
          className: tone === "danger" ? "btn dangerfill" : "btn primary",
          textContent: confirmLabel,
          onclick: () => done(true),
        }),
      ),
    )
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault()
      done(false)
    })
    dialog.addEventListener("click", (e) => {
      if (e.target !== dialog) return
      const r = dialog.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        done(false)
    })
    document.body.append(dialog)
    dialog.showModal()
    cancel.focus()
  })
}

function toast(text) {
  let t = document.getElementById("toast")
  if (!t) {
    t = el("div", { id: "toast", className: "toast", role: "status" })
    t.setAttribute("aria-live", "polite")
    document.body.append(t)
  }
  t.textContent = text
  t.classList.add("on")
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => t.classList.remove("on"), 3200)
}
// A forward someone sent you: open its view-only preview, save its PRD to your Documents, or block the sender.
async function openForwarded(n) {
  if (!n.read) noteUpdate([n.id], { read: true })
  const r = await fetch(`api/forwards/${n.forwardId}`).catch(() => null)
  const item = r?.ok ? await r.json() : null
  if (!item) {
    toast("That forward is no longer available.")
    return
  }
  const out = el("p", { className: "muted", role: "status" })
  const dialog = el(
    "dialog",
    { className: "sheet fwdsheet", "aria-labelledby": "fwdopen" },
    el("h2", { id: "fwdopen", textContent: item.title }),
    el("p", {
      className: "muted",
      textContent: `Forwarded by @${item.from}. Nothing is added to your account until you choose.`,
    }),
    el(
      "div",
      { className: "row" },
      item.preview
        ? el("a", {
            className: "btn small primary",
            href: `preview/#${encodeURIComponent(JSON.stringify(item.preview))}`,
            target: "_blank",
            rel: "noopener",
            textContent: "Open preview",
          })
        : null,
      n.href
        ? el("a", {
            className: "btn small primary",
            href: n.href,
            target: "_blank",
            rel: "noopener",
            textContent: "Open on GitHub",
          })
        : null,
      item.doc
        ? el("button", {
            type: "button",
            className: "btn small primary",
            textContent: "Save to my Specifications",
            onclick: async (e) => {
              e.currentTarget.disabled = true
              const s = await fetch(`api/forwards/${n.forwardId}/save`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: "{}",
              }).catch(() => null)
              const body = s ? await s.json().catch(() => ({})) : {}
              if (s?.ok) {
                dialog.close()
                location.hash = `#/docs/${body.docId}`
                return
              }
              out.textContent =
                body.error === "full"
                  ? "You have 50 specs. Delete one first."
                  : "Couldn't save it. Try again."
              e.currentTarget.disabled = false
            },
          })
        : null,
    ),
    out,
    el(
      "div",
      { className: "actions" },
      el("button", {
        type: "button",
        className: "btn small danger",
        textContent: `Block @${item.from}`,
        onclick: async () => {
          if (
            !(await confirmDialog({
              title: `Block @${item.from}?`,
              body: `You stop receiving forwards from @${item.from}. They aren't told.`,
              confirmLabel: `Block @${item.from}`,
            }))
          )
            return
          await fetch(`api/forwards/${n.forwardId}/block`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          })
          dialog.close()
          toast(`You won't get forwards from @${item.from}`)
        },
      }),
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Close",
        onclick: () => dialog.close(),
      }),
    ),
  )
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}
function openForward(n, prefill = {}) {
  const what =
    n.kind === "prd"
      ? "They can save a copy of the spec's sections (not your notes or uploaded text)."
      : n.kind === "pr"
        ? "They'll get the pull request link."
        : n.kind === "build"
          ? "They'll get a view-only link to the prototype."
          : "They'll get this notification."
  forwardDialog({
    heading: "Forward to a team member",
    lede: `"${n.title}". ${what}`,
    action: "Forward",
    self: "is you, so this is already in your inbox.",
    send: (to, message) => ({
      url: "api/notes/forward",
      body: { id: n.id, to, message },
    }),
    done: (to) => `Forwarded to @${to}`,
    prefill,
  })
}
// One dialog for every forward: a GitHub username, an optional message, and the same errors everywhere.
// prefill: a username or a note Copilot drafted. The person can change both, and nothing is sent until they press the button.
function forwardDialog({ heading, lede, action, self, send, done, after, prefill = {} }) {
  const people = el("input", {
    type: "text",
    id: "fwdto",
    placeholder: "octocat",
    autocomplete: "off",
    maxLength: 40,
    value: prefill.to ?? "",
  })
  const msg = el("textarea", {
    id: "fwdmsg",
    rows: 3,
    maxLength: 500,
    placeholder: "Add a note (optional)",
    value: prefill.message ?? "",
  })
  const err = el("p", { className: "kerr", role: "alert", hidden: true })
  const who = () => people.value.trim().replace(/^@/, "")
  const dialog = el(
    "dialog",
    { className: "sheet fwdsheet", "aria-labelledby": "fwdtitle" },
    el("h2", { id: "fwdtitle", textContent: heading }),
    el("p", {
      className: "muted",
      textContent: `${lede} They need to have signed in to Replica.`,
    }),
    el("label", {
      className: "fblabel",
      htmlFor: "fwdto",
      textContent: "GitHub username",
    }),
    people,
    el("label", {
      className: "fblabel",
      htmlFor: "fwdmsg",
      textContent: "Message",
    }),
    msg,
    prefill.message
      ? el("p", {
          className: "faint fwddraft",
          textContent: "Copilot drafted this note. Edit it before you send.",
        })
      : null,
    err,
    el(
      "div",
      { className: "actions" },
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Cancel",
        onclick: () => dialog.close(),
      }),
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: action,
        onclick: async (e) => {
          const button = e.currentTarget
          button.disabled = true
          const req = send(people.value, msg.value)
          const r = await fetch(req.url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(req.body),
          }).catch(() => null)
          const body = r ? await r.json().catch(() => ({})) : {}
          button.disabled = false
          if (r?.ok) {
            dialog.close()
            toast(done(body.to))
            after?.()
            return
          }
          err.textContent =
            {
              "bad-login": "Enter a GitHub username.",
              self: `@${who()} ${self} Enter a teammate's GitHub username.`,
              "not-a-member": `@${who()} hasn't signed in to Replica yet. Share a link with them instead.`,
              rate: "You've forwarded 30 things this hour. Try again later.",
              "recipient-full":
                "Their inbox can't take more forwards right now. Try again tomorrow.",
            }[body.error] ?? "Couldn't forward that. Try again."
          err.hidden = false
        },
      }),
    ),
  )
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  people.focus()
}

// The sign-in kicker types itself, holds, deletes and types again, with the cursor following the text.
// Screen readers get the words once (a hidden copy); people who reduce motion see the text still.
let kickerRunning = false
function typeKicker() {
  const out = $("kickertext"),
    caret = document.querySelector(".signcaret")
  if (!out || kickerRunning || matchMedia("(prefers-reduced-motion: reduce)").matches) return
  kickerRunning = true
  const words = "Built for feedback"
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  ;(async () => {
    while (!$("signedout").hidden) {
      caret.classList.add("typing")
      for (let i = 1; i <= words.length; i++) {
        out.textContent = words.slice(0, i)
        await wait(70 + Math.random() * 60)
      }
      caret.classList.remove("typing")
      await wait(2400)
      caret.classList.add("typing")
      for (let i = words.length - 1; i >= 0; i--) {
        out.textContent = words.slice(0, i)
        await wait(32)
      }
      caret.classList.remove("typing")
      await wait(700)
    }
    out.textContent = words
    kickerRunning = false
  })()
}

// ---------- Settings: agent access over MCP ----------
// Tab icons. Claude Code and MCP use their marks from Simple Icons (CC0, simple-icons 16.40.0); Simple Icons has
// no OpenAI/Codex or Kiro mark, so those two get neutral glyphs (a terminal prompt, an editor) rather than redrawn logos.
const MCP_ICONS = {
  "Claude Code": {
    box: "0 0 24 24",
    fill: true,
    d: "M21 10.5h3v3h-3v3h-1.5v3H18v-3h-1.5v3H15v-3H9v3H7.5v-3H6v3H4.5v-3H3v-3H0v-3h3v-6h18Zm-15 0h1.5v-3H6Zm10.5 0H18v-3h-1.5z",
  },
  Codex: {
    box: "0 0 16 16",
    d: "M2.5 3.5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM4.5 6.5 6.5 8l-2 1.5M8 10h3.5",
  },
  Kiro: {
    box: "0 0 16 16",
    d: "M2.5 2.5h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM1.5 5.5h13M6 8 4.5 9.5 6 11M10 8l1.5 1.5L10 11",
  },
  "Any agent": {
    box: "0 0 24 24",
    fill: true,
    d: "M13.85 0a4.16 4.16 0 0 0-2.95 1.217L1.456 10.66a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l9.442-9.442a2.49 2.49 0 0 1 3.541 0 2.49 2.49 0 0 1 0 3.541L8.59 12.97l-.1.1a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l.1-.098 7.03-7.034a2.49 2.49 0 0 1 3.542 0l.049.05a2.49 2.49 0 0 1 0 3.54l-8.54 8.54a1.96 1.96 0 0 0 0 2.755l1.753 1.753a.835.835 0 0 0 1.18 0 .835.835 0 0 0 0-1.18l-1.753-1.753a.266.266 0 0 1 0-.394l8.54-8.54a4.185 4.185 0 0 0 0-5.9l-.05-.05a4.16 4.16 0 0 0-2.95-1.218c-.2 0-.401.02-.6.048a4.17 4.17 0 0 0-1.17-3.552A4.16 4.16 0 0 0 13.85 0m0 3.333a.84.84 0 0 0-.59.245L6.275 10.56a4.186 4.186 0 0 0 0 5.902 4.186 4.186 0 0 0 5.902 0L19.16 9.48a.835.835 0 0 0 0-1.18.835.835 0 0 0-1.18 0l-6.985 6.984a2.49 2.49 0 0 1-3.54 0 2.49 2.49 0 0 1 0-3.54l6.983-6.985a.835.835 0 0 0 0-1.18.84.84 0 0 0-.59-.245",
  },
}
function mcpIcon(name) {
  const i = MCP_ICONS[name],
    ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg"),
    path = document.createElementNS(ns, "path")
  svg.setAttribute("viewBox", i.box)
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("class", "mcpicon")
  path.setAttribute("d", i.d)
  if (i.fill) path.setAttribute("fill", "currentColor")
  else {
    path.setAttribute("fill", "none")
    path.setAttribute("stroke", "currentColor")
    path.setAttribute("stroke-width", "1.4")
    path.setAttribute("stroke-linecap", "round")
    path.setAttribute("stroke-linejoin", "round")
  }
  svg.append(path)
  return svg
}
const MCP_CLIENTS = {
  "Claude Code": {
    note: "Run once in a terminal. Claude Code reads REPLICA_TOKEN from your shell.",
    snippet: (url) =>
      `export REPLICA_TOKEN=<your token>\nclaude mcp add --transport http replica-copilot ${url} \\\n  --header "Authorization: Bearer \${REPLICA_TOKEN}"`,
  },
  Codex: {
    note: "Add to ~/.codex/config.toml, and export REPLICA_TOKEN in your shell.",
    snippet: (url) =>
      `[mcp_servers.replica-copilot]\nurl = "${url}"\nbearer_token_env_var = "REPLICA_TOKEN"`,
  },
  Kiro: {
    note: "Add to .kiro/settings/mcp.json (or ~/.kiro/settings/mcp.json for every workspace).",
    snippet: (url) =>
      JSON.stringify(
        {
          mcpServers: {
            "replica-copilot": {
              url,
              headers: { Authorization: "Bearer ${REPLICA_TOKEN}" },
            },
          },
        },
        null,
        2,
      ),
  },
  "Any agent": {
    note: "Any MCP client that supports Streamable HTTP with a bearer token.",
    snippet: (url) =>
      JSON.stringify(
        {
          "replica-copilot": {
            type: "http",
            url,
            headers: { Authorization: "Bearer <your token>" },
          },
        },
        null,
        2,
      ),
  },
}
const MCP_TOOLS = [
  [
    "start_prototype",
    "Create a prototype from a brief, a template and lenses; returns Copilot's plan and questions.",
  ],
  ["reply", "Answer Copilot's questions, or keep the conversation going."],
  ["build_screen", "Build it: Copilot designs the first screen; returns a view-only preview link."],
  [
    "show_screen",
    "Show a built screen: a picture of it (desktop or phone width) and a link to the view-only rendering. 30 an hour.",
  ],
  ["list_sessions · get_session", "Read your prototype conversations, plans and screens."],
  ["list_templates", "The low-fidelity starting layouts."],
  ["list_learnings", "Your accepted learnings, which Copilot already follows."],
  [
    "get_lens_files · update_lens_file",
    "Read and edit product.md, engineering.md, design.md and content.md.",
  ],
]
let mcpClient = "Claude Code",
  mcpBound = false
async function renderAgentAccess() {
  const data = await fetch("api/agent-tokens")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
  if (!data) {
    $("mcperr").textContent = "Couldn't load your tokens. Try again."
    $("mcperr").hidden = false
    return
  }
  $("mcperr").hidden = true
  $("mcpurl").value = data.url
  const when = (t) =>
    t
      ? new Date(t).toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "never"
  $("mcptokens").replaceChildren(
    ...(data.tokens.length
      ? data.tokens.map((t) =>
          el(
            "li",
            { className: "token" },
            el(
              "div",
              {},
              el("b", { textContent: t.name }),
              el("small", {
                className: "faint",
                textContent: `${Date.now() > t.expires ? "Expired" : `Expires ${when(t.expires)}`} · last used ${when(t.lastUsed)}`,
              }),
            ),
            el("button", {
              type: "button",
              className: "btn small danger",
              textContent: "Revoke",
              onclick: async () => {
                if (
                  !(await confirmDialog({
                    title: "Revoke agent access?",
                    body: `Agents using “${t.name}” can no longer reach your Replica. This doesn't sign you out or change your GitHub access.`,
                    confirmLabel: "Revoke access",
                    closeLabel: "Close revoke confirmation",
                  }))
                )
                  return
                await fetch("api/agent-tokens/revoke", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ id: t.id }),
                })
                $("mcpnew").hidden = true
                renderAgentAccess()
                toast(`Revoked “${t.name}”`)
              },
            }),
          ),
        )
      : [el("li", { className: "faint small", textContent: "No tokens yet." })]),
  )
  $("mcpform").hidden = data.tokens.length >= 5
  $("mcptabs").replaceChildren(
    ...Object.keys(MCP_CLIENTS).map((name) => {
      const tab = el(
        "button",
        {
          type: "button",
          role: "tab",
          className: "ktab mcptab",
          onclick: () => {
            mcpClient = name
            renderAgentAccess()
          },
        },
        mcpIcon(name),
        el("span", { textContent: name }),
      )
      tab.setAttribute("aria-selected", String(name === mcpClient))
      return tab
    }),
  )
  $("mcpsnippet").textContent = MCP_CLIENTS[mcpClient].snippet(data.url)
  $("mcpsnippetnote").textContent =
    `${MCP_CLIENTS[mcpClient].note} Then ask by name, e.g. "Use the replica-copilot tools to show my latest prototype."`
  $("mcptools").replaceChildren(
    ...MCP_TOOLS.map(([n, d]) =>
      el("li", {}, el("code", { textContent: n }), el("span", { textContent: d })),
    ),
  )
  if (mcpBound) return
  mcpBound = true
  $("mcpurlcopy").addEventListener("click", () => copyText($("mcpurl").value, $("mcpurlcopy")))
  $("mcptokencopy").addEventListener("click", () =>
    copyText($("mcptoken").value, $("mcptokencopy")),
  )
  $("mcpsnippetcopy").addEventListener("click", () =>
    copyText($("mcpsnippet").textContent, $("mcpsnippetcopy")),
  )
  $("mcpform").addEventListener("submit", async (e) => {
    e.preventDefault()
    const r = await fetch("api/agent-tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: $("mcpname").value }),
    }).catch(() => null)
    const body = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok) {
      $("mcperr").textContent =
        body.error === "too-many"
          ? "You have five tokens. Revoke one first."
          : "That token couldn't be created. Use letters, numbers and spaces."
      $("mcperr").hidden = false
      return
    }
    $("mcpname").value = ""
    $("mcptoken").value = body.token
    $("mcpnew").hidden = false
    await renderAgentAccess()
    $("mcptoken").select()
  })
}

// ---------- Share with developers ----------
// A view-only link to the prototype: the preview page carries its whole state in the link, so it opens for anyone.
const shareLink = () =>
  `${location.origin}${location.pathname.replace(/[^/]*$/, "")}preview/#${encodeURIComponent(JSON.stringify(previewState()))}`
async function copyText(text, button, done = "Copied") {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return false
  }
  if (button) {
    const was = button.getAttribute("aria-label") || button.textContent
    button.dataset.was ??= was
    if (button.classList.contains("tiny")) button.title = done
    else button.textContent = done
    setTimeout(() => {
      if (button.classList.contains("tiny"))
        button.title = "Copy a view-only link to this prototype"
      else button.textContent = button.dataset.was
    }, 1600)
  }
  return true
}
function openShare() {
  if (!current) return
  const back = document.activeElement
  const scrim = el("div", { className: "scrim" })
  const close = () => {
    scrim.remove()
    document.removeEventListener("keydown", onKey)
    back?.focus?.()
  }
  const onKey = (e) => {
    if (e.key === "Escape") close()
  }
  const built = isBuilt(current)
  const link = shareLink()
  const repo = currentRepo
  const people = el("input", {
    type: "text",
    id: "sharepeople",
    placeholder: "octocat, hubot",
    autocomplete: "off",
    spellcheck: false,
  })
  const err = el("p", { className: "kerr", role: "alert", hidden: true })
  const handles = () => {
    const list = people.value
      .split(/[\s,]+/)
      .map((x) => x.replace(/^@/, ""))
      .filter(Boolean)
    const bad = list.filter((x) => !/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(x))
    err.hidden = !bad.length
    err.textContent = bad.length ? `Not a GitHub username: ${bad.join(", ")}` : ""
    return bad.length ? null : list.slice(0, 10)
  }
  const plan = latestPlan()
  const message = (list) =>
    [
      `${list.length ? list.map((x) => `@${x}`).join(" ") + " " : ""}I'd like your eyes on a prototype: **${current.title || "Untitled"}**.`,
      "",
      `View it (sample data only): ${link}`,
      ...(current.pr
        ? [`Pull request: ${current.pr.url}`]
        : built
          ? []
          : [`Not built yet; it's the ${templateBy(current.template).name} starter.`]),
      ...(plan?.willBuild?.length
        ? ["", "What Copilot planned to build:", ...plan.willBuild.map((x) => `- ${x}`)]
        : []),
      "",
      "Made with Replica and GitHub Copilot.",
    ].join("\n")
  const copyMsg = el("button", {
    type: "button",
    className: "btn small",
    textContent: "Copy invite message",
    onclick: () => {
      const l = handles()
      if (l) copyText(message(l), copyMsg)
    },
  })
  const issue = el("a", {
    className: "btn small primary",
    target: "_blank",
    rel: "noopener",
    textContent: "Open an issue for them",
  })
  const syncIssue = () => {
    const l = handles() ?? []
    issue.href = `https://github.com/${repo}/issues/new?${new URLSearchParams({ title: `Prototype review: ${current.title || "Untitled"}`, body: message(l) })}`
  }
  people.addEventListener("input", syncIssue)
  issue.addEventListener("click", (e) => {
    if (!handles()) e.preventDefault()
  })
  syncIssue()
  const copyLink = el("button", {
    type: "button",
    className: "btn small",
    textContent: "Copy link",
    onclick: () => copyText(link, copyLink),
  })
  // The GitHub half depends on the repository: only offer links that will open for this person.
  const gh = el(
    "div",
    {},
    el(
      "section",
      { className: "sharepart" },
      el("p", {
        className: "muted",
        textContent: `Checking ${repo} on GitHub…`,
      }),
    ),
  )
  fetch(`api/repo-info?repo=${encodeURIComponent(repo)}`)
    .then((r) => r.json())
    .catch(() => ({ exists: false, error: "unavailable" }))
    .then((info) => {
      if (!info.exists) {
        const why =
          repo === DEMO_REPO
            ? `${repo} is the built-in example, not a repository on GitHub.`
            : info.error === "not-found"
              ? `${repo} isn't public, or doesn't exist.`
              : "GitHub didn't answer, so the GitHub links are hidden for now."
        gh.replaceChildren(
          el(
            "section",
            { className: "sharepart" },
            el("h3", { textContent: "Invite developers on GitHub" }),
            el("p", {
              className: "muted",
              textContent: `${why} Choose one of your repositories to invite developers there. Until then, share the canvas link, or copy an invite message.`,
            }),
            el(
              "div",
              { className: "row" },
              el("button", {
                type: "button",
                className: "btn small primary",
                textContent: "Choose a repository",
                onclick: () => {
                  close()
                  $("repobtn").click()
                },
              }),
              el("button", {
                type: "button",
                className: "btn small",
                textContent: "Copy invite message",
                onclick: (e) => copyText(message([]), e.currentTarget),
              }),
            ),
          ),
        )
        return
      }
      gh.replaceChildren(
        el(
          "section",
          { className: "sharepart" },
          el("h3", { textContent: "Invite developers on GitHub" }),
          el("label", {
            className: "fblabel",
            htmlFor: "sharepeople",
            textContent: "GitHub usernames",
          }),
          people,
          err,
          el("p", {
            className: "muted small",
            textContent: info.hasIssues
              ? `Opens a new issue in ${repo} that mentions them, with the link${current.pr ? ", the pull request" : ""} and the plan. You review it on GitHub before it's posted.`
              : `Issues are turned off in ${repo}, so copy the invite message and send it however your team talks.`,
          }),
          el("div", { className: "row" }, info.hasIssues ? issue : null, copyMsg),
        ),
        el(
          "section",
          { className: "sharepart" },
          el("h3", { textContent: `Give access to ${repo}` }),
          el("p", {
            className: "muted",
            textContent: info.admin
              ? "People need access to review the pull request. You're an admin, so you can add them."
              : `Only admins of ${repo} can add people. Ask one to add your reviewers, or share the canvas link.`,
          }),
          info.admin
            ? el(
                "div",
                { className: "row" },
                el("a", {
                  className: "btn small",
                  href: `${info.url}/settings/access`,
                  target: "_blank",
                  rel: "noopener",
                  textContent: "Manage access on GitHub",
                }),
              )
            : null,
        ),
      )
    })
  const sheet = el(
    "div",
    {
      className: "sheet sharesheet",
      role: "dialog",
      ariaModal: "true",
      ariaLabelledBy: "sharetitle",
    },
    el("h2", { id: "sharetitle", textContent: "Share with developers" }),
    el(
      "section",
      { className: "sharepart" },
      el("h3", { textContent: "Invite to the canvas" }),
      el("p", {
        className: "muted",
        textContent: built
          ? "A view-only link to this prototype. Anyone with it can open the screen Copilot built; it holds sample data only."
          : "A view-only link to this starter. Build it first to share the screen Copilot designs.",
      }),
      el(
        "div",
        { className: "sharelink" },
        el("input", {
          type: "text",
          readOnly: true,
          value: link,
          ariaLabel: "Prototype link",
          onfocus: (e) => e.target.select(),
        }),
        copyLink,
      ),
    ),
    gh,
    window.aicSharePart?.(current, built),
    el(
      "div",
      { className: "actions" },
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Done",
        onclick: close,
      }),
    ),
  )
  scrim.append(sheet)
  scrim.addEventListener("click", (e) => {
    if (e.target === scrim) close()
  })
  document.addEventListener("keydown", onKey)
  document.body.append(scrim)
  motion.enter(sheet, { from: 12 })
  copyLink.focus()
}

// ---------- The + menu: context pickers, attachments, Create and connected apps ----------
const CREATE_ASKS = {
  document:
    "Draft a one-page document for this prototype: the problem, who it's for, the core flow and open questions.",
  spreadsheet:
    "Make a table of realistic sample data for this prototype as CSV, with a header row and 10 rows.",
  presentation:
    "Outline a 5-slide review deck for this prototype: problem, users, the flow, what we built, what we need from reviewers.",
  markdown:
    "Write a README.md for this prototype: what it is, how to run it, what's simulated, and how to give feedback.",
}
function insertText(text) {
  const box = $("msg")
  box.focus()
  box.setRangeText(text, box.selectionStart, box.selectionEnd, "end")
  autosize()
}
let pickKind = null,
  pickTimer,
  pickSeq = 0,
  pickTrigger = false,
  pickItems = [],
  pickIndex = 0
function openPicker(kind, typed = false) {
  pickKind = kind
  pickTrigger = typed
  $("picker").hidden = false
  $("pickq").value = ""
  $("pickq").placeholder = {
    files: `Search files in ${currentRepo}`,
    issues: `Search issues and pull requests in ${currentRepo}`,
    sessions: "Search your sessions",
  }[kind]
  motion.enter($("picker"), { from: 6 })
  $("pickq").focus()
  loadPicks()
}
function closePicker(refocus = true) {
  $("picker").hidden = true
  pickKind = null
  if (refocus) $("msg").focus()
}
async function loadPicks() {
  const seq = ++pickSeq,
    q = $("pickq").value.trim(),
    kind = pickKind
  $("pickhint").textContent = "Loading…"
  let items = [],
    error = null
  if (kind === "sessions") {
    items = (await loadSessions())
      .filter((x) => (x.title || "Untitled").toLowerCase().includes(q.toLowerCase()))
      .slice(0, 30)
      .map((x) => ({
        label: x.title || "Untitled",
        detail: builtSessions().includes(x.id) ? "built" : "conversation",
      }))
  } else {
    const r = await fetch(
      `api/repo-context?kind=${kind}&repo=${encodeURIComponent(currentRepo)}&q=${encodeURIComponent(q)}`,
    )
      .then((x) => x.json())
      .catch(() => ({ items: [], error: "unavailable" }))
    items = r.items ?? []
    error = r.error
  }
  if (seq !== pickSeq || kind !== pickKind) return
  pickItems = items
  pickIndex = 0
  drawPicks()
  $("pickhint").textContent = error
    ? {
        "not-found":
          currentRepo === DEMO_REPO
            ? `${currentRepo} is the built-in example. Choose a real repository in the menu at the top left.`
            : `${currentRepo} isn't public, or doesn't exist.`,
        "rate-limited": "GitHub is rate-limiting searches. Try again in a minute.",
        "signed-out": "Sign in again to search GitHub.",
      }[error] || "GitHub didn't answer. Try again."
    : !items.length
      ? "Nothing matches."
      : kind === "sessions"
        ? "Links another session's brief for Copilot to read."
        : "Copilot sees the name and title only, not the code."
}
function drawPicks() {
  $("picklist").replaceChildren(
    ...pickItems.map((it, i) => {
      const li = el(
        "li",
        {
          role: "option",
          className: `pickitem${i === pickIndex ? " on" : ""}`,
          onclick: () => choosePick(i),
        },
        el("span", { textContent: it.label }),
        el("small", { className: "faint", textContent: it.detail }),
      )
      li.setAttribute("aria-selected", String(i === pickIndex))
      return li
    }),
  )
}
function pickKeys(e) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault()
    pickIndex =
      (pickIndex + (e.key === "ArrowDown" ? 1 : -1) + pickItems.length) %
      Math.max(1, pickItems.length)
    drawPicks()
    $("picklist").children[pickIndex]?.scrollIntoView({ block: "nearest" })
  } else if (e.key === "Enter") {
    e.preventDefault()
    if (pickItems.length) choosePick(pickIndex)
  } else if (e.key === "Escape") {
    e.preventDefault()
    e.stopPropagation()
    closePicker()
  }
}
function choosePick(i) {
  const it = pickItems[i],
    kind = pickKind
  closePicker(false)
  const box = $("msg")
  if (pickTrigger) {
    const at = box.selectionStart
    box.setSelectionRange(at - 1, at)
  } // replace the typed trigger
  insertText(
    `${{ files: "@", issues: "", sessions: "&" }[kind]}${kind === "sessions" ? `"${it.label}"` : it.label} `,
  )
}
// Local files go with the next message as text (up to 1,500 characters each); a folder goes as its list of files.
let attachments = []
const TEXTY = /\.(md|mdx|txt|csv|json|ya?ml|tsx?|jsx?|css|html|svg)$/i
async function attachFiles(files, folder) {
  if (!files.length) return
  if (folder) {
    const root = (files[0].webkitRelativePath || files[0].name).split("/")[0]
    const names = files
      .map((f) => f.webkitRelativePath || f.name)
      .filter((n) => !/(^|\/)(node_modules|\.git)\//.test(n))
      .slice(0, 80)
    attachments.push({
      name: `${root}/`,
      text: names.join("\n"),
      note: `${names.length} files`,
    })
  } else {
    for (const f of files.slice(0, 5)) {
      if (!TEXTY.test(f.name) || f.size > 200_000) {
        attachments.push({
          name: f.name,
          text: "",
          note: "not text, name only",
        })
        continue
      }
      const text = (await f.text()).slice(0, 1500)
      attachments.push({
        name: f.name,
        text,
        note: f.size > 1500 ? "first 1,500 characters" : `${f.size} bytes`,
      })
    }
  }
  attachments = attachments.slice(-6)
  drawAttachments()
  $("msg").focus()
}
function drawAttachments() {
  $("attachments").hidden = !attachments.length
  $("attachments").replaceChildren(
    ...attachments.map((a, i) =>
      el(
        "span",
        { className: "achip" },
        el("span", { textContent: a.name }),
        el("small", { className: "faint", textContent: a.note }),
        el("button", {
          type: "button",
          className: "x",
          ariaLabel: `Remove ${a.name}`,
          textContent: "×",
          onclick: () => {
            attachments.splice(i, 1)
            drawAttachments()
          },
        }),
      ),
    ),
  )
}
// Folds attachments into the message, keeping it under the 4,000-character limit.
function withAttachments(text) {
  if (!attachments.length) return text
  let out = text
  for (const a of attachments) {
    const block = a.text
      ? `\n\nAttached ${a.name}:\n\`\`\`\n${a.text}\n\`\`\``
      : `\n\nAttached ${a.name} (name only)`
    if (out.length + block.length > 3990) break
    out += block
  }
  attachments = []
  drawAttachments()
  return out
}
function openConnectedApps() {
  const back = document.activeElement
  const scrim = el("div", { className: "scrim" })
  const close = () => {
    scrim.remove()
    document.removeEventListener("keydown", onKey)
    back?.focus?.()
  }
  const onKey = (e) => {
    if (e.key === "Escape") close()
  }
  const row = (name, state, detail, on) =>
    el(
      "li",
      { className: "approw" },
      el("i", { className: `dot${on ? " on" : ""}` }),
      el(
        "div",
        {},
        el("b", { textContent: name }),
        el("small", { className: "faint", textContent: detail }),
      ),
      el("span", { className: "faint", textContent: state }),
    )
  const sheet = el(
    "div",
    {
      className: "sheet",
      role: "dialog",
      ariaModal: "true",
      ariaLabel: "Connected apps",
    },
    el("h2", { textContent: "Connected apps" }),
    el("p", {
      className: "muted",
      textContent: "What Copilot can use while it plans.",
    }),
    el(
      "ul",
      { className: "applist" },
      row(
        "GitHub",
        "Connected",
        `Signed in as @${window.__me?.login}. Public repositories, issues and pull requests, read only.`,
        true,
      ),
      row(
        "GitHub Copilot",
        agent() ? "Connected" : "Not set up",
        agent() === "local"
          ? "Local agent, on your computer."
          : "Cloud agent, on your own Copilot seat.",
        Boolean(agent()),
      ),
      row(
        "Other apps (Slack, Figma, Linear…)",
        "Not available",
        "Replica can't use other apps yet.",
        false,
      ),
    ),
    el(
      "div",
      { className: "actions" },
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Done",
        onclick: close,
      }),
    ),
  )
  scrim.append(sheet)
  scrim.addEventListener("click", (e) => {
    if (e.target === scrim) close()
  })
  document.addEventListener("keydown", onKey)
  document.body.append(scrim)
  motion.enter(sheet, { from: 12 })
}

// ---------- Analytics: 90 days of private activity events ----------
// Analytics tables share one column layout (event · number or item · time), so both line up.
const anCols = () =>
  el(
    "colgroup",
    {},
    el("col", {}),
    el("col", { className: "anmid" }),
    el("col", { className: "anwhen" }),
  )
const EVENT_LABELS = {
  figma_imported: "Imported from Figma",
  image_imported: "Imported an image",
  source_added: "Added a source",
  aicreatives_connected: "AI Creatives connected",
  aicreatives_applied: "AI Creatives kit applied",
  aicreatives_build_reported: "Build reported to AI Creatives",
  figma_template_changed: "Figma template changed by Copilot",
  prototype_registered: "Prototype started",
  plan_checked: "Plan checked",
  prototype_built: "Prototype built",
  pull_request_opened: "Pull request opened",
  spec_created: "Spec created",
  spec_drafted: "Spec drafted by Copilot",
  spec_forwarded: "Spec sent for review",
  prototype_forwarded: "Prototype forwarded",
  prototype_archived: "Prototype archived",
  prototype_deleted: "Prototype deleted",
  learning_run: "Learning run",
  learning_accepted: "Learning accepted",
  learning_rejected: "Learning rejected",
  memory_added: "Memory added",
  memory_saved: "Memory saved",
  memory_forgotten: "Memory forgotten",
  memory_suggestions: "Memories suggested",
}
let anData = null
async function renderAnalytics() {
  const r = await fetch("api/analytics").catch(() => null)
  anData = r?.ok ? await r.json() : null
  const body = $("anbody")
  if (!anData) {
    body.replaceChildren(
      el(
        "div",
        { className: "banner" },
        el("b", { textContent: "Analytics didn't load. " }),
        "Your events are still recorded. ",
        el("button", {
          type: "button",
          className: "btn small",
          textContent: "Try again",
          onclick: renderAnalytics,
        }),
      ),
    )
    return
  }
  const events = anData.events
  const count = (n) => events.filter((e) => e.n === n).length
  const tiles = [
    ["prototype_registered", "Prototypes started"],
    ["prototype_built", "Builds"],
    ["pull_request_opened", "Pull requests"],
    ["spec_created", "Specs created"],
  ]
  // Daily totals for the last 30 days (UTC), as a small bar chart with a text summary for screen readers.
  const days = [...Array(30)].map((_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86_400_000)
    return d.toISOString().slice(0, 10)
  })
  const perDay = days.map(
    (d) => events.filter((e) => new Date(e.at).toISOString().slice(0, 10) === d).length,
  )
  const max = Math.max(1, ...perDay)
  const total = perDay.reduce((x, y) => x + y, 0)
  const fmt = (d) =>
    new Date(d + "T00:00:00Z").toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    })
  const chart = el(
    "figure",
    { className: "anchart" },
    el(
      "div",
      {
        className: "anbars",
        role: "img",
        "aria-label": `Events per day over the last 30 days: ${total} in total, at most ${Math.max(...perDay)} in a day.`,
      },
      ...perDay.map((v, i) =>
        el("span", {
          className: v ? "bar" : "bar zero",
          style: `height:${v ? Math.max(4, (v / max) * 100) : 0}%`,
          title: `${fmt(days[i])}: ${v} event${v === 1 ? "" : "s"}`,
        }),
      ),
    ),
    el(
      "figcaption",
      { className: "anaxis" },
      el("span", { textContent: fmt(days[0]) }),
      el("span", {
        textContent: total
          ? `${total} event${total === 1 ? "" : "s"}`
          : "No events in the last 30 days",
      }),
      el("span", { textContent: fmt(days[29]) }),
    ),
  )
  const when = (t) =>
    new Date(t).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    })
  const objectLink = (e) => {
    if (!e.o) return el("span", { className: "faint", textContent: "—" })
    if (e.n.startsWith("spec_"))
      return el("a", {
        href: `#/docs/${e.o}`,
        textContent: `spec ${e.o.slice(0, 8)}`,
      })
    if (e.n.startsWith("learning_"))
      return el("a", {
        href: "#/learnings",
        textContent: `learning ${e.o.slice(0, 8)}`,
      })
    if (e.n === "memory_suggestions")
      return el("span", {
        className: "faint",
        textContent: `from ${e.o.slice(0, 8)}`,
      })
    if (e.n.startsWith("memory_"))
      return el("span", {
        className: "faint",
        textContent: `memory ${e.o.slice(0, 8)}`,
      })
    if (e.n === "prototype_deleted")
      return el("span", {
        className: "faint",
        textContent: `prototype ${e.o.slice(0, 8)}`,
      })
    return el("a", {
      href: `#/s/${e.o}`,
      textContent: `prototype ${e.o.slice(0, 8)}`,
    })
  }
  const byName = anData.names
    .map((n) => ({
      n,
      c: count(n),
      last: Math.max(0, ...events.filter((e) => e.n === n).map((e) => e.at)),
    }))
    .filter((x) => x.c)
    .sort((a, b) => b.c - a.c)
  body.replaceChildren(
    el(
      "div",
      { className: "antiles" },
      ...tiles.map(([n, label]) =>
        el(
          "div",
          { className: "antile" },
          el("b", { textContent: String(count(n)) }),
          el("span", { className: "muted small", textContent: label }),
        ),
      ),
    ),
    el(
      "section",
      { className: "ancard", "aria-labelledby": "anday" },
      el("h2", { id: "anday", textContent: "Activity, last 30 days" }),
      chart,
    ),
    el(
      "section",
      { className: "ancard", "aria-labelledby": "antypes" },
      el("h2", { id: "antypes", textContent: "Events, last 90 days" }),
      byName.length
        ? el(
            "table",
            { className: "antable" },
            anCols(),
            el(
              "thead",
              {},
              el(
                "tr",
                {},
                el("th", { scope: "col", textContent: "Event" }),
                el("th", {
                  scope: "col",
                  className: "num",
                  textContent: "Count",
                }),
                el("th", { scope: "col", textContent: "Last seen" }),
              ),
            ),
            el(
              "tbody",
              {},
              ...byName.map((x) =>
                el(
                  "tr",
                  {},
                  el(
                    "td",
                    {},
                    el("code", { textContent: x.n }),
                    " ",
                    el("span", {
                      className: "muted",
                      textContent: EVENT_LABELS[x.n] ?? "",
                    }),
                  ),
                  el("td", { className: "num", textContent: String(x.c) }),
                  el("td", {
                    className: "muted when",
                    textContent: when(x.last),
                  }),
                ),
              ),
            ),
          )
        : el("p", {
            className: "muted",
            textContent: "No events yet. Create a prototype and they'll appear here.",
          }),
    ),
    events.length ? recentEventsCard(events, when, objectLink) : "",
  )
}
// Recent events: newest first, a few at a time, or one day at a time, filtered by event type.
const RECENT_STEP = 10
function recentEventsCard(events, when, objectLink) {
  const dayKey = (at) => {
    const d = new Date(at)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }
  const dayLabel = (key) => {
    const [y, m, d] = key.split("-").map(Number)
    const date = new Date(y, m - 1, d)
    const today = dayKey(Date.now())
    const yesterday = dayKey(Date.now() - 86_400_000)
    return key === today
      ? "Today"
      : key === yesterday
        ? "Yesterday"
        : date.toLocaleDateString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
          })
  }
  const newest = [...events].sort((a, b) => b.at - a.at)
  let kind = "all"
  let day = "recent"
  let shown = RECENT_STEP
  const kindSel = el("select", { id: "anrkind", className: "noteselect" })
  const daySel = el("select", { id: "anrday", className: "noteselect" })
  const summary = el("p", {
    className: "muted small anrsummary",
    role: "status",
  })
  const body = el("tbody")
  const more = el("button", {
    type: "button",
    className: "btn small",
    hidden: true,
  })
  const fillSelects = () => {
    const ofKind = newest.filter((e) => kind === "all" || e.n === kind)
    const counts = new Map()
    for (const e of newest) counts.set(e.n, (counts.get(e.n) ?? 0) + 1)
    kindSel.replaceChildren(
      el("option", {
        value: "all",
        textContent: `All events · ${newest.length}`,
      }),
      ...[...counts]
        .sort((a, b) => b[1] - a[1])
        .map(([n, c]) =>
          el("option", {
            value: n,
            textContent: `${EVENT_LABELS[n] ?? n} · ${c}`,
          }),
        ),
    )
    kindSel.value = kind
    const days = new Map()
    for (const e of ofKind) days.set(dayKey(e.at), (days.get(dayKey(e.at)) ?? 0) + 1)
    if (day !== "recent" && !days.has(day)) day = "recent"
    daySel.replaceChildren(
      el("option", { value: "recent", textContent: "Most recent" }),
      ...[...days].map(([k, c]) =>
        el("option", { value: k, textContent: `${dayLabel(k)} · ${c}` }),
      ),
    )
    daySel.value = day
  }
  const draw = () => {
    fillSelects()
    const ofKind = newest.filter((e) => kind === "all" || e.n === kind)
    const list =
      day === "recent" ? ofKind.slice(0, shown) : ofKind.filter((e) => dayKey(e.at) === day)
    const rows = []
    let lastDay = ""
    for (const e of list) {
      const k = dayKey(e.at)
      if (day === "recent" && k !== lastDay) {
        lastDay = k
        rows.push(
          el(
            "tr",
            { className: "anday" },
            el("th", {
              scope: "rowgroup",
              colSpan: 3,
              textContent: dayLabel(k),
            }),
          ),
        )
      }
      rows.push(
        el(
          "tr",
          {},
          el("td", { textContent: EVENT_LABELS[e.n] ?? e.n }),
          el("td", {}, objectLink(e)),
          el(
            "td",
            { className: "muted when" },
            el("time", {
              dateTime: new Date(e.at).toISOString(),
              textContent: new Date(e.at).toLocaleTimeString(undefined, {
                timeStyle: "short",
              }),
              title: when(e.at),
            }),
          ),
        ),
      )
    }
    body.replaceChildren(...rows)
    const total = day === "recent" ? ofKind.length : list.length
    summary.textContent =
      day === "recent"
        ? `Showing the newest ${list.length} of ${total}`
        : `${list.length} event${list.length === 1 ? "" : "s"} on ${dayLabel(day)}`
    const left = day === "recent" ? ofKind.length - list.length : 0
    more.hidden = left <= 0
    more.textContent = `Show ${Math.min(25, left)} more`
  }
  kindSel.addEventListener("change", () => {
    kind = kindSel.value
    shown = RECENT_STEP
    draw()
  })
  daySel.addEventListener("change", () => {
    day = daySel.value
    shown = RECENT_STEP
    draw()
  })
  more.addEventListener("click", () => {
    shown += 25
    draw()
  })
  draw()
  return el(
    "section",
    { className: "ancard", "aria-labelledby": "anrecent" },
    el(
      "div",
      { className: "anrhead" },
      el("h2", { id: "anrecent", textContent: "Recent events" }),
      el(
        "div",
        {
          className: "anrfilters",
          role: "group",
          "aria-label": "Filter events",
        },
        el("label", {
          className: "sr",
          htmlFor: "anrkind",
          textContent: "Event type",
        }),
        kindSel,
        el("label", { className: "sr", htmlFor: "anrday", textContent: "Day" }),
        daySel,
      ),
    ),
    summary,
    el(
      "table",
      { className: "antable anrecent" },
      anCols(),
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          el("th", { scope: "col", textContent: "Event" }),
          el("th", { scope: "col", textContent: "Item" }),
          el("th", { scope: "col", textContent: "When" }),
        ),
      ),
      body,
    ),
    el("div", { className: "anrmore" }, more),
  )
}
function downloadEvents() {
  if (!anData) {
    toast("Analytics haven't loaded yet. Choose Try again first.")
    return
  }
  const blob = new Blob(
    [
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          retentionDays: anData.retentionDays,
          events: anData.events.map((e) => ({
            event: e.n,
            at: new Date(e.at).toISOString(),
            object: e.o,
          })),
        },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  )
  const a = el("a", {
    href: URL.createObjectURL(blob),
    download: `replica-events-${new Date().toISOString().slice(0, 10)}.json`,
  })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// ---------- Learnings: Copilot suggests, a person accepts, edits or rejects; accepted ones shape later builds ----------
let lnData = null,
  lnTab = "active",
  lnMetric = "analyzed",
  lnDay = null
const LN_ERRORS = {
  capped: "You've used your 20 Copilot asks this hour. Try again later.",
  "signed-out": "Sign in again to use Copilot.",
  "no-evidence":
    "There's nothing to learn from yet. Create a prototype and talk it through with Copilot first.",
  unreadable: "Copilot's answer didn't come through. Try again.",
  "local-offline":
    "Your Local agent isn't running. Start replica-local, or switch to the Cloud agent.",
  "local-timeout": "Your Local agent didn't answer in time. Try again.",
  "learning-busy": "A learning run is already in progress. Wait for it to finish.",
}
async function renderLearnings(fresh = true) {
  if (fresh || !lnData) {
    const r = await fetch("api/learnings").catch(() => null)
    lnData = r?.ok ? await r.json() : { learnings: [], activity: {} }
  }
  drawLearningGrid()
  drawLearningList()
}
function drawLearningGrid() {
  const year = new Date().getUTCFullYear()
  $("lnyear").textContent = `Daily runs in ${year} · UTC`
  document
    .querySelectorAll("#lnmetrics [data-m]")
    .forEach((b) => b.setAttribute("aria-selected", String(b.dataset.m === lnMetric)))
  const start = new Date(Date.UTC(year, 0, 1)),
    offset = start.getUTCDay()
  const total = Math.round((Date.UTC(year + 1, 0, 1) - start.getTime()) / 86_400_000)
  const values = Object.entries(lnData.activity)
    .filter(([d]) => d.startsWith(String(year)))
    .map(([, v]) => v[lnMetric] ?? 0)
  const max = Math.max(1, ...values)
  const today = new Date().toISOString().slice(0, 10)
  lnDay ??= today
  const level = (v) => (!v ? 0 : Math.min(4, Math.ceil((v / max) * 4)))
  const grid = el("div", {
    className: "lngrid",
    role: "group",
    "aria-label": `Learning activity in ${year}. Use the arrow keys to move between days.`,
  })
  const months = el("div", { className: "lnmonths", "aria-hidden": "true" })
  for (let m = 0; m < 12; m++) {
    const d = Math.round((Date.UTC(year, m, 1) - start.getTime()) / 86_400_000)
    const col = Math.floor((d + offset) / 7)
    months.append(
      el("span", {
        style: `grid-column:${col + 1}`,
        textContent: new Date(Date.UTC(year, m, 1)).toLocaleDateString(undefined, {
          month: "short",
          timeZone: "UTC",
        }),
      }),
    )
  }
  for (let i = 0; i < offset; i++)
    grid.append(el("span", { className: "lncell pad", "aria-hidden": "true" }))
  for (let i = 0; i < total; i++) {
    const key = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10)
    const v = lnData.activity[key]?.[lnMetric] ?? 0
    const cell = el("button", {
      type: "button",
      className: `lncell l${level(v)}${key === lnDay ? " sel" : ""}${key > today ? " future" : ""}`,
      title: `${key}: ${v}`,
      "aria-label": `${key}: ${v} ${lnMetric}`,
    })
    if (key <= today)
      cell.addEventListener("click", () => {
        lnDay = key
        drawLearningGrid()
      })
    else cell.disabled = true
    cell.tabIndex = key === lnDay ? 0 : -1
    cell.dataset.day = key
    grid.append(cell)
  }
  const days = el(
    "div",
    { className: "lndays", "aria-hidden": "true" },
    el("span"),
    el("span", { textContent: "Mon" }),
    el("span"),
    el("span", { textContent: "Wed" }),
    el("span"),
    el("span", { textContent: "Fri" }),
    el("span"),
  )
  const legend = el(
    "div",
    { className: "lnlegend", "aria-hidden": "true" },
    "Less",
    ...[0, 1, 2, 3, 4].map((l) => el("span", { className: `lncell l${l}` })),
    "More",
  )
  grid.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = new Date(Date.parse(lnDay) + step * 86_400_000).toISOString().slice(0, 10)
    if (next > today || !grid.querySelector(`[data-day="${next}"]`)) return
    lnDay = next
    drawLearningGrid()
    $("lngrid").querySelector(`[data-day="${next}"]`)?.focus()
  })
  // The cells are small; a date field is the same control at a comfortable size (WCAG 2.5.8 equivalent).
  const pick = el("input", {
    type: "date",
    className: "lndate",
    value: lnDay,
    max: today,
    "aria-label": "Show a day",
  })
  pick.addEventListener("change", () => {
    if (pick.value && pick.value <= today) {
      lnDay = pick.value
      drawLearningGrid()
    }
  })
  $("lngrid").replaceChildren(
    months,
    el("div", { className: "lngridrow" }, days, grid),
    el("div", { className: "lnfoot" }, legend, pick),
  )
  const d = lnData.activity[lnDay] ?? {
    analyzed: 0,
    categorized: 0,
    suggestions: 0,
    runs: 0,
  }
  $("lnday").replaceChildren(
    el(
      "div",
      {},
      el("b", {
        textContent: new Date(lnDay + "T00:00:00Z").toLocaleDateString(undefined, {
          dateStyle: "long",
          timeZone: "UTC",
        }),
      }),
      el("span", {
        className: "muted",
        textContent: d.runs
          ? `${d.runs} learning run${d.runs === 1 ? "" : "s"}`
          : "No learning run",
      }),
    ),
    ...[
      ["analyzed", "Requests analyzed"],
      ["categorized", "Requests categorized"],
      ["suggestions", "Suggestions"],
    ].map(([k, label]) =>
      el(
        "div",
        { className: "lnstat" },
        el("b", { textContent: String(d[k] ?? 0) }),
        el("span", { className: "muted small", textContent: label }),
      ),
    ),
  )
}
function drawLearningList() {
  const q = $("lnsearch").value.trim().toLowerCase()
  const all = lnData.learnings
  document.querySelectorAll("#lntabs [data-s]").forEach((b) => {
    const n = all.filter((l) => l.status === b.dataset.s).length
    b.setAttribute("aria-selected", String(b.dataset.s === lnTab))
    b.replaceChildren(
      b.dataset.s[0].toUpperCase() + b.dataset.s.slice(1),
      el("span", { className: "count", textContent: String(n) }),
    )
  })
  const shown = all.filter(
    (l) => l.status === lnTab && `${l.title} ${l.guidance} ${l.theme}`.toLowerCase().includes(q),
  )
  const empty = {
    suggested: [
      "No suggestions waiting",
      "Choose Find learnings now to have Copilot read your recent requests.",
    ],
    active: [
      "No active learnings",
      "Accept a suggestion to share it with Copilot and your agents.",
    ],
    rejected: ["Nothing rejected", "Rejected suggestions wait here in case you change your mind."],
  }[lnTab]
  if (!shown.length) {
    $("lnlist").replaceChildren(
      el(
        "li",
        { className: "lnempty" },
        el("b", {
          textContent: q ? "No learnings match that search" : empty[0],
        }),
        el("span", {
          className: "muted",
          textContent: q ? "Try other words." : empty[1],
        }),
      ),
    )
    return
  }
  const set = async (l, body) => {
    const r = await fetch(`api/learnings/${l.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null)
    if (!r?.ok) {
      toast("That didn't save. Try again.")
      return false
    }
    Object.assign(l, await r.json())
    drawLearningList()
    return true
  }
  const edit = (l, item) => {
    const title = el("input", {
      type: "text",
      maxLength: 80,
      value: l.title,
      "aria-label": "Learning title",
    })
    const guidance = el("textarea", {
      rows: 3,
      maxLength: 280,
      value: l.guidance,
      "aria-label": "Guidance",
    })
    item.replaceChildren(
      el(
        "div",
        { className: "lnedit" },
        title,
        guidance,
        el(
          "div",
          { className: "actions" },
          el("button", {
            type: "button",
            className: "btn small",
            textContent: "Cancel",
            onclick: drawLearningList,
          }),
          el("button", {
            type: "button",
            className: "btn small primary",
            textContent: l.status === "suggested" ? "Save and accept" : "Save",
            onclick: () =>
              set(l, {
                title: title.value,
                guidance: guidance.value,
                ...(l.status === "suggested" ? { status: "active" } : {}),
              }),
          }),
        ),
      ),
    )
    title.focus()
  }
  $("lnlist").replaceChildren(
    ...shown.map((l) => {
      const item = el("li", { className: "lnitem" })
      // Accepting also saves the learning as a memory for the current repository, unless this is unticked.
      const memBox = el("input", { type: "checkbox", checked: true, id: `lnmem-${l.id}` })
      const memToggle = el(
        "label",
        { className: "lnmem small", htmlFor: `lnmem-${l.id}` },
        memBox,
        el("span", {}, "Also save to memories for ", el("code", { textContent: currentRepo })),
      )
      item.append(
        el(
          "div",
          { className: "lnmain" },
          el(
            "div",
            { className: "lnhead" },
            el("b", { textContent: l.title }),
            el("span", {
              className: `lntheme t-${l.theme.toLowerCase()}`,
              textContent: l.theme,
            }),
          ),
          el("p", { textContent: l.guidance }),
          el(
            "p",
            { className: "muted small" },
            `From ${l.sources.length} conversation${l.sources.length === 1 ? "" : "s"}: `,
            ...l.sources.slice(0, 3).flatMap((s, i) => [
              i ? ", " : "",
              el("a", {
                href: `#/s/${s.session}`,
                textContent: s.title || "Untitled",
              }),
            ]),
            l.sources.length > 3 ? ` and ${l.sources.length - 3} more` : "",
          ),
          l.status === "suggested" && currentRepo ? memToggle : null,
        ),
        el(
          "div",
          { className: "lnactions" },
          l.status === "suggested"
            ? el("button", {
                type: "button",
                className: "btn small primary",
                textContent: "Accept",
                onclick: async () => {
                  const remember = memBox.checked && currentRepo
                  if (!(await set(l, { status: "active" })) || !remember) return
                  const text =
                    l.guidance.length > 200
                      ? `${l.guidance.slice(0, 197).replace(/\s+\S*$/, "")}…`
                      : l.guidance
                  const out = await memApi("api/memories", {
                    repo: currentRepo,
                    text,
                    topics: [l.theme],
                  })
                  if (!out?.error) {
                    memData.unshift(out)
                    refreshMemoryViews()
                  }
                  toast(
                    out?.error
                      ? "Accepted, but the memory didn't save. Add it in Memories."
                      : `Accepted and saved to memories for ${currentRepo}`,
                  )
                },
              })
            : null,
          el("button", {
            type: "button",
            className: "btn small",
            textContent: "Edit",
            onclick: () => edit(l, item),
          }),
          l.status !== "rejected"
            ? el("button", {
                type: "button",
                className: "btn small",
                textContent: l.status === "active" ? "Retire" : "Reject",
                onclick: () => set(l, { status: "rejected" }),
              })
            : null,
          l.status === "rejected"
            ? el("button", {
                type: "button",
                className: "btn small",
                textContent: "Restore",
                onclick: () => set(l, { status: "suggested" }),
              })
            : null,
          l.status === "rejected"
            ? el("button", {
                type: "button",
                className: "btn small danger",
                textContent: "Delete",
                onclick: async () => {
                  if (
                    !(await confirmDialog({
                      title: `Delete “${l.title}”?`,
                      body: "A later learning run may suggest it again. To keep it out, leave it rejected instead.",
                      confirmLabel: "Delete learning",
                    }))
                  )
                    return
                  await fetch(`api/learnings/${l.id}/delete`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: "{}",
                  })
                  lnData.learnings = lnData.learnings.filter((x) => x.id !== l.id)
                  drawLearningList()
                },
              })
            : null,
        ),
      )
      return item
    }),
  )
}
async function runLearnings() {
  if (busy) return
  if (!agent() && !(await connect())) return
  if (
    !(await confirmDialog({
      title: "Find learnings now?",
      body: "Copilot will read your requests from recent prototypes. This uses one Copilot ask, and nothing it suggests is used until you accept it.",
      confirmLabel: "Confirm and run",
      closeLabel: "Close run confirmation",
      tone: "primary",
    }))
  )
    return
  const button = $("lnrun"),
    status = $("lnstatus")
  button.disabled = true
  button.textContent = "Copilot is reading…"
  status.textContent = "Copilot is reading your recent requests. This takes up to a minute."
  try {
    const r = await fetch("api/learnings/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }).catch(() => null)
    const body = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok) {
      status.textContent =
        LN_ERRORS[body.error] ?? "Copilot couldn't look for learnings just now. Try again."
      return
    }
    lnData = { learnings: body.learnings, activity: body.activity }
    lnDay = new Date().toISOString().slice(0, 10)
    if (body.added) lnTab = "suggested"
    status.textContent = body.added
      ? `Copilot read ${body.analyzed} requests and suggested ${body.added} learning${body.added === 1 ? "" : "s"}. Review them below.`
      : `Copilot read ${body.analyzed} requests and found nothing new to suggest.`
    renderLearnings(false)
  } finally {
    button.disabled = false
    button.textContent = "Find learnings now"
  }
}

// ---------- Create page ----------
let createTemplate = "default"
// Default templates this person archived. Null until loaded, so an archived one never flashes up. Prototypes already
// started from one still draw it: templateBy() reads the full list.
let archivedTemplates = null
async function loadArchivedTemplates() {
  const r = await fetch("api/templates/archived").catch(() => null)
  archivedTemplates = r?.ok ? ((await r.json()).archived ?? []) : []
  return !!r?.ok
}
async function changeArchivedTemplates(change) {
  const r = await fetch("api/templates/archived", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(change),
  }).catch(() => null)
  if (!r?.ok) return false
  archivedTemplates = (await r.json()).archived ?? []
  if (archivedTemplates.includes(createTemplate)) createTemplate = "default"
  return true
}
async function archiveTemplate(t) {
  const ok = await changeArchivedTemplates({ slug: t.slug, archived: true })
  toast(
    ok
      ? `Archived "${t.name}". Restore it in Settings, under Templates.`
      : "Couldn't archive it. Try again.",
  )
  if (!ok) return
  redrawCreate()
  $("tplsearch").focus()
}
// Settings, Templates: what's archived, with a way to bring back one or all.
async function renderTemplateSettings() {
  const ok = await loadArchivedTemplates()
  const list = TEMPLATES.filter((t) => archivedTemplates.includes(t.slug))
  $("tplrestoreall").hidden = !list.length
  $("tplarchived").replaceChildren(
    ...(list.length
      ? list.map((t) =>
          el(
            "li",
            { className: "token" },
            el("span", {}, el("b", { textContent: t.name }), el("small", { textContent: t.blurb })),
            el("button", {
              type: "button",
              className: "btn small",
              textContent: "Restore",
              "aria-label": `Restore ${t.name}`,
              onclick: () =>
                restoreTemplate({ slug: t.slug, archived: false }, `Restored "${t.name}"`),
            }),
          ),
        )
      : [
          el("li", {
            className: "faint",
            textContent: ok
              ? "Nothing archived. All default templates are on the Create page."
              : "Couldn't load your archived templates. Try again.",
          }),
        ]),
  )
}
async function restoreTemplate(change, done) {
  const ok = await changeArchivedTemplates(change)
  toast(ok ? done : "Couldn't restore it. Try again.")
  if (!ok) return
  await renderTemplateSettings()
  $("settplhead").focus()
}
const templateCount = (n) => `${n} ${n === 1 ? "template" : "templates"}`
// Create is also the app's opening page, where the address has no hash, so ask the page and not the address.
const redrawCreate = () => !$("v-create").hidden && renderCreate()
function renderCreate() {
  if (!archivedTemplates) {
    loadArchivedTemplates().then(() => redrawCreate())
    return
  }
  const q = $("tplsearch").value.trim().toLowerCase()
  const kept = TEMPLATES.filter((t) => !archivedTemplates.includes(t.slug))
  $("tplarchivedlink").hidden = !archivedTemplates.length
  $("tplarchivedlink").textContent = `${archivedTemplates.length} archived`
  const shown = kept.filter((t) => `${t.name} ${t.blurb} ${t.uses}`.toLowerCase().includes(q))
  $("tplcount").textContent = templateCount(shown.length)
  $("tplgrid").replaceChildren(
    ...shown.map((t) => {
      const card = el(
        "a",
        { className: "card", href: `#/t/${t.slug}` },
        thumbFor(t),
        el("strong", { textContent: t.name }),
        el("small", { textContent: t.blurb }),
      )
      const archive = el("button", {
        type: "button",
        className: "iconbtn figmadel tplarchive",
        "aria-label": `Archive template ${t.name}`,
        title: "Archive template",
        onclick: () => archiveTemplate(t),
      })
      archive.innerHTML = ARCHIVE_SVG
      return el("div", { className: "figmawrap" }, card, archive)
    }),
  )
  if (!shown.length)
    $("tplgrid").append(
      el(
        "div",
        { className: "tplempty" },
        el("p", {
          className: "faint",
          textContent: kept.length
            ? "No templates match your search."
            : "You've archived all the default templates.",
        }),
        kept.length
          ? null
          : el("button", {
              type: "button",
              className: "btn",
              textContent: "Restore all default templates",
              onclick: async () => {
                const ok = await changeArchivedTemplates({ restoreAll: true })
                toast(ok ? "All default templates restored" : "Couldn't restore them. Try again.")
                if (!ok) return
                redrawCreate()
                $("tplsearch").focus()
              },
            }),
      ),
    )
  // Team templates applied from AI Creatives lead the grid (aicreatives.js).
  const team = window.aicCreateCards?.(q) ?? 0
  if (team) $("tplcount").textContent = templateCount(shown.length + team)
  // Frames imported from Figma as templates lead the grid, marked with the Figma logo.
  fetch("api/figma/templates")
    .then((r) => (r.ok ? r.json() : { templates: [] }))
    .then(({ templates }) => {
      const mine = (templates ?? []).filter((t) => `${t.name} figma`.toLowerCase().includes(q))
      $("tplgrid")
        .querySelectorAll(".figmacard")
        .forEach((n) => n.remove())
      if (!mine.length) return
      $("tplgrid").querySelector(".tplempty")?.remove()
      backfillFigmaOutlines(mine, () => redrawCreate())
      $("tplcount").textContent = templateCount(shown.length + mine.length + team)
      $("tplgrid").prepend(
        ...mine.map((t) => {
          // The card is one button; Delete sits beside it (a button can't hold another button).
          const del = el("button", {
            type: "button",
            className: "iconbtn figmadel",
            "aria-label": `Delete template ${t.name}`,
            title: "Delete template",
            onclick: () => deleteFigmaTemplate(t, () => redrawCreate()),
          })
          del.innerHTML = TRASH_SVG
          return el(
            "div",
            { className: "figmacard figmawrap" },
            el(
              "button",
              {
                type: "button",
                className: "card figmacard",
                onclick: () => startFromFigma(t),
              },
              figmaOutlineThumb(t),
              el("strong", { textContent: t.name }),
              el("small", {
                textContent: t.description || "Create a prototype from this frame.",
              }),
              figmaTag(t),
            ),
            del,
          )
        }),
      )
    })
    .catch(() => {})
  // A verb like the buttons beside it; once a template is picked, the button names it.
  $("tplname").textContent =
    createTemplate === "default" ? "Use a template" : `Template: ${templateBy(createTemplate).name}`
  $("tplmenu").replaceChildren(
    el("div", { className: "poph", textContent: "Template" }),
    ...kept.map((t) => {
      const item = el("button", {
        type: "button",
        className: "mi",
        role: "menuitemradio",
        textContent: t.name,
        onclick: () => {
          createTemplate = t.slug
          popover("tplmenu", false)
          renderCreate()
        },
      })
      item.setAttribute("aria-checked", String(t.slug === createTemplate))
      return item
    }),
    el("hr", { role: "separator" }),
    el("button", {
      type: "button",
      className: "mi",
      role: "menuitem",
      textContent: "Browse all templates",
      onclick: () => {
        popover("tplmenu", false)
        $("tplgrid").scrollIntoView({ block: "start" })
        $("tplsearch").focus()
      },
    }),
    el("button", {
      type: "button",
      className: "mi",
      role: "menuitem",
      textContent: "Add a source…",
      onclick: () => {
        popover("tplmenu", false)
        openAddSource()
      },
    }),
  )
}
async function createSubmit(event) {
  event.preventDefault()
  const text = $("createmsg").value.trim()
  if (!text) return
  if (!agent() && !(await connect())) return
  $("createmsg").value = ""
  newSession(createTemplate)
  if (pendingFigma) {
    current.figma = pendingFigma
    setPendingFigma(null)
  }
  routeMarks("prototypes")
  history.pushState(null, "", `#/t/${createTemplate}`)
  show("v-session")
  $("msg").value = text
  $("composer").requestSubmit()
}

// ---------- Documents: PRDs and uploaded documents, saved with your projects ----------
const PRD = window.REPLICA_PRD || []
let doc = null,
  docTimer = null,
  pendingDocSave = null,
  docSaving = Promise.resolve(true)
// A spec's own sections: the template's, minus removed ones, under the names the person gave them.
const secTitle = (d, p) => d.names?.[p.key] || p.title
const docSections = (d) => PRD.filter((p) => !d.removed?.includes(p.key))
async function docApi(path, body) {
  const r = await fetch(
    path,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  ).catch(() => null)
  return {
    ok: Boolean(r?.ok),
    status: r?.status ?? 0,
    body: r ? await r.json().catch(() => ({})) : {},
  }
}
const DOC_ERRORS = {
  capped: "You've used your 20 Copilot asks this hour. Try again later.",
  "signed-out": "Sign in again to use Copilot.",
  unreadable: "Copilot's draft didn't come through. Try again.",
  "bad-doc": "That spec couldn't be saved. You can keep up to 50.",
  "stale-draft": "This section changed while Copilot was writing. Your edits were kept. Try again.",
}
function docError(text) {
  $("docerr").textContent = text
  $("docerr").hidden = !text
}

// Specifications: grouped by project, active or archived, each one can go to a teammate for review.
let specBox = "active"
function specReview(d, after) {
  forwardDialog({
    heading: "Forward for review",
    lede: `"${d.title}". They get the spec's sections to read and can save a copy (not your notes or uploaded text).`,
    action: "Send for review",
    self: "is you.",
    send: (to, message) => ({
      url: `api/docs/${d.id}/review`,
      body: { to, message },
    }),
    done: (to) => `Sent to @${to} for review`,
    after,
  })
}
function specProject(d, projects, after) {
  const input = el("input", {
    type: "text",
    id: "specproj",
    maxLength: 60,
    value: d.project ?? "",
    placeholder: "e.g. Checkout redesign",
    autocomplete: "off",
  })
  input.setAttribute("list", "specprojlist")
  const dialog = el(
    "dialog",
    { className: "sheet fwdsheet", "aria-labelledby": "specprojtitle" },
    el("h2", { id: "specprojtitle", textContent: "Group into a project" }),
    el("p", {
      className: "muted",
      textContent: `"${d.title}". Pick an existing project or type a new name. Leave it empty to ungroup.`,
    }),
    el("label", {
      className: "fblabel",
      htmlFor: "specproj",
      textContent: "Project",
    }),
    input,
    el("datalist", { id: "specprojlist" }, ...projects.map((p) => el("option", { value: p }))),
    el(
      "div",
      { className: "actions" },
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Cancel",
        onclick: () => dialog.close(),
      }),
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Save",
        onclick: async () => {
          await docApi(`api/docs/${d.id}`, { project: input.value })
          dialog.close()
          after()
        },
      }),
    ),
  )
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  input.focus()
}
async function renderDocs() {
  const { ok, body } = await docApi("api/docs")
  const list = $("doclist")
  document
    .querySelectorAll("#spectabs [data-box]")
    .forEach((b) => b.setAttribute("aria-selected", String(b.dataset.box === specBox)))
  if (!ok) {
    list.replaceChildren(
      el("li", {
        className: "faint",
        textContent: "Couldn't load your specs.",
      }),
    )
    return
  }
  const when = (t) =>
    new Date(t).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    })
  const shown = body.docs.filter((d) => (specBox === "archived" ? d.archived : !d.archived))
  const projects = [...new Set(body.docs.map((d) => d.project).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  )
  const archivedCount = body.docs.filter((d) => d.archived).length
  $("spectabs").querySelector('[data-box="archived"]').textContent = archivedCount
    ? `Archived (${archivedCount})`
    : "Archived"
  const row = (d) => {
    const sent = d.reviews?.length ? d.reviews[d.reviews.length - 1] : null
    return el(
      "li",
      { className: "docrow" },
      el(
        "a",
        { className: "docname", href: `#/docs/${d.id}` },
        el("b", { textContent: d.title }),
        el("small", {
          className: "faint",
          textContent: `${d.kind === "upload" ? "Uploaded spec" : "PRD"} · edited ${when(d.updatedAt)}${sent ? ` · sent to @${sent.to} for review` : ""}`,
        }),
      ),
      d.sessionId
        ? el("a", {
            className: "btn small",
            href: `#/s/${d.sessionId}`,
            textContent: "Open prototype",
          })
        : null,
      specBox === "active"
        ? el("button", {
            type: "button",
            className: "btn small",
            textContent: "Forward for review",
            onclick: () => specReview(d, renderDocs),
          })
        : null,
      specBox === "active"
        ? el("button", {
            type: "button",
            className: "btn small",
            textContent: "Suggest memories",
            title: `Copilot suggests lasting facts from this spec for ${currentRepo}`,
            onclick: () => suggestMemoriesFrom("spec", d.id, d.title),
          })
        : null,
      specBox === "active"
        ? el("button", {
            type: "button",
            className: "btn small",
            textContent: d.project ? "Move" : "Group",
            title: "Group into a project",
            onclick: () => specProject(d, projects, renderDocs),
          })
        : null,
      el("button", {
        type: "button",
        className: "btn small",
        textContent: d.archived ? "Restore" : "Archive",
        onclick: async () => {
          await docApi(`api/docs/${d.id}`, { archived: !d.archived })
          renderDocs()
        },
      }),
      d.archived
        ? el("button", {
            type: "button",
            className: "btn small danger",
            textContent: "Delete",
            onclick: async () => {
              if (
                !(await confirmDialog({
                  title: `Delete “${d.title}”?`,
                  body: "This can't be undone.",
                  confirmLabel: "Delete spec",
                }))
              )
                return
              await docApi(`api/docs/${d.id}/delete`, {})
              renderDocs()
            },
          })
        : null,
    )
  }
  if (!shown.length) {
    list.replaceChildren(
      el("li", {
        className: "emptynote",
        textContent:
          specBox === "archived"
            ? "Nothing archived."
            : "No specs yet. Create one from the PRD template, or upload one you already have.",
      }),
    )
    return
  }
  const groups = new Map()
  for (const d of shown) {
    const k = d.project || ""
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(d)
  }
  const order = [...groups.keys()].sort((a, b) =>
    a === "" ? 1 : b === "" ? -1 : a.localeCompare(b),
  )
  list.replaceChildren(
    ...order.map((k) =>
      el(
        "li",
        { className: "specgroup" },
        el(
          "h2",
          { className: "specgrouphead" },
          el("span", { textContent: k || "No project" }),
          el("span", {
            className: "faint",
            textContent: String(groups.get(k).length),
          }),
        ),
        el("ul", { className: "speclist" }, ...groups.get(k).map(row)),
      ),
    ),
  )
}

async function createDoc(fields) {
  const { ok, body } = await docApi("api/docs", fields)
  if (!ok) {
    toast(DOC_ERRORS[body.error] ?? "That spec couldn't be created.")
    return
  }
  location.hash = `#/docs/${body.id}`
}

// An uploaded document's headings are matched to the PRD template; everything stays in the notes too.
const PRD_ALIASES = {
  nongoals: ["non-goal", "non goal", "nongoal", "out of scope"],
  overview: ["overview", "summary", "introduction", "background", "tl;dr"],
  problem: ["problem", "pain", "opportunity"],
  users: ["user", "persona", "audience", "customer", "who"],
  goals: ["goal", "metric", "success", "kpi", "objective", "outcome"],
  requirements: ["requirement", "feature", "scope", "must", "functional"],
  experience: ["experience", "ux", "flow", "journey", "design", "screens"],
  content: ["content", "copy", "tone", "voice", "language"],
  risks: ["risk", "question", "assumption", "dependenc", "unknown"],
}
function sectionsFromMarkdown(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n")
  let title = "",
    key = null
  const sections = {}
  for (const line of lines) {
    const h = /^(#{1,3})\s+(.+?)\s*#*$/.exec(line)
    if (h && h[1] === "#" && !title) {
      title = h[2]
      continue
    }
    if (h) {
      const name = h[2].toLowerCase()
      key =
        Object.keys(PRD_ALIASES).find((k) => PRD_ALIASES[k].some((a) => name.includes(a))) ?? null
      continue
    }
    if (key) sections[key] = (sections[key] ?? "") + line + "\n"
  }
  for (const k of Object.keys(sections)) sections[k] = sections[k].trim().slice(0, 2000)
  return { title, sections }
}
async function uploadDoc(file) {
  if (!file) return
  if (file.size > 200_000) {
    toast(
      "That file is over 200 KB. Upload a shorter one, or paste the parts that matter into a new spec.",
    )
    return
  }
  if (!/\.(md|markdown|txt)$/i.test(file.name) && !/^text\//.test(file.type)) {
    toast(
      "Upload a Markdown (.md) or text (.txt) file. For Word or Google Docs, copy the text into a new spec.",
    )
    return
  }
  const text = await file.text()
  const { title, sections } = sectionsFromMarkdown(text)
  await createDoc({
    kind: "upload",
    title: title || file.name.replace(/\.[^.]+$/, ""),
    sections,
    source: text.slice(0, 8000),
    fileName: file.name,
  })
}

async function openDoc(id) {
  const routeAtStart = location.hash
  await flushDocSave()
  if (location.hash !== routeAtStart) return
  docError("")
  const { ok, body } = await docApi(`api/docs/${id}`)
  if (location.hash !== routeAtStart) return
  if (!ok) {
    location.hash = "#/docs"
    return
  }
  doc = body
  renderDocEditor()
}
function renderDocEditor() {
  $("doctitle").value = doc.title
  $("docproject").value = doc.project ?? ""
  docApi("api/docs").then(({ ok, body }) => {
    if (ok)
      $("docprojlist").replaceChildren(
        ...[...new Set(body.docs.map((d) => d.project).filter(Boolean))].map((p) =>
          el("option", { value: p }),
        ),
      )
  })
  $("docsource").value = doc.source ?? ""
  $("docsourcecount").textContent = doc.source
    ? `· ${doc.source.length.toLocaleString()} characters`
    : ""
  $("docsourcebox").open =
    Boolean(doc.source) && !Object.values(doc.sections ?? {}).some((v) => v.trim())
  $("doclinked").hidden = !doc.sessionId
  if (doc.sessionId)
    $("doclinked").replaceChildren(
      "Prototyped in ",
      el("a", {
        href: `#/s/${doc.sessionId}`,
        textContent: "this conversation",
      }),
      ". Its pull request includes this PRD.",
    )
  doc.names ??= {}
  doc.removed ??= []
  const removed = PRD.filter((p) => doc.removed.includes(p.key))
  $("docsections").replaceChildren(
    ...docSections(doc).map((p) => {
      const name = secTitle(doc, p)
      const area = el("textarea", {
        id: `docsec-${p.key}`,
        rows: 4,
        maxLength: 2000,
        value: doc.sections?.[p.key] ?? "",
        placeholder: p.hint,
      })
      area.addEventListener("input", () => {
        doc.sections[p.key] = area.value
        queueDocSave()
      })
      const heading = el("label", { htmlFor: `docsec-${p.key}` }, el("h2", { textContent: name }))
      const rename = () => {
        const input = el("input", {
          type: "text",
          className: "secname",
          maxLength: 60,
          value: name,
          "aria-label": `Rename "${name}"`,
        })
        let done = false
        const finish = (keep) => {
          if (done) return
          done = true
          const v = input.value.replace(/\s+/g, " ").trim()
          if (keep && v && v !== p.title) doc.names[p.key] = v
          else if (keep) delete doc.names[p.key]
          if (keep) saveDocNow()
          renderDocEditor()
          $(`docsec-${p.key}`)?.closest(".docsec")?.querySelector(".secrename")?.focus()
        }
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            finish(true)
          }
          if (e.key === "Escape") finish(false)
        })
        input.addEventListener("blur", () => finish(true))
        heading.replaceWith(input)
        input.select()
      }
      return el(
        "section",
        { className: "docsec" },
        el(
          "div",
          { className: "docsechead" },
          heading,
          el(
            "span",
            { className: "secactions" },
            el("button", {
              type: "button",
              className: "btn small secrename",
              textContent: "Rename",
              title: `Rename "${name}"`,
              onclick: rename,
            }),
            el("button", {
              type: "button",
              className: "btn small",
              textContent: "Remove",
              title: `Remove "${name}" from this spec (you can restore it)`,
              onclick: () => {
                doc.removed = [...doc.removed, p.key]
                saveDocNow()
                renderDocEditor()
                toast(`Removed "${name}". Restore it at the bottom of the spec.`)
              },
            }),
            el("button", {
              type: "button",
              className: "btn small",
              textContent: "Ask Copilot",
              title: `Copilot writes or improves "${name}"`,
              onclick: () => draftDoc(p.key),
            }),
          ),
        ),
        el("p", { className: "muted small", textContent: p.hint }),
        area,
      )
    }),
    ...(removed.length
      ? [
          el(
            "p",
            { className: "secremoved muted small" },
            "Removed sections: ",
            ...removed.map((p) =>
              el("button", {
                type: "button",
                className: "btn small",
                textContent: `Restore "${secTitle(doc, p)}"`,
                onclick: () => {
                  doc.removed = doc.removed.filter((k) => k !== p.key)
                  saveDocNow()
                  renderDocEditor()
                  $(`docsec-${p.key}`)?.focus()
                },
              }),
            ),
          ),
        ]
      : []),
  )
  $("docstatus").textContent =
    `Saved ${new Date(doc.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
}
function captureDocSave() {
  if (!doc) return null
  return {
    target: doc,
    payload: structuredClone({
      title: $("doctitle").value,
      source: $("docsource").value,
      sections: doc.sections,
      names: doc.names ?? {},
      removed: doc.removed ?? [],
    }),
  }
}
function queueDocSave() {
  $("docstatus").textContent = "Editing…"
  clearTimeout(docTimer)
  pendingDocSave = captureDocSave()
  docTimer = setTimeout(flushDocSave, 700)
}
function flushDocSave() {
  clearTimeout(docTimer)
  const save = pendingDocSave
  pendingDocSave = null
  if (!save) return docSaving
  docSaving = docSaving
    .catch(() => false)
    .then(async () => {
      const { target, payload } = save
      const { ok, body } = await docApi(`api/docs/${target.id}`, payload)
      if (!ok) {
        if (doc === target)
          docError(DOC_ERRORS[body.error] ?? "Couldn't save. Your text is still here; try again.")
        else toast("A spec couldn't be saved. Open it again to retry.")
        return false
      }
      target.updatedAt = body.updatedAt
      if (doc === target && !pendingDocSave) {
        target.title = body.title
        $("docstatus").textContent =
          `Saved ${new Date(body.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
      }
      return true
    })
  return docSaving
}
async function saveDocNow() {
  if (!doc) return false
  if (pendingDocSave && pendingDocSave.target !== doc) await flushDocSave()
  pendingDocSave = captureDocSave()
  return flushDocSave()
}
async function draftDoc(only = null) {
  if (!doc || busy) return
  const target = doc
  const routeAtStart = location.hash
  if (!agent() && !(await connect())) return
  if (doc !== target || location.hash !== routeAtStart) return
  const empty = docSections(doc).filter((p) => !(doc.sections[p.key] ?? "").trim())
  if (!only && !empty.length) {
    docError("Every section has text. Use Ask Copilot on a section to improve it.")
    return
  }
  if (
    !only &&
    !$("docsource").value.trim() &&
    empty.length === docSections(doc).length &&
    !$("doctitle").value.trim()
  ) {
    docError("Give the spec a title, or add some notes, so Copilot has something to work from.")
    return
  }
  docError("")
  if (!(await saveDocNow()) || doc !== target || location.hash !== routeAtStart) return
  busy = true
  const buttons = document.querySelectorAll("#v-doc button, #v-doc textarea, #v-doc input")
  buttons.forEach((b) => {
    b.disabled = true
  })
  const title = only
    ? secTitle(doc, PRD.find((p) => p.key === only) ?? { key: only, title: only })
    : null
  $("docstatus").textContent = only
    ? `Copilot is writing "${title}"…`
    : `Copilot is drafting ${empty.length} section${empty.length === 1 ? "" : "s"}…`
  const targets = only ? [$(`docsec-${only}`)] : empty.map((p) => $(`docsec-${p.key}`))
  targets.forEach((t) => t?.classList.add("drafting"))
  try {
    const { ok, body } = await docApi(`api/docs/${target.id}/draft`, {
      only,
      lenses: lensesNow(),
    })
    if (doc !== target || location.hash !== routeAtStart) return
    if (!ok) {
      docError(DOC_ERRORS[body.error] ?? "Copilot couldn't draft that. Try again.")
      $("docstatus").textContent = ""
      return
    }
    doc = body
    renderDocEditor()
    const changed = only
      ? [only]
      : empty.map((p) => p.key).filter((k) => (doc.sections[k] ?? "").trim())
    changed.forEach((k) => motion.pop?.($(`docsec-${k}`)))
    $("docstatus").textContent =
      changed.length === 1
        ? "Copilot wrote 1 section. Review and edit it; it's saved."
        : `Copilot wrote ${changed.length} sections. Review and edit them; they're saved.`
  } finally {
    busy = false
    buttons.forEach((b) => {
      b.disabled = false
    })
    targets.forEach((t) => t?.classList.remove("drafting"))
  }
}
function docMarkdownClient(d) {
  const parts = docSections(d)
    .filter((p) => (d.sections?.[p.key] ?? "").trim())
    .map((p) => `## ${secTitle(d, p)}\n\n${d.sections[p.key].trim()}`)
  return `# ${d.title}\n\n${parts.join("\n\n")}\n`
}
// Prototype this: the PRD becomes the brief (the parts that shape a first screen, within the 4,000-character limit).
// The brief Copilot gets from a spec: its title and filled sections, up to 3,800 characters.
function specBrief(d) {
  const order = [
    "overview",
    "problem",
    "users",
    "goals",
    "requirements",
    "experience",
    "nongoals",
    "content",
  ]
  const parts = order
    .filter((k) => !d.removed?.includes(k))
    .map((k) => [
      secTitle(d, PRD.find((p) => p.key === k) ?? { key: k, title: k }),
      (d.sections?.[k] ?? "").trim(),
    ])
    .filter(([, t]) => t)
  if (!parts.length) return null
  let brief = `${d.title}\n`
  for (const [t, text] of parts) {
    const piece = `\n${t}: ${text}\n`
    if (brief.length + piece.length > 3800) {
      brief += `\n${t}: ${text.slice(0, Math.max(0, 3800 - brief.length - t.length - 4))}`
      break
    }
    brief += piece
  }
  return brief.trim()
}
async function prototypeFromSpec(d) {
  const brief = specBrief(d)
  if (!brief) return false
  if (!agent() && !(await connect())) return true
  newSession(createTemplate)
  current.docId = d.id
  routeMarks("prototypes")
  history.pushState(null, "", `#/t/${createTemplate}`)
  show("v-session")
  renderSession()
  $("msg").value = brief
  $("composer").requestSubmit()
  return true
}
async function prototypeFromDoc() {
  await saveDocNow()
  if (!(await prototypeFromSpec(doc))) docError("Write or draft at least one section first.")
}
// Import a spec on the Create page: one of your Specifications, or a file from your computer.
async function openImport() {
  const list = el(
    "ul",
    { className: "importlist", tabIndex: 0, "aria-label": "Your specs" },
    el("li", { className: "faint small", textContent: "Loading your specs…" }),
  )
  const err = el("p", { className: "kerr", role: "alert", hidden: true })
  const dialog = el(
    "dialog",
    {
      className: "sheet fwdsheet importsheet",
      "aria-labelledby": "importtitle",
    },
    el("h2", { id: "importtitle", textContent: "Upload a spec" }),
    el("h3", { className: "importhead", textContent: "From Specifications" }),
    el("p", {
      className: "muted small",
      textContent:
        "Copilot creates a prototype from the spec's sections, and the prototype stays linked to it.",
    }),
    list,
    err,
    el("h3", { className: "importhead", textContent: "From your computer" }),
    el("p", {
      className: "muted small",
      textContent:
        "A spec, PRD, brief or notes as .md or .txt, up to 200 KB. It's saved to Specifications.",
    }),
    el(
      "div",
      { className: "actions" },
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Cancel",
        onclick: () => dialog.close(),
      }),
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Choose a file…",
        onclick: () => {
          dialog.close()
          $("docfile").click()
        },
      }),
    ),
  )
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  const { ok, body } = await docApi("api/docs")
  const specs = ok ? body.docs.filter((d) => !d.archived) : []
  list.replaceChildren(
    ...(specs.length
      ? specs.map((d) =>
          el(
            "li",
            {},
            el(
              "button",
              {
                type: "button",
                className: "importspec",
                onclick: async (e) => {
                  e.currentTarget.disabled = true
                  const full = await docApi(`api/docs/${d.id}`)
                  if (!full.ok) {
                    err.textContent = "Couldn't open that spec. Try again."
                    err.hidden = false
                    e.currentTarget.disabled = false
                    return
                  }
                  dialog.close()
                  if (!(await prototypeFromSpec(full.body))) location.hash = `#/docs/${d.id}`
                },
              },
              el("b", { textContent: d.title }),
              el("small", {
                className: "faint",
                textContent: [d.project, d.kind === "upload" ? "Uploaded spec" : "PRD"]
                  .filter(Boolean)
                  .join(" · "),
              }),
            ),
          ),
        )
      : [
          el("li", {
            className: "faint small",
            textContent: ok ? "No specs yet. Choose a file below." : "Couldn't load your specs.",
          }),
        ]),
  )
}

// ---------- router: Replica's routes, one page ----------
// Look closer at the prototype: hide the conversation, or let the canvas take the whole window (Escape leaves).
function setChatHidden(on) {
  document.querySelector(".shell").classList.toggle("hide-chat", on)
  const b = $("chatbtn"),
    label = on ? "Show conversation" : "Hide conversation"
  b.setAttribute("aria-pressed", String(on))
  b.setAttribute("aria-label", label)
  b.title = label
}
function setCanvasFull(on) {
  const canvas = document.querySelector(".canvas")
  // The browser's own full screen: covers everything, and Escape leaves it. The class mirrors it for styling.
  if (on && !document.fullscreenElement) canvas.requestFullscreen?.().catch(() => {})
  if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
  syncFull()
}
function syncFull() {
  const on = document.fullscreenElement === document.querySelector(".canvas")
  document.querySelector(".shell").classList.toggle("canvas-full", on)
  const b = $("fullbtn"),
    label = on ? "Exit full screen" : "Full screen"
  b.setAttribute("aria-pressed", String(on))
  b.setAttribute("aria-label", label)
  b.title = label
}
function show(id) {
  if (id !== "v-welcome") window.stopWelcome?.()
  document.querySelectorAll("#page > .view").forEach((v) => {
    v.hidden = v.id !== id
  })
  // The theme hides only behind an open conversation; every other page keeps it, wherever you came from.
  document.querySelector(".shell").classList.toggle("on-session", id === "v-session")
  if (id !== "v-session") {
    setChatHidden(false)
    setCanvasFull(false)
  }
  const view = $(id)
  motion.enter(view, { from: 6 })
  view.querySelector("h1, .title")?.setAttribute("tabindex", "-1")
}
function routeMarks(name) {
  document
    .querySelectorAll(".sidebar .nav[data-route]")
    .forEach((a) => a.setAttribute("aria-current", a.dataset.route === name ? "page" : "false"))
}
async function route() {
  const [, head = "create", arg = ""] = location.hash.split("/")
  popover("repomenu", false)
  popover("accountmenu", false)
  if (head === "s" && /^[\w-]{8,64}$/.test(arg)) {
    routeMarks("prototypes")
    show("v-session")
    if (current?.id !== arg) await openSession(arg)
    return
  }
  if (head === "t") {
    routeMarks(arg === "welcome" ? "t" : "create")
    show("v-session")
    if (!current || current.messages.length || current.template !== arg)
      newSession(arg || "welcome")
    $("msg").focus()
    return
  }
  if (head === "welcome") {
    routeMarks("welcome")
    show("v-welcome")
    renderWelcome($("v-welcome"), {
      hidden: welcomeHidden(),
      onHide: () => {
        setWelcomeHidden(true)
        route()
      },
    })
    return
  }
  if (head === "figma" && /^[\w-]{8,64}$/.test(arg)) {
    routeMarks("prototypes")
    show("v-figma")
    return renderFigmaTemplate(arg)
  }
  if (head === "prototypes") {
    routeMarks("prototypes")
    show("v-prototypes")
    return renderPrototypes()
  }
  if (head === "docs") {
    routeMarks("docs")
    if (/^[\w-]{8,64}$/.test(arg)) {
      show("v-doc")
      return openDoc(arg)
    }
    show("v-docs")
    return renderDocs()
  }
  if (head === "notifications") {
    routeMarks("notifications")
    show("v-notifications")
    renderNotes()
    return
  }
  if (head === "analytics") {
    routeMarks("analytics")
    show("v-analytics")
    return renderAnalytics()
  }
  if (head === "learnings") {
    routeMarks("learnings")
    show("v-learnings")
    return renderLearnings()
  }
  if (head === "customize") {
    if (arg === "lenses") customKind = "lens"
    routeMarks("customize")
    show("v-customize")
    return renderCustom(true)
  }
  if (head === "settings") {
    // "apps" is Connected apps; "aicreatives" is its earlier address and still works.
    const section =
      arg === "apps"
        ? "aicreatives"
        : ["appearance", "templates", "agents", "aicreatives", "channels"].includes(arg)
          ? arg
          : "copilot"
    routeMarks("settings")
    show("v-settings")
    document
      .querySelectorAll(".snav[data-set]")
      .forEach((a) => a.setAttribute("aria-current", a.dataset.set === section ? "page" : "false"))
    ;["appearance", "templates", "copilot", "agents", "aicreatives", "channels"].forEach((k) => {
      $(`set-${k}`).hidden = k !== section
    })
    if (section === "channels") renderChannels()
    if (section === "templates") renderTemplateSettings()
    if (section === "agents") renderAgentAccess()
    if (section === "aicreatives") renderAicSettings()
    if (section === "copilot") renderAgentSettings()
    return
  }
  routeMarks("create")
  show("v-create")
  renderCreate()
  $("createmsg").focus()
}

// ---------- sidebar: repository menu, account menu, theme, collapse ----------
// ---------- Repository picker: your repositories, or any public one by name ----------
const REPO_KEY = "replica-poc-repo",
  DEMO_REPO = "github/prototype"
let currentRepo = DEMO_REPO
try {
  currentRepo = localStorage.getItem(REPO_KEY) || DEMO_REPO
} catch {}
const repoShort = () => currentRepo.split("/")[1] || "prototype"
function setRepo(name) {
  currentRepo = name
  try {
    name === DEMO_REPO ? localStorage.removeItem(REPO_KEY) : localStorage.setItem(REPO_KEY, name)
  } catch {}
  document.querySelectorAll("[data-repo]").forEach((n) => {
    n.textContent = name
  })
  document.querySelectorAll("[data-repo-title]").forEach((n) => {
    n.title = name
  })
  if (current) setPreview(previewState())
  memRepo = null
  memData = []
  loadMemories().then(refreshMemoryViews)
}
let repoCache = null,
  repoTimer,
  repoSeq = 0
async function loadRepos(q) {
  const seq = ++repoSeq,
    list = $("repolist")
  if (!q && repoCache) return drawRepos(repoCache)
  list.replaceChildren(
    el("p", {
      className: "repostate",
      textContent: q ? "Searching…" : "Loading your repositories…",
    }),
  )
  let data = { repos: [], error: "unavailable" }
  try {
    data = await (
      await fetch(`api/repos?q=${encodeURIComponent(q)}`, {
        credentials: "same-origin",
      })
    ).json()
  } catch {}
  if (seq !== repoSeq) return // a newer search already answered
  if (!q && !data.error) repoCache = data.repos
  drawRepos(data.repos, data.error, q)
}
function drawRepos(repos, error, q) {
  const names = [DEMO_REPO, ...repos.map((r) => r.name).filter((n) => n !== DEMO_REPO)]
  const shown = q ? repos.map((r) => r.name) : names
  const desc = new Map(repos.map((r) => [r.name, r.description]))
  const items = shown.map((name) => {
    const b = el(
      "button",
      { type: "button", className: "mi repoitem" },
      el("span", { className: "reponame", textContent: name }),
      desc.get(name) ? el("span", { className: "repodesc", textContent: desc.get(name) }) : null,
    )
    if (name === currentRepo) b.setAttribute("aria-current", "true")
    b.addEventListener("click", () => {
      setRepo(name)
      popover("repomenu", false)
      $("repobtn").focus()
    })
    return b
  })
  const note =
    error === "rate-limited"
      ? "GitHub is limiting searches for a minute. Try again shortly."
      : error
        ? "Couldn't reach GitHub. Showing the demo repository."
        : q && !items.length
          ? `No repositories named “${q}”.`
          : ""
  $("repolist").replaceChildren(
    ...items,
    note ? el("p", { className: "repostate", textContent: note }) : "",
  )
}
function popover(id, open) {
  const pop = $(id)
  const button = {
    repomenu: "repobtn",
    accountmenu: "accountbtn",
    tplmenu: "tplpick",
    specmenu: "specpick",
  }[id]
  pop.hidden = !open
  $(button).setAttribute("aria-expanded", String(open))
  if (id === "repomenu" && open) {
    $("reposearch").value = ""
    loadRepos("")
    requestAnimationFrame(() => $("reposearch").focus())
  }
  if (open) motion.enter(pop, { from: id === "accountmenu" ? 6 : -6 })
}
const THEME_KEY = "replica-poc-theme"
function setTheme(theme) {
  document.documentElement.dataset.colorMode = theme === "system" ? "auto" : theme
  if (theme === "system") document.documentElement.removeAttribute("data-theme")
  else document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {}
  document
    .querySelectorAll("[data-theme-pick]")
    .forEach((b) => b.setAttribute("aria-checked", String(b.dataset.themePick === theme)))
}
const WELCOME_KEY = "replica-poc-welcome-hidden"
function welcomeHidden() {
  try {
    return Boolean(localStorage.getItem(WELCOME_KEY))
  } catch {
    return false
  }
}
function setWelcomeHidden(on) {
  try {
    on ? localStorage.setItem(WELCOME_KEY, "1") : localStorage.removeItem(WELCOME_KEY)
  } catch {}
  $("welcomelink").hidden = on
}
function setCollapsed(on) {
  document.querySelector(".shell").classList.toggle("collapsed", on)
  $("collapse").setAttribute("aria-pressed", String(on))
  $("collapselabel").textContent = on ? "Expand sidebar" : "Collapse sidebar"
  $("collapse").setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar")
  try {
    localStorage.setItem("replica-poc-collapsed", on ? "1" : "")
  } catch {}
}

async function boot() {
  let meError = null
  const me = await fetch("api/me")
    .then(async (r) => {
      if (r.ok) return r.json()
      meError = (await r.json().catch(() => ({}))).error ?? null
      return null
    })
    .catch(() => null)
  if (!me) {
    const options = await fetch("auth/options")
      .then((r) => r.json())
      .catch(() => ({}))
    $("signin").hidden = !options.github
    $("devsignin").hidden = !options.dev
    const reason = new URLSearchParams(location.search).get("signin")
    if (!options.github && !options.dev) {
      $("signin-notice").textContent =
        "Sign-in isn't switched on yet. The site owner needs to connect a GitHub OAuth app."
      $("signin-notice").hidden = false
    } else if (!reason && meError === "session-ended") {
      $("signin-notice").textContent =
        "Your session ended: you were inactive for three minutes, or signed in on another browser or device. Sign in again."
      $("signin-notice").hidden = false
    } else if (reason) {
      $("signin-notice").textContent =
        reason === "idle"
          ? "You were signed out after three minutes without activity. Your work is saved. Sign in again."
          : reason === "not-invited"
            ? "This proof of concept is invite-only, and your GitHub account isn't on the list yet."
            : reason === "held"
              ? "Your account is on hold while we confirm it's yours. Nothing has been deleted; the site owner has been told."
              : "Sign-in didn't complete. Try again."
      $("signin-notice").hidden = false
    }
    $("signedout").hidden = false
    window.ditherBand?.($("signfield"), "signin")
    typeKicker()
    return
  }
  window.__me = me
  polish = window.createPolish({
    frame: $("preview"),
    viewport: document.querySelector(".viewport"),
    toolbar: document.querySelector(".urlbar"),
    session: () => current,
    me: () => window.__me,
    enabled: () => Boolean(current?.messages.length) && !busy,
    route: () =>
      current && isBuilt(current) ? "/" : `/templates/${templateBy(current?.template).slug}`,
    branch: () => (current ? branchName() : "copilot/prototype"),
    onFix: fixNotes,
    onChange: () => current && refreshBuild(),
  })
  $("login").textContent = me.name || `@${me.login}`
  $("app").hidden = false
  $("composer").addEventListener("submit", send)
  $("msg").addEventListener("input", autosize)
  $("msg").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      $("composer").requestSubmit()
    }
  })
  $("avatar").textContent = me.login.slice(0, 2).toUpperCase()
  // The + menu: @ # & drop their trigger into the message; everything else is outside this proof of concept.
  const plus = $("plus")
  const plusMenu = $("plusmenu")
  const setPlus = (open) => {
    plusMenu.hidden = !open
    plus.setAttribute("aria-expanded", String(open))
    if (open) motion.enter(plusMenu, { from: 6 })
  }
  plus.addEventListener("click", () => setPlus(plusMenu.hidden))
  plusMenu.addEventListener("click", (e) => {
    const item = e.target.closest("[data-pick], [data-create], [data-action]")
    if (!item) return
    setPlus(false)
    if (item.dataset.pick) return openPicker(item.dataset.pick)
    if (item.dataset.create) return insertText(CREATE_ASKS[item.dataset.create])
    if (item.dataset.action === "files") return $("attachfiles").click()
    if (item.dataset.action === "folder") return $("attachfolder").click()
    if (item.dataset.action === "apps") return openConnectedApps()
  })
  $("attachfiles").addEventListener("change", (e) => {
    attachFiles([...e.target.files], false)
    e.target.value = ""
  })
  $("attachfolder").addEventListener("change", (e) => {
    attachFiles([...e.target.files], true)
    e.target.value = ""
  })
  $("pickq").addEventListener("input", () => {
    clearTimeout(pickTimer)
    pickTimer = setTimeout(loadPicks, 300)
  })
  $("pickq").addEventListener("keydown", pickKeys)
  document.addEventListener("click", (e) => {
    if (!$("picker").hidden && !$("picker").contains(e.target) && !plusMenu.contains(e.target))
      closePicker()
  })
  // Typing @, # or & at the start of a word opens the same picker.
  $("msg").addEventListener("input", (e) => {
    const box = $("msg"),
      before = box.value.slice(0, box.selectionStart)
    const m = /(^|\s)([@#&])$/.exec(before)
    if (e.inputType === "insertText" && m)
      openPicker({ "@": "files", "#": "issues", "&": "sessions" }[m[2]], true)
  })
  document.addEventListener("click", (e) => {
    if (!plus.contains(e.target) && !plusMenu.contains(e.target)) setPlus(false)
  })
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !plusMenu.hidden) {
      setPlus(false)
      plus.focus()
    }
  })
  document
    .querySelectorAll('[aria-disabled="true"]')
    .forEach((b) => b.addEventListener("click", (e) => e.preventDefault()))
  $("build").addEventListener("click", build)
  $("morechanges").addEventListener("click", () => {
    current.prMore = true
    refreshBuild()
    $("msg").focus()
  })
  // Ready for PR: saved on the server against this build, then Create PR appears (still waiting on notes).
  const markReady = async () => {
    const r = await fetch(`api/sessions/${current.id}/meta`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ready: true, builtAt: current.builtAt }),
    }).catch(() => null)
    // A newer build landed since this one was shown: reload it so the person approves what they see.
    if (r?.status === 409) {
      toast("There's a newer build. Look it over, then choose Ready for PR again.")
      openSession(current.id)
      return false
    }
    if (!r?.ok) {
      toast("That didn't save. Try again.")
      return false
    }
    current.prReadyNow = true
    refreshBuild()
    return true
  }
  $("readypr").addEventListener("click", async () => {
    if (await markReady()) $("build").focus()
  })
  // The quieter way in, from Changes: marks this build ready and opens the pull request in one step.
  $("changespr").addEventListener("click", async () => {
    const ready = current.prReadyNow ?? (current.prReady && current.prReady === current.builtAt)
    if (!ready && !(await markReady())) return
    if (polish?.unresolved()) {
      toast("Resolve the improvement notes in Pick & polish first.")
      return
    }
    createPr()
  })
  $("sharebtn").addEventListener("click", openShare)
  $("copylink").addEventListener("click", () => copyText(shareLink(), $("copylink"), "Link copied"))
  // Copies Copilot's branch name. The real name lives in data-branch, so a second click during "Copied" can't lose it.
  let copiedTimer
  $("branch").addEventListener("click", async () => {
    const label = $("branchname"),
      name = label.dataset.branch || label.textContent
    label.dataset.branch = name
    let ok = true
    try {
      await navigator.clipboard.writeText(name)
    } catch {
      ok = false
    }
    label.textContent = ok ? "Copied" : name
    motion.pop?.($("branch"))
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      label.textContent = label.dataset.branch
    }, 1200)
  })
  ;["send", "build", "changeschip", "closechanges"].forEach((id) => motion.press($(id)))
  $("changeschip").addEventListener("click", () => setChanges(true))
  $("reposearch").addEventListener("input", () => {
    clearTimeout(repoTimer)
    const q = $("reposearch").value.trim()
    repoTimer = setTimeout(() => loadRepos(q), q ? 350 : 0)
  })
  $("reposearch").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      document.querySelector("#repolist .repoitem")?.focus()
    }
  })
  $("repolist").addEventListener("keydown", (e) => {
    const items = [...document.querySelectorAll("#repolist .repoitem")],
      i = items.indexOf(document.activeElement)
    if (e.key === "ArrowDown" && i < items.length - 1) {
      e.preventDefault()
      items[i + 1].focus()
    }
    if (e.key === "ArrowUp") {
      e.preventDefault()
      ;(i > 0 ? items[i - 1] : $("reposearch")).focus()
    }
  })
  setRepo(currentRepo)
  $("closechanges").addEventListener("click", () => setChanges(false))
  for (const [id, pop] of [
    ["repobtn", "repomenu"],
    ["accountbtn", "accountmenu"],
    ["tplpick", "tplmenu"],
    ["specpick", "specmenu"],
  ]) {
    $(id).addEventListener("click", (e) => {
      e.stopPropagation()
      popover(pop, $(pop).hidden)
    })
  }
  document.addEventListener("click", (e) => {
    for (const pop of ["repomenu", "accountmenu", "tplmenu", "specmenu"])
      if (!$(pop).hidden && !$(pop).contains(e.target)) popover(pop, false)
  })
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape")
      for (const pop of ["repomenu", "accountmenu", "tplmenu", "specmenu"])
        if (!$(pop).hidden) popover(pop, false)
  })
  document
    .querySelectorAll("[data-theme-pick]")
    .forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themePick)))
  let theme = "system"
  try {
    theme = localStorage.getItem(THEME_KEY) || "system"
  } catch {}
  setTheme(theme)
  window.ditherBand?.($("pagedither"), "edge")
  $("tabmemories").addEventListener("click", () => setCanvas("memories"))
  wireFeedback()
  $("memcount").textContent = String(memoryCount())
  $("collapse").addEventListener("click", () =>
    setCollapsed(!document.querySelector(".shell").classList.contains("collapsed")),
  )
  $("chatbtn").addEventListener("click", () =>
    setChatHidden(!document.querySelector(".shell").classList.contains("hide-chat")),
  )
  $("fullbtn").addEventListener("click", () => setCanvasFull(!document.fullscreenElement))
  document.addEventListener("fullscreenchange", syncFull)
  let collapsed = false
  try {
    collapsed = Boolean(localStorage.getItem("replica-poc-collapsed"))
  } catch {}
  setCollapsed(collapsed)
  setWelcomeHidden(welcomeHidden())
  followThread()
  loadNotes()
  $("createform").addEventListener("submit", createSubmit)
  document.querySelectorAll("#notetabs [data-box]").forEach((b) =>
    b.addEventListener("click", () => {
      noteBox = b.dataset.box
      drawNotes()
    }),
  )
  document.querySelectorAll("#spectabs [data-box]").forEach((b) =>
    b.addEventListener("click", () => {
      specBox = b.dataset.box
      renderDocs()
    }),
  )
  document.querySelectorAll("#prototabs [data-box]").forEach((b) =>
    b.addEventListener("click", () => {
      protoBox = b.dataset.box
      renderPrototypes()
    }),
  )
  $("andownload").addEventListener("click", downloadEvents)
  $("lnrun").addEventListener("click", runLearnings)
  $("lnsearch").addEventListener("input", drawLearningList)
  document.querySelectorAll("#lntabs [data-s]").forEach((b) =>
    b.addEventListener("click", () => {
      lnTab = b.dataset.s
      drawLearningList()
    }),
  )
  document.querySelectorAll("#lnmetrics [data-m]").forEach((b) =>
    b.addEventListener("click", () => {
      lnMetric = b.dataset.m
      drawLearningGrid()
    }),
  )
  $("docreview").addEventListener("click", async () => {
    await saveDocNow()
    specReview(doc, () => {})
  })
  $("docproject").addEventListener("change", async () => {
    doc.project = $("docproject").value
    await docApi(`api/docs/${doc.id}`, { project: doc.project })
    $("docstatus").textContent = doc.project ? `In ${doc.project}` : "Ungrouped"
  })
  $("notestidy").addEventListener("click", () => (noteTidy ? closeTidy() : startTidy()))
  $("notesread").addEventListener("click", () =>
    noteUpdate(
      noteData.notes
        .filter(
          (n) =>
            !n.archived &&
            !n.read &&
            (noteProject === "all" ||
              n.project?.id === noteProject ||
              (noteProject === "none" && !n.project)),
        )
        .map((n) => n.id),
      { read: true },
    ),
  )
  $("notesarchive").addEventListener("click", () =>
    noteUpdate(
      noteData.notes
        .filter(
          (n) =>
            !n.archived &&
            n.read &&
            (noteProject === "all" ||
              n.project?.id === noteProject ||
              (noteProject === "none" && !n.project)),
        )
        .map((n) => n.id),
      { archived: true },
    ),
  )
  $("specmenu").addEventListener("click", () => popover("specmenu", false), true)
  $("specmenu").addEventListener("keydown", (e) => {
    if (!["ArrowDown", "ArrowUp"].includes(e.key)) return
    e.preventDefault()
    const items = [...$("specmenu").querySelectorAll(".mi")]
    const i = items.indexOf(document.activeElement)
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus()
  })
  $("tplmenu").addEventListener("keydown", (e) => {
    if (e.key === "Escape") return $("tplpick").focus()
    if (!["ArrowDown", "ArrowUp"].includes(e.key)) return
    e.preventDefault()
    const items = [...$("tplmenu").querySelectorAll(".mi")]
    const i = items.indexOf(document.activeElement)
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus()
  })
  $("docupload").addEventListener("click", openImport)
  $("docsupload").addEventListener("click", () => $("docfile").click())
  $("docfile").addEventListener("change", (e) => {
    uploadDoc(e.target.files?.[0])
    e.target.value = ""
  })
  $("docnew").addEventListener("click", () => {
    const notes = $("createmsg").value.trim()
    createDoc({
      kind: "prd",
      title: notes ? notes.split(/\n|[.!?](\s|$)/)[0].slice(0, 80) : "Untitled spec",
      source: notes,
    })
  })
  $("docsnew").addEventListener("click", () =>
    createDoc({ kind: "prd", title: "Untitled spec", source: "" }),
  )
  $("doctitle").addEventListener("input", queueDocSave)
  $("docsource").addEventListener("input", () => {
    $("docsourcecount").textContent = `· ${$("docsource").value.length.toLocaleString()} characters`
    queueDocSave()
  })
  $("docdraft").addEventListener("click", () => draftDoc())
  $("docproto").addEventListener("click", prototypeFromDoc)
  $("docdownload").addEventListener("click", () => {
    const blob = new Blob(
      [docMarkdownClient({ ...doc, title: $("doctitle").value || doc.title })],
      { type: "text/markdown" },
    )
    const a = el("a", {
      href: URL.createObjectURL(blob),
      download: `${
        (doc.title || "prd")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "prd"
      }.md`,
    })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
  $("createmsg").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      $("createform").requestSubmit()
    }
  })
  $("tplsearch").addEventListener("input", renderCreate)
  $("tplrestoreall").addEventListener("click", () =>
    restoreTemplate({ restoreAll: true }, "All default templates restored"),
  )
  $("protosearch").addEventListener("input", renderPrototypes)
  window.addEventListener("hashchange", route)
  $("kadd").addEventListener("submit", addCustom)
  $("tabpreview").addEventListener("click", () => setChanges(false))
  $("viewpreview").addEventListener("click", () => {
    const on = document.querySelector(".shell").classList.toggle("show-canvas")
    $("viewpreview").setAttribute("aria-pressed", String(on))
  })
  document
    .querySelectorAll("#lenses input")
    .forEach((i) => i.addEventListener("change", updateLensLabel))
  // The first time someone opens the lens menu, introduce lenses; "How lenses work" brings the guide back.
  $("lenses").addEventListener("toggle", () => {
    let seen = false
    try {
      seen = localStorage.getItem(LENS_INTRO_KEY) === "1"
    } catch {}
    if ($("lenses").open && !seen) openLensIntro()
  })
  $("lensabout").addEventListener("click", openLensIntro)
  $("lensedit").addEventListener("click", () => {
    $("lenses").open = false
  })
  document.addEventListener("click", (e) => {
    if (!$("lenses").contains(e.target)) $("lenses").open = false
  })
  $("signout").addEventListener("click", async () => {
    await fetch("auth/logout", { method: "POST" })
    location.href = "./"
  })
  updateLensLabel()
  setAgent(agent())
  const legacy = location.hash.slice(1)
  if (/^[\w-]{8,64}$/.test(legacy)) history.replaceState(null, "", `#/s/${legacy}`)
  await route()
}
boot()

// A tab opened before a deploy keeps running the old code (hash routes never reload the page). Check the app's
// script for a new version when the tab regains focus (at most every 2 minutes) and offer a reload. Never forced:
// the person may be mid-message.
;(() => {
  let loadedTag = null,
    lastCheck = 0,
    shown = false
  const tag = async () => {
    try {
      const r = await fetch("app.js", { method: "HEAD", cache: "no-store" })
      return r.headers.get("etag") || r.headers.get("last-modified")
    } catch {
      return null
    }
  }
  tag().then((t) => {
    loadedTag = t
  })
  async function check() {
    if (shown || !loadedTag || Date.now() - lastCheck < 120_000) return
    lastCheck = Date.now()
    const now = await tag()
    if (!now || now === loadedTag) return
    shown = true
    const bar = el(
      "div",
      { className: "updatebar", role: "status" },
      el("span", {
        textContent: "Replica was updated. Reload to get the latest version.",
      }),
      el("button", {
        type: "button",
        className: "btn small primary",
        textContent: "Reload",
        onclick: () => location.reload(),
      }),
      el("button", {
        type: "button",
        className: "iconbtn",
        "aria-label": "Dismiss",
        onclick: () => bar.remove(),
      }),
    )
    bar.lastChild.innerHTML = X_ICON
    document.body.append(bar)
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check()
  })
  window.addEventListener("focus", check)
  setInterval(check, 300_000)
})()

// ---------- sign-out after inactivity ----------
// After three minutes without typing, clicking or scrolling (in any tab) and with nothing in progress, Replica asks
// whether to stay signed in and counts down 30 seconds. No answer signs the person out, and the server ends their
// Copilot container. The server applies its own limit to a closed tab (src/idle.ts).
;(() => {
  const LIMIT = 180_000,
    COUNTDOWN = 30,
    KEY = "replica-poc-active"
  let last = Date.now(),
    told = 0,
    pending = 0,
    ask = null
  const plain = window.fetch.bind(window)
  // Work the person started (a POST) counts as activity while it runs; background reads don't.
  window.fetch = (...args) => {
    if (args[1]?.method !== "POST") return plain(...args)
    pending++
    return plain(...args).finally(() => pending--)
  }
  const report = () => {
    told = Date.now()
    plain("api/active", { method: "POST" }).catch(() => {})
  }
  const seen = () => {
    try {
      return Math.max(last, Number(localStorage.getItem(KEY)) || 0)
    } catch {
      return last
    }
  }
  function mark() {
    const now = Date.now()
    if (now - last < 1000 && !ask) return
    last = now
    try {
      localStorage.setItem(KEY, String(now))
    } catch {}
    if (ask) report() // the server must hear at once: its own limit is close
  }
  for (const type of ["pointerdown", "keydown", "wheel", "touchstart"])
    addEventListener(type, mark, { capture: true, passive: true })
  async function signOut() {
    await plain("auth/logout", { method: "POST" }).catch(() => {})
    location.href = "./?signin=idle"
  }
  function show() {
    const count = el("p", { id: "idle-d", role: "timer", "aria-live": "off" })
    ask = el(
      "dialog",
      {
        className: "sheet confirmsheet",
        "aria-labelledby": "idle-t",
        "aria-describedby": "idle-d",
      },
      el(
        "header",
        { className: "confirmhead" },
        el("h2", { id: "idle-t", textContent: "Still there?" }),
      ),
      count,
      el(
        "div",
        { className: "confirmactions" },
        el("button", {
          type: "button",
          className: "btn",
          textContent: "Sign out now",
          onclick: signOut,
        }),
        el("button", {
          type: "button",
          className: "btn primary",
          textContent: "Keep me signed in",
          onclick: mark,
        }),
      ),
    )
    ask.count = count
    ask.addEventListener("cancel", (e) => e.preventDefault()) // Escape is a key press, which keeps the session
    document.body.append(ask)
    ask.showModal()
    ask.querySelector(".primary").focus()
  }
  setInterval(() => {
    if (!window.__me) return
    const now = Date.now()
    if (busy || pending) mark()
    const idle = now - seen()
    if (idle < 60_000 && now - told >= 30_000) report()
    if (idle < LIMIT) {
      ask?.remove()
      ask = null
      return
    }
    if (!ask) show()
    const left = Math.max(0, COUNTDOWN - Math.floor((idle - LIMIT) / 1000))
    ask.count.textContent = `You've been inactive for three minutes. For security, Replica will sign you out in ${left} ${left === 1 ? "second" : "seconds"}. Your work is saved.`
    if (!left) signOut()
  }, 1000)
})()

// ---------- Figma: frames imported through an agent's Figma MCP ----------
// The Figma mark (figma.com/using-the-figma-brand): marks every prototype and template that came from a Figma frame.
const FIGMA_MARK =
  '<svg class="figmamark" viewBox="0 0 38 57" aria-hidden="true"><path fill="#1abcfe" d="M19 28.5a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0z"/><path fill="#0acf83" d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 1 1-19 0z"/><path fill="#ff7262" d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19H19z"/><path fill="#f24e1e" d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5z"/><path fill="#a259ff" d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5z"/></svg>'
const figmaImg = (imageId) => `api/figma/${encodeURIComponent(imageId)}/image`
function figmaBadge(text = "Figma") {
  const b = el(
    "span",
    { className: "figmabadge" },
    el("span", { className: "lbl", textContent: text }),
  )
  b.insertAdjacentHTML("afterbegin", FIGMA_MARK)
  return b
}
function figmaThumb(imageId, name) {
  return el(
    "div",
    { className: "thumb figmathumb" },
    el("img", {
      src: figmaImg(imageId),
      alt: `Figma frame: ${name}`,
      loading: "lazy",
    }),
    figmaBadge(),
  )
}
function figmaFrameCard(f) {
  return el(
    "div",
    { className: "turn" },
    el(
      "figure",
      { className: "figmaframe" },
      el("img", {
        src: figmaImg(f.imageId),
        alt: `The Figma frame “${f.name}”`,
      }),
      el(
        "figcaption",
        {},
        figmaBadge("Imported from Figma"),
        el("strong", { textContent: f.name }),
        el("a", {
          href: f.url,
          target: "_blank",
          rel: "noopener",
          textContent: "Open in Figma",
        }),
      ),
    ),
  )
}
let pendingFigma = null
function setPendingFigma(t) {
  pendingFigma = t
    ? { name: t.name, url: t.url, imageId: t.imageId, importedAt: t.importedAt }
    : null
  const chip = $("figmachip")
  chip.hidden = !t
  if (!t) {
    chip.replaceChildren()
    return
  }
  chip.replaceChildren(
    t.source === "image" ? figmaTag(t) : figmaBadge("From Figma"),
    el("span", { className: "fcname", textContent: t.name }),
    el("button", {
      type: "button",
      className: "iconbtn",
      "aria-label": `Don't start from ${t.name}`,
      onclick: () => setPendingFigma(null),
    }),
  )
  chip.lastChild.innerHTML = X_ICON
}
async function figmaTemplatesSection() {
  const templates = figmaTemplateList.length ? figmaTemplateList : await loadFigmaTemplates()
  if (!templates.length) return null
  return el(
    "section",
    { className: "protogroup figmagroup" },
    el(
      "h2",
      { className: "specgrouphead" },
      el("span", { textContent: "Imported designs" }),
      el("span", { className: "faint", textContent: String(templates.length) }),
    ),
    el(
      "div",
      { className: "cards" },
      ...templates.map((t) =>
        el(
          "div",
          { className: "protocard" },
          el(
            "button",
            {
              type: "button",
              className: "card",
              onclick: () => (location.hash = `#/figma/${t.id}`),
            },
            figmaOutlineThumb(t),
            el("strong", { textContent: t.name, title: t.name }),
            el("small", {
              textContent: t.screen
                ? "Template · Copilot screen ready"
                : "Template · open to edit or change it",
            }),
            figmaTag(t),
          ),
          el(
            "div",
            { className: "protoactions" },
            el("button", {
              type: "button",
              className: "btn small",
              textContent: "Create a prototype",
              onclick: () => startFromFigma(t),
            }),
            el("a", {
              className: "btn small",
              href: t.url,
              target: "_blank",
              rel: "noopener",
              textContent: "Open in Figma",
            }),
            el("button", {
              type: "button",
              className: "btn small danger",
              textContent: "Remove",
              onclick: () => deleteFigmaTemplate(t, renderPrototypes),
            }),
          ),
        ),
      ),
    ),
  )
}
// Deleting an imported template: asked first; prototypes already started from it keep their frame.
async function deleteFigmaTemplate(t, after) {
  if (
    !(await confirmDialog({
      title: `Delete “${t.name}”?`,
      body: "The template is removed from Create and Prototypes. Prototypes already started from it keep their frame. This can't be undone.",
      confirmLabel: "Delete template",
    }))
  )
    return
  const d = await fetch(`api/figma/templates/${t.id}/delete`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  }).catch(() => null)
  toast(d?.ok ? `Deleted "${t.name}"` : "Couldn't delete it. Try again.")
  if (d?.ok && pendingFigma?.imageId === t.imageId) setPendingFigma(null)
  after()
}
// Figma templates on Create are drawn like the built-in ones: an outline of the frame's layout in grey blocks.
// Frames without layout data (sent by an agent) show a muted copy of the frame instead.
function figmaOutlineThumb(t) {
  if (t.outline?.length && window.replicaWireOutline) {
    const thumb = el(
      "div",
      { className: "thumb wfthumb figmaoutline" },
      window.replicaWireOutline(t.outline, t.ratio),
    )
    thumb.setAttribute("aria-hidden", "true")
    return thumb
  }
  return el(
    "div",
    { className: "thumb wfthumb figmamuted", "aria-hidden": "true" },
    el("img", { src: figmaImg(t.imageId), alt: "", loading: "lazy" }),
  )
}
const ARCHIVE_SVG =
  '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M0 2.75C0 1.784.784 1 1.75 1h12.5c.966 0 1.75.784 1.75 1.75v1.5A1.75 1.75 0 0 1 14.25 6H1.75A1.75 1.75 0 0 1 0 4.25ZM1.75 7a.75.75 0 0 1 .75.75v5.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-5.5a.75.75 0 0 1 1.5 0v5.5A1.75 1.75 0 0 1 13.25 15H2.75A1.75 1.75 0 0 1 1 13.25v-5.5A.75.75 0 0 1 1.75 7Zm0-4.5a.25.25 0 0 0-.25.25v1.5c0 .138.112.25.25.25h12.5a.25.25 0 0 0 .25-.25v-1.5a.25.25 0 0 0-.25-.25ZM6.25 8h3.5a.75.75 0 0 1 0 1.5h-3.5a.75.75 0 0 1 0-1.5Z"/></svg>'
const TRASH_SVG =
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M11 1.75V3h2.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H5V1.75C5 .784 5.784 0 6.75 0h2.5C10.216 0 11 .784 11 1.75ZM4.496 6.675l.66 6.6a.25.25 0 0 0 .249.225h5.19a.25.25 0 0 0 .249-.225l.66-6.6a.75.75 0 0 1 1.492.149l-.66 6.6A1.748 1.748 0 0 1 10.595 15h-5.19a1.75 1.75 0 0 1-1.741-1.575l-.66-6.6a.75.75 0 1 1 1.492-.15ZM6.5 1.75V3h3V1.75a.25.25 0 0 0-.25-.25h-2.5a.25.25 0 0 0-.25.25Z"/></svg>'
const IMAGE_MARK =
  '<svg class="ic" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M16 13.25A1.75 1.75 0 0 1 14.25 15H1.75A1.75 1.75 0 0 1 0 13.25V2.75C0 1.784.784 1 1.75 1h12.5c.966 0 1.75.784 1.75 1.75ZM1.75 2.5a.25.25 0 0 0-.25.25v10.5c0 .034.007.067.019.096l4.388-4.388a.75.75 0 0 1 1.06 0l1.54 1.54 2.928-2.928a.75.75 0 0 1 1.06 0L14.5 9.69V2.75a.25.25 0 0 0-.25-.25Zm12.75 9.31-2.5-2.5-2.928 2.928a.75.75 0 0 1-1.06 0L6.47 10.69 2.66 14.5h11.59a.25.25 0 0 0 .25-.25ZM5.5 6.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/></svg>'
// The tag on an imported template's card: Figma frames and uploaded images are told apart.
function figmaTag(t) {
  const image = t?.source === "image"
  const tag = el("span", { className: "figmatag" }, image ? "Image import" : "Figma import")
  tag.insertAdjacentHTML("afterbegin", image ? IMAGE_MARK : FIGMA_MARK)
  return tag
}
// Frames imported by link before outlines existed get one from a single background refresh.
const figmaBackfilled = new Set()
async function backfillFigmaOutlines(templates, redraw) {
  const missing = templates.filter(
    (t) => t.source === "link" && t.outlineV !== 2 && !figmaBackfilled.has(t.id),
  )
  if (!missing.length) return
  missing.forEach((t) => figmaBackfilled.add(t.id))
  const results = await Promise.all(missing.map((t) => figmaPost(`templates/${t.id}/refresh`)))
  if (results.some((r) => r.ok)) redraw()
}
async function startFromFigma(t) {
  // A template with Copilot's screen opens a prototype that is already built; one without starts on Create.
  if (t.screen) {
    const r = await figmaPost(`templates/${t.id}/start`, { repo: currentRepo })
    if (r.ok) {
      await loadSessions()
      location.hash = `#/s/${r.data.sessionId}`
      return
    }
    if (r.error !== "not-built") return toast(figmaError(r.error))
  }
  location.hash = "#/create"
  setTimeout(() => {
    setPendingFigma(t)
    $("createmsg").value = t.brief
    $("createmsg").dispatchEvent(new Event("input"))
    $("createmsg").focus()
  }, 50)
}
// ---- Figma: connection, link import and the template page ----
const FIGMA_ERRORS = {
  "figma-bad-token":
    "Figma didn't accept that token. Make a new one with File content: read access and paste it again.",
  "figma-unreachable": "Couldn't reach Figma. Try again in a moment.",
  "figma-not-connected": "Connect Figma first.",
  "figma-bad-link":
    "That isn't a link to a frame. In Figma, select the frame, then use Copy link to selection.",
  "figma-no-access": "Your Figma token can't open that file. Check that your account can see it.",
  "figma-not-found": "Figma couldn't find that frame. It may have been deleted or moved.",
  "figma-not-frame":
    "That link points at a single layer. Select the whole frame, then copy its link.",
  "figma-no-image": "Figma didn't return an image of that frame. Try again.",
  "figma-too-big": "That frame is too large to import. Try a smaller frame.",
  "figma-rate": "Figma is limiting requests right now. Wait a minute and try again.",
  "bad-name": "Give the template a name.",
  "bad-change": "Describe the change you want.",
  "nothing-to-undo": "There's nothing to undo.",
  capped: "You've used your 20 Copilot asks for this hour. Try again later.",
  "signed-out": "Sign in again to use Copilot.",
}
const figmaError = (code) =>
  FIGMA_ERRORS[code] ??
  REFUSALS[code]?.join(" ") ??
  "That didn't work, and Replica can't tell why. Reload the page and try again. Your work is saved."
// When Copilot can't build or change a template's screen: what happened, what to do next, and the button that does
// it. `next` is "retry" (ask again), "reload" (the page is stale, or the answer may have landed) or "wait" (asking
// again now can't work). Codes are the ones the seat and the container return.
const BUILD_PROBLEMS = {
  unreadable: [
    "Copilot's screen came back in a form Replica couldn't read.",
    "This happens now and then when Copilot rebuilds a screen from a picture, and a second try usually works.",
    "retry",
  ],
  timeout: [
    "Copilot took too long to answer.",
    "Busy screens take longer. Try again; if it keeps happening, use a simpler screenshot.",
    "retry",
  ],
  copilot: [
    "Copilot couldn't answer just now.",
    "Replica restarted your Copilot agent and asked again, with no luck. Give it a minute, then try again.",
    "retry",
  ],
  "seat-down": [
    "Your Copilot agent didn't start.",
    "Replica tried to restart it. Give it a minute, then try again.",
    "retry",
  ],
  "rate-limited": [
    "GitHub is limiting your Copilot requests.",
    "Wait a few minutes, then try again.",
    "retry",
  ],
  "local-offline": [REFUSALS["local-offline"][0], REFUSALS["local-offline"][1], "retry"],
  "local-timeout": [REFUSALS["local-timeout"][0], REFUSALS["local-timeout"][1], "retry"],
  network: [
    "The connection dropped before Copilot finished.",
    "Copilot may have finished anyway. Reload the page to check; if the screen isn't there, build it again.",
    "reload",
  ],
  "signed-out": [
    "You're signed out.",
    "Reload the page and sign in again, then come back to this template.",
    "reload",
  ],
  "copilot-auth": [
    "GitHub didn't accept your Copilot sign-in.",
    "Sign out and sign in again to renew it, then come back to this template.",
    "wait",
  ],
  "bad-origin": ["That request was refused.", "Reload the page and try again.", "reload"],
  "not-found": [
    "This template isn't here any more.",
    "It may have been deleted in another tab. Reload the page to see your templates.",
    "reload",
  ],
  capped: [
    "You've used your 20 Copilot asks for this hour.",
    "They come back gradually. Come back to this template later and build it then.",
    "wait",
  ],
  quota: [REFUSALS.quota[0], "Check your usage in GitHub's Copilot settings.", "wait"],
  policy: [REFUSALS.policy[0], REFUSALS.policy[1], "wait"],
  "no-copilot": [REFUSALS["no-copilot"][0], REFUSALS["no-copilot"][1], "wait"],
  "too-long": [
    "This is too much for Copilot to take in at once.",
    "Shorten the brief under Details, or ask for a smaller change, then try again.",
    "retry",
  ],
}
// fails: how many times in a row this has failed on this page. A second failure of the same kind gets different advice.
function buildProblem(code, { building, fails = 1 } = {}) {
  const [what, advice, next] = BUILD_PROBLEMS[code === "figma-unreachable" ? "network" : code] ?? [
    building ? "Copilot couldn't build the screen." : "Copilot couldn't make that change.",
    "Replica can't tell why. Try again; if it fails again, reload the page.",
    "retry",
  ]
  const again =
    next === "retry" && fails > 1
      ? building
        ? "That's twice in a row. Reload the page and try once more, or add a line above about what matters most on this screen."
        : "That's twice in a row. Reload the page and try once more, or ask for a smaller change."
      : advice
  const kept = building
    ? "Your template and its picture are saved."
    : "The screen is unchanged and your request is still in the box."
  return { what, advice: `${again} ${kept}`, next, reload: next === "reload" || fails > 1 }
}
function showBuildProblem(node, problem, retry) {
  node.replaceChildren(
    el("strong", { textContent: problem.what }),
    el("span", { textContent: problem.advice }),
    el(
      "div",
      { className: "figmarow" },
      problem.next === "retry"
        ? el("button", {
            type: "button",
            className: "btn",
            textContent: "Try again",
            onclick: retry,
          })
        : null,
      problem.reload
        ? el("button", {
            type: "button",
            className: "btn",
            textContent: "Reload the page",
            onclick: () => location.reload(),
          })
        : null,
    ),
  )
}
async function figmaPost(path, body = {}) {
  try {
    const r = await fetch(`api/figma/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    const data = await r.json().catch(() => ({}))
    return r.ok ? { ok: true, data } : { ok: false, error: data.error ?? "unknown" }
  } catch {
    return { ok: false, error: "figma-unreachable" }
  }
}
// Add a source: a GitHub repository, a link to a page or story, or an image becomes a template Copilot recreates in Primer.
function openAddSource() {
  const titleId = "importtitle"
  const dialog = el("dialog", { className: "sheet figmasheet", "aria-labelledby": titleId })
  const close = () => {
    dialog.close()
    dialog.remove()
  }
  const head = el("h2", { id: titleId }, "Add a source")
  head.insertAdjacentHTML("afterbegin", IMAGE_MARK)
  const form = imageImportForm(close)
  // Closed while a request is in flight: the import still finishes, but nothing moves the page afterwards.
  dialog.addEventListener("close", () => (form.cancelled = true))
  dialog.append(
    head,
    form,
    el(
      "div",
      { className: "confirmactions" },
      el("button", { type: "button", className: "btn", textContent: "Close", onclick: close }),
    ),
  )
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  form.querySelector("#sourcerepo").focus()
}

// Import image: a PNG or JPEG becomes a template; large pictures are scaled down (longest side 1800px, JPEG) to fit.
let autoBuildTemplate = null
const IMPORT_IMAGE_MAX = 1_400_000 // base64 characters; the server allows 1.5 MB
async function prepareImage(file) {
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error("image-type")
  const toB64 = (blob) =>
    new Promise((ok, no) => {
      const r = new FileReader()
      r.onload = () => ok(String(r.result).split(",")[1] ?? "")
      r.onerror = () => no(new Error("image-read"))
      r.readAsDataURL(blob)
    })
  const raw = await toB64(file)
  if (raw.length <= IMPORT_IMAGE_MAX) return { mime: file.type, data: raw }
  const bitmap = await createImageBitmap(file)
  for (const side of [1800, 1400, 1100]) {
    const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * k)
    canvas.height = Math.round(bitmap.height * k)
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", 0.85))
    const data = blob ? await toB64(blob) : ""
    if (data && data.length <= IMPORT_IMAGE_MAX) return { mime: "image/jpeg", data }
  }
  throw new Error("image-too-big")
}
const IMAGE_ERRORS = {
  "image-type": "Choose a PNG or JPEG image.",
  "image-read": "Couldn't read that file. Try another one.",
  "image-too-big": "That image is too large even after scaling it down. Try a smaller screenshot.",
  "image-bad": "Replica couldn't store that image. Try a PNG or JPEG under 1 MB.",
  "image-no-name": "Give the design a name.",
  "source-figma":
    "Figma files need a sign-in Replica doesn't have. In Figma, export the frame as a PNG and choose it under File.",
  "source-local":
    "Replica can't reach your computer. Take a screenshot of the page and choose it under File.",
  "source-bad": "Enter a full link that starts with https://.",
  "source-unreachable":
    "Replica couldn't open that page. Check the link is public, or upload a screenshot.",
  "source-too-big": "That page or image is too large to import. Upload a smaller screenshot.",
  "source-rate": "You've tried 10 sources this hour. Try again later, or upload an image.",
  "source-repo-not-found":
    "Replica can't read that repository or folder. It only reads public repositories for now.",
  "source-repo-no-picture":
    "That folder has no PNG or JPEG, and Replica couldn't use the repository's website. Add a link to a page as well.",
  "source-repo-bad": "Enter the repository as owner/name.",
  "source-rate-github": "GitHub is rate-limiting requests. Try again in a minute.",
  "source-signed-out": "Sign in again to read from GitHub.",
  "source-no-browser": "Link import isn't available here. Upload an image.",
}
// A link Replica can never read, spotted before it is sent: the code of the message to show, or "".
function sourceRefusal(linkText) {
  if (!linkText) return ""
  if (/^(https?:\/\/)?([\w-]+\.)*figma\.com(\/|$)/i.test(linkText)) return "source-figma"
  if (/^(file:|~|\/|[a-z]:\\)/i.test(linkText)) return "source-local"
  if (/^(https?:\/\/)?(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(linkText)) return "source-local"
  return ""
}
// What Copilot and Replica will do with the chosen source, as short steps for the review page of Add a source.
// It describes the import as the server runs it; keep the two in step (src/source-link.ts, src/source-repo.ts).
function sourcePlan({ f, linkText, repoText, folderText, nameText }) {
  const build = (context) => [
    "Copilot recreates the screen in Primer",
    `Copilot works from the picture${context ? " and the project context" : ""} and rebuilds it with Primer components. Then you can ask for changes or start prototypes from it.`,
  ]
  const save = [
    "Save it as a template",
    `${nameText ? `Named "${nameText}".` : "Replica names it after the source; you can rename it."} It appears under Templates.`,
  ]
  if (f)
    return {
      title: "What happens to your image",
      steps: [
        [
          "Prepare the image",
          `${f.name} is scaled down in your browser if it is large, then uploaded.`,
        ],
        save,
        build(false),
      ],
      note: "Uses 1 of your 20 Copilot asks this hour.",
    }
  const isImage = /\.(png|jpe?g)([?#].*)?$/i.test(linkText)
  const gh = isImage
    ? null
    : /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/[^/]+(?:\/(.+?))?)?\/?$/i.exec(
        linkText,
      )
  const repoShown = repoText || (gh ? `${gh[1]}/${gh[2]}` : "")
  const folderShown = folderText || gh?.[3] || ""
  const page = gh ? "" : linkText
  let host = page
  try {
    host = new URL(/^https?:\/\//i.test(page) ? page : `https://${page}`).host
  } catch {}
  const steps = []
  if (repoShown)
    steps.push([
      `Read ${repoShown}`,
      `With your GitHub sign-in, Replica reads the repository's description, up to 60 file names${folderShown ? ` from ${folderShown}` : ""} and the start of the README. It only reads: nothing is written to the repository.`,
    ])
  if (page && isImage) steps.push(["Fetch the image", `From ${host}. It must be a PNG or JPEG.`])
  else if (page)
    steps.push([
      "Take a screenshot of the page",
      `Replica opens ${host} once, in a clean browser with no sign-in, and takes one picture of the top of the page.`,
    ])
  else
    steps.push([
      "Find a picture",
      `The first PNG or JPEG in ${folderShown || "the repository's top folder"}. If there is none, a screenshot of the repository's website.`,
    ])
  steps.push(save, build(Boolean(repoShown)))
  return {
    title: "What Copilot will do",
    steps,
    note: "Uses 1 of your 10 sources and 1 of your 20 Copilot asks this hour. You can go back and change the source first.",
  }
}
function imageImportForm(close) {
  const prefill = currentRepo === DEMO_REPO ? "" : currentRepo
  let repoTouched = false
  const repo = el("input", {
    id: "sourcerepo",
    type: "text",
    className: "input",
    maxLength: 140,
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: false,
    placeholder: "owner/name",
    value: prefill,
  })
  const folder = el("input", {
    id: "sourcefolder",
    type: "text",
    className: "input",
    maxLength: 300,
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: false,
    placeholder: "docs/screens",
  })
  folder.setAttribute("list", "sourcefolders") // HTMLInputElement.list is read-only, so el() can't set it
  const folders = el("datalist", { id: "sourcefolders" })
  const link = el("input", {
    id: "sourcelink",
    type: "text",
    className: "input",
    inputMode: "url",
    maxLength: 2000,
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: false,
    placeholder: "https://…",
  })
  const file = el("input", {
    id: "importfile",
    type: "file",
    className: "input",
    accept: "image/png,image/jpeg",
  })
  const name = el("input", {
    id: "importname",
    type: "text",
    className: "input",
    maxLength: 120,
    autocomplete: "off",
    placeholder: "Operations dashboard",
  })
  file.addEventListener("change", () => {
    const f = file.files?.[0]
    if (f && !name.value.trim())
      name.value = f.name
        .replace(/\.[^.]+$/, "")
        .replace(/[-_]+/g, " ")
        .slice(0, 120)
  })
  // Folder suggestions: folders of the typed repository, fetched after a short pause. Failures leave the list empty.
  let folderTimer = 0,
    folderSeq = 0
  const suggestFolders = () => {
    clearTimeout(folderTimer)
    const r = repo.value.trim()
    if (!/^[\w.-]+\/[\w.-]+$/.test(r)) {
      folderSeq++
      return folders.replaceChildren()
    }
    folderTimer = setTimeout(async () => {
      const seq = ++folderSeq
      try {
        const res = await fetch(
          `api/repo-context?kind=folders&repo=${encodeURIComponent(r)}&q=${encodeURIComponent(folder.value.trim())}`,
        ).then((x) => x.json())
        if (seq !== folderSeq) return
        folders.replaceChildren(
          ...(res.items ?? []).filter((i) => i.label).map((i) => el("option", { value: i.label })),
        )
      } catch {
        if (seq === folderSeq) folders.replaceChildren()
      }
    }, 250)
  }
  repo.addEventListener("input", () => {
    repoTouched = true
    suggestFolders()
  })
  // Typing a folder means the repository is meant too, prefilled or not.
  folder.addEventListener("input", () => {
    repoTouched = true
    suggestFolders()
  })
  folder.addEventListener("focus", suggestFolders)
  const status = el("p", { className: "small figmaerr", role: "alert" })
  const go = el("button", { type: "submit", className: "btn primary", textContent: "Continue" })
  const back = el("button", { type: "button", className: "btn", textContent: "Back", hidden: true })
  // Two steps: choose the source, then read what Copilot will do with it before anything is sent.
  const stepSource = el("li", { textContent: "Source" })
  const stepReview = el("li", { textContent: "Review" })
  const stepper = el(
    "ol",
    { className: "stepper", "aria-label": "Add a source" },
    stepSource,
    stepReview,
  )
  const fields = el(
    "div",
    { className: "figmalinkform imageform" },
    el("p", {
      className: "muted small",
      textContent:
        "Point Replica at a GitHub repository, a link to a web page or Storybook story, or both. Copilot recreates the screen in Primer as a template you can change and start prototypes from.",
    }),
    el(
      "div",
      { className: "figmaconnectrow" },
      el(
        "div",
        { className: "ffield" },
        el("label", {
          htmlFor: "sourcerepo",
          className: "flabel",
          textContent: "GitHub repository",
        }),
        repo,
      ),
      el(
        "div",
        { className: "ffield" },
        el("label", { htmlFor: "sourcefolder", className: "flabel", textContent: "Folder" }),
        folder,
        folders,
      ),
    ),
    el("p", {
      className: "muted small",
      textContent:
        "Public repositories only, for now. Edit this field to add the repository's context to a link.",
    }),
    el("label", { htmlFor: "sourcelink", className: "flabel", textContent: "Link" }),
    link,
    el("p", { className: "muted small", textContent: "or" }),
    el("label", { htmlFor: "importfile", className: "flabel", textContent: "File" }),
    file,
    el("label", { htmlFor: "importname", className: "flabel", textContent: "Name" }),
    name,
  )
  const reviewTitle = el("h3", { className: "plantitle", tabIndex: -1 })
  const planList = el("ol", { className: "plan" })
  const planNote = el("p", { className: "muted small" })
  const review = el("div", { className: "planstep", hidden: true }, reviewTitle, planList, planNote)
  const form = el(
    "form",
    { className: "sourcewizard" },
    stepper,
    fields,
    review,
    status,
    el("div", { className: "figmaconnectrow" }, back, go),
  )
  // What the person chose, read from the fields. A repository still holding the untouched prefill counts only on
  // its own: not with a file or a link.
  const chosen = () => {
    const f = file.files?.[0]
    const linkText = link.value.trim()
    return {
      f,
      linkText,
      repoText: (f || linkText) && !repoTouched ? "" : repo.value.trim(),
      folderText: folder.value.trim(),
      nameText: name.value.trim(),
    }
  }
  let reviewing = false
  const show = (step, message = "") => {
    reviewing = step === "review"
    fields.hidden = reviewing
    review.hidden = !reviewing
    back.hidden = !reviewing
    go.disabled = false
    go.textContent = reviewing ? "Add source" : "Continue"
    stepSource.classList.toggle("done", reviewing)
    ;(reviewing ? stepSource : stepReview).removeAttribute("aria-current")
    ;(reviewing ? stepReview : stepSource).setAttribute("aria-current", "step")
    status.textContent = message
  }
  show("source")
  back.addEventListener("click", () => {
    show("source")
    ;(link.value.trim() ? link : repo).focus()
  })
  form.addEventListener("submit", async (e) => {
    e.preventDefault()
    status.textContent = ""
    const c = chosen()
    if (!reviewing) {
      if (!c.f && !c.repoText && !c.linkText)
        return (status.textContent = "Enter a repository or a link, or choose an image.")
      if (c.f && (c.repoText || c.linkText))
        return (status.textContent = "Use a file on its own, or a repository and a link.")
      if (c.f && !c.nameText) return (status.textContent = IMAGE_ERRORS["image-no-name"])
      // Sources Replica can never read are turned away here, before a try is spent on them.
      const early = sourceRefusal(c.linkText)
      if (early) return (status.textContent = IMAGE_ERRORS[early])
      const plan = sourcePlan(c)
      reviewTitle.textContent = plan.title
      planList.replaceChildren(
        ...plan.steps.map(([title, text]) =>
          el("li", {}, el("strong", { textContent: title }), el("span", { textContent: text })),
        ),
      )
      planNote.textContent = plan.note
      show("review")
      return reviewTitle.focus()
    }
    go.disabled = true
    back.disabled = true
    try {
      let r
      if (c.f) {
        go.textContent = "Preparing the image…"
        const img = await prepareImage(c.f)
        go.textContent = "Importing…"
        r = await figmaPost("import-image", { name: c.nameText, ...img })
      } else {
        go.textContent = "Reading the source…"
        const body = {
          repo: c.repoText,
          folder: c.folderText,
          link: c.linkText,
          name: c.nameText,
        }
        for (const k of Object.keys(body)) if (!body[k]) delete body[k]
        // The folder goes with a repository or a GitHub link; a typed folder wins over one in the link.
        if (!body.repo && !/^(https?:\/\/)?(www\.)?github\.com\//i.test(c.linkText))
          delete body.folder
        r = await figmaPost("import-source", body)
      }
      if (!r.ok) throw new Error(r.error)
      toast(`Imported "${r.data.template.name}". Copilot is recreating it.`)
      if (form.cancelled) return
      close()
      autoBuildTemplate = r.data.template.id
      location.hash = `#/figma/${r.data.template.id}`
    } catch (error) {
      if (form.cancelled) return
      // Back to the fields, which still hold what was typed, with the reason beside them.
      back.disabled = false
      show("source", IMAGE_ERRORS[error.message] ?? figmaError(error.message))
      ;(c.linkText ? link : c.f ? file : repo).focus()
    }
  })
  return form
}

// The template page: the frame, Copilot's screen, changes with Copilot, details and refresh.
async function renderFigmaTemplate(id) {
  const page = $("figmapage")
  let t
  try {
    const r = await fetch("api/figma/templates")
    t = ((await r.json()).templates ?? []).find((x) => x.id === id)
  } catch {
    t = null
  }
  if (!t) {
    page.replaceChildren(
      el(
        "header",
        { className: "viewhead" },
        el("h1", { id: "fgtitle", textContent: "Template not found" }),
      ),
      el(
        "div",
        { className: "pagebody" },
        el("a", {
          className: "btn",
          href: "#/prototypes",
          textContent: "Back to Prototypes",
        }),
      ),
    )
    return
  }
  const rerender = (next) => {
    if (next) t = next
    renderFigmaTemplate.draw(t)
  }
  renderFigmaTemplate.draw = (tpl) => drawFigmaTemplate(page, tpl, rerender)
  rerender()
}
function drawFigmaTemplate(page, t, rerender) {
  const when = (ms) =>
    new Date(ms).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    })
  // Preview: Copilot's screen when there is one, the Figma frame otherwise.
  let view = t.screen ? "screen" : "frame"
  const stage = el("div", { className: "figmastage" })
  const tabs = el("div", {
    className: "seg figmaseg",
    role: "tablist",
    "aria-label": "Preview",
  })
  const drawStage = () => {
    tabs
      .querySelectorAll("button")
      .forEach((b) => b.setAttribute("aria-selected", String(b.dataset.v === view)))
    if (view === "screen" && t.screen) {
      const state = {
        built: true,
        title: t.name,
        items: [],
        branch: "figma/template",
        screen: t.screen,
      }
      stage.replaceChildren(
        el("iframe", {
          className: "figmapreview",
          title: `Copilot's screen for ${t.name}`,
          src: `preview/#${encodeURIComponent(JSON.stringify(state))}`,
        }),
      )
    } else
      stage.replaceChildren(
        el(
          "figure",
          { className: "figmaframe" },
          el("img", {
            src: figmaImg(t.imageId),
            alt:
              t.source === "image"
                ? `The imported image "${t.name}"`
                : `The Figma frame "${t.name}"`,
          }),
        ),
      )
  }
  for (const [v, label] of [
    ["screen", "Copilot screen"],
    ["frame", t.source === "image" ? "Image" : "Figma frame"],
  ])
    tabs.append(
      el("button", {
        type: "button",
        role: "tab",
        textContent: label,
        "data-v": v,
        disabled: v === "screen" && !t.screen,
        onclick: () => {
          view = v
          drawStage()
        },
      }),
    )
  drawStage()

  // Change with Copilot
  const changeId = "fgchange"
  const change = el("textarea", {
    id: changeId,
    className: "input",
    rows: 3,
    maxLength: 1000,
    placeholder: t.screen
      ? "Add a filter bar above the table"
      : "Optional: anything to change while building it",
  })
  const changeStatus = el("div", { className: "small figmafail", role: "alert" })
  let buildFails = 0
  const apply = el("button", {
    type: "submit",
    className: "btn primary",
    textContent: t.screen ? "Change with Copilot" : "Build the screen with Copilot",
  })
  const changeForm = el(
    "form",
    { className: "figmachange" },
    el("label", {
      htmlFor: changeId,
      className: "flabel",
      textContent: t.screen
        ? "Ask Copilot for a change"
        : "Copilot builds a screen from this frame",
    }),
    change,
    el(
      "div",
      { className: "figmarow" },
      apply,
      t.history?.length
        ? el("button", {
            type: "button",
            className: "btn",
            textContent: "Undo last change",
            onclick: async () => {
              const r = await figmaPost(`templates/${t.id}/undo`)
              if (!r.ok) return (changeStatus.textContent = figmaError(r.error))
              toast("Undid the last change")
              rerender(r.data.template)
            },
          })
        : null,
    ),
    changeStatus,
    el("p", {
      className: "faint small",
      textContent:
        "Each change is one Copilot ask. Prototypes started from this template begin from its latest screen.",
    }),
  )
  changeForm.addEventListener("submit", async (e) => {
    e.preventDefault()
    if (t.screen && !change.value.trim())
      return (changeStatus.textContent = figmaError("bad-change"))
    apply.disabled = true
    const label = apply.textContent
    apply.textContent = t.screen ? "Copilot is changing it…" : "Copilot is building it…"
    changeStatus.textContent = ""
    const r = await figmaPost(`templates/${t.id}/change`, {
      change: change.value.trim(),
    })
    apply.disabled = false
    apply.textContent = label
    if (!r.ok) {
      buildFails += 1
      return showBuildProblem(
        changeStatus,
        buildProblem(r.error, { building: !t.screen, fails: buildFails }),
        () => changeForm.requestSubmit(),
      )
    }
    toast(t.screen ? "Copilot changed the template" : "Copilot built the template's screen")
    rerender(r.data.template)
  })
  // A design imported a moment ago starts building straight away (one Copilot ask, as if Build were clicked).
  if (autoBuildTemplate === t.id && !t.screen) {
    autoBuildTemplate = null
    queueMicrotask(() => changeForm.isConnected && changeForm.requestSubmit())
  }
  const history = (t.changes ?? []).length
    ? el(
        "ol",
        { className: "figmahistory", "aria-label": "Changes" },
        ...t.changes
          .slice(0, 8)
          .map((c) =>
            el(
              "li",
              {},
              el("span", { textContent: c.text }),
              el("time", { className: "faint", textContent: when(c.at) }),
            ),
          ),
      )
    : null

  // Details
  const field = (label, input) => {
    input.id ||= `fg-${label.toLowerCase().replace(/\W+/g, "")}`
    return el(
      "div",
      { className: "ffield" },
      el("label", {
        htmlFor: input.id,
        className: "flabel",
        textContent: label,
      }),
      input,
    )
  }
  const name = el("input", {
    className: "input",
    value: t.name,
    maxLength: 120,
    required: true,
  })
  const desc = el("textarea", {
    className: "input",
    rows: 2,
    maxLength: 600,
    value: t.description ?? "",
    placeholder: "What this screen is for",
  })
  const regions = el("textarea", {
    className: "input",
    rows: 4,
    value: (t.regions ?? []).join("\n"),
    "aria-describedby": "fg-regionshelp",
  })
  const brief = el("textarea", {
    className: "input",
    rows: 6,
    maxLength: 3000,
    value: t.brief ?? "",
  })
  const detailStatus = el("p", { className: "small figmaerr", role: "status" })
  // Add a source: where the template came from. Read-only rows, text only.
  const sourceRow = (label, text, href) =>
    el(
      "div",
      { className: "ffield" },
      el("span", { className: "flabel", textContent: label }),
      href
        ? el("a", { href, target: "_blank", rel: "noopener noreferrer", textContent: text })
        : el("span", { textContent: text }),
    )
  const fromRow =
    typeof t.from === "string" && t.from
      ? sourceRow("Source link", t.from, t.from.startsWith("https://") ? t.from : null)
      : null
  const repoPath = typeof t.fromRepo === "string" ? t.fromRepo.split("/").slice(0, 2) : []
  const repoRow =
    repoPath.length === 2 && repoPath.every(Boolean)
      ? sourceRow(
          "Repository",
          t.fromRepo,
          `https://github.com/${repoPath.map(encodeURIComponent).join("/")}`,
        )
      : null
  const details = el(
    "form",
    { className: "figmadetails" },
    el("h2", { className: "sh", textContent: "Details" }),
    fromRow,
    repoRow,
    field("Name", name),
    field("Description", desc),
    field("Regions", regions),
    el("p", {
      className: "faint small",
      id: "fg-regionshelp",
      textContent:
        t.source === "image"
          ? "One per line. Read from the image; edit them to guide Copilot."
          : "One per line. Read from the frame's top-level layers; edit them to guide Copilot.",
    }),
    field("Brief Copilot starts from", brief),
    el(
      "div",
      { className: "figmarow" },
      el("button", {
        type: "submit",
        className: "btn primary",
        textContent: "Save details",
      }),
    ),
    detailStatus,
  )
  details.addEventListener("submit", async (e) => {
    e.preventDefault()
    const r = await figmaPost(`templates/${t.id}/edit`, {
      name: name.value,
      description: desc.value,
      regions: regions.value
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean),
      ...(brief.value.trim() !== (t.brief ?? "").trim() ? { brief: brief.value } : {}),
    })
    if (!r.ok) return (detailStatus.textContent = figmaError(r.error))
    toast("Saved")
    rerender(r.data)
  })

  const title = el("h1", { id: "fgtitle", textContent: t.name })
  if (t.source !== "image") title.insertAdjacentHTML("afterbegin", FIGMA_MARK)
  page.replaceChildren(
    el(
      "header",
      { className: "viewhead figmahead" },
      el(
        "div",
        {},
        title,
        el("p", {
          className: "muted small",
          textContent: `Template · imported ${when(t.importedAt)}${t.refreshedAt ? ` · refreshed ${when(t.refreshedAt)}` : ""}`,
        }),
      ),
      el(
        "div",
        { className: "figmarow" },

        el("button", {
          type: "button",
          className: "btn primary",
          textContent: "Create a prototype",
          onclick: () => startFromFigma(t),
        }),
      ),
    ),
    el(
      "div",
      { className: "pagebody figmapagebody" },
      el("section", { className: "figmamain", "aria-label": "Preview" }, tabs, stage),
      el("aside", { className: "figmaside" }, changeForm, history, details),
    ),
  )
}
document.addEventListener("DOMContentLoaded", () =>
  $("figmaimport")?.addEventListener("click", openAddSource),
)

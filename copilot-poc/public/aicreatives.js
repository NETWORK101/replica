// AI Creatives connection (the browser half of src/aicreatives.ts). The studio's design system, patterns and
// product model arrive as proposals: Settings > AI Creatives connects with the person's own read-only key,
// the review sheet shows what the kit proposes against what they already have, and only what they tick is
// applied. Applied templates join the Create page as team templates.
//
// Loaded after app.js, so it uses that file's helpers ($, el, toast, confirmDialog, currentRepo, redrawCreate).

let aicStatus = null
let aicTemplates = []
const AIC_STATUS_LABEL = {
  new: "New",
  applied: "Already applied",
  changed: "Changed in the studio",
  duplicate: "You already have one with this name",
  "too-long": "Doesn't fit in this lens",
  empty: "Nothing proposed",
}
const AIC_KIND_LABEL = {
  guardrail: "Guardrail",
  skill: "Skill",
  hook: "Hook",
  env: "Project default",
}
const AIC_WHEN_LABEL = {
  "before-brief": "before the brief",
  "after-build": "after each build",
  "before-pr": "before the pull request",
}
const aicShort = (hash) => String(hash || "").slice(0, 8)
// The studio's name as a link to its site, for the card headings.
const aicSiteLink = () =>
  el("a", {
    href: "https://aicreatives.io",
    target: "_blank",
    rel: "noopener",
    textContent: "AI Creatives",
  })

// A template the person applied from AI Creatives, by slug. app.js's templateBy() asks here first.
window.aicTemplateBy = (slug) => aicTemplates.find((t) => t.slug === slug) ?? null

async function aicGet(path) {
  const r = await fetch(path).catch(() => null)
  return r?.ok ? r.json().catch(() => null) : null
}
async function aicPost(action, body = {}) {
  const r = await fetch(`api/aicreatives/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null)
  const data = r ? await r.json().catch(() => null) : null
  if (!r || !data)
    return { error: "aic-unreachable", message: "Replica couldn't be reached. Try again." }
  return data
}
async function aicLoad() {
  aicStatus = await aicGet("api/aicreatives")
  aicTemplates = aicStatus?.templates
    ? ((await aicGet("api/aicreatives/templates"))?.templates ?? [])
    : []
  redrawCreate()
  return aicStatus
}
// While the app is open, ask the studio whether the kit changed. The server limits this to once in five minutes.
async function aicCheck() {
  if (!aicStatus?.connected || !aicStatus.applied || document.hidden) return
  const next = await aicPost("check")
  if (next && !next.error) {
    const was = aicStatus.stale
    aicStatus = next
    if (next.stale !== was) {
      redrawCreate()
      if (!$("set-aicreatives").hidden) renderAicSettings()
    }
  }
}

// ---------- Settings > AI Creatives ----------
async function renderAicSettings(reload = true) {
  const box = $("aicbody")
  if (reload) {
    box.setAttribute("aria-busy", "true")
    await aicLoad()
    box.removeAttribute("aria-busy")
  }
  const s = aicStatus
  if (!s) {
    box.replaceChildren(el("p", { className: "muted", textContent: "Sign in to connect an app." }))
    return
  }
  if (!s.connected) {
    box.replaceChildren(
      el(
        "div",
        { className: "appcard" },
        el(
          "div",
          { className: "apphead" },
          el("h3", {}, aicSiteLink()),
          el("span", { className: "aicpill aic-new", textContent: "Preferred" }),
        ),
        el("p", {
          className: "muted small",
          textContent:
            "Your creative team makes and approves the design system, pattern library and product model in AI Creatives. You build from them here with GitHub Copilot. Replica tells you when the kit changes, and can record your builds on the handoff so the team sees them.",
        }),
        s.configured
          ? aicConnectForm(s)
          : el("p", {
              className: "muted small",
              textContent:
                "Not set up on this Replica yet. Whoever runs it sets the studio's address (AICREATIVES_API); after that you can connect your own key here.",
            }),
      ),
      el(
        "div",
        { className: "appcard" },
        el("div", { className: "apphead" }, el("h3", { textContent: "Custom app" })),
        el("p", {
          className: "muted small",
          textContent:
            "Any design tool or internal service that publishes a Replica workspace file: one https address that returns the lens text, Customize items, memories, page templates and brand roles as JSON. You review and apply it the same way. A custom app is read only: builds aren't recorded back.",
        }),
        appCustomForm(),
      ),
      el("p", {
        className: "muted small",
        textContent:
          "One app is connected at a time, so there is one source for the design system.",
      }),
    )
    return
  }
  box.replaceChildren(await aicConnected(s))
}
const aicAppName = (s = aicStatus) =>
  s?.app === "custom" ? s.custom?.name || "your app" : "AI Creatives"

function appCustomForm() {
  const err = el("p", { className: "kerr", role: "alert", hidden: true })
  const url = el("input", {
    type: "text",
    inputMode: "url",
    id: "appurl",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "https://design.example.com/replica/workspace.json",
    required: true,
    "aria-describedby": "appurlhelp",
  })
  const token = el("input", {
    type: "password",
    id: "apptoken",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "Access token (optional)",
  })
  const go = el("button", { type: "submit", className: "btn small", textContent: "Connect" })
  return el(
    "form",
    {
      className: "appform",
      onsubmit: async (e) => {
        e.preventDefault()
        err.hidden = true
        go.disabled = true
        go.textContent = "Checking…"
        const out = await aicPost("connect-custom", {
          url: url.value.trim(),
          token: token.value.trim(),
        })
        go.disabled = false
        go.textContent = "Connect"
        if (out.error) {
          err.textContent = out.message || "That address didn't return a workspace file."
          err.hidden = false
          url.focus()
          return
        }
        token.value = ""
        aicStatus = out
        toast(`${aicAppName(out)} connected`)
        renderAicSettings(false)
      },
    },
    el("label", { htmlFor: "appurl", textContent: "Workspace file address" }),
    url,
    el("label", { htmlFor: "apptoken", textContent: "Access token" }),
    el("div", { className: "row tokenform" }, token, go),
    el("p", {
      className: "muted small",
      id: "appurlhelp",
      textContent:
        "Replica reads the file now to check it, sends the token only to that address as a bearer token, keeps it sealed and never follows redirects. The format is “aicreatives.replica-workspace”, version 1.",
    }),
    err,
  )
}

function aicConnectForm(s) {
  const err = el("p", { className: "kerr", role: "alert", hidden: true })
  const key = el("input", {
    type: "password",
    id: "aickey",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "aic_live_…",
    required: true,
    "aria-describedby": "aickeyhelp",
  })
  const go = el("button", {
    type: "submit",
    className: "btn small primary",
    textContent: "Connect",
  })
  const form = el(
    "form",
    {
      className: "row tokenform",
      onsubmit: async (e) => {
        e.preventDefault()
        err.hidden = true
        go.disabled = true
        go.textContent = "Checking…"
        const out = await aicPost("connect", { key: key.value.trim() })
        go.disabled = false
        go.textContent = "Connect"
        if (out.error) {
          err.textContent = out.message || "That key didn't work."
          err.hidden = false
          key.focus()
          return
        }
        key.value = ""
        aicStatus = out
        toast("AI Creatives connected")
        renderAicSettings(false)
      },
    },
    el("label", { className: "sr", htmlFor: "aickey", textContent: "AI Creatives API key" }),
    key,
    go,
  )
  return el(
    "div",
    { className: "mcpblock" },
    el("h3", { textContent: "Connect with your own key" }),
    el(
      "ol",
      { className: "aicsteps" },
      el(
        "li",
        {},
        "In AI Creatives, open ",
        el("a", {
          href: `${s.studio}/settings`,
          target: "_blank",
          rel: "noopener",
          textContent: "Settings › API keys",
        }),
        " and create a key with the Read only preset.",
      ),
      el("li", {
        textContent: "Paste it here. Replica checks it with the studio, then keeps it sealed.",
      }),
      el("li", { textContent: "Pick a project and review what its kit proposes." }),
    ),
    form,
    el("p", {
      className: "muted small",
      id: "aickeyhelp",
      textContent:
        "A read-only key is enough to review and apply. Recording a build on a handoff needs a key with write access. Replica never shows the key again and sends it only to the studio.",
    }),
    err,
  )
}

async function aicConnected(s) {
  const list = await aicGet("api/aicreatives/projects")
  const projects = list?.projects ?? []
  const name = aicAppName(s)
  const custom = s.app === "custom"
  const pick = el(
    "select",
    { id: "aicproject", "aria-label": "AI Creatives project" },
    ...projects.map((p) =>
      el("option", { value: p.id, textContent: p.name, selected: p.id === s.project?.id }),
    ),
  )
  const review = el("button", {
    type: "button",
    className: "btn small primary",
    textContent: s.stale ? "Review what changed" : "Review the kit",
    disabled: !projects.length,
    onclick: () => openAicReview(pick.value),
  })
  const applied = s.applied
  const parts = []
  if (s.stale)
    parts.push(
      el(
        "p",
        { className: "banner aicstale", role: "status" },
        el("strong", { textContent: `The kit changed in ${name}. ` }),
        "The design system or product model was updated after you applied it. Review what changed.",
      ),
    )
  parts.push(
    el(
      "div",
      { className: "mcpblock" },
      el(
        "div",
        { className: "apphead" },
        custom ? el("h3", { textContent: name }) : el("h3", {}, aicSiteLink()),
        el("span", {
          className: custom ? "aicpill" : "aicpill aic-new",
          textContent: custom ? "Custom app" : "Preferred",
        }),
      ),
      el("p", {
        className: "muted small",
        textContent: custom
          ? `Workspace file at ${s.custom.host}, ${s.custom.token ? "with an access token" : "no access token"}, read only, connected ${new Date(s.key.since).toLocaleDateString()}.`
          : `Key “${s.key.name}” (${s.key.prefix}…), ${s.canWrite ? "read and write" : "read only"}, connected ${new Date(s.key.since).toLocaleDateString()}.`,
      }),
      el(
        "div",
        { className: "row" },
        el("button", {
          type: "button",
          className: "btn small",
          textContent: "Disconnect",
          onclick: async () => {
            const ok = await confirmDialog({
              title: `Disconnect ${name}?`,
              body: "Replica forgets the key or token. Lens text, Customize items, memories and templates you already applied stay, because they're yours.",
              confirmLabel: "Disconnect",
            })
            if (!ok) return
            aicStatus = await aicPost("disconnect")
            toast(`${name} disconnected`)
            renderAicSettings()
          },
        }),
      ),
    ),
    el(
      "div",
      { className: "mcpblock" },
      el("h3", { textContent: "Project" }),
      projects.length
        ? el(
            "p",
            { className: "muted small" },
            `The kit is reviewed for ${currentRepo}: memories you apply are saved for that repository.`,
          )
        : el("p", {
            className: "muted small",
            textContent:
              list?.message ||
              "This key can't see any projects yet. Create one in AI Creatives first.",
          }),
      projects.length ? el("div", { className: "row tokenform" }, pick, review) : null,
    ),
  )
  parts.push(
    el(
      "div",
      { className: "mcpblock" },
      el("h3", { textContent: "Applied here" }),
      applied
        ? el("p", {
            className: "muted small",
            textContent: `Kit ${aicShort(applied.hash)} from “${s.project?.name ?? "a project"}”, applied ${new Date(applied.at).toLocaleString()}: ${aicCounts(applied.counts)}.`,
          })
        : el("p", { className: "muted small", textContent: "Nothing applied yet." }),
      s.templates
        ? el(
            "div",
            { className: "row" },
            el("span", {
              className: "muted small",
              textContent: `${s.templates} team template${s.templates === 1 ? "" : "s"} on the Create page.`,
            }),
            el("button", {
              type: "button",
              className: "btn small",
              textContent: "Remove team templates",
              onclick: async () => {
                const ok = await confirmDialog({
                  title: "Remove the team templates?",
                  body: "They leave the Create page. Prototypes you already started from one keep their screen. You can apply them again from the kit.",
                  confirmLabel: "Remove",
                })
                if (!ok) return
                await aicPost("remove-templates")
                toast("Team templates removed")
                renderAicSettings()
              },
            }),
          )
        : null,
    ),
  )
  return el("div", {}, ...parts)
}
const aicCounts = (c) => {
  const n = (v, one, many) => (v ? `${v} ${v === 1 ? one : many}` : null)
  return (
    [
      n(c.lenses, "lens", "lenses"),
      n(c.items, "Customize item", "Customize items"),
      n(c.memories, "memory", "memories"),
      n(c.templates, "template", "templates"),
    ]
      .filter(Boolean)
      .join(", ") || "nothing new"
  )
}

// ---------- The review sheet: what the kit proposes, set against what you have ----------
async function openAicReview(project) {
  if (!project) return
  const back = document.activeElement
  const dialog = el("dialog", { className: "sheet aicsheet", "aria-labelledby": "aictitle" })
  const done = () => {
    if (!dialog.open) return
    dialog.close()
    dialog.remove()
    back?.focus?.()
  }
  const x = el("button", {
    type: "button",
    className: "iconbtn",
    "aria-label": "Close",
    onclick: done,
  })
  x.innerHTML =
    '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>'
  const body = el(
    "div",
    { className: "aicreview", "aria-live": "polite" },
    el("p", { className: "muted", textContent: `Reading the kit from ${aicAppName()}…` }),
  )
  dialog.append(
    el(
      "header",
      { className: "confirmhead" },
      el("h2", { id: "aictitle", textContent: "Review the kit" }),
      x,
    ),
    body,
  )
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault()
    done()
  })
  document.body.append(dialog)
  dialog.showModal()
  x.focus()

  const repo = currentRepo
  const got = await aicPost("review", { project, repo })
  if (got.error) {
    body.replaceChildren(
      el("p", {
        className: "kerr",
        role: "alert",
        textContent: got.message || "The kit couldn't be read.",
      }),
      el(
        "div",
        { className: "actions" },
        el("button", {
          type: "button",
          className: "btn small",
          textContent: "Close",
          onclick: done,
        }),
      ),
    )
    return
  }
  const r = got.review
  const boxes = []
  const row = (group, id, status, title, detail, meta) => {
    const usable = status === "new" || status === "changed"
    const box = el("input", { type: "checkbox", checked: usable, disabled: !usable })
    box.dataset.group = group
    box.dataset.id = id
    if (usable) boxes.push(box)
    return el(
      "label",
      { className: `aicrow${usable ? "" : " off"}` },
      box,
      el(
        "span",
        { className: "aictext" },
        el("strong", { textContent: title }),
        meta ? el("span", { className: "muted small", textContent: meta }) : null,
        detail ? el("span", { className: "aicdetail", textContent: detail }) : null,
      ),
      el("span", { className: `aicpill aic-${status}`, textContent: AIC_STATUS_LABEL[status] }),
    )
  }
  const group = (title, help, rows) =>
    rows.length
      ? el(
          "section",
          { className: "aicgroup" },
          el("h3", { textContent: title }),
          el("p", { className: "muted small", textContent: help }),
          ...rows,
        )
      : null
  const lensRows = r.lenses
    .filter((l) => l.status !== "empty")
    .map((l) =>
      row(
        "lenses",
        l.lens,
        l.status,
        `${l.lens} lens`,
        l.text,
        l.status === "too-long"
          ? `This lens has room for ${l.room} more characters; the addition is ${l.text.length}. Shorten the lens in Customize, then review again.`
          : `${l.text.length} characters, added in one marked block at the end of ${l.lens.toLowerCase()}.md`,
      ),
    )
  const itemRows = r.items.map((i) =>
    row(
      "items",
      i.id,
      i.status,
      i.name,
      i.text,
      `${AIC_KIND_LABEL[i.kind]}${i.kind === "hook" && i.when ? `, ${AIC_WHEN_LABEL[i.when]}` : ""}`,
    ),
  )
  const memoryRows = r.memories.map((m) =>
    row("memories", m.text, m.status, m.text, "", m.topics.length ? m.topics.join(" · ") : ""),
  )
  const templateRows = r.templates.map((t) => {
    const line = row("templates", t.slug, t.status, t.name, t.blurb, t.uses)
    const thumb = el("span", { className: "aicthumb" }, window.replicaWireframe(t))
    thumb.setAttribute("aria-hidden", "true")
    line.insertBefore(thumb, line.children[1])
    return line
  })
  const count = el("span", { className: "muted small" })
  const apply = el("button", {
    type: "button",
    className: "btn small primary",
    textContent: "Apply what's ticked",
  })
  const sync = () => {
    const n = boxes.filter((b) => b.checked).length
    count.textContent = boxes.length
      ? `${n} of ${boxes.length} ticked`
      : "Everything this kit proposes is already in place."
    apply.disabled = !n
  }
  boxes.forEach((b) => b.addEventListener("change", sync))
  const err = el("p", { className: "kerr", role: "alert", hidden: true })
  apply.onclick = async () => {
    const choice = { lenses: [], items: [], memories: [], templates: [] }
    for (const b of boxes) if (b.checked) choice[b.dataset.group].push(b.dataset.id)
    apply.disabled = true
    apply.textContent = "Applying…"
    const out = await aicPost("apply", { project, hash: got.hash, repo, choice })
    apply.textContent = "Apply what's ticked"
    if (out.error) {
      err.textContent = out.message || "Nothing was applied."
      err.hidden = false
      sync()
      return
    }
    aicStatus = out.status
    aicTemplates = (await aicGet("api/aicreatives/templates"))?.templates ?? []
    // app.js caches these; drop them so Customize, Lenses and Memories show what was just applied.
    custom = null
    lensFiles = null
    loadMemories(true)
    done()
    toast(`Applied: ${aicCounts(out.applied)}`)
    redrawCreate()
    if (!$("set-aicreatives").hidden) renderAicSettings(false)
  }
  const theme = r.theme
    ? el(
        "p",
        { className: "aictheme muted small" },
        "Brand roles in this kit: ",
        ...["background", "foreground", "primary", "border"].map((k) => {
          const sw = el("span", { className: "aicswatch", title: `${k} ${r.theme[k]}` })
          sw.style.background = r.theme[k]
          return sw
        }),
        r.theme.fontHeading ? ` ${r.theme.fontHeading}` : "",
        r.theme.fontSans && r.theme.fontSans !== r.theme.fontHeading
          ? ` · ${r.theme.fontSans}`
          : "",
      )
    : null
  body.replaceChildren(
    el(
      "p",
      { className: "muted" },
      el("strong", { textContent: got.project.name }),
      `, kit ${aicShort(got.hash)}. ${got.readiness.ready} readiness check${got.readiness.ready === 1 ? "" : "s"} ready${got.readiness.attention ? `, ${got.readiness.attention} need attention in the studio` : ""}. Nothing is applied until you choose Apply.`,
    ),
    theme,
    group(
      "Lenses",
      "Text from the creative team's approved decisions, added to how Copilot reads every brief.",
      lensRows,
    ),
    group(
      "Guardrails, skills, hooks and project defaults",
      "Added to Customize, where you can edit or switch off each one.",
      itemRows,
    ),
    group(
      "Memories",
      `Decisions saved for ${repo}. Copilot uses saved memories in every plan and says which it used.`,
      memoryRows,
    ),
    group(
      "Team templates",
      "Screens from the product model, added to the Create page as starting layouts.",
      templateRows,
    ),
    err,
    el(
      "div",
      { className: "actions aicactions" },
      count,
      el("button", {
        type: "button",
        className: "btn small",
        textContent: "Cancel",
        onclick: done,
      }),
      apply,
    ),
  )
  sync()
}

// ---------- Create page: team templates lead the grid; a notice says when the kit changed ----------
// Called by app.js at the end of renderCreate(). Returns how many cards it added.
window.aicCreateCards = (q) => {
  const grid = $("tplgrid")
  grid.querySelectorAll(".aiccard").forEach((n) => n.remove())
  document.getElementById("aicnotice")?.remove()
  if (aicStatus?.stale) {
    const notice = el(
      "p",
      { id: "aicnotice", className: "banner aicstale", role: "status" },
      el("strong", { textContent: `The kit changed in ${aicAppName()}. ` }),
      "Your team's design system or product model was updated. ",
      el("a", { href: "#/settings/apps", textContent: "Review what changed" }),
      ".",
    )
    grid.before(notice)
  }
  const mine = aicTemplates.filter((t) =>
    `${t.name} ${t.blurb} ${t.uses} ai creatives team`.toLowerCase().includes(q),
  )
  if (!mine.length) return 0
  grid.querySelector(".tplempty")?.remove()
  grid.prepend(
    ...mine.map((t) => {
      const thumb = el("div", { className: "thumb wfthumb" }, window.replicaWireframe(t))
      thumb.setAttribute("aria-hidden", "true")
      thumb.append(
        el("span", { className: "figmabadge aicbadge", textContent: `Team · ${aicAppName()}` }),
      )
      return el(
        "div",
        { className: "figmawrap aiccard" },
        el(
          "a",
          { className: "card", href: `#/t/${t.slug}` },
          thumb,
          el("strong", { textContent: t.name }),
          el("small", { textContent: t.blurb || t.uses }),
        ),
      )
    }),
  )
  return mine.length
}

// ---------- Share sheet: record this build on the studio handoff ----------
// Called by app.js when the Share sheet opens. Returns a section, or null when there's nothing to offer.
window.aicSharePart = (session, built) => {
  const s = aicStatus
  // Recording a build is part of the AI Creatives integration; a custom app is read only.
  if (!s?.connected || !s.applied || s.app !== "aicreatives") return null
  const note = el("p", { className: "muted small", role: "status" })
  const say = (text) => (note.textContent = text)
  say(
    !built
      ? "Build the prototype first. A build is what gets recorded."
      : s.canWrite
        ? "Adds this prototype's view-only link to the handoff your kit came from, so the creative team sees what was built."
        : "Your AI Creatives key is read only. Connect a key with write access to record builds.",
  )
  const go = el("button", {
    type: "button",
    className: "btn small",
    textContent: "Record this build",
    disabled: !built || !s.canWrite,
    onclick: async () => {
      go.disabled = true
      say("Recording…")
      const out = await aicPost("report", { session: session.id, repo: currentRepo })
      go.disabled = false
      say(
        out.error
          ? out.message || "The build wasn't recorded."
          : "Recorded on the handoff in AI Creatives.",
      )
    },
  })
  return el(
    "section",
    { className: "sharepart" },
    el("h3", { textContent: "Report back to AI Creatives" }),
    el("p", {
      className: "muted",
      textContent: `This repository's kit is ${aicShort(s.applied.hash)} from “${s.project?.name ?? "AI Creatives"}”.`,
    }),
    el("div", { className: "row" }, go),
    note,
  )
}

aicLoad()
setInterval(aicCheck, 5 * 60_000 + 5_000)
document.addEventListener("visibilitychange", aicCheck)

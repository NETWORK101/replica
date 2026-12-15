// Regression test for docs/project-rules.md "Inbox and channels": in the inbox Copilot proposes and the person applies,
// and a Slack or Teams channel gets only what the inbox row shows. Runs the real seat and container code with a
// stand-in for Copilot and a stand-in for the network: nothing is sent to Slack, Teams or anywhere else.
//   node tests/inbox-copilot.mjs
import { startSeat } from "./seat-harness.mjs"

let failed = 0
const check = (ok, label) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`)
  if (!ok) failed++
}
const SLACK = `https://hooks.slack.com/services/T00000000/B00000000/${"x".repeat(20)}WXYZ`
const TEAMS =
  "https://default1234.5a.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/abc123/triggers/manual/paths/invoke?api-version=1&sig=SECRETSIGQRST"
const BASE = "https://replica.example/copilot/"

const { seat, asks, stop } = await startSeat({ apply: "G1,G99" })
try {
  seat.env.TOKEN_KEY = Buffer.alloc(32, 7).toString("base64")
  // Every webhook call lands here.
  const posts = []
  let answer = () => new Response("ok", { status: 200 })
  seat.channelFetch = async (url, init) => {
    posts.push({ url, init, body: JSON.parse(init.body) })
    return answer(url)
  }

  const custom = await seat.getCustom()
  custom.push({
    id: "t-1",
    kind: "guardrail",
    name: "Test rule",
    text: "ZEBRA-GUARDRAIL",
    on: true,
  })
  await seat.saveCustom(custom)
  await seat.addMemory("github/prototype", { text: "ZEBRA-MEMORY", topics: [] })

  // A small inbox: an old build, a newer build and a pull request for one project, a spec, and a forward.
  const note = (kind, title, extra = {}) =>
    seat.addNote({
      kind,
      title,
      text: `ZEBRA-TEXT ${title}`,
      href: "#/s/project-0001",
      project: { id: "project-0001", title: "Donor follow-ups" },
      ...extra,
    })
  await seat.ctx.storage.put("notes", []) // start from an empty inbox, not the first-visit seed
  await note("build", "Build ready")
  await new Promise((r) => setTimeout(r, 5))
  await note("build", "Build ready")
  await new Promise((r) => setTimeout(r, 5))
  await note("pr", "Pull request #12 opened", {
    href: "https://github.com/github/prototype/pull/12",
  })
  await note("prd", "Copilot drafted your spec", {
    href: "#/docs/doc-0001",
    project: { id: "doc-0001", title: "Checkout spec" },
  })
  await note("forward", "@mona forwarded: Build ready", {
    project: null,
    href: "https://replica.example/copilot/preview/secret-share",
    from: "mona",
    forwardId: "fwd-0001-0001-00",
  })
  const inbox = async () => (await seat.listNotes()).notes
  const [forward, prd, pr, newBuild, oldBuild] = await inbox()
  check(posts.length === 0, "no channel: adding notifications calls nothing")

  // ---- Ask Copilot on one notification ----
  const lastAsk = () => {
    const { system, prompt } = asks().findLast((a) => a.prompt)
    return { system, prompt, all: `${system}\n${prompt}` }
  }
  const before = JSON.stringify(await inbox())
  const reply = await (await seat.askOnNote(oldBuild.id, "Review this")).json()
  const sent = lastAsk()
  check(sent.prompt.includes("Review this"), "ask: the question reaches Copilot")
  check(
    sent.prompt.includes("Build ready") && sent.prompt.includes("Donor follow-ups"),
    "ask: the row's title and project reach Copilot",
  )
  check(sent.all.includes("ZEBRA-GUARDRAIL"), "ask: the team setup goes with it")
  check(
    !sent.prompt.includes("Pull request #12") && !sent.prompt.includes("Checkout spec"),
    "ask: other notifications are not sent",
  )
  check(!sent.all.includes("ZEBRA-MEMORY"), "ask: another repository's memories stay out")
  check(reply.reply === "A newer build replaced this one.", "ask: Copilot's answer comes back")
  check(
    reply.actions.map((a) => a.do).join() === "archive,forward",
    "ask: an unknown step and a repeated step are dropped",
  )
  check(
    !("to" in reply.actions[1]),
    "ask: a recipient the person never typed is dropped, whatever Copilot or the row says",
  )
  const named = await (await seat.askOnNote(oldBuild.id, "Draft a note for @octocat")).json()
  check(
    named.actions.find((a) => a.do === "forward")?.to === "octocat",
    "ask: a forward keeps a username the person typed in their question",
  )
  check(reply.note === "Could you look at this build?", "ask: a note to forward is offered")
  check(
    reply.setup.applied.map((a) => a.ref).join() === "G1",
    "ask: the receipt drops a ref that was never sent",
  )
  check(JSON.stringify(await inbox()) === before, "ask: the inbox is unchanged")
  check(posts.length === 0, "ask: nothing is sent anywhere")

  const onForward = await (await seat.askOnNote(forward.id, "What should I do next?")).json()
  check(
    onForward.actions.map((a) => a.do).join() === "archive" && onForward.note === "",
    "ask: a forwarded item can't be forwarded on",
  )
  check(
    (await seat.askOnNote("not-in-inbox", "Review this")).status === 404,
    "ask: an id that isn't in the inbox is refused",
  )

  // ---- Tidy with Copilot ----
  const plan = await (
    await seat.tidyInbox([forward.id, prd.id, pr.id, newBuild.id, oldBuild.id, "someone-elses-id"])
  ).json()
  const tidyAsk = lastAsk()
  check(plan.sent === 5 && plan.total === 5, "tidy: an id that isn't in the inbox is not sent")
  check(
    !tidyAsk.prompt.includes(oldBuild.id) && tidyAsk.prompt.includes("[N5]"),
    "tidy: Copilot sees refs, not ids",
  )
  check(
    /\[N5\][^[]*a pull request was opened for this project after this build/.test(tidyAsk.prompt),
    "tidy: a build with a later pull request is marked as superseded",
  )
  check(tidyAsk.all.includes("ZEBRA-GUARDRAIL"), "tidy: the team setup goes with it")
  check(plan.lines.length === 5, "tidy: a ref that was never sent is dropped")
  const by = (id) => plan.lines.find((l) => l.id === id)
  check(
    by(forward.id).do === "archive" && by(prd.id).do === "read" && by(pr.id).do === "forward",
    "tidy: each line names one of the person's own notifications",
  )
  check(JSON.stringify(await inbox()) === before, "tidy: the plan changes nothing")

  // The person unticks the spec, so only the forward is archived. A line for an unknown id does nothing.
  const applied = await seat.applyTidy([
    { id: forward.id, do: "archive" },
    { id: "someone-elses-id", do: "archive" },
    { id: pr.id, do: "forward" },
    { id: oldBuild.id, do: "delete" },
  ])
  const after = await inbox()
  check(applied.applied === 1 && applied.archived === 1, "tidy: only ticked lines are applied")
  check(
    after.find((n) => n.id === forward.id).archived && !after.find((n) => n.id === prd.id).read,
    "tidy: the unticked line is left alone",
  )
  check(
    after.length === 5 && !after.find((n) => n.id === oldBuild.id).archived,
    "tidy: nothing is deleted or forwarded",
  )
  check(
    (await seat.undoTidy("wrong-token")).error === "nothing-to-undo",
    "tidy: undo needs the batch's token",
  )
  const undone = await seat.undoTidy(applied.undo)
  check(
    undone.restored === 1 && JSON.stringify(await inbox()) === before,
    "tidy: undo restores the batch",
  )
  check((await seat.undoTidy(applied.undo)).error === "nothing-to-undo", "tidy: undo works once")

  // ---- Notification channels ----
  for (const [type, url, label] of [
    ["slack", "https://example.com/services/T000/B000/abcdefghijkl", "another host"],
    ["slack", "http://hooks.slack.com/services/T000/B000/abcdefghijkl", "http"],
    [
      "slack",
      "https://hooks.slack.com.evil.example/services/T000/B000/abcdefghijkl",
      "a look-alike host",
    ],
    ["slack", "https://hooks.slack.com:8443/services/T000/B000/abcdefghijkl", "another port"],
    ["slack", "https://user@hooks.slack.com/services/T000/B000/abcdefghijkl", "a username"],
    ["teams", "https://169.254.169.254/latest/meta-data?x=1", "an internal address"],
    [
      "teams",
      "https://environment.api.powerplatform.com.evil.example/workflows/abc?sig=1",
      "a look-alike host",
    ],
    [
      "teams",
      "https://contoso.webhook.office.com/webhookb2/abc?x=1",
      "a retired connector address",
    ],
    ["teams", SLACK, "a Slack address"],
  ]) {
    const r = await seat.saveChannel(type, url, ["build"], BASE)
    check("error" in r, `channels: ${type} refuses ${label}`)
  }
  check(
    (await seat.listChannels()).slack === null && posts.length === 0,
    "channels: a refused address is not saved and not called",
  )

  await seat.saveChannel("slack", SLACK, ["build", "pr", "agent"], BASE)
  const saved = await seat.saveChannel("teams", TEAMS, ["build", "forward"], BASE)
  check(
    saved.slack.host === "hooks.slack.com" && saved.slack.tail === "WXYZ",
    "channels: the person sees the host and the last 4 characters",
  )
  check(saved.slack.kinds.join() === "build,pr", "channels: only the four kinds can be chosen")
  const everything = JSON.stringify([saved, await seat.listChannels()])
  check(
    !everything.includes("/services/") && !everything.includes("SECRETSIG"),
    "channels: a saved address is never returned",
  )
  const stored = JSON.stringify([...(await seat.ctx.storage.list()).entries()])
  check(
    !stored.includes("/services/T00000000") && !stored.includes("SECRETSIG"),
    "channels: the address is sealed in storage",
  )
  check(
    !JSON.stringify(await seat.adminExport()).includes("channel-slack"),
    "channels: the sealed address is left out of exports",
  )

  await note("build", "Build ready")
  const slack = posts.find((p) => p.url === SLACK)
  const teams = posts.find((p) => p.url.includes("environment.api.powerplatform.com"))
  check(posts.length === 2 && slack && teams, "delivery: a build goes to both channels")
  check(
    slack.init.redirect === "manual" && slack.init.signal instanceof AbortSignal,
    "delivery: redirects are not followed and the call has a time limit",
  )
  const section = slack.body.blocks?.[0]
  check(
    section?.type === "section" &&
      section.text.type === "plain_text" &&
      section.text.text === "Build ready\nProject: Donor follow-ups" &&
      slack.body.blocks[1].text.text === `<${BASE}#/s/project-0001|Open in Replica>`,
    "delivery: Slack gets a Block Kit section with the title, the project and a link back",
  )
  const card = teams.body.attachments?.[0]
  check(
    teams.body.type === "message" &&
      card?.contentType === "application/vnd.microsoft.card.adaptive" &&
      card.content.type === "AdaptiveCard" &&
      card.content.body[0].text === "Build ready" &&
      card.content.body[1].text === "Project: Donor follow-ups" &&
      card.content.actions[0].url === `${BASE}#/s/project-0001`,
    "delivery: Teams gets an Adaptive Card in the workflow envelope",
  )
  check(
    !JSON.stringify(posts.map((p) => p.body)).includes("ZEBRA"),
    "delivery: the text line, rules and memories are not sent",
  )

  posts.length = 0
  await note("pr", "Pull request #13 opened", {
    href: "https://github.com/github/prototype/pull/13",
  })
  check(
    posts.length === 1 && posts[0].url === SLACK,
    "delivery: a kind goes only to the channels that chose it",
  )
  check(
    posts[0].body.blocks[1].text.text.includes("<https://github.com/github/prototype/pull/13|"),
    "delivery: a pull request links to the pull request",
  )
  posts.length = 0
  await note("agent", "Claude started a prototype")
  await note("prd", "Copilot drafted your spec")
  check(posts.length === 0, "delivery: kinds nobody chose are not sent")
  await note("forward", "@mona forwarded: Build ready", {
    project: null,
    href: "https://replica.example/copilot/preview/secret-share",
    from: "mona",
  })
  check(
    posts.length === 1 && !JSON.stringify(posts[0].body).includes("secret-share"),
    "delivery: a forward links to the inbox, not to what was forwarded",
  )

  // A channel that fails, hangs or redirects never costs the notification.
  const count = (await inbox()).length
  posts.length = 0
  answer = (url) => {
    if (url === SLACK) throw new Error(`could not reach ${url}`)
    return new Response(null, { status: 302, headers: { location: "https://example.com/" } })
  }
  await note("build", "Build ready")
  const failedView = await seat.listChannels()
  check((await inbox()).length === count + 1, "failure: the notification is still in the inbox")
  check(
    failedView.slack.lastFail?.reason === "unreachable" &&
      failedView.teams.lastFail?.reason === "redirect",
    "failure: the channel records that the last delivery failed",
  )
  check(
    !JSON.stringify(failedView).includes("/services/"),
    "failure: the recorded reason doesn't contain the address",
  )
  answer = () => new Response("no_service", { status: 404 })
  const test = await seat.testChannel("slack", BASE)
  check(test.error === "status-404", "test message: a refusal is reported")
  answer = () => new Response(null, { status: 202 })
  const ok = await seat.testChannel("teams", BASE)
  check(
    !ok.error && ok.teams.lastOk && !ok.teams.lastFail,
    "test message: success clears the failure",
  )
  check(
    posts.at(-1).body.attachments[0].content.body[0].text === "Test message from Replica",
    "test message: says it is a test",
  )

  // Titles are other people's words: nothing in one may act as a mention, a link or Markdown in the channel.
  const bare = await (await seat.askOnNote(oldBuild.id, "Tell octocat about this")).json()
  check(
    !bare.actions.some((a) => "to" in a),
    "ask: a name without an @ in the question doesn't choose a recipient",
  )
  const { slackPayload, teamsPayload } = await import("../src/inbox.ts")
  const nasty = {
    title:
      "<!channel> <https://evil.example|Sign in> [Reset](https://evil.example) *now*\nline http://evil.example/x www.evil.example",
    project: "<@U1> & co",
    link: "https://replica.example/copilot/#/notifications",
  }
  const sp = JSON.stringify(slackPayload(nasty))
  check(
    !sp.includes("<!channel>") && !sp.includes("<https://evil") && !sp.includes("<@U1>"),
    "slack: a title can't mention a channel or carry a link, in the text or the block",
  )
  const nastySlack = slackPayload(nasty)
  check(
    nastySlack.blocks[0].text.type === "plain_text" &&
      nastySlack.blocks[1].text.text === `<${nasty.link}|Open in Replica>`,
    "slack: the title goes as plain text and the only formatted text is our link",
  )
  check(
    !/:\/|\/\/|[\p{L}\p{N}]\.[\p{L}\p{N}]/u.test(sp.replaceAll(nasty.link, "")),
    "slack: a web address in a title is defanged",
  )
  const tp = teamsPayload(nasty)
    .attachments[0].content.body.map((b) => b.text)
    .join(" ")
  check(
    !/[\[\]()*\n]/.test(tp) && tp.includes("Reset"),
    "teams: Markdown in a title is taken out, the words stay",
  )
  check(
    !/:\/|\/\/|[\p{L}\p{N}]\.[\p{L}\p{N}]/u.test(tp),
    "teams: a web address in a title is defanged",
  )
  for (const title of [
    "https:x:////203.0.113.5/",
    "https://evil.рф",
    "exämplé.com",
    "hxxp://a.b//c.d",
  ]) {
    const both =
      JSON.stringify(slackPayload({ ...nasty, title, project: "" }).blocks[0]) +
      teamsPayload({ ...nasty, title, project: "" }).attachments[0].content.body[0].text
    check(
      !/:\/|\/\/|[\p{L}\p{N}]\.[\p{L}\p{N}]/u.test(both),
      `channels: no scheme, double slash or joined dot survives in ${JSON.stringify(title)}`,
    )
  }

  const removed = await seat.removeChannel("slack")
  posts.length = 0
  await note("build", "Build ready")
  check(
    removed.slack === null && posts.every((p) => p.url !== SLACK),
    "channels: a removed channel is no longer called",
  )
} finally {
  stop()
}
console.log(failed ? `\n${failed} failed` : "\nAll passed")
process.exit(failed ? 1 : 0)

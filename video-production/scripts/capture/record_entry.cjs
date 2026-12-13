// Record the public, signed-out Replica entry screen from the live site for scene 1, held on the live ASCII
// field's purple palette (the field cycles eight palettes, 15 s each).
// Usage: node scripts/capture/record_entry.cjs  (needs Playwright and ffmpeg; writes assets/footage/01-introduction.mp4)
// A new isolated browser context: no profile, cookies or storage. It never clicks Sign in.
const { chromium } = require("playwright")
const { execFileSync } = require("child_process")
const fs = require("fs")
const os = require("os")
const path = require("path")

const SITE = "https://replica.agentsandhumans.ai/"
const PURPLE = [0x7a, 0x4f, 0xe0] // the purple entry in copilot-poc/public/dither.js
const LENGTH = 13.5
const root = path.resolve(__dirname, "../..")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "replica-capture-"))

// Share of the field's painted cells that are close to the purple palette.
const purpleShare = (page) =>
  page.evaluate(([r0, g0, b0]) => {
    const c = document.querySelector(".dithercanvas")
    if (!c || !c.width) return 0
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data
    let hit = 0, painted = 0
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue
      painted++
      if (Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) < 90) hit++
    }
    return painted ? hit / painted : 0
  }, PURPLE)

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, colorScheme: "light",
    recordVideo: { dir: tmp, size: { width: 1920, height: 1080 } } })
  const t0 = Date.now()
  const page = await ctx.newPage()
  await page.goto(SITE, { waitUntil: "networkidle", timeout: 45000 })
  if (new URL(page.url()).host !== "replica.agentsandhumans.ai") throw new Error(`Unexpected host: ${page.url()}`)
  await page.mouse.move(900, 700)
  let start = null
  for (const deadline = Date.now() + 140000; Date.now() < deadline; await page.waitForTimeout(250)) {
    if ((await purpleShare(page)) > 0.35) { start = (Date.now() - t0) / 1000; break }
  }
  if (start === null) throw new Error("The live field never reached its purple palette")
  await page.waitForTimeout((LENGTH + 0.5) * 1000)
  const landed = page.url()
  const video = await page.video().path()
  await ctx.close()
  await browser.close()
  const out = path.join(root, "assets/footage/01-introduction.mp4")
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(start), "-i", video, "-t", String(LENGTH),
    "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-an", out])
  fs.writeFileSync(out.replace(/\.mp4$/, ".source.json"), JSON.stringify({ url: SITE, landed,
    captured: new Date().toISOString().slice(0, 10), state: "signed out, public entry screen",
    method: "Playwright, new isolated Chromium context: no profile, cookies or storage; never clicks Sign in",
    viewport: "1920x1080", segment: `${LENGTH} s from the moment the live field turned purple`, file: "01-introduction.mp4" }, null, 2) + "\n")
  console.log(`Wrote ${out}`)
})().catch((e) => { console.error(e.message); process.exit(1) })

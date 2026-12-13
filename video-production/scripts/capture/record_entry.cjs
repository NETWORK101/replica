// Record the public, signed-out Replica entry screen from the live site for scene 1.
// Usage: node scripts/capture/record_entry.cjs  (needs Playwright and ffmpeg; writes assets/footage/01-introduction.mp4)
// A new isolated browser context: no profile, cookies or storage. It never clicks Sign in.
const { chromium } = require("playwright")
const { execFileSync } = require("child_process")
const fs = require("fs")
const path = require("path")

const SITE = "https://replica.agentsandhumans.ai/copilot/"
const root = path.resolve(__dirname, "../..")
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "replica-capture-"))

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, colorScheme: "light",
    recordVideo: { dir: tmp, size: { width: 1920, height: 1080 } } })
  const page = await ctx.newPage()
  const t0 = Date.now()
  await page.goto(SITE, { waitUntil: "networkidle", timeout: 45000 })
  const loaded = (Date.now() - t0) / 1000
  if (new URL(page.url()).host !== "replica.agentsandhumans.ai") throw new Error(`Unexpected host: ${page.url()}`)
  await page.mouse.move(900, 700)
  await page.waitForTimeout(11000)
  await page.mouse.move(470, 1010, { steps: 40 }) // drift toward Sign in; never click
  await page.waitForTimeout(2000)
  const video = await page.video().path()
  await ctx.close()
  await browser.close()
  const out = path.join(root, "assets/footage/01-introduction.mp4")
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(loaded + 0.1), "-i", video, "-t", "13.5",
    "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-an", out])
  fs.writeFileSync(out.replace(/\.mp4$/, ".source.json"), JSON.stringify({ url: SITE, captured: new Date().toISOString().slice(0, 10),
    state: "signed out, public entry screen", method: "Playwright, new isolated Chromium context; capture ends before any sign-in",
    viewport: "1920x1080", file: "01-introduction.mp4" }, null, 2) + "\n")
  console.log(`Wrote ${out}`)
})().catch((e) => { console.error(e.message); process.exit(1) })

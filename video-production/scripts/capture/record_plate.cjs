// Record the slide background: Replica's ASCII Gradient from the published Replica Storybook (gh-pages branch),
// in the palette named in brand.json "slides".
// Usage: node scripts/capture/record_plate.cjs  (needs git, Python 3, Playwright and ffmpeg)
const { chromium } = require("playwright")
const { execFileSync, spawn } = require("child_process")
const fs = require("fs")
const os = require("os")
const path = require("path")

const root = path.resolve(__dirname, "../..")
const brand = JSON.parse(fs.readFileSync(path.join(root, "brand.json"), "utf8")).slides
const repo = execFileSync("git", ["-C", root, "rev-parse", "--show-toplevel"]).toString().trim()
const site = fs.mkdtempSync(path.join(os.tmpdir(), "replica-storybook-"))
const vids = fs.mkdtempSync(path.join(os.tmpdir(), "replica-plate-"))
const PORT = 6107

;(async () => {
  execFileSync("git", ["-C", repo, "fetch", "--quiet", "origin", "gh-pages"])
  const commit = execFileSync("git", ["-C", repo, "rev-parse", "--short", "FETCH_HEAD"]).toString().trim()
  execFileSync("sh", ["-c", `git -C "${repo}" archive FETCH_HEAD | tar -x -C "${site}"`])
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: site, stdio: "ignore" })
  await new Promise((r) => setTimeout(r, 1000))
  const args = Object.entries(brand.args).map(([k, v]) => `${k}:!hex(${v.slice(1)})`).join(";")
  const query = `iframe.html?viewMode=story&id=${brand.story_id}&args=${args}`
  try {
    const browser = await chromium.launch()
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 },
      recordVideo: { dir: vids, size: { width: 1920, height: 1080 } } })
    const page = await ctx.newPage()
    await page.goto(`http://127.0.0.1:${PORT}/${query}`, { waitUntil: "networkidle" })
    // The story's corner pause control is UI, not part of the field: hide it for a clean plate.
    await page.addStyleTag({ content: "button { opacity: 0 !important; }" })
    await page.waitForTimeout(32000)
    const video = await page.video().path()
    await ctx.close()
    await browser.close()
    const out = path.join(root, brand.plate)
    execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "2", "-i", video, "-t", "29",
      "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-an", out])
    fs.writeFileSync(out.replace(/\.mp4$/, ".source.json"), JSON.stringify({
      url: `https://network101.github.io/replica/${query}`, build: `gh-pages branch ${commit}, served locally`,
      component: "hub/client/pages/home-index-page/ascii-gradient", captured: new Date().toISOString().slice(0, 10),
      note: "The story's corner pause control is hidden for a clean plate; the field itself is unchanged.",
      viewport: "1920x1080", duration: "29 s" }, null, 2) + "\n")
    console.log(`Wrote ${out}`)
  } finally {
    server.kill()
  }
})().catch((e) => { console.error(e.message); process.exit(1) })

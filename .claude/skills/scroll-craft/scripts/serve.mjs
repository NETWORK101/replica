#!/usr/bin/env node
/**
 * scrollcraft static server.
 *
 * A scrollcraft page cannot be verified from file://. The engine fetches each
 * clip as a Blob, and file:// fetches are blocked by CORS in every browser, so
 * the page silently falls back to posters and looks fine while proving nothing.
 * Serve it.
 *
 *   node serve.mjs --root builds/perkform --port 4500
 *   node serve.mjs --root builds/perkform --port 4500 --lan   # real-phone test
 *
 * Binds to 127.0.0.1 by default, so nothing else on the network can read the
 * folder. --lan binds every interface for testing on a phone over Wi-Fi, and
 * makes everything under the root readable by anyone on that network while it
 * runs.
 *
 * Only requests addressed to this machine are answered (localhost, 127.0.0.1,
 * and with --lan its own network addresses), so a website that points its own
 * domain at 127.0.0.1 can't read the files.
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); return i > -1 && argv[i + 1] ? argv[i + 1] : d; };

// Links resolved, so a file is compared with where the root really is.
const ROOT = fs.realpathSync(path.resolve(arg("--root", ".")));
const PORT = parseInt(arg("--port", "4500"), 10);
const LAN = argv.includes("--lan");
const HOST = LAN ? "0.0.0.0" : "127.0.0.1";
// With the separator, a root of builds/acme can't also serve builds/acme-v2.
const BASE = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json",
  ".mp4": "video/mp4", ".webm": "video/webm",
  ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".woff2": "font/woff2",
};

const lanAddresses = () => Object.values(os.networkInterfaces())
  .flatMap((addrs) => addrs || [])
  .filter((a) => a.family === "IPv4" && !a.internal)
  .map((a) => a.address);

// Read per request, so a phone test survives the laptop changing networks.
function allowedHost(host) {
  const names = ["localhost", "127.0.0.1", ...(LAN ? lanAddresses() : [])];
  return names.some((n) => host === `${n}:${PORT}` || (PORT === 80 && host === n));
}

http.createServer((req, res) => {
  if (!allowedHost((req.headers.host || "").toLowerCase())) {
    res.writeHead(403).end("forbidden host"); return;
  }
  // A malformed escape (e.g. /%E0%A4%A) makes decodeURIComponent throw, which
  // would otherwise take the whole server down.
  let url;
  try { url = decodeURIComponent(req.url.split("?")[0]); }
  catch { res.writeHead(400).end("bad request"); return; }
  let file = path.join(ROOT, url === "/" ? "/index.html" : url);

  // Refuse to serve outside the root even if the path walks up.
  if (file !== ROOT && !file.startsWith(BASE)) { res.writeHead(403).end("forbidden"); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  // realpath also follows links: one inside the root can't serve a file outside it.
  try { file = fs.realpathSync(file); }
  catch { res.writeHead(404).end("not found"); return; }
  if (!file.startsWith(BASE)) { res.writeHead(403).end("forbidden"); return; }

  const ext = path.extname(file).toLowerCase();
  const stat = fs.statSync(file);
  res.writeHead(200, {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    // No caching: verification loops re-shoot the same URLs after edits, and a
    // cached clip or stylesheet makes you screenshot the previous build.
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes",
  });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, HOST, () => {
  console.log(`scrollcraft: ${ROOT}\n  http://localhost:${PORT}`);
  if (!LAN) return;
  for (const address of lanAddresses()) console.log(`  http://${address}:${PORT}  (LAN)`);
  console.log("  --lan: everything under the root is readable by anyone on this network until you stop the server.");
});

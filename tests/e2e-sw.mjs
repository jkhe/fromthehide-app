/* Service worker checks: full offline use, and the update line.
   Usage: node tests/e2e-sw.mjs   (needs playwright; uses Chromium)
   Serves a temporary copy of public/ so it can publish a "new version". */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { goTo } from "./nav-helper.mjs";

const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium, devices } = require("playwright");

const src = fileURLToPath(new URL("../public/", import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fth-sw-"));
fs.cpSync(src, root, { recursive: true });

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(root, p);
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = "http://127.0.0.1:" + server.address().port;

const browser = await chromium.launch();
const d = devices["iPhone 13"];
const ctx = await browser.newContext({ viewport: d.viewport, isMobile: true, hasTouch: true, userAgent: d.userAgent });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let failed = 0;
async function step(name, fn) {
  try { await fn(); console.log("ok   " + name); }
  catch (e) { failed++; console.log("FAIL " + name + "\n     " + e.message.split("\n")[0]); }
}

await page.goto(BASE + "/");
await page.waitForSelector("#look-container-text");
await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 }).catch(() => {});
if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 });
}

await step("storage.persist() was requested", async () => {
  const ok = await page.evaluate(async () => !!(navigator.storage && navigator.storage.persisted));
  assert.ok(ok);
});

await step("every app file is precached", async () => {
  const keys = await page.evaluate(async () => {
    const c = await caches.open((await caches.keys())[0]);
    return (await c.keys()).map((r) => new URL(r.url).pathname);
  });
  for (const p of ["/", "/css/app.css", "/js/app.js", "/js/look.js", "/decks/core.json", "/decks/index.json", "/manifest.json", "/icons/icon-192.png"]) {
    assert.ok(keys.includes(p), "missing " + p);
  }
  /* every file under js/ and decks/, subfolders included (js/vendor/) */
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) =>
    (d.isDirectory() ? walk(dir + "/" + d.name) : d.name.startsWith(".") ? [] : ["/" + dir + "/" + d.name]));
  [...walk("js"), ...walk("decks")].forEach((f) => assert.ok(keys.includes(f), "not precached: " + f));
});

await step("works fully offline: reload, draw, colour, log, locations", async () => {
  await ctx.setOffline(true);
  server.close();
  await page.reload();
  await page.waitForSelector("#look-container-text");
  await page.click("#look-next-btn");
  await goTo(page, "colour", "click");
  await page.click('.subnav-btn[data-subview="pairings"]');
  await page.click("#new-pairing-btn");
  await goTo(page, "log", "click");
  await page.fill("#log-shade-input", "Rust");
  await page.click("#log-add-btn");
  assert.match(await page.locator("#log-list").innerText(), /Rust/);
  await goTo(page, "locations", "click");
  assert.match(await page.locator("#locations-sections").innerText(), /Brockley/);
  await page.goto(BASE + "/?c=core-c010&a=core-a001");
  await page.waitForSelector("#look-container-text");
  await ctx.setOffline(false);
});

await step("a new version shows the update line, and a tap reloads into it", async () => {
  await new Promise((r) => { server.listen(Number(new URL(BASE).port), "127.0.0.1", r); });
  const swPath = path.join(root, "sw.js");
  fs.writeFileSync(swPath, fs.readFileSync(swPath, "utf8").replace(/from-the-hide-v\d+/, "from-the-hide-v999"));
  assert.ok(await page.locator("#update-line").isHidden());
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForSelector("#update-line:not([hidden])", { timeout: 15000 });
  assert.equal(await page.locator("#update-line").innerText(), "update available, tap to reload");
  await Promise.all([page.waitForNavigation(), page.click("#update-line")]);
  await page.waitForSelector("#look-body > *");
  const names = await page.evaluate(() => caches.keys());
  assert.deepEqual(names, ["from-the-hide-v999"]);
  assert.ok(await page.locator("#update-line").isHidden());
});

await step("no page errors", async () => assert.deepEqual(errors, []));

await browser.close();
server.close();
fs.rmSync(root, { recursive: true, force: true });
process.exit(failed ? 1 : 0);

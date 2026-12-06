/* The real phone path: export from the old app, import into the new one.
   Usage: serve legacy/ and public/ on two ports, then
     node tests/e2e-legacy.mjs http://127.0.0.1:8732 http://127.0.0.1:8731 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { v0Fixture } from "./fixtures-v0.mjs";
import { goTo } from "./nav-helper.mjs";

const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium, devices } = require("playwright");
const [OLD, NEW] = [process.argv[2], process.argv[3]];
const d = devices["iPhone 13"];
const browser = await chromium.launch();
const opts = { viewport: d.viewport, isMobile: true, hasTouch: true, userAgent: d.userAgent, acceptDownloads: true };

// old app with real-shaped data
const c1 = await browser.newContext(opts);
const p1 = await c1.newPage();
const errs = [];
p1.on("pageerror", (e) => errs.push(e.message));
await p1.goto(OLD + "/manifest.json");
await p1.evaluate((data) => { localStorage.clear(); Object.keys(data).forEach((k) => localStorage.setItem(k, data[k])); }, v0Fixture());
await p1.goto(OLD + "/");
assert.match(await p1.locator(".moved-text").innerText(), /moved to app\.fromthehide\.uk/);
await p1.evaluate(() => { navigator.canShare = undefined; });
const [dl] = await Promise.all([p1.waitForEvent("download"), p1.click("#moved-export-btn")]);
assert.match(dl.suggestedFilename(), /^from-the-hide-backup-\d{4}-\d{2}-\d{2}\.json$/);
const file = path.join(os.tmpdir(), dl.suggestedFilename());
await dl.saveAs(file);
// old app still works as before
assert.ok(await p1.locator("#look-body").innerText());
assert.deepEqual(errs, []);
console.log("ok   old app exports a backup and still works");

// new app on a different origin, empty
const c2 = await browser.newContext(opts);
const p2 = await c2.newPage();
await p2.goto(NEW + "/");
await p2.waitForSelector("#look-body > *");
await goTo(p2, "settings", "click");
await p2.setInputFiles("#import-file", file);
await p2.waitForSelector(".import-summary");
const t = await p2.locator(".import-summary").innerText();
assert.match(t, /5 log entries \(1 pair\)/);
assert.match(t, /older version of the app/);
await Promise.all([p2.waitForNavigation(), p2.locator(".import-summary button", { hasText: "REPLACE" }).click()]);
await p2.waitForSelector("#look-body > *");
const after = await p2.evaluate(() => ({
  v: localStorage.getItem("fth-schema-version"),
  scores: JSON.parse(localStorage.getItem("fth-prompt-scores")),
  today: JSON.parse(localStorage.getItem("fth-lenses-today")),
  count: localStorage.getItem("fth-session-count"),
  sessions: JSON.parse(localStorage.getItem("fth-location-sessions"))
}));
assert.equal(after.v, "5");
assert.equal(after.scores["core-c001"], 3);
assert.deepEqual(after.today, ["ricoh-28", "skopar-50", "telyt-180"]);
assert.equal(after.sessions.battersea.length, 2);
console.log("ok   new app imports it, converting to the new format");
await browser.close();

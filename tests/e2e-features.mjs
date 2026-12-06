/* End-to-end checks for the features added in version 27 onwards, on an
   iPhone-sized WebKit page with touch.
   Usage: serve public/ on a port, then
     PW_FROM=~/Code/test-tools/ node tests/e2e-features.mjs http://127.0.0.1:8731 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { jpegWithExif } from "./exif-fixture.mjs";
import { goTo } from "./nav-helper.mjs";

const require = createRequire(process.env.PW_FROM || import.meta.url);
const { webkit, devices } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:8731";
const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));

let failed = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log("ok   " + name);
  } catch (e) {
    failed++;
    console.log("FAIL " + name + "\n     " + e.message.split("\n").slice(0, 8).join("\n     "));
  }
}

const browser = await webkit.launch();

/* A Home Screen app with notifications allowed: iOS checks stubbed, server stubbed. */
async function freshPage(seed, opts) {
  /* service workers blocked so the stubbed /api routes are used (offline is covered by e2e-sw.mjs) */
  const ctx = await browser.newContext(Object.assign({}, devices["iPhone 13"], { serviceWorkers: "block" }, (opts && opts.ctx) || {}));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const posted = [];
  await page.route("**/api/settings", async (r) => { posted.push(JSON.parse(r.request().postData())); await r.fulfill({ json: { ok: true } }); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { get: () => true });
    if (!("PushManager" in window)) window.PushManager = function () {};
    if (!("Notification" in window)) window.Notification = { requestPermission: async () => "granted" };
    Object.defineProperty(window.Notification, "permission", { get: () => "granted", configurable: true });
  });
  await page.goto(BASE + "/manifest.json");
  await page.evaluate((data) => {
    localStorage.clear();
    Object.keys(data || {}).forEach((k) => localStorage.setItem(k, data[k]));
  }, seed || {});
  await page.goto(BASE + "/");
  await page.waitForSelector("#look-body > *");
  return { ctx, page, errors, posted };
}

/* ---------- 2. notification days, windows and holiday ---------- */

const oldPush = {
  enabled: true, endpoint: "https://web.push.apple.com/e2e",
  weekly: { enabled: true, day: 6, time: "08:30" },
  random: { enabled: true, min: 1, max: 3, start: "09:00", end: "19:00", kinds: ["pair"] }
};

{
  const { ctx, page, errors, posted } = await freshPage({ "fth-schema-version": "2", "fth-push": JSON.stringify(oldPush), "fth-decks-enabled": '["core"]' });

  await step("notifications: old settings migrate to day switches and two windows", async () => {
    const s = await page.evaluate(() => ({ v: localStorage.getItem("fth-schema-version"), push: JSON.parse(localStorage.getItem("fth-push")), snap: !!localStorage.getItem("fth-pre-v3-snapshot") }));
    assert.equal(s.v, "5");
    assert.ok(s.snap);
    assert.deepEqual(s.push.random.kinds, ["pair"]);
    assert.deepEqual(s.push.random.weekday, { start: "16:30", end: "19:00" });
    assert.deepEqual(s.push.random.weekend, { start: "09:00", end: "18:00" });
  });

  await step("notifications: Settings shows the one-line summary", async () => {
    await goTo(page, "settings", "click");
    await page.waitForSelector("#settings.active");
    await page.waitForSelector("#settings-notifications .notif-days");
    const text = await page.locator("#settings-notifications").innerText();
    assert.match(text, /1-3 a day\. Weekdays 16:30-19:00, weekends 09:00-18:00\./i);
  });

  await step("notifications: switching weekdays off saves and updates the summary", async () => {
    for (const d of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
      await page.locator('#settings-notifications .notif-days button[aria-label="' + d + '"]').tap();
      await page.waitForFunction((day) => document.querySelector('#settings-notifications .notif-days button[aria-label="' + day + '"]').getAttribute("aria-pressed") === "false", d);
    }
    const last = posted[posted.length - 1].settings.random;
    assert.deepEqual(last.days, [true, false, false, false, false, false, true]);
    assert.match(await page.locator("#settings-notifications").innerText(), /1-3 a day\. Weekends 09:00-18:00\./i);
  });

  await step("notifications: changing the weekend window saves it", async () => {
    await page.fill('input[aria-label="weekends from"]', "10:00");
    await page.locator('input[aria-label="weekends from"]').dispatchEvent("change");
    await page.waitForFunction(() => /weekends 10:00-18:00/i.test(document.querySelector("#settings-notifications").innerText));
    assert.deepEqual(posted[posted.length - 1].settings.random.weekend, { start: "10:00", end: "18:00" });
  });

  await step("notifications: a window under an hour is refused", async () => {
    const n = posted.length;
    await page.fill('input[aria-label="weekdays until"]', "16:45");
    await page.locator('input[aria-label="weekdays until"]').dispatchEvent("change");
    await page.waitForFunction(() => /at least an hour/.test(document.querySelector("#settings-notifications").innerText));
    assert.equal(posted.length, n);
  });

  await step("notifications: holiday mode turns on with dates and saves", async () => {
    await page.locator('#settings-notifications button[aria-label="Holiday mode"]').tap();
    await page.waitForFunction(() => document.querySelector('#settings-notifications button[aria-label="Holiday mode"]').getAttribute("aria-pressed") === "true");
    const h = posted[posted.length - 1].settings.random.holiday;
    assert.equal(h.enabled, true);
    assert.match(h.from, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(h.until > h.from);
    assert.match(await page.locator("#settings-notifications").innerText(), /every day, weekend hours/i);
  });

  await step("notifications: the old weekly reminder shows as DAY AHEAD, Saturday and Sunday 08:30; days and time save", async () => {
    const text = await page.locator("#settings-notifications").innerText();
    assert.match(text, /Sat, Sun at 08:30: the day's conditions and a pair for them/i);
    assert.match(text, /Conditions change/i);
    await page.locator('#settings-notifications .notif-dayahead-days button[aria-label="Friday"]').tap();
    await page.waitForFunction(() => /Fri, Sat, Sun at 08:30/i.test(document.querySelector("#settings-notifications").innerText));
    assert.deepEqual(posted[posted.length - 1].settings.dayAhead, { enabled: true, days: [true, false, false, false, false, true, true], time: "08:30" });
    await page.fill(".notif-dayahead-time", "07:45");
    await page.locator(".notif-dayahead-time").dispatchEvent("change");
    await page.waitForFunction(() => /Fri, Sat, Sun at 07:45/i.test(document.querySelector("#settings-notifications").innerText));
    assert.equal(posted[posted.length - 1].settings.weekly, undefined);
    /* the stored weekly settings are left as they were */
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("fth-push")).weekly), { enabled: true, day: 6, time: "08:30" });
    await page.locator('#settings-notifications button[aria-label="Conditions change notifications"]').tap();
    await page.waitForFunction(() => document.querySelector('#settings-notifications button[aria-label="Conditions change notifications"]').getAttribute("aria-pressed") === "false");
    assert.deepEqual(posted[posted.length - 1].settings.change, { enabled: false });
    /* usage counts never go to the server */
    assert.equal(JSON.stringify(posted).indexOf("screen:"), -1);
  });

  await step("notifications: no page errors", async () => assert.deepEqual(errors, []));
  await ctx.close();
}

/* ---------- 3. RETIRE and DOESN'T FIT on LOOK ---------- */
{
  const { ctx, page, errors } = await freshPage({});
  const ids = () => page.evaluate(() => ({ r: JSON.parse(localStorage.getItem("fth-prompts-retired") || "[]"), n: JSON.parse(localStorage.getItem("fth-pairs-notfit") || "[]") }));
  const textOf = (id) => [].concat(core.containers, core.attentions, core.lensContainers).find((p) => p.id === id).text;
  const current = () => page.evaluate(() => ({ c: document.getElementById("look-container-text").innerText, a: document.getElementById("look-attention-text").innerText }));

  await step("look: the ··· menu is closed until tapped; KEPT IT and SKIP stay", async () => {
    assert.equal(await page.locator("#look-more").isVisible(), false);
    assert.equal(await page.locator("#feedback-keep-btn").isVisible(), true);
    assert.equal(await page.locator("#feedback-skip-btn").isVisible(), true);
    await page.locator("#look-more-btn").tap();
    assert.equal(await page.locator("#look-more").isVisible(), true);
    assert.deepEqual(await page.locator("#look-more .look-more-item").allInnerTexts(), ["retire container", "retire attention", "doesn't fit"].map((t) => t));
  });

  await step("look: RETIRE CONTAINER stores the id and draws a new pair", async () => {
    const before = await current();
    await page.locator('[data-curate="retire-container"]').tap();
    const { r } = await ids();
    assert.equal(r.length, 1);
    assert.equal(textOf(r[0].id), before.c);
    assert.notEqual((await current()).c, before.c);
    assert.match(await page.locator("#look-note").innerText(), /Container retired/);
  });

  await step("look: RETIRE ATTENTION and DOESN'T FIT", async () => {
    let before = await current();
    await page.locator("#look-more-btn").tap();
    await page.locator('[data-curate="retire-attention"]').tap();
    let { r } = await ids();
    assert.equal(r.length, 2);
    assert.equal(textOf(r[1].id), before.a);
    before = await current();
    await page.locator("#look-more-btn").tap();
    await page.locator('[data-curate="not-fit"]').tap();
    const { n } = await ids();
    assert.equal(n.length, 1);
    assert.equal(textOf(n[0].c), before.c);
    assert.equal(textOf(n[0].a), before.a);
  });

  await step("look: retired prompts don't come back over many draws", async () => {
    const { r } = await ids();
    const banned = r.map((x) => textOf(x.id));
    for (let i = 0; i < 120; i++) {
      await page.click("#look-next-btn");
      const p = await current();
      assert.ok(banned.indexOf(p.c) === -1 && banned.indexOf(p.a) === -1, "retired prompt drawn");
    }
  });

  await step("settings: RETIRED and DOESN'T FIT lists, RESTORE puts them back", async () => {
    await goTo(page, "settings", "click");
    await page.waitForSelector("#settings.active");
    const text = await page.locator("#settings-decks").innerText();
    assert.match(text, /retired \(2\)/i);
    assert.match(text, /doesn't fit \(1\)/i);
    await page.locator("#settings-decks .curation-block").nth(0).locator("button", { hasText: /restore/i }).first().tap();
    await page.locator("#settings-decks .curation-block").nth(1).locator("button", { hasText: /restore/i }).first().tap();
    const { r, n } = await ids();
    assert.equal(r.length, 1);
    assert.equal(n.length, 0);
    assert.match(await page.locator("#settings-decks").innerText(), /retired \(1\)/i);
    await page.click("#settings-close");
  });

  await step("look: no page errors", async () => assert.deepEqual(errors, []));
  await ctx.close();
}

/* ---------- 4. prompt REVIEW and COPY DECISIONS ---------- */
{
  const review = JSON.parse(fs.readFileSync(new URL("../public/decks/review.json", import.meta.url), "utf8"));
  const total = new Set(review.flags.map((f) => f.id)).size;
  const textOf = (id) => [].concat(core.containers, core.attentions, core.lensContainers).find((p) => p.id === id).text;
  const { ctx, page, errors } = await freshPage({});
  const shown = () => page.locator("#review-body .review-text").innerText();

  await step("review: Settings > Decks shows progress and opens the first flagged prompt", async () => {
    await goTo(page, "settings", "click");
    await page.waitForSelector("#settings.active");
    assert.match(await page.locator("#settings-decks").innerText(), new RegExp("0 of " + total + " reviewed", "i"));
    await page.locator("#review-open-btn").tap();
    await page.waitForSelector("#review.active");
    assert.equal(await shown(), textOf(review.flags[0].id));
    const flagText = await page.locator("#review-body").innerText();
    assert.match(flagText, new RegExp(review.flags[0].category, "i"));
  });

  let first, second, third;
  await step("review: KEEP, RETIRE and LATER", async () => {
    first = await shown();
    await page.locator("#review-body button", { hasText: "KEEP" }).tap();
    assert.match(await page.locator("#review-body").innerText(), new RegExp("1 of " + total + " reviewed"));
    second = await shown();
    assert.notEqual(second, first);
    await page.locator("#review-body button", { hasText: "RETIRE" }).tap();
    third = await shown();
    await page.locator("#review-body button", { hasText: "LATER" }).tap();
    assert.notEqual(await shown(), third);
    assert.match(await page.locator("#review-body").innerText(), new RegExp("2 of " + total + " reviewed"));
    const st = await page.evaluate(() => ({ review: JSON.parse(localStorage.getItem("fth-review")), retired: JSON.parse(localStorage.getItem("fth-prompts-retired")) }));
    assert.equal(Object.keys(st.review.decisions).length, 2);
    assert.equal(st.review.later.length, 1);
    assert.equal(textOf(st.retired[0].id), second);
  });

  await step("review: closing it updates Settings; the retired prompt is listed", async () => {
    await page.click("#review-close");
    const text = await page.locator("#settings-decks").innerText();
    assert.match(text, new RegExp("2 of " + total + " reviewed", "i"));
    assert.ok(text.indexOf(second) !== -1);
  });

  await step("COPY DECISIONS: JSON with retired, doesn't fit and review", async () => {
    /* capture what is copied (the test can't read the real clipboard) */
    await page.evaluate(() => {
      if (navigator.clipboard) navigator.clipboard.writeText = async (t) => { window.__copied = t; };
    });
    await page.locator("#copy-decisions-btn").tap();
    await page.waitForFunction(() => /Copied|Couldn't copy/.test(document.querySelector("#settings-decks").innerText));
    let json;
    if (await page.locator("#settings-decks .decisions-text").count()) {
      json = await page.locator("#settings-decks .decisions-text").inputValue();
    } else {
      json = await page.evaluate(() => window.__copied);
    }
    const d = JSON.parse(json);
    assert.equal(d.kind, "prompt-decisions");
    assert.equal(d.review.kept.length, 1);
    assert.equal(d.review.kept[0].text, first);
    assert.equal(d.retired[0].text, second);
    assert.equal(d.review.later.length, 1);
    assert.ok(Array.isArray(d.doesntFit));
  });

  await step("review: no page errors", async () => assert.deepEqual(errors, []));
  await ctx.close();
}

/* ---------- 5. phone photo import ---------- */

const baseJpg = fs.readFileSync(new URL("./fixtures/base.jpg", import.meta.url));
const BROCKLEY = { lat: 51.4652, lon: -0.0366 };
const photo = (name, opts) => ({ name: name, mimeType: "image/jpeg", buffer: jpegWithExif(baseJpg, opts) });
const photoCount = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open("fth-photos");
  req.onsuccess = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains("photos")) { db.close(); resolve([]); return; }
    const c = db.transaction("photos").objectStore("photos").getAll();
    c.onsuccess = () => { db.close(); resolve(c.result.map((r) => r.placeKey)); };
  };
}));

async function openHides(page) {
  await goTo(page, "locations", "tap");
  await page.locator('.loc-subnav-btn[data-locsubview="hides"]').tap();
  await page.waitForSelector("#locsubview-hides .photo-import-hint");
}

{
  const { ctx, page, errors } = await freshPage({ "fth-decks-enabled": '["core"]' });
  const offsite = [];
  /* the forecast is the one request that leaves the phone, and it carries nothing of yours */
  page.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:|https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=51\.4613&longitude=-0\.0386&)/.test(r.url())) offsite.push(r.url()); });
  await page.evaluate((g) => localStorage.setItem("fth-location-geo", JSON.stringify({ brockley: { lat: g.lat, lon: g.lon, at: 1 } })), BROCKLEY);
  await page.reload();
  await page.waitForSelector("#look-body > *");
  const hidesBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("fth-hides")).length);

  await step("photos: IMPORT PHONE PHOTOS picks from the library (image/*, multiple, no capture)", async () => {
    await openHides(page);
    const attrs = await page.locator("#photo-import-input").evaluate((i) => ({ type: i.type, accept: i.accept, multiple: i.multiple, capture: i.hasAttribute("capture") }));
    assert.deepEqual(attrs, { type: "file", accept: "image/*", multiple: true, capture: false });
    assert.match(await page.locator("#locsubview-hides .photo-import-hint").innerText(), /^In the picker, tap Options and switch Location on\.$/);
    assert.ok(await page.locator("label.photo-import-btn").isVisible());
  });

  await step("photos: each photo gets a plain suggestion and nothing is saved yet", async () => {
    await page.setInputFiles("#photo-import-input", [
      photo("near-1.jpg", { date: "2026:12:05 14:02:11", offset: "+00:00", lat: BROCKLEY.lat + 0.0002, lon: BROCKLEY.lon }),
      photo("near-2.jpg", { date: "2026:12:05 15:31:40", offset: "+00:00", lat: BROCKLEY.lat, lon: BROCKLEY.lon + 0.0002 }),
      photo("no-gps.jpg", { date: "2026:12:05 15:00:00", offset: "+00:00" }),
      photo("far.jpg", { date: "2026:12:04 10:00:00", offset: "+00:00", lat: 51.5007, lon: -0.1246 })
    ]);
    await page.waitForSelector(".photo-card >> nth=3");
    const cards = await page.locator(".photo-card").allInnerTexts();
    assert.match(cards[0], /\d+ m from Brockley\./);
    assert.match(cards[0], /ATTACH HERE/i);
    assert.match(cards[2], /No location in this photo\./);
    assert.match(cards[3], /Nothing within 50 m/);
    assert.match(await page.locator("#photo-import-panel .status-line").first().innerText(), /4 photos: 3 with a location, 1 without/);
    assert.deepEqual(await photoCount(page), []);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("fth-hides")).length), hidesBefore);
    const thumb = await page.locator(".photo-card img.photo-thumb").first().evaluate((i) => new Promise((res) => (i.complete ? res([i.naturalWidth, i.naturalHeight]) : (i.onload = () => res([i.naturalWidth, i.naturalHeight])))));
    assert.deepEqual(thumb, [400, 300]);
  });

  await step("photos: ATTACH HERE twice suggests the session from first and last photo times", async () => {
    await page.locator(".photo-card >> nth=0").getByRole("button", { name: /attach here/i }).tap();
    await page.locator(".photo-card >> nth=1").getByRole("button", { name: /attach here/i }).tap();
    await page.waitForSelector(".photo-session");
    const text = await page.locator("#photo-sessions").innerText();
    assert.match(text, /Brockley, Sat 5 Dec: 2 photos from 14:02 to 15:31, about 90 min\./i);
    assert.deepEqual(await photoCount(page), ["loc:brockley", "loc:brockley"]);
    /* still not saved until tapped */
    assert.equal(await page.evaluate(() => (JSON.parse(localStorage.getItem("fth-location-sessions") || "{}").brockley || []).length), 0);
    await page.locator(".photo-session").getByRole("button", { name: /add session, 90 min/i }).tap();
    const sessions = await page.evaluate(() => JSON.parse(localStorage.getItem("fth-location-sessions")));
    assert.equal(sessions.brockley.length, 1);
    assert.equal(sessions.brockley[0].date, "2026-12-05");
    assert.equal(sessions.brockley[0].minutes, 90);
  });

  await step("photos: no GPS is attached by hand", async () => {
    const card = page.locator(".photo-card >> nth=2");
    await card.getByRole("button", { name: /^attach$/i }).tap();
    assert.match(await card.innerText(), /Choose a hide or location first\./);
    await card.locator("select").selectOption({ label: "Krust, Forest Hill" });
    await card.getByRole("button", { name: /^attach$/i }).tap();
    await page.waitForFunction(() => /Attached to Krust, Forest Hill\./.test(document.querySelectorAll(".photo-card")[2].innerText));
    assert.equal((await photoCount(page)).filter((k) => k.indexOf("hide:") === 0).length, 1);
  });

  await step("photos: far from anywhere becomes a new hide only once named and confirmed", async () => {
    const card = page.locator(".photo-card >> nth=3");
    await card.getByRole("button", { name: /create hide/i }).tap();
    assert.match(await card.innerText(), /Give the hide a name first\./);
    await card.locator('input[aria-label="Name for the new hide"]').fill("Parliament Square");
    await card.getByRole("button", { name: /create hide/i }).tap();
    await page.waitForFunction(() => /New hide/.test(document.querySelectorAll(".photo-card")[3].innerText));
    const hides = await page.evaluate(() => JSON.parse(localStorage.getItem("fth-hides")));
    assert.equal(hides.length, hidesBefore + 1);
    const h = hides.find((x) => x.name === "Parliament Square");
    assert.ok(/^h-/.test(h.id));
    assert.ok(Math.abs(h.lat - 51.5007) < 1e-5 && Math.abs(h.lon + 0.1246) < 1e-5);
    assert.ok((await photoCount(page)).indexOf("hide:" + h.id) !== -1);
  });

  await step("photos: the hide shows its thumbnail and an Apple Maps link", async () => {
    const row = page.locator("#hides-list .log-entry", { hasText: "Parliament Square" });
    await row.locator("img.place-photo").waitFor();
    const href = await row.locator("a.place-maps-link").getAttribute("href");
    assert.equal(href, "https://maps.apple.com/?ll=51.500700,-0.124600&q=Parliament%20Square");
  });

  await step("photos: the location detail shows its position, photos and Maps link", async () => {
    await page.locator('.loc-subnav-btn[data-locsubview="all"]').tap();
    await page.locator(".location-name-zone", { hasText: /^Brockley$/ }).tap();
    await page.locator("#location-place img.place-photo >> nth=1").waitFor();
    assert.match(await page.locator("#location-place").innerText(), /51\.46520, -0\.03660/);
    assert.match(await page.locator("#location-place a.place-maps-link").getAttribute("href"), /^https:\/\/maps\.apple\.com\/\?ll=51\.465200,-0\.036600&q=Brockley$/);
    await page.locator("#location-detail-back-btn").tap();
  });

  await step("photos: nothing went anywhere but this phone", async () => assert.deepEqual(offsite, []));
  await step("photos: no page errors", async () => assert.deepEqual(errors, []));
  await ctx.close();
}

{
  /* a duration you typed is never overwritten */
  const sessions = { brockley: [{ id: "s-mine", date: "2026-12-05", minutes: 45, notes: "typed", instinctive: 0, considered: 0, createdAt: 1 }] };
  const { ctx, page, errors } = await freshPage({ "fth-decks-enabled": '["core"]', "fth-location-sessions": JSON.stringify(sessions),
    "fth-location-geo": JSON.stringify({ brockley: { lat: BROCKLEY.lat, lon: BROCKLEY.lon, at: 1 } }) });
  await step("photos: a session length you entered is left alone", async () => {
    await openHides(page);
    await page.setInputFiles("#photo-import-input", [
      photo("a.jpg", { date: "2026:12:05 14:00:00", offset: "+00:00", lat: BROCKLEY.lat, lon: BROCKLEY.lon }),
      photo("b.jpg", { date: "2026:12:05 16:00:00", offset: "+00:00", lat: BROCKLEY.lat, lon: BROCKLEY.lon })
    ]);
    await page.waitForSelector(".photo-card >> nth=1");
    await page.locator(".photo-card >> nth=0").getByRole("button", { name: /attach here/i }).tap();
    await page.locator(".photo-card >> nth=1").getByRole("button", { name: /attach here/i }).tap();
    await page.waitForSelector(".photo-session");
    const text = await page.locator("#photo-sessions").innerText();
    assert.match(text, /about 120 min/);
    assert.match(text, /You entered 45 min for that day\. Left as it is\./);
    assert.equal(await page.locator(".photo-session button").count(), 0);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem("fth-location-sessions")));
    assert.deepEqual(after, sessions);
  });
  await step("photos (typed duration): no page errors", async () => assert.deepEqual(errors, []));
  await ctx.close();
}

await browser.close();
console.log(failed ? failed + " failed" : "all passed");
process.exit(failed ? 1 : 0);

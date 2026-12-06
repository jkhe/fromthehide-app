/* End-to-end checks at iPhone size.
   Usage: serve public/ on a port, then
     node tests/e2e.mjs http://127.0.0.1:8731 [webkit|chromium] [shots-dir]
   Needs the playwright package (npm i playwright; npx playwright install). */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { v0Fixture } from "./fixtures-v0.mjs";
import { goTo } from "./nav-helper.mjs";

const require = createRequire(process.env.PW_FROM || import.meta.url);
const { webkit, chromium, devices } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:8731";
const ENGINE = process.argv[3] || "webkit";
const SHOTS = process.argv[4] || null;
const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
const paceOf = {};
core.containers.forEach((c) => { paceOf[c.text] = c.pace; });
core.lensContainers.forEach((l) => { paceOf[l.text] = "lens"; });

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(["ok", name]);
    console.log("ok   " + name);
  } catch (e) {
    results.push(["FAIL", name, e.message]);
    console.log("FAIL " + name + "\n     " + e.message.split("\n").slice(0, 6).join("\n     "));
  }
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, ENGINE + "-" + name + ".png") });
}

const browserType = ENGINE === "chromium" ? chromium : webkit;
const browser = await browserType.launch();
const device = devices["iPhone 13"];
const ctxOpts = ENGINE === "chromium"
  ? { viewport: device.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: device.userAgent, acceptDownloads: true }
  : Object.assign({}, device, { acceptDownloads: true });

async function freshPage(seed) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(BASE + "/manifest.json");
  await page.evaluate((data) => {
    localStorage.clear();
    Object.keys(data || {}).forEach((k) => localStorage.setItem(k, data[k]));
  }, seed || {});
  await page.goto(BASE + "/");
  await page.waitForSelector("#look-body > *");
  return { ctx, page, errors };
}

const nav = (page, view) => goTo(page, view);
const openSettings = (page) => goTo(page, "settings");
/* Settings opens from DESK, so closing it lands on the DESK list; go back to FIELD */
const closeSettings = async (page) => { await page.click("#settings-close"); await goTo(page, "look"); };

/* ---------- migration from real-shaped old data ---------- */
const fixture = v0Fixture();
fixture["fth-last-return"] = "0"; /* make GO BACK due */
const { ctx, page, errors } = await freshPage(fixture);

await step("migration: schema version, ids, snapshot", async () => {
  const s = await page.evaluate(() => ({
    v: localStorage.getItem("fth-schema-version"),
    scores: JSON.parse(localStorage.getItem("fth-prompt-scores")),
    snap: !!localStorage.getItem("fth-pre-v1-snapshot"),
    oldLogs: localStorage.getItem("fth-location-logs")
  }));
  assert.equal(s.v, "4");
  assert.equal(s.scores["core-c001"], 3);
  assert.ok(s.snap);
  assert.equal(s.oldLogs, null);
});

await step("GO BACK shows the oldest unreturned entry", async () => {
  const t = await page.locator("#look-body").innerText();
  assert.match(t, /GO BACK\./);
  assert.match(t, /Rust \+ Sky — saved pairing/);
  assert.match(t, /Shoot it differently than last time\./);
  await shot(page, "01-goback");
});

await step("session counter and banner", async () => {
  assert.match(await page.locator("#session-counter").innerText(), /^38th time out$/);
});

await step("draw prompts: random gives an axis-matched pair; swipe up draws too", async () => {
  await page.click("#look-next-btn");
  const first = await page.locator("#look-container-text").innerText();
  const att = await page.locator("#look-attention-text").innerText();
  const c = core.containers.find((x) => x.text === first) || core.lensContainers.find((x) => x.text === first);
  const a = core.attentions.find((x) => x.text === att);
  assert.ok(c, "container not in deck: " + first);
  assert.ok(a, "attention not in deck: " + att);
  if (c.axis) {
    const sameAxis = core.attentions.some((x) => x.axis === c.axis);
    if (sameAxis) assert.equal(a.axis, c.axis);
  }
  await shot(page, "02-look");
  // five draws in a row: no repeat in the cooldown window
  const seen = [first];
  for (let i = 0; i < 4; i++) {
    await page.click("#look-next-btn");
    seen.push(await page.locator("#look-container-text").innerText());
  }
  assert.equal(new Set(seen).size, 5);
});

await step("kept it / skip change the score by id", async () => {
  const text = await page.locator("#look-container-text").innerText();
  const id = (core.containers.find((x) => x.text === text) || core.lensContainers.find((x) => x.text === text)).id;
  const before = await page.evaluate((id) => JSON.parse(localStorage.getItem("fth-prompt-scores"))[id] || 0, id);
  await page.click("#feedback-keep-btn");
  let after = await page.evaluate((id) => JSON.parse(localStorage.getItem("fth-prompt-scores"))[id], id);
  assert.equal(after, before + 1);
  await page.click("#feedback-skip-btn");
  after = await page.evaluate((id) => JSON.parse(localStorage.getItem("fth-prompt-scores"))[id], id);
  assert.equal(after, before + 0.5);
});

await step("just walk today", async () => {
  await page.click("#just-walk-btn");
  assert.equal(await page.locator("#look-body").innerText(), "No prompt. Just look.");
});

await step("shade names in prompts link to COLOUR", async () => {
  // render a known prompt containing a shade name via the notification route
  const withShade = core.containers.find((c) => /\b(Rust|Peacock|Sky|Navy|Cream|Charcoal|Gold|Teal|Mint|Coral|Ochre|Rose|Slate)\b/.test(c.text));
  if (!withShade) return; // nothing to test in this deck
  const att = core.attentions.find((a) => a.axis === withShade.axis) || core.attentions[0];
  await page.goto(BASE + "/?c=" + withShade.id + "&a=" + att.id);
  await page.waitForSelector(".shade-link");
  await page.click(".shade-link");
  await page.waitForSelector("#swatch-full.active");
  await page.click("#swatch-full");
  await nav(page, "look");
});

await step("notification link opens LOOK on that pair", async () => {
  const c = core.containers[10], a = core.attentions.find((x) => x.axis === c.axis);
  await page.goto(BASE + "/?c=" + c.id + "&a=" + a.id);
  await page.waitForSelector("#look-container-text");
  assert.equal(await page.locator("#look-container-text").innerText(), c.text);
  assert.equal(await page.locator("#look-attention-text").innerText(), a.text);
  assert.equal(new URL(page.url()).search, "");
});

await step("colour notification link opens the pairing view", async () => {
  await page.goto(BASE + "/?pa=" + encodeURIComponent("Robin's Egg") + "&pb=Navy");
  await page.waitForSelector("#pairing-view.active");
  assert.equal(await page.locator("#pv-title").innerText(), "Robin's Egg + Navy");
  assert.equal(new URL(page.url()).search, "");
  await page.goto(BASE + "/?pa=Nonsense&pb=Navy");
  await page.waitForSelector("#look-container-text");
  assert.equal(await page.locator("#pairing-view.active").count(), 0);
  // back to a known pair for the next step
  const c = core.containers[10], a = core.attentions.find((x) => x.axis === c.axis);
  await page.goto(BASE + "/?c=" + c.id + "&a=" + a.id);
  await page.waitForSelector("#look-container-text");
});

await step("swipe up draws a new pair", async () => {
  const before = await page.locator("#look-container-text").innerText();
  await page.evaluate(() => {
    const el = document.getElementById("view-look");
    const fire = (type, touches, changed) => {
      const ev = new Event(type, { bubbles: true });
      Object.defineProperty(ev, "touches", { value: touches });
      Object.defineProperty(ev, "changedTouches", { value: changed });
      el.dispatchEvent(ev);
    };
    const pt = (y) => ({ clientX: 200, clientY: y });
    fire("touchstart", [pt(600)], [pt(600)]);
    fire("touchend", [], [pt(400)]);
  });
  const after = await page.locator("#look-container-text").innerText();
  assert.notEqual(after, before);
});

await step("decks: switching core off empties LOOK, on brings it back", async () => {
  await openSettings(page);
  await page.waitForSelector("#settings.active");
  await shot(page, "03-settings");
  await page.click('#settings-decks .switch[aria-label="Core deck"]');
  assert.equal(await page.locator('#settings-decks .switch[aria-label="Core deck"]').innerText(), "OFF");
  await closeSettings(page);
  await page.click("#look-next-btn");
  assert.match(await page.locator("#look-body").innerText(), /No decks switched on/);
  await openSettings(page);
  await page.click('#settings-decks .switch[aria-label="Core deck"]');
  await closeSettings(page);
  await page.click("#look-next-btn");
  assert.ok(await page.locator("#look-container-text").count());
});

async function drawPaces(n) {
  const paces = new Set();
  for (let i = 0; i < n; i++) {
    await page.click("#look-next-btn");
    paces.add(paceOf[await page.locator("#look-container-text").innerText()]);
  }
  return paces;
}

await step("lens edit changes the pace filter", async () => {
  // today: only the Ricoh (reactive) -> no slow containers, no lens containers
  await page.click("#lens-today-link");
  const boxes = page.locator("#lens-overlay-list input");
  const n = await boxes.count();
  assert.equal(n, 5);
  for (let i = 0; i < n; i++) {
    const label = await page.locator("#lens-overlay-list label").nth(i).innerText();
    const shouldBeOn = label === "Ricoh 28mm";
    if ((await boxes.nth(i).isChecked()) !== shouldBeOn) await boxes.nth(i).click();
  }
  await shot(page, "04-lenses-today");
  await page.click("#lens-overlay-done-btn");
  let paces = await drawPaces(60);
  assert.ok(!paces.has("slow"), "slow prompt drawn with only a reactive lens");
  assert.ok(!paces.has("lens"), "lens container drawn with one lens");

  // edit the Ricoh to slow in Settings > Lenses
  await openSettings(page);
  await page.locator("#settings-lenses .settings-row-main", { hasText: "Ricoh 28mm" }).click();
  await page.locator("#lens-editor .segmented button", { hasText: "slow" }).click();
  await shot(page, "05-lens-editor");
  await page.locator("#lens-editor button", { hasText: "SAVE LENS" }).click();
  assert.match(await page.locator("#settings-lenses").innerText(), /28MM · AF · SLOW/i);
  await closeSettings(page);
  paces = await drawPaces(60);
  assert.ok(!paces.has("reactive"), "reactive prompt drawn with only a slow lens");
  assert.ok(paces.has("slow"));

  // LENS tab shows the record
  await nav(page, "lens");
  assert.match(await page.locator("#lens-list").innerText(), /28mm · AF · slow/i);
  await shot(page, "06-lens-tab");
  await nav(page, "look");
});

await step("new lens gets the default pace rule (MF or 135mm+ is slow)", async () => {
  await openSettings(page);
  await page.click("#lens-add-btn");
  await page.locator("#lens-editor input[type=text]").fill("Summicron 35mm");
  await page.locator("#lens-editor input[type=number]").fill("35");
  assert.equal(await page.locator('#lens-editor .segmented button[aria-pressed="true"]', { hasText: "reactive" }).count(), 1);
  await page.locator("#lens-editor .segmented button", { hasText: "MF" }).click();
  assert.equal(await page.locator('#lens-editor .segmented button[aria-pressed="true"]', { hasText: "slow" }).count(), 1);
  await page.locator("#lens-editor .segmented button", { hasText: "AF" }).click();
  await page.locator("#lens-editor input[type=number]").fill("135");
  assert.equal(await page.locator('#lens-editor .segmented button[aria-pressed="true"]', { hasText: "slow" }).count(), 1);
  await page.locator("#lens-editor button", { hasText: "cancel" }).click();
  await closeSettings(page);
});

await step("LOG: second shade, and the pair appears first in STREET", async () => {
  await nav(page, "log");
  await page.fill("#log-shade-input", "Peac");
  await page.locator("#log-suggestions .log-suggestion-item", { hasText: "Peacock" }).click();
  await page.fill("#log-shade2-input", "Rust");
  await page.fill("#log-note-input", "Deptford High St, shutter");
  await page.click("#log-add-btn");
  assert.match(await page.locator("#log-list .log-entry").first().innerText(), /Peacock \+ Rust/);
  await shot(page, "07-log");
  await nav(page, "colour");
  await page.click('.subnav-btn[data-subview="street"]');
  const firstRow = page.locator("#street-list .street-row").first();
  assert.match(await firstRow.innerText(), /Peacock \+ Rust[\s\S]*Deptford High St, shutter/);
  assert.match(await page.locator("#street-list").innerText(), /Rust \+ Sky/);
  await shot(page, "08-street");
  await firstRow.click();
  await page.waitForSelector("#pairing-view.active");
  assert.equal(await page.locator("#pv-title").innerText(), "Peacock + Rust");
});

const bg = (sel) => page.$eval(sel, (el) => getComputedStyle(el).backgroundColor);
const isGrey = (rgb) => { const m = rgb.match(/\d+/g).map(Number); return m[0] === m[1] && m[1] === m[2]; };

await step("pairing view: PUSH / PULL and SWAP", async () => {
  const field = await bg("#pv-stage .pv-fill");
  const square = await bg("#pv-stage .pv-square");
  assert.match(await page.locator("#pv-text").innerText(), /tends to|Neither/);
  await shot(page, "09-push");
  await page.click("#pv-swap");
  assert.equal(await bg("#pv-stage .pv-fill"), square);
  assert.equal(await bg("#pv-stage .pv-square"), field);
  assert.equal(await page.locator("#pv-title").innerText(), "Rust + Peacock");
});

await step("pairing view: SHIMMER slider moves L* and flags close pairs", async () => {
  await page.click('[data-pvmode="shimmer"]');
  const line = () => page.locator("#pv-shimmer-line").innerText();
  const l0 = await line();
  assert.match(l0, /^L\* \d+ and \d+: a difference of \d+\.$/);
  // drive the slider until the difference is small
  const target = await page.evaluate(() => {
    const t = document.querySelector("#pv-stage").closest(".sheet").querySelector("input[type=range]");
    return t ? true : false;
  });
  assert.ok(target);
  let flagged = false;
  for (let d = -40; d <= 40; d += 2) {
    await page.$eval("#pv-controls input[type=range]", (el, v) => { el.value = String(v); el.dispatchEvent(new Event("input")); }, d);
    const diff = parseInt((await line()).match(/difference of (\d+)/)[1], 10);
    const flag = await page.locator("#pv-shimmer-flag").innerText();
    if (diff <= 8) {
      assert.equal(flag, "close in lightness: the edge may shimmer");
      flagged = true;
      break;
    } else {
      assert.equal(flag, "");
    }
  }
  assert.ok(flagged, "never reached a close-lightness state");
  await shot(page, "10-shimmer");
});

await step("pairing view: SURROUND has three backgrounds", async () => {
  await page.click('[data-pvmode="surround"]');
  const panels = await page.$$eval("#pv-stage .pv-three > div", (els) => els.map((e) => getComputedStyle(e).backgroundColor));
  assert.equal(panels.length, 3);
  assert.equal(panels[1], "rgb(17, 17, 17)");
  assert.equal(panels[2], "rgb(242, 242, 242)");
  await shot(page, "11-surround");
});

await step("pairing view: PROPORTION sliver 2% to 50%", async () => {
  await page.click('[data-pvmode="proportion"]');
  const stageW = await page.$eval("#pv-stage", (e) => e.getBoundingClientRect().width);
  for (const v of [2, 50]) {
    await page.$eval("#pv-controls input[type=range]", (el, v) => { el.value = String(v); el.dispatchEvent(new Event("input")); }, v);
    const w = await page.$eval("#pv-sliver", (e) => e.getBoundingClientRect().width);
    assert.ok(Math.abs(w / stageW * 100 - v) < 1.5, "sliver " + v + "% measured " + (w / stageW * 100));
  }
  assert.equal(await page.$eval("#pv-controls input[type=range]", (e) => e.min + "-" + e.max), "2-50");
  await shot(page, "12-proportion");
});

await step("pairing view: GREY renders every mode in greyscale", async () => {
  await page.click("#pv-grey");
  for (const mode of ["push", "shimmer", "surround", "proportion"]) {
    await page.click('[data-pvmode="' + mode + '"]');
    const cols = await page.$$eval("#pv-stage div", (els) => els.map((e) => getComputedStyle(e).backgroundColor).filter((c) => c !== "rgba(0, 0, 0, 0)"));
    assert.ok(cols.length > 0);
    cols.forEach((c) => assert.ok(isGrey(c), mode + " not grey: " + c));
  }
  await page.click('[data-pvmode="push"]');
  await shot(page, "13-grey");
  await page.click("#pv-grey");
  await page.click("#pairing-view-close");
});

await step("PAIRINGS: random pair keeps the statements; CHOOSE TWO opens the view", async () => {
  await page.click('.subnav-btn[data-subview="pairings"]');
  await page.click("#new-pairing-btn");
  const desc = await page.locator("#pairing-result .pairing-desc").innerText();
  assert.match(desc, /warm|cool|neutral/i);
  assert.match(desc, /brightness|separation/i);
  await shot(page, "14-pairings");
  await page.click("#choose-pairing-btn");
  await page.waitForSelector("#picker.active");
  assert.match(await page.locator("#picker-prompt").innerText(), /first colour/i);
  await page.fill("#picker-search", "lilac");
  await page.locator("#picker-groups .swatch").first().click();
  assert.match(await page.locator("#picker-prompt").innerText(), /second colour, to go with Lilac/i);
  await page.fill("#picker-search", "mauve");
  await page.locator("#picker-groups .swatch").first().click();
  await page.waitForSelector("#pairing-view.active");
  assert.equal(await page.locator("#pv-title").innerText(), "Lilac + Mauve");
  await page.click('[data-pvmode="shimmer"]');
  assert.equal(await page.locator("#pv-shimmer-flag").innerText(), "close in lightness: the edge may shimmer");
  await page.click("#pairing-view-close");
});

await step("SHADES: family label reads Grey", async () => {
  await page.click('.subnav-btn[data-subview="shades"]');
  const labels = await page.$$eval("#swatch-groups .family-label", (els) => els.map((e) => e.textContent));
  assert.ok(labels.includes("Grey"));
  assert.ok(!labels.includes("Gray"));
});

await step("LOCATIONS: LOCAL, MINE, OCCASIONAL (collapsed), kept count", async () => {
  await nav(page, "locations");
  const txt = await page.locator("#locations-sections").innerText();
  const iLocal = txt.indexOf("LOCAL"), iMine = txt.indexOf("MINE"), iOcc = txt.indexOf("OCCASIONAL");
  assert.ok(iLocal >= 0 && iLocal < iMine && iMine < iOcc);
  ["Brockley", "Forest Hill", "Sydenham", "New Cross", "Ladywell Fields", "Catford Broadway", "Elephant Park"].forEach((n) => assert.ok(txt.includes(n), n));
  assert.ok(!txt.includes("Bank junction and Cornhill"), "OCCASIONAL should start collapsed");
  // 4 local + 41 occasional - 3 removed + 3 custom
  assert.equal(await page.locator("#shortlist-count").innerText(), "45 kept");
  await shot(page, "15-locations");
  await page.locator(".subsection-toggle", { hasText: "THE CITY & BANK" }).click();
  assert.ok((await page.locator("#locations-sections").innerText()).includes("Bank junction and Cornhill"));
  await page.click("#shortlist-toggle-btn");
  assert.ok(!(await page.locator("#locations-sections").innerText()).includes("Bank junction and Cornhill"));
  await page.click("#shortlist-toggle-btn");
});

await step("migrated location logs show as notes-only sessions with their dates", async () => {
  await page.locator(".subsection-toggle", { hasText: "FURTHER AFIELD" }).click();
  await page.locator(".location-name-zone", { hasText: "Battersea Power Station" }).click();
  await page.waitForSelector("#location-detail-overlay.active");
  const t = await page.locator("#location-detail-overlay").innerText();
  assert.match(t, /2\s*sessions/);
  assert.match(t, /1 Nov 2026/);
  assert.match(t, /Turbine Hall at 4pm/);
  assert.match(t, /HIDES HERE[\s\S]*Battersea Power Station/);
  await page.click("#location-detail-back-btn");
});

await step("add a location session with time, notes and counts; totals update", async () => {
  await page.locator(".location-name-zone", { hasText: /^Brockley$/ }).click();
  await page.click("#session-form-toggle");
  const today = await page.$eval("#session-date", (e) => e.value);
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
  await page.fill("#session-date", "2026-12-03");
  await page.fill("#session-minutes", "90");
  await page.fill("#session-notes", "Brockley Rise bus stop\nback light at 3pm\n\nkept the 28 all day");
  for (let i = 0; i < 3; i++) await page.click('.stepper[data-stepper="instinctive"] [data-step="1"]');
  await page.click('.stepper[data-stepper="considered"] [data-step="1"]');
  await page.click('.stepper[data-stepper="considered"] [data-step="1"]');
  await page.click('.stepper[data-stepper="considered"] [data-step="-1"]');
  await shot(page, "16-session-form");
  await page.click("#session-save-btn");
  const t = await page.locator("#location-detail-overlay").innerText();
  assert.match(t, /1\s*session/);
  assert.match(t, /1h 30m/);
  assert.match(t, /instinctive 3/);
  assert.match(t, /1 considered/);
  assert.match(t, /3 Dec 2026 · 1h 30m/);
  assert.match(t, /back light at 3pm/);
  const w = await page.$eval(".ic-bar-instinctive", (e) => e.style.width);
  assert.equal(w, "75%");
  await shot(page, "17-location-detail");
  await page.click("#location-detail-back-btn");
});

await step("HIDES: seeds added, own note kept, add a hide linked to a location", async () => {
  await page.click('.loc-subnav-btn[data-locsubview="hides"]');
  const t = await page.locator("#hides-list").innerText();
  assert.match(t, /my own note about the window seats/);
  assert.match(t, /Krust, Forest Hill/);
  assert.match(t, /HSBC back-lit wall/);
  await page.fill("#hide-name-input", "Sydenham station footbridge");
  await page.fill("#hide-note-input", "looking down on the platform canopy");
  await page.selectOption("#hide-location-select", "sydenham");
  await page.click("#hide-add-btn");
  assert.match(await page.locator("#hides-list .log-entry").first().innerText(), /Sydenham station footbridge[\s\S]*AT SYDENHAM/i);
  await shot(page, "18-hides");
  await page.click('.loc-subnav-btn[data-locsubview="all"]');
  await page.locator(".location-name-zone", { hasText: /^Sydenham$/ }).click();
  assert.match(await page.locator("#location-hides").innerText(), /Sydenham station footbridge/);
  await page.click("#location-detail-back-btn");
});

let exported = null;
await step("export on iPhone goes to the share sheet with a dated file", async () => {
  await openSettings(page);
  assert.match(await page.locator("#last-backup").innerText(), /last backup: never/);
  await page.evaluate(() => {
    window.__shared = null;
    navigator.canShare = () => true;
    navigator.share = (data) => { window.__shared = { name: data.files[0].name, type: data.files[0].type, size: data.files[0].size }; return Promise.resolve(); };
  });
  await page.click("#export-btn");
  await page.waitForFunction(() => window.__shared);
  const shared = await page.evaluate(() => window.__shared);
  assert.match(shared.name, /^from-the-hide-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.ok(shared.size > 1000);
  assert.doesNotMatch(await page.locator("#last-backup").innerText(), /never/);
  await closeSettings(page);
});

await step("export downloads a dated backup where sharing isn't available", async () => {
  await openSettings(page);
  await page.evaluate(() => { navigator.canShare = undefined; });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-btn")]);
  assert.match(dl.suggestedFilename(), /^from-the-hide-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const p = await dl.path();
  exported = fs.readFileSync(p, "utf8");
  const obj = JSON.parse(exported);
  assert.equal(obj.app, "from.the.hide");
  assert.equal(obj.schemaVersion, 4);
  assert.ok(obj.data["fth-fieldlog"]);
  await closeSettings(page);
});

const pageErrors1 = errors.slice();
await ctx.close();

await step("import into an empty phone: counts, then replace", async () => {
  const fresh = await freshPage({});
  const p2 = fresh.page;
  await goTo(p2, "settings", "click");
  const file = path.join(process.env.TMPDIR || "/tmp", "fth-e2e-backup.json");
  fs.writeFileSync(file, exported);
  await p2.setInputFiles("#import-file", file);
  await p2.waitForSelector(".import-summary");
  const t = await p2.locator(".import-summary").innerText();
  assert.match(t, /6 log entries \(2 pairs\)/);
  assert.match(t, /4 location sessions across 3 places/);
  assert.match(t, /3 of your own locations, 3 removed/);
  assert.match(t, /38 times out/);
  assert.match(t, /REPLACE is the simple choice/);
  await shot(p2, "19-import");
  await Promise.all([p2.waitForNavigation(), p2.locator(".import-summary button", { hasText: "REPLACE" }).click()]);
  await p2.waitForSelector("#look-body > *");
  await goTo(p2, "log", "click");
  assert.match(await p2.locator("#log-list").innerText(), /Peacock \+ Rust/);
  const snap = await p2.evaluate(() => !!localStorage.getItem("fth-pre-import-snapshot"));
  assert.ok(snap);
  await goTo(p2, "locations", "click");
  await p2.locator(".location-name-zone", { hasText: /^Brockley$/ }).click();
  assert.match(await p2.locator("#location-detail-overlay").innerText(), /back light at 3pm/);
  assert.deepEqual(fresh.errors, []);
  await fresh.ctx.close();
});

await step("import merge twice adds nothing twice", async () => {
  const fresh = await freshPage({});
  const p3 = fresh.page;
  const file = path.join(process.env.TMPDIR || "/tmp", "fth-e2e-backup.json");
  for (let i = 0; i < 2; i++) {
    await goTo(p3, "settings", "click");
    await p3.setInputFiles("#import-file", file);
    await p3.waitForSelector(".import-summary");
    await Promise.all([p3.waitForNavigation(), p3.locator(".import-summary button", { hasText: "MERGE" }).click()]);
    await p3.waitForSelector("#look-body > *");
  }
  const n = await p3.evaluate(() => JSON.parse(localStorage.getItem("fth-fieldlog")).length);
  assert.equal(n, 6);
  const hides = await p3.evaluate(() => JSON.parse(localStorage.getItem("fth-hides")));
  assert.equal(hides.filter((h) => h.name === "Wetherspoons, Brockley").length, 1);
  assert.equal(hides.find((h) => h.name === "Wetherspoons, Brockley").note, "my own note about the window seats");
  await fresh.ctx.close();
});

await step("no page errors during the run", async () => {
  assert.deepEqual(pageErrors1, []);
});

await browser.close();
const failed = results.filter((r) => r[0] === "FAIL");
console.log("\n" + (results.length - failed.length) + " passed, " + failed.length + " failed");
process.exit(failed.length ? 1 : 0);

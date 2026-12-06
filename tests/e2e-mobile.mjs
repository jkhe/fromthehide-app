/* Touch tests on iPhone-sized screens: the bottom menu always gets you out of any overlay.
   Usage: node tests/e2e-mobile.mjs http://127.0.0.1:8731 */
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || import.meta.url);
const { webkit, devices } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8731";
import assert from "node:assert/strict";
import { goTo } from "./nav-helper.mjs";
const b = await webkit.launch();
for (const dev of ["iPhone SE", "iPhone 13"]) {
  /* service workers off here so the made-up forecast below is what the page gets (e2e-sw.mjs covers the worker) */
  const ctx = await b.newContext({ ...devices[dev], serviceWorkers: "block" });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  /* no real weather in tests: the first phone gets no forecast at all (offline), the second a made-up one */
  const offlineWeather = dev === "iPhone SE";
  await page.route("https://api.open-meteo.com/**", (route) => {
    if (offlineWeather) return route.abort();
    const time = [], cc = [], sd = [], pr = [], wc = [], vis = [], dr = [];
    const start = Math.floor(Date.now() / 3600000) * 3600 - 30 * 3600;
    for (let i = 0; i < 200; i++) { time.push(start + i * 3600); cc.push(20); sd.push(3000); pr.push(0); wc.push(1); vis.push(20000); dr.push(300); }
    route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ hourly: { time: time, cloud_cover: cc, sunshine_duration: sd, precipitation: pr, weather_code: wc, visibility: vis, direct_radiation: dr } }) });
  });
  const overlays = () => page.evaluate(() => [...document.querySelectorAll(".sheet.active,.swatch-full.active,.lens-overlay.active")].map((e) => e.id));
  const view = () => page.evaluate(() => document.querySelector(".view.active").id);
  await page.goto(BASE + "/");
  await page.waitForSelector("#look-body > *");
  // full swatch, then menu
  await goTo(page, "colour", "tap");
  await page.locator("#view-colour .swatch").nth(5).tap();
  assert.deepEqual(await overlays(), ["swatch-full"]);
  await goTo(page, "log", "tap");
  assert.deepEqual(await overlays(), []); assert.equal(await view(), "view-log");
  // pairing view, then menu
  await goTo(page, "colour", "tap");
  await page.tap('.subnav-btn[data-subview="pairings"]');
  await page.tap("#new-pairing-btn");
  await page.locator("#pairing-result .pairing-block").first().tap();
  assert.deepEqual(await overlays(), ["pairing-view"]);
  await page.tap('[data-pvmode="shimmer"]');
  await page.locator("#pv-grey").tap(); // reachable at the bottom
  await goTo(page, "look", "tap");
  assert.deepEqual(await overlays(), []); assert.equal(await view(), "view-look");
  // same again, closed with the X
  await goTo(page, "colour", "tap");
  await page.locator("#pairing-result .pairing-block").first().tap();
  await page.tap("#pairing-view-close");
  assert.deepEqual(await overlays(), []);
  // settings, then menu
  await goTo(page, "settings", "tap");
  await goTo(page, "lens", "tap");
  assert.deepEqual(await overlays(), []); assert.equal(await view(), "view-lens");
  await goTo(page, "field", "tap");
  // CONDITIONS: one line on FIELD; tapping it opens today and the next 6 days
  await page.waitForFunction(() => /Sunset|Sunrise/.test(document.getElementById("conditions-strip").textContent));
  await page.waitForFunction((off) => off || !/No forecast/.test(document.getElementById("conditions-strip").textContent), offlineWeather);
  await page.tap("#conditions-strip");
  assert.deepEqual(await overlays(), ["conditions-sheet"]);
  assert.equal(await page.locator("#conditions-body .cond-day").count(), 7);
  const status = await page.locator("#conditions-body .cond-status").innerText();
  assert.match(status, offlineWeather ? /Couldn't get the forecast/ : /Forecast updated/);
  if (!offlineWeather) assert.match(await page.locator("#conditions-body .cond-hours").first().innerText(), /SUN/);
  await page.tap("#conditions-close");
  assert.deepEqual(await overlays(), []);
  // FIELD and DESK: two menu items; every old screen is one tap from DESK, with a way back
  assert.deepEqual(await page.$$eval(".nav-btn", (bs) => bs.map((x) => x.textContent)), ["FIELD", "DESK"]);
  for (const [item, viewId] of [["colour", "view-colour"], ["log", "view-log"], ["locations", "view-locations"], ["lens", "view-lens"]]) {
    await goTo(page, item, "tap");
    assert.equal(await view(), viewId);
    assert.equal(await page.$eval('.nav-btn[data-view="desk"]', (x) => x.classList.contains("active")), true);
    await page.tap("#" + viewId + " [data-desk-back]");
    assert.equal(await view(), "view-desk");
  }
  for (const [item, sheet, close] of [["settings", "settings", "#settings-close"], ["review", "review", "#review-close"]]) {
    await goTo(page, item, "tap");
    assert.deepEqual(await overlays(), [sheet]);
    await page.tap(close);
    assert.deepEqual(await overlays(), []); assert.equal(await view(), "view-desk");
  }
  // REVIEW > CONDITION TAGS: one prompt at a time, suggestion shown, ANY replaces it
  await goTo(page, "review", "tap");
  await page.tap('[data-reviewmode="conditions"]');
  assert.match(await page.locator("#review-body").innerText(), /0 of 264 tagged · suggested: 0 of 12/);
  assert.match(await page.locator("#review-body .review-text").innerText(), /screen be the only light source/);
  assert.equal(await page.getAttribute('.cond-tag-toggle[data-tag="NEEDS DARK"]', "aria-pressed"), "true");
  await page.tap('.cond-tag-toggle[data-tag="MIST"]');
  await page.locator("#review-body .review-buttons button", { hasText: "SAVE" }).tap();
  assert.match(await page.locator("#review-body").innerText(), /1 of 264 tagged/);
  await page.locator("#review-body .review-buttons button", { hasText: "ANY" }).tap();
  const tagState = await page.evaluate(() => JSON.parse(localStorage.getItem("fth-condition-tags")).decisions);
  assert.deepEqual(tagState["core-c023"].tags, ["NEEDS DARK", "MIST"]);
  assert.deepEqual(tagState["core-c103"].tags, []);
  await page.tap("#review-close");
  await goTo(page, "field", "tap");
  assert.equal(await view(), "view-look");
  // LIGHT TRACKER: set a hide up by hand, buildings fetched once (a made-up block), TODAY and
  // the NEXT 7 DAYS shown, an observation kept, and the notification link opens the page
  let overpassCalls = 0;
  await page.route(/overpass/, (route) => {
    overpassCalls++;
    const sq = [[51.46535, -0.03675], [51.46535, -0.03661], [51.46545, -0.03661], [51.46545, -0.03675], [51.46535, -0.03675]];
    route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ elements: [{ type: "way", tags: { building: "yes", height: "20" }, geometry: sq.map(([lat, lon]) => ({ lat: lat, lon: lon })) },
        { type: "way", tags: { building: "yes" }, geometry: sq.map(([lat, lon]) => ({ lat: lat + 0.0004, lon: lon })) }] }) });
  });
  await page.evaluate(() => {
    const hides = JSON.parse(localStorage.getItem("fth-hides") || "[]");
    hides.push({ id: "h-test", name: "Test bench", note: "", timestamp: Date.now() });
    localStorage.setItem("fth-hides", JSON.stringify(hides));
  });
  await page.reload();
  await page.waitForSelector("#look-body > *");
  await goTo(page, "locations", "tap");
  await page.tap('.loc-subnav-btn[data-locsubview="hides"]');
  await page.locator('.hide-light-link[aria-label="Light tracker for Test bench"]').tap();
  assert.deepEqual(await overlays(), ["hide-light"]);
  assert.doesNotMatch(await page.locator("#hide-light-body").innerText(), /NEXT 7 DAYS/);
  await page.fill('#hide-light-body input[aria-label="Type the position"]', "51.4652, -0.0366");
  await page.locator("#hide-light-body .light-typed button", { hasText: "SET" }).tap();
  const change = (sel, v) => page.locator(sel).evaluate((e, val) => { e.value = val; e.dispatchEvent(new Event("change")); }, v);
  await change('#hide-light-body input[placeholder^="e.g. Krust wall"]', "Test wall");
  await change('#hide-light-body input[aria-label="direction from you"]', "0");
  await change('#hide-light-body input[placeholder="e.g. 20"]', "20");
  await page.waitForFunction(() => /NEXT 7 DAYS/.test(document.getElementById("hide-light-body").innerText));
  await page.waitForFunction(() => /2 buildings within 200 m\. 1 had no height recorded: 1 at 9 m\./.test(document.getElementById("hide-light-body").innerText));
  assert.equal(overpassCalls, 1);
  const lightText = await page.locator("#hide-light-body").innerText();
  assert.match(lightText, /TODAY/);
  assert.match(lightText, /Sun, surface and buildings/);
  assert.equal((lightText.match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday): /gm) || []).length >= 7, true);
  await page.locator("#hide-light-body button", { hasText: /^SUN ON IT NOW$/ }).tap();
  assert.match(await page.locator("#hide-light-body").innerText(), /WHAT YOU SAW \(1\)/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("fth-hides")).find((h) => h.id === "h-test"));
  assert.equal(saved.light.target.label, "Test wall");
  assert.equal(saved.light.obs.length, 1);
  assert.equal(saved.light.obs[0].sun, true);
  await page.tap("#hide-light-close");
  assert.deepEqual(await overlays(), []);
  await page.goto(BASE + "/?light=h-test");
  await page.waitForSelector("#hide-light.active");
  assert.match(await page.locator("#hide-light-body").innerText(), /Test bench/);
  assert.equal(overpassCalls, 1);
  await page.tap("#hide-light-close");
  // USAGE: counts on this phone, shown in Settings; RESET COUNTS asks first
  await goTo(page, "settings", "tap");
  const usageN = (key, col) => page.locator('#settings-usage .usage-row[data-usage="' + key + '"] .usage-n').nth(col).innerText();
  assert.ok(parseInt(await usageN("conditions", 0), 10) >= 1);
  assert.ok(parseInt(await usageN("screen:desk", 0), 10) >= 3);
  assert.ok(parseInt(await usageN("light-correction", 1), 10) >= 1);
  assert.match(await page.locator("#settings-usage").innerText(), /After 4 weeks of counting/i);
  page.once("dialog", (d) => d.dismiss());
  await page.locator("#settings-usage button", { hasText: "RESET COUNTS" }).tap();
  assert.ok(parseInt(await usageN("conditions", 1), 10) >= 1);
  page.once("dialog", (d) => d.accept());
  await page.locator("#settings-usage button", { hasText: "RESET COUNTS" }).tap();
  assert.equal(await usageN("conditions", 1), "0");
  await page.tap("#settings-close");
  // notification links still land: a prompt pair on FIELD, a colour pairing in the pairing view
  await page.goto(BASE + "/?c=core-c010&a=core-a001&n=dayahead");
  await page.waitForSelector("#look-container-text");
  assert.equal(await view(), "view-look");
  assert.equal(await page.evaluate(() => location.search), "");
  const taps = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("fth-usage")).days).reduce((n, d) => n + (d["notif:dayahead"] || 0), 0));
  assert.equal(taps, 1);
  await page.goto(BASE + "/?pa=Rust&pb=Peacock");
  await page.waitForSelector("#pairing-view.active");
  assert.deepEqual(await overlays(), ["pairing-view"]);
  await page.tap("#pairing-view-close");
  assert.equal(await view(), "view-colour");
  console.log(dev, "ok", errs);
  await ctx.close();
}
await b.close();

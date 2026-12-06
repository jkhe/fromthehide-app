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
  // notification links still land: a prompt pair on FIELD, a colour pairing in the pairing view
  await page.goto(BASE + "/?c=core-c010&a=core-a001");
  await page.waitForSelector("#look-container-text");
  assert.equal(await view(), "view-look");
  await page.goto(BASE + "/?pa=Rust&pb=Peacock");
  await page.waitForSelector("#pairing-view.active");
  assert.deepEqual(await overlays(), ["pairing-view"]);
  await page.tap("#pairing-view-close");
  assert.equal(await view(), "view-colour");
  console.log(dev, "ok", errs);
  await ctx.close();
}
await b.close();

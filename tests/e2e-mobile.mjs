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
  const ctx = await b.newContext({ ...devices[dev] });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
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

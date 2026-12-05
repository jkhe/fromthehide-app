/* Touch tests on iPhone-sized screens: the bottom menu always gets you out of any overlay.
   Usage: node tests/e2e-mobile.mjs http://127.0.0.1:8731 */
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || import.meta.url);
const { webkit, devices } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8731";
import assert from "node:assert/strict";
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
  await page.tap('.nav-btn[data-view="colour"]');
  await page.locator("#view-colour .swatch").nth(5).tap();
  assert.deepEqual(await overlays(), ["swatch-full"]);
  await page.tap('.nav-btn[data-view="log"]');
  assert.deepEqual(await overlays(), []); assert.equal(await view(), "view-log");
  // pairing view, then menu
  await page.tap('.nav-btn[data-view="colour"]');
  await page.tap('.subnav-btn[data-subview="pairings"]');
  await page.tap("#new-pairing-btn");
  await page.locator("#pairing-result .pairing-block").first().tap();
  assert.deepEqual(await overlays(), ["pairing-view"]);
  await page.tap('[data-pvmode="shimmer"]');
  await page.locator("#pv-grey").tap(); // reachable at the bottom
  await page.tap('.nav-btn[data-view="look"]');
  assert.deepEqual(await overlays(), []); assert.equal(await view(), "view-look");
  // same again, closed with the X
  await page.tap('.nav-btn[data-view="colour"]');
  await page.locator("#pairing-result .pairing-block").first().tap();
  await page.tap("#pairing-view-close");
  assert.deepEqual(await overlays(), []);
  // settings, then menu
  await page.tap("#settings-btn");
  await page.tap('.nav-btn[data-view="lens"]');
  assert.deepEqual(await overlays(), []); assert.equal(await view(), "view-lens");
  console.log(dev, "ok", errs);
  await ctx.close();
}
await b.close();

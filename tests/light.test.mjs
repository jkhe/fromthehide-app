/* LIGHT TRACKER: sun and surface, buildings, shadow edges, corrections, and the server's
   LIGHT WINDOW planner. Every wall and building here is made up. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../public/js/light-geom.js";
import * as C from "../public/js/conditions.js";
import { cleanLightHides, lightCandidate, hideWindowsFor, nextLightWindow, lightPayload, LIGHT_LEAD_MIN } from "../worker/light.js";
import { serverWeather } from "../worker/server-weather.js";
import worker, { runDue, londonNow, cleanSettings } from "../worker/index.js";

const HERE = { lat: 51.4652, lon: -0.0366 };
const MIN = 60000, HOUR = 3600000;
const hideWith = (target, obs) => Object.assign({ id: "h1" }, HERE, { light: { target: target, obs: obs || [] } });
/* a wall 20 m away in direction `bearing`, facing me */
const wall = (bearing, extra) => Object.assign({ label: "test wall", bearing: bearing, distance: 20, kind: "wall", width: 10 }, extra || {});
const mins = (ms) => C.londonParts(ms).minutes;
const at = (dateKey, hh, mm) => C.londonMidnight(dateKey) + hh * HOUR + (mm || 0) * MIN;

/* when the sun's azimuth crosses `deg` on that day */
function azimuthCrossing(dateKey, deg) {
  for (let t = at(dateKey, 4); t < at(dateKey, 22); t += MIN) {
    if (C.sunPosition(t, HERE).azimuth >= deg) return t;
  }
  return null;
}

/* ---------- layer 1: sun and surface ---------- */

test("sun and surface: a south-facing wall in December has sun from just after sunrise to just before sunset", () => {
  const day = "2026-12-21";
  const w = L.dayWindows(hideWith(wall(0)), null, day);
  const sd = C.sunDay(day, HERE);
  assert.equal(w.sun.length, 1);
  assert.equal(w.edge.length, 0);
  assert.ok(w.sun[0].from - sd.sunrise >= 0 && w.sun[0].from - sd.sunrise <= 15 * MIN, "starts " + C.hhmm(w.sun[0].from));
  assert.ok(sd.sunset - w.sun[0].to >= -5 * MIN && sd.sunset - w.sun[0].to <= 15 * MIN, "ends " + C.hhmm(w.sun[0].to));
  /* low winter sun on a south wall is never raking at midday */
  assert.ok(!L.sunOnSurface(wall(0), 180, 15).raking);
});

test("sun and surface: a north-facing wall in December never has sun", () => {
  const w = L.dayWindows(hideWith(wall(180)), null, "2026-12-21");
  assert.equal(w.sun.length, 0);
});

test("sun and surface: an east-facing wall in June loses the sun when it swings past south, raking at the end", () => {
  const day = "2026-06-21";
  const w = L.dayWindows(hideWith(wall(270)), null, day);
  assert.equal(w.sun.length, 1);
  const cross = azimuthCrossing(day, 180);
  assert.ok(Math.abs(w.sun[0].to - cross) <= 10 * MIN, "ends " + C.hhmm(w.sun[0].to) + ", sun due south " + C.hhmm(cross));
  const words = L.sunWords(w.sun[0], wall(270));
  assert.match(words, /^0\d:\d\d-1\d:\d\d sun on the test wall, raking (from|\d)/);
});

test("sun and surface: the ground is lit whenever the sun is up; a wall can face another way", () => {
  const day = "2026-06-21";
  const g = L.dayWindows(hideWith({ bearing: 0, distance: 10, kind: "ground" }), null, day);
  assert.equal(g.sun.length, 1);
  assert.ok(g.sun[0].to - g.sun[0].from > 16 * HOUR);
  /* the wall straight ahead, turned to face west: afternoon only */
  const t = L.cleanTarget(wall(0, { facing: 270 }));
  assert.equal(t.facing, 270);
  const w = L.dayWindows(hideWith(t), null, day);
  assert.equal(w.sun.length, 1);
  assert.ok(mins(w.sun[0].from) >= 13 * 60 && mins(w.sun[0].from) <= 14 * 60, "from " + C.hhmm(w.sun[0].from));
});

/* ---------- layer 2: buildings ---------- */

test("buildings: a tall block between the sun and the wall takes the sun away", () => {
  const day = "2026-12-21";
  /* wall 20 m north of me facing south; a 60 m block 5-15 m south of the wall, 80 m wide */
  const block = [{ h: 60, src: "height", pts: [[-40, 5], [40, 5], [40, 15], [-40, 15]] }];
  assert.equal(L.dayWindows(hideWith(wall(0)), null, day).sun.length, 1);
  const w = L.dayWindows(hideWith(wall(0)), block, day);
  assert.equal(w.sun.length, 0);
  assert.equal(w.buildings, true);
  /* I stand south of the block, so I'm still in sun */
  const now = L.predictNow(hideWith(wall(0)), block, at(day, 12));
  assert.equal(now.me, true);
  assert.equal(now.litShare, 0);
  /* turn round: a wall behind me, facing north, can't be shaded by it (and has no sun anyway) */
  assert.equal(L.dayWindows(hideWith(wall(180)), block, day).sun.length, 0);
});

test("buildings: a block shading half the wall makes a shadow edge that moves across it", () => {
  const day = "2026-06-21";
  const target = wall(0, { label: "Krust wall" });
  /* in front of the left half of the wall, 20 m tall */
  const half = [{ h: 20, src: "height", pts: [[-30, 3], [-0.5, 3], [-0.5, 12], [-30, 12]] }];
  const w = L.dayWindows(hideWith(target), half, day);
  assert.ok(w.edge.length >= 1, "no edge");
  const e = w.edge[0];
  assert.ok(e.to - e.from >= L.MIN_WINDOW_MIN * MIN);
  assert.ok(e.dir === "left to right" || e.dir === "right to left");
  assert.match(L.edgeWords(e, target), /^Shadow edge crossing the Krust wall \d\d:\d\d-\d\d:\d\d, moving (left to right|right to left)\.$/);
  /* in the middle of the edge window part of the wall is lit and part is not */
  const mid = L.predictNow(hideWith(target), half, Math.round((e.from + e.to) / 2 / MIN) * MIN);
  assert.ok(mid.litShare > 0 && mid.litShare < 1, "lit share " + mid.litShare);
  /* the wall without the block: no edge */
  assert.equal(L.dayWindows(hideWith(target), null, day).edge.length, 0);
});

test("buildings: heights from OpenStreetMap tags and the counts of buildings with no height", () => {
  assert.deepEqual(L.buildingHeight({ height: "12 m" }), { h: 12, source: "height" });
  assert.deepEqual(L.buildingHeight({ height: "12,5" }), { h: 12.5, source: "height" });
  assert.ok(Math.abs(L.buildingHeight({ height: "40'" }).h - 12.192) < 0.01);
  assert.deepEqual(L.buildingHeight({ "building:levels": "4" }), { h: 12, source: "floors" });
  assert.deepEqual(L.buildingHeight({ building: "yes" }), { h: L.DEFAULT_BUILDING_HEIGHT_M, source: "default" });
  const sq = (lat, lon) => [{ lat: lat, lon: lon }, { lat: lat + 0.0001, lon: lon }, { lat: lat + 0.0001, lon: lon + 0.0001 }, { lat: lat, lon: lon }];
  const json = { elements: [
    { type: "way", tags: { building: "yes", height: "15" }, geometry: sq(51.4653, -0.0366) },
    { type: "way", tags: { building: "yes", "building:levels": "3" }, geometry: sq(51.4654, -0.0366) },
    { type: "way", tags: { building: "yes" }, geometry: sq(51.4655, -0.0366) },
    { type: "relation", tags: { building: "yes" }, members: [{ role: "outer", geometry: sq(51.4656, -0.0366) }, { role: "inner", geometry: sq(51.4656, -0.0366) }] },
    { type: "way", tags: { building: "yes" }, geometry: [{ lat: 51.4657, lon: -0.0366 }, { lat: 51.4658, lon: -0.0366 }] }
  ] };
  const p = L.parseOverpass(json, HERE);
  assert.deepEqual(p.counts, { total: 4, height: 1, floors: 1, none: 2 });
  assert.equal(p.buildings.length, 4);
  assert.equal(p.buildings[0].h, 15);
  assert.equal(p.buildings[1].h, 9);
  /* about 11 m north of the hide per 0.0001 degrees */
  assert.ok(Math.abs(p.buildings[0].pts[0][1] - 11.1) < 0.3, "y " + p.buildings[0].pts[0][1]);
});

/* ---------- layer 3: what you saw ---------- */

test("corrections: NO SUN seen where sun was predicted puts up a skyline in that direction", () => {
  const day = "2026-12-21";
  const noon = at(day, 12);
  const before = L.predictNow(hideWith(wall(0)), null, noon);
  assert.equal(before.sun, true);
  const h = hideWith(wall(0), [{ at: noon, sun: false }]);
  const corr = L.corrections(h, null);
  assert.equal(corr.used, 1);
  assert.equal(Object.keys(corr.skyline).length, 1);
  assert.equal(L.predictNow(h, null, noon).sun, false);
  /* the morning, in another direction, is unchanged */
  assert.equal(L.predictNow(h, null, at(day, 9, 30)).sun, true);
  /* the day now has a gap around noon */
  assert.equal(L.dayWindows(h, null, day).sun.length, 2);
});

test("corrections: SUN seen where a building was predicted to block lowers it in that direction", () => {
  const day = "2026-12-21";
  const noon = at(day, 12);
  const block = [{ h: 25, src: "default", pts: [[-40, 5], [40, 5], [40, 15], [-40, 15]] }];
  assert.equal(L.predictNow(hideWith(wall(0)), block, noon).sun, false);
  const h = hideWith(wall(0), [{ at: noon, sun: true }]);
  const corr = L.corrections(h, block);
  assert.equal(corr.used, 1);
  assert.ok(corr.dh[L.bucketOf(C.sunPosition(noon, HERE).azimuth)] < 0);
  assert.equal(L.predictNow(h, block, noon).sun, true);
});

test("corrections: sun seen on a face the sun can't reach is left unexplained, not used", () => {
  const corr = L.corrections(hideWith(wall(180), [{ at: at("2026-12-21", 12), sun: true }]), null);
  assert.equal(corr.used, 0);
  assert.equal(corr.unexplained, 1);
});

/* ---------- the server ---------- */

function sunnyWeather(fromDateKey, days, rows) {
  const w = { fetchedAt: 0, time: [] };
  C.WEATHER_VARS.forEach((k) => { w[k] = []; });
  for (let d = -1; d <= days; d++) {
    C.hourStarts(C.addDays(fromDateKey, d)).forEach((t) => {
      const r = Object.assign({ cloud_cover: 5, sunshine_duration: 3600, precipitation: 0, weather_code: 0, visibility: 30000, direct_radiation: 400 }, rows || {});
      w.time.push(t);
      C.WEATHER_VARS.forEach((k) => w[k].push(r[k]));
    });
  }
  return w;
}

/* what the phone sends: position, target, observations and windows */
function phoneHide(id, target, fromDateKey, buildings) {
  const h = hideWith(target);
  h.id = id;
  return { id: id, lat: h.lat, lon: h.lon, target: L.cleanTarget(target), obs: [],
    windows: L.windowsForServer(h, buildings || null, fromDateKey, 8),
    computedAt: C.londonMidnight(fromDateKey), from: fromDateKey, until: C.addDays(fromDateKey, 7) };
}

test("server: light hides are cleaned, at most 5, nothing but position, target, observations and windows", () => {
  const good = phoneHide("h1", wall(90), "2026-12-12");
  const list = cleanLightHides([
    Object.assign({ name: "Krust bench", notes: "secret" }, good),
    { id: "bad", lat: 99, lon: 0, target: wall(0) },
    { id: "no-target", lat: 51, lon: 0 },
    good, good, good, good, good
  ]);
  assert.equal(list.length, 5);
  assert.equal(list[0].name, undefined);
  assert.equal(list[0].notes, undefined);
  assert.deepEqual(Object.keys(list[0]).sort(), ["computedAt", "from", "id", "lat", "lon", "obs", "target", "until", "windows"]);
  assert.equal(cleanSettings({ lightHides: [good] }).lightHides.length, 1);
  assert.deepEqual(cleanSettings({}).light, { enabled: true });
  assert.deepEqual(cleanSettings({ light: { enabled: false } }).light, { enabled: false });
});

test("server: a window starting within the hour with sun forecast is announced; shadow edges first", () => {
  const day = "2026-06-21";
  const half = [{ h: 20, src: "height", pts: [[-30, 3], [-0.5, 3], [-0.5, 12], [-30, 12]] }];
  const withEdge = cleanLightHides([phoneHide("edge", wall(0, { label: "Krust wall" }), day, half)])[0];
  const e = hideWindowsFor(withEdge, day).find((w) => w.kind === "edge");
  assert.ok(e, "no edge from the phone");
  /* a second hide whose sun window starts sooner */
  const other = cleanLightHides([phoneHide("sun", wall(0, { facing: 270 }), day)])[0];
  const now = e.from - 20 * MIN;
  const sunny = sunnyWeather(day, 2);
  const c = lightCandidate([other, withEdge], [], sunny, now);
  assert.equal(c.hide.id, "edge");
  assert.equal(c.w.kind, "edge");
  assert.match(lightPayload(c, "light").body, /^Shadow edge on the Krust wall \d\d:\d\d-\d\d:\d\d\.$/);
  assert.equal(lightPayload(c, "light").url, "/?light=edge");
  /* already announced today: not again */
  assert.equal(lightCandidate([withEdge], ["edge"], sunny, now), null);
  /* overcast: nothing */
  assert.equal(lightCandidate([withEdge], [], sunnyWeather(day, 2, { sunshine_duration: 0, cloud_cover: 100, direct_radiation: 0 }), now), null);
  /* no forecast: nothing */
  assert.equal(lightCandidate([withEdge], [], null, now), null);
  /* too early */
  assert.equal(lightCandidate([withEdge], [], sunny, e.from - (LIGHT_LEAD_MIN + 10) * MIN), null);
});

test("server: when the phone's windows are out of date, sun and surface are worked out on the server", () => {
  const h = cleanLightHides([phoneHide("h1", wall(0), "2026-12-01")])[0];
  /* the phone's windows ran until 8 December */
  const later = hideWindowsFor(h, "2026-12-21");
  assert.equal(later.length, 1);
  assert.equal(later[0].kind, "sun");
  const next = nextLightWindow([h], at("2026-12-21", 20));
  assert.equal(C.londonParts(next.w.from).dateKey, "2026-12-22");
  assert.match(lightPayload(next, "test", at("2026-12-21", 20)).body, /^Sun on the test wall Tue 0\d:\d\d-15:\d\d\.$/);
});

test("server: the forecast is fetched at most once an hour and kept when a fetch fails", async () => {
  const kv = new Map();
  const env = { FTH_KV: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } } };
  let calls = 0;
  const hourly = { time: [1796540400], cloud_cover: [5], precipitation: [0], sunshine_duration: [3600], weather_code: [0], visibility: [30000], direct_radiation: [300] };
  const ok = async (url) => { calls++; assert.match(url, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/); return new Response(JSON.stringify({ hourly: hourly })); };
  const fail = async () => { calls++; throw new Error("offline"); };
  const t0 = Date.UTC(2026, 11, 12, 9);
  assert.ok(await serverWeather(env, t0, ok));
  assert.ok(await serverWeather(env, t0 + 30 * MIN, ok));
  assert.equal(calls, 1);
  /* an hour on, it fails: the old forecast is still used, and not asked for again for 15 minutes */
  assert.ok(await serverWeather(env, t0 + 61 * MIN, fail));
  assert.ok(await serverWeather(env, t0 + 70 * MIN, fail));
  assert.equal(calls, 2);
  /* after 12 hours with no forecast, none */
  assert.equal(await serverWeather(env, t0 + 13 * HOUR, fail), null);
});

/* run the cron every 5 minutes through one London day */
async function cronDay(settings, dateKey, weatherRows) {
  const kv = new Map();
  const env = { FTH_KV: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } },
    ASSETS: { fetch: async () => new Response("{}", { status: 404 }) }, VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "y" };
  kv.set("subs", JSON.stringify({ abc: { subscription: { endpoint: "https://web.push.apple.com/x", keys: {} }, settings: cleanSettings(settings), lastSent: {} } }));
  const forecast = sunnyWeather(dateKey, 2, weatherRows);
  const hourly = { time: forecast.time.map((t) => t / 1000) };
  C.WEATHER_VARS.forEach((k) => { hourly[k] = forecast[k]; });
  let fetches = 0;
  const fetchFn = async () => { fetches++; return new Response(JSON.stringify({ hourly: hourly })); };
  const sent = [];
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let t = C.londonMidnight(dateKey); t < C.londonMidnight(C.addDays(dateKey, 1)); t += 5 * MIN) {
    await runDue(env, new Date(t), { fetch: fetchFn, rand: rand,
      sendPush: async (sub, payload) => { sent.push({ now: londonNow(new Date(t)), t: t, payload: payload }); return { status: 201, ok: true, gone: false }; } });
  }
  return { sent: sent, fetches: fetches };
}

test("cron: one LIGHT WINDOW a day per hide, inside the notification window, within the hour before it starts", async () => {
  const day = "2026-12-12"; /* a Saturday: 09:00-18:00 */
  /* a wall due east of me, facing me (west): sun from about midday */
  const hide = phoneHide("krust", wall(90, { label: "Krust wall" }), day);
  const r = await cronDay({ random: { enabled: false }, weekly: { enabled: false }, lightHides: [hide] }, day);
  const light = r.sent.filter((s) => s.payload.kind === "light");
  assert.equal(light.length, 1);
  const w = hideWindowsFor(cleanLightHides([hide])[0], day)[0];
  assert.ok(light[0].t <= w.from && w.from - light[0].t <= LIGHT_LEAD_MIN * MIN, "sent " + light[0].now.minutes);
  assert.ok(light[0].now.minutes >= 9 * 60 && light[0].now.minutes < 18 * 60);
  assert.match(light[0].payload.body, /^Sun on the Krust wall 1\d:\d\d-15:\d\d\.$/);
  assert.equal(light[0].payload.light, "krust");
  /* starts with the conditions line FIELD shows */
  assert.match(light[0].payload.title, /^Sun\. .*Sunset 15:\d\d\.$/);
  /* only while something could be sent (09:00-18:00), at most once an hour */
  assert.ok(r.fetches >= 8 && r.fetches <= 10, "forecast fetched " + r.fetches + " times");
  /* switched off: none */
  const off = await cronDay({ random: { enabled: false }, weekly: { enabled: false }, light: { enabled: false }, change: { enabled: false }, lightHides: [hide] }, day);
  assert.equal(off.sent.length, 0);
  assert.equal(off.fetches, 0);
  /* overcast: none */
  const grey = await cronDay({ random: { enabled: false }, weekly: { enabled: false }, lightHides: [hide] }, day, { sunshine_duration: 0, cloud_cover: 100, direct_radiation: 0 });
  assert.equal(grey.sent.length, 0);
});

test("cron: light windows count towards the day's maximum", async () => {
  const day = "2026-12-12";
  const hide = phoneHide("krust", wall(90), day);
  const r = await cronDay({ random: { enabled: true, min: 1, max: 1, kinds: ["colour"] }, weekly: { enabled: false }, lightHides: [hide] }, day);
  assert.equal(r.sent.length, 1);
  const r2 = await cronDay({ random: { enabled: true, min: 2, max: 2, kinds: ["colour"] }, weekly: { enabled: false }, lightHides: [hide] }, day);
  assert.equal(r2.sent.length, 2);
  assert.equal(r2.sent.filter((s) => s.payload.kind === "light").length <= 1, true);
});

test("api: TEST LIGHT WINDOW with no set-up hides says so", async () => {
  const kv = new Map();
  const env = { FTH_KV: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } }, VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "y" };
  const endpoint = "https://web.push.apple.com/t";
  const id = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)))).map((b) => b.toString(16).padStart(2, "0")).join("");
  kv.set("subs", JSON.stringify({ [id]: { subscription: { endpoint: endpoint, keys: {} }, settings: cleanSettings({}), lastSent: {} } }));
  const res = await worker.fetch(new Request("https://app.fromthehide.uk/api/test", { method: "POST", body: JSON.stringify({ endpoint: endpoint, kind: "light" }) }), env);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /^No light windows/);
});

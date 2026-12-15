/* Server tests: Web Push crypto round trip, VAPID JWT, London time, cron. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto as crypto } from "node:crypto";
import { encryptPayload, vapidJwt, b64urlEncode, b64urlDecode } from "../worker/webpush.js";
import worker, { londonNow, runDue, NOTIFICATION_TYPES, cleanSettings, planDay, randomPayload, windowFor, DEFAULT_RANDOM } from "../worker/index.js";
import { SHADE_BY_NAME } from "../public/js/data.js";
import * as C from "../public/js/conditions.js";

const subtle = crypto.subtle;
const dec = new TextDecoder();

async function makeVapid() {
  const kp = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  const jwk = await subtle.exportKey("jwk", kp.privateKey);
  return { publicKey: b64urlEncode(pub), privateKey: jwk.d, subject: "https://app.fromthehide.uk", kp };
}

async function makeBrowserSub() {
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { kp, p256dh: b64urlEncode(pub), auth: b64urlEncode(auth), authBytes: auth, pub };
}

/* RFC 8291 receiver side, written independently of the sender */
async function decrypt(body, ua) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const ct = body.slice(21 + idlen);
  const asKey = await subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: asKey }, ua.kp.privateKey, 256));
  const hmac = async (key, data) => new Uint8Array(await subtle.sign("HMAC", await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), data));
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; a.forEach((x) => { o.set(x, i); i += x.length; }); return o; };
  const te = new TextEncoder();
  const prkKey = await hmac(ua.authBytes, shared);
  const ikm = (await hmac(prkKey, cat(te.encode("WebPush: info\0"), ua.pub, asPublic, new Uint8Array([1])))).slice(0, 32);
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(te.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(te.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const k = await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: nonce }, k, ct));
  assert.equal(plain[plain.length - 1], 2);
  return dec.decode(plain.slice(0, -1));
}

test("web push payload decrypts with an independent RFC 8291 receiver", async () => {
  const ua = await makeBrowserSub();
  const msg = JSON.stringify({ title: "from.the.hide", body: "Find the layer that isn't supposed to be there\nWhat the frame refuses to give you." });
  const body = await encryptPayload(msg, ua.p256dh, ua.auth);
  assert.equal(new DataView(body.buffer).getUint32(16), 4096);
  assert.equal(await decrypt(body, ua), msg);
});

test("VAPID JWT verifies against the public key and has the right claims", async () => {
  const v = await makeVapid();
  const jwt = await vapidJwt("https://web.push.apple.com", v.subject, v.publicKey, v.privateKey, 1_800_000_000);
  const [h, p, s] = jwt.split(".");
  const ok = await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, v.kp.publicKey, b64urlDecode(s), new TextEncoder().encode(h + "." + p));
  assert.ok(ok);
  const claims = JSON.parse(dec.decode(b64urlDecode(p)));
  assert.equal(claims.aud, "https://web.push.apple.com");
  assert.equal(claims.sub, "https://app.fromthehide.uk");
  assert.equal(claims.exp, 1_800_000_000 + 12 * 3600);
});

test("London time handles GMT and BST", () => {
  // Saturday 7 Feb 2026, 08:30 UTC = 08:30 GMT
  assert.deepEqual(londonNow(new Date("2026-02-07T08:30:00Z")), { weekday: 6, dateKey: "2026-02-07", minutes: 510 });
  // Saturday 4 Jul 2026, 07:30 UTC = 08:30 BST
  assert.deepEqual(londonNow(new Date("2026-07-04T07:30:00Z")), { weekday: 6, dateKey: "2026-07-04", minutes: 510 });
  // clocks change Sunday 29 Mar 2026 at 01:00 UTC
  assert.equal(londonNow(new Date("2026-03-29T00:59:00Z")).minutes, 59);
  assert.equal(londonNow(new Date("2026-03-29T01:00:00Z")).minutes, 120);
});

test("DAY AHEAD is due once on each chosen day, from the chosen London time, for an hour", () => {
  const settings = cleanSettings({ dayAhead: { enabled: true, days: [true, false, false, false, false, false, true], time: "08:30" } });
  const due = (iso, last) => NOTIFICATION_TYPES.dayAhead.isDue({ settings, lastSent: { dayAhead: last } }, londonNow(new Date(iso)));
  assert.equal(due("2026-07-04T07:25:00Z"), false); // 08:25 BST
  assert.equal(due("2026-07-04T07:30:00Z"), true);  // 08:30 BST
  assert.equal(due("2026-07-04T08:30:00Z"), false); // 09:30 BST, window closed
  assert.equal(due("2026-07-04T07:35:00Z", "2026-07-04"), false); // already sent today
  assert.equal(due("2026-02-07T08:30:00Z"), true);  // 08:30 GMT
  assert.equal(due("2026-02-07T07:30:00Z"), false); // 07:30 GMT
  assert.equal(due("2026-02-06T08:30:00Z"), false); // Friday
  assert.equal(due("2026-02-08T08:35:00Z"), true);  // Sunday
});

test("DAY AHEAD from the old weekly settings: the default becomes Saturday and Sunday, a chosen day and time are kept", () => {
  const def = { enabled: true, days: [true, false, false, false, false, false, true], time: "08:30" };
  assert.deepEqual(cleanSettings({}).dayAhead, def);
  assert.deepEqual(cleanSettings({ weekly: { enabled: true, day: 6, time: "08:30" } }).dayAhead, def);
  assert.deepEqual(cleanSettings({ weekly: { enabled: true, day: 3, time: "19:15" } }).dayAhead,
    { enabled: true, days: [false, false, false, true, false, false, false], time: "19:15" });
  assert.equal(cleanSettings({ weekly: { enabled: false, day: 6, time: "08:30" } }).dayAhead.enabled, false);
  /* once the phone sends DAY AHEAD, the weekly settings are ignored */
  assert.deepEqual(cleanSettings({ weekly: { enabled: false }, dayAhead: { enabled: true, days: [false, true, true, true, true, true, false], time: "07:00" } }).dayAhead,
    { enabled: true, days: [false, true, true, true, true, true, false], time: "07:00" });
});

/* the forecast in tests: none at all, or a made-up one in Open-Meteo's shape */
const noForecast = async () => { throw new Error("offline"); };
function forecastFetch(rows) {
  const start = Date.UTC(2026, 0, 1) / 1000;
  const n = 24 * 400;
  const hourly = { time: [], cloud_cover: [], precipitation: [], weather_code: [], visibility: [], direct_radiation: [] };
  for (let i = 0; i < n; i++) {
    const r = Object.assign({ cloud_cover: 10, precipitation: 0, weather_code: 0, visibility: 30000, direct_radiation: 1000 }, rows ? rows(start * 1000 + i * 3600000) : {});
    hourly.time.push(start + i * 3600);
    Object.keys(r).forEach((k) => hourly[k].push(r[k]));
  }
  return async () => new Response(JSON.stringify({ hourly: hourly }));
}

function memEnv(extra) {
  const kv = new Map();
  return Object.assign({
    FTH_KV: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } },
    ASSETS: { fetch: async (req) => {
      const path = new URL(req.url).pathname;
      const file = new URL("../public" + path, import.meta.url);
      if (!fs.existsSync(file)) return new Response("nope", { status: 404 });
      return new Response(fs.readFileSync(file), { status: 200 });
    } },
    VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "y",
    _kv: kv
  }, extra || {});
}

test("cron: sends an axis-matched pair once, records it, deletes gone subscriptions", async () => {
  const env = memEnv();
  const ua = await makeBrowserSub();
  const post = (path, body) => worker.fetch(new Request("https://app.fromthehide.uk" + path, { method: "POST", body: JSON.stringify(body) }), env);
  const ep1 = "https://web.push.apple.com/abc";
  const ep2 = "https://web.push.apple.com/expired";
  let r = await post("/api/subscribe", { subscription: { endpoint: ep1, keys: { p256dh: ua.p256dh, auth: ua.auth } }, settings: { weekly: { day: 6, time: "08:30" }, decks: ["core"] } });
  assert.equal(r.status, 200);
  await post("/api/subscribe", { subscription: { endpoint: ep2, keys: { p256dh: ua.p256dh, auth: ua.auth } }, settings: { weekly: { day: 6, time: "08:30" }, decks: ["core"] } });
  r = await post("/api/subscribe", { subscription: { endpoint: "https://evil.example/x", keys: { p256dh: "a", auth: "b" } } });
  assert.equal(r.status, 400);

  const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
  const sent = [];
  const fakeSend = async (sub, payload) => {
    sent.push({ sub, payload });
    return sub.endpoint === ep2 ? { status: 410, ok: false, gone: true } : { status: 201, ok: true, gone: false };
  };
  await runDue(env, new Date("2026-07-04T07:30:00Z"), { sendPush: fakeSend, fetch: forecastFetch() });
  assert.equal(sent.length, 2);
  const p = sent.find((s) => s.sub.endpoint === ep1).payload;
  /* DAY AHEAD: the day's conditions, then the pair */
  assert.match(p.title, /^Sun\. Low sun from 19:\d\d\. Sunrise 04:\d\d, sunset 21:\d\d\.$/);
  assert.equal(p.kind, "dayahead");
  const c = core.containers.find((x) => x.id === p.c);
  const a = core.attentions.find((x) => x.id === p.a);
  assert.ok(c && a);
  assert.equal(c.axis, a.axis);
  assert.equal(p.body, c.text + "\n" + a.text);
  assert.equal(p.url, "/?c=" + c.id + "&a=" + a.id);

  const subs = JSON.parse(env._kv.get("subs"));
  assert.equal(Object.keys(subs).length, 1);
  assert.equal(Object.values(subs)[0].lastSent.dayAhead, "2026-07-04");

  sent.length = 0;
  await runDue(env, new Date("2026-07-04T07:35:00Z"), { sendPush: fakeSend, fetch: noForecast });
  assert.equal(sent.length, 0);

  r = await post("/api/unsubscribe", { endpoint: ep1 });
  assert.equal(r.status, 200);
  assert.equal(Object.keys(JSON.parse(env._kv.get("subs"))).length, 0);
});

/* seeded random so the tests are repeatable */
function seeded(seed) {
  let a = seed >>> 0; // mulberry32
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("settings: defaults, and older records keep min, max and kinds but get the new windows", () => {
  const s = cleanSettings({ weekly: { day: 6, time: "08:30" }, decks: ["core"] });
  assert.deepEqual(s.random, DEFAULT_RANDOM);
  assert.deepEqual(s.random.weekday, { start: "16:30", end: "19:00" });
  assert.deepEqual(s.random.weekend, { start: "09:00", end: "18:00" });
  assert.deepEqual(s.random.days, [true, true, true, true, true, true, true]);
  assert.deepEqual(s.dayAhead, { enabled: true, days: [true, false, false, false, false, false, true], time: "08:30" });
  assert.deepEqual(s.change, { enabled: true });
  // the shape stored by version 23-26: one window for every day
  const old = cleanSettings({ random: { enabled: true, min: 2, max: 4, start: "09:00", end: "19:00", kinds: ["colour"] } });
  assert.equal(old.random.min, 2);
  assert.equal(old.random.max, 4);
  assert.deepEqual(old.random.kinds, ["colour"]);
  assert.deepEqual(old.random.weekday, DEFAULT_RANDOM.weekday);
  assert.deepEqual(old.random.weekend, DEFAULT_RANDOM.weekend);
  assert.equal(old.random.start, undefined);
  // nonsense falls back
  const bad = cleanSettings({ random: { enabled: false, weekday: { start: "18:00", end: "18:30" }, days: [1, 2], kinds: ["nope"], min: 9, max: 0, holiday: { enabled: true, from: "2026-12-30", until: "2026-12-01" } } });
  assert.equal(bad.random.enabled, false);
  assert.deepEqual(bad.random.weekday, DEFAULT_RANDOM.weekday); // under an hour
  assert.equal(bad.random.days.length, 7);
  assert.deepEqual(bad.random.kinds, ["pair", "colour"]);
  assert.equal(bad.random.holiday.enabled, false); // from after until
  assert.ok(bad.random.min >= 1 && bad.random.max >= bad.random.min && bad.random.max <= 6);
});

test("windowFor: weekday, weekend, day switched off, holiday", () => {
  const rs = cleanSettings({ random: { days: [true, false, true, true, true, true, true],
    holiday: { enabled: true, from: "2026-12-19", until: "2027-01-03" } } }).random;
  const d = (weekday, dateKey) => ({ weekday, dateKey, minutes: 0 });
  assert.deepEqual(windowFor(rs, d(2, "2026-12-08")), { start: "16:30", end: "19:00" }); // Tuesday
  assert.deepEqual(windowFor(rs, d(6, "2026-12-12")), { start: "09:00", end: "18:00" }); // Saturday
  assert.equal(windowFor(rs, d(1, "2026-12-14")), null); // Monday switched off
  assert.deepEqual(windowFor(rs, d(1, "2026-12-21")), { start: "09:00", end: "18:00" }); // Monday, on holiday
  assert.deepEqual(windowFor(rs, d(3, "2027-01-03")), { start: "09:00", end: "18:00" }); // last holiday day
  assert.deepEqual(windowFor(rs, d(1, "2027-01-04")), null); // back to school, Monday off
  const ended = Object.assign({}, rs, { holiday: Object.assign({}, rs.holiday, { enabled: false }) });
  assert.equal(windowFor(ended, d(1, "2026-12-21")), null);
});

test("planDay: 1-3 times inside each window, spread out", () => {
  const rs = cleanSettings({}).random;
  for (const win of [rs.weekday, rs.weekend]) {
    const lo = parseInt(win.start, 10) * 60 + parseInt(win.start.slice(3), 10);
    const hi = parseInt(win.end, 10) * 60 + parseInt(win.end.slice(3), 10);
    const counts = new Set();
    for (let seed = 1; seed < 400; seed++) {
      const t = planDay(rs, win, seeded(seed));
      counts.add(t.length);
      assert.ok(t.length >= 1 && t.length <= 3);
      const gap = Math.min(60, Math.floor((hi - lo) / t.length));
      t.forEach((m, i) => {
        assert.ok(m >= lo && m < hi, "inside " + win.start + "-" + win.end);
        if (i) assert.ok(m - t[i - 1] >= gap, "spread out");
      });
    }
    assert.deepEqual([...counts].sort(), [1, 2, 3]);
  }
});

test("random: planned once a day, sent at each time, missed ones skipped", () => {
  const T = NOTIFICATION_TYPES.random;
  const record = { settings: cleanSettings({}), lastSent: {} };
  // Saturday: weekend window 09:00-18:00
  const at = (hhmm) => ({ weekday: 6, dateKey: "2026-12-12", minutes: parseInt(hhmm.slice(0, 2), 10) * 60 + parseInt(hhmm.slice(3), 10) });
  assert.equal(T.prepare(record, at("00:05"), () => 0.99), true); // 3 times
  assert.equal(T.prepare(record, at("00:10"), () => 0.1), false); // same day: kept
  const times = record.randomPlan.times;
  assert.equal(times.length, 3);
  const hm = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  assert.equal(T.isDue(record, at(hm(times[0] - 5))), false);
  assert.equal(T.isDue(record, at(hm(times[0]))), true);
  T.markSent(record, at(hm(times[0])));
  assert.equal(T.isDue(record, at(hm(times[0] + 5))), false);
  // phone off: second time missed by over an hour, third still due
  assert.equal(T.isDue(record, at(hm(times[2]))), true);
  assert.equal(record.randomPlan.sent, 2);
  T.markSent(record, at(hm(times[2])));
  assert.equal(record.dayCount.n, 2);
  assert.equal(T.isDue(record, at("17:59")), false);
  // switched on mid-afternoon: earlier times dropped
  const late = { settings: cleanSettings({}), lastSent: {} };
  T.prepare(late, at("15:00"), () => 0.99);
  assert.ok(late.randomPlan.times.every((m) => m >= 15 * 60));
  // turned off: nothing planned
  const off = { settings: cleanSettings({ random: { enabled: false } }), lastSent: {} };
  assert.equal(T.prepare(off, at("00:05")), false);
  assert.equal(T.isDue(off, at("12:00")), false);
  // a day switched off: an empty plan, nothing due
  const sat = { settings: cleanSettings({ random: { days: [true, true, true, true, true, true, false] } }), lastSent: {} };
  T.prepare(sat, at("00:05"), () => 0.99);
  assert.deepEqual(sat.randomPlan.times, []);
  assert.equal(T.isDue(sat, at("12:00")), false);
});

/* Run the cron every 5 minutes from `fromIso` for `days` days; return each send with its London time. */
async function simulate(settings, fromIso, days, seed) {
  const env = memEnv();
  const ua = await makeBrowserSub();
  await worker.fetch(new Request("https://app.fromthehide.uk/api/subscribe", { method: "POST", body: JSON.stringify({
    subscription: { endpoint: "https://web.push.apple.com/sim", keys: { p256dh: ua.p256dh, auth: ua.auth } },
    settings: Object.assign({ weekly: { enabled: false, day: 6, time: "08:30" }, decks: ["core"] }, settings)
  }) }), env);
  const sent = [];
  const start = Date.parse(fromIso);
  const rand = seeded(seed);
  for (let t = start; t < start + days * 24 * 3600 * 1000; t += 5 * 60 * 1000) {
    const now = londonNow(new Date(t));
    await runDue(env, new Date(t), { sendPush: async (sub, payload) => { sent.push({ now, payload }); return { status: 201, ok: true, gone: false }; }, rand, fetch: noForecast });
  }
  return sent;
}

const mins = (t) => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3), 10);

test("cron across the clocks going forward (29 Mar 2026): right windows in London time, 1-3 a day", async () => {
  // Thursday 26 March 00:00 GMT to Tuesday 31 March, BST from Sunday 01:00 GMT
  for (const seed of [3, 7, 11]) {
    const sent = await simulate({}, "2026-03-26T00:00:00Z", 6, seed);
    const perDay = {};
    sent.forEach(({ now, payload }) => {
      perDay[now.dateKey] = (perDay[now.dateKey] || 0) + 1;
      const weekend = now.weekday === 0 || now.weekday === 6;
      const lo = weekend ? mins("09:00") : mins("16:30");
      const hi = weekend ? mins("18:00") : mins("19:00");
      assert.ok(now.minutes >= lo && now.minutes < hi, payload.kind + " at " + now.dateKey + " " + now.minutes + " outside its window");
    });
    for (const day of ["2026-03-26", "2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30", "2026-03-31"]) {
      assert.ok(perDay[day] >= 1 && perDay[day] <= 3, day + ": " + perDay[day]);
    }
  }
});

test("cron across the clocks going back (25 Oct 2026)", async () => {
  const sent = await simulate({}, "2026-10-23T00:00:00Z", 4, 5);
  const days = new Set(sent.map((x) => x.now.dateKey));
  assert.deepEqual([...days].sort(), ["2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26"]);
  sent.forEach(({ now }) => {
    const weekend = now.weekday === 0 || now.weekday === 6;
    assert.ok(now.minutes >= (weekend ? mins("09:00") : mins("16:30")) && now.minutes < (weekend ? mins("18:00") : mins("19:00")));
  });
});

test("cron with only weekend days on: nothing Monday to Friday", async () => {
  const sent = await simulate({ random: { days: [true, false, false, false, false, false, true] } }, "2026-12-07T00:00:00Z", 7, 9);
  assert.ok(sent.length >= 2);
  sent.forEach(({ now }) => assert.ok(now.weekday === 0 || now.weekday === 6, "sent on weekday " + now.weekday));
  sent.forEach(({ now }) => assert.ok(now.minutes >= mins("09:00") && now.minutes < mins("18:00")));
});

test("cron on holiday: weekdays get weekend hours, even a day switched off", async () => {
  const sent = await simulate({ random: { days: [true, false, false, false, false, false, true],
    holiday: { enabled: true, from: "2026-12-21", until: "2027-01-01" } } }, "2026-12-21T00:00:00Z", 5, 13);
  const days = new Set(sent.map((x) => x.now.dateKey));
  assert.equal(days.size, 5); // Monday to Friday, all on
  sent.forEach(({ now }) => assert.ok(now.minutes >= mins("09:00") && now.minutes < mins("18:00")));
});

test("random payload: a colour pairing names two real shades with their statements", async () => {
  const env = memEnv();
  const record = { settings: cleanSettings({ random: { kinds: ["colour"] } }) };
  for (let seed = 1; seed < 30; seed++) {
    const p = await randomPayload(env, record, "random", seeded(seed));
    assert.equal(p.kind, "colour");
    assert.ok(SHADE_BY_NAME[p.pa] && SHADE_BY_NAME[p.pb] && p.pa !== p.pb);
    assert.equal(p.url, "/?pa=" + encodeURIComponent(p.pa) + "&pb=" + encodeURIComponent(p.pb));
    assert.ok(p.body.startsWith(p.pa + " + " + p.pb + "\n"));
  }
  const pair = await randomPayload(env, { settings: cleanSettings({ random: { kinds: ["pair"] }, decks: ["core"] }) }, "random");
  assert.equal(pair.kind, "pair");
  assert.ok(pair.c && pair.a);
});


test("notifications leave out what the phone retired or marked DOESN'T FIT", async () => {
  const env = memEnv();
  const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
  const retired = core.containers.filter((c) => c.axis !== "work").map((c) => c.id); // only "work" containers left
  const work = core.containers.filter((c) => c.axis === "work");
  const notFit = work.map((c) => [c.id, core.attentions.find((a) => a.axis === "work").id]);
  const settings = cleanSettings({ decks: ["core"], random: { kinds: ["pair"] }, exclude: { retired, notFit } });
  assert.equal(settings.exclude.retired.length, retired.length);
  const banned = new Set(notFit.map((p) => p.join("|")));
  for (let i = 0; i < 200; i++) {
    const p = await randomPayload(env, { settings }, "random");
    assert.ok(retired.indexOf(p.c) === -1, "retired container sent");
    assert.ok(!banned.has(p.c + "|" + p.a), "doesn't-fit pair sent");
  }
  assert.deepEqual(cleanSettings({ exclude: { retired: [1, "x".repeat(99), "core-c001"], notFit: [["a"], ["core-c001", "core-a001"]] } }).exclude,
    { retired: ["core-c001"], notFit: [["core-c001", "core-a001"]] });
});

/* a forecast for a few days around dateKey: rows(londonHour) gives that day's rows (Open-Meteo's: sums for the hour before) */
function weatherAround(dateKey, rows) {
  const w = { fetchedAt: 0, time: [] };
  C.WEATHER_VARS.forEach((k) => { w[k] = []; });
  for (let d = -1; d <= 2; d++) {
    C.hourStarts(C.addDays(dateKey, d)).forEach((t) => {
      const r = Object.assign({ cloud_cover: 10, precipitation: 0, weather_code: 0, visibility: 30000, direct_radiation: 1000 },
        d === 0 && rows ? rows(C.londonParts(t).hour) || {} : {});
      w.time.push(t);
      C.WEATHER_VARS.forEach((k) => w[k].push(r[k]));
    });
  }
  return w;
}
const fetchOf = (w) => async () => {
  const hourly = { time: w.time.map((t) => t / 1000) };
  C.WEATHER_VARS.forEach((k) => { hourly[k] = w[k]; });
  return new Response(JSON.stringify({ hourly: hourly }));
};

test("prompt pairs in notifications follow the conditions, and the title is FIELD's conditions line", async () => {
  const env = memEnv();
  const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
  const keep = core.containers.filter((c) => c.axis === "work").slice(0, 3).map((c) => c.id);
  const retired = core.containers.map((c) => c.id).filter((id) => keep.indexOf(id) === -1);
  const settings = cleanSettings({ decks: ["core"], random: { kinds: ["pair"] }, exclude: { retired: retired, notFit: [] },
    conditionTags: { [keep[0]]: ["MIST"] } });
  const day = "2026-12-12";
  const noon = C.londonMidnight(day) + 12 * 3600000;
  const clear = weatherAround(day);
  const misty = weatherAround(day, (h) => ({ visibility: 500 }));
  const draw = async (w, n) => {
    const seen = {};
    for (let i = 0; i < n; i++) {
      const p = await randomPayload(env, { settings }, "random", null, { nowMs: noon, loadWeather: async () => w });
      seen[p.c] = (seen[p.c] || 0) + 1;
      if (i === 0) assert.equal(p.title, C.conditionsLine(w, noon, C.WEATHER_POINT));
    }
    return seen;
  };
  assert.equal((await draw(clear, 100))[keep[0]], undefined, "a MIST prompt sent on a clear day");
  assert.ok((await draw(misty, 100))[keep[0]] > 30, "MIST prompt not favoured in mist");
});

test("cron: CONDITIONS CHANGE inside the window, at most two a day, counted in the daily maximum", async () => {
  const day = "2026-12-12"; /* Saturday, 09:00-18:00; sunrise 07:55, sunset 15:52 */
  /* grey until 12:00 with mist 10:00-11:00, sun 12:00-14:00, rain 14:00-15:00, then sun */
  const w = weatherAround(day, (h) => {
    if (h <= 11) return { cloud_cover: 100, direct_radiation: 0, visibility: h === 10 ? 800 : 30000 };
    if (h === 12) return { direct_radiation: 0 }; /* clearing at 12:00 */
    if (h === 15) return { cloud_cover: 10, direct_radiation: 0, precipitation: 1.5, weather_code: 61 };
    return null;
  });
  /* all three changes are there */
  const at = (hh, mm) => C.londonMidnight(day) + hh * 3600000 + mm * 60000;
  assert.equal(C.conditionChanges(w, at(9, 30), C.WEATHER_POINT)[0].key, "mist:" + day);
  assert.equal(C.conditionChanges(w, at(11, 30), C.WEATHER_POINT)[0].key, "sun-after-flat:" + day);
  assert.equal(C.conditionChanges(w, at(14, 30), C.WEATHER_POINT)[0].key, "rain-stop:" + at(15, 0));
  const run = async (settings) => {
    const env = memEnv();
    const ua = await makeBrowserSub();
    await worker.fetch(new Request("https://app.fromthehide.uk/api/subscribe", { method: "POST", body: JSON.stringify({
      subscription: { endpoint: "https://web.push.apple.com/ch", keys: { p256dh: ua.p256dh, auth: ua.auth } },
      settings: Object.assign({ dayAhead: { enabled: false }, decks: ["core"] }, settings) }) }), env);
    const sent = [];
    let seed = 3;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let t = C.londonMidnight(day); t < C.londonMidnight(C.addDays(day, 1)); t += 5 * 60000) {
      await runDue(env, new Date(t), { fetch: fetchOf(w), rand: rand,
        sendPush: async (sub, payload) => { sent.push({ now: londonNow(new Date(t)), payload: payload }); return { status: 201, ok: true, gone: false }; } });
    }
    return sent;
  };
  const only = await run({ random: { enabled: false } });
  assert.deepEqual(only.map((x) => x.payload.title), ["Mist from about 10:00, clearing about 11:00.", "Sun from about 12:00 after a grey morning."]);
  only.forEach((x) => {
    assert.equal(x.payload.kind, "change");
    assert.ok(x.now.minutes >= 9 * 60 && x.now.minutes < 18 * 60);
    assert.equal(x.payload.body, C.conditionsLine(w, C.londonMidnight(day) + x.now.minutes * 60000, C.WEATHER_POINT));
  });
  /* with random ones too, never more than the daily maximum */
  const both = await run({ random: { enabled: true, min: 2, max: 2, kinds: ["colour"] } });
  assert.equal(both.length, 2);
  /* switched off */
  assert.deepEqual(await run({ random: { enabled: false }, change: { enabled: false } }), []);
});

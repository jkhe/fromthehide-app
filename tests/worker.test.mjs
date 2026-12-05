/* Server tests: Web Push crypto round trip, VAPID JWT, London time, cron. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto as crypto } from "node:crypto";
import { encryptPayload, vapidJwt, b64urlEncode, b64urlDecode } from "../worker/webpush.js";
import worker, { londonNow, runDue, NOTIFICATION_TYPES, cleanSettings, planDay, randomPayload } from "../worker/index.js";
import { SHADE_BY_NAME } from "../public/js/data.js";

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

test("weekly is due once, from the chosen London time, for an hour", () => {
  const settings = { weekly: { enabled: true, day: 6, time: "08:30" } };
  const due = (iso, last) => NOTIFICATION_TYPES.weekly.isDue({ settings, lastSent: { weekly: last } }, londonNow(new Date(iso)));
  assert.equal(due("2026-07-04T07:25:00Z"), false); // 08:25 BST
  assert.equal(due("2026-07-04T07:30:00Z"), true);  // 08:30 BST
  assert.equal(due("2026-07-04T08:30:00Z"), false); // 09:30 BST, window closed
  assert.equal(due("2026-07-04T07:35:00Z", "2026-07-04"), false); // already sent today
  assert.equal(due("2026-02-07T08:30:00Z"), true);  // 08:30 GMT
  assert.equal(due("2026-02-07T07:30:00Z"), false); // 07:30 GMT
  assert.equal(due("2026-02-06T08:30:00Z"), false); // Friday
});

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
  await runDue(env, new Date("2026-07-04T07:30:00Z"), { sendPush: fakeSend });
  assert.equal(sent.length, 2);
  const p = sent.find((s) => s.sub.endpoint === ep1).payload;
  assert.equal(p.title, "from.the.hide");
  const c = core.containers.find((x) => x.id === p.c);
  const a = core.attentions.find((x) => x.id === p.a);
  assert.ok(c && a);
  assert.equal(c.axis, a.axis);
  assert.equal(p.body, c.text + "\n" + a.text);
  assert.equal(p.url, "/?c=" + c.id + "&a=" + a.id);

  const subs = JSON.parse(env._kv.get("subs"));
  assert.equal(Object.keys(subs).length, 1);
  assert.equal(Object.values(subs)[0].lastSent.weekly, "2026-07-04");

  sent.length = 0;
  await runDue(env, new Date("2026-07-04T07:35:00Z"), { sendPush: fakeSend });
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

test("settings: old records get random notifications with the agreed defaults", () => {
  const s = cleanSettings({ weekly: { day: 6, time: "08:30" }, decks: ["core"] });
  assert.deepEqual(s.random, { enabled: true, min: 1, max: 3, start: "09:00", end: "19:00", kinds: ["pair", "colour"] });
  assert.equal(s.weekly.enabled, true);
  const bad = cleanSettings({ random: { enabled: false, start: "18:00", end: "18:30", kinds: ["nope"], min: 9, max: 0 } });
  assert.equal(bad.random.enabled, false);
  assert.equal(bad.random.start, "09:00"); // window under an hour falls back
  assert.deepEqual(bad.random.kinds, ["pair", "colour"]);
  assert.ok(bad.random.min >= 1 && bad.random.max >= bad.random.min && bad.random.max <= 6);
  assert.deepEqual(cleanSettings({ random: { kinds: ["colour"] } }).random.kinds, ["colour"]);
});

test("planDay: 1-3 times inside the window, at least an hour apart", () => {
  const rs = cleanSettings({}).random;
  const counts = new Set();
  for (let seed = 1; seed < 400; seed++) {
    const t = planDay(rs, seeded(seed));
    counts.add(t.length);
    assert.ok(t.length >= 1 && t.length <= 3);
    t.forEach((m, i) => {
      assert.ok(m >= 9 * 60 && m < 19 * 60, "inside 09:00-19:00");
      if (i) assert.ok(m - t[i - 1] >= 60, "an hour apart");
    });
  }
  assert.deepEqual([...counts].sort(), [1, 2, 3]);
});

test("random: planned once a day, sent at each time, missed ones skipped", () => {
  const T = NOTIFICATION_TYPES.random;
  const record = { settings: cleanSettings({}), lastSent: {} };
  const at = (hhmm) => ({ weekday: 3, dateKey: "2026-12-09", minutes: parseInt(hhmm.slice(0, 2), 10) * 60 + parseInt(hhmm.slice(3), 10) });
  assert.equal(T.prepare(record, at("00:05"), () => 0.99), true); // 3 times
  assert.equal(T.prepare(record, at("00:10"), () => 0.1), false); // same day: kept
  const times = record.randomPlan.times;
  assert.equal(times.length, 3);
  const hm = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  assert.equal(T.isDue(record, at(hm(times[0] - 5))), false);
  assert.equal(T.isDue(record, at(hm(times[0]))), true);
  T.markSent(record);
  assert.equal(T.isDue(record, at(hm(times[0] + 5))), false);
  // phone off: second time missed by over an hour, third still due
  assert.equal(T.isDue(record, at(hm(times[2]))), true);
  assert.equal(record.randomPlan.sent, 2);
  T.markSent(record);
  assert.equal(T.isDue(record, at("18:59")), false);
  // switched on mid-afternoon: earlier times dropped
  const late = { settings: cleanSettings({}), lastSent: {} };
  T.prepare(late, at("15:00"), () => 0.99);
  assert.ok(late.randomPlan.times.every((m) => m >= 15 * 60));
  // turned off: nothing planned
  const off = { settings: cleanSettings({ random: { enabled: false } }), lastSent: {} };
  assert.equal(T.prepare(off, at("00:05")), false);
  assert.equal(T.isDue(off, at("12:00")), false);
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

test("cron: random notifications go out through the day, one per planned time", async () => {
  const env = memEnv();
  const ua = await makeBrowserSub();
  await worker.fetch(new Request("https://app.fromthehide.uk/api/subscribe", { method: "POST", body: JSON.stringify({
    subscription: { endpoint: "https://web.push.apple.com/r", keys: { p256dh: ua.p256dh, auth: ua.auth } },
    settings: { weekly: { enabled: false, day: 6, time: "08:30" }, decks: ["core"] }
  }) }), env);
  const sent = [];
  const fakeSend = async (sub, payload) => { sent.push(payload); return { status: 201, ok: true, gone: false }; };
  // every 5 minutes through Wednesday 9 Dec 2026 (GMT)
  const start = Date.parse("2026-12-09T00:00:00Z");
  for (let t = start; t < start + 24 * 3600 * 1000; t += 5 * 60 * 1000) {
    await runDue(env, new Date(t), { sendPush: fakeSend, rand: seeded(7) });
  }
  const plan = Object.values(JSON.parse(env._kv.get("subs")))[0].randomPlan;
  assert.equal(sent.length, plan.times.length);
  assert.ok(sent.length >= 1 && sent.length <= 3);
  sent.forEach((p) => assert.ok(p.kind === "pair" || p.kind === "colour"));
});

/* Server tests: Web Push crypto round trip, VAPID JWT, London time, cron. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto as crypto } from "node:crypto";
import { encryptPayload, vapidJwt, b64urlEncode, b64urlDecode } from "../worker/webpush.js";
import worker, { londonNow, runDue, NOTIFICATION_TYPES } from "../worker/index.js";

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
  const s = { weekly: { enabled: true, day: 6, time: "08:30" } };
  const due = (iso, last) => NOTIFICATION_TYPES.weekly.isDue(s, londonNow(new Date(iso)), last);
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

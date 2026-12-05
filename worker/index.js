/* from.the.hide server: a Cloudflare Worker.
   - Static app files are served by Workers static assets (public/).
   - /api/* endpoints keep the push subscription and settings in KV.
   - A Cron Trigger runs every 5 minutes and sends any notification that is due.

   Bindings (wrangler.jsonc): ASSETS (static assets), FTH_KV (KV namespace).
   Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY. Optional var: VAPID_SUBJECT. */

import { buildPools, drawPair } from "../public/js/engine.js";
import { sendPush } from "./webpush.js";

const SUBS_KEY = "subs";
const MAX_SUBS = 10;
const TEST_MIN_INTERVAL_MS = 10 * 1000;
const PUSH_HOSTS = [
  "web.push.apple.com",
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "notify.windows.com"
];
const DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/* ---------- helpers ---------- */

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function validEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:") return false;
    return PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
  } catch (e) {
    return false;
  }
}

function cleanSettings(s) {
  const weekly = (s && s.weekly) || {};
  const day = Number.isInteger(weekly.day) && weekly.day >= 0 && weekly.day <= 6 ? weekly.day : 6;
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(weekly.time || "") ? weekly.time : "08:30";
  const decks = Array.isArray(s && s.decks) ? s.decks.filter((d) => typeof d === "string").slice(0, 50) : ["core"];
  return { weekly: { enabled: weekly.enabled !== false, day: day, time: time }, decks: decks };
}

async function loadSubs(env) {
  const raw = await env.FTH_KV.get(SUBS_KEY);
  if (!raw) return {};
  try { return JSON.parse(raw) || {}; } catch (e) { return {}; }
}

async function saveSubs(env, subs) {
  await env.FTH_KV.put(SUBS_KEY, JSON.stringify(subs));
}

function vapidFrom(env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) throw new Error("VAPID keys are not set on the server.");
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT || "https://app.fromthehide.uk"
  };
}

/* London wall-clock time for any instant: handles BST/GMT via the tz database. */
export function londonNow(date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  const get = (t) => (parts.find((p) => p.type === t) || {}).value;
  return {
    weekday: DAY_INDEX[get("weekday")],
    dateKey: get("year") + "-" + get("month") + "-" + get("day"),
    minutes: parseInt(get("hour"), 10) * 60 + parseInt(get("minute"), 10)
  };
}

/* ---------- prompts for notifications ---------- */

async function loadDecks(env, ids) {
  const want = ids && ids.length ? ids : ["core"];
  const decks = await Promise.all(want.map(async (id) => {
    if (!/^[a-z0-9-]+$/.test(id)) return null;
    const res = await env.ASSETS.fetch(new Request("https://assets.local/decks/" + id + ".json"));
    return res.ok ? res.json() : null;
  }));
  return decks.filter(Boolean);
}

async function weeklyPair(env, deckIds) {
  const decks = await loadDecks(env, deckIds);
  const pools = buildPools(decks, decks.map((d) => d.id));
  /* No lens selection or scores server-side: every pace, plain axis matching. */
  return drawPair(pools, { activePaces: { reactive: true, slow: true }, selectedLensCount: 0, scores: {} });
}

/* ---------- notification types ----------
   Each type decides when it is due and builds its payload. Add new types here. */

export const NOTIFICATION_TYPES = {
  weekly: {
    isDue(settings, now, lastSentDateKey) {
      const w = settings.weekly;
      if (!w || !w.enabled) return false;
      if (now.weekday !== w.day) return false;
      if (lastSentDateKey === now.dateKey) return false;
      const [h, m] = w.time.split(":").map((n) => parseInt(n, 10));
      const target = h * 60 + m;
      /* due from the chosen time, for an hour (covers a missed cron run) */
      return now.minutes >= target && now.minutes < target + 60;
    },
    async build(env, record) {
      const pair = await weeklyPair(env, record.settings.decks);
      if (!pair) return null;
      return {
        title: "from.the.hide",
        body: pair.container.text + "\n" + pair.attention.text,
        url: "/?c=" + encodeURIComponent(pair.container.id) + "&a=" + encodeURIComponent(pair.attention.id),
        c: pair.container.id,
        a: pair.attention.id,
        tag: "weekly"
      };
    }
  }
};

/* ---------- cron ---------- */

export async function runDue(env, date, deps) {
  const send = (deps && deps.sendPush) || sendPush;
  const now = londonNow(date);
  const subs = await loadSubs(env);
  let changed = false;
  const report = [];
  for (const id of Object.keys(subs)) {
    const record = subs[id];
    record.lastSent = record.lastSent || {};
    for (const type of Object.keys(NOTIFICATION_TYPES)) {
      const t = NOTIFICATION_TYPES[type];
      if (!t.isDue(record.settings, now, record.lastSent[type])) continue;
      const payload = await t.build(env, record);
      if (!payload) continue;
      const res = await send(record.subscription, payload, vapidFrom(env));
      report.push({ id: id.slice(0, 8), type: type, status: res.status });
      if (res.gone) {
        delete subs[id];
        changed = true;
        break;
      }
      if (res.ok) {
        record.lastSent[type] = now.dateKey;
        changed = true;
      }
    }
  }
  if (changed) await saveSubs(env, subs);
  return report;
}

/* ---------- HTTP API ---------- */

async function readBody(request) {
  try { return await request.json(); } catch (e) { return null; }
}

async function handleApi(request, env, path) {
  if (path === "/api/vapid-public-key" && request.method === "GET") {
    if (!env.VAPID_PUBLIC_KEY) return json({ error: "Notifications aren't set up on the server yet." }, 503);
    return json({ key: env.VAPID_PUBLIC_KEY });
  }
  if (request.method !== "POST") return json({ error: "Not found." }, 404);
  const body = await readBody(request);
  if (!body) return json({ error: "Bad request." }, 400);

  if (path === "/api/subscribe") {
    const sub = body.subscription;
    if (!sub || !validEndpoint(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
      return json({ error: "That isn't a push subscription this server accepts." }, 400);
    }
    const subs = await loadSubs(env);
    const id = await sha256Hex(sub.endpoint);
    if (!subs[id] && Object.keys(subs).length >= MAX_SUBS) {
      return json({ error: "Too many devices are subscribed. Turn notifications off on an old one first." }, 409);
    }
    subs[id] = {
      subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
      settings: cleanSettings(body.settings),
      lastSent: (subs[id] && subs[id].lastSent) || {},
      createdAt: (subs[id] && subs[id].createdAt) || Date.now()
    };
    await saveSubs(env, subs);
    return json({ ok: true });
  }

  const endpoint = body.endpoint;
  if (!endpoint || !validEndpoint(endpoint)) return json({ error: "Unknown device." }, 400);
  const id = await sha256Hex(endpoint);
  const subs = await loadSubs(env);
  const record = subs[id];

  if (path === "/api/unsubscribe") {
    if (record) {
      delete subs[id];
      await saveSubs(env, subs);
    }
    return json({ ok: true });
  }

  if (!record) return json({ error: "This device isn't subscribed any more. Turn notifications off and on again." }, 404);

  if (path === "/api/settings") {
    record.settings = cleanSettings(body.settings);
    await saveSubs(env, subs);
    return json({ ok: true, settings: record.settings });
  }

  if (path === "/api/test") {
    if (record.lastTest && Date.now() - record.lastTest < TEST_MIN_INTERVAL_MS) {
      return json({ error: "Wait a few seconds between tests." }, 429);
    }
    const payload = await NOTIFICATION_TYPES.weekly.build(env, record);
    if (!payload) return json({ error: "No decks to draw from." }, 400);
    payload.tag = "test";
    const res = await sendPush(record.subscription, payload, vapidFrom(env));
    if (res.gone) {
      delete subs[id];
      await saveSubs(env, subs);
      return json({ error: "Your phone's subscription has expired. Turn notifications off and on again." }, 410);
    }
    record.lastTest = Date.now();
    await saveSubs(env, subs);
    if (!res.ok) return json({ error: "The push service refused it (" + res.status + ")." }, 502);
    return json({ ok: true });
  }

  return json({ error: "Not found." }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url.pathname);
      } catch (e) {
        return json({ error: e.message || "Server error." }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDue(env, new Date(event.scheduledTime)).then((report) => {
      if (report.length) console.log("sent", JSON.stringify(report));
    }));
  }
};

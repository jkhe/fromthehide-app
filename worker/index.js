/* from.the.hide server: a Cloudflare Worker.
   - Static app files are served by Workers static assets (public/).
   - /api/* endpoints keep the push subscription and settings in KV.
   - A Cron Trigger runs every 5 minutes and sends any notification that is due:
     DAY AHEAD on the chosen days, 1-3 random ones a day (a prompt pair or a
     colour pairing) at random times inside that day's window (weekdays,
     weekends, or weekend hours every day while on holiday), LIGHT WINDOW
     ones for set-up hides (worker/light.js) when the forecast has sun, and
     CONDITIONS CHANGE. Every one starts with the conditions line FIELD shows.
   - The hourly forecast is kept in KV (worker/server-weather.js).

   Bindings (wrangler.jsonc): ASSETS (static assets), FTH_KV (KV namespace).
   Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY. Optional var: VAPID_SUBJECT. */

import { buildPools, drawPair, makeExclusions, cleanTags, conditionTagMap } from "../public/js/engine.js";
import { ALL_SHADES } from "../public/js/data.js";
import { temperatureStatement, brightnessStatement } from "../public/js/colour-math.js";
import { DEFAULT_RANDOM, dayAheadFromWeekly, CHANGE_MAX_PER_DAY } from "../public/js/notify-settings.js";
import { WEATHER_POINT, conditionsLine, conditionsAt, daySummary, mainConditions, conditionChanges } from "../public/js/conditions.js";
import { sendPush } from "./webpush.js";
import { serverWeather } from "./server-weather.js";
import { cleanLight, cleanLightHides, lightCandidate, nextLightWindow, lightPayload } from "./light.js";

export { DEFAULT_RANDOM, CHANGE_MAX_PER_DAY };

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

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const RANDOM_KINDS = ["pair", "colour"];
const MIN_WINDOW = 60;

function toMinutes(t) {
  const [h, m] = t.split(":").map((n) => parseInt(n, 10));
  return h * 60 + m;
}

function cleanWindow(w, fallback) {
  const start = w && TIME_RE.test(w.start || "") ? w.start : fallback.start;
  const end = w && TIME_RE.test(w.end || "") ? w.end : fallback.end;
  if (toMinutes(end) - toMinutes(start) < MIN_WINDOW) return { start: fallback.start, end: fallback.end };
  return { start: start, end: end };
}

/* Accepts every shape stored so far. Older records had one start/end window
   for every day: min, max and kinds are kept, the new default windows apply. */
export function cleanSettings(s) {
  /* DAY AHEAD replaced the weekly reminder: a phone that hasn't sent it yet gets it from its weekly settings */
  const da = s && s.dayAhead && typeof s.dayAhead === "object" ? s.dayAhead : dayAheadFromWeekly(s && s.weekly);
  const daDefault = dayAheadFromWeekly(null);
  const dayAhead = {
    enabled: da.enabled !== false,
    days: Array.isArray(da.days) && da.days.length === 7 ? da.days.map((d) => d === true) : daDefault.days,
    time: TIME_RE.test(da.time || "") ? da.time : daDefault.time
  };
  const decks = Array.isArray(s && s.decks) ? s.decks.filter((d) => typeof d === "string").slice(0, 50) : ["core"];

  const r = (s && s.random) || {};
  const kinds = Array.isArray(r.kinds) ? r.kinds.filter((k) => RANDOM_KINDS.indexOf(k) !== -1) : DEFAULT_RANDOM.kinds.slice();
  const min = Number.isInteger(r.min) ? Math.max(1, Math.min(r.min, 6)) : DEFAULT_RANDOM.min;
  const max = Number.isInteger(r.max) ? Math.max(min, Math.min(r.max, 6)) : Math.max(min, DEFAULT_RANDOM.max);
  const days = Array.isArray(r.days) && r.days.length === 7 ? r.days.map((d) => d !== false) : DEFAULT_RANDOM.days.slice();
  const h = r.holiday || {};
  const holiday = DATE_RE.test(h.from || "") && DATE_RE.test(h.until || "") && h.from <= h.until
    ? { enabled: !!h.enabled, from: h.from, until: h.until }
    : { enabled: false, from: null, until: null };

  const ex = (s && s.exclude) || {};
  const idOk = (x) => typeof x === "string" && x.length <= 40;
  const exclude = {
    retired: Array.isArray(ex.retired) ? ex.retired.filter(idOk).slice(0, 1000) : [],
    notFit: Array.isArray(ex.notFit) ? ex.notFit.filter((p) => Array.isArray(p) && p.length === 2 && idOk(p[0]) && idOk(p[1])).slice(0, 1000) : []
  };

  return {
    exclude: exclude,
    dayAhead: dayAhead,
    change: { enabled: !(s && s.change && s.change.enabled === false) },
    random: {
      enabled: r.enabled === undefined ? DEFAULT_RANDOM.enabled : !!r.enabled,
      min: min, max: max,
      kinds: kinds.length ? kinds : DEFAULT_RANDOM.kinds.slice(),
      days: days,
      weekday: cleanWindow(r.weekday, DEFAULT_RANDOM.weekday),
      weekend: cleanWindow(r.weekend, DEFAULT_RANDOM.weekend),
      holiday: holiday
    },
    decks: decks,
    light: cleanLight(s && s.light),
    lightHides: cleanLightHides(s && s.lightHides),
    conditionTags: cleanConditionTags(s && s.conditionTags)
  };
}

/* your CONDITION TAGS choices: { promptId: [tags] } */
function cleanConditionTags(t) {
  const out = {};
  if (!t || typeof t !== "object" || Array.isArray(t)) return out;
  Object.keys(t).slice(0, 2000).forEach((id) => {
    if (typeof id === "string" && id.length <= 40) out[id] = cleanTags(t[id]);
  });
  return out;
}

/* Sends that count towards the day's maximum (random ones, light windows). */
export function sentToday(record, now) {
  const c = record.dayCount;
  return c && c.dateKey === now.dateKey ? c.n : 0;
}

function countSend(record, now) {
  record.dayCount = { dateKey: now.dateKey, n: sentToday(record, now) + 1 };
}

function inWindow(win, now) {
  return !!win && now.minutes >= toMinutes(win.start) && now.minutes < toMinutes(win.end);
}

export function onHoliday(random, dateKey) {
  const h = random.holiday;
  return !!(h && h.enabled && h.from && h.until && dateKey >= h.from && dateKey <= h.until);
}

/* The window for one London day, or null if random notifications are off that day.
   On holiday every day is on and uses the weekend window. */
export function windowFor(random, now) {
  if (onHoliday(random, now.dateKey)) return random.weekend;
  if (!random.days[now.weekday]) return null;
  return now.weekday === 0 || now.weekday === 6 ? random.weekend : random.weekday;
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

async function loadSuggestions(env) {
  try {
    const res = await env.ASSETS.fetch(new Request("https://assets.local/decks/core-conditions.json"));
    return res.ok ? await res.json() : {};
  } catch (e) {
    return {};
  }
}

/* conditions: as FIELD has them (conditionsAt), or a day's main conditions for DAY AHEAD */
async function drawPromptPair(env, settings, conditions) {
  const decks = await loadDecks(env, settings.decks);
  const pools = buildPools(decks, decks.map((d) => d.id));
  /* No lens selection or scores server-side: every pace, plain axis matching,
     leaving out what the phone has retired or marked DOESN'T FIT. */
  const ex = settings.exclude || {};
  const opts = { activePaces: { reactive: true, slow: true }, selectedLensCount: 0, scores: {},
    exclusions: makeExclusions(ex.retired, ex.notFit) };
  if (conditions) {
    /* the same rules as FIELD: your CONDITION TAGS, a deck's own field, then the suggestions */
    const choices = {};
    Object.keys(settings.conditionTags || {}).forEach((id) => { choices[id] = { tags: settings.conditionTags[id] }; });
    const tags = conditionTagMap(decks, await loadSuggestions(env), choices);
    const pair = drawPair(pools, Object.assign({ conditions: conditions, conditionTags: tags }, opts));
    if (pair) return pair;
  }
  return drawPair(pools, opts);
}

/* the conditions line, as on FIELD, for the notification's title */
async function conditionsTitle(ctx) {
  return conditionsLine(await ctx.loadWeather(), ctx.nowMs, WEATHER_POINT);
}

/* for calls from outside the cron (tests, SEND TEST) */
function plainCtx(env, nowMs, fetchFn) {
  let p = null;
  return { nowMs: nowMs, loadWeather: () => (p = p || serverWeather(env, nowMs, fetchFn)) };
}

/* ---------- notification content ---------- */

async function promptPairPayload(env, record, tag, ctx) {
  const weather = await ctx.loadWeather();
  const pair = await drawPromptPair(env, record.settings, conditionsAt(weather, ctx.nowMs, WEATHER_POINT));
  if (!pair) return null;
  return {
    title: conditionsLine(weather, ctx.nowMs, WEATHER_POINT),
    body: pair.container.text + "\n" + pair.attention.text,
    url: "/?c=" + encodeURIComponent(pair.container.id) + "&a=" + encodeURIComponent(pair.attention.id),
    kind: "pair",
    c: pair.container.id,
    a: pair.attention.id,
    tag: tag
  };
}

function colourPairingPayload(tag, rand, title) {
  const r = rand || Math.random;
  const i = Math.floor(r() * ALL_SHADES.length);
  let j;
  do { j = Math.floor(r() * ALL_SHADES.length); } while (j === i);
  const a = ALL_SHADES[i], b = ALL_SHADES[j];
  return {
    title: title || "from.the.hide",
    body: a.name + " + " + b.name + "\n" + temperatureStatement(a.hex, b.hex) + ". " + brightnessStatement(a.hex, b.hex) + ".",
    url: "/?pa=" + encodeURIComponent(a.name) + "&pb=" + encodeURIComponent(b.name),
    kind: "colour",
    pa: a.name,
    pb: b.name,
    tag: tag
  };
}

export async function randomPayload(env, record, tag, rand, ctx) {
  const r = rand || Math.random;
  const c = ctx || plainCtx(env, Date.now(), () => Promise.reject(new Error("no forecast")));
  const kinds = (record.settings.random && record.settings.random.kinds) || DEFAULT_RANDOM.kinds;
  const kind = kinds[Math.floor(r() * kinds.length)] || "pair";
  if (kind === "colour") return colourPairingPayload(tag, r, await conditionsTitle(c));
  return promptPairPayload(env, record, tag, c);
}

/* DAY AHEAD: the day in one or two sentences, and a pair for the day's main conditions */
async function dayAheadPayload(env, record, now, ctx) {
  const weather = await ctx.loadWeather();
  const main = mainConditions(weather, now.dateKey, WEATHER_POINT);
  const pair = await drawPromptPair(env, record.settings, main.known ? main : { light: null, lowSun: false, wet: null, mist: null });
  if (!pair) return null;
  return {
    title: daySummary(weather, now.dateKey, WEATHER_POINT),
    body: pair.container.text + "\n" + pair.attention.text,
    url: "/?c=" + encodeURIComponent(pair.container.id) + "&a=" + encodeURIComponent(pair.attention.id),
    kind: "dayahead",
    c: pair.container.id,
    a: pair.attention.id,
    tag: "dayahead"
  };
}

/* Random times for one day: n of them inside the window, spread out (an
   hour apart where the window allows, closer in a short window).
   Minutes since midnight, sorted. */
export function planDay(random, window, rand) {
  const r = rand || Math.random;
  const start = toMinutes(window.start), end = toMinutes(window.end);
  const span = end - start;
  const n = random.min + Math.floor(r() * (random.max - random.min + 1));
  const gap = Math.min(60, Math.floor(span / n));
  /* split the window into n equal slots, one time in each, kept away from
     the slot edges so neighbours are always at least `gap` apart */
  const slot = span / n;
  const times = [];
  for (let k = 0; k < n; k++) {
    const lo = start + k * slot;
    const room = Math.max(0, slot - gap);
    times.push(Math.round(lo + gap / 2 + r() * room));
  }
  return times.map((t) => Math.min(Math.max(t, start), end - 1));
}

/* ---------- notification types ----------
   Each type can prepare per-day state, decides when it is due, builds its
   payload, and records a send. Add new types here. */

export const NOTIFICATION_TYPES = {
  /* DAY AHEAD (was the weekly reminder): not counted in the daily maximum */
  dayAhead: {
    isDue(record, now) {
      const d = record.settings.dayAhead;
      if (!d || !d.enabled || !d.days[now.weekday]) return false;
      if (record.lastSent.dayAhead === now.dateKey) return false;
      const target = toMinutes(d.time);
      /* due from the chosen time, for an hour (covers a missed cron run) */
      return now.minutes >= target && now.minutes < target + 60;
    },
    build(env, record, now, ctx) {
      return dayAheadPayload(env, record, now, ctx);
    },
    markSent(record, now) {
      record.lastSent.dayAhead = now.dateKey;
    }
  },

  /* LIGHT WINDOW: a set-up hide's sun or shadow edge starting within the hour, with sun forecast.
     Inside the day's notification window, at most one per hide a day, within the day's maximum. */
  light: {
    async isDue(record, now, ctx) {
      const s = record.settings;
      if (!s.light || !s.light.enabled || !s.lightHides || !s.lightHides.length) return false;
      if (!inWindow(windowFor(s.random, now), now)) return false;
      if (sentToday(record, now) >= s.random.max) return false;
      const weather = await ctx.loadWeather();
      if (!weather) return false;
      const done = record.lightSent && record.lightSent.dateKey === now.dateKey ? record.lightSent.hides : [];
      const c = lightCandidate(s.lightHides, done, weather, ctx.nowMs);
      if (!c) return false;
      ctx.pick = c;
      return true;
    },
    async build(env, record, now, ctx) {
      const p = lightPayload(ctx.pick, "light");
      p.title = await conditionsTitle(ctx);
      return p;
    },
    markSent(record, now, ctx) {
      const done = record.lightSent && record.lightSent.dateKey === now.dateKey ? record.lightSent.hides : [];
      record.lightSent = { dateKey: now.dateKey, hides: done.concat([ctx.pick.hide.id]) };
      countSend(record, now);
    }
  },

  /* CONDITIONS CHANGE: rain stopping with light after, mist, sun after a grey morning.
     In daylight, inside the day's window, at most CHANGE_MAX_PER_DAY, counted in the daily maximum. */
  change: {
    async isDue(record, now, ctx) {
      const s = record.settings;
      if (!s.change || !s.change.enabled) return false;
      if (!inWindow(windowFor(s.random, now), now)) return false;
      if (sentToday(record, now) >= s.random.max) return false;
      const sent = record.changeSent && record.changeSent.dateKey === now.dateKey ? record.changeSent.keys : [];
      if (sent.length >= CHANGE_MAX_PER_DAY) return false;
      const weather = await ctx.loadWeather();
      const c = conditionChanges(weather, ctx.nowMs, WEATHER_POINT).find((x) => sent.indexOf(x.key) === -1);
      if (!c) return false;
      ctx.pick = c;
      return true;
    },
    async build(env, record, now, ctx) {
      return {
        title: ctx.pick.text,
        body: await conditionsTitle(ctx),
        url: "/",
        kind: "change",
        tag: "change"
      };
    },
    markSent(record, now, ctx) {
      const sent = record.changeSent && record.changeSent.dateKey === now.dateKey ? record.changeSent.keys : [];
      record.changeSent = { dateKey: now.dateKey, keys: sent.concat([ctx.pick.key]) };
      countSend(record, now);
    }
  },

  random: {
    /* make today's plan the first time the cron sees a new London day */
    prepare(record, now, rand) {
      const rs = record.settings.random;
      if (!rs || !rs.enabled) return false;
      const plan = record.randomPlan;
      if (plan && plan.dateKey === now.dateKey) return false;
      const win = windowFor(rs, now);
      const times = win ? planDay(rs, win, rand) : [];
      /* if notifications were switched on mid-day, drop times already gone */
      record.randomPlan = { dateKey: now.dateKey, times: times.filter((t) => t >= now.minutes), sent: 0 };
      return true;
    },
    isDue(record, now) {
      const rs = record.settings.random;
      const plan = record.randomPlan;
      if (!rs || !rs.enabled || !plan || plan.dateKey !== now.dateKey) return false;
      /* give up on any time missed by over an hour (e.g. the phone was off) */
      while (plan.sent < plan.times.length && now.minutes >= plan.times[plan.sent] + 60) plan.sent += 1;
      if (plan.sent >= plan.times.length) return false;
      if (now.minutes < plan.times[plan.sent]) return false;
      /* light windows count towards the day's maximum too */
      if (sentToday(record, now) >= rs.max) {
        plan.sent = plan.times.length;
        return false;
      }
      return true;
    },
    build(env, record, now, ctx) {
      return randomPayload(env, record, "random", ctx.rand, ctx);
    },
    markSent(record, now) {
      record.randomPlan.sent += 1;
      countSend(record, now);
    }
  }
};

/* ---------- cron ---------- */

export async function runDue(env, date, deps) {
  const send = (deps && deps.sendPush) || sendPush;
  const rand = deps && deps.rand;
  const now = londonNow(date);
  const subs = await loadSubs(env);
  let changed = false;
  const report = [];
  Object.keys(subs).forEach((id) => { subs[id].settings = cleanSettings(subs[id].settings); });
  /* the forecast is read (and fetched, at most hourly) only when something needs it */
  const ctx = plainCtx(env, date.getTime(), deps && deps.fetch);
  ctx.rand = rand;
  for (const id of Object.keys(subs)) {
    const record = subs[id];
    record.lastSent = record.lastSent || {};
    const before = JSON.stringify(record);
    let gone = false;
    for (const type of Object.keys(NOTIFICATION_TYPES)) {
      const t = NOTIFICATION_TYPES[type];
      if (t.prepare) t.prepare(record, now, rand);
      ctx.pick = null;
      if (!(await t.isDue(record, now, ctx))) continue;
      const payload = await t.build(env, record, now, ctx);
      if (!payload) continue;
      const res = await send(record.subscription, payload, vapidFrom(env));
      report.push({ id: id.slice(0, 8), type: type, status: res.status });
      if (res.gone) {
        delete subs[id];
        gone = true;
        break;
      }
      if (res.ok) t.markSent(record, now, ctx);
    }
    if (gone || JSON.stringify(record) !== before) changed = true;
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
    let payload;
    const ctx = plainCtx(env, Date.now());
    if (body.kind === "light") {
      const next = nextLightWindow(record.settings.lightHides || [], Date.now());
      if (!next) return json({ error: "No light windows in the next 8 days. Set up a hide on DESK > LOCATIONS AND HIDES." }, 400);
      payload = lightPayload(next, "test", Date.now());
      payload.body = "Next light window: " + payload.body;
      payload.title = await conditionsTitle(ctx);
    } else {
      payload = await randomPayload(env, record, "test", null, ctx);
    }
    if (!payload) return json({ error: "No decks to draw from." }, 400);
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

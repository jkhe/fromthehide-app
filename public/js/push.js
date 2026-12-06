/* Web Push, client side. The server (Cloudflare Worker, worker/index.js)
   keeps the subscription and settings and sends DAY AHEAD, the random ones
   through the day, LIGHT WINDOW and CONDITIONS CHANGE.
   Everything else in the app works offline; this part needs a connection. */

import { KEYS, getJSON, setJSON } from "./store.js";
import { enabledDeckIds } from "./decks.js";
import { DEFAULT_RANDOM, copyRandom, dayAheadFromWeekly, DEFAULT_CHANGE } from "./notify-settings.js";
import { exclusionLists } from "./curation.js";
import { choicesForServer } from "./condition-tags.js";
import { lightHidesForServer } from "./light-data.js";

export { DEFAULT_RANDOM };

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const DEFAULT_WEEKLY = { enabled: true, day: 6, time: "08:30" };
/* LIGHT WINDOW: on by default; it only ever sends for hides with the light tracker set up */
export const DEFAULT_LIGHT = { enabled: true };

export function lightSettings(state) {
  return Object.assign({}, DEFAULT_LIGHT, (state && state.light) || {});
}

export function weeklySettings(state) {
  return Object.assign({}, DEFAULT_WEEKLY, (state && state.weekly) || {});
}

/* DAY AHEAD replaced the weekly reminder. Until you change it, it comes from your weekly
   settings (left at Saturday 08:30, it is Saturday and Sunday 08:30); fth-push isn't rewritten. */
export function dayAheadSettings(state) {
  const base = dayAheadFromWeekly(state && state.weekly);
  const d = state && state.dayAhead && typeof state.dayAhead === "object" ? state.dayAhead : {};
  const out = Object.assign(base, d);
  if (!Array.isArray(out.days) || out.days.length !== 7) out.days = base.days;
  return out;
}

export function changeSettings(state) {
  return Object.assign({}, DEFAULT_CHANGE, (state && state.change) || {});
}

export function randomSettings(state) {
  const r = Object.assign(copyRandom(DEFAULT_RANDOM), copyRandom((state && state.random) || {}));
  ["weekday", "weekend", "holiday"].forEach((k) => { r[k] = Object.assign({}, DEFAULT_RANDOM[k], r[k] || {}); });
  if (!Array.isArray(r.days) || r.days.length !== 7) r.days = DEFAULT_RANDOM.days.slice();
  if (!Array.isArray(r.kinds) || !r.kinds.length) r.kinds = DEFAULT_RANDOM.kinds.slice();
  delete r.start;
  delete r.end;
  return r;
}

export function isStandalone() {
  return window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
}

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function permission() {
  return "Notification" in window ? Notification.permission : "unsupported";
}

export function getPushState() {
  const s = getJSON(KEYS.push, null);
  return s && typeof s === "object" ? s : { enabled: false, endpoint: null, weekly: Object.assign({}, DEFAULT_WEEKLY) };
}

function savePushState(s) {
  setJSON(KEYS.push, s);
}

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function api(path, body) {
  const res = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) {
    throw new Error((data && data.error) || ("The server said " + res.status + "."));
  }
  return data;
}

function serverSettings(state) {
  return {
    dayAhead: dayAheadSettings(state), change: changeSettings(state),
    random: randomSettings(state), light: lightSettings(state),
    decks: enabledDeckIds(), exclude: exclusionLists(), conditionTags: choicesForServer(),
    lightHides: lightHidesForServer(Date.now())
  };
}

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
  ]);
}

/* What the phone reports, shown under Notifications so a failure can be read off the screen. */
export async function pushDiagnostics() {
  const ios = (navigator.userAgent.match(/OS (\d+)_(\d+)/) || []).slice(1).join(".");
  let sw = "none";
  try {
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) sw = reg.active ? "active" : reg.installing ? "installing" : reg.waiting ? "waiting" : "registered";
    if (reg && reg.pushManager) {
      const sub = await reg.pushManager.getSubscription();
      sw += sub ? ", subscribed" : ", not subscribed";
    }
  } catch (e) {
    sw = "error: " + (e.message || e);
  }
  return [
    "Home Screen app: " + (isStandalone() ? "yes" : "no"),
    "iOS: " + (ios || "n/a"),
    "push support: " + (isSupported() ? "yes" : "no"),
    "permission: " + permission(),
    "service worker: " + sw,
    "app: " + location.host
  ].join(" · ");
}

/* Must be called from a tap (iOS only shows the prompt after a user gesture).
   onStep(text) reports progress. Every error says which step failed. */
export async function enablePush(onStep) {
  const step = onStep || function () {};
  step("Step 1 of 4: asking iOS for permission…");
  const result = await Notification.requestPermission();
  if (result !== "granted") {
    throw new Error(result === "denied"
      ? "Step 1 failed: notifications are blocked. iPhone Settings > Notifications > from.the.hide > Allow Notifications."
      : "Step 1 failed: permission wasn't given (" + result + "). Tap ENABLE again and choose Allow.");
  }
  step("Step 2 of 4: waiting for the service worker…");
  const reg = await withTimeout(navigator.serviceWorker.ready, 10000,
    "Step 2 failed: the service worker isn't running. Close the app fully (swipe it away), open it again, and retry.");
  step("Step 3 of 4: fetching the server key…");
  let keyData;
  try {
    keyData = await withTimeout(api("vapid-public-key"), 10000, "timed out");
  } catch (e) {
    throw new Error("Step 3 failed: couldn't reach the server (" + e.message + "). Check the connection.");
  }
  step("Step 4 of 4: subscribing with Apple…");
  let sub;
  try {
    sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await withTimeout(reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.key)
      }), 20000, "timed out");
    }
  } catch (e) {
    throw new Error("Step 4 failed: Apple's push service said: " + (e.name ? e.name + ": " : "") + (e.message || e));
  }
  const state = getPushState();
  state.enabled = true;
  state.endpoint = sub.endpoint;
  try {
    await api("subscribe", { subscription: sub.toJSON(), settings: serverSettings(state) });
  } catch (e) {
    throw new Error("Step 4 failed: the server didn't save the subscription (" + e.message + ").");
  }
  savePushState(state);
  return state;
}

/* patch: { dayAhead?, change?, random?, light? } */
export async function saveNotifSettings(patch) {
  const state = getPushState();
  if (patch.dayAhead) state.dayAhead = Object.assign(dayAheadSettings(state), patch.dayAhead);
  if (patch.change) state.change = Object.assign(changeSettings(state), patch.change);
  if (patch.random) state.random = Object.assign(randomSettings(state), patch.random);
  if (patch.light) state.light = Object.assign(lightSettings(state), patch.light);
  savePushState(state);
  if (state.enabled && state.endpoint) {
    await api("settings", { endpoint: state.endpoint, settings: serverSettings(state) });
  }
  return state;
}

/* Called when decks, retired prompts, DOESN'T FIT pairs or condition tags change, so notifications draw the same way. */
export function syncDecks() {
  const state = getPushState();
  if (!state.enabled || !state.endpoint) return;
  api("settings", { endpoint: state.endpoint, settings: serverSettings(state) }).then(() => {
    const s = getPushState();
    s.lightSyncedAt = Date.now();
    savePushState(s);
  }).catch(() => {});
}

/* light windows are worked out on the phone for 8 days: send them again when the app
   opens and the last copy is over this old, so the server's stay current */
export const LIGHT_RESYNC_MS = 6 * 60 * 60 * 1000;
export function syncLightIfDue(hasSetUpHides) {
  const state = getPushState();
  if (!state.enabled || !state.endpoint || !hasSetUpHides) return false;
  if (state.lightSyncedAt && Date.now() - state.lightSyncedAt < LIGHT_RESYNC_MS) return false;
  syncDecks();
  return true;
}

/* kind: undefined (one of the random kinds) or "light" (the next LIGHT WINDOW) */
export async function sendTest(kind) {
  const state = getPushState();
  if (!state.endpoint) throw new Error("Notifications are not on.");
  if (kind === "light") await api("settings", { endpoint: state.endpoint, settings: serverSettings(state) });
  return api("test", { endpoint: state.endpoint, kind: kind || null });
}

export async function disablePush() {
  const state = getPushState();
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch (e) { /* carry on: the server copy is what matters */ }
  if (state.endpoint) {
    try { await api("unsubscribe", { endpoint: state.endpoint }); } catch (e) { /* offline: server drops it on the next 410 */ }
  }
  state.enabled = false;
  state.endpoint = null;
  savePushState(state);
  return state;
}

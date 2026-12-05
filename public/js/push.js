/* Web Push, client side. The server (Cloudflare Worker, worker/index.js)
   keeps the subscription and settings and sends the weekly reminder and the
   random ones through the day.
   Everything else in the app works offline; this part needs a connection. */

import { KEYS, getJSON, setJSON } from "./store.js";
import { enabledDeckIds } from "./decks.js";

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const DEFAULT_WEEKLY = { enabled: true, day: 6, time: "08:30" };
/* Same defaults as the server (worker/index.js DEFAULT_RANDOM). */
export const DEFAULT_RANDOM = { enabled: true, min: 1, max: 3, start: "09:00", end: "19:00", kinds: ["pair", "colour"] };

export function weeklySettings(state) {
  return Object.assign({}, DEFAULT_WEEKLY, (state && state.weekly) || {});
}

export function randomSettings(state) {
  const r = Object.assign({}, DEFAULT_RANDOM, (state && state.random) || {});
  r.kinds = (r.kinds || DEFAULT_RANDOM.kinds).slice();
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
  return { weekly: weeklySettings(state), random: randomSettings(state), decks: enabledDeckIds() };
}

/* Must be called from a tap (iOS only shows the prompt after a user gesture). */
export async function enablePush() {
  const result = await Notification.requestPermission();
  if (result !== "granted") {
    throw new Error(result === "denied"
      ? "Notifications are blocked. Allow them in iOS Settings > Notifications > from.the.hide."
      : "Notifications were not allowed.");
  }
  const reg = await navigator.serviceWorker.ready;
  const keyData = await api("vapid-public-key");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.key)
    });
  }
  const state = getPushState();
  state.enabled = true;
  state.endpoint = sub.endpoint;
  state.weekly = state.weekly || Object.assign({}, DEFAULT_WEEKLY);
  await api("subscribe", { subscription: sub.toJSON(), settings: serverSettings(state) });
  savePushState(state);
  return state;
}

/* patch: { weekly?, random? } */
export async function saveNotifSettings(patch) {
  const state = getPushState();
  if (patch.weekly) state.weekly = Object.assign(weeklySettings(state), patch.weekly);
  if (patch.random) state.random = Object.assign(randomSettings(state), patch.random);
  savePushState(state);
  if (state.enabled && state.endpoint) {
    await api("settings", { endpoint: state.endpoint, settings: serverSettings(state) });
  }
  return state;
}

/* Called when decks change, so notifications draw from the same decks. */
export function syncDecks() {
  const state = getPushState();
  if (!state.enabled || !state.endpoint) return;
  api("settings", { endpoint: state.endpoint, settings: serverSettings(state) }).catch(() => {});
}

export async function sendTest() {
  const state = getPushState();
  if (!state.endpoint) throw new Error("Notifications are not on.");
  return api("test", { endpoint: state.endpoint });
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

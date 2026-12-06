/* The hourly forecast on the phone: fetched from Open-Meteo (no key, CORS allowed),
   kept in fth-weather, and used from the cache when it can't update.
   Only a cache: left out of backups. */

import { KEYS, getJSON, setJSON, emit } from "./store.js";
import { weatherUrl, slimWeather } from "./conditions.js";

/* fetch again when the cache is older than this */
export const WEATHER_REFRESH_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12000;

let state = { lastTryAt: 0, failed: false, busy: false };

export function getWeather() {
  const w = getJSON(KEYS.weather, null);
  return w && Array.isArray(w.time) ? w : null;
}

/* { fetchedAt, failed } for the "updated 07:50" / "couldn't update" line */
export function weatherStatus() {
  const w = getWeather();
  return { fetchedAt: w ? w.fetchedAt : 0, failed: state.failed, busy: state.busy };
}

export async function refreshWeather(force) {
  const w = getWeather();
  if (state.busy) return;
  if (!force && w && Date.now() - w.fetchedAt < WEATHER_REFRESH_MS) return;
  state.busy = true;
  state.lastTryAt = Date.now();
  try {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
    const res = await fetch(weatherUrl(), { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
    if (timer) clearTimeout(timer);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const slim = slimWeather(await res.json(), Date.now());
    if (!slim) throw new Error("not a forecast");
    setJSON(KEYS.weather, slim);
    state.failed = false;
  } catch (e) {
    state.failed = true;
  }
  state.busy = false;
  emit("weather-changed");
}

export function initWeather() {
  refreshWeather(false);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshWeather(false);
  });
}

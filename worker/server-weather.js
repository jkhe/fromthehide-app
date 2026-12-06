/* The hourly forecast on the server: the same Open-Meteo request the phone makes,
   kept in KV and fetched again at most once an hour (every 15 minutes while it fails). */

import { weatherUrl, slimWeather } from "../public/js/conditions.js";

export const WEATHER_KEY = "weather";
export const WEATHER_REFRESH_MS = 60 * 60 * 1000;
export const WEATHER_RETRY_MS = 15 * 60 * 1000;
/* an older forecast is still used while a new one can't be had, up to this age */
export const WEATHER_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export async function serverWeather(env, nowMs, fetchFn) {
  let cached = null;
  try { cached = JSON.parse(await env.FTH_KV.get(WEATHER_KEY)) || null; } catch (e) { cached = null; }
  const w = cached && cached.weather;
  const usable = w && nowMs - w.fetchedAt < WEATHER_MAX_AGE_MS ? w : null;
  if (w && nowMs - w.fetchedAt < WEATHER_REFRESH_MS) return w;
  if (cached && cached.failedAt && nowMs - cached.failedAt < WEATHER_RETRY_MS) return usable;
  try {
    const res = await (fetchFn || fetch)(weatherUrl(), { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error("forecast " + res.status);
    const fresh = slimWeather(await res.json(), nowMs);
    if (!fresh) throw new Error("forecast empty");
    await env.FTH_KV.put(WEATHER_KEY, JSON.stringify({ weather: fresh }));
    return fresh;
  } catch (e) {
    await env.FTH_KV.put(WEATHER_KEY, JSON.stringify({ weather: w || null, failedAt: nowMs }));
    return usable;
  }
}

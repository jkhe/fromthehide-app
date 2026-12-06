/* The light tracker's data on the phone (no screens here).
   A set-up hide carries, in fth-hides:
     light: { target: { label, bearing, distance, kind, facing, width }, obs: [{ at, sun }] }
   with its position in the hide's own lat/lon. Building outlines are in buildings.js. */

import { KEYS, getArray, setJSON, emit } from "./store.js";
import { cleanTarget, dayWindows, windowsForServer, windowWeather, sunWords, edgeWords, confidenceWords } from "./light-geom.js";
import { buildingsFor } from "./buildings.js";
import { londonParts, addDays } from "./conditions.js";

/* light windows go to the server for today and this many days after */
export const SERVER_DAYS = 8;

export function getHides() {
  return getArray(KEYS.hides);
}

export function findHide(id) {
  return getHides().find((h) => h && h.id === id) || null;
}

export function hasPosition(h) {
  return !!h && typeof h.lat === "number" && typeof h.lon === "number";
}

export function isSetUp(h) {
  return hasPosition(h) && !!h.light && !!cleanTarget(h.light.target);
}

export function setUpHides() {
  return getHides().filter(isSetUp);
}

/* change one hide and save; everything showing hides reloads */
export function updateHide(id, fn) {
  const list = getHides();
  const h = list.find((x) => x && x.id === id);
  if (!h) return null;
  fn(h);
  setJSON(KEYS.hides, list);
  emit("locations-reload");
  emit("light-changed", id);
  return h;
}

export function setTarget(id, patch) {
  return updateHide(id, (h) => {
    const light = h.light && typeof h.light === "object" ? h.light : { obs: [] };
    light.target = Object.assign({}, light.target || {}, patch);
    if (!Array.isArray(light.obs)) light.obs = [];
    h.light = light;
  });
}

export function setPosition(id, lat, lon) {
  return updateHide(id, (h) => { h.lat = lat; h.lon = lon; });
}

export function addObservation(id, sun, at) {
  const h = updateHide(id, (x) => {
    if (!x.light) return;
    x.light.obs = (Array.isArray(x.light.obs) ? x.light.obs : []).concat([{ at: at || Date.now(), sun: !!sun }]);
  });
  emit("light-correction");
  return h;
}

export function removeObservation(id, at) {
  return updateHide(id, (h) => {
    if (h.light && Array.isArray(h.light.obs)) h.light.obs = h.light.obs.filter((o) => o.at !== at);
  });
}

export function clearLight(id) {
  return updateHide(id, (h) => { delete h.light; });
}

/* today's windows in words, for the hide page and CONDITIONS > HIDES TODAY */
export function windowsInWords(h, dateKey, weather) {
  const buildings = buildingsFor(h);
  const w = dayWindows(h, buildings, dateKey);
  const target = cleanTarget(h.light.target);
  const point = { lat: h.lat, lon: h.lon };
  const lines = [];
  w.edge.forEach((e) => lines.push({ from: e.from, kind: "edge", text: edgeWords(e, target, windowWeather(weather, e, point)) }));
  w.sun.forEach((s) => lines.push({ from: s.from, kind: "sun", text: sunWords(s, target, windowWeather(weather, s, point)) }));
  lines.sort((a, b) => a.from - b.from);
  return { lines: lines, windows: w, confidence: confidenceWords(!!(buildings && buildings.length), w.corr) };
}

/* for the server: only positions, targets, your observations and the windows worked out here.
   No names, notes, photos or logs. */
export function lightHidesForServer(now) {
  const today = londonParts(now || Date.now()).dateKey;
  return setUpHides().slice(0, 5).map((h) => ({
    id: h.id,
    lat: h.lat,
    lon: h.lon,
    target: cleanTarget(h.light.target),
    obs: (h.light.obs || []).slice(-200).map((o) => ({ at: o.at, sun: !!o.sun })),
    windows: windowsForServer(h, buildingsFor(h), today, SERVER_DAYS),
    computedAt: now || Date.now(),
    from: today,
    until: addDays(today, SERVER_DAYS - 1)
  }));
}

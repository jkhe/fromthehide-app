/* Building outlines and heights near a hide, from OpenStreetMap through the Overpass API.
   Fetched once per hide (REFRESH fetches again), kept in fth-buildings on this phone:
   { hideId: { fetchedAt, lat, lon, buildings: [{ h, src, pts }], counts } }
   Only a cache: not in backups. OSM data (c) OpenStreetMap contributors, ODbL. */

import { KEYS, getObject, setJSON, emit } from "./store.js";
import { parseOverpass, toLocal, BUILDING_RADIUS_M } from "./light-geom.js";
import { distanceM } from "./photos.js";

/* Tried in order. private.coffee welcomes any project; the main server is a fallback,
   used at most once per hide and only when you tap. */
export const OVERPASS_ENDPOINTS = [
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass-api.de/api/interpreter"
];
const FETCH_TIMEOUT_MS = 40000;
/* if the hide has moved further than this from where the buildings were fetched, fetch again */
export const BUILDINGS_STALE_M = 40;

export function overpassQuery(lat, lon) {
  const at = BUILDING_RADIUS_M + "," + lat.toFixed(6) + "," + lon.toFixed(6);
  return "[out:json][timeout:30];(way[\"building\"](around:" + at + ");relation[\"building\"][\"type\"=\"multipolygon\"](around:" + at + "););out geom tags;";
}

function cache() {
  return getObject(KEYS.buildings);
}

export function buildingsEntry(hide) {
  const e = hide && cache()[hide.id];
  return e && Array.isArray(e.buildings) ? e : null;
}

export function isStale(hide, entry) {
  if (!entry || typeof hide.lat !== "number") return false;
  return distanceM(hide.lat, hide.lon, entry.lat, entry.lon) > BUILDINGS_STALE_M;
}

/* buildings in metres around the hide's current position (shifted if the hide moved a little) */
export function buildingsFor(hide) {
  const e = buildingsEntry(hide);
  if (!e || typeof hide.lat !== "number") return null;
  const shift = toLocal({ lat: hide.lat, lon: hide.lon }, e.lat, e.lon);
  if (Math.abs(shift.x) < 0.05 && Math.abs(shift.y) < 0.05) return e.buildings;
  return e.buildings.map((b) => ({ h: b.h, src: b.src, pts: b.pts.map(([x, y]) => [x + shift.x, y + shift.y]) }));
}

async function post(url, query) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "data=" + encodeURIComponent(query),
      signal: ctrl ? ctrl.signal : undefined
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const text = await res.text();
    try { return JSON.parse(text); } catch (e) { throw new Error("busy"); }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* fetch, parse, store; returns the entry. Throws with a plain message if every server fails. */
export async function fetchBuildings(hide) {
  if (typeof hide.lat !== "number") throw new Error("Set the hide's position first.");
  const query = overpassQuery(hide.lat, hide.lon);
  let json = null;
  for (const url of OVERPASS_ENDPOINTS) {
    try { json = await post(url, query); break; } catch (e) { json = null; }
  }
  if (!json || !Array.isArray(json.elements)) throw new Error("Couldn't get the buildings just now. Try REFRESH later.");
  const parsed = parseOverpass(json, { lat: hide.lat, lon: hide.lon });
  const all = cache();
  all[hide.id] = { fetchedAt: Date.now(), lat: hide.lat, lon: hide.lon, buildings: parsed.buildings, counts: parsed.counts };
  setJSON(KEYS.buildings, all);
  emit("buildings-changed", hide.id);
  return all[hide.id];
}

export function forgetBuildings(hideId) {
  const all = cache();
  delete all[hideId];
  setJSON(KEYS.buildings, all);
}

/* "212 buildings within 200 m. 180 had no height recorded: 40 from floors x 3 m, 140 at 9 m." */
export function buildingsWords(entry) {
  if (!entry) return "";
  const c = entry.counts || {};
  const noHeight = (c.floors || 0) + (c.none || 0);
  let s = (c.total || 0) + " building" + (c.total === 1 ? "" : "s") + " within " + BUILDING_RADIUS_M + " m.";
  if (noHeight) {
    s += " " + noHeight + " had no height recorded";
    const parts = [];
    if (c.floors) parts.push(c.floors + " from floors x 3 m");
    if (c.none) parts.push(c.none + " at 9 m");
    s += parts.length ? ": " + parts.join(", ") + "." : ".";
  } else if (c.total) {
    s += " Every one had a height recorded.";
  }
  return s;
}

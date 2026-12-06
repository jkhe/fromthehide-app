/* LIGHT TRACKER geometry: when direct sun, or a shadow edge, falls on the surface you
   watch from a hide. Pure functions, shared by the app (which does the full work) and
   the server (which only uses sun and surface, when the phone hasn't sent windows).

   Three layers:
   1. SUN AND SURFACE (always, offline): the sun's position and which way the target
      faces. Can the sun reach it at all, and does it come in low across it (raking)?
   2. BUILDINGS (fetched once per hide, cached): OpenStreetMap outlines and heights within
      about 200 m. Every 5 minutes from sunrise to sunset, is the sun blocked from each of
      TARGET_POINTS points along the target, and from where you stand? Approximate.
   3. WHAT YOU SAW: SUN ON IT NOW / NO SUN ON IT NOW, stored with the time. When the
      prediction disagreed, the height of the buildings in that direction of the sun is
      raised or lowered just enough to agree (with no buildings, a "skyline" height in
      that direction is used instead). See README.

   Local coordinates: metres east (x) and north (y) of the hide, z up. Bearings and
   azimuths: degrees clockwise from north. */

import { sunPosition, sunDay, hourStarts, hourConditions, hhmm, dayName, londonParts } from "./conditions.js";

/* ---------- named constants ---------- */
export const BUILDING_RADIUS_M = 200;      /* buildings fetched within this distance of the hide */
export const DEFAULT_BUILDING_HEIGHT_M = 9; /* no height and no floors recorded */
export const FLOOR_HEIGHT_M = 3;           /* building:levels x 3 m when there is no height */
export const TARGET_POINTS = 12;           /* points checked along the target */
export const DEFAULT_TARGET_WIDTH_M = 8;   /* how wide the target is, unless you say */
export const TARGET_POINT_HEIGHT_M = 1.5;  /* a wall is checked at about head height of passers-by */
export const WALL_OFFSET_M = 0.3;          /* points sit just in front of the wall */
export const EYE_HEIGHT_M = 1.6;           /* where you stand */
export const RAKING_DEG = 25;              /* raking: the sun within 25 degrees of the surface */
export const MIN_SUN_ALT_DEG = 0;          /* below this the sun lights nothing */
export const STEP_MIN = 5;                 /* checked every 5 minutes */
export const MIN_WINDOW_MIN = 10;          /* shorter windows are left out */
export const SUN_ON_MIN_SHARE = 0.5;       /* sun on the target: at least half its points lit */
export const EDGE_END_SHARE = 0.25;        /* a shadow edge must sit inside the middle half of the target */
export const BUCKET_DEG = 10;              /* corrections apply to the sun's direction, in 10-degree slices */
export const CORRECTION_MARGIN_M = 0.5;    /* corrected heights clear (or block) the sun by this much */
export const CORRECTION_MARGIN_DEG = 1;    /* the same for the skyline without buildings */

const RAD = Math.PI / 180;
const MIN_MS = 60000;

/* ---------- local coordinates ---------- */

export function toLocal(origin, lat, lon) {
  return {
    x: (lon - origin.lon) * Math.cos(origin.lat * RAD) * 111320,
    y: (lat - origin.lat) * 110540
  };
}

export function fromLocal(origin, x, y) {
  return {
    lat: origin.lat + y / 110540,
    lon: origin.lon + x / (Math.cos(origin.lat * RAD) * 111320)
  };
}

const dirOf = (deg) => ({ x: Math.sin(deg * RAD), y: Math.cos(deg * RAD) });
export const norm360 = (d) => ((d % 360) + 360) % 360;

export function compassWord(deg) {
  const words = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return words[Math.round(norm360(deg) / 45) % 8];
}

/* ---------- the target ---------- */

/* target = { label, bearing (from you to it), distance, kind: "wall"|"ground", facing?, width? }
   A wall faces you unless you say otherwise. */
export function cleanTarget(t) {
  if (!t || typeof t.bearing !== "number" || typeof t.distance !== "number") return null;
  const kind = t.kind === "ground" ? "ground" : "wall";
  return {
    label: typeof t.label === "string" ? t.label.trim().slice(0, 60) : "",
    bearing: norm360(t.bearing),
    distance: Math.max(1, Math.min(BUILDING_RADIUS_M, t.distance)),
    kind: kind,
    facing: kind === "wall" ? norm360(typeof t.facing === "number" ? t.facing : t.bearing + 180) : null,
    width: Math.max(1, Math.min(100, typeof t.width === "number" ? t.width : DEFAULT_TARGET_WIDTH_M))
  };
}

export function theTarget(t) {
  if (t && t.label) return /^the /i.test(t.label) ? t.label : "the " + t.label;
  return t && t.kind === "ground" ? "the ground" : "the wall";
}

/* the points checked along the target, left to right as you look at it */
export function targetPoints(target) {
  const t = cleanTarget(target);
  const b = dirOf(t.bearing);
  const centre = { x: b.x * t.distance, y: b.y * t.distance };
  const right = dirOf(t.bearing + 90);
  let along, normal = null, z;
  if (t.kind === "wall") {
    normal = dirOf(t.facing);
    along = dirOf(t.facing + 90);
    if (along.x * right.x + along.y * right.y < 0) along = { x: -along.x, y: -along.y };
    z = TARGET_POINT_HEIGHT_M;
  } else {
    along = right;
    z = 0.05;
  }
  const pts = [];
  for (let i = 0; i < TARGET_POINTS; i++) {
    const s = (i / (TARGET_POINTS - 1) - 0.5) * t.width;
    pts.push({
      x: centre.x + along.x * s + (normal ? normal.x * WALL_OFFSET_M : 0),
      y: centre.y + along.y * s + (normal ? normal.y * WALL_OFFSET_M : 0),
      z: z
    });
  }
  return { points: pts, centre: { x: centre.x + (normal ? normal.x * WALL_OFFSET_M : 0), y: centre.y + (normal ? normal.y * WALL_OFFSET_M : 0), z: z } };
}

/* ---------- layer 1: sun and surface ---------- */

/* { reach, angle (degrees between the sun and the surface), raking } */
export function sunOnSurface(target, az, alt) {
  const t = cleanTarget(target);
  if (alt <= MIN_SUN_ALT_DEG) return { reach: false, angle: 0, raking: false };
  let s;
  if (t.kind === "ground") s = Math.sin(alt * RAD);
  else s = Math.cos(alt * RAD) * Math.cos((az - t.facing) * RAD);
  if (s <= 0) return { reach: false, angle: 0, raking: false };
  const angle = Math.asin(Math.min(1, s)) / RAD;
  return { reach: true, angle: angle, raking: angle < RAKING_DEG };
}

/* ---------- layer 2: buildings ---------- */

/* height from OSM tags: { h, source: "height"|"floors"|"default" } */
export function buildingHeight(tags) {
  const tg = tags || {};
  const num = (v) => {
    if (typeof v !== "string" && typeof v !== "number") return NaN;
    const m = String(v).replace(",", ".").match(/-?\d+(\.\d+)?/);
    if (!m) return NaN;
    let n = parseFloat(m[0]);
    if (/ft|'/.test(String(v))) n *= 0.3048;
    return n;
  };
  const h = num(tg.height);
  if (h > 0) return { h: h, source: "height" };
  const lv = num(tg["building:levels"]);
  if (lv > 0) return { h: lv * FLOOR_HEIGHT_M, source: "floors" };
  return { h: DEFAULT_BUILDING_HEIGHT_M, source: "default" };
}

/* An Overpass JSON answer ("out geom tags") to compact buildings in local metres:
   [{ h, src, pts: [[x, y], ...] }] (outer rings only), and counts. */
export function parseOverpass(json, origin) {
  const out = [];
  const counts = { total: 0, height: 0, floors: 0, none: 0 };
  const els = (json && json.elements) || [];
  const ring = (geom) => (geom || []).map((g) => {
    const p = toLocal(origin, g.lat, g.lon);
    return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
  });
  els.forEach((e) => {
    const height = buildingHeight(e.tags);
    let rings = [];
    if (e.type === "way" && Array.isArray(e.geometry)) rings = [ring(e.geometry)];
    else if (e.type === "relation" && Array.isArray(e.members)) {
      rings = e.members.filter((m) => m.role === "outer" && Array.isArray(m.geometry)).map((m) => ring(m.geometry));
    }
    rings = rings.filter((r) => r.length >= 3);
    if (!rings.length) return;
    counts.total++;
    if (height.source === "height") counts.height++;
    else if (height.source === "floors") counts.floors++;
    else counts.none++;
    rings.forEach((r) => out.push({ h: Math.round(height.h * 10) / 10, src: height.source, pts: r }));
  });
  return { buildings: out, counts: counts };
}

function insidePoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* distance along the ray from (px, py) in direction d to where it first meets the outline, or Infinity */
function rayEntry(pts, px, py, dx, dy) {
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j][0], ay = pts[j][1], bx = pts[i][0], by = pts[i][1];
    const ex = bx - ax, ey = by - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((ax - px) * ey - (ay - py) * ex) / den;
    const u = ((ax - px) * dy - (ay - py) * dx) / den;
    if (t > 0.05 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}

/* per point: which buildings could ever block it, with their direction range and nearest distance */
export function prepareBuildings(buildings, point) {
  const out = [];
  (buildings || []).forEach((b, index) => {
    if (insidePoly(b.pts, point.x, point.y)) return; /* the point is in or on this building */
    let minD = Infinity;
    const angs = [];
    b.pts.forEach(([x, y]) => {
      const dx = x - point.x, dy = y - point.y;
      const d = Math.hypot(dx, dy);
      if (d < minD) minD = d;
      angs.push(norm360(Math.atan2(dx, dy) / RAD));
    });
    /* edges can pass closer than vertices */
    for (let i = 0, j = b.pts.length - 1; i < b.pts.length; j = i++) {
      const ax = b.pts[j][0] - point.x, ay = b.pts[j][1] - point.y, ex = b.pts[i][0] - b.pts[j][0], ey = b.pts[i][1] - b.pts[j][1];
      const l2 = ex * ex + ey * ey;
      if (!l2) continue;
      const u = Math.max(0, Math.min(1, -(ax * ex + ay * ey) / l2));
      minD = Math.min(minD, Math.hypot(ax + u * ex, ay + u * ey));
    }
    angs.sort((a, c) => a - c);
    let gapAt = 0, gap = -1;
    for (let i = 0; i < angs.length; i++) {
      const next = i === angs.length - 1 ? angs[0] + 360 : angs[i + 1];
      if (next - angs[i] > gap) { gap = next - angs[i]; gapAt = i; }
    }
    const from = angs[(gapAt + 1) % angs.length];
    const span = 360 - gap;
    out.push({ index: index, b: b, from: from, span: span, minD: Math.max(minD, 0.1) });
  });
  return out;
}

function inArc(az, from, span) {
  return norm360(az - from) <= span + 0.5;
}

export function bucketOf(az) {
  return Math.floor(norm360(az) / BUCKET_DEG);
}

/* the first building the sun's ray meets from this point: { prep, t } or null (ignoring heights) */
function firstAlongRay(prepared, point, az) {
  const d = dirOf(az);
  let best = null;
  prepared.forEach((p) => {
    if (!inArc(az, p.from, p.span)) return;
    const t = rayEntry(p.b.pts, point.x, point.y, d.x, d.y);
    if (t < Infinity && (!best || t < best.t)) best = { prep: p, t: t };
  });
  return best;
}

/* Is the sun blocked from this point by a building? corr = { dh: { bucket: metres } } */
export function blockedByBuildings(prepared, point, az, alt, corr) {
  if (alt <= MIN_SUN_ALT_DEG) return true;
  const tanAlt = Math.tan(alt * RAD);
  const dh = (corr && corr.dh && corr.dh[bucketOf(az)]) || 0;
  const d = dirOf(az);
  for (const p of prepared) {
    const H = p.b.h + dh;
    if (H <= point.z) continue;
    if (Math.atan2(H - point.z, p.minD) / RAD < alt) continue;
    if (!inArc(az, p.from, p.span)) continue;
    const t = rayEntry(p.b.pts, point.x, point.y, d.x, d.y);
    if (t < Infinity && point.z + t * tanAlt < H) return true;
  }
  return false;
}

/* ---------- layer 3: what you saw ---------- */

/* obs = [{ at, sun: true|false }]. Returns { dh: { bucket: metres }, skyline: { bucket: degrees },
   used: n (observations that changed something), unexplained: n } */
export function corrections(hide, buildings) {
  const target = cleanTarget(hide && hide.light && hide.light.target);
  const obs = ((hide && hide.light && hide.light.obs) || []).slice().sort((a, b) => a.at - b.at);
  const corr = { dh: {}, skyline: {}, used: 0, unexplained: 0 };
  if (!target || !obs.length || typeof hide.lat !== "number") return corr;
  const origin = { lat: hide.lat, lon: hide.lon };
  const centre = targetPoints(target).centre;
  const prepared = buildings && buildings.length ? prepareBuildings(buildings, centre) : null;
  obs.forEach((o) => {
    const pos = sunPosition(o.at, origin);
    const az = pos.azimuth, alt = pos.altitude;
    const surface = sunOnSurface(target, az, alt);
    const bucket = bucketOf(az);
    const predicted = predictAt(target, centre, prepared, az, alt, corr);
    if (predicted === o.sun) return;
    if (!surface.reach) { corr.unexplained++; return; } /* the sun can't reach that face at all: check its direction */
    const hit = prepared ? firstAlongRay(prepared, centre, az) : null;
    if (hit) {
      const atRay = centre.z + hit.t * Math.tan(alt * RAD);
      const cur = corr.dh[bucket] || 0;
      if (!o.sun) corr.dh[bucket] = Math.max(cur, atRay + CORRECTION_MARGIN_M - hit.prep.b.h);
      else corr.dh[bucket] = Math.min(cur, atRay - CORRECTION_MARGIN_M - hit.prep.b.h);
      const skyNow = corr.skyline[bucket];
      if (o.sun && typeof skyNow === "number" && alt <= skyNow) corr.skyline[bucket] = alt - CORRECTION_MARGIN_DEG;
    } else {
      const sky = corr.skyline[bucket];
      if (!o.sun) corr.skyline[bucket] = Math.max(typeof sky === "number" ? sky : -90, alt + CORRECTION_MARGIN_DEG);
      else corr.skyline[bucket] = alt - CORRECTION_MARGIN_DEG;
    }
    corr.used++;
  });
  return corr;
}

function skylineBlocks(corr, az, alt) {
  const sky = corr && corr.skyline && corr.skyline[bucketOf(az)];
  return typeof sky === "number" && alt <= sky;
}

/* predicted sun at the target centre */
function predictAt(target, centre, prepared, az, alt, corr) {
  if (!sunOnSurface(target, az, alt).reach) return false;
  if (skylineBlocks(corr, az, alt)) return false;
  if (prepared && blockedByBuildings(prepared, centre, az, alt, corr)) return false;
  return true;
}

/* What you'd see now: { sun, surface, litShare } (for the hide page) */
export function predictNow(hide, buildings, ms) {
  const target = cleanTarget(hide.light.target);
  const origin = { lat: hide.lat, lon: hide.lon };
  const corr = corrections(hide, buildings);
  const pos = sunPosition(ms, origin);
  const s = sampleAt(target, buildings && buildings.length ? prepareAll(target, buildings) : null, corr, pos.azimuth, pos.altitude);
  return s;
}

function prepareAll(target, buildings) {
  const tp = targetPoints(target);
  return {
    points: tp.points,
    perPoint: tp.points.map((p) => prepareBuildings(buildings, p)),
    me: prepareBuildings(buildings, { x: 0, y: 0, z: EYE_HEIGHT_M })
  };
}

/* one moment: which points are lit, and you */
function sampleAt(target, prep, corr, az, alt) {
  const surface = sunOnSurface(target, az, alt);
  const sky = skylineBlocks(corr, az, alt);
  const lit = [];
  for (let i = 0; i < TARGET_POINTS; i++) {
    let on = surface.reach && !sky;
    if (on && prep) on = !blockedByBuildings(prep.perPoint[i], prep.points[i], az, alt, corr);
    lit.push(on);
  }
  let me = null;
  if (prep) me = alt > MIN_SUN_ALT_DEG && !blockedByBuildings(prep.me, { x: 0, y: 0, z: EYE_HEIGHT_M }, az, alt, corr);
  const n = lit.filter(Boolean).length;
  return { az: az, alt: alt, surface: surface, lit: lit, litShare: n / TARGET_POINTS, me: me, sun: n / TARGET_POINTS >= SUN_ON_MIN_SHARE };
}

/* a shadow edge: some points lit and some shaded, with a change from one to the other
   inside the middle of the target (not only near one end) */
export function edgeIn(lit) {
  const n = lit.length;
  const lo = Math.ceil(n * EDGE_END_SHARE), hi = n - lo;
  if (lit.every(Boolean) || !lit.some(Boolean)) return null;
  for (let i = lo; i <= hi; i++) {
    if (lit[i - 1] !== lit[i]) {
      const shaded = [];
      lit.forEach((on, k) => { if (!on) shaded.push(k); });
      return { at: i, shadeCentre: shaded.reduce((a, b) => a + b, 0) / shaded.length };
    }
  }
  return null;
}

/* ---------- windows ---------- */

/* Every 5 minutes from sunrise to sunset on a London day.
   hide: { lat, lon, light: { target, obs } }; buildings: compact list or null */
export function daySamples(hide, buildings, dateKey) {
  const target = cleanTarget(hide.light.target);
  const origin = { lat: hide.lat, lon: hide.lon };
  const day = sunDay(dateKey, origin);
  if (!day.sunrise || !day.sunset) return { day: day, samples: [] };
  const prep = buildings && buildings.length ? prepareAll(target, buildings) : null;
  const corr = corrections(hide, buildings);
  const samples = [];
  const start = Math.ceil(day.sunrise / (STEP_MIN * MIN_MS)) * STEP_MIN * MIN_MS;
  for (let t = start; t <= day.sunset; t += STEP_MIN * MIN_MS) {
    const pos = sunPosition(t, origin);
    const s = sampleAt(target, prep, corr, pos.azimuth, pos.altitude);
    s.t = t;
    s.edge = prep ? edgeIn(s.lit) : null;
    samples.push(s);
  }
  return { day: day, samples: samples, buildings: !!prep, corr: corr };
}

function runs(samples, test) {
  const out = [];
  let cur = null;
  samples.forEach((s) => {
    if (test(s)) {
      if (!cur) cur = { from: s.t, to: s.t + STEP_MIN * MIN_MS, samples: [] };
      cur.to = s.t + STEP_MIN * MIN_MS;
      cur.samples.push(s);
    } else if (cur) { out.push(cur); cur = null; }
  });
  if (cur) out.push(cur);
  return out.filter((r) => r.to - r.from >= MIN_WINDOW_MIN * MIN_MS);
}

/* { sun: [{ from, to, rakingFrom, rakingTo, rakingAll, me: "sun"|"shade"|"part"|null }],
     edge: [{ from, to, dir: "left to right"|"right to left"|"" }], day } */
export function dayWindows(hide, buildings, dateKey) {
  const d = daySamples(hide, buildings, dateKey);
  const sun = runs(d.samples, (s) => s.sun).map((r) => {
    const meKnown = r.samples.filter((s) => s.me !== null);
    const meShare = meKnown.length ? meKnown.filter((s) => s.me).length / meKnown.length : null;
    /* raking stretches inside the window */
    const raking = [];
    let cur = null;
    r.samples.forEach((s) => {
      if (s.surface.raking) {
        if (!cur) cur = { from: s.t, to: s.t + STEP_MIN * MIN_MS };
        cur.to = s.t + STEP_MIN * MIN_MS;
      } else if (cur) { raking.push(cur); cur = null; }
    });
    if (cur) raking.push(cur);
    return {
      kind: "sun",
      from: r.from, to: r.to,
      raking: raking,
      me: meShare === null ? null : meShare >= 0.8 ? "sun" : meShare <= 0.2 ? "shade" : "part"
    };
  });
  const edge = runs(d.samples, (s) => !!s.edge).map((r) => {
    const a = r.samples[0].edge.shadeCentre, b = r.samples[r.samples.length - 1].edge.shadeCentre;
    return { kind: "edge", from: r.from, to: r.to, dir: b - a > 0.5 ? "left to right" : a - b > 0.5 ? "right to left" : "" };
  });
  return { day: d.day, sun: sun, edge: edge, buildings: d.buildings, corr: d.corr };
}

/* ---------- with the weather ---------- */

/* "overcast" when every forecast hour the window touches is FLAT; "" if fine or unknown */
export function windowWeather(weather, w, point) {
  if (!weather) return "";
  const hours = [];
  for (let t = Math.floor(w.from / 3600000) * 3600000; t < w.to; t += 3600000) hours.push(hourConditions(weather, t, point));
  const known = hours.filter((c) => c.known && c.light && c.light !== "DARK");
  if (!known.length) return "";
  if (known.every((c) => c.light === "FLAT")) return "overcast";
  return "";
}

/* ---------- words ---------- */

function span(w) {
  return hhmm(w.from) + "-" + hhmm(w.to);
}

/* "15:10-15:45 sun on the wall, raking from 15:30. You in shade." */
export function sunWords(w, target, weatherNote) {
  let s = span(w) + " sun on " + theTarget(target);
  const rk = w.raking || [];
  if (rk.length === 1 && rk[0].from <= w.from && rk[0].to >= w.to) s += ", raking";
  else if (rk.length) {
    s += ", raking " + rk.map((r) => r.from <= w.from ? "until " + hhmm(r.to) : r.to >= w.to ? "from " + hhmm(r.from) : hhmm(r.from) + "-" + hhmm(r.to)).join(" and ");
  }
  s += ".";
  if (w.me === "sun") s += " You in sun.";
  else if (w.me === "shade") s += " You in shade.";
  else if (w.me === "part") s += " You in sun part of the time.";
  if (weatherNote === "overcast") s += " Would be lit, but forecast overcast.";
  return s;
}

/* "Shadow edge crossing the Krust wall 14:20-14:50, moving left to right." */
export function edgeWords(w, target, weatherNote) {
  let s = "Shadow edge crossing " + theTarget(target) + " " + span(w) + (w.dir ? ", moving " + w.dir : "") + ".";
  if (weatherNote === "overcast") s += " Would be there, but forecast overcast.";
  return s;
}

export function confidenceWords(hasBuildings, corr) {
  const parts = [];
  if (!hasBuildings) parts.push("Sun and surface only.");
  else parts.push("Sun, surface and buildings (heights approximate).");
  if (corr && corr.used) parts.push("Corrected from your observations (" + corr.used + ").");
  return parts.join(" ");
}

/* windows for the server: today and the next 7 days */
export function windowsForServer(hide, buildings, fromDateKey, days) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const dk = addDaysKey(fromDateKey, i);
    const w = dayWindows(hide, buildings, dk);
    w.edge.forEach((e) => out.push({ kind: "edge", from: e.from, to: e.to, dir: e.dir }));
    w.sun.forEach((s) => out.push({ kind: "sun", from: s.from, to: s.to }));
  }
  return out.sort((a, b) => a.from - b.from);
}

function addDaysKey(dateKey, n) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n, 12));
  return t.getUTCFullYear() + "-" + String(t.getUTCMonth() + 1).padStart(2, "0") + "-" + String(t.getUTCDate()).padStart(2, "0");
}

export { dayName, londonParts, hourStarts };

/* LIGHT WINDOW notifications on the server.
   The phone works out each set-up hide's windows (with buildings and your corrections)
   and sends them here with the hide's position, target and observations: nothing else.
   When the phone's windows don't cover today, the server works out sun-and-surface
   windows itself from the same position, target and observations. */

import { cleanTarget, dayWindows, theTarget } from "../public/js/light-geom.js";
import { hourConditions, londonParts, londonMidnight, addDays, hhmm, dayName } from "../public/js/conditions.js";

export const MAX_LIGHT_HIDES = 5;
export const MAX_OBS = 200;
export const MAX_WINDOWS = 200;
/* a window is announced when it starts within this many minutes */
export const LIGHT_LEAD_MIN = 60;
/* ...and only if the forecast for its first hour is one of these */
export const LIGHT_SEND_IF = ["SUN", "BROKEN"];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DIRS = ["left to right", "right to left", ""];
const HOUR_MS = 3600000;

function num(x) { return typeof x === "number" && isFinite(x); }

function cleanHide(h) {
  if (!h || typeof h.id !== "string" || !h.id || h.id.length > 60) return null;
  if (!num(h.lat) || !num(h.lon) || Math.abs(h.lat) > 90 || Math.abs(h.lon) > 180) return null;
  const target = cleanTarget(h.target && num(h.target.bearing) && num(h.target.distance) ? h.target : null);
  if (!target) return null;
  const obs = (Array.isArray(h.obs) ? h.obs : [])
    .filter((o) => o && num(o.at)).slice(-MAX_OBS).map((o) => ({ at: o.at, sun: o.sun === true }));
  const windows = (Array.isArray(h.windows) ? h.windows : [])
    .filter((w) => w && (w.kind === "sun" || w.kind === "edge") && num(w.from) && num(w.to) && w.to > w.from && w.to - w.from <= 18 * HOUR_MS)
    .slice(0, MAX_WINDOWS)
    .map((w) => w.kind === "edge"
      ? { kind: "edge", from: w.from, to: w.to, dir: DIRS.indexOf(w.dir) !== -1 ? w.dir : "" }
      : { kind: "sun", from: w.from, to: w.to });
  const covered = DATE_RE.test(h.from || "") && DATE_RE.test(h.until || "") && h.from <= h.until;
  return {
    id: h.id, lat: h.lat, lon: h.lon, target: target, obs: obs, windows: windows,
    computedAt: num(h.computedAt) ? h.computedAt : 0,
    from: covered ? h.from : null,
    until: covered ? h.until : null
  };
}

export function cleanLightHides(list) {
  return (Array.isArray(list) ? list : []).slice(0, 4 * MAX_LIGHT_HIDES).map(cleanHide).filter(Boolean).slice(0, MAX_LIGHT_HIDES);
}

export function cleanLight(l) {
  return { enabled: !(l && l.enabled === false) };
}

/* the windows of one London day for one hide: the phone's if they cover the day,
   otherwise sun and surface worked out here */
export function hideWindowsFor(hide, dateKey) {
  if (hide.from && hide.until && hide.from <= dateKey && dateKey <= hide.until) {
    const a = londonMidnight(dateKey), b = londonMidnight(addDays(dateKey, 1));
    return hide.windows.filter((w) => w.from >= a && w.from < b);
  }
  const d = dayWindows({ lat: hide.lat, lon: hide.lon, light: { target: hide.target, obs: hide.obs } }, null, dateKey);
  return d.sun.map((s) => ({ kind: "sun", from: s.from, to: s.to }))
    .concat(d.edge.map((e) => ({ kind: "edge", from: e.from, to: e.to, dir: e.dir })))
    .sort((x, y) => x.from - y.from);
}

/* the forecast light for the hour a window starts in */
export function windowLight(weather, hide, w) {
  if (!weather) return null;
  return hourConditions(weather, Math.floor(w.from / HOUR_MS) * HOUR_MS, { lat: hide.lat, lon: hide.lon }).light;
}

/* What to announce now, if anything: windows starting in the next LIGHT_LEAD_MIN minutes
   with sun or broken sun forecast, for hides not yet announced today. Shadow edges first. */
export function lightCandidate(hides, sentToday, weather, nowMs) {
  const today = londonParts(nowMs).dateKey;
  const found = [];
  hides.forEach((hide) => {
    if (sentToday.indexOf(hide.id) !== -1) return;
    hideWindowsFor(hide, today).forEach((w) => {
      if (w.from < nowMs || w.from - nowMs > LIGHT_LEAD_MIN * 60000) return;
      if (LIGHT_SEND_IF.indexOf(windowLight(weather, hide, w)) === -1) return;
      found.push({ hide: hide, w: w });
    });
  });
  found.sort((a, b) => (a.w.kind === "edge" ? 0 : 1) - (b.w.kind === "edge" ? 0 : 1) || a.w.from - b.w.from);
  return found[0] || null;
}

/* the next window from now in any hide, for TEST LIGHT WINDOW (weather not needed) */
export function nextLightWindow(hides, nowMs, days) {
  const today = londonParts(nowMs).dateKey;
  for (let i = 0; i < (days || 8); i++) {
    const dk = addDays(today, i);
    const found = [];
    hides.forEach((hide) => hideWindowsFor(hide, dk).forEach((w) => { if (w.to > nowMs) found.push({ hide: hide, w: w }); }));
    found.sort((a, b) => a.w.from - b.w.from || (a.w.kind === "edge" ? -1 : 1));
    if (found.length) return found[0];
  }
  return null;
}

/* "Shadow edge on the Krust wall 14:20-14:50." / "Sun on the Krust wall 14:20-15:40." */
export function lightBody(c, nowMs) {
  const what = c.w.kind === "edge" ? "Shadow edge on " : "Sun on ";
  const span = hhmm(c.w.from) + "-" + hhmm(c.w.to);
  const day = nowMs !== undefined && londonParts(c.w.from).dateKey !== londonParts(nowMs).dateKey
    ? dayName(londonParts(c.w.from).dateKey) + " " : "";
  return what + theTarget(c.hide.target) + " " + day + span + ".";
}

export function lightPayload(c, tag, nowMs) {
  return {
    title: "from.the.hide",
    body: lightBody(c, nowMs),
    url: "/?light=" + encodeURIComponent(c.hide.id),
    kind: "light",
    light: c.hide.id,
    tag: tag
  };
}

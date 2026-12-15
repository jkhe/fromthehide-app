/* CONDITIONS: what the light, the wet and the mist are doing, hour by hour.
   Pure functions, shared by the app (FIELD, the CONDITIONS view, the draw) and
   the server (notifications), so both always agree.

   Sun position comes from SunCalc (vendored, works offline). Weather comes from
   Open-Meteo's hourly forecast (see weather.js in the app, worker/index.js on the
   server); without it, LIGHT is still DARK or not from the sun alone, and LOW SUN
   is still known. */

import { getPosition, getTimes } from "./vendor/suncalc.js";

/* ---------- named constants (thresholds) ---------- */

/* where the forecast and the sun are worked out for: Brockley, south-east London */
export const WEATHER_POINT = { lat: 51.4613, lon: -0.0386 };

/* sun position: SunCalc gives geometric altitude; sunrise and sunset are at -0.833 degrees
   (refraction and the sun's radius), so "up" means above that */
export const SUN_UP_DEG = -0.833;
/* LOW SUN: the sun is up but at or below this many degrees. In London the midday sun is
   about 15 degrees in December and 62 in June, so in deep winter most of the day is low. */
export const LOW_SUN_DEG = 12;

/* LIGHT from how strong the forecast direct sun is (Open-Meteo direct_radiation, the hour's
   mean on flat ground) next to a clear sky with the sun at the same height, and from cloud
   cover; LIGHT is the duller of the two. Open-Meteo's sunshine_duration is not used: on grey
   winter days it can give a full hour of "sunshine" at 80% cloud and weak, hazy sun. */
export const SUN_MIN_BEAM = 0.5;       /* SUN: direct sun at least half a clear sky's */
export const BROKEN_MIN_BEAM = 0.25;   /* BROKEN: a quarter to a half; below that, FLAT */
/* Near the horizon the clear-sky figure is too small to compare with, so when the sun stays
   below this altitude for the whole hour, or there is too little daylight in the hour to
   judge, LIGHT comes from cloud cover alone */
export const BEAM_RELIABLE_ALT_DEG = 6;
export const MIN_DAYLIGHT_SECONDS = 600;
export const CLEAR_CLOUD_PCT = 30;     /* cloud cover up to 30%: SUN at most */
export const BROKEN_CLOUD_PCT = 75;    /* 30-75%: BROKEN at most; over 75%: FLAT */

/* WET */
export const RAIN_MIN_MM = 0.2;        /* RAIN: at least 0.2 mm in the hour, or a rain/drizzle/shower/snow code */
export const JUST_RAINED_HOURS = 2;    /* JUST RAINED: dry now, rain in the previous 2 hours */

/* MIST: visibility under 2 km, or a fog code */
export const MIST_VISIBILITY_M = 2000;
export const FOG_CODES = [45, 48];
export const PRECIP_CODES = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];

/* the forecast we ask for, and the variables (both the app and the worker use this) */
export const WEATHER_VARS = ["cloud_cover", "direct_radiation", "precipitation", "weather_code", "visibility"];
export function weatherUrl(point) {
  const p = point || WEATHER_POINT;
  return "https://api.open-meteo.com/v1/forecast?latitude=" + p.lat + "&longitude=" + p.lon +
    "&hourly=" + WEATHER_VARS.join(",") +
    "&timezone=Europe%2FLondon&timeformat=unixtime&past_days=1&forecast_days=7";
}

/* keep only what we use from an Open-Meteo response; null if it isn't one */
export function slimWeather(json, fetchedAt) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || !h.time.length) return null;
  const out = { fetchedAt: fetchedAt, time: h.time.map((t) => t * 1000) };
  WEATHER_VARS.forEach((k) => { out[k] = Array.isArray(h[k]) ? h[k] : []; });
  return out;
}

/* ---------- London time ---------- */

const HOUR_MS = 60 * 60 * 1000;
const MIN_MS = 60 * 1000;
const DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
let fmt = null;

export function londonParts(ms) {
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });
  }
  const parts = fmt.formatToParts(new Date(ms));
  const get = (t) => (parts.find((p) => p.type === t) || {}).value;
  const hour = parseInt(get("hour"), 10), minute = parseInt(get("minute"), 10);
  return {
    weekday: DAY_INDEX[get("weekday")],
    dateKey: get("year") + "-" + get("month") + "-" + get("day"),
    hour: hour, minute: minute, minutes: hour * 60 + minute
  };
}

export function hhmm(ms) {
  const p = londonParts(ms);
  return String(p.hour).padStart(2, "0") + ":" + String(p.minute).padStart(2, "0");
}

export function dayName(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return DAY_NAMES[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
}

/* the instant of London midnight at the start of a London date */
export function londonMidnight(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d, 0, 0);
  const p = londonParts(utc);
  /* London is UTC or UTC+1: at UTC midnight it is 00:xx (GMT) or 01:xx (BST) */
  return utc - (p.dateKey === dateKey ? p.hour : 0) * HOUR_MS;
}

export function addDays(dateKey, n) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n, 12));
  return t.getUTCFullYear() + "-" + String(t.getUTCMonth() + 1).padStart(2, "0") + "-" + String(t.getUTCDate()).padStart(2, "0");
}

/* every hour that starts on a London date (23 or 25 on clock-change days) */
export function hourStarts(dateKey) {
  const start = londonMidnight(dateKey);
  const end = londonMidnight(addDays(dateKey, 1));
  const out = [];
  for (let t = start; t < end; t += HOUR_MS) out.push(t);
  return out;
}

/* ---------- the sun ---------- */

export function sunAltitude(ms, point) {
  const p = point || WEATHER_POINT;
  return getPosition(new Date(ms), p.lat, p.lon).altitude;
}

export function sunPosition(ms, point) {
  const p = point || WEATHER_POINT;
  return getPosition(new Date(ms), p.lat, p.lon); /* { azimuth (degrees from north, clockwise), altitude } */
}

/* sunrise, sunset and the LOW SUN periods of one London day (found to the minute) */
export function sunDay(dateKey, point) {
  const p = point || WEATHER_POINT;
  const noon = londonMidnight(dateKey) + 12 * HOUR_MS;
  const t = getTimes(new Date(noon), p.lat, p.lon);
  const rise = t.sunrise && !isNaN(t.sunrise) ? t.sunrise.getTime() : null;
  const set = t.sunset && !isNaN(t.sunset) ? t.sunset.getTime() : null;
  const low = [];
  if (rise && set) {
    let cur = null;
    for (let m = rise; m <= set; m += MIN_MS) {
      const isLow = sunAltitude(m, p) <= LOW_SUN_DEG;
      if (isLow && !cur) cur = { from: m, to: m };
      if (isLow) cur.to = m;
      if (!isLow && cur) { low.push(cur); cur = null; }
    }
    if (cur) { cur.to = set; low.push(cur); }
  }
  return { dateKey: dateKey, sunrise: rise, sunset: set, low: low };
}

/* ---------- one hour's CONDITIONS ---------- */

function rowIndex(weather, ms) {
  if (!weather || !weather.time) return -1;
  const i = weather.time.indexOf(ms);
  if (i !== -1) return i;
  /* tolerate rows not exactly on the hour */
  for (let j = 0; j < weather.time.length; j++) if (Math.abs(weather.time[j] - ms) < 30 * MIN_MS) return j;
  return -1;
}

function val(weather, key, i) {
  if (i < 0) return null;
  const arr = weather[key];
  const v = arr && arr[i];
  return typeof v === "number" ? v : null;
}

/* Open-Meteo's sums (direct radiation, precipitation, and the weather code for precipitation) cover
   the hour before their timestamp, so the hour starting at H uses the row at H+1; the
   instant values (cloud cover, visibility, fog code) use the row at H. */
function rowsFor(weather, start) {
  const iNow = rowIndex(weather, start);
  let iSum = rowIndex(weather, start + HOUR_MS);
  if (iSum === -1) iSum = iNow;
  return { iNow: iNow, iSum: iSum };
}

function isRainHour(weather, start) {
  const r = rowsFor(weather, start);
  if (r.iSum === -1) return null;
  const mm = val(weather, "precipitation", r.iSum);
  const code = val(weather, "weather_code", r.iSum);
  if (mm === null && code === null) return null;
  return (mm !== null && mm >= RAIN_MIN_MM) || (code !== null && PRECIP_CODES.indexOf(code) !== -1);
}

/* daylight seconds in the hour and the highest sun in it (5-minute samples) */
/* direct sun on flat ground under a clear sky (W/m2), for the sun at `alt` degrees:
   Meinel's clear-sky beam with Kasten and Young's air mass */
function clearSkyDirect(alt) {
  if (alt <= 0) return 0;
  const s = Math.sin(alt * Math.PI / 180);
  const airMass = 1 / (s + 0.50572 * Math.pow(alt + 6.07995, -1.6364));
  return 1353 * Math.pow(0.7, Math.pow(airMass, 0.678)) * s;
}

function hourSun(start, point) {
  let up = 0, maxAlt = -90, clear = 0;
  for (let k = 0; k < 12; k++) {
    const alt = sunAltitude(start + (k * 5 + 2.5) * MIN_MS, point);
    if (alt > SUN_UP_DEG) up += 300;
    if (alt > maxAlt) maxAlt = alt;
    clear += clearSkyDirect(alt) / 12;
  }
  return { daylight: up, maxAlt: maxAlt, clearDirect: clear };
}

const LIGHT_RANK = { FLAT: 0, BROKEN: 1, SUN: 2 };

function lightFromWeather(weather, start, sun) {
  const r = rowsFor(weather, start);
  const cloud = val(weather, "cloud_cover", r.iNow);
  const direct = val(weather, "direct_radiation", r.iSum);
  const fromCloud = cloud === null ? null : cloud <= CLEAR_CLOUD_PCT ? "SUN" : cloud <= BROKEN_CLOUD_PCT ? "BROKEN" : "FLAT";
  if (direct === null || sun.daylight < MIN_DAYLIGHT_SECONDS || sun.maxAlt < BEAM_RELIABLE_ALT_DEG || sun.clearDirect <= 0) return fromCloud;
  const beam = direct / sun.clearDirect;
  const fromBeam = beam >= SUN_MIN_BEAM ? "SUN" : beam >= BROKEN_MIN_BEAM ? "BROKEN" : "FLAT";
  if (fromCloud === null) return fromBeam;
  return LIGHT_RANK[fromBeam] <= LIGHT_RANK[fromCloud] ? fromBeam : fromCloud;
}

/* CONDITIONS for the hour starting at `start`:
   { start, light: SUN|BROKEN|FLAT|DARK|null, lowSun, wet: RAIN|JUST RAINED|DRY|null, mist: bool|null, known }
   light null = no weather for that hour (but DARK is always known); known = weather present */
export function hourConditions(weather, start, point) {
  const sun = hourSun(start, point);
  const dark = sun.daylight === 0;
  const r = rowsFor(weather, start);
  const known = r.iNow !== -1 || r.iSum !== -1;
  const midAlt = sunAltitude(start + 30 * MIN_MS, point);
  const out = {
    start: start,
    light: dark ? "DARK" : (known ? lightFromWeather(weather, start, sun) : null),
    lowSun: !dark && midAlt <= LOW_SUN_DEG,
    daylight: sun.daylight,
    wet: null,
    mist: null,
    known: known
  };
  if (!known) return out;
  const rain = isRainHour(weather, start);
  if (rain === true) out.wet = "RAIN";
  else if (rain === false) {
    let recent = false;
    for (let k = 1; k <= JUST_RAINED_HOURS; k++) if (isRainHour(weather, start - k * HOUR_MS)) recent = true;
    out.wet = recent ? "JUST RAINED" : "DRY";
  }
  const vis = val(weather, "visibility", r.iNow);
  const code = val(weather, "weather_code", r.iNow);
  if (vis !== null || code !== null) {
    out.mist = (vis !== null && vis < MIST_VISIBILITY_M) || (code !== null && FOG_CODES.indexOf(code) !== -1);
  }
  return out;
}

/* CONDITIONS right now: the current hour's weather, with DARK and LOW SUN from the sun at this minute */
export function conditionsAt(weather, ms, point) {
  const p = londonParts(ms);
  const start = ms - (p.minute * MIN_MS) - (ms % MIN_MS);
  const c = hourConditions(weather, start, point);
  const alt = sunAltitude(ms, point);
  const up = alt > SUN_UP_DEG;
  if (!up) c.light = "DARK";
  else if (c.light === "DARK") c.light = null; /* the hour is mostly dark but the sun is still up: no forecast for it */
  c.lowSun = up && alt <= LOW_SUN_DEG;
  c.at = ms;
  c.sunAlt = alt;
  return c;
}

/* ---------- plain words ---------- */

function hourLabel(c, afterRain) {
  if (c.wet === "RAIN") return "rain";
  let base = c.mist ? "mist" : c.light === "SUN" ? "sun" : c.light === "BROKEN" ? "broken sun" : c.light === "FLAT" ? "flat light" : null;
  if (!base) return null;
  if (afterRain || c.wet === "JUST RAINED") base += " on wet ground";
  return base;
}

/* an hour with less daylight than this is left out of the words (a sunrise or sunset sliver) */
export const MIN_WORDED_DAYLIGHT_S = 1200;

/* group daylight hours into runs of the same label; one-hour blips between two equal runs are absorbed */
export function segments(hours) {
  const runs = [];
  let afterRain = false;
  hours.forEach((c) => {
    if (c.light === "DARK" || (typeof c.daylight === "number" && c.daylight < MIN_WORDED_DAYLIGHT_S)) {
      if (c.wet === "RAIN") afterRain = true;
      return;
    }
    const label = hourLabel(c, afterRain);
    afterRain = c.wet === "RAIN";
    if (!label) return;
    const last = runs[runs.length - 1];
    if (last && last.label === label) last.to = c.start + HOUR_MS;
    else runs.push({ label: label, from: c.start, to: c.start + HOUR_MS });
  });
  for (let i = 1; i < runs.length - 1; i++) {
    const r = runs[i];
    if (r.to - r.from <= HOUR_MS && runs[i - 1].label === runs[i + 1].label && r.label !== "rain") {
      runs[i - 1].to = runs[i + 1].to;
      runs.splice(i, 2);
      i--;
    }
  }
  return runs;
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* "Rain until 13:00, then broken sun on wet ground." (at most three runs) */
export function describeRuns(runs) {
  if (!runs.length) return "";
  const shown = runs.slice(0, 3);
  let s = cap(shown[0].label);
  if (shown.length === 1) return s + ".";
  s += " until " + hhmm(shown[0].to);
  for (let i = 1; i < shown.length; i++) {
    s += ", then " + shown[i].label;
    if (i < shown.length - 1) s += " until " + hhmm(shown[i].to);
  }
  if (runs.length > 3) s += ", then mixed";
  return s + ".";
}

/* for a whole day: "Low sun all day." or "Low sun from 14:40." (the afternoon period) */
function dayLowSun(day) {
  if (!day.sunrise || !day.sunset || !day.low.length) return "";
  const all = day.low.length === 1 && day.low[0].from <= day.sunrise + MIN_MS && day.low[0].to >= day.sunset - MIN_MS;
  if (all) return "Low sun all day.";
  const evening = day.low.find((l) => l.to >= day.sunset - MIN_MS && l.from > day.sunrise + MIN_MS);
  return evening ? "Low sun from " + hhmm(evening.from) + "." : "";
}

function lowSunSentence(day, fromMs) {
  if (!day.sunrise || !day.sunset) return "";
  if (day.low.length === 1 && day.low[0].from <= day.sunrise + MIN_MS && day.low[0].to >= day.sunset - MIN_MS) {
    return "Low sun all day.";
  }
  const now = day.low.find((l) => l.from <= fromMs && l.to > fromMs);
  if (now) {
    if (now.to < day.sunset - MIN_MS) {
      const again = day.low.find((l) => l.from > now.to);
      return "Low sun until " + hhmm(now.to) + (again ? ", again from " + hhmm(again.from) : "") + ".";
    }
    return "Low sun now.";
  }
  const next = day.low.find((l) => l.from > fromMs);
  if (next) {
    if (next.from <= day.sunrise + MIN_MS) return "Low sun until " + hhmm(next.to) + ".";
    return "Low sun from " + hhmm(next.from) + ".";
  }
  return "";
}

/* All the hours of one London day */
export function dayHours(weather, dateKey, point) {
  return hourStarts(dateKey).map((t) => hourConditions(weather, t, point));
}

/* The one plain line on FIELD (and in notifications), from `ms` to the end of daylight.
   e.g. "Rain until 13:00, then broken sun. Low sun from 14:40. Sunset 15:53." */
export function conditionsLine(weather, ms, point) {
  const today = londonParts(ms).dateKey;
  const day = sunDay(today, point);
  const parts = [];
  if (day.sunset && ms < day.sunset) {
    const hourStart = ms - (londonParts(ms).minute * MIN_MS) - (ms % MIN_MS);
    const hours = dayHours(weather, today, point).filter((c) => c.start >= hourStart && c.start < day.sunset);
    const known = hours.some((c) => c.known);
    if (known) {
      const runs = segments(hours);
      if (runs.length) runs[0].from = Math.max(runs[0].from, ms);
      const words = describeRuns(runs);
      if (words) parts.push(words);
    } else {
      parts.push("No forecast.");
    }
    if (ms >= day.sunrise) {
      const low = lowSunSentence(day, ms);
      if (low) parts.push(low);
      parts.push("Sunset " + hhmm(day.sunset) + ".");
    } else {
      parts.push("Sunrise " + hhmm(day.sunrise) + ".");
      const low = dayLowSun(day);
      if (low) parts.push(low);
      parts.push("Sunset " + hhmm(day.sunset) + ".");
    }
  } else {
    const tomorrow = sunDay(addDays(today, 1), point);
    const now = conditionsAt(weather, ms, point);
    let first = "Dark";
    if (now.wet === "RAIN") first += ", raining";
    else if (now.mist) first += ", misty";
    else if (now.wet === "JUST RAINED") first += ", wet ground";
    parts.push(first + ".");
    if (tomorrow.sunrise) {
      const tHours = dayHours(weather, tomorrow.dateKey, point);
      const tKnown = tHours.some((c) => c.known && c.light !== "DARK");
      parts.push("Tomorrow: " + (tKnown ? describeRuns(segments(tHours)).replace(/\.$/, "").toLowerCase() + ". " : "") +
        "Sunrise " + hhmm(tomorrow.sunrise) + ".");
    }
  }
  return parts.join(" ");
}

/* A whole day in one or two sentences, sunrise to sunset (for the hour-by-hour view and DAY AHEAD) */
export function daySummary(weather, dateKey, point) {
  const day = sunDay(dateKey, point);
  const hours = dayHours(weather, dateKey, point);
  const known = hours.some((c) => c.known && c.light !== "DARK");
  const words = known ? describeRuns(segments(hours)) : "No forecast.";
  const sunTimes = day.sunrise ? "Sunrise " + hhmm(day.sunrise) + ", sunset " + hhmm(day.sunset) + "." : "";
  return [words, dayLowSun(day), sunTimes].filter(Boolean).join(" ");
}

/* The main conditions of a day, for drawing a DAY AHEAD prompt: the commonest daylight
   LIGHT, plus WET or MIST if three or more daylight hours have them. */
export function mainConditions(weather, dateKey, point) {
  const hours = dayHours(weather, dateKey, point).filter((c) => c.light !== "DARK");
  if (!hours.some((c) => c.known)) return { light: null, lowSun: false, wet: null, mist: null, known: false };
  const count = {};
  hours.forEach((c) => { if (c.light) count[c.light] = (count[c.light] || 0) + 1; });
  const light = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || null;
  const wetHours = hours.filter((c) => c.wet === "RAIN" || c.wet === "JUST RAINED").length;
  const mistHours = hours.filter((c) => c.mist).length;
  return {
    light: light,
    lowSun: hours.some((c) => c.lowSun),
    wet: wetHours >= 3 ? "RAIN" : "DRY",
    mist: mistHours >= 3,
    known: true
  };
}

/* the short form of an hour for the hour-by-hour view */
export function hourWords(c) {
  const out = [];
  if (c.light) out.push(c.light);
  else out.push("?");
  if (c.lowSun && c.light !== "DARK") out.push("LOW SUN");
  if (c.wet && c.wet !== "DRY") out.push(c.wet);
  if (c.mist) out.push("MIST");
  return out;
}

/* ---------- CONDITIONS CHANGE (notifications) ----------
   What is about to change, in daylight, from the hour now and the next one. In order:
   - rain stopping within the hour, with SUN or BROKEN after (wet ground with light on it)
   - MIST now or within the hour
   - the first SUN or BROKEN hour after a FLAT morning (at least CHANGE_FLAT_HOURS of FLAT daylight)
   Each has a key so it is sent once: [{ key, text }] */
export const CHANGE_FLAT_HOURS = 2;

const isLit = (l) => l === "SUN" || l === "BROKEN";
const litWord = (l) => (l === "SUN" ? "sun" : "broken sun");

export function conditionChanges(weather, ms, point) {
  if (!weather) return [];
  const pt = point || WEATHER_POINT;
  const p = londonParts(ms);
  const day = sunDay(p.dateKey, pt);
  if (!day.sunrise || ms < day.sunrise || ms >= day.sunset) return [];
  const hourStart = ms - p.minute * MIN_MS - (ms % MIN_MS);
  const hours = dayHours(weather, p.dateKey, pt);
  const i = hours.findIndex((c) => c.start === hourStart);
  if (i === -1) return [];
  const cur = hours[i];
  const next = hours[i + 1] && hours[i + 1].start < day.sunset ? hours[i + 1] : null;
  const daylit = (c) => c && c.known && c.light && c.light !== "DARK";
  const out = [];

  if (next && cur.known && next.known && cur.wet === "RAIN" && next.wet !== "RAIN" && isLit(next.light)) {
    const stop = next.start;
    const again = hours.slice(i + 1).find((c) => c.wet === "RAIN" && c.start < day.sunset);
    let s = "Rain stopping about " + hhmm(stop) + ", " + litWord(next.light) + " after.";
    if (again) s += " Rain again from " + hhmm(again.start) + ".";
    else {
      const dry = stop + JUST_RAINED_HOURS * HOUR_MS;
      s += dry >= day.sunset ? " Wet ground until dusk." : " Wet ground until about " + hhmm(dry) + ".";
    }
    out.push({ key: "rain-stop:" + stop, text: s });
  }

  const misty = daylit(cur) && cur.mist ? cur : daylit(next) && next.mist ? next : null;
  if (misty) {
    const clear = hours.slice(hours.indexOf(misty) + 1).find((c) => !c.mist && c.start < day.sunset);
    const until = clear ? ", clearing about " + hhmm(clear.start) + "." : ", until dusk.";
    out.push({ key: "mist:" + p.dateKey, text: (misty === cur ? "Misty now" : "Mist from about " + hhmm(misty.start)) + until });
  }

  if (next && isLit(next.light) && cur.light === "FLAT") {
    const before = hours.slice(0, i + 1).filter(daylit);
    if (before.length >= CHANGE_FLAT_HOURS && before.every((c) => c.light === "FLAT")) {
      out.push({ key: "sun-after-flat:" + p.dateKey,
        text: (next.light === "SUN" ? "Sun" : "Broken sun") + " from about " + hhmm(next.start) + " after a grey morning." });
    }
  }
  return out;
}

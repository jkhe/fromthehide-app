/* CONDITIONS: sun position against a reference, and LIGHT / WET / MIST from sample weather. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../public/js/conditions.js";

const LONDON = { lat: 51.5074, lon: -0.1278 };
const HOUR = 3600000;

/* timeanddate.com, London, read 6 Dec 2026 (local clock time; refraction included) */
const REFERENCE = [
  { date: "2026-03-28", rise: "05:45", set: "18:26", noonAlt: 41.6 }, /* GMT, day before the clocks go forward */
  { date: "2026-03-29", rise: "06:42", set: "19:28", noonAlt: 42.0 }, /* BST from 01:00 */
  { date: "2026-06-21", rise: "04:43", set: "21:21", noonAlt: 61.9 },
  { date: "2026-10-24", rise: "07:39", set: "17:48", noonAlt: 26.7 }, /* BST, day before the clocks go back */
  { date: "2026-10-25", rise: "06:41", set: "16:46", noonAlt: 26.3 }, /* GMT from 02:00 */
  { date: "2026-12-21", rise: "08:03", set: "15:53", noonAlt: 15.1 }
];
const mins = (s) => parseInt(s.slice(0, 2), 10) * 60 + parseInt(s.slice(3), 10);

test("sun: sunrise, sunset and midday height for London match the reference within 2 minutes, both sides of BST", () => {
  REFERENCE.forEach((r) => {
    const d = C.sunDay(r.date, LONDON);
    assert.ok(Math.abs(mins(C.hhmm(d.sunrise)) - mins(r.rise)) <= 2, r.date + " sunrise " + C.hhmm(d.sunrise));
    assert.ok(Math.abs(mins(C.hhmm(d.sunset)) - mins(r.set)) <= 2, r.date + " sunset " + C.hhmm(d.sunset));
    let max = -90;
    for (let t = d.sunrise; t < d.sunset; t += 60000) max = Math.max(max, C.sunAltitude(t, LONDON));
    assert.ok(Math.abs(max - r.noonAlt) < 0.3, r.date + " midday altitude " + max);
  });
});

test("london time: midnights and hours across the clock changes", () => {
  assert.equal(C.hourStarts("2026-03-29").length, 23);
  assert.equal(C.hourStarts("2026-10-25").length, 25);
  assert.equal(C.hourStarts("2026-12-06").length, 24);
  assert.equal(C.londonMidnight("2026-06-21"), Date.UTC(2026, 5, 20, 23));
  assert.equal(C.londonMidnight("2026-12-21"), Date.UTC(2026, 11, 21, 0));
  assert.equal(C.dayName("2026-12-06"), "Sun");
});

test("sun: LOW SUN periods sit at each end of the day; in deep winter the low sun is long", () => {
  const jun = C.sunDay("2026-06-21", LONDON);
  assert.equal(jun.low.length, 2);
  assert.equal(jun.low[0].from, jun.sunrise);
  assert.equal(jun.low[1].to, jun.sunset);
  const dec = C.sunDay("2026-12-21", LONDON);
  const lowMinutes = dec.low.reduce((n, l) => n + (l.to - l.from) / 60000, 0);
  assert.ok(lowMinutes > 240, "December low sun " + lowMinutes);
});

/* build a forecast like Open-Meteo's: one row per hour, for the day before to two days after */
function weatherFor(dateKey, rows) {
  const w = { fetchedAt: 0, time: [] };
  C.WEATHER_VARS.forEach((k) => { w[k] = []; });
  for (let d = -1; d <= 2; d++) {
    C.hourStarts(C.addDays(dateKey, d)).forEach((t) => {
      const hour = C.londonParts(t).hour;
      const r = Object.assign({ cloud_cover: 100, precipitation: 0, weather_code: 3, visibility: 20000, direct_radiation: 0 },
        d === 0 ? (rows[hour] || rows.all || {}) : {});
      w.time.push(t);
      C.WEATHER_VARS.forEach((k) => w[k].push(r[k]));
    });
  }
  return w;
}
const at = (dateKey, hh, mm) => C.londonMidnight(dateKey) + hh * HOUR + (mm || 0) * 60000;

test("conditions: FLAT, SUN and BROKEN from direct sun and cloud; DARK from the sun alone", () => {
  const day = "2026-06-21";
  /* sums are for the hour before their row, so the hour 12:00-13:00 reads the 13:00 row */
  const w = weatherFor(day, { 12: { cloud_cover: 10 }, 13: { direct_radiation: 1000, cloud_cover: 60 }, 14: { direct_radiation: 1000 } });
  assert.equal(C.hourConditions(w, at(day, 12), LONDON).light, "SUN");
  assert.equal(C.hourConditions(w, at(day, 13), LONDON).light, "BROKEN");
  assert.equal(C.hourConditions(w, at(day, 10), LONDON).light, "FLAT");
  assert.equal(C.hourConditions(w, at(day, 1), LONDON).light, "DARK");
  assert.equal(C.hourConditions(null, at(day, 1), LONDON).light, "DARK");
  assert.equal(C.hourConditions(null, at(day, 12), LONDON).light, null);
  assert.equal(C.hourConditions(null, at(day, 12), LONDON).known, false);
});

test("conditions: LIGHT is the duller of direct sun and cloud cover", () => {
  const day = "2026-06-21";
  /* strong direct sun under 90% cloud: FLAT; clear sky but weak, hazy sun: BROKEN or FLAT */
  const heavy = weatherFor(day, { 12: { cloud_cover: 90 }, 13: { direct_radiation: 1000 } });
  assert.equal(C.hourConditions(heavy, at(day, 12), LONDON).light, "FLAT");
  const hazy = weatherFor(day, { 12: { cloud_cover: 5 }, 13: { direct_radiation: 250 } });
  assert.equal(C.hourConditions(hazy, at(day, 12), LONDON).light, "BROKEN");
  const dull = weatherFor(day, { 12: { cloud_cover: 5 }, 13: { direct_radiation: 50 } });
  assert.equal(C.hourConditions(dull, at(day, 12), LONDON).light, "FLAT");
});

test("conditions: a grey December morning is not read as sun (forecast of 15 December 2026)", () => {
  /* Open-Meteo's rows for the day as fetched that morning; its sunshine_duration gave 53-60
     minutes of sun an hour from 10:00 at 81-84% cloud, which read as "Flat light until 10:00,
     then sun." */
  const day = "2026-12-15";
  const w = weatherFor(day, {
    7: { cloud_cover: 100, direct_radiation: 0, weather_code: 3 },
    8: { cloud_cover: 100, direct_radiation: 0, weather_code: 3 },
    9: { cloud_cover: 94, direct_radiation: 0, weather_code: 3 },
    10: { cloud_cover: 84, direct_radiation: 1, weather_code: 3 },
    11: { cloud_cover: 63, direct_radiation: 37, weather_code: 2 },
    12: { cloud_cover: 81, direct_radiation: 26, weather_code: 3 },
    13: { cloud_cover: 65, direct_radiation: 43, weather_code: 2 },
    14: { cloud_cover: 66, direct_radiation: 43, weather_code: 2 },
    15: { cloud_cover: 1, direct_radiation: 17, weather_code: 0 },
    16: { cloud_cover: 46, direct_radiation: 4, weather_code: 1 },
    17: { cloud_cover: 96, direct_radiation: 0, weather_code: 3 }
  });
  const light = [8, 9, 10, 11, 12, 13, 14].map((h) => C.hourConditions(w, at(day, h), LONDON).light);
  assert.deepEqual(light, ["FLAT", "FLAT", "FLAT", "FLAT", "FLAT", "BROKEN", "BROKEN"]);
  assert.match(C.conditionsLine(w, at(day, 7, 44), LONDON), /^Flat light until 13:00, then broken sun/);
});

test("conditions: near the horizon LIGHT comes from cloud cover", () => {
  const day = "2026-12-21";
  /* 15:00-16:00, sun under 6 degrees: no direct sun recorded, but a clear sky is SUN */
  const w = weatherFor(day, { 15: { cloud_cover: 10, direct_radiation: 0 } });
  const c = C.hourConditions(w, at(day, 15), LONDON);
  assert.equal(c.light, "SUN");
  assert.equal(c.lowSun, true);
});

test("conditions: RAIN, JUST RAINED for two hours after, then DRY", () => {
  const day = "2026-06-21";
  const w = weatherFor(day, { 11: { precipitation: 1.2, weather_code: 61 }, 12: { precipitation: 0.4, weather_code: 80 } });
  /* rain in 10:00-11:00 and 11:00-12:00 */
  assert.equal(C.hourConditions(w, at(day, 10), LONDON).wet, "RAIN");
  assert.equal(C.hourConditions(w, at(day, 11), LONDON).wet, "RAIN");
  assert.equal(C.hourConditions(w, at(day, 12), LONDON).wet, "JUST RAINED");
  assert.equal(C.hourConditions(w, at(day, 13), LONDON).wet, "JUST RAINED");
  assert.equal(C.hourConditions(w, at(day, 14), LONDON).wet, "DRY");
  /* a trace under the threshold with no rain code is dry */
  const t = weatherFor(day, { 11: { precipitation: 0.1, weather_code: 3 } });
  assert.equal(C.hourConditions(t, at(day, 10), LONDON).wet, "DRY");
});

test("conditions: MIST from low visibility or a fog code", () => {
  const day = "2026-06-21";
  const w = weatherFor(day, { 7: { visibility: 800 }, 8: { weather_code: 45, visibility: 3000 }, 9: { visibility: 9000 } });
  assert.equal(C.hourConditions(w, at(day, 7), LONDON).mist, true);
  assert.equal(C.hourConditions(w, at(day, 8), LONDON).mist, true);
  assert.equal(C.hourConditions(w, at(day, 9), LONDON).mist, false);
});

test("conditions now: LOW SUN from the sun at this minute", () => {
  const day = "2026-06-21";
  const w = weatherFor(day, { all: { direct_radiation: 1000, cloud_cover: 5 } });
  assert.equal(C.conditionsAt(w, at(day, 13), LONDON).lowSun, false);
  assert.equal(C.conditionsAt(w, at(day, 20, 30), LONDON).lowSun, true);
  assert.equal(C.conditionsAt(w, at(day, 23), LONDON).light, "DARK");
});

test("the conditions line: rain, then sun on wet ground, low sun and sunset", () => {
  const day = "2026-12-21";
  const rows = {};
  /* rain 08:00-13:00 (rows 09..13), then sun */
  for (let h = 9; h <= 13; h++) rows[h] = { precipitation: 1, weather_code: 63 };
  rows[13].cloud_cover = 10; /* clearing as the rain stops */
  for (let h = 14; h <= 16; h++) rows[h] = { direct_radiation: 1000, cloud_cover: 10 };
  const w = weatherFor(day, rows);
  const line = C.conditionsLine(w, at(day, 9), C.WEATHER_POINT);
  assert.match(line, /^Rain until 13:00, then sun on wet ground/);
  assert.match(line, /Low sun until 10:\d\d, again from 13:\d\d\./);
  assert.match(C.conditionsLine(w, at(day, 12), C.WEATHER_POINT), /Low sun from 13:\d\d\./);
  assert.match(line, /Sunset 15:5\d\.$/);
  /* without weather, the sun still speaks */
  assert.match(C.conditionsLine(null, at(day, 9), C.WEATHER_POINT), /^No forecast\. .*Sunset 15:5\d\.$/);
  /* after dark: tomorrow's sunrise */
  assert.match(C.conditionsLine(w, at(day, 20), C.WEATHER_POINT), /^Dark\. Tomorrow: .*Sunrise 08:0\d\.$/);
});

test("the main conditions of a day", () => {
  const day = "2026-06-21";
  const rows = { all: { direct_radiation: 1000, cloud_cover: 5 } };
  for (let h = 10; h <= 14; h++) rows[h] = { precipitation: 2, weather_code: 63 };
  const m = C.mainConditions(weatherFor(day, rows), day, LONDON);
  assert.equal(m.light, "SUN");
  assert.equal(m.wet, "RAIN");
  assert.equal(m.mist, false);
  assert.equal(C.mainConditions(null, day, LONDON).known, false);
});

test("slimWeather keeps only the hourly fields, in milliseconds", () => {
  const w = C.slimWeather({ hourly: { time: [1796540400], cloud_cover: [90], precipitation: [0], weather_code: [3], visibility: [9000], direct_radiation: [0] } }, 5);
  assert.equal(w.time[0], 1796540400000);
  assert.equal(w.fetchedAt, 5);
  assert.equal(C.slimWeather({}, 5), null);
  assert.match(C.weatherUrl(), /past_days=1&forecast_days=7/);
});

test("CONDITIONS CHANGE: rain stopping with sun after, in the hour before it stops", () => {
  const day = "2026-12-21"; /* sunrise 08:03, sunset 15:53 */
  const rows = {};
  for (let h = 13; h <= 16; h++) rows[h] = { direct_radiation: 1000, cloud_cover: 10 };
  rows[11] = { precipitation: 1, weather_code: 61 };
  rows[12] = { precipitation: 1, weather_code: 61, cloud_cover: 10 }; /* rain 10:00-12:00, clearing as it stops */
  const w = weatherFor(day, rows);
  assert.deepEqual(C.conditionChanges(w, at(day, 10, 20), LONDON).map((c) => c.key), []);
  const ch = C.conditionChanges(w, at(day, 11, 20), LONDON);
  assert.equal(ch[0].text, "Rain stopping about 12:00, sun after. Wet ground until about 14:00.");
  assert.equal(ch[0].key, "rain-stop:" + at(day, 12));
  /* a grey morning, then the first sun: also true at 11:20, after the rain */
  assert.equal(ch[1].text, "Sun from about 12:00 after a grey morning.");
  /* rain stopping close to sunset: wet ground until dusk */
  const late = {};
  /* near sunset LIGHT comes from cloud cover, read at the start of the hour (the 15:00 row) */
  late[15] = { precipitation: 1, weather_code: 61, cloud_cover: 20 };
  late[16] = { direct_radiation: 1000, cloud_cover: 20 };
  assert.equal(C.conditionChanges(weatherFor(day, late), at(day, 14, 30), LONDON)[0].text,
    "Rain stopping about 15:00, sun after. Wet ground until dusk.");
});

test("CONDITIONS CHANGE: mist now or within the hour, in daylight", () => {
  const day = "2026-12-21";
  const rows = { all: { direct_radiation: 1000, cloud_cover: 10 } };
  rows[10] = { visibility: 800, direct_radiation: 1000, cloud_cover: 10 };
  const w = weatherFor(day, rows);
  assert.deepEqual(C.conditionChanges(w, at(day, 9, 20), LONDON).map((c) => c.text), ["Mist from about 10:00, clearing about 11:00."]);
  assert.deepEqual(C.conditionChanges(w, at(day, 10, 10), LONDON).map((c) => c.text), ["Misty now, clearing about 11:00."]);
  assert.equal(C.conditionChanges(w, at(day, 9, 20), LONDON)[0].key, "mist:" + day);
  /* in the dark: nothing; and nothing without a forecast */
  const night = weatherFor(day, { 6: { visibility: 500 }, 7: { visibility: 500 } });
  assert.deepEqual(C.conditionChanges(night, at(day, 6, 30), LONDON), []);
  assert.deepEqual(C.conditionChanges(null, at(day, 12), LONDON), []);
});

test("CONDITIONS CHANGE: the first sun after a FLAT morning needs two grey hours first", () => {
  const day = "2026-12-21";
  const rows = {};
  for (let h = 13; h <= 16; h++) rows[h] = { direct_radiation: 1000, cloud_cover: 50 };
  const w = weatherFor(day, rows);
  assert.deepEqual(C.conditionChanges(w, at(day, 12, 40), LONDON).map((c) => c.text), ["Broken sun from about 13:00 after a grey morning."]);
  assert.deepEqual(C.conditionChanges(w, at(day, 13, 40), LONDON), []); /* already sunny */
  /* sun from 09:00: only one grey daylight hour before it */
  const early = {};
  for (let h = 9; h <= 16; h++) early[h] = { direct_radiation: 1000, cloud_cover: 10 };
  assert.deepEqual(C.conditionChanges(weatherFor(day, early), at(day, 8, 30), LONDON), []);
});

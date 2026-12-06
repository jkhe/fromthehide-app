/* Notification settings shared by the app and the server (worker/index.js imports this). */

/* days: Sunday first, as Date.getDay(). WEEKDAYS window Monday-Friday, WEEKENDS Saturday-Sunday.
   On holiday every day is on and uses the WEEKENDS window. */
export const DEFAULT_RANDOM = {
  enabled: true,
  min: 1,
  max: 3,
  kinds: ["pair", "colour"],
  days: [true, true, true, true, true, true, true],
  weekday: { start: "16:30", end: "19:00" },
  weekend: { start: "09:00", end: "18:00" },
  holiday: { enabled: false, from: null, until: null }
};

export function copyRandom(r) {
  return JSON.parse(JSON.stringify(r));
}

/* "1-3 a day. Weekdays 16:30-19:00, weekends 09:00-18:00." */
export function randomSummary(r) {
  const count = r.min === r.max ? r.min + " a day" : r.min + "-" + r.max + " a day";
  const wk = r.days.slice(1, 6).some(Boolean);
  const we = r.days[0] || r.days[6];
  const parts = [];
  if (wk) parts.push("Weekdays " + r.weekday.start + "-" + r.weekday.end);
  if (we) parts.push((wk ? "weekends " : "Weekends ") + r.weekend.start + "-" + r.weekend.end);
  return count + ". " + (parts.length ? parts.join(", ") : "No days on") + ".";
}

/* DAY AHEAD (it replaces the weekly reminder): the day's conditions and a pair drawn for them,
   on the chosen days (Sunday first) at the chosen London time. Not counted in the daily maximum. */
export const DEFAULT_DAY_AHEAD = {
  enabled: true,
  days: [true, false, false, false, false, false, true],
  time: "08:30"
};

/* A phone that only ever had the weekly reminder: left at its default (Saturday 08:30) it
   becomes the new default (Saturday and Sunday 08:30); a day or time you chose is kept. */
export function dayAheadFromWeekly(weekly) {
  const d = JSON.parse(JSON.stringify(DEFAULT_DAY_AHEAD));
  if (!weekly || typeof weekly !== "object") return d;
  d.enabled = weekly.enabled !== false;
  const day = Number.isInteger(weekly.day) && weekly.day >= 0 && weekly.day <= 6 ? weekly.day : 6;
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(weekly.time || "") ? weekly.time : "08:30";
  if (day !== 6 || time !== "08:30") {
    d.days = [0, 1, 2, 3, 4, 5, 6].map((i) => i === day);
    d.time = time;
  }
  return d;
}

/* CONDITIONS CHANGE: on by default; at most CHANGE_MAX_PER_DAY a day, counted in the daily maximum */
export const DEFAULT_CHANGE = { enabled: true };
export const CHANGE_MAX_PER_DAY = 2;

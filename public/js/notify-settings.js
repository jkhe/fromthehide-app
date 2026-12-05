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

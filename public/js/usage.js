/* Usage counts: on this phone only, never sent to the server. Kept in fth-usage as
   { start: "YYYY-MM-DD", days: { "YYYY-MM-DD": { key: n } } } (London days), and in EXPORT.
   Settings > USAGE shows them, with what wasn't used in the last 4 weeks. */

import { KEYS, getJSON, setJSON } from "./store.js";
import { londonParts, addDays } from "./conditions.js";

export const USAGE_WEEKS = 4;

/* everything counted, in the order Settings shows it */
export const USAGE_ITEMS = [
  ["screen:field", "FIELD opened"],
  ["screen:desk", "DESK opened"],
  ["screen:colour", "COLOUR opened"],
  ["screen:log", "LOG opened"],
  ["screen:locations", "LOCATIONS AND HIDES opened"],
  ["screen:lens", "LENSES opened"],
  ["screen:review", "REVIEW opened"],
  ["screen:settings", "SETTINGS opened"],
  ["keep", "KEPT IT"],
  ["skip", "SKIP"],
  ["goback-shown", "GO BACK shown"],
  ["goback-opened", "GO BACK opened (FIELD seen while it was showing)"],
  ["conditions", "CONDITIONS opened"],
  ["notif:pair", "Notification tapped: prompt pair"],
  ["notif:colour", "Notification tapped: colour pairing"],
  ["notif:dayahead", "Notification tapped: DAY AHEAD"],
  ["notif:light", "Notification tapped: LIGHT WINDOW"],
  ["notif:change", "Notification tapped: CONDITIONS CHANGE"],
  ["light-correction", "Hide light corrections"],
  ["log-entry", "LOG entries added"],
  ["session", "Location sessions added"],
  ["photo-import", "Photos imported"]
];
const KNOWN = USAGE_ITEMS.map((x) => x[0]);

function today(now) {
  return londonParts(now || Date.now()).dateKey;
}

export function getUsage() {
  const u = getJSON(KEYS.usage, null);
  return u && typeof u === "object" && typeof u.start === "string" && u.days && typeof u.days === "object" ? u : null;
}

/* counting starts the first time the app runs with this version */
export function initUsage(now) {
  if (!getUsage()) setJSON(KEYS.usage, { start: today(now), days: {} });
}

export function count(key, now) {
  if (KNOWN.indexOf(key) === -1) return;
  const u = getUsage() || { start: today(now), days: {} };
  const d = today(now);
  const day = u.days[d] || (u.days[d] = {});
  day[key] = (day[key] || 0) + 1;
  setJSON(KEYS.usage, u);
}

export function resetUsage(now) {
  setJSON(KEYS.usage, { start: today(now), days: {} });
}

/* { start, counted: days since the start, recent: { key: n } (last 4 weeks, today included),
     total: { key: n }, unused: [labels] (only once there are 4 weeks of counts, else null) } */
export function usageSummary(now) {
  const u = getUsage() || { start: today(now), days: {} };
  const t = today(now);
  const from = addDays(t, -(USAGE_WEEKS * 7 - 1));
  const recent = {}, total = {};
  Object.keys(u.days).forEach((dk) => {
    const day = u.days[dk] || {};
    Object.keys(day).forEach((k) => {
      total[k] = (total[k] || 0) + day[k];
      if (dk >= from && dk <= t) recent[k] = (recent[k] || 0) + day[k];
    });
  });
  const full = u.start <= addDays(t, -USAGE_WEEKS * 7);
  return {
    start: u.start,
    recent: recent,
    total: total,
    unused: full ? USAGE_ITEMS.filter(([k]) => !recent[k]).map((x) => x[1]) : null
  };
}

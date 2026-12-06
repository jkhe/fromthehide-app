/* Versioned migration of fth- data.

   Works on a plain map of { key: rawString } so the same code runs on
   localStorage at startup, on an imported backup file, and in the Node tests.

   Version 0 = the original single-file app (no fth-schema-version key).
   Version 1 = this rebuild.
   Version 2 = Sigma 45mm (sold) removed from the lens list.
   Version 3 = random notifications: one window for every day becomes day
               switches plus WEEKDAYS and WEEKENDS windows.
   Version 4 = every hide gets a permanent id, so photos and a position can
               be attached to it.
   Version 5 = the new (empty) Weather deck is switched on. */

import { SHADE_BY_NAME, SEED_LENSES, LENS_RENAME_MAP, SEED_HIDES } from "./data.js";
import { DEFAULT_RANDOM, copyRandom } from "./notify-settings.js";

export const SCHEMA_VERSION = 5;
export const SCHEMA_KEY = "fth-schema-version";
export const SNAPSHOT_KEY = "fth-pre-v1-snapshot";
export const SNAPSHOT_V2_KEY = "fth-pre-v2-snapshot";
export const SNAPSHOT_V3_KEY = "fth-pre-v3-snapshot";
export const SNAPSHOT_V4_KEY = "fth-pre-v4-snapshot";
export const SNAPSHOT_V5_KEY = "fth-pre-v5-snapshot";
export const REMOVED_LENS_IDS = ["sigma-45"];

export const KEYS = {
  scores: "fth-prompt-scores",
  scoresUnmatched: "fth-prompt-scores-unmatched",
  log: "fth-fieldlog",
  lastReturn: "fth-last-return",
  lensesToday: "fth-lenses-today",
  lenses: "fth-lenses",
  sessionCount: "fth-session-count",
  lastOpened: "fth-last-opened-date",
  locationsRemoved: "fth-locations-removed",
  locationsCustom: "fth-locations-custom",
  locationLogsV0: "fth-location-logs",
  locationSessions: "fth-location-sessions",
  hides: "fth-hides",
  decksEnabled: "fth-decks-enabled",
  push: "fth-push",
  lastBackup: "fth-last-backup",
  retired: "fth-prompts-retired",
  notFit: "fth-pairs-notfit",
  review: "fth-review",
  locationGeo: "fth-location-geo",
  weather: "fth-weather",
  conditionTags: "fth-condition-tags",
  buildings: "fth-buildings",
  usage: "fth-usage"
};

function parse(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  try {
    const v = JSON.parse(raw);
    return v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function readVersion(map) {
  const raw = map[SCHEMA_KEY];
  if (raw === undefined || raw === null) return 0;
  const n = parseInt(raw, 10);
  return isNaN(n) ? 0 : n;
}

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

export function dateKeyFromTs(ts) {
  const d = new Date(ts);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

/* v0 -> v1.
   textToId: { promptText: promptId } built from every known deck. */
function migrate0to1(map, textToId, opts) {
  const out = Object.assign({}, map);
  const now = opts.now;

  /* Keep an untouched copy of everything as it was before this migration. */
  if (opts.snapshot) {
    const fthKeys = Object.keys(map).filter((k) => k.indexOf("fth-") === 0);
    if (fthKeys.length > 0 && out[SNAPSHOT_KEY] === undefined) {
      const snap = {};
      fthKeys.forEach((k) => { snap[k] = map[k]; });
      out[SNAPSHOT_KEY] = JSON.stringify({ takenAt: now, data: snap });
    }
  }

  /* 1. Prompt scores: text keys -> id keys, by exact text match. */
  const oldScores = parse(map[KEYS.scores], {});
  if (isPlainObject(oldScores)) {
    const byId = {};
    const unmatched = {};
    const knownIds = {};
    Object.keys(textToId).forEach((t) => { knownIds[textToId[t]] = true; });
    Object.keys(oldScores).forEach((text) => {
      const val = oldScores[text];
      if (typeof val !== "number" || isNaN(val)) return;
      /* already id-keyed (an interrupted earlier run): keep as is */
      const id = knownIds[text] ? text : textToId[text];
      if (id) byId[id] = val;
      else unmatched[text] = val;
    });
    out[KEYS.scores] = JSON.stringify(byId);
    if (Object.keys(unmatched).length > 0) {
      const prev = parse(map[KEYS.scoresUnmatched], {});
      out[KEYS.scoresUnmatched] = JSON.stringify(Object.assign({}, isPlainObject(prev) ? prev : {}, unmatched));
    }
  }

  /* 2. Field log: saved pairings stored as "A + B" become shade + shade2. */
  const log = parse(map[KEYS.log], []);
  if (Array.isArray(log)) {
    const migrated = log.map((e) => {
      if (!isPlainObject(e)) return e;
      const entry = Object.assign({}, e);
      if (typeof entry.shade === "string" && !entry.shade2) {
        const m = entry.shade.match(/^(.+) \+ (.+)$/);
        if (m && SHADE_BY_NAME[m[1]] && SHADE_BY_NAME[m[2]]) {
          entry.shade = m[1];
          entry.shade2 = m[2];
        }
      }
      return entry;
    });
    if (map[KEYS.log] !== undefined) out[KEYS.log] = JSON.stringify(migrated);
  }

  /* 3. Lenses: seed records; today's selection moves from names to ids. */
  const existingLenses = parse(map[KEYS.lenses], null);
  const lenses = Array.isArray(existingLenses) && existingLenses.length ? existingLenses : SEED_LENSES.map((l) => Object.assign({}, l));
  out[KEYS.lenses] = JSON.stringify(lenses);
  const todayRaw = map[KEYS.lensesToday];
  if (todayRaw !== undefined && todayRaw !== null) {
    const names = parse(todayRaw, null);
    if (Array.isArray(names)) {
      const ids = [];
      names.forEach((name) => {
        const resolved = LENS_RENAME_MAP[name] || name;
        const lens = lenses.find((l) => l.name === resolved || l.id === resolved);
        if (lens && ids.indexOf(lens.id) === -1) ids.push(lens.id);
      });
      out[KEYS.lensesToday] = JSON.stringify(ids);
    } else {
      delete out[KEYS.lensesToday];
    }
  }

  /* 4. Location logs -> notes-only sessions, keeping original dates. */
  const oldLogs = parse(map[KEYS.locationLogsV0], {});
  const sessions = parse(map[KEYS.locationSessions], {});
  const sessionsObj = isPlainObject(sessions) ? sessions : {};
  if (isPlainObject(oldLogs)) {
    Object.keys(oldLogs).forEach((locId) => {
      const list = oldLogs[locId];
      if (!Array.isArray(list)) return;
      const target = Array.isArray(sessionsObj[locId]) ? sessionsObj[locId] : [];
      list.forEach((entry, i) => {
        if (!isPlainObject(entry)) return;
        const ts = typeof entry.timestamp === "number" ? entry.timestamp : now;
        const id = "m-" + ts + "-" + i;
        if (target.some((s) => s.id === id)) return;
        target.push({
          id: id,
          date: dateKeyFromTs(ts),
          minutes: null,
          notes: typeof entry.text === "string" ? entry.text : "",
          instinctive: 0,
          considered: 0,
          createdAt: ts
        });
      });
      sessionsObj[locId] = target;
    });
  }
  out[KEYS.locationSessions] = JSON.stringify(sessionsObj);
  delete out[KEYS.locationLogsV0];

  /* 5. Hides: keep every existing hide; add seed hides missing by name. */
  const hides = parse(map[KEYS.hides], []);
  const hideList = Array.isArray(hides) ? hides.slice() : [];
  const haveNames = {};
  hideList.forEach((h) => {
    if (h && typeof h.name === "string") haveNames[h.name.trim().toLowerCase()] = true;
  });
  SEED_HIDES.forEach((seed, i) => {
    if (haveNames[seed.name.trim().toLowerCase()]) return;
    hideList.push({ name: seed.name, note: seed.note, timestamp: now - i, locationId: seed.locationId });
  });
  out[KEYS.hides] = JSON.stringify(hideList);

  /* 6. Decks: core on by default. */
  if (!Array.isArray(parse(map[KEYS.decksEnabled], null))) {
    out[KEYS.decksEnabled] = JSON.stringify(["core"]);
  }

  out[SCHEMA_KEY] = "1";
  return out;
}

/* v1 -> v2: drop the sold Sigma 45mm from the lens list and today's
   selection. The two keys are copied to fth-pre-v2-snapshot first. */
function migrate1to2(map, opts) {
  const out = Object.assign({}, map);
  if (opts.snapshot && out[SNAPSHOT_V2_KEY] === undefined) {
    const snap = {};
    [KEYS.lenses, KEYS.lensesToday].forEach((k) => { if (map[k] !== undefined) snap[k] = map[k]; });
    if (Object.keys(snap).length) out[SNAPSHOT_V2_KEY] = JSON.stringify({ takenAt: opts.now, data: snap });
  }
  const lenses = parse(map[KEYS.lenses], null);
  if (Array.isArray(lenses)) {
    const kept = lenses.filter((l) => !(l && REMOVED_LENS_IDS.indexOf(l.id) !== -1));
    if (kept.length !== lenses.length) out[KEYS.lenses] = JSON.stringify(kept);
  }
  const today = parse(map[KEYS.lensesToday], null);
  if (Array.isArray(today)) {
    const keptToday = today.filter((id) => REMOVED_LENS_IDS.indexOf(id) === -1);
    if (keptToday.length !== today.length) out[KEYS.lensesToday] = JSON.stringify(keptToday);
  }
  out[SCHEMA_KEY] = "2";
  return out;
}

/* v2 -> v3: notification settings on this phone. Keeps on/off, min, max and
   kinds; the single window is replaced by the new default WEEKDAYS and WEEKENDS
   windows, with every day on. fth-push is copied to fth-pre-v3-snapshot first. */
function migrate2to3(map, opts) {
  const out = Object.assign({}, map);
  const push = parse(map[KEYS.push], null);
  if (isPlainObject(push) && isPlainObject(push.random)) {
    if (opts.snapshot && out[SNAPSHOT_V3_KEY] === undefined) {
      out[SNAPSHOT_V3_KEY] = JSON.stringify({ takenAt: opts.now, data: { [KEYS.push]: map[KEYS.push] } });
    }
    const old = push.random;
    const r = copyRandom(DEFAULT_RANDOM);
    if (typeof old.enabled === "boolean") r.enabled = old.enabled;
    if (Number.isInteger(old.min)) r.min = old.min;
    if (Number.isInteger(old.max)) r.max = old.max;
    if (Array.isArray(old.kinds) && old.kinds.length) r.kinds = old.kinds.slice();
    if (Array.isArray(old.days) && old.days.length === 7) r.days = old.days.slice();
    ["weekday", "weekend", "holiday"].forEach((k) => { if (isPlainObject(old[k])) r[k] = Object.assign({}, r[k], old[k]); });
    out[KEYS.push] = JSON.stringify(Object.assign({}, push, { random: r }));
  }
  out[SCHEMA_KEY] = "3";
  return out;
}

/* v3 -> v4: give each hide an id ("h-" + its timestamp + its position).
   Nothing else in a hide changes. fth-hides is copied to fth-pre-v4-snapshot first. */
function migrate3to4(map, opts) {
  const out = Object.assign({}, map);
  const hides = parse(map[KEYS.hides], null);
  if (Array.isArray(hides) && hides.some((h) => isPlainObject(h) && !h.id)) {
    if (opts.snapshot && out[SNAPSHOT_V4_KEY] === undefined) {
      out[SNAPSHOT_V4_KEY] = JSON.stringify({ takenAt: opts.now, data: { [KEYS.hides]: map[KEYS.hides] } });
    }
    const used = {};
    hides.forEach((h) => { if (isPlainObject(h) && h.id) used[h.id] = true; });
    const withIds = hides.map((h, i) => {
      if (!isPlainObject(h) || h.id) return h;
      let id = "h-" + (typeof h.timestamp === "number" ? h.timestamp : 0) + "-" + i;
      while (used[id]) id += "x";
      used[id] = true;
      return Object.assign({ id: id }, h);
    });
    out[KEYS.hides] = JSON.stringify(withIds);
  }
  out[SCHEMA_KEY] = "4";
  return out;
}

/* v4 -> v5: switch the Weather deck on (it starts empty; its prompts are added to the deck
   file later). fth-decks-enabled is copied to fth-pre-v5-snapshot first. Nothing else changes. */
function migrate4to5(map, opts) {
  const out = Object.assign({}, map);
  const enabled = parse(map[KEYS.decksEnabled], null);
  const list = Array.isArray(enabled) ? enabled.filter((x) => typeof x === "string") : ["core"];
  if (list.indexOf("weather") === -1) {
    if (opts.snapshot && out[SNAPSHOT_V5_KEY] === undefined) {
      out[SNAPSHOT_V5_KEY] = JSON.stringify({ takenAt: opts.now, data: { [KEYS.decksEnabled]: map[KEYS.decksEnabled] === undefined ? null : map[KEYS.decksEnabled] } });
    }
    out[KEYS.decksEnabled] = JSON.stringify(list.concat(["weather"]));
  }
  out[SCHEMA_KEY] = "5";
  return out;
}

/* Run every pending migration. Returns a new map; never mutates the input. */
export function migrateMap(map, textToId, opts) {
  const o = Object.assign({ now: Date.now(), snapshot: true }, opts || {});
  let current = Object.assign({}, map);
  let v = readVersion(current);
  if (v < 1) {
    current = migrate0to1(current, textToId, o);
    v = 1;
  }
  if (v < 2) {
    current = migrate1to2(current, o);
    v = 2;
  }
  if (v < 3) {
    current = migrate2to3(current, o);
    v = 3;
  }
  if (v < 4) {
    current = migrate3to4(current, o);
    v = 4;
  }
  if (v < 5) {
    current = migrate4to5(current, o);
    v = 5;
  }
  return current;
}

/* Run migrations directly against window.localStorage. Writes only the keys
   that changed, and only after the full migration succeeded in memory. */
export function migrateLocalStorage(storage, textToId) {
  const before = {};
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.indexOf("fth-") === 0) before[k] = storage.getItem(k);
  }
  if (readVersion(before) >= SCHEMA_VERSION) return { migrated: false };
  const after = migrateMap(before, textToId, { snapshot: true });
  /* write new/changed keys first, then remove keys that were converted,
     and only then mark the version, so an interrupted run simply re-runs */
  Object.keys(after).forEach((k) => {
    if (k !== SCHEMA_KEY && after[k] !== before[k]) storage.setItem(k, after[k]);
  });
  Object.keys(before).forEach((k) => {
    if (!(k in after)) storage.removeItem(k);
  });
  storage.setItem(SCHEMA_KEY, after[SCHEMA_KEY]);
  return { migrated: true, from: readVersion(before), to: SCHEMA_VERSION };
}

/* Export and import of every fth- key.

   Backup file:
   { "app": "from.the.hide", "format": 1, "exportedAt": ISO date,
     "schemaVersion": n, "data": { "fth-...": rawString, ... } }

   Import never writes anything until the user has seen the counts and
   chosen MERGE or REPLACE. Both first run the imported data through the
   same migration as startup, so a backup from the old app works too. */

import { KEYS, SCHEMA_KEY, migrateMap, readVersion } from "./migrate.js";
import { SEED_HIDES } from "./data.js";

export const PRE_IMPORT_SNAPSHOT_KEY = "fth-pre-import-snapshot";

/* Keys that belong to this device and are never taken from a backup.
   fth-weather and fth-buildings are only caches (forecast, building outlines), so they are
   left out of backups too. */
const DEVICE_KEYS = [KEYS.push, KEYS.lastBackup, PRE_IMPORT_SNAPSHOT_KEY, KEYS.weather, KEYS.buildings];

function parse(raw, fallback) {
  if (raw === undefined || raw === null) return fallback;
  try {
    const v = JSON.parse(raw);
    return v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function isObj(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function backupFilename(date) {
  const d = date || new Date();
  const m = d.getMonth() + 1, day = d.getDate();
  return "from-the-hide-backup-" + d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day + ".json";
}

/* caches that are rebuilt on their own and aren't worth a place in a backup file */
const NOT_EXPORTED = [KEYS.weather, KEYS.buildings];

export function buildBackup(map, now) {
  const data = {};
  Object.keys(map).forEach((k) => { if (NOT_EXPORTED.indexOf(k) === -1) data[k] = map[k]; });
  map = data;
  return {
    app: "from.the.hide",
    format: 1,
    exportedAt: new Date(now || Date.now()).toISOString(),
    schemaVersion: readVersion(map),
    data: map
  };
}

/* Returns { map, exportedAt } or throws an Error with a plain message. */
export function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new Error("That file isn't a from.the.hide backup (it isn't valid JSON).");
  }
  let data = null;
  if (isObj(obj) && isObj(obj.data)) data = obj.data;
  else if (isObj(obj) && Object.keys(obj).some((k) => k.indexOf("fth-") === 0)) data = obj;
  if (!data) throw new Error("That file isn't a from.the.hide backup.");
  const map = {};
  Object.keys(data).forEach((k) => {
    if (k.indexOf("fth-") !== 0) return;
    const v = data[k];
    if (v === null || v === undefined) return;
    map[k] = typeof v === "string" ? v : JSON.stringify(v);
  });
  if (Object.keys(map).length === 0) throw new Error("That backup has no from.the.hide data in it.");
  return { map: map, exportedAt: obj.exportedAt || null, schemaVersion: readVersion(map) };
}

/* Counts per data type, from an already-migrated (v1) map. */
export function summarise(map) {
  const log = parse(map[KEYS.log], []);
  const logArr = Array.isArray(log) ? log : [];
  const scores = parse(map[KEYS.scores], {});
  const unmatched = parse(map[KEYS.scoresUnmatched], {});
  const lenses = parse(map[KEYS.lenses], []);
  const custom = parse(map[KEYS.locationsCustom], []);
  const removed = parse(map[KEYS.locationsRemoved], []);
  const sessions = parse(map[KEYS.locationSessions], {});
  const hides = parse(map[KEYS.hides], []);
  let sessionTotal = 0, sessionPlaces = 0;
  if (isObj(sessions)) {
    Object.keys(sessions).forEach((k) => {
      if (Array.isArray(sessions[k]) && sessions[k].length) {
        sessionTotal += sessions[k].length;
        sessionPlaces += 1;
      }
    });
  }
  return {
    logEntries: logArr.length,
    pairs: logArr.filter((e) => e && e.shade && e.shade2).length,
    scores: isObj(scores) ? Object.keys(scores).length : 0,
    unmatchedScores: isObj(unmatched) ? Object.keys(unmatched).length : 0,
    lenses: Array.isArray(lenses) ? lenses.length : 0,
    customLocations: Array.isArray(custom) ? custom.length : 0,
    removedLocations: Array.isArray(removed) ? removed.length : 0,
    sessions: sessionTotal,
    sessionPlaces: sessionPlaces,
    hides: Array.isArray(hides) ? hides.length : 0,
    retired: (() => { const r = parse(map[KEYS.retired], []); return Array.isArray(r) ? r.length : 0; })(),
    notFit: (() => { const r = parse(map[KEYS.notFit], []); return Array.isArray(r) ? r.length : 0; })(),
    timesOut: parseInt(map[KEYS.sessionCount], 10) || 0
  };
}

function logKey(e) {
  return [e.timestamp, e.shade || "", e.shade2 || "", e.note || ""].join("|");
}

function unionBy(localArr, importedArr, keyFn) {
  const out = Array.isArray(localArr) ? localArr.slice() : [];
  const seen = {};
  out.forEach((x) => { seen[keyFn(x)] = true; });
  (Array.isArray(importedArr) ? importedArr : []).forEach((x) => {
    const k = keyFn(x);
    if (!seen[k]) {
      seen[k] = true;
      out.push(x);
    }
  });
  return out;
}

/* Merge two v1 maps. Local values win on conflict, except counters and
   scores, which take the larger value. Nothing local is ever dropped. */
export function mergeMaps(local, imported) {
  const out = Object.assign({}, local);
  const L = (k, fb) => parse(local[k], fb);
  const I = (k, fb) => parse(imported[k], fb);

  const scores = Object.assign({}, isObj(I(KEYS.scores, {})) ? I(KEYS.scores, {}) : {});
  const localScores = L(KEYS.scores, {});
  if (isObj(localScores)) {
    Object.keys(localScores).forEach((id) => {
      scores[id] = id in scores ? Math.max(scores[id], localScores[id]) : localScores[id];
    });
  }
  out[KEYS.scores] = JSON.stringify(scores);

  out[KEYS.log] = JSON.stringify(unionBy(L(KEYS.log, []), I(KEYS.log, []), (e) => logKey(e || {})));
  out[KEYS.lenses] = JSON.stringify(unionBy(L(KEYS.lenses, []), I(KEYS.lenses, []), (l) => (l && l.id) || ""));
  out[KEYS.locationsRemoved] = JSON.stringify(unionBy(L(KEYS.locationsRemoved, []), I(KEYS.locationsRemoved, []), (x) => x));
  out[KEYS.locationsCustom] = JSON.stringify(unionBy(L(KEYS.locationsCustom, []), I(KEYS.locationsCustom, []), (l) => (l && l.id) || ""));
  /* hides: a local hide that is still an untouched seed gives way to the
     backup's version of the same name (the backup may hold your own note) */
  const hideKey = (h) => ((h && h.name) || "").trim().toLowerCase();
  const importedHides = I(KEYS.hides, []);
  const importedNames = {};
  (Array.isArray(importedHides) ? importedHides : []).forEach((h) => { importedNames[hideKey(h)] = true; });
  const isPristineSeed = (h) => typeof h.lat !== "number" && SEED_HIDES.some((seed) => seed.name === h.name && seed.note === h.note);
  const droppedIds = {};
  const localHides = (Array.isArray(L(KEYS.hides, [])) ? L(KEYS.hides, []) : [])
    .filter((h) => {
      const drop = !!(h && isPristineSeed(h) && importedNames[hideKey(h)]);
      if (drop && h.id) droppedIds[hideKey(h)] = h.id;
      return !drop;
    });
  /* photos on this phone are linked by hide id: the backup's copy of a
     replaced seed keeps the local id so its photos stay attached */
  const importedKept = (Array.isArray(importedHides) ? importedHides : []).map((h) =>
    (h && droppedIds[hideKey(h)] ? Object.assign({}, h, { id: droppedIds[hideKey(h)] }) : h));
  /* the light tracker set-up and observations travel with a hide: a local hide without
     them takes the backup's, and observations from both are kept */
  const importedByName = {};
  importedKept.forEach((h) => { if (h) importedByName[hideKey(h)] = h; });
  const mergedHides = unionBy(localHides, importedKept, hideKey).map((h) => {
    const other = h && importedByName[hideKey(h)];
    if (!other || other === h || !isObj(other.light)) return h;
    if (!isObj(h.light)) return Object.assign({}, h, { light: other.light });
    const obs = unionBy(Array.isArray(h.light.obs) ? h.light.obs : [], Array.isArray(other.light.obs) ? other.light.obs : [], (o) => (o && o.at + ":" + o.sun) || "");
    return Object.assign({}, h, { light: Object.assign({}, h.light, { obs: obs }) });
  });
  out[KEYS.hides] = JSON.stringify(mergedHides);
  if (local[KEYS.locationGeo] !== undefined || imported[KEYS.locationGeo] !== undefined) {
    const lg = L(KEYS.locationGeo, {}), ig = I(KEYS.locationGeo, {});
    out[KEYS.locationGeo] = JSON.stringify(Object.assign({}, isObj(ig) ? ig : {}, isObj(lg) ? lg : {}));
  }
  out[KEYS.decksEnabled] = JSON.stringify(unionBy(L(KEYS.decksEnabled, []), I(KEYS.decksEnabled, []), (x) => x));
  if (local[KEYS.retired] !== undefined || imported[KEYS.retired] !== undefined) {
    out[KEYS.retired] = JSON.stringify(unionBy(L(KEYS.retired, []), I(KEYS.retired, []), (r) => (r && r.id) || ""));
  }
  /* REVIEW decisions and condition tag choices: this phone's choice wins */
  [KEYS.review, KEYS.conditionTags].forEach((key) => {
    if (local[key] === undefined && imported[key] === undefined) return;
    const lr = L(key, {}), ir = I(key, {});
    const ld = isObj(lr) && isObj(lr.decisions) ? lr.decisions : {};
    const id = isObj(ir) && isObj(ir.decisions) ? ir.decisions : {};
    out[key] = JSON.stringify({
      decisions: Object.assign({}, id, ld),
      later: unionBy(isObj(lr) ? lr.later : [], isObj(ir) ? ir.later : [], (x) => x)
    });
  });
  if (local[KEYS.notFit] !== undefined || imported[KEYS.notFit] !== undefined) {
    out[KEYS.notFit] = JSON.stringify(unionBy(L(KEYS.notFit, []), I(KEYS.notFit, []), (p) => (p && p.c + "|" + p.a) || ""));
  }

  const ls = L(KEYS.locationSessions, {});
  const is = I(KEYS.locationSessions, {});
  const sessions = isObj(ls) ? Object.assign({}, ls) : {};
  if (isObj(is)) {
    Object.keys(is).forEach((locId) => {
      sessions[locId] = unionBy(sessions[locId], is[locId], (s) => (s && s.id) || JSON.stringify(s));
    });
  }
  out[KEYS.locationSessions] = JSON.stringify(sessions);

  ["lastReturn", "sessionCount"].forEach((name) => {
    const a = parseInt(local[KEYS[name]], 10), b = parseInt(imported[KEYS[name]], 10);
    const best = Math.max(isNaN(a) ? 0 : a, isNaN(b) ? 0 : b);
    if (!isNaN(a) || !isNaN(b)) out[KEYS[name]] = String(best);
  });
  const lo = local[KEYS.lastOpened], io = imported[KEYS.lastOpened];
  if (lo || io) out[KEYS.lastOpened] = (lo || "") > (io || "") ? lo : io;

  /* anything else (snapshots, unmatched scores, today's lenses): keep local, else take imported */
  Object.keys(imported).forEach((k) => {
    if (DEVICE_KEYS.indexOf(k) !== -1) return;
    if (!(k in out)) out[k] = imported[k];
  });
  out[SCHEMA_KEY] = local[SCHEMA_KEY] || imported[SCHEMA_KEY];
  return out;
}

/* Prepare an import: migrate the backup's data in memory and count it. */
export function prepareImport(text, textToId) {
  const parsed = parseBackup(text);
  const migrated = migrateMap(parsed.map, textToId, { snapshot: false });
  return {
    exportedAt: parsed.exportedAt,
    fromVersion: parsed.schemaVersion,
    map: migrated,
    counts: summarise(migrated)
  };
}

function readAll(storage) {
  const out = {};
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.indexOf("fth-") === 0) out[k] = storage.getItem(k);
  }
  return out;
}

function snapshotCurrent(storage, now) {
  const current = readAll(storage);
  delete current[PRE_IMPORT_SNAPSHOT_KEY];
  storage.setItem(PRE_IMPORT_SNAPSHOT_KEY, JSON.stringify({ takenAt: now, data: current }));
  return current;
}

export function applyMerge(storage, importedMap, now) {
  const local = snapshotCurrent(storage, now || Date.now());
  const merged = mergeMaps(local, importedMap);
  Object.keys(merged).forEach((k) => {
    if (DEVICE_KEYS.indexOf(k) !== -1) return;
    if (merged[k] !== local[k]) storage.setItem(k, merged[k]);
  });
}

export function applyReplace(storage, importedMap, now) {
  const local = snapshotCurrent(storage, now || Date.now());
  Object.keys(local).forEach((k) => {
    if (DEVICE_KEYS.indexOf(k) !== -1) return;
    storage.removeItem(k);
  });
  Object.keys(importedMap).forEach((k) => {
    if (DEVICE_KEYS.indexOf(k) !== -1) return;
    storage.setItem(k, importedMap[k]);
  });
}

/* Download, or the share sheet on iPhone/iPad where downloads are awkward. */
export async function exportToFile(map) {
  const json = JSON.stringify(buildBackup(map), null, 2);
  const filename = backupFilename();
  const blob = new Blob([json], { type: "application/json" });
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  if (isIOS && typeof File === "function" && navigator.canShare) {
    const file = new File([blob], filename, { type: "application/json" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return { ok: true, filename: filename, via: "share" };
      } catch (e) {
        if (e && e.name === "AbortError") return { ok: false, cancelled: true };
        /* fall through to download */
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { ok: true, filename: filename, via: "download" };
}

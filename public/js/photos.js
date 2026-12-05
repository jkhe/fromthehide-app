/* Photos imported from the phone's library, for hides and locations.
   Only a thumbnail (about 400px on the long edge) and what EXIF says (date,
   GPS) are kept, in IndexedDB on this phone. Photos are never uploaded.
   IndexedDB "fth-photos", store "photos":
   { id, placeKey ("hide:<id>" | "loc:<id>"), thumbData (ArrayBuffer), thumbType,
     width, height,
     lat, lon, hasGps, takenMs, dateKey, minutes, fileName, importedAt } */

import { readExif, parseExifDate } from "./vendor/exif-lite.js";

export const MATCH_RADIUS_M = 50;
export const THUMB_LONG_EDGE = 400;

const DB_NAME = "fth-photos";
const STORE = "photos";
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) { reject(new Error("This browser can't store photos.")); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("placeKey", "placeKey", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Couldn't open photo storage."));
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(store)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error || new Error("Photo storage failed."));
    t.onabort = () => reject(t.error || new Error("Photo storage aborted."));
  }));
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Photo storage failed."));
  });
}

/* The thumbnail is stored as bytes, not a Blob: WebKit refuses Blobs in
   IndexedDB in some contexts, bytes work everywhere. */
export async function savePhoto(rec) {
  const out = Object.assign({}, rec);
  if (rec.thumb instanceof Blob) {
    out.thumbData = await rec.thumb.arrayBuffer();
    out.thumbType = rec.thumb.type || "image/jpeg";
  }
  delete out.thumb;
  return tx("readwrite", (store) => reqP(store.put(out)));
}

function withThumb(rec) {
  if (rec && rec.thumbData) rec.thumb = new Blob([rec.thumbData], { type: rec.thumbType || "image/jpeg" });
  return rec;
}

export function photosFor(placeKey) {
  return tx("readonly", (store) => reqP(store.index("placeKey").getAll(placeKey)))
    .then((list) => (list || []).map(withThumb).sort((a, b) => (a.takenMs || 0) - (b.takenMs || 0)))
    .catch(() => []);
}

export function allPhotos() {
  return tx("readonly", (store) => reqP(store.getAll())).then((list) => (list || []).map(withThumb)).catch(() => []);
}

export function hideKey(id) { return "hide:" + id; }
export function locKey(id) { return "loc:" + id; }

/* ---------- geography ---------- */

export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/* places: [{ key, name, lat, lon }]. The nearest place within MATCH_RADIUS_M, or null. */
export function nearestPlace(lat, lon, places) {
  let best = null;
  places.forEach((p) => {
    if (typeof p.lat !== "number" || typeof p.lon !== "number") return;
    const d = distanceM(lat, lon, p.lat, p.lon);
    if (d <= MATCH_RADIUS_M && (!best || d < best.distance)) best = Object.assign({ distance: d }, p);
  });
  return best;
}

/* "51.4652, -0.0366" (or with a space) -> { lat, lon }, or null. */
export function parseLatLon(text) {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text || "");
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: lat, lon: lon };
}

/* Apple Maps link: no tiles, no map service in the app, just a link out. */
export function appleMapsUrl(lat, lon, name) {
  return "https://maps.apple.com/?ll=" + lat.toFixed(6) + "," + lon.toFixed(6) + (name ? "&q=" + encodeURIComponent(name) : "");
}

/* ---------- reading a picked photo ---------- */

export function makeThumbnail(file) {
  const draw = (source, w, h) => {
    const scale = Math.min(1, THUMB_LONG_EDGE / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    canvas.getContext("2d").drawImage(source, 0, 0, cw, ch);
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ? { blob, width: cw, height: ch } : null), "image/jpeg", 0.8));
  };
  const viaImg = () => new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { draw(img, img.naturalWidth, img.naturalHeight).then((r) => { URL.revokeObjectURL(url); resolve(r); }); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file).then((bmp) => draw(bmp, bmp.width, bmp.height)).catch(viaImg);
  }
  return viaImg();
}

/* -> { file, fileName, hasGps, lat, lon, takenMs, dateKey, minutes, thumb, width, height } */
export async function readPhoto(file) {
  let exif = {};
  try {
    exif = readExif(await file.arrayBuffer());
  } catch (e) {
    exif = {};
  }
  const when = parseExifDate(exif.dateTimeOriginal, exif.offsetTimeOriginal);
  const fallback = new Date(file.lastModified || Date.now());
  const pad = (n) => String(n).padStart(2, "0");
  const thumb = await makeThumbnail(file).catch(() => null);
  return {
    file: file,
    fileName: file.name || "",
    hasGps: typeof exif.lat === "number",
    lat: exif.lat,
    lon: exif.lon,
    hasDate: !!when,
    takenMs: when ? when.ms : fallback.getTime(),
    dateKey: when ? when.dateKey : fallback.getFullYear() + "-" + pad(fallback.getMonth() + 1) + "-" + pad(fallback.getDate()),
    minutes: when ? when.minutes : fallback.getHours() * 60 + fallback.getMinutes(),
    thumb: thumb ? thumb.blob : null,
    width: thumb ? thumb.width : 0,
    height: thumb ? thumb.height : 0
  };
}

/* ---------- sessions from photos ---------- */

/* Photos on one date at one location -> minutes from first to last, to the nearest 5 (at least 5). */
export function durationFromPhotos(photos) {
  const times = photos.map((p) => p.takenMs).filter((t) => typeof t === "number").sort((a, b) => a - b);
  if (times.length < 2) return null;
  const mins = (times[times.length - 1] - times[0]) / 60000;
  return Math.max(5, Math.round(mins / 5) * 5);
}

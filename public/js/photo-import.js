/* LOCATIONS > HIDES > IMPORT PHONE PHOTOS.
   Reads EXIF from photos picked from the library, suggests where each one
   belongs, and does nothing until each suggestion is confirmed:
   - GPS within MATCH_RADIUS_M of a hide or location with a position: ATTACH HERE
   - GPS, nothing near: CREATE HIDE (name it) with that position
   - no GPS: said plainly; attach it by hand to a hide or location
   Photos on the same day at one location suggest that day's session length.
   Thumbnails stay on this phone (IndexedDB). Nothing is uploaded. */

import { KEYS, getArray, getObject, setJSON, makeId, emit } from "./store.js";
import { allLocations } from "./locations.js";
import {
  readPhoto, savePhoto, allPhotos, nearestPlace, durationFromPhotos,
  hideKey, locKey, MATCH_RADIUS_M
} from "./photos.js";
import { count } from "./usage.js";

let pending = [];
const touched = {}; /* "locId|dateKey" -> true, for session suggestions */

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/* ---------- places ---------- */

function hides() {
  return getArray(KEYS.hides);
}

function locationGeo() {
  return getObject(KEYS.locationGeo);
}

/* Every hide and location, with its position when it has one. */
export function places() {
  const geo = locationGeo();
  const out = [];
  hides().forEach((h) => {
    if (!h || !h.id) return;
    out.push({ key: hideKey(h.id), kind: "hide", id: h.id, name: h.name, lat: h.lat, lon: h.lon, locationId: h.locationId || null });
  });
  allLocations().forEach((l) => {
    const g = geo[l.id] || {};
    out.push({ key: locKey(l.id), kind: "loc", id: l.id, name: l.name, group: l.group, lat: g.lat, lon: g.lon, locationId: l.id });
  });
  return out;
}

function placeByKey(key) {
  return places().find((p) => p.key === key) || null;
}

/* Give a place a position if it has none (never moves one that is set). */
function setPositionIfMissing(place, lat, lon) {
  if (typeof lat !== "number" || typeof place.lat === "number") return false;
  if (place.kind === "hide") {
    const list = hides();
    const h = list.find((x) => x && x.id === place.id);
    if (!h) return false;
    h.lat = lat;
    h.lon = lon;
    setJSON(KEYS.hides, list);
  } else {
    const geo = locationGeo();
    geo[place.id] = { lat: lat, lon: lon, at: Date.now() };
    setJSON(KEYS.locationGeo, geo);
  }
  return true;
}

/* ---------- actions (each one only on a tap) ---------- */

async function storePhoto(p, placeKey) {
  await savePhoto({
    id: makeId("p-"),
    placeKey: placeKey,
    thumb: p.thumb,
    width: p.width,
    height: p.height,
    lat: p.hasGps ? p.lat : null,
    lon: p.hasGps ? p.lon : null,
    hasGps: p.hasGps,
    takenMs: p.takenMs,
    dateKey: p.dateKey,
    minutes: p.minutes,
    fileName: p.fileName,
    importedAt: Date.now()
  });
  count("photo-import");
}

async function attach(p, place) {
  await storePhoto(p, place.key);
  const positioned = p.hasGps && setPositionIfMissing(place, p.lat, p.lon);
  if (place.locationId) touched[place.locationId + "|" + p.dateKey] = true;
  emit("locations-reload");
  return "Attached to " + place.name + "." + (positioned ? " Its position is now set from this photo." : "");
}

async function createHide(p, name) {
  const list = hides();
  const hide = { id: makeId("h-"), name: name, note: "", timestamp: Date.now(), locationId: null, lat: p.lat, lon: p.lon };
  list.push(hide);
  setJSON(KEYS.hides, list);
  await storePhoto(p, hideKey(hide.id));
  emit("locations-reload");
  return "New hide \"" + name + "\" created with this photo and its position.";
}

/* ---------- sessions from photos ---------- */

async function sessionSuggestions() {
  const keys = Object.keys(touched);
  if (!keys.length) return [];
  const photos = await allPhotos();
  const byPlace = {};
  places().forEach((pl) => { byPlace[pl.key] = pl; });
  const sessions = getObject(KEYS.locationSessions);
  const out = [];
  keys.forEach((k) => {
    const [locId, dateKey] = k.split("|");
    const here = photos.filter((ph) => ph.dateKey === dateKey && byPlace[ph.placeKey] && byPlace[ph.placeKey].locationId === locId);
    const minutes = durationFromPhotos(here);
    if (!minutes) return;
    const times = here.map((ph) => ph.minutes).sort((a, b) => a - b);
    const existing = (Array.isArray(sessions[locId]) ? sessions[locId] : []).filter((s) => s.date === dateKey);
    const entered = existing.find((s) => typeof s.minutes === "number");
    const empty = existing.find((s) => s.minutes === null || s.minutes === undefined);
    out.push({
      locId, dateKey, minutes, count: here.length,
      from: times[0], to: times[times.length - 1],
      name: (byPlace[locKey(locId)] || {}).name || locId,
      entered: entered ? entered.minutes : null,
      emptySessionId: empty ? empty.id : null
    });
  });
  return out;
}

function applySession(sug) {
  const sessions = getObject(KEYS.locationSessions);
  const list = Array.isArray(sessions[sug.locId]) ? sessions[sug.locId] : [];
  const sameDay = list.filter((s) => s.date === sug.dateKey);
  /* never overwrite a duration that was entered */
  if (sameDay.some((s) => typeof s.minutes === "number")) return "Left as it is: you entered a duration for that day.";
  const empty = sameDay.find((s) => s.minutes === null || s.minutes === undefined);
  if (empty) {
    empty.minutes = sug.minutes;
  } else {
    list.push({ id: makeId("s-"), date: sug.dateKey, minutes: sug.minutes, notes: "", instinctive: 0, considered: 0, createdAt: Date.now() });
    count("session");
  }
  sessions[sug.locId] = list;
  setJSON(KEYS.locationSessions, sessions);
  emit("locations-reload");
  return "Session saved: " + sug.minutes + " min.";
}

/* ---------- rendering ---------- */

const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");

function dateLabel(dateKey) {
  const d = new Date(dateKey + "T12:00:00");
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function placeSelect(selectedKey) {
  const sel = el("select", "field photo-place-select");
  sel.setAttribute("aria-label", "Attach to");
  const none = el("option", "", "choose a hide or location");
  none.value = "";
  sel.appendChild(none);
  const groups = {};
  const order = [];
  places().forEach((pl) => {
    const g = pl.kind === "hide" ? "HIDES" : pl.group;
    if (!groups[g]) { groups[g] = []; order.push(g); }
    groups[g].push(pl);
  });
  order.forEach((g) => {
    const og = document.createElement("optgroup");
    og.label = g;
    groups[g].forEach((pl) => {
      const o = el("option", "", pl.name);
      o.value = pl.key;
      og.appendChild(o);
    });
    sel.appendChild(og);
  });
  sel.value = selectedKey || "";
  return sel;
}

function renderCard(p, index) {
  const card = el("div", "photo-card");
  card.dataset.index = String(index);
  const top = el("div", "photo-card-top");
  if (p.thumb) {
    const img = el("img", "photo-thumb");
    img.alt = p.fileName || "photo";
    const url = URL.createObjectURL(p.thumb);
    img.addEventListener("load", () => URL.revokeObjectURL(url), { once: true });
    img.src = url;
    top.appendChild(img);
  } else {
    top.appendChild(el("div", "photo-thumb photo-thumb-none", "no preview"));
  }
  const info = el("div", "photo-card-info");
  info.appendChild(el("div", "photo-card-when", p.hasDate ? dateLabel(p.dateKey) + ", " + hhmm(p.minutes) : "No date in this photo (" + dateLabel(p.dateKey) + " from the file)"));
  top.appendChild(info);
  card.appendChild(top);

  const result = el("div", "status-line photo-result");
  const actions = el("div", "photo-actions");
  const done = (msg) => {
    actions.remove();
    result.textContent = msg;
    p.resolved = true;
    renderSessions();
  };
  const button = (label, fn, cls) => {
    const b = el("button", cls || "log-add-btn", label);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        const msg = await fn();
        if (msg) done(msg);
        else b.disabled = false;
      } catch (e) {
        result.textContent = (e && e.message) || "That didn't work.";
        b.disabled = false;
      }
    });
    return b;
  };
  const attachByHand = (labelText) => {
    const row = el("div", "photo-attach-row");
    const sel = placeSelect("");
    row.appendChild(sel);
    row.appendChild(button(labelText || "ATTACH", async () => {
      const pl = placeByKey(sel.value);
      if (!pl) { result.textContent = "Choose a hide or location first."; return null; }
      return attach(p, pl);
    }));
    return row;
  };

  if (!p.hasGps) {
    info.appendChild(el("div", "photo-card-where photo-no-gps", "No location in this photo."));
    actions.appendChild(attachByHand());
  } else {
    const near = nearestPlace(p.lat, p.lon, places());
    if (near) {
      info.appendChild(el("div", "photo-card-where", Math.round(near.distance) + " m from " + near.name + "."));
      const row = el("div", "photo-buttons");
      row.appendChild(button("ATTACH HERE", () => attach(p, near)));
      row.appendChild(button("skip", async () => "Skipped. Nothing saved.", "locations-link-btn"));
      actions.appendChild(row);
      actions.appendChild(attachByHand("ATTACH ELSEWHERE"));
    } else {
      info.appendChild(el("div", "photo-card-where", "Nothing within " + MATCH_RADIUS_M + " m. New hide here?"));
      const nameRow = el("div", "photo-attach-row");
      const name = el("input", "field");
      name.type = "text";
      name.placeholder = "name this hide";
      name.setAttribute("aria-label", "Name for the new hide");
      name.value = "";
      nameRow.appendChild(name);
      nameRow.appendChild(button("CREATE HIDE", async () => {
        const n = name.value.trim();
        if (!n) { result.textContent = "Give the hide a name first."; name.focus(); return null; }
        return createHide(p, n);
      }));
      actions.appendChild(nameRow);
      actions.appendChild(attachByHand("ATTACH INSTEAD"));
      const skipRow = el("div", "photo-buttons");
      skipRow.appendChild(button("skip", async () => "Skipped. Nothing saved.", "locations-link-btn"));
      actions.appendChild(skipRow);
    }
  }
  card.appendChild(actions);
  card.appendChild(result);
  return card;
}

async function renderSessions() {
  const box = document.getElementById("photo-sessions");
  if (!box) return;
  const list = await sessionSuggestions();
  box.innerHTML = "";
  if (!list.length) return;
  box.appendChild(el("div", "family-label", "SESSIONS FROM PHOTOS"));
  list.forEach((sug) => {
    const row = el("div", "photo-session");
    row.appendChild(el("div", "photo-session-text",
      sug.name + ", " + dateLabel(sug.dateKey) + ": " + sug.count + " photos from " + hhmm(sug.from) + " to " + hhmm(sug.to) + ", about " + sug.minutes + " min."));
    const status = el("div", "status-line");
    if (sug.entered !== null) {
      status.textContent = "You entered " + sug.entered + " min for that day. Left as it is.";
    } else {
      const b = el("button", "log-add-btn", sug.emptySessionId ? "SET " + sug.minutes + " MIN" : "ADD SESSION, " + sug.minutes + " MIN");
      b.addEventListener("click", () => {
        status.textContent = applySession(sug);
        b.remove();
      });
      row.appendChild(b);
    }
    row.appendChild(status);
    box.appendChild(row);
  });
}

async function handleFiles(files) {
  const panel = document.getElementById("photo-import-panel");
  panel.innerHTML = "";
  const status = el("div", "status-line", "Reading " + files.length + (files.length === 1 ? " photo…" : " photos…"));
  panel.appendChild(status);
  pending = [];
  for (const f of files) pending.push(await readPhoto(f));
  const withGps = pending.filter((p) => p.hasGps).length;
  status.textContent = pending.length + (pending.length === 1 ? " photo: " : " photos: ") +
    withGps + " with a location, " + (pending.length - withGps) + " without. Nothing is saved until you choose.";
  pending.forEach((p, i) => panel.appendChild(renderCard(p, i)));
  const sessions = el("div", "photo-sessions");
  sessions.id = "photo-sessions";
  panel.appendChild(sessions);
  const close = el("button", "locations-link-btn photo-import-done", "done");
  close.addEventListener("click", () => {
    panel.innerHTML = "";
    pending = [];
    Object.keys(touched).forEach((k) => { delete touched[k]; });
  });
  panel.appendChild(close);
}

export function initPhotoImport() {
  const input = document.getElementById("photo-import-input");
  if (!input) return;
  input.addEventListener("change", () => {
    const files = Array.from(input.files || []);
    input.value = "";
    if (files.length) handleFiles(files);
  });
}

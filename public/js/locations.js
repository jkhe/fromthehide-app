/* LOCATIONS tab: LOCAL, MINE, OCCASIONAL; per-location sessions; HIDES. */

import {
  KEYS, getArray, getObject, setJSON, makeId, formatShortDate, formatDateKey, localDateKey, on
} from "./store.js";
import { LOCAL_LOCATIONS, OCCASIONAL_SECTIONS } from "./data.js";
import { wireSubnav, openSheet, closeSheet } from "./nav.js";
import { photosFor, hideKey, locKey, appleMapsUrl, parseLatLon } from "./photos.js";
import { initPhotoImport } from "./photo-import.js";
import { openHideLight, hideLightSummary } from "./light-tracker.js";
import { count } from "./usage.js";

let removedIds = [];
let customLocations = [];
let sessions = {};
let hides = [];
let geo = {};

function loadAll() {
  removedIds = getArray(KEYS.locationsRemoved);
  customLocations = getArray(KEYS.locationsCustom);
  sessions = getObject(KEYS.locationSessions);
  hides = getArray(KEYS.hides);
  geo = getObject(KEYS.locationGeo);
}

/* ---------- positions and photos (optional, from imported photos or typed) ---------- */
function hasPos(p) {
  return !!p && typeof p.lat === "number" && typeof p.lon === "number";
}

/* Position line: "51.46520, -0.03660  OPEN IN MAPS  clear", or "+ position". */
function positionBlock(pos, name, onSet, onClear) {
  const box = document.createElement("div");
  box.className = "place-pos";
  if (hasPos(pos)) {
    const t = document.createElement("span");
    t.className = "place-pos-text";
    t.textContent = pos.lat.toFixed(5) + ", " + pos.lon.toFixed(5);
    box.appendChild(t);
    const a = document.createElement("a");
    a.className = "place-maps-link";
    a.href = appleMapsUrl(pos.lat, pos.lon, name);
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "open in Maps";
    box.appendChild(a);
    const clear = document.createElement("button");
    clear.className = "place-pos-clear";
    clear.textContent = "clear";
    clear.setAttribute("aria-label", "Clear position of " + name);
    clear.addEventListener("click", () => {
      if (window.confirm("Clear the position of " + name + "? Its photos are kept.")) onClear();
    });
    box.appendChild(clear);
    return box;
  }
  const add = document.createElement("button");
  add.className = "hide-entry-loc";
  add.textContent = "+ position";
  add.addEventListener("click", () => {
    const row = document.createElement("div");
    row.className = "place-pos-edit";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "field";
    input.placeholder = "51.4652, -0.0366";
    input.setAttribute("aria-label", "Position of " + name);
    input.setAttribute("inputmode", "decimal");
    const set = document.createElement("button");
    set.className = "log-add-btn";
    set.textContent = "SET";
    const msg = document.createElement("div");
    msg.className = "status-line";
    const go = () => {
      const p = parseLatLon(input.value);
      if (!p) { msg.textContent = "Type it as latitude, longitude."; return; }
      onSet(p);
    };
    set.addEventListener("click", go);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    row.appendChild(input);
    row.appendChild(set);
    box.replaceChildren(row, msg);
    input.focus();
  });
  box.appendChild(add);
  return box;
}

/* Thumbnails for a hide or location, from this phone's photo store. */
function photoStrip(placeKey, max) {
  const strip = document.createElement("div");
  strip.className = "place-photos";
  photosFor(placeKey).then((list) => {
    list.sort((a, b) => (a.takenMs || 0) - (b.takenMs || 0));
    list.slice(0, max).forEach((ph) => {
      if (!ph.thumb) return;
      const img = document.createElement("img");
      img.className = "place-photo";
      img.alt = ph.fileName || "photo";
      const url = URL.createObjectURL(ph.thumb);
      img.addEventListener("load", () => URL.revokeObjectURL(url), { once: true });
      img.src = url;
      strip.appendChild(img);
    });
    if (list.length > max) {
      const more = document.createElement("span");
      more.className = "place-photos-more";
      more.textContent = "+" + (list.length - max);
      strip.appendChild(more);
    }
  }).catch(() => {});
  return strip;
}

function setLocationPos(id, p) {
  geo = getObject(KEYS.locationGeo);
  if (p) geo[id] = { lat: p.lat, lon: p.lon, at: Date.now() };
  else delete geo[id];
  setJSON(KEYS.locationGeo, geo);
}

function setHidePos(entry, p) {
  if (p) { entry.lat = p.lat; entry.lon = p.lon; }
  else { delete entry.lat; delete entry.lon; }
  saveHides();
}
let shortlistOnly = false;
const openSubsections = {};

/* ---------- lookups ---------- */
export function allLocations() {
  const out = [];
  LOCAL_LOCATIONS.forEach((l) => out.push({ id: l.id, name: l.name, group: "LOCAL" }));
  customLocations.forEach((l) => out.push({ id: l.id, name: l.name, group: "MINE" }));
  OCCASIONAL_SECTIONS.forEach((s) => s.locations.forEach((l) => out.push({ id: l.id, name: l.name, group: s.name })));
  return out;
}

function locationName(id) {
  const hit = allLocations().find((l) => l.id === id);
  return hit ? hit.name : null;
}

function totalKeptCount() {
  let fixedTotal = LOCAL_LOCATIONS.length;
  OCCASIONAL_SECTIONS.forEach((s) => { fixedTotal += s.locations.length; });
  const fixedIds = {};
  LOCAL_LOCATIONS.forEach((l) => { fixedIds[l.id] = true; });
  OCCASIONAL_SECTIONS.forEach((s) => s.locations.forEach((l) => { fixedIds[l.id] = true; }));
  const removedFixed = removedIds.filter((id) => fixedIds[id]).length;
  return fixedTotal - removedFixed + customLocations.length;
}

function sessionsFor(id) {
  return Array.isArray(sessions[id]) ? sessions[id] : [];
}

function saveSessions() {
  setJSON(KEYS.locationSessions, sessions);
}

/* ---------- list ---------- */
function renderLocationRow(loc, isCustom) {
  const row = document.createElement("div");
  row.className = "location-row";

  const toggleZone = document.createElement("button");
  toggleZone.className = "location-toggle-zone";

  if (isCustom) {
    const xSpan = document.createElement("span");
    xSpan.className = "location-delete-x";
    xSpan.textContent = "×";
    toggleZone.appendChild(xSpan);
    toggleZone.setAttribute("aria-label", "Delete " + loc.name);
    toggleZone.addEventListener("click", () => {
      const n = sessionsFor(loc.id).length;
      if (n > 0 && !window.confirm("Delete " + loc.name + "? Its " + n + " session" + (n === 1 ? "" : "s") + " will be kept in your backup data but hidden.")) return;
      const idx = customLocations.findIndex((l) => l.id === loc.id);
      if (idx !== -1) {
        customLocations.splice(idx, 1);
        setJSON(KEYS.locationsCustom, customLocations);
        renderAll();
      }
    });
  } else {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "location-checkbox";
    checkbox.checked = removedIds.indexOf(loc.id) === -1;
    checkbox.setAttribute("aria-label", "Keep " + loc.name);
    checkbox.addEventListener("change", () => {
      const idx = removedIds.indexOf(loc.id);
      if (!checkbox.checked && idx === -1) removedIds.push(loc.id);
      if (checkbox.checked && idx !== -1) removedIds.splice(idx, 1);
      setJSON(KEYS.locationsRemoved, removedIds);
      renderAll();
    });
    toggleZone.appendChild(checkbox);
  }

  const nameZone = document.createElement("button");
  nameZone.className = "location-name-zone";
  if (!isCustom && removedIds.indexOf(loc.id) !== -1) nameZone.classList.add("removed");
  nameZone.textContent = loc.name;
  nameZone.addEventListener("click", () => openDetail(loc.id, loc.name));

  row.appendChild(toggleZone);
  row.appendChild(nameZone);

  const n = sessionsFor(loc.id).length;
  if (n > 0) {
    const count = document.createElement("span");
    count.className = "session-count";
    count.textContent = String(n);
    count.setAttribute("aria-label", n + " sessions");
    row.appendChild(count);
  }
  return row;
}

function visible(loc) {
  return !shortlistOnly || removedIds.indexOf(loc.id) === -1;
}

function heading(text) {
  const h = document.createElement("div");
  h.className = "section-heading";
  h.textContent = text;
  return h;
}

function normaliseArea(text) {
  return (text || "MINE").trim().toUpperCase();
}

function renderAll() {
  const el = document.getElementById("locations-sections");
  el.innerHTML = "";

  /* LOCAL */
  el.appendChild(heading("LOCAL"));
  const localGroup = document.createElement("div");
  localGroup.className = "location-section";
  localGroup.style.paddingTop = "4px";
  LOCAL_LOCATIONS.filter(visible).forEach((loc) => localGroup.appendChild(renderLocationRow(loc, false)));
  el.appendChild(localGroup);

  /* MINE: custom locations; an optional area shows as a subheading */
  el.appendChild(heading("MINE"));
  const mineGroup = document.createElement("div");
  mineGroup.className = "location-section";
  mineGroup.style.paddingTop = "4px";
  if (customLocations.length === 0) {
    const empty = document.createElement("div");
    empty.className = "location-empty";
    empty.textContent = "None yet. Use + ADD LOCATION.";
    mineGroup.appendChild(empty);
  } else {
    const byArea = {};
    const order = [];
    customLocations.forEach((loc) => {
      const key = normaliseArea(loc.section);
      if (!byArea[key]) { byArea[key] = []; order.push(key); }
      byArea[key].push(loc);
    });
    /* untitled ("MINE") first, then areas in first-seen order */
    order.sort((a, b) => (a === "MINE" ? -1 : b === "MINE" ? 1 : 0));
    order.forEach((key) => {
      if (key !== "MINE") {
        const label = document.createElement("div");
        label.className = "family-label";
        label.style.marginTop = "14px";
        label.textContent = key;
        mineGroup.appendChild(label);
      }
      byArea[key].forEach((loc) => mineGroup.appendChild(renderLocationRow(loc, true)));
    });
  }
  el.appendChild(mineGroup);

  /* OCCASIONAL: original sections, collapsed by default */
  el.appendChild(heading("OCCASIONAL"));
  const occGroup = document.createElement("div");
  occGroup.className = "location-section";
  occGroup.style.paddingTop = "0";
  OCCASIONAL_SECTIONS.forEach((section) => {
    const locs = section.locations.filter(visible);
    if (locs.length === 0) return;
    const isOpen = !!openSubsections[section.name];
    const toggle = document.createElement("button");
    toggle.className = "subsection-toggle";
    toggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    const name = document.createElement("span");
    name.textContent = (isOpen ? "− " : "+ ") + section.name;
    const count = document.createElement("span");
    count.className = "count";
    count.textContent = String(locs.length);
    toggle.appendChild(name);
    toggle.appendChild(count);
    toggle.addEventListener("click", () => {
      openSubsections[section.name] = !isOpen;
      renderAll();
    });
    occGroup.appendChild(toggle);
    if (isOpen) locs.forEach((loc) => occGroup.appendChild(renderLocationRow(loc, false)));
  });
  el.appendChild(occGroup);

  const spacer = document.createElement("div");
  spacer.className = "swatch-bottom-spacer";
  el.appendChild(spacer);

  document.getElementById("shortlist-count").textContent = totalKeptCount() + " kept";
  renderHideLocationOptions(document.getElementById("hide-location-select"), null);
}

/* ---------- detail: sessions ---------- */
let detailId = null;
let editingSessionId = null;
const stepVals = { instinctive: 0, considered: 0 };

function formatMinutes(total) {
  if (!total) return "0m";
  const h = Math.floor(total / 60), m = total % 60;
  if (h === 0) return m + "m";
  return h + "h" + (m ? " " + m + "m" : "");
}

function renderTotals() {
  const el = document.getElementById("loc-totals");
  const list = sessionsFor(detailId);
  let minutes = 0, inst = 0, cons = 0;
  list.forEach((s) => {
    minutes += Number(s.minutes) || 0;
    inst += Number(s.instinctive) || 0;
    cons += Number(s.considered) || 0;
  });
  el.innerHTML = "";
  if (list.length === 0) return;

  const row = document.createElement("div");
  row.className = "loc-totals-row";
  [[list.length, list.length === 1 ? "session" : "sessions"], [formatMinutes(minutes), "total time"]].forEach((pair) => {
    const cell = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = String(pair[0]);
    cell.appendChild(strong);
    cell.appendChild(document.createTextNode(pair[1]));
    row.appendChild(cell);
  });
  el.appendChild(row);

  const ic = document.createElement("div");
  ic.className = "ic-row";
  const nums = document.createElement("div");
  nums.className = "ic-numbers";
  const l = document.createElement("span");
  l.textContent = "instinctive " + inst;
  const r = document.createElement("span");
  r.textContent = cons + " considered";
  nums.appendChild(l);
  nums.appendChild(r);
  ic.appendChild(nums);
  const bar = document.createElement("div");
  bar.className = "ic-bar";
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", inst + " instinctive, " + cons + " considered");
  if (inst + cons > 0) {
    const bi = document.createElement("div");
    bi.className = "ic-bar-instinctive";
    bi.style.width = (inst / (inst + cons) * 100) + "%";
    const bc = document.createElement("div");
    bc.className = "ic-bar-considered";
    bc.style.width = (cons / (inst + cons) * 100) + "%";
    bar.appendChild(bi);
    bar.appendChild(bc);
  }
  ic.appendChild(bar);
  el.appendChild(ic);
}

function renderSessions() {
  const listEl = document.getElementById("location-detail-list");
  listEl.innerHTML = "";
  const list = sessionsFor(detailId);
  if (list.length === 0) {
    const empty = document.createElement("div");
    empty.className = "log-empty";
    empty.textContent = "Nothing logged here yet. Come back and add to it.";
    listEl.appendChild(empty);
    return;
  }
  const sorted = list.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  sorted.forEach((s) => {
    const row = document.createElement("div");
    row.className = "session-entry";

    const main = document.createElement("button");
    main.className = "session-main settings-row-main";
    main.setAttribute("aria-label", "Edit session on " + formatDateKey(s.date));
    const head = document.createElement("div");
    head.className = "session-head";
    head.textContent = formatDateKey(s.date) + (s.minutes ? " · " + formatMinutes(Number(s.minutes)) : "");
    main.appendChild(head);
    if (s.instinctive || s.considered) {
      const meta = document.createElement("div");
      meta.className = "session-meta";
      meta.textContent = (s.instinctive || 0) + " instinctive · " + (s.considered || 0) + " considered";
      main.appendChild(meta);
    }
    if (s.notes) {
      const notes = document.createElement("div");
      notes.className = "session-notes";
      notes.textContent = s.notes;
      main.appendChild(notes);
    }
    main.addEventListener("click", () => openSessionForm(s));

    const del = document.createElement("button");
    del.className = "log-delete-btn";
    del.textContent = "×";
    del.setAttribute("aria-label", "Delete session");
    del.addEventListener("click", () => {
      if (!window.confirm("Delete the session on " + formatDateKey(s.date) + "?")) return;
      const arr = sessionsFor(detailId);
      const idx = arr.indexOf(s);
      if (idx !== -1) {
        arr.splice(idx, 1);
        sessions[detailId] = arr;
        saveSessions();
        renderDetail();
      }
    });

    row.appendChild(main);
    row.appendChild(del);
    listEl.appendChild(row);
  });
}

function renderDetailHides() {
  const el = document.getElementById("location-hides");
  el.innerHTML = "";
  const linked = hides.filter((h) => h.locationId === detailId);
  if (linked.length === 0) return;
  const label = document.createElement("div");
  label.className = "family-label location-hides-title";
  label.textContent = "HIDES HERE";
  el.appendChild(label);
  linked.forEach((h) => {
    const row = document.createElement("div");
    row.className = "log-entry";
    const main = document.createElement("div");
    main.className = "log-entry-main";
    const n = document.createElement("div");
    n.className = "hide-entry-name";
    n.textContent = h.name;
    main.appendChild(n);
    if (h.note) {
      const note = document.createElement("div");
      note.className = "log-entry-note";
      note.textContent = h.note;
      main.appendChild(note);
    }
    if (hasPos(h)) {
      const a = document.createElement("a");
      a.className = "place-maps-link";
      a.href = appleMapsUrl(h.lat, h.lon, h.name);
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "open in Maps";
      main.appendChild(a);
    }
    row.appendChild(main);
    el.appendChild(row);
  });
}

function renderDetailPlace() {
  const el = document.getElementById("location-place");
  if (!el) return;
  el.innerHTML = "";
  const name = locationName(detailId) || "";
  el.appendChild(positionBlock(geo[detailId], name,
    (p) => { setLocationPos(detailId, p); renderDetailPlace(); },
    () => { setLocationPos(detailId, null); renderDetailPlace(); }));
  el.appendChild(photoStrip(locKey(detailId), 12));
}

function renderDetail() {
  renderTotals();
  renderDetailPlace();
  renderSessions();
  renderDetailHides();
}

function setStep(kind, val) {
  stepVals[kind] = Math.max(0, val);
  document.getElementById("session-" + kind).textContent = String(stepVals[kind]);
}

function openSessionForm(existing) {
  const form = document.getElementById("session-form");
  editingSessionId = existing ? existing.id : null;
  document.getElementById("session-date").value = existing ? existing.date : localDateKey();
  document.getElementById("session-minutes").value = existing && existing.minutes ? String(existing.minutes) : "";
  document.getElementById("session-notes").value = existing ? (existing.notes || "") : "";
  setStep("instinctive", existing ? Number(existing.instinctive) || 0 : 0);
  setStep("considered", existing ? Number(existing.considered) || 0 : 0);
  document.getElementById("session-save-btn").textContent = existing ? "SAVE CHANGES" : "SAVE SESSION";
  form.hidden = false;
  document.getElementById("session-form-toggle").hidden = true;
  if (existing) form.scrollIntoView({ block: "start" });
}

function closeSessionForm() {
  document.getElementById("session-form").hidden = true;
  document.getElementById("session-form-toggle").hidden = false;
  editingSessionId = null;
}

function saveSessionForm() {
  const date = document.getElementById("session-date").value || localDateKey();
  const minutesRaw = document.getElementById("session-minutes").value.trim();
  const minutes = minutesRaw === "" ? null : Math.max(0, Math.round(Number(minutesRaw)) || 0);
  const notes = document.getElementById("session-notes").value.replace(/\s+$/, "");
  const arr = sessionsFor(detailId);
  if (editingSessionId) {
    const s = arr.find((x) => x.id === editingSessionId);
    if (s) {
      s.date = date;
      s.minutes = minutes;
      s.notes = notes;
      s.instinctive = stepVals.instinctive;
      s.considered = stepVals.considered;
    }
  } else {
    arr.push({
      id: makeId("s-"),
      date: date,
      minutes: minutes,
      notes: notes,
      instinctive: stepVals.instinctive,
      considered: stepVals.considered,
      createdAt: Date.now()
    });
    count("session");
  }
  sessions[detailId] = arr;
  saveSessions();
  closeSessionForm();
  renderDetail();
  renderAll();
}

function openDetail(id, name) {
  detailId = id;
  document.getElementById("location-detail-name").textContent = name;
  closeSessionForm();
  renderDetail();
  openSheet(document.getElementById("location-detail-overlay"));
}

/* ---------- HIDES ---------- */
function renderHideLocationOptions(select, selectedId) {
  const keep = select.value;
  select.innerHTML = "";
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "no location";
  select.appendChild(none);
  const groups = {};
  const order = [];
  allLocations().forEach((l) => {
    if (!groups[l.group]) { groups[l.group] = []; order.push(l.group); }
    groups[l.group].push(l);
  });
  order.forEach((g) => {
    const og = document.createElement("optgroup");
    og.label = g;
    groups[g].forEach((l) => {
      const o = document.createElement("option");
      o.value = l.id;
      o.textContent = l.name;
      og.appendChild(o);
    });
    select.appendChild(og);
  });
  /* null = keep whatever was selected before the options were rebuilt */
  select.value = (selectedId === null ? keep : selectedId) || "";
}

function saveHides() {
  setJSON(KEYS.hides, hides);
}

function renderHides() {
  const listEl = document.getElementById("hides-list");
  listEl.innerHTML = "";
  if (hides.length === 0) {
    const empty = document.createElement("div");
    empty.className = "log-empty";
    empty.textContent = "No hides logged yet.";
    listEl.appendChild(empty);
    return;
  }
  const sorted = hides.slice().sort((a, b) => b.timestamp - a.timestamp);
  sorted.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "log-entry";
    row.style.alignItems = "flex-start";

    const main = document.createElement("div");
    main.className = "hide-entry-main";
    const nameEl = document.createElement("div");
    nameEl.className = "hide-entry-name";
    nameEl.textContent = entry.name;
    main.appendChild(nameEl);
    if (entry.note) {
      const noteEl = document.createElement("div");
      noteEl.className = "log-entry-note";
      noteEl.textContent = entry.note;
      main.appendChild(noteEl);
    }
    const locBtn = document.createElement("button");
    locBtn.className = "hide-entry-loc";
    const ln = entry.locationId ? locationName(entry.locationId) : null;
    locBtn.textContent = ln ? "at " + ln : "+ link a location";
    locBtn.addEventListener("click", () => {
      const sel = document.createElement("select");
      sel.className = "field hide-loc-edit";
      sel.setAttribute("aria-label", "Location for " + entry.name);
      renderHideLocationOptions(sel, entry.locationId || "");
      sel.addEventListener("change", () => {
        entry.locationId = sel.value || null;
        saveHides();
        renderHides();
      });
      locBtn.replaceWith(sel);
      sel.focus();
    });
    main.appendChild(locBtn);
    main.appendChild(positionBlock(entry, entry.name,
      (p) => { setHidePos(entry, p); renderHides(); },
      () => { setHidePos(entry, null); renderHides(); }));
    if (entry.id) main.appendChild(photoStrip(hideKey(entry.id), 4));
    if (entry.id) {
      const lightBtn = document.createElement("button");
      lightBtn.className = "hide-entry-loc hide-light-link";
      lightBtn.textContent = hideLightSummary(entry);
      lightBtn.setAttribute("aria-label", "Light tracker for " + entry.name);
      lightBtn.addEventListener("click", () => openHideLight(entry.id));
      main.appendChild(lightBtn);
    }

    const dateEl = document.createElement("div");
    dateEl.className = "log-entry-date";
    dateEl.textContent = formatShortDate(entry.timestamp);

    const delBtn = document.createElement("button");
    delBtn.className = "log-delete-btn";
    delBtn.textContent = "×";
    delBtn.setAttribute("aria-label", "Delete hide");
    delBtn.addEventListener("click", () => {
      const idx = hides.indexOf(entry);
      if (idx !== -1) {
        hides.splice(idx, 1);
        saveHides();
        renderHides();
      }
    });

    row.appendChild(main);
    row.appendChild(dateEl);
    row.appendChild(delBtn);
    listEl.appendChild(row);
  });
}

export function initLocations() {
  loadAll();
  wireSubnav(".loc-subnav-btn", "locsubview", {
    all: document.getElementById("locsubview-all"),
    hides: document.getElementById("locsubview-hides")
  });

  const shortlistBtn = document.getElementById("shortlist-toggle-btn");
  shortlistBtn.addEventListener("click", () => {
    shortlistOnly = !shortlistOnly;
    shortlistBtn.textContent = shortlistOnly ? "SHOW ALL" : "SHOW SHORTLIST";
    renderAll();
  });

  const linkBtn = document.getElementById("add-location-link-btn");
  const form = document.getElementById("add-location-form");
  const input = document.getElementById("add-location-input");
  const areaInput = document.getElementById("add-location-section-input");
  linkBtn.addEventListener("click", () => {
    const showing = form.style.display !== "none";
    form.style.display = showing ? "none" : "flex";
    if (!showing) input.focus();
  });
  function submitAdd() {
    const name = input.value.trim();
    if (!name) return;
    const section = areaInput.value.trim();
    customLocations.push({ id: makeId(""), name: name, section: section || "MINE" });
    setJSON(KEYS.locationsCustom, customLocations);
    input.value = "";
    areaInput.value = "";
    form.style.display = "none";
    renderAll();
  }
  document.getElementById("add-location-submit-btn").addEventListener("click", submitAdd);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") submitAdd(); });
  areaInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submitAdd(); });

  /* detail sheet */
  const sheet = document.getElementById("location-detail-overlay");
  document.getElementById("location-detail-back-btn").addEventListener("click", () => {
    closeSheet(sheet);
    detailId = null;
  });
  document.getElementById("session-form-toggle").addEventListener("click", () => openSessionForm(null));
  document.getElementById("session-cancel-btn").addEventListener("click", closeSessionForm);
  document.getElementById("session-save-btn").addEventListener("click", saveSessionForm);
  document.querySelectorAll(".stepper").forEach((st) => {
    const kind = st.dataset.stepper;
    st.querySelectorAll(".stepper-btn").forEach((btn) => {
      btn.addEventListener("click", () => setStep(kind, stepVals[kind] + parseInt(btn.dataset.step, 10)));
    });
  });

  /* hides */
  const hideName = document.getElementById("hide-name-input");
  const hideNote = document.getElementById("hide-note-input");
  const hideLoc = document.getElementById("hide-location-select");
  function submitHide() {
    const name = hideName.value.trim();
    const note = hideNote.value.trim();
    if (!name) return;
    hides.push({ id: makeId("h-"), name: name, note: note, timestamp: Date.now(), locationId: hideLoc.value || null });
    saveHides();
    hideName.value = "";
    hideNote.value = "";
    hideLoc.value = "";
    renderHides();
  }
  document.getElementById("hide-add-btn").addEventListener("click", submitHide);
  hideName.addEventListener("keydown", (e) => { if (e.key === "Enter") submitHide(); });
  hideNote.addEventListener("keydown", (e) => { if (e.key === "Enter") submitHide(); });

  renderAll();
  renderHides();
  initPhotoImport();
  on("locations-reload", () => {
    loadAll();
    renderAll();
    renderHides();
    if (detailId) renderDetail();
  });
}

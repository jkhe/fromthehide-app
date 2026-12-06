/* LIGHT TRACKER screens: the hide's light page (DESK > LOCATIONS AND HIDES > a hide >
   light tracker), and the HIDES TODAY part of the CONDITIONS view. */

import { on, emit } from "./store.js";
import { openSheet, closeSheet } from "./nav.js";
import {
  findHide, isSetUp, hasPosition, setUpHides, setTarget, setPosition, addObservation, removeObservation,
  clearLight, windowsInWords
} from "./light-data.js";
import { cleanTarget, compassWord, norm360, predictNow, theTarget, DEFAULT_TARGET_WIDTH_M } from "./light-geom.js";
import { buildingsEntry, buildingsFor, fetchBuildings, buildingsWords, isStale } from "./buildings.js";
import { londonParts, addDays, hhmm, dayName } from "./conditions.js";
import { getWeather } from "./weather.js";
import { photosFor, hideKey, parseLatLon } from "./photos.js";
import { setHidesTodayRenderer } from "./conditions-view.js";

let currentId = null;
const triedFetch = {};
let aim = null; /* { handler, readings } while AIM is running */

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label, cls, fn) {
  const b = el("button", cls || "log-add-btn", label);
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}

function section(title) {
  const s = el("div", "sheet-section light-section");
  if (title) s.appendChild(el("div", "family-label", title));
  return s;
}

function degWords(d) {
  return Math.round(norm360(d)) + "\u00b0 " + compassWord(d);
}

/* ---------- compass AIM (iPhone: permission asked on the tap) ---------- */

function stopAim() {
  if (aim && aim.handler) window.removeEventListener("deviceorientation", aim.handler, true);
  aim = null;
}

function circularMean(list) {
  let x = 0, y = 0;
  list.forEach((d) => { x += Math.sin(d * Math.PI / 180); y += Math.cos(d * Math.PI / 180); });
  return norm360(Math.atan2(x, y) * 180 / Math.PI);
}

async function startAim(live, status) {
  stopAim();
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== "granted") throw new Error("The compass wasn't allowed. Use the dial instead.");
    } else if (typeof DeviceOrientationEvent === "undefined") {
      throw new Error("This phone has no compass the app can read. Use the dial instead.");
    }
  } catch (e) {
    status.textContent = e.message || "The compass isn't available. Use the dial instead.";
    return false;
  }
  aim = { readings: [], handler: null };
  aim.handler = (e) => {
    let h = typeof e.webkitCompassHeading === "number" ? e.webkitCompassHeading : null;
    if (h === null && e.absolute && typeof e.alpha === "number") h = norm360(360 - e.alpha);
    if (h === null || !aim) return;
    aim.readings.push(h);
    if (aim.readings.length > 12) aim.readings.shift();
    const acc = typeof e.webkitCompassAccuracy === "number" && e.webkitCompassAccuracy >= 0 ? " (\u00b1" + Math.round(e.webkitCompassAccuracy) + "\u00b0)" : "";
    live.textContent = "Pointing " + degWords(circularMean(aim.readings)) + acc;
  };
  window.addEventListener("deviceorientation", aim.handler, true);
  status.textContent = "Hold the phone flat and point its top edge at the target, then SET.";
  return true;
}

/* ---------- sections of the hide's page ---------- */

function positionSection(h) {
  const s = section("POSITION");
  s.appendChild(el("div", "settings-note", hasPosition(h)
    ? h.lat.toFixed(5) + ", " + h.lon.toFixed(5)
    : "No position yet. Stand at the hide and use your location, or use a photo you took there."));
  const status = el("div", "status-line", "");
  const row = el("div", "form-buttons light-buttons");
  row.appendChild(button("USE MY LOCATION", "log-add-btn", () => {
    if (!navigator.geolocation) { status.textContent = "This phone can't give a location here."; return; }
    status.textContent = "Finding where you are…";
    navigator.geolocation.getCurrentPosition((pos) => {
      const acc = Math.round(pos.coords.accuracy || 0);
      setPosition(h.id, pos.coords.latitude, pos.coords.longitude);
      render("Position set from your location" + (acc ? " (to about " + acc + " m)." : "."));
    }, (err) => {
      status.textContent = err && err.code === 1
        ? "Location isn't allowed for this app. Allow it in iOS Settings > Privacy > Location Services > Safari Websites."
        : "Couldn't find your location. Try again outside.";
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }));
  const photoBtn = button("FROM A PHOTO", "log-add-btn", async () => {
    const list = (await photosFor(hideKey(h.id))).filter((p) => p.hasGps && typeof p.lat === "number");
    if (!list.length) { status.textContent = "None of this hide's photos has a position. Import one with Location switched on."; return; }
    const p = list[list.length - 1];
    setPosition(h.id, p.lat, p.lon);
    render("Position set from your photo" + (p.fileName ? " " + p.fileName : "") + ".");
  });
  row.appendChild(photoBtn);
  s.appendChild(row);

  const typed = el("div", "place-pos-edit light-typed");
  const input = el("input", "field");
  input.type = "text";
  input.placeholder = "51.4652, -0.0366";
  input.setAttribute("inputmode", "decimal");
  input.setAttribute("aria-label", "Type the position");
  typed.appendChild(input);
  typed.appendChild(button("SET", "log-add-btn", () => {
    const p = parseLatLon(input.value);
    if (!p) { status.textContent = "Type it as latitude, longitude."; return; }
    setPosition(h.id, p.lat, p.lon);
    render("Position set.");
  }));
  s.appendChild(typed);
  s.appendChild(status);
  return s;
}

function numberField(label, value, placeholder, onChange) {
  const l = el("label", "field-label", label);
  const input = el("input", "field");
  input.type = "number";
  input.inputMode = "decimal";
  input.min = "1";
  input.placeholder = placeholder || "";
  if (typeof value === "number") input.value = String(Math.round(value));
  input.addEventListener("change", () => {
    const n = parseFloat(input.value);
    if (n > 0) onChange(n);
  });
  l.appendChild(input);
  return l;
}

function dial(label, value, onChange) {
  const box = el("div", "light-dial");
  const top = el("div", "light-dial-top");
  top.appendChild(el("span", "field-label", label));
  const shown = el("span", "light-dial-value", typeof value === "number" ? degWords(value) : "not set");
  top.appendChild(shown);
  box.appendChild(top);
  const range = el("input", "light-range");
  range.type = "range";
  range.min = "0";
  range.max = "359";
  range.step = "1";
  range.value = String(typeof value === "number" ? Math.round(value) : 0);
  range.setAttribute("aria-label", label);
  range.addEventListener("input", () => { shown.textContent = degWords(parseFloat(range.value)); });
  range.addEventListener("change", () => onChange(parseFloat(range.value)));
  box.appendChild(range);
  const ticks = el("div", "light-dial-ticks");
  ["N", "E", "S", "W", "N"].forEach((t) => ticks.appendChild(el("span", "", t)));
  box.appendChild(ticks);
  return box;
}

function targetSection(h) {
  const t = (h.light && h.light.target) || {};
  const s = section("TARGET");
  const status = el("div", "status-line", "");

  const label = el("label", "field-label", "what you watch");
  const name = el("input", "field");
  name.type = "text";
  name.placeholder = "e.g. Krust wall, the pavement, the shopfront";
  name.value = t.label || "";
  name.addEventListener("change", () => { setTarget(h.id, { label: name.value.trim() }); render("Saved."); });
  label.appendChild(name);
  s.appendChild(label);

  /* direction from you to it */
  s.appendChild(dial("direction from you", t.bearing, (v) => { setTarget(h.id, { bearing: v }); render("Direction saved."); }));
  const aimBox = el("div", "light-aim");
  const live = el("div", "light-aim-live", "");
  const aimStatus = el("div", "status-line", "");
  const aimButtons = el("div", "form-buttons");
  const aimBtn = button("AIM", "log-add-btn", async () => {
    const ok = await startAim(live, aimStatus);
    if (!ok) return;
    aimBtn.hidden = true;
    setBtn.hidden = false;
    cancelBtn.hidden = false;
  });
  const setBtn = button("SET", "log-add-btn", () => {
    if (!aim || !aim.readings.length) { aimStatus.textContent = "No compass reading yet. Move the phone a little."; return; }
    const v = circularMean(aim.readings);
    stopAim();
    setTarget(h.id, { bearing: v });
    render("Direction set to " + degWords(v) + ". The compass can be 10-15\u00b0 out near metal: check it on the dial.");
  });
  const cancelBtn = button("cancel", "locations-link-btn", () => { stopAim(); render(""); });
  setBtn.hidden = true;
  cancelBtn.hidden = true;
  aimButtons.appendChild(aimBtn);
  aimButtons.appendChild(setBtn);
  aimButtons.appendChild(cancelBtn);
  aimBox.appendChild(aimButtons);
  aimBox.appendChild(live);
  aimBox.appendChild(aimStatus);
  s.appendChild(aimBox);

  const grid = el("div", "notif-grid light-grid");
  grid.appendChild(numberField("distance (m)", t.distance, "e.g. 20", (v) => { setTarget(h.id, { distance: v }); render("Distance saved."); }));
  grid.appendChild(numberField("width (m)", typeof t.width === "number" ? t.width : null, String(DEFAULT_TARGET_WIDTH_M), (v) => { setTarget(h.id, { width: v }); render("Width saved."); }));
  s.appendChild(grid);

  const kind = t.kind === "ground" ? "ground" : "wall";
  const seg = el("div", "segmented light-kind");
  [["wall", "WALL"], ["ground", "GROUND"]].forEach(([k, text]) => {
    const b = el("button", "", text);
    b.type = "button";
    b.setAttribute("aria-pressed", kind === k ? "true" : "false");
    b.addEventListener("click", () => { setTarget(h.id, { kind: k }); render(""); });
    seg.appendChild(b);
  });
  s.appendChild(seg);

  if (kind === "wall") {
    const facingMe = typeof t.facing !== "number";
    const fseg = el("div", "segmented light-facing");
    [["me", "FACING ME"], ["other", "ANOTHER WAY"]].forEach(([k, text]) => {
      const b = el("button", "", text);
      b.type = "button";
      b.setAttribute("aria-pressed", (k === "me") === facingMe ? "true" : "false");
      b.addEventListener("click", () => {
        if (k === "me") setTarget(h.id, { facing: null });
        else setTarget(h.id, { facing: typeof t.bearing === "number" ? norm360(t.bearing + 180) : 180 });
        render("");
      });
      fseg.appendChild(b);
    });
    s.appendChild(el("div", "field-label light-sub", "which way the wall faces"));
    s.appendChild(fseg);
    if (facingMe) {
      if (typeof t.bearing === "number") s.appendChild(el("div", "settings-note", "It faces " + degWords(t.bearing + 180) + "."));
    } else {
      s.appendChild(dial("the wall faces", t.facing, (v) => { setTarget(h.id, { facing: v }); render("Saved."); }));
    }
  }
  s.appendChild(status);
  return s;
}

/* sunrise to sunset, with sun and shadow-edge periods marked */
function dayStrip(windows) {
  const day = windows.day;
  const box = el("div", "light-strip-wrap");
  if (!day.sunrise) return box;
  const strip = el("div", "light-strip");
  const len = day.sunset - day.sunrise;
  const add = (w, cls) => {
    const seg = el("span", "light-seg " + cls);
    seg.style.left = Math.max(0, (w.from - day.sunrise) / len * 100) + "%";
    seg.style.width = Math.max(0.8, (Math.min(w.to, day.sunset) - Math.max(w.from, day.sunrise)) / len * 100) + "%";
    strip.appendChild(seg);
  };
  windows.sun.forEach((w) => add(w, "light-seg-sun"));
  windows.edge.forEach((w) => add(w, "light-seg-edge"));
  const now = Date.now();
  if (now > day.sunrise && now < day.sunset) {
    const mark = el("span", "light-now");
    mark.style.left = ((now - day.sunrise) / len * 100) + "%";
    strip.appendChild(mark);
  }
  box.appendChild(strip);
  const labels = el("div", "light-strip-labels");
  labels.appendChild(el("span", "", "sunrise " + hhmm(day.sunrise)));
  const key = el("span", "light-key");
  key.appendChild(el("span", "light-key-sun", "sun"));
  key.appendChild(el("span", "light-key-edge", "shadow edge"));
  labels.appendChild(key);
  labels.appendChild(el("span", "", "sunset " + hhmm(day.sunset)));
  box.appendChild(labels);
  return box;
}

function lightSection(h, message) {
  const s = section("LIGHT");
  const weather = getWeather();
  const today = londonParts(Date.now()).dateKey;
  const res = windowsInWords(h, today, weather);
  s.appendChild(el("div", "light-confidence", res.confidence));

  /* buildings */
  const entry = buildingsEntry(h);
  const bStatus = el("div", "status-line", "");
  const bRow = el("div", "light-buildings");
  if (entry) {
    bRow.appendChild(el("div", "settings-note", buildingsWords(entry) +
      (isStale(h, entry) ? " The hide has moved since: REFRESH." : "")));
  } else {
    bRow.appendChild(el("div", "settings-note", "Buildings not fetched yet: sun and surface only."));
  }
  const refresh = button(entry ? "REFRESH BUILDINGS" : "GET BUILDINGS", "locations-link-btn", async () => {
    refresh.disabled = true;
    bStatus.textContent = "Getting building outlines from OpenStreetMap…";
    try {
      const e = await fetchBuildings(h);
      render(buildingsWords(e));
    } catch (err) {
      refresh.disabled = false;
      bStatus.textContent = err.message || "Couldn't get the buildings.";
    }
  });
  bRow.appendChild(refresh);
  bRow.appendChild(bStatus);
  s.appendChild(bRow);

  /* now, and what you see */
  const now = predictNow(h, buildingsFor(h), Date.now());
  const nowText = now.alt <= 0 ? "Now: the sun is down."
    : now.sun ? "Now, it should have sun on it" + (now.surface.raking ? ", raking" : "") + "."
    : now.litShare > 0 ? "Now, part of it should have sun."
    : "Now, it should have no sun on it.";
  s.appendChild(el("div", "light-now-line", nowText));
  const obsRow = el("div", "form-buttons light-buttons");
  obsRow.appendChild(button("SUN ON IT NOW", "log-add-btn", () => {
    addObservation(h.id, true);
    render("Saved: sun on it at " + hhmm(Date.now()) + ".");
  }));
  obsRow.appendChild(button("NO SUN ON IT NOW", "log-add-btn", () => {
    addObservation(h.id, false);
    render("Saved: no sun on it at " + hhmm(Date.now()) + ".");
  }));
  s.appendChild(obsRow);
  if (message) s.appendChild(el("div", "status-line light-message", message));

  /* today */
  const todayBox = el("div", "light-day");
  todayBox.appendChild(el("div", "field-label light-sub", "TODAY"));
  todayBox.appendChild(dayStrip(res.windows));
  if (!res.lines.length) todayBox.appendChild(el("div", "settings-note", "No sun on " + theTarget(cleanTarget(h.light.target)) + " today."));
  res.lines.forEach((l) => todayBox.appendChild(el("div", "light-line light-line-" + l.kind, l.text)));
  s.appendChild(todayBox);

  /* the next 7 days */
  const week = el("div", "light-week");
  week.appendChild(el("div", "field-label light-sub", "NEXT 7 DAYS"));
  for (let i = 1; i <= 7; i++) {
    const dk = addDays(today, i);
    const r = windowsInWords(h, dk, weather);
    const day = FULL_DAY[dayName(dk)] + ": ";
    if (!r.lines.length) {
      week.appendChild(el("div", "light-line light-line-none", day + "no sun on it."));
      continue;
    }
    r.lines.forEach((l) => week.appendChild(el("div", "light-line light-line-" + l.kind, day + l.text)));
  }
  s.appendChild(week);
  return s;
}

const FULL_DAY = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

function observationsSection(h) {
  const obs = ((h.light && h.light.obs) || []).slice().sort((a, b) => b.at - a.at);
  const s = section("WHAT YOU SAW (" + obs.length + ")");
  if (!obs.length) {
    s.appendChild(el("div", "settings-note", "When you're at the hide, tap SUN ON IT NOW or NO SUN ON IT NOW. Where the prediction was wrong, the hide is corrected."));
    return s;
  }
  obs.slice(0, 20).forEach((o) => {
    const row = el("div", "settings-row light-obs");
    const main = el("div", "settings-row-main");
    const d = londonParts(o.at);
    main.appendChild(el("div", "settings-row-name", (o.sun ? "Sun on it" : "No sun on it")));
    main.appendChild(el("div", "settings-row-meta", dayName(d.dateKey) + " " + d.dateKey.slice(8, 10) + "/" + d.dateKey.slice(5, 7) + " " + hhmm(o.at)));
    row.appendChild(main);
    row.appendChild(button("remove", "locations-link-btn", () => {
      if (window.confirm("Remove this observation?")) { removeObservation(h.id, o.at); render("Removed."); }
    }));
    s.appendChild(row);
  });
  return s;
}

/* ---------- the page ---------- */

function render(message) {
  const body = document.getElementById("hide-light-body");
  if (!body || !currentId) return;
  const h = findHide(currentId);
  body.innerHTML = "";
  if (!h) { body.appendChild(el("div", "sheet-section settings-note", "This hide has gone.")); return; }
  const head = el("div", "sheet-section");
  head.appendChild(el("div", "settings-title light-title", "LIGHT TRACKER"));
  head.appendChild(el("div", "location-detail-name light-hide-name", h.name));
  if (!isSetUp(h)) head.appendChild(el("div", "settings-note", "light tracker not set up. Give it a position, the direction and distance of what you watch, and it works out when sun or a shadow edge falls on it. No hide needs it."));
  body.appendChild(head);
  if (message && !isSetUp(h)) body.appendChild(el("div", "sheet-section status-line", message));
  body.appendChild(positionSection(h));
  body.appendChild(targetSection(h));
  if (isSetUp(h)) {
    body.appendChild(lightSection(h, message));
    body.appendChild(observationsSection(h));
    /* buildings: fetched once per hide, the first time it is set up */
    if (!buildingsEntry(h) && !triedFetch[h.id] && navigator.onLine !== false) {
      triedFetch[h.id] = true;
      fetchBuildings(h).then((e) => render(buildingsWords(e))).catch(() => {});
    }
    const end = section("");
    end.appendChild(button("CLEAR LIGHT TRACKER", "locations-link-btn", () => {
      if (window.confirm("Clear the light tracker for " + h.name + "? Its set-up and observations go; the hide, its position and photos stay.")) {
        clearLight(h.id);
        render("Cleared.");
      }
    }));
    end.appendChild(el("div", "cond-credit light-credit", "Building data \u00a9 OpenStreetMap contributors, ODbL (openstreetmap.org/copyright). Heights are approximate."));
    body.appendChild(end);
  }
}

export function openHideLight(id) {
  currentId = id;
  render("");
  openSheet(document.getElementById("hide-light"));
  emit("hide-light-opened");
}

/* one line for the hide's row in HIDES */
export function hideLightSummary(h) {
  if (!isSetUp(h)) return "light tracker not set up";
  const today = londonParts(Date.now()).dateKey;
  const r = windowsInWords(h, today, getWeather());
  const next = r.lines.find((l) => l.from > Date.now() - 3600000) || r.lines[0];
  if (!next) return "light tracker: no sun on it today";
  return "light tracker: " + (next.kind === "edge" ? "shadow edge " : "sun ") + next.text.match(/\d\d:\d\d-\d\d:\d\d/)[0];
}

/* HIDES TODAY in the CONDITIONS view */
function hidesToday(weather, now) {
  const hides = setUpHides();
  if (!hides.length) return null;
  const box = el("div", "cond-hide-list");
  const today = londonParts(now).dateKey;
  hides.forEach((h) => {
    const r = windowsInWords(h, today, weather);
    const item = el("button", "cond-hide");
    item.type = "button";
    item.appendChild(el("div", "cond-hide-name", h.name));
    if (!r.lines.length) item.appendChild(el("div", "light-line", "No sun on " + theTarget(cleanTarget(h.light.target)) + " today."));
    r.lines.forEach((l) => item.appendChild(el("div", "light-line light-line-" + l.kind, l.text)));
    item.appendChild(el("div", "light-confidence", r.confidence));
    item.addEventListener("click", () => {
      closeSheet(document.getElementById("conditions-sheet"));
      openHideLight(h.id);
    });
    box.appendChild(item);
  });
  return box;
}

export function initLightTracker() {
  document.getElementById("hide-light-close").addEventListener("click", () => {
    stopAim();
    closeSheet(document.getElementById("hide-light"));
    currentId = null;
  });
  setHidesTodayRenderer(hidesToday);
  on("weather-changed", () => { if (currentId) render(""); });
}

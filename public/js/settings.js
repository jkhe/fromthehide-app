/* SETTINGS: lenses, decks, notifications, backup. */

import { KEYS, getRaw, setRaw, allFthKeys, formatShortDate, on } from "./store.js";
import { getLenses, saveLenses, defaultPace, newLensId } from "./lenses.js";
import { lensMeta } from "./lens.js";
import { getDecks, enabledDeckIds, setDeckEnabled } from "./decks.js";
import { textToIdMap } from "./engine.js";
import { exportToFile, prepareImport, applyMerge, applyReplace } from "./backup.js";
import {
  DAYS, DEFAULT_WEEKLY, isStandalone, isIOS, isSupported, permission,
  getPushState, enablePush, saveWeekly, sendTest, disablePush, syncDecks
} from "./push.js";
import { openSheet, closeSheet } from "./nav.js";

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function segmented(options, value, onChange) {
  const wrap = el("div", "segmented");
  options.forEach((opt) => {
    const b = el("button", "", opt);
    b.type = "button";
    b.setAttribute("aria-pressed", opt === value ? "true" : "false");
    b.addEventListener("click", () => {
      wrap.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      onChange(opt);
    });
    wrap.appendChild(b);
  });
  return wrap;
}

/* ---------- LENSES ---------- */
function renderLensList() {
  const listEl = document.getElementById("settings-lenses");
  listEl.innerHTML = "";
  getLenses().forEach((lens) => {
    const row = el("div", "settings-row");
    const main = el("button", "settings-row-main");
    main.appendChild(el("div", "settings-row-name", lens.name));
    main.appendChild(el("div", "settings-row-meta", lensMeta(lens)));
    main.addEventListener("click", () => openLensEditor(lens));
    row.appendChild(main);
    listEl.appendChild(row);
  });
}

function openLensEditor(existing) {
  const editor = document.getElementById("lens-editor");
  const addBtn = document.getElementById("lens-add-btn");
  const draft = existing
    ? Object.assign({}, existing)
    : { id: newLensId(), name: "", focal: "", focus: "AF", pace: "reactive", desc: "" };
  /* new lenses follow the default pace rule until the pace is set by hand */
  let paceTouched = !!existing;

  editor.innerHTML = "";
  editor.appendChild(el("div", "family-label", existing ? "EDIT LENS" : "NEW LENS"));

  const nameLabel = el("label", "field-label", "name");
  const nameInput = el("input", "field");
  nameInput.type = "text";
  nameInput.value = draft.name;
  nameInput.placeholder = "e.g. Summicron 35mm";
  nameLabel.appendChild(nameInput);
  editor.appendChild(nameLabel);

  const focalLabel = el("label", "field-label", "focal length (mm)");
  const focalInput = el("input", "field");
  focalInput.type = "number";
  focalInput.inputMode = "numeric";
  focalInput.min = "1";
  focalInput.value = draft.focal === "" ? "" : String(draft.focal);
  focalLabel.appendChild(focalInput);
  editor.appendChild(focalLabel);

  const focusLabel = el("div", "field-label", "focus");
  focusLabel.appendChild(segmented(["AF", "MF"], draft.focus, (v) => { draft.focus = v; applyDefaultPace(); }));
  editor.appendChild(focusLabel);

  const paceLabel = el("div", "field-label", "pace");
  const paceHolder = el("div");
  paceLabel.appendChild(paceHolder);
  const paceHint = el("div", "hint");
  paceLabel.appendChild(paceHint);
  editor.appendChild(paceLabel);

  function renderPace() {
    paceHolder.innerHTML = "";
    paceHolder.appendChild(segmented(["reactive", "slow"], draft.pace, (v) => {
      draft.pace = v;
      paceTouched = true;
      renderPaceHint();
    }));
    renderPaceHint();
  }
  function renderPaceHint() {
    const def = defaultPace(focalInput.value, draft.focus);
    paceHint.textContent = "Default for this lens: " + def + " (manual focus or 135mm and longer is slow)." +
      (draft.pace !== def ? " Overridden." : "");
  }
  function applyDefaultPace() {
    if (!paceTouched) draft.pace = defaultPace(focalInput.value, draft.focus);
    renderPace();
  }
  focalInput.addEventListener("input", applyDefaultPace);
  renderPace();

  const descLabel = el("label", "field-label", "description");
  const descInput = el("textarea", "field");
  descInput.rows = 5;
  descInput.value = draft.desc || "";
  descLabel.appendChild(descInput);
  editor.appendChild(descLabel);

  const buttons = el("div", "form-buttons");
  const save = el("button", "log-add-btn", "SAVE LENS");
  save.addEventListener("click", () => {
    const name = nameInput.value.trim();
    if (!name) { nameInput.focus(); return; }
    const focal = parseInt(focalInput.value, 10);
    const lens = {
      id: draft.id,
      name: name,
      focal: isNaN(focal) ? null : focal,
      focus: draft.focus,
      pace: draft.pace,
      desc: descInput.value.trim()
    };
    const lenses = getLenses();
    const idx = lenses.findIndex((l) => l.id === lens.id);
    if (idx === -1) lenses.push(lens);
    else lenses[idx] = lens;
    saveLenses(lenses);
    closeLensEditor();
    renderLensList();
  });
  buttons.appendChild(save);
  const cancel = el("button", "locations-link-btn", "cancel");
  cancel.addEventListener("click", closeLensEditor);
  buttons.appendChild(cancel);
  if (existing) {
    const del = el("button", "locations-link-btn danger-link", "delete");
    del.addEventListener("click", () => {
      if (!window.confirm("Delete " + existing.name + "?")) return;
      saveLenses(getLenses().filter((l) => l.id !== existing.id));
      closeLensEditor();
      renderLensList();
    });
    buttons.appendChild(del);
  }
  editor.appendChild(buttons);

  editor.hidden = false;
  addBtn.hidden = true;
  editor.scrollIntoView({ block: "start" });
}

function closeLensEditor() {
  document.getElementById("lens-editor").hidden = true;
  document.getElementById("lens-add-btn").hidden = false;
}

/* ---------- DECKS ---------- */
function renderDecks() {
  const listEl = document.getElementById("settings-decks");
  listEl.innerHTML = "";
  const enabled = enabledDeckIds();
  getDecks().forEach((deck) => {
    const row = el("div", "settings-row");
    const main = el("div", "settings-row-main");
    main.appendChild(el("div", "settings-row-name", deck.title));
    main.appendChild(el("div", "settings-row-meta",
      (deck.containers || []).length + " containers · " + (deck.attentions || []).length + " attentions · " +
      (deck.lensContainers || []).length + " lens"));
    if (deck.essay) main.appendChild(el("div", "settings-note", deck.essay));
    row.appendChild(main);

    const on = enabled.indexOf(deck.id) !== -1;
    const sw = el("button", "switch", on ? "ON" : "OFF");
    sw.setAttribute("aria-pressed", on ? "true" : "false");
    sw.setAttribute("aria-label", deck.title + " deck");
    sw.addEventListener("click", () => {
      setDeckEnabled(deck.id, !on);
      renderDecks();
      syncDecks();
    });
    row.appendChild(sw);
    listEl.appendChild(row);
  });
  if (enabled.length === 0) {
    listEl.appendChild(el("div", "status-line", "No decks on: LOOK has nothing to draw from."));
  }
}

/* ---------- NOTIFICATIONS ---------- */
function renderNotifications(message) {
  const box = document.getElementById("settings-notifications");
  box.innerHTML = "";

  if (isIOS() && !isStandalone()) {
    box.appendChild(el("div", "settings-note", "Notifications need from.the.hide added to your Home Screen first (Share, then Add to Home Screen), and opened from there."));
    return;
  }
  if (!isSupported()) {
    box.appendChild(el("div", "settings-note", "This browser can't receive notifications."));
    return;
  }

  const state = getPushState();
  const status = el("div", "status-line", message || "");

  if (!state.enabled || permission() !== "granted") {
    box.appendChild(el("div", "settings-note", "A weekly reminder with a prompt pair. Tap it to open LOOK on that pair. Needs a connection."));
    if (permission() === "denied") {
      box.appendChild(el("div", "settings-note", "Notifications are blocked. Allow them in iOS Settings > Notifications > from.the.hide, then come back here."));
    }
    const btn = el("button", "log-add-btn", "ENABLE");
    btn.style.width = "100%";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      status.textContent = "Asking…";
      try {
        await enablePush();
        renderNotifications("On. Try SEND TEST.");
      } catch (e) {
        btn.disabled = false;
        status.textContent = e.message || "Couldn't turn notifications on.";
      }
    });
    box.appendChild(btn);
    box.appendChild(status);
    return;
  }

  const weekly = Object.assign({}, DEFAULT_WEEKLY, state.weekly || {});
  box.appendChild(el("div", "settings-note", "Weekly reminder, London time."));
  const grid = el("div", "notif-grid");

  const dayLabel = el("label", "field-label", "day");
  const daySel = el("select", "field");
  DAYS.forEach((d, i) => {
    const o = el("option", "", d);
    o.value = String(i);
    daySel.appendChild(o);
  });
  daySel.value = String(weekly.day);
  dayLabel.appendChild(daySel);
  grid.appendChild(dayLabel);

  const timeLabel = el("label", "field-label", "time");
  const timeInput = el("input", "field");
  timeInput.type = "time";
  timeInput.step = "300";
  timeInput.value = weekly.time;
  timeLabel.appendChild(timeInput);
  grid.appendChild(timeLabel);
  box.appendChild(grid);

  async function persist() {
    status.textContent = "Saving…";
    try {
      await saveWeekly({ enabled: true, day: parseInt(daySel.value, 10), time: timeInput.value || DEFAULT_WEEKLY.time });
      status.textContent = "Saved: " + DAYS[parseInt(daySel.value, 10)] + " at " + (timeInput.value || DEFAULT_WEEKLY.time) + ".";
    } catch (e) {
      status.textContent = "Couldn't save (" + (e.message || "no connection") + "). Try again when online.";
    }
  }
  daySel.addEventListener("change", persist);
  timeInput.addEventListener("change", persist);

  const buttons = el("div", "form-buttons");
  const test = el("button", "log-add-btn", "SEND TEST");
  test.addEventListener("click", async () => {
    test.disabled = true;
    status.textContent = "Sending…";
    try {
      await sendTest();
      status.textContent = "Sent. It should arrive in a few seconds.";
    } catch (e) {
      status.textContent = e.message || "Couldn't send the test.";
    }
    test.disabled = false;
  });
  buttons.appendChild(test);
  const off = el("button", "locations-link-btn", "turn off");
  off.addEventListener("click", async () => {
    await disablePush();
    renderNotifications("Off.");
  });
  buttons.appendChild(off);
  box.appendChild(buttons);
  box.appendChild(status);
}

/* ---------- BACKUP ---------- */
function renderLastBackup() {
  const ts = parseInt(getRaw(KEYS.lastBackup), 10);
  document.getElementById("last-backup").textContent =
    "last backup: " + (isNaN(ts) ? "never" : formatShortDate(ts) + " " + new Date(ts).getFullYear());
}

function localHasUserData() {
  const all = allFthKeys();
  const arr = (k) => { try { const v = JSON.parse(all[k] || "[]"); return Array.isArray(v) ? v.length : 0; } catch (e) { return 0; } };
  const obj = (k) => { try { const v = JSON.parse(all[k] || "{}"); return v && typeof v === "object" ? Object.keys(v).length : 0; } catch (e) { return 0; } };
  let sessions = {};
  try { sessions = JSON.parse(all[KEYS.locationSessions] || "{}") || {}; } catch (e) { sessions = {}; }
  return arr(KEYS.log) > 0 || obj(KEYS.scores) > 0 || arr(KEYS.locationsCustom) > 0 || arr(KEYS.locationsRemoved) > 0 ||
    Object.values(sessions).some((v) => Array.isArray(v) && v.length > 0);
}

function plural(n, one, many) {
  return n + " " + (n === 1 ? one : many);
}

function showImportSummary(prepared) {
  const panel = document.getElementById("import-panel");
  panel.innerHTML = "";
  const box = el("div", "import-summary");
  const c = prepared.counts;
  const when = prepared.exportedAt ? new Date(prepared.exportedAt) : null;
  box.appendChild(el("div", "family-label",
    "THIS BACKUP" + (when && !isNaN(when) ? " · " + formatShortDate(when.getTime()) + " " + when.getFullYear() : "")));
  const ul = el("ul");
  [
    plural(c.logEntries, "log entry", "log entries") + " (" + plural(c.pairs, "pair", "pairs") + ")",
    plural(c.scores, "prompt score", "prompt scores") + (c.unmatchedScores ? " (+" + c.unmatchedScores + " for prompts not in any deck)" : ""),
    plural(c.lenses, "lens", "lenses"),
    plural(c.customLocations, "of your own locations", "of your own locations") + ", " + c.removedLocations + " removed from the list",
    plural(c.sessions, "location session", "location sessions") + " across " + plural(c.sessionPlaces, "place", "places"),
    plural(c.hides, "hide", "hides"),
    plural(c.timesOut, "time out", "times out")
  ].forEach((t) => ul.appendChild(el("li", "", t)));
  box.appendChild(ul);
  if (prepared.fromVersion === 0) {
    box.appendChild(el("div", "settings-note", "Made by the older version of the app. It will be converted as it comes in."));
  }

  const fresh = !localHasUserData();
  box.appendChild(el("div", "settings-note",
    fresh
      ? "This phone has nothing of yours yet, so REPLACE is the simple choice."
      : "MERGE adds the backup to what's here and keeps everything. REPLACE swaps what's here for the backup."));

  const buttons = el("div", "form-buttons");
  const merge = el("button", "log-add-btn", "MERGE");
  const replace = el("button", "log-add-btn", "REPLACE");
  const cancel = el("button", "locations-link-btn", "cancel");
  merge.addEventListener("click", () => {
    applyMerge(localStorage, prepared.map);
    location.reload();
  });
  let armed = false;
  replace.addEventListener("click", () => {
    if (!armed && !fresh) {
      armed = true;
      replace.textContent = "TAP AGAIN TO REPLACE";
      return;
    }
    applyReplace(localStorage, prepared.map);
    location.reload();
  });
  cancel.addEventListener("click", () => { panel.innerHTML = ""; });
  buttons.appendChild(merge);
  buttons.appendChild(replace);
  buttons.appendChild(cancel);
  box.appendChild(buttons);
  box.appendChild(el("div", "hint", "Either way, a copy of what's here now is kept on this phone first."));
  panel.appendChild(box);
  box.scrollIntoView({ block: "nearest" });
}

function wireBackup() {
  const fileInput = document.getElementById("import-file");
  const panel = document.getElementById("import-panel");

  document.getElementById("export-btn").addEventListener("click", async () => {
    panel.innerHTML = "";
    try {
      const res = await exportToFile(allFthKeys());
      if (res.ok) {
        setRaw(KEYS.lastBackup, String(Date.now()));
        renderLastBackup();
        panel.appendChild(el("div", "status-line", "Saved " + res.filename + "."));
      }
    } catch (e) {
      panel.appendChild(el("div", "status-line", "Couldn't export: " + (e.message || e)));
    }
  });

  document.getElementById("import-btn").addEventListener("click", () => {
    fileInput.value = "";
    fileInput.click();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    panel.innerHTML = "";
    try {
      const text = await file.text();
      const prepared = prepareImport(text, textToIdMap(getDecks()));
      showImportSummary(prepared);
    } catch (e) {
      panel.appendChild(el("div", "status-line", e.message || "Couldn't read that file."));
    }
  });
}

export function initSettings(version) {
  const sheet = document.getElementById("settings");
  document.getElementById("settings-btn").addEventListener("click", () => {
    renderLensList();
    renderDecks();
    renderNotifications();
    renderLastBackup();
    closeLensEditor();
    document.getElementById("import-panel").innerHTML = "";
    openSheet(sheet);
  });
  document.getElementById("settings-close").addEventListener("click", () => closeSheet(sheet));
  document.getElementById("lens-add-btn").addEventListener("click", () => openLensEditor(null));
  document.getElementById("settings-version").textContent = "from.the.hide · version " + version;
  wireBackup();
  on("lenses-changed", renderLensList);
}

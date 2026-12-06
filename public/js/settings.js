/* SETTINGS: lenses, decks, notifications, backup. */

import { KEYS, getRaw, setRaw, allFthKeys, formatShortDate, formatDateKey, on } from "./store.js";
import { getLenses, saveLenses, defaultPace, newLensId } from "./lenses.js";
import { lensMeta } from "./lens.js";
import { getDecks, enabledDeckIds, setDeckEnabled } from "./decks.js";
import { textToIdMap, findPrompt } from "./engine.js";
import { getRetired, getNotFit, restoreRetired, restoreNotFit, isRetired } from "./curation.js";
import { queue, progress, flagsFor, keep, retireFromReview, later, decisionsJson } from "./review.js";
import * as tagsQ from "./condition-tags.js";
import { CONDITION_TAGS } from "./engine.js";
import { exportToFile, prepareImport, applyMerge, applyReplace } from "./backup.js";
import {
  DAYS, isStandalone, isIOS, isSupported, permission, dayAheadSettings, changeSettings, randomSettings,
  getPushState, enablePush, pushDiagnostics, saveNotifSettings, sendTest, disablePush, syncDecks,
  lightSettings, syncLightIfDue
} from "./push.js";
import { setUpHides } from "./light-data.js";
import { count, usageSummary, resetUsage, USAGE_ITEMS, USAGE_WEEKS } from "./usage.js";
import { openSheet, closeSheet, registerDeskAction } from "./nav.js";
import { randomSummary } from "./notify-settings.js";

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
    listEl.appendChild(el("div", "status-line", "No decks on: FIELD has nothing to draw from."));
  }
  renderReviewRow(listEl);
  renderCuration(listEl);
  renderCopyDecisions(listEl);
}

/* ---------- REVIEW ---------- */
function renderReviewRow(listEl) {
  const p = progress();
  if (!p.total) return;
  const row = el("div", "settings-row review-row");
  const main = el("div", "settings-row-main");
  main.appendChild(el("div", "settings-row-name", "Review"));
  main.appendChild(el("div", "settings-row-meta", "flagged prompts · " + p.reviewed + " of " + p.total + " reviewed"));
  row.appendChild(main);
  const btn = el("button", "switch", p.reviewed >= p.total ? "DONE" : "REVIEW");
  btn.id = "review-open-btn";
  btn.addEventListener("click", openReview);
  row.appendChild(btn);
  listEl.appendChild(row);
}

/* REVIEW has two queues: FLAGGED prompts (KEEP / RETIRE / LATER) and CONDITION TAGS */
let reviewMode = "flagged";

function openReview() {
  count("screen:review");
  renderReview();
  openSheet(document.getElementById("review"));
}

function reviewTabs(body) {
  const tabs = el("nav", "colour-subnav review-tabs");
  [["flagged", "FLAGGED"], ["conditions", "CONDITION TAGS"]].forEach(([key, label]) => {
    const b = el("button", "subnav-btn" + (reviewMode === key ? " active" : ""), label);
    b.dataset.reviewmode = key;
    b.addEventListener("click", () => { reviewMode = key; renderReview(); });
    tabs.appendChild(b);
  });
  body.appendChild(tabs);
}

function renderConditionTags(body, message) {
  const decks = getDecks();
  const textOf = (id) => { const pr = findPrompt(decks, id); return pr ? pr.text : id; };
  const p = tagsQ.progress();
  body.appendChild(el("div", "review-progress", p.decided + " of " + p.total + " tagged · suggested: " + p.suggestedDecided + " of " + p.suggestedTotal));
  const q = tagsQ.queue();
  if (!q.length) {
    body.appendChild(el("div", "review-text", "Every prompt has its condition tags."));
    return;
  }
  const id = q[0];
  const start = tagsQ.startingTags(id);
  body.appendChild(el("div", "settings-row-meta review-kind", promptKind(id)));
  body.appendChild(el("div", "review-text", textOf(id)));
  const sugText = start.from === "suggested"
    ? "Suggested: " + start.tags.join(", ") + " (from \u201c" + start.why + "\u201d)."
    : start.from === "deck" ? "From the deck file: " + (start.tags.join(", ") || "ANY") + "."
    : "No suggestion: ANY, drawn in any conditions.";
  body.appendChild(el("div", "review-reason cond-suggestion", sugText));

  const picked = start.tags.slice();
  const toggles = el("div", "cond-tag-toggles");
  CONDITION_TAGS.forEach((tag) => {
    const b = el("button", "pv-toggle cond-tag-toggle", tag);
    b.type = "button";
    b.dataset.tag = tag;
    b.setAttribute("aria-pressed", picked.indexOf(tag) !== -1 ? "true" : "false");
    b.addEventListener("click", () => {
      const i = picked.indexOf(tag);
      if (i === -1) picked.push(tag); else picked.splice(i, 1);
      b.setAttribute("aria-pressed", i === -1 ? "true" : "false");
    });
    toggles.appendChild(b);
  });
  body.appendChild(toggles);
  body.appendChild(el("div", "settings-note cond-tag-help", "NEEDS SUN: direct sun. NEEDS DARK: after sunset. LOW SUN: the sun low in the sky. WET: raining or just rained. MIST: mist or fog. ANY: no tags, drawn in any conditions."));

  const buttons = el("div", "review-buttons");
  const act = (label, fn, note) => {
    const b = el("button", "log-add-btn", label);
    b.addEventListener("click", () => { fn(); syncDecks(); renderReview(note); });
    buttons.appendChild(b);
  };
  act("SAVE", () => tagsQ.choose(id, picked), "Saved.");
  act("ANY", () => tagsQ.choose(id, []), "Saved as ANY.");
  act("LATER", () => tagsQ.later(id), "Moved to the end.");
  body.appendChild(buttons);
  body.appendChild(el("div", "status-line", message || ""));
}

function renderReview(message) {
  const body = document.getElementById("review-body");
  body.innerHTML = "";
  body.appendChild(el("div", "family-label", "REVIEW"));
  reviewTabs(body);
  if (reviewMode === "conditions") {
    renderConditionTags(body, message);
    return;
  }
  const decks = getDecks();
  const textOf = (id) => { const pr = findPrompt(decks, id); return pr ? pr.text : id; };
  const p = progress();
  body.appendChild(el("div", "review-progress", p.reviewed + " of " + p.total + " reviewed"));

  const q = queue();
  if (!q.length) {
    body.appendChild(el("div", "review-text", "Every flagged prompt has been reviewed."));
    body.appendChild(el("div", "settings-note", "COPY DECISIONS in Settings > Decks copies what you chose, to apply to the deck files later."));
    return;
  }
  const id = q[0];
  body.appendChild(el("div", "settings-row-meta review-kind", promptKind(id) + (isRetired(id) ? " · already retired" : "")));
  body.appendChild(el("div", "review-text", textOf(id)));
  flagsFor(id).forEach((f) => {
    const box = el("div", "review-flag");
    box.appendChild(el("div", "field-label", f.category));
    box.appendChild(el("div", "review-reason", f.reason));
    (f.related || []).forEach((rid) => box.appendChild(el("div", "review-related", textOf(rid))));
    body.appendChild(box);
  });

  const buttons = el("div", "review-buttons");
  const act = (label, fn, note) => {
    const b = el("button", "log-add-btn", label);
    b.addEventListener("click", () => { fn(id); renderReview(note); });
    buttons.appendChild(b);
  };
  act("KEEP", keep, "Kept.");
  act("RETIRE", retireFromReview, "Retired. Restore it in Settings > Decks.");
  act("LATER", later, "Moved to the end.");
  body.appendChild(buttons);
  body.appendChild(el("div", "status-line", message || ""));
}

/* ---------- COPY DECISIONS ---------- */
function renderCopyDecisions(listEl) {
  const box = el("div", "curation-block");
  const btn = el("button", "log-add-btn", "COPY DECISIONS");
  btn.id = "copy-decisions-btn";
  const status = el("div", "status-line", "");
  const fallback = el("div", "");
  btn.addEventListener("click", async () => {
    const json = decisionsJson();
    fallback.innerHTML = "";
    try {
      await navigator.clipboard.writeText(json);
      status.textContent = "Copied. Paste it into a Claude Code session to apply it to the deck files.";
    } catch (e) {
      status.textContent = "Couldn't copy automatically. Select the text below and copy it.";
      const ta = el("textarea", "field decisions-text");
      ta.value = json;
      ta.rows = 8;
      ta.readOnly = true;
      fallback.appendChild(ta);
      ta.focus();
      ta.select();
    }
  });
  box.appendChild(el("div", "settings-note", "Your retired prompts, doesn't-fit pairs, review decisions and condition tags, as JSON."));
  box.appendChild(btn);
  box.appendChild(status);
  box.appendChild(fallback);
  listEl.appendChild(box);
}

function promptKind(id) {
  if (/-c\d+$/.test(id)) return "container";
  if (/-a\d+$/.test(id)) return "attention";
  if (/-l\d+$/.test(id)) return "lens container";
  return "prompt";
}

/* RETIRED and DOESN'T FIT, each with RESTORE. */
function renderCuration(listEl) {
  const decks = getDecks();
  const textOf = (id) => { const p = findPrompt(decks, id); return p ? p.text : id; };

  const retired = getRetired().slice().reverse();
  const rBox = el("div", "curation-block");
  rBox.appendChild(el("div", "field-label curation-title", "retired (" + retired.length + ")"));
  if (!retired.length) rBox.appendChild(el("div", "settings-note", "None. Retire a prompt from FIELD with the ··· button."));
  retired.forEach((r) => {
    const row = el("div", "settings-row curation-row");
    const main = el("div", "settings-row-main");
    main.appendChild(el("div", "curation-text", textOf(r.id)));
    main.appendChild(el("div", "settings-row-meta", promptKind(r.id) + " · " + formatShortDate(r.at)));
    row.appendChild(main);
    const btn = el("button", "locations-link-btn", "restore");
    btn.setAttribute("aria-label", "Restore " + textOf(r.id));
    btn.addEventListener("click", () => { restoreRetired(r.id); renderDecks(); });
    row.appendChild(btn);
    rBox.appendChild(row);
  });
  listEl.appendChild(rBox);

  const notFit = getNotFit().slice().reverse();
  const nBox = el("div", "curation-block");
  nBox.appendChild(el("div", "field-label curation-title", "doesn't fit (" + notFit.length + ")"));
  if (!notFit.length) nBox.appendChild(el("div", "settings-note", "None. Mark a pair from FIELD with the ··· button."));
  notFit.forEach((p) => {
    const row = el("div", "settings-row curation-row");
    const main = el("div", "settings-row-main");
    main.appendChild(el("div", "curation-text", textOf(p.c)));
    main.appendChild(el("div", "curation-text curation-text-second", textOf(p.a)));
    main.appendChild(el("div", "settings-row-meta", formatShortDate(p.at)));
    row.appendChild(main);
    const btn = el("button", "locations-link-btn", "restore");
    btn.setAttribute("aria-label", "Restore pair " + textOf(p.c));
    btn.addEventListener("click", () => { restoreNotFit(p.c, p.a); renderDecks(); });
    row.appendChild(btn);
    nBox.appendChild(row);
  });
  listEl.appendChild(nBox);
}

/* ---------- NOTIFICATIONS ---------- */
function todayKey() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function addDays(key, n) {
  const d = new Date(key + "T12:00:00");
  d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function formatHolidayDate(key) {
  return new Date(key + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function renderNotifications(message) {
  const outer = document.getElementById("settings-notifications");
  outer.innerHTML = "";
  const box = el("div", "", "");
  const diag = el("div", "settings-note notif-diag", "");
  outer.appendChild(box);
  outer.appendChild(diag);
  pushDiagnostics().then((t) => { diag.textContent = t; }).catch(() => {});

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
    box.appendChild(el("div", "settings-note", "1-3 a day at random times (weekdays 16:30-19:00, weekends 09:00-18:00, all changeable): a prompt pair or a colour pairing, drawn for the conditions. Plus DAY AHEAD on Saturday and Sunday mornings, and a note when the conditions change. Each starts with the conditions line. Tap one to open it. Needs a connection."));
    if (permission() === "denied") {
      box.appendChild(el("div", "settings-note", "Notifications are blocked. Allow them in iOS Settings > Notifications > from.the.hide, then come back here."));
    }
    const btn = el("button", "log-add-btn", "ENABLE");
    btn.style.width = "100%";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      status.textContent = "Asking…";
      try {
        await enablePush((t) => { status.textContent = t; });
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

  const random = randomSettings(state);
  const dayAhead = dayAheadSettings(state);
  const change = changeSettings(state);

  async function persist(patch, done) {
    status.textContent = "Saving…";
    try {
      await saveNotifSettings(patch);
      renderNotifications(done);
    } catch (e) {
      status.textContent = "Couldn't save (" + (e.message || "no connection") + "). Try again when online.";
    }
  }

  function switchRow(name, meta, on, label, onToggle) {
    const row = el("div", "settings-row");
    const main = el("div", "settings-row-main");
    main.appendChild(el("div", "settings-row-name", name));
    main.appendChild(el("div", "settings-row-meta", meta));
    row.appendChild(main);
    const sw = el("button", "switch", on ? "ON" : "OFF");
    sw.setAttribute("aria-pressed", on ? "true" : "false");
    sw.setAttribute("aria-label", label);
    sw.addEventListener("click", onToggle);
    row.appendChild(sw);
    return row;
  }

  /* seven switches, Monday first; onChange(nextDays, dayName, nowOn) */
  function daySwitches(cls, values, onChange) {
    const days = el("div", "segmented " + cls);
    [[1, "M", "Monday"], [2, "T", "Tuesday"], [3, "W", "Wednesday"], [4, "T", "Thursday"], [5, "F", "Friday"], [6, "S", "Saturday"], [0, "S", "Sunday"]].forEach(([i, letter, name]) => {
      const b = el("button", "", letter);
      b.setAttribute("aria-pressed", values[i] ? "true" : "false");
      b.setAttribute("aria-label", name);
      b.addEventListener("click", () => {
        const next = values.slice();
        next[i] = !next[i];
        onChange(next, name, next[i]);
      });
      days.appendChild(b);
    });
    return days;
  }

  function timeField(labelText, value) {
    const label = el("label", "field-label", labelText);
    const input = el("input", "field");
    input.type = "time";
    input.step = "300";
    input.value = value;
    label.appendChild(input);
    return { label, input };
  }

  /* random, through the day */
  const summary = random.enabled ? randomSummary(random) : "Off";
  box.appendChild(switchRow("Through the day", summary, random.enabled, "Random notifications",
    () => persist({ random: { enabled: !random.enabled } }, random.enabled ? "Random notifications off." : "Random notifications on.")));

  if (random.enabled) {
    const mins = (t) => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3, 5), 10);

    /* day switches, Monday first */
    box.appendChild(el("div", "field-label notif-sub", "days"));
    box.appendChild(daySwitches("notif-days", random.days, (next, name, on) => persist({ random: { days: next } }, name + (on ? " on." : " off."))));

    /* WEEKDAYS and WEEKENDS windows */
    [["weekday", "weekdays"], ["weekend", "weekends"]].forEach(([key, title]) => {
      box.appendChild(el("div", "field-label notif-sub", title));
      const grid = el("div", "notif-grid notif-window");
      const from = timeField("from", random[key].start);
      const until = timeField("until", random[key].end);
      from.input.setAttribute("aria-label", title + " from");
      until.input.setAttribute("aria-label", title + " until");
      grid.appendChild(from.label);
      grid.appendChild(until.label);
      box.appendChild(grid);
      const saveWindow = () => {
        const a = from.input.value, b = until.input.value;
        if (!a || !b || mins(b) - mins(a) < 60) {
          status.textContent = "Leave at least an hour between from and until.";
          return;
        }
        persist({ random: { [key]: { start: a, end: b } } }, "Saved: " + title + " " + a + "-" + b + ", London time.");
      };
      from.input.addEventListener("change", saveWindow);
      until.input.addEventListener("change", saveWindow);
    });

    const kinds = el("div", "segmented notif-kinds");
    [["pair", "prompt pair"], ["colour", "colour pairing"]].forEach(([kind, text]) => {
      const on = random.kinds.indexOf(kind) !== -1;
      const b = el("button", "", text);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.addEventListener("click", () => {
        const next = on ? random.kinds.filter((k) => k !== kind) : random.kinds.concat([kind]);
        if (!next.length) {
          status.textContent = "Keep at least one.";
          return;
        }
        persist({ random: { kinds: next } }, "Saved.");
      });
      kinds.appendChild(b);
    });
    box.appendChild(kinds);

    /* holiday: every day on, weekend hours */
    const hol = random.holiday;
    const holMeta = hol.enabled
      ? formatHolidayDate(hol.from) + " to " + formatHolidayDate(hol.until) + ": every day, weekend hours"
      : "every day, weekend hours";
    box.appendChild(switchRow("Holiday", holMeta, hol.enabled, "Holiday mode", () => {
      if (hol.enabled) {
        persist({ random: { holiday: { enabled: false, from: hol.from, until: hol.until } } }, "Holiday off.");
        return;
      }
      const from = hol.from && hol.until && hol.until >= todayKey() ? hol.from : todayKey();
      const until = hol.from && hol.until && hol.until >= todayKey() ? hol.until : addDays(from, 20);
      persist({ random: { holiday: { enabled: true, from: from, until: until } } }, "Holiday on.");
    }));
    if (hol.enabled) {
      const grid = el("div", "notif-grid");
      const fromL = el("label", "field-label", "from");
      const fromI = el("input", "field");
      fromI.type = "date";
      fromI.value = hol.from;
      fromL.appendChild(fromI);
      const untilL = el("label", "field-label", "until");
      const untilI = el("input", "field");
      untilI.type = "date";
      untilI.value = hol.until;
      untilL.appendChild(untilI);
      grid.appendChild(fromL);
      grid.appendChild(untilL);
      box.appendChild(grid);
      const saveHoliday = () => {
        if (!fromI.value || !untilI.value || untilI.value < fromI.value) {
          status.textContent = "The holiday has to end on or after it starts.";
          return;
        }
        persist({ random: { holiday: { enabled: true, from: fromI.value, until: untilI.value } } },
          "Saved: holiday " + formatHolidayDate(fromI.value) + " to " + formatHolidayDate(untilI.value) + ".");
      };
      fromI.addEventListener("change", saveHoliday);
      untilI.addEventListener("change", saveHoliday);
    }
  }

  /* DAY AHEAD (was the weekly reminder) */
  const daNames = [1, 2, 3, 4, 5, 6, 0].filter((i) => dayAhead.days[i]).map((i) => DAYS[i].slice(0, 3));
  box.appendChild(switchRow("Day ahead",
    dayAhead.enabled ? (daNames.length ? daNames.join(", ") + " at " + dayAhead.time + ": the day's conditions and a pair for them" : "No days on") : "Off",
    dayAhead.enabled, "Day ahead",
    () => persist({ dayAhead: { enabled: !dayAhead.enabled } }, dayAhead.enabled ? "Day ahead off." : "Day ahead on.")));
  if (dayAhead.enabled) {
    box.appendChild(daySwitches("notif-dayahead-days", dayAhead.days, (next, name, on) => persist({ dayAhead: { days: next } }, "Day ahead: " + name + (on ? " on." : " off."))));
    const grid = el("div", "notif-grid");
    const time = timeField("time", dayAhead.time);
    time.input.classList.add("notif-dayahead-time");
    grid.appendChild(time.label);
    box.appendChild(grid);
    time.input.addEventListener("change", () => {
      const t = time.input.value || dayAhead.time;
      persist({ dayAhead: { time: t } }, "Saved: day ahead at " + t + ".");
    });
  }

  /* CONDITIONS CHANGE */
  box.appendChild(switchRow("Conditions change",
    change.enabled ? "Rain stopping with sun after, mist, sun after a grey morning. At most 2 a day" : "Off",
    change.enabled, "Conditions change notifications",
    () => persist({ change: { enabled: !change.enabled } }, change.enabled ? "Conditions change off." : "Conditions change on.")));

  /* LIGHT WINDOW */
  const light = lightSettings(state);
  const lightHides = setUpHides();
  box.appendChild(switchRow("Light window",
    light.enabled ? (lightHides.length ? "On, for " + lightHides.length + " hide" + (lightHides.length === 1 ? "" : "s") : "On. No hide has the light tracker set up yet.") : "Off",
    light.enabled, "Light window notifications",
    () => persist({ light: { enabled: !light.enabled } }, light.enabled ? "Light window off." : "Light window on.")));
  if (light.enabled) {
    box.appendChild(el("div", "settings-note notif-light-note",
      "Sends when sun or a shadow edge is due on a set-up hide's target within the hour and the forecast is sun or broken sun. At most one per hide a day, inside your days and windows, counted in the daily maximum. " +
      "For this the server gets each set-up hide's position, its target (direction, distance, width, wall or ground, and what you call it), your SUN ON IT / NO SUN observations, and the times worked out on this phone. Never the hide's name, notes, photos or your log."));
  }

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
  if (lightHides.length) {
    const lt = el("button", "log-add-btn", "TEST LIGHT WINDOW");
    lt.addEventListener("click", async () => {
      lt.disabled = true;
      status.textContent = "Sending…";
      try {
        await sendTest("light");
        status.textContent = "Sent: the next light window, as it would arrive.";
      } catch (e) {
        status.textContent = e.message || "Couldn't send the test.";
      }
      lt.disabled = false;
    });
    buttons.appendChild(lt);
  }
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
/* USAGE: counts on this phone, the last 4 weeks and since the start */
function renderUsage(message) {
  const box = document.getElementById("settings-usage");
  box.innerHTML = "";
  const u = usageSummary();
  box.appendChild(el("div", "settings-note", "Counted on this phone only, never sent to the server. Included in EXPORT. Counting since " + formatDateKey(u.start) + "."));
  const table = el("div", "usage-table");
  const head = el("div", "usage-row usage-head");
  head.appendChild(el("span", "usage-name", ""));
  head.appendChild(el("span", "usage-n", "LAST " + USAGE_WEEKS + " WEEKS"));
  head.appendChild(el("span", "usage-n", "SINCE THE START"));
  table.appendChild(head);
  USAGE_ITEMS.forEach(([key, label]) => {
    const row = el("div", "usage-row");
    row.dataset.usage = key;
    row.appendChild(el("span", "usage-name", label));
    row.appendChild(el("span", "usage-n", String(u.recent[key] || 0)));
    row.appendChild(el("span", "usage-n", String(u.total[key] || 0)));
    table.appendChild(row);
  });
  box.appendChild(table);
  if (u.unused === null) {
    box.appendChild(el("div", "settings-note usage-unused", "After " + USAGE_WEEKS + " weeks of counting (from " + formatDateKey(addDays(u.start, USAGE_WEEKS * 7)) + ") this lists what you haven't used."));
  } else {
    box.appendChild(el("div", "field-label usage-unused-title", "Not used in the last " + USAGE_WEEKS + " weeks:"));
    box.appendChild(el("div", "settings-note usage-unused", u.unused.length ? u.unused.join(", ") + "." : "Nothing: everything was used."));
  }
  const reset = el("button", "locations-link-btn", "RESET COUNTS");
  reset.addEventListener("click", () => {
    if (!window.confirm("Reset all usage counts? Counting starts again from today. This can't be undone.")) return;
    resetUsage();
    renderUsage("Counts reset.");
  });
  box.appendChild(reset);
  if (message) box.appendChild(el("div", "status-line", message));
}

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
    plural(c.retired, "retired prompt", "retired prompts") + ", " + plural(c.notFit, "doesn't-fit pair", "doesn't-fit pairs"),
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
  registerDeskAction("settings", () => {
    count("screen:settings");
    renderUsage();
    renderLensList();
    renderDecks();
    renderNotifications();
    renderLastBackup();
    closeLensEditor();
    document.getElementById("import-panel").innerHTML = "";
    openSheet(sheet);
  });
  registerDeskAction("review", openReview);
  document.getElementById("settings-close").addEventListener("click", () => closeSheet(sheet));
  document.getElementById("lens-add-btn").addEventListener("click", () => openLensEditor(null));
  document.getElementById("settings-version").textContent = "from.the.hide · version " + version;
  on("curation-changed", syncDecks);
  on("light-changed", syncDecks);
  on("buildings-changed", syncDecks);
  syncLightIfDue(setUpHides().length > 0);
  const reviewSheet = document.getElementById("review");
  document.getElementById("review-close").addEventListener("click", () => {
    closeSheet(reviewSheet);
    renderDecks();
  });
  wireBackup();
  on("lenses-changed", renderLensList);
}

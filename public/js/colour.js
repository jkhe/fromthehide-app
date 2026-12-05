/* COLOUR tab: SHADES, PAIRINGS, STREET, and the pairing study view. */

import { FAMILIES, ALL_SHADES, SHADE_BY_NAME } from "./data.js";
import {
  labelColour, temperatureStatement, brightnessStatement, advanceStatement,
  lightnessL, shiftLightness, greyOf, SHIMMER_L_THRESHOLD
} from "./colour-math.js";
import { formatShortDate, on } from "./store.js";
import { addLogEntry, getLogEntries, makeDots } from "./log.js";
import { wireSubnav, openSheet, closeSheet } from "./nav.js";

let selectColourSubview = function () {};

/* ---------- swatch grid (SHADES and the picker) ---------- */
function renderSwatchGroups(containerEl, filter, onPick) {
  filter = (filter || "").trim().toLowerCase();
  containerEl.innerHTML = "";

  FAMILIES.forEach((family) => {
    const matches = family.colours.filter((c) => !filter || c[0].toLowerCase().indexOf(filter) !== -1);
    if (matches.length === 0) return;

    const groupEl = document.createElement("div");
    groupEl.className = "family-group";

    const labelEl = document.createElement("div");
    labelEl.className = "family-label";
    labelEl.textContent = family.name;
    groupEl.appendChild(labelEl);

    const gridEl = document.createElement("div");
    gridEl.className = "swatch-grid";

    matches.forEach((c) => {
      const name = c[0], hex = c[1];
      const sw = document.createElement("button");
      sw.className = "swatch";
      sw.style.background = hex;
      const span = document.createElement("span");
      span.style.color = labelColour(hex);
      span.textContent = name;
      sw.appendChild(span);
      sw.addEventListener("click", () => onPick(name, hex));
      gridEl.appendChild(sw);
    });

    groupEl.appendChild(gridEl);
    containerEl.appendChild(groupEl);
  });
}

const swatchFull = {};

export function openFullSwatch(name, hex) {
  swatchFull.el.style.background = hex;
  const textColour = labelColour(hex);
  swatchFull.name.style.color = textColour;
  swatchFull.hex.style.color = textColour;
  document.getElementById("swatch-full-hint").style.color = textColour;
  swatchFull.name.textContent = name;
  swatchFull.hex.textContent = hex.toUpperCase();
  swatchFull.el.classList.add("active");
}

/* ---------- pairing study view ---------- */
const pv = {
  a: null,
  b: null,
  mode: "push",
  grey: false,
  shimmerDelta: 0,
  sliver: 12
};

function shown(hex) {
  return pv.grey ? greyOf(hex) : hex;
}

function div(cls, bg) {
  const d = document.createElement("div");
  if (cls) d.className = cls;
  if (bg) d.style.background = bg;
  return d;
}

function renderPairingView() {
  const stage = document.getElementById("pv-stage");
  const controls = document.getElementById("pv-controls");
  const text = document.getElementById("pv-text");
  const a = pv.a, b = pv.b;

  document.getElementById("pv-title").textContent = a.name + " + " + b.name;
  document.querySelectorAll("[data-pvmode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pvmode === pv.mode);
  });
  const greyBtn = document.getElementById("pv-grey");
  greyBtn.setAttribute("aria-pressed", pv.grey ? "true" : "false");

  stage.innerHTML = "";
  controls.innerHTML = "";
  text.innerHTML = "";

  if (pv.mode === "push") {
    /* first colour as the field, second as the centred square */
    stage.appendChild(div("pv-fill", shown(a.hex)));
    stage.appendChild(div("pv-square", shown(b.hex)));
    const line = document.createElement("div");
    line.textContent = advanceStatement(a, b);
    text.appendChild(line);
    const caption = document.createElement("div");
    caption.className = "hint";
    caption.textContent = b.name + " on " + a.name + ".";
    text.appendChild(caption);
  }

  if (pv.mode === "shimmer") {
    const shiftedB = shiftLightness(b.hex, pv.shimmerDelta);
    const halves = div("pv-halves");
    halves.appendChild(div("", shown(a.hex)));
    halves.appendChild(div("", shown(shiftedB)));
    stage.appendChild(halves);

    const label = document.createElement("label");
    label.textContent = "lightness of " + b.name;
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "-40";
    slider.max = "40";
    slider.step = "1";
    slider.value = String(pv.shimmerDelta);
    slider.setAttribute("aria-label", "Shift the lightness of " + b.name);
    slider.addEventListener("input", () => {
      pv.shimmerDelta = parseInt(slider.value, 10);
      updateShimmer();
    });
    label.appendChild(slider);
    controls.appendChild(label);

    const line = document.createElement("div");
    line.id = "pv-shimmer-line";
    text.appendChild(line);
    const flag = document.createElement("div");
    flag.id = "pv-shimmer-flag";
    flag.className = "pv-flag";
    text.appendChild(flag);
    updateShimmer();
  }

  if (pv.mode === "surround") {
    const three = div("pv-three");
    [shown(b.hex), "#111111", "#f2f2f2"].forEach((bg) => {
      const panel = div("", bg);
      panel.appendChild(div("pv-square", shown(a.hex)));
      three.appendChild(panel);
    });
    stage.appendChild(three);
    const caption = document.createElement("div");
    caption.textContent = a.name + " on " + b.name + ", near-black and near-white.";
    text.appendChild(caption);
  }

  if (pv.mode === "proportion") {
    stage.appendChild(div("pv-fill", shown(b.hex)));
    const sliver = div("pv-sliver", shown(a.hex));
    sliver.id = "pv-sliver";
    sliver.style.width = pv.sliver + "%";
    stage.appendChild(sliver);

    const label = document.createElement("label");
    label.textContent = "amount of " + a.name;
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "2";
    slider.max = "50";
    slider.step = "1";
    slider.value = String(pv.sliver);
    slider.setAttribute("aria-label", "Width of " + a.name);
    slider.addEventListener("input", () => {
      pv.sliver = parseInt(slider.value, 10);
      document.getElementById("pv-sliver").style.width = pv.sliver + "%";
      document.getElementById("pv-proportion-line").textContent = a.name + " at " + pv.sliver + "% against " + b.name + ".";
    });
    label.appendChild(slider);
    controls.appendChild(label);

    const line = document.createElement("div");
    line.id = "pv-proportion-line";
    line.textContent = a.name + " at " + pv.sliver + "% against " + b.name + ".";
    text.appendChild(line);
  }
}

function updateShimmer() {
  const shiftedB = shiftLightness(pv.b.hex, pv.shimmerDelta);
  const halves = document.querySelector("#pv-stage .pv-halves");
  if (halves) halves.children[1].style.background = shown(shiftedB);
  const la = lightnessL(pv.a.hex);
  const lb = lightnessL(shiftedB);
  const diff = Math.abs(la - lb);
  document.getElementById("pv-shimmer-line").textContent =
    "L* " + Math.round(la) + " and " + Math.round(lb) + ": a difference of " + Math.round(diff) + ".";
  document.getElementById("pv-shimmer-flag").textContent =
    diff <= SHIMMER_L_THRESHOLD ? "close in lightness: the edge may shimmer" : "";
}

export function openPairingView(a, b, mode) {
  pv.a = a;
  pv.b = b;
  pv.mode = mode || "push";
  pv.shimmerDelta = 0;
  renderPairingView();
  openSheet(document.getElementById("pairing-view"));
}

function wirePairingView() {
  const sheet = document.getElementById("pairing-view");
  document.getElementById("pairing-view-close").addEventListener("click", () => closeSheet(sheet));
  document.querySelectorAll("[data-pvmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      pv.mode = btn.dataset.pvmode;
      renderPairingView();
    });
  });
  document.getElementById("pv-swap").addEventListener("click", () => {
    const t = pv.a;
    pv.a = pv.b;
    pv.b = t;
    pv.shimmerDelta = 0;
    renderPairingView();
  });
  document.getElementById("pv-grey").addEventListener("click", () => {
    pv.grey = !pv.grey;
    renderPairingView();
  });
}

/* ---------- PAIRINGS ---------- */
let currentPairing = null;

function renderPairingCard() {
  const resultEl = document.getElementById("pairing-result");
  resultEl.innerHTML = "";
  if (!currentPairing) return;
  const p = currentPairing;

  const card = document.createElement("div");
  card.className = "pairing-card";

  const blocks = document.createElement("div");
  blocks.className = "pairing-blocks";
  blocks.setAttribute("role", "button");
  blocks.setAttribute("aria-label", "Study " + p.a.name + " and " + p.b.name);
  [p.a, p.b].forEach((item) => {
    const block = document.createElement("div");
    block.className = "pairing-block";
    block.style.background = item.hex;
    const span = document.createElement("span");
    span.style.color = labelColour(item.hex);
    span.textContent = item.name;
    block.appendChild(span);
    blocks.appendChild(block);
  });
  blocks.addEventListener("click", () => openPairingView(p.a, p.b));

  const analysis = document.createElement("div");
  analysis.className = "pairing-desc";
  const tempLine = document.createElement("div");
  tempLine.textContent = temperatureStatement(p.a.hex, p.b.hex);
  const brightLine = document.createElement("div");
  brightLine.textContent = brightnessStatement(p.a.hex, p.b.hex);
  analysis.appendChild(tempLine);
  analysis.appendChild(brightLine);

  const saveBtn = document.createElement("button");
  saveBtn.className = "save-pairing-btn";
  saveBtn.textContent = "SAVE THIS PAIRING";
  saveBtn.addEventListener("click", () => {
    addLogEntry(p.a.name, "saved pairing", p.b.name);
    saveBtn.textContent = "SAVED";
    saveBtn.disabled = true;
  });

  const studyBtn = document.createElement("button");
  studyBtn.className = "save-pairing-btn pairing-open-btn";
  studyBtn.textContent = "STUDY";
  studyBtn.addEventListener("click", () => openPairingView(p.a, p.b));

  card.appendChild(blocks);
  card.appendChild(analysis);
  card.appendChild(saveBtn);
  card.appendChild(studyBtn);
  resultEl.appendChild(card);
}

function generatePairing() {
  const i = Math.floor(Math.random() * ALL_SHADES.length);
  let j;
  do {
    j = Math.floor(Math.random() * ALL_SHADES.length);
  } while (j === i);
  currentPairing = { a: ALL_SHADES[i], b: ALL_SHADES[j] };
  renderPairingCard();
}

/* ---------- picker: choose two shades ---------- */
function wirePicker() {
  const sheet = document.getElementById("picker");
  const groupsEl = document.getElementById("picker-groups");
  const searchEl = document.getElementById("picker-search");
  const promptEl = document.getElementById("picker-prompt");
  let first = null;

  function render() {
    promptEl.textContent = first ? "second colour, to go with " + first.name : "first colour";
    renderSwatchGroups(groupsEl, searchEl.value, (name) => {
      const shade = SHADE_BY_NAME[name];
      if (!first) {
        first = shade;
        searchEl.value = "";
        render();
        groupsEl.scrollTop = 0;
        return;
      }
      if (shade.name === first.name) return;
      const a = first;
      first = null;
      closeSheet(sheet);
      currentPairing = { a: a, b: shade };
      renderPairingCard();
      openPairingView(a, shade);
    });
  }

  document.getElementById("choose-pairing-btn").addEventListener("click", () => {
    first = null;
    searchEl.value = "";
    render();
    openSheet(sheet);
  });
  document.getElementById("picker-close").addEventListener("click", () => {
    first = null;
    closeSheet(sheet);
  });
  searchEl.addEventListener("input", render);
}

/* ---------- STREET: logged pairs, newest first ---------- */
function renderStreet() {
  const listEl = document.getElementById("street-list");
  listEl.innerHTML = "";
  const pairs = getLogEntries()
    .filter((e) => e.shade && e.shade2)
    .sort((a, b) => b.timestamp - a.timestamp);

  if (pairs.length === 0) {
    const empty = document.createElement("div");
    empty.className = "log-empty";
    empty.textContent = "No pairs logged yet. Add a second shade to a LOG entry.";
    listEl.appendChild(empty);
    return;
  }

  pairs.forEach((entry) => {
    const a = SHADE_BY_NAME[entry.shade];
    const b = SHADE_BY_NAME[entry.shade2];
    const row = document.createElement(a && b ? "button" : "div");
    row.className = "log-entry street-row";
    row.appendChild(makeDots(entry));

    const main = document.createElement("div");
    main.className = "log-entry-main";
    const shadeEl = document.createElement("div");
    shadeEl.className = "log-entry-shade";
    shadeEl.textContent = entry.shade + " + " + entry.shade2;
    main.appendChild(shadeEl);
    if (entry.note) {
      const noteEl = document.createElement("div");
      noteEl.className = "log-entry-note";
      noteEl.textContent = entry.note;
      main.appendChild(noteEl);
    }
    row.appendChild(main);

    const dateEl = document.createElement("div");
    dateEl.className = "log-entry-date";
    dateEl.textContent = formatShortDate(entry.timestamp);
    row.appendChild(dateEl);

    if (a && b) row.addEventListener("click", () => openPairingView(a, b));
    listEl.appendChild(row);
  });
}

export function goToShadeInColour(name, hex, switchView) {
  switchView("colour");
  selectColourSubview("shades");
  openFullSwatch(name, hex);
}

/* From a colour-pairing notification: shade names, as sent by the server. */
export function openPairingByNames(nameA, nameB, switchView) {
  const a = SHADE_BY_NAME[nameA], b = SHADE_BY_NAME[nameB];
  if (!a || !b) return false;
  switchView("colour");
  selectColourSubview("pairings");
  openPairingView(a, b);
  return true;
}

export function initColour() {
  swatchFull.el = document.getElementById("swatch-full");
  swatchFull.name = document.getElementById("swatch-full-name");
  swatchFull.hex = document.getElementById("swatch-full-hex");
  swatchFull.el.addEventListener("click", () => swatchFull.el.classList.remove("active"));

  const groupsEl = document.getElementById("swatch-groups");
  const searchEl = document.getElementById("swatch-search");
  const renderShades = () => renderSwatchGroups(groupsEl, searchEl.value, openFullSwatch);
  searchEl.addEventListener("input", renderShades);
  renderShades();

  selectColourSubview = wireSubnav(".subnav-btn[data-subview]", "subview", {
    shades: document.getElementById("subview-shades"),
    pairings: document.getElementById("subview-pairings"),
    street: document.getElementById("subview-street")
  });

  document.getElementById("new-pairing-btn").addEventListener("click", generatePairing);
  generatePairing();
  wirePicker();
  wirePairingView();
  renderStreet();
  on("log-changed", renderStreet);
}

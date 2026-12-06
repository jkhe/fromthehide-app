/* Field log (LOG tab) and its data, shared with LOOK (GO BACK, banner)
   and COLOUR (STREET). Entry: { shade, shade2?, note, timestamp, returned } */

import { KEYS, getArray, setJSON, formatShortDate, emit, on } from "./store.js";
import { ALL_SHADES, SHADE_BY_NAME } from "./data.js";
import { count } from "./usage.js";

let logEntries = [];

export function reloadLog() {
  logEntries = getArray(KEYS.log);
}

export function getLogEntries() {
  return logEntries;
}

export function saveLogEntries() {
  setJSON(KEYS.log, logEntries);
}

export function addLogEntry(shade, note, shade2) {
  const entry = { shade: shade || null, note: note, timestamp: Date.now(), returned: false };
  if (shade2) entry.shade2 = shade2;
  logEntries.push(entry);
  saveLogEntries();
  count("log-entry");
  emit("log-changed");
  return entry;
}

export function deleteLogEntry(entry) {
  const idx = logEntries.indexOf(entry);
  if (idx !== -1) {
    logEntries.splice(idx, 1);
    saveLogEntries();
    emit("log-changed");
  }
}

export function entryShadeLabel(entry) {
  if (!entry.shade) return "";
  return entry.shade2 ? entry.shade + " + " + entry.shade2 : entry.shade;
}

export function makeDots(entry) {
  const wrap = document.createElement("div");
  wrap.className = "log-dots";
  [entry.shade, entry.shade2].forEach((name) => {
    if (!name) return;
    const dot = document.createElement("div");
    dot.className = "log-dot";
    const known = SHADE_BY_NAME[name];
    dot.style.background = known ? known.hex : "#333";
    wrap.appendChild(dot);
  });
  return wrap;
}

/* Shade autocomplete, same behaviour as the original LOG input. */
export function wireShadeAutocomplete(input, listEl) {
  function render(query) {
    query = query.trim().toLowerCase();
    listEl.innerHTML = "";
    if (!query) {
      listEl.classList.remove("active");
      return;
    }
    const matches = ALL_SHADES.filter((s) => s.name.toLowerCase().indexOf(query) !== -1).slice(0, 6);
    if (matches.length === 0) {
      listEl.classList.remove("active");
      return;
    }
    matches.forEach((s) => {
      const item = document.createElement("div");
      item.className = "log-suggestion-item";
      item.textContent = s.name;
      item.addEventListener("click", () => {
        input.value = s.name;
        listEl.classList.remove("active");
      });
      listEl.appendChild(item);
    });
    listEl.classList.add("active");
  }
  input.addEventListener("input", () => render(input.value));
  input.addEventListener("blur", () => {
    setTimeout(() => listEl.classList.remove("active"), 150);
  });
}

export function initLog() {
  reloadLog();
  const listEl = document.getElementById("log-list");
  const shadeInput = document.getElementById("log-shade-input");
  const shade2Input = document.getElementById("log-shade2-input");
  const noteInput = document.getElementById("log-note-input");
  const sugg1 = document.getElementById("log-suggestions");
  const sugg2 = document.getElementById("log-suggestions2");

  function render() {
    listEl.innerHTML = "";
    if (logEntries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "log-empty";
      empty.textContent = "Nothing logged yet.";
      listEl.appendChild(empty);
      return;
    }
    const sorted = logEntries.slice().sort((a, b) => b.timestamp - a.timestamp);
    sorted.forEach((entry) => {
      const row = document.createElement("div");
      row.className = "log-entry";
      if (entry.shade) row.appendChild(makeDots(entry));

      const main = document.createElement("div");
      main.className = "log-entry-main";
      if (entry.shade) {
        const shadeEl = document.createElement("div");
        shadeEl.className = "log-entry-shade";
        shadeEl.textContent = entryShadeLabel(entry);
        main.appendChild(shadeEl);
      }
      if (entry.note) {
        const noteEl = document.createElement("div");
        noteEl.className = "log-entry-note";
        noteEl.textContent = entry.note;
        main.appendChild(noteEl);
      }

      const dateEl = document.createElement("div");
      dateEl.className = "log-entry-date";
      dateEl.textContent = formatShortDate(entry.timestamp);

      const delBtn = document.createElement("button");
      delBtn.className = "log-delete-btn";
      delBtn.textContent = "×";
      delBtn.setAttribute("aria-label", "Delete entry");
      delBtn.addEventListener("click", () => deleteLogEntry(entry));

      row.appendChild(main);
      row.appendChild(dateEl);
      row.appendChild(delBtn);
      listEl.appendChild(row);
    });
  }

  wireShadeAutocomplete(shadeInput, sugg1);
  wireShadeAutocomplete(shade2Input, sugg2);

  document.getElementById("log-add-btn").addEventListener("click", () => {
    const shadeVal = shadeInput.value.trim();
    const shade2Val = shade2Input.value.trim();
    const noteVal = noteInput.value.trim();
    if (!shadeVal) return;
    addLogEntry(shadeVal, noteVal, shade2Val || null);
    shadeInput.value = "";
    shade2Input.value = "";
    noteInput.value = "";
    sugg1.classList.remove("active");
    sugg2.classList.remove("active");
  });

  render();
  on("log-changed", render);
}

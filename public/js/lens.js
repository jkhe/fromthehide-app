/* LENS tab: the lens records from Settings > Lenses. */

import { on } from "./store.js";
import { getLenses } from "./lenses.js";

export function lensMeta(lens) {
  const parts = [];
  if (lens.focal) parts.push(lens.focal + "mm");
  if (lens.focus) parts.push(lens.focus);
  if (lens.pace) parts.push(lens.pace);
  return parts.join(" · ");
}

function render() {
  const listEl = document.getElementById("lens-list");
  listEl.innerHTML = "";
  getLenses().forEach((lens) => {
    const card = document.createElement("div");
    card.className = "lens-card";

    const name = document.createElement("div");
    name.className = "lens-name";
    name.textContent = lens.name;
    card.appendChild(name);

    const meta = document.createElement("div");
    meta.className = "lens-meta";
    meta.textContent = lensMeta(lens);
    card.appendChild(meta);

    if (lens.desc) {
      const desc = document.createElement("div");
      desc.className = "lens-desc";
      desc.textContent = lens.desc;
      card.appendChild(desc);
    }
    listEl.appendChild(card);
  });
}

export function initLensTab() {
  render();
  on("lenses-changed", render);
}

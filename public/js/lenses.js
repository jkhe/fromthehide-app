/* Lens records (Settings > Lenses) and today's selection. */

import { KEYS, getJSON, setJSON, makeId, emit } from "./store.js";
import { SEED_LENSES } from "./data.js";

export function getLenses() {
  const list = getJSON(KEYS.lenses, null);
  return Array.isArray(list) ? list : SEED_LENSES.map((l) => Object.assign({}, l));
}

export function saveLenses(list) {
  setJSON(KEYS.lenses, list);
  emit("lenses-changed");
}

/* Default pace rule for a new lens: manual focus, or 135mm and longer,
   is slow; anything else is reactive. */
export function defaultPace(focal, focus) {
  if (focus === "MF") return "slow";
  if (Number(focal) >= 135) return "slow";
  return "reactive";
}

export function newLensId() {
  return makeId("lens-");
}

/* Every lens counts as out: there is no longer a daily lens picker on FIELD,
   so an old stored choice (KEYS.lensesToday, still carried in backups) is
   not used for the draw. */
export function loadSelectedLensIds() {
  return getLenses().map((l) => l.id);
}

export function activePaces() {
  const lenses = getLenses();
  const out = {};
  loadSelectedLensIds().forEach((id) => {
    const lens = lenses.find((l) => l.id === id);
    if (lens && lens.pace) out[lens.pace] = true;
  });
  return out;
}


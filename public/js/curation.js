/* RETIRE and DOESN'T FIT, chosen on LOOK (and by REVIEW in Settings).
   Stored by prompt id on this phone. Deck files are never edited.
   fth-prompts-retired: [{ id, at }]
   fth-pairs-notfit:    [{ c, a, at }]  (container id, attention id) */

import { KEYS, getArray, setJSON, emit } from "./store.js";
import { makeExclusions } from "./engine.js";

export function getRetired() {
  return getArray(KEYS.retired).filter((r) => r && typeof r.id === "string");
}

export function getNotFit() {
  return getArray(KEYS.notFit).filter((p) => p && typeof p.c === "string" && typeof p.a === "string");
}

export function isRetired(id) {
  return getRetired().some((r) => r.id === id);
}

export function retire(id) {
  if (!id || isRetired(id)) return;
  const list = getRetired();
  list.push({ id: id, at: Date.now() });
  setJSON(KEYS.retired, list);
  emit("curation-changed");
}

export function restoreRetired(id) {
  setJSON(KEYS.retired, getRetired().filter((r) => r.id !== id));
  emit("curation-changed");
}

export function markNotFit(c, a) {
  if (!c || !a) return;
  const list = getNotFit();
  if (list.some((p) => p.c === c && p.a === a)) return;
  list.push({ c: c, a: a, at: Date.now() });
  setJSON(KEYS.notFit, list);
  emit("curation-changed");
}

export function restoreNotFit(c, a) {
  setJSON(KEYS.notFit, getNotFit().filter((p) => !(p.c === c && p.a === a)));
  emit("curation-changed");
}

/* For engine.drawPair. */
export function exclusions() {
  return makeExclusions(getRetired().map((r) => r.id), getNotFit().map((p) => [p.c, p.a]));
}

/* For the server, so notifications leave out the same prompts and pairs. */
export function exclusionLists() {
  return { retired: getRetired().map((r) => r.id), notFit: getNotFit().map((p) => [p.c, p.a]) };
}

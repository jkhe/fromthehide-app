/* Deck loading and the enabled-deck setting. Deck files are plain JSON in
   decks/, precached by the service worker so they work offline. */

import { KEYS, getArray, setJSON, emit } from "./store.js";
import { buildPools } from "./engine.js";

let catalogue = [];
let decks = [];

export async function loadDecks() {
  const idx = await fetch("decks/index.json").then((r) => r.json());
  catalogue = idx.decks || [];
  const loaded = await Promise.all(catalogue.map((d) =>
    fetch("decks/" + encodeURIComponent(d.id) + ".json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
  ));
  decks = loaded.filter(Boolean);
  return decks;
}

export function getDecks() {
  return decks;
}

export function getCatalogue() {
  return catalogue;
}

export function enabledDeckIds() {
  const stored = getArray(KEYS.decksEnabled);
  const available = decks.map((d) => d.id);
  return stored.filter((id) => available.indexOf(id) !== -1);
}

export function setDeckEnabled(id, enabled) {
  const ids = getArray(KEYS.decksEnabled).filter((x) => x !== id);
  if (enabled) ids.push(id);
  setJSON(KEYS.decksEnabled, ids);
  emit("decks-changed");
}

export function getPools() {
  return buildPools(decks, enabledDeckIds());
}

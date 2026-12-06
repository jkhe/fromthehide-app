/* Condition tags for prompts (NEEDS SUN, NEEDS DARK, LOW SUN, WET, MIST; none = ANY).
   - suggested: decks/core-conditions.json, built from the wording by scripts/build-conditions.mjs
   - a deck's own "conditions" field on a prompt (the Weather deck)
   - your choice in REVIEW > CONDITION TAGS, stored on this phone, replaces either:
     fth-condition-tags: { decisions: { id: { tags: [...], at } }, later: [id] }
   Prompt texts are never changed. */

import { KEYS, getJSON, setJSON, emit } from "./store.js";
import { conditionTagMap, cleanTags, findPrompt } from "./engine.js";
import { getDecks } from "./decks.js";

let suggestions = {};

export async function loadConditionSuggestions() {
  try {
    const data = await fetch("decks/core-conditions.json").then((r) => r.json());
    suggestions = data && typeof data === "object" ? data : {};
  } catch (e) {
    suggestions = {};
  }
  return suggestions;
}

export function setSuggestionsForTest(s) {
  suggestions = s || {};
}

export function getSuggestions() {
  return suggestions;
}

function state() {
  const s = getJSON(KEYS.conditionTags, null);
  const out = s && typeof s === "object" && !Array.isArray(s) ? s : {};
  if (!out.decisions || typeof out.decisions !== "object") out.decisions = {};
  if (!Array.isArray(out.later)) out.later = [];
  return out;
}

function save(s) {
  setJSON(KEYS.conditionTags, s);
  emit("condition-tags-changed");
}

export function getChoices() {
  return state().decisions;
}

/* { id: [tags] } for the draw */
export function tagMap() {
  return conditionTagMap(getDecks(), suggestions, getChoices());
}

/* every prompt id in the decks, suggested ones first (in deck order), then the rest */
function allIds() {
  const ids = [];
  getDecks().forEach((deck) => {
    [deck.containers, deck.attentions, deck.lensContainers].forEach((list) => (list || []).forEach((p) => ids.push(p.id)));
  });
  const sugg = ids.filter((id) => suggestions[id]);
  return sugg.concat(ids.filter((id) => !suggestions[id]));
}

export function queue() {
  const s = state();
  const open = allIds().filter((id) => !s.decisions[id]);
  const later = s.later.filter((id) => open.indexOf(id) !== -1);
  return open.filter((id) => later.indexOf(id) === -1).concat(later);
}

export function progress() {
  const s = state();
  const ids = allIds();
  const sugg = ids.filter((id) => suggestions[id]);
  return {
    decided: ids.filter((id) => s.decisions[id]).length,
    total: ids.length,
    suggestedDecided: sugg.filter((id) => s.decisions[id]).length,
    suggestedTotal: sugg.length
  };
}

/* the tags a prompt has before you choose: the deck's own, else the suggestion */
export function startingTags(id) {
  const p = findPrompt(getDecks(), id);
  if (p && Array.isArray(p.conditions)) return { tags: cleanTags(p.conditions), from: "deck" };
  if (suggestions[id]) return { tags: cleanTags(suggestions[id].tags), from: "suggested", why: suggestions[id].why };
  return { tags: [], from: "none" };
}

/* tags = [] means ANY */
export function choose(id, tags) {
  const s = state();
  s.decisions[id] = { tags: cleanTags(tags), at: Date.now() };
  s.later = s.later.filter((x) => x !== id);
  save(s);
}

export function later(id) {
  const s = state();
  s.later = s.later.filter((x) => x !== id).concat([id]);
  save(s);
}

/* for the server: only your own choices (it has the suggestions and deck tags itself) */
export function choicesForServer() {
  const d = getChoices();
  const out = {};
  Object.keys(d).forEach((id) => { out[id] = cleanTags(d[id].tags); });
  return out;
}

/* for COPY DECISIONS */
export function conditionDecisions() {
  const decks = getDecks();
  const d = getChoices();
  const p = progress();
  return {
    decided: p.decided,
    total: p.total,
    chosen: Object.keys(d).map((id) => {
      const pr = findPrompt(decks, id);
      const start = startingTags(id);
      return { id: id, text: pr ? pr.text : null, tags: d[id].tags.length ? d[id].tags : ["ANY"], suggested: start.from === "suggested" ? start.tags : [] };
    })
  };
}

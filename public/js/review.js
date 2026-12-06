/* REVIEW: the flags from PROMPT_REVIEW.md (decks/review.json), one prompt at a
   time, with KEEP / RETIRE / LATER. Decisions are stored by prompt id:
   fth-review: { decisions: { id: { d: "keep" | "retire", at } }, later: [id] }
   No prompt text is ever changed. */

import { KEYS, getJSON, setJSON, emit } from "./store.js";
import { retire, getRetired, getNotFit } from "./curation.js";
import { findPrompt } from "./engine.js";
import { getDecks } from "./decks.js";
import { conditionDecisions } from "./condition-tags.js";

let flags = [];

export async function loadReview() {
  try {
    const data = await fetch("decks/review.json").then((r) => r.json());
    flags = Array.isArray(data.flags) ? data.flags : [];
  } catch (e) {
    flags = [];
  }
  return flags;
}

export function setFlagsForTest(list) {
  flags = list;
}

function state() {
  const s = getJSON(KEYS.review, null);
  const out = s && typeof s === "object" ? s : {};
  if (!out.decisions || typeof out.decisions !== "object") out.decisions = {};
  if (!Array.isArray(out.later)) out.later = [];
  return out;
}

function save(s) {
  setJSON(KEYS.review, s);
  emit("review-changed");
}

/* Flagged prompt ids in file order, each once. */
export function flaggedIds() {
  const seen = {};
  const ids = [];
  flags.forEach((f) => {
    if (!seen[f.id]) { seen[f.id] = true; ids.push(f.id); }
  });
  return ids;
}

export function flagsFor(id) {
  return flags.filter((f) => f.id === id);
}

/* Undecided ids: those never put off first, then the LATER ones in the order they were put off. */
export function queue() {
  const s = state();
  const open = flaggedIds().filter((id) => !s.decisions[id]);
  const later = s.later.filter((id) => open.indexOf(id) !== -1);
  return open.filter((id) => later.indexOf(id) === -1).concat(later);
}

export function progress() {
  const s = state();
  const ids = flaggedIds();
  return { reviewed: ids.filter((id) => s.decisions[id]).length, total: ids.length };
}

export function keep(id) {
  const s = state();
  s.decisions[id] = { d: "keep", at: Date.now() };
  s.later = s.later.filter((x) => x !== id);
  save(s);
}

export function retireFromReview(id) {
  retire(id);
  const s = state();
  s.decisions[id] = { d: "retire", at: Date.now() };
  s.later = s.later.filter((x) => x !== id);
  save(s);
}

export function later(id) {
  const s = state();
  s.later = s.later.filter((x) => x !== id).concat([id]);
  save(s);
}

/* Everything decided on this phone, as JSON for a Claude Code session to apply to the deck files. */
export function decisionsJson(now) {
  const decks = getDecks();
  const text = (id) => { const p = findPrompt(decks, id); return p ? p.text : null; };
  const s = state();
  const decided = (d) => Object.keys(s.decisions).filter((id) => s.decisions[id].d === d)
    .map((id) => ({ id: id, text: text(id) }));
  const p = progress();
  return JSON.stringify({
    app: "from.the.hide",
    kind: "prompt-decisions",
    exportedAt: new Date(now || Date.now()).toISOString(),
    note: "Decisions made on the phone. Retired prompts are never drawn; doesn't-fit pairs are never drawn together. conditionTags are the condition tags you chose (ANY = drawn in any conditions), with what was suggested. Deck files have not been changed.",
    retired: getRetired().map((r) => ({ id: r.id, text: text(r.id), at: new Date(r.at).toISOString() })),
    doesntFit: getNotFit().map((n) => ({
      container: { id: n.c, text: text(n.c) },
      attention: { id: n.a, text: text(n.a) },
      at: new Date(n.at).toISOString()
    })),
    review: {
      reviewed: p.reviewed,
      total: p.total,
      kept: decided("keep"),
      retired: decided("retire"),
      later: s.later.filter((id) => !s.decisions[id])
    },
    conditionTags: conditionDecisions()
  }, null, 2);
}

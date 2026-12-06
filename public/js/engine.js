/* Prompt engine. Behaviour is the original app's, keyed by prompt id:
   - CONTAINER drawn from the pace-filtered pool (plus lens containers when
     two or more lenses are out today), weighted by kept it / skip score
   - ATTENTION drawn from the same axis (any axis if the container has none
     or nothing matches), also weighted
   - weight = 1 + score clamped to [-0.8, 5]; kept it +1; skip -0.5, floor -2
   - five-item no-repeat cooldown per list (session only)
   - RETIRED prompts are never drawn; a DOESN'T FIT container + attention
     pair is never drawn together. Neither ever leaves the engine with
     nothing to draw (see attentionCandidates).
   - CONDITIONS (optional): with opts.conditions and opts.conditionTags the draw
     follows the hour's light, wet and mist (see judgeConditions). Without them
     the draw is exactly as before.
   Pure functions: used by the app and by the notification worker. */

export const RECENT_COOLDOWN_SIZE = 5;
export const SCORE_FLOOR = -2;
export const WEIGHT_MIN_SCORE = -0.8;
export const WEIGHT_MAX_SCORE = 5;

export function weightFor(score) {
  return 1 + Math.min(Math.max(score || 0, WEIGHT_MIN_SCORE), WEIGHT_MAX_SCORE);
}

export function weightedRandomPick(items, scores, rand, extra) {
  const r0 = (rand || Math.random)();
  const weights = items.map((item) => weightFor(scores ? scores[item.id] : 0) * (extra && extra[item.id] ? extra[item.id] : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = r0 * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function applyCooldown(items, recentIds) {
  const filtered = items.filter((item) => recentIds.indexOf(item.id) === -1);
  return filtered.length > 0 ? filtered : items;
}

export function pushRecent(recentIds, id) {
  recentIds.push(id);
  if (recentIds.length > RECENT_COOLDOWN_SIZE) recentIds.shift();
}

/* Merge every enabled deck into three lists. */
export function buildPools(decks, enabledIds) {
  const pools = { containers: [], attentions: [], lensContainers: [] };
  decks.forEach((deck) => {
    if (enabledIds.indexOf(deck.id) === -1) return;
    (deck.containers || []).forEach((c) => pools.containers.push(c));
    (deck.attentions || []).forEach((a) => pools.attentions.push(a));
    (deck.lensContainers || []).forEach((l) => pools.lensContainers.push(l));
  });
  return pools;
}

export function pairKey(containerId, attentionId) {
  return containerId + "|" + attentionId;
}

/* { retired: { id: true }, notFit: { "c|a": true } } from stored lists. */
export function makeExclusions(retiredIds, notFitPairs) {
  const ex = { retired: {}, notFit: {} };
  (retiredIds || []).forEach((id) => { if (typeof id === "string") ex.retired[id] = true; });
  (notFitPairs || []).forEach((p) => {
    if (Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "string") ex.notFit[pairKey(p[0], p[1])] = true;
  });
  return ex;
}

/* Attentions that may go with this container, in order of preference:
   1. same axis, not retired, and the pair not marked DOESN'T FIT
   2. any axis, not retired, not DOESN'T FIT
   3. same axis, not retired
   4. any attention that isn't retired
   5. any attention at all
   so a pair marked DOESN'T FIT only comes back if nothing else is left. */
export function attentionCandidates(pools, containerItem, ex) {
  const retired = (ex && ex.retired) || {};
  const notFit = (ex && ex.notFit) || {};
  const live = pools.attentions.filter((a) => !retired[a.id]);
  const fits = (a) => !notFit[pairKey(containerItem.id, a.id)];
  const sameAxis = (list) => containerItem.axis ? list.filter((a) => a.axis === containerItem.axis) : list;
  const tiers = [
    sameAxis(live).filter(fits),
    live.filter(fits),
    sameAxis(live),
    live,
    pools.attentions
  ];
  for (const t of tiers) if (t.length) return t;
  return [];
}

/* activePaces: { reactive: true, slow: true } from today's lenses.
   selectedLensCount: number of lenses out today. */
export function getContainerPool(pools, activePaces, selectedLensCount) {
  const pool = pools.containers.filter((c) => {
    if (c.pace === "any") return true;
    return !!activePaces[c.pace];
  }).map((c) => ({ id: c.id, text: c.text, axis: c.axis }));

  if (selectedLensCount >= 2) {
    pools.lensContainers.forEach((l) => {
      pool.push({ id: l.id, text: l.text, axis: null });
    });
  }
  return pool;
}

export function attentionPoolFor(pools, containerItem) {
  let attentionPool = containerItem.axis
    ? pools.attentions.filter((a) => a.axis === containerItem.axis)
    : pools.attentions;
  if (attentionPool.length === 0) attentionPool = pools.attentions;
  return attentionPool;
}

/* ---------- CONDITIONS ---------- */

/* the tags a prompt can carry; a prompt with none is ANY */
export const CONDITION_TAGS = ["NEEDS SUN", "NEEDS DARK", "LOW SUN", "WET", "MIST"];
/* extra weights (multiplied with the kept it / skip weight) */
export const SUN_WEIGHT = 2;        /* NEEDS SUN prompts in SUN or BROKEN light */
export const LOW_SUN_WEIGHT = 2;    /* LOW SUN prompts while the sun is low, in SUN or BROKEN light */
export const DARK_WEIGHT = 3;       /* NEEDS DARK prompts after dark */
export const WET_WEIGHT = 3;        /* WET prompts in RAIN or JUST RAINED */
export const MIST_WEIGHT = 3;       /* MIST prompts in MIST */

export function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  return CONDITION_TAGS.filter((t) => tags.indexOf(t) !== -1);
}

/* { id: [tags] } for every prompt in the decks. Your own choice (REVIEW > CONDITION TAGS)
   wins; then a deck's own "conditions" field; then the suggestion from core-conditions.json. */
export function conditionTagMap(decks, suggestions, choices) {
  const map = {};
  const sug = suggestions || {};
  const mine = choices || {};
  decks.forEach((deck) => {
    [deck.containers, deck.attentions, deck.lensContainers].forEach((list) => {
      (list || []).forEach((p) => {
        let tags;
        if (mine[p.id] && Array.isArray(mine[p.id].tags)) tags = mine[p.id].tags;
        else if (Array.isArray(p.conditions)) tags = p.conditions;
        else if (sug[p.id] && Array.isArray(sug[p.id].tags)) tags = sug[p.id].tags;
        tags = cleanTags(tags);
        if (tags.length) map[p.id] = tags;
      });
    });
  });
  return map;
}

/* Whether a prompt with these tags may be drawn in these conditions, and its extra weight.
   c = { light: SUN|BROKEN|FLAT|DARK|null, lowSun, wet: RAIN|JUST RAINED|DRY|null, mist } (null light = no forecast)
   - WET and MIST prompts are only drawn in those conditions (hard: never relaxed)
   - NEEDS DARK only after dark; NEEDS SUN never in FLAT light or the dark;
     LOW SUN only while the sun is low, and not in FLAT light (soft: relaxed only if nothing else is left)
   - with no forecast, NEEDS SUN is drawn as before, without extra weight */
export function judgeConditions(tags, c) {
  const res = { ok: true, hard: false, weight: 1, left: [], boosted: [] };
  if (!tags || !tags.length) return res;
  const cond = c || {};
  const light = cond.light || null;
  const wet = cond.wet === "RAIN" || cond.wet === "JUST RAINED";
  const no = (tag, hard) => { res.ok = false; res.hard = res.hard || hard; res.left.push(tag); };
  if (tags.indexOf("WET") !== -1) { if (!wet) no("WET", true); else { res.weight *= WET_WEIGHT; res.boosted.push("WET"); } }
  if (tags.indexOf("MIST") !== -1) { if (cond.mist !== true) no("MIST", true); else { res.weight *= MIST_WEIGHT; res.boosted.push("MIST"); } }
  if (tags.indexOf("NEEDS DARK") !== -1) { if (light !== "DARK") no("NEEDS DARK", false); else { res.weight *= DARK_WEIGHT; res.boosted.push("NEEDS DARK"); } }
  if (tags.indexOf("NEEDS SUN") !== -1) {
    if (light === "DARK" || light === "FLAT") no("NEEDS SUN", false);
    else if (light === "SUN" || light === "BROKEN") { res.weight *= SUN_WEIGHT; res.boosted.push("NEEDS SUN"); }
  }
  if (tags.indexOf("LOW SUN") !== -1) {
    if (!cond.lowSun || light === "DARK" || light === "FLAT") no("LOW SUN", false);
    else if (light === "SUN" || light === "BROKEN") { res.weight *= LOW_SUN_WEIGHT; res.boosted.push("LOW SUN"); }
  }
  if (!res.ok) res.weight = 0;
  return res;
}

/* Split a list by the conditions: { ok: [...], relaxed: [...], weights: { id: w }, left: {tag:true}, boosted: {tag:true} }
   relaxed = everything except the hard exclusions, for when ok is empty. */
function filterByConditions(items, tagMap, c, effects) {
  const ok = [], relaxed = [];
  items.forEach((item) => {
    const j = judgeConditions(tagMap[item.id], c);
    if (j.ok) {
      ok.push(item);
      if (j.weight !== 1) effects.weights[item.id] = j.weight;
      j.boosted.forEach((t) => { effects.boosted[t] = true; });
    } else {
      j.left.forEach((t) => { effects.left[t] = true; });
    }
    if (!j.hard) relaxed.push(item);
  });
  return ok.length ? ok : relaxed;
}

/* The small line under the prompt when the conditions changed the draw, or "". */
export function conditionNote(c, effects) {
  if (!c || !effects) return "";
  const b = effects.boosted, l = effects.left;
  if (b.WET) return c.wet === "RAIN" ? "Raining: wet prompts first." : "Wet ground: wet prompts first.";
  if (b.MIST) return "Mist: mist prompts first.";
  if (b["NEEDS DARK"]) return "Dark: night prompts first.";
  if (c.light === "FLAT" && (l["NEEDS SUN"] || l["LOW SUN"])) return "Flat light: sun prompts left out.";
  if (c.light === "DARK" && (l["NEEDS SUN"] || l["LOW SUN"])) return "Dark: sun prompts left out.";
  if (b["LOW SUN"]) return "Low sun: low-sun prompts in.";
  if (b["NEEDS SUN"]) return (c.light === "BROKEN" ? "Broken sun" : "Sun out") + ": sun prompts first.";
  return "";
}

/* Returns { container, attention, note } or null if the pools are empty.
   recentC / recentA are mutated (cooldown).
   opts.conditions + opts.conditionTags: draw for the hour's conditions (see judgeConditions). */
export function drawPair(pools, opts) {
  const o = opts || {};
  const ex = o.exclusions || { retired: {}, notFit: {} };
  const all = getContainerPool(pools, o.activePaces || {}, o.selectedLensCount || 0);
  if (all.length === 0 || pools.attentions.length === 0) return null;
  /* retired containers are left out unless that would leave nothing */
  const live = all.filter((c) => !ex.retired[c.id]);
  let pool = live.length ? live : all;
  let attentionPools = pools;
  let effects = null;
  const useConditions = o.conditions !== undefined && o.conditionTags;
  if (useConditions) {
    effects = { weights: {}, left: {}, boosted: {} };
    pool = filterByConditions(pool, o.conditionTags, o.conditions, effects);
    const atts = filterByConditions(pools.attentions, o.conditionTags, o.conditions, effects);
    attentionPools = { containers: pools.containers, lensContainers: pools.lensContainers, attentions: atts };
    if (pool.length === 0 || atts.length === 0) return null;
  }
  const recentC = o.recentC || [];
  const recentA = o.recentA || [];
  const w = effects ? effects.weights : null;
  const containerItem = weightedRandomPick(applyCooldown(pool, recentC), o.scores, o.rand, w);
  const attentionItem = weightedRandomPick(applyCooldown(attentionCandidates(attentionPools, containerItem, ex), recentA), o.scores, o.rand, w);
  pushRecent(recentC, containerItem.id);
  pushRecent(recentA, attentionItem.id);
  return { container: containerItem, attention: attentionItem, note: useConditions ? conditionNote(o.conditions, effects) : "" };
}

/* kept it / skip. Mutates and returns scores. */
export function applyFeedback(scores, ids, kept) {
  ids.forEach((id) => {
    if (!id) return;
    const current = scores[id] || 0;
    scores[id] = kept ? (current + 1) : Math.max(current - 0.5, SCORE_FLOOR);
  });
  return scores;
}

export function findPrompt(decks, id) {
  for (const deck of decks) {
    for (const list of [deck.containers, deck.attentions, deck.lensContainers]) {
      const hit = (list || []).find((p) => p.id === id);
      if (hit) return hit;
    }
  }
  return null;
}

/* { text: id } across every deck, for migrating text-keyed scores. */
export function textToIdMap(decks) {
  const map = {};
  decks.forEach((deck) => {
    [deck.containers, deck.attentions, deck.lensContainers].forEach((list) => {
      (list || []).forEach((p) => {
        if (!(p.text in map)) map[p.text] = p.id;
      });
    });
  });
  return map;
}

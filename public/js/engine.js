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
   Pure functions: used by the app and by the notification worker. */

export const RECENT_COOLDOWN_SIZE = 5;
export const SCORE_FLOOR = -2;
export const WEIGHT_MIN_SCORE = -0.8;
export const WEIGHT_MAX_SCORE = 5;

export function weightFor(score) {
  return 1 + Math.min(Math.max(score || 0, WEIGHT_MIN_SCORE), WEIGHT_MAX_SCORE);
}

export function weightedRandomPick(items, scores, rand) {
  const r0 = (rand || Math.random)();
  const weights = items.map((item) => weightFor(scores ? scores[item.id] : 0));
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

/* Returns { container, attention } or null if the pools are empty.
   recentC / recentA are mutated (cooldown). */
export function drawPair(pools, opts) {
  const o = opts || {};
  const ex = o.exclusions || { retired: {}, notFit: {} };
  const all = getContainerPool(pools, o.activePaces || {}, o.selectedLensCount || 0);
  if (all.length === 0 || pools.attentions.length === 0) return null;
  /* retired containers are left out unless that would leave nothing */
  const live = all.filter((c) => !ex.retired[c.id]);
  const pool = live.length ? live : all;
  const recentC = o.recentC || [];
  const recentA = o.recentA || [];
  const containerItem = weightedRandomPick(applyCooldown(pool, recentC), o.scores, o.rand);
  const attentionItem = weightedRandomPick(applyCooldown(attentionCandidates(pools, containerItem, ex), recentA), o.scores, o.rand);
  pushRecent(recentC, containerItem.id);
  pushRecent(recentA, attentionItem.id);
  return { container: containerItem, attention: attentionItem };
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

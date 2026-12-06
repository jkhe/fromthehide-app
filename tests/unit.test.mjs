/* node --test tests/  (Node 20+, no dependencies) */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { v0Fixture } from "./fixtures-v0.mjs";
import { migrateMap, KEYS, SNAPSHOT_KEY, SCHEMA_KEY, migrateLocalStorage } from "../public/js/migrate.js";
import { textToIdMap, drawPair, buildPools, applyFeedback, weightFor, getContainerPool, makeExclusions, attentionCandidates } from "../public/js/engine.js";
import { mergeMaps, prepareImport, buildBackup, summarise, applyReplace, applyMerge, PRE_IMPORT_SNAPSHOT_KEY } from "../public/js/backup.js";
import { lightnessL, greyOf, shiftLightness, hexToLab, labToHex, SHIMMER_L_THRESHOLD, advanceStatement } from "../public/js/colour-math.js";
import { SEED_HIDES } from "../public/js/data.js";

const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
const textToId = textToIdMap([core]);
const NOW = new Date("2026-12-05T10:00:00Z").getTime();
const P = (map, k) => JSON.parse(map[k]);

class MemStorage {
  constructor(obj) { this.m = new Map(Object.entries(obj || {})); }
  get length() { return this.m.size; }
  key(i) { return Array.from(this.m.keys())[i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  dump() { return Object.fromEntries(this.m); }
}

test("deck: every prompt has a unique stable id and the counts match the old app", () => {
  assert.equal(core.containers.length, 164);
  assert.equal(core.attentions.length, 94);
  assert.equal(core.lensContainers.length, 6);
  const ids = [...core.containers, ...core.attentions, ...core.lensContainers].map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("deck: prompts are verbatim from the old index.html", () => {
  const legacy = fs.readFileSync(new URL("../legacy/index.html", import.meta.url), "utf8");
  for (const p of [...core.containers, ...core.attentions, ...core.lensContainers]) {
    const asJs = JSON.stringify(p.text).slice(1, -1).replace(/—/g, "\\u2014");
    assert.ok(legacy.includes(JSON.stringify(p.text).slice(1, -1)) || legacy.includes(asJs), "not found verbatim: " + p.text);
  }
});

test("migration v0 -> v1 keeps every piece of data", () => {
  const before = v0Fixture();
  const after = migrateMap(before, textToId, { now: NOW });

  assert.equal(after[SCHEMA_KEY], "5");

  // snapshot of the untouched originals
  const snap = P(after, SNAPSHOT_KEY);
  assert.deepEqual(snap.data, before);

  // scores: text -> id, unmatched kept aside
  const scores = P(after, KEYS.scores);
  assert.equal(scores["core-c001"], 3);
  assert.equal(scores[textToId["What's allowed to be seen, and what isn't."]], -0.5);
  assert.equal(scores["core-l01"], 1);
  assert.equal(scores["core-c002"], -2);
  assert.deepEqual(P(after, KEYS.scoresUnmatched), { "A prompt that was deleted from the code long ago": 2 });

  // log: same length, pair split, odd entries untouched
  const log = P(after, KEYS.log);
  assert.equal(log.length, 5);
  assert.deepEqual(log[1], { shade: "Rust", shade2: "Sky", note: "saved pairing", timestamp: new Date("2026-10-05T18:00:00Z").getTime(), returned: false });
  assert.equal(log[0].returned, true);
  assert.equal(log[3].shade, "Not A Shade");
  assert.equal(log[4].shade, "Hot + Teal + Bone"); // not a clean pair: left alone
  assert.equal(log[2].shade, null);

  // counters untouched
  assert.equal(after[KEYS.sessionCount], "37");
  assert.equal(after[KEYS.lastOpened], "2026-12-04");
  assert.equal(after[KEYS.lastReturn], before[KEYS.lastReturn]);

  // lenses: five seeded (no Sigma 45mm), today's selection carried through the rename
  const lenses = P(after, KEYS.lenses);
  assert.equal(lenses.length, 5);
  assert.deepEqual(P(after, KEYS.lensesToday), ["ricoh-28", "skopar-50", "telyt-180"]);
  assert.deepEqual(lenses.filter((l) => l.pace === "slow").map((l) => l.name), ["Voigtländer Skopar 50mm", "Elmarit-R 135mm", "APO-Telyt-R 180mm"]);

  // locations
  assert.equal(after[KEYS.locationsRemoved], before[KEYS.locationsRemoved]);
  assert.equal(after[KEYS.locationsCustom], before[KEYS.locationsCustom]);
  assert.equal(after[KEYS.locationLogsV0], undefined);
  const sessions = P(after, KEYS.locationSessions);
  assert.equal(sessions.battersea.length, 2);
  assert.equal(sessions.battersea[0].notes, "Turbine Hall at 4pm, light shafts gone by 4.20");
  assert.equal(sessions.battersea[0].date, "2026-11-01");
  assert.equal(sessions.battersea[0].minutes, null);
  assert.equal(sessions.battersea[0].instinctive, 0);
  assert.equal(sessions.c1[0].notes, "frost on the benches");

  // hides: own note kept, missing seeds added, nothing overwritten
  const hides = P(after, KEYS.hides);
  const spoons = hides.filter((h) => h.name === "Wetherspoons, Brockley");
  assert.equal(spoons.length, 1);
  assert.equal(spoons[0].note, "my own note about the window seats");
  assert.ok(hides.find((h) => h.name === "Lewisham bus garage"));
  assert.equal(hides.length, 2 + SEED_HIDES.length - 1);

  assert.deepEqual(P(after, KEYS.decksEnabled), ["core", "weather"]);
});

test("migration is idempotent and safe to re-run after an interruption", () => {
  const once = migrateMap(v0Fixture(), textToId, { now: NOW });
  const again = migrateMap(once, textToId, { now: NOW + 1000 });
  assert.deepEqual(again, once);
  // simulate a crash before the version key was written
  const interrupted = Object.assign({}, once);
  delete interrupted[SCHEMA_KEY];
  const rerun = migrateMap(interrupted, textToId, { now: NOW + 5000 });
  assert.deepEqual(P(rerun, KEYS.scores), P(once, KEYS.scores));
  assert.deepEqual(P(rerun, KEYS.locationSessions), P(once, KEYS.locationSessions));
  assert.deepEqual(P(rerun, KEYS.hides).length, P(once, KEYS.hides).length);
  assert.deepEqual(P(rerun, KEYS.lensesToday), P(once, KEYS.lensesToday));
});

test("migration on a real Storage object writes version last and touches nothing else", () => {
  const s = new MemStorage(Object.assign({ "unrelated-key": "keep me" }, v0Fixture()));
  const res = migrateLocalStorage(s, textToId);
  assert.equal(res.migrated, true);
  assert.equal(s.getItem("unrelated-key"), "keep me");
  assert.equal(s.getItem(SCHEMA_KEY), "5");
  assert.equal(migrateLocalStorage(s, textToId).migrated, false);
});

test("empty storage (fresh install) gets seeds and version", () => {
  const after = migrateMap({}, textToId, { now: NOW });
  assert.equal(after[SNAPSHOT_KEY], undefined);
  assert.equal(P(after, KEYS.hides).length, SEED_HIDES.length);
  assert.equal(P(after, KEYS.lenses).length, 5);
  assert.equal(after[KEYS.lensesToday], undefined); // nothing stored = all lenses out, as before
});

test("engine: weights, caps, floor and cooldown match the old app", () => {
  assert.equal(weightFor(0), 1);
  assert.equal(weightFor(10), 6);
  assert.ok(Math.abs(weightFor(-2) - 0.2) < 1e-9);
  const s = {};
  applyFeedback(s, ["x"], false); applyFeedback(s, ["x"], false); applyFeedback(s, ["x"], false); applyFeedback(s, ["x"], false); applyFeedback(s, ["x"], false);
  assert.equal(s.x, -2);
  applyFeedback(s, ["x"], true);
  assert.equal(s.x, -1);

  const pools = buildPools([core], ["core"]);
  const recentC = [], recentA = [];
  const seen = [];
  for (let i = 0; i < 6; i++) {
    const pair = drawPair(pools, { activePaces: { reactive: true, slow: true }, selectedLensCount: 6, scores: {}, recentC, recentA });
    seen.push(pair.container.id);
    if (pair.container.axis) assert.equal(pair.attention.axis, pair.container.axis);
  }
  assert.equal(new Set(seen.slice(0, 5)).size, 5); // no repeat inside the cooldown window
});

test("engine: pace filter reads the lens paces", () => {
  const pools = buildPools([core], ["core"]);
  const reactiveOnly = getContainerPool(pools, { reactive: true }, 1);
  assert.ok(reactiveOnly.every((c) => c.id.startsWith("core-c")));
  assert.ok(!reactiveOnly.some((c) => core.containers.find((x) => x.id === c.id).pace === "slow"));
  const withLens = getContainerPool(pools, { reactive: true }, 2);
  assert.equal(withLens.length, reactiveOnly.length + 6);
  const none = buildPools([core], []);
  assert.equal(drawPair(none, {}), null);
});

test("backup: v0 export imports, counts are right, merge keeps everything", () => {
  const backupText = JSON.stringify(buildBackup(v0Fixture(), NOW));
  const prepared = prepareImport(backupText, textToId);
  assert.equal(prepared.fromVersion, 0);
  assert.equal(prepared.counts.logEntries, 5);
  assert.equal(prepared.counts.pairs, 1);
  assert.equal(prepared.counts.scores, 4);
  assert.equal(prepared.counts.unmatchedScores, 1);
  assert.equal(prepared.counts.sessions, 3);
  assert.equal(prepared.counts.customLocations, 3);
  assert.equal(prepared.counts.timesOut, 37);

  // a fresh phone: seeds only, then merge the old backup
  const fresh = migrateMap({}, textToId, { now: NOW });
  const merged = mergeMaps(fresh, prepared.map);
  const hides = P(merged, KEYS.hides);
  assert.equal(hides.find((h) => h.name === "Wetherspoons, Brockley").note, "my own note about the window seats");
  assert.equal(hides.filter((h) => h.name === "Wetherspoons, Brockley").length, 1);
  assert.equal(P(merged, KEYS.log).length, 5);
  assert.equal(merged[KEYS.sessionCount], "37");

  // merging twice adds nothing new
  const twice = mergeMaps(merged, prepared.map);
  assert.deepEqual(P(twice, KEYS.log), P(merged, KEYS.log));
  assert.deepEqual(P(twice, KEYS.locationSessions), P(merged, KEYS.locationSessions));
});

test("backup: replace keeps a snapshot of what was there, leaves device keys alone", () => {
  const s = new MemStorage(migrateMap(v0Fixture(), textToId, { now: NOW }));
  s.setItem("fth-push", JSON.stringify({ enabled: true, endpoint: "https://example.invalid/x" }));
  const before = s.dump();
  const imported = migrateMap({}, textToId, { now: NOW });
  applyReplace(s, imported, NOW);
  assert.equal(s.getItem("fth-push"), before["fth-push"]);
  const snap = JSON.parse(s.getItem(PRE_IMPORT_SNAPSHOT_KEY));
  assert.equal(snap.data[KEYS.log], before[KEYS.log]);
  assert.equal(s.getItem(KEYS.log), null);
  applyMerge(s, migrateMap(v0Fixture(), textToId, { now: NOW }), NOW);
  assert.equal(JSON.parse(s.getItem(KEYS.log)).length, 5);
});

test("colour: CIELAB round trip, grey keeps L*, shimmer threshold", () => {
  for (const hex of ["#006b8f", "#ff2400", "#f5f5dc", "#0a0a0a", "#7fff00"]) {
    assert.equal(labToHex(hexToLab(hex)), hex);
    assert.ok(Math.abs(lightnessL(greyOf(hex)) - lightnessL(hex)) < 0.6);
  }
  assert.ok(Math.abs(lightnessL("#ffffff") - 100) < 0.01);
  assert.ok(Math.abs(lightnessL(shiftLightness("#808080", 10)) - lightnessL("#808080") - 10) < 0.6);
  assert.equal(SHIMMER_L_THRESHOLD, 8);
  assert.match(advanceStatement({ name: "Scarlet", hex: "#FF2400" }, { name: "Navy", hex: "#001F5B" }), /^Scarlet tends to come forward/);
});

test("v1 -> v2 removes the sold Sigma 45mm and keeps a snapshot", () => {
  const lensesV1 = [
    { id: "ricoh-28", name: "Ricoh 28mm", focal: 28, focus: "AF", pace: "reactive", desc: "x" },
    { id: "sigma-45", name: "Sigma 45mm", focal: 45, focus: "AF", pace: "reactive", desc: "y" },
    { id: "mine-1", name: "My own lens", focal: 35, focus: "MF", pace: "slow", desc: "" }
  ];
  const v1 = {
    [SCHEMA_KEY]: "1",
    [KEYS.lenses]: JSON.stringify(lensesV1),
    [KEYS.lensesToday]: JSON.stringify(["sigma-45", "mine-1"]),
    [KEYS.log]: JSON.stringify([{ shade: "Rust", note: "n", timestamp: 1, returned: false }])
  };
  const after = migrateMap(v1, textToId, { now: NOW });
  assert.equal(after[SCHEMA_KEY], "5");
  assert.deepEqual(P(after, KEYS.lenses).map((l) => l.id), ["ricoh-28", "mine-1"]);
  assert.deepEqual(P(after, KEYS.lensesToday), ["mine-1"]);
  assert.equal(after[KEYS.log], v1[KEYS.log]); // nothing else touched
  const snap = JSON.parse(after["fth-pre-v2-snapshot"]);
  assert.equal(snap.data[KEYS.lenses], v1[KEYS.lenses]);
  assert.equal(snap.data[KEYS.lensesToday], v1[KEYS.lensesToday]);
  // already v2: nothing runs again
  assert.deepEqual(migrateMap(after, textToId, { now: NOW + 1 }), after);
  // user deleted it already: lens list left exactly as it was
  const without = Object.assign({}, v1, { [KEYS.lenses]: JSON.stringify([lensesV1[0]]), [KEYS.lensesToday]: JSON.stringify(["ricoh-28"]) });
  const after2 = migrateMap(without, textToId, { now: NOW });
  assert.equal(after2[KEYS.lenses], without[KEYS.lenses]);
  assert.equal(after2[KEYS.lensesToday], without[KEYS.lensesToday]);
});

test("v2 -> v3 keeps on/off, min, max and kinds, applies the new windows, snapshot first", () => {
  const push = { enabled: true, endpoint: "https://web.push.apple.com/x", weekly: { enabled: true, day: 6, time: "08:30" },
    random: { enabled: true, min: 2, max: 4, start: "09:00", end: "19:00", kinds: ["colour"] } };
  const v2 = { [SCHEMA_KEY]: "2", [KEYS.push]: JSON.stringify(push), [KEYS.log]: JSON.stringify([{ shade: "Rust", note: "", timestamp: 1, returned: false }]) };
  const after = migrateMap(v2, textToId, { now: NOW });
  assert.equal(after[SCHEMA_KEY], "5");
  const p = JSON.parse(after[KEYS.push]);
  assert.equal(p.endpoint, push.endpoint);
  assert.deepEqual(p.weekly, push.weekly);
  assert.equal(p.random.enabled, true);
  assert.equal(p.random.min, 2);
  assert.equal(p.random.max, 4);
  assert.deepEqual(p.random.kinds, ["colour"]);
  assert.deepEqual(p.random.days, [true, true, true, true, true, true, true]);
  assert.deepEqual(p.random.weekday, { start: "16:30", end: "19:00" });
  assert.deepEqual(p.random.weekend, { start: "09:00", end: "18:00" });
  assert.equal(p.random.start, undefined);
  assert.equal(after[KEYS.log], v2[KEYS.log]);
  assert.equal(JSON.parse(after["fth-pre-v3-snapshot"]).data[KEYS.push], v2[KEYS.push]);
  // a phone that never turned notifications on: nothing to change, no snapshot
  const plain = migrateMap({ [SCHEMA_KEY]: "2" }, textToId, { now: NOW });
  assert.equal(plain[SCHEMA_KEY], "5");
  assert.equal(plain["fth-pre-v3-snapshot"], undefined);
  assert.equal(plain[KEYS.push], undefined);
});

/* ---------- RETIRE and DOESN'T FIT ---------- */

const allPaces = { activePaces: { reactive: true, slow: true }, selectedLensCount: 2 };

test("engine: retired prompts are never drawn", () => {
  const pools = buildPools([core], ["core"]);
  const c = core.containers[0], a = core.attentions.find((x) => x.axis === c.axis);
  const ex = makeExclusions([c.id, a.id], []);
  for (let i = 0; i < 3000; i++) {
    const p = drawPair(pools, Object.assign({ exclusions: ex }, allPaces));
    assert.notEqual(p.container.id, c.id);
    assert.notEqual(p.attention.id, a.id);
  }
});

test("engine: a DOESN'T FIT pair is never drawn together; both still appear with others", () => {
  const pools = buildPools([core], ["core"]);
  const c = core.containers.find((x) => x.axis === "rhythm");
  const axisAtts = core.attentions.filter((x) => x.axis === c.axis);
  const bad = axisAtts[0];
  const ex = makeExclusions([], [[c.id, bad.id]]);
  let sawC = 0, sawBad = 0;
  for (let i = 0; i < 6000; i++) {
    const p = drawPair(pools, Object.assign({ exclusions: ex }, allPaces));
    if (p.container.id === c.id) { sawC++; assert.notEqual(p.attention.id, bad.id); }
    if (p.attention.id === bad.id) sawBad++;
  }
  assert.ok(sawC > 0 && sawBad > 0);
});

test("engine: never runs out", () => {
  const pools = buildPools([core], ["core"]);
  const c = core.containers.find((x) => x.axis === "seeing");
  const axisAtts = core.attentions.filter((x) => x.axis === c.axis);
  // every same-axis attention doesn't fit: another axis, never a marked pair
  let ex = makeExclusions([], axisAtts.map((a) => [c.id, a.id]));
  let cands = attentionCandidates(pools, c, ex);
  assert.ok(cands.length > 0);
  cands.forEach((a) => assert.notEqual(a.axis, c.axis));
  // and every other attention retired too: back to the same axis, not retired
  ex = makeExclusions(core.attentions.filter((a) => a.axis !== c.axis).map((a) => a.id), axisAtts.map((a) => [c.id, a.id]));
  cands = attentionCandidates(pools, c, ex);
  assert.deepEqual(cands.map((a) => a.id), axisAtts.map((a) => a.id));
  // everything retired: still draws something
  ex = makeExclusions(core.containers.concat(core.attentions, core.lensContainers).map((p) => p.id), []);
  const p = drawPair(pools, Object.assign({ exclusions: ex }, allPaces));
  assert.ok(p && p.container && p.attention);
});

test("engine: with nothing excluded, draws are identical to before", () => {
  const pools = buildPools([core], ["core"]);
  const seq = (opts) => { let x = 42; const rand = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
    const rc = [], ra = [], out = [];
    for (let i = 0; i < 200; i++) { const p = drawPair(pools, Object.assign({ rand, recentC: rc, recentA: ra }, allPaces, opts)); out.push(p.container.id + p.attention.id); }
    return out.join(","); };
  assert.equal(seq({}), seq({ exclusions: makeExclusions([], []) }));
});

test("backup: retired and DOESN'T FIT lists merge without duplicates", () => {
  const local = { [SCHEMA_KEY]: "3", [KEYS.retired]: JSON.stringify([{ id: "core-c001", at: 1 }]), [KEYS.notFit]: JSON.stringify([{ c: "core-c002", a: "core-a001", at: 1 }]) };
  const imported = { [SCHEMA_KEY]: "3", [KEYS.retired]: JSON.stringify([{ id: "core-c001", at: 2 }, { id: "core-a005", at: 2 }]), [KEYS.notFit]: JSON.stringify([{ c: "core-c002", a: "core-a001", at: 2 }, { c: "core-c003", a: "core-a002", at: 2 }]) };
  const out = mergeMaps(local, imported);
  assert.deepEqual(JSON.parse(out[KEYS.retired]).map((r) => r.id), ["core-c001", "core-a005"]);
  assert.equal(JSON.parse(out[KEYS.notFit]).length, 2);
  assert.equal(summarise(out).retired, 2);
});

/* ---------- prompt REVIEW ---------- */
import { execFileSync } from "node:child_process";

test("review.json matches PROMPT_REVIEW.md and only names real prompts", () => {
  execFileSync(process.execPath, [new URL("../scripts/build-review.mjs", import.meta.url).pathname, "--check"]);
  const review = JSON.parse(fs.readFileSync(new URL("../public/decks/review.json", import.meta.url), "utf8"));
  const all = new Set([].concat(core.containers, core.attentions, core.lensContainers).map((p) => p.id));
  review.flags.forEach((f) => {
    assert.ok(all.has(f.id), f.id);
    (f.related || []).forEach((r) => assert.ok(all.has(r), r));
    assert.ok(f.category && f.reason);
  });
  // every id in the tables of sections 1-4 is flagged
  const md = fs.readFileSync(new URL("../PROMPT_REVIEW.md", import.meta.url), "utf8");
  const tables = md.slice(md.indexOf("## 1."), md.indexOf("## 5.")).split("\n").filter((l) => /^\|/.test(l));
  const mentioned = new Set();
  tables.forEach((l) => (l.match(/\b[cal]\d{2,3}\b/g) || []).forEach((m) => mentioned.add("core-" + m)));
  const flagged = new Set(review.flags.map((f) => f.id));
  [...mentioned].forEach((id) => assert.ok(flagged.has(id), id + " is in PROMPT_REVIEW.md but not flagged"));
});

test("review: queue order, KEEP, RETIRE, LATER, progress and COPY DECISIONS", async () => {
  const mem = {};
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  const review = await import("../public/js/review.js");
  review.setFlagsForTest([
    { id: "core-c046", category: "Feeling, not action", reason: "x" },
    { id: "core-c058", category: "Arbitrary number", reason: "y" },
    { id: "core-c046", category: "Arbitrary number", reason: "z" },
    { id: "core-c057", category: "Stranger risk or privacy", reason: "w" }
  ]);
  assert.deepEqual(review.flaggedIds(), ["core-c046", "core-c058", "core-c057"]);
  assert.equal(review.flagsFor("core-c046").length, 2);
  assert.deepEqual(review.progress(), { reviewed: 0, total: 3 });
  review.later("core-c046");
  assert.deepEqual(review.queue(), ["core-c058", "core-c057", "core-c046"]);
  review.keep("core-c058");
  review.retireFromReview("core-c057");
  assert.deepEqual(review.queue(), ["core-c046"]);
  assert.deepEqual(review.progress(), { reviewed: 2, total: 3 });
  assert.deepEqual(JSON.parse(mem["fth-prompts-retired"]).map((r) => r.id), ["core-c057"]);
  const out = JSON.parse(review.decisionsJson(Date.UTC(2026, 11, 5)));
  assert.equal(out.kind, "prompt-decisions");
  assert.deepEqual(out.review.kept.map((k) => k.id), ["core-c058"]);
  assert.deepEqual(out.review.retired.map((k) => k.id), ["core-c057"]);
  assert.deepEqual(out.review.later, ["core-c046"]);
  assert.deepEqual(out.retired.map((r) => r.id), ["core-c057"]);
  delete globalThis.localStorage;
});

test("backup: review decisions merge, local decision wins", () => {
  const local = { [SCHEMA_KEY]: "3", [KEYS.review]: JSON.stringify({ decisions: { "core-c001": { d: "keep", at: 1 } }, later: ["core-c002"] }) };
  const imported = { [SCHEMA_KEY]: "3", [KEYS.review]: JSON.stringify({ decisions: { "core-c001": { d: "retire", at: 2 }, "core-c003": { d: "keep", at: 2 } }, later: ["core-c004"] }) };
  const r = JSON.parse(mergeMaps(local, imported)[KEYS.review]);
  assert.equal(r.decisions["core-c001"].d, "keep");
  assert.equal(r.decisions["core-c003"].d, "keep");
  assert.deepEqual(r.later, ["core-c002", "core-c004"]);
});

test("offline: every app file under public/js and public/decks is precached by the service worker", () => {
  const sw = fs.readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(dir + "/" + e.name) : [dir + "/" + e.name]);
  const root = new URL("../public", import.meta.url).pathname;
  walk(root + "/js").concat(walk(root + "/decks")).forEach((f) => {
    const rel = "./" + f.slice(root.length + 1);
    assert.ok(sw.indexOf('"' + rel + '"') !== -1, rel + " is not in ASSETS in sw.js");
  });
});

test("v4 -> v5 switches the Weather deck on, snapshot first, nothing else changes", () => {
  const before = { "fth-schema-version": "4", "fth-decks-enabled": '["core"]', "fth-fieldlog": "[]" };
  const after = migrateMap(before, textToId, { now: NOW });
  assert.equal(after[SCHEMA_KEY], "5");
  assert.deepEqual(P(after, KEYS.decksEnabled), ["core", "weather"]);
  assert.deepEqual(P(after, "fth-pre-v5-snapshot").data, { "fth-decks-enabled": '["core"]' });
  assert.equal(after["fth-fieldlog"], "[]");
  /* core switched off stays off; weather already on is left alone */
  const off = migrateMap({ "fth-schema-version": "4", "fth-decks-enabled": "[]" }, textToId, { now: NOW });
  assert.deepEqual(P(off, KEYS.decksEnabled), ["weather"]);
  const on = migrateMap({ "fth-schema-version": "4", "fth-decks-enabled": '["weather","core"]' }, textToId, { now: NOW });
  assert.equal(on[KEYS.decksEnabled], '["weather","core"]');
  assert.equal(on["fth-pre-v5-snapshot"], undefined);
});

test("backup: condition tag choices merge, this phone's choice wins; the weather and buildings caches are never exported", () => {
  const local = { "fth-condition-tags": JSON.stringify({ decisions: { "core-c103": { tags: [], at: 2 } }, later: [] }) };
  const imported = { "fth-condition-tags": JSON.stringify({ decisions: { "core-c103": { tags: ["NEEDS SUN"], at: 1 }, "core-c104": { tags: ["NEEDS SUN"], at: 1 } }, later: ["core-a001"] }) };
  const m = JSON.parse(mergeMaps(local, imported)["fth-condition-tags"]);
  assert.deepEqual(m.decisions["core-c103"].tags, []);
  assert.deepEqual(m.decisions["core-c104"].tags, ["NEEDS SUN"]);
  assert.deepEqual(m.later, ["core-a001"]);
  const b = buildBackup({ "fth-weather": "{}", "fth-buildings": "{}", "fth-fieldlog": "[]" }, NOW);
  assert.equal(b.data["fth-weather"], undefined);
  assert.equal(b.data["fth-buildings"], undefined);
  assert.equal(b.data["fth-fieldlog"], "[]");
});

test("backup: a hide's light tracker travels with it; observations from both phones are kept", () => {
  const target = { label: "Krust wall", bearing: 0, distance: 20, kind: "wall", width: 10 };
  const local = { "fth-hides": JSON.stringify([
    { id: "a", name: "Krust bench", note: "", timestamp: 5, lat: 51.4652, lon: -0.0366, light: { target: target, obs: [{ at: 1, sun: true }] } },
    { id: "b", name: "Bus stop", note: "", timestamp: 6 }
  ]) };
  const imported = { "fth-hides": JSON.stringify([
    { id: "a2", name: "Krust bench", note: "", timestamp: 5, lat: 51.4652, lon: -0.0366, light: { target: target, obs: [{ at: 1, sun: true }, { at: 2, sun: false }] } },
    { id: "b2", name: "Bus stop", note: "", timestamp: 6, lat: 51.46, lon: -0.03, light: { target: target, obs: [] } }
  ]) };
  const hides = JSON.parse(mergeMaps(local, imported)["fth-hides"]);
  const krust = hides.find((h) => h.name === "Krust bench");
  assert.equal(krust.id, "a");
  assert.deepEqual(krust.light.obs, [{ at: 1, sun: true }, { at: 2, sun: false }]);
  const bus = hides.find((h) => h.name === "Bus stop");
  assert.deepEqual(bus.light.target, target);
});

test("every app file parses (catches a name declared twice before the browser tests)", async () => {
  const { spawnSync } = await import("node:child_process");
  const dir = new URL("../public/js/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => new URL(f, dir).pathname);
  files.push(new URL("../public/sw.js", import.meta.url).pathname);
  files.forEach((f) => {
    const r = spawnSync(process.execPath, ["--check", "--input-type=module"], { input: fs.readFileSync(f, "utf8") });
    assert.equal(r.status, 0, f + ": " + String(r.stderr).split("\n").slice(0, 5).join(" "));
  });
});

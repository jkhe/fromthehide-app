/* The condition-filtered draw: which prompts may come up in which conditions, and the note. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import {
  drawPair, buildPools, conditionTagMap, judgeConditions, conditionNote, CONDITION_TAGS,
  SUN_WEIGHT, DARK_WEIGHT, WET_WEIGHT
} from "../public/js/engine.js";

const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
const weatherDeck = JSON.parse(fs.readFileSync(new URL("../public/decks/weather.json", import.meta.url), "utf8"));
const suggestions = JSON.parse(fs.readFileSync(new URL("../public/decks/core-conditions.json", import.meta.url), "utf8"));

/* a made-up deck with one prompt per tag, plus untagged ones */
const deck = {
  id: "t", title: "T",
  containers: [
    { id: "t-c-any", text: "any", pace: "any", axis: "x" },
    { id: "t-c-sun", text: "sun", pace: "any", axis: "x", conditions: ["NEEDS SUN"] },
    { id: "t-c-dark", text: "dark", pace: "any", axis: "x", conditions: ["NEEDS DARK"] },
    { id: "t-c-low", text: "low", pace: "any", axis: "x", conditions: ["LOW SUN"] },
    { id: "t-c-wet", text: "wet", pace: "any", axis: "x", conditions: ["WET"] },
    { id: "t-c-mist", text: "mist", pace: "any", axis: "x", conditions: ["MIST"] },
    { id: "t-c-wetsun", text: "wet sun", pace: "any", axis: "x", conditions: ["WET", "NEEDS SUN"] }
  ],
  attentions: [
    { id: "t-a-any", text: "any", axis: "x" },
    { id: "t-a-wet", text: "wet", axis: "x", conditions: ["WET"] }
  ],
  lensContainers: []
};
const pools = buildPools([deck], ["t"]);
const tags = conditionTagMap([deck], {}, {});

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function draws(c, n) {
  const rand = seeded(7);
  const seen = {};
  for (let i = 0; i < n; i++) {
    const p = drawPair(pools, { conditions: c, conditionTags: tags, rand: rand, recentC: [], recentA: [] });
    seen[p.container.id] = (seen[p.container.id] || 0) + 1;
    seen[p.attention.id] = (seen[p.attention.id] || 0) + 1;
  }
  return seen;
}
const C = (light, extra) => Object.assign({ light: light, lowSun: false, wet: "DRY", mist: false, known: true }, extra || {});

test("draw: FLAT leaves out NEEDS SUN and LOW SUN", () => {
  const s = draws(C("FLAT", { lowSun: true }), 400);
  assert.ok(!s["t-c-sun"] && !s["t-c-low"]);
  assert.ok(s["t-c-any"]);
});

test("draw: SUN gives NEEDS SUN extra weight; LOW SUN only when the sun is low", () => {
  const s = draws(C("SUN"), 2000);
  assert.ok(s["t-c-sun"] > s["t-c-any"] * 1.5, JSON.stringify(s));
  assert.ok(!s["t-c-low"]);
  const low = draws(C("BROKEN", { lowSun: true }), 600);
  assert.ok(low["t-c-low"] > 0);
});

test("draw: DARK favours NEEDS DARK, still allows ANY, never NEEDS SUN", () => {
  const s = draws(C("DARK"), 2000);
  assert.ok(s["t-c-dark"] > s["t-c-any"] * 2, JSON.stringify(s));
  assert.ok(s["t-c-any"] > 0);
  assert.ok(!s["t-c-sun"] && !s["t-c-low"]);
  assert.ok(!draws(C("SUN"), 600)["t-c-dark"], "no night prompts in daylight");
});

test("draw: WET and MIST prompts are only drawn in those conditions, then first", () => {
  ["SUN", "BROKEN", "FLAT", "DARK", null].forEach((light) => {
    const s = draws(C(light), 500);
    assert.ok(!s["t-c-wet"] && !s["t-a-wet"] && !s["t-c-mist"] && !s["t-c-wetsun"], "condition-only prompt drawn in " + light);
  });
  const rain = draws(C("FLAT", { wet: "RAIN" }), 1500);
  assert.ok(rain["t-c-wet"] > rain["t-c-any"] * 1.5);
  assert.ok(rain["t-a-wet"] > 0);
  assert.ok(!rain["t-c-wetsun"], "WET + NEEDS SUN needs both");
  assert.ok(draws(C("FLAT", { wet: "JUST RAINED" }), 300)["t-c-wet"] > 0);
  assert.ok(draws(C("SUN", { wet: "JUST RAINED" }), 600)["t-c-wetsun"] > 0);
  const mist = draws(C("FLAT", { mist: true }), 600);
  assert.ok(mist["t-c-mist"] > 0);
});

test("draw: unknown weather draws as now, without condition-only prompts", () => {
  const unknown = { light: null, lowSun: false, wet: null, mist: null, known: false };
  const s = draws(unknown, 1500);
  assert.ok(s["t-c-sun"] > 0, "NEEDS SUN as before");
  assert.ok(!s["t-c-wet"] && !s["t-c-mist"] && !s["t-c-dark"] && !s["t-c-low"]);
  assert.equal(judgeConditions(["NEEDS SUN"], unknown).weight, 1);
});

test("draw: notes say what the conditions did", () => {
  const note = (c) => drawPair(pools, { conditions: c, conditionTags: tags, rand: seeded(1), recentC: [], recentA: [] }).note;
  assert.equal(note(C("FLAT", { wet: "RAIN" })), "Raining: wet prompts first.");
  assert.equal(note(C("FLAT")), "Flat light: sun prompts left out.");
  assert.equal(note(C("DARK")), "Dark: night prompts first.");
  assert.equal(note(C("SUN")), "Sun out: sun prompts first.");
  /* no tagged prompts in the pools: no note */
  const plain = buildPools([core], ["core"]);
  assert.equal(drawPair(plain, { conditions: C("FLAT", { wet: "RAIN" }), conditionTags: {}, rand: seeded(1) }).note, "");
  assert.equal(conditionNote(null, null), "");
});

test("draw: without conditions, the draw is exactly as before", () => {
  const plain = buildPools([core], ["core"]);
  const a = drawPair(plain, { rand: seeded(3), recentC: [], recentA: [] });
  const b = drawPair(plain, { rand: seeded(3), recentC: [], recentA: [], conditions: undefined, conditionTags: {} });
  assert.equal(a.container.id, b.container.id);
  assert.equal(a.attention.id, b.attention.id);
});

test("tags: your choice replaces the suggestion; the deck's own field beats a suggestion", () => {
  const map = conditionTagMap([core], suggestions, { "core-c103": { tags: [], at: 1 }, "core-c001": { tags: ["MIST", "bogus"], at: 1 } });
  assert.equal(map["core-c103"], undefined, "chosen ANY");
  assert.deepEqual(map["core-c001"], ["MIST"]);
  assert.deepEqual(map["core-c104"], ["NEEDS SUN"], "suggestion stands");
  const d = { id: "d", containers: [{ id: "d-c1", text: "x", conditions: ["WET"] }], attentions: [], lensContainers: [] };
  assert.deepEqual(conditionTagMap([d], { "d-c1": { tags: ["NEEDS SUN"] } }, {})["d-c1"], ["WET"]);
});

test("core-conditions.json: suggestions only, real prompt ids, known tags, and up to date", () => {
  const ids = new Set([].concat(core.containers, core.attentions, core.lensContainers).map((p) => p.id));
  Object.keys(suggestions).forEach((id) => {
    assert.ok(ids.has(id), id);
    assert.equal(suggestions[id].suggested, true);
    suggestions[id].tags.forEach((t) => assert.ok(CONDITION_TAGS.indexOf(t) !== -1, t));
  });
  assert.deepEqual(suggestions["core-c023"].tags, ["NEEDS DARK"], "screen as the only light");
  assert.deepEqual(suggestions["core-c103"].tags, ["NEEDS SUN"], "shadow");
  assert.ok(!Object.values(suggestions).some((s) => s.tags.indexOf("WET") !== -1 || s.tags.indexOf("MIST") !== -1), "Core has no rain or mist prompts");
  execFileSync(process.execPath, [new URL("../scripts/build-conditions.mjs", import.meta.url).pathname, "--check"]);
});

test("weather deck: empty, same format as core, listed and on by default", () => {
  assert.equal(weatherDeck.id, "weather");
  assert.equal(weatherDeck.essay, "");
  assert.deepEqual([weatherDeck.containers, weatherDeck.attentions, weatherDeck.lensContainers], [[], [], []]);
  const idx = JSON.parse(fs.readFileSync(new URL("../public/decks/index.json", import.meta.url), "utf8"));
  assert.ok(idx.decks.some((d) => d.id === "weather"));
});

test("weights are the named constants", () => {
  assert.equal(judgeConditions(["NEEDS SUN"], C("SUN")).weight, SUN_WEIGHT);
  assert.equal(judgeConditions(["NEEDS DARK"], C("DARK")).weight, DARK_WEIGHT);
  assert.equal(judgeConditions(["WET"], C("FLAT", { wet: "RAIN" })).weight, WET_WEIGHT);
});

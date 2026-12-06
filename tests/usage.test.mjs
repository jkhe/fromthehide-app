/* Usage counts: per London day, the last 4 weeks and since the start, "not used" only after 4 weeks. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBackup, mergeMaps } from "../public/js/backup.js";

const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const U = await import("../public/js/usage.js");
const day = (iso) => Date.parse(iso + "T12:00:00Z");

test("usage: counted per day; last 4 weeks and since the start; unknown keys ignored", () => {
  U.initUsage(day("2026-12-01"));
  U.count("keep", day("2026-12-01"));
  U.count("keep", day("2026-12-01"));
  U.count("screen:field", day("2026-12-02"));
  U.count("made-up", day("2026-12-02"));
  const u = U.getUsage();
  assert.equal(u.start, "2026-12-01");
  assert.deepEqual(u.days, { "2026-12-01": { keep: 2 }, "2026-12-02": { "screen:field": 1 } });
  const s = U.usageSummary(day("2026-12-10"));
  assert.equal(s.recent.keep, 2);
  assert.equal(s.total["screen:field"], 1);
  /* under 4 weeks of counting: no "not used" list yet */
  assert.equal(s.unused, null);
  /* 40 days on, the early counts are outside the 4 weeks */
  U.count("skip", day("2027-01-09"));
  const later = U.usageSummary(day("2027-01-10"));
  assert.equal(later.recent.keep, undefined);
  assert.equal(later.total.keep, 2);
  assert.ok(later.unused.indexOf("KEPT IT") !== -1);
  assert.ok(later.unused.indexOf("SKIP") === -1);
  assert.ok(later.unused.indexOf("Notification tapped: LIGHT WINDOW") !== -1);
});

test("usage: RESET COUNTS starts again from today; counts go in EXPORT and a merge keeps this phone's", () => {
  const b = buildBackup({ "fth-usage": mem["fth-usage"], "fth-weather": "{}" }, 1);
  assert.ok(b.data["fth-usage"]);
  const other = JSON.stringify({ start: "2025-01-01", days: { "2025-01-01": { keep: 9 } } });
  assert.equal(mergeMaps({ "fth-usage": mem["fth-usage"] }, { "fth-usage": other })["fth-usage"], mem["fth-usage"]);
  assert.equal(mergeMaps({}, { "fth-usage": other })["fth-usage"], other);
  U.resetUsage(day("2027-01-11"));
  assert.deepEqual(U.getUsage(), { start: "2027-01-11", days: {} });
});

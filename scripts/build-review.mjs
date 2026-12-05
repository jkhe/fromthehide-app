/* Builds public/decks/review.json from PROMPT_REVIEW.md.
   Run after editing PROMPT_REVIEW.md:  node scripts/build-review.mjs
   Each flag: { id, category, reason, related? }. A prompt can have several flags. */
import fs from "node:fs";

const md = fs.readFileSync(new URL("../PROMPT_REVIEW.md", import.meta.url), "utf8");
const full = (id) => "core-" + id;
const flags = [];
const add = (id, category, reason, related) => {
  const f = { id: full(id), category, reason };
  if (related && related.length) f.related = related.map(full);
  flags.push(f);
};

/* split into "## n." sections and "### " subsections */
function section(startRe, endRe) {
  const start = md.search(startRe);
  const rest = md.slice(start);
  const end = rest.slice(1).search(endRe);
  return end === -1 ? rest : rest.slice(0, end + 1);
}

function tableRows(text) {
  return text.split("\n")
    .filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l))
    .slice(1) /* header */
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
}

const clean = (t) => t.replace(/\*\*/g, "").replace(/`/g, "").trim();

/* 1. internal state */
tableRows(section(/^## 1\./m, /^## /m)).forEach(([id, , why]) => add(id, "Feeling, not action", clean(why)));

/* 2. arbitrary numbers */
tableRows(section(/^## 2\./m, /^## /m)).forEach(([id, , num]) => {
  const n = clean(num);
  const [first, ...more] = n.split(/\.\s+Also:\s*/);
  add(id, "Arbitrary number", "Uses a fixed number (" + first.replace(/\.$/, "") + "): a rule or a rough guide?" + (more.length ? " Also: " + more.join(" ") : ""));
});

/* 3. GO BACK duplicates */
const goBack = section(/^### Duplicates of the GO BACK feature/m, /^### /m);
tableRows(goBack).forEach(([id, prompt]) => {
  const note = (prompt.match(/\(([^)]+)\)\s*$/) || [])[1];
  add(id, "Duplicates GO BACK", note ? "Overlaps the weekly GO BACK: " + note + "." : "Overlaps the weekly GO BACK (\"Shoot it differently than last time\").");
});

/* 3. near-duplicate groups */
const groups = section(/^### Near-duplicate groups/m, /^### /m);
tableRows(groups).forEach(([group, ids, idea]) => {
  const list = ids.replace(/\(and /g, "").replace(/\)/g, "").split(/[,\s]+/).filter((x) => /^[cal]\d+$/.test(x));
  list.forEach((id) => add(id, "Near-duplicate", clean(group) + ": " + clean(idea), list.filter((x) => x !== id)));
});

/* 3. contradictions (written out in the file as bullets) */
add("c134", "Contradiction", "Pulls against l01 \"One lens. No swapping, whatever happens.\"", ["l01"]);
add("l01", "Contradiction", "Pulls against c134 \"Try every lens you're carrying on the same subject\".", ["c134"]);
add("c154", "Contradiction", "Pulls against the whole work axis; looks like a deliberate counterweight.");

/* 4. stranger risk or privacy */
tableRows(section(/^## 4\./m, /^## /m)).forEach(([id, , risk]) => add(id, "Stranger risk or privacy", clean(risk)));
add("c104", "Your safety", "Looking at the sun through an optical viewfinder (the Leica R lenses) can damage your eyes.");
add("c071", "Your safety", "Means moving without looking where you're going.");
add("c130", "Your safety", "Means moving without looking where you're going.");

/* 5. axis fit */
add("c160", "Axis fit", "Filed under technique but reads as veil.");
add("c159", "Axis fit", "Technique; the same idea as c135 (work).", ["c135"]);
add("c157", "Axis fit", "Technique, but about waiting for a gesture: reads as gesture.");
add("c158", "Axis fit", "Technique, but about waiting for a gesture: reads as gesture.");
add("a093", "Axis fit", "Technique; reads as gesture.");
add("c136", "Axis fit", "Filed under work but reads as light.");

const out = {
  source: "PROMPT_REVIEW.md",
  note: "Flags only. No prompt is changed by this file.",
  flags: flags
};
const target = new URL("../public/decks/review.json", import.meta.url);
const json = JSON.stringify(out, null, 1) + "\n";
const ids = new Set(flags.map((f) => f.id));
if (process.argv.includes("--check")) {
  /* used by the tests: fails if review.json is out of date with PROMPT_REVIEW.md */
  if (fs.readFileSync(target, "utf8") !== json) {
    console.error("public/decks/review.json is out of date: run node scripts/build-review.mjs");
    process.exit(1);
  }
} else {
  fs.writeFileSync(target, json);
}
console.log(flags.length + " flags on " + ids.size + " prompts");

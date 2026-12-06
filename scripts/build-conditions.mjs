/* Builds public/decks/core-conditions.json: SUGGESTED condition tags for Core prompts,
   from their wording. Prompts are never edited. Run after changing the rules:
     node scripts/build-conditions.mjs
   Output: { "core-c103": { "tags": ["NEEDS SUN"], "suggested": true, "why": "shadow" }, ... }
   A prompt that isn't listed is ANY. Your own choices in REVIEW > CONDITION TAGS
   (stored on the phone) replace these suggestions. */
import fs from "node:fs";

/* [tag, pattern]: the first match gives the reason shown in REVIEW */
const RULES = [
  ["NEEDS SUN", /\bshadows?\b|shadow-to-light|\bsun(light|lit)?\b|silhouette|into the light|light edge|backlit|back ?light|glare|lens flare|\bhighlight, not the shadow/i],
  ["NEEDS DARK", /\bnight\b|after dark|only light source|still lit when everything else has gone|\bdark around it\b|neon|street ?lamps?|lamplight/i],
  ["LOW SUN", /gives up for the day|low sun|long shadows|golden hour|raking|last light|leftover light/i],
  ["WET", /\brain\b|raining|\bwet\b|puddle|drizzle/i],
  ["MIST", /\bmist\b|misty|\bfog\b|foggy|\bhaze\b/i]
];

const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
const out = {};
[core.containers, core.attentions, core.lensContainers].forEach((list) => {
  list.forEach((p) => {
    const tags = [], why = [];
    RULES.forEach(([tag, re]) => {
      const m = p.text.match(re);
      if (m) { tags.push(tag); why.push(m[0].toLowerCase()); }
    });
    if (tags.length) out[p.id] = { tags: tags, suggested: true, why: why.join(", ") };
  });
});

const file = new URL("../public/decks/core-conditions.json", import.meta.url);
const text = JSON.stringify(out, null, 1).replace(/\n {2,}/g, " ").replace(/\n }/g, " }") + "\n";
if (process.argv.includes("--check")) {
  const now = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  process.exit(now === text ? 0 : 1);
}
fs.writeFileSync(file, text);
console.log(Object.keys(out).length + " prompts with suggested tags");

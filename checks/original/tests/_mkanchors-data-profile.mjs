/* Generate _sabotage-data-profile.json from the source.
 *
 * Rule 100: the anchors live here as ordinary JavaScript strings, this script
 * COUNTS each one in its source file, and it REFUSES to write if any occurs
 * other than exactly once.
 *
 * Two files, like the aggregate sweep (rule 123): the profile itself and the
 * persistence live in flowcraft-dataml.js, and the rules it must AGREE with —
 * `isMissing` and `toNum` — live in flowcraft-data.html. Sabotaging only the
 * module would leave the agreement assertions untested from the side that
 * actually renders the data.
 *
 *   node _mkanchors-data-profile.mjs          check and write
 *   node _mkanchors-data-profile.mjs --check  check only, write nothing
 */
import { readFileSync, writeFileSync } from "node:fs";

const OUT = new URL("./_sabotage-data-profile.json", import.meta.url);
const SRC = {
  data: readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8"),
  ml:   readFileSync(new URL("../flowcraft-dataml.js", import.meta.url), "utf8"),
};

const canary = ["CANARY — the profile describes no columns",
  [["export function datasetProfile(ds, types, meta = {}) {",
    "export function datasetProfile(ds, types, meta = {}) { if (1) return { name:\"\", created:\"\", rowCount:0, columns:[] };"]], "ml"];

const sabotages = [

  /* ---- the counts ---- */
  ["missing counts only the empty string, so \"n/a\" becomes a category",
    [["      const present = vals.filter(v => !isMissingCell(v));",
      "      const present = vals.filter(v => v !== \"\");"]], "ml"],
  ["the missing count is reported as the total, not the total minus present",
    [["        missing: vals.length - present.length,", "        missing: vals.length,"]], "ml"],
  ["distinct counts untrimmed values, so \" x\" and \"x\" are two",
    [["        distinct: new Set(present.map(v => String(v).trim())).size,",
      "        distinct: new Set(present.map(v => String(v))).size,"]], "ml"],
  ["distinct counts the missing cells too",
    [["        distinct: new Set(present.map(v => String(v).trim())).size,",
      "        distinct: new Set(vals.map(v => String(v).trim())).size,"]], "ml"],
  ["a text column reports zero parse failures instead of none, so it reads as newly clean",
    [["        unparseable: null,", "        unparseable: 0,"]], "ml"],
  ["the parse-failure count is taken against the whole column, not the present cells",
    [["        c.unparseable = present.length - ns.length;", "        c.unparseable = vals.length - ns.length;"]], "ml"],
  ["the row count is the column count",
    [["    rowCount: ds.rows.length,", "    rowCount: ds.columns.length,"]], "ml"],

  /* ---- the type contract ---- */
  ["the profile falls back to its own numeric heuristic instead of refusing",
    [["  if (!Array.isArray(types) || types.length !== ds.columns.length)\n    throw new Error(`datasetProfile needs one type per column: got ${Array.isArray(types) ? types.length : typeof types} for ${ds.columns.length} columns`);",
      "  if (!Array.isArray(types) || types.length !== ds.columns.length) types = ds.columns.map((_, i) => profile(ds)[i].numeric ? \"num\" : \"cat\");"]], "ml"],
  ["the profile takes its type from the module's looser heuristic, not from the caller",
    [["      const type = types[i];", "      const type = profile(ds)[i].numeric ? \"num\" : \"cat\";"]], "ml"],

  /* ---- the numeric summary ---- */
  ["unusable cells are coerced to zero and drag the minimum down",
    [["        const ns = present.map(numCell).filter(v => v !== null).sort((a, b) => a - b);",
      "        const ns = present.map(v => numCell(v) === null ? 0 : numCell(v)).sort((a, b) => a - b);"]], "ml"],
  ["the numeric summary is not sorted, so the quartiles read off row order",
    [["        const ns = present.map(numCell).filter(v => v !== null).sort((a, b) => a - b);",
      "        const ns = present.map(numCell).filter(v => v !== null);"]], "ml"],
  ["the median is reported as the mean",
    [["          q1: quantile(ns, 0.25), median: quantile(ns, 0.5), q3: quantile(ns, 0.75),",
      "          q1: quantile(ns, 0.25), median: mean(ns), q3: quantile(ns, 0.75),"]], "ml"],
  ["Q1 and Q3 are swapped",
    [["          q1: quantile(ns, 0.25), median: quantile(ns, 0.5), q3: quantile(ns, 0.75),",
      "          q1: quantile(ns, 0.75), median: quantile(ns, 0.5), q3: quantile(ns, 0.25),"]], "ml"],
  ["min and max are read off the unsorted ends",
    [["          count: ns.length, min: ns[0], max: ns[ns.length - 1], mean: mean(ns),",
      "          count: ns.length, min: ns[ns.length - 1], max: ns[0], mean: mean(ns),"]], "ml"],
  ["the numeric count includes the cells that did not parse",
    [["          count: ns.length, min: ns[0], max: ns[ns.length - 1], mean: mean(ns),",
      "          count: present.length, min: ns[0], max: ns[ns.length - 1], mean: mean(ns),"]], "ml"],
  ["a numeric column is given a category set as well, so ids are written into the preset",
    [["        c.unparseable = present.length - ns.length;",
      "        c.unparseable = present.length - ns.length;\n        c.categories = [...new Set(present.map(v => String(v).trim()))].sort();"]], "ml"],

  /* ---- the category set and its cap ---- */
  ["the category set is capped without saying so, so the dropped values read as new",
    [["        c.categoriesTruncated = set.length > PROFILE_CATEGORY_CAP;", "        c.categoriesTruncated = false;"]], "ml"],
  ["the cap is lifted, so an id column writes every value into the preset",
    [["const PROFILE_CATEGORY_CAP = 50;", "const PROFILE_CATEGORY_CAP = 1e9;"]], "ml"],
  ["the category set is not sorted, so two profiles of the same data differ",
    [["        const set = [...new Set(present.map(v => String(v).trim()))].sort();",
      "        const set = [...new Set(present.map(v => String(v).trim()))];"]], "ml"],
  ["the distinct count is capped along with the set",
    [["        distinct: new Set(present.map(v => String(v).trim())).size,",
      "        distinct: Math.min(50, new Set(present.map(v => String(v).trim())).size),"]], "ml"],

  /* ---- the two predicates that must match the page ---- */
  ["the profile's missing rule stops treating n/a as missing",
    [["const isMissingCell = v => v === \"\" || v == null || /^(na|n\\/a|null|none|nan|-)?$/i.test(String(v).trim());",
      "const isMissingCell = v => v === \"\" || v == null || String(v).trim() === \"\";"]], "ml"],
  ["the profile's number rule accepts Infinity, which the app rejects",
    [["const numCell = v => { const s = String(v).replace(/[,\\s]/g, \"\"); if (s === \"\" || isNaN(s) || !isFinite(s)) return null; return +s; };",
      "const numCell = v => { const s = String(v).replace(/[,\\s]/g, \"\"); if (s === \"\" || isNaN(s)) return null; return +s; };"]], "ml"],
  ["the profile's number rule stops stripping thousands separators",
    [["const numCell = v => { const s = String(v).replace(/[,\\s]/g, \"\"); if (s === \"\" || isNaN(s) || !isFinite(s)) return null; return +s; };",
      "const numCell = v => { const s = String(v); if (s === \"\" || isNaN(s) || !isFinite(s)) return null; return +s; };"]], "ml"],
  /* The other side of the agreement (rule 15): the page's rules are what the
     module's are checked against, so a change THERE has to be visible too. */
  ["the app's missing rule stops treating n/a as missing",
    [["const isMissing = v => v===\"\"||v==null||/^(na|n\\/a|null|none|nan|-)?$/i.test(String(v).trim());",
      "const isMissing = v => v===\"\"||v==null||String(v).trim()===\"\";"]], "data"],
  ["the app's toNum stops rejecting non-finite strings",
    [["function toNum(v){ const s=String(v).replace(/[,\\s]/g,\"\"); if (s===\"\"||isNaN(s)||!isFinite(s)) return null; return +s; }",
      "function toNum(v){ const s=String(v).replace(/[,\\s]/g,\"\"); if (s===\"\"||isNaN(s)) return null; return +s; }"]], "data"],
  ["the app's numeric threshold moves, and the profile no longer matches what is displayed",
    [["  if (num/n>.92) return \"num\";", "  if (num/n>.80) return \"num\";"]], "data"],

  /* ---- persistence ---- */
  ["the exported preset drops the profile",
    [["    profile: meta.profile || null,", "    profile: null,"]], "ml"],
  ["the re-imported preset drops the profile",
    [["    profile: o.profile || null", "    profile: null"]], "ml"],
  ["a malformed profile is passed through to whatever reads it next",
    [["    if (typeof o.profile !== \"object\" || !Array.isArray(o.profile.columns))\n      return { error: \"The preset's profile is malformed — it has no column list.\" };",
      ""]], "ml"],
  ["adding the profile broke the steps it travels with",
    [["    steps: recipe.map(s => (typeof s === \"string\" ? { text: s, spec: null } : { text: s.text, spec: s.spec }))",
      "    steps: []"]], "ml"],
  ["a preset written before profiles existed is refused instead of loading",
    [["  if (o.profile !== undefined && o.profile !== null) {",
      "  if (o.profile === undefined || o.profile === null) return { error: \"The preset has no profile.\" };\n  if (o.profile !== undefined && o.profile !== null) {"]], "ml"],
];

let bad = 0;
for (const [name, reps, file] of [canary, ...sabotages]){
  const src = SRC[file || "ml"];
  for (const [from] of reps){
    const n = src.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x in ${file || "ml"} — ${name}\n    ${JSON.stringify(from.slice(0, 120))}`); }
  }
}
if (bad){
  console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once in their source.`);
  process.exit(1);
}
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote ${OUT.pathname.split("/").pop()} — ${sabotages.length} sabotages`);

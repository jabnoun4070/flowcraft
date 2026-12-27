/* Generate _sabotage-data-match.json. Rule 100: anchors live here as ordinary
 * strings, counted in their source, and the script REFUSES to write if any
 * occurs other than exactly once. Two files (rule 123) — the matcher is in
 * flowcraft-dataml.js, the store and the offer are in flowcraft-data.html.
 *   node _mkanchors-data-match.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
const OUT = new URL("./_sabotage-data-match.json", import.meta.url);
const SRC = {
  data: readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8"),
  ml:   readFileSync(new URL("../flowcraft-dataml.js", import.meta.url), "utf8"),
};
const canary = ["CANARY — nothing ever matches",
  [["export function matchPipelines(store, columns) {",
    "export function matchPipelines(store, columns) { if (1) return [];"]], "ml"];

const sabotages = [
  ["the signature depends on column order, so a reordered export never matches",
    [['  return (columns || []).map(c => String(c).trim().toLowerCase()).sort().join("\\u0001");',
      '  return (columns || []).map(c => String(c).trim().toLowerCase()).join("\\u0001");']], "ml"],
  ["the signature is case-sensitive",
    [['.map(c => String(c).trim().toLowerCase()).sort()', '.map(c => String(c).trim()).sort()']], "ml"],
  ["the signature joins on nothing, so different splits of the same letters collide",
    [['.sort().join("\\u0001");', '.sort().join("");']], "ml"],
  /* This one guard now covers three cases: no overlap, a pipeline with no
     source columns, and a file with no columns. Two separate guards for the
     last two were unreachable and their sabotages SURVIVED — which is how
     dead defensive code announces itself (rule 93). */
  ["a pipeline sharing nothing with the file is offered anyway",
    [["    if (missing.length === norm.length) continue;\n", "\n"]], "ml"],
  ["every match is called exact, so a partial one looks safe to run",
    [['    const level = missing.length ? "partial"\n      : (columnSignature(need) === columnSignature(columns) ? "exact" : "covers");',
      '    const level = "exact";']], "ml"],
  ["a file with extra columns is called an exact match",
    [['      : (columnSignature(need) === columnSignature(columns) ? "exact" : "covers");',
      '      : "exact";']], "ml"],
  ["the missing columns are counted but never named",
    [["    out.push({ pipeline, level, missing: [...new Set(shown)] });",
      "    out.push({ pipeline, level, missing: [] });"]], "ml"],
  ["the ranking ignores how good the match is",
    [["  out.sort((x, y) => RANK[x.level] - RANK[y.level]", "  out.sort((x, y) => 0"]], "ml"],
  ["ties are not broken by recency, so the order is whatever the store happens to hold",
    [["    || (y.pipeline.saved || 0) - (x.pipeline.saved || 0)", ""]], "ml"],

  ["loading a file no longer looks for a matching pipeline",
    [["    const hits = window.ML ? ML.matchPipelines(readPipelineStore(), ds.columns) : [];",
      "    const hits = [];"]], "data"],
  ["a partial match is announced as if it would run",
    [['      toast(h.level === "partial"', "      toast(false"]], "data"],
  ["nothing is remembered when a pipeline is saved",
    [['  rememberPipeline(ds.name || "Pipeline", srcColumns, recipe.length);', ""]], "data"],
  ["nothing is remembered when a pipeline is applied",
    [['    rememberPipeline(p.name || "Pipeline", p.sourceColumns, p.steps.length);', ""]], "data"],
  ["the store records what the recipe produced instead of what it was built from",
    [['  rememberPipeline(ds.name || "Pipeline", srcColumns, recipe.length);',
      '  rememberPipeline(ds.name || "Pipeline", ds.columns, recipe.length);']], "data"],
  ["the store grows without limit until it fills localStorage",
    [["    localStorage.setItem(PIPE_STORE_KEY, JSON.stringify(keep.slice(0, PIPE_STORE_MAX)));",
      "    localStorage.setItem(PIPE_STORE_KEY, JSON.stringify(keep));"]], "data"],
  ["a full or blocked localStorage throws out of the save handler",
    [["  } catch (e) { /* full or blocked — the offer is a convenience, not the feature */ }", "  }"]], "data"],
  ["an entry with no source columns is written to the store",
    [["  if (!Array.isArray(sourceColumns) || !sourceColumns.length) return;", ""]], "data"],
];

let bad = 0;
for (const [name, reps, file] of [canary, ...sabotages])
  for (const [from] of reps){
    const n = SRC[file || "ml"].split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x in ${file || "ml"} — ${name}\n    ${JSON.stringify(from.slice(0,110))}`); }
  }
if (bad){ console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once.`); process.exit(1); }
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote _sabotage-data-match.json — ${sabotages.length} sabotages`);

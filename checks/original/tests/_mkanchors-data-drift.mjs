/* Generate _sabotage-data-drift.json. Rule 100: anchors live here as ordinary
 * strings, this script COUNTS each in its source file and REFUSES to write if
 * any occurs other than exactly once. Two files (rule 123): the report lives in
 * flowcraft-dataml.js, and the type rule it compares against lives in
 * flowcraft-data.html.
 *   node _mkanchors-data-drift.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
const OUT = new URL("./_sabotage-data-drift.json", import.meta.url);
const SRC = {
  data: readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8"),
  ml:   readFileSync(new URL("../flowcraft-dataml.js", import.meta.url), "utf8"),
};
const canary = ["CANARY — the report never finds anything",
  [["export function driftReport(profile, ds, types, opts = {}) {",
    "export function driftReport(profile, ds, types, opts = {}) { if (1) return { ok:true, rowsBefore:0, rowsAfter:0, findings:[] };"]], "ml"];

const sabotages = [
  ["a missing column is reported as a warning, not an error",
    [['      add("error", "column-missing", was.index, was.name,', '      add("warn", "column-missing", was.index, was.name,']], "ml"],
  ["a missing column is not reported at all",
    [["    if (!is) {", "    if (!is) { if (1) continue;"]], "ml"],
  ["a new column is never noticed",
    [["    if (!wasNames.has(c.name))", "    if (0)"]], "ml"],
  ["a new column is reported as an error, so every added column reads as a break",
    [['      add("info", "column-new", c.index, c.name,', '      add("error", "column-new", c.index, c.name,']], "ml"],
  ["a changed type is not reported",
    [["    if (was.type !== is.type) {", "    if (0) {"]], "ml"],
  ["a changed type is reported and then compared anyway, on rules that no longer hold",
    [["      continue; /* every comparison below assumes the type held */", ""]], "ml"],
  ["the type comparison is against the new type twice, so it never differs",
    [["    if (was.type !== is.type) {", "    if (is.type !== is.type) {"]], "ml"],
  ["new categories are never reported",
    [["        if (gained.length)", "        if (0)"]], "ml"],
  ["departed categories are reported as new ones",
    [["        const gained = [...after].filter(v => !before.has(v));", "        const gained = [...before].filter(v => !after.has(v));"]], "ml"],
  ["new categories are counted but not named",
    [['            `New: ${gained.join(", ")}.`, { values: gained });', '            `New: ${gained.join(", ")}.`, { values: [] });']], "ml"],
  ["departed categories are never reported",
    [["        if (lost.length)", "        if (0)"]], "ml"],
  ["a truncated category set is diffed anyway, reporting unrecorded values as removed",
    [["      if (was.categoriesTruncated || is.categoriesTruncated) {", "      if (0) {"]], "ml"],
  ["only the NEW side's truncation is checked, so a truncated profile is diffed",
    [["      if (was.categoriesTruncated || is.categoriesTruncated) {", "      if (is.categoriesTruncated) {"]], "ml"],
  ["the admission that a column cannot be compared is raised as a warning about the data",
    [['        add("info", "categories-unknown", is.index, is.name,', '        add("warn", "categories-unknown", is.index, is.name,']], "ml"],
  ["the parse-failure rate is never compared",
    [["      if (Math.abs(isRate - wasRate) > th.parse)", "      if (0)"]], "ml"],
  ["the parse-failure rate is taken over the whole column, not the present cells",
    [["      const isRate = is.present ? is.unparseable / is.present : 0;", "      const isRate = is.unparseable / (is.present + is.missing);"]], "ml"],
  ["the parse-failure comparison is against itself, so it never fires",
    [["      if (Math.abs(isRate - wasRate) > th.parse)", "      if (Math.abs(isRate - isRate) > th.parse)"]], "ml"],
  ["the missing rate is never compared",
    [["    if (Math.abs(isMiss - wasMiss) > th.missing)", "    if (0)"]], "ml"],
  ["the missing rate is compared as a count, so a bigger file always drifts",
    [["    if (Math.abs(isMiss - wasMiss) > th.missing)", "    if (Math.abs(is.missing - was.missing) > th.missing)"]], "ml"],
  ["the median is never compared",
    [["        if (moved > th.median)", "        if (0)"]], "ml"],
  ["the median move is compared unscaled, so every large-valued column drifts",
    [["        const moved = Math.abs(is.numeric.median - was.numeric.median) / scale;",
      "        const moved = Math.abs(is.numeric.median - was.numeric.median);"]], "ml"],
  ["the median is compared against the mean",
    [["        const moved = Math.abs(is.numeric.median - was.numeric.median) / scale;",
      "        const moved = Math.abs(is.numeric.mean - was.numeric.median) / scale;"]], "ml"],
  ["a categorical column is compared on its median and parse rate",
    [["    if (was.type === \"num\") {", "    if (1) {"]], "ml"],
  ["the row count is never compared",
    [["  if (rowsBefore > 0 && Math.abs(rowsAfter - rowsBefore) / rowsBefore > th.rows)", "  if (0)"]], "ml"],
  ["the thresholds stop being overridable, so the caller's argument is ignored",
    [["  const th = { ...DRIFT_DEFAULTS, ...opts };", "  const th = { ...DRIFT_DEFAULTS };"]], "ml"],
  ["the default thresholds are lifted so nothing ever fires",
    [["const DRIFT_DEFAULTS = { missing: 0.1, parse: 0.02, median: 0.25, rows: 0.5 };",
      "const DRIFT_DEFAULTS = { missing: 9, parse: 9, median: 9, rows: 9 };"]], "ml"],
  ["a preset with no profile is compared to nothing instead of refused",
    [["  if (!profile || typeof profile !== \"object\" || !Array.isArray(profile.columns))\n    throw new Error(\"driftReport needs a profile with a column list — this preset has none\");",
      "  profile = profile && Array.isArray(profile.columns) ? profile : { rowCount: 0, columns: [] };"]], "ml"],
  ["the findings come back in whatever order they were found",
    [["  findings.sort((x, y) => x.index - y.index || x.kind.localeCompare(y.kind));", ""]], "ml"],
  ["ok is true even when findings were reported",
    [["  return { ok: findings.length === 0, rowsBefore, rowsAfter, findings };", "  return { ok: true, rowsBefore, rowsAfter, findings };"]], "ml"],
  /* ---- reachability (D17) ---- */
  ["the import panel stops running the drift report, so it has no way in again",
    [["      try { drift = ML.driftReport(p.profile, ds, ds.columns.map((_,i)=>colType(i))); }",
      "      try { drift = null; }"]], "data"],
  ["the report is run unconditionally, so a version 1 preset fails to import",
    [["    if (p.profile){\n      try { drift = ML.driftReport(p.profile, ds, ds.columns.map((_,i)=>colType(i))); }",
      "    if (true){\n      try { drift = ML.driftReport(p.profile, ds, ds.columns.map((_,i)=>colType(i))); }"]], "data"],
  ["a preset with no profile is reported as having no drift, which is not the same thing",
    [["      driftNote = \"This preset was saved before profiles were recorded, so this file cannot be compared against the one it was built on.\";",
      "      driftNote = \"\";"]], "data"],
  ["the new file is typed by something other than the app's own rule",
    [["ML.driftReport(p.profile, ds, ds.columns.map((_,i)=>colType(i)))",
      "ML.driftReport(p.profile, ds, ds.columns.map(()=>\"cat\"))"]], "data"],
  ["the findings are counted but never shown",
    [["             ${drift.findings.map(d=>`", "             ${[].map(d=>`"]], "data"],
  ["every finding is rendered at the same level, so an error reads like a nudge",
    [["    const LEVEL = { error:[\"⛔\",\"#B42318\"], warn:[\"⚠️\",\"#B54708\"], info:[\"•\",\"var(--ink-3)\"] };",
      "    const LEVEL = { error:[\"•\",\"var(--ink-3)\"], warn:[\"•\",\"var(--ink-3)\"], info:[\"•\",\"var(--ink-3)\"] };"]], "data"],
  ["the drift block is computed and never inserted into the panel",
    [["      ${driftHTML}", ""]], "data"],

  ["the app's numeric threshold moves, so the profile and the new file are typed by different rules",
    [["  if (num/n>.92) return \"num\";", "  if (num/n>.80) return \"num\";"]], "data"],
];

let bad = 0;
for (const [name, reps, file] of [canary, ...sabotages]){
  const src = SRC[file || "ml"];
  for (const [from] of reps){
    const n = src.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x in ${file || "ml"} — ${name}\n    ${JSON.stringify(from.slice(0,110))}`); }
  }
}
if (bad){ console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once.`); process.exit(1); }
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote _sabotage-data-drift.json — ${sabotages.length} sabotages`);

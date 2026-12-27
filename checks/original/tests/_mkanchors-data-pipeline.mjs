/* Generate _sabotage-data-pipeline.json.
 *
 * Like data-view's, this sweep predated rule 100 — its anchors were
 * hand-maintained with nothing checking they still matched the source. The
 * existing entries are carried through unchanged and now VALIDATED alongside
 * the new ones.
 *
 * The generator reads its own output, so the new entries are excluded from the
 * carried set by label or a second run appends them again (rule 140). Run it
 * twice; the second run is the assertion.
 *
 *   node _mkanchors-data-pipeline.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
const OUT = new URL("./_sabotage-data-pipeline.json", import.meta.url);
const SRC = readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8");
const existing = JSON.parse(readFileSync(OUT, "utf8"));

/* New in D15 — the preset must describe its SOURCE, reported from the
   walkthrough as `"profile": null` and post-recipe `sourceColumns`. */
const added = [
  ["the preset records the columns the recipe produced as the ones it was built from",
    [["{ name: ds.name, columns: srcColumns, profile: srcProfile }", "{ name: ds.name, columns: ds.columns, profile: srcProfile }"]]],
  ["the preset carries no profile again, while the format still claims to support one",
    [["{ name: ds.name, columns: srcColumns, profile: srcProfile }", "{ name: ds.name, columns: srcColumns }"]]],
  ["the source columns are captured but never refreshed, so a second file inherits the first's",
    [["  srcColumns = ds.columns.slice();", ""]]],
  ["the profile is never taken, so datasetProfile has no caller again",
    [["  try { if (window.ML) srcProfile = window.ML.datasetProfile(ds, ds.columns.map((_,i)=>colType(i)), { name }); }", ""]]],
  ["the profile is taken with the wrong types, so it records what the app does not display",
    [["window.ML.datasetProfile(ds, ds.columns.map((_,i)=>colType(i)), { name })",
      "window.ML.datasetProfile(ds, ds.columns.map(()=>\"cat\"), { name })"]]],
];

/* Wave 3 item 1 (D18) — the pipeline promoted out of the export menu. */
added.push(
  ["the Recipe card's save control is removed, sending people back to the export menu",
    [['      <button class="stbtn" id="recipeSave">Save these steps…</button>\n', ""]]],
  ["the Recipe card's apply control is removed",
    [['      <button class="stbtn" id="recipeLoad">Apply saved steps…</button>\n', ""]]],
  ["the save control is wired to nothing",
    [['  $("#recipeSave").onclick = ()=>savePipelineFile();', '  $("#recipeSave").onclick = ()=>{};']]],
  ["the apply control is wired to nothing",
    [['  $("#recipeLoad").onclick = ()=>loadPipelineFile();', '  $("#recipeLoad").onclick = ()=>{};']]],
  ["the export menu builds its own preset again, so two writers can drift apart",
    [['      if (a==="pipe")   return savePipelineFile();',
      '      if (a==="pipe")   return dlBlob(new Blob([ML.exportPipeline(recipe,{name:ds.name,columns:cols})],{type:"application/json"}), base+".flowcraft.json");']]],
  ["an empty recipe is written out as a preset with no steps in it",
    [['  if (!recipe.length){ toast("No steps to save yet — clean something first."); return; }', ""]]],
);

const names = new Set(added.map(e => e[0]));
const carried = existing.sabotages.filter(e => !names.has(e[0]));
const all = [...carried, ...added];
let bad = 0;
for (const [name, reps] of [existing.canary, ...all])
  for (const [from] of reps){
    const n = SRC.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0,110))}`); }
  }
if (bad){ console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once.`); process.exit(1); }
console.log(`all ${1 + all.length} entries anchor exactly once (${carried.length} carried, ${added.length} new)`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary: existing.canary, sabotages: all }, null, 1) + "\n");
console.log(`wrote _sabotage-data-pipeline.json — ${all.length} sabotages`);

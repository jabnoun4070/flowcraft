/* Sabotage sweep for data-match.test.mjs — flowcraft-data, Wave 4 item 1.
 *
 * Group-by is one feature with FIVE call sites: the recorder and `runSpec` in
 * flowcraft-data.html, and the pandas, polars and SQL emitters in
 * flowcraft-dataml.js. Rule 15 says to sabotage each separately, because a fix
 * applied to one is not applied to the others — and rule 112 says the recorded
 * vocabulary, the replayable vocabulary and the emittable vocabulary have to
 * move together or the feature is a silent no-op.
 *
 * This is therefore the first sweep in the repo that patches TWO files. Every
 * other Data suite reads flowcraft-dataml.js from a hardcoded path, so the
 * emitters, planPipeline, parsePipeline and exportPipeline had NEVER been
 * swept. `data-match.test.mjs` reads FC_DATAML as well as FC_DATA (rule
 * 73), which is what makes the "ml" entries below able to score.
 *
 * Anchors in _sabotage-data-match.json, generated and validated by
 * _mkanchors-data-match.mjs, which refuses to write if any anchor occurs
 * other than exactly once (rule 100). Re-run it after ANY edit to either file.
 *
 *   node _sabotage-data-match.mjs --validate   check anchors, run nothing
 *   node _sabotage-data-match.mjs             the sweep
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const SRC = {
  data: readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8"),
  ml:   readFileSync(new URL("../flowcraft-dataml.js", import.meta.url), "utf8"),
};
const { canary: CANARY, sabotages: S } =
  JSON.parse(readFileSync(new URL("./_sabotage-data-match.json", import.meta.url), "utf8"));
const dir = mkdtempSync(tmpdir() + "/fcmatch-");
const SUITE = "data-match.test.mjs";

function run(name, reps, file){
  const which = file || "ml";
  let out = SRC[which];
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  /* Both paths are always passed, and the file NOT being sabotaged is copied
     verbatim. Leaving it to default to the repo copy would work today and
     break the moment a sabotage needs both files at once. */
  const dataPath = dir + "/data.html", mlPath = dir + "/dataml.js";
  writeFileSync(dataPath, which === "data" ? out : SRC.data);
  writeFileSync(mlPath, which === "ml" ? out : SRC.ml);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_DATA: dataPath, FC_DATAML: mlPath },
        encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 180000 }); }
  catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
  if (!/ 0 failed$/.test(r.trim().split("\n").pop())){
    console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
  }
  const n = +(/(\d+) passed/.exec(r) || [0, 0])[1];
  if (n < minAssertions){
    console.error(`WRONG SUITE — ${suite} ran ${n} assertions, expected at least ${minAssertions}.`);
    process.exit(2);
  }
  console.log(`baseline green — ${suite}, ${n} assertions`);
}
if (process.argv.includes("--validate")){
  let bad = 0;
  for (const [name, reps, file] of [CANARY, ...S]){
    const src = SRC[file || "ml"];
    for (const [from] of reps){
      const n = src.split(from).length - 1;
      if (n !== 1){ bad++; console.log(`occurs ${n}x in ${file || "ml"} — ${name}\n    ${JSON.stringify(from.slice(0, 110))}`); }
    }
  }
  console.log(bad ? `\n${bad} anchors do not match the source` : "all anchors match the source exactly once");
  process.exit(bad ? 1 : 0);
}
requireGreenBaseline(SUITE, 14);

const canary = run(CANARY[0], CANARY[1], CANARY[2]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

/* A second canary, because this sweep patches two files and the first one only
   proves it can reach flowcraft-data.html. A sweep that silently stopped
   writing the ML copy would report every "ml" entry as SURVIVED and read as a
   hole in the suite rather than as a broken rig (rule 38). */
/* This canary RENAMES the function rather than gutting it. Every assertion in
   this suite that touches flowcraft-data.html is a source-text pin —
   `loadDataset`, `savePipelineFile` and `rememberPipeline` are all DOM-bound
   or storage-bound and cannot be run here (rule 23). A canary that changes
   BEHAVIOUR is therefore invisible to them: the first attempt made
   `rememberPipeline` return immediately and SURVIVED, which reads as a broken
   rig (rule 38) when it was really a canary aimed at the wrong faculty.
   A canary has to be visible to the KIND of assertion the suite makes. */
const dataCanary = run("CANARY (data) — the store's writer is gone",
  [["function rememberPipeline(name, sourceColumns, steps){", "function rememberPipelineGone(name, sourceColumns, steps){"]], "data");
if (!dataCanary || !dataCanary.red){
  console.error("DATA CANARY SURVIVED — flowcraft-data.html sabotages are not reaching the suite.");
  process.exit(3);
}
console.log("data canary ok — the second file is reached too |", dataCanary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [name, reps, file] of S){
  const res = run(name, reps, file);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", `[${file || "ml"}]`, name, "|", res.why);
  if (res.red) caught++; else survivors.push(`[${file || "ml"}] ${name}`);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} SKIPPED — a skip is not a pass)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

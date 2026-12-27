/* Sabotage sweep for schema-roundtrip.test.mjs — FlowCraft Schema, Wave 1.
 *
 * Schema had NO sweep of any kind before this. Its two shipped defects — DDL
 * that would not execute after one import, and CREATE TABLE in canvas order —
 * lived behind ten green assertions for the life of the app, which is what an
 * unswept suite is worth (rule 109).
 *
 * Anchors in _sabotage-schema-roundtrip.json, generated and validated by
 * _mkanchors-schema-roundtrip.mjs, which refuses to write if any anchor occurs
 * other than exactly once (rule 100). Re-run it after ANY edit to
 * flowcraft-schema.html.
 *
 *   node _sabotage-schema-roundtrip.mjs --validate   check anchors, run nothing
 *   node _sabotage-schema-roundtrip.mjs             the sweep
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const SRC = readFileSync(new URL("../flowcraft-schema.html", import.meta.url), "utf8");
const { canary: CANARY, sabotages: S } =
  JSON.parse(readFileSync(new URL("./_sabotage-schema-roundtrip.json", import.meta.url), "utf8"));
const dir = mkdtempSync(tmpdir() + "/fcsch-");
const SUITE = "schema-roundtrip.test.mjs";

function run(name, reps){
  let out = SRC;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const path = dir + "/schema.html";
  writeFileSync(path, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_SCHEMA: path }, encoding: "utf8", timeout: 120000 });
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
  const n = +(/(\d+) passed/.exec(r) || [0,0])[1];
  if (n < minAssertions){
    console.error(`WRONG SUITE — ${suite} ran ${n} assertions, expected at least ${minAssertions}.`);
    process.exit(2);
  }
  console.log(`baseline green — ${suite}, ${n} assertions`);
}
if (process.argv.includes("--validate")){
  let bad = 0;
  for (const [name, reps] of [CANARY, ...S])
    for (const [from] of reps){
      const n = SRC.split(from).length - 1;
      if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0,110))}`); }
    }
  console.log(bad ? `\n${bad} anchors do not match the source` : "all anchors match the source exactly once");
  process.exit(bad ? 1 : 0);
}
requireGreenBaseline(SUITE, 10);

const canary = run(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [name, reps] of S){
  const res = run(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++; else survivors.push(name);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} SKIPPED — a skip is not a pass)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

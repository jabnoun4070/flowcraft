/* Sabotage sweep for data-chart.test.mjs — flowcraft-data, Wave 1 item 5.
 *
 * `buildChart` was the last uncovered function in the app: it could be replaced
 * by a constant and all 13 of Data's suites stayed green. Seven chart types,
 * seven code paths, and the output is a STRING — so all of this runs in Node
 * with no DOM and no canvas.
 *
 * This is a COVERAGE pass (rule 109). The suite's assertions pass against the
 * code as found by design, so THIS FILE is the evidence that they are worth
 * having. A coverage suite that is never swept genuinely tests nothing.
 *
 * Anchors in _sabotage-data-chart.json, generated and validated by
 * _mkanchors-data-chart.mjs, which refuses to write if any anchor occurs other
 * than exactly once (rule 100). Re-run it after ANY edit to the chart path.
 *
 *   node _sabotage-data-chart.mjs --validate   check anchors, run nothing
 *   node _sabotage-data-chart.mjs              the sweep
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const dataSrc = readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8");
const { canary: CANARY, sabotages: S } =
  JSON.parse(readFileSync(new URL("./_sabotage-data-chart.json", import.meta.url), "utf8"));
const dir = mkdtempSync(tmpdir() + "/fcchart-");
const SUITE = "data-chart.test.mjs";

function run(name, reps){
  let out = dataSrc;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const dataPath = dir + "/data.html";
  writeFileSync(dataPath, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_DATA: dataPath }, encoding: "utf8", timeout: 120000 });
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
  for (const [name, reps] of [CANARY, ...S])
    for (const [from] of reps){
      const n = dataSrc.split(from).length - 1;
      if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0, 110))}`); }
    }
  console.log(bad ? `\n${bad} anchors do not match the source` : "all anchors match the source exactly once");
  process.exit(bad ? 1 : 0);
}
requireGreenBaseline(SUITE, 42);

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

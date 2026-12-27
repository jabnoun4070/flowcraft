/* Sabotage sweep for panel-repaint.test.mjs — N+62.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 *
 * Both subjects are a source assertion (a DOM listener and a CSS rule), so this
 * sweep is what gives them teeth — it is the only thing here that can tell a
 * pinned string from a working one.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcpr-");
const SUITE = "panel-repaint.test.mjs";

/* The reported fault, put back verbatim. */
const CANARY = ["CANARY — the brush element rebuilds the panel and never repaints",
  [['    if (k === "on" || k === "kind"){ scheduleRender(); renderFormat(); }\n    else scheduleRender();',
    '    if (k === "on" || k === "kind") renderFormat(); else scheduleRender();']]];

const S = [
  ["the on/kind branch repaints but stops rebuilding, so a new row never appears",
   [['    if (k === "on" || k === "kind"){ scheduleRender(); renderFormat(); }\n    else scheduleRender();',
     '    if (k === "on" || k === "kind"){ scheduleRender(); }\n    else scheduleRender();']]],
  ["every brush control rebuilds the panel, including the sliders mid-drag",
   [['    if (k === "on" || k === "kind"){ scheduleRender(); renderFormat(); }\n    else scheduleRender();',
     '    scheduleRender(); renderFormat();']]],
  ["the slider path stops repainting",
   [['    if (k === "on" || k === "kind"){ scheduleRender(); renderFormat(); }\n    else scheduleRender();',
     '    if (k === "on" || k === "kind"){ scheduleRender(); renderFormat(); }\n    else renderFormat();']]],
  ["only the ON toggle is fixed, and the ELEMENT select is left broken",
   [['    if (k === "on" || k === "kind"){ scheduleRender(); renderFormat(); }\n    else scheduleRender();',
     '    if (k === "on"){ scheduleRender(); renderFormat(); }\n    else if (k === "kind") renderFormat();\n    else scheduleRender();']]],

  ["the swatch grid loses its bottom margin again",
   [['.swatches{display:grid; grid-template-columns:repeat(8,1fr); gap:5px; margin-top:8px; margin-bottom:8px}',
     '.swatches{display:grid; grid-template-columns:repeat(8,1fr); gap:5px; margin-top:8px}']]],
  ["the swatch grid's gap is half what every other row leaves",
   [['gap:5px; margin-top:8px; margin-bottom:8px}', 'gap:5px; margin-top:8px; margin-bottom:4px}']]],
  ["the fix opens the TOP as well, pushing the grid off its colour",
   [['gap:5px; margin-top:8px; margin-bottom:8px}', 'gap:5px; margin-top:20px; margin-bottom:8px}']]],
  ["the panel's row rhythm changes and the swatches do not follow",
   [['.frow{display:flex; align-items:center; gap:8px; margin-bottom:8px}',
     '.frow{display:flex; align-items:center; gap:8px; margin-bottom:14px}']]],
];

function run(name, reps){
  let out = proSrc;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const proPath = dir + "/pro.html";
  writeFileSync(proPath, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 120000 }); }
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
requireGreenBaseline(SUITE, 5);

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
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

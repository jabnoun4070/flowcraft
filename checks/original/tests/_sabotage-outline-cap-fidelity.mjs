/* Sabotage sweep for outline-cap-fidelity.test.mjs — N+68.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcocf-");
const SUITE = "outline-cap-fidelity.test.mjs";

/* The reported state, put straight back: outlines simplified at the boolean
   tolerance, seven times coarser than they were drawn. */
const CANARY = ["CANARY — outlines go back to the boolean simplify tolerance",
  [['    const tol = (opts && opts.simplify === "outline") ? OUTLINE_SIMPLIFY_TOL : BOOLEAN_SIMPLIFY_TOL;',
    '    const tol = BOOLEAN_SIMPLIFY_TOL;']]];

const S = [
  ["the outline tolerance is loosened past the sampling it protects",
   [['    const OUTLINE_SIMPLIFY_TOL = 0.05, BOOLEAN_SIMPLIFY_TOL = 0.35;',
     '    const OUTLINE_SIMPLIFY_TOL = 0.35, BOOLEAN_SIMPLIFY_TOL = 0.35;']]],
  ["BOOLEANS are dragged down to the outline tolerance too",
   [['    const OUTLINE_SIMPLIFY_TOL = 0.05, BOOLEAN_SIMPLIFY_TOL = 0.35;',
     '    const OUTLINE_SIMPLIFY_TOL = 0.05, BOOLEAN_SIMPLIFY_TOL = 0.05;']]],
  ["the two branches are swapped",
   [['    const tol = (opts && opts.simplify === "outline") ? OUTLINE_SIMPLIFY_TOL : BOOLEAN_SIMPLIFY_TOL;',
     '    const tol = (opts && opts.simplify === "outline") ? BOOLEAN_SIMPLIFY_TOL : OUTLINE_SIMPLIFY_TOL;']]],
  /* --- the corner-cluster threshold, which the tighter tolerance exposed --- */
  ["the cluster threshold goes back to a flat 3px, so an arc reads as a corner",
   [['  const SHORT = Math.max(0.4, (tol == null ? 0.35 : tol) * (3 / 0.35));',
     '  const SHORT = 3;']]],
  ["the threshold stops being passed through, so it falls back to the boolean one",
   [['    const simp = mergeStraddledCorners(simp0, closed, tol);',
     '    const simp = mergeStraddledCorners(simp0, closed);']]],
  /* The first version of this multiplied by (0.35/3)*100 = 0.583px, which is
     still BELOW the 1.09px chords a 3px cap produces at the outline tolerance —
     so it changed nothing and survived. A sabotage has to cross the threshold
     it is aiming at, not merely move it (rule 18). */
  ["the threshold scales the wrong way, growing as the simplifier tightens",
   [['  const SHORT = Math.max(0.4, (tol == null ? 0.35 : tol) * (3 / 0.35));',
     '  const SHORT = Math.max(0.4, 0.35 * 0.35 / (tol == null ? 0.35 : tol) * (3 / 0.35));']]],

  /* --- Outline Stroke's own wiring --- */
  ["Outline Stroke stops asking for the outline tolerance",
   [['    }, null, { simplify: "outline" });', '    });']]],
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
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 180000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 240000 }); }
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
requireGreenBaseline(SUITE, 6);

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

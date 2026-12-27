/* Sabotage sweep for cap-arc-smoothness.test.mjs — N+65.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fccap-");
const SUITE = "cap-arc-smoothness.test.mjs";

/* The reported bug, put straight back: ten chords whatever the radius. */
const CANARY = ["CANARY — the cap goes back to a flat ten segments",
  [['  return Math.max(10, Math.min(180, Math.ceil(Math.PI / d)));',
    '  return 10;']]];

const S = [
  ["the tolerance is loosened tenfold",
   [['const CAP_ARC_TOL = 0.05;', 'const CAP_ARC_TOL = 0.5;']]],
  ["the chord count is halved — the arc is smoother, just not smooth enough",
   [['  return Math.max(10, Math.min(180, Math.ceil(Math.PI / d)));',
     '  return Math.max(10, Math.min(180, Math.ceil(Math.PI / (2*d))));']]],
  ["the sagitta relation is inverted, so a FATTER cap gets FEWER chords",
   [['  const d = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - CAP_ARC_TOL / hw)));',
     '  const d = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - CAP_ARC_TOL * hw)));']]],
  ["the floor of ten is dropped, so thin caps get coarser than they were",
   [['  return Math.max(10, Math.min(180, Math.ceil(Math.PI / d)));',
     '  return Math.max(4, Math.min(180, Math.ceil(Math.PI / d)));']]],
  ["the ceiling is dropped, so a runaway radius can push in thousands of points",
   [['  return Math.max(10, Math.min(180, Math.ceil(Math.PI / d)));',
     '  return Math.max(10, Math.ceil(Math.PI / d));']]],
  ["the radius is thrown away and the count is taken at a fixed one",
   [['  const n = steps ? Math.max(4, steps) : capArcSteps(hw);',
     '  const n = steps ? Math.max(4, steps) : capArcSteps(10);']]],
  ["an explicit steps argument is ignored",
   [['  const n = steps ? Math.max(4, steps) : capArcSteps(hw);',
     '  const n = capArcSteps(hw);']]],
  ["the floor of four chords under an explicit steps is lost",
   [['  const n = steps ? Math.max(4, steps) : capArcSteps(hw);',
     '  const n = steps ? steps : capArcSteps(hw);']]],
  /* Not about the count — about the arc still being an arc. `capArcSteps`
     makes the count large enough that a wrong RADIUS or a wrong SWEEP would be
     easy to hide behind a smooth-looking polygon. */
  ["the cap sweeps a quarter turn instead of a half",
   [['    const a = a0 + sign * Math.PI * (i/n);', '    const a = a0 + sign * (Math.PI/2) * (i/n);']]],
  /* Re-anchored in N+69: capArc now tags each point as lying on an arc, so the
     push became two lines and this went SKIP — not a pass (rule 38). */
  ["the cap is drawn at the nominal half width rather than the one it was given",
   [['    const q = [c[0] + Math.cos(a)*hw, c[1] + Math.sin(a)*hw];',
     '    const q = [c[0] + Math.cos(a)*hw*0.9, c[1] + Math.sin(a)*hw*0.9];']]],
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
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 120000 });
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
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

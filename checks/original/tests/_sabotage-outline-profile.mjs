/* Sabotage sweep for outline-stroke-profile.test.mjs — N+66.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcosp-");
const SUITE = "outline-stroke-profile.test.mjs";

/* The fault as found: Outline Stroke goes back to the uniform rings. */
/* Re-anchored: the routing moved out of a one-liner when the local->world
   conversion landed, and the old anchor went SKIP — which is not a pass. */
const CANARY = ["CANARY — the width profile is thrown away again",
  [['  if (!widthProfileOn(s)) return strokeOutlineRings(s, s.strokeW||0);',
    '  if (true) return strokeOutlineRings(s, s.strokeW||0);']]];

const S = [
  ["the test is inverted, so a uniform stroke takes the variable path",
   [['  if (!widthProfileOn(s)) return strokeOutlineRings(s, s.strokeW||0);',
     '  if (widthProfileOn(s)) return strokeOutlineRings(s, s.strokeW||0);']]],
  ["EVERYTHING takes the variable path, breaking the byte-identical promise",
   [['  if (!widthProfileOn(s)) return strokeOutlineRings(s, s.strokeW||0);',
     '  if (false) return strokeOutlineRings(s, s.strokeW||0);']]],
  ["the profile's switch is ignored, so an OFF profile still tapers",
   [['function widthProfileOn(s){\n  if (!s || !s.widthProfile || !s.widthProfile.on) return false;',
     'function widthProfileOn(s){\n  if (!s || !s.widthProfile) return false;']]],
  ["a flat profile now counts as varying",
   [['  return st.some(p => Math.abs(p.w - st[0].w) > 1e-6);', '  return true;']]],
  /* Re-anchored: the half-width line reads `hw * Math.max(0, widthAt(...))`,
     not the guessed-at `Math.max(0.01, hw * widthAt(...))`, and both of these
     went SKIP (landmark moved) — which is not a pass (rule 38). */
  ["the outline is built at the nominal width rather than the profiled one",
   [['    const half = t => hw * Math.max(0, widthAt(stops, t));',
     '    const half = t => hw;']]],
  ["the taper is read backwards along the path",
   [['    const half = t => hw * Math.max(0, widthAt(stops, t));',
     '    const half = t => hw * Math.max(0, widthAt(stops, 1 - t));']]],
  /* --- the coordinate space, which is what "the shape disappeared" was --- */
  ["the local rings are handed over without being put into world space",
   [['  const rings = variableStrokeRings(s);\n  if (!rings) return rings;',
     '  const rings = variableStrokeRings(s);\n  if (rings) return rings;']]],
  /* Re-anchored in N+69: the conversion grew a line carrying the arc mark
     across, so the one-liner these matched is gone. Both went SKIP, which is
     not a pass (rule 38). */
  ["the conversion forgets the rotation and only translates",
   [['    const p = pL2W(s, q[0]/w, q[1]/h);\n    const out = [p.x, p.y];',
     '    const p = { x: s.x + q[0], y: s.y + q[1] };\n    const out = [p.x, p.y];']]],
  ["the two axes are normalised by each other's dimension",
   [['    const p = pL2W(s, q[0]/w, q[1]/h);\n    const out = [p.x, p.y];',
     '    const p = pL2W(s, q[0]/h, q[1]/w);\n    const out = [p.x, p.y];']]],
  ["a zero dimension divides by zero instead of falling back to one",
   [['  const w = s.w || 1, h = s.h || 1;', '  const w = s.w, h = s.h;']]],
  ["the UNIFORM path is transformed too, so a plain stroke gets it twice",
   [['  if (!widthProfileOn(s)) return strokeOutlineRings(s, s.strokeW||0);',
     '  if (!widthProfileOn(s)) return (strokeOutlineRings(s, s.strokeW||0)||[]).map(R => R.map(q => { const p = pL2W(s, q[0]/(s.w||1), q[1]/(s.h||1)); return [p.x, p.y]; }));']]],

  ["the eligibility filter stops asking for rings at all",
   [['    !s.locked && s.stroke && s.stroke !== "none" && (s.strokeW||0) > 0 && outlineRingsFor(s));',
     '    !s.locked && s.stroke && s.stroke !== "none" && (s.strokeW||0) > 0);']]],
  ["the command and the filter disagree about which rings to use",
   [['    const rings = outlineRingsFor(s);\n    if (!rings || !rings.length) continue;',
     '    const rings = strokeOutlineRings(s, s.strokeW);\n    if (!rings || !rings.length) continue;']]],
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

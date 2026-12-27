/* Sabotage sweep for knife-constrain.test.mjs — N+57.
 * Two-file form cloned from _sabotage-corner-multi.mjs. Gated on a green
 * baseline plus an assertion count, canary first. A run that cannot finish
 * counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fckn-");

const SUITE = "knife-constrain.test.mjs";

/* The extension, as the canary: a handle sits ON the outline, so a cut that is
   not pushed past it terminates there and knSplitChain sees one crossing where
   a clean pass is two. If this survives, nothing here reaches the knife. */
const CANARY = ["pro", "CANARY — the cut is no longer extended past the handles",
  [["  const over = Math.hypot(box.w, box.h) * 0.04;", "  const over = 0;"]]];

const S = [
  ["pro", "the handle list collapses to one point",
   [["    out.push([box.x + box.w * (ax + 1) / 2, box.y + box.h * (ay + 1) / 2]);",
     "    out.push([box.x, box.y]);"]]],
  ["pro", "the handle grid reads x on both axes",
   [["    out.push([box.x + box.w * (ax + 1) / 2, box.y + box.h * (ay + 1) / 2]);",
     "    out.push([box.x + box.w * (ax + 1) / 2, box.y + box.h * (ax + 1) / 2]);"]]],
  ["pro", "snapping takes the FIRST handle in tolerance, not the nearest",
   [["    if (d <= bd){ bd = d; best = h; }", "    if (d <= bd && !best){ best = h; }"]]],
  ["pro", "the tolerance is per-axis, so a diagonal miss snaps anyway",
   [["    const d = Math.hypot(p[0] - h[0], p[1] - h[1]);",
     "    const d = Math.max(Math.abs(p[0] - h[0]), Math.abs(p[1] - h[1]));"]]],
  ["pro", "everything snaps, however far away",
   [["  let best = null, bd = tol;", "  let best = null, bd = Infinity;"]]],
  ["pro", "nothing ever snaps",
   [["  return best ? best.slice() : p;", "  return p;"]]],
  ["pro", "the angle step is ignored and every cut goes flat",
   [["  const t = Math.round(Math.atan2(dy, dx) / q) * q;", "  const t = 0;"]]],
  ["pro", "the angle rounds down instead of to the nearest step",
   [["  const t = Math.round(Math.atan2(dy, dx) / q) * q;", "  const t = Math.floor(Math.atan2(dy, dx) / q) * q;"]]],
  ["pro", "constraining the angle also changes the length",
   [["  return [a[0] + L * Math.cos(t), a[1] + L * Math.sin(t)];",
     "  return [a[0] + (L + 17) * Math.cos(t), a[1] + (L + 17) * Math.sin(t)];"]]],
  ["pro", "the extension is a fixed pixel margin that vanishes when you zoom out",
   [["  const over = Math.hypot(box.w, box.h) * 0.04;", "  const over = 6;"]]],
  ["pro", "only one end of the cut is extended",
   [["  return [[a[0] - ux * over, a[1] - uy * over],\n          [b[0] + ux * over, b[1] + uy * over]];",
     "  return [[a[0], a[1]],\n          [b[0] + ux * over, b[1] + uy * over]];"]]],
  ["pro", "the extension pushes both ends the SAME way, sliding the cut along",
   [["  return [[a[0] - ux * over, a[1] - uy * over],\n          [b[0] + ux * over, b[1] + uy * over]];",
     "  return [[a[0] + ux * over, a[1] + uy * over],\n          [b[0] + ux * over, b[1] + uy * over]];"]]],
  ["pro", "the angle is constrained BEFORE snapping, rotating an end off its handle",
   [["  let A = knSnapPoint(a, box, tol), B = knSnapPoint(b, box, tol);\n  const snapped = A !== a && B !== b;\n  if (shift && !snapped) B = knSnapAngle(A, B, 15);",
     "  if (shift) b = knSnapAngle(a, b, 15);\n  let A = knSnapPoint(a, box, tol), B = knSnapPoint(b, box, tol);"]]],
  ["pro", "Shift overrides a handle snap instead of deferring to it",
   [["  if (shift && !snapped) B = knSnapAngle(A, B, 15);", "  if (shift) B = knSnapAngle(A, B, 15);"]]],
  ["pro", "the constraint never extends",
   [["  return knExtendCut(A, B, box);", "  return [A, B];"]]],
  ["pro", "the knife drag no longer runs its cut through the constraint",
   [["      knifeStroke = knConstrainCut(d.downAt.slice(), here.slice(), cbox, e.shiftKey, ctol);",
     "      knifeStroke = [d.downAt.slice(), here.slice()];"]]],
  ["pro", "the straight branch is reachable only with Shift, so the snap gesture is dead",
   [["    if (e.shiftKey || snappedEnd){", "    if (e.shiftKey){"]]],
];

function run(target, name, reps){
  const base = target === "pro" ? proSrc : vecSrc;
  let out = base;
  for (const [from, to] of reps){
    /* Rule 14: a non-unique anchor patches the FIRST match, which may be
       thousands of lines from the code the sabotage means to break. */
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const proPath = dir + "/pro.html", vecPath = dir + "/vec.js";
  if (target === "pro"){ writeFileSync(proPath, out); copyFileSync(vecURL, vecPath); }
  else { writeFileSync(vecPath, out); copyFileSync(proURL, proPath); }
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_VEC: vecPath },
        encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

/* Green baseline AND suite identity. The assertion count is not
   belt-and-braces: a cloned runner still pointing at the suite it was cloned
   from reports every sabotage as survived. */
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
requireGreenBaseline(SUITE, 12);

const canary = run(CANARY[0], CANARY[1], CANARY[2]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code");

let caught = 0, skipped = 0;
for (const [target, name, reps] of S){
  const res = run(target, name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", `[${target}]`, name, "|", res.why);
  if (res.red) caught++;
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === total && !skipped ? 0 : 1);

/* Sabotage sweep for corner-tool-refusal.test.mjs — N+65.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fccorn-");
const SUITE = "corner-tool-refusal.test.mjs";

/* Nothing anywhere gets a diamond. If this survives, the sabotage is not
   reaching the markup and every result below is meaningless. */
const CANARY = ["CANARY — no shape gets any widget at all",
  [['function cornerWidgetSlots(sh){\n  if (!sh) return [];',
    'function cornerWidgetSlots(sh){\n  if (sh) return [];\n  if (!sh) return [];']]];

const S = [
  /* --- the reported fault, put straight back --- */
  ["the toggle goes back to its own path-shaped copy of the question",
   [['  if (!cornerWidgetSlots(one).length){',
     '  if (one.type === "path" && !shapeHasCorners(one)){']]],
  ["the toggle refuses but flips the flag anyway",
   [['      if (window.toast) toast(cornerRefusal(one));\n      return;',
     '      if (window.toast) toast(cornerRefusal(one));']]],
  ["a shape with no widgets is never asked about at all",
   [['  if (!cornerWidgetSlots(one).length){', '  if (false){']]],

  /* --- the list the promise is decided from --- */
  ["the slot list stops filtering out anchors that curve",
   [['      if (sp && !pathCornerOK(sp, i)) continue;\n      out.push({ spi, i, pts });',
     '      out.push({ spi, i, pts });']]],
  /* The `shapeHasCorners` early-out that used to sit here was DELETED in N+65
     rather than left untestable: measured across every type shapePath can
     build, there is none where it says false while cornerPointsOf returns
     three or more points, so its sabotage could never be caught (rule 42).
     What replaces it is a sabotage on the gate that IS load-bearing. */
  ["the anchor loop ignores how many points the contour actually has",
   [['    for (let i = 0; i < pts.length; i++){\n      if (sp && !pathCornerOK(sp, i)) continue;',
     '    for (let i = 0; i < Math.max(pts.length, 4); i++){\n      if (sp && !pathCornerOK(sp, i)) continue;']]],
  ["the slot list reports one contour and the markup draws every one",
   [['  for (const spi of cornerSubs(sh)){\n    const pts = cornerPointsOf(sh, spi);',
     '  for (const spi of cornerSubs(sh).slice(0, 1)){\n    const pts = cornerPointsOf(sh, spi);']]],

  /* --- the wording of the refusal --- */
  ["every refusal becomes the same sentence about curvature",
   [['  if (anchors < 3)\n    return "Two points make one straight run',
     '  if (false)\n    return "Two points make one straight run']]],
  ["the refusal goes back to declining without naming anything",
   [['  return "Nothing to round here — this outline curves all the way round. A corner needs two straight edges meeting at an anchor. Shift+C edits its anchors";',
     '  return "Nothing to round here";']]],
  ["a line is counted as having three anchors, so it is told it curves",
   [['    : (sh.type === "line" ? 2 : 3);', '    : 3;']]],
  ["a path reports the SMALLEST contour's anchor count instead of the largest",
   [['    ? (sh.subpaths || []).reduce((m, sp) => Math.max(m, ((sp && sp.pts) || []).length), 0)',
     '    ? (sh.subpaths || []).reduce((m, sp) => Math.min(m, ((sp && sp.pts) || []).length), 99)']]],
  ["an object with no outline is told to add a third point",
   [['  if (nonPathType(sh.type))\n    return "The corner tool needs a shape or a path — this one has no outline to round";',
     '  if (false)\n    return "The corner tool needs a shape or a path — this one has no outline to round";']]],

  /* --- what must NOT regress --- */
  ["the unbake recovery is gated away, so a rounded path is refused",
   [['    if (one.type === "path" && unbakeCornerRuns(one)){',
     '    if (false && unbakeCornerRuns(one)){']]],
  ["the multi-selection refusal loses the way in",
   [['      ? "The corner tool works on one shape — Ctrl/⌘+click to pick one inside the group"',
     '      ? "The corner tool works on one shape"']]],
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
requireGreenBaseline(SUITE, 14);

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

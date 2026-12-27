/* Sabotage sweep for scissors.test.mjs — N+75.
 *
 * Single-file: everything the scissors added lives in the page. The suite
 * reads FC_PRO (rule 73), which is what makes it sweepable at all — a suite
 * that reads `../flowcraft-pro.html` unconditionally reports green forever
 * however the sweep patches the source.
 *
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 *
 * WHAT THE SABOTAGES ARE AIMED AT, and why each is a fault rather than a
 * variation (rule 27):
 *
 *   - The SNAP RADIUS. Both directions. Opening it wide makes "cut just past
 *     this anchor" unreachable; closing it to zero makes "cut at this anchor"
 *     a sub-pixel aim. Neither is caught by a fixture that only checks the
 *     snap fires SOMEWHERE, which is why the suite sweeps it across zoom.
 *   - Dropping the ZOOM DIVISION. This is the rule-69 fault and it is the one
 *     that looks most like working code: the snap still fires, still lands on
 *     the anchor, and is simply wrong at every zoom but 1.
 *   - The REFINEMENT. Returning the nearest SAMPLE instead of the nearest
 *     POINT is invisible on a small shape and half a pixel out on a large one.
 *   - The ROTATION. Dropping pL2W is caught only by a fixture that is not
 *     symmetric about the pivot (rule 84).
 *   - The WAY IN. A widened signature that ignores its new argument, or that
 *     lets an empty cut list mean "cut everywhere".
 *   - The TOOL MODE. A missing reciprocal disarm leaves two tools armed, and
 *     nothing on screen says which will take the click.
 *   - The ROUTING. The engine can be perfect and unreachable (rule 7): a
 *     pointerdown branch moved behind the selection branch, or an applyScissors
 *     that never splices its result back into the document.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fcsc-");

const SUITE = "scissors.test.mjs";

/* The canary is the hit-test's refinement removed AND its snap disabled — the
   fix at its coarsest. If this survives, nothing in this file reaches the code
   under test. */
const CANARY = ["pro", "CANARY — the hit-test returns the raw sample and never snaps",
  [["      t = (lo + hi) / 2; d = Math.sqrt(D2(t));", "      t = bu; d = Math.sqrt(D2(bu));"],
   ["  if (d0 <= R && d0 <= d1){ t = 0; snapped = true; }",
    "  if (false){ t = 0; snapped = true; }"]]];

const S = [
  /* --- the snap radius, both directions (rule 71: a bound must be absolute) --- */
  ["pro", "the snap radius is opened to 200px, swallowing whole segments",
   [["const SCIS_SNAP_PX = 4.6;", "const SCIS_SNAP_PX = 200;"]]],
  ["pro", "the snap radius is closed to zero, so cutting on an anchor is a sub-pixel aim",
   [["const SCIS_SNAP_PX = 4.6;", "const SCIS_SNAP_PX = 0;"]]],
  ["pro", "the snap radius drifts off the anchor dot onto the resize handle",
   [["const SCIS_SNAP_PX = 4.6;", "const SCIS_SNAP_PX = 4.5;"]]],

  /* --- rule 69: the constant stops being a resolution OF the zoom --- */
  ["pro", "the snap radius stops reading the zoom, so it is a world constant",
   [["  const R = SCIS_SNAP_PX / (z || 1);", "  const R = SCIS_SNAP_PX;"]]],
  ["pro", "the zoom MULTIPLIES instead of dividing, inverting the whole relation",
   [["  const R = SCIS_SNAP_PX / (z || 1);", "  const R = SCIS_SNAP_PX * (z || 1);"]]],

  /* --- the snap's one guarantee: it lands ON the anchor or not at all --- */
  ["pro", "a snap moves the cut only PART of the way to the anchor",
   [["  if (d0 <= R && d0 <= d1){ t = 0; snapped = true; }",
     "  if (d0 <= R && d0 <= d1){ t = best.t * 0.5; snapped = true; }"]]],
  ["pro", "the snap always takes the START anchor, never the end",
   [["  else if (d1 <= R){ t = 1; snapped = true; }", "  else if (d1 <= R){ t = 0; snapped = true; }"]]],
  ["pro", "the snap fires unconditionally, so every cut lands on an anchor",
   [["  if (d0 <= R && d0 <= d1){ t = 0; snapped = true; }",
     "  if (d0 <= d1){ t = 0; snapped = true; }"]]],

  /* --- the refinement: nearest SAMPLE is not nearest POINT --- */
  ["pro", "the hit-test returns the nearest SAMPLE rather than refining",
   [["      t = (lo + hi) / 2; d = Math.sqrt(D2(t));", "      t = bu; d = Math.sqrt(D2(bu));"]]],
  ["pro", "the ternary search compares the wrong side and walks away from the minimum",
   [["        if (D2(m1) < D2(m2)) hi = m2; else lo = m1;",
     "        if (D2(m1) < D2(m2)) lo = m1; else hi = m2;"]]],
  ["pro", "the curve sample count is a flat 8 instead of a resolution of the chord",
   [["      const N = Math.max(8, Math.min(600, Math.ceil(knSegChord(s))));",
     "      const N = 8;"]]],
  ["pro", "a straight segment's projection is not clamped, so cuts run off the end",
   [["      t = Math.max(0, Math.min(1, t));\n      d = Math.hypot(s.p0.x + dx*t - pt.x, s.p0.y + dy*t - pt.y);",
     "      d = Math.hypot(s.p0.x + dx*t - pt.x, s.p0.y + dy*t - pt.y);"]]],
  ["pro", "the nearest segment is the LAST one tried rather than the closest",
   [["    if (!best || d < best.d) best = { seg: i, t, d };", "    best = { seg: i, t, d };"]]],

  /* --- the way in (gap 2) --- */
  ["pro", "the widened signature ignores its ready-made cut and re-derives one",
   [["  const cuts = preCuts\n    ? preCuts.slice().sort((a, b) => (a.seg - b.seg) || (a.t - b.t))\n    : knCross(segs, cut);",
     "  const cuts = knCross(segs, cut);"]]],
  ["pro", "an EMPTY ready-made cut list falls through to the stroke route",
   [["  const cuts = preCuts\n    ? preCuts.slice().sort((a, b) => (a.seg - b.seg) || (a.t - b.t))\n    : knCross(segs, cut);",
     "  const cuts = (preCuts && preCuts.length) ? preCuts.slice() : knCross(segs, cut);"]]],

  /* --- the tool mode: a missing disarm leaves two tools armed --- */
  ["pro", "the knife no longer disarms the scissors",
   [["  if (on && scissorsMode) setScissorsMode(false);\n  $(\"#knifeBtn\")?.classList.toggle(\"active\", on);",
     "  $(\"#knifeBtn\")?.classList.toggle(\"active\", on);"]]],
  ["pro", "the hand tool no longer disarms the scissors",
   [["  if (on && scissorsMode) setScissorsMode(false);\n  $(\"#handBtn\").classList.toggle(\"active\", on);",
     "  $(\"#handBtn\").classList.toggle(\"active\", on);"]]],
  ["pro", "the eraser no longer disarms the scissors",
   [["    if (scissorsMode) setScissorsMode(false);\n    if (pendingShape) cancelShapeTool();\n    pathEditId = null; pathSel = null;     // anchor handles would sit under the brush",
     "    if (pendingShape) cancelShapeTool();\n    pathEditId = null; pathSel = null;     // anchor handles would sit under the brush"]]],
  ["pro", "the pen no longer disarms the scissors",
   [["    if (scissorsMode) setScissorsMode(false);\n    if (pendingShape) cancelShapeTool();\n    // Anchor handles would sit under the pixels the pen wants to click.",
     "    if (pendingShape) cancelShapeTool();\n    // Anchor handles would sit under the pixels the pen wants to click."]]],
  ["pro", "the shape builder no longer disarms the scissors",
   [["    if (scissorsMode) setScissorsMode(false);\n    if (!sbBuild()) return;",
     "    if (!sbBuild()) return;"]]],
  ["pro", "the scissors no longer disarms the eraser, so both stay armed",
   [["    if (eraserMode) setEraserMode(false);\n    if (sbMode) setShapeBuilderMode(false);\n    if (pendingShape) cancelShapeTool();\n  }\n  scissorsMode = on;",
     "    if (sbMode) setShapeBuilderMode(false);\n    if (pendingShape) cancelShapeTool();\n  }\n  scissorsMode = on;"]]],

  /* --- the routing: perfect and unreachable (rule 7) --- */
  ["pro", "the connector ports no longer stand down in scissors mode",
   [["&& !penMode && !scissorsMode){", "&& !penMode){"]]],
  ["pro", "the pointerdown branch is gone, so the tool arms and does nothing",
   [["  if (scissorsMode){\n    /* One click IS the whole gesture", "  if (false){\n    /* One click IS the whole gesture"]]],
  ["pro", "Escape no longer leaves the tool",
   [["      setScissorsMode(false); scisHover = null; renderOverlay(); return;",
     "      scisHover = null; renderOverlay(); return;"]]],
  ["pro", "V no longer resets the scissors",
   [["if (sbMode) setShapeBuilderMode(false); if (scissorsMode) setScissorsMode(false); }",
     "if (sbMode) setShapeBuilderMode(false); }"]]],
  ["pro", "the toolbar button loses its onclick",
   [["$(\"#scissorsBtn\").onclick = () => setScissorsMode(!scissorsMode);", ""]]],
  ["pro", "the shortcut is unshifted, colliding with the S already in the build",
   [["  else if (!meta && e.shiftKey && e.key.toLowerCase()===\"s\"){ setScissorsMode(!scissorsMode); e.preventDefault(); }",
     "  else if (!meta && e.key.toLowerCase()===\"s\"){ setScissorsMode(!scissorsMode); e.preventDefault(); }"]]],

  /* --- the commit --- */
  /* WIDENED. The obvious anchor — the undoStack.push line alone — matches
     applyKnife's as well and came back SKIP, which is not a pass (rule 38).
     Carried onto the following line, which belongs to applyScissors alone. */
  ["pro", "the cut is two undo steps, so one Ctrl+Z half-undoes it",
   [["  undoStack.push(snapshot); if (undoStack.length > 120) undoStack.shift();\n  redoStack.length = 0; updateHistBtns();\n  state.shapes.splice(state.shapes.indexOf(s), 1, ...out);",
     "  undoStack.push(snapshot); undoStack.push(snapshot); if (undoStack.length > 120) undoStack.shift();\n  redoStack.length = 0; updateHistBtns();\n  state.shapes.splice(state.shapes.indexOf(s), 1, ...out);"]]],
  ["pro", "applyScissors never settles the selection",
   [["  sel = new Set(out.map(o => o.id));", "  "]]],
  ["pro", "applyScissors cuts EVERY subpath, not the one that was clicked",
   [["    const runs = i === hit.sub\n      ? knSplitSubpath(host, sp, null, [{ seg: hit.seg, t: hit.t }])\n      : null;",
     "    const runs = knSplitSubpath(host, sp, null, [{ seg: hit.seg, t: hit.t }]);"]]],
];

function run(target, name, reps){
  let out = proSrc;
  for (const [from, to] of reps){
    /* Rule 14: a non-unique anchor patches the FIRST match, which may be
       thousands of lines from the code the sabotage means to break. */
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

/* Green baseline AND suite identity. The assertion count is not
   belt-and-braces: a cloned runner still pointing at the suite it was cloned
   from reports every sabotage as survived. */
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
requireGreenBaseline(SUITE, 24);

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

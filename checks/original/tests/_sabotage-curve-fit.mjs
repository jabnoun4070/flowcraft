/* Sabotage sweep for curve-fit.test.mjs — the corner default and the fitter.
 *
 * Cloned from _sabotage-pixel-verbs.mjs: two-file form, temp dir via
 * FC_PRO / FC_VEC, gated on a single SUITE plus an assertion count, so the
 * working tree is never mutated and a runner still pointed at the suite it
 * was cloned from cannot report a clean sweep.
 *
 * A run that cannot finish counts as CAUGHT, never as survived (rule 26).
 * A SKIP is not a pass.
 *
 * NOTE ON WHAT IS AND IS NOT SWEPT. The fitter is OPT-IN and known broken on
 * two of three fixtures, and the suite pins that state deliberately. So the
 * sabotages below fall into two kinds and they are labelled: those on the
 * CORNER DEFAULT, which is shipping and must be defended, and those on the
 * fitter's own machinery, which are here so that the next session's work on
 * it starts from a sweep that already scores.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fccf-");

const SUITE = "curve-fit.test.mjs";

/* The canary breaks the corner default outright — if this survives, nothing
   below reached the code. */
const CANARY = ["vec", "CANARY — the corner default never reaches the emitter",
  [["    const cornerCos = opts.cornerCos != null ? opts.cornerCos : FIT_CORNER_COS;",
    "    const cornerCos = opts.cornerCos != null ? opts.cornerCos : null;"]]];

const S = [
  /* ---- the corner default: SHIPPING, and the whole of the measured win ---- */
  ["vec", "the corner default goes back to undefined",
   [["    const cornerCos = opts.cornerCos != null ? opts.cornerCos : FIT_CORNER_COS;",
     "    const cornerCos = opts.cornerCos;"]]],
  ["vec", "a caller's own cornerCos is ignored in favour of the default",
   [["    const cornerCos = opts.cornerCos != null ? opts.cornerCos : FIT_CORNER_COS;",
     "    const cornerCos = FIT_CORNER_COS;"]]],
  ["vec", "the corner threshold is loosened until nothing is a corner",
   [["  var FIT_CORNER_COS = Math.cos(60 * Math.PI / 180);",
     "  var FIT_CORNER_COS = Math.cos(179 * Math.PI / 180);"]]],
  ["vec", "the corner threshold is tightened until everything is a corner",
   [["  var FIT_CORNER_COS = Math.cos(60 * Math.PI / 180);",
     "  var FIT_CORNER_COS = Math.cos(1 * Math.PI / 180);"]]],
  ["vec", "the default is applied to the unsmoothed route as well",
   [["    return { loops, d: loopsToPathD(loops, !!opts.smooth, cornerCos) };",
     "    return { loops, d: loopsToPathD(loops, true, cornerCos) };"]]],

  /* ---- the opt-in flag: the fitter must not become the default by accident ---- */
  ["vec", "the fitter becomes the default",
   [["    if (opts.smooth && opts.fitter === \"schneider\") {",
     "    if (opts.smooth && opts.fitter !== \"catmull\") {"]]],
  ["vec", "the fitter takes the unsmoothed route too",
   [["    if (opts.smooth && opts.fitter === \"schneider\") {",
     "    if (opts.fitter === \"schneider\") {"]]],

  /* ---- the fitter's own machinery ---- */
  ["vec", "the corner turn is measured between adjacent points, not over an arc",
   [["      const turn = fitArcTurn(pts, i, FIT_CORNER_ARC);",
     "      const turn = fitArcTurn(pts, i, 0);"]]],
  ["vec", "corner placement stops being floored at the staircase amplitude",
   [["    const idx = rdpKeepIdx(pts, Math.max(eps, FIT_PLACE_EPS));",
     "    const idx = rdpKeepIdx(pts, eps);"]]],
  ["vec", "a straight run is emitted as a bowed cubic anyway",
   [["      if (fitIsStraight(run, tol)) { out.push({ line: true, s: run[0], p: run[run.length - 1] }); continue; }",
     "      "]]],
  ["vec", "the contour starts at lp[0] again instead of the first run's start",
   [["      const first = segs[0].line ? segs[0].s : segs[0][0];",
     "      const first = segs[0].line ? lp[0] : segs[0][0];"]]],
  ["vec", "a line segment stops carrying the start its contour opens on",
   [["{ out.push({ line: true, s: run[0], p: run[run.length - 1] }); continue; }",
     "{ out.push({ line: true, s: run[run.length - 1], p: run[run.length - 1] }); continue; }"]]],
  ["vec", "everything is emitted as a straight run",
   [["  function fitIsStraight(run, tol) {", "  function fitIsStraight(run, tol) { return true;"]]],
  ["vec", "the no-corner fallback goes, so a blob emits nothing",
   [["      const h = Math.floor(n / 2), r1 = [], r2 = [];", "      const h = 0, r1 = [], r2 = [];"]]],
  ["vec", "the error bound is never checked, so one cubic per run is enough",
   [["    if (m.err <= tol) return [C];\n    /* Reparameterising", "    return [C];\n    /* Reparameterising"]]],
  ["vec", "the recursion cap comes back at 24",
   [["    if (depth > pts.length + 8) return [C];", "    if (depth > 24) return [C];"]]],
  ["vec", "the degenerate-handle fallback is dropped",
   [["    if (!(a > 1e-6) || !(b > 1e-6) || a > chord * 3 || b > chord * 3) a = b = chord / 3;", "    "]]],
  ["vec", "reparameterisation is skipped",
   [["      for (let k = 0; k < 4; k++) {\n        u = fitReparam(pts, u, C);", "      for (let k = 0; k < 0; k++) {\n        u = fitReparam(pts, u, C);"]]],
  ["vec", "rdpKeepIdx keeps everything",
   [["      if (dmax > eps && idx > -1) { keep[idx] = true; stack.push([a, idx], [idx, b]); }\n    }\n    const out = [];\n    for (let i = 0; i < n; i++) if (keep[i]) out.push(i);",
     "      if (idx > -1) { keep[idx] = true; stack.push([a, idx], [idx, b]); }\n    }\n    const out = [];\n    for (let i = 0; i < n; i++) if (keep[i]) out.push(i);"]]],
  ["vec", "the fitted anchors stop being reported as loops",
   [["      loops.push(anchors);", "      loops.push([]);"]]],
  ["vec", "a fitted contour never closes",
   [["      parts.push(d + \" Z\");", "      parts.push(d);"]]],
  ["vec", "rdp itself is quietly rewired to the fitter's placement",
   [["  function rdp(pts, eps) {", "  function rdp(pts, eps) { eps = eps * 4;"]]],

  /* ---- the real call site ---- */
  ["pro", "Trace to vector builds a shape and drops it",
   [["  state.shapes.splice(at, 0, ns);\n  /* The selection SURVIVES.", "  /* The selection SURVIVES."]]],
  ["pro", "Trace to vector stops smoothing, so it emits the ants' polyline",
   [["    { eps: FCVectorize.edgeSimplifyEps(pixSel.mw, src.w), smooth: true, minArea: 0 });",
     "    { eps: FCVectorize.edgeSimplifyEps(pixSel.mw, src.w), smooth: false, minArea: 0 });"]]],
  /* Widened: `pushHistory();\n  const at = vecInsertAt(state.shapes, src);` is
     byte-identical in pixSelExtract and matched 2x — rule 41, an anchor that
     starts matching TWICE because new code correctly reuses an existing
     shape. Anchored on the maskEdges call above it, which is this function's
     alone, and the pushHistory removal carried through. */
  ["pro", "Trace to vector skips its undo step",
   [["  const box = vecPlacement(src, { width: pixSel.mw, height: pixSel.mh });\n  pushHistory();",
     "  const box = vecPlacement(src, { width: pixSel.mw, height: pixSel.mh });"]]],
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
requireGreenBaseline(SUITE, 29);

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

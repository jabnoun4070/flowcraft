/* Sabotage sweep for radial-hub.test.mjs — N+66.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fchub-");
const SUITE = "radial-hub.test.mjs";

/* The reported fault, put straight back: the pivot goes to the bounding box. */
/* RE-ANCHORED IN N+72b. The single-shape branch now calls `onShape`, which
   supports against the geometry rather than mapping the frame — so the old
   two-line anchor no longer matches and the canary SKIPPED, which is not a
   pass. Same fault, same landmark, current text. */
const CANARY = ["CANARY — the pivot goes back to the axis-aligned bounding box",
  [['  const p = list.length === 1\n    ? onShape(list[0])\n    : radialAnchorPoint(shapesBBox(list) || { x:0, y:0, w:0, h:0 }, k);',
    '  const p = radialAnchorPoint(shapesBBox(list) || { x:0, y:0, w:0, h:0 }, k);']]];

const S = [
  /* --- N+72b: the anchor is a point on the GEOMETRY, not on the frame --- */
  ["the pivot goes back to the frame anchor",
   [["    ? onShape(list[0])", "    ? pL2W(list[0], fx, fy)"]]],
  ["the support point is the NEAREST vertex, not the furthest",
   [["      if (d > best + 1e-9){ best = d; sx = p.x; sy = p.y; n = 1; }",
     "      if (d < best - 1e-9 || best === -Infinity){ best = d; sx = p.x; sy = p.y; n = 1; }"]]],
  ["tied extremities are not averaged, so a rectangle's edge anchor slides to a corner",
   [["      else if (d > best - 1e-9){ sx += p.x; sy += p.y; n++; }\n", ""]]],
  ["the anchor direction ignores the frame, so a flat box mistakes which way ne points",
   [["    const dx = ux * (s.w || 1), dy = uy * (s.h || 1), L = Math.hypot(dx, dy) || 1;",
     "    const dx = ux, dy = uy, L = Math.hypot(dx, dy) || 1;"]]],
  ["the CENTRE anchor is supported too, so it drifts to the centroid",
   [["    if (!ux && !uy) return pL2W(s, fx, fy);        // the centre supports nothing\n", ""]]],
  ["the tie window is so wide every vertex counts as an extremity",
   [["      else if (d > best - 1e-9){ sx += p.x; sy += p.y; n++; }",
     "      else if (d > best - 1e9){ sx += p.x; sy += p.y; n++; }"]]],

  /* --- the pivot --- */
  /* RE-ANCHORED IN N+72b. Both landed inside `radialPivot`, which now supports
     against the geometry, so both SKIPPED — and a skip is not a pass. Same two
     faults, current text: the rotation is applied by `pL2W`, which `onShape`
     calls on the way out, and the anchor pair is still read one line up. */
  ["the pivot ignores the shape's rotation",
   [['    return n ? pL2W(s, sx / n, sy / n) : pL2W(s, fx, fy);',
     '    return n ? { x: s.x + (sx/n)*s.w, y: s.y + (sy/n)*s.h } : pL2W(s, fx, fy);']]],
  ["the anchor's two axes are swapped",
   [['  const [fx, fy] = RADIAL_ANCHORS[k];\n  /* THE ANCHOR IS A POINT ON THE GEOMETRY',
     '  const [fy, fx] = RADIAL_ANCHORS[k];\n  /* THE ANCHOR IS A POINT ON THE GEOMETRY']]],
  ["every anchor collapses to the centre",
   [['  const k = RADIAL_ANCHORS[o && o.anchor] ? o.anchor : "center";',
     '  const k = "center";']]],
  ["the nudge stops composing",
   [['  return { x: p.x + ((o && o.px) || 0), y: p.y + ((o && o.py) || 0) };',
     '  return { x: p.x, y: p.y };']]],
  ["a MULTI-shape selection starts using the first shape's frame instead of the box",
   [['  const p = list.length === 1', '  const p = list.length >= 1']]],
  ["the commit and the ghosts drift apart again",
   [['  const pivot = radialPivot([s], radialOpts);',
     '  const pivot = radialAnchorPoint(shapesBBox([s]) || { x:s.x, y:s.y, w:s.w, h:s.h }, radialOpts.anchor);']]],

  /* --- the weld --- */
  ["the weld is skipped entirely",
   [['  const cutPolys = weldOpenEnds(rawCutPolys);', '  const cutPolys = rawCutPolys;']]],
  ["the tolerance is dropped to nothing",
   [['const SB_WELD_TOL = 0.25;', 'const SB_WELD_TOL = 0.0000001;']]],
  ["the tolerance is opened wide enough to drag real geometry together",
   [['const SB_WELD_TOL = 0.25;', 'const SB_WELD_TOL = 40;']]],
  ["the weld snaps INTERIOR points as well as ends",
   [['    for (const idx of [0, P.length - 1]){', '    for (let idx = 0; idx < P.length; idx++){']]],
  ["only one end of each cutter is welded",
   [['    for (const idx of [0, P.length - 1]){', '    for (const idx of [0]){']]],
  ["the cluster keeps its first point instead of the centre of what joined it",
   [['  for (const c of clusters){ c.x = c.sx / c.n; c.y = c.sy / c.n; }', '  ;']]],
  ["the weld returns the polylines it was handed, mutated or not",
   [['  const out = list.map(P => P.map(q => [q[0], q[1]]));', '  const out = list;']]],

  /* --- the wording --- */
  ["the refusal goes back to blaming overlap",
   [['      : cutPolys.length\n        ? "The strokes cross but don\'t close a region — a stroke that stops in mid-air divides nothing. Outline stroke (Ctrl+Alt+O) turns them into shapes first"\n        : "These shapes don\'t overlap — there are no regions to pick");',
     '      : "These shapes don\'t overlap — there are no regions to pick");']]],
  ["the cutter branch fires even when there were no cutters",
   [['      : cutPolys.length\n        ? "The strokes cross', '      : true\n        ? "The strokes cross']]],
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
requireGreenBaseline(SUITE, 21);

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

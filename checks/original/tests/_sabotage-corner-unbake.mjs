/* Sabotage sweep for path-corner-unbake.test.mjs.
   Baseline red = the run counts as nothing (rule 35); a run that cannot finish
   counts as CAUGHT (rule 26); a surviving canary means the sweep never reached
   its subject and the whole run is meaningless. */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const cwd = new URL(".", import.meta.url).pathname;
const proPath = new URL("../flowcraft-pro.html", import.meta.url).pathname;
const src = readFileSync(proPath, "utf8");
/* ONE name, used by the baseline AND by every sabotage run.

   It was two, and they diverged twice in one session: this runner was cloned
   and only the baseline call got renamed, so the baseline checked THIS suite
   while every sabotage ran the suite it was cloned from. Sabotages that could
   not possibly affect that suite came back "survived", and once the canary
   came back survived too — which reads as a broken canary and was really a
   broken runner. A constant cannot diverge from itself. */
const SUITE = "path-corner-unbake.test.mjs";
const dir = mkdtempSync(tmpdir() + "/fcunb-");

/* The suite reads flowcraft-pro.html by relative URL, so the patched copy has
   to take its place and be put back afterwards. Anything that throws between
   here and the restore would leave a sabotaged page on disk, so the restore is
   in a finally. */
const backup = dir + "/flowcraft-pro.html.orig";
copyFileSync(proPath, backup);

function requireGreenBaseline(suite){
  try {
    const r = execFileSync("node", [suite], { cwd, encoding: "utf8", timeout: 120000 });
    if (!/ 0 failed$/.test(r.trim().split("\n").pop())){
      console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
    }
  } catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
}
requireGreenBaseline(SUITE);

const CANARY = ["CANARY — un-baking never reports a change",
  [["function unbakeCornerRuns(sh){", "function unbakeCornerRuns(sh){ if (1) return false;"]]];

/* ONE UNLISTED NO-OP (rule 27, measured before dismissing): swapping the apex's
   IN[run.a]/OUT[run.b] for OUT[run.a]/IN[run.b] gives bit-identical apexes on
   every fixture, because a run begins and ends at smooth anchors where arrival
   and departure agree. Not listed, because a sabotage that cannot change the
   output would be recorded as a hole in the tests when it is a property of the
   geometry. */
const S = [
  ["runs are found but no apex is ever built",
   [["function cornerRunApex(sp, run, W, H){", "function cornerRunApex(sp, run, W, H){ if (1) return null;"]]],
  ["the ellipse guard is removed, so a smooth blob becomes a polygon",
   [["  const start = curving.findIndex(v => !v);      // begin on a straight segment\n  if (start < 0) return [];",
     "  const start = Math.max(0, curving.findIndex(v => !v));"]]],
  ["the minimum turn drops, so every wobble becomes a corner",
   [["const CORNER_RUN_MIN_TURN = 30 * Math.PI/180;", "const CORNER_RUN_MIN_TURN = 1 * Math.PI/180;"]]],
  ["the minimum turn rises past a right angle, so nothing qualifies",
   [["const CORNER_RUN_MIN_TURN = 30 * Math.PI/180;", "const CORNER_RUN_MIN_TURN = 120 * Math.PI/180;"]]],
  ["a straight run counts as curving, so the runs never end",
   [["const CORNER_RUN_MIN_SEG = 3 * Math.PI/180;", "const CORNER_RUN_MIN_SEG = 0;"]]],
  ["angles are measured in normalised space, not pixels",
   [["  for (let i = 0; i < n; i++) P.push([p[i].x * W, p[i].y * H]);",
     "  for (let i = 0; i < n; i++) P.push([p[i].x, p[i].y]);"]]],
  ["arrival and departure are averaged into one direction per anchor",
   [["    IN.push([ix/il, iy/il]); OUT.push([ox/ol, oy/ol]);",
     "    const bx = ix/il + ox/ol, by = iy/il + oy/ol, bl = Math.hypot(bx,by) || 1e-9;\n    IN.push([bx/bl, by/bl]); OUT.push([bx/bl, by/bl]);"]]],
  ["curvature is read at anchors instead of along segments",
   [["  for (let i = 0; i < n; i++) turn.push(signedTurn(OUT[i], IN[(i+1)%n]));",
     "  for (let i = 0; i < n; i++) turn.push(signedTurn(IN[i], OUT[i]));"]]],
  ["the apex is placed at the run's start instead of the tangent crossing",
   [["  const V = [A[0] + u[0]*t, A[1] + u[1]*t];", "  const V = [A[0], A[1]];"]]],
  ["the radius is the true circular radius, not the trim distance",
   [["  return { V, r: (t + tb) / 2 };", "  return { V, r: (t + tb) / 2 * Math.tan(Math.PI/8) };"]]],
  ["the unequal-tangent guard is dropped, so any run gets an apex",
   [["  if (!(tb > 0) || Math.abs(t - tb) > Math.max(t, tb) * 0.5) return null;", ""]]],
  ["the tangent-length guard is loosened until an ellipse passes",
   [["  if (!(tb > 0) || Math.abs(t - tb) > Math.max(t, tb) * 0.5) return null;",
     "  if (!(tb > 0)) return null;"]]],
  ["corners[] is built against the OLD anchor indices",
   [["  sh.subpaths[k] = { ...sp, pts };\n  sh.corners[k] = corners;",
     "  sh.corners[k] = corners.concat(corners);\n  sh.subpaths[k] = { ...sp, pts };"]]],
  ["unbakeCornerRuns replaces the whole map, losing the other contours' corners",
   [["  sh.corners[k] = corners;", "  sh.corners = { [k]: corners };"]]],
  ["only the run's interior is dropped, so its ends survive as anchors",
   [["    for (let s = 0; s <= run.len; s++) drop.add((run.a + s) % n);",
     "    for (let s = 1; s < run.len; s++) drop.add((run.a + s) % n);"]]],
  ["the recovered corners are stored sharp instead of round",
   [["      corners.push({ s: \"round\", r: hit.ap.r });", "      corners.push({ s: \"none\", r: 0 });"]]],
  ["the apex is nudged, so the redrawn outline drifts off the original",
   [["  return { V, r: (t + tb) / 2 };", "  return { V: [V[0] + 6, V[1]], r: (t + tb) / 2 };"]]],
  ["the recovered radius is scaled, so the arcs no longer match",
   [["  return { V, r: (t + tb) / 2 };", "  return { V, r: (t + tb) / 2 * 0.7 };"]]],
  ["open subpaths are un-baked too",
   [["  if (!sp.closed || n < 4) return [];", "  if (n < 4) return [];"]]],
];

function applyAndRun(name, reps){
  let out = src;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  writeFileSync(proPath, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd, encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

let caught = 0, skipped = 0, failCode = 0;
try {
  const canary = applyAndRun(CANARY[0], CANARY[1]);
  if (!canary || !canary.red){
    /* NOT process.exit here. This runner restores the page in a `finally`,
       and `process.exit` terminates immediately WITHOUT running it — so an
       aborted sweep left the SABOTAGED page on disk and the next suite run
       measured it. That happened, and it read as the fix having silently
       stopped working. Throw, let the finally restore, and set the code. */
    console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
    failCode = 3;
    throw new Error("canary survived");
  }
  console.log("canary ok — sabotages do reach the code\n");

  for (const [name, reps] of S){
    const res = applyAndRun(name, reps);
    if (!res){ skipped++; continue; }
    console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
    if (res.red) caught++;
  }
} catch (e) {
  if (!failCode) throw e;
} finally {
  copyFileSync(backup, proPath);
}
if (failCode) process.exit(failCode);
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

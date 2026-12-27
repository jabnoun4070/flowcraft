/* Sabotage sweep for corner-multi-drag.test.mjs — N+51.
 * Two-file form cloned from _sabotage-grow-frame.mjs. Gated on a green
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
const dir = mkdtempSync(tmpdir() + "/fcmulti-");

const SUITE = "corner-multi-drag.test.mjs";

/* The single-handle drag itself, as the canary: the group is ignored and only
   the grabbed corner moves. If this survives, nothing here reaches the drag. */
const CANARY = ["pro", "CANARY — only the grabbed handle moves, as before the feature",
  [["  for (const t of targets){\n    const pts = t.pts, n = pts.length, i = t.i;",
    "  for (const t of [targets[0]]){\n    const pts = t.pts, n = pts.length, i = t.i;"]]];

const S = [
  ["pro", "the group is ignored and only the grabbed handle moves",
   [["  for (const t of targets){\n    const pts = t.pts, n = pts.length, i = t.i;",
     "  for (const t of [targets[0]]){\n    const pts = t.pts, n = pts.length, i = t.i;"]]],
  ["pro", "every target is clamped against the GRABBED corner's edges",
   [["    const pts = t.pts, n = pts.length, i = t.i;",
     "    const pts = targets[0].pts, n = pts.length, i = t.i;"]]],
  ["pro", "the clamp goes, so a small corner takes a radius longer than its side",
   [["    let r = Math.min(want, eLen((i-1+n)%n)/2, eLen(i)/2);", "    let r = want;"]]],
  ["pro", "the group takes a shared DELTA rather than the dragged radius",
   [["    let r = Math.min(want, eLen((i-1+n)%n)/2, eLen(i)/2);",
     "    let r = Math.min(want + (c0 => 0)(), eLen((i-1+n)%n)/2, eLen(i)/2) * (t === targets[0] ? 1 : 0.5);"]]],
  ["pro", "every target writes to the grabbed handle's contour",
   [["    const cs = cornersEnsure(sh, t.spi, n);", "    const cs = cornersEnsure(sh, targets[0].spi, n);"]]],
  ["pro", "every target writes to the grabbed handle's anchor index",
   [["    const c = cs[i] || (cs[i] = { s:\"none\", r:0 });",
     "    const c = cs[targets[0].i] || (cs[targets[0].i] = { s:\"none\", r:0 });"]]],
  ["pro", "dragging back to zero leaves the group rounded",
   [["    if (r === 0) c.s = \"none\";", "    "]]],
  ["pro", "dragging out from sharp no longer implies round",
   [["    if (r > 0 && (!c.s || c.s === \"none\")) c.s = \"round\";", "    "]]],
  ["pro", "a drag on an unselected handle drags the whole group anyway",
   [["  if (!cornerSelHas(sh, spi, i))\n    return [{ spi, i, pts: cornerPointsOf(sh, spi) }];", "  if (false) return null;"]]],
  ["pro", "a drag on a SELECTED handle still moves only that one",
   [["  if (!cornerSelHas(sh, spi, i))", "  if (true)"]]],
  ["pro", "the targets all carry the grabbed contour's points",
   [["    out.push({ spi: sp, i: ai, pts: cornerPointsOf(sh, sp) });",
     "    out.push({ spi: sp, i: ai, pts: cornerPointsOf(sh, spi) });"]]],
  ["pro", "the selection is not keyed by shape, so it follows to the next one",
   [["  return !!sh && cornerSel.id === sh.id && cornerSel.keys.has(cornerSelKey(spi, i));",
     "  return !!sh && cornerSel.keys.has(cornerSelKey(spi, i));"]]],
  ["pro", "picking a handle on a new shape keeps the old shape's set",
   [["  if (cornerSel.id !== sh.id) cornerSel = { id: sh.id, keys: new Set() };",
     "  cornerSel.id = sh.id;"]]],
  ["pro", "the key drops the contour, so two contours share one anchor index",
   [['function cornerSelKey(spi, i){ return spi + ":" + i; }',
     'function cornerSelKey(spi, i){ return "" + i; }']]],
  ["pro", "toggling the same handle twice leaves it selected",
   [["  if (cornerSel.keys.has(k)) cornerSel.keys.delete(k); else cornerSel.keys.add(k);",
     "  cornerSel.keys.add(k);"]]],
  ["pro", "shift+click drags instead of picking",
   [["    if (e.shiftKey){ cornerSelToggle(s, spi, i); renderOverlay(); return; }", "    "]]],
  ["pro", "the drag context is built for one handle again",
   [["targets: cornerDragTargets(s, spi, i),", "targets: [{ spi, i, pts: cornerPointsOf(s, spi) }],"]]],
  ["pro", "a picked handle is drawn like every other one",
   [['stroke="${picked ? "#171A21" : "#3D6BFF"}"', 'stroke="#3D6BFF"']]],
  ["pro", "the handle group outlives the tool that made it",
   [["  cornerToolOn = !cornerToolOn;\n  // The handle group belongs to a session with the tool, not to the document.\n  cornerSelClear();",
     "  cornerToolOn = !cornerToolOn;"]]],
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

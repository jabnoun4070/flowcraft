/* Sabotage sweep for snap9-hover.test.mjs.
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
const SUITE = "snap9-hover.test.mjs";
const dir = mkdtempSync(tmpdir() + "/fcs9-");

/* The suite reads flowcraft-pro.html by relative URL, so the patched copy has
   to take its place and be put back afterwards. Anything that throws between
   here and the restore would leave a sabotaged page on disk, so the restore is
   in a finally. */
const backup = dir + "/flowcraft-pro.html.orig";
copyFileSync(proPath, backup);

/* Green baseline AND suite identity. The second half is not belt-and-braces:
   this runner was cloned from the unbake sweep and its first draft still
   EXECUTED that suite. Every sabotage "survived" at 16 assertions, and the
   canary went red anyway, because breaking `pathCornerOK` reddens both suites.
   A canary proves the patch reaches the code; it does not prove it reaches the
   code the assertions are about. */
function requireGreenBaseline(suite, minAssertions){
  let r;
  try {
    r = execFileSync("node", [suite], { cwd, encoding: "utf8", timeout: 120000 });
  } catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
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
requireGreenBaseline(SUITE, 5);

const CANARY = ["CANARY — nothing is ever hovered",
  [["function hoverTargetId(target){", "function hoverTargetId(target){ if (1) return null;"]]];

const S = [
  ["snap handles stop counting as their shape, as when reported",
   [["  if (d.s9id) return +d.s9id;", ""]]],
  ["a handle reports its OWN id instead of the shape it belongs to",
   [["  if (d.s9id) return +d.s9id;", "  if (d.s9id) return +d.id;"]]],
  ["the shape body stops reporting its shape",
   [["  if (g) return +g.dataset.id;", ""]]],
  ["ports and edges stop reporting their shape",
   [["  if (d.port || d.edge) return +d.id;", ""]]],
  ["empty canvas claims a shape",
   [["  if (d.s9id) return +d.s9id;\n  return null;", "  if (d.s9id) return +d.s9id;\n  return 0;"]]],
  ["the west handle anchors y to an edge instead of the centre",
   [['  if (axis === "x") return anchor.includes("w") ? -1 : anchor.includes("e") ? 1 : 0;\n  return anchor.includes("n") ? -1 : anchor.includes("s") ? 1 : 0;',
     '  if (axis === "x") return anchor.includes("w") ? -1 : anchor.includes("e") ? 1 : 0;\n  return anchor.includes("s") ? 1 : -1;']]],
  ["the handle point is taken from the wrong end of the box",
   [["  const ax = snap9Axis(anchor, \"x\"), ay = snap9Axis(anchor, \"y\");\n  return { x: box.w * (ax + 1) / 2, y: box.h * (ay + 1) / 2 };",
     "  const ax = snap9Axis(anchor, \"x\"), ay = snap9Axis(anchor, \"y\");\n  return { x: box.w * (1 - ax) / 2, y: box.h * (ay + 1) / 2 };"]]],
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
  console.log("canary ok — sabotages do reach the code");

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

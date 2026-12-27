/* Sabotage sweep for corner-budget.test.mjs.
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
const SUITE = "corner-budget.test.mjs";
const dir = mkdtempSync(tmpdir() + "/fccb-");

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
requireGreenBaseline(SUITE, 9);

const CANARY = ["CANARY — no corner is ever cut",
  [["function pathCornerCut(sp, i, W, H, r, style, rPrev, rNext){",
    "function pathCornerCut(sp, i, W, H, r, style, rPrev, rNext){ if (1) return null;"]]];

/* TWO UNLISTED NO-OPS (rule 27, measured over 144 corner configurations before
   dismissing, not assumed):

   1. Clamping `cornerShare`'s granted branch to L is unreachable — `want +
      rival <= L` with `rival >= 0` already gives `want <= L`. The clamp has
      been removed rather than left to look like a safety net.
   2. Removing `cornerDemandAt`'s open-endpoint line changes nothing, because
      `pathCornerOK` refuses those anchors one line later. It STAYS, as a
      statement of the rule where the demand is decided, and is recorded here
      so the next sweep does not read it as a gap in the assertions.

   Both are properties of the code, not holes in the tests. */
const S = [
  ["the old half-the-shorter-side clamp comes back",
   [["  const t = Math.min(cornerShare(r, rPrev === undefined ? r : rPrev, lin),\n                     cornerShare(r, rNext === undefined ? r : rNext, lout));",
     "  const t = Math.min(r, lin/2, lout/2);"]]],
  ["neighbours are ignored, so every corner asks only for itself",
   [["  const t = Math.min(cornerShare(r, rPrev === undefined ? r : rPrev, lin),\n                     cornerShare(r, rNext === undefined ? r : rNext, lout));",
     "  const t = Math.min(cornerShare(r, 0, lin), cornerShare(r, 0, lout));"]]],
  ["a missing neighbour defaults to 0 instead of this corner's own demand",
   [["  const t = Math.min(cornerShare(r, rPrev === undefined ? r : rPrev, lin),\n                     cornerShare(r, rNext === undefined ? r : rNext, lout));",
     "  const t = Math.min(cornerShare(r, rPrev || 0, lin), cornerShare(r, rNext || 0, lout));"]]],
  ["the over-subscribed split is even instead of proportional",
   [["  return (want + rival <= L) ? want : L * want / (want + rival);",
     "  return (want + rival <= L) ? Math.min(want, L) : L / 2;"]]],
  ["the budget is never applied, so demands are always granted in full",
   [["  return (want + rival <= L) ? want : L * want / (want + rival);",
     "  return Math.min(want, L);"]]],
  ["pathFillet halves the already-budgeted trim again",
   [["  const t = budgeted !== undefined ? Math.min(budgeted, ul, vl)\n                                   : Math.min(r, ul/2, vl/2);",
     "  const t = Math.min(r, ul/2, vl/2);"]]],
  ["pathD stops passing the neighbours it looked up",
   [["        const f = pathCornerCut(sp, i, s.w, s.h, +c.r, c.s,\n                                cornerDemandAt(cs, sp, wrap(i - 1)),\n                                cornerDemandAt(cs, sp, wrap(i + 1)));",
     "        const f = pathCornerCut(sp, i, s.w, s.h, +c.r, c.s);"]]],
  ["pathD swaps the previous and next neighbours",
   [["                                cornerDemandAt(cs, sp, wrap(i - 1)),\n                                cornerDemandAt(cs, sp, wrap(i + 1)));",
     "                                cornerDemandAt(cs, sp, wrap(i + 1)),\n                                cornerDemandAt(cs, sp, wrap(i - 1)));"]]],
  ["a sharp neighbour still reserves edge",
   [["  const c = cs && cs[i];\n  if (!c || !c.s || c.s === \"none\" || !(+c.r > 0)) return 0;",
     "  const c = cs && cs[i];\n  if (!c) return 0;\n  if (!(+c.r > 0)) return +c.r || 12;"]]],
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

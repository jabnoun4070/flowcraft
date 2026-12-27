/* Sabotage sweep for path-corner-tool.test.mjs.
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
const SUITE = "path-corner-tool.test.mjs";
const dir = mkdtempSync(tmpdir() + "/fcct-");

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
requireGreenBaseline(SUITE, 20);

const CANARY = ["CANARY — no anchor is ever a corner",
  [["function pathCornerOK(sp, i){", "function pathCornerOK(sp, i){ if (1) return false;"]]];

/* TWO UNLISTED NO-OPS (rule 27, measured before dismissing, not assumed):

   1. Swapping the open fallback's `Math.max((x1-x0) * (y1-y0), 0)` for the raw
      product changes nothing: a bounding box cannot have negative extent.
   2. Deleting `pathD`'s own endpoint guard changes nothing, now that
      `pathCornerOK` refuses open endpoints one line earlier — measured, the
      sabotage leaves output identical on every fixture. The guard STAYS as
      defence at the point of emission, the same argument N+33 used for sealing
      the export at four points rather than one, and it is recorded here so the
      next sweep does not read it as a hole in the tests.

   Both are properties of the code rather than gaps in the assertions. */
const S = [
  ["open contours are skipped again, as before the fix",
   [["  if (best >= 0) return best;", "  return best;"]]],
  ["open contours are ranked ALONGSIDE closed ones, not after them",
   [["  if (best >= 0) return best;", ""]]],
  ["the endpoint guard goes, so an open path's ends claim corners",
   [["  if (!sp.closed && (i === 0 || i === n - 1)) return false;\n  const t = cornerTangents(sp, i);",
     "  const t = cornerTangents(sp, i);"]]],
  ["the endpoint guard covers only the first anchor",
   [["  if (!sp.closed && (i === 0 || i === n - 1)) return false;", "  if (!sp.closed && i === 0) return false;"]]],
  ["the turn threshold rises so far that real corners read as straight",
   [["  return cross > 0.02 || dot < 0;", "  return cross > 0.9 || dot < 0;"]]],
  ["the turn threshold drops to zero, so collinear anchors are corners",
   [["  return cross > 0.02 || dot < 0;", "  return cross >= 0 || dot < 0;"]]],
  ["the open fallback ranks by point count instead of size",
   [["    const A = Math.max((x1-x0) * (y1-y0), 0) || sp.pts.length * 1e-9;", "    const A = sp.pts.length;"]]],
  ["two-point contours are offered corners they cannot have",
   [["    if (sp.closed || !sp.pts || sp.pts.length < 3) return;", "    if (sp.closed || !sp.pts || sp.pts.length < 2) return;"]]],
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

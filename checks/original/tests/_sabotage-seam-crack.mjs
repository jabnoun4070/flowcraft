/* Sabotage sweep for seam-crack.test.mjs — N+72.
 *
 * Two-file form, like the knife-corner sweep it was cloned from: the seam fix
 * reads `crossing`, which the ENGINE sets, and acts on it in the PAGE, so a
 * sweep that could reach only one of them would report half the change as
 * untested.
 *
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 *
 * NOTE ON ANCHORS: the engine is INLINED verbatim into the page, so every line
 * of flowcraft-boolean.js also appears in flowcraft-pro.html. Engine sabotages
 * therefore patch the ENGINE file, where the anchor is unique; page sabotages
 * must never anchor on engine text. The uniqueness check below enforces it.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL  = new URL("../flowcraft-pro.html", import.meta.url);
const boolURL = new URL("../flowcraft-boolean.js", import.meta.url);
const proSrc  = readFileSync(proURL, "utf8");
const boolSrc = readFileSync(boolURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fckc-");

const SUITE = "seam-crack.test.mjs";

/* The canary is the fix itself, removed: the simplifier judges each region
   again and the reported cracks come straight back. If this survives, nothing
   in this file reaches the code under test.

   POLARITY (rule 68): this build is the N+71 one, which takes 3 and 8 spokes to
   ZERO and 5 and 12 to 1,008 and 2,148 — so the suite must go red on the SWEEP
   across spoke counts, not on the 8-spoke test, and it does. A canary that only
   watched 8 spokes would report a clean build. */
const CANARY = ["pro", "CANARY — the simplifier judges each region, not each chain",
  [["    const simp0 = closed ? chainSimplify(r) : rdp(r, tol);",
    "    const simp0 = closed ? rdp(r.concat([r[0]]), tol).slice(0, -1) : rdp(r, tol);"]]];

const S = [
  ["pro", "the chain is not oriented canonically, so the two sides can disagree",
   [["        const rev = B[0] < A[0] || (B[0] === A[0] && B[1] < A[1]);",
     "        const rev = false;"]]],
  ["pro", "a chain hands on its last point, so the join is kept twice",
   [["        for (let i = 0; i < kept.length - 1; i++) out.push(kept[i]);",
     "        for (let i = 0; i < kept.length; i++) out.push(kept[i]);"]]],
  ["pro", "a ring with one crossing is chained anyway, on a chain of itself",
   [["      if (cuts.length < 2) return rdp(ring.concat([ring[0]]), tol).slice(0, -1);",
     "      if (cuts.length < 1) return rdp(ring.concat([ring[0]]), tol).slice(0, -1);"]]],
  ["pro", "a straddled run swallows a crossing again, and moves it",
   [["  const linked = i => short(i) && !at(i).crossing && !at(i+1).crossing;",
     "  const linked = i => short(i);"]]],
  ["pro", "the run stops at its own crossing but still swallows the next",
   [["  const linked = i => short(i) && !at(i).crossing && !at(i+1).crossing;",
     "  const linked = i => short(i) && !at(i).crossing;"]]],
];


function run(target, name, reps){
  let outPro = proSrc, outBool = boolSrc;
  for (const [from, to] of reps){
    /* Rule 14: a non-unique anchor patches the FIRST match, which may be
       thousands of lines from the code the sabotage means to break. Rule 41:
       the worst case is an anchor that starts matching TWICE — and the inlined
       engine makes that the DEFAULT for any engine text used as a page anchor. */
    const base = target === "pro" ? outPro : outBool;
    const n = base.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    if (target === "pro") outPro = base.replace(from, to);
    else outBool = base.replace(from, to);
  }
  const proPath = dir + "/pro.html", boolPath = dir + "/boolean.js";
  writeFileSync(proPath, outPro);
  writeFileSync(boolPath, outBool);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_BOOL: boolPath },
        encoding: "utf8", timeout: 120000 });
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
requireGreenBaseline(SUITE, 11);

/* The sweep must also prove that a patched build is REACHING the suite at all:
   the suite reads FC_PRO and FC_BOOL, and a runner that forgot either would
   test the pristine tree and report every sabotage as survived. */
const canary = run(CANARY[0], CANARY[1], CANARY[2]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [target, name, reps] of S){
  const res = run(target, name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", `[${target}]`, name, "|", res.why);
  if (res.red) caught++; else survivors.push(`[${target}] ${name}`);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

/* Sabotage sweep for bg-selection.test.mjs — Wave 7 slice 2.
   Baseline red = the run counts as nothing (rule 35); a run that cannot finish
   counts as CAUGHT (rule 26); a surviving canary means the sweep never reached
   its subject and the whole run is meaningless. */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const cwd = new URL(".", import.meta.url).pathname;
const proPath = new URL("../flowcraft-pro.html", import.meta.url).pathname;
const src = readFileSync(proPath, "utf8");
/* ONE name, used by the baseline AND by every sabotage run. It was two once,
   they diverged twice in one session, and both times the sweep reported a
   clean run having measured a different suite. A constant cannot diverge from
   itself. */
const SUITE = "bg-selection.test.mjs";
const dir = mkdtempSync(tmpdir() + "/fcbs-");

const backup = dir + "/flowcraft-pro.html.orig";
copyFileSync(proPath, backup);

/* Green baseline AND suite identity. The assertion count is not
   belt-and-braces: a cloned runner that still executes the suite it was cloned
   from reports every sabotage as survived, and the canary can go red anyway if
   the two suites happen to share a subject. */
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
requireGreenBaseline(SUITE, 12);

const CANARY = ["CANARY — Apply does nothing at all",
  [["function bgrApply(){", "function bgrApply(){ if (1) return;"]]];

const S = [
  /* ---- which pixels ---- */
  ["the selection is the background rather than the subject",
   [['  return FCVectorize.maskOf({ data, width: W, height: H }, { source: "alpha" });',
     '  return FCVectorize.maskOf({ data, width: W, height: H }, { source: "alpha", invert: true });']]],
  ["the selection reads luma instead of alpha",
   [['  return FCVectorize.maskOf({ data, width: W, height: H }, { source: "alpha" });',
     '  return FCVectorize.maskOf({ data, width: W, height: H }, { source: "luma" });']]],
  ["the edge is cut at the first non-zero alpha instead of at half",
   [['  return FCVectorize.maskOf({ data, width: W, height: H }, { source: "alpha" });',
     '  return FCVectorize.maskOf({ data, width: W, height: H }, { source: "alpha", threshold: 0.01 });']]],

  /* ---- what Preview keeps ---- */
  ["Preview stops keeping the mask, so Apply has nothing to select",
   [["                      mask: bgrSubjectMask(res.data, cv.width, cv.height),\n                      width: cv.width, height: cv.height };",
     "                    };"]]],
  ["Preview reports the mask grid with its width and height swapped",
   [["                      mask: bgrSubjectMask(res.data, cv.width, cv.height),\n                      width: cv.width, height: cv.height };",
     "                      mask: bgrSubjectMask(res.data, cv.width, cv.height),\n                      width: cv.height, height: cv.width };"]]],

  /* ---- what Apply does ----
     These three anchors are deliberately three lines deep. `mskApply` carries
     BYTE-IDENTICAL copies of both the guard and the branch — the mask tracer
     states the same rule for the same reason — so the one-line forms matched
     twice and the runner skipped all three. A skip is not a pass.
     `const out = bgrOut();` is the nearest line that belongs to this function
     alone. */
  ["the Result option is ignored, so Apply always replaces the pixels",
   [['  const out = bgrOut();\n  if (!out){ toast("Couldn\'t read the Result option — nothing was changed"); return; }\n  if (out === "select"){',
     '  const out = bgrOut();\n  if (!out){ toast("Couldn\'t read the Result option — nothing was changed"); return; }\n  if (false){']]],
  ["the Result option is ignored, so Apply always selects and never commits",
   [['  const out = bgrOut();\n  if (!out){ toast("Couldn\'t read the Result option — nothing was changed"); return; }\n  if (out === "select"){',
     '  const out = bgrOut();\n  if (!out){ toast("Couldn\'t read the Result option — nothing was changed"); return; }\n  if (true){']]],
  ["an unreadable Result option falls through to replacing the pixels",
   [['  const out = bgrOut();\n  if (!out){ toast("Couldn\'t read the Result option — nothing was changed"); return; }',
     '  const out = bgrOut();\n  if (!out){ toast("Couldn\'t read the Result option — nothing was changed"); }']]],
  ["selecting also pushes an undo step",
   [['    const ps = setPixSel(s, res.mask, res.width, res.height, "Background");',
     '    pushHistory();\n    const ps = setPixSel(s, res.mask, res.width, res.height, "Background");']]],
  ["selecting also commits the pixels",
   [['    const ps = setPixSel(s, res.mask, res.width, res.height, "Background");',
     '    s.href = res.href;\n    const ps = setPixSel(s, res.mask, res.width, res.height, "Background");']]],
  ["Apply selects a stale preview after the settings moved",
   [["  const res = bgrCached(bgrState, bgrResultSig(bgrValues(), bgrState)) || runBgRemove();",
     "  const res = bgrState.result || runBgRemove();"]]],

  /* ---- the default ---- */
  ["the Apply button promises the destructive outcome the default does not take",
   [['<button class="primary" id="bgrApply" disabled>Select on the image</button>',
     '<button class="primary" id="bgrApply" disabled>Replace the image</button>']]],
  ["the dialog opens on the destructive option",
   [['<input type="radio" name="bgrOut" value="select" checked>',
     '<input type="radio" name="bgrOut" value="select">'],
    ['<input type="radio" name="bgrOut" value="replace">',
     '<input type="radio" name="bgrOut" value="replace" checked>']]],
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
    /* NOT process.exit — this runner restores the page in a `finally`, and
       exit skips it, leaving a sabotaged page on disk for the next run to
       measure. Throw, let the finally restore, set the code. */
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

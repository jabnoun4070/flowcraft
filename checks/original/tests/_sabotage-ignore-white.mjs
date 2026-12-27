/* Sabotage sweep for ignore-white.test.mjs.
 *
 * Two targets, because the feature is split: `vec` patches the connectivity
 * rule in flowcraft-vectorize.js, `pro` patches the checkbox and the option
 * forwarding in flowcraft-pro.html. A sabotage aimed at the wrong file lands on
 * nothing and reports a hole that is not there.
 *
 * Writes to a temp dir and points the suite at it with FC_PRO / FC_VEC, so the
 * working tree is never mutated and no `finally` has to put it back.
 *
 * A run that cannot finish — a hang or a top-level throw — counts as CAUGHT,
 * never as survived (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fciw-");

/* ONE name, used by the baseline AND every run. Two copies diverged twice in
   one session and both times the sweep reported a clean run on a suite it was
   not testing. */
const SUITE = "ignore-white.test.mjs";

const CANARY = ["vec", "CANARY — Ignore white does nothing at all",
  [["    if (opts.ignoreWhite) {\n      const near = new Uint8Array(palette.length);",
    "    if (false) {\n      const near = new Uint8Array(palette.length);"]]];

const S = [
  /* ---- the connectivity rule itself ---- */
  ["vec", "the drop goes back to being by colour everywhere",
   [["      let drop = white;\n      if (!opts.ignoreWhiteEverywhere) {",
     "      let drop = white;\n      if (false) {"]]],
  ["vec", "connectivity is inverted, so only the ENCLOSED white is dropped",
   [["          if (white[i] && touchesEdge[labels[i]]) drop[i] = 1;",
     "          if (white[i] && !touchesEdge[labels[i]]) drop[i] = 1;"]]],
  ["vec", "every white region is dropped regardless of whether it reaches the frame",
   [["          if (white[i] && touchesEdge[labels[i]]) drop[i] = 1;",
     "          if (white[i]) drop[i] = 1;"]]],
  ["vec", "the everywhere option is ignored and connectivity always applies",
   [["      if (!opts.ignoreWhiteEverywhere) {", "      if (true) {"]]],

  /* ---- what counts as near-white ---- */
  ["vec", "the near-white cutoff is so low that mid greys are treated as background",
   [["      for (let i = 0; i < palette.length; i++) if (LUMA255(palette[i]) >= 246) near[i] = 1;",
     "      for (let i = 0; i < palette.length; i++) if (LUMA255(palette[i]) >= 120) near[i] = 1;"]]],
  ["vec", "nothing is ever near-white, so the feature does nothing",
   [["      for (let i = 0; i < palette.length; i++) if (LUMA255(palette[i]) >= 246) near[i] = 1;",
     "      for (let i = 0; i < palette.length; i++) if (LUMA255(palette[i]) > 255) near[i] = 1;"]]],

  /* ---- the guard ---- */
  ["vec", "an all-white image is allowed to trace to nothing",
   [["      let kept = 0;\n      for (let i = 0; i < indices.length; i++) if (indices[i] >= 0 && !drop[i]) { kept++; break; }\n      if (kept) for",
     "      let kept = 1;\n      for"]]],

  /* ---- the dialog ---- */
  ["pro", "the everywhere box is ticked by default",
   [['<input type="checkbox" id="vecWhiteEverywhere">',
     '<input type="checkbox" id="vecWhiteEverywhere" checked>']]],
  ["pro", "the option is never forwarded to the engine",
   [["    ignoreWhiteEverywhere: !!extra.whiteEverywhere,", "    ignoreWhiteEverywhere: false,"]]],
  ["pro", "the option is forwarded inverted",
   [["    ignoreWhiteEverywhere: !!extra.whiteEverywhere,", "    ignoreWhiteEverywhere: !extra.whiteEverywhere,"]]],
  ["pro", "vecOpts stops reading the checkbox",
   [['                        whiteEverywhere: $("#vecWhiteEverywhere").checked });',
     '                        whiteEverywhere: false });']]],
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
requireGreenBaseline(SUITE, 10);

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

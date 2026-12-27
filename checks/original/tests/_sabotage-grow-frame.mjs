/* Sabotage sweep for grow-frame.test.mjs — N+49.
 * Two-file form, temp dir via FC_PRO / FC_VEC, gated on a single SUITE plus an
 * assertion count. A run that cannot finish counts as CAUGHT (rule 26).
 * A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fcgrow-");

const SUITE = "grow-frame.test.mjs";

const CANARY = ["vec", "CANARY — the grid is never padded, as before the fix",
  [["      if (opts.grow > 0 && g > 0) {", "      if (false) {"]]];

const S = [
  ["vec", "the grid is never padded, so the expansion is clipped again",
   [["      if (opts.grow > 0 && g > 0) {", "      if (false) {"]]],
  ["vec", "CONTRACTING pads too, moving a result that needed no room",
   [["      if (opts.grow > 0 && g > 0) {", "      if (g > 0) {"]]],
  ["vec", "the pad is half what was asked for, so a big expansion still clips",
   [["        const PW = W + g*2, PH = H + g*2;", "        const PW = W + g, PH = H + g;"]]],
  ["vec", "the mask is copied into the padded grid without the offset",
   [["            if (mask[y*W + x]) pad[(y+g)*PW + (x+g)] = 1;", "            if (mask[y*W + x]) pad[y*PW + x] = 1;"]]],
  ["vec", "the padded grid is not carried forward, so tracing reads the old one",
   [["        mask = grown; W = PW; H = PH; padOff = g;", "        mask = grown; padOff = g;"]]],
  ["vec", "the offset is not recorded, so the path is never shifted back",
   [["        mask = grown; W = PW; H = PH; padOff = g;", "        mask = grown; W = PW; H = PH;"]]],
  ["vec", "the path is not shifted back into image coordinates",
   [["      d = shiftPathD(d, -padOff, -padOff);", "      "]]],
  ["vec", "the path is shifted the wrong way",
   [["      d = shiftPathD(d, -padOff, -padOff);", "      d = shiftPathD(d, padOff, padOff);"]]],
  ["vec", "the mask is handed back PADDED, so a selection reaches outside the image",
   [["      mask = crop; W = iw; H = ih;", "      W = iw; H = ih;"]]],
  ["vec", "the crop reads the padded mask without the offset",
   [["          if (mask[(y + padOff) * W + (x + padOff)]) crop[y * iw + x] = 1;",
     "          if (mask[y * W + x]) crop[y * iw + x] = 1;"]]],
  ["vec", "coverage is left measured against the padded grid",
   [["      covered = countMask(mask);\n    }\n    return { width: W", "    }\n    return { width: W"]]],
  ["vec", "shiftPathD moves x and y with the same delta regardless of position",
   [["      const v = +m + (k++ % 2 === 0 ? dx : dy);", "      const v = +m + dx;"]]],
  ["vec", "shiftPathD accepts an arc it cannot shift correctly",
   [["    if (/[AaQqSsTtHhVv]/.test(d))", "    if (false)"]]],
  ["pro", "pixSelGrow pads like the tracer, breaking maskBBox and cropToMask",
   [["  const out = FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, n);",
     "  const out = FCVectorize.maskTrace ? FCVectorize.growMask(pixSel.mask, pixSel.mw + 2, pixSel.mh, n) : null;"]]],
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

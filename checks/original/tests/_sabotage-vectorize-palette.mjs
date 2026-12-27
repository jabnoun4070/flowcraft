/* Sabotage sweep for the palette-merging half of vectorize.test.mjs.
   A run that cannot finish counts as CAUGHT (rule 26); a run whose baseline is
   already red counts as nothing at all (rule 35). */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const cwd = new URL(".", import.meta.url).pathname;
const src = readFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcvp-");
const target = dir + "/flowcraft-vectorize.js";

async function requireGreenBaseline(suite){
  try {
    const r = execFileSync("node", [suite], { cwd, encoding: "utf8", timeout: 120000 });
    if (!/ 0 failed$/.test(r.trim().split("\n").pop())){
      console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
    }
  } catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
}
await requireGreenBaseline("vectorize.test.mjs");

/* ---- Canary --------------------------------------------------------------
   A sabotage that MUST be caught, checked before the real ones. It proves the
   plumbing works: that the patched file is what the suite actually loads.

   This exists because a sweep once reported 0/10 — which read as ten holes in
   the tests and was really one hole in the runner: the suite `require`d the
   original module and never saw the patched copy at all. A sweep that cannot
   reach its subject reports every sabotage as survived, and a sweep whose
   baseline is red reports every one as caught. Both look like data. */
const CANARY = ["CANARY — merging returns nothing at all",
  [["    return out;\n  }\n\n  /* opts: { mergeBelow }", "    return [];\n  }\n\n  /* opts: { mergeBelow }"]]];

/* ONE UNLISTED NO-OP (rule 27, measured before dismissing): removing the
   `below <= 0` half of the early return changes nothing, because `bd >= below`
   is true for every distance when `below` is 0 and the loop breaks on its
   first pass. Verified by running both. The early return is kept because it
   states the intent and saves counting populations for nothing. */
const S = [
  ["merging is switched off entirely",
   [["    const merged = mergePalette(cents, samples, opts_mergeBelow);", "    const merged = cents.map(c => c.slice());"]]],
  ["the threshold is far too small to fold anything",
   [["  const PALETTE_MERGE_BELOW = 12;", "  const PALETTE_MERGE_BELOW = 1;"]]],
  ["the threshold is so large it eats real colours",
   [["  const PALETTE_MERGE_BELOW = 12;", "  const PALETTE_MERGE_BELOW = 90;"]]],
  ["distance stops being luma-weighted",
   [["    return Math.sqrt(0.30 * (a[0]-b[0])**2 + 0.59 * (a[1]-b[1])**2 + 0.11 * (a[2]-b[2])**2);",
     "    return Math.abs(a[0]-b[0]);"]]],
  ["merging runs one sweep instead of closest-pair-first",
   [["      let bi = -1, bj = -1, bd = Infinity;\n      for (let i = 0; i < out.length; i++)\n        for (let j = i + 1; j < out.length; j++){\n          const d = paletteDist(out[i], out[j]);\n          if (d < bd){ bd = d; bi = i; bj = j; }\n        }",
     "      let bi = -1, bj = -1, bd = Infinity;\n      outer: for (let i = 0; i < out.length; i++)\n        for (let j = i + 1; j < out.length; j++){\n          const d = paletteDist(out[i], out[j]);\n          if (d < below){ bd = d; bi = i; bj = j; break outer; }\n        }"]]],
  ["the merge is an unweighted midpoint",
   [["      const wi = w[bi] || 1, wj = w[bj] || 1, tot = wi + wj;", "      const wi = 1, wj = 1, tot = 2;"]]],
  ["merging can collapse a palette to one colour",
   [["    while (out.length > 2){", "    while (out.length > 1){"]]],
  ["populations are never counted, so every merge is unweighted",
   [["    for (const p of samples || []){\n      let bi = 0, bd = Infinity;\n      for (let c = 0; c < cents.length; c++){ const d = sq(p, cents[c]); if (d < bd){ bd = d; bi = c; } }\n      pop[bi]++;\n    }", ""]]],
  ["a lone centroid is discarded",
   [["    if (below <= 0 || cents.length < 2) return cents.map(c => c.slice());", "    if (below <= 0) return cents.map(c => c.slice());\n    if (cents.length < 2) return [];"]]],
  /* The forwarding path. This is the one the suite could not see until N+35:
     `trace` dropped the options and every merge test went through `quantize`
     directly, so the whole sweep above stayed green while the app ran on
     defaults. Two sabotages, because there are two ways to lose the option —
     never send it, or never read it. */
  ["trace stops forwarding its options to quantize",
   [["    return quantize(img, opts.colors || 8, opts.sampleStep, opts);",
     "    return quantize(img, opts.colors || 8, opts.sampleStep);"]]],
  ["quantize ignores the mergeBelow it was handed",
   [["    const opts_mergeBelow = (opts && opts.mergeBelow != null) ? opts.mergeBelow : undefined;",
     "    const opts_mergeBelow = undefined;"]]],
];

function applyAndRun(name, reps){
  let out = src, ok = true;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  writeFileSync(target, out);
  try {
    const r = execFileSync("node", ["vectorize.test.mjs"],
      { cwd, env: { ...process.env, FC_VEC: target }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

const canary = applyAndRun(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  console.error("Every result below would be meaningless. Fix the runner, not the tests.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code\n");

let caught = 0, skipped = 0;
for (const [name, reps] of S){
  const res = applyAndRun(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++;
}
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

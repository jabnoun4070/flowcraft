/* Sabotage sweep for width-profile-fix.test.mjs — N+63.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcwp-");
const SUITE = "width-profile-fix.test.mjs";

/* The reported fold, put back: the raw inward offset is kept as it comes. */
const CANARY = ["CANARY — the inward offset is kept unresolved",
  [['      const res = inner.length >= 3 ? resolveInwardOffset(P, inner, nearHalf)\n                                    : { crossed:false, rings:[] };',
    '      const res = { crossed:false, rings: inner.length >= 3 ? [inner] : [] };']]];

const S = [
  /* --- the oval preset --- */
  ["the oval goes back to equal-t sampling",
   [['    const B = Math.PI * i / 12;\n    return { t: (1 - Math.cos(B))/2, w: Math.max(0.04, Math.sin(B)) };',
     '    const t = i/12;\n    return { t, w: Math.max(0.04, Math.sqrt(Math.max(0, 1 - Math.pow(2*t - 1, 2)))) };']]],
  ["the oval is sampled at equal angle but plotted against the wrong width",
   [['return { t: (1 - Math.cos(B))/2, w: Math.max(0.04, Math.sin(B)) };',
     'return { t: (1 - Math.cos(B))/2, w: Math.max(0.04, Math.cos(B/2)) };']]],
  ["the oval loses half its stops",
   [['  oval: Array.from({ length: 13 }, (_, i) => {\n    const B = Math.PI * i / 12;',
     '  oval: Array.from({ length: 7 }, (_, i) => {\n    const B = Math.PI * i / 6;']]],
  ["the oval is allowed to reach exactly zero",
   [['w: Math.max(0.04, Math.sin(B)) };', 'w: Math.sin(B) };']]],

  /* --- the varying distance --- */
  ["the resolver ignores a function and treats every point the same",
   [['  const distAt = varying ? q => Math.abs(dist(q)) : () => Math.abs(dist);',
     '  const distAt = () => target;']]],
  ["the resolver reads the deepest point as the sliver floor no matter what",
   [['  const target = varying\n    ? raw.reduce((m, q) => Math.max(m, Math.abs(dist(q))), 0)\n    : Math.abs(dist);',
     '  const target = varying ? 0 : Math.abs(dist);']]],
  ["a function distance is rejected outright",
   [['  const varying = typeof dist === "function";', '  const varying = false;']]],

  /* --- the erosion depth --- */
  ["the erosion depth is taken at the FIRST point of the path, not the nearest",
   [['        let best = Infinity, bt = 0;\n        for (let i = 0; i < P.length; i++){\n          const dx = q[0]-P[i][0], dy = q[1]-P[i][1], d = dx*dx + dy*dy;\n          if (d < best){ best = d; bt = T[i]; }\n        }\n        return half(bt);',
     '        return half(T[0]);']]],
  ["the erosion depth is the deepest anywhere, which eats the narrow sections",
   [['        return half(bt);\n      };', '        return maxHalf;\n      };']]],

  /* --- the guards --- */
  /* These three anchors matched TWICE: the guard block is deliberately the same
     shape as `strokeOutlineRings`'s, so each line exists in both builders. Rule
     38 — widen onto `nearHalf`, which only the variable one has. */
  ["a resolved ring is dropped even when the resolver kept something",
   [['resolveInwardOffset(P, inner, nearHalf)\n                                    : { crossed:false, rings:[] };\n      const keepInner = res.crossed\n        ? res.rings.length > 0',
     'resolveInwardOffset(P, inner, nearHalf)\n                                    : { crossed:false, rings:[] };\n      const keepInner = res.crossed\n        ? false']]],
  ["the collapse heuristics are applied even after resolving",
   [['nearHalf)\n                                    : { crossed:false, rings:[] };\n      const keepInner = res.crossed\n        ? res.rings.length > 0\n        : res.rings.length > 0',
     'nearHalf)\n                                    : { crossed:false, rings:[] };\n      const keepInner = res.rings.length > 0']]],
  ["offsetRebounded is asked about the SHALLOWEST the profile goes",
   [['          && !offsetRebounded(P, -maxHalf*dir);',
     '          && !offsetRebounded(P, -T.reduce((m, u) => Math.min(m, half(u)), Infinity)*dir);']]],
  ["the resolved rings keep their winding, so the hole is not a hole",
   [['          && !offsetRebounded(P, -maxHalf*dir);\n      if (keepInner) for (const r of res.rings) rings.push(r.slice().reverse());',
     '          && !offsetRebounded(P, -maxHalf*dir);\n      if (keepInner) for (const r of res.rings) rings.push(r);']]],

  /* --- the open ends --- */
  ["an open outline is squared off again",
   [['        rings.push(left\n          .concat(capArc(P[n-1], P[n-2], left[left.length-1], right[right.length-1], half(1)))\n          .concat(right.slice().reverse())\n          .concat(capArc(P[0], P[1], right[0], left[0], half(0))));',
     '        rings.push(left.concat(right.slice().reverse()));']]],
  ["both caps take the NOMINAL half width instead of the local one",
   [['          .concat(capArc(P[n-1], P[n-2], left[left.length-1], right[right.length-1], half(1)))',
     '          .concat(capArc(P[n-1], P[n-2], left[left.length-1], right[right.length-1], hw))']]],
  ["only one end gets a cap",
   [['          .concat(capArc(P[0], P[1], right[0], left[0], half(0))));', '          );']]],
];

function run(name, reps){
  let out = proSrc;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const proPath = dir + "/pro.html";
  writeFileSync(proPath, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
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

const canary = run(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [name, reps] of S){
  const res = run(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++; else survivors.push(name);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

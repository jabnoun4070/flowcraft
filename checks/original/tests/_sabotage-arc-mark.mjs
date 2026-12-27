/* Sabotage sweep for arc-mark.test.mjs — N+69.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 * Sabotages both files: the mark is set in pro and honoured in the engine.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const boolSrc = readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcarc-");
const SUITE = "arc-mark.test.mjs";

/* The reported state, put straight back: nothing declares itself an arc. */
const CANARY = ["pro", "CANARY — capArc stops marking its points",
  [['    q.arc = true;\n    pts.push(q);', '    pts.push(q);']]];

const S = [
  /* --- setting the mark --- */
  ["pro", "the mark is dropped crossing from local to world space",
   [['    const out = [p.x, p.y];\n    if (q.arc) out.arc = true;\n    return out;',
     '    return [p.x, p.y];']]],
  ["pro", "the mark is set on EVERY point, not just the arc's",
   [['  return rings.map(R => R.map(q => {\n    const p = pL2W(s, q[0]/w, q[1]/h);',
     '  return rings.map(R => R.map(q => {\n    q.arc = true;\n    const p = pL2W(s, q[0]/w, q[1]/h);']]],

  /* --- carrying it --- */
  ["bool", "the arrangement stops copying the mark onto its nodes",
   [['      if (src && src.arc) nodes[i].arc = true;', '      ;']]],
  ["bool", "the arrangement marks every node it makes",
   [['      if (src && src.arc) nodes[i].arc = true;', '      nodes[i].arc = true;']]],
  ["bool", "the source point is no longer handed to nodeOf",
   [['      let prev = nodeOf(A[0], A[1], A);', '      let prev = nodeOf(A[0], A[1]);']]],

  /* --- honouring it --- */
  ["bool", "fitHandles goes back to judging a marked point by its turn angle",
   [['      if (dot < cosLimit && !p.arc) continue;           // sharp corner → leave it sharp',
     '      if (dot < cosLimit) continue;                     // sharp corner → leave it sharp']]],
  ["bool", "the mark smooths EVERYTHING, so a square loses its corners",
   [['      if (dot < cosLimit && !p.arc) continue;           // sharp corner → leave it sharp',
     '      if (false) continue;                              // sharp corner → leave it sharp']]],
  ["bool", "a CROSSING stops beating the mark, so boolean joins round off",
   [['      if (p.crossing) continue;\n      /* `arc` is set where the geometry KNOWS',
     '      if (p.crossing && !p.arc) continue;\n      /* `arc` is set where the geometry KNOWS']]],
  ["bool", "a marked point is called smooth but gets no handles",
   [['      out[i].hi = { x: -tx * li / 3, y: -ty * li / 3 };\n      out[i].ho = { x: tx * lo / 3, y: ty * lo / 3 };\n      out[i].sm = true;',
     '      if (!p.arc){ out[i].hi = { x: -tx * li / 3, y: -ty * li / 3 };\n      out[i].ho = { x: tx * lo / 3, y: ty * lo / 3 }; }\n      out[i].sm = true;']]],
  ["bool", "rdp stops returning the original objects, so the mark dies in simplification",
   [['    return P.filter((_, i) => keep[i]);',
     '    return P.filter((_, i) => keep[i]).map(q => [q[0], q[1]]);']]],
  /* `ring.push(nodes[u]);` appears twice — the face walk and the merge walk —
     so the bare string matched 2x and went SKIP, which is not a pass (rule 38).
     Anchored on the line following each, which differs. */
  ["bool", "mergeFaces copies its nodes, so nothing reaches the output",
   [['        ring.push(nodes[u]);\n        prev = u; u = v;',
     '        ring.push([nodes[u][0], nodes[u][1]]);\n        prev = u; u = v;']]],
  ["bool", "the FACE walk copies its nodes, so a face loses the mark",
   [['          ring.push(nodes[u]);\n          eids.push([u, v]);',
     '          ring.push([nodes[u][0], nodes[u][1]]);\n          eids.push([u, v]);']]],
];

function run(name, reps){
  let outPro = proSrc, outBool = boolSrc;
  for (const [file, from, to] of reps){
    const src = file === "bool" ? outBool : outPro;
    const n = src.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    if (file === "bool") outBool = src.replace(from, to); else outPro = src.replace(from, to);
  }
  const proPath = dir + "/pro.html", boolPath = dir + "/bool.js";
  writeFileSync(proPath, outPro); writeFileSync(boolPath, outBool);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_BOOL: boolPath },
        encoding: "utf8", timeout: 180000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 240000 }); }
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
requireGreenBaseline(SUITE, 8);

/* Both files are sabotaged, so both have to be reachable: a run that only ever
   swapped `pro` would report every engine sabotage as caught by accident. */
const canary = run(CANARY[1], [[CANARY[0], ...CANARY[2][0]]]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);
const boolCanary = run("CANARY — the ENGINE file is reachable too",
  [["bool", "  function fitHandles(ring, opts) {", "  function fitHandles(ring, opts) { if (1) return ring.map(p => ({ x: p[0], y: p[1], hi: null, ho: null }));"]]);
if (!boolCanary || !boolCanary.red){
  console.error("ENGINE CANARY SURVIVED — flowcraft-boolean.js is not being swapped.");
  process.exit(3);
}
console.log("engine canary ok |", boolCanary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [file, name, reps] of S){
  const res = run(name, reps.map(r => [file, ...r]));
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", `[${file}]`, "—", name, "|", res.why);
  if (res.red) caught++; else survivors.push(`[${file}] ${name}`);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

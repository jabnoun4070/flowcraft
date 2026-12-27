/* Sabotage sweep for the contour-closure (saddle) half of vectorize.test.mjs.
   A run that cannot finish counts as CAUGHT (rule 26); a run whose baseline is
   already red counts as nothing at all (rule 35); a run whose canary survives
   never reached its subject and counts as nothing either. */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const cwd = new URL(".", import.meta.url).pathname;
const src = readFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcsad-");
const target = dir + "/flowcraft-vectorize.js";

async function requireGreenBaseline(suite){
  try {
    const r = execFileSync("node", [suite], { cwd, encoding: "utf8", timeout: 180000 });
    if (!/ 0 failed$/.test(r.trim().split("\n").pop())){
      console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
    }
  } catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
}
await requireGreenBaseline("vectorize.test.mjs");

const CANARY = ["CANARY — contours return nothing at all",
  [["    // stitch directed edges into loops\n    const loops = [];",
    "    // stitch directed edges into loops\n    const loops = []; if (1) return loops;"]]];

/* The sabotages that matter here are the ones that put the saddle pairing back
   the way it was, one case at a time, because the whole point of this suite is
   that the two cases are independent and a fixture using only one reports the
   other as fine. */
/* TWO UNLISTED NO-OPS, both measured before being dismissed rather than
   chased (rule 27):

   1. `if (nk === start) { break; }` in the stitcher is DEAD. The walk already
      leaves through the `!list || !list.length` guard one line above it,
      because the start vertex's only outgoing edge was consumed by the outer
      loop before the walk began. Sabotaging it to `if (false)` changes nothing,
      and so does reordering it above the `list.pop()` — which was the first
      theory for this whole fault and was wrong. It is left in place because it
      states the terminating condition; a later change that gives a vertex a
      second outgoing edge would need it.

   2. Lowering `loop.length >= 4` to `>= 2` changes nothing on any fixture here.
      With the winding consistent, the stitcher does not produce 2- and 3-point
      stubs at all, so the guard has nothing to discard. It earns its place
      only if the winding breaks again, which is what the rest of this sweep is
      for. */
const S = [
  ["case 5's second segment is reversed again, the original fault",
   [["          case 5: link(Wm, N); link(E, S); break;   // ambiguous — see above",
     "          case 5: link(Wm, N); link(S, E); break;"]]],
  ["case 5's first segment is reversed instead",
   [["          case 5: link(Wm, N); link(E, S); break;   // ambiguous — see above",
     "          case 5: link(N, Wm); link(E, S); break;"]]],
  ["case 5 is switched to the other valid reading but wound wrongly",
   [["          case 5: link(Wm, N); link(E, S); break;   // ambiguous — see above",
     "          case 5: link(N, E); link(S, Wm); break;"]]],
  ["case 5 emits only one of its two segments",
   [["          case 5: link(Wm, N); link(E, S); break;   // ambiguous — see above",
     "          case 5: link(Wm, N); break;"]]],
  ["case 5 is dropped entirely",
   [["          case 5: link(Wm, N); link(E, S); break;   // ambiguous — see above",
     "          case 5: break;"]]],
  ["case 10 is reversed, the same fault on the other diagonal",
   [["          case 10: link(N, E); link(S, Wm); break;   // ambiguous",
     "          case 10: link(E, N); link(S, Wm); break;"]]],
  ["case 10 emits only one of its two segments",
   [["          case 10: link(N, E); link(S, Wm); break;   // ambiguous",
     "          case 10: link(N, E); break;"]]],
  ["case 10 is dropped entirely",
   [["          case 10: link(N, E); link(S, Wm); break;   // ambiguous",
     "          case 10: break;"]]],
  ["an unambiguous case is wound the other way",
   [["          case 4: link(E, N); break;", "          case 4: link(N, E); break;"]]],
  ["the corner lattice misses the first row and column",
   [["    for (let y = -1; y < H; y++) {\n      for (let x = -1; x < W; x++) {",
     "    for (let y = 0; y < H; y++) {\n      for (let x = 0; x < W; x++) {"]]],
];

function applyAndRun(name, reps){
  let out = src;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  writeFileSync(target, out);
  try {
    const r = execFileSync("node", ["vectorize.test.mjs"],
      { cwd, env: { ...process.env, FC_VEC: target }, encoding: "utf8", timeout: 120000 });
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

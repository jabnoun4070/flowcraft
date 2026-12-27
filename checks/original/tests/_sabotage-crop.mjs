/* Sabotage sweep for crop.test.mjs — N+70.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fccrop-");
const SUITE = "crop.test.mjs";

/* The whole point of the command: every result wears the TOP shape's colour,
   which is what Intersect already did and why Crop had to exist. */
const CANARY = ["CANARY — every cropped shape takes the top shape's style",
  [['    const ns = ringsToPathShape(rings, s);       // ITS OWN style, not the top shape\'s',
    '    const ns = ringsToPathShape(rings, top);']]];

const S = [
  /* --- what survives --- */
  ["the crop shape is kept instead of consumed",
   [['  const gone = new Set([top.id, ...dropped.map(s => s.id)]);',
     '  const gone = new Set([...dropped.map(s => s.id)]);']]],
  ["a shape that misses the frame is left whole instead of deleted",
   [['    if (!rings || !rings.length){ dropped.push(s); continue; }',
     '    if (!rings || !rings.length){ continue; }']]],
  ["everything is deleted, kept or not",
   [['  const gone = new Set([top.id, ...dropped.map(s => s.id)]);',
     '  const gone = new Set([top.id, ...dropped.map(s => s.id), ...survivors.map(s => s.id)]);']]],
  ["the crop keeps the whole shape rather than the overlap",
   [['    rings: combineRingSets([[k.rs], [cropRings]], "intersect"),',
     '    rings: combineRingSets([[k.rs], [cropRings]], "union"),']]],
  ["the two operands are flattened into one, so a shape cancels against the frame",
   [['    rings: combineRingSets([[k.rs], [cropRings]], "intersect"),',
     '    rings: combineRingSets([[k.rs, cropRings]], "intersect"),']]],
  ["the TOP shape is taken from the bottom of the z-order",
   [['  const top = ordered[ordered.length - 1];', '  const top = ordered[0];']]],
  ["the shape being cropped loses its id, so connectors detach",
   [['    ns.id = s.id; ns.text = s.text; ns.grp = s.grp;   // id keeps connectors attached',
     '    ns.text = s.text; ns.grp = s.grp;']]],
  ["the selection afterwards is left as it was, including the deleted frame",
   [['  sel = new Set(survivors.map(s => s.id)); selConn = null; pathEditId = null;',
     '  selConn = null; pathEditId = null;']]],

  /* Only one sabotage here, not three. A per-contour filter beside this was
     tried and removed: `ringsToPathShape` already drops a contour that
     simplified below three points, so both extra sabotages were unreachable
     and survived by construction (rule 42). */
  ["an empty result is kept as a husk instead of dropped",
   [['    if (!(ns.subpaths || []).length){ dropped.push(s); continue; }', '    ;']]],

  /* --- refusing without damage --- */
  ["history is pushed before the work is known to be possible",
   [['  if (!results.some(r => r.rings && r.rings.length)){',
     '  pushHistory();\n  if (!results.some(r => r.rings && r.rings.length)){']]],
  /* `if (ordered.length < 2){` also opens booleanCombine's own guard, so the
     bare string matched twice and went SKIP — not a pass (rule 38). */
  ["a one-shape selection is cropped anyway",
   [['  if (ordered.length < 2){\n    toast("Crop needs at least two shapes',
     '  if (ordered.length < 0){\n    toast("Crop needs at least two shapes']]],
  ["a crop frame with no area is accepted",
   [['  if (!cropRings.length){', '  if (false){']]],
  ["strokes are consumed by the crop instead of skipped",
   [['    if (rs.length) kept.push({ s, rs }); else noArea.push(s);',
     '    kept.push({ s, rs });']]],
  ["the skipped strokes stop being mentioned",
   [['  if (noArea.length) bits.push(`${noArea.length} stroke${noArea.length === 1 ? "" : "s"} skipped — outline them first (Ctrl+Alt+O)`);',
     '  ;']]],
  ["the toast stops saying the frame was used up",
   [['  const bits = [`Cropped ${survivors.length} shape${survivors.length === 1 ? "" : "s"} — the top shape was used as the frame and removed`];',
     '  const bits = [`Cropped ${survivors.length} shape${survivors.length === 1 ? "" : "s"}`];']]],
  ["deleted shapes stop being mentioned",
   [['  if (dropped.length) bits.push(`${dropped.length} shape${dropped.length === 1 ? "" : "s"} fell outside it and ${dropped.length === 1 ? "was" : "were"} deleted`);',
     '  ;']]],

  /* --- the way in --- */
  ["the Crop button is wired to the boolean path instead",
   [['    b.dataset.bool === "crop" ? cropToTop(combinable) : booleanCombine(combinable, b.dataset.bool)));',
     '    b.dataset.bool === "cropNever" ? cropToTop(combinable) : booleanCombine(combinable, b.dataset.bool)));']]],
  ["the Crop button is removed from the panel",
   [['data-bool="crop"', 'data-bool="cropX"']]],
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
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 180000 });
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
requireGreenBaseline(SUITE, 10);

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

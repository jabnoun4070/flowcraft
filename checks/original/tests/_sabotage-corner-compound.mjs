/* Sabotage sweep for path-corner-compound.test.mjs — N+50.
 * Two-file form cloned from _sabotage-grow-frame.mjs. Gated on a green
 * baseline plus an assertion count, canary first. A run that cannot finish
 * counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fccorner-");

const SUITE = "path-corner-compound.test.mjs";

/* The pre-migration behaviour itself, as the canary: one contour treated, the
   rest ignored. If this survives, the sweep is not reaching pathD at all. */
const CANARY = ["pro", "CANARY — only the ranked contour is treated, as before the fix",
  [["    const cs = cornersAt(s, spi);",
    "    const cs = spi === pathCornerSub(s) ? cornersAt(s, spi) : null;"]]];

const S = [
  ["pro", "pathD reads one contour's list for every contour",
   [["    const cs = cornersAt(s, spi);", "    const cs = cornersAt(s, 0);"]]],
  ["pro", "cornersAt hands the flat array to EVERY contour, so a legacy document doubles up",
   [['  if (s.type !== "path") return spi === 0 ? c : null;\n  return spi === pathCornerSub(s) ? c : null;',
     '  return c;']]],
  ["pro", "cornersAt ignores the ranking and pins the flat array to contour 0",
   [["  return spi === pathCornerSub(s) ? c : null;", "  return spi === 0 ? c : null;"]]],
  ["pro", "cornersEnsure drops the flat array instead of migrating it",
   [["    s.corners = k >= 0 ? { [k]: s.corners } : {};", "    s.corners = {};"]]],
  ["pro", "cornersEnsure migrates the flat array onto the wrong contour",
   [["    s.corners = k >= 0 ? { [k]: s.corners } : {};", "    s.corners = { 0: s.corners };"]]],
  ["pro", "cornersEnsure overwrites a contour that already has corners",
   [["  if (!Array.isArray(s.corners[spi])) s.corners[spi] = fresh();",
     "  s.corners[spi] = fresh();"]]],
  ["pro", "cornerSubs offers only the ranked contour again",
   [["  const out = [];\n  s.subpaths.forEach((sp, k) => {",
     "  const out = [];\n  [s.subpaths[pathCornerSub(s)]].forEach((sp, k) => {"]]],
  ["pro", "cornerSubs offers contours with no eligible anchor, so dead diamonds appear",
   [["    if (sp.pts.some((_, i) => pathCornerOK(sp, i))) out.push(k);", "    out.push(k);"]]],
  ["pro", "the widget stops saying which contour it belongs to",
   [['data-cw="${i}" data-cwsp="${spi}" data-id="${sh.id}"',
     'data-cw="${i}" data-id="${sh.id}"']]],
  ["pro", "every widget claims to belong to the ranked contour",
   [['data-cw="${i}" data-cwsp="${spi}"', 'data-cw="${i}" data-cwsp="${pathCornerSub(sh)}"']]],
  ["pro", "the widget reads its state from the ranked contour whatever it draws",
   /* Re-anchored in N+65: `cornerWidgetMarkup` now loops over
      `cornerWidgetSlots`, which dropped one level of indentation off this
      line and stranded the sabotage as "landmark moved" — a SKIP, not a pass
      (rule 38). */
   [["    const st = cornerStateOf(sh, i, n, spi);", "    const st = cornerStateOf(sh, i, n);"]]],
  ["pro", "shapeHasCorners goes back to asking only the ranked contour",
   [["  return cornerSubs(sh).length > 0;",
     "  const k = pathCornerSub(sh);\n  if (k < 0) return false;\n  return sh.subpaths[k].pts.some((_, i) => pathCornerOK(sh.subpaths[k], i));"]]],
  ["pro", "cycleCornerStyle always writes to the ranked contour",
   [["  const k = spi === undefined ? cornerFocusSub(sh) : spi;", "  const k = cornerFocusSub(sh);"]]],
  ["pro", "the corner drag writes to the ranked contour instead of the dragged one",
   [["    const cs = cornersEnsure(sh, t.spi, n);", "    const cs = cornersEnsure(sh, cornerFocusSub(sh), n);"]]],
  ["pro", "the drag never learns which contour the handle came from",
   [["    const spi = +(t.dataset.cwsp || 0);", "    const spi = 0;"]]],
  ["pro", "scaleCornerRadii leaves the per-subpath form untouched",
   [["  if (!c || typeof c !== \"object\") return c;\n  const out = {};", "  return c;\n  const out = {};"]]],
  ["pro", "scaleCornerRadii scales only the first contour of a migrated shape",
   [["  for (const k of Object.keys(c)) out[k] = Array.isArray(c[k]) ? one(c[k]) : c[k];",
     "  for (const k of Object.keys(c)) out[k] = k === \"0\" && Array.isArray(c[k]) ? one(c[k]) : c[k];"]]],
  ["pro", "scaleSelPro stops scaling corners at all",
   [["    if (s.corners) s.corners = scaleCornerRadii(s.corners, factor);", "    "]]],
  ["pro", "the group scale maps the corner list itself again, as it did before",
   [["      if (sn.corners) s.corners = scaleCornerRadii(sn.corners, fct);",
     "      if (Array.isArray(sn.corners)) s.corners = sn.corners.map(c=> c?{s:c.s,r:Math.round((+c.r||0)*fct)}:c);"]]],
  ["pro", "toEditablePath stops returning a path early, so a compound path loses its corners",
   [['  if (s.type === "path") return cloneOnly ? JSON.parse(JSON.stringify(s)) : s;', "  "]]],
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
requireGreenBaseline(SUITE, 16);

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

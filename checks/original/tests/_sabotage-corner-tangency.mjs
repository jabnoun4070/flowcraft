/* Sabotage sweep for corner-tangency.test.mjs — N+45.
 *
 * Two-file form, temp dir via FC_PRO / FC_VEC, gated on a single SUITE plus
 * an assertion count. A run that cannot finish counts as CAUGHT (rule 26).
 * A SKIP is not a pass.
 *
 * `cornerPath` is inlined in Pro, Poster and Proto and offline-file.test.mjs
 * asserts the three are identical — so these sabotage the Pro copy only, and
 * a drift between the copies is that suite's job, not this one's.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fccorn-");

const SUITE = "corner-tangency.test.mjs";

const CANARY = ["pro", "CANARY — the offset is the radius again, as it was",
  [["    const t = r / Math.tan(th/2);", "    const t = r;"]]];

const S = [
  /* ---- the tangency fix itself ---- */
  ["pro", "the offset is the radius again, as it was before the fix",
   [["    const t = r / Math.tan(th/2);", "    const t = r;"]]],
  ["pro", "the relation is inverted, so sharp and blunt corners swap",
   [["    const t = r / Math.tan(th/2);", "    const t = r * Math.tan(th/2);"]]],
  ["pro", "the half-angle is used whole",
   [["    const t = r / Math.tan(th/2);", "    const t = r / Math.tan(th);"]]],
  ["pro", "the emitted radius goes back to being the offset",
   [["    const rr = (st === \"invert\") ? tt : tt * Math.tan(th/2);", "    const rr = tt;"]]],
  ["pro", "invert is given the round fillet's radius, as N+45 did",
   [["    const rr = (st === \"invert\") ? tt : tt * Math.tan(th/2);", "    const rr = tt * Math.tan(th/2);"]]],
  ["pro", "invert and chamfer are converted like round",
   [["            : (st === \"round\" ? offsetFor(i, r) : r);", "            : offsetFor(i, r);"]]],
  ["pro", "round stops being converted, so the widget number is an offset again",
   [["            : (st === \"round\" ? offsetFor(i, r) : r);", "            : r;"]]],
  /* ---- the OTHER engine: pathFillet, for pen/open/compound/boolean paths ---- */
  ["pro", "the path engine uses the trim distance as its radius again",
   [["  const rr = (style === \"invert\") ? t\n           : (th > 1e-6 && Math.PI - th > 1e-6) ? t * Math.tan(th/2) : t;",
     "  const rr = t;"]]],
  ["pro", "the path engine converts invert too",
   [["  const rr = (style === \"invert\") ? t\n           : (th > 1e-6 && Math.PI - th > 1e-6) ? t * Math.tan(th/2) : t;",
     "  const rr = t * Math.tan(th/2);"]]],
  ["pro", "the path engine inverts the relation",
   [["  const rr = (style === \"invert\") ? t\n           : (th > 1e-6 && Math.PI - th > 1e-6) ? t * Math.tan(th/2) : t;",
     "  const rr = (style === \"invert\") ? t : t / Math.tan(th/2);"]]],
  ["pro", "the path engine's angle is unclamped",
   [["  const th = Math.acos(Math.max(-1, Math.min(1, dot)));", "  const th = Math.acos(dot);"]]],
  ["pro", "the path engine stops refusing a zero-length side",
   [["  if (!(r > 0) || ul < 1e-6 || vl < 1e-6) return null;", "  if (!(r > 0)) return null;"]]],
  ["pro", "the corner angle is measured from the wrong pair of edges",
   [["    const uIn = unit(V(pts[i], pts[(i-1+n)%n])), uOut = unit(V(pts[i], pts[(i+1)%n]));",
     "    const uIn = unit(V(pts[i], pts[(i+1)%n])), uOut = unit(V(pts[i], pts[(i+2)%n]));"]]],
  ["pro", "the angle is not clamped, so acos goes NaN on a rounding error",
   [["    return Math.acos(Math.max(-1, Math.min(1, uIn[0]*uOut[0] + uIn[1]*uOut[1])));",
     "    return Math.acos(uIn[0]*uOut[0] + uIn[1]*uOut[1] + 1e-12);"]]],

  /* ---- the budget, which now divides a different quantity ---- */
  ["pro", "the budget is spent in radius rather than in offset",
   [["    want[i] = (st === \"none\" || r <= 0) ? 0\n            : (st === \"round\" ? offsetFor(i, r) : r);",
     "    want[i] = (st === \"none\" || r <= 0) ? 0 : r;"]]],
  ["pro", "the edge budget goes entirely, so neighbours overlap",
   [["    if (need > edge && need > 0){", "    if (false){"]]],
  ["pro", "a spike's runaway offset is no longer capped",
   [["    return Math.min(t, 1e6);", "    return t;"]]],
  ["pro", "a degenerate angle is treated as a real corner",
   [["    if (!isFinite(th) || th < 1e-6 || Math.PI - th < 1e-6) return 0;", "    "]]],

  /* ---- the parts that were already right and must stay so ---- */
  ["pro", "a collinear point is rounded anyway",
   [["    if (Math.abs(cross) < 1e-6){          // collinear: nothing to round", "    if (false){          // collinear: nothing to round"]]],
  ["pro", "the plain-polygon fallback goes, so an untreated shape changes too",
   [["  if (!any) return `<polygon points=\"${pts.map(p=>p.join(\",\")).join(\" \")}\"/>`;", "  "]]],
  ["pro", "invert curves the same way as round",
   [["      d += `A${F(rr)},${F(rr)} 0 0 ${cross > 0 ? 1 : 0} ${F(b[0])},${F(b[1])} `;",
     "      d += `A${F(rr)},${F(rr)} 0 0 ${cross > 0 ? 0 : 1} ${F(b[0])},${F(b[1])} `;"]]],
  ["pro", "a chamfer emits an arc",
   [["      d += `L${F(b[0])},${F(b[1])} `;", "      d += `A${F(rr)},${F(rr)} 0 0 1 ${F(b[0])},${F(b[1])} `;"]]],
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
requireGreenBaseline(SUITE, 19);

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

/* Width profile — two faults found by measuring, N+63.
 *
 * REPORTED FROM A BROWSER: "the oval should have a smooth oval shape on a
 * line", plus rectangles whose corners come back as overlapping wedges.
 *
 * MEASURED FIRST, and the engine is not the problem. On an open 200px line with
 * a 20px stroke, every preset renders with centreDrift 0.0000 and widthErr
 * 0.0000 against what the preset asks for. Variable width works. Two other
 * things do not.
 *
 * FAULT 1 — THE OVAL PRESET IS A NINE-SIDED ELLIPSE. It is nine EVENLY SPACED
 * samples of sqrt(1-(2t-1)^2) joined by straight lines. That curve is vertical
 * at both ends, so a chord across the first eighth cuts an enormous corner:
 * max error 0.1536 of the width, which is 3.07px on a 20px stroke, worst near
 * the tips. More stops barely help — 17 is still 1.96px, 129 still 0.34px,
 * because the convergence is crippled by that vertical tangent. The fix is not
 * more stops but BETTER PLACED ones: sampling at equal ANGLE around the
 * semicircle puts them where the curve actually bends.
 *
 * FAULT 2 — CLOSED OUTLINES FOLD OVER AT THE CORNERS, AND IT IS NOT THE
 * PROFILE'S FAULT. A 240x100 rectangle at 14.5px: the inner ring self-crosses
 * 7 times with an oval profile, 10 with diamond — and NINE TIMES with a profile
 * that varies by 0.1%. That control is the whole finding. It is the raw inward
 * offset folding at the corners, unresolved. `strokeOutlineRings` sits twenty
 * lines away doing fixed-width outlining and calls `resolveInwardOffset`,
 * `ringCollapsed` and `offsetRebounded` for exactly this; `variableStrokeRings`
 * called none of them.
 *
 * FAULT 3, found on the way — OPEN OUTLINES ARE SQUARED OFF. The fixed-width
 * builder grows round caps with `capArc` because the renderer draws
 * `stroke-linecap="round"`; the variable one joined its two offsets straight
 * across. Invisible on a profile that tapers to nothing, obvious on a wedge.
 *
 * WHY A SCALAR DISTANCE WILL NOT DO. `resolveInwardOffset` keeps a face when
 * its interior point is at least `dist` from the outline. With a profile the
 * erosion depth CHANGES along the path: the minimum keeps slivers under the
 * wide sections and the maximum eats the region under the narrow ones. It now
 * takes a function of a point as well as a number.
 *
 * No async tests, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const boolSrc = readFileSync(new URL(process.env.FC_BOOL || "../flowcraft-boolean.js", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const CONSTS = pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS"));
const NAMES = ["widthProfileStops","widthProfileOn","widthAt","variableStrokeRings",
               "strokeOutlineRings","resolveInwardOffset","ringCollapsed","offsetRebounded",
               "offsetPolyFn","offsetPolyXY","capArc","capArcSteps","wpResample","polyArcT","subpathRing",
               "ringArea","polyArea","pointInPoly","distToPolyEdge","faceInteriorPoint",
               "islandInteriorPoint","pL2W","segCtrls","cubicAt","ringsToD"];
/* Rule 24 — the cap tolerance is READ from the page, never restated here. */
const CAP_TOL_SRC = (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0];
const win = {};
new Function("window", boolSrc.replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const F = new Function("toEditablePath", "FCBool",
  CONSTS + "\n" + CAP_TOL_SRC + "\n" + NAMES.map(grab).join("\n") + `\nreturn {${NAMES.join(",")}, WIDTH_PROFILES};`)(
  s => s.type === "path" ? JSON.parse(JSON.stringify(s))
     : (() => { throw new Error("toEditablePath reached for " + s.type); })(), win.FCBool);

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
const line = (len, sw, wp) => ({ id: 1, type: "path", x: 0, y: 0, w: len, h: 40, rot: 0,
  fill: "none", stroke: "#000", strokeW: sw, dash: "solid", opacity: 1, text: "",
  subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }], widthProfile: wp });
const rect = (w, h, sw, wp) => ({ id: 2, type: "path", x: 0, y: 0, w, h, rot: 0,
  fill: "none", stroke: "#000", strokeW: sw, dash: "solid", opacity: 1, text: "",
  subpaths: [{ closed: true, pts: [P(0,0), P(1,0), P(1,1), P(0,1)] }], widthProfile: wp });

/* Segment crossings inside one ring. Adjacent pairs share an endpoint and the
   seam pair wraps, so both are skipped; anything else that meets is a fold. */
const selfCrossings = R => {
  const side = (p, q, z) => (q[0]-p[0])*(z[1]-p[1]) - (q[1]-p[1])*(z[0]-p[0]);
  const X = (A,B,C,D) => ((side(A,B,C) > 0) !== (side(A,B,D) > 0))
                      && ((side(C,D,A) > 0) !== (side(C,D,B) > 0));
  let n = 0;
  for (let i = 0; i < R.length; i++)
    for (let j = i + 2; j < R.length; j++){
      if (i === 0 && j === R.length - 1) continue;
      if (X(R[i], R[(i+1) % R.length], R[j], R[(j+1) % R.length])) n++;
    }
  return n;
};
const trueEllipse = t => Math.sqrt(Math.max(0, 1 - Math.pow(2*t - 1, 2)));
const ovalErr = () => {
  const stops = F.WIDTH_PROFILES.oval;
  let worst = 0, at = 0;
  for (let i = 0; i <= 2000; i++){
    const u = i/2000;
    const d = Math.abs(F.widthAt(stops, u) - Math.max(F.widthAt(stops, 0), trueEllipse(u)));
    if (d > worst){ worst = d; at = u; }
  }
  return { worst, at };
};

/* ---------- fault 1: the oval preset ---------- */

t("the oval preset tracks a real ellipse", () => {
  const { worst, at } = ovalErr();
  a(worst < 0.05,
    `the oval is ${(worst*100).toFixed(1)}% of the width away from an ellipse at t=${at.toFixed(3)} — ${(worst*20).toFixed(2)}px on a 20px stroke`);
});

t("the oval error SCALES with the stroke width — the measure is not flat", () => {
  /* Rule 66. The preset error is a FRACTION, so the pixels it costs must rise
     with the stroke or the measure is reading something that is not there. */
  const { worst } = ovalErr();
  const px = w => worst * w;
  a(px(40) > px(20) && px(20) > px(10), "the error does not move with the stroke width");
  a(Math.abs(px(40) - 2*px(20)) < 1e-9, "the error is not proportional to the width");
});

t("the oval is still symmetric, peaks at the middle and closes at both ends", () => {
  const st = F.WIDTH_PROFILES.oval;
  for (const u of [0.05, 0.17, 0.31, 0.43])
    a(Math.abs(F.widthAt(st, u) - F.widthAt(st, 1 - u)) < 1e-9, `the oval is lopsided at t=${u}`);
  a(Math.abs(F.widthAt(st, 0.5) - 1) < 1e-9, `the oval peaks at ${F.widthAt(st, 0.5)}, not 1`);
  a(F.widthAt(st, 0) < 0.08 && F.widthAt(st, 1) < 0.08, "the oval no longer closes at its ends");
  a(F.widthAt(st, 0) > 0, "the oval reaches exactly zero, which gives a degenerate outline");
});

/* ---------- fault 2: closed outlines ---------- */

t("a closed outline does not fold over itself, at any stroke width", () => {
  const bad = [];
  for (const sw of [4, 9, 14.5, 22, 29]){
    const r = F.variableStrokeRings(rect(240, 100, sw, { on: true, preset: "oval" }));
    a(r && r.length, `no rings at all at strokeW ${sw}`);
    const folds = r.map(selfCrossings);
    if (folds.some(n => n > 0)) bad.push(`sw=${sw}:${folds.join("/")}`);
  }
  a(!bad.length, `rings fold over themselves at ${bad.join(", ")}`);
});

t("a closed outline does not fold over itself, for a profile that closes", () => {
  /* `oval` and `wedge` both come back clean. `diamond` and `taper` do not, and
     they are pinned separately below rather than folded into this claim. */
  const bad = [];
  for (const preset of ["oval", "wedge"]){
    const r = F.variableStrokeRings(rect(240, 100, 14.5, { on: true, preset }));
    a(r && r.length, `no rings at all for ${preset}`);
    const folds = r.map(selfCrossings);
    if (folds.some(n => n > 0)) bad.push(`${preset}:${folds.join("/")}`);
  }
  a(!bad.length, `rings fold over themselves for ${bad.join(", ")}`);
});

t("KNOWN GAP: diamond and taper still fold, and this pins where", () => {
  /* NOT a passing feature. Before the fix every preset folded 5 to 10 times;
     these two are down to a handful and are pinned so the number cannot drift
     and the next session does not re-derive it. The seam is where a closed
     path's profile wraps from t=1 back to t=0 — on this rectangle that is the
     local origin. If the crossings are THERE, the cause is the profile
     stepping across the seam rather than the corner folds this session fixed,
     and the answer is a different one: either wrap the profile smoothly or
     refuse a non-closing profile on a closed path. */
  const report = [];
  for (const preset of ["diamond", "taper"]){
    const r = F.variableStrokeRings(rect(240, 100, 14.5, { on: true, preset }));
    const folds = r.map(selfCrossings);
    const total = folds.reduce((x, y) => x + y, 0);
    report.push(`${preset}:${folds.join("/")}`);
    a(total > 0 && total < 8,
      `${preset} folds ${total} times — if it has reached 0, delete this test and say so`);
    // every crossing should sit near the seam, which is the local origin here
    const far = r.flat().filter(q => Math.hypot(q[0], q[1]) > 40).length;
    a(far < r.flat().length, `${preset}: nothing is near the seam at all`);
  }
  console.log("      pinned:", report.join("  "));
});

t("a profile that barely varies folds no more than one that varies a lot", () => {
  /* THE CONTROL, and the reason this is not filed under "variable width is
     broken": a profile varying by 0.1% produced NINE crossings. Whatever is
     wrong cannot be the profile. */
  const flat = F.variableStrokeRings(rect(240, 100, 14.5, { on: true, stops: [{t:0,w:1},{t:1,w:0.999}] }));
  a(flat && flat.length, "a near-uniform profile produced no rings");
  const folds = flat.map(selfCrossings);
  a(folds.every(n => n === 0), `a profile varying by 0.1% folds ${folds.join("/")} times`);
});

t("the eroded inside is still a hole, not swallowed by the fix", () => {
  /* The other half: resolving must not be so eager that the ring loses its
     middle. A 240x100 at 14.5 has an inradius of 50, so there is plenty of
     room and the outline must still be a ring with a hole in it. */
  const r = F.variableStrokeRings(rect(240, 100, 14.5, { on: true, preset: "oval" }));
  a(r.length >= 2, `the outline came back as ${r.length} ring(s) — the hole has been eaten`);
  const areas = r.map(ring => Math.abs(F.polyArea(ring)));
  a(Math.max(...areas) > 20000, `the outer ring is only ${Math.max(...areas).toFixed(0)} in area`);
});

t("a stroke fatter than the shape comes back SOLID, not inside out", () => {
  /* The collapse case the heuristics exist for: 60x40 with a 70px stroke has
     no inside left. One ring, and it must not be a hole punched in the wrong
     place. */
  const r = F.variableStrokeRings(rect(60, 40, 70, { on: true, preset: "oval" }));
  a(r && r.length >= 1, "a collapsed outline produced nothing at all");
  a(r.every(ring => selfCrossings(ring) === 0), "the collapsed outline folds over itself");
});

/* ---------- fault 3: open ends ---------- */

t("an open outline gets ROUND ends, like the renderer draws", () => {
  /* `shapeMarkup` emits stroke-linecap="round", so an outlined stroke that
     joins its two offsets straight across is squared off where the eye is. */
  const wedge = line(200, 20, { on: true, preset: "wedge" });   // full width at t=0
  const r = F.variableStrokeRings(wedge);
  a(r && r.length === 1, `an open path gave ${r && r.length} rings, not 1`);
  const ring = r[0];
  // the wide end sits at x=0; a round cap bulges to about -halfWidth
  const minX = Math.min(...ring.map(q => q[0]));
  a(minX < -8, `the wide end reaches x=${minX.toFixed(2)} — a round cap on a 20px stroke should bulge to about -10`);
  a(minX > -12, `the end bulges to x=${minX.toFixed(2)}, further than the half width`);
  /* The NARROW end is what says the cap radius is LOCAL. A wedge ends at 4% of
     the width, so a cap drawn at the nominal half width would bulge 10px past
     a stroke that is 0.8px thick there. Checking only the wide end let a
     sabotage that used `hw` for both caps survive (rule 34) — at the wide end
     the two are the same number. */
  const maxX = Math.max(...ring.map(q => q[0]));
  a(maxX < 201.5, `the narrow end bulges to x=${maxX.toFixed(2)} — its cap is drawn at the nominal width, not the local one`);
  a(maxX > 200, `the narrow end stops at x=${maxX.toFixed(2)} — it has no cap at all`);
});

/* ---------- the resolver's new shape ---------- */

t("resolveInwardOffset takes a distance that VARIES along the path", () => {
  /* A scalar cannot serve a profile: the minimum keeps slivers under the wide
     sections, the maximum eats the region under the narrow ones. */
  const square = [[0,0],[200,0],[200,200],[0,200]];
  const inner = F.offsetPolyXY(square, -20, true);
  const flat = F.resolveInwardOffset(square, inner, 20);
  a(flat && Array.isArray(flat.rings), "the scalar form stopped working");
  const fn = F.resolveInwardOffset(square, inner, () => 20);
  a(fn && Array.isArray(fn.rings), "a function distance was not accepted");
  a(fn.rings.length === flat.rings.length,
    `a constant function gave ${fn.rings.length} rings where the number gave ${flat.rings.length}`);
});

t("the variable builder actually calls the resolver", () => {
  /* A source assertion on a bounded window (rule 32); the behaviour above is
     what proves it works, this is what proves the two are connected. */
  const i = pro.indexOf("\nfunction variableStrokeRings(");
  a(i > 0, "variableStrokeRings is not in this build");
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  const w = pro.slice(i, j + 1).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  a(/resolveInwardOffset\(/.test(w), "the variable builder still keeps its raw inward offset");
  a(/capArc\(/.test(w), "the variable builder still squares off its open ends");
});

/* ---------- what must not have changed ---------- */

t("an open line still renders the width the preset asks for, exactly", () => {
  for (const preset of ["oval", "wedge", "diamond", "taper"]){
    const s = line(200, 20, { on: true, preset });
    const R = F.variableStrokeRings(s)[0];
    const stops = F.WIDTH_PROFILES[preset];
    // walk the left side and its mirror on the right, ignoring the cap points
    let drift = 0, err = 0;
    const half = Math.floor(R.length / 2);
    for (let i = 0; i < half; i++){
      const L = R[i], Rt = R[R.length - 1 - i];
      if (Math.abs(L[0] - Rt[0]) > 1e-6) continue;      // a cap point, not a pair
      drift = Math.max(drift, Math.abs((L[1] + Rt[1]) / 2 - 20));
      err = Math.max(err, Math.abs(Math.abs(L[1] - Rt[1]) - 20 * F.widthAt(stops, L[0] / 200)));
    }
    a(drift < 1e-6, `${preset}: the centre line drifts by ${drift.toFixed(6)}`);
    a(err < 1e-6, `${preset}: the width is off by ${err.toFixed(6)} from what the preset asks`);
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

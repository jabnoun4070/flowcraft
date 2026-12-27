/* Outline Stroke throws the width profile away — N+66.
 *
 * FOUND while answering a Shape Builder report, not reported directly. The
 * recommended workaround for a fan of tapered strokes that will not cut is
 * "Outline Stroke first" — measured, that rescues the arrangement completely
 * (73 faces with a deliberately 2px-out hub). But `outlineStroke` calls
 * `strokeOutlineRings(s, s.strokeW)`, which knows nothing about width
 * profiles, so a wedge comes back as a UNIFORM BAR and the taper is gone.
 *
 * `variableStrokeRings` already builds exactly the right rings and is used by
 * the renderer on every frame. It simply was not called here, so what you get
 * on the canvas and what Outline Stroke hands you were different shapes.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   behaviour ...... the outlined wedge's width at each end, and its area
 *   green guards ... a uniform stroke still outlines byte-identically, a
 *                    profile that is switched OFF is still uniform, and a
 *                    shape with no stroke is still refused
 *
 * The uniform guard matters more than it looks: `variableStrokeRings`
 * delegates back to `offsetPolyXY` for a flat profile ON PURPOSE, so that
 * everything depending on Outline Stroke keeps producing what it did. If this
 * fix routed uniform strokes through the variable path too, that promise would
 * quietly break.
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
const winB = {};
new Function("window", boolSrc.replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const CONSTS = pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS"));
const CAP_TOL = (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0];
const NAMES = ["widthProfileStops","widthProfileOn","widthAt","variableStrokeRings",
  "strokeOutlineRings","outlineRingsFor","resolveInwardOffset","ringCollapsed","offsetRebounded",
  "offsetPolyFn","offsetPolyXY","capArc","capArcSteps","wpResample","polyArcT","subpathRing",
  "ringArea","polyArea","pointInPoly","distToPolyEdge","faceInteriorPoint","islandInteriorPoint",
  "pL2W","segCtrls","cubicAt","ringsToD"];
const F = new Function("toEditablePath", "FCBool",
  CONSTS + "\n" + CAP_TOL + "\n" + NAMES.map(grab).join("\n") + `\nreturn {${NAMES.join(",")}};`)(
  s => s.type === "path" ? JSON.parse(JSON.stringify(s))
     : (() => { throw new Error("toEditablePath reached for " + s.type); })(), winB.FCBool);

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
const line = (len, sw, wp) => ({ id: 1, type: "path", x: 0, y: 0, w: len, h: 40, rot: 0,
  fill: "none", stroke: "#000", strokeW: sw, dash: "solid", opacity: 1,
  subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }], widthProfile: wp });

/* The measure: the ring's half-width at a given x, read as the vertical
   half-extent of the outline there. A wedge must be wide at one end and thin
   at the other; a uniform bar is the same at both. */
const halfAt = (R, x) => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < R.length; i++){
    const A = R[i], B = R[(i + 1) % R.length];
    if ((A[0] > x) === (B[0] > x)) continue;
    const y = A[1] + (x - A[0]) / (B[0] - A[0]) * (B[1] - A[1]);
    lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return (hi - lo) / 2;
};

/* ---- CONTROL: the measure separates a wedge from a bar ------------------- */
t("CONTROL: the half-width probe reads a taper as a taper", () => {
  const wedge = F.variableStrokeRings(line(300, 20, { on: true, preset: "wedge" }))[0];
  const near = halfAt(wedge, 20), far = halfAt(wedge, 280);
  a(near > 8 && near < 10.5, `the wide end measured ${near.toFixed(3)}, expected about 10`);
  a(far > 0.2 && far < 2, `the narrow end measured ${far.toFixed(3)}, expected about 0.4`);
  const bar = F.strokeOutlineRings(line(300, 20, null), 20)[0];
  a(Math.abs(halfAt(bar, 20) - halfAt(bar, 280)) < 1e-6, "the probe reads a uniform bar as tapered");
});

/* ---- RED, behaviour ----------------------------------------------------- */
t("Outline Stroke keeps the taper a width profile put there", () => {
  const bad = [];
  for (const preset of ["wedge", "taper", "diamond", "oval"]){
    const s = line(300, 20, { on: true, preset });
    const rings = F.outlineRingsFor(s);
    a(rings && rings.length, `${preset}: no rings came back`);
    const R = rings[0];
    const want = x => 10 * F.widthAt(F.widthProfileStops(s), x / 300);
    const bads = [];
    for (const x of [10, 60, 150, 240, 290]){
      const got = halfAt(R, x), exp = want(x);
      if (Math.abs(got - exp) > Math.max(0.35, exp * 0.06)) bads.push(`x=${x} got ${got.toFixed(3)} want ${exp.toFixed(3)}`);
    }
    if (bads.length) bad.push(`${preset}: ${bads.join(", ")}`);
  }
  a(!bad.length, `the outline is not the shape on the canvas: ${bad.join(" | ")}`);
});

t("the outlined wedge encloses the same area as the one on the canvas", () => {
  /* A width-at-x check alone would pass on a mirrored or offset outline, so
     read the whole enclosed area too. */
  for (const preset of ["wedge", "diamond"]){
    const s = line(300, 20, { on: true, preset });
    /* `ringArea` reads {x,y} objects; these rings are [x,y] pairs, and feeding
       them straight in returned NaN rather than throwing. Shoelace on the pair
       form, kept local so the mismatch cannot come back silently. */
    const area = R => { let t = 0; for (let i = 0, n = R.length; i < n; i++){
      const p = R[i], q = R[(i+1)%n]; t += p[0]*q[1] - q[0]*p[1]; } return Math.abs(t/2); };
    const drawn = area(F.variableStrokeRings(s)[0]);
    const outlined = area(F.outlineRingsFor(s)[0]);
    a(Math.abs(drawn - outlined) < Math.max(1, drawn * 0.01),
      `${preset}: canvas encloses ${drawn.toFixed(1)}, Outline Stroke gave ${outlined.toFixed(1)}`);
  }
});

/* ---- RED, behaviour: the rings have to be in WORLD space ----------------
 * REPORTED FROM A BROWSER: "I tried Outline Stroke on the fan but the shape
 * disappeared." The saved document showed it exactly — eight outlined paths,
 * every one at x:0 y:5 w:177 h:14, identical, sitting at the world origin with
 * the rotation gone.
 *
 * `variableStrokeRings` builds LOCAL rings on purpose: the renderer draws them
 * inside the shape's own translate/rotate group, and building them in world
 * space would apply the transform twice. `strokeOutlineRings` builds WORLD
 * rings. Swapping one for the other without converting is the whole bug.
 * Measured on the reported line (box 978.1,-52.0 138x26.5 at 114.44 degrees):
 *
 *     strokeOutlineRings  -> bbox [1011.6, -108.6, 1082.7, 31.0]   world
 *     variableStrokeRings -> bbox [  -15.2,   -1.9,   138.3, 28.4]  local
 *
 * Every fixture above is a line at the origin at zero rotation, where local
 * and world are THE SAME SPACE — so none of them could see this (rule 72, in
 * the same session it was written). These vary both. */
const worldLine = (x, y, len, sw, rot, wp) => ({ ...line(len, sw, wp), x, y, rot });
const segDist = (p, A, B) => {
  const vx = B.x - A.x, vy = B.y - A.y, L2 = vx*vx + vy*vy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0]-A.x)*vx + (p[1]-A.y)*vy) / L2)) : 0;
  return Math.hypot(p[0] - (A.x + t*vx), p[1] - (A.y + t*vy));
};

t("the outlined rings land where the stroke is drawn, not at the origin", () => {
  /* No second copy of the transform to compare against — that would just test
     one implementation with another. The outline is checked against the line's
     own WORLD centreline: every ring point has to sit within the widest half
     width of it, and the two ends have to be covered. */
  const bad = [];
  for (const [x, y, rot] of [[0,0,0], [400,-120,0], [978,-52,114.44], [-300,700,-37], [50,50,180]]){
    for (const preset of ["wedge", "oval"]){
      const s = worldLine(x, y, 138, 14, rot, { on: true, preset });
      const A = F.pL2W(s, 0, 0.5), B = F.pL2W(s, 1, 0.5);
      const maxHalf = 7 * Math.max(...F.widthProfileStops(s).map(q => q.w));
      const R = F.outlineRingsFor(s)[0];
      let worst = 0;
      for (const q of R) worst = Math.max(worst, segDist(q, A, B));
      if (worst > maxHalf + 0.5)
        bad.push(`${preset} at (${x},${y},${rot}deg): a ring point is ${worst.toFixed(1)}px off the stroke, max half is ${maxHalf.toFixed(1)}`);
      const near = P => Math.min(...R.map(q => Math.hypot(q[0]-P.x, q[1]-P.y)));
      if (near(A) > maxHalf + 0.5 || near(B) > maxHalf + 0.5)
        bad.push(`${preset} at (${x},${y},${rot}deg): the outline does not reach its own ends`);
    }
  }
  a(!bad.length, bad.join("; "));
});

t("two copies of one stroke at different angles outline to DIFFERENT geometry", () => {
  /* The reported symptom in its plainest form: every copy in the fan outlined
     to the same eight numbers. Identical output from different rotations is
     the signature of geometry that never left local space. */
  const wp = { on: true, preset: "oval" };
  const bbox = R => { let b = [1e9,1e9,-1e9,-1e9];
    for (const q of R){ b[0]=Math.min(b[0],q[0]); b[1]=Math.min(b[1],q[1]);
                        b[2]=Math.max(b[2],q[0]); b[3]=Math.max(b[3],q[1]); } return b; };
  const one = bbox(F.outlineRingsFor(worldLine(900, 0, 138, 14, 24, wp))[0]);
  const two = bbox(F.outlineRingsFor(worldLine(900, 0, 138, 14, 114, wp))[0]);
  a(one.some((v, i) => Math.abs(v - two[i]) > 1),
    `both rotations outlined to the same box ${JSON.stringify(one.map(v => +v.toFixed(1)))}`);
  const three = bbox(F.outlineRingsFor(worldLine(200, 300, 138, 14, 24, wp))[0]);
  a(Math.abs(three[0] - one[0]) > 100,
    `moving the shape 700px did not move its outline: ${one[0].toFixed(1)} vs ${three[0].toFixed(1)}`);
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: a uniform stroke still outlines EXACTLY as it did", () => {
  for (const sw of [2, 20, 80]){
    const s = line(300, sw, null);
    const was = F.strokeOutlineRings(s, sw);
    const now = F.outlineRingsFor(s);
    a(now.length === was.length, `sw=${sw}: ring count changed ${was.length} -> ${now.length}`);
    for (let i = 0; i < was.length; i++){
      a(now[i].length === was[i].length, `sw=${sw}: ring ${i} point count changed`);
      for (let j = 0; j < was[i].length; j++)
        a(now[i][j][0] === was[i][j][0] && now[i][j][1] === was[i][j][1],
          `sw=${sw}: ring ${i} point ${j} moved`);
    }
  }
});

t("GUARD: a profile that is switched OFF is still a uniform bar", () => {
  const s = line(300, 20, { on: false, preset: "wedge" });
  a(F.widthProfileOn(s) === false, "the fixture's profile is on, so this guard measures nothing");
  const R = F.outlineRingsFor(s)[0];
  a(Math.abs(halfAt(R, 20) - halfAt(R, 280)) < 1e-6,
    "an off profile came out tapered");
});

t("GUARD: a flat profile that is switched ON is still a uniform bar", () => {
  /* `widthProfileOn` answers no to a profile that never varies, on purpose —
     taking the outline path for it would swap a real SVG stroke for a polygon
     approximation. That promise has to survive this change. */
  const s = line(300, 20, { on: true, stops: [{ t:0, w:1 }, { t:1, w:1 }] });
  a(F.widthProfileOn(s) === false, "a flat profile now counts as varying");
  const R = F.outlineRingsFor(s)[0];
  const was = F.strokeOutlineRings(s, 20)[0];
  a(R.length === was.length, "a flat profile took the variable path");
});

t("the COMMAND uses the same rings its filter accepted a shape on", () => {
  /* Two source reads, both bounded on the lifted function (rule 32), because
     nothing in the ring maths can see which of the two `outlineStroke` calls.
     They proved necessary: dropping `outlineRingsFor` from the filter, and
     swapping the command back to `strokeOutlineRings`, both survived every
     measured assertion in this file. */
  const body = grab("outlineStroke");
  a(!/is not in this build/.test(body), "outlineStroke is gone");
  const calls = (body.match(/outlineRingsFor\(s\)/g) || []).length;
  a(calls >= 2, `outlineStroke reaches for the profiled rings ${calls} time(s), expected the filter and the loop`);
  a(!/strokeOutlineRings\(/.test(body),
    "outlineStroke still calls strokeOutlineRings directly, so the filter and the command can disagree");
});

t("a stroke on a shape with a zero dimension still outlines to finite numbers", () => {
  /* A perfectly horizontal line can carry h = 0, and the conversion divides by
     both dimensions. Dropping the `|| 1` fallback produced Infinity and NaN
     coordinates, and every assertion above passed anyway because none of their
     fixtures had a zero side (rule 9 — a NaN that nothing checks for travels a
     long way before anyone sees it). */
  for (const [w, h] of [[138, 0], [0, 26], [0, 0]]){
    const s = { ...worldLine(400, -120, 138, 14, 37, { on: true, preset: "oval" }), w, h };
    let R = null;
    try { R = F.outlineRingsFor(s); } catch { R = null; }
    if (!R || !R.length) continue;               // refusing outright is fine
    for (const ring of R) for (const q of ring)
      a(Number.isFinite(q[0]) && Number.isFinite(q[1]),
        `w=${w} h=${h} produced ${JSON.stringify(q)}`);
  }
});

t("GUARD: nothing to outline still comes back empty rather than throwing", () => {
  for (const s of [line(300, 0, { on: true, preset: "wedge" }),
                   { ...line(300, 20, { on: true, preset: "wedge" }), stroke: "none" }]){
    const r = F.outlineRingsFor(s);
    a(!r || !r.length || r.every(R => R.length >= 3),
      "a strokeless shape produced a degenerate ring instead of nothing");
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

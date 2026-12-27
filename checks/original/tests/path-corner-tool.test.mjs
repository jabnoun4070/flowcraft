/* The corner tool on path anchors (backlog 2.1, the last item in Wave 2).
 *
 * `C` rounds corners, `Shift+C` edits anchors. Two tools, two keys, and every
 * shape should have both. A triangle did. A path had only the second, and `C`
 * on a path silently BECAME `Shift+C` — one key meaning two different things
 * depending on the type of shape under it, which is the fault this project
 * already removed from `Ctrl+D`. Blend steps, boolean results and Create
 * Outlines output are all paths, so none of them could be rounded at all.
 *
 * These measure the EMITTED PATH DATA — arcs present, corner vertex gone,
 * curves untouched — rather than checking that a flag flipped. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const cornerable = () => {
  const m = pro.match(/const CORNERABLE_TYPES = \[([\s\S]*?)\];/);
  return m[1].split(",").map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
};

let M = null;
const mod = () => M || (M = new Function("CORNERABLE_TYPES", [
  grab("cornersAt"), grab("cornersEnsure"), grab("cornerSubs"), grab("cornerFocusSub"), grab("cornerFocusList"),
  grab("pathCornerSub"), grab("cornerTangents"), grab("pathCornerOK"), grab("pathFillet"),
  grab("segCtrls"), grab("cornerSeg"), grab("cornerSegAt"), grab("cornerSegLen"),
  grab("cornerSegParamAt"), grab("cornerSegTangent"), grab("cornerJoinCubic"), grab("cornerShare"), grab("cornerDemandAt"),
  grab("pathCornerCut"), grab("cornerSubSeg"), grab("cornerSplitAt"), grab("pathD"),
  grab("cornerPointsOf"), grab("shapeHasCorners"), grab("cornerStateOf"),
  "const CORNER_SAMPLES = 48;",
  grab("shapePath").slice(0, 0) || "function shapePath(){ return ''; }",
  "return { pathCornerSub, pathCornerOK, pathFillet, pathD, cornerPointsOf, shapeHasCorners,",
  "  cornerStateOf, cornerTangents, pathCornerCut, cornerSegLen, cornerSeg, cornerSubSeg,",
  "  cornerSegTangent };",
].join("\n"))(cornerable()));
const api = new Proxy({}, { get: (_, k) => (...args) => mod()[k](...args) });

/* A triangle as a path: three anchors, no handles, closed. */
const triPath = corners => ({
  id: 1, type: "path", x: 0, y: 0, w: 400, h: 300, rot: 0,
  subpaths: [{ closed: true, pts: [
    { x: 0.5, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
  ] }],
  corners: corners || null,
});
const sharp = { s: "none", r: 0 };
const round = r => ({ s: "round", r });

const arcs = d => (d.match(/A[\d.]+,[\d.]+/g) || []).length;
const cubics = d => (d.match(/ C /g) || []).length;

/* Counting M/L/C/A commands says what KIND of thing was emitted, not where it
   went — a fillet trimmed by the wrong amount emits exactly the same commands.
   These flatten the output so the tests can measure the actual outline. */
function flatten(d){
  const toks = d.match(/[MLCZAmlcza]|-?\d*\.?\d+/g) || [];
  let i = 0, cur = [0, 0], start = [0, 0];
  const out = [], num = () => +toks[i++];
  while (i < toks.length){
    const c = toks[i++];
    if (c === "M"){ cur = [num(), num()]; start = cur.slice(); out.push(cur.slice()); }
    else if (c === "L"){ cur = [num(), num()]; out.push(cur.slice()); }
    else if (c === "C"){
      const a = cur, b = [num(), num()], c2 = [num(), num()], e = [num(), num()];
      for (let k = 1; k <= 24; k++){ const t = k/24, u = 1-t;
        out.push([u*u*u*a[0] + 3*u*u*t*b[0] + 3*u*t*t*c2[0] + t*t*t*e[0],
                  u*u*u*a[1] + 3*u*u*t*b[1] + 3*u*t*t*c2[1] + t*t*t*e[1]]); }
      cur = e;
    }
    else if (c === "A"){
      // sampled as a chord: these tests only ask WHERE the outline goes, and
      // an arc's endpoints are the part that moves when a trim is wrong
      num(); num(); num(); num(); num();
      cur = [num(), num()]; out.push(cur.slice());
    }
    else if (c === "Z" || c === "z"){ out.push(start.slice()); }
  }
  return out;
}
const minDist = (P, q) => Math.min(...P.map(p => Math.hypot(p[0]-q[0], p[1]-q[1])));
const polyArea = P => { let A = 0;
  for (let i = 0; i < P.length; i++){ const j = (i+1) % P.length; A += P[i][0]*P[j][1] - P[j][0]*P[i][1]; }
  return Math.abs(A)/2; };

t("a path reports that it has corners", () => {
  a(api.shapeHasCorners(triPath()) === true, "a triangular path reports no corners");
});

t("...and the widgets land on all three of its anchors", () => {
  const pts = api.cornerPointsOf(triPath());
  a(pts.length === 3, `expected 3 corner points, got ${pts.length}`);
  a(Math.abs(pts[0][0] - 200) < 1e-6 && Math.abs(pts[0][1] - 0) < 1e-6,
    `first corner at ${pts[0]}, expected the apex at 200,0`);
});

t("rounding one corner puts an arc in the path data", () => {
  const before = api.pathD(triPath());
  const after = api.pathD(triPath([round(30), sharp, sharp]));
  a(arcs(before) === 0, `the untreated triangle already had ${arcs(before)} arcs`);
  a(arcs(after) === 1, `expected 1 arc, got ${arcs(after)}`);
});

t("...and the sharp vertex is no longer in the output", () => {
  /* The check that separates a real fillet from an arc bolted on next to the
     original corner: the apex coordinate must be gone. */
  const d = api.pathD(triPath([round(30), sharp, sharp]));
  a(!/200\.00,0\.00/.test(d), `the apex 200.00,0.00 survived rounding: ${d}`);
  const plain = api.pathD(triPath());
  a(/200\.00,0\.00/.test(plain), "the fixture never had the apex to begin with");
});

t("rounding all three gives three arcs", () => {
  const d = api.pathD(triPath([round(20), round(20), round(20)]));
  a(arcs(d) === 3, `expected 3 arcs, got ${arcs(d)} — ${d}`);
});

t("chamfer cuts the corner off without an arc", () => {
  const d = api.pathD(triPath([{ s: "chamfer", r: 30 }, sharp, sharp]));
  a(arcs(d) === 0, "chamfer emitted an arc");
  a(!/200\.00,0\.00/.test(d), "chamfer left the sharp vertex in place");
});

t("invert sweeps the other way than round", () => {
  const r = api.pathD(triPath([round(30), sharp, sharp]));
  const i = api.pathD(triPath([{ s: "invert", r: 30 }, sharp, sharp]));
  const sw = d => (d.match(/A[\d.]+,[\d.]+ 0 0 (\d)/) || [])[1];
  a(sw(r) !== undefined && sw(i) !== undefined, "no arc to compare");
  a(sw(r) !== sw(i), `both swept the same way (${sw(r)})`);
});

t("a radius of zero changes nothing", () => {
  a(api.pathD(triPath([round(0), sharp, sharp])) === api.pathD(triPath()),
    "a zero radius altered the path");
});

t("the radius is clamped so one corner can't eat a whole side", () => {
  // 9999 on a 400x300 triangle: the result must still be a closed 3-corner
  // path, not an inside-out one.
  const d = api.pathD(triPath([round(9999), sharp, sharp]));
  a(arcs(d) === 1, `expected 1 arc, got ${arcs(d)}`);
  const nums = (d.match(/-?\d+\.\d+/g) || []).map(Number);
  a(nums.every(v => v >= -1 && v <= 401), `a coordinate escaped the shape: ${d}`);
});

/* ---------- curves must survive ---------- */

const withCurve = corners => ({
  id: 2, type: "path", x: 0, y: 0, w: 400, h: 300, rot: 0,
  subpaths: [{ closed: true, pts: [
    { x: 0, y: 0 },                                                  // sharp
    { x: 1, y: 0, ho: { x: 0, y: 0.3 } },                            // curves out
    { x: 1, y: 1, hi: { x: 0, y: -0.3 } },                           // curves in
    { x: 0, y: 1 },                                                  // sharp
  ] }],
  corners: corners || null,
});

t("a corner where a straight edge meets a CURVE is offered a widget", () => {
  /* This asserted the opposite until B2.4. `withCurve` is a rectangle whose
     right side bulges out, so anchors 1 and 2 are each a straight edge meeting
     an arc — visually unmistakable right angles that the tool used to refuse,
     which is the whole complaint: every corner the knife leaves on a curved
     shape is this case. */
  const sp = withCurve().subpaths[0];
  a(api.pathCornerOK(sp, 0) === true, "the sharp top-left was rejected");
  a(api.pathCornerOK(sp, 1) === true, "a straight edge meeting a curve was refused");
  a(api.pathCornerOK(sp, 2) === true, "a curve meeting a straight edge was refused");
});

t("a genuinely SMOOTH anchor is still refused", () => {
  /* The other half of the same change: relaxing the rule must not turn every
     anchor on a curve into a corner. Handles collinear and opposed, so the
     path passes straight through — nothing to round. */
  const smooth = { closed: true, pts: [
    { x: 0, y: 0.5, ho: { x: 0.2, y: 0 } },
    { x: 0.5, y: 0.5, hi: { x: -0.2, y: 0 }, ho: { x: 0.2, y: 0 } },   // smooth
    { x: 1, y: 0.5, hi: { x: -0.2, y: 0 } },
    { x: 0.5, y: 1 },
  ] };
  a(api.pathCornerOK(smooth, 1) === false, "a smooth through-anchor was offered a corner");
  // ...but a CUSP between two curves is a corner, and always was one to the eye
  const cusp = JSON.parse(JSON.stringify(smooth));
  cusp.pts[1].ho = { x: 0, y: 0.2 };
  a(api.pathCornerOK(cusp, 1) === true, "a cusp between two curves was refused");
});

t("rounding a curve-adjacent corner keeps the curve a curve", () => {
  /* The failure that would be invisible: trimming back along the CHORD instead
     of along the arc. The output still looks like a rounded corner, but the
     curved side gets shortened by the wrong amount and the fillet no longer
     meets it — which is why this measures the outline rather than counting
     commands. */
  const before = flatten(api.pathD(withCurve()));
  const after = flatten(api.pathD(withCurve([sharp, round(40), sharp, sharp])));
  const vertex = [400, 0];                       // anchor 1, in px
  a(minDist(before, vertex) < 0.5, "the fixture's corner is not where the test thinks");
  const pulled = minDist(after, vertex);
  a(pulled > 5, `the corner was not rounded — outline still passes ${pulled.toFixed(2)}px from the vertex`);
  a(pulled < 40, `the corner was cut back further than the radius asked for (${pulled.toFixed(2)}px)`);
  a(after.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1])), "non-finite points in the output");
  // the far side of the shape must be untouched
  a(Math.abs(minDist(before, [0, 300]) - minDist(after, [0, 300])) < 0.01,
    "rounding one corner moved the opposite side");
});

t("the trim is measured along the ARC, not across the chord", () => {
  /* Trimming along the chord instead of the arc still emits a plausible-looking
     rounded corner — it is just cut back by the wrong amount, and on a gentle
     curve you would never see it. So this measures the LENGTH of the piece that
     was trimmed off, not the parameter: a cubic is not uniformly parameterised,
     so `1 - 30/length` is not the right parameter even when the code is right. */
  const bulge = { closed: true, pts: [
    { x: 0, y: 0.5, ho: { x: 0, y: -0.62 } },
    { x: 1, y: 0.5, hi: { x: 0, y: -0.62 } },
    { x: 0.5, y: 1 },
  ] };
  const seg = api.cornerSeg(bulge.pts[0], bulge.pts[1], 400, 400);
  const arcLen = api.cornerSegLen(seg);
  const chord = 400;
  a(arcLen > chord * 1.25, `fixture not curved enough: arc ${arcLen.toFixed(1)} vs chord ${chord}`);

  const cut = api.pathCornerCut(bulge, 1, 400, 400, 30, "round");
  a(cut, "no treatment produced for a curve-adjacent corner");
  const trimmed = api.cornerSegLen(api.cornerSubSeg(seg, cut.tIn, 1));
  a(Math.abs(trimmed - 30) < 1.5, `trimmed ${trimmed.toFixed(2)}px of arc, asked for 30`);

  // and the chord-based answer really is a different place, so the assertion
  // above is discriminating rather than true by luck
  const wrong = api.cornerSegLen(api.cornerSubSeg(seg, 1 - 30/chord, 1));
  a(Math.abs(wrong - 30) > 3, `chord trimming lands ${wrong.toFixed(2)}px — too close to tell apart`);
});

t("a sharp corner on a partly-curved path still rounds", () => {
  const d = api.pathD(withCurve([round(30), sharp, sharp, sharp]));
  a(arcs(d) === 1, `expected 1 arc, got ${arcs(d)}`);
  a(cubics(d) === cubics(api.pathD(withCurve())), "rounding a corner disturbed the curves");
});

t("a fully curved path reports no corners at all", () => {
  const circle = { id: 3, type: "path", x: 0, y: 0, w: 200, h: 200, rot: 0,
    subpaths: [{ closed: true, pts: [
      { x: 0.5, y: 0, hi: { x: -0.2, y: 0 }, ho: { x: 0.2, y: 0 } },
      { x: 1, y: 0.5, hi: { x: 0, y: -0.2 }, ho: { x: 0, y: 0.2 } },
      { x: 0.5, y: 1, hi: { x: 0.2, y: 0 }, ho: { x: -0.2, y: 0 } },
      { x: 0, y: 0.5, hi: { x: 0, y: 0.2 }, ho: { x: 0, y: -0.2 } },
    ] }] };
  a(api.shapeHasCorners(circle) === false, "a circle path claimed to have corners");
});

/* ---------- subpath choice ---------- */

t("the corners belong to the largest closed contour", () => {
  const donut = { id: 4, type: "path", x: 0, y: 0, w: 400, h: 400, rot: 0,
    subpaths: [
      { closed: true, pts: [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: 0.6, y: 0.6 }, { x: 0.4, y: 0.6 }] },
      { closed: true, pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] },
    ] };
  a(api.pathCornerSub(donut) === 1, "the small inner contour was picked over the outer one");
  const pts = api.cornerPointsOf(donut);
  a(pts.length === 4 && Math.abs(pts[1][0] - 400) < 1e-6,
    `corner points came from the wrong contour: ${JSON.stringify(pts)}`);
});

t("an open path's endpoints are never treated, but its interior corners are", () => {
  /* This test used to assert `pathCornerSub === -1` and `shapeHasCorners ===
     false` on an open path. Its NAME was about endpoints; its assertions
     locked out open paths entirely, and so it protected the bug for four
     sessions: every eraser, knife and pen result is open, so `C` refused all
     of them and blamed curvature in the toast. Reported from a real document —
     an erased outline whose two interior anchors turn 110° and 70°.

     The endpoints are still untreatable. They have one edge, not two. */
  const open = { id: 5, type: "path", x: 0, y: 0, w: 300, h: 300, rot: 0,
    subpaths: [{ closed: false, pts: [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }] }],
    corners: [round(30), round(30), round(30)] };
  const sp = open.subpaths[0];
  // Existence check: if the fixture ever goes collinear there is no corner to
  // find and every assertion below would pass while measuring nothing.
  const tg = api.cornerTangents(sp, 1);
  a(Math.abs(tg.ux*tg.vy - tg.uy*tg.vx) > 0.02,
    "the fixture's middle anchor does not turn, so this test cannot fail");

  a(api.pathCornerSub(open) === 0, "an open contour was not offered for corners");
  a(api.shapeHasCorners(open) === true, "an open path reported no corners");
  a(api.pathCornerOK(sp, 1) === true, "the interior anchor was refused");
  a(api.pathCornerOK(sp, 0) === false, "the first endpoint was offered a corner");
  a(api.pathCornerOK(sp, 2) === false, "the last endpoint was offered a corner");
  // Exactly one anchor is roundable, so exactly one arc reaches the path data.
  a(arcs(api.pathD(open)) === 1, `expected 1 arc on the interior anchor, got ${arcs(api.pathD(open))}`);
});

t("a closed contour still wins over an open one in the same shape", () => {
  /* The open case is a FALLBACK. Opening the gate by ranking open and closed
     contours together would let a stray pen stroke outrank the outline it sits
     on, which would move every existing document's corners. Closed first,
     always; open only when there is no closed contour at all.

     The open stroke here is deliberately the BIGGER of the two — an earlier
     draft made them the same size, and a sabotage that ranked them together
     survived, because the tie went the right way by luck. */
  const mixed = { id: 6, type: "path", x: 0, y: 0, w: 400, h: 400, rot: 0,
    subpaths: [
      { closed: false, pts: [{ x: 0, y: 0 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }] },
      { closed: true, pts: [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: 0.6, y: 0.6 }, { x: 0.4, y: 0.6 }] },
    ] };
  a(api.pathCornerSub(mixed) === 1, "an open contour outranked a closed one");
});

t("among open contours the largest is chosen, not the busiest", () => {
  // Ranked by bounding box. A short scribble with many anchors must not take
  // the corners away from the long outline beside it.
  const two = { id: 7, type: "path", x: 0, y: 0, w: 400, h: 400, rot: 0,
    subpaths: [
      { closed: false, pts: [{ x: 0, y: 0 }, { x: 0.05, y: 0.03 }, { x: 0.1, y: 0 },
                             { x: 0.15, y: 0.03 }, { x: 0.2, y: 0 }, { x: 0.25, y: 0.03 }] },
      { closed: false, pts: [{ x: 0, y: 1 }, { x: 0.5, y: 0.4 }, { x: 1, y: 1 }] },
    ] };
  a(api.pathCornerSub(two) === 1, "the small many-anchor contour took the corners");
});

t("a two-point contour never takes the corners from a real one", () => {
  /* Two points is one segment and no corner at all. The erased document that
     reported this bug contains several of them beside the real fragments, and
     a two-point run can easily have the larger bounding box. */
  const two = { id: 8, type: "path", x: 0, y: 0, w: 400, h: 400, rot: 0,
    subpaths: [
      { closed: false, pts: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
      { closed: false, pts: [{ x: 0.1, y: 0.6 }, { x: 0.4, y: 0.2 }, { x: 0.7, y: 0.6 }] },
    ] };
  a(api.pathCornerSub(two) === 1, "a two-point contour was picked as the corner contour");
  a(api.shapeHasCorners(two) === true, "the real corner became invisible");
});

t("a shallow corner is still a corner", () => {
  /* The turn cutoff is 0.02, which is about 1.2 degrees — it exists to reject
     anchors that sit mid-edge, not to demand a sharp angle. Every other
     fixture in this file turns by more than 60 degrees, so a cutoff raised far
     enough to reject ordinary corners passed all of them. This one turns ~18
     degrees and must still round. */
  const shallow = { id: 9, type: "path", x: 0, y: 0, w: 400, h: 400, rot: 0,
    subpaths: [{ closed: false, pts: [{ x: 0, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.34 }] }],
    corners: [sharp, round(20), sharp] };
  const tg = api.cornerTangents(shallow.subpaths[0], 1);
  const deg = Math.acos(Math.max(-1, Math.min(1, tg.ux*tg.vx + tg.uy*tg.vy))) * 180 / Math.PI;
  a(deg > 5 && deg < 40, `the fixture should turn shallowly, it turns ${deg.toFixed(1)}°`);
  a(api.pathCornerOK(shallow.subpaths[0], 1) === true, `a ${deg.toFixed(1)}° corner was refused`);
  a(arcs(api.pathD(shallow)) === 1, "a shallow corner did not round");
});

t("a shape with no corners array renders byte-for-byte as before", () => {
  /* The closing `L` back to the start point is what the ORIGINAL pathD emitted
     too — verified against the pre-change build rather than assumed. Written
     out in full because this rewrite touched every path in the document, and
     any drift here is a silent visual regression everywhere at once. */
  const d = api.pathD(triPath());
  a(d === "M200.00,0.00 L400.00,300.00 L0.00,300.00 L200.00,0.00 Z",
    `plain output changed: ${d}`);
});

/* ---------- the fillet's actual shape, on a CURVED corner ---------- */

/* A quarter-circle bulge meeting a straight edge — the knife's output, in
   miniature. Reused by the four tests below because each of them needs a
   corner where at least one side is a real arc. */
const bulged = corners => ({
  id: 7, type: "path", x: 0, y: 0, w: 400, h: 400, rot: 0,
  subpaths: [{ closed: true, pts: [
    { x: 0, y: 0 },
    { x: 1, y: 0, ho: { x: 0, y: 0.2761 } },      // arcs down the right side
    { x: 0.5, y: 0.5, hi: { x: 0.2761, y: 0 } },
    { x: 0, y: 1 },
  ] }],
  corners: corners || null,
});

t("the radius is clamped on a CURVED side too", () => {
  /* pathFillet clamps to half the shorter edge, but it only ever sees the
     straight-straight case now — the curved path has its own clamp, measured
     against arc length, and nothing was checking it.

     Measured on TWO ADJACENT corners at an absurd radius, because that is what
     the clamp is for: each may take at most half of the edge they share, so
     they meet in the middle at worst. Unclamped they eat past each other and
     the outline folds through itself — 33% of the sharp area against 72%,
     while a single corner's cut-back looks merely large. */
  const sharpArea = polyArea(flatten(api.pathD(bulged())));
  const huge = flatten(api.pathD(bulged([round(9999), round(9999), sharp, sharp])));
  a(huge.every(pt => Number.isFinite(pt[0]) && Number.isFinite(pt[1])), "non-finite output");
  a(polyArea(huge) > sharpArea * 0.55,
    `two adjacent corners ate through the side between them: ${(polyArea(huge)/sharpArea*100).toFixed(0)}% of the sharp area left`);
  a(minDist(huge, [200, 0]) < 1,
    "the outline no longer reaches the midpoint of the edge the two corners share");
  // and a bigger radius still cuts back further, or the clamp has eaten the control
  const small = minDist(flatten(api.pathD(bulged([sharp, round(20), sharp, sharp]))), [400, 0]);
  const big = minDist(flatten(api.pathD(bulged([sharp, round(60), sharp, sharp]))), [400, 0]);
  a(big > small, "a larger radius did not cut back further at all");
});

t("the segment LEAVING a treated corner starts at the trim point", () => {
  /* Both ends of a segment can be trimmed. Trimming only the end that ARRIVES
     leaves the outgoing side drawn with its original control points, so it
     starts at the right place and then swings back out toward the anchor the
     fillet just removed.

     Measured as AREA, not as distance to the vertex: the outline's closest
     approach is unchanged by this fault (25.75px either way), because the
     trim point itself is still correct — it is the curve between them that
     bulges. Rounding a corner can only ever remove material, so a rounded
     shape with MORE area than the sharp one is proof the fillet went outside
     the artwork. */
  const sharpArea = polyArea(flatten(api.pathD(bulged())));
  const rounded = polyArea(flatten(api.pathD(bulged([sharp, round(60), sharp, sharp]))));
  a(rounded < sharpArea,
    `rounding ADDED area (${rounded.toFixed(0)} vs ${sharpArea.toFixed(0)}) — the fillet bulges outside the shape`);
  a(rounded > sharpArea * 0.9, `rounding one corner removed far too much: ${rounded.toFixed(0)} vs ${sharpArea.toFixed(0)}`);
});

t("the join is arc-shaped, not an arbitrary curve", () => {
  /* The control length comes from the turn angle and the chord, which is what
     makes the fillet a circular ARC rather than a slack bulge. A fixed
     fraction of the chord passes every "did it round" test and gives a
     visibly flatter corner.

     Checked against the closed form rather than a hand-picked range: for a
     circular arc of turn phi, sagitta/chord is exactly tan(phi/4)/2. The
     tolerance is 3%, which a cubic approximation comfortably meets and
     k = chord/3 (about 15% short here) does not. */
  const sp = bulged().subpaths[0];
  const cut = api.pathCornerCut(sp, 1, 400, 400, 60, "round");
  a(cut && /^C/.test(cut.d), `expected a cubic join, got ${cut && cut.d}`);
  const inS = api.cornerSeg(sp.pts[0], sp.pts[1], 400, 400);
  const outS = api.cornerSeg(sp.pts[1], sp.pts[2], 400, 400);
  const tA = api.cornerSegTangent(inS, cut.tIn), tB = api.cornerSegTangent(outS, cut.tOut);
  const phi = Math.acos(Math.max(-1, Math.min(1, tA[0]*tB[0] + tA[1]*tB[1])));
  a(phi > 1, `the fixture barely turns (${(phi*180/Math.PI).toFixed(1)} deg) — nothing to measure`);

  const n = cut.d.match(/-?[\d.]+/g).map(Number);
  const A = cut.A, c1 = [n[0], n[1]], c2 = [n[2], n[3]], B = [n[4], n[5]];
  const at = t => { const u = 1 - t; return [
    u*u*u*A[0] + 3*u*u*t*c1[0] + 3*u*t*t*c2[0] + t*t*t*B[0],
    u*u*u*A[1] + 3*u*u*t*c1[1] + 3*u*t*t*c2[1] + t*t*t*B[1]]; };
  const mid = at(0.5), chord = Math.hypot(B[0]-A[0], B[1]-A[1]);
  a(chord > 1, "degenerate join");
  const sag = Math.abs((B[0]-A[0])*(A[1]-mid[1]) - (A[0]-mid[0])*(B[1]-A[1])) / chord;
  const want = Math.tan(phi/4) / 2;
  a(Math.abs(sag/chord - want) < want * 0.03,
    `sag/chord is ${(sag/chord).toFixed(4)}, a circular arc of ${(phi*180/Math.PI).toFixed(1)} deg wants ${want.toFixed(4)}`);
});

t("invert scoops the other way from round, on a curved corner too", () => {
  /* On a straight corner this is a flipped sweep flag; on a curved one the
     tangents are reflected about the chord. Skipping the reflection produces
     something that still renders and still looks rounded — identical to
     round, which is the failure that would never be noticed. */
  const rd = api.pathCornerCut(bulged().subpaths[0], 1, 400, 400, 60, "round");
  const iv = api.pathCornerCut(bulged().subpaths[0], 1, 400, 400, 60, "invert");
  a(rd && iv, "one of the two styles produced nothing");
  a(rd.d !== iv.d, "invert and round produced identical geometry");
  // they must bulge to OPPOSITE sides of the chord A->B
  const off = cut => { const n = cut.d.match(/-?[\d.]+/g).map(Number);
    const A = cut.A, c1 = [n[0], n[1]], B = [n[4], n[5]];
    return (B[0]-A[0])*(c1[1]-A[1]) - (B[1]-A[1])*(c1[0]-A[0]); };
  a(off(rd) * off(iv) < 0, "invert bulges to the same side of the chord as round");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Sharp vs curved anchors — spec item 2, "'straight' vs 'curve' modes during
 * drawing".
 *
 * Reported from use, with screenshots: dragging a midpoint dot on a straight
 * line could only ever produce a peak. `splitSegment` gave the new anchor
 * `hi:null, ho:null` whenever the segment it split was straight, so the corner
 * was sharp by construction and no amount of dragging could bend it.
 *
 * The load-bearing claim of the fix is geometric and is tested as geometry:
 * inserting a CURVED anchor must not move the outline. If it did, switching
 * modes would silently reshape the drawing, and the two modes would not be
 * safe to switch between. Curves are compared by SAMPLING the cubic, not by
 * comparing handle values — two different handle sets can draw the same curve,
 * and one that draws a different curve is the only thing worth failing on.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

function grab(name){
  const i = pro.indexOf("function " + name + "(");
  if (i < 0) throw new Error("function not found in page: " + name);
  for (let j = i; j < pro.length; j++){
    if (pro[j] !== "}") continue;
    const src = pro.slice(i, j + 1);
    try { new Function(src + "; return " + name + ";"); return src; } catch (e){}
  }
  throw new Error("could not close function: " + name);
}

const API = new Function([
  grab("splitSegment"), grab("segCtrls"), grab("cubicAt"),
  "return { splitSegment, segCtrls, cubicAt };",
].join("\n"))();

const sub = pts => ({ subpaths: [{ pts, closed: false }] });
const line = () => sub([{ x:0, y:0.5, hi:null, ho:null }, { x:1, y:0.5, hi:null, ho:null }]);
/* A DIAGONAL line as well as a horizontal one, and not for completeness'
   sake. Every geometry test here was written against the horizontal case
   first, and a sabotage sweep found two of them blind: on a horizontal
   segment `b.y - a.y` is zero, so a handle whose Y component is wrong — or
   flipped — is indistinguishable from a correct one. Both a mis-scaled
   tangent and a kinked anchor slipped through green. The diagonal has a
   non-zero component on both axes and catches them. */
const diag = () => sub([{ x:0, y:0, hi:null, ho:null }, { x:1, y:1, hi:null, ho:null }]);

/* Sample a subpath as drawn: every segment, through its real control points. */
function sample(sp, per = 40){
  const out = [], n = sp.pts.length, segs = sp.closed ? n : n - 1;
  for (let i = 0; i < segs; i++){
    const A = sp.pts[i], B = sp.pts[(i+1)%n];
    const [c1, c2] = API.segCtrls(A, B);
    for (let k = 0; k <= per; k++) out.push(API.cubicAt(A, c1, c2, B, k/per));
  }
  return out;
}
/* Compare two outlines by the SHAPE they draw — a symmetric Hausdorff distance,
   every sample of one measured to the nearest point on the other.

   NOT by matching sample index to sample index. A first version did that and
   reported a straight line moving by 0.11 when a sharp anchor was added to it,
   which is impossible. The cause: `segCtrls` hands back the ANCHORS as the
   control points of a straight segment, so the cubic is `3t² - 2t³` — an
   ease-in-out along the line rather than a uniform sweep. Split the line and
   you get two eased halves, which visit different points at the same parameter
   while drawing exactly the same line. The test was measuring
   parameterisation, not shape, and would have failed on correct code forever. */
function segDist(px, py, ax, ay, bx, by){
  const vx = bx-ax, vy = by-ay, L2 = vx*vx + vy*vy;
  const t = L2 ? Math.max(0, Math.min(1, ((px-ax)*vx + (py-ay)*vy) / L2)) : 0;
  return Math.hypot(px - (ax + t*vx), py - (ay + t*vy));
}
function toPolyline(pt, poly){
  let best = Infinity;
  for (let i = 0; i < poly.length-1; i++)
    best = Math.min(best, segDist(pt.x, pt.y, poly[i].x, poly[i].y, poly[i+1].x, poly[i+1].y));
  return best;
}
/* Two tolerances, and the difference is not arbitrary.

   A STRAIGHT segment samples to a polyline that IS the segment, so the
   comparison is exact and anything above 1e-9 is a real change. A CURVED one
   cannot be: the chords cut the corner, so the measure reports the sagitta of
   the sampling rather than a difference between the curves. Measured, doubling
   the sample count each time: 1.005e-5, 2.514e-6, 6.287e-7, 1.572e-7 — a clean
   quartering, which is the 1/N² of chord error and not a discrepancy that
   converges to anything. Sampled at 800 the floor is ~6e-7, so 1e-5 is two
   decades of headroom while still being four decades below anything visible in
   a path space where the whole shape is one unit. */
const TOL_EXACT = 1e-9, TOL_CURVE = 1e-5;

function maxOutlineGap(spA, spB, per = 800){
  const A = sample(spA, per), B = sample(spB, per);
  let worst = 0, at = null;
  for (const q of B){ const d = toPolyline(q, A); if (d > worst){ worst = d; at = q; } }
  for (const q of A){ const d = toPolyline(q, B); if (d > worst){ worst = d; at = q; } }
  return { worst, at: at ? `(${at.x.toFixed(4)}, ${at.y.toFixed(4)})` : "-" };
}

/* ---------------------------------------------------------------------------
   1. The reported bug.
--------------------------------------------------------------------------- */

t("sharp mode still adds a corner — the old behaviour is the default", () => {
  const s = line();
  const i = API.splitSegment(s, 0, 0, false);
  const np = s.subpaths[0].pts[i];
  a(!np.hi && !np.ho, "the default stopped producing a corner");
});

t("curved mode adds an anchor WITH handles — the reported bug", () => {
  const s = line();
  const i = API.splitSegment(s, 0, 0, true);
  const np = s.subpaths[0].pts[i];
  a(np.hi && np.ho, "dragging a midpoint still can only make a corner");
  a(np.sm === true, "the anchor is not marked smooth, so dragging one handle will not mirror the other");
});

t("the mode defaults to sharp when the caller says nothing", () => {
  /* Every pre-existing call site passes three arguments. If the default
     flipped, adding an anchor anywhere else in the app would silently start
     rounding paths. */
  const s = line();
  const i = API.splitSegment(s, 0, 0);
  a(!s.subpaths[0].pts[i].hi, "an un-passed mode now curves");
});

/* ---------------------------------------------------------------------------
   2. The load-bearing claim: inserting must not move the outline.
--------------------------------------------------------------------------- */

t("inserting a CURVED anchor does not change the drawn outline", () => {
  const before = line().subpaths[0];
  const s = line();
  API.splitSegment(s, 0, 0, true);
  const { worst, at } = maxOutlineGap(before, s.subpaths[0]);
  a(worst < TOL_EXACT, `the line moved when a curved anchor was added — ${worst} at ${at}`);
});

t("inserting a SHARP anchor does not change the drawn outline either", () => {
  const before = line().subpaths[0];
  const s = line();
  API.splitSegment(s, 0, 0, false);
  const { worst } = maxOutlineGap(before, s.subpaths[0]);
  a(worst < TOL_EXACT, "the line moved when a sharp anchor was added — " + worst);
});

t("switching modes between two inserts still leaves the line straight", () => {
  const before = line().subpaths[0];
  const s = line();
  API.splitSegment(s, 0, 0, true);
  API.splitSegment(s, 0, 1, false);
  const { worst } = maxOutlineGap(before, s.subpaths[0]);
  a(worst < TOL_EXACT, "mixing modes bent a line nobody dragged — " + worst);
});

t("inserting a curved anchor on a DIAGONAL does not change the outline either", () => {
  const before = diag().subpaths[0];
  const s = diag();
  API.splitSegment(s, 0, 0, true);
  const { worst, at } = maxOutlineGap(before, s.subpaths[0]);
  a(worst < TOL_EXACT, `the diagonal moved when a curved anchor was added — ${worst} at ${at}`);
});

t("the inserted handles are TANGENT to the segment, on both axes", () => {
  /* The horizontal case cannot see this: with `b.y - a.y === 0`, a handle with
     a wrong Y is still collinear with the line and still draws it. */
  const s = diag();
  const i = API.splitSegment(s, 0, 0, true);
  const p = s.subpaths[0].pts[i];
  const cross = p.ho.x * 1 - p.ho.y * 1;          // segment direction is (1,1)
  a(Math.abs(cross) < 1e-12, `the outgoing handle is not tangent — cross ${cross}`);
  a(p.ho.x > 0, "the outgoing handle points backwards along the segment");
});

t("the two handles are exact mirrors, on both axes", () => {
  const s = diag();
  const i = API.splitSegment(s, 0, 0, true);
  const p = s.subpaths[0].pts[i];
  a(Math.abs(p.hi.x + p.ho.x) < 1e-12 && Math.abs(p.hi.y + p.ho.y) < 1e-12,
    `the anchor is kinked from the moment it is created: hi=${JSON.stringify(p.hi)} ho=${JSON.stringify(p.ho)}`);
});

/* ---------------------------------------------------------------------------
   3. And the drag then actually bends it.

   This is what the screenshots were about: the same drag, two outcomes.
--------------------------------------------------------------------------- */

/* Drag an anchor by moving its point. Handles are stored as OFFSETS, so they
   ride along and keep their direction — which is what turns the peak into a
   hump without any extra work at drag time. */
const dragTo = (s, i, x, y) => { const p = s.subpaths[0].pts[i]; p.x = x; p.y = y; return s; };

/* How far the drawn curve departs from the straight chord between two anchors:
   0 for a corner, positive for a bend. */
function bulge(sp, segIndex){
  const A = sp.pts[segIndex], B = sp.pts[segIndex+1];
  const [c1, c2] = API.segCtrls(A, B);
  let worst = 0;
  for (let k = 1; k < 40; k++){
    const q = API.cubicAt(A, c1, c2, B, k/40);
    const ux = B.x - A.x, uy = B.y - A.y, L = Math.hypot(ux, uy) || 1;
    worst = Math.max(worst, Math.abs(((q.x-A.x)*uy - (q.y-A.y)*ux) / L));
  }
  return worst;
}

t("dragging a SHARP inserted anchor gives straight sides — a peak", () => {
  const s = line();
  const i = API.splitSegment(s, 0, 0, false);
  dragTo(s, i, 0.5, 0.1);
  a(bulge(s.subpaths[0], 0) < 1e-9, "a sharp drag bent a side");
  a(bulge(s.subpaths[0], 1) < 1e-9, "a sharp drag bent a side");
});

t("dragging a CURVED inserted anchor bends both sides — a hump", () => {
  const s = line();
  const i = API.splitSegment(s, 0, 0, true);
  dragTo(s, i, 0.5, 0.1);
  a(bulge(s.subpaths[0], 0) > 1e-3, "the first side stayed straight — this is the reported bug unfixed");
  a(bulge(s.subpaths[0], 1) > 1e-3, "the second side stayed straight");
});

t("a dragged CURVED anchor on a diagonal stays smooth through the anchor", () => {
  const s = diag();
  const i = API.splitSegment(s, 0, 0, true);
  dragTo(s, i, 0.2, 0.8);
  const p = s.subpaths[0].pts[i];
  a(Math.abs(p.hi.x + p.ho.x) < 1e-12 && Math.abs(p.hi.y + p.ho.y) < 1e-12,
    "dragging kinked the anchor");
  a(bulge(s.subpaths[0], 0) > 1e-3 && bulge(s.subpaths[0], 1) > 1e-3, "the diagonal did not bend");
});

t("the hump is smooth THROUGH the anchor, not kinked at it", () => {
  /* The tangent arriving must be the tangent leaving. A mirrored handle pair
     is what makes that true, and it is the difference between a curve and two
     arcs meeting at a corner. */
  const s = line();
  const i = API.splitSegment(s, 0, 0, true);
  dragTo(s, i, 0.5, 0.1);
  const p = s.subpaths[0].pts[i];
  const inAng  = Math.atan2(-p.hi.y, -p.hi.x);
  const outAng = Math.atan2(p.ho.y, p.ho.x);
  let d = Math.abs(inAng - outAng) % (2*Math.PI);
  if (d > Math.PI) d = 2*Math.PI - d;
  a(d < 1e-9, `the anchor kinks by ${(d*180/Math.PI).toFixed(3)}° instead of running smoothly through`);
});

/* ---------------------------------------------------------------------------
   4. A segment that was already curved is not affected by the mode.
--------------------------------------------------------------------------- */

t("splitting a CURVED segment keeps its curve in sharp mode", () => {
  const curvedSub = () => sub([
    { x:0, y:0.5, hi:null, ho:{ x:0.2, y:-0.4 } },
    { x:1, y:0.5, hi:{ x:-0.2, y:-0.4 }, ho:null },
  ]);
  const before = curvedSub().subpaths[0];
  const s = curvedSub();
  API.splitSegment(s, 0, 0, false);
  const { worst } = maxOutlineGap(before, s.subpaths[0]);
  a(worst < TOL_CURVE, "sharp mode straightened a curve nobody asked to straighten — " + worst);
  a(s.subpaths[0].pts[1].hi, "the split point on a curve lost its handles");
});

/* ---------------------------------------------------------------------------
   5. Wiring.
--------------------------------------------------------------------------- */

t("the midpoint drag passes the current mode", () => {
  a(/splitSegment\(s, si, \+t\.dataset\.pmid, pathAnchorMode === "curve"\)/.test(pro),
    "the insert still ignores the mode");
});

t("the mode defaults to sharp and is remembered", () => {
  a(/let pathAnchorMode = "sharp"/.test(pro), "the default is not sharp");
  a(/localStorage\.setItem\("fc-pro-anchor-mode"/.test(pro), "the choice is not remembered");
  a(/localStorage\.getItem\("fc-pro-anchor-mode"/.test(pro), "the choice is never read back");
});

t("a corrupt stored value cannot poison the mode", () => {
  const m = pro.match(/const v = localStorage\.getItem\("fc-pro-anchor-mode"\);[^\n]*/);
  a(m && /v === "curve" \|\| v === "sharp"/.test(m[0]),
    "anything in localStorage is accepted as a mode");
});

t("N toggles the mode, and only while anchor editing is on", () => {
  const i = pro.indexOf('e.key.toLowerCase()==="n" && pathEditId != null');
  a(i > 0, "N is not bound, or is not scoped to anchor editing");
});

t("N does not collide with an existing shortcut", () => {
  const keys = (pro.match(/e\.key\.toLowerCase\(\)\s*===\s*"n"/g) || []).length;
  a(keys === 1, `"n" is bound ${keys} times`);
});

t("the panel shows the mode, so it is not an invisible state", () => {
  a(/data-anchmode="sharp"/.test(pro) && /data-anchmode="curve"/.test(pro),
    "no visible control for the mode");
  a(/pathEditId != null && shapes\.some/.test(pro),
    "the section is not gated on anchor editing being on");
  a(/\[data-anchmode\]/.test(pro), "the buttons are not wired");
});

t("the panel points at the double-click escape hatch", () => {
  a(/Double-click any existing anchor/.test(pro),
    "nothing tells the user how to convert an anchor they already placed");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

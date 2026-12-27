/* refitPathBox — give a shape a frame that is ORIENTED to its own geometry.
 *
 * REPORTED: a diagonal path's selection box is a big axis-aligned rectangle it
 * barely fills. A radial-repeat ARM does not have this problem, and the reason
 * it does not is the whole shape of the fix: the arm carries a `rot`, and the
 * overlay is already drawn inside `translate(x,y) rotate(rot,w/2,h/2)`. Every
 * other producer hands back `rot: 0`. There is no oriented-handle renderer to
 * build — this is a PRODUCER problem (rule 75).
 *
 * `refitPathBox` is the chokepoint: 7 call sites in the page funnel through it,
 * including `ringsToPathShape`, so orienting inside it reaches Shape Builder,
 * the eraser, Outline Stroke, booleans, crop, blend and text outlines.
 *
 * THE TWO TRAPS, both of which ship silently if only "take the minimum" is
 * written, and both of which have a fixture below:
 *
 *   1. The quarter turn. A horizontal bar's minimum-area rectangle is ALSO its
 *      axis-aligned one, read at -90 degrees with the sides swapped — identical
 *      area. Always taking the minimum stands every rectangle in the document
 *      on its end.
 *   2. The fractional tilt. A near-axis shape's minimum sits a degree or two
 *      off, for a fraction of a percent of area, and leaves a permanent
 *      fractional `rot` in the format panel.
 *
 * WHY 0.80, measured rather than tuned. The ratio (oriented area / axis-aligned
 * area) is a continuum across real shapes, not two clusters, so the number has
 * to mean something. What separates cleanly is whether the minimum is STABLE:
 * rotate a shape by 3 degrees and see whether its minimum-area angle follows by
 * 3 degrees or jumps to a different edge. Swept over eight shape families,
 * 0..90 degrees in 3-degree steps, counting adoptions whose angle jumped:
 *
 *      T      jumps >5deg   max jump   families oriented
 *      0.50        0           0.0deg        1
 *      0.80        0           1.7deg        3
 *      0.85        0           1.7deg        3
 *      0.90        4          45.0deg        4
 *      0.95       10          45.0deg        4
 *      0.99       43          45.0deg        7
 *
 * Everything up to 0.85 is stable and everything from 0.90 spins, because a
 * near-isotropic shape (pentagon, octagon, circle) has several near-equal
 * minima and picks whichever edge wins by a rounding error. 0.80 is inside the
 * stable band with margin on both sides — 0.054 below the octagon's lowest
 * ratio (0.854, the first unstable family) and 0.079 above the L-shape's
 * (0.721, the last stable one). It is also below every rejected shape on the
 * user's own document (0.975, 0.994, 1.000) and far above the adopted one
 * (0.090). Both traps land at ratio 1.0000 and are refused by it.
 *
 * IDEMPOTENCE is structural, not a threshold accident: after adoption the frame
 * IS the minimum-area rectangle, so a second pass measures that rectangle
 * against itself and reads exactly 1.0. Tested anyway, six passes deep, because
 * "structural" is a claim about my own code (rule 49).
 *
 * Run against another build with:  FC_PRO=… node oriented-frame.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
/* FC_PRO, or a sweep cannot swap the source under this file (rule 73). */
const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

/* LAZY lift (rule 19): a missing function must fail its own test, not kill the
   file before the first assertion runs. */
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  if (i < 0) return `function ${name}(){ throw new Error("${name} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const NAMES = ["refitPathBox", "pathLocalBBox", "cubicAt", "segCtrls", "pL2W",
               "shapeCorners", "shapesBBox"];
const F = new Function([...NAMES.map(grab), `return {${NAMES.join(",")}};`].join("\n"))();

/* ---------- fixtures ----------
   Awkward numbers throughout (rule 12) and DIAGONAL unless the axis case is
   the thing under test (rule 13). */
const rot = (q, deg, cx = 0, cy = 0) => {
  const r = deg * Math.PI / 180, dx = q.x - cx, dy = q.y - cy;
  return { x: cx + dx * Math.cos(r) - dy * Math.sin(r),
           y: cy + dx * Math.sin(r) + dy * Math.cos(r) };
};
/* a rectangle w x h, turned `deg` about its own centre, as four corners */
const barPts = (w, h, deg) =>
  [{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}].map(q => rot(q, deg, w/2, h/2));

/* Wrap frame-space points in a shape whose box is their axis-aligned extent.
   `frameRot` is the rotation the shape ALREADY carries, which is a different
   thing from the orientation of the geometry inside it. */
function shapeOf(pts, frameRot = 0, closed = true){
  let x1=Infinity, y1=Infinity, x2=-Infinity, y2=-Infinity;
  for (const q of pts){ if(q.x<x1)x1=q.x; if(q.x>x2)x2=q.x; if(q.y<y1)y1=q.y; if(q.y>y2)y2=q.y; }
  const w = x2-x1, h = y2-y1;
  return { id: 1, type: "path", x: 120.5, y: -80.25, w, h, rot: frameRot,
           subpaths: [{ closed, pts: pts.map(q => ({ x:(q.x-x1)/w, y:(q.y-y1)/h })) }] };
}
/* Where the artwork actually is on screen — anchors AND handle tips, because a
   frame that contains the anchors and not the curve is the bug next door. */
const outline = s => s.subpaths.flatMap(sp => sp.pts.flatMap(q => {
  const out = [F.pL2W(s, q.x, q.y)];
  if (q.hi) out.push(F.pL2W(s, q.x + q.hi.x, q.y + q.hi.y));
  if (q.ho) out.push(F.pL2W(s, q.x + q.ho.x, q.y + q.ho.y));
  return out;
}));
const moved = (before, after, tol = 1e-6) => {
  if (before.length !== after.length) return "point count changed";
  let worst = 0, at = -1;
  for (let i = 0; i < before.length; i++){
    const d = Math.hypot(before[i].x - after[i].x, before[i].y - after[i].y);
    if (d > worst){ worst = d; at = i; }
  }
  return worst > tol ? `point ${at} moved ${worst.toFixed(6)}px` : null;
};
/* Angle difference folded into (-90,90] — the frame of a rectangle is the same
   frame read a quarter turn round, so 89 and -1 are the same answer. */
const dAng = (x, y) => { let d = (x - y) % 90; if (d > 45) d -= 90; if (d <= -45) d += 90; return d; };
const clone = s => JSON.parse(JSON.stringify(s));

/* ================= the fix itself ================= */

t("a diagonal bar is given an oriented frame, and the artwork does not move", () => {
  const s = shapeOf(barPts(903.7, 41.3, 37.4));
  const before = outline(s);
  a(F.refitPathBox(s) === true, "it declined to refit a visibly loose diagonal frame");
  a(dAng(s.rot, 37.4) < 0.5 && dAng(s.rot, 37.4) > -0.5,
    `frame was left at rot ${s.rot.toFixed(2)}, not the bar's own 37.4`);
  const long = Math.max(s.w, s.h), short = Math.min(s.w, s.h);
  a(Math.abs(long - 903.7) < 0.5, `long side is ${long.toFixed(2)}, not 903.7`);
  a(Math.abs(short - 41.3) < 0.5, `short side is ${short.toFixed(2)}, not 41.3`);
  const m = moved(before, outline(s));
  a(!m, "orienting the frame moved the artwork: " + m);
});

t("the oriented frame is TIGHT — it is not just the old box with an angle on it", () => {
  const s = shapeOf(barPts(903.7, 41.3, 37.4));
  const was = s.w * s.h;
  F.refitPathBox(s);
  /* An ABSOLUTE ceiling, not one derived from the threshold in the source, or
     a sabotage on that constant would drag the bound along with it (rule 71).
     A 903.7 x 41.3 bar at 37.4 degrees has an axis-aligned extent of
     743.5 x 581.4; the oriented box is 37324 against 432265, or 8.6%. */
  a(s.w * s.h < 0.15 * was,
    `oriented frame is ${(100*s.w*s.h/was).toFixed(1)}% of the axis-aligned one, not under 15%`);
  a(s.w * s.h < 45000, `oriented frame area is ${(s.w*s.h).toFixed(0)}px2, over the 45000 ceiling`);
});

t("a frame that already carries a rot orients RELATIVE to it, not from zero", () => {
  /* The disagree-fixture for `rot + theta` against plain `theta` (rule 72):
     the frame is already turned 20.6 and the bar inside it sits at 37.4, so
     the two candidate answers are 58.0 and 37.4 and cannot coincide. */
  const s = shapeOf(barPts(903.7, 41.3, 37.4), 20.6);
  const before = outline(s);
  a(F.refitPathBox(s) === true, "it declined to refit");
  const d = dAng(s.rot, 58.0);
  a(d < 0.5 && d > -0.5, `frame ended at rot ${s.rot.toFixed(2)}; 20.6 + 37.4 = 58.0`);
  const m = moved(before, outline(s));
  a(!m, "orienting a frame that already had a rot moved the artwork: " + m);
});

t("the angle is CANONICAL — a bar at 68.9 degrees reads as -21.1, not 68.9", () => {
  /* Without folding into (-45,45] the same rectangle is described a quarter
     turn round with its sides swapped. Both describe the artwork correctly, so
     no geometry test can tell them apart — this is the only assertion that
     can, and the format panel is what reads the difference.

     68.9 and not 79.1, which is where this fixture started. At 79.1 the
     winning hull edge is a SHORT side, so the fold runs twice — and two side
     swaps are the identity, which left "the sides are not swapped" surviving
     its own sabotage against a green suite. Measured across sixteen tilts: the
     swap changes the answer at 52.3, 68.9, 73.2 and 86.4 and is invisible at
     7.3, 17.9, 23.4, 31.6, 37.4, 43.1 and 79.1. Rule 72 — the two candidate
     answers have to actually disagree on the fixture that is meant to
     separate them. */
  const s = shapeOf(barPts(903.7, 41.3, 68.9));
  F.refitPathBox(s);
  const r = ((s.rot % 360) + 360) % 360;
  a(Math.abs(r - 338.9) < 0.5, `rot is ${r.toFixed(2)}, not the canonical 338.9 (= -21.1)`);
  /* The sides swap WITH the angle, and the direction is the whole point: a bar
     that is nearly vertical cannot be described by a wide frame at a small
     angle. Read as 68.9 the frame is 903.7 x 41.3; folded to -21.1 it is
     41.3 x 903.7. The first fixture written here asserted w > h, which is what
     the unfolded answer gives — a fixture reporting a failure that was correct
     behaviour. Both assertions flip together if the fold is removed, which is
     what makes them a test of it. */
  a(s.h > s.w, `sides were not swapped with the angle: w=${s.w.toFixed(1)} h=${s.h.toFixed(1)}`);
  a(Math.abs(s.h - 903.7) < 0.5, `the long side is ${s.h.toFixed(2)}, not 903.7`);
});

t("an ASYMMETRIC frame turns about the right point", () => {
  /* The fixture that pins `pL2W` on the new centre. A BAR cannot: its
     minimum-area rectangle is centred on the frame's own centre, and a
     rotation about a point maps that point to itself — so mapping the centre
     through the old shape's transform and simply adding it to `s.x, s.y` give
     the SAME answer, and "the new centre is not mapped through pL2W" survived
     against a green suite. A triangle's minimum-area rectangle is flush with
     its longest edge and sits well off the frame's centre, so the two answers
     separate: measured, the artwork moves 17.36px at a frame rot of 20.6 and
     38.95px at 47.3, and 0.00px at 0 — which is why the frame rot has to be
     non-zero here as well (rule 72). */
  for (const frameRot of [20.6, 47.3]){
    const s = shapeOf([{x:0,y:0},{x:811.3,y:0},{x:243.7,y:97.1}].map(q => rot(q, 37.4, 400, 48)), frameRot);
    const before = outline(s);
    a(F.refitPathBox(s) === true, `it declined the triangle at frame rot ${frameRot}`);
    const m = moved(before, outline(s));
    a(!m, `at frame rot ${frameRot} the artwork moved: ${m}`);
  }
});

t("a curve's oriented frame holds the CURVE, not only its anchors", () => {
  /* Oblique handles, so every extreme of the curve reaches past its anchors on
     the axis under test (rule 78) — a diamond with axis-aligned handles cannot
     see a renormalisation that drops one component. */
  const k = 0.5522847498307936, R = 311.7;
  const base = [
    { x: R, y: 0 }, { x: 0, y: R }, { x: -R, y: 0 }, { x: 0, y: -R },
  ];
  const pts = base.map((q, i) => {
    const nx = base[(i+1)%4].x - base[(i+3)%4].x, ny = base[(i+1)%4].y - base[(i+3)%4].y;
    const L = Math.hypot(nx, ny), ux = nx/L, uy = ny/L, hl = k * R * 1.31;
    return { ...q, hi: { x: -ux*hl, y: -uy*hl }, ho: { x: ux*hl, y: uy*hl } };
  });
  /* squash to an ellipse, then tilt it well off axis */
  const sq = pts.map(q => ({
    ...rot({ x: q.x, y: q.y * 0.2137 }, 33.8),
    hi: rot({ x: q.hi.x, y: q.hi.y * 0.2137 }, 33.8),
    ho: rot({ x: q.ho.x, y: q.ho.y * 0.2137 }, 33.8),
  }));
  let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
  for (const q of sq){ if(q.x<x1)x1=q.x; if(q.x>x2)x2=q.x; if(q.y<y1)y1=q.y; if(q.y>y2)y2=q.y; }
  const w = x2-x1, h = y2-y1;
  const s = { id:1, type:"path", x:12.5, y:-40.25, w, h, rot:0, subpaths:[{ closed:true,
    pts: sq.map(q => ({ x:(q.x-x1)/w, y:(q.y-y1)/h,
                        hi:{ x:q.hi.x/w, y:q.hi.y/h }, ho:{ x:q.ho.x/w, y:q.ho.y/h } })) }] };
  const before = outline(s);
  a(F.refitPathBox(s) === true, "it declined to refit a tilted ellipse");
  const d = dAng(s.rot, 33.8);
  a(d < 1 && d > -1, `ellipse frame ended at ${s.rot.toFixed(2)}, not 33.8`);
  const m = moved(before, outline(s));
  a(!m, "orienting moved the curve: " + m);
  /* the sampled curve must lie inside the frame it was given */
  const seg = (A, B, u) => {
    const c1 = { x:A.x+(A.ho?A.ho.x:0), y:A.y+(A.ho?A.ho.y:0) };
    const c2 = { x:B.x+(B.hi?B.hi.x:0), y:B.y+(B.hi?B.hi.y:0) };
    return F.cubicAt(A, c1, c2, B, u);
  };
  /* An ABSOLUTE ceiling in px (rule 71), and one that is not zero, because it
     cannot be. `pathLocalBBox` samples each curve at 16 steps and this measure
     at 32, so the true extremum can fall between the fitter's samples. Swept:
     the overhang is 0.0000px at 16 steps and 0.0572px at 32, 64, 200 and 1000
     — it CONVERGES rather than growing, which is what says "sampling
     resolution" instead of "the frame is wrong". 0.15px is a little over twice
     the measured value and well under anything visible. */
  const P = s.subpaths[0].pts;
  let over = 0;
  for (let i = 0; i < P.length; i++) for (let u = 0; u <= 1; u += 1/32){
    const q = seg(P[i], P[(i+1)%P.length], u);
    a(Number.isFinite(q.x) && Number.isFinite(q.y), "the oriented frame emitted a non-finite point");
    over = Math.max(over, -q.x * s.w, (q.x - 1) * s.w, -q.y * s.h, (q.y - 1) * s.h);
  }
  a(over < 0.15, `the curve leaves its own oriented frame by ${over.toFixed(4)}px`);
});

/* ================= the two traps ================= */

t("TRAP 1 — a horizontal bar is not stood on its end", () => {
  /* Green on the build before the fix, and it says so: nothing here can fail
     until orientation exists. It is load-bearing in the SWEEP — removing the
     adopt threshold takes the bar to -90 and this is what catches it. */
  const s = shapeOf(barPts(903.7, 42.7, 0));
  const before = clone(s);
  F.refitPathBox(s);
  a(((s.rot % 360) + 360) % 360 < 0.001 || ((s.rot % 360) + 360) % 360 > 359.999,
    `a horizontal bar was turned to rot ${s.rot.toFixed(2)}`);
  a(s.w > s.h, `a horizontal bar came back ${s.w.toFixed(1)} x ${s.h.toFixed(1)}`);
  a(Math.abs(s.w - before.w) < 0.001 && Math.abs(s.h - before.h) < 0.001,
    "a horizontal bar's frame changed size");
});

t("TRAP 2 — a near-axis shape is not left with a fractional rot", () => {
  /* 1.4 degrees off axis is what the user's document actually produced. The
     minimum-area box is genuinely smaller here — it wins by 4.8% — and taking
     it is still wrong, because the shape reads as square on screen. */
  const s = shapeOf(barPts(917.3, 693.9, 1.4));
  F.refitPathBox(s);
  const r = ((s.rot % 360) + 360) % 360;
  a(r < 0.001 || r > 359.999, `a near-axis shape was left at rot ${r.toFixed(3)}`);
});

t("a diagonal LINE is not given a zero-height frame", () => {
  /* Its minimum-area box has no height at all. Two anchors give a hull of two
     points, so this is refused by the `K.length < 3` check rather than by the
     size one — which is why the fixture below exists as well. */
  const s = shapeOf([{x:0,y:0},{x:701.3,y:409.7}], 0, false);
  F.refitPathBox(s);
  a(s.w > 0.5 && s.h > 0.5, `a diagonal line got a ${s.w.toFixed(3)} x ${s.h.toFixed(3)} frame`);
  a(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.rot),
    "a diagonal line's frame went non-finite");
  for (const q of s.subpaths[0].pts)
    a(Number.isFinite(q.x) && Number.isFinite(q.y), "a diagonal line's points went non-finite");
});

t("a hair-thin SLIVER is not given a sub-pixel frame either", () => {
  /* Rule 42, checked rather than assumed: the hull check above does NOT cover
     this. A 700 x 0.31 quad at 33.7 degrees has four hull points and a
     perfectly good minimum-area rectangle — 700 x 0.31 — which is a frame with
     no grabbable edge. Measured: with the size refusal removed the shape is
     adopted at 700.000 x 0.310, so the two guards catch different things and
     both earn their place. */
  const thin = [{x:0,y:0},{x:700,y:0},{x:700,y:0.31},{x:0,y:0.31}]
    .map(q => rot(q, 33.7, 350, 0.155));
  const s = shapeOf(thin);
  F.refitPathBox(s);
  a(s.w > 0.5 && s.h > 0.5, `a hair-thin sliver got a ${s.w.toFixed(3)} x ${s.h.toFixed(3)} frame`);
  a(((s.rot % 360) + 360) % 360 < 1e-9,
    `a sliver too thin to frame was turned to rot ${s.rot.toFixed(3)} anyway`);
});

/* ================= idempotence ================= */

t("re-orienting an already-oriented shape is a NO-OP, six passes deep", () => {
  const s = shapeOf(barPts(903.7, 41.3, 37.4));
  a(F.refitPathBox(s) === true, "the first pass declined");
  const after1 = clone(s), world1 = outline(s);
  for (let i = 0; i < 6; i++){
    F.refitPathBox(s);
    a(Math.abs(s.rot - after1.rot) < 1e-9,
      `pass ${i+2} drifted the angle to ${s.rot} from ${after1.rot}`);
    a(Math.abs(s.w - after1.w) < 1e-9 && Math.abs(s.h - after1.h) < 1e-9,
      `pass ${i+2} drifted the frame to ${s.w} x ${s.h}`);
    a(Math.abs(s.x - after1.x) < 1e-9 && Math.abs(s.y - after1.y) < 1e-9,
      `pass ${i+2} drifted the origin to ${s.x} , ${s.y}`);
  }
  const m = moved(world1, outline(s));
  a(!m, "six further refits moved the artwork: " + m);
});

t("an already-oriented shape is DECLINED, not re-fitted to the same numbers", () => {
  const s = shapeOf(barPts(903.7, 41.3, 37.4));
  F.refitPathBox(s);
  a(F.refitPathBox(s) === false, "a shape whose frame already fits was re-fitted anyway");
});

/* ================= what already exists ================= */

t("shapesBBox already fits a ROTATED member — nothing to build for multi-select", () => {
  /* Rule 42 / rule 75, checked rather than assumed. `shapeCorners` reads
     `s.rot`, so giving a path an orientation makes the multi-selection box
     follow it for free. If this ever goes red the orientation work needs a
     second half. */
  const s = { x: 0, y: 0, w: 200, h: 100, rot: 90 };
  const b = F.shapesBBox([s]);
  a(Math.abs(b.w - 100) < 1e-9 && Math.abs(b.h - 200) < 1e-9,
    `shapesBBox read a rotated member as ${b.w} x ${b.h}, so it ignores rot`);
});

/* ================= the constant ================= */

t("the adopt threshold is named in the source and is bounded absolutely", () => {
  const m = pro.match(/const ORIENT_MAX_AREA = ([0-9.]+);/);
  a(m, "ORIENT_MAX_AREA is not declared in the page");
  const T = parseFloat(m[1]);
  /* Rule 71: a bound has to be a flat number or a sabotage on the constant
     drags the assertion with it. Below 0.854 is where the octagon — the first
     shape family whose minimum-area angle jumps under a 3-degree nudge — comes
     in; above 0.72 keeps the tilted L-shape and the tilted rectangle. */
  a(T > 0.6 && T < 0.86, `ORIENT_MAX_AREA is ${T}, outside the measured stable band`);
});

t("the threshold is what decides, and it decides both traps", () => {
  /* Rule 22 / rule 59: a file whose assertions all say "this number is small"
     needs one that makes it large on purpose. Both traps sit at a ratio of
     1.0000, so a threshold of 1 or more adopts them; this pins that the
     shipped value cannot. */
  const T = parseFloat((pro.match(/const ORIENT_MAX_AREA = ([0-9.]+);/) || [0, "9"])[1]);
  a(T < 1, `ORIENT_MAX_AREA is ${T}: at 1 or above the quarter-turn trap ships`);
  const s = shapeOf(barPts(903.7, 41.3, 37.4));
  F.refitPathBox(s);
  const adopted = Math.abs(((s.rot % 90) + 90) % 90) > 0.5;
  a(adopted, "the diagonal bar was not adopted, so the threshold rejects everything");
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);

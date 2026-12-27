/* refitPathBox — make a path's frame hug its own outline.

   Reported from a browser, twice over: an anchor dragged outside the box left
   the artwork hanging below its dashed selection frame, and two released
   circles each sat inside a box twice their width.

   The whole risk here is that fitting the box MOVES the artwork, so every test
   below samples the outline in world space before and after and demands it
   land in the same place. Rotation is the case that would break quietly: the
   box turns about its own centre, so changing the centre drags the shape with
   it unless the new centre is rotated about the old one first. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
/* FC_PRO, like every other suite. Without it this file always read the shipped
   build, so no sweep could swap the source under it — six assertions, including
   the degenerate-box refusal, were pinned to a build no sabotage could reach
   and reported green whatever was done to `refitPathBox`. */
const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const ctx = new Function([
  grab("refitPathBox"), grab("pathLocalBBox"), grab("cubicAt"), grab("segCtrls"), grab("pL2W"),
  "return { refitPathBox, pathLocalBBox, pL2W };",
].join("\n"))();

const circleSub = (cx, cy, r, n = 32) => ({
  closed: true,
  pts: Array.from({ length: n }, (_, i) => {
    const th = i / n * Math.PI * 2;
    return { x: cx + r*Math.cos(th), y: cy + r*Math.sin(th) };
  }),
});
/* world positions of every anchor, which is what the user actually sees */
const outline = s => s.subpaths.flatMap(sp => sp.pts.map(q => ctx.pL2W(s, q.x, q.y)));
const same = (before, after, tol = 1e-6) => {
  if (before.length !== after.length) return `point count changed`;
  for (let i = 0; i < before.length; i++){
    const dx = Math.abs(before[i].x - after[i].x), dy = Math.abs(before[i].y - after[i].y);
    if (dx > tol || dy > tol) return `point ${i} moved by ${dx.toFixed(4)},${dy.toFixed(4)}`;
  }
  return null;
};

t("a released part gets its own box, and doesn't move getting it", () => {
  // the shape a release produces: one circle in the left half of a wide box
  const s = { id:1, type:"path", x:0, y:0, w:400, h:200, rot:0,
              subpaths:[circleSub(0.25, 0.5, 0.24)] };
  const before = outline(s);
  a(ctx.refitPathBox(s) === true, "it declined to refit");
  const moved = same(before, outline(s));
  a(!moved, `the artwork moved: ${moved}`);
  a(Math.abs(s.w - 192) < 0.5 && Math.abs(s.h - 96) < 0.5,
    `box is ${s.w.toFixed(1)}x${s.h.toFixed(1)}, expected about 192x96`);
  a(Math.abs(s.x - 4) < 0.5 && Math.abs(s.y - 52) < 0.5,
    `box sits at ${s.x.toFixed(1)},${s.y.toFixed(1)}, expected about 4,52`);
});

t("an anchor dragged outside the box brings the box with it", () => {
  const s = { id:1, type:"path", x:0, y:0, w:100, h:100, rot:0, subpaths:[{ closed:true, pts:[
    { x:0, y:0 }, { x:1, y:0 }, { x:2.5, y:1.4 },     // dragged well past the frame
  ] }] };
  const before = outline(s);
  a(ctx.refitPathBox(s) === true, "it declined to refit");
  const moved = same(before, outline(s));
  a(!moved, `the artwork moved: ${moved}`);
  /* Containment is read in the shape's OWN frame, not against `s.x..s.x+s.w`.
     The frame can now be ORIENTED, and a rotated rectangle does not agree with
     the axis-aligned reading of the same four numbers — this fixture's box
     comes back at 29.25 degrees, so the anchor at world (0,0) sits below `s.y`
     while being perfectly inside its frame. Measured before rewriting it: the
     three anchors land at (0,0), (100,0), (250,140), which is exactly where
     they started. The local reading still catches the fault the world one was
     written for — a refit that leaves artwork outside its box puts a
     normalised coordinate outside 0..1. */
  for (const q of s.subpaths[0].pts){
    a(q.x >= -1e-6 && q.x <= 1 + 1e-6, `point at local x=${q.x} is outside the box`);
    a(q.y >= -1e-6 && q.y <= 1 + 1e-6, `point at local y=${q.y} is outside the box`);
  }
});

t("a rotated shape stays put — the case that would break quietly", () => {
  for (const rot of [37, 90, 180, -25]){
    const s = { id:1, type:"path", x:60, y:20, w:400, h:200, rot,
                subpaths:[circleSub(0.25, 0.5, 0.24)] };
    const before = outline(s);
    ctx.refitPathBox(s);
    const moved = same(before, outline(s), 1e-6);
    a(!moved, `at ${rot}°: ${moved}`);
  }
});

t("the box is fitted to the curve, not to the control points", () => {
  // A circle drawn in beziers has handles that stick out past it. Fitting to
  // them would leave a box a few percent loose on every side — small enough to
  // pass a lazy assertion and still look wrong.
  const k = 0.5522847 * 0.5;
  const q = (x, y, hi, ho) => ({ x, y, hi, ho });
  const s = { id:1, type:"path", x:0, y:0, w:200, h:200, rot:0, subpaths:[{ closed:true, pts:[
    q(0.5, 0.0, { x:-k, y:0 }, { x:k, y:0 }),
    q(1.0, 0.5, { x:0, y:-k }, { x:0, y:k }),
    q(0.5, 1.0, { x:k, y:0 }, { x:-k, y:0 }),
    q(0.0, 0.5, { x:0, y:k }, { x:0, y:-k }),
  ] }] };
  const b = ctx.pathLocalBBox(s);
  a(b.x1 > -0.01 && b.x2 < 1.01, `bbox ran to ${b.x1.toFixed(3)}..${b.x2.toFixed(3)}, wider than the circle`);
  a(b.x1 < 0.005 && b.x2 > 0.995, `bbox is ${b.x1.toFixed(3)}..${b.x2.toFixed(3)}, tighter than the circle`);
  a(ctx.refitPathBox(s) === false, "a circle that already fills its box was refitted anyway");
});

/* A CURVED outline whose box is loose by a DIFFERENT factor on each axis.
   Every fixture in this file until now was built from `circleSub`, whose
   points carry no handles at all, so nothing here could tell a re-fit that
   renormalises both axes from one that does only x — `_sabotage-frame-fit`'s
   "the handles are renormalised on one axis only" survived against the whole
   suite. Loose by 0.3 across and 0.7 down, so rx and ry cannot stand in for
   each other (rule 72), and the handles are long enough that the curve reaches
   well past its anchors. */
/* OBLIQUE handles, and that is the whole design. The first version of this
   fixture was a diamond whose top and bottom anchors carried horizontal
   handles and whose left and right carried vertical ones — so every extreme
   of the curve sat exactly on an anchor, and a handle renormalised on one
   axis only moved nothing the measure could see. It survived the sabotage it
   was written for. Here both handles of both anchors lean, so the curve
   reaches past its anchors on BOTH axes and a handle that keeps the wrong
   scale shows up immediately. */
const curvedLoose = () => ({ id: 1, type: "path", x: 40, y: 60, w: 400, h: 100, rot: 0,
  subpaths: [{ closed: true, pts: [
    { x: 0.13, y: 0.27, hi: { x: -0.06, y:  0.21 }, ho: { x:  0.19, y: -0.23 } },
    { x: 0.37, y: 0.79, hi: { x: -0.17, y: -0.26 }, ho: { x:  0.05, y:  0.18 } },
  ] }] });
/* The outline as DRAWN, in world space — handles included, because a box
   fitted to the anchors of a curve sits visibly loose. */
function curveWorld(s, steps = 120){
  const out = [];
  const sp = s.subpaths[0], n = sp.pts.length;
  /* `pL2W` hands back {x,y}, not a pair — read it as such rather than
     destructuring it into undefined and measuring an infinite span. */
  const W = q => { const p = ctx.pL2W(s, q.x, q.y); return [p.x, p.y]; };
  const H = (q, h) => { if (!h) return null;
    const p = ctx.pL2W(s, q.x + h.x, q.y + h.y); return [p.x, p.y]; };
  for (let i = 0; i < n; i++){
    const A = sp.pts[i], B = sp.pts[(i+1) % n];
    const p0 = W(A), p3 = W(B), p1 = H(A, A.ho) || p0, p2 = H(B, B.hi) || p3;
    for (let k = 0; k <= steps; k++){
      const t = k/steps, u = 1-t;
      out.push([u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
                u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]]);
    }
  }
  return out;
}
const span = pts => {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of pts){ if(x<x1)x1=x; if(x>x2)x2=x; if(y<y1)y1=y; if(y>y2)y2=y; }
  return { x1, y1, x2, y2 };
};
/* The same outline read in the shape's OWN normalised frame. A frame that can
   be oriented cannot be checked for tightness in world space: `s.x..s.x+s.w`
   describes the box only when `rot` is zero. Here 0..1 means "flush with the
   frame" whatever angle the frame is at. */
function curveLocal(s, steps = 120){
  const out = [];
  const sp = s.subpaths[0], n = sp.pts.length;
  for (let i = 0; i < n; i++){
    const A = sp.pts[i], B = sp.pts[(i+1) % n];
    const p0 = [A.x, A.y], p3 = [B.x, B.y];
    const p1 = A.ho ? [A.x + A.ho.x, A.y + A.ho.y] : p0;
    const p2 = B.hi ? [B.x + B.hi.x, B.y + B.hi.y] : p3;
    for (let k = 0; k <= steps; k++){
      const t = k/steps, u = 1-t;
      out.push([u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
                u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]]);
    }
  }
  return out;
}

t("a curved outline keeps its CURVE, not just its anchors, when the box re-fits", () => {
  const s = curvedLoose();
  const before = span(curveWorld(s));
  /* The fixture has to be one where the two axes are loose by different
     amounts, or a one-axis renormalisation is indistinguishable from a
     two-axis one. Measured here rather than assumed. */
  const rx = (before.x2 - before.x1) / s.w, ry = (before.y2 - before.y1) / s.h;
  a(Math.abs(rx - ry) > 0.2, `the box is loose by ${rx.toFixed(3)} across and ${ry.toFixed(3)} down — too alike`);
  a(ctx.refitPathBox(s) === true, "a visibly loose curved box was not re-fitted");
  const after = span(curveWorld(s));
  for (const k of ["x1", "y1", "x2", "y2"])
    a(Math.abs(before[k] - after[k]) < 1e-6,
      `the curve's ${k} moved from ${before[k].toFixed(6)} to ${after[k].toFixed(6)}`);
  /* And the new box has to hug that curve on both axes. Measured in the
     shape's OWN frame — this fixture is now given an ORIENTED box (29.93
     degrees, 112.33 x 37.84), and a world-space span compared against
     `s.x..s.x+s.w` reads a rotated rectangle as if it were axis-aligned. The
     curve is unmoved either way: the four assertions above check that in world
     space and hold to 1e-6.

     0.50px is ABSOLUTE (rule 71) and it is not slack: it is the sampler's,
     measured by varying the sampler rather than argued about. `pathLocalBBox`
     samples each segment at 16 steps and fits the box to those samples, so the
     true extremum can fall between two of them. Holding this fixture fixed and
     changing only that count:

         sampler steps    16       64      256
         overhang       0.3381   0.0116   0.0000 px

     It converges to zero, which is what says "resolution" rather than "the
     frame is wrong". Orientation did not create this — the upright twin below
     carries the same error at 0.114px — but it does make it easier to see,
     because a frame 3.5x smaller has that much less room to hide it in.
     Raising the sampler is a real option and it is costed in BACKLOG.md; it is
     not done here because it moves every bound in `rings-frame-fit`. */
  const L = span(curveLocal(s));
  a(Math.abs(L.x1) * s.w <= 0.50 && Math.abs(L.x2 - 1) * s.w <= 0.50,
    `the re-fitted box misses the curve across: ${(L.x1*s.w).toFixed(3)}..${(L.x2*s.w).toFixed(3)} of 0..${s.w.toFixed(3)}`);
  a(Math.abs(L.y1) * s.h <= 0.50 && Math.abs(L.y2 - 1) * s.h <= 0.50,
    `the re-fitted box misses the curve down: ${(L.y1*s.h).toFixed(3)}..${(L.y2*s.h).toFixed(3)} of 0..${s.h.toFixed(3)}`);
});

/* The AXIS-ALIGNED twin of `curvedLoose`, and it exists for one reason: once
   `refitPathBox` learned to orient, `curvedLoose` started taking the oriented
   branch, and the two sabotages aimed at the axis-aligned handle
   renormalisation (`p.hi.x/rx`, `p.ho.y/ry`) had no fixture left that reaches
   those lines — every other curved fixture in this file is a circle, and
   `circleSub` carries no handles at all. A sabotage with no fixture that can
   reach it is a survivor by construction (rule 77).

   Near-isotropic, so the minimum-area box wins nothing and the refit stays
   axis-aligned; still loose by DIFFERENT factors on each axis (0.869 across,
   0.460 down, measured) so rx and ry cannot stand in for each other (rule 72);
   and the handles lean on both axes (rule 78). */
const curvedUpright = () => ({ id: 1, type: "path", x: 40, y: 60, w: 400, h: 260, rot: 0,
  subpaths: [{ closed: true, pts: [
    { x: 0.11, y: 0.37, hi: { x: -0.09, y: -0.06 }, ho: { x:  0.13, y: -0.11 } },
    { x: 0.79, y: 0.29, hi: { x: -0.17, y: -0.07 }, ho: { x:  0.11, y:  0.13 } },
    { x: 0.91, y: 0.61, hi: { x:  0.08, y: -0.12 }, ho: { x: -0.09, y:  0.10 } },
    { x: 0.23, y: 0.68, hi: { x:  0.15, y:  0.07 }, ho: { x: -0.13, y: -0.09 } },
  ] }] });

t("an UPRIGHT curved outline keeps its curve too — the axis-aligned branch", () => {
  const s = curvedUpright();
  const b0 = ctx.pathLocalBBox(s);
  const rx = b0.x2 - b0.x1, ry = b0.y2 - b0.y1;
  a(Math.abs(rx - ry) > 0.2, `loose by ${rx.toFixed(3)} across and ${ry.toFixed(3)} down — too alike`);
  const before = span(curveWorld(s));
  a(ctx.refitPathBox(s) === true, "a visibly loose upright curved box was not re-fitted");
  a(((s.rot % 360) + 360) % 360 < 1e-9,
    `this fixture is meant to stay axis-aligned and came back at rot ${s.rot}`);
  const after = span(curveWorld(s));
  for (const k of ["x1", "y1", "x2", "y2"])
    a(Math.abs(before[k] - after[k]) < 1e-6,
      `the curve's ${k} moved from ${before[k].toFixed(6)} to ${after[k].toFixed(6)}`);
  const L = span(curveLocal(s));
  a(Math.abs(L.x1) * s.w <= 0.25 && Math.abs(L.x2 - 1) * s.w <= 0.25,
    `the upright box misses the curve across: ${(L.x1*s.w).toFixed(3)}..${(L.x2*s.w).toFixed(3)}`);
  a(Math.abs(L.y1) * s.h <= 0.25 && Math.abs(L.y2 - 1) * s.h <= 0.25,
    `the upright box misses the curve down: ${(L.y1*s.h).toFixed(3)}..${(L.y2*s.h).toFixed(3)}`);
});

t("it refuses rather than making a degenerate box", () => {
  const flat = { id:1, type:"path", x:0, y:0, w:100, h:100, rot:0,
                 subpaths:[{ closed:false, pts:[{ x:0, y:0.5 }, { x:1, y:0.5 }] }] };
  a(ctx.refitPathBox(flat) === false, "a flat outline was squashed into a zero-height box");
  a(flat.h === 100, "the box was damaged on the way out");

  const tiny = { id:1, type:"path", x:0, y:0, w:100, h:100, rot:0,
                 subpaths:[circleSub(0.5, 0.5, 0.001)] };
  a(ctx.refitPathBox(tiny) === false, "a sub-pixel outline was given a sub-pixel box");

  a(ctx.refitPathBox({ type:"rect", x:0, y:0, w:10, h:10 }) === false, "it refitted a non-path");
  a(ctx.refitPathBox(null) === false, "it refitted nothing at all");
});

t("release and the end of an anchor drag both refit", () => {
  a(/refitPathBox\(c\);\s+\/\/ otherwise every part keeps the whole parent's frame/.test(pro),
    "released parts don't get their own box");
  a(/if \(refitPathBox\(d\.s\)\) renderAll\(\);/.test(pro), "an anchor drag doesn't refit when it ends");
  a(!/if \(d\.kind === "pathPt"\)\{ renderFormat\(\)/.test(pro), "the old pointerup branch is still there");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

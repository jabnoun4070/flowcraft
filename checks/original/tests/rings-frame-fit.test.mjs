/* `ringsToPathShape` stored a frame that disagreed with the geometry inside it.
 *
 * REPORTED as part of the fan: the box said y 493.000..507.000 while the
 * outline ran 493.492..507.492 — exactly h tall, shifted down by the fraction
 * the origin had been rounded away.
 *
 * WHY IT ROUNDS, established before changing it: the rounding is not
 * `ringsToPathShape`'s idea. `makeShape` rounds EVERY shape's origin
 * (`x: Math.round(x - def.w/2)`), for every type in the app.
 * `ringsToPathShape` re-derives the same `Math.round(x1)` only so it can
 * normalise its points against the origin `makeShape` is going to store —
 * normalising against the raw x1 and letting the box round underneath it
 * displaced the artwork by up to half a pixel, which is the "a blend of twenty
 * shapes shivers" note in the source. So the rounding stays, and the frame is
 * re-fitted to the geometry AFTER it.
 *
 * The rounding was never the whole error, and this is the part the report did
 * not predict. Measured on the fan, frame against the CURVE-sampled outline:
 *
 *     spokes                    3       5       8      12
 *     shipped, origin off   0.9373  0.4425  0.3402  0.9373 px
 *     shipped, extent off   0.6589  3.9764  1.1311  2.9293 px
 *
 * 0.937 is well past the half pixel rounding can account for. Two further
 * causes, both of which act AFTER the box has been computed from the raw rings:
 * `mergeStraddledCorners` recovers a sharp corner from its neighbours and can
 * place that vertex OUTSIDE the sampled run (the reported arm's tip moves from
 * 9.720 to 8.678), and `fitHandles` gives smooth runs beziers whose control
 * points bulge past their anchors. Deleting the `Math.round` therefore does not
 * fix this — measured, it takes the origin error from 0.48 to 0.27, not to 0.
 *
 * THE FIX ALREADY EXISTED. `refitPathBox` — "re-fit a path's box to its outline
 * WITHOUT moving the outline" — is called by the knife, the pen, the eraser,
 * compound release and join. `ringsToPathShape` was the one producer that never
 * called it. It is now called at the end, after the rounding.
 *
 * The MEASURE here is the frame against the curve-sampled outline, not against
 * the anchors. An anchor-based measure reports the fixed build as broken, since
 * a correct frame encloses the handle bulge and therefore sits OUTSIDE the
 * anchors — a fixture that reports a failure which is correct behaviour.
 *
 * Run against a different build with:  FC_PRO=… FC_BOOL=… node …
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
const FCBool = winB.FCBool;

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const CONSTS = pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS"));
const capTol = (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0];
const NAMES = ["widthProfileStops","widthProfileOn","widthAt","variableStrokeRings","strokeOutlineRings",
  "outlineRingsFor","resolveInwardOffset","ringCollapsed","offsetRebounded","offsetPolyFn","offsetPolyXY",
  "capArc","capArcSteps","wpResample","polyArcT","subpathRing","ringArea","polyArea","pointInPoly",
  "distToPolyEdge","pL2W","segCtrls","cubicAt","mergeStraddledCorners","openEndHandles",
  "ringsToPathShape","refitPathBox","pathLocalBBox"];
/* The makeShape stub ROUNDS, because the real one does (rule 43). A stub that
   handed back a fractional origin would make the shipped build look fixed. */
const F = new Function("FCBool", "rdp", "makeShape",
  [CONSTS, capTol, "const KAPPA = 0.5522847498307936;", ...NAMES.map(grab),
   `return {${NAMES.join(",")}};`].join("\n"))(
  FCBool, FCBool.rdp,
  (d, cx, cy) => ({ id: 1, type: "path", w: d.w, h: d.h,
                    x: Math.round(cx - d.w/2), y: Math.round(cy - d.h/2), rot: 0,
                    subpaths: [], fill: "#000", stroke: "none", strokeW: 0 }));

/* ---- the measure: the frame against the outline as DRAWN ---- */
const SAMPLES = 200;
function curveBox(sh){
  let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
  const put=(X,Y)=>{ if(X<x1)x1=X; if(X>x2)x2=X; if(Y<y1)y1=Y; if(Y>y2)y2=Y; };
  /* WORLD, and that means honouring `rot`: `refitPathBox` can now hand back an
     ORIENTED frame, and without this the artwork is dropped onto the canvas
     unrotated while everything it is compared against stays where it was. */
  const cx = sh.x + sh.w/2, cy = sh.y + sh.h/2;
  const rr = (sh.rot || 0) * Math.PI/180, ca = Math.cos(rr), sa = Math.sin(rr);
  const T = (nx, ny) => {
    const x = sh.x + nx*sh.w, y = sh.y + ny*sh.h, dx = x-cx, dy = y-cy;
    return [cx + dx*ca - dy*sa, cy + dx*sa + dy*ca];
  };
  const W = q => T(q.x, q.y);
  const H = (q,h) => h ? T(q.x + h.x, q.y + h.y) : null;
  for (const sp of sh.subpaths){
    const n = sp.pts.length;
    for (let i=0;i<(sp.closed?n:n-1);i++){
      const A=sp.pts[i], B=sp.pts[(i+1)%n];
      const p0=W(A), p3=W(B), p1=H(A,A.ho)||p0, p2=H(B,B.hi)||p3;
      for (let k=0;k<=SAMPLES;k++){
        const s=k/SAMPLES, u=1-s;
        put(u*u*u*p0[0]+3*u*u*s*p1[0]+3*u*s*s*p2[0]+s*s*s*p3[0],
            u*u*u*p0[1]+3*u*u*s*p1[1]+3*u*s*s*p2[1]+s*s*s*p3[1]);
      }
    }
  }
  return {x1,y1,x2,y2};
}
/* The SAME outline in the shape's own normalised frame. `refitPathBox` can now
   return an ORIENTED box, and `sh.x .. sh.x+sh.w` describes the box only while
   `rot` is zero — so a world-space reading of a correct oriented frame reports
   it as wildly loose, and the CANARY below (anchors against curve, both read
   along world x) collapses because the two are being projected onto an axis
   the shape is no longer aligned to.

   0..1 here means "flush with the frame" at any angle, and multiplying back by
   w and h keeps every bound in this file in px, unchanged. */
function localBox(sh){
  let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
  const put=(X,Y)=>{ if(X<x1)x1=X; if(X>x2)x2=X; if(Y<y1)y1=Y; if(Y>y2)y2=Y; };
  for (const sp of sh.subpaths){
    const n = sp.pts.length;
    for (let i=0;i<(sp.closed?n:n-1);i++){
      const A=sp.pts[i], B=sp.pts[(i+1)%n];
      const p0=[A.x,A.y], p3=[B.x,B.y];
      const p1=A.ho?[A.x+A.ho.x,A.y+A.ho.y]:p0, p2=B.hi?[B.x+B.hi.x,B.y+B.hi.y]:p3;
      for (let k=0;k<=SAMPLES;k++){
        const s=k/SAMPLES, u=1-s;
        put(u*u*u*p0[0]+3*u*u*s*p1[0]+3*u*s*s*p2[0]+s*s*s*p3[0],
            u*u*u*p0[1]+3*u*u*s*p1[1]+3*u*s*s*p2[1]+s*s*s*p3[1]);
      }
    }
  }
  return {x1,y1,x2,y2};
}
/* How far the stored frame is from the outline it claims to hold, in px. */
const frameError = sh => {
  const b = localBox(sh);
  return Math.max(Math.abs(b.x1) * sh.w, Math.abs(b.y1) * sh.h,
                  Math.abs(b.x2 - 1) * sh.w, Math.abs(b.y2 - 1) * sh.h);
};

/* An ABSOLUTE ceiling, not one derived from anything in the source (rule 71).
   `pathLocalBBox` samples each curve at 16 steps and this measure at 200, so a
   correct frame still misses a curve's true extremum by a little: measured at
   most 0.0057 px across the fan. 0.02 leaves room for that and none for a
   rounded origin. */
const TIGHT = 0.02;

/* ---- fixtures, generated (rule 67) ---- */
const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
/* A DIAGONAL tapered stroke (rule 13), offset by a fractional amount so the
   rounded origin and the fitted origin DISAGREE (rule 72). */
function armRings(dx, dy){
  const s = { id: 10, type: "path", x: 40 + dx, y: 60 + dy, w: 317, h: 211, rot: 0,
    fill: "none", stroke: "#3B4252", strokeW: 13, dash: "solid", opacity: 1, text: "",
    subpaths: [{ closed: false, pts: [P(0.03, 0.07), P(0.97, 0.93)] }],
    widthProfile: { on: true, preset: "oval" } };
  return F.outlineRingsFor(s);
}
const rawBox = rings => {
  let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
  for (const r of rings) for (const q of r){
    if(q[0]<x1)x1=q[0]; if(q[0]>x2)x2=q[0]; if(q[1]<y1)y1=q[1]; if(q[1]>y2)y2=q[1]; }
  return {x1,y1,x2,y2};
};
/* Awkward, non-repeating offsets (rule 12) covering the whole fractional range. */
const OFFSETS = [0, 0.137, 0.291, 0.418, 0.503, 0.629, 0.744, 0.871, 0.958];

/* ------------------------------------------------------------------ */
/* THE MEASURE CAN REPORT A FAULT. Rule 59: a file whose assertions are
   all "this number is small" needs a companion that makes it large on
   purpose, and rule 66: swept across the thing it should depend on. */
t("CANARY: frameError tracks a displacement pushed into the frame", () => {
  /* Built by hand so the starting error is exactly zero — measuring a push on
     top of a build that is already ~1px out cannot show a monotone response.
     A square path filling its own frame: world 100..300 on both axes. */
  const tight = () => ({ id:1, type:"path", x:100, y:100, w:200, h:200, rot:0,
    subpaths:[{ closed:true, pts:[P(0,0),P(1,0),P(1,1),P(0,1)] }] });
  a(frameError(tight()) < 1e-9, `the canary's own fixture is ${frameError(tight())}px out`);
  const got = [];
  for (const push of [0.1, 0.35, 0.9, 2.5]){
    /* Widen the frame to the LEFT and renormalise by the inverse, so the
       outline stays exactly where it was and only the frame overhangs it. */
    const bad = tight();
    bad.x = 100 - push; bad.w = 200 + push;
    for (const q of bad.subpaths[0].pts) q.x = (q.x * 200 + push) / bad.w;
    got.push(frameError(bad));
  }
  a(got.every((v, i) => Math.abs(v - [0.1,0.35,0.9,2.5][i]) < 1e-6),
    `the measure did not report the displacement it was given: ${got.map(v=>v.toFixed(4)).join(" ")}`);
  a(got.every((v, i) => i === 0 || v > got[i-1] + 0.05),
    `the measure did not grow with the displacement: ${got.map(v=>v.toFixed(4)).join(" ")}`);
});

/* THE FIXTURE ACTUALLY DISAGREES. Rule 72: when a fix replaces rule A with
   rule B, a fixture where they coincide proves nothing. Rule 18: it must be
   able to VARY the thing under test. */
t("FIXTURE: rounding the origin and fitting it give different answers here", () => {
  let differ = 0, maxGap = 0;
  for (const d of OFFSETS){
    const rings = armRings(d, d * 0.6);
    const raw = rawBox(rings);
    const gap = Math.max(Math.abs(Math.round(raw.x1) - raw.x1),
                         Math.abs(Math.round(raw.y1) - raw.y1));
    if (gap > 0.05) differ++;
    if (gap > maxGap) maxGap = gap;
  }
  a(differ >= 7, `only ${differ} of ${OFFSETS.length} offsets separate the two rules`);
  a(maxGap > 0.35, `the widest disagreement is only ${maxGap.toFixed(3)}px — too small to see`);
});

/* THE BEHAVIOUR. */
t("the stored frame matches the outline, at every fractional offset", () => {
  const errs = OFFSETS.map(d =>
    frameError(F.ringsToPathShape(armRings(d, d * 0.6), { fill:"#333" }, null, { simplify:"outline" })));
  const worst = Math.max(...errs);
  a(worst <= TIGHT,
    `frame is up to ${worst.toFixed(4)}px off its own geometry (per offset: ${errs.map(v=>v.toFixed(3)).join(" ")})`);
});

t("the reported case: a tapered arm's box holds its own outline", () => {
  const sh = F.ringsToPathShape(armRings(0.492, 0.492), { fill:"#333" }, null, { simplify:"outline" });
  const b = curveBox(sh);
  a(frameError(sh) <= TIGHT,
    `box ${sh.y.toFixed(3)}..${(sh.y+sh.h).toFixed(3)} vs outline ${b.y1.toFixed(3)}..${b.y2.toFixed(3)}`);
});

/* THE FIX MUST NOT MOVE THE ARTWORK — the whole point of refitPathBox.
   A triangle of sharp corners at awkward coordinates: rdp keeps the extremes,
   and fitHandles leaves a 32°+ turn sharp, so the returned world anchors are
   the input vertices EXACTLY. That truth does not depend on the build. */
t("re-fitting the frame does not move the geometry", () => {
  const tri = [[[41.37, 60.29], [358.61, 213.83], [97.53, 271.11]]];
  const sh = F.ringsToPathShape(tri, { fill:"#333" });
  const world = sh.subpaths[0].pts.map(q => [sh.x + q.x*sh.w, sh.y + q.y*sh.h]);
  a(world.length === 3, `the triangle came back with ${world.length} anchors`);
  for (const v of tri[0]){
    const near = Math.min(...world.map(w => Math.hypot(w[0]-v[0], w[1]-v[1])));
    a(near < 1e-6, `vertex ${v} moved by ${near.toFixed(6)}px`);
  }
});

/* A CURVED fixture. The sweep showed the tapered arm could not tell a box
   fitted to the CONTROL POINTS from one fitted to the curve, nor a handle
   renormalised on one axis from one done on both — its box was already close
   to tight, so both rules gave nearly the same answer (rule 72). A coarsely
   sampled ellipse at the BOOLEAN tolerance does not: rdp shaves the extremes
   inward and fitHandles pushes the controls back out, so the anchors, the
   controls and the curve all disagree. */
function ellipseRing(rotDeg){
  const r = rotDeg * Math.PI/180, out = [];
  for (let i = 0; i < 96; i++){
    const th = i/96 * 2*Math.PI, ex = 137.3*Math.cos(th), ey = 61.7*Math.sin(th);
    out.push([311.4 + ex*Math.cos(r) - ey*Math.sin(r), 208.9 + ex*Math.sin(r) + ey*Math.cos(r)]);
  }
  return out;
}
/* The NEAR-CIRCULAR twin, and it exists because orienting the frame took the
   separation out of the one above. Once the box is flush with the shape's own
   axes the ANCHORS sit on the frame's extremes, so "fitted to the anchors" and
   "fitted to the curve" give nearly the same answer — measured, the canary's
   gap fell from 0.1686px to 0.0334px against a 0.02px bound, which is 1.67x
   and not a separation. At 1.14 aspect the minimum-area box wins nothing, the
   frame stays upright, and the tilt puts the curve back outside its anchors:
   0.1813px, or 9x the bound. */
function roundEllipseRing(rotDeg){
  const r = rotDeg * Math.PI/180, out = [];
  for (let i = 0; i < 96; i++){
    const th = i/96 * 2*Math.PI, ex = 137.3*Math.cos(th), ey = 120.1*Math.sin(th);
    out.push([311.4 + ex*Math.cos(r) - ey*Math.sin(r), 208.9 + ex*Math.sin(r) + ey*Math.cos(r)]);
  }
  return out;
}
t("a curved outline's frame follows the CURVE, not its control points", () => {
  /* BOTH families, because they take different branches of the re-fit: the
     elongated one is given an ORIENTED frame at 39 and 61 degrees (rot 38.8
     and 330.8), the near-circular one stays upright at all three. A single
     family would leave one branch unmeasured. */
  const errs = [];
  for (const mk of [ellipseRing, roundEllipseRing])
    for (const deg of [17, 39, 61])
      errs.push(frameError(F.ringsToPathShape([mk(deg)], { fill:"#333" })));
  const worst = Math.max(...errs);
  a(worst <= TIGHT, `a curved frame is up to ${worst.toFixed(4)}px off (${errs.map(v=>v.toFixed(4)).join(" ")})`);
  /* And the artwork as DRAWN still covers the ring it was built from. This is
     the only assertion in this file with an EXTERNAL reference, which is worth
     having because `frameError` has none: it reads the outline in the shape's
     own normalised frame, and the points renormalise in step with w and h, so
     a frame given the wrong SIZE reports zero error — artwork and box are
     wrong together and agree perfectly.

     It does NOT, however, catch that. Measured on both builds rather than
     assumed, and the polarity is the opposite of the obvious one (rule 68):

         fixture        ellipse@17/39/61        round@17/39/61      worst
         correct        0.048  0.084  0.078     0.146 0.113 0.053   0.1456
         s.w = W gone   0.048  0.084  0.078     0.066 0.020 0.037   0.0843

     Dropping the width assignment makes this number SMALLER, because the ring
     is a 96-gon and the correct fit is a smooth curve that bulges slightly
     past it — shrinking the box moves the drawn outline back towards the
     polygon. An earlier version of this comment claimed 0.28px and claimed the
     sabotage was caught here; both were written from expectation rather than
     measurement, and both were wrong. That sabotage belongs in
     `path-box-fit`, which sees it on three assertions (rule 77).

     What this assertion is still worth: it is the only thing here that would
     notice the outline being DISPLACED — an oriented frame whose centre is not
     mapped through `pL2W` puts the artwork hundreds of px away and every
     normalised measure in this file stays green.

     0.3px, ABSOLUTE (rule 71), against a measured worst of 0.1456. */
  for (const mk of [ellipseRing, roundEllipseRing]) for (const deg of [17, 39, 61]){
    const ring = mk(deg);
    const sh = F.ringsToPathShape([ring], { fill:"#333" });
    let rx1=Infinity, ry1=Infinity, rx2=-Infinity, ry2=-Infinity;
    for (const [x, y] of ring){ if(x<rx1)rx1=x; if(x>rx2)rx2=x; if(y<ry1)ry1=y; if(y>ry2)ry2=y; }
    const c = curveBox(sh);
    const off = Math.max(Math.abs(c.x1-rx1), Math.abs(c.y1-ry1),
                         Math.abs(c.x2-rx2), Math.abs(c.y2-ry2));
    a(off <= 0.3, `at ${deg}deg the drawn outline is ${off.toFixed(4)}px off the ring it was built from`);
  }
});
t("CANARY: the curved fixture's three rules actually disagree", () => {
  /* If the anchors, the control hull and the curve all agreed on this shape,
     the assertion above would pass whichever the box was fitted to. */
  const sh = F.ringsToPathShape([roundEllipseRing(39)], { fill:"#333" });
  a(((sh.rot % 360) + 360) % 360 < 1e-9,
    `this canary needs an upright frame and got rot ${sh.rot} — see the note above`);
  let ax1=Infinity, ax2=-Infinity, ay1=Infinity, ay2=-Infinity, hx1=Infinity, hx2=-Infinity;
  for (const sp of sh.subpaths) for (const q of sp.pts){
    if (q.x<ax1) ax1=q.x; if (q.x>ax2) ax2=q.x;
    if (q.y<ay1) ay1=q.y; if (q.y>ay2) ay2=q.y;
    for (const h of [q.hi, q.ho]) if (h){
      const H = (q.x+h.x)*sh.w;
      if (H<hx1) hx1=H; if (H>hx2) hx2=H;
    }
  }
  /* Read in the shape's own frame, and on WHICHEVER axis carries the gap. A
     world-x reading is only the frame's first axis while `rot` is zero, and
     which axis separates is a property of the fixture, not of the rule. */
  const c = localBox(sh);
  /* The sabotage this guards is `pathLocalBBox` skipping its curve sampling
     and fitting to the ANCHORS — so anchors-vs-curve is the gap that has to
     exceed the tolerance, and it is measured, not assumed. The control hull is
     not the sabotage's answer (rule 17: read the diff, not the label); on a
     smooth fit the handles are a third of the tangent and the hull sits only
     ${(hx2-hx1) - (c.x2-c.x1)} px outside the curve, which is why an earlier
     version of this canary demanded the wrong thing. */
  const gap = Math.max((c.x2-c.x1)*sh.w - (ax2-ax1)*sh.w, (c.y2-c.y1)*sh.h - (ay2-ay1)*sh.h);
  a(gap > 4 * TIGHT,
    `the curve is only ${gap.toFixed(4)}px wider than its anchors — under the ${TIGHT}px bound, so ` +
    `a box fitted to the anchors would pass anyway`);
  a(hx2 > c.x2*sh.w, "the control hull does not reach outside the curve at all");
});

/* A shape the EXTENT FLOOR bites on. `Math.max(4, y2-y1)` gives a 1.5px-tall
   outline a 4px box, so the re-fit has to change h by a factor of 2.7 while
   leaving w almost alone. That asymmetry is what separates a re-fit that
   renormalises both axes from one that does only x, and a re-fit that writes
   back the new extent from one that writes only the origin — on a shape whose
   box is already nearly tight, all three rules agree (rule 72). Still above
   the 0.5px floor refitPathBox declines at, so it is fitted, not refused. */
t("a shape the extent floor padded is re-fitted on BOTH axes", () => {
  const ring = [[41.37, 60.29], [338.63, 61.11], [338.63, 61.79], [41.37, 60.97]];
  const sh = F.ringsToPathShape([ring], { fill:"#333" });
  const b = curveBox(sh);
  a(b.y2 - b.y1 > 0.5, `the fixture is only ${(b.y2-b.y1).toFixed(3)}px tall — refitPathBox declines it`);
  a(sh.h < 3, `the floored box was not re-fitted: h is still ${sh.h.toFixed(3)}`);
  a(frameError(sh) <= TIGHT,
    `a floor-padded box is ${frameError(sh).toFixed(4)}px off its outline (${sh.w.toFixed(2)}x${sh.h.toFixed(2)})`);
});

/* Rule 9, and the guard rule 42 asks about: refitPathBox already REFUSES a
   degenerate box, so nothing here needs a second one. Pin that it refuses
   rather than dividing by zero. */
t("a sub-pixel sliver keeps a usable box and finite points", () => {
  const sliver = [[[41.37, 60.29], [341.37, 60.53], [341.37, 60.61], [41.37, 60.37]]];
  const sh = F.ringsToPathShape(sliver, { fill:"#333" });
  a(sh.w > 0.5 && sh.h > 0.5, `degenerate box ${sh.w}x${sh.h}`);
  for (const sp of sh.subpaths) for (const q of sp.pts)
    a(Number.isFinite(q.x) && Number.isFinite(q.y), "non-finite normalised point");
});

/* THE REAL CALL SITE (rule 23): through an arrangement, the way Crop and Shape
   Builder reach it, not by handing ringsToPathShape a hand-built ring. */
t("faces cut out of an arrangement carry a frame that fits them", () => {
  const rings = [[[0,0],[441,0],[441,403],[0,403]]];
  for (const d of [0.418, 0.629, 0.871])
    for (const r of armRings(d, (1 - d) * 0.7)) rings.push(r);
  const arr = FCBool.buildArrangement(rings, { open: [] });
  let worst = 0, n = 0, declined = 0;
  for (let i = 0; i < arr.faces.length; i++){
    const rs = FCBool.mergeFaces(arr, [i]) || [];
    if (!rs.length) continue;
    const sh = F.ringsToPathShape(rs, { fill:"#333" });
    if (!sh.subpaths.length) continue;
    const b = curveBox(sh);
    /* refitPathBox declines anything it would make degenerate (W or H <= 0.5),
       which is the sub-pixel speck N+72 left behind. Those keep the floored
       4px box deliberately; counting them here would be measuring that guard,
       not this fix. */
    if (b.x2 - b.x1 <= 0.5 || b.y2 - b.y1 <= 0.5){ declined++; continue; }
    n++; worst = Math.max(worst, frameError(sh));
  }
  a(n >= 4, `only ${n} faces were measurable`);
  a(worst <= TIGHT, `worst face frame is ${worst.toFixed(4)}px off (${n} faces, ${declined} sub-pixel)`);
});

/* Source: the re-fit has to sit AFTER the rounding, which was the whole
   instruction — the rounding is makeShape's and stays. Bounded to the lifted
   function (rule 32); the landmark is the rounding line, not the name of the
   function being called (N+72). Proves existence, not execution — the tests
   above run it. */
t("the re-fit is inside ringsToPathShape and comes after the rounding", () => {
  const body = grab("ringsToPathShape").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const round = body.indexOf("Math.round(x1)");
  const fit = body.indexOf("refitPathBox(");
  a(round >= 0, "the origin rounding is gone from ringsToPathShape");
  a(fit >= 0, "ringsToPathShape does not re-fit its box");
  a(fit > round, "the re-fit runs before the rounding it is supposed to correct");
});

console.log(`${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

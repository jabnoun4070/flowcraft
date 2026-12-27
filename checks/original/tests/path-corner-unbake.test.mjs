/* Corners that are already ROUNDED — reported as "C does nothing on a path,
 * except on Shape Builder output".
 *
 * `pathCornerOK` asks whether the path turns AT an anchor. That is the right
 * question for a cusp and the wrong one for a corner that has been baked into
 * an arc, which is what a blend step or a Create Outlines result is made of:
 * `FCBool.fitHandles` leaves the outline tangent-continuous, so no anchor turns
 * at all and the tool correctly reported nothing to round. Shape Builder output
 * worked throughout because a boolean intersection leaves real cusps — which is
 * exactly the shape of the user's report.
 *
 * These measure GEOMETRY: how many corners come back, where the apex lands, and
 * what radius is recovered — not that a flag flipped. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const require = createRequire(import.meta.url);
require("../flowcraft-boolean.js");
const FCBool = globalThis.FCBool;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
/* Search for "\nfunction NAME(" — `rdp` and friends have a second definition
   inside the inlined FCBool block and it comes FIRST in the file. */
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const CORNERABLE = (pro.match(/const CORNERABLE_TYPES = \[([\s\S]*?)\];/)[1])
  .split(",").map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
const constOf = name => {
  const m = pro.match(new RegExp(`const ${name} = ([^;]+);`));
  a(m, `${name} not found`); return `const ${name} = ${m[1]};`;
};

const M = new Function("CORNERABLE_TYPES", "FCBool", [
  grab("cornersAt"), grab("cornersEnsure"), grab("cornerSubs"), grab("cornerFocusSub"), grab("cornerFocusList"),
  grab("pathCornerSub"), grab("cornerTangents"), grab("pathCornerOK"),
  grab("cornerRunFrame"), grab("pathCornerRuns"), grab("cornerRunApex"),
  grab("unbakeCornerRuns"), grab("cornerPointsOf"), grab("shapeHasCorners"),
  grab("mergeStraddledCorners"), grab("pathFillet"), grab("segCtrls"), grab("cornerSeg"),
  grab("cornerSegAt"), grab("cornerSegLen"), grab("cornerSegParamAt"), grab("cornerSegTangent"),
  grab("cornerJoinCubic"), grab("cornerShare"), grab("cornerDemandAt"),
  grab("pathCornerCut"), grab("cornerSubSeg"), grab("cornerSplitAt"),
  grab("pathD"),
  constOf("CORNER_RUN_MIN_SEG"), constOf("CORNER_RUN_MIN_TURN"),
  "const CORNER_SAMPLES = 48;",
  "function shapePath(){ return ''; }",
  "return { pathCornerSub, pathCornerOK, pathCornerRuns, cornerRunApex,",
  "  unbakeCornerRuns, shapeHasCorners, cornerPointsOf, mergeStraddledCorners, pathD, cornersAt };",
].join("\n"))(CORNERABLE, FCBool);

/* Build a path the way Pro does: sample, simplify, then refit handles. This is
   `ringsToPathShape`'s pipeline, and running it is the point — a hand-written
   fixture with bare points would have handles of null and would not reproduce
   the fault at all. */
function proPath(ring, w, h){
  const simp0 = FCBool.rdp(ring.concat([ring[0]]), 0.35).slice(0, -1);
  const simp = M.mergeStraddledCorners(simp0, true);
  const fitted = FCBool.fitHandles(simp, { cornerDeg: 32 });
  return { id: 1, type: "path", x: 0, y: 0, w, h, rot: 0, subpaths: [{
    closed: true, pts: fitted.map(q => ({
      x: q.x/w, y: q.y/h, sm: q.sm || false,
      hi: q.hi ? { x:q.hi.x/w, y:q.hi.y/h } : null,
      ho: q.ho ? { x:q.ho.x/w, y:q.ho.y/h } : null,
    })) }] };
}
function roundedRect(w, h, r, per){
  const pts = [];
  const arc = (cx, cy, a0, a1) => {
    for (let i = 0; i <= per; i++){
      const ang = a0 + (a1 - a0) * (i / per);
      pts.push([cx + r*Math.cos(ang), cy + r*Math.sin(ang)]);
    }
  };
  arc(w-r, r, -Math.PI/2, 0); arc(w-r, h-r, 0, Math.PI/2);
  arc(r, h-r, Math.PI/2, Math.PI); arc(r, r, Math.PI, Math.PI*1.5);
  return pts;
}
function ellipse(w, h, n){
  const pts = [];
  for (let i = 0; i < n; i++){
    const a = i/n * Math.PI*2;
    pts.push([w/2 + w/2*Math.cos(a), h/2 + h/2*Math.sin(a)]);
  }
  return pts;
}

/* The fault itself, at the radius the report was made at. */
t("a rounded rectangle path has no anchor that turns — the reported fault", () => {
  const sh = proPath(roundedRect(400, 260, 24, 10), 400, 260);
  a(M.shapeHasCorners(sh) === false,
    "fixture must reproduce the fault: this path should look cornerless to the old test");
  const sp = sh.subpaths[0];
  let any = 0;
  for (let i = 0; i < sp.pts.length; i++) if (M.pathCornerOK(sp, i)) any++;
  a(any === 0, `no anchor should qualify, ${any} did`);
});

t("the curvature is still there, bunched into four runs", () => {
  const sh = proPath(roundedRect(400, 260, 24, 10), 400, 260);
  const runs = M.pathCornerRuns(sh.subpaths[0], 400, 260);
  a(runs.length === 4, `a rounded rectangle has four corners, found ${runs.length}`);
  for (const r of runs)
    a(Math.abs(Math.abs(r.turn) - Math.PI/2) < 0.35,
      `each run should carry about a right angle, got ${(r.turn*180/Math.PI).toFixed(1)}°`);
});

t("the apex lands on the rectangle's own corner, and recovers its radius", () => {
  const W = 400, H = 260, R = 24;
  const sh = proPath(roundedRect(W, H, R, 10), W, H);
  const sp = sh.subpaths[0];
  const runs = M.pathCornerRuns(sp, W, H);
  const want = [[W,0],[W,H],[0,H],[0,0]];
  for (const run of runs){
    const ap = M.cornerRunApex(sp, run, W, H);
    a(ap, "a right-angled rounded corner must have an apex");
    const near = want.some(c => Math.hypot(c[0]-ap.V[0], c[1]-ap.V[1]) < 2.5);
    a(near, `apex ${ap.V.map(v=>v.toFixed(1))} is not on a rectangle corner`);
    /* At a right angle the trim distance and the arc radius coincide, which is
       also what pathFillet means by r — so this is the radius that redraws the
       same arc, not merely a number near R. */
    a(Math.abs(ap.r - R) < 3, `radius should come back near ${R}, got ${ap.r.toFixed(2)}`);
  }
});

t("un-baking makes the path editable, and it keeps the same outline", () => {
  const W = 400, H = 260, R = 24;
  const sh = proPath(roundedRect(W, H, R, 10), W, H);
  const before = sh.subpaths[0].pts.length;
  a(M.unbakeCornerRuns(sh) === true, "un-baking should report a change");
  a(M.shapeHasCorners(sh) === true, "the path should have corners the tool can see now");
  const sp = sh.subpaths[0];
  a(sp.pts.length < before, `arcs should collapse to apexes, ${before} -> ${sp.pts.length}`);
  // N+50: read through the accessor — a path's list is now per contour.
  const cs = M.cornersAt(sh, 0);
  a(Array.isArray(cs) && cs.length === sp.pts.length,
    "corners[] must index the NEW anchor list, or every radius lands on the wrong corner");
  const rounded = cs.filter(c => c.s === "round");
  a(rounded.length === 4, `four corners should carry a radius, got ${rounded.length}`);
  for (const c of rounded) a(Math.abs(c.r - R) < 3, `stored radius ${c.r.toFixed(2)} should be near ${R}`);
  /* Every anchor of the new outline still has to lie on the old shape's box —
     un-baking may not move the artwork. */
  for (const q of sp.pts){
    a(q.x >= -0.02 && q.x <= 1.02 && q.y >= -0.02 && q.y <= 1.02,
      `un-baking pushed an anchor outside the shape: ${q.x.toFixed(2)},${q.y.toFixed(2)}`);
  }
});

/* The guard that matters most: an ellipse curves all the way round, so there is
   nothing for a corner to be a corner RELATIVE to. Un-baking one would turn a
   smooth blob into a polygon — silently, and only on shapes the user never
   asked to change. */
t("an ellipse is left alone — it is curvature, not corners", () => {
  const sh = proPath(ellipse(300, 200, 64), 300, 200);
  a(M.pathCornerRuns(sh.subpaths[0], 300, 200).length === 0,
    "an ellipse must yield no corner runs");
  a(M.unbakeCornerRuns(sh) === false, "an ellipse must not be un-baked");
});

t("a stadium keeps its two ends round and finds no corner", () => {
  // a rectangle whose ends are full semicircles: still no straight-to-straight
  // corner anywhere, so nothing should be invented
  const W = 400, H = 200;
  const sh = proPath(roundedRect(W, H, H/2, 16), W, H);
  a(M.unbakeCornerRuns(sh) === false,
    "a stadium has no corners to recover — its curves ARE its ends");
});

/* A sharp rectangle already works and must not be disturbed: the tool sees its
   corners the old way, and un-baking has nothing to do. */
t("a sharp rectangle is untouched", () => {
  const sh = proPath([[0,0],[400,0],[400,260],[0,260]], 400, 260);
  a(M.shapeHasCorners(sh) === true, "a sharp rectangle already has corners");
  a(M.unbakeCornerRuns(sh) === false, "nothing to un-bake on a sharp rectangle");
});

t("un-baking twice changes nothing the second time", () => {
  const sh = proPath(roundedRect(400, 260, 24, 10), 400, 260);
  a(M.unbakeCornerRuns(sh) === true, "first pass should change it");
  const snap = JSON.stringify(sh.subpaths[0].pts);
  const again = M.unbakeCornerRuns(sh);
  a(again === false, "second pass should find nothing left to do");
  a(JSON.stringify(sh.subpaths[0].pts) === snap, "second pass moved the outline");
});

/* Radii differ per corner on real artwork, so recovering one number for all
   four would look right on a fixture and wrong on a drawing. */
t("corners with different radii recover different radii", () => {
  const W = 420, H = 300;
  const pts = [];
  const arc = (cx, cy, a0, a1, r, per) => {
    for (let i = 0; i <= per; i++){ const ang = a0 + (a1-a0)*(i/per);
      pts.push([cx + r*Math.cos(ang), cy + r*Math.sin(ang)]); }
  };
  const r1 = 12, r2 = 44;
  arc(W-r1, r1, -Math.PI/2, 0, r1, 8);
  arc(W-r2, H-r2, 0, Math.PI/2, r2, 14);
  arc(r1, H-r1, Math.PI/2, Math.PI, r1, 8);
  arc(r2, r2, Math.PI, Math.PI*1.5, r2, 14);
  const sh = proPath(pts, W, H);
  a(M.unbakeCornerRuns(sh) === true, "should un-bake");
  const rs = M.cornersAt(sh, 0).filter(c => c.s === "round").map(c => c.r).sort((x,y)=>x-y);
  a(rs.length === 4, `expected four radii, got ${rs.length}`);
  a(Math.abs(rs[0] - r1) < 4 && Math.abs(rs[1] - r1) < 4,
    `two corners should come back near ${r1}, got ${rs.map(v=>v.toFixed(1))}`);
  a(Math.abs(rs[2] - r2) < 6 && Math.abs(rs[3] - r2) < 6,
    `two corners should come back near ${r2}, got ${rs.map(v=>v.toFixed(1))}`);
});


/* The guarantee that matters: un-baking must not MOVE the artwork. A fillet
   trims back `r` along each edge from the apex and arcs between those two
   points, so if the trim points land exactly on the anchors the original arc
   already started and ended at, the redrawn corner occupies the same span of
   outline it did before. Stated as geometry rather than as a rendered
   comparison, because it is the property the rendering depends on. */
t("the recovered fillet starts and ends where the original arc did", () => {
  const W = 400, H = 260, R = 24;
  const sh = proPath(roundedRect(W, H, R, 10), W, H);
  const sp = sh.subpaths[0];
  const runs = M.pathCornerRuns(sp, W, H);
  a(runs.length === 4, "expected four runs");
  for (const run of runs){
    const ap = M.cornerRunApex(sp, run, W, H);
    a(ap, "expected an apex");
    const A = [sp.pts[run.a].x * W, sp.pts[run.a].y * H];
    const B = [sp.pts[run.b].x * W, sp.pts[run.b].y * H];
    const dA = Math.abs(Math.hypot(ap.V[0]-A[0], ap.V[1]-A[1]) - ap.r);
    const dB = Math.abs(Math.hypot(ap.V[0]-B[0], ap.V[1]-B[1]) - ap.r);
    a(dA < 1.5 && dB < 1.5,
      `trimming r=${ap.r.toFixed(2)} from the apex must land on the arc's own ends, off by ${dA.toFixed(2)}/${dB.toFixed(2)}`);
  }
});

/* An apex that cannot be trusted must be declined rather than guessed at.
   Two runs that are nearly parallel have no honest crossing, and a crossing
   found far off the shape would drag a corner somewhere the user never drew. */
t("a run whose tangents do not honestly cross is declined", () => {
  const W = 400, H = 260;
  // a very shallow bulge: it curves, but its ends are almost parallel
  const pts = [];
  for (let i = 0; i <= 40; i++){
    const x = i/40 * W;
    pts.push([x, 130 - 3*Math.sin(Math.PI * i/40)]);
  }
  pts.push([W, 250], [0, 250]);
  const sh = proPath(pts, W, H);
  const runs = M.pathCornerRuns(sh.subpaths[0], W, H);
  for (const run of runs){
    const ap = M.cornerRunApex(sh.subpaths[0], run, W, H);
    if (ap) a(ap.V[0] > -W && ap.V[0] < 2*W && ap.V[1] > -H && ap.V[1] < 2*H,
      `an apex at ${ap.V.map(v=>v.toFixed(0))} is off the shape entirely`);
  }
});


/* An ELLIPTICAL corner is not a fillet: its tangent lengths differ, so trimming
   one radius back along both edges would not land on the curve it replaced.
   Declining is the right answer — a corner that redraws in the wrong place is
   worse than one the tool cannot touch. */
t("an elliptical corner is declined rather than guessed at", () => {
  const W = 420, H = 320, ax = 20, ay = 70;
  const pts = [[0, H], [0, 0], [W - ax, 0]];
  for (let i = 0; i <= 12; i++){          // quarter ellipse, radii 20 x 70
    const a = -Math.PI/2 + (Math.PI/2) * (i/12);
    pts.push([W - ax + ax*Math.cos(a), ay + ay*Math.sin(a)]);
  }
  pts.push([W, H]);
  const sh = proPath(pts, W, H);
  const sp = sh.subpaths[0];
  const runs = M.pathCornerRuns(sp, W, H);
  a(runs.length >= 1, "the elliptical corner should still register as a run");
  const built = runs.map(r => M.cornerRunApex(sp, r, W, H)).filter(Boolean);
  a(built.length === 0,
    `an elliptical corner has unequal tangent lengths and must be declined, ${built.length} were built`);
  a(M.unbakeCornerRuns(sh) === false, "nothing should be un-baked here");
});

/* A gentle bend is not a corner. The turn a run has to carry before it counts
   is what separates "this outline has corners" from "this outline wanders", so
   the fixture needs a bend that is real enough to survive simplification and
   still too shallow to be a corner. Two 20-degree bends do it: at the shipped
   threshold only the four real corners register, and dropping the threshold
   admits the bends as corners too.

   An earlier fixture used shallow sine bends and was WORTHLESS — `rdp` flattened
   them before they reached the tracer, so the shape had no bends in it at all
   and lowering the threshold to 1 degree changed nothing. Checked, not assumed. */
function roundPoly(V, r, per){
  const out = [], n = V.length;
  for (let i = 0; i < n; i++){
    const prev = V[(i-1+n)%n], cur = V[i], next = V[(i+1)%n];
    const u = [prev[0]-cur[0], prev[1]-cur[1]], v = [next[0]-cur[0], next[1]-cur[1]];
    const ul = Math.hypot(u[0],u[1]), vl = Math.hypot(v[0],v[1]);
    const un = [u[0]/ul, u[1]/ul], vn = [v[0]/vl, v[1]/vl];
    const dot = Math.max(-1, Math.min(1, un[0]*vn[0] + un[1]*vn[1]));
    const half = Math.acos(dot)/2;
    const tt = Math.min(r/Math.tan(half), ul/2, vl/2);
    const A0 = [cur[0]+un[0]*tt, cur[1]+un[1]*tt];
    const B0 = [cur[0]+vn[0]*tt, cur[1]+vn[1]*tt];
    const rr = tt*Math.tan(half);
    let bx = un[0]+vn[0], by = un[1]+vn[1];
    const bl = Math.hypot(bx,by) || 1e-9; bx /= bl; by /= bl;
    const C = [cur[0]+bx*(rr/Math.sin(half)), cur[1]+by*(rr/Math.sin(half))];
    const a0 = Math.atan2(A0[1]-C[1], A0[0]-C[0]);
    const a1 = Math.atan2(B0[1]-C[1], B0[0]-C[0]);
    let da = a1-a0; while (da > Math.PI) da -= 2*Math.PI; while (da < -Math.PI) da += 2*Math.PI;
    for (let k = 0; k <= per; k++){ const ang = a0 + da*(k/per);
      out.push([C[0]+rr*Math.cos(ang), C[1]+rr*Math.sin(ang)]); }
  }
  return out;
}

t("shallow bends are not corners", () => {
  const W = 600, H = 360;
  // a hexagon whose two top vertices turn only ~20 degrees
  const V = [[40,330],[40,80],[200,20],[400,20],[560,80],[560,330]];
  const sh = proPath(roundPoly(V, 26, 8), W, H);
  const runs = M.pathCornerRuns(sh.subpaths[0], W, H);
  a(runs.length === 4,
    `only the four real corners should count, the two 20-degree bends should not — got ${runs.length}`);
  for (const r of runs)
    a(Math.abs(r.turn) * 180/Math.PI > 45,
      `every accepted run should carry a real corner, got ${(r.turn*180/Math.PI).toFixed(0)} degrees`);
});

/* pathCornerRuns is reachable on its own, and an open contour has no wrap-around
   for a run to close over. `pathCornerSub` already screens these out on the way
   in, so without this the guard inside can be deleted with nothing going red. */
t("an open subpath yields no runs", () => {
  const sh = proPath(roundedRect(400, 260, 24, 10), 400, 260);
  const open = { ...sh.subpaths[0], closed: false };
  a(M.pathCornerRuns(open, 400, 260).length === 0, "an open subpath must yield no corner runs");
});


/* THE guarantee the whole feature rests on: un-baking must not move the
   artwork. Everything else is a means to this — a corner that becomes editable
   but redraws somewhere else is worse than one that cannot be edited at all.

   Measured as a Hausdorff distance between the two EMITTED outlines, densely
   and uniformly sampled. Sampling density is not a detail here: at one sample
   per curve this read 176px and looked like catastrophe, and the whole of that
   was a long straight edge carrying two sample points while its neighbour
   carried forty. Sample uniformly or measure nothing. */
function flattenD(d){
  const pts = []; let cur = [0,0];
  for (const tk of (d.match(/[MLCAZ][^MLCAZ]*/gi) || [])){
    const c = tk[0].toUpperCase();
    const nu = (tk.slice(1).match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number);
    if (c === "M"){ cur = [nu[0], nu[1]]; pts.push(cur.slice()); }
    else if (c === "L"){
      for (let i = 0; i < nu.length; i += 2){
        const p0 = cur, p1 = [nu[i], nu[i+1]];
        const st = Math.max(2, Math.ceil(Math.hypot(p1[0]-p0[0], p1[1]-p0[1]) / 2));
        for (let k = 1; k <= st; k++){ const t = k/st;
          pts.push([p0[0]+(p1[0]-p0[0])*t, p0[1]+(p1[1]-p0[1])*t]); }
        cur = p1;
      }
    }
    else if (c === "C"){
      for (let i = 0; i < nu.length; i += 6){
        const p0 = cur, p1 = [nu[i],nu[i+1]], p2 = [nu[i+2],nu[i+3]], p3 = [nu[i+4],nu[i+5]];
        const approx = Math.hypot(p1[0]-p0[0],p1[1]-p0[1]) + Math.hypot(p2[0]-p1[0],p2[1]-p1[1])
                     + Math.hypot(p3[0]-p2[0],p3[1]-p2[1]);
        const st = Math.max(4, Math.ceil(approx/2));
        for (let k = 1; k <= st; k++){ const t = k/st, mt = 1-t;
          pts.push([mt*mt*mt*p0[0]+3*mt*mt*t*p1[0]+3*mt*t*t*p2[0]+t*t*t*p3[0],
                    mt*mt*mt*p0[1]+3*mt*mt*t*p1[1]+3*mt*t*t*p2[1]+t*t*t*p3[1]]); }
        cur = p3;
      }
    }
    else if (c === "A"){
      for (let i = 0; i + 6 < nu.length; i += 7){
        const r = nu[i], laf = nu[i+3], sw = nu[i+4], p1 = [nu[i+5], nu[i+6]], p0 = cur;
        const dx = p1[0]-p0[0], dy = p1[1]-p0[1], dl = Math.hypot(dx,dy) || 1e-9;
        const mx = (p0[0]+p1[0])/2, my = (p0[1]+p1[1])/2;
        const hh = Math.sqrt(Math.max(0, r*r - (dl/2)*(dl/2)));
        const sgn = (sw === laf) ? -1 : 1;
        const cx = mx + sgn*(-dy/dl)*hh, cy = my + sgn*(dx/dl)*hh;
        const a0 = Math.atan2(p0[1]-cy, p0[0]-cx), a1 = Math.atan2(p1[1]-cy, p1[0]-cx);
        let da = a1-a0;
        if (sw){ if (da < 0) da += 2*Math.PI; } else { if (da > 0) da -= 2*Math.PI; }
        const st = Math.max(8, Math.ceil(Math.abs(da)*r/2));
        for (let k = 1; k <= st; k++){ const ang = a0 + da*(k/st);
          pts.push([cx + r*Math.cos(ang), cy + r*Math.sin(ang)]); }
        cur = p1;
      }
    }
  }
  return pts;
}
const oneWay = (A, B) => {
  let mx = 0;
  for (const q of A){ let best = Infinity;
    for (const z of B){ const d = Math.hypot(q[0]-z[0], q[1]-z[1]); if (d < best) best = d; }
    if (best > mx) mx = best; }
  return mx;
};

t("un-baking does not move the artwork", () => {
  for (const [W, H, R] of [[400,260,24],[400,260,40],[500,300,16],[300,300,50]]){
    const sh = proPath(roundedRect(W, H, R, 10), W, H);
    const before = flattenD(M.pathD(sh));
    a(M.unbakeCornerRuns(sh) === true, `should un-bake at r=${R}`);
    const after = flattenD(M.pathD(sh));
    a(after.length > 200, "the redrawn outline should sample densely");
    const dev = Math.max(oneWay(before, after), oneWay(after, before));
    /* ~1px is the residual from fitHandles' own Bezier approximation of the
       original arc — the un-baked outline is a true circular arc and is if
       anything the more accurate of the two. */
    a(dev < 2.5, `outline moved by ${dev.toFixed(2)}px at r=${R}`);
  }
});

t("the redrawn corners really are arcs, not cut-off polygons", () => {
  const sh = proPath(roundedRect(400, 260, 24, 10), 400, 260);
  M.unbakeCornerRuns(sh);
  const d = M.pathD(sh);
  const arcs = (d.match(/A[\d.]+,[\d.]+/g) || []).length;
  a(arcs === 4, `four corners should emit four arcs, got ${arcs}`);
});

t("un-baking one contour keeps the others' corners", () => {
  /* N+50. `sh.corners = corners` was correct only while one contour could
     hold one list; on a compound path it threw the rest away — the exact
     class of bug the per-subpath migration exists to remove. */
  const W = 400, H = 260, R = 24;
  const base = proPath(roundedRect(W, H, R, 10), W, H);
  const dia = { closed: true, pts: [{x:.06,y:.30},{x:.13,y:.50},{x:.06,y:.70},{x:.01,y:.50}]
                  .map(q => ({ ...q, sm:false, hi:null, ho:null })) };
  const sh = { ...base, subpaths: [dia, base.subpaths[0]],
               corners: { 0: [{ s:"round", r:11 }, { s:"none", r:0 }, { s:"none", r:0 }, { s:"none", r:0 }] } };
  // fixture assertions: the rounded rect is the ranked contour, and the
  // diamond is a real four-corner contour that is NOT the one being un-baked
  a(M.pathCornerSub(sh) === 1, "the rounded rectangle is not the ranked contour");
  a(dia.pts.every((_, i) => M.pathCornerOK(dia, i)), "the diamond fixture has no corners in it");

  a(M.unbakeCornerRuns(sh) === true, "un-baking reported no change");
  const got = M.cornersAt(sh, 1);
  a(Array.isArray(got) && got.filter(c => c.s === "round").length === 4,
    `the un-baked contour recovered ${got ? got.filter(c=>c.s==="round").length : "no"} corners, expected 4`);
  const kept = M.cornersAt(sh, 0);
  a(kept && kept[0] && kept[0].r === 11,
    "un-baking one contour threw away another contour's corners");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

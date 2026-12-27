/* Rounded corners must be TANGENT to the edges they meet — N+45.
 *
 * THE REPORT. A hexagon, a star and a shield all came back looking like the
 * corner had been popped OUT rather than smoothed, and the star "not smooth
 * enough". Rectangles looked fine, which is why this survived this long.
 *
 * THE CAUSE. A rounded corner involves two different lengths:
 *   t — how far back along each edge the arc begins (the OFFSET)
 *   R — the radius of the arc
 * related by R = t * tan(theta/2) for an interior angle theta. `cornerPath`
 * used ONE number for both, which is exactly right at theta = 90 degrees and
 * wrong everywhere else. The arc then met the straight edge at an angle
 * instead of flowing into it, and that angle is the visible pop.
 *
 * WHAT IS MEASURED HERE. Not the source, and not the numbers in the `d`
 * string either — those can be right while the shape is wrong. The tests
 * reconstruct the CIRCLE from the emitted arc, take its tangent direction at
 * each end, and compare that against the straight segment leading in. The
 * answer is an angle in degrees, and tangency means zero.
 * Against the previous build that measurement reads:
 *   rectangle 90 deg -> 0     pentagon 108 deg -> 18
 *   hexagon  120 deg -> 30    star point 36 deg -> 54
 *
 * WHAT THIS CANNOT COVER. Whether the result LOOKS like Illustrator's. It
 * pins the geometry — tangency, and the radius meaning what the widget says —
 * and a browser still has to say whether the size feels right on the slider.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  let i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const { cornerPath } = new Function(grab("cornerPath") + "\nreturn {cornerPath};")();

/* ---- read a path back as geometry, so the assertions are about SHAPE ---- */
function parse(d){
  const toks = d.match(/[MLAZ]|-?[\d.]+/g) || [];
  const seq = []; let i = 0, cur = null;
  while (i < toks.length){
    const c = toks[i++];
    if (c === "M" || c === "L"){ const q = [+toks[i++], +toks[i++]]; seq.push({ t: c, p: q }); cur = q; }
    else if (c === "A"){
      const rx = +toks[i++]; i++; i++; const la = +toks[i++]; const sw = +toks[i++];
      const q = [+toks[i++], +toks[i++]];
      seq.push({ t: "A", r: rx, la, sw, from: cur, p: q }); cur = q;
    }
  }
  return seq;
}
/* The SVG spec's own endpoint-to-centre conversion (F.6.5), for the circular
   case rx = ry and no x-rotation. Guessing which of the two candidate centres
   the flags mean is how the first version of this measure got every arc
   perpendicular to its edge — the spec is not ambiguous, so follow it. */
function arcCentre(s){
  const [x1, y1] = s.from, [x2, y2] = s.p;
  let R = s.r;
  const dx2 = (x1 - x2)/2, dy2 = (y1 - y2)/2;
  const l = (dx2*dx2 + dy2*dy2) / (R*R);
  if (l > 1) R *= Math.sqrt(l);                 // spec: scale radius up to fit
  const num = R*R*R*R - R*R*dy2*dy2 - R*R*dx2*dx2;
  const den = R*R*dy2*dy2 + R*R*dx2*dx2;
  let factor = Math.sqrt(Math.max(0, num/den));
  if (s.la === s.sw) factor = -factor;
  const cxp = factor * R * dy2 / R, cyp = factor * -(R * dx2) / R;
  return [cxp + (x1+x2)/2, cyp + (y1+y2)/2];
}
/* The worst angle, in degrees, between an arc's tangent and the straight
   segment feeding into it. Zero is tangent. */
function worstKink(d){
  const seq = parse(d); let worst = 0, arcs = 0;
  for (let k = 0; k < seq.length; k++){
    const s = seq[k]; if (s.t !== "A") continue;
    const prev = seq[k-1]; if (!prev) continue;
    const c = arcCentre(s); if (!c) continue;
    arcs++;
    const tan = [-(s.from[1]-c[1]), s.from[0]-c[0]];
    /* The straight run feeding this arc ENDS where the arc begins, so
       `prev.p` is the arc's own start point and subtracting it gives a
       zero-length vector — atan2(0,0) is 0, and every corner measured
       perfectly tangent no matter how wrong it was. Walk back to the point
       before it. The canary test below is what caught this; without it the
       whole file passed on the broken build. */
    /* Find what really precedes this arc. Three cases have to be told apart
       and the first two versions of this measure confused them:
         - a normal straight run feeding the arc. Its END point IS the arc's
           start (paths are continuous), so the direction has to come from
           where that run BEGINS, one segment further back.
         - a run of ZERO length, which the emitter leaves behind when
           clamping eats an edge whole — `L100,30` sitting between two arcs.
         - two arcs meeting directly, where tangency is arc-to-arc. */
    let before = null, arcJoin = null;
    for (let j = 1; j < seq.length; j++){
      const seg = seq[(k - j + seq.length) % seq.length];
      if (seg.t === "M") continue;
      if (seg.t === "A"){
        if (Math.hypot(seg.p[0]-s.from[0], seg.p[1]-s.from[1]) < 1e-6) arcJoin = seg;
        else before = seg.p;
        break;
      }
      const st = seq[(k - j - 1 + seq.length) % seq.length];
      if (st && Math.hypot(st.p[0]-s.from[0], st.p[1]-s.from[1]) > 1e-6){ before = st.p; break; }
      // a zero-length straight run: keep walking
    }
    if (arcJoin){
      const pc = arcCentre(arcJoin);
      if (!pc) continue;
      const tPrev = [-(arcJoin.p[1]-pc[1]), arcJoin.p[0]-pc[0]];
      let ang = Math.abs(Math.atan2(tPrev[0]*tan[1]-tPrev[1]*tan[0], tPrev[0]*tan[0]+tPrev[1]*tan[1]))*180/Math.PI;
      if (ang > 90) ang = 180 - ang;
      worst = Math.max(worst, ang);
      continue;
    }
    if (!before) continue;
    const edge = [s.from[0]-before[0], s.from[1]-before[1]];
    let ang = Math.abs(Math.atan2(tan[0]*edge[1]-tan[1]*edge[0], tan[0]*edge[0]+tan[1]*edge[1]))*180/Math.PI;
    if (ang > 90) ang = 180 - ang;
    worst = Math.max(worst, ang);
  }
  return { worst, arcs };
}

const poly = (N, R) => { const q = []; for (let i = 0; i < N; i++){ const ang = Math.PI*2*i/N; q.push([R*Math.cos(ang), R*Math.sin(ang)]); } return q; };
const star = (R, r) => { const q = []; for (let i = 0; i < 10; i++){ const ang = -Math.PI/2 + i*Math.PI/5; const rr = i%2 ? r : R; q.push([rr*Math.cos(ang), rr*Math.sin(ang)]); } return q; };
const RECT = [[0,0],[400,0],[400,300],[0,300]];

t("the tests' own kink measure reports a corner it should call WRONG", () => {
  /* Rule 22. The measure is the whole file — if it cannot report a non-zero
     angle, every assertion below passes on any build at all. Fed the old
     construction by hand (offset used as radius on a 120 degree corner) it
     must come back near 30 degrees. */
  const R = 595, pts = poly(6, R);
  const cur = pts[1], prev = pts[0], next = pts[2];
  const u = (from, to) => { const v = [to[0]-from[0], to[1]-from[1]], l = Math.hypot(v[0], v[1]); return [v[0]/l, v[1]/l]; };
  const uIn = u(cur, prev), uOut = u(cur, next), off = 200;
  const A = [cur[0]+uIn[0]*off, cur[1]+uIn[1]*off], B = [cur[0]+uOut[0]*off, cur[1]+uOut[1]*off];
  const cross = uIn[0]*uOut[1] - uIn[1]*uOut[0];
  const bad = `M${prev[0]},${prev[1]} L${A[0]},${A[1]} A${off},${off} 0 0 ${cross>0?0:1} ${B[0]},${B[1]} Z`;
  const m = worstKink(bad);
  a(m.arcs === 1, `the measure found ${m.arcs} arcs in a path with one`);
  a(m.worst > 25 && m.worst < 35, `the old construction measured ${m.worst.toFixed(1)} deg, expected about 30`);
});

t("a rounded corner is TANGENT on every polygon, not just on rectangles", () => {
  for (const [name, pts, r] of [
    ["rectangle", RECT, 40],
    ["pentagon", poly(5, 300), 60],
    ["hexagon", poly(6, 595), 309],
    ["octagon", poly(8, 300), 50],
    ["triangle", poly(3, 300), 40],
    ["star", star(740, 300), 253],
  ]){
    const m = worstKink(cornerPath(pts, r, "round"));
    a(m.arcs >= 3, `${name}: only ${m.arcs} arcs were emitted`);
    a(m.worst < 0.5, `${name}: the arc meets its edge at ${m.worst.toFixed(1)} deg — it should flow into it`);
  }
});

t("a rectangle is UNCHANGED — the one case that was always right", () => {
  /* theta = 90 makes tan(theta/2) = 1, so offset and radius coincide and the
     old output was correct. Anything else here would be a regression in the
     commonest shape in the app. */
  const d = cornerPath(RECT, 40, "round");
  const seq = parse(d);
  const arcs = seq.filter(s => s.t === "A");
  a(arcs.length === 4, `a rectangle emitted ${arcs.length} arcs`);
  for (const s of arcs) a(Math.abs(s.r - 40) < 0.01, `a 40px rectangle corner emitted radius ${s.r}`);
});

t("the widget's number is the RADIUS, which is what it says it is", () => {
  /* The reported bug is partly this: the slider says radius and the code
     spent it as an offset. On a 120 degree corner those differ by a factor
     of 1.73, so the shape never matched the number. */
  const d = cornerPath(poly(6, 595), 200, "round");
  const arcs = parse(d).filter(s => s.t === "A");
  a(arcs.length === 6, `a hexagon emitted ${arcs.length} arcs`);
  for (const s of arcs)
    a(Math.abs(s.r - 200) < 0.5, `asked for radius 200, emitted ${s.r}`);
});

t("a radius too large for its edges is reduced but stays tangent", () => {
  /* The budget is spent in OFFSET now, and the radius is recomputed from
     whatever offset survived — a corner squeezed by a short edge that kept
     its original radius would be back to meeting the edge at an angle. */
  /* A rectangle alone cannot show this: at 90 degrees offset and radius
     coincide, so the OLD code clamps correctly too and the assertion passes
     on a broken build. The hexagon is the fixture that discriminates. */
  const box = [[0,0],[100,0],[100,60],[0,60]];
  const mb = worstKink(cornerPath(box, 9999, "round"));
  a(mb.arcs === 4, `the box emitted ${mb.arcs} arcs`);
  a(mb.worst < 0.5, `a clamped box corner meets its edge at ${mb.worst.toFixed(1)} deg`);
  for (const s of parse(cornerPath(box, 9999, "round")).filter(x => x.t === "A"))
    a(s.r <= 30.01, `a corner on a 60px-tall box kept radius ${s.r}`);

  const hex = poly(6, 300);
  const dh = cornerPath(hex, 9999, "round");
  const mh = worstKink(dh);
  a(mh.arcs === 6, `the hexagon emitted ${mh.arcs} arcs`);
  a(mh.worst < 0.5, `a clamped hexagon corner meets its edge at ${mh.worst.toFixed(1)} deg`);
  /* And the radius must be recomputed from the offset that SURVIVED the
     budget: a hexagon edge is 300, so each corner gets 150 of offset and a
     tangent arc of 150*tan(60) = 259.8. A build that kept the asked-for
     radius, or that spent the budget in radius instead of offset, lands
     somewhere else. */
  for (const s of parse(dh).filter(x => x.t === "A"))
    a(Math.abs(s.r - 259.8) < 1, `a fully clamped hexagon corner emitted radius ${s.r}, expected 259.8`);
});

t("two greedy corners on one short edge still do not overlap", () => {
  /* The budget that already existed, re-checked because it now divides a
     different quantity. Every emitted point must stay inside the original
     box; an overlap shows up as a coordinate outside it. */
  const pts = [[0,0],[80,0],[80,300],[0,300]];
  const d = cornerPath(pts, 500, "round");
  const nums = parse(d).map(s => s.p);
  for (const [x, y] of nums){
    a(x >= -0.5 && x <= 80.5, `a corner ran to x=${x} outside a box 80 wide`);
    a(y >= -0.5 && y <= 300.5, `a corner ran to y=${y} outside a box 300 tall`);
  }
});

t("chamfer and invert still answer, and invert curves the other way", () => {
  /* Only `round` was diagnosed. The other two share the offset budget, so
     they have to be checked for having been dragged along with it. */
  const pts = poly(6, 300);
  const ch = cornerPath(pts, 60, "chamfer");
  a(!/A/.test(ch), "a chamfer emitted an arc");
  a((ch.match(/L/g) || []).length >= 6, "a chamfer emitted no cut corners");
  const rd = parse(cornerPath(pts, 60, "round")).filter(s => s.t === "A");
  const iv = parse(cornerPath(pts, 60, "invert")).filter(s => s.t === "A");
  a(iv.length === rd.length && iv.length === 6, "invert emitted a different number of arcs");
  a(iv[0].sw !== rd[0].sw, "invert curves the same way round as round");
});

t("a collinear point and a zero radius are still left alone", () => {
  const withFlat = [[0,0],[200,0],[400,0],[400,300],[0,300]];
  const d = cornerPath(withFlat, 40, "round");
  a(/200,0/.test(d), "the collinear point was rounded or dropped");
  const none = cornerPath(RECT, 0, "round");
  a(/^<polygon/.test(none), "a zero radius did not fall back to the plain polygon");
});

t("a needle-sharp spike does not run away", () => {
  /* offset = r / tan(theta/2), and theta goes to zero on a spike — so the
     offset goes to infinity. Both the cap inside offsetFor and the edge
     budget have to hold, or the corner swallows the shape and the emitted
     numbers stop being finite. */
  const spike = [[0,0],[600,4],[600,-4]];          // interior angle well under 1 degree
  const d = cornerPath(spike, 400, "round");
  const nums = (d.match(/-?[\d.]+/g) || []).map(Number);
  for (const v of nums) a(isFinite(v), `the spike emitted a non-finite number in ${d.slice(0,120)}`);
  for (const seg of parse(d)) {
    a(seg.p[0] >= -1 && seg.p[0] <= 601, `a spike corner ran to x=${seg.p[0]}`);
    a(seg.p[1] >= -5 && seg.p[1] <= 5, `a spike corner ran to y=${seg.p[1]}`);
  }
});

t("a repeated point and a straight-through corner are not treated as corners", () => {
  /* A duplicate point has no angle at all and a 180 degree corner has nothing
     to round. Both make tan(theta/2) blow up or vanish; both must fall back
     to emitting the point. */
  const dup = [[0,0],[100,0],[100,0],[100,100],[0,100]];
  const d1 = cornerPath(dup, 20, "round");
  for (const v of (d1.match(/-?[\d.]+/g) || []).map(Number)) a(isFinite(v), `a duplicate point emitted ${v}`);
  const flat = [[0,0],[50,0],[100,0],[100,100],[0,100]];
  const d2 = cornerPath(flat, 20, "round");
  for (const v of (d2.match(/-?[\d.]+/g) || []).map(Number)) a(isFinite(v), `a straight-through corner emitted ${v}`);
  a(/50,0/.test(d2), "the straight-through point was rounded or dropped");
});

t("the edge budget, not just the half-edge cap, keeps neighbours apart", () => {
  /* `Math.min(t, len/2, len/2)` alone lets BOTH corners on one edge take half
     of it, which exactly meets and does not overlap — so a fixture with equal
     radii cannot tell the budget from the cap. Unequal radii can: the big one
     must be cut back further than half. */
  const pts = [[0,0],[100,0],[100,400],[0,400]];
  const d = cornerPath(pts, [90, 10, 10, 10], "round");
  const seq = parse(d);
  for (const seg of seq){
    a(seg.p[0] >= -0.5 && seg.p[0] <= 100.5, `a corner ran to x=${seg.p[0]} outside a 100-wide box`);
    a(seg.p[1] >= -0.5 && seg.p[1] <= 400.5, `a corner ran to y=${seg.p[1]}`);
  }
  /* The top edge is 100 long and the two corners on it ask for 90 and 10, so
     they must share it in that proportion — 90 and 10 — not take half each. */
  const first = seq[0].p;
  a(Math.abs(first[1] - 90) < 1, `the greedy corner took ${first[1].toFixed(1)} of the left edge, expected about 90`);
});

/* ==================================================================
   INVERT, which is a different construction and was BROKEN BY N+45.
   ================================================================== */

t("an inverted corner is centred ON the vertex, at every corner angle", () => {
  /* No circle is tangent to both edges while bulging toward the vertex —
     every circle tangent to two lines sits on an angle bisector, and the
     external one touches the rays one forward and one backward, so it cannot
     reach both edges of the corner. An inverted corner is therefore the arc
     centred on the VERTEX: every point exactly the trim distance away.
     N+45 gave invert the round fillet's radius, t*tan(theta/2), which is
     right only at 90 degrees — the same class of error it had just fixed. */
  for (const [name, pts, r] of [
    ["rectangle", RECT, 40], ["pentagon", poly(5, 300), 60],
    ["hexagon", poly(6, 300), 50], ["triangle", poly(3, 300), 40],
  ]){
    const d = cornerPath(pts, r, "invert");
    const arcs = parse(d).filter(x => x.t === "A");
    a(arcs.length === pts.length, `${name}: emitted ${arcs.length} arcs for ${pts.length} corners`);
    for (const arc of arcs){
      a(Math.abs(arc.r - r) < 0.01,
        `${name}: an inverted corner asked for ${r} emitted radius ${arc.r}`);
      /* Centred on the vertex means BOTH trim points are exactly r away from
         it — check against the corner the arc actually belongs to. */
      const v = pts.reduce((best, q) =>
        Math.hypot(q[0]-arc.from[0], q[1]-arc.from[1]) < Math.hypot(best[0]-arc.from[0], best[1]-arc.from[1]) ? q : best, pts[0]);
      a(Math.abs(Math.hypot(arc.from[0]-v[0], arc.from[1]-v[1]) - r) < 0.05,
        `${name}: the arc starts ${Math.hypot(arc.from[0]-v[0], arc.from[1]-v[1]).toFixed(2)} from its vertex, expected ${r}`);
      a(Math.abs(Math.hypot(arc.p[0]-v[0], arc.p[1]-v[1]) - r) < 0.05,
        `${name}: the arc ends ${Math.hypot(arc.p[0]-v[0], arc.p[1]-v[1]).toFixed(2)} from its vertex, expected ${r}`);
    }
  }
});

t("invert and round are NOT the same arc except at 90 degrees", () => {
  /* The assertion that would have caught N+45 breaking invert while fixing
     round. On a rectangle they coincide — that is the whole trap. */
  const rSq = parse(cornerPath(RECT, 40, "round")).filter(x => x.t === "A")[0].r;
  const iSq = parse(cornerPath(RECT, 40, "invert")).filter(x => x.t === "A")[0].r;
  a(Math.abs(rSq - iSq) < 0.01, `at 90 degrees the two radii should agree, got ${rSq} and ${iSq}`);
  /* Both now emit the RADIUS the widget asked for — that is the fix, and it
     means the radius alone cannot tell them apart. What differs is how far
     back along the edge each one starts: round trims r/tan(theta/2), invert
     trims r, because its arc is centred on the vertex. On a hexagon
     (120 degrees) that is 28.87 against 50. */
  const hex = poly(6, 300), r = 50;
  const trimOf = style => {
    const arc = parse(cornerPath(hex, r, style)).filter(x => x.t === "A")[0];
    const v = hex.reduce((best, q) =>
      Math.hypot(q[0]-arc.from[0], q[1]-arc.from[1]) < Math.hypot(best[0]-arc.from[0], best[1]-arc.from[1]) ? q : best, hex[0]);
    return Math.hypot(arc.from[0]-v[0], arc.from[1]-v[1]);
  };
  const tRound = trimOf("round"), tInv = trimOf("invert");
  a(Math.abs(tRound - r/Math.tan(60*Math.PI/180)) < 0.1,
    `round trimmed ${tRound.toFixed(2)}, expected ${(r/Math.tan(60*Math.PI/180)).toFixed(2)}`);
  a(Math.abs(tInv - r) < 0.1, `invert trimmed ${tInv.toFixed(2)}, expected ${r}`);
  a(Math.abs(tRound - tInv) > 5, "round and invert trimmed the same distance at 120 degrees");
  /* And the radius is the asked-for one in both — the whole point of the fix. */
  for (const st of ["round", "invert"]){
    const rad = parse(cornerPath(hex, r, st)).filter(x => x.t === "A")[0].r;
    a(Math.abs(rad - r) < 0.05, `${st} emitted radius ${rad} for an asked-for ${r}`);
  }
});

t("a chamfer's number is still the cut-back distance, unconverted", () => {
  /* Only ROUND converts radius to offset. Converting chamfer too would move
     every chamfered corner in every saved document for no reason. */
  const hex = poly(6, 300);
  const d = cornerPath(hex, 50, "chamfer");
  const seq = parse(d);
  let found = 0;
  for (const v of hex){
    const near = seq.filter(x => Math.abs(Math.hypot(x.p[0]-v[0], x.p[1]-v[1]) - 50) < 0.05);
    if (near.length) found++;
  }
  a(found >= 5, `only ${found} of 6 chamfer cuts sat 50 from their vertex`);
});

/* ==================================================================
   THE OTHER CORNER ENGINE. `pathFillet` treats PATHS — pen paths, open
   paths, compound paths, anything out of a boolean or a blend — and it is
   a separate implementation that had the identical bug.
   ================================================================== */

const { pathFillet } = new Function(grab("pathFillet") + "\nreturn {pathFillet};")();

t("pathFillet exists and answers, so the path engine is really being tested", () => {
  a(typeof pathFillet === "function", "pathFillet is not in this build");
  const r = pathFillet([0,100], [0,0], [100,0], 30, "round");
  a(r && r.d, "pathFillet returned nothing for a plain 90 degree corner");
  a(r.A && r.B, "pathFillet returned no trim points");
});

t("a path corner is TANGENT too, at angles other than 90", () => {
  /* The reported case was an Exclude of two diamonds, whose corners are 60
     and 120 degrees — neither of them 90, which is why it looked wrong.
     Built here as three points so the angle is exact and known. */
  for (const [name, deg] of [["right", 90], ["blunt", 120], ["sharp", 60], ["very sharp", 30]]){
    const th = deg*Math.PI/180;
    const cur = [0,0];
    const prev = [Math.cos(th/2)*200,  Math.sin(th/2)*200];
    const next = [Math.cos(th/2)*200, -Math.sin(th/2)*200];
    const seg = pathFillet(prev, cur, next, 40, "round");
    a(seg, `${name}: pathFillet refused a ${deg} degree corner`);
    const d = `M${prev[0]},${prev[1]} L${seg.A[0]},${seg.A[1]} ${seg.d}`;
    const m = worstKink(d);
    a(m.arcs === 1, `${name}: measured ${m.arcs} arcs`);
    a(m.worst < 0.5, `${name} (${deg} deg): the path corner meets its edge at ${m.worst.toFixed(1)} deg`);
  }
});

t("an inverted PATH corner is centred on the vertex, like the shape engine", () => {
  /* The two engines must agree, or the same corner treatment means two
     different things depending on whether the shape has been through a
     boolean. */
  for (const deg of [60, 90, 120]){
    const th = deg*Math.PI/180, r = 40, cur = [0,0];
    const prev = [Math.cos(th/2)*200,  Math.sin(th/2)*200];
    const next = [Math.cos(th/2)*200, -Math.sin(th/2)*200];
    const seg = pathFillet(prev, cur, next, r, "invert");
    a(seg, `pathFillet refused an inverted ${deg} degree corner`);
    const rad = +(seg.d.match(/A([\d.]+),/)[1]);
    a(Math.abs(rad - r) < 0.05, `an inverted path corner at ${deg} deg emitted radius ${rad}, expected ${r}`);
    a(Math.abs(Math.hypot(seg.A[0]-cur[0], seg.A[1]-cur[1]) - r) < 0.05, `the trim point is not ${r} from the vertex`);
  }
});

t("a path chamfer is still a straight cut", () => {
  const seg = pathFillet([0,200], [0,0], [200,0], 40, "chamfer");
  a(seg && /^L/.test(seg.d), `a path chamfer emitted ${seg && seg.d}`);
});

t("pathFillet refuses a degenerate corner instead of emitting NaN", () => {
  /* An open path's endpoints, a duplicate anchor and a zero radius all reach
     here. Each must come back null rather than a path full of NaN. */
  a(pathFillet([0,0], [0,0], [100,0], 40, "round") === null, "a zero-length side was treated as a corner");
  a(pathFillet([0,100], [0,0], [0,0], 40, "round") === null, "a zero-length side was treated as a corner");
  a(pathFillet([0,100], [0,0], [100,0], 0, "round") === null, "a zero radius was treated as a corner");
  /* And a straight-through anchor must not blow up: tan(theta/2) diverges. */
  const flat = pathFillet([-100,0], [0,0], [100,0], 40, "round");
  if (flat) for (const v of (flat.d.match(/-?[\d.]+/g) || []).map(Number))
    a(isFinite(v), `a straight-through path anchor emitted ${v}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

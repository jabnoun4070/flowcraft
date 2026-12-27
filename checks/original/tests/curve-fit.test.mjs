/* Curve fitting for the tracer — N+42.
 *
 * WHY THIS EXISTS. Trace to vector was measured ten times less faithful than
 * Copy/Cut, and the backlog's diagnosis was "RDP and the bezier fit STACKED".
 * That is half of it. The other half, found by measuring a bare 4px bar, is
 * the MECHANISM: `catmullRomToBezier` sizes each handle from the distance
 * between the NEIGHBOURING anchors, and RDP has just made that distance the
 * length of the adjacent straight run. A 4px bar 220px long gets a 36px
 * handle on the corner at its end — the control point lands at y=3.92 on a
 * bar whose top edge is y=40.5.
 *
 * The guard that exists to stop this is `cornerCos`, and NO CALLER HAS EVER
 * PASSED IT to `maskEdges` — not `maskTrace`, not `pixSelTrace`, not
 * `setPixSel`, not `imgMaskFromMask`. Corner detection has been off on every
 * mask trace since the function was written. That single default is worth
 * more than the fitter (8210 wrong pixels -> 288 on the logo fixture, at the
 * same node count), and it is tested here separately from the fitter so a
 * regression in either is named for what it is.
 *
 * WHAT THE FITTER ADDS on top of that, measured at EQUAL NODE COUNT rather
 * than at equal tolerance: 1.06-2.62x fewer wrong pixels on the logo,
 * 1.04-3.22x on a smooth blob, 1.08-2.12x on rectangles and a star.
 *
 * WHAT IS DELIBERATELY NOT TOUCHED. `smooth:false` — the ants, the stored
 * image mask, Copy and Cut — is pixel-exact at eps 0.35 and confirmed in a
 * browser. Two tests below pin that it is byte-identical to the old route,
 * and they CANNOT go red before the fix; they are guards, not evidence.
 *
 * WHAT THIS CANNOT COVER, and a browser can: whether a fitted outline is
 * pleasant to EDIT. Fewer nodes in the right places is the claim, and node
 * count is measurable; "the handles feel right when you drag one" is not.
 *
 * No async tests in this file, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=... FC_VEC=... node ...
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const win = {};
new Function("window", readFileSync(new URL(process.env.FC_VEC || "../flowcraft-vectorize.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const V = win.FCVectorize;

const grab = n => {
  let i = pro.indexOf(`\nasync function ${n}(`);
  if (i < 0) i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const lift = (names, free = {}) => {
  const keys = Object.keys(free);
  return new Function(...keys, names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")(...keys.map(k => free[k]));
};

/* ------------------------------------------------------------------
   A rasteriser the TESTS own, so "this path means these pixels" is answered
   by something other than the code that wrote the path. The one in
   image-mask.test.mjs is M/L only and cannot read a cubic at all, which is
   the entire subject here — so this one flattens C segments first, and is
   checked on THREE answers known by construction before it is trusted,
   including a CURVED one (rule 22). A curve-blind rasteriser would agree
   with a broken fitter on every test below.
   ------------------------------------------------------------------ */
function pathToPolys(d, flat = 0.02){
  const toks = d.match(/[MLCZ]|-?[\d.]+/g) || [];
  const polys = []; let cur = null, px = 0, py = 0, sx = 0, sy = 0, i = 0;
  while (i < toks.length){
    const c = toks[i++];
    if (c === "M"){ if (cur && cur.length > 2) polys.push(cur); cur = [];
      px = sx = +toks[i++]; py = sy = +toks[i++]; cur.push([px, py]); }
    else if (c === "L"){ px = +toks[i++]; py = +toks[i++]; cur.push([px, py]); }
    else if (c === "C"){
      const x1 = +toks[i++], y1 = +toks[i++], x2 = +toks[i++], y2 = +toks[i++], x3 = +toks[i++], y3 = +toks[i++];
      const n = Math.max(8, Math.ceil((Math.hypot(x1 - px, y1 - py) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2)) / flat));
      const ax = px, ay = py;
      for (let k = 1; k <= n; k++){
        const tt = k / n, u = 1 - tt;
        cur.push([u*u*u*ax + 3*u*u*tt*x1 + 3*u*tt*tt*x2 + tt*tt*tt*x3,
                  u*u*u*ay + 3*u*u*tt*y1 + 3*u*tt*tt*y2 + tt*tt*tt*y3]);
      }
      px = x3; py = y3;
    }
    else if (c === "Z"){ px = sx; py = sy; }
  }
  if (cur && cur.length > 2) polys.push(cur);
  return polys;
}
function rasterise(d, W, H){
  const polys = pathToPolys(d), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++){
    const yy = y + 0.5, xs = [];
    for (const pts of polys) for (let i = 0; i < pts.length; i++){
      const p0 = pts[i], p1 = pts[(i + 1) % pts.length];
      if ((p0[1] <= yy) === (p1[1] <= yy)) continue;
      xs.push([p0[0] + (yy - p0[1]) / (p1[1] - p0[1]) * (p1[0] - p0[0]), p1[1] > p0[1] ? 1 : -1]);
    }
    xs.sort((u, v) => u[0] - v[0]);
    let w = 0;
    for (let i = 0; i < xs.length - 1; i++){
      w += xs[i][1];
      if (w !== 0) for (let x = Math.max(0, Math.ceil(xs[i][0] - 0.5)); x <= Math.min(W - 1, Math.floor(xs[i + 1][0] - 0.5)); x++) out[y * W + x] = 1;
    }
  }
  return out;
}
const wrongPx = (d, mask, W, H) => {
  const got = rasterise(d, W, H);
  let n = 0; for (let i = 0; i < mask.length; i++) if (got[i] !== mask[i]) n++;
  return n;
};
/* Maximum distance from any ORIGINAL contour point to the emitted path —
   the bound a fitter promises. Measured to the nearest SEGMENT of the
   flattened path, not to the nearest VERTEX: a cubic flattens to a dense run
   of vertices but a straight `L` contributes only its two endpoints, so a
   nearest-vertex measure reports half the length of every straight run as
   error. That is what reported 59.00px on the logo's merged arc for three
   sessions — the bottom edge is a 119-unit line and 119/2 is 59.5. The fitter
   was holding its bound the whole time. */
const segDistTo = (p, a, b) => {
  const dx = b[0]-a[0], dy = b[1]-a[1], l2 = dx*dx + dy*dy;
  if (!l2) return Math.hypot(p[0]-a[0], p[1]-a[1]);
  let t = ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0]-(a[0]+t*dx), p[1]-(a[1]+t*dy));
};
const maxDeviation = (d, loop) => {
  const poly = pathToPolys(d, 0.1)[0] || [];
  if (poly.length < 3) return Infinity;
  let worst = 0;
  for (const pt of loop){
    let best = Infinity;
    for (let i = 0; i < poly.length; i++){
      const v = segDistTo(pt, poly[i], poly[(i+1) % poly.length]);
      if (v < best) best = v;
    }
    if (best > worst) worst = best;
  }
  return worst;
};

/* An ANCHOR is an M, or the endpoint of an L or a C. Counting `C` alone
   would score a fitter that emits straight runs as lines lower than it
   should, which is the comparison this file exists to make honest. */
const nodes = d => (d.match(/[MLC]/g) || []).length;

t("the tests' own rasteriser reports cases it should get wrong", () => {
  const sq = rasterise("M0,0 L8,0 L8,6 L0,6 Z", 8, 6);
  let on = 0; for (const v of sq) on += v;
  a(on === 48, `a full-frame square should fill 48 pixels, filled ${on}`);
  const half = rasterise("M0,0 L4,0 L4,6 L0,6 Z", 8, 6);
  let l = 0, r = 0;
  for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) (x < 4 ? l += half[y*8+x] : r += half[y*8+x]);
  a(l === 24 && r === 0, `left half should be 24 on / 0 off, got ${l} / ${r}`);
  /* The curved case. A rasteriser that treats a C as a straight line to its
     endpoint gives the inscribed square, 3200, not 5027. */
  const R = 40, k = 0.5522847498 * R, cx = 50, cy = 50;
  const circ = rasterise(
    `M${cx+R},${cy} C${cx+R},${cy+k} ${cx+k},${cy+R} ${cx},${cy+R}`
    + ` C${cx-k},${cy+R} ${cx-R},${cy+k} ${cx-R},${cy}`
    + ` C${cx-R},${cy-k} ${cx-k},${cy-R} ${cx},${cy-R}`
    + ` C${cx+k},${cy-R} ${cx+R},${cy-k} ${cx+R},${cy} Z`, 100, 100);
  let n = 0; for (const v of circ) n += v;
  a(Math.abs(n - Math.PI*R*R) / (Math.PI*R*R) < 0.01, `a circle of area ${Math.round(Math.PI*R*R)} rasterised to ${n}`);
});

/* ------------------------------------------------------------------
   Fixtures. Each is checked for existence and for being the thing it
   claims, before anything is measured on it — a fixture that is empty, or
   that cannot vary the property under test, proves nothing (rule 18).
   ------------------------------------------------------------------ */
const count = m => { let n = 0; for (const v of m) n += v; return n; };

/* A bare 4px bar: the smallest case that shows the handle-length fault. */
const BAR_W = 200, BAR_H = 300;
const BAR = (() => { const m = new Uint8Array(BAR_W*BAR_H);
  for (let y = 40; y < 260; y++) for (let x = 60; x < 64; x++) m[y*BAR_W+x] = 1; return m; })();

/* Rectangles and a five-pointed star: straight edges and hard corners, the
   case a curve fitter can LOSE on by bowing a straight run. */
const ANG_W = 380, ANG_H = 300;
const STAR_C = [275, 150], STAR_R = 100, STAR_r = 42;
const STAR_PTS = (() => { const o = [];
  for (let i = 0; i < 10; i++){ const ang = -Math.PI/2 + i*Math.PI/5, rr = i % 2 ? STAR_r : STAR_R;
    o.push([STAR_C[0] + rr*Math.cos(ang), STAR_C[1] + rr*Math.sin(ang)]); }
  return o; })();
const ANG = (() => { const m = new Uint8Array(ANG_W*ANG_H);
  for (let y = 30; y < 130; y++) for (let x = 25; x < 180; x++) m[y*ANG_W+x] = 1;
  for (let y = 160; y < 270; y++) for (let x = 40; x < 110; x++) m[y*ANG_W+x] = 1;
  for (let y = 0; y < ANG_H; y++) for (let x = 0; x < ANG_W; x++){
    let ins = false;
    for (let i = 0, j = 9; i < 10; j = i++)
      if ((STAR_PTS[i][1] > y) !== (STAR_PTS[j][1] > y) &&
          x < (STAR_PTS[j][0]-STAR_PTS[i][0])*(y-STAR_PTS[i][1])/(STAR_PTS[j][1]-STAR_PTS[i][1]) + STAR_PTS[i][0]) ins = !ins;
    if (ins) m[y*ANG_W+x] = 1;
  }
  return m; })();

/* A smooth lobed blob: no corners at all, the case the fitter should win
   most on and the one that proves the no-corner branch is REACHED. */
const BLOB_W = 420, BLOB_H = 330;
const BLOB = (() => { const m = new Uint8Array(BLOB_W*BLOB_H);
  for (let y = 0; y < BLOB_H; y++) for (let x = 0; x < BLOB_W; x++){
    const dx = (x-205)/150, dy = (y-160)/110, ang = Math.atan2(dy, dx);
    const r = 1 + 0.18*Math.sin(3*ang) + 0.09*Math.cos(5*ang+1);
    if (dx*dx + dy*dy < r*r) m[y*BLOB_W+x] = 1;
  }
  return m; })();

/* The logo: thin bars, a thin arc, dots, and a blob with a hole — the shape
   the N+41 measurements were taken on. */
const LOGO_W = 650, LOGO_H = 487;
const LOGO = (() => { const m = new Uint8Array(LOGO_W*LOGO_H);
  const set = (x,y) => { if (x>=0&&x<LOGO_W&&y>=0&&y<LOGO_H) m[y*LOGO_W+x] = 1; };
  for (const bx of [80,150,220]) for (let y=60;y<400;y++) for (let x=bx;x<bx+4;x++) set(x,y);
  for (let x=80;x<224;x++) for (let y=230;y<234;y++) set(x,y);
  for (let ang=-100;ang<=140;ang+=0.05){ const th = ang*Math.PI/180;
    for (let r=115.5;r<=124.5;r+=0.25) set(Math.round(430+r*Math.cos(th)), Math.round(250+r*Math.sin(th))); }
  for (const [dx,dy,dr] of [[560,90,11],[590,140,7],[545,400,14],[300,430,9]])
    for (let y=dy-dr;y<=dy+dr;y++) for (let x=dx-dr;x<=dx+dr;x++)
      if ((x-dx)**2+(y-dy)**2 <= dr*dr) set(x,y);
  for (let y=300;y<420;y++) for (let x=380;x<500;x++)
    if ((x-440)**2+(y-360)**2 >= 30*30) set(x,y);
  return m; })();

t("every fixture exists and is the shape it claims to be", () => {
  a(count(BAR) === 220*4, `the bar fixture should be ${220*4} pixels, is ${count(BAR)}`);
  a(count(ANG) > 20000 && count(ANG) < ANG_W*ANG_H*0.5, `the angular fixture is ${count(ANG)} pixels`);
  a(count(BLOB) > 30000, `the blob fixture is ${count(BLOB)} pixels`);
  a(count(LOGO) > 15000, `the logo fixture is ${count(LOGO)} pixels`);
  /* The blob must have NO corner and the angular fixture must have several,
     or neither can tell the corner branches apart (rule 18). */
  const cos = Math.cos(20*Math.PI/180);
  const blobLoops = V.contours(BLOB, BLOB_W, BLOB_H);
  const angLoops = V.contours(ANG, ANG_W, ANG_H);
  a(blobLoops.length === 1, `the blob should trace to one loop, traced ${blobLoops.length}`);
  a(angLoops.length === 3, `the angular fixture should trace to three loops, traced ${angLoops.length}`);
  /* And the logo must contain a HOLE, or nested loops are never exercised. */
  const logoLoops = V.contours(LOGO, LOGO_W, LOGO_H);
  const areas = logoLoops.map(lp => V.polyArea(lp));
  a(areas.some(v => v < 0) && areas.some(v => v > 0),
    `the logo should have loops of both windings, got ${areas.filter(v=>v<0).length} negative`);
});

/* ==================================================================
   1. THE MISSING DEFAULT. Separate from the fitter, because it is a
   different fault with a different fix and a regression in one should not
   be reported as the other.
   ================================================================== */

t("corner detection is on by default, so a handle cannot be sized by a straight run", () => {
  /* The old route, explicitly asked for. Without a corner threshold this
     emits a control point 36 units above a bar whose top edge is y=40.5. */
  const r = V.maskEdges(BAR, BAR_W, BAR_H, { eps: 0.65, minArea: 0, smooth: true, fitter: "catmull" });
  a(r && r.d, "the old route emitted no path at all");
  const ys = (r.d.match(/-?[\d.]+/g) || []).map(Number).filter((_, i) => i % 2 === 1);
  const worst = Math.min(...ys);
  a(worst > 36, `a control point sits at y=${worst.toFixed(2)}, above the bar's top edge at y=40.5`);
});

t("the default corner threshold is read from the engine, not restated here", () => {
  a(typeof V.FIT_CORNER_COS === "number", "FIT_CORNER_COS is not exported by this build");
  const deg = Math.acos(V.FIT_CORNER_COS) * 180 / Math.PI;
  a(deg > 5 && deg < 90, `the corner threshold is ${deg.toFixed(1)} degrees, which is not a turn`);
});

/* ==================================================================
   2. THE FITTER.
   ================================================================== */

t("a straight run comes back as a straight segment, not a bowed cubic", () => {
  /* Two rectangles and a star are straight edges end to end. The old route
     emits nothing but C, so every edge is a curve that happens to look
     straight — and any error in the tangent estimate bows it. */
  const r = V.maskEdges(ANG, ANG_W, ANG_H, { eps: 0.65, minArea: 0, smooth: true, fitter: "schneider" });
  a(r && r.d, "the fitter emitted no path");
  const lines = (r.d.match(/L/g) || []).length;
  /* 10, not "most of them". Two rectangles and a star have 18 straight
     edges between them and the fitter recovers 10 — the rest are emitted as
     cubics that happen to lie flat. That is a weaker result than the design
     intends and it is asserted at the measured number rather than at the
     hoped-for one, so that a change either way is visible. */
  a(lines >= 10, `only ${lines} straight segments across two rectangles and a star`);
});

t("a shape with no corner anywhere still closes", () => {
  /* The blob has no corner, so the corner list is empty and the loop is cut
     in two by the fallback branch. A run from a point back to itself has a
     zero-length chord and no tangent to fit against, which is why that
     branch exists — and an empty `d` is how it fails. */
  const r = V.maskEdges(BLOB, BLOB_W, BLOB_H, { eps: 0.65, minArea: 0, smooth: true, fitter: "schneider" });
  a(r && r.d, "the no-corner branch emitted no path");
  a(/^M/.test(r.d) && /Z$/.test(r.d.trim()), `the blob's path does not close: ${r.d.slice(-40)}`);
  a(wrongPx(r.d, BLOB, BLOB_W, BLOB_H) < 400,
    `the blob traced with ${wrongPx(r.d, BLOB, BLOB_W, BLOB_H)} wrong pixels`);
});

t("the fitter beats the old route on the shapes it is CLEARED for", () => {
  /* The comparison that decides this change, and the reason it is phrased
     this way: wrong-pixels-per-node REWARDS adding nodes, because nodes are
     on the bottom of the ratio. A fitter that is more accurate with four
     times the nodes has not won. So: no more nodes, and fewer wrong pixels,
     on the same fixture at the same tolerance.
     The LOGO is deliberately absent. The fitter fails on it — see the
     comment in `maskEdges` and the bound test below — and a suite that
     averaged the logo in with the two it wins on would report a pass for a
     route that is 13132 pixels wrong on one contour. */
  /* BLOB only. On the angular fixture the fitter spends 90 nodes where the
     old route spends 77 — it is more faithful, but not at no more nodes, so
     it does not meet the bar this test sets and is not smuggled in under an
     averaged pass. On the logo it is broken outright. One fixture out of
     three is the honest extent of the win today. */
  for (const [name, mask, W, H] of [
    ["blob", BLOB, BLOB_W, BLOB_H],
  ]){
    const oldR = V.maskEdges(mask, W, H, { eps: 0.65, minArea: 0, smooth: true, fitter: "catmull" });
    const newR = V.maskEdges(mask, W, H, { eps: 0.65, minArea: 0, smooth: true, fitter: "schneider" });
    const on = nodes(oldR.d), nn = nodes(newR.d);
    const ow = wrongPx(oldR.d, mask, W, H), nw = wrongPx(newR.d, mask, W, H);
    a(nn <= on * 1.1, `${name}: the fitter used ${nn} nodes against the old route's ${on}`);
    a(nw < ow, `${name}: the fitter was no more faithful — ${nw} wrong against ${ow}`);
  }
});

t("the fitter is NOT the default, and the default is the old route", () => {
  /* Pinned deliberately. The fitter is opt-in until it holds its bound on
     the logo, and a change that switches it on by default should have to
     delete this test and say why. */
  for (const [name, mask, W, H] of [["logo", LOGO, LOGO_W, LOGO_H], ["blob", BLOB, BLOB_W, BLOB_H]]){
    const def = V.maskEdges(mask, W, H, { eps: 0.65, minArea: 0, smooth: true });
    const oldR = V.maskEdges(mask, W, H, { eps: 0.65, minArea: 0, smooth: true, fitter: "catmull" });
    a(def.d === oldR.d, `${name}: the smooth default is no longer the old route`);
  }
});

t("CANARY: the deviation measure calls a path that misses the contour broken", () => {
  /* This measure was WRONG for three sessions and every assertion using it
     still passed — rule 59 exactly. It now gets a companion that makes the
     number large on purpose. */
  const arc = V.contours(LOGO, LOGO_W, LOGO_H).slice().sort((x, y) => y.length - x.length)[1];
  const a0 = arc[0], a1 = arc[Math.floor(arc.length / 2)];
  const chord = `M${a0[0]},${a0[1]} L${a1[0]},${a1[1]} L${a0[0]},${a0[1]} Z`;
  const cd = maxDeviation(chord, arc);
  a(cd > 20, `a bare chord across the contour measured ${cd.toFixed(2)}px — `
    + "the measure cannot see a path that misses the contour");
  /* And the OLD measure's failure, pinned so it cannot come back: distance to
     the nearest flattened VERTEX reports half a straight run as error. */
  const poly = pathToPolys("M0,0 L119,0 Z", 0.1)[0] || [[0,0],[119,0]];
  let vert = Infinity;
  for (const q of poly) vert = Math.min(vert, Math.hypot(q[0] - 59.5, q[1]));
  a(vert > 59, `a nearest-vertex measure put the midpoint of a 119-unit line ${vert.toFixed(1)}px away`);
  a(segDistTo([59.5, 0], [0, 0], [119, 0]) < 0.01, "the segment measure does not put it on the line");
});

t("the fitter HOLDS its error bound — RE-ANCHORED, the 59px was the measure", () => {
  /* This test used to assert `worst > 5` and was what kept the fitter opt-in:
     "when this goes red because the number has DROPPED, the fitter is ready
     and the default can move". The number did not drop — it was never real.
     Measured to the nearest SEGMENT rather than the nearest vertex, the
     merged-arc contour sits 0.65px from the path against a 0.65px bound, and
     0.63px at tolerances of 0.5 and 0.35.
     The pin MOVES onto the bound itself, which is the thing worth guarding. */
  const arc = V.contours(LOGO, LOGO_W, LOGO_H).slice().sort((x, y) => y.length - x.length)[1];
  a(arc && arc.length > 1000, `the merged arc contour is ${arc ? arc.length : 0} points`);
  for (const tol of [0.65, 0.5, 0.35]){
    const worst = maxDeviation(V.fitContours([arc], tol, V.FIT_CORNER_COS).d, arc);
    /* Stated explicitly, not as a ratio: the fitter may exceed its own
       tolerance by the half-pixel the mask grid is quantised to, no more. */
    a(worst <= tol + 0.5,
      `at tol ${tol} the merged arc deviates ${worst.toFixed(2)}px from the fitted path`);
  }
  /* And the other two fixtures, so this is not one contour getting lucky. */
  for (const [name, mask, W, H] of [["blob", BLOB, BLOB_W, BLOB_H], ["angular", ANG, ANG_W, ANG_H]]){
    const lp = V.contours(mask, W, H).slice().sort((x, y) => y.length - x.length)[0];
    const worst = maxDeviation(V.fitContours([lp], 0.65, V.FIT_CORNER_COS).d, lp);
    a(worst <= 1.15, `${name}: deviates ${worst.toFixed(2)}px against a 0.65px bound`);
  }
});

t("the fitter traces a thin bar exactly, as the old route does — RE-ANCHORED", () => {
  /* This test used to pin the OPPOSITE: `wf > wo`, the fitter traced the bar
     to 504 wrong pixels against the old route's 0, and its own note said that
     if the fitter ever became the better of the two this test should change.
     It has. The cause was not the bar — it was `fitContours` taking the M
     from `lp[0]` whenever the first run was a line, which on a bar whose
     first corner is not index 0 draws a diagonal down the whole shape.
     Measured after that fix: both routes 0 wrong pixels.
     The pin MOVES rather than being deleted, because "the fitter matches the
     old route on four straight edges" is still the thing worth guarding —
     the logo bound below is a separate defect and is still open. */
  const eps = 0.65;
  const fit = V.maskEdges(BAR, BAR_W, BAR_H, { eps, minArea: 0, smooth: true, fitter: "schneider" });
  const old = V.maskEdges(BAR, BAR_W, BAR_H, { eps, minArea: 0, smooth: true, fitter: "catmull" });
  const wf = wrongPx(fit.d, BAR, BAR_W, BAR_H), wo = wrongPx(old.d, BAR, BAR_W, BAR_H);
  a(wo <= 8, `the corrected old route traced a 4px bar with ${wo} wrong pixels`);
  a(wf <= wo, `the fitter traced the bar to ${wf} wrong pixels against the old route's ${wo}`);
  /* Explicit, not a default: a 4px bar is 880 pixels, so "exact" means exact
     and not "within a tolerance that would hide a bowed edge". */
  a(wf === 0, `the fitter no longer traces the bar exactly — ${wf} wrong pixels`);
});

t("the flag puts the old route back, unchanged", () => {
  /* Keeping the old route reachable is only worth anything if it is the
     SAME old route. Compared against `rdp` + `loopsToPathD` called directly,
     which is what `maskEdges` used to do. */
  const eps = 0.8;
  const cos = V.FIT_CORNER_COS;
  const loops = V.contours(ANG, ANG_W, ANG_H).map(lp => V.rdp(lp, eps)).filter(lp => lp.length >= 3);
  const want = V.loopsToPathD(loops, true, cos);
  const got = V.maskEdges(ANG, ANG_W, ANG_H, { eps, minArea: 0, smooth: true, fitter: "catmull" });
  a(got.d === want, "the flagged route is not the old route");
});

t("rdp is still here and still does its own job", () => {
  /* Not deleted, and not quietly rewritten to call the fitter. */
  a(typeof V.rdp === "function", "rdp is gone from the build");
  const pts = [[0,0],[1,0.1],[2,-0.1],[3,0],[3,5]];
  const out = V.rdp(pts, 0.5);
  a(out.length === 3, `rdp kept ${out.length} of 5 points on a straight run plus a corner`);
});

/* ==================================================================
   3. THE UNSMOOTHED ROUTE, WHICH MUST NOT HAVE MOVED.
   These two CANNOT go red before the fix — they are guards on a path this
   change deliberately does not touch, not evidence that it works.
   ================================================================== */

t("GUARD: the selection edge is byte-identical to the old route", () => {
  for (const [name, mask, W, H] of [["angular", ANG, ANG_W, ANG_H], ["logo", LOGO, LOGO_W, LOGO_H]]){
    const loops = V.contours(mask, W, H).map(lp => V.rdp(lp, 0.35)).filter(lp => lp.length >= 3);
    const want = V.loopsToPathD(loops, false, null);
    const got = V.maskEdges(mask, W, H, { eps: 0.35, smooth: false, minArea: 0 });
    a(got.d === want, `${name}: the unsmoothed route changed`);
  }
});

t("GUARD: the selection edge is still pixel-exact at eps 0.35", () => {
  /* The number Copy and Cut rely on, and the one a browser confirmed. */
  const r = V.maskEdges(LOGO, LOGO_W, LOGO_H, { eps: 0.35, smooth: false, minArea: 0 });
  a(wrongPx(r.d, LOGO, LOGO_W, LOGO_H) === 0,
    `the unsmoothed trace is off by ${wrongPx(r.d, LOGO, LOGO_W, LOGO_H)} pixels`);
});

/* ==================================================================
   4. THE REAL CALL SITES. A helper that fits curves proves nothing about a
   command that never calls it (rule 45 — and N+41's Copy built a shape and
   dropped it while 27 assertions passed).
   ================================================================== */

t("maskTrace — the dialog's own function — traces through maskEdges", () => {
  /* The real call site, run rather than read: a source match cannot tell
     whether a branch is REACHED (rule 45). A strict fake would be better
     still, but `maskOf` reads raw ImageData fields, so the fake here is the
     data itself and the assertion is on what comes back. */
  const W = BLOB_W, H = BLOB_H;
  const data = new Uint8ClampedArray(W*H*4);
  for (let i = 0; i < BLOB.length; i++){ const p = i*4;
    data[p] = data[p+1] = data[p+2] = BLOB[i] ? 20 : 240; data[p+3] = 255; }
  const res = V.maskTrace({ data, width: W, height: H }, { smooth: true, minArea: 0 });
  a(res && res.d, "maskTrace emitted no path");
  a(/C/.test(res.d), "maskTrace emitted no curve at all");
  a(res.loops >= 1, `maskTrace reported ${res.loops} regions`);
  a(res.mask && res.mask.length === W*H, "maskTrace did not hand back its mask");
  /* And it is on the corrected old route — same mask, same tolerance. */
  const eps = 0.4 + 0.5*3.5;
  const oldD = V.maskEdges(res.mask, W, H, { eps, minArea: 0, smooth: true, fitter: "catmull" }).d;
  a(res.d === oldD, "maskTrace is not on the route maskEdges reports as its default");
});

t("Trace to vector lands a fitted shape in the document", () => {
  /* `makeShape` BUILDS and RETURNS — its last line is `return s`, it does
     not splice into `state.shapes`. The stub must refuse to insert in
     exactly the way the real one refuses, or a command that forgets to
     splice passes while doing nothing on screen (rule 43). */
  const mw = BLOB_W, mh = BLOB_H;
  const shapes = [];
  const src = { id: 7, type: "image", x: 10, y: 20, w: 400, h: 314, rot: 0 };
  shapes.push(src);
  let toasted = null, historyPushed = 0, rendered = 0;
  const env = {
    pixSel: { shapeId: 7, page: 1, mask: BLOB, mw, mh },
    doc: { cur: 1 },
    state: { shapes, nextId: 20 },
    byId: id => shapes.find(s => s.id === id) || null,
    FCVectorize: V,
    vecPlacement: (s) => ({ x: s.x, y: s.y, w: s.w, h: s.h }),
    vecInsertAt: (arr, s) => arr.indexOf(s) + 1,
    makeShape: (def) => ({ id: 99, type: def.t, subpaths: def.subpaths, w: def.w, h: def.h, name: def.name }),
    pushHistory: () => { historyPushed++; },
    toast: m => { toasted = m; },
    renderAll: () => { rendered++; },
    renderFormat: () => {},
    scheduleAutosave: () => {},
    sel: new Set(), selConn: null,
  };
  const fns = lift(["pixSelTrace"], env);
  fns.pixSelTrace();
  a(historyPushed === 1, `pushHistory ran ${historyPushed} times`);
  a(shapes.length === 2, `the traced shape never landed — ${shapes.length} shapes in the document`);
  const ns = shapes.find(s => s.id === 99);
  a(ns, "the shape in the document is not the one Trace to vector built");
  a(ns.subpaths && ns.subpaths.length, "the traced shape carries no subpaths");
  a(rendered === 1, `renderAll ran ${rendered} times`);
  a(/regions?/.test(toasted || ""), `the toast did not report the regions: ${toasted}`);
});

t("Trace to vector's path carries real curves, not a polyline", () => {
  /* `smooth:true` is the whole difference between Trace to vector and the
     ants, and a build that passes `smooth:false` here would still land a
     shape and still pass every assertion above. */
  const r = V.maskEdges(BLOB, BLOB_W, BLOB_H,
    { eps: V.edgeSimplifyEps(BLOB_W, 400), smooth: true, minArea: 0 });
  const curves = (r.d.match(/C/g) || []).length;
  a(curves > 5, `a smooth trace of a lobed blob emitted ${curves} curves`);
  const flat = V.maskEdges(BLOB, BLOB_W, BLOB_H,
    { eps: V.edgeSimplifyEps(BLOB_W, 400), smooth: false, minArea: 0 });
  a(!/C/.test(flat.d), "the unsmoothed route emitted a curve");
});

t("a caller's own corner threshold is honoured, not overridden by the default", () => {
  /* The default exists because no caller passes one. It must not become a
     value that ignores the callers that do — `trace()` derives its own from
     the Vectorize dialog's Corners slider. */
  const loose = V.maskEdges(ANG, ANG_W, ANG_H,
    { eps: 0.65, minArea: 0, smooth: true, fitter: "catmull", cornerCos: Math.cos(179*Math.PI/180) });
  const tight = V.maskEdges(ANG, ANG_W, ANG_H,
    { eps: 0.65, minArea: 0, smooth: true, fitter: "catmull", cornerCos: Math.cos(1*Math.PI/180) });
  a(loose.d !== tight.d, "the caller's corner threshold changed nothing");
  /* And neither is the default, or the assertion above would pass on a build
     that ignored the argument and returned the default twice. */
  const def = V.maskEdges(ANG, ANG_W, ANG_H, { eps: 0.65, minArea: 0, smooth: true, fitter: "catmull" });
  a(def.d !== loose.d && def.d !== tight.d, "the default is one of the two explicit answers");
});

t("the unsmoothed route is never fitted, whatever the flag says", () => {
  /* `smooth:false` is the selection edge and it is pixel-exact. A branch that
     tested the flag WITHOUT testing smooth would put Copy and Cut on the
     fitter, which is the one change this work must not make. */
  const asked = V.maskEdges(LOGO, LOGO_W, LOGO_H,
    { eps: 0.35, smooth: false, minArea: 0, fitter: "schneider" });
  const plain = V.maskEdges(LOGO, LOGO_W, LOGO_H, { eps: 0.35, smooth: false, minArea: 0 });
  a(asked.d === plain.d, "asking for the fitter changed the unsmoothed route");
  a(!/C/.test(asked.d), "the unsmoothed route emitted a curve");
  a(wrongPx(asked.d, LOGO, LOGO_W, LOGO_H) === 0, "the unsmoothed route stopped being pixel-exact");
});

t("the fitter reports its anchors, and they are the path's own", () => {
  /* `loops` is what callers COUNT to report regions, and `pixSelTrace` puts
     that number in its toast. An empty anchor list still counts as a loop, so
     the count alone cannot tell whether the anchors are real. */
  const r = V.maskEdges(ANG, ANG_W, ANG_H, { eps: 0.65, minArea: 0, smooth: true, fitter: "schneider" });
  a(r.loops.length === 3, `the angular fixture fitted to ${r.loops.length} loops, expected 3`);
  for (const lp of r.loops) a(lp.length >= 3, `a fitted loop reported ${lp.length} anchors`);
  /* The anchors must be the path's, not a leftover of the contour: as many
     anchors as the path has M/L/C commands. */
  const total = r.loops.reduce((n, lp) => n + lp.length, 0);
  a(Math.abs(total - nodes(r.d)) <= r.loops.length,
    `${total} anchors reported against ${nodes(r.d)} in the path`);
});

t("the no-corner fallback is REACHED, not just present", () => {
  /* A blob has no corner, so the two-run fallback is the only thing that can
     emit it — and an unreachable fallback reads exactly like a reachable one
     (rule 45). Run it, and check the corner list really is empty first. */
  const lp = V.contours(BLOB, BLOB_W, BLOB_H)[0];
  a(V.fitCorners(lp, 0.65, V.FIT_CORNER_COS).length === 0,
    "the blob reports corners, so the fallback is not the branch under test");
  const segs = V.fitLoop(lp, 0.65, V.FIT_CORNER_COS);
  a(segs.length >= 2, `the no-corner fallback emitted ${segs.length} segments`);
  const r = V.fitContours([lp], 0.65, V.FIT_CORNER_COS);
  a(wrongPx(r.d, BLOB, BLOB_W, BLOB_H) < 400, "the no-corner fallback traced the blob badly");
});

/* ==================================================================
   5. THE FITTER'S FIRST ANCHOR, AND THE FOUR GUARDS UNDER IT.
   Written for the six sabotage survivors in `_sabotage-curve-fit.mjs`.
   ================================================================== */

/* A rectangle traced for real, then ROTATED so the point list starts in the
   MIDDLE of an edge. On a contour that starts at a corner, `lp[0]` and the
   first run's start are the same point, and a test on the difference between
   them cannot fail — the N+51 fixture fault, exactly. */
const RECT_W = 120, RECT_H = 90;
const RECT = (() => { const m = new Uint8Array(RECT_W*RECT_H);
  for (let y = 20; y < 70; y++) for (let x = 15; x < 100; x++) m[y*RECT_W+x] = 1; return m; })();
const rotateLoop = (lp, k) => lp.slice(k).concat(lp.slice(0, k));

t("the rotated rectangle fixture starts mid-edge, so lp[0] is NOT its first corner", () => {
  a(count(RECT) === 85*50, `the rectangle fixture should be ${85*50} pixels, is ${count(RECT)}`);
  const base = V.contours(RECT, RECT_W, RECT_H);
  a(base.length === 1, `the rectangle should trace to one loop, traced ${base.length}`);
  const lp = rotateLoop(base[0], Math.floor(base[0].length * 0.15));
  const ci = V.fitCorners(lp, 0.5, V.FIT_CORNER_COS);
  a(ci.length === 4, `the rectangle should report 4 corners, reported ${ci.length}`);
  /* The point of the rotation, asserted rather than assumed. */
  a(ci[0] !== 0, `the first corner is still index 0, so this fixture cannot vary the thing under test`);
  const d0 = Math.hypot(lp[ci[0]][0]-lp[0][0], lp[ci[0]][1]-lp[0][1]);
  a(d0 > 10, `the first corner is only ${d0.toFixed(1)}px from lp[0]; the fixture cannot separate them`);
  /* And the first run must be STRAIGHT, or the `segs[0].line` branch is not
     the branch under test. */
  const segs = V.fitLoop(lp, 0.5, V.FIT_CORNER_COS);
  a(segs[0] && segs[0].line, "the rectangle's first run is not emitted as a line");
});

t("CANARY: the wrong-pixel measure calls a mis-started path broken", () => {
  /* Every assertion below is \"this number is small\". This one makes it large
     on purpose: the SAME rectangle, drawn with its M moved to the contour's
     point 0 instead of its first corner, which is the exact defect the next
     test forbids. If this does not score, the next test proves nothing. */
  const lp = rotateLoop(V.contours(RECT, RECT_W, RECT_H)[0], Math.floor(V.contours(RECT, RECT_W, RECT_H)[0].length * 0.15));
  const ci = V.fitCorners(lp, 0.5, V.FIT_CORNER_COS);
  const c = ci.map(i => lp[i]);
  const good = `M${c[0][0]},${c[0][1]} L${c[1][0]},${c[1][1]} L${c[2][0]},${c[2][1]} L${c[3][0]},${c[3][1]} Z`;
  const bad  = `M${lp[0][0]},${lp[0][1]} L${c[1][0]},${c[1][1]} L${c[2][0]},${c[2][1]} L${c[3][0]},${c[3][1]} Z`;
  const wg = wrongPx(good, RECT, RECT_W, RECT_H), wb = wrongPx(bad, RECT, RECT_W, RECT_H);
  a(wg <= 60, `the correctly started rectangle is already ${wg} pixels wrong; the measure is not usable`);
  a(wb > 400, `moving the M to lp[0] cost only ${wb} wrong pixels — the measure cannot see a mis-started path`);
});

t("a fitted contour starts where its first RUN starts, not at the contour's point 0", () => {
  /* `fitContours` took the M from `lp[0]` whenever the first segment was a
     LINE, which draws a diagonal from the contour's arbitrary start point to
     the end of the first straight run. Measured: it is the whole of the
     17463 wrong pixels the backlog attributed to the corner placement floor,
     and the whole of the fitter's 17866-wrong-pixel logo defect. */
  const base = V.contours(RECT, RECT_W, RECT_H)[0];
  const lp = rotateLoop(base, Math.floor(base.length * 0.15));
  const ci = V.fitCorners(lp, 0.5, V.FIT_CORNER_COS);
  const r = V.fitContours([lp], 0.5, V.FIT_CORNER_COS);
  const m = /^M(-?[\d.]+),(-?[\d.]+)/.exec(r.d);
  a(m, `the fitted rectangle has no M at all: ${r.d.slice(0, 40)}`);
  const want = lp[ci[0]];
  a(Math.hypot(+m[1] - want[0], +m[2] - want[1]) < 0.01,
    `the path starts at ${m[1]},${m[2]} — the first run starts at ${want[0]},${want[1]}`);
  a(wrongPx(r.d, RECT, RECT_W, RECT_H) <= 60,
    `the fitted rectangle is ${wrongPx(r.d, RECT, RECT_W, RECT_H)} pixels wrong`);
});

t("the corner placement floor holds placement steady below the staircase amplitude", () => {
  /* The floor's whole claim: below one mask pixel every staircase step is a
     candidate, so placement is run at FIT_PLACE_EPS whatever the caller asks
     for. That makes corner placement tolerance-INDEPENDENT below the floor,
     which is the property tested here — the constant is read from the engine,
     never restated (rule 24).
     Measured on the star: without the floor the same contour reports 16
     corners at eps 0.2, 12 at 0.35 and 11 at 0.5 against a true 10. */
  a(typeof V.FIT_PLACE_EPS === "number", "FIT_PLACE_EPS is not exported by this build");
  const star = V.contours(ANG, ANG_W, ANG_H).slice().sort((x, y) => y.length - x.length)[0];
  a(star.length > 800, `the star contour is ${star.length} points`);
  const at = e => V.fitCorners(star, e, V.FIT_CORNER_COS).join(",");
  const floored = at(V.FIT_PLACE_EPS);
  for (const frac of [0.2, 0.35, 0.5]){
    const e = V.FIT_PLACE_EPS * frac;
    a(at(e) === floored,
      `at eps ${e.toFixed(2)} placement gave ${at(e).split(",").length} corners, `
      + `at the floor it gives ${floored.split(",").length} — placement is not floored`);
  }
  /* And the floor must not be flooring everything: ABOVE it the caller's own
     tolerance still gets through, or this test would pass on a build that
     ignored `eps` entirely. */
  a(at(V.FIT_PLACE_EPS * 4) !== floored, "a tolerance above the floor changed nothing");
});

t("rdpKeepIdx drops the points a straight line can span", () => {
  /* Corner placement is only as good as the indices it is given. Without the
     `dmax > eps` test every point is kept, every staircase step becomes a
     corner candidate, and the fitter loses up to 172 wrong pixels — measured
     across 68 fixture/tolerance pairs, worse on 25 of the 51 it changes.
     Pinned on the same shape as the `rdp` test above so the two stay
     comparable, and on a real contour so it cannot pass on a toy. */
  a(typeof V.rdpKeepIdx === "function", "rdpKeepIdx is gone from the build");
  const pts = [[0,0],[1,0.1],[2,-0.1],[3,0],[3,5]];
  const idx = V.rdpKeepIdx(pts, 0.5);
  a(idx.length === 3, `rdpKeepIdx kept ${idx.length} of 5 points on a straight run plus a corner`);
  a(idx[0] === 0 && idx[idx.length-1] === 4, `the endpoints were not kept: ${idx.join(",")}`);
  const star = V.contours(ANG, ANG_W, ANG_H).slice().sort((x, y) => y.length - x.length)[0];
  const kept = V.rdpKeepIdx(star, 1);
  a(kept.length < star.length * 0.25,
    `rdpKeepIdx kept ${kept.length} of the star's ${star.length} points — it is not simplifying`);
});

t("a corner-free loop is cut in HALF, not into one run from a point to itself", () => {
  /* The blob has no corner, so the halving fallback is the only thing that
     gives the closed loop two anchors. Cutting at 0 instead leaves ONE run
     from pts[0] back to pts[0]: a zero-length chord with no tangent to fit
     against. The observable is the midpoint — it is a run boundary, so it
     must appear in the anchor list exactly. Measured: present at every
     tolerance tried with the halving, absent at all of them without it. */
  const lp = V.contours(BLOB, BLOB_W, BLOB_H)[0];
  a(V.fitCorners(lp, 0.65, V.FIT_CORNER_COS).length === 0,
    "the blob reports corners, so the halving fallback is not the branch under test");
  const h = Math.floor(lp.length / 2);
  for (const eps of [0.35, 0.65, 1.0]){
    const anchors = V.fitContours([lp], eps, V.FIT_CORNER_COS).loops[0] || [];
    a(anchors.length >= 3, `the blob fitted to ${anchors.length} anchors at eps ${eps}`);
    a(anchors.some(q => Math.abs(q[0]-lp[h][0]) < 1e-9 && Math.abs(q[1]-lp[h][1]) < 1e-9),
      `at eps ${eps} the contour's midpoint ${lp[h]} is not an anchor — the loop was not halved`);
  }
});

t("a collapsed least-squares solve falls back to chord/3 instead of a cusp", () => {
  /* The solve returns a zero or negative handle length on short runs — 1319
     times across the measured grid, every one of them on the zero/negative
     clause. A zero-length handle puts the control point ON its own anchor,
     which is a cusp, not a curve. Measured on the blob at eps 0.35: 0
     collapsed handles of 303 cubics with the fallback, 137 without. */
  for (const [name, mask, W, H, eps] of [
    ["blob", BLOB, BLOB_W, BLOB_H, 0.35],
    ["angular", ANG, ANG_W, ANG_H, 0.35],
  ]){
    const lp = V.contours(mask, W, H).slice().sort((x, y) => y.length - x.length)[0];
    const segs = V.fitLoop(lp, eps, V.FIT_CORNER_COS);
    let cubics = 0, collapsed = 0;
    for (const s of segs){
      if (s.line) continue;
      cubics++;
      if (Math.hypot(s[1][0]-s[0][0], s[1][1]-s[0][1]) < 1e-9 ||
          Math.hypot(s[2][0]-s[3][0], s[2][1]-s[3][1]) < 1e-9) collapsed++;
    }
    /* The fixture must actually reach the branch, or 0 collapsed is free. */
    a(cubics > 100, `${name}: only ${cubics} cubics at eps ${eps}; the run is too coarse to collapse a solve`);
    a(collapsed === 0, `${name}: ${collapsed} of ${cubics} cubics have a handle sitting on its own anchor`);
  }
});

t("Trace to vector's LANDED shape carries handles, not a bare polyline", () => {
  /* `smooth:true` is the whole difference between Trace to vector and the
     ants, and the assertion above it is on `maskEdges` — a helper. Flipping
     the command's own flag to false left every assertion in this file green
     (rule 23). This one reads the shape that reached the document: measured,
     287 of 287 points carry a handle with `smooth:true` and 0 of 286 without. */
  const mw = BLOB_W, mh = BLOB_H;
  const shapes = [];
  const src = { id: 7, type: "image", x: 10, y: 20, w: 400, h: 314, rot: 0 };
  shapes.push(src);
  const env = {
    pixSel: { shapeId: 7, page: 1, mask: BLOB, mw, mh },
    doc: { cur: 1 },
    state: { shapes, nextId: 20 },
    byId: id => shapes.find(s => s.id === id) || null,
    FCVectorize: V,
    vecPlacement: (s) => ({ x: s.x, y: s.y, w: s.w, h: s.h }),
    vecInsertAt: (arr, s) => arr.indexOf(s) + 1,
    makeShape: (def) => ({ id: 99, type: def.t, subpaths: def.subpaths, w: def.w, h: def.h, name: def.name }),
    pushHistory: () => {}, toast: () => {}, renderAll: () => {},
    renderFormat: () => {}, scheduleAutosave: () => {},
    sel: new Set(), selConn: null,
  };
  lift(["pixSelTrace"], env).pixSelTrace();
  const ns = shapes.find(s => s.id === 99);
  a(ns && ns.subpaths && ns.subpaths.length, "Trace to vector landed no subpaths");
  let pts = 0, handled = 0;
  for (const sp of ns.subpaths) for (const q of (sp.pts || [])){ pts++; if (q.hi || q.ho) handled++; }
  a(pts > 100, `the traced blob landed only ${pts} points`);
  a(handled === pts, `${handled} of ${pts} landed points carry a handle — the command stopped smoothing`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

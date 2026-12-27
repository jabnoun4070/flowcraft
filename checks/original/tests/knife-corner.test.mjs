/* The knife loses a corner on a shallow cut — N+59.
 *
 * REPORTED FROM A BROWSER, with screenshots: cut a FILLED rectangle diagonally
 * and the bottom edge comes back bowed into a curve, while the right-hand
 * corner of the same cut stays sharp.
 *
 * WHERE IT IS. Not `knifeSplitShape` — a filled shape never reaches it.
 * `applyKnife` routes `strokeOnlyShape(s)` there and everything else through
 * the clipper: shapeRings -> combineRingSets("subtract") -> ringsToPieces ->
 * `ringsToPathShape`, which flattens, simplifies with rdp(r, 0.35) and refits
 * with `FCBool.fitHandles(simp, { cornerDeg: 32 })`. A turn shallower than 32
 * degrees is called SMOOTH and blended. The reported cut runs at -31.26
 * degrees: against the horizontal bottom edge that is a 31.26-degree turn,
 * 0.74 under the threshold, so that corner is smoothed away; against the
 * vertical right edge it is 58.74 and survives.
 *
 * WHY 31.26 IS THE FIXTURE. It sits 0.74 degrees from the boundary, so it
 * catches any "fix" that only moves the threshold. Lowering `cornerDeg` fixes
 * 31.26 and breaks the next cut at 24 — and the fitter's own comment says the
 * threshold exists because clipped circles came back FACETED without it. So
 * this file carries TWO measures and sweeps both (rule 66):
 *
 *   1. CORNER LOSS — how far the fitted outline bows away from the EXACT
 *      clipped polygon, swept across cut ANGLE. Must be ~0 at every angle.
 *   2. CIRCLE FACETING — max radial error on the ARC part of a cut disc,
 *      swept across RADIUS. Must stay small at every radius.
 *
 * A fix that trades one for the other moves one of these and is caught.
 *
 * WHAT THE FIX IS. Not a number. A vertex that only EXISTS because two inputs
 * crossed is a corner at any angle, and the arrangement already knows which
 * ones those are: a node where more than two edges meet was made by a
 * crossing. `buildArrangement` marks them, `fitHandles` refuses to blend them,
 * and `cornerDeg` is untouched. Two measures, not a better threshold (rule 48).
 *
 * ONE THING THE MEASURES ARE NOT. Each is a distance in world units against a
 * truth built from the SAME pipeline stage below the one under test — the
 * exact rings `combineRingSets` produced, before rdp and fitHandles. That
 * isolates the fitter and nothing else. It says nothing about whether the
 * clipper itself is right; boolean.test.mjs owns that.
 *
 * A GAP THIS DOES NOT CLOSE, pinned below so it is not mistaken for covered:
 * a shape's OWN shallow corner, away from the cut, is still blended. Measured
 * at 5.93px on a 29.9-degree wedge tip. The crossing mark cannot see it — that
 * vertex is degree 2, not a crossing.
 *
 * No async tests here, so there is no drain loop to strand (rule 46).
 *
 * Run against a different build with:  FC_PRO=... FC_BOOL=... node ...
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const PRO_URL  = new URL(process.env.FC_PRO  || "../flowcraft-pro.html",   import.meta.url);
const BOOL_URL = new URL(process.env.FC_BOOL || "../flowcraft-boolean.js", import.meta.url);
const proSrc  = readFileSync(PRO_URL, "utf8");
const boolSrc = readFileSync(BOOL_URL, "utf8");

/* Rule 19: a missing function must fail its OWN test, not throw at load and
   silently stop every assertion below it. */
const grab = (name, src) => {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) return `function ${name}(){ throw new Error("${name} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};

const NAMES = ["strokeBufferPoly","nonPathType","subpathRing","shapeRings","rdp",
               "mergeStraddledCorners","openEndHandles","makeShape","pL2W","segCtrls",
               "polyArea","pointInPoly","faceInteriorPoint","islandInteriorPoint",
               "combineRingSets","ringsToPieces","ringsToPathShape","operandsOf",
               "strokeOnlyShape","fxHasPattern","applyKnife","knifeSplitShape",
               "knStyleOf","knSegInt","knSegs","knSegChord","knSplitSeg","knCross",
               "knSplitChain","knPieces","knAnchors","knRunLen","knRunMid",
               "knSplitSubpath","knPathShape","refitPathBox","pathLocalBBox","cubicAt"];

/** A build of the two engines, optionally patched, wired to a fake document. */
function makeEnv(patchPro = s => s, patchBool = s => s){
  const win = {};
  new Function("window", patchBool(boolSrc)
    .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
  const pro = patchPro(proSrc);
  const state = { nextId: 500, shapes: [] };
  const env = { toasts: [] };
  /* The real `toEditablePath` BUILDS a path from a primitive's markup. Every
     fixture here is a path already, so a stub that throws on anything else is
     also an assertion that the conversion is not reached (rule 8). */
  const body = [
    ...NAMES.map(n => grab(n, pro)),
    `function toEditablePath(s, cloneOnly){ if (s.type === "path") return cloneOnly ? JSON.parse(JSON.stringify(s)) : s; throw new Error("toEditablePath reached for " + s.type); }`,
    `function toast(m){ env.toasts.push(m); }`,
    `function renderAll(){ env.renders = (env.renders || 0) + 1; }`,
    `function updateHistBtns(){}`,
    `return { ${NAMES.join(", ")}, set sel(v){ sel = v; }, get sel(){ return sel; } };`,
  ].join("\n");
  const pre = `let sel = new Set(); let selConn = null; let pathEditId = null; const undoStack = []; const redoStack = [];`;
  const F = new Function("state", "FCBool", "env", pre + "\n" + body)(state, win.FCBool, env);
  return { F, state, env, FCBool: win.FCBool };
}

/* Patch helpers. `cornerDeg` is cos(DEVIATION)-based: a LARGE value makes
   everything smooth and a tiny one makes everything sharp. Getting that
   backwards inverts both canaries, which is exactly what happened first. */
const withCornerDeg = v => s =>
  s.replace("FCBool.fitHandles(simp, { cornerDeg: 32 })", `FCBool.fitHandles(simp, { cornerDeg: ${v} })`);
const ALL_SMOOTH = withCornerDeg(179.999);
const ALL_SHARP  = withCornerDeg(0.001);

/* ---------- fixtures ---------- */

const P = (x, y, sm) => ({ x, y, hi:null, ho:null, sm: !!sm });
/* Rule 12/13: awkward numbers and an off-axis box, so nothing is accidentally
   right because a coordinate happened to be zero. */
const RX = 100, RY = 60, RW = 300, RH = 200;

const filledRect = () => ({
  id:1, type:"path", x:RX, y:RY, w:RW, h:RH, rot:0,
  fill:"#8FBCBB", stroke:"#3B4252", strokeW:2, dash:"solid", opacity:1, text:"",
  subpaths:[{ closed:true, pts:[P(0,0),P(1,0),P(1,1),P(0,1)] }],
});

/** A disc as four cubic arcs, so its anchors are SMOOTH and its edges curved —
    the case the 32-degree threshold exists to protect. */
const filledCircle = (cx, cy, r) => {
  const k = 0.5522847498;
  return { id:1, type:"path", x:cx-r, y:cy-r, w:2*r, h:2*r, rot:0,
    fill:"#8FBCBB", stroke:"#3B4252", strokeW:2, dash:"solid", opacity:1, text:"",
    subpaths:[{ closed:true, pts:[
      { x:1,   y:0.5, hi:{x:0,y:-k/2}, ho:{x:0,y:k/2},  sm:true },
      { x:0.5, y:1,   hi:{x:k/2,y:0},  ho:{x:-k/2,y:0}, sm:true },
      { x:0,   y:0.5, hi:{x:0,y:k/2},  ho:{x:0,y:-k/2}, sm:true },
      { x:0.5, y:0,   hi:{x:-k/2,y:0}, ho:{x:k/2,y:0},  sm:true },
    ] }] };
};

/** A five-point shape with ONE shallow tip at (250, 60+200*ty). The tip turns
    through 2*atan((260 - (60+200*ty)) / 150) degrees — 22.6 at ty=0.85. */
const wedge = ty => ({ id:1, type:"path", x:RX, y:RY, w:RW, h:RH, rot:0,
  fill:"#8FBCBB", stroke:"#3B4252", strokeW:2, dash:"solid", opacity:1, text:"",
  subpaths:[{ closed:true, pts:[P(0,0),P(1,0),P(1,1),P(0.5,ty),P(0,1)] }] });

/** A cut that CROSSES THE BOTTOM EDGE at `hitX` and leaves through the right
    edge, at `deg` to the horizontal. The angle alone does not reproduce the
    fault — a cut at -31.26 through the CENTRE exits both VERTICAL edges and
    comes back perfect. It has to actually cross the horizontal edge. */
const bottomCut = (deg, hitX = 250) => {
  const r = deg * Math.PI / 180;
  return [[hitX - Math.cos(r)*40,  RY + RH - Math.sin(r)*40],
          [hitX + Math.cos(r)*900, RY + RH + Math.sin(r)*900]];
};

/* ---------- geometry helpers ---------- */

/** World-space samples of a fitted shape, following its BEZIERS. Sampling the
    anchors alone cannot see a bow: the bowed outline's anchors are all in the
    right place, and only the curve between them moves. */
function sampleShape(sh, spi = 0, per = 24){
  const sp = sh.subpaths[spi];
  if (!sp || !sp.pts.length) return [];
  /* Local to WORLD, honouring `rot`. `refitPathBox` now hands knifed pieces an
     ORIENTED frame, so `sh.x + q.x*sh.w` — which is this function's whole job —
     stopped being world space and started being the box's own plane. Every
     radial measure below then read a correct arc as faceted, because the
     samples had been dropped into the canvas unrotated while the circle's
     centre stayed put. This is `pL2W` inlined rather than lifted: the point of
     the file is the knife, and one more name in the lift list is one more
     thing to keep in step. */
  const cx = sh.x + sh.w/2, cy = sh.y + sh.h/2;
  const r = (sh.rot || 0) * Math.PI/180, ca = Math.cos(r), sa = Math.sin(r);
  const W = (nx, ny) => {
    const x = sh.x + nx*sh.w, y = sh.y + ny*sh.h, dx = x-cx, dy = y-cy;
    return [cx + dx*ca - dy*sa, cy + dx*sa + dy*ca];
  };
  const out = [], n = sp.pts.length, last = sp.closed ? n : n - 1;
  for (let i = 0; i < last; i++){
    const q = sp.pts[i], b = sp.pts[(i+1) % n], A = W(q.x, q.y), B = W(b.x, b.y);
    const c1 = q.ho ? W(q.x + q.ho.x, q.y + q.ho.y) : A;
    const c2 = b.hi ? W(b.x + b.hi.x, b.y + b.hi.y) : B;
    for (let k = 0; k < per; k++){
      const u = k/per, m = 1-u;
      out.push([m*m*m*A[0] + 3*m*m*u*c1[0] + 3*m*u*u*c2[0] + u*u*u*B[0],
                m*m*m*A[1] + 3*m*m*u*c1[1] + 3*m*u*u*c2[1] + u*u*u*B[1]]);
    }
  }
  return out;
}
const d2seg = (q, A, B) => {
  const vx = B[0]-A[0], vy = B[1]-A[1], L2 = vx*vx + vy*vy || 1;
  let u = ((q[0]-A[0])*vx + (q[1]-A[1])*vy) / L2; u = Math.max(0, Math.min(1, u));
  return Math.hypot(q[0] - (A[0]+vx*u), q[1] - (A[1]+vy*u));
};
const maxDevFromPolygon = (samples, poly) => {
  let worst = 0;
  for (const s of samples){
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) best = Math.min(best, d2seg(s, poly[i], poly[(i+1)%poly.length]));
    if (best > worst) worst = best;
  }
  return worst;
};

/* ---------- MEASURE 1: corner loss ---------- */

/** Run the REAL call site — applyKnife's filled route — and report how far the
    fitted outline strays from the exact rings the clipper produced. */
function cornerLoss(E, shape, stroke){
  const { F, state } = E;
  const sh = JSON.parse(JSON.stringify(shape));
  state.shapes = [sh]; F.sel = new Set();
  const buf = F.strokeBufferPoly(stroke, 0.45);
  const truth = F.ringsToPieces(F.combineRingSets([[F.shapeRings(sh)], [[buf]]], "subtract") || []);
  F.applyKnife(stroke);
  const out = state.shapes.slice();
  if (out.length < 2 || truth.length < 2) return { dev: NaN, pieces: out.length, out, truth };
  let worst = 0;
  out.forEach((s, i) => {
    const tr = truth[i] && truth[i][0];
    if (!tr) return;
    worst = Math.max(worst, maxDevFromPolygon(sampleShape(s), tr));
  });
  return { dev: worst, pieces: out.length, out, truth };
}
const rectLoss = (E, deg, hitX) => cornerLoss(E, filledRect(), bottomCut(deg, hitX)).dev;

/* ---------- MEASURE 2: circle faceting ---------- */

/** Max radial error on the ARC of a cut disc. Points within 2px of the cut
    line are skipped: the chord is not meant to be round, and leaving it in
    made the measure read up to 3 whatever the fitter did. */
function circleFacet(E, R, deg = -31.26, off = 0){
  const { F, state } = E, cx = 250, cy = 160;
  const r = deg*Math.PI/180, ux = Math.cos(r), uy = Math.sin(r), nx = -uy, ny = ux;
  const px = cx + nx*off, py = cy + ny*off;
  const stroke = [[px - ux*(R+60), py - uy*(R+60)], [px + ux*(R+60), py + uy*(R+60)]];
  state.shapes = [filledCircle(cx, cy, R)]; F.sel = new Set();
  F.applyKnife(stroke);
  const out = state.shapes.slice();
  if (out.length < 2) return NaN;
  let worst = 0;
  for (const s of out) for (const q of sampleShape(s)){
    if (Math.abs((q[0]-px)*nx + (q[1]-py)*ny) < 2) continue;
    worst = Math.max(worst, Math.abs(Math.hypot(q[0]-cx, q[1]-cy) - R));
  }
  return worst;
}

const CUR = makeEnv();

/* ---------- the measures, before anything is asserted with them ---------- */

t("MEASURE 1 can report a build whose corners are all gone", () => {
  // Rule 59: a measure whose every reading is "this number is small" proves
  // nothing. Force every vertex smooth and demand the number go large.
  const bad = makeEnv(ALL_SMOOTH);
  const v = rectLoss(bad, -31.26);
  a(v > 20, `all-smooth build measured only ${v.toFixed(3)}px of corner loss`);
});

t("MEASURE 1 tracks the cut angle rather than reporting one number", () => {
  // Rule 66: swept across the parameter it depends on. On the all-smooth build
  // the loss is driven by the geometry of each cut, so it must MOVE.
  const bad = makeEnv(ALL_SMOOTH);
  const vs = [-5, -20, -31.26, -60, -85].map(d => rectLoss(bad, d));
  a(vs.every(Number.isFinite), `a sweep point did not cut: ${vs.join(", ")}`);
  a(Math.max(...vs) / Math.min(...vs) > 1.1,
    `corner loss is flat across angle (${vs.map(v => v.toFixed(2)).join(", ")}) — a flat measure is a broken measure`);
});

t("MEASURE 2 can report a faceted circle", () => {
  const sharp = makeEnv(ALL_SHARP);
  for (const R of [40, 100, 300]){
    const good = circleFacet(CUR, R), bad = circleFacet(sharp, R);
    a(bad > good * 1.5,
      `R=${R}: all-sharp measured ${bad.toFixed(4)} against ${good.toFixed(4)} — the measure cannot see faceting`);
  }
});

t("MEASURE 2 tracks the radius rather than reporting one number", () => {
  const vs = [40, 80, 140, 300].map(R => circleFacet(CUR, R));
  a(vs.every(Number.isFinite), `a sweep point did not cut: ${vs.join(", ")}`);
  a(Math.max(...vs) / Math.min(...vs) > 1.5,
    `arc error is flat across radius (${vs.map(v => v.toFixed(4)).join(", ")}) — rule 66`);
});

/* ---------- the reported fault ---------- */

t("the reported cut: a filled rectangle cut at -31.26 degrees keeps its corner", () => {
  const v = rectLoss(CUR, -31.26);
  a(Number.isFinite(v), "the reported cut did not produce two pieces");
  a(v < 0.05, `the bottom edge bows ${v.toFixed(4)}px away from the exact clipped polygon`);
});

t("the vertex where the cut meets the bottom edge is a CORNER, not a smooth point", () => {
  const { out } = cornerLoss(CUR, filledRect(), bottomCut(-31.26));
  a(out.length === 2, `expected 2 pieces, got ${out.length}`);
  let found = null;
  for (const s of out) for (const q of s.subpaths[0].pts){
    const wx = s.x + q.x*s.w, wy = s.y + q.y*s.h;
    if (Math.abs(wy - (RY+RH)) < 0.01 && Math.abs(wx - 249.13) < 0.6) found = q;
  }
  a(found, "no vertex found where the cut meets the bottom edge");
  a(!found.sm && !found.hi && !found.ho,
    `the cut/edge vertex came back smooth (sm=${!!found.sm}, hi=${!!found.hi}, ho=${!!found.ho})`);
});

t("corner loss is ~0 at EVERY cut angle, not just above the threshold", () => {
  // The whole point of 31.26: a fix that only moves the threshold passes at
  // 31.26 and fails at 24, or passes at 24 and fails at 12.
  const bad = [];
  for (const d of [-4.7, -9.3, -14.8, -19.6, -23.9, -27.4, -31.26, -34.8, -41.2, -52.6, -68.3, -84.1]){
    const v = rectLoss(CUR, d);
    if (!(v < 0.05)) bad.push(`${d}deg -> ${Number.isFinite(v) ? v.toFixed(4) : "no cut"}`);
  }
  a(!bad.length, `corner lost at: ${bad.join("; ")}`);
});

t("the sharp side of the SAME cut was never the problem", () => {
  // 58.74 degrees against the vertical edge. Green before the fix — this is the
  // control that says the fault is the threshold and not the whole fitter.
  const { out } = cornerLoss(CUR, filledRect(), bottomCut(-31.26));
  let found = null;
  for (const s of out) for (const q of s.subpaths[0].pts){
    const wx = s.x + q.x*s.w, wy = s.y + q.y*s.h;
    if (Math.abs(wx - (RX+RW)) < 0.01 && Math.abs(wy - 168.42) < 0.6) found = q;
  }
  a(found, "no vertex found where the cut meets the right edge");
  a(!found.sm, "the 58.74-degree vertex was smoothed — the fault is wider than reported");
});

t("the rectangle's own right angles survive the cut", () => {
  const { out } = cornerLoss(CUR, filledRect(), bottomCut(-31.26));
  for (const s of out) for (const q of s.subpaths[0].pts){
    const wx = s.x + q.x*s.w, wy = s.y + q.y*s.h;
    const onX = Math.abs(wx - RX) < 0.01 || Math.abs(wx - (RX+RW)) < 0.01;
    const onY = Math.abs(wy - RY) < 0.01 || Math.abs(wy - (RY+RH)) < 0.01;
    if (onX && onY) a(!q.sm, `the 90-degree corner at (${wx},${wy}) came back smooth`);
  }
});

/* ---------- what must NOT change ---------- */

t("a clipped circle is still smooth at EVERY radius", () => {
  const sharp = makeEnv(ALL_SHARP);
  const bad = [];
  for (const R of [37, 63, 84, 101, 139, 206, 297]){
    const v = circleFacet(CUR, R), faceted = circleFacet(sharp, R);
    if (!(v < faceted * 0.75)) bad.push(`R=${R}: ${v.toFixed(4)} against a faceted ${faceted.toFixed(4)}`);
  }
  a(!bad.length, `the arc went faceted at: ${bad.join("; ")}`);
});

t("a thin cap sliced off a disc keeps its arc", () => {
  // The chord offsets where the arc-meets-chord turn goes shallow. These are
  // the readings a crossing mark changes, and it must change them downward.
  const bad = [];
  for (const off of [0, 21, 43, 62, 77, 88, 93]){
    const v = circleFacet(CUR, 100, -31.26, off);
    if (!(v < 0.4)) bad.push(`off=${off}: ${Number.isFinite(v) ? v.toFixed(4) : "no cut"}`);
  }
  a(!bad.length, `the arc bows at: ${bad.join("; ")}`);
});

t("a genuinely smooth run is still smoothed — the fix is not 'sharpen everything'", () => {
  const { state, F } = CUR;
  state.shapes = [filledCircle(250, 160, 100)]; F.sel = new Set();
  F.applyKnife([[100, 300], [400, 20]]);
  const out = state.shapes.slice();
  a(out.length === 2, `expected 2 pieces, got ${out.length}`);
  const smooth = out.reduce((n, s) => n + s.subpaths[0].pts.filter(q => q.sm).length, 0);
  const total  = out.reduce((n, s) => n + s.subpaths[0].pts.length, 0);
  a(smooth > total * 0.6, `only ${smooth} of ${total} vertices kept handles — the arc has been polygonised`);
});

/* ---------- the mechanism, by construction ---------- */

t("buildArrangement marks the nodes that only exist because two inputs crossed", () => {
  const { FCBool } = CUR;
  const rect = [[RX,RY],[RX+RW,RY],[RX+RW,RY+RH],[RX,RY+RH]];
  const band = [[180,300],[300,20],[303,20],[183,300]];
  const arr = FCBool.buildArrangement([rect, band], { open: [] });
  const marked = arr.nodes.filter(n => n.crossing);
  const deg = arr.nodes.map(() => 0);
  for (const [u, v] of arr.edges){ deg[u]++; deg[v]++; }
  const junctions = arr.nodes.filter((_, i) => deg[i] > 2);
  a(junctions.length >= 4, `expected at least 4 crossings, the arrangement has ${junctions.length}`);
  a(marked.length === junctions.length,
    `${marked.length} nodes marked against ${junctions.length} junctions`);
  a(arr.nodes.every((n, i) => !!n.crossing === (deg[i] > 2)),
    "a plain vertex was marked, or a junction was missed");
});

t("fitHandles refuses to blend a marked vertex at ANY angle", () => {
  const { FCBool } = CUR;
  // A shallow turn, well inside cornerDeg 32, so the angle rule would smooth it.
  const ring = [[0,0],[200,0],[400,121.4],[400,300],[0,300]];
  const plain = FCBool.fitHandles(ring, { cornerDeg: 32 });
  a(plain[1].sm, "fixture is wrong — the 31.26-degree turn was already sharp");
  const marked = ring.map(q => q.slice());
  marked[1].crossing = true;
  const out = FCBool.fitHandles(marked, { cornerDeg: 32 });
  a(!out[1].sm && !out[1].hi && !out[1].ho, "a marked vertex was blended anyway");
  // ...and nothing else moved. Naming a specific neighbour instead read green
  // for the wrong reason: index 2 is a 58.74-degree turn and was already sharp.
  const before = plain.map(q => !!q.sm), after = out.map(q => !!q.sm);
  const changed = before.map((v, i) => v !== after[i] ? i : -1).filter(i => i >= 0);
  a(changed.length === 1 && changed[0] === 1,
    `marking vertex 1 changed vertices ${changed.join(", ")}`);
});

t("the mark is carried onto a corner recovered from a straddled run", () => {
  // A cut landing within 3px of the wedge tip collapses tip+crossing into one
  // recovered vertex. Without propagation that vertex loses the mark and the
  // 22.6-degree tip is blended. Found by diffing 47,250 cuts, not by reading.
  const { F, state } = CUR;
  const sh = wedge(0.85);
  state.shapes = [JSON.parse(JSON.stringify(sh))]; F.sel = new Set();
  F.applyKnife(bottomCut(-42.34, 218.91));
  const out = state.shapes.slice();
  a(out.length === 2, `expected 2 pieces, got ${out.length}`);
  let tip = null;
  for (const s of out) for (const q of s.subpaths[0].pts){
    const wx = s.x + q.x*s.w, wy = s.y + q.y*s.h;
    if (Math.abs(wx - 250) < 4 && Math.abs(wy - 230) < 4) tip = q;
  }
  a(tip, "the recovered wedge tip is not in the result");
  a(!tip.sm, "the recovered corner came back smooth");
});

t("the threshold is not what changed", () => {
  // Rule 32: bounded to ringsToPathShape's own body, never to the document.
  // Rule 7: this proves the call still reads 32, not that it runs.
  const i = proSrc.indexOf("function ringsToPathShape(");
  a(i > 0, "ringsToPathShape not found");
  let d = 0, j = i;
  while (true){ if (proSrc[j] === "{") d++; else if (proSrc[j] === "}"){ d--; if (!d) break; } j++; }
  const body = proSrc.slice(i, j + 1).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  a(/fitHandles\(simp,\s*\{\s*cornerDeg:\s*32\s*\}\)/.test(body),
    "cornerDeg is no longer 32 at the knife's call site — a threshold move is not the fix");
});

t("the fitter's own DEFAULT threshold is the one the call sites pass", () => {
  /* Every call site names cornerDeg: 32, which leaves `opts.cornerDeg == null
     ? 32 : ...` unreachable from the app and therefore invisible to every other
     test here — a sabotage on it survived the first sweep for exactly that
     reason. It is not dead code: it is the contract for the next caller, so it
     is asserted where it lives. */
  const ring = [[0,0],[200,0],[400,121.4],[400,300],[0,300]];   // vertex 1 turns 31.26 degrees
  const dflt = CUR.FCBool.fitHandles(ring);
  const named = CUR.FCBool.fitHandles(ring, { cornerDeg: 32 });
  a(dflt[1].sm, "a 31.26 degree turn is not smoothed by the default — the default has dropped below 32");
  a(dflt.map(q => !!q.sm).join() === named.map(q => !!q.sm).join(),
    "the default disagrees with the 32 that every call site passes");
});

/* ---------- the same fitter, the other call site ---------- */

t("a boolean subtract keeps a shallow corner too", () => {
  // Rule 61: the knife and the booleans share ringsToPathShape. Fixing one and
  // not looking at the other is how pathFillet carried the corner bug for a
  // whole extra session.
  const { F, state } = CUR;
  const base = filledRect();
  /* The same band the knife buffers, handed to the boolean route instead: it
     crosses the rectangle's BOTTOM edge at 31.26 degrees. A cutter that only
     crosses the vertical edges meets them at 58.74 and passes on the broken
     build, which is how the first version of this test proved nothing. */
  const cutter = { id:2, type:"path", x:214.925, y:40.5994, w:394.9821, h:241.6107, rot:0,
    fill:"#BF616A", stroke:"none", strokeW:0, dash:"solid", opacity:1, text:"",
    subpaths:[{ closed:true, pts:[P(0.004467,1),P(1,0.012029),P(0.995533,0),P(0,0.987971)] }] };
  state.shapes = [base, cutter];
  const rings = [F.shapeRings(base), F.shapeRings(cutter)];
  const res = F.combineRingSets(F.operandsOf(state.shapes, rings), "subtract");
  a(res && res.length, "the subtract produced nothing");
  const pieces = F.ringsToPieces(res);
  a(pieces.length >= 1, "no pieces");
  let worst = 0;
  for (const piece of pieces){
    const shp = F.ringsToPathShape(piece, base);
    worst = Math.max(worst, maxDevFromPolygon(sampleShape(shp), piece[0]));
  }
  a(worst < 0.05, `a subtract at a shallow angle bows ${worst.toFixed(4)}px`);
});

/* ---------- the gap, pinned so it is not mistaken for covered ---------- */

t("KNOWN GAP: a shape's OWN shallow corner is still lost", () => {
  // Not a regression guard — a pin. The crossing mark cannot see this vertex,
  // because it is degree 2 and no input crossed there. If this ever goes red,
  // somebody fixed it and this test should become the assertion it inverts.
  const v = cornerLoss(CUR, wedge(0.85), [[60, 150], [440, 150.0001]]).dev;
  a(Number.isFinite(v), "the wedge did not cut");
  a(v > 1, `the wedge tip now survives (${v.toFixed(4)}px) — close this pin and assert the fix instead`);
});

console.log(`\n${p} passed, ${f} failed`);

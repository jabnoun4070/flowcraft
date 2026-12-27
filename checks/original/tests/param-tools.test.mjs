/* Wave 5.3 / spec item 13 — parametric line tools and continuous duplication.
 *
 * "Support interactive drag-to-draw for Line Segment, Quadratic Arc (with
 * normal vector curvature offset), Archimedean Spiral (polar coordinate
 * sampling r = a * theta), and Rectangular/Polar Grid primitives… Base all
 * path generation on an initial anchor point P0 established at pointerdown…
 * Continuous Duplication / Echo Mode: emit clones of the active parametric
 * curve into the scene state at dynamic distance thresholds (d > 6px)."
 *
 * The line segment was 4c.1. The four generators here are pure functions of
 * (P0, P1) plus their counts, so they are measured on the GEOMETRY they emit —
 * where the curve actually starts and ends, whether r really is proportional
 * to theta, whether the grid lines are where the counts say — rather than on
 * the shape of the code.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps = 1e-9) => Math.abs(x - y) <= eps;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

function grab(name){
  const i = pro.indexOf("\nfunction " + name + "(");
  if (i < 0) throw new Error("function not found in page: " + name);
  for (let j = i + 1; j < pro.length; j++){
    if (pro[j] !== "}") continue;
    const src = pro.slice(i + 1, j + 1);
    try { new Function(src + "; return " + name + ";"); return src; } catch (e){}
  }
  throw new Error("could not close function: " + name);
}
const NAMES = ["arcSubpaths","spiralSubpaths","rectGridSubpaths","polarGridSubpaths","isParamDraw"];
const API = new Function(
  grab("arcSubpaths") + grab("spiralSubpaths") + grab("rectGridSubpaths") +
  grab("polarGridSubpaths") +
  pro.match(/const PARAM_DRAW = \{[\s\S]*?\};/)[0] + "\n" + grab("isParamDraw") +
  "\nreturn {" + NAMES.join(",") + ", PARAM_DRAW};")();

const dist = (u, v) => Math.hypot(u[0]-v[0], u[1]-v[1]);
const flat = subs => subs.flatMap(sp => sp.pts);

/* ---------------------------------------------------------------------------
   The arc
--------------------------------------------------------------------------- */

t("the arc starts on P0 and ends on P1, exactly", () => {
  for (const [x,y] of [[300,100],[-120,60],[50,-200],[0,140],[140,0]]){
    const [sp] = API.arcSubpaths(100, 100, 100+x, 100+y, {});
    a(near(sp.pts[0][0], 100) && near(sp.pts[0][1], 100), `start at ${sp.pts[0]}`);
    const e = sp.pts[sp.pts.length-1];
    a(near(e[0], 100+x) && near(e[1], 100+y), `end at ${e}, not ${100+x},${100+y}`);
    a(sp.closed === false, "an arc came out closed");
  }
});

t("the arc bows off its chord — the curvature offset", () => {
  const [sp] = API.arcSubpaths(0, 0, 200, 100, {});
  const mid = sp.pts[Math.floor(sp.pts.length/2)];
  // Chord midpoint is (100,50); a quadratic through the corner is not there.
  a(dist(mid, [100,50]) > 20, `the "arc" is a straight line: midpoint ${mid}`);
  // Every point stays inside the box the drag made.
  for (const q of sp.pts)
    a(q[0] >= -1e-9 && q[0] <= 200+1e-9 && q[1] >= -1e-9 && q[1] <= 100+1e-9,
      `${q} left the drag box`);
});

t("the bulge uses the OTHER axis of the drag, not a constant", () => {
  const flatDrag = API.arcSubpaths(0, 0, 200, 10, {})[0].pts;
  const tallDrag = API.arcSubpaths(0, 0, 200, 200, {})[0].pts;
  const sag = pts => Math.max(...pts.map(q => Math.abs(q[1] - q[0]*(pts[pts.length-1][1]/200))));
  a(sag(tallDrag) > sag(flatDrag) * 3,
    "a tall drag bows no more than a flat one — the second axis is being thrown away");
});

t("flip swings the bulge to the opposite corner", () => {
  const A = API.arcSubpaths(0, 0, 200, 100, {})[0].pts;
  const B = API.arcSubpaths(0, 0, 200, 100, { flip:true })[0].pts;
  const mA = A[Math.floor(A.length/2)], mB = B[Math.floor(B.length/2)];
  a(dist(mA, mB) > 20, `flip changed nothing: ${mA} vs ${mB}`);
  // They should sit on opposite sides of the chord.
  const side = q => Math.sign((200)*(q[1]-0) - (100)*(q[0]-0));
  a(side(mA) !== side(mB), "both bulges are on the same side of the chord");
});

/* ---------------------------------------------------------------------------
   The spiral
--------------------------------------------------------------------------- */

t("the spiral is Archimedean: r really is proportional to theta", () => {
  const [sp] = API.spiralSubpaths(0, 0, 300, 0, { turns:3 });
  const pts = sp.pts;
  // r against the index (which walks theta uniformly) must be a straight line.
  const n = pts.length;
  for (const i of [0.2, 0.4, 0.6, 0.8]){
    const k = Math.round(i*(n-1));
    const r = Math.hypot(pts[k][0], pts[k][1]);
    a(near(r, 300*i, 1.5), `at theta fraction ${i}: r=${r}, expected ${300*i}`);
  }
  a(near(Math.hypot(...pts[0]), 0, 1e-9), "the spiral does not start at its centre");
});

t("the spiral is anchored at P0 and its OUTER end is under the pointer", () => {
  /* FRACTIONAL turn counts. At a whole number of turns the outer angle differs
     by a multiple of 2π from a wrong one, so the endpoint lands in the same
     place and a broken winding is invisible — a sabotage walked through the
     integer version of this test. Same trap as the `ccw` case above. */
  for (const [ox,oy,x,y,turns] of [[0,0,100,0,2.5],[50,50,50,-120,3.25],[-30,10,-200,-90,1.7]]){
    const [sp] = API.spiralSubpaths(ox, oy, x, y, { turns });
    a(near(sp.pts[0][0], ox, 1e-9) && near(sp.pts[0][1], oy, 1e-9),
      `the inner end is at ${sp.pts[0]}, not P0 ${ox},${oy}`);
    const e = sp.pts[sp.pts.length-1];
    a(near(e[0], x, 1e-6) && near(e[1], y, 1e-6), `the outer end is at ${e}, not P1 ${x},${y}`);
  }
});

t("the turn count is the number of turns", () => {
  for (const turns of [1, 2, 3, 6]){
    const pts = API.spiralSubpaths(0, 0, 200, 0, { turns })[0].pts;
    let total = 0, prev = Math.atan2(pts[1][1], pts[1][0]);
    for (let i = 2; i < pts.length; i++){
      let ang = Math.atan2(pts[i][1], pts[i][0]);
      let d = ang - prev;
      while (d > Math.PI) d -= 2*Math.PI;
      while (d < -Math.PI) d += 2*Math.PI;
      total += d; prev = ang;
    }
    const got = Math.abs(total) / (2*Math.PI);
    a(Math.abs(got - turns) < 0.15, `asked for ${turns} turns, swept ${got.toFixed(2)}`);
  }
});

t("the spiral winds the other way on request, and never blows up", () => {
  /* Compared by SWEPT ANGLE, not by sampling one point. At a whole number of
     turns the two windings are mirror images that coincide at several sample
     fractions — the first version of this test picked one of them and passed
     against a spiral that ignored the flag. */
  const sweep = pts => {
    let total = 0, prev = Math.atan2(pts[1][1], pts[1][0]);
    for (let i = 2; i < pts.length; i++){
      let d = Math.atan2(pts[i][1], pts[i][0]) - prev;
      while (d > Math.PI) d -= 2*Math.PI;
      while (d < -Math.PI) d += 2*Math.PI;
      total += d; prev = Math.atan2(pts[i][1], pts[i][0]);
    }
    return total;
  };
  const cwS  = sweep(API.spiralSubpaths(0, 0, 200, 0, { turns:3 })[0].pts);
  const ccwS = sweep(API.spiralSubpaths(0, 0, 200, 0, { turns:3, ccw:true })[0].pts);
  a(Math.sign(cwS) === -Math.sign(ccwS) && Math.abs(cwS) > 1,
    `both windings sweep the same way: ${cwS.toFixed(2)} and ${ccwS.toFixed(2)}`);
  for (const o of [{turns:0}, {turns:-5}, {turns:1e6}, {}]){
    const pts = API.spiralSubpaths(0, 0, 0, 0, o)[0].pts;
    a(pts.length >= 2 && pts.every(q => Number.isFinite(q[0]) && Number.isFinite(q[1])),
      `${JSON.stringify(o)} produced non-finite points`);
  }
});

/* ---------------------------------------------------------------------------
   The grids
--------------------------------------------------------------------------- */

t("the rectangular grid has the lines the counts ask for", () => {
  for (const [rows, cols] of [[1,1],[4,4],[3,7],[10,2]]){
    const subs = API.rectGridSubpaths(0, 0, 200, 100, { rows, cols });
    a(subs.length === rows + cols + 2, `${rows}x${cols} gave ${subs.length} lines, not ${rows+cols+2}`);
    a(subs.every(sp => sp.pts.length === 2 && !sp.closed), "a grid line is not a straight open segment");
  }
});

t("the grid fills the box the drag made, whichever way it was dragged", () => {
  for (const [ox,oy,x,y] of [[0,0,200,100],[200,100,0,0],[0,100,200,0],[200,0,0,100]]){
    const pts = flat(API.rectGridSubpaths(ox, oy, x, y, { rows:4, cols:4 }));
    const xs = pts.map(q=>q[0]), ys = pts.map(q=>q[1]);
    a(near(Math.min(...xs), Math.min(ox,x)) && near(Math.max(...xs), Math.max(ox,x)),
      `x span ${Math.min(...xs)}..${Math.max(...xs)}`);
    a(near(Math.min(...ys), Math.min(oy,y)) && near(Math.max(...ys), Math.max(oy,y)),
      `y span ${Math.min(...ys)}..${Math.max(...ys)}`);
  }
});

t("the grid's cells are even", () => {
  const subs = API.rectGridSubpaths(0, 0, 200, 120, { rows:4, cols:5 });
  const hs = subs.filter(sp => near(sp.pts[0][1], sp.pts[1][1])).map(sp => sp.pts[0][1]).sort((a,b)=>a-b);
  const vs = subs.filter(sp => near(sp.pts[0][0], sp.pts[1][0])).map(sp => sp.pts[0][0]).sort((a,b)=>a-b);
  a(hs.length === 5 && vs.length === 6, `${hs.length} rows lines, ${vs.length} col lines`);
  for (let i = 1; i < hs.length; i++) a(near(hs[i]-hs[i-1], 30), `uneven row gap ${hs[i]-hs[i-1]}`);
  for (let i = 1; i < vs.length; i++) a(near(vs[i]-vs[i-1], 40), `uneven col gap ${vs[i]-vs[i-1]}`);
});

t("the polar grid is rings plus spokes, all inside the box", () => {
  const subs = API.polarGridSubpaths(0, 0, 200, 100, { rows:3, cols:8 });
  const rings = subs.filter(sp => sp.closed), spokes = subs.filter(sp => !sp.closed);
  a(rings.length === 3, `${rings.length} rings, not 3`);
  a(spokes.length === 8, `${spokes.length} spokes, not 8`);
  for (const q of flat(subs))
    a(q[0] >= -1e-9 && q[0] <= 200+1e-9 && q[1] >= -1e-9 && q[1] <= 100+1e-9, `${q} left the box`);
  // The outer ring should touch all four edges — it fills the box, not a circle
  // inscribed in the smaller axis.
  const outer = rings[rings.length-1].pts;
  a(near(Math.max(...outer.map(q=>q[0])), 200, 0.5) && near(Math.max(...outer.map(q=>q[1])), 100, 0.5),
    "the outer ring does not fill the box");
  for (const sp of spokes) a(near(sp.pts[0][0], 100) && near(sp.pts[0][1], 50), "a spoke misses the centre");
});

t("counts are clamped rather than trusted", () => {
  // An explicit 0 must clamp to the minimum, not fall through to the default:
  // `||` would answer "0 rows" with "4 rows", which is a silent substitution.
  a(API.rectGridSubpaths(0,0,10,10,{rows:0,cols:0}).length === 4,
    "a zero count was replaced by the default instead of clamped to 1");
  a(API.rectGridSubpaths(0,0,10,10,{}).length === 10, "an unset count lost its default");
  a(API.rectGridSubpaths(0,0,10,10,{rows:9999,cols:1}).length <= 130, "an absurd count was not clamped");
  a(flat(API.rectGridSubpaths(0,0,10,10,{rows:0,cols:0})).every(q=>Number.isFinite(q[0])),
    "a zero count produced non-finite points");
});

/* ---------------------------------------------------------------------------
   Wiring
--------------------------------------------------------------------------- */

const has = (re, m) => a(re.test(pro), m);

t("all four tools are reachable from the library", () => {
  for (const k of ["arc","spiral","grid","polargrid"]){
    a(API.isParamDraw(k), `${k} is not registered as a parametric tool`);
    a(new RegExp(`\\{t:"${k}", n:"[^"]+"`).test(pro), `${k} has no library tile`);
    a(new RegExp(`item\\.t === "${k}"`).test(pro), `${k} has no thumbnail`);
  }
  a(!API.isParamDraw("rect") && !API.isParamDraw("line") && !API.isParamDraw("toString"),
    "an ordinary type is being treated as parametric");
});

t("they are born as PATHS, not as new shape types", () => {
  has(/const par = isParamDraw\(def\.t\);/, "the press does not detect a parametric tool");
  has(/\{ \.\.\.def, t:"path", subpaths:\[\], stroke:def\.stroke \|\| "#3B4252", fill:"none" \}/,
    "a parametric tool would make a shape type nothing else understands");
});

t("the drag is anchored at P0 and Shift squares it", () => {
  const i = pro.indexOf("if (d.paramT){");
  const body = pro.slice(i, pro.indexOf("scheduleRender(); return;", i));
  a(/PARAM_DRAW\[d\.paramT\]\(d\.ox, d\.oy, px, py/.test(body), "the generator is not fed P0");
  a(/e\.shiftKey/.test(body), "Shift does not square a parametric drag");
});

/* `applyParamSubpaths` is RUN, not read. The first version of this grepped for
   `pts.length > 2` — and a sabotage changing it to `> 1` passed, because the
   same text appears again two lines below on the `openEndHandles` guard. */
const APPLY = grab("applyParamSubpaths");
function applyWith(subs){
  const fitCalls = [];
  const s = {};
  /* The stub reads its input the way the REAL `fitHandles` does — `p[0]`/`p[1]`
     off an array — and refuses anything else. The first version accepted
     `{x,y}` objects too, so it happily consumed the wrong format and every
     coordinate came out NaN in the browser while these tests stayed green.
     **A stub more permissive than the real dependency hides interface
     mismatches, which is the one thing a stub is supposed to expose.** */
  const FCBool = { fitHandles(pts){
    fitCalls.push(pts.length);
    return pts.map(q => {
      if (!Array.isArray(q)) throw new Error("fitHandles was handed " + JSON.stringify(q)
        + " — it takes [x,y] arrays");
      return { x:q[0], y:q[1], sm:true, hi:{x:1,y:1}, ho:{x:1,y:1} };
    });
  } };
  const ok = new Function("s", "subs", "FCBool", "openEndHandles", "rdp",
    APPLY + "\nreturn applyParamSubpaths(s, subs);")(
      s, subs, FCBool, () => {}, () => { throw new Error("rdp was called"); });
  return { s, ok, fitCalls };
}

t("generated points are kept, not simplified", () => {
  // rdp at 0.35px eats a spiral's tight inner turns, which are the part of a
  // spiral anyone is looking at. The stub throws if it is reached.
  const pts = Array.from({length:60}, (_,i) => [i, Math.sin(i/6)*20]);
  const { ok, s } = applyWith([{ pts, closed:false }]);
  a(ok, "nothing was produced");
  a(s.subpaths[0].pts.length === 60, `${s.subpaths[0].pts.length} points survived out of 60`);
});

t("curves get handles and straight grid lines do not", () => {
  const { fitCalls } = applyWith([
    { pts:[[0,0],[10,0]], closed:false },              // a grid line
    { pts:[[0,0],[5,5],[10,0],[5,-5]], closed:true },  // a ring
  ]);
  a(fitCalls.length === 1, `fitHandles ran ${fitCalls.length} times, expected once`);
  a(fitCalls[0] === 4, `it ran on the ${fitCalls[0]}-point run, not the 4-point one`);
});

t("every emitted coordinate is a real number", () => {
  /* The regression this exists for: arcs and spirals rendered as EMPTY FRAMES
     because the points reached `pathD` as NaN. Nothing upstream threw, nothing
     was empty, and the whole suite stayed green — the shape simply had no
     coordinates. Checking finiteness is cheap and catches the entire family. */
  for (const subs of [
    [{ pts: Array.from({length:40}, (_,i) => [i*3, Math.sin(i/5)*20]), closed:false }],
    [{ pts:[[0,0],[10,0]], closed:false }],
    [{ pts: Array.from({length:20}, (_,i) => {
        const th = i/20*Math.PI*2; return [Math.cos(th)*50, Math.sin(th)*50]; }), closed:true }],
  ]){
    const { s, ok } = applyWith(subs);
    a(ok, "nothing was produced");
    for (const k of ["x","y","w","h"]) a(Number.isFinite(s[k]), `box ${k} is ${s[k]}`);
    for (const sp of s.subpaths) for (const q of sp.pts){
      a(Number.isFinite(q.x) && Number.isFinite(q.y), `point ${q.x},${q.y} is not a number`);
      for (const hk of ["hi","ho"]) if (q[hk])
        a(Number.isFinite(q[hk].x) && Number.isFinite(q[hk].y),
          `${hk} handle ${q[hk].x},${q[hk].y} is not a number`);
    }
  }
});

t("the box is the bounds of everything drawn, and the points are normalised to it", () => {
  const { s } = applyWith([{ pts:[[100,50],[300,50],[300,150]], closed:false }]);
  a(s.type === "path", `came out as ${s.type}`);
  a(s.rot === 0, "a generated path arrived pre-rotated");
  a(s.x === 100 && s.y === 50 && s.w === 200 && s.h === 100, `box ${s.x},${s.y} ${s.w}x${s.h}`);
  for (const q of s.subpaths[0].pts)
    a(q.x >= -1e-9 && q.x <= 1+1e-9 && q.y >= -1e-9 && q.y <= 1+1e-9,
      `point ${q.x},${q.y} is outside the 0..1 box`);
});

t("nothing at all produces nothing, rather than a broken shape", () => {
  a(applyWith([]).ok === false, "an empty set produced a shape");
  a(applyWith([{ pts:[], closed:false }]).ok === false, "an empty subpath produced a shape");
  a(applyWith([{ pts:[[5,5]], closed:false }]).ok === false, "a single point produced a shape");
});

t("a click with no drag makes nothing, rather than inventing a shape", () => {
  const i = pro.indexOf("if (!d.drew){");
  const body = pro.slice(i, pro.indexOf("d.geom = null;", i));
  a(/if \(d\.paramT\)\{[\s\S]*?state\.shapes = state\.shapes\.filter\(x => x !== d\.s\)/.test(body),
    "a click on a parametric tool leaves a default-sized shape nobody drew");
});

/* ---- echo mode ---- */

const ECHO = grab("paramEcho");

function runEcho(points, opts){
  const o = opts || {};
  const state = { shapes:[], nextId: 1 };
  const d = { s:{ id:0, x:0, y:0 }, drew: o.drew !== false, echoAt:null };
  const fn = new Function("d", "state", "echoOn", "JSONp", ECHO + "\nreturn paramEcho;");
  const echo = fn(d, state, o.echoOn !== false);
  // paramEcho closes over `echoOn` and `state`; rebuild per call site.
  for (const [x,y] of points){ d.px = x; d.py = y; echo(d, []); }
  return { state, d };
}

t("echo drops a clone only once the pointer has moved past the threshold", () => {
  const { state } = runEcho([[0,0],[3,0],[5,0],[6.5,0],[8,0],[20,0]]);
  // 0 (first), then 6.5 (6.5 from 0), then 20 (13.5 from 6.5). 3,5,8 are inside.
  a(state.shapes.length === 3, `${state.shapes.length} clones, expected 3`);
});

t("the threshold is measured from the LAST clone, not from P0", () => {
  // Twenty 5px steps: from P0 they would be 4 clones at 6,12,18…; from the last
  // clone they are one every other step. Only the second reading gives the same
  // fan for the same gesture regardless of where the drag started.
  const pts = Array.from({length:20}, (_,i) => [i*5, 0]);
  const { state } = runEcho(pts);
  a(state.shapes.length === 10, `${state.shapes.length} clones — spacing is not from the last clone`);
});

t("echo emits nothing when it is off, or before the drag counts", () => {
  a(runEcho([[0,0],[50,0],[100,0]], { echoOn:false }).state.shapes.length === 0,
    "clones appeared with echo off");
  a(runEcho([[0,0],[50,0],[100,0]], { drew:false }).state.shapes.length === 0,
    "clones appeared before the drag was long enough to count");
});

t("the clones are a group, and each is a real separate shape", () => {
  const { state } = runEcho([[0,0],[50,0],[100,0]]);
  const grps = new Set(state.shapes.map(s => s.grp));
  a(grps.size === 1 && [...grps][0], `the fan is not one group: ${[...grps]}`);
  a(new Set(state.shapes.map(s => s.id)).size === state.shapes.length, "two clones share an id");
  a(state.shapes.every(s => s.id !== 0), "a clone kept the live shape's id");
});

t("the live shape joins its own fan on release", () => {
  has(/d\.s\.grp = d\.echoGrp;/, "the shape being drawn is left out of the group its echoes formed");
});

t("echo is held on the physical backquote key, not the shifted character", () => {
  // Shift already squares the box in this drag; binding echo to `~` would force
  // that constraint on every echoed fan.
  has(/if \(e\.code === "Backquote"\)\{ echoOn = true; return; \}/, "echo is not on Backquote");
  has(/function paramDrawKeysUp\(e\)\{ if \(e\.code === "Backquote"\) echoOn = false; \}/,
    "echo never turns off");
  has(/window\.addEventListener\("blur", \(\) => \{ echoOn = false; \}\)/,
    "echo stays latched if the window loses focus mid-press");
});

t("the count keys are in a NAMED capture listener", () => {
  /* Four suites find the main keydown handler by searching for the first
     anonymous arrow keydown registration. An unnamed one added above it gets
     lifted instead — which is exactly what happened when this was written. */
  has(/window\.addEventListener\("keydown", function paramDrawKeys\(e\)\{/,
    "the parametric key handler is anonymous and will be mistaken for the main one");
  const main = pro.indexOf('window.addEventListener("keydown", e => {');
  a(pro.indexOf("function eraserSizeCapture") < main,
    "something anonymous now sits above eraserSizeCapture — including in a COMMENT");
  const i = pro.indexOf("function paramDrawKeys(e){");
  const body = pro.slice(i, pro.indexOf("}, true);", i));
  a(/e\.stopPropagation\(\)/.test(body), "the arrow keys would also nudge the shape being drawn");
  a(/!\("turns" in p\) && !\("rows" in p\)/.test(body), "the arc has no counts and is not guarded");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

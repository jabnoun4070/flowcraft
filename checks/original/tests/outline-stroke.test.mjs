/* Outline Stroke, and lines as Shape Builder cutters.

   Both asked for from a browser: the Shape Builder refused a line and a circle
   with "select two or more overlapping shapes", and there was no way to get a
   RING out of a stroked circle — which is what you need before the builder can
   offer you the little regions where two rings cross.

   Geometry is grid-sampled. A ring is only a ring if the middle is empty, and
   a "does it have two subpaths" assertion would happily pass on a solid disc
   with a stray outline inside it. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const FCBool = win.FCBool;

const ctx = new Function("FCBool", [
  grab("offsetPolyXY"), grab("ringArea"), grab("ringCollapsed"), grab("offsetRebounded"),
  grab("islandInteriorPoint"), grab("faceInteriorPoint"), grab("distToPolyEdge"), grab("resolveInwardOffset"), grab("pointInPoly"), grab("polyArea"),
  "return { offsetPolyXY, ringArea, ringCollapsed };",
].join("\n"))(FCBool);

/* strokeOutlineRings needs the page's path plumbing, so give it a path shape
   directly and the two helpers it leans on. */
const outlineCtx = new Function("FCBool", [
  (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0], grab("strokeOutlineRings"), grab("capArc"), grab("capArcSteps"), grab("offsetPolyXY"), grab("subpathRing"), grab("pL2W"),
  grab("segCtrls"), grab("ringArea"), grab("ringCollapsed"), grab("offsetRebounded"),
  grab("islandInteriorPoint"), grab("faceInteriorPoint"), grab("distToPolyEdge"), grab("resolveInwardOffset"), grab("pointInPoly"), grab("polyArea"),
  "function toEditablePath(){ return null; }",       // only path shapes here
  "return strokeOutlineRings;",
].join("\n"))(FCBool);

const circleSub = (n = 64) => ({
  closed: true,
  pts: Array.from({ length: n }, (_, i) => {
    const th = i / n * Math.PI * 2;
    return { x: 0.5 + 0.5*Math.cos(th), y: 0.5 + 0.5*Math.sin(th) };
  }),
});
const pathShape = (subpaths, box) => ({ id:1, type:"path", rot:0, ...box, subpaths });
const inRings = (rings, x, y) => FCBool.pointInRings([x, y], rings);

t("a stroked circle outlines into a ring you can see through", () => {
  // The circle has r=100, so a 20px stroke fills the band from r=90 to r=110 —
  // half the width falls either side of the outline, not inside it.
  const s = pathShape([circleSub()], { x:0, y:0, w:200, h:200 });
  const rings = outlineCtx(s, 20);
  a(rings && rings.length === 2, `expected an outer and an inner ring, got ${rings && rings.length}`);
  a(inRings(rings, 100, 0), "the stroke band at the top isn't filled");
  a(inRings(rings, 0, 100), "the stroke band at the left isn't filled");
  a(!inRings(rings, 100, 100), "the middle is filled — this is a disc, not a ring");
  a(!inRings(rings, 100, 20), "the hole doesn't reach in far enough");
  a(!inRings(rings, 100, -20), "it spills outside the stroke");
});

t("the ring's width matches the stroke width all the way round", () => {
  const s = pathShape([circleSub()], { x:0, y:0, w:200, h:200 });
  const rings = outlineCtx(s, 20);
  for (let deg = 0; deg < 360; deg += 15){
    const th = deg * Math.PI/180, C = [100, 100];
    const at = r => inRings(rings, C[0] + r*Math.cos(th), C[1] + r*Math.sin(th));
    // Tolerances are loose enough for the flattening: a 64-gon's edges sit
    // just inside its vertices, so the band's edges wobble by a fraction of a
    // pixel. Tight analytic bounds here would be measuring the polygon, not
    // the outline — the trap that cost this project two debugging sessions.
    a(!at(86), `at ${deg}° the band starts too far in`);
    a(at(100), `at ${deg}° there's a gap in the band`);
    a(!at(114), `at ${deg}° the band runs past the stroke`);
  }
});

t("a stroke thicker than the shape gives a solid blob, not an inside-out hole", () => {
  // 40px circle with a 60px stroke: the inner offset turns itself inside out.
  const s = pathShape([circleSub()], { x:0, y:0, w:40, h:40 });
  const rings = outlineCtx(s, 60);
  a(rings.length === 1, `expected one solid ring, got ${rings.length} — the collapsed inner ring got through`);
  a(inRings(rings, 20, 20), "the middle should be solid when the stroke swallows the shape");
});

t("an outlined open stroke gets ROUND caps, like the renderer draws it", () => {
  /* `shapeMarkup`'s path branch emits `stroke-linecap="round"`, so an open path
     is drawn with round ends. Joining the two offsets straight across gives a
     BUTT cap, and outlining a line squared off both of its ends — visibly,
     because the piece beside it still had round ones. Reported from use. */
  const line = { id:1, type:"path", x:0, y:0, w:200, h:20, rot:0, strokeW:20,
    subpaths:[{ closed:false, pts:[{x:0,y:0.5,hi:null,ho:null},{x:1,y:0.5,hi:null,ho:null}] }] };
  const rings = outlineCtx(line, 20);
  a(rings && rings.length === 1, "no outline was produced");
  const R = rings[0];
  // A butt cap on a 200x20 bar has exactly four corners and nothing beyond
  // x=0..200. A round cap bulges half the width past each end.
  const xs = R.map(p => p[0]);
  a(Math.min(...xs) < -9, `the left end stops at ${Math.min(...xs)} — that is a butt cap`);
  a(Math.max(...xs) > 209, `the right end stops at ${Math.max(...xs)} — that is a butt cap`);
  // And it is a half-CIRCLE: every capping point sits ~hw from the endpoint.
  for (const p of R){
    if (p[0] > 0 && p[0] < 200) continue;
    const c = p[0] <= 0 ? [0,10] : [200,10];
    const r = Math.hypot(p[0]-c[0], p[1]-c[1]);
    a(Math.abs(r - 10) < 0.6, `a cap point sits ${r.toFixed(2)} from the end, not 10`);
  }
});

t("a cap bulges outward, never back over its own stroke", () => {
  // Both sweeps are exactly 180°, so the direction is genuinely ambiguous and
  // has to be resolved against the path. The wrong one folds the cap back and
  // eats a half-disc out of the end of the bar.
  for (const [x1,y1,x2,y2] of [[0,0.5,1,0.5],[1,0.5,0,0.5],[0,0,1,1],[1,1,0,0]]){
    const sh = { id:1, type:"path", x:0, y:0, w:200, h:200, rot:0, strokeW:20,
      subpaths:[{ closed:false, pts:[{x:x1,y:y1,hi:null,ho:null},{x:x2,y:y2,hi:null,ho:null}] }] };
    const R = outlineCtx(sh, 20)[0];
    const A = [x1*200, y1*200], B = [x2*200, y2*200];
    const len = Math.hypot(B[0]-A[0], B[1]-A[1]);
    const ux = (B[0]-A[0])/len, uy = (B[1]-A[1])/len;
    // Every point must be at least ~0 along the axis measured from A minus hw:
    // a folded cap would put points well INSIDE the bar past the endpoint.
    const proj = R.map(p => (p[0]-A[0])*ux + (p[1]-A[1])*uy);
    a(Math.min(...proj) < -9.4, `the start cap did not bulge out: ${Math.min(...proj).toFixed(2)}`);
    a(Math.max(...proj) > len + 9.4, `the end cap did not bulge out: ${Math.max(...proj).toFixed(2)}`);
  }
});

t("an open line outlines into a bar of the right size", () => {
  const line = { closed:false, pts:[{ x:0, y:0.5 }, { x:1, y:0.5 }] };
  const s = pathShape([line], { x:0, y:0, w:100, h:20 });
  const rings = outlineCtx(s, 8);
  a(rings.length === 1, `a line should outline into one ring, got ${rings.length}`);
  a(inRings(rings, 50, 10), "the middle of the bar isn't filled");
  a(inRings(rings, 2, 12), "the bar doesn't reach its ends");
  a(!inRings(rings, 50, 15), "the bar is thicker than the stroke");
  a(!inRings(rings, 50, 4.5), "the bar is thicker than the stroke on the other side");
  a(!inRings(rings, 105, 10), "the bar runs past the end of the line");
});

t("the miter is limited, so a sharp corner doesn't grow a spike", () => {
  // a 10° wedge: an unlimited miter puts the joint ~11x the offset out
  const P = [[0,0], [100,0], [100*Math.cos(0.175), 100*Math.sin(0.175)]];
  const off = ctx.offsetPolyXY(P, 6, true);
  for (const [x, y] of off){
    const d = Math.max(Math.hypot(x, y), Math.hypot(x-100, y));
    a(d < 160, `a joint flew out to ${d.toFixed(0)} from a 6px offset — that's a spike`);
  }
});

/* ---------- lines as cutters ---------- */

const ring = (cx, cy, r, n = 64) => Array.from({ length: n }, (_, i) => {
  const th = i / n * Math.PI * 2;
  return [cx + r*Math.cos(th), cy + r*Math.sin(th)];
});

t("a line across a circle divides it into two regions", () => {
  // THE BUG: usableRings skips a zero-area shape, so with a line and a circle
  // selected the builder said "select two or more overlapping shapes" — with
  // two shapes plainly selected on screen.
  const arr = FCBool.buildArrangement([ring(100, 100, 80)],
    { open: [[[-50, 100], [250, 100]]] });                    // a line right through the middle
  const bounded = arr.faces.filter(fc => fc.area > 1);
  a(bounded.length === 2, `expected 2 half-discs, got ${bounded.length}`);
  const [f1, f2] = bounded;
  a(Math.abs(f1.area - f2.area) < f1.area * 0.02, "the halves aren't equal — the cut isn't through the centre");
  const total = f1.area + f2.area;
  a(Math.abs(total - Math.PI*80*80) < Math.PI*80*80*0.02,
    `the halves add up to ${total.toFixed(0)}, not the circle's area`);
});

t("a line that stops short of the far edge doesn't divide anything", () => {
  // The stub inside the circle is a slit, not a cut: the disc is still one face.
  const arr = FCBool.buildArrangement([ring(100, 100, 80)], { open: [[[-50, 100], [90, 100]]] });
  const bounded = arr.faces.filter(fc => fc.area > 1);
  a(bounded.length === 1, `a half-cut shouldn't split the disc, got ${bounded.length} faces`);
});

t("open polylines are edges only — they never close themselves", () => {
  // Passed as a ring, an L-shaped polyline would be closed back on itself and
  // fence off a triangle nobody drew.
  const L = [[0, 0], [100, 0], [100, 100]];
  const asOpen = FCBool.buildArrangement([], { open: [L] });
  a(!asOpen.faces.some(fc => fc.area > 1), "an open polyline invented a region of its own");
  const asRing = FCBool.buildArrangement([L]);
  a(asRing.faces.some(fc => fc.area > 1), "the ring path should still close (this is the contrast case)");
});

t("two lines crossing a square give four quarters", () => {
  const sq = [[0,0], [100,0], [100,100], [0,100]];
  const arr = FCBool.buildArrangement([sq],
    { open: [[[-20, 50], [120, 50]], [[50, -20], [50, 120]]] });
  const bounded = arr.faces.filter(fc => fc.area > 1);
  a(bounded.length === 4, `expected 4 quarters, got ${bounded.length}`);
  for (const fc of bounded) a(Math.abs(fc.area - 2500) < 10, `a quarter came out at ${fc.area.toFixed(0)}, not 2500`);
});

t("the builder collects cutters and consumes them on commit", () => {
  const build = grab("sbBuild");
  a(/shapeOpenPolys\(ordered\[i\]\)/.test(build), "sbBuild doesn't look for open paths among the skipped shapes");
  a(/FCBool\.buildArrangement\(usable\.map\(u => u\.rings\)\.flat\(\), \{ open: cutPolys \}\)/.test(build),
    "the cutters aren't passed to the arrangement");
  a(/no area to build from — Outline stroke/.test(build),
    "a selection of nothing but lines is refused without naming Outline stroke as the fix");
  a(/const gone = new Set\(\[\.\.\.live\.slice\(1\), \.\.\.liveCuts\]\.map\(s => s\.id\)\);/.test(pro),
    "a cutter survives the build as a stray line on top of the pieces");
  a(/liveCuts\.length !== sbCutters\.length/.test(pro), "the cutters aren't checked for staleness");
});

t("outline stroke is reachable, and hands the stroke colour to the fill", () => {
  const body = grab("outlineStroke");
  a(/fill: s\.stroke, stroke:"none", strokeW:0/.test(body), "the outline doesn't take the stroke's colour");
  a(/s\.stroke = "none"; s\.strokeW = 0;/.test(body), "a filled shape keeps its stroke as well as the outline");
  a(/data-pathcmd="outline"/.test(pro), "there's no button for it");
  a(/b\.dataset\.pathcmd === "outline"\) outlineStroke\(shapes\)/.test(pro), "the button isn't wired");
  a(/meta && e\.altKey && e\.key\.toLowerCase\(\)==="o"/.test(pro), "Ctrl+Alt+O isn't bound");
});

t("the button is on the border panel, not behind a two-shape selection", () => {
  // Reported: unreachable with one shape selected. It sat in "Combine shapes",
  // which is gated on `shapes.length>=2` — so the one command you'd reach for
  // on a single stroked circle was the one you couldn't get to.
  const combine = pro.indexOf('if (combinable.length>=2){');
  a(combine > 0, "couldn't find the two-shape gate");
  const at = [...pro.matchAll(/data-pathcmd="outline"/g)].map(m => m.index);
  a(at.length === 2, `expected the button in the border panel and the line panel, found ${at.length}`);
  for (const i of at) a(i < combine, "an outline button is still inside the two-shape-only section");
  // one of them in Fill & border, one in the Line panel — a line has no
  // Fill & border section at all (showBody excludes it)
  const fill = pro.indexOf('<h4>Fill &amp; border</h4>'), line = pro.indexOf('<h4>Line</h4>');
  a(line < at[0] && at[0] < fill, "the line panel has no outline button");
  a(at[1] > fill, "the Fill & border panel has no outline button");
});

t("a Ctrl shortcut still fires with focus in a panel field", () => {
  // The other half of "I can't reach it": every shortcut was dropped whenever
  // focus sat in an INPUT — and touching the stroke width slider puts it
  // there. Bare keys must still belong to the field.
  const head = 'window.addEventListener("keydown", ';
  const start = pro.indexOf(head + "e => {");
  let arrow = null;
  for (let i = pro.indexOf("\n});", start); i > 0; i = pro.indexOf("\n});", i + 1)){
    const cand = pro.slice(start + head.length, i + 2);
    try { new Function(`return (${cand});`); arrow = cand; break; } catch { /* keep looking */ }
  }
  a(arrow, "couldn't lift the keydown handler");
  const fire = (init) => {
    const calls = [];
    const vars = { sel: new Set([7]), byId: id => ({ id, type:"path" }), state: { shapes: [] },
                   editorActive: null, pathEditId: null, spaceDown: false };
    const scope = new Proxy(vars, {
      has: () => true,
      get: (o, k) => k === Symbol.unscopables ? undefined
                   : (k in o ? o[k] : (...args) => calls.push(String(k))),
      set: (o, k, v) => { o[k] = v; return true; },
    });
    new Function("scope", `with(scope){ return (${arrow}); }`)(scope)({
      key:"", ctrlKey:false, metaKey:false, shiftKey:false, altKey:false,
      target:{ tagName:"INPUT" }, preventDefault(){}, ...init,
    });
    return calls;
  };
  a(fire({ key:"o", ctrlKey:true, altKey:true }).includes("outlineStroke"),
    "Ctrl+Alt+O is swallowed when focus is in a field");
  a(fire({ key:"8", ctrlKey:true }).includes("compoundPath"), "Ctrl+8 is swallowed too");
  a(!fire({ key:"m", shiftKey:true }).includes("setShapeBuilderMode"),
    "a bare Shift+M in a text field ran a canvas command instead of typing");
  a(!fire({ key:"z", ctrlKey:true }).includes("undo"),
    "Ctrl+Z in a field should undo the TYPING, not the document");
  a(!fire({ key:"a", ctrlKey:true }).includes("selectAll"),
    "Ctrl+A in a field should select its text");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

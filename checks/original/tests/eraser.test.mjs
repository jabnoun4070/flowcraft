/* Eraser (backlog 4.4).
 *
 * The backlog scoped this as "the knife plus a stroke-width buffer … falls out
 * of 4.3 almost free", and for a stroke-only path it genuinely does: the
 * eraser is knifeSplitShape with one extra argument. The tests for THAT half
 * are short, because 4.3's suite already proves the splitting.
 *
 * The filled half is where the work is, and where the reasoning is easy to get
 * backwards. applyKnife's area branch deliberately REFUSES the case where the
 * buffer lands wholly inside the shape — `real.length < 2`, on the grounds
 * that a cut which doesn't separate anything isn't a cut. Reuse that and a dab
 * in the middle of a disc does nothing at all, which is the single most
 * obvious thing an eraser is for. So the two tools cannot share the branch,
 * and the tests that matter most here are the two that pull in opposite
 * directions:
 *
 *   - a dab INSIDE a filled shape leaves ONE shape with a HOLE
 *   - a stripe ACROSS a filled shape leaves TWO shapes
 *
 * Nothing decides between them explicitly; the island grouping does it from
 * containment. A version that always split, or always compounded, passes half
 * of this file.
 *
 * The other quiet one is the BUFFER. The knife overshoots its ends by 8 world
 * units so a cut drawn to the edge still goes through. An eraser that inherits
 * that rubs out 8px of artwork past where the pointer stopped — invisible in a
 * screenshot, infuriating in use, and impossible to attribute to the buffer
 * unless something measures it.
 *
 * What this CANNOT cover: whether the brush ring under the cursor lines up
 * with what actually disappears.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps, m) => a(Math.abs(x - y) < eps, `${m} — got ${x}, wanted ${y}`);

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
/* Top-of-line search: `rdp`, `ghClip` and `polyBool` each have a second
   definition inside the inlined FCBool block, and a plain indexOf lifts the
   IIFE's copy instead of the page's. */
const grabTop = n => {
  const i = pro.indexOf(`\nfunction ${n}(`) + 1;
  a(i > 0, `${n} not found at the top level`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const winB = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);

let M = null;
const mod = () => M || (M = (() => {
  const DEPS = ["strokeBufferPoly","nonPathType","shapeRings","subpathRing","pL2W","segCtrls",
    "cubicAt","polyArea","pointInPoly","polyBool","ghClip","rdp","mergeStraddledCorners",
    "openEndHandles","ringsToPathShape","pathLocalBBox","refitPathBox","fxHasPattern",
    "combineRingSets","faceInteriorPoint","islandInteriorPoint","groupRingsIntoIslands",
    "strokeOnlyShape","knStyleOf","knSegInt","knSegs","knSegChord","knSplitSeg","knCross",
    "knSplitChain","knPieces","knAnchors","knRunLen","knRunMid","knSplitSubpath","knPathShape",
    "subpathClone","openSubpathClone","closedSubpathClone",
    "knifeSplitShape","makeShape","eraserHalfWidth","eraserBufferPoly","ringSetArea","applyEraser"];
  return new Function("FCBool", [
    ...DEPS.map(grabTop),
    `function toEditablePath(s, cloneOnly){ if (s.type === "path") return cloneOnly ? JSON.parse(JSON.stringify(s)) : s; throw new Error("toEditablePath reached"); }`,
    "let state = { nextId: 700, shapes: [] };",
    "let sel = new Set(), selConn = null, pathEditId = null;",
    "let eraserW = 16;",
    "const undoStack = [], redoStack = [], toasts = [];",
    "function updateHistBtns(){} function renderAll(){} function toast(m){ toasts.push(m); }",
    "return { applyEraser, strokeBufferPoly, eraserBufferPoly, eraserHalfWidth, pointInPoly,",
    "  polyArea, shapeRings, state, toasts, undoStack, get sel(){ return sel; },",
    "  setW(v){ eraserW = v; }, getW(){ return eraserW; } };",
  ].join("\n"))(winB.FCBool);
})());

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });

/* A filled 200x100 box at (100,50), as a path so toEditablePath is never
   needed. Its world extent is x 100..300, y 50..150. */
const filledBox = (id = 1) => ({
  id, type: "path", x: 100, y: 50, w: 200, h: 100, rot: 0,
  fill: "#2244FF", stroke: "none", strokeW: 0, dash: "solid", opacity: 1, shadow: false, text: "",
  subpaths: [{ closed: true, pts: [P(0,0), P(1,0), P(1,1), P(0,1)] }],
});
/* A horizontal stroke-only path across the same box, at y = 100. */
const strokeLine = (id = 1) => ({
  id, type: "path", x: 100, y: 50, w: 200, h: 100, rot: 0,
  fill: "none", stroke: "#3B4252", strokeW: 3, dash: "solid", opacity: 1, shadow: false, text: "",
  subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }],
});

const areaOf = m => m.state.shapes.reduce((acc, s) =>
  acc + (m.shapeRings(s) || []).reduce((b, r) => b + m.polyArea(r), 0), 0);
const reset = (m, ...shapes) => {
  m.state.shapes.length = 0; m.toasts.length = 0; m.undoStack.length = 0;
  /* sel HAS to be cleared here. applyEraser ends by rebinding sel to the
     pieces it made, and it filters its targets by `(!sel.size || sel.has(id))`
     — so a selection left over from the previous test silently excludes the
     next test's shape and the eraser appears to do nothing. This leak was
     invisible for as long as the filled branch was deleting every shape it
     touched: sel ended up empty, so a real bug was masking a harness bug. */
  m.sel.clear();
  m.state.shapes.push(...shapes);
};

/* ---------- the buffer ---------- */

t("the eraser's buffer does NOT overshoot the ends, the knife's does", () => {
  /* Through eraserBufferPoly, not through strokeBufferPoly's options. The
     first version called strokeBufferPoly directly with { extend: 0 } and so
     only proved the option existed — sabotaging the eraser back onto the
     knife's default broke nothing. The same gap 4.3's suite had: an engine
     tested in isolation says nothing about what the tool actually calls. */
  const m = mod();
  m.setW(2);                                   // half-width 1, to match the knife side
  const pts = [[0, 0], [100, 0]];
  const knife = m.strokeBufferPoly(pts, 1);
  const eraser = m.eraserBufferPoly(pts);
  const xs = poly => poly.map(q => q[0]);
  // The knife runs 8 units past each end on purpose: a cut drawn to the very
  // edge of a shape must still go through it.
  near(Math.min(...xs(knife)), -8, 1e-6, "the knife stopped overshooting — cuts to an edge will stop short");
  near(Math.max(...xs(knife)), 108, 1e-6, "the knife stopped overshooting");
  // The eraser must not: it removes what it covers. A round cap reaches
  // exactly the half-width past the end, and no further.
  near(Math.min(...xs(eraser)), -1, 0.01, "the eraser rubs out past where the drag began");
  near(Math.max(...xs(eraser)), 101, 0.01, "the eraser rubs out past where the drag ended");
  m.setW(16);
});

t("the eraser's cap is ROUND, and bulges away from the stroke", () => {
  const m = mod();
  m.setW(20);
  const poly = m.eraserBufferPoly([[0, 0], [100, 0]]);
  // Every cap point must sit on the circle of radius hw about its end point —
  // that is what makes the removed region match the round brush the cursor
  // draws. And a cap that swept the wrong way would fold back through the
  // band, putting points at x well inside 0..100 at |y| = hw.
  const beyond = poly.filter(q => q[0] > 100.001);
  a(beyond.length >= 8, `the far end has no round cap — ${beyond.length} points past it`);
  for (const q of beyond)
    near(Math.hypot(q[0] - 100, q[1]), 10, 0.01, "a cap point is not on the brush circle");
  const near0 = poly.filter(q => q[0] < -0.001);
  a(near0.length >= 8, "the near end has no round cap");
  m.setW(16);
});

t("the brush ring and the erased band are the same size", () => {
  // The cursor is hidden in eraser mode and eraserOverlay draws a ring in its
  // place. If the ring's radius and the buffer's half-width ever come from
  // different expressions, the tool rubs out something other than what it
  // shows, and there is no way to notice except by erasing the wrong thing.
  const m = mod();
  m.setW(40);
  near(m.eraserHalfWidth(), 20, 1e-9, "half-width is not half the width");
  const poly = m.eraserBufferPoly([[0, 0], [100, 0]]);
  const ys = poly.map(q => q[1]);
  near(Math.max(...ys), 20, 0.01, "the band is not as wide as the ring");
  const ring = pro.match(/function eraserOverlay\(\)\{[\s\S]*?\n\}/)[0];
  a(/r="\$\{hw\}"/.test(ring), "the ring's radius is not the buffer's half-width");
  a(/const hz = 1\/view\.z, hw = eraserHalfWidth\(\);/.test(ring),
    "the overlay computes its own half-width instead of asking for the one that will be used");
  m.setW(16);
});

/* ---------- filled shapes: the two cases that pull apart ---------- */

t("a dab INSIDE a filled shape leaves one shape with a hole", () => {
  /* THE CASE THE KNIFE REFUSES. applyKnife rejects a buffer that lands wholly
     inside a shape — `real.length < 2` — because that isn't a cut. For an
     eraser it is the main event. */
  const m = mod();
  m.setW(30);
  reset(m, filledBox());
  const before = Math.abs(areaOf(m));
  m.applyEraser([[195, 100], [205, 100]]);
  a(m.state.shapes.length === 1, `a dab should leave one shape, got ${m.state.shapes.length}`);
  const s = m.state.shapes[0];
  a(s.subpaths.length === 2, `expected an outer ring and a hole, got ${s.subpaths.length} subpaths`);
  const after = Math.abs(areaOf(m));
  a(after < before - 100, `the dab removed nothing: ${before.toFixed(0)} -> ${after.toFixed(0)}`);
  m.setW(16);
});

t("a stripe ACROSS a filled shape leaves two separate shapes", () => {
  const m = mod();
  m.setW(20);
  reset(m, filledBox());
  m.applyEraser([[200, 30], [200, 170]]);
  a(m.state.shapes.length === 2, `a stripe should leave two shapes, got ${m.state.shapes.length}`);
  for (const s of m.state.shapes)
    a(s.subpaths.length === 1, "a separated half came back carrying a hole");
  // Roughly the box minus a 20-wide stripe through a 100-tall box.
  near(Math.abs(areaOf(m)), 200*100 - 20*100, 400, "the wrong amount of area went");
  m.setW(16);
});

t("erasing everything removes the shape rather than leaving a husk", () => {
  const m = mod();
  m.setW(400);
  reset(m, filledBox());
  m.applyEraser([[100, 100], [300, 100]]);
  a(m.state.shapes.length === 0, `expected the shape gone, got ${m.state.shapes.length}`);
  a(/rubbed out completely/.test(m.toasts[m.toasts.length-1] || ""),
    `nothing said the shape had gone: "${m.toasts[m.toasts.length-1]}"`);
  m.setW(16);
});

t("the surviving piece keeps the shape's id, so connectors stay attached", () => {
  const m = mod();
  m.setW(20);
  reset(m, filledBox(55));
  m.applyEraser([[200, 30], [200, 170]]);
  a(m.state.shapes.some(s => s.id === 55), "the id was not inherited by any piece");
});

t("erasing carries group membership onto the pieces", () => {
  const m = mod();
  m.setW(20);
  const s = filledBox(); s.grp = "gE";
  reset(m, s);
  m.applyEraser([[200, 30], [200, 170]]);
  // The length check is not decoration: a `for` over an empty list asserts
  // nothing, and this test passed while the erase was deleting every shape.
  a(m.state.shapes.length === 2, `expected two pieces to check, got ${m.state.shapes.length}`);
  for (const ns of m.state.shapes) a(ns.grp === "gE", "a piece dropped out of its group");
});

/* ---------- stroke-only shapes: 4.3 with one argument ---------- */

t("erasing the middle of a stroke removes only the part under the brush", () => {
  const m = mod();
  m.setW(40);
  reset(m, strokeLine());
  m.applyEraser([[200, 100], [200, 100.01]]);
  a(m.state.shapes.length === 2, `expected the two surviving ends, got ${m.state.shapes.length}`);
  for (const s of m.state.shapes)
    for (const sp of s.subpaths) a(sp.closed === false, "a stroke came back sealed into an outline");
  // The line ran x 100..300. A 40-wide brush at x=200 takes 180..220, so the
  // survivors are 100..180 and 220..300 — 80 units each.
  const spans = m.state.shapes.map(s => s.w).sort((x, y) => x - y);
  near(spans[0], 80, 1.5, "the wrong length of stroke survived");
  near(spans[1], 80, 1.5, "the wrong length of stroke survived");
  // The stroke branch keeps its own selection bookkeeping, separate from the
  // filled branch's — so it needs asserting separately or only one of them is
  // covered.
  a(m.sel.size === 2, `expected both surviving ends selected, got ${m.sel.size}`);
  for (const s of m.state.shapes) a(m.sel.has(s.id), "a surviving end was left unselected");
  m.setW(16);
});

t("a stroke wholly under the brush disappears entirely", () => {
  const m = mod();
  m.setW(400);
  reset(m, strokeLine());
  m.applyEraser([[200, 100], [200, 100.01]]);
  a(m.state.shapes.length === 0, `expected the stroke gone, got ${m.state.shapes.length}`);
});

t("the eraser keeps the stroke's width profile on what survives", () => {
  const m = mod();
  m.setW(30);
  const s = strokeLine();
  s.widthProfile = { on: true, preset: "taper" };
  reset(m, s);
  m.applyEraser([[200, 100], [200, 100.01]]);
  a(m.state.shapes.length === 2, "the stroke was not erased through the middle");
  for (const ns of m.state.shapes)
    a(ns.widthProfile && ns.widthProfile.preset === "taper", "a surviving piece lost its profile");
  m.setW(16);
});

/* ---------- not doing anything is also an outcome ---------- */

/* A triangle fills only half its own box, so a dab in the box's top-left
   corner is a MISS the bbox pre-filter waves through. A filled rectangle can't
   express this case — it occupies its whole box — which is why the first
   version of the test below used a dab far outside and never reached the area
   check at all. */
const triangle = (id = 1) => ({
  id, type: "path", x: 100, y: 50, w: 200, h: 100, rot: 0,
  fill: "#2244FF", stroke: "none", strokeW: 0, dash: "solid", opacity: 1, shadow: false, text: "",
  subpaths: [{ closed: true, pts: [P(0,1), P(1,1), P(0.5,0)] }],
});

t("a dab inside the BOX but outside the SHAPE changes nothing", () => {
  const m = mod();
  m.setW(10);
  reset(m, triangle());
  const s0 = m.state.shapes[0];
  m.applyEraser([[108, 58], [112, 62]]);
  a(m.state.shapes.length === 1 && m.state.shapes[0] === s0,
    "a miss inside the bounding box replaced the shape with a copy of itself");
  a(m.undoStack.length === 0, "a miss inside the bounding box spent an undo step");
  m.setW(16);
});

t("a near miss leaves the canvas untouched and pushes no undo step", () => {
  /* The bbox pre-filter passes on any shape whose BOX the buffer's box
     overlaps, which is not the same as overlapping the shape. Without the area
     comparison, every near miss would replace the shape with an identical copy
     of itself and spend an undo step doing it. */
  const m = mod();
  m.setW(10);
  reset(m, filledBox());
  const s0 = m.state.shapes[0];
  m.applyEraser([[400, 400], [420, 400]]);
  a(m.state.shapes.length === 1 && m.state.shapes[0] === s0,
    "a miss replaced the shape with a copy of itself");
  a(m.undoStack.length === 0, "a miss pushed an undo step");
  a(/Nothing under the eraser/.test(m.toasts[m.toasts.length-1] || ""), "a miss did not say so");
  m.setW(16);
});

t("a real erase pushes exactly one undo step, taken BEFORE the change", () => {
  const m = mod();
  m.setW(20);
  reset(m, filledBox());
  m.applyEraser([[200, 30], [200, 170]]);
  a(m.undoStack.length === 1, `expected one undo step, got ${m.undoStack.length}`);
  const before = JSON.parse(m.undoStack[0]);
  a(before.shapes.length === 1 && before.shapes[0].subpaths[0].closed,
    "the snapshot was taken after the erase, so undo would not bring the shape back");
});

t("a locked shape is not erased", () => {
  const m = mod();
  m.setW(20);
  const s = filledBox(); s.locked = true;
  reset(m, s);
  m.applyEraser([[200, 30], [200, 170]]);
  a(m.state.shapes.length === 1 && m.state.shapes[0] === s, "a locked shape was erased");
});

t("with a selection, the eraser only touches what is selected", () => {
  const m = mod();
  m.setW(20);
  const keep = filledBox(1), hit = filledBox(2);
  reset(m, keep, hit);
  m.sel.add(2);
  m.applyEraser([[200, 30], [200, 170]]);
  a(m.state.shapes.includes(keep), "an unselected shape under the brush was erased anyway");
  a(!m.state.shapes.includes(hit), "the selected shape was not erased");
  m.sel.clear();
});

t("the pieces of an erase end up selected", () => {
  const m = mod();
  m.setW(20);
  reset(m, filledBox());
  m.applyEraser([[200, 30], [200, 170]]);
  a(m.sel.size === 2, `expected both pieces selected, got ${m.sel.size}`);
  for (const s of m.state.shapes) a(m.sel.has(s.id), "a piece was left unselected");
});

/* ---------- the mode plumbing ----------
   A new tool mode means touching four places, not one — missing any of them
   leaves two tools armed at once, which is only visible by arming them. */

t("every tool stands down when the eraser arms, and the eraser when they do", () => {
  const sets = {
    setKnifeMode: /function setKnifeMode\(on\)\{[\s\S]*?\n\}/,
    setPenMode: /function setPenMode\(on\)\{[\s\S]*?\n\}/,
    setShapeBuilderMode: /function setShapeBuilderMode\(on\)\{[\s\S]*?\n\}/,
    setHandMode: /function setHandMode\(on\)\{[\s\S]*?\n\}/,
  };
  for (const [n, re] of Object.entries(sets)){
    const body = pro.match(re);
    a(body, `${n} not found`);
    a(/setEraserMode\(false\)/.test(body[0]), `${n} leaves the eraser armed alongside it`);
  }
  const er = pro.match(/function setEraserMode\(on\)\{[\s\S]*?\n\}/);
  a(er, "setEraserMode not found");
  for (const other of ["setHandMode","setKnifeMode","setPenMode","setShapeBuilderMode"])
    a(new RegExp(`${other}\\(false\\)`).test(er[0]), `arming the eraser leaves ${other} armed`);
});

t("the eraser stands the selection chrome down", () => {
  // Handles and the link band would sit under the brush. Matched on the
  // eraserMode gate itself, not the whole condition, so the next tool to join
  // these three doesn't report itself as the eraser breaking.
  a(/for \(const id of \(\([^)]*eraserMode[^)]*\) \? \[\] : sel\)\)\{/.test(pro),
    "selection boxes and handles draw under the brush");
  a(/if \(sel\.size > 1 && [^)]*!eraserMode[^)]*\)\{/.test(pro), "the group scale box draws under the brush");
  a(/hs\.id !== pathEditId &&[^)]*!eraserMode/.test(pro), "hover ports and the link band draw under the brush");
});

t("Shift+E arms it, V stands it down, Esc leaves it", () => {
  a(/e\.shiftKey && e\.key\.toLowerCase\(\)==="e"\)\{ setEraserMode\(!eraserMode\)/.test(pro),
    "Shift+E doesn't arm the eraser");
  a(/toLowerCase\(\)==="v"\)\{[^}]*setEraserMode\(false\)/.test(pro), "V doesn't stand the eraser down");
  a(/if \(eraserMode\)\{[\s\S]{0,400}?setEraserMode\(false\);[^\n]*renderOverlay\(\); return;/.test(pro),
    "Escape doesn't leave the eraser");
  a(/\$\("#eraserBtn"\)\.onclick = \(\) => setEraserMode\(!eraserMode\)/.test(pro),
    "the toolbar button isn't wired");
});

t("an unshifted E does NOT arm the eraser", () => {
  /* Shift+H once fell through to the unshifted hand-tool branch and silently
     switched tools — "I pressed Shift+H and nothing happened". A shifted key
     must never mean the unshifted shortcut, and the reverse holds too. */
  a(!/!e\.shiftKey && e\.key\.toLowerCase\(\)==="e"/.test(pro),
    "a bare E arms the eraser, so it will fire while someone is reaching for something else");
});

t("the brush-size keys are in their OWN named capture listener", () => {
  /* [ and ] already mean z-order stepping and must keep meaning that outside
     the eraser. The guard cannot go in the main keydown handler: four suites
     lift that handler into fake scopes, one of which answers unknown names
     with something truthy, so an `eraserMode` read there would swallow every
     shortcut in the build. And the listener must be NAMED — those same suites
     find the main handler by searching for the first bare-arrow keydown
     listener, and an anonymous one added above it gets lifted instead. */
  const m = pro.match(/window\.addEventListener\("keydown", function eraserSizeCapture\(e\)\{[\s\S]*?\n\}, true\);/);
  a(m, "there is no named eraserSizeCapture capture listener");
  a(/if \(!eraserMode/.test(m[0]), "the brush-size keys fire when the eraser is not armed");
  a(/e\.stopPropagation\(\)/.test(m[0]), "the z-order shortcut still fires underneath");
  const main = pro.match(/window\.addEventListener\("keydown", e => \{/);
  a(main, "the main keydown handler is no longer a bare arrow — four other suites lift it by that shape");
  a(pro.indexOf('function eraserSizeCapture') < pro.indexOf('window.addEventListener("keydown", e => {'),
    "eraserSizeCapture sits below the main handler, so the z-order binding wins");
  a(!/if \(eraserMode\)[^\n]*zStep/.test(pro), "a state read was added to the main keydown handler after all");
});

/* ---------- a shape that is BOTH filled and open (the polar grid) ---------- */

/* Reported from a browser: erasing a polar grid, "some parts of it are not
   recognized". A polar grid is one shape carrying concentric rings (closed, so
   they hold the fill) AND radial spokes (open 2-point lines). `shapeRings`
   drops anything with no area, so the filled branch never saw the spokes: a dab
   that landed on a spoke between two rings said "nothing under the eraser".

   Swept across the real generator at the time, every dab on a spoke that fell
   between two rings missed, and every dab on a ring hit — which is exactly the
   pattern that reads as "some parts". */
const mixedGrid = (id = 1) => {
  const P2 = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
  const ring = (f) => ({ closed: true, pts: Array.from({ length: 32 }, (_, i) => {
    const th = i / 32 * Math.PI * 2;
    return P2(0.5 + Math.cos(th) * 0.5 * f, 0.5 + Math.sin(th) * 0.5 * f);
  }) });
  const spoke = (k, n) => { const th = k / n * Math.PI * 2;
    return { closed: false, pts: [P2(0.5, 0.5), P2(0.5 + Math.cos(th) * 0.5, 0.5 + Math.sin(th) * 0.5)] }; };
  return { id, type: "path", x: 0, y: 0, w: 200, h: 200, rot: 0,
    fill: "#2244FF", stroke: "#111", strokeW: 2, dash: "solid", opacity: 1, shadow: false, text: "",
    subpaths: [ring(1), ring(0.5), spoke(0, 4), spoke(1, 4), spoke(2, 4), spoke(3, 4)] };
};
const openSubs  = m => m.state.shapes.reduce((n, s) => n + (s.subpaths || []).filter(q => !q.closed).length, 0);
const closedSubs = m => m.state.shapes.reduce((n, s) => n + (s.subpaths || []).filter(q => q.closed).length, 0);

t("a dab on a spoke BETWEEN the rings is not a miss", () => {
  const m = mod();
  m.setW(10);
  /* INSIDE the inner ring, on the spoke running right from the centre. The
     band between the two rings is filled — even-odd makes the inner disc a
     hole — so this is the one place a spoke exists with no fill under it, and
     a build that cannot see open subpaths reports a miss here. */
  reset(m, mixedGrid());
  m.applyEraser([[125, 100], [125.01, 100]]);
  a(!/Nothing under the eraser/.test(m.toasts.join("|")),
    `the spoke was invisible to the eraser: "${m.toasts.join("|")}"`);
});

t("erasing a spoke leaves every ring alone", () => {
  /* The other half of the same change. Splitting the shape into halves and
     rebuilding only the half that was hit deletes the other one — and losing
     four rings to a dab on a spoke is a worse bug than the one being fixed. */
  const m = mod();
  m.setW(10);
  reset(m, mixedGrid());
  const before = areaOf(m);
  m.applyEraser([[125, 100], [125.01, 100]]);
  a(closedSubs(m) === 2, `expected both rings to survive, ${closedSubs(m)} left`);
  a(Math.abs(areaOf(m) - before) < 1, `ring area changed by ${(areaOf(m) - before).toFixed(2)}`);
  // and the spoke really was cut: 4 spokes in, one of them now in two pieces
  a(openSubs(m) > 4, `the spoke was not actually split (${openSubs(m)} open subpaths)`);
});

t("erasing the fill leaves every spoke alone", () => {
  const m = mod();
  m.setW(10);
  reset(m, mixedGrid());
  /* On the outer ring's band at 45°, away from any spoke — the spokes run at
     0/90/180/270, so this touches fill and nothing else. */
  const x = 100 + Math.cos(Math.PI / 4) * 100, y = 100 + Math.sin(Math.PI / 4) * 100;
  m.applyEraser([[x, y], [x + 0.01, y]]);
  a(!/Nothing under the eraser/.test(m.toasts.join("|")), "the fill was not hit at all");
  a(openSubs(m) === 4, `expected all 4 spokes carried over untouched, got ${openSubs(m)}`);
});

t("a dab on empty canvas inside the box is still a miss", () => {
  /* The guard against the opposite failure: routing every shape through the
     open-subpath splitter would report a hit for anything whose BOX the dab
     lands in. Dead centre of the inner ring is inside the box, on the fill's
     hole... and on four spoke ends, so this one is offset into a quadrant
     where there is genuinely nothing. */
  const m = mod();
  m.setW(6);
  reset(m, mixedGrid());
  const x = 100 + Math.cos(Math.PI / 4) * 30, y = 100 + Math.sin(Math.PI / 4) * 30;
  m.applyEraser([[x, y], [x + 0.01, y]]);
  a(/Nothing under the eraser/.test(m.toasts.join("|")),
    `a dab on empty space reported a hit: "${m.toasts.join("|")}"`);
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);

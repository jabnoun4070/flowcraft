/* Non-destructive knife on stroke-only paths (backlog 4.3).
 *
 * The claim being tested is NOT "the knife cuts". It is that cutting a stroke
 * does not degrade it: the pieces, laid end to end, are the SAME CURVE as the
 * path that was cut — same anchors, same handles, same corners — with two new
 * anchors at the cut and nothing else changed.
 *
 * That is why almost everything here is measured by sampling geometry rather
 * than by inspecting the structures that produce it. A cut that routed through
 * the old flatten-clip-refit pipeline would come back looking extremely close:
 * right number of pieces, right endpoints, plausible handles. It would fail
 * only on the sampled comparison, and only by a fraction of a pixel per
 * sample — so the tolerances here are tight ON PURPOSE. Loosening them to
 * "looks about right" would let the whole point of 4.3 through.
 *
 * The three things that fail quietly:
 *
 *   1. A STRAIGHT segment split by de Casteljau comes back collinear but with
 *      control points no longer sitting on the anchors. It renders identically
 *      and reads as a CURVE to the corner tool, the anchor editor and the box
 *      fitter forever after. Every cut would turn a polygon a little more into
 *      a bezier and nothing on screen would say so.
 *   2. A segment crossed TWICE needs its second parameter remapped into what
 *      is left after the first split. Raw t cuts in the wrong place, and only
 *      on double-crossed segments — a single-cut test never reaches it.
 *   3. A closed ring cut ONCE must give one piece, not zero. It is the ring
 *      re-opened at the cut, and "no pieces" reads on screen as the knife
 *      having done nothing.
 *
 * What this CANNOT cover: whether the knife feels precise under a pointer,
 * and whether a tapered stroke re-running its profile on each half (which it
 * does, deliberately — see knStyleOf) looks right or looks broken.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps, m) => a(Math.abs(x - y) < eps, `${m} — got ${x}, wanted ${y}`);

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const NAMES = ["strokeOnlyShape","knStyleOf","knSegInt","knSegs","knSegChord","knSplitSeg",
               "knCross","knSplitChain","knPieces","knAnchors","knRunLen","knRunMid",
               "knSplitSubpath","knPathShape","knifeSplitShape",
               "pL2W","segCtrls","cubicAt","nonPathType","fxHasPattern",
               "makeShape","refitPathBox","pathLocalBBox","pointInPoly","pW2L"];

const F = new Function("state", [
  ...NAMES.map(grab),
  // knifeSplitShape only reaches toEditablePath for a NON-path shape. Every
  // fixture here is built as a path directly, so this stub standing in for the
  // whole shape-to-path converter is also an assertion that it isn't called.
  `function toEditablePath(s, cloneOnly){ if (s.type === "path") return cloneOnly ? JSON.parse(JSON.stringify(s)) : s; throw new Error("toEditablePath reached"); }`,
  `return { ${NAMES.join(", ")}, toEditablePath };`,
].join("\n"))({ nextId: 500, shapes: [] });

/* ---------- fixtures ---------- */

/** A path shape whose local box is 0..1 over a w×h box at (x,y) — so local
    coordinates and world coordinates differ by a real transform, and anything
    that forgets to apply one is caught rather than accidentally right. */
const pathShape = (subpaths, o = {}) => ({
  id: o.id || 1, type: "path", x: o.x ?? 100, y: o.y ?? 50,
  w: o.w ?? 200, h: o.h ?? 100, rot: o.rot || 0,
  fill: o.fill ?? "none", stroke: o.stroke ?? "#3B4252", strokeW: o.strokeW ?? 2,
  dash: "solid", opacity: 1, text: "", subpaths,
  ...(o.extra || {}),
});
const P = (x, y, hi, ho, sm) => ({ x, y, hi: hi || null, ho: ho || null, sm: !!sm });

/* ---------- which shapes take the open-path route ---------- */

t("a stroke-only path is split, a filled one is not", () => {
  a(F.strokeOnlyShape(pathShape([], { fill: "none" })), "an unfilled stroked path should split");
  a(!F.strokeOnlyShape(pathShape([], { fill: "#FF0000" })), "a filled shape must keep the area operation");
  a(!F.strokeOnlyShape(pathShape([], { fill: "transparent" })) === false,
    "`transparent` is not a fill and should still split");
});

t("a gradient or pattern counts as a fill even though `fill` holds a colour", () => {
  a(!F.strokeOnlyShape(pathShape([], { fill: "none", extra: { fillType: "linear" } })),
    "a gradient-filled shape is visibly filled on screen and must not take the open-path route");
  a(!F.strokeOnlyShape(pathShape([], { fill: "none", extra: { pattern: { on: true } } })),
    "a pattern fill is a fill");
  a(F.strokeOnlyShape(pathShape([], { fill: "none", extra: { fillType: "solid" } })),
    "fillType solid over fill none is still unfilled");
});

t("no stroke, or no width, means there is nothing to split", () => {
  a(!F.strokeOnlyShape(pathShape([], { stroke: "none" })), "a shape with no stroke has no ink to cut");
  a(!F.strokeOnlyShape(pathShape([], { strokeW: 0 })), "a zero-width stroke draws nothing");
});

t("text and images are refused, not split", () => {
  a(!F.strokeOnlyShape({ type: "text", fill: "none", stroke: "#000", strokeW: 2 }), "text is not a path");
  a(!F.strokeOnlyShape({ type: "image", fill: "none", stroke: "#000", strokeW: 2 }), "an image is not a path");
});

/* ---------- the split itself is exact ---------- */

t("splitting a cubic gives two halves that ARE the original curve", () => {
  const seg = { p0:{x:0,y:0}, c1:{x:0,y:80}, c2:{x:100,y:80}, p3:{x:100,y:0}, line:false, sm0:false, sm1:false };
  const [L, R] = F.knSplitSeg(seg, 0.3);
  for (let k = 0; k <= 20; k++){
    const u = k/20;
    const want = F.cubicAt(seg.p0, seg.c1, seg.c2, seg.p3, u);
    const got = u <= 0.3 ? F.cubicAt(L.p0, L.c1, L.c2, L.p3, u/0.3)
                         : F.cubicAt(R.p0, R.c1, R.c2, R.p3, (u-0.3)/0.7);
    near(got.x, want.x, 1e-9, `x at t=${u}`);
    near(got.y, want.y, 1e-9, `y at t=${u}`);
  }
});

t("splitting a STRAIGHT segment leaves two straight segments, not two beziers", () => {
  const seg = { p0:{x:0,y:0}, c1:{x:0,y:0}, c2:{x:60,y:0}, p3:{x:60,y:0}, line:true, sm0:false, sm1:false };
  const [L, R] = F.knSplitSeg(seg, 0.25);
  a(L.line && R.line, "both halves must still be marked straight");
  near(L.p3.x, 15, 1e-9, "the split landed in the wrong place");
  // The convention segCtrls establishes for a straight run is c1===p0 and
  // c2===p3. de Casteljau on a line produces collinear-but-not-coincident
  // controls, which render the same and then read as a curve to everything
  // downstream.
  for (const [h, s] of [["left", L], ["right", R]]){
    near(s.c1.x, s.p0.x, 1e-9, `${h} half's c1 drifted off its anchor`);
    near(s.c1.y, s.p0.y, 1e-9, `${h} half's c1 drifted off its anchor`);
    near(s.c2.x, s.p3.x, 1e-9, `${h} half's c2 drifted off its anchor`);
    near(s.c2.y, s.p3.y, 1e-9, `${h} half's c2 drifted off its anchor`);
  }
});

t("a straight run comes back out of knAnchors with NO handles", () => {
  const seg = { p0:{x:0,y:0}, c1:{x:0,y:0}, c2:{x:60,y:0}, p3:{x:60,y:0}, line:true, sm0:false, sm1:false };
  const pts = F.knAnchors(F.knSplitSeg(seg, 0.5));
  a(pts.length === 3, `expected three anchors, got ${pts.length}`);
  for (const q of pts) a(!q.hi && !q.ho, "a straight run must not grow bezier handles at the cut");
});

/* ---------- finding the crossings ---------- */

t("a straight cut across a straight segment lands at the exact parameter", () => {
  const segs = F.knSegs(pathShape([]), { closed:false, pts:[P(0,0), P(1,0)] });
  // The shape's box is 200 wide at x=100, so the path runs world x 100..300 at y 50.
  const cuts = F.knCross(segs, [[150, 0], [150, 200]]);
  a(cuts.length === 1, `expected one crossing, got ${cuts.length}`);
  near(cuts[0].t, 0.25, 1e-12, "a line/line crossing should be exact, not sampled");
});

t("a cut that misses reports nothing", () => {
  const segs = F.knSegs(pathShape([]), { closed:false, pts:[P(0,0), P(1,0)] });
  a(F.knCross(segs, [[150, 100], [150, 300]]).length === 0, "a cut below the path crossed it");
  a(F.knCross(segs, [[400, 0], [400, 200]]).length === 0, "a cut past the end crossed it");
});

t("a cut VERTEX sitting on the path is one crossing, not two", () => {
  const segs = F.knSegs(pathShape([]), { closed:false, pts:[P(0,0), P(1,0)] });
  // The cut bends exactly on the path: both cut segments meet there, and both
  // report the same crossing. Two crossings at one point put a zero-length
  // piece between them.
  const cuts = F.knCross(segs, [[200, 0], [200, 50], [210, 100]]);
  a(cuts.length === 1, `a cut vertex on the path gave ${cuts.length} crossings`);
});

t("crossings on a curve land on the curve, and in order", () => {
  const sp = { closed:false, pts:[P(0,1, null, {x:0,y:-1.4}), P(1,1, {x:0,y:-1.4}, null)] };
  const host = pathShape([sp]);
  const segs = F.knSegs(host, sp);
  const cuts = F.knCross(segs, [[100, 80], [300, 80]]);
  a(cuts.length === 2, `a line through an arch should cross it twice, got ${cuts.length}`);
  a(cuts[0].t < cuts[1].t, "crossings came back out of order");
  for (const c of cuts){
    const q = F.cubicAt(segs[0].p0, segs[0].c1, segs[0].c2, segs[0].p3, c.t);
    near(q.y, 80, 0.05, "the reported crossing is not on the cut line");
  }
});

/* ---------- two cuts on one segment: the remap ---------- */

t("a segment crossed twice splits at BOTH the right places", () => {
  // One straight segment world x 100..300, cut at x=150 (t=0.25) and x=250
  // (t=0.75). The second split happens on what is left after the first, so its
  // parameter has to be remapped to (0.75-0.25)/(1-0.25) = 2/3. Feeding the raw
  // 0.75 in puts the second cut at x = 150 + 0.75*150 = 262.5.
  const sp = { closed:false, pts:[P(0,0), P(1,0)] };
  const host = pathShape([sp]);
  const segs = F.knSegs(host, sp);
  const cuts = F.knCross(segs, [[150, 0], [150, 200]]).concat(F.knCross(segs, [[250, 0], [250, 200]]));
  cuts.sort((x, y) => x.t - y.t);
  const { chain, breaks } = F.knSplitChain(segs, cuts);
  const runs = F.knPieces(chain, breaks, false);
  a(runs.length === 3, `two cuts on one segment should give three runs, got ${runs.length}`);
  near(runs[0].at(-1).p3.x, 150, 1e-6, "first cut is in the wrong place");
  near(runs[1].at(-1).p3.x, 250, 1e-6, "second cut is in the wrong place — the parameter was not remapped");
});

/* ---------- assembling the pieces ---------- */

t("an open path cut once gives two runs whose lengths add up to the original", () => {
  const sp = { closed:false, pts:[P(0,0), P(1,0)] };
  const host = pathShape([sp]);
  const segs = F.knSegs(host, sp);
  const whole = F.knRunLen(segs);
  const runs = F.knSplitSubpath(host, sp, [[160, 0], [160, 200]]);
  a(runs.length === 2, `expected two runs, got ${runs && runs.length}`);
  near(F.knRunLen(runs[0]) + F.knRunLen(runs[1]), whole, 1e-6, "the pieces do not add up to the whole");
  near(F.knRunLen(runs[0]), 60, 1e-6, "the first piece is the wrong length");
});

t("a CLOSED ring cut once opens into a single run, not into nothing", () => {
  const sp = { closed:true, pts:[P(0,0), P(1,0), P(1,1), P(0,1)] };
  const host = pathShape([sp]);
  const whole = F.knRunLen(F.knSegs(host, sp));
  // A short cut through the top edge only.
  const runs = F.knSplitSubpath(host, sp, [[150, 40], [150, 60]]);
  a(runs && runs.length === 1, `a ring crossed once should give one open arc, got ${runs && runs.length}`);
  near(F.knRunLen(runs[0]), whole, 1e-6, "the opened ring lost length");
});

t("a CLOSED ring cut across gives two runs that add up to the perimeter", () => {
  const sp = { closed:true, pts:[P(0,0), P(1,0), P(1,1), P(0,1)] };
  const host = pathShape([sp]);
  const whole = F.knRunLen(F.knSegs(host, sp));
  const runs = F.knSplitSubpath(host, sp, [[150, 20], [150, 200]]);
  a(runs.length === 2, `expected two runs, got ${runs.length}`);
  near(F.knRunLen(runs[0]) + F.knRunLen(runs[1]), whole, 1e-6, "the two arcs do not add up to the perimeter");
});

t("an open path only GRAZED is left alone", () => {
  const sp = { closed:false, pts:[P(0,0), P(1,0)] };
  const host = pathShape([sp]);
  // A cut that touches the very end of the path: the crossing lands on the end
  // anchor, so there is one piece and no cut.
  a(F.knSplitSubpath(host, sp, [[300, 0], [300, 200]]) == null, "a cut on the end anchor counted as a split");
});

/* ---------- the whole path survives the cut ---------- */

/** True distance from a point to a segment, by minimising over the parameter.
 *
 * The first version of this test compared against a fixed set of samples of
 * the original and took the nearest. That measures SAMPLE SPACING as much as
 * error: 61 samples along a 400px arch sit 7px apart, so a piece lying exactly
 * on the curve still reported up to 3.5px of "drift" and the test failed on
 * correct code. Minimise properly instead and the tolerance can be 1e-6, which
 * is an assertion about the geometry rather than about the sampling. */
const distToSeg = (pt, s) => {
  const at = u => s.line
    ? { x: s.p0.x + (s.p3.x-s.p0.x)*u, y: s.p0.y + (s.p3.y-s.p0.y)*u }
    : F.cubicAt(s.p0, s.c1, s.c2, s.p3, u);
  const d2 = u => { const q = at(u); return (q.x-pt.x)**2 + (q.y-pt.y)**2; };
  const N = 400;
  let bi = 0, bv = Infinity;
  for (let k = 0; k <= N; k++){ const v = d2(k/N); if (v < bv){ bv = v; bi = k; } }
  let lo = Math.max(0, (bi-1)/N), hi = Math.min(1, (bi+1)/N);
  for (let i = 0; i < 80; i++){
    const m1 = lo + (hi-lo)/3, m2 = hi - (hi-lo)/3;
    if (d2(m1) < d2(m2)) hi = m2; else lo = m1;
  }
  return Math.sqrt(d2((lo+hi)/2));
};

t("every point of every piece lies ON the original curve", () => {
  const sp = { closed:false, pts:[P(0,1, null, {x:0.1,y:-1.8}), P(1,1, {x:-0.1,y:-1.8}, null)] };
  const host = pathShape([sp]);
  const orig = F.knSegs(host, sp)[0];
  const runs = F.knSplitSubpath(host, sp, [[100, 70], [300, 70]]);
  a(runs && runs.length === 3, `a line through an arch should give three pieces, got ${runs && runs.length}`);
  let worst = 0;
  for (const r of runs) for (const s of r) for (let k = 0; k <= 60; k++){
    const q = s.line ? { x:s.p0.x + (s.p3.x-s.p0.x)*(k/60), y:s.p0.y + (s.p3.y-s.p0.y)*(k/60) }
                     : F.cubicAt(s.p0, s.c1, s.c2, s.p3, k/60);
    worst = Math.max(worst, distToSeg(q, orig));
  }
  // A flatten-clip-refit pipeline lands within a pixel or so and would sail
  // past any "looks about right" tolerance. Exact splitting lands on machine
  // epsilon, so demand that.
  a(worst < 1e-6, `a piece drifted ${worst.toFixed(6)}px off the original curve`);
});

t("the pieces cover the original with no gaps and no overlap", () => {
  const sp = { closed:false, pts:[P(0,1, null, {x:0.1,y:-1.8}), P(1,1, {x:-0.1,y:-1.8}, null)] };
  const host = pathShape([sp]);
  const orig = F.knSegs(host, sp)[0];
  const runs = F.knSplitSubpath(host, sp, [[100, 70], [300, 70]]);
  const ends = runs.map(r => F.knAnchors(r));
  near(ends[0][0].x, orig.p0.x, 1e-9, "the first piece does not start where the path started");
  near(ends[0][0].y, orig.p0.y, 1e-9, "the first piece does not start where the path started");
  const last = ends[ends.length-1];
  near(last[last.length-1].x, orig.p3.x, 1e-9, "the last piece does not end where the path ended");
  near(last[last.length-1].y, orig.p3.y, 1e-9, "the last piece does not end where the path ended");
  for (let i = 0; i + 1 < ends.length; i++){
    const e = ends[i][ends[i].length-1], s = ends[i+1][0];
    near(e.x, s.x, 1e-9, `piece ${i} ends where piece ${i+1} does not begin — the path has a gap`);
    near(e.y, s.y, 1e-9, `piece ${i} ends where piece ${i+1} does not begin — the path has a gap`);
  }
});

t("a cut does not add handles to corners it did not touch", () => {
  // A zig-zag of pure corners. Cutting it must leave every anchor a corner;
  // a flatten-and-refit pipeline would fit tangents onto all of them.
  const sp = { closed:false, pts:[P(0,0), P(0.25,1), P(0.5,0), P(0.75,1), P(1,0)] };
  const host = pathShape([sp]);
  const runs = F.knSplitSubpath(host, sp, [[100, 100], [300, 100]]);
  a(runs && runs.length > 1, "the zig-zag was not cut");
  for (const r of runs) for (const q of F.knAnchors(r))
    a(!q.hi && !q.ho, "an untouched corner grew a bezier handle");
});

t("a cut preserves the handles of the anchors it did not touch", () => {
  const sp = { closed:false, pts:[
    P(0, 0.5, null, { x:0.15, y:-0.4 }),
    P(0.5, 0.5, { x:-0.15, y:-0.4 }, { x:0.15, y:0.4 }, true),
    P(1, 0.5, { x:-0.15, y:0.4 }, null),
  ] };
  const host = pathShape([sp]);
  const runs = F.knSplitSubpath(host, sp, [[160, 0], [160, 200]]);
  a(runs && runs.length === 2, `expected two runs, got ${runs && runs.length}`);
  // The middle anchor is untouched by a cut in the first segment, so it must
  // arrive in the second piece with both of its handles and its smooth flag.
  const mid = F.knAnchors(runs[1]).find(q => Math.abs(q.x - 200) < 1e-6 && Math.abs(q.y - 100) < 1e-6);
  a(mid, "the untouched middle anchor is not in the second piece");
  a(mid.hi && mid.ho, "the untouched middle anchor lost a handle");
  a(mid.sm === true, "the untouched middle anchor lost its smooth flag");
  near(mid.ho.x, 0.15 * host.w, 1e-6, "the surviving handle changed length");
});

t("the two anchors AT the cut are corners with one handle each", () => {
  const sp = { closed:false, pts:[P(0,1, null, {x:0.1,y:-1.8}), P(1,1, {x:-0.1,y:-1.8}, null)] };
  const host = pathShape([sp]);
  const runs = F.knSplitSubpath(host, sp, [[100, 70], [300, 70]]);
  const first = F.knAnchors(runs[0]);
  const end = first[first.length - 1];
  a(!end.ho, "a piece's last anchor should have no outgoing handle — the path ends there");
  a(!!end.hi, "a piece's last anchor on a curve should keep its incoming handle");
  a(end.sm === false, "a path end cannot be smooth; it has nothing to be smooth against");
});

/* ---------- building the shapes ---------- */

t("every subpath of a knifed shape is OPEN", () => {
  const sp = { closed:true, pts:[P(0,0), P(1,0), P(1,1), P(0,1)] };
  const s = pathShape([sp]);
  const out = F.knifeSplitShape(s, [[150, 20], [150, 200]], null);
  a(out.length === 2, `expected two shapes, got ${out.length}`);
  for (const ns of out) for (const q of ns.subpaths)
    a(q.closed === false, "a knifed piece came back closed — the cut edge was sealed up");
});

t("the stroke, its width and its PROFILE ride along onto every piece", () => {
  const sp = { closed:false, pts:[P(0,0), P(1,0)] };
  const s = pathShape([sp], { stroke: "#E5484D", strokeW: 7,
    extra: { widthProfile: { on: true, preset: "taper" }, dash: "dashed" } });
  const out = F.knifeSplitShape(s, [[200, 0], [200, 200]], null);
  a(out.length === 2, `expected two pieces, got ${out.length}`);
  for (const ns of out){
    a(ns.stroke === "#E5484D", "the stroke colour was lost");
    a(ns.strokeW === 7, "the stroke width was lost");
    a(ns.dash === "dashed", "the dash was lost");
    a(ns.widthProfile && ns.widthProfile.preset === "taper", "the width profile was lost");
  }
  a(out[0].widthProfile !== out[1].widthProfile,
    "the pieces share one widthProfile object — editing either would change both");
});

t("group membership survives the cut", () => {
  const sp = { closed:false, pts:[P(0,0), P(1,0)] };
  const s = pathShape([sp], { extra: { grp: "g42" } });
  const out = F.knifeSplitShape(s, [[200, 0], [200, 200]], null);
  for (const ns of out) a(ns.grp === "g42", "a cut piece dropped out of its group");
});

t("the first piece keeps the shape's id, so connectors stay attached", () => {
  const sp = { closed:false, pts:[P(0,0), P(1,0)] };
  const s = pathShape([sp], { id: 77 });
  const out = F.knifeSplitShape(s, [[200, 0], [200, 200]], null);
  a(out[0].id === 77, `the id was not inherited — got ${out[0].id}`);
  a(out[1].id !== 77, "both pieces claim the same id");
});

t("subpaths the cut missed are NOT fragmented", () => {
  // Two separate strokes in one shape; the cut crosses only the first.
  const cutMe = { closed:false, pts:[P(0,0), P(1,0)] };
  const spare = { closed:true, pts:[P(0,0.8), P(0.3,0.8), P(0.3,1), P(0,1)] };
  const s = pathShape([cutMe, spare], { id: 9 });
  const out = F.knifeSplitShape(s, [[200, 0], [200, 60]], null);
  a(out.length === 3, `expected the remainder plus two pieces, got ${out.length}`);
  const rem = out.find(x => x.id === 9);
  a(rem, "the untouched subpath did not keep the shape's id");
  a(rem.subpaths.length === 1 && rem.subpaths[0].closed === true,
    "the untouched ring was opened or split");
});

t("a piece's box HUGS the curve — it contains it, and no more", () => {
  /* Two assertions in one place because they fail in opposite directions and
     each alone is satisfied by the wrong thing.

     CONTAINMENT is belt and braces: knPathShape's initial scan includes the
     handle endpoints, and a bezier lies inside the convex hull of its control
     points, so that box contains the curve by construction — and refitPathBox
     then samples the curve and arrives at a containing box too. Sabotage
     either one away and containment still holds. That is redundancy rather
     than a gap, and it is stated here rather than pinned, the same way
     penFinish's handle scan is.

     TIGHTNESS is what refitPathBox is actually for. Without it the box is the
     control-polygon hull — visibly larger than the artwork, so a cut arc gets
     a selection frame standing well off it on every side. */
  const sp = { closed:false, pts:[P(0,1, null, {x:0,y:-2}), P(1,1, {x:0,y:-2}, null)] };
  const host = pathShape([sp]);
  const runs = F.knSplitSubpath(host, sp, [[100, 20], [300, 20]]);
  a(runs && runs.length >= 2, "the arc was not cut");
  for (const r of runs){
    const ns = F.knPathShape([F.knAnchors(r)], {});
    if (!ns) continue;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    let u1 = Infinity, v1 = Infinity, u2 = -Infinity, v2 = -Infinity;
    for (const s0 of r) for (let k = 0; k <= 200; k++){
      const u = k/200;
      const q = s0.line ? { x:s0.p0.x + (s0.p3.x-s0.p0.x)*u, y:s0.p0.y + (s0.p3.y-s0.p0.y)*u }
                        : F.cubicAt(s0.p0, s0.c1, s0.c2, s0.p3, u);
      if (q.x<x1) x1=q.x; if (q.x>x2) x2=q.x; if (q.y<y1) y1=q.y; if (q.y>y2) y2=q.y;
      /* The SAME curve read in the piece's own frame. `refitPathBox` can now
         hand back an ORIENTED box, and `ns.x .. ns.x+ns.w` describes the box
         only while `rot` is zero — this arc's pieces come back turned, so the
         world reading called a correct box loose. `pW2L` is the page's own
         inverse of the transform the shape is drawn with, so 0..1 here means
         "flush with the frame" at any angle. */
      const L = F.pW2L(ns, q.x, q.y);
      if (L.x<u1) u1=L.x; if (L.x>u2) u2=L.x; if (L.y<v1) v1=L.y; if (L.y>v2) v2=L.y;
    }
    a(u1 > -0.6/ns.w && u2 < 1 + 0.6/ns.w && v1 > -0.6/ns.h && v2 < 1 + 0.6/ns.h,
      `the curve runs outside its own box: ${u1.toFixed(4)}..${u2.toFixed(4)} , ${v1.toFixed(4)}..${v2.toFixed(4)}`);
    // A degenerate axis is given a nominal 1px and refitPathBox declines to
    // touch it, so only measure an axis that has real extent.
    if (ns.w > 2){
      near(u1 * ns.w, 0, 1.0, "the box stands off the start of the artwork");
      near(u2 * ns.w, ns.w, 1.0, "the box stands off the end of the artwork");
    }
    if (ns.h > 2){
      near(v1 * ns.h, 0, 1.0, "the box stands off the top of the artwork");
      near(v2 * ns.h, ns.h, 1.0, "the box stands off the bottom of the artwork");
    }
  }
});

t("a knifed piece lands where the original was, not somewhere else", () => {
  // The whole shape is a transform away from its local coordinates, so a
  // piece built without applying it would still look correct in isolation and
  // sit in the wrong place on the canvas.
  const sp = { closed:false, pts:[P(0,0), P(1,0)] };
  const s = pathShape([sp], { x: 100, y: 50, w: 200, h: 100 });
  const out = F.knifeSplitShape(s, [[200, 0], [200, 200]], null);
  const left = out.find(ns => ns.x < 150);
  a(left, "no piece landed on the left half");
  near(left.x, 100, 0.01, "the left piece starts in the wrong place");
  near(left.x + left.w, 200, 0.01, "the left piece ends in the wrong place");
});

t("a ROTATED source is cut correctly, with the rotation baked in", () => {
  const sp = { closed:false, pts:[P(0,0.5), P(1,0.5)] };
  const s = pathShape([sp], { x: 100, y: 50, w: 200, h: 100, rot: 90 });
  // Rotated 90° about (200,100), the path runs vertically through x=200.
  const host = s;
  const segs = F.knSegs(host, sp);
  near(segs[0].p0.x, 200, 1e-6, "the rotation was not applied when reading the path");
  const out = F.knifeSplitShape(s, [[120, 100], [280, 100]], null);
  a(out.length === 2, `a horizontal cut across the rotated line should split it, got ${out.length}`);
  for (const ns of out) a((ns.rot || 0) === 0, "the piece kept a rotation as well as the baked geometry");
});

/* ---------- the guard the backlog told us to check first ---------- */

t("applyKnife accepts a TWO-point cut", () => {
  // A straight cut — click-click, or Shift+drag — produces exactly two points.
  // This guard once read `< 3`, so every straight cut returned before even the
  // "didn't cross anything" toast and the tool looked completely dead.
  const body = grab("applyKnife");
  a(/strokePts\.length < 2/.test(body), "the two-point guard is gone or has drifted back to < 3");
  a(!/strokePts\.length < 3/.test(body), "the `< 3` guard is back — every straight cut is dead again");
});

/* ---------- interaction with the area operation ---------- */

t("a filled shape does not reach the open-path splitter", () => {
  const sp = { closed:true, pts:[P(0,0), P(1,0), P(1,1), P(0,1)] };
  a(!F.strokeOnlyShape(pathShape([sp], { fill: "#2244FF" })),
    "a filled rectangle would have been split into open arcs instead of two halves");
});

/* ================================================================
   The wiring — applyKnife itself, not the engine underneath it
   ================================================================

   Everything above calls knifeSplitShape directly. That is a real gap and the
   sabotage pass found it: replacing applyKnife's `if (strokeOnlyShape(s))`
   with `if (false)` — disconnecting 4.3 from the knife tool entirely — broke
   nothing at all. A perfectly tested engine that is not plugged in is the same
   feature as no engine.

   So this section runs applyKnife over a fake canvas. The page-level lifts use
   a top-of-line search: `rdp`, `ghClip` and `polyBool` all have a second
   definition inside the inlined FCBool block, and a plain indexOf picks up the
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

let AK = null;
const knifeMod = () => AK || (AK = (() => {
  const DEPS = ["strokeBufferPoly","nonPathType","shapeRings","subpathRing","pL2W","segCtrls",
    "cubicAt","polyArea","pointInPoly","polyBool","ghClip","rdp","mergeStraddledCorners",
    "openEndHandles","ringsToPathShape","pathLocalBBox","refitPathBox","fxHasPattern",
    "strokeOnlyShape","knStyleOf","knSegInt","knSegs","knSegChord","knSplitSeg","knCross",
    "knSplitChain","knPieces","knAnchors","knRunLen","knRunMid","knSplitSubpath","knPathShape",
    // The area cut now runs over the whole COMPOUND region and regroups the
    // result into pieces with their holes, so it needs the arrangement-based
    // combiner the booleans use rather than a single pairwise subtract.
    "combineRingSets","ringsToPieces","faceInteriorPoint","islandInteriorPoint","distToPolyEdge",
    "cornersAt","cornersEnsure","cornerSubs","cornerFocusSub","cornerFocusList",
    "pathCornerSub","pathCornerOK","shapeHasCorners","cornerTangents",
    "knifeSplitShape","makeShape","applyKnife"];
  return new Function("FCBool", [
    ...DEPS.map(grabTop),
    `function toEditablePath(s, cloneOnly){ if (s.type === "path") return cloneOnly ? JSON.parse(JSON.stringify(s)) : s; throw new Error("toEditablePath reached"); }`,
    "let state = { nextId: 900, shapes: [] };",
    "let sel = new Set(), selConn = null, pathEditId = null;",
    "const undoStack = [], redoStack = [], toasts = [];",
    "function updateHistBtns(){} function renderAll(){} function toast(m){ toasts.push(m); }",
    // `shapeHasCorners` checks the built-in cornerable types first; everything
    // the knife emits is a path, so the list only has to exist.
    "const CORNERABLE_TYPES = [\"rect\",\"square\",\"diamond\",\"triangle\",\"pentagon\",\"hexagon\",\"octagon\",\"star\",\"cross\"];",
    // `polyArea` and `shapeRings` are exported so the ring tests can measure
    // the pieces rather than count them.
    "return { applyKnife, state, toasts, undoStack, polyArea, shapeRings, shapeHasCorners, cornerTangents, pathCornerSub, pathCornerOK, ringsToPieces, get sel(){ return sel; } };",
  ].join("\n"))(winB.FCBool);
})());

const strokeLine = (id) => ({
  id, type: "path", x: 100, y: 50, w: 200, h: 100, rot: 0,
  fill: "none", stroke: "#3B4252", strokeW: 3, dash: "solid", opacity: 1, shadow: false, text: "",
  subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }],
});
const filledBox = (id) => ({
  id, type: "path", x: 100, y: 50, w: 200, h: 100, rot: 0,
  fill: "#2244FF", stroke: "none", strokeW: 0, dash: "solid", opacity: 1, shadow: false, text: "",
  subpaths: [{ closed: true, pts: [P(0,0), P(1,0), P(1,1), P(0,1)] }],
});

t("applyKnife routes a stroke-only shape to the open-path splitter", () => {
  const m = knifeMod();
  m.state.shapes.length = 0;
  m.state.shapes.push(strokeLine(1));
  m.applyKnife([[200, 40], [200, 160]]);
  a(m.state.shapes.length === 2, `expected two shapes on the canvas, got ${m.state.shapes.length}`);
  for (const s of m.state.shapes){
    a(s.type === "path", "a piece is not a path");
    for (const sp of s.subpaths)
      a(sp.closed === false,
        "the knife sealed the stroke into a closed outline — the area branch ran on a shape with no area");
  }
});

t("applyKnife says what it did, and says it differently for a split", () => {
  const m = knifeMod();
  m.state.shapes.length = 0; m.toasts.length = 0;
  m.state.shapes.push(strokeLine(1));
  m.applyKnife([[200, 40], [200, 160]]);
  const last = m.toasts[m.toasts.length - 1] || "";
  a(/open path/.test(last), `the split reported itself as a slice: "${last}"`);
  a(/2/.test(last), `the piece count is missing from "${last}"`);
});

t("applyKnife still does the AREA operation on a filled shape", () => {
  // The other half of the routing. A filled box cut across gives two CLOSED
  // halves, and their areas add up to the original.
  const m = knifeMod();
  m.state.shapes.length = 0;
  m.state.shapes.push(filledBox(1));
  m.applyKnife([[200, 20], [200, 180]]);
  a(m.state.shapes.length === 2, `expected two halves, got ${m.state.shapes.length}`);
  for (const s of m.state.shapes)
    a(s.subpaths.every(sp => sp.closed), "a filled shape came back as an open path");
});

/* A ring (donut): outer square with a reversed inner square as its hole. */
const ringShape = (id, hole) => ({
  id, type:"path", x:0, y:0, w:400, h:200, rot:0,
  fill:"#111", stroke:"none", strokeW:0, opacity:1,
  subpaths:[
    { closed:true, pts:[[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>({x,y,hi:null,ho:null})) },
    { closed:true, pts:hole.slice().reverse().map(([x,y])=>({x,y,hi:null,ho:null})) },
  ],
});

t("cutting a RING gives two ring halves, not two filled discs", () => {
  /* Reported from use with a screenshot: a ring cut across came back as two
     solid half-discs. The cut kept only the LARGEST ring and threw the rest
     away, so the inner circle that made it a ring was discarded before the
     subtraction ever happened. */
  const m = knifeMod();
  m.state.shapes.length = 0;
  m.state.shapes.push(ringShape(1, [[0.25,0.3],[0.75,0.3],[0.75,0.7],[0.25,0.7]]));
  m.applyKnife([[200, -20], [200, 220]]);
  a(m.state.shapes.length === 2, `expected two halves, got ${m.state.shapes.length}`);
  /* Measured against the SAME cut on the SAME outer shape with its hole
     removed, so the only difference between the two runs is the hole. A magic
     threshold only encoded my own arithmetic, which I got wrong twice.

     Both areas are read BEFORE the second run: `knifeMod()` is memoised, so
     every caller shares one `state` — comparing "after" against "after" made
     the two numbers identical and looked like the fix had not worked. */
  const hollow = m.state.shapes.map(s => Math.abs(m.polyArea(m.shapeRings(s)[0])));

  const solid = knifeMod();
  solid.state.shapes.length = 0;
  const plain = ringShape(1, [[0.25,0.3],[0.75,0.3],[0.75,0.7],[0.25,0.7]]);
  plain.subpaths = [plain.subpaths[0]];
  solid.state.shapes.push(plain);
  solid.applyKnife([[200, -20], [200, 220]]);
  const solidHalf = Math.abs(solid.polyArea(solid.shapeRings(solid.state.shapes[0])[0]));

  for (const area of hollow){
    a(area < solidHalf * 0.92,
      `a half came back solid: ${Math.round(area)} against a solid half of ${Math.round(solidHalf)}`);
    a(area > solidHalf * 0.4, `a half lost far more than its hole: ${Math.round(area)}`);
  }
});

t("a hole the cut misses stays on the piece it landed in", () => {
  // The cut can leave a hole on one side, on both, or on neither, so the holes
  // have to be re-attached per piece rather than assumed away.
  const m = knifeMod();
  m.state.shapes.length = 0;
  m.state.shapes.push(ringShape(1, [[0.1,0.4],[0.3,0.4],[0.3,0.7],[0.1,0.7]]));
  m.applyKnife([[200, -20], [200, 220]]);
  a(m.state.shapes.length === 2, `expected two pieces, got ${m.state.shapes.length}`);
  const counts = m.state.shapes.map(s => s.subpaths.length).sort();
  a(counts[0] === 1 && counts[1] === 2,
    `expected one piece with a hole and one without, got subpath counts ${counts}`);
});

t("a cut circle's corners ARE roundable — the case B2.4 was about", () => {
  /* Reported from use: the knife's output "isn't treated as a basic shape".
     A cut circle has two visible right-angle corners where the cut meets the
     arc, and the corner tool used to reject both — rounding required a
     straight run on each side to trim back along, and an arc has none. So the
     tool refused precisely the corners the knife had just made.

     The trim is measured along ARC LENGTH now, which is defined on a curve
     too, so the only question left is whether the path actually turns. */
  const K = 0.5522847498307936;
  const circ = { id:1, type:"path", x:0, y:0, w:200, h:200, rot:0,
    fill:"#111", stroke:"none", strokeW:0, opacity:1,
    subpaths:[{ closed:true, pts:[
      { x:0.5, y:0,   hi:{x:-K/2,y:0}, ho:{x:K/2,y:0} },
      { x:1,   y:0.5, hi:{x:0,y:-K/2}, ho:{x:0,y:K/2} },
      { x:0.5, y:1,   hi:{x:K/2,y:0},  ho:{x:-K/2,y:0} },
      { x:0,   y:0.5, hi:{x:0,y:K/2},  ho:{x:0,y:-K/2} }] }] };
  const m = knifeMod();
  m.state.shapes.length = 0;
  m.state.shapes.push(circ);
  m.applyKnife([[100, -20], [100, 220]]);
  a(m.state.shapes.length === 2, `expected two halves, got ${m.state.shapes.length}`);
  for (const s of m.state.shapes){
    a(m.shapeHasCorners(s) === true,
      "a cut arc still reports no roundable corners — the user is told the tool can't do it");
    // exactly TWO: the pair where the straight cut meets the arc, and no more.
    // A rule that accepted every anchor would also pass "has corners".
    const sp = s.subpaths[m.pathCornerSub(s)];
    const n = sp.pts.filter((_, i) => m.pathCornerOK(sp, i)).length;
    a(n === 2, `expected 2 corners on a cut half-disc, got ${n}`);
  }

  // An UNCUT circle is still smooth all the way round — relaxing the rule must
  // not turn every curve anchor into a corner.
  a(m.shapeHasCorners(circ) === false, "a plain circle sprouted corners");

  // And a cut rectangle is unchanged: four corners, as it always had.
  m.state.shapes.length = 0;
  m.state.shapes.push(filledBox(1));
  m.applyKnife([[200, -20], [200, 220]]);
  for (const s of m.state.shapes) a(m.shapeHasCorners(s) === true, "a cut rectangle lost its corners");
});

t("a hole inside a hole goes to the SMALLEST piece that contains it", () => {
  /* `ringsToPieces` assigns each hole to the smallest containing outer ring.
     With one level of nesting the smallest and the largest are the same ring,
     so a fixture has to nest twice before the rule is measurable at all — and
     a sabotage taking the largest walked through the single-level tests. */
  const m = knifeMod();
  const sq = (x1,y1,x2,y2,rev) => {
    const r = [[x1,y1],[x2,y1],[x2,y2],[x1,y2]];
    return rev ? r.reverse() : r;
  };
  //  outer 0..400   >  hole 50..350  >  island 100..300  >  pocket 150..250
  const pieces = m.ringsToPieces([
    sq(0,0,400,400), sq(50,50,350,350,true), sq(100,100,300,300), sq(150,150,250,250,true),
  ]);
  a(pieces.length === 2, `expected two outer rings, got ${pieces.length}`);
  const byArea = pieces.slice().sort((p,q) =>
    Math.abs(m.polyArea(q[0])) - Math.abs(m.polyArea(p[0])));
  a(byArea[0].length === 2, "the big outer ring did not get its own hole");
  a(byArea[1].length === 2, "the inner island's pocket was handed to the outer ring instead");
  const innerHole = byArea[1][1];
  const xs = innerHole.map(pt => pt[0]);
  a(Math.min(...xs) === 150 && Math.max(...xs) === 250,
    `the island got the wrong hole: x ${Math.min(...xs)}..${Math.max(...xs)}`);
});

t("applyKnife pushes exactly one undo step for a cut", () => {
  const m = knifeMod();
  m.state.shapes.length = 0; m.undoStack.length = 0;
  m.state.shapes.push(strokeLine(1));
  m.applyKnife([[200, 40], [200, 160]]);
  a(m.undoStack.length === 1, `expected one undo step, got ${m.undoStack.length}`);
  const before = JSON.parse(m.undoStack[0]);
  a(before.shapes.length === 1, "the snapshot was taken after the cut, so undo would not restore the path");
});

t("a cut that misses leaves the canvas alone and says so", () => {
  const m = knifeMod();
  m.state.shapes.length = 0; m.toasts.length = 0; m.undoStack.length = 0;
  m.state.shapes.push(strokeLine(1));
  m.applyKnife([[200, 200], [200, 300]]);
  a(m.state.shapes.length === 1, "a missed cut changed the canvas");
  a(m.undoStack.length === 0, "a missed cut pushed an undo step");
  a(/didn't cross/.test(m.toasts[m.toasts.length - 1] || ""), "a missed cut did not say it missed");
});

t("the pieces of a cut end up SELECTED", () => {
  const m = knifeMod();
  m.state.shapes.length = 0;
  m.state.shapes.push(strokeLine(1));
  m.applyKnife([[200, 40], [200, 160]]);
  a(m.sel.size === 2, `expected both pieces selected, got ${m.sel.size}`);
  for (const s of m.state.shapes) a(m.sel.has(s.id), "a piece was left unselected");
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);

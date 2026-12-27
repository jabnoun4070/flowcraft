/* Exact-numeric Rotate / Reflect / Scale about a chosen origin — Tier 1 item 6.
 *
 * THE CLAIM. Typing a number does the same thing as dragging, EXACTLY, and does
 * it about an origin you choose rather than about the selection centre.
 * "Exactly" is the whole point of a numeric transform and it is the only part a
 * test can see: a handle drag that is a degree out looks fine, and a typed 15
 * that is a degree out is a bug. So the headline assertion here is that
 * twenty-four 15-degree rotations return every corner to where it started — an
 * accumulation test, which is the one thing that catches per-step rounding.
 * `gscale` rounds x and y to integers on every drag frame, and that is right for
 * a drag and wrong for this.
 *
 * HOW IT IS MEASURED. Every assertion samples the shape's own local box through
 * the SAME transform the renderer applies — flip, then translate, then rotate
 * about the centre — and compares world points. Comparing `rot` and `flipH`
 * instead would pin one REPRESENTATION of a transform when several are equal:
 * reflecting about a vertical axis can be written as flipH with rot -> -rot, or
 * as flipV with rot -> 180 - rot, and those are the same picture. `at()` below
 * is that forward map, and it has a companion that demands it call a broken
 * transform broken (rule 59).
 *
 * WHAT IS PINNED, so changing it means re-anchoring tests:
 *
 *   1. Reflection about an arbitrary axis is built on the identity the existing
 *      mirror already uses. `flipSelection` says: mirror . rotate(t) =
 *      rotate(-t) . mirror, verified to 1e-9. The general case is the same
 *      algebra one step further — M(theta) = R(2*theta) . M(0), so
 *      M(theta) . R(a) = R(2*theta - a) . M(0). One engine, and reflecting
 *      about a horizontal axis must come out IDENTICAL to Shift+V (rule 61).
 *   2. Scale scales what the DRAG HANDLE scales: strokeW, fontSize, cr,
 *      corners, radius. Not a preference — `gscale` already does it, and a
 *      typed 200% that disagreed with a dragged 200% would be the worse bug.
 *      Illustrator's "Scale Strokes & Effects" checkbox is deliberately NOT
 *      offered, because it would create a behaviour the handle does not have.
 *   3. Non-uniform scale applies in each shape's OWN frame. A rotated shape
 *      scaled non-uniformly in WORLD axes is a shear, and this shape model has
 *      no shear to store it in. Stated as a limit rather than hidden: uniform
 *      is exact at every rotation, non-uniform is exact only at rot 0, and the
 *      tests below say which is which.
 *   4. Nothing is rounded. Twenty-four 15s must come home.
 *
 * WHAT THIS CANNOT COVER: the dialog. Its bindings are pinned by BOUNDED source
 * matches at the bottom, which prove the wiring EXISTS and not that it runs
 * (rule 7). Said again at the assertion.
 *
 * No async tests in this file, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=... node ...
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps, m) => a(Math.abs(x - y) < eps, `${m} — got ${x}, wanted ${y}`);

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  let i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) i = pro.indexOf(`\nasync function ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const NAMES = ["tfOriginPoint","tfRotateOne","tfReflectOne","tfScaleOne","transformExact",
               "scaleStrokesOn","setScaleStrokes",
               "flipSelection","shapesBBox","shapeCorners","snap9Axis","scaleCornerRadii",
               "nonPathType","makeShape"];

const mkState = () => ({ nextId: 700, shapes: [], conns: [] });

const lift = (state, storageThrows) => {
  const said = [];
  const body = [
    "let sel = new Set(), selConn = null, pathEditId = null, hist = 0;",
    (/const SCALE_STROKES_KEY = "[^"]*";/.exec(pro) || ['const SCALE_STROKES_KEY = "x";'])[0],
    (/let scaleStrokes = \w+;/.exec(pro) || ["let scaleStrokes = true;"])[0],
    (/try \{ scaleStrokes = localStorage[^\n]*\n/.exec(pro) || ["\n"])[0],
    storageThrows
      ? "const localStorage = { get getItem(){ throw new Error('denied'); }, setItem(){ throw new Error('denied'); } };"
      : "const localStorage = { getItem: () => null, setItem(){} };",
    "const $ = () => null;",
    "function pushHistory(){ hist++; }",
    "function renderAll(){} function renderFormat(){}",
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "function toast(m){ said.push(m); }",
    ...NAMES.map(grab),
    `return { ${NAMES.join(", ")}, said, setSel: v => { sel = v; }, getSel: () => sel,
       getHist: () => hist };`,
  ].join("\n");
  return new Function("state", "said", body)(state, said);
};

/* ---------- the measure ----------
   The renderer's own order: flip inside the local box, translate to world, then
   rotate about the box centre. Anything that compares `rot` or `flipH` instead
   pins one spelling of a transform when several spell the same picture. */
const at = (s, lx, ly) => {
  const X = s.flipH ? s.w - lx : lx, Y = s.flipV ? s.h - ly : ly;
  const cx = s.x + s.w / 2, cy = s.y + s.h / 2, ang = (s.rot || 0) * Math.PI / 180;
  const dx = (s.x + X) - cx, dy = (s.y + Y) - cy;
  return { x: cx + dx * Math.cos(ang) - dy * Math.sin(ang),
           y: cy + dx * Math.sin(ang) + dy * Math.cos(ang) };
};
/* Awkward, off-centre, non-symmetric probes: a probe at the centre is invariant
   under half the transforms here and would report success for all of them. */
const PROBES = [[0, 0], [1, 0], [1, 1], [0, 1], [0.23, 0.71], [0.87, 0.19]];
const probesOf = s => PROBES.map(([u, v]) => at(s, u * s.w, v * s.h));
/* Worst corner-to-corner error between a shape's probes and a list of expected
   world points. */
const worst = (s, want) => {
  const got = probesOf(s);
  let m = 0;
  for (let i = 0; i < got.length; i++)
    m = Math.max(m, Math.hypot(got[i].x - want[i].x, got[i].y - want[i].y));
  return m;
};
const R = (P, O, deg) => {
  const ang = deg * Math.PI / 180, dx = P.x - O.x, dy = P.y - O.y;
  return { x: O.x + dx * Math.cos(ang) - dy * Math.sin(ang),
           y: O.y + dx * Math.sin(ang) + dy * Math.cos(ang) };
};
/* Reflection about the line through O at `deg` — M(theta) = R(2 theta) . M(0),
   written out longhand so it is an INDEPENDENT statement of the identity the
   code is built on rather than a second call to it (rule 28). */
const M = (P, O, deg) => {
  const ang = 2 * deg * Math.PI / 180, dx = P.x - O.x, dy = P.y - O.y;
  return { x: O.x + dx * Math.cos(ang) + dy * Math.sin(ang),
           y: O.y + dx * Math.sin(ang) - dy * Math.cos(ang) };
};
const S = (P, O, sx, sy) => ({ x: O.x + (P.x - O.x) * sx, y: O.y + (P.y - O.y) * sy });

const shp = (o = {}) => ({
  id: o.id || 1, type: o.type || "rect", x: o.x ?? 137, y: o.y ?? 89,
  w: o.w ?? 211, h: o.h ?? 97, rot: o.rot || 0,
  fill: "#EEE", stroke: "#333", strokeW: o.strokeW ?? 4, dash: "solid",
  opacity: 1, radius: o.radius ?? 8, text: "", fontSize: o.fontSize ?? 14,
  ...(o.extra || {}),
});

t("the measure reports a BROKEN transform as broken", () => {
  const s = shp({ rot: 0 });
  const want = probesOf(s).map(P => R(P, { x: 400, y: 300 }, 37.3));
  a(worst(s, want) > 50, `an untransformed shape must read FAR — got ${worst(s, want).toFixed(2)}`);
  const self = probesOf(s);
  near(worst(s, self), 0, 1e-9, "and a shape against its own probes must read zero");
  /* And the measure must SEE a flip, or every reflection assertion below is a
     rotation assertion wearing a costume. */
  const flipped = { ...s, flipH: true };
  a(worst(flipped, self) > 50, "flipping must move the probes");
});

/* ---------- the origin ---------- */

t("the nine-point origin lands on the selection box, not on one shape", () => {
  const F = lift(mkState());
  const A = shp({ id: 1, x: 100, y: 50, w: 200, h: 100 });
  const B = shp({ id: 2, x: 400, y: 250, w: 100, h: 150 });
  const c = F.tfOriginPoint([A, B], "c");
  near(c.x, 300, 1e-9, "centre x of the combined box");
  near(c.y, 225, 1e-9, "centre y");
  const nw = F.tfOriginPoint([A, B], "nw");
  near(nw.x, 100, 1e-9, "nw x");
  near(nw.y, 50, 1e-9, "nw y");
  const se = F.tfOriginPoint([A, B], "se");
  near(se.x, 500, 1e-9, "se x");
  near(se.y, 400, 1e-9, "se y");
  /* An edge anchor must move on ONE axis only — an implementation that used
     the same component twice reads as correct on a square box. This box is
     deliberately not square. */
  const e = F.tfOriginPoint([A, B], "e");
  near(e.x, 500, 1e-9, "east pins x to the max edge");
  near(e.y, 225, 1e-9, "and leaves y at the centre");
});

/* ---------- rotate ---------- */

t("rotating about a chosen origin moves every point exactly", () => {
  const F = lift(mkState());
  const s = shp({ rot: 23.7 });
  const O = { x: 612.3, y: 71.9 };                 // well outside the shape, and diagonal
  const want = probesOf(s).map(P => R(P, O, 37.3));
  F.tfRotateOne(s, 37.3, O);
  const err = worst(s, want);
  a(err < 1e-6, `every probe must land where the rotation puts it — worst ${err}`);
});

t("twenty-four 15-degree rotations come home — nothing is rounded", () => {
  const F = lift(mkState());
  const s = shp({ rot: 0 });
  const O = { x: 612.3, y: 71.9 };
  const home = probesOf(s);
  for (let i = 0; i < 24; i++) F.tfRotateOne(s, 15, O);
  const err = worst(s, home);
  /* gscale rounds x and y to integers every frame, which is right for a drag
     and wrong here: at this radius a half-pixel per step accumulates into
     something visible, and the whole reason to type a number is that it is
     exact. */
  a(err < 1e-6, `a full turn in 24 steps must return every corner — worst ${err}`);
});

t("rotating a MULTI-selection holds the arrangement", () => {
  const F = lift(mkState());
  const A = shp({ id: 1, x: 100, y: 50, w: 200, h: 100 });
  const B = shp({ id: 2, x: 400, y: 250, w: 100, h: 150, rot: 11.3 });
  const O = F.tfOriginPoint([A, B], "c");
  const wantA = probesOf(A).map(P => R(P, O, 41.7));
  const wantB = probesOf(B).map(P => R(P, O, 41.7));
  F.tfRotateOne(A, 41.7, O); F.tfRotateOne(B, 41.7, O);
  a(worst(A, wantA) < 1e-6, `A orbits and turns — worst ${worst(A, wantA)}`);
  a(worst(B, wantB) < 1e-6, `B too, from its own starting angle — worst ${worst(B, wantB)}`);
});

/* ---------- reflect ---------- */

t("reflecting about a HORIZONTAL axis is byte-identical to Shift+V", () => {
  const F = lift(mkState());
  /* Rule 61 as an assertion. Two engines that mean the same treatment must mean
     the same thing, and the existing mirror is the one already verified to
     1e-9 — so the new one is measured against it rather than against my
     arithmetic. */
  const one = shp({ id: 1, rot: 31.4 });
  const two = JSON.parse(JSON.stringify(one));
  const O = F.tfOriginPoint([one], "c");
  F.tfReflectOne(one, 0, O);
  F.flipSelection([two], "v");
  const err = worst(one, probesOf(two));
  a(err < 1e-9, `the general reflection at 0 degrees must BE the existing flip — worst ${err}`);
});

t("reflecting about a VERTICAL axis matches Shift+H, whatever spelling it uses", () => {
  const F = lift(mkState());
  const one = shp({ id: 1, rot: 31.4 });
  const two = JSON.parse(JSON.stringify(one));
  const O = F.tfOriginPoint([one], "c");
  F.tfReflectOne(one, 90, O);
  F.flipSelection([two], "h");
  const err = worst(one, probesOf(two));
  /* Compared as GEOMETRY, not as flags: flipH with rot -> -rot and flipV with
     rot -> 180 - rot are the same picture, and asserting the flags would pin
     one spelling of it. */
  a(err < 1e-6, `a vertical reflection is a vertical reflection — worst ${err}`);
});

t("reflecting about an arbitrary axis through a chosen origin is exact", () => {
  const F = lift(mkState());
  for (const th of [17.3, 63.9, 118.4, -41.7]){
    const s = shp({ rot: 23.7 });
    const O = { x: 612.3, y: 71.9 };
    const want = probesOf(s).map(P => M(P, O, th));
    F.tfReflectOne(s, th, O);
    const err = worst(s, want);
    a(err < 1e-6, `axis at ${th} degrees — worst ${err}`);
  }
});

t("reflecting twice about the same axis is the identity", () => {
  const F = lift(mkState());
  const s = shp({ rot: 23.7 });
  const O = { x: 612.3, y: 71.9 };
  const home = probesOf(s);
  F.tfReflectOne(s, 63.9, O);
  a(worst(s, home) > 100, "one reflection must MOVE it, or the round trip proves nothing");
  F.tfReflectOne(s, 63.9, O);
  a(worst(s, home) < 1e-6, `and two must put it back — worst ${worst(s, home)}`);
});

/* ---------- scale ---------- */

t("uniform scale about a chosen origin is exact at any rotation", () => {
  const F = lift(mkState());
  const s = shp({ rot: 23.7 });
  const O = { x: 612.3, y: 71.9 };
  const want = probesOf(s).map(P => S(P, O, 1.37, 1.37));
  F.tfScaleOne(s, 1.37, 1.37, O);
  const err = worst(s, want);
  a(err < 1e-6, `uniform scale commutes with rotation — worst ${err}`);
});

t("non-uniform scale is exact on an UNROTATED shape", () => {
  const F = lift(mkState());
  const s = shp({ rot: 0 });
  const O = { x: 612.3, y: 71.9 };
  const want = probesOf(s).map(P => S(P, O, 1.37, 0.61));
  F.tfScaleOne(s, 1.37, 0.61, O);
  const err = worst(s, want);
  a(err < 1e-6, `worst ${err}`);
});

t("scale carries everything the DRAG HANDLE carries", () => {
  const F = lift(mkState());
  const s = shp({ strokeW: 4, fontSize: 14, radius: 8,
                  extra: { cr: 12, corners: [{ s: "round", r: 20 }] } });
  F.tfScaleOne(s, 2, 2, { x: 0, y: 0 }, true);
  near(s.strokeW, 8, 1e-6, "stroke width, when stroke scaling is on");
  near(s.fontSize, 28, 1e-6, "font size");
  near(s.radius, 16, 1e-6, "corner radius");
  near(s.cr, 24, 1e-6, "cr");
  near(s.corners[0].r, 40, 1e-6, "per-anchor corner radii");
});

t("stroke scaling OFF leaves the width alone and nothing else", () => {
  const F = lift(mkState());
  const s = shp({ strokeW: 4, fontSize: 14, radius: 8,
                  extra: { cr: 12, corners: [{ s: "round", r: 20 }] } });
  const want = probesOf(s).map(P => S(P, { x: 0, y: 0 }, 2, 2));
  F.tfScaleOne(s, 2, 2, { x: 0, y: 0 }, false);
  near(s.strokeW, 4, 1e-9, "the stroke keeps its width");
  /* Everything else still scales, and that is the pinned line: the option is
     about the STROKE, not about geometry. A corner radius that stayed put
     while the box doubled would change the shape's silhouette, which is not
     what anyone means by "do not scale the stroke". Font size goes with the
     object for the same reason. */
  near(s.radius, 16, 1e-6, "corner radius still scales — it is geometry");
  near(s.cr, 24, 1e-6, "so does cr");
  near(s.corners[0].r, 40, 1e-6, "and the per-anchor radii");
  near(s.fontSize, 28, 1e-6, "and text goes with its object");
  a(worst(s, want) < 1e-6, "and the box itself is unaffected by the option");
});

t("the command reads the shared preference, so typing and dragging agree", () => {
  const st = mkState();
  const F = lift(st);
  /* The whole reason this is a PREFERENCE and not a field in the dialog. If
     the dialog carried its own checkbox, a typed 200% and a dragged 200% could
     disagree — and `gscale` scales strokeW on every drag frame, so the drag is
     the behaviour that would have to be matched. One flag, read by both. */
  const s = shp({ id: 1, strokeW: 4 });
  st.shapes = [s];
  F.setSel(new Set([1]));
  F.setScaleStrokes(false);
  a(F.scaleStrokesOn() === false, "the accessor reports what was set");
  F.transformExact([s], "scale", { sx: 2, sy: 2, anchor: "c" });
  near(s.strokeW, 4, 1e-9, "off: the typed scale leaves the stroke");
  F.setScaleStrokes(true);
  F.transformExact([s], "scale", { sx: 2, sy: 2, anchor: "c" });
  near(s.strokeW, 8, 1e-6, "on: it scales again");
});

t("stroke scaling defaults ON, because that is what the handle already did", () => {
  const F = lift(mkState());
  a(F.scaleStrokesOn() === true,
    "a build that shipped with it off would silently change every existing drag");
  const s = shp({ strokeW: 4 });
  F.tfScaleOne(s, 2, 2, { x: 0, y: 0 });
  near(s.strokeW, 8, 1e-6, "and an omitted argument means ON, not OFF");
});

t("the drag handle reads the SAME preference as the dialog", () => {
  /* BOUNDED window — the gscale branch to the end of its own block, not a
     character count (rule 32, and rule 40's lesson from N+56b). Existence, not
     execution (rule 7): there is no browser here. */
  const i = pro.indexOf('if (d.kind === "gscale"){');
  a(i > 0, "no gscale branch");
  const nxt = pro.indexOf('if (d.kind ===', i + 10);
  const win = pro.slice(i, nxt);
  const line = win.split("\n").find(l => /sn\.strokeW/.test(l));
  a(line, "gscale no longer touches strokeW at all");
  a(/scaleStrokesOn\(\)/.test(line),
    `the handle must gate on the shared preference — got ${line.trim()}`);
});

t("scaling by 100% changes nothing at all", () => {
  const F = lift(mkState());
  const s = shp({ rot: 23.7, strokeW: 4 });
  const home = probesOf(s), sw = s.strokeW;
  F.tfScaleOne(s, 1, 1, { x: 612.3, y: 71.9 });
  a(worst(s, home) < 1e-9, "geometry");
  near(s.strokeW, sw, 1e-9, "and the stroke");
});

/* ---------- the command ---------- */

t("the command transforms the selection and pushes one undo step", () => {
  const st = mkState();
  const F = lift(st);
  const s = shp({ id: 1 });
  st.shapes = [s];
  F.setSel(new Set([1]));
  const O = F.tfOriginPoint([s], "c");
  const want = probesOf(s).map(P => R(P, O, 37.3));
  const before = F.getHist();
  a(F.transformExact([s], "rotate", { angle: 37.3, anchor: "c" }) === true, "it runs");
  a(F.getHist() === before + 1, `one undo step — got ${F.getHist() - before}`);
  a(st.shapes.length === 1, "and no shape was added");
  a(worst(st.shapes[0], want) < 1e-6, "and it went where it was told");
});

t("Copy leaves the original alone and adds a transformed duplicate", () => {
  const st = mkState();
  const F = lift(st);
  const s = shp({ id: 1 });
  /* A BYSTANDER, unselected and far away. Without it `list` and `state.shapes`
     hold the same shapes, so a build that computes the origin over the whole
     document instead of over the selection lands on the same point and the
     assertion cannot go red (rule 18). */
  const other = shp({ id: 99, x: 2000, y: 1500 });
  st.shapes = [s, other];
  F.setSel(new Set([1]));
  const home = probesOf(s);
  const O = F.tfOriginPoint([s], "c");
  const want = home.map(P => M(P, O, 90));
  a(F.transformExact([s], "reflect", { angle: 90, anchor: "c", copy: true }) === true, "it runs");
  a(st.shapes.length === 3, `the bystander, the original and one copy — got ${st.shapes.length}`);
  const orig = st.shapes.find(x => x.id === 1);
  a(worst(orig, home) < 1e-9, "the ORIGINAL must not have moved");
  const dup = st.shapes.find(x => x.id !== 1 && x.id !== 99);
  a(dup, "the copy must have its own id, or it is the same shape twice");
  a(worst(dup, want) < 1e-6, "and the copy is the reflected one");
  a(F.getSel().has(dup.id) && !F.getSel().has(1),
    "the copy is what you have selected afterwards — a second press should stack, not re-reflect the original");
});

t("a locked shape is refused, and refusing costs no undo step", () => {
  const st = mkState();
  const F = lift(st);
  const s = shp({ id: 1, extra: { locked: true } });
  st.shapes = [s];
  F.setSel(new Set([1]));
  const home = probesOf(s);
  const before = F.getHist();
  a(F.transformExact([s], "rotate", { angle: 37.3, anchor: "c" }) === false, "nothing to transform");
  a(F.getHist() === before, "no undo step");
  a(worst(s, home) < 1e-9, "and it did not move");
  a(F.said.length, "and it said so");
});

t("a zero rotation is refused rather than pushing an empty undo step", () => {
  const st = mkState();
  const F = lift(st);
  const s = shp({ id: 1 });
  st.shapes = [s];
  F.setSel(new Set([1]));
  const before = F.getHist();
  a(F.transformExact([s], "rotate", { angle: 0, anchor: "c" }) === false,
    "turning by nothing is not a document change");
  a(F.getHist() === before, "and must not cost a keystroke to undo");
});

t("a zero or negative scale is refused, not applied", () => {
  const st = mkState();
  const F = lift(st);
  const s = shp({ id: 1 });
  st.shapes = [s];
  F.setSel(new Set([1]));
  const home = probesOf(s);
  a(F.transformExact([s], "scale", { sx: 0, sy: 1, anchor: "c" }) === false, "0% has no inverse");
  a(F.transformExact([s], "scale", { sx: -1, sy: 1, anchor: "c" }) === false,
    "a negative percentage is a reflection wearing a scale's clothes");
  a(worst(s, home) < 1e-9, "and neither moved it");
});

t("100% through the command is refused, like a zero rotation", () => {
  const st = mkState();
  const F = lift(st);
  const s = shp({ id: 1 });
  st.shapes = [s];
  F.setSel(new Set([1]));
  const before = F.getHist();
  a(F.transformExact([s], "scale", { sx: 1, sy: 1, anchor: "c" }) === false,
    "scaling by nothing is not a document change");
  a(F.getHist() === before, "and must not cost a keystroke to undo");
});

t("the command transforms about the ANCHOR it was given, not the centre", () => {
  const st = mkState();
  const F = lift(st);
  const s = shp({ id: 1 });
  st.shapes = [s];
  F.setSel(new Set([1]));
  /* Every other command test here uses "c", which is also the default — so a
     build that ignores the argument entirely passes all of them. The corner
     anchor is the fixture that can vary it, and the box is deliberately not
     square so an anchor read on one axis only is caught too. */
  const O = F.tfOriginPoint([s], "nw");
  const want = probesOf(s).map(P => R(P, O, 37.3));
  const centreWant = probesOf(s).map(P => R(P, F.tfOriginPoint([s], "c"), 37.3));
  a(F.transformExact([s], "rotate", { angle: 37.3, anchor: "nw" }) === true, "it runs");
  a(worst(s, want) < 1e-6, `it turned about the nw corner — worst ${worst(s, want)}`);
  a(worst(s, centreWant) > 10,
    "and the two origins must give genuinely different answers, or this proves nothing");
});

/* ---------- reachable? existence only ---------- */

t("repeated presses stack — the submenu survives its own Apply", () => {
  /* REPORTED FROM THE BROWSER, and the reason this assertion exists at all:
     the menu closed on Apply, so repeating a 15-degree copy meant right-click,
     Rotate by…, re-pick the origin, retype the number — four actions to repeat
     one. Every OTHER entry in this submenu re-renders and therefore re-opens;
     Apply was the one that did not, and nothing in the suite noticed because
     nothing here had an opinion about the menu staying open.

     A BOUNDED window (rule 32), and it proves the call EXISTS rather than that
     it runs (rule 7) — there is no browser here, which is precisely how this
     shipped broken. The behaviour it stands for has to be clicked. */
  const src = pro.slice(pro.indexOf('act === "tfapply"'));
  const block = src.slice(0, src.indexOf("\n  }") + 4);
  a(block.includes("transformExact("), "the Apply handler must run the transform");
  a(block.includes("ctxTransformMenu()"),
    "and must re-render the submenu afterwards, or one press costs four to repeat");
  a(block.indexOf("transformExact(") < block.indexOf("ctxTransformMenu()"),
    "the re-render has to come AFTER the transform — a COPY reassigns sel, and " +
    "the menu has to be rebuilt against the copies for the next press to stack");
});

t("a browser that REFUSES localStorage still gets the default", () => {
  /* Private browsing throws on both getItem and setItem. The `let scaleStrokes
     = true` initializer is dead in every other case — the load line overwrites
     it — so this is the ONLY fixture that can see it, and without it a build
     that defaults OFF passes everything else. It surfaced as a sabotage
     survivor, not as foresight. */
  const F = lift(mkState(), true);
  a(F.scaleStrokesOn() === true, "a refused read must leave the default ON");
  F.setScaleStrokes(false);
  a(F.scaleStrokesOn() === false, "and a refused WRITE must not stop the session honouring the choice");
});

t("the stroke-scaling option is reachable and handled", () => {
  /* Bounded per line, and existence not execution (rule 7). The markup and the
     handler are matched SEPARATELY: a menu entry nothing handles is a button
     that does nothing, and one loose regex over both is how a keyboard binding
     satisfied a menu assertion on N+54's first sweep. */
  const item = pro.split("\n").find(l => l.includes('data-cx="tfstrokes"'));
  a(item, "no stroke-scaling entry in the Scale submenu");
  a(/scaleStrokesOn\(\)/.test(item), "the entry must show the CURRENT state, not a fixed box");
  const act = pro.split("\n").find(l => l.includes('act === "tfstrokes"'));
  a(act && /setScaleStrokes\(/.test(act), `nothing handles it — got ${act}`);
  a(act && /ctxTransformMenu\(\)/.test(act),
    "and it must re-render, or the tick never changes under your finger");
});

t("the preference survives a reload", () => {
  /* The localStorage read is at MODULE level, so it cannot be lifted as a
     function — matched as source, bounded to its own line. It is the
     difference between a preference and a toggle you re-set every session. */
  const line = pro.split("\n").find(l => /localStorage\.getItem\(SCALE_STROKES_KEY\)/.test(l));
  a(line, "the preference is never read back at load");
  a(/!== "off"/.test(line),
    `an unset key must mean ON, or a first-time user gets the changed behaviour — got ${line.trim()}`);
  const w = pro.split("\n").find(l => /localStorage\.setItem\(SCALE_STROKES_KEY/.test(l));
  a(w, "the preference is never written");
});

t("the three commands are on the shape context menu and handled", () => {
  /* BOUNDED windows (rule 32), and they prove the wiring EXISTS, not that it
     runs (rule 7) — there is no browser here. Markup and handler are matched
     SEPARATELY, because a menu entry nothing handles is a button that does
     nothing, and one loose regex over both is how a keyboard binding satisfied
     a menu assertion on N+54's first sweep. */
  for (const [cx, fn] of [["rotexact", "openTransformExact"],
                          ["reflexact", "openTransformExact"],
                          ["scaleexact", "openTransformExact"]]){
    const item = pro.split("\n").find(l => l.includes(`data-cx="${cx}"`));
    a(item, `no ${cx} entry in the context menu markup`);
    const act = pro.split("\n").find(l => l.includes(`act === "${cx}"`));
    a(act && act.includes(fn), `nothing handles ${cx} — got ${act}`);
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

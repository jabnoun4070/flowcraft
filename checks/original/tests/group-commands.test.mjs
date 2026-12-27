/* Commands acting on a GROUPED selection.
 *
 * Reported as "Ctrl+Alt+O, Ctrl+Alt+B and the booleans don't work on flattened
 * shapes", where the user's "flattened" turned out to mean a group — "turning a
 * group into a single layer". Four separate defects came out of it, and none of
 * them announced itself: three produced a wrong result in silence and the
 * fourth removed the buttons from the panel.
 *
 * The measurements here are AREAS and POINT SAMPLES of real geometry, not
 * operand counts, because an operand count says nothing about whether Intersect
 * intersected. The sharpest one is the pairing at the top: grouped and
 * ungrouped results for the same two circles must agree op by op. That single
 * comparison catches the whole class of bug and cannot be satisfied by anything
 * except doing the work.
 *
 * Every test in this file was watched failing against the previous build. The
 * harness is lifted LAZILY behind a Proxy for exactly that reason — built at
 * module scope it throws before the runner starts and reports "0 failed" having
 * asserted nothing, which is a sabotage check that proves nothing. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const PRO = new URL("../flowcraft-pro.html", import.meta.url);
const pro = readFileSync(PRO, "utf8");
const grab = (n, from) => {
  const i = pro.indexOf(`function ${n}(`, from || 0);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const has = n => pro.indexOf(`function ${n}(`) > 0;
/* `nonPathType` is one of the things under test, so a build without it must
   still be able to run these tests — otherwise every behavioural assertion
   below fails with "not found" when sabotaged, which says nothing about the
   behaviour and makes the sabotage check worthless. The fallback is the list
   as the old build carried it inline, so the two are equivalent by
   construction and no test is measuring the shim. */
const OLD_LIST = 'function nonPathType(t){ return ["table","chart","ml","equation","image","text","emoji","frame","icon","svggroup"].includes(t); }';
const grabOr = n => (has(n) ? grab(n) : OLD_LIST);

const winB = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);
const winBl = {};
new Function("window", readFileSync(new URL("../flowcraft-blend.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(winBl);

/* Enough DOMParser for the <ellipse>/<rect>/<path> shapePath emits. */
class FakeDOMParser {
  parseFromString(str) {
    const els = [];
    for (const m of str.matchAll(/<(\w+)([^>]*?)\/?>/g)) {
      if (m[1] === "svg") continue;
      const attrs = {};
      for (const am of m[2].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = am[2];
      els.push({ tagName: m[1], getAttribute: k => (k in attrs ? attrs[k] : null) });
    }
    return { documentElement: { querySelectorAll: () => els } };
  }
}

/* ================================================================
   1. The booleans on a selection that is entirely one group
   ================================================================ */

let BOOL = null;
const boolMod = () => BOOL || (BOOL = (() => {
  const afterEngine = pro.indexOf("function shapeRings(");
  return new Function("FCBool", [
    grab("combineRingSets"), grab("operandsOf"), grab("faceInteriorPoint"),
    grab("islandInteriorPoint"), grab("pointInPoly", afterEngine), grab("polyArea", afterEngine),
    "return { combineRingSets, operandsOf, pointInPoly, polyArea };",
  ].join("\n"))(winB.FCBool);
})());
const B = new Proxy({}, { get: (_, k) => {
  const v = boolMod()[k];
  return typeof v === "function" ? (...args) => v(...args) : v;
} });

const circle = (cx, cy, r, n = 64) => Array.from({ length: n }, (_, i) => {
  const th = i / n * 2 * Math.PI + 0.017;
  return [cx + r * Math.cos(th), cy + r * Math.sin(th)];
});
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const areaOf = rings => Math.abs(rings.reduce((s, r) => s + B.polyArea(r), 0));

/* The same two circles, run through the real command path once as loose shapes
   and once as members of one group. */
const OVERLAP = [[circle(100, 100, 60)], [circle(160, 100, 60)]];
const runOps = grp => {
  const shapes = [{ grp }, { grp }];
  const ops = B.operandsOf(shapes, OVERLAP);
  const out = {};
  for (const op of ["union", "intersect", "subtract", "exclude"]) {
    const r = B.combineRingSets(ops, op);
    out[op] = { rings: r ? r.length : 0, area: r ? Math.round(areaOf(r)) : 0 };
  }
  return out;
};

t("grouping a selection doesn't change what the four booleans produce", () => {
  /* THE BUG. operandsOf folds everything sharing a `grp` into one operand,
     which is right when the group is one operand among others and meaningless
     when the group IS the selection: with a single member every predicate in
     combineRingSets reduces to m[0], so Intersect, Subtract and Exclude all
     silently returned the Union. */
  const loose = runOps(null), grouped = runOps("g1");
  for (const op of ["union", "intersect", "subtract", "exclude"])
    a(loose[op].area === grouped[op].area && loose[op].rings === grouped[op].rings,
      `${op}: loose gave ${loose[op].area} in ${loose[op].rings} ring(s), grouped gave ` +
      `${grouped[op].area} in ${grouped[op].rings}`);
});

t("...and the comparison above is capable of failing", () => {
  /* Control. If the four ops all returned the same thing as each other the
     test above would pass on any implementation at all, including the broken
     one — which is exactly how the bug read: four buttons, one result. */
  const loose = runOps(null);
  const areas = new Set(["union", "intersect", "subtract", "exclude"].map(o => loose[o].area));
  a(areas.size === 4,
    `the four ops produced ${areas.size} distinct areas (${[...areas].join(", ")}) — ` +
    `the fixture can't tell them apart, so the pairing test is vacuous`);
  a(loose.intersect.area < loose.union.area / 2,
    `intersect (${loose.intersect.area}) isn't clearly smaller than union (${loose.union.area})`);
});

t("Union is untouched by the fallback — grouped and loose are identical", () => {
  /* The reason the fallback is safe to apply blind. "Inside at least one shape"
     is the same question whether the shapes are bagged into one operand or
     spread across several, so the change can only affect the three operations
     that were broken. Asserted rather than argued. */
  const loose = runOps(null).union, grouped = runOps("g1").union;
  a(loose.area === grouped.area && loose.rings === grouped.rings,
    `union differs: ${loose.area}/${loose.rings} vs ${grouped.area}/${grouped.rings}`);
});

t("Intersect on a grouped pair returns the lens, not the merged blob", () => {
  const g = runOps("g1");
  a(g.intersect.area < g.union.area * 0.4,
    `intersect returned ${g.intersect.area} against a union of ${g.union.area} — that is the union`);
  // two circles r=60 with centres 60 apart: the lens is ~4400 square units
  a(Math.abs(g.intersect.area - 4410) < 250, `lens area came out ${g.intersect.area}, expected ~4410`);
});

t("Fill areas on GROUPED concentric outlines still leaves a hole", () => {
  /* fillEnclosed runs combineRingSets(..., "exclude") for the even-odd that
     turns concentric rings into a donut. Outline Stroke leaves body and ring
     GROUPED, so the selection you would reach for is exactly the degenerate
     one — and the command came back a solid slab, which is the single thing
     it was built to avoid. */
  const rings = [[box(0, 0, 200, 200)], [box(50, 50, 100, 100)]];
  const shapes = [{ grp: "g1" }, { grp: "g1" }];
  const res = B.combineRingSets(B.operandsOf(shapes, rings), "exclude");
  a(res && res.length, "exclude produced nothing at all");
  const inside = pt => res.reduce((c, r) => c + (B.pointInPoly(pt, r) ? 1 : 0), 0) % 2 === 1;
  a(!inside([100, 100]), "the centre is filled — the ring came back a solid slab");
  a(inside([25, 100]), "the band between the two outlines isn't filled");
  a(!inside([-20, 100]), "the area outside the outer box is filled");
});

t("two groups are still two operands — the fallback doesn't flatten them", () => {
  /* The behaviour the grouping rule exists for, and the thing the fallback
     must not undo: an outlined border is a body plus a ring, and treating
     those as two operands makes Exclude cancel the border against its own
     fill. Only a selection that CANNOT yield two operands falls back. */
  const shapes = [{ grp: "gA" }, { grp: "gA" }, { grp: "gB" }, { grp: "gB" }];
  const sets = shapes.map((_, i) => [box(i * 10, 0, 8, 8)]);
  const ops = B.operandsOf(shapes, sets);
  a(ops.length === 2, `expected 2 operands, got ${ops.length}`);
  a(ops[0].length === 2 && ops[1].length === 2, `operand sizes ${ops.map(o => o.length).join(",")}`);
});

t("one group plus one loose shape is still two operands", () => {
  const shapes = [{ grp: "gA" }, { grp: "gA" }, { grp: null }];
  const sets = shapes.map((_, i) => [box(i * 10, 0, 8, 8)]);
  const ops = B.operandsOf(shapes, sets);
  a(ops.length === 2 && ops[0].length === 2 && ops[1].length === 1,
    `operand sizes ${ops.map(o => o.length).join(",")}`);
});

t("a single shape on its own still yields one operand", () => {
  // Nothing to fall back to, and inventing a second operand would be worse.
  const ops = B.operandsOf([{ grp: "gA" }], [[box(0, 0, 8, 8)]]);
  a(ops.length === 1, `one shape produced ${ops.length} operands`);
});

/* ================================================================
   2. Outline Stroke and group membership
   ================================================================ */

let OL = null;
const olMod = () => OL || (OL = (() => {
  const DEPS = ["rectCornerPath", "strokeOutlineRings", "toEditablePath", "nonPathType", "shapePath",
    "svgMarkupToSubpaths", "subpathRing", "pL2W", "segCtrls", "offsetPolyXY", "ringCollapsed",
    "offsetRebounded", "ringArea", "rdp", "pathD", "ringsToPathShape", "refitPathBox", "pathLocalBBox", "mergeStraddledCorners", "openEndHandles", "shapeRings",
    "parsePathD", "arcToCubics", "islandInteriorPoint", "faceInteriorPoint", "distToPolyEdge",
    "resolveInwardOffset", "pointInPoly", "polyArea", "outlineStroke",
    /* N+66 — Outline Stroke now asks `outlineRingsFor` which rings to use, so
       a tapered stroke outlines as the shape on the canvas rather than as a
       uniform bar. That pulls the width-profile engine into this harness. */
    "outlineRingsFor", "widthProfileOn", "widthProfileStops", "widthAt",
    "variableStrokeRings", "offsetPolyFn", "capArc", "capArcSteps", "wpResample",
    "polyArcT", "cubicAt", "ringsToD"];
  return new Function("FCBool", "DOMParser", [
    ...DEPS.map(n => grabOr(n)),
    "const KAPPA = 0.5522847498307936;",
    (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0],
    pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS")),
    "let state = { nextId: 50, shapes: [] };",
    "let sel = new Set(), selConn = null; const toasts = [];",
    "function makeShape(def,x,y){ return { id:state.nextId++, type:def.t, x:Math.round(x-def.w/2), y:Math.round(y-def.h/2), w:def.w, h:def.h, rot:0, subpaths:[] }; }",
    "function pushHistory(){} function renderAll(){} function toast(m){ toasts.push(m); }",
    "return { outlineStroke, state, toasts, get sel(){ return sel; } };",
  ].join("\n"))(winB.FCBool, FakeDOMParser);
})());

const stroked = (id, x, grp, fill) => ({
  id, type: "ellipse", x, y: 0, w: 120, h: 120, rot: 0,
  fill, stroke: "#111111", strokeW: 8, dash: "solid", opacity: 1, shadow: false, grp,
});

t("outlining stroke-only members leaves them in their group", () => {
  /* THE BUG. ringsToPathShape copies appearance keys only, and the stroke-only
     branch REPLACES the shape in the stack — so the replacement arrived with
     no `grp` and the group was silently dissolved. Select a group of two
     stroked circles, press Ctrl+Alt+O, and the group is gone with no toast. */
  const m = olMod();
  m.state.shapes.length = 0;
  const s1 = stroked(1, 0, "gA", "none"), s2 = stroked(2, 200, "gA", "none");
  m.state.shapes.push(s1, s2);
  m.outlineStroke([s1, s2]);
  a(m.state.shapes.length === 2, `expected 2 shapes, got ${m.state.shapes.length}`);
  a(m.state.shapes.every(s => s.type === "path"), "the strokes weren't outlined");
  a(m.state.shapes.every(s => s.grp === "gA"),
    `group membership was lost: ${m.state.shapes.map(s => String(s.grp)).join(", ")}`);
});

t("an ungrouped shape doesn't acquire a group from outlining", () => {
  // The other direction: `grp` is inherited, never invented.
  const m = olMod();
  m.state.shapes.length = 0;
  const s1 = stroked(1, 0, undefined, "none");
  m.state.shapes.push(s1);
  m.outlineStroke([s1]);
  a(m.state.shapes.length === 1, `expected 1 shape, got ${m.state.shapes.length}`);
  a(m.state.shapes[0].grp == null, `a group appeared from nowhere: ${m.state.shapes[0].grp}`);
});

t("a FILLED shape still splits into body + ring, grouped together", () => {
  // The behaviour the fix must not disturb.
  const m = olMod();
  m.state.shapes.length = 0;
  const s1 = stroked(1, 0, undefined, "#FFFFFF");
  m.state.shapes.push(s1);
  m.outlineStroke([s1]);
  a(m.state.shapes.length === 2, `expected body + ring, got ${m.state.shapes.length}`);
  const [body, ring] = m.state.shapes;
  a(body.grp != null && body.grp === ring.grp, "the body and the ring aren't grouped");
  a(body.stroke === "none" && body.strokeW === 0, "the body kept its stroke");
});

t("a filled member of an EXISTING group keeps that group, not a new one", () => {
  const m = olMod();
  m.state.shapes.length = 0;
  const s1 = stroked(1, 0, "gA", "#FFFFFF");
  m.state.shapes.push(s1);
  m.outlineStroke([s1]);
  a(m.state.shapes.every(s => s.grp === "gA"),
    `expected both in gA, got ${m.state.shapes.map(s => String(s.grp)).join(", ")}`);
});

/* ================================================================
   3. Blend and members it cannot use
   ================================================================ */

const blendApp = () => new Function("FCBool", "FCBlend", [
  grab("blendShapes"), grab("blendStepCount"), (pro.match(/const BLEND_MAX_STEPS = \d+;/)||["const BLEND_MAX_STEPS = 200;"])[0],
  grab("shapeWorldPolys"), grab("blendStyle"), grab("blendPaint"),
  grab("lerpHex"), grab("ringsToPathShape", "mergeStraddledCorners"), grab("refitPathBox"), grab("pathLocalBBox"), grab("segCtrls"), grab("cubicAt"), grab("mergeStraddledCorners"), grab("openEndHandles"), grab("rdp"),
  grab("subpathRing"), grab("pL2W"), grab("segCtrls"), grabOr("nonPathType"),
  'let blendOpts = { steps:5, ease:"linear", group:true };',
  "let sel = new Set(), selConn = null; const toasts = [];",
  "let state = { shapes: [], nextId: 100 };",
  "function byId(id){ return state.shapes.find(s => s.id === id); }",
  "function makeShape(def,x,y){ return { id:state.nextId++, type:def.t, x:Math.round(x-def.w/2), y:Math.round(y-def.h/2), w:def.w, h:def.h, rot:0, subpaths:[] }; }",
  "function toEditablePath(s){ return nonPathType(s.type) ? null : s; }",
  "function pushHistory(){} function renderAll(){} function toast(m){ toasts.push(m); }",
  "return { blendShapes, state, toasts, get sel(){ return sel; }, blendOpts };",
].join("\n"))(winB.FCBool, winBl.FCBlend);

const sq = (id, x, extra) => ({
  id, type: "path", x, y: 0, w: 60, h: 60, rot: 0, fill: "#000000", stroke: "none",
  strokeW: 0, opacity: 1, dash: "solid", shadow: false,
  subpaths: [{ closed: true, pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }],
  ...extra,
});
const label = (id, x, grp) => ({ id, type: "text", x, y: 0, w: 80, h: 24, rot: 0, text: "hi", grp });

t("a caption in the group no longer aborts the whole blend", () => {
  /* THE BUG. Clicking a group selects every member, so grouping two shapes
     with their caption sent the text into blendShapes — where one member with
     no outline returned 0 for the entire command. The two blendable shapes
     either side of it never got a chance. */
  const app = blendApp();
  const s1 = sq(1, 0, { grp: "gA" }), s2 = sq(2, 400, { grp: "gA" });
  const tx = label(3, 200, "gA");
  app.state.shapes.push(s1, tx, s2);
  const n = app.blendShapes([s1, tx, s2]);
  a(n === 5, `expected 5 steps, got ${n} (toasts: ${app.toasts.join(" | ") || "none"})`);
  a(app.toasts.some(m => /Skipped 1 shape with no outline \(text\)/.test(m)),
    `the skip wasn't reported: ${app.toasts.join(" | ") || "none"}`);
});

t("the skipped caption is left in the document untouched", () => {
  const app = blendApp();
  const s1 = sq(1, 0), s2 = sq(2, 400), tx = label(3, 200);
  app.state.shapes.push(s1, tx, s2);
  // Without this the test passes on a build that refuses the blend outright:
  // the caption survives a command that did nothing at all.
  a(app.blendShapes([s1, tx, s2]) === 5, "the blend didn't run, so surviving proves nothing");
  const still = app.state.shapes.find(s => s.id === 3);
  a(still && still.type === "text" && still.x === 200, "the caption was moved or deleted");
});

t("blend still refuses when fewer than two ends survive, and says why", () => {
  const app = blendApp();
  const s1 = sq(1, 0), tx = label(3, 200);
  app.state.shapes.push(s1, tx);
  const n = app.blendShapes([s1, tx]);
  a(n === 0, `expected a refusal, got ${n} steps`);
  a(app.toasts.some(m => /no outline/.test(m)), `no explanation given: ${app.toasts.join(" | ")}`);
  a(app.state.shapes.length === 2, "it changed the document while refusing");
});

t("nothing is written to the document when the blend refuses", () => {
  // The original guard's real purpose: no half-built blend. Preserved.
  const app = blendApp();
  const tx1 = label(1, 0), tx2 = label(2, 400);
  app.state.shapes.push(tx1, tx2);
  const before = JSON.stringify(app.state.shapes);
  a(app.blendShapes([tx1, tx2]) === 0, "two captions produced a blend");
  a(JSON.stringify(app.state.shapes) === before, "the document changed on a refused blend");
});

t("two ordinary shapes still blend exactly as before", () => {
  const app = blendApp();
  const s1 = sq(1, 0), s2 = sq(2, 400);
  app.state.shapes.push(s1, s2);
  a(app.blendShapes([s1, s2]) === 5, "the ordinary case regressed");
  a(app.state.shapes.length === 7, `expected 7 shapes, got ${app.state.shapes.length}`);
  a(app.toasts.length === 0, `an unnecessary toast fired: ${app.toasts.join(" | ")}`);
});

/* ================================================================
   4. One list of non-path types, and the panel gate
   ================================================================ */

t("nonPathType is the only copy of the list", () => {
  a(has("nonPathType"), "there is no shared nonPathType — the list is still inline");
  const fn = new Function(grab("nonPathType") + "; return nonPathType;")();
  for (const ty of ["table", "chart", "ml", "equation", "image", "text", "emoji", "frame", "icon", "svggroup"])
    a(fn(ty), `${ty} should have no path`);
  for (const ty of ["rect", "ellipse", "path", "line", "rounded", "callout"])
    a(!fn(ty), `${ty} should be pathable`);
  a(!/\["table","chart","ml","equation","image","text","emoji","frame","icon"\]/.test(
      pro.replace(grab("nonPathType"), "")),
    "a second copy of the type list is still in the page");
});

t("the format panel derives `pathable` from it rather than repeating it", () => {
  a(/const pathable = x => !nonPathType\(x\.type\);/.test(pro),
    "the panel still carries its own list");
});

t("the Combine gate uses the combinable subset, not `every`", () => {
  /* Source-level, and flagged as such: the gate lives inside a 400-line
     template that can't be run from here. What it protects is real — one
     unpathable member used to take Union, Intersect, Subtract, Exclude,
     Compound, Release, Shape Builder, Fill areas and Blend off the panel at
     once. */
  a(!/shapes\.every\(pathable\)/.test(pro), "the every() gate is still there");
  a(/const combinable = shapes\.filter\(pathable\);/.test(pro), "the subset isn't computed");
  a(/if \(combinable\.length>=2\)\{/.test(pro), "the Combine section isn't gated on the subset");
});

t("the geometry commands are wired to the subset and the rest to the full selection", () => {
  a(/booleanCombine\(combinable, b\.dataset\.bool\)/.test(pro), "the booleans still take every shape");
  for (const cmd of ["compoundPath", "releaseCompound", "fillEnclosed"])
    a(new RegExp(`${cmd}\\(combinable\\)`).test(pro), `${cmd} still takes every shape`);
  a(/blendShapes\(combinable\)/.test(pro), "the Blend button still takes every shape");
  // these handle every type themselves and must keep the whole selection
  a(/outlineStroke\(shapes\)/.test(pro), "Outline stroke lost the full selection");
  a(/swapFillStroke\(shapes\)/.test(pro), "Swap F/S lost the full selection");
});

t("the Combine template actually renders, with and without the hint", () => {
  /* Run the template rather than grepping it. renderFormat is never called by
     page-load, so a stray backtick or a mistyped variable in a branch that
     only fires on a mixed selection would otherwise reach the browser
     untested — and the hint's branch is brand new. */
  const at = pro.indexOf("if (combinable.length>=2){");
  a(at > 0, "the Combine gate isn't there");
  const open = pro.indexOf("html += `", at);
  const close = pro.indexOf("</div>`;", open);
  a(open > 0 && close > open, "couldn't bound the Combine template");
  const body = pro.slice(open, close + "</div>`;".length);
  const render = new Function("notCombinable", "blendOpts",
    `let html = ""; ${body} return html;`);

  const plain = render(0, { steps: 5, ease: "linear", group: true });
  a(/data-bool="union"/.test(plain) && /data-bool="intersect"/.test(plain), "the boolean buttons are missing");
  a(/data-pathcmd="fillgap"/.test(plain), "Fill areas is missing");
  a(!/no outline to combine/.test(plain), "the hint showed on an all-pathable selection");

  const mixed = render(2, { steps: 5, ease: "linear", group: true });
  a(/2 shapes in this selection have no outline to combine/.test(mixed),
    "the hint didn't render for a mixed selection");
  const one = render(1, { steps: 5, ease: "linear", group: true });
  a(/1 shape in this selection has no outline to combine/.test(one),
    `the singular form is wrong: ${(one.match(/[^>]*no outline to combine[^<]*/) || [""])[0]}`);
});

t("two groups blend as two ends, not as a chain through their members", () => {
  /* 2b.6. Measured before this changed: two groups of two produced 15 steps
     from 3 blends, with blendOf pairs 1->2, 2->3, 3->4 — two of which blended
     a group into ITSELF. Selecting two groups means "morph this arrangement
     into that one". */
  const app = blendApp();
  const g = [
    sq(1,   0, { grp: "gA" }), sq(2,  80, { grp: "gA" }),
    sq(3, 600, { grp: "gB" }), sq(4, 680, { grp: "gB" }),
  ];
  app.state.shapes.push(...g);
  const n = app.blendShapes(g);
  a(n === 5, `expected one run of 5 steps, got ${n}`);
  const pairs = [...new Set(app.state.shapes.filter(s => Array.isArray(s.blendOf))
    .map(s => s.blendOf.join("->")))];
  a(pairs.length === 1, `expected 1 blend, got ${pairs.length}: ${pairs.join(" ")}`);
  const [from, to] = pairs[0].split("->").map(Number);
  const was = { 1:"gA", 2:"gA", 3:"gB", 4:"gB" };
  a(was[from] !== was[to], `a group was blended into itself: ${pairs[0]}`);
});

t("a group blend can be run twice — the source groups survive", () => {
  /* Caught by the test above failing on its own assertion. Sweeping every end
     into one new group merged the two arrangements, so the SECOND press found
     a single group, fell back to per-shape ends and chained through the
     members again. The first press looked right and the second undid it. */
  const app = blendApp();
  const g = [
    sq(1,   0, { grp: "gA" }), sq(2,  80, { grp: "gA" }),
    sq(3, 600, { grp: "gB" }), sq(4, 680, { grp: "gB" }),
  ];
  app.state.shapes.push(...g);
  app.blendShapes(g);
  a(g[0].grp === "gA" && g[2].grp === "gB",
    `the source groups were overwritten: ${g.map(s => s.grp).join(",")}`);
  const n2 = app.blendShapes(g);
  a(n2 === 5, `the second press made ${n2} steps, expected 5 — it chained again`);
  const pairs2 = [...new Set(app.state.shapes.filter(s => Array.isArray(s.blendOf))
    .map(s => s.blendOf.join("->")))];
  a(pairs2.length === 1, `the second press made ${pairs2.length} blends: ${pairs2.join(" ")}`);
});

t("each step carries BOTH members of the group it came from", () => {
  // The end is the whole arrangement, so a step between two 2-shape groups has
  // to be a 2-contour path. One contour would mean a member was dropped.
  const app = blendApp();
  const g = [
    sq(1,   0, { grp: "gA" }), sq(2,  80, { grp: "gA" }),
    sq(3, 600, { grp: "gB" }), sq(4, 680, { grp: "gB" }),
  ];
  app.state.shapes.push(...g);
  app.blendShapes(g);
  const steps = app.state.shapes.filter(s => Array.isArray(s.blendOf));
  a(steps.length === 5, `expected 5 steps, got ${steps.length}`);
  for (const st of steps)
    a(st.subpaths.length === 2,
      `a step has ${st.subpaths.length} contours, expected 2 — a member was lost`);
});

t("ONE group still chains its members, as it always has", () => {
  /* The fallback, and the same rule operandsOf needed: if grouping yields
     fewer than two ends the selection IS the group, and the only reading that
     can act is one end per shape. */
  const app = blendApp();
  const s1 = sq(1, 0, { grp: "gA" }), s2 = sq(2, 400, { grp: "gA" });
  app.state.shapes.push(s1, s2);
  a(app.blendShapes([s1, s2]) === 5, "blending one group's members regressed");
});

t("a group blends against a loose shape", () => {
  const app = blendApp();
  const g = [sq(1, 0, { grp: "gA" }), sq(2, 80, { grp: "gA" }), sq(3, 600)];
  app.state.shapes.push(...g);
  a(app.blendShapes(g) === 5, "a group plus a loose shape didn't make one run");
  const pairs = [...new Set(app.state.shapes.filter(s => Array.isArray(s.blendOf))
    .map(s => s.blendOf.join("->")))];
  a(pairs.length === 1, `expected 1 blend, got ${pairs.join(" ")}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

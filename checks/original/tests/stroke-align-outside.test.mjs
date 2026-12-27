/* Stroke alignment — OUTSIDE. Wave 9, slice 2.
 *
 * N+60 shipped INSIDE and said outside was its own session, for a structural
 * reason rather than a scheduling one: fill and stroke sit on ONE element, so
 * the clip that makes inside work would clip the fill away too. Inside gets
 * away with it because the fill is already inside the outline and loses
 * nothing. Outside cannot.
 *
 * SO THE ELEMENT IS SPLIT, and the stroke half is MASKED rather than clipped.
 * A clip cannot express "everything except this outline" in one region, and the
 * primitive branch hands its geometry over as MARKUP rather than as a `d`, so
 * the even-odd rect trick that would work for a path is not available there.
 * A mask does both, and one mechanism for both branches is the whole point of
 * rule 61 — two builders for one treatment drift.
 *
 * WHY NOT PAINT THE STROKE UNDER THE FILL, which needs no mask at all: it is
 * only exact when the fill is OPAQUE. With `fill: none` the inner half of the
 * doubled stroke has nothing covering it and outside renders as a centred
 * stroke at twice the width; with a translucent fill it shows through tinted.
 * Measured as a rule rather than as a number: the mask is exact for every fill,
 * the paint-under trick for exactly one of them.
 *
 * THE MEASURE is the emitted markup read back as paint. For a point in the
 * plane: the stroke element paints it if it is within half the emitted
 * stroke-width of the outline AND the mask does not black it out. That gives
 * an inward and an outward reach in px, which is what alignment actually means,
 * and it separates all three settings on one fixture:
 *
 *     centre    outward strokeW/2   inward strokeW/2
 *     inside    outward 0           inward strokeW
 *     outside   outward strokeW     inward 0
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const lift = (names, free) => {
  const keys = Object.keys(free);
  return new Function(...keys, names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")
    (...keys.map(k => free[k]));
};

/* A DIAGONAL closed outline (rule 13) at awkward coordinates (rule 12), so a
   band measured off it cannot be right by accident on an axis. */
const TRI = [[11.3, 7.9], [188.7, 121.4], [37.1, 191.6]];
const D_TRI = `M${TRI.map(v => v.join(" ")).join("L")}Z`;
const D_PRIM = '<rect width="200" height="200" rx="7"/>';

const FREE = {
  exportImgMap: null, brushMarkup: () => "", eqBody: () => "", tableMarkup: () => "",
  chartMarkup: () => "", mlMarkup: () => "", letterFxBody: () => "", cleanGroupMarkup: s => s,
  /* TYPE-AWARE (rule 34): a flat stub cannot vary "is this outline closed?",
     which is the gate outside shares with inside. */
  shapePath: ty => ty === "line" ? '<polyline points="0,0 200,200"/>'
                 : ty === "chevron" ? '<path d="M0 0L200 0L100 100"/>' : D_PRIM,
  widthProfileD: s => s.widthProfile ? "M0 0L1 1Z" : "",
  pathD: s => (s.subpaths || []).length ? D_TRI : "",
  fxFill: s => s.fill === "none" ? "none" : "#8FBCBB",
  fxStroke: () => "#3B4252",
  fxFilterAttr: () => "", textMarkup: () => "", dcol: c => c, dashArr: () => "0",
  escXml: s => s, truncToWidth: s => s, fontFam: () => "sans-serif", ICONS: {},
  svgFromDataUrl: () => null, contiguousGroups: () => new Set(), exportGroupIds: () => new Map(),
  /* Read from the source, never restated (rule 24). */
  STROKE_CAPS:  JSON.parse((/const STROKE_CAPS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"')),
  STROKE_JOINS: JSON.parse((/const STROKE_JOINS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"')),
  STROKE_ALIGNS: JSON.parse((/const STROKE_ALIGNS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"')),
};
const R = () => lift(["shapeMarkup", "shapeTransform", "strokeStyleAttrs",
                      "strokeAlignOf", "closedOutlineShape", "hasBrush"], FREE);

const ALIGNS = JSON.parse((/const STROKE_ALIGNS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"'));

const SW = 13;                                   // awkward, and not a round number
const closedPath = o => ({ id: 12, type: "path", x: 10, y: 20, w: 200, h: 200, rot: 0,
  fill: "#8FBCBB", stroke: "#3B4252", strokeW: SW, dash: "solid", opacity: 1, radius: 0, text: "",
  subpaths: [{ closed: true, pts: [{x:0,y:0},{x:1,y:1},{x:0,y:1}] }], ...o });
const prim = o => ({ id: 13, type: "rect", x: 10, y: 20, w: 200, h: 200, rot: 0,
  fill: "#8FBCBB", stroke: "#3B4252", strokeW: SW, dash: "solid", opacity: 1, radius: 7, text: "", ...o });

/* ---- read the emitted markup back as paint ---- */
const els = markup => markup.match(/<(?:path|rect|g|mask|clipPath)\b[^>]*(?:\/>|>)/g) || [];
const attr = (el, k) => { const m = new RegExp(`\\s${k}="([^"]*)"`).exec(el); return m ? m[1] : null; };
/* The element that actually draws the border. `transparent` is excluded on
   purpose and not as tidying: N+73 put an invisible HIT path first inside the
   group, carrying `stroke="transparent" stroke-width="8"`, and a reader that
   only skipped `none` measured the grab pad instead of the border — 4.000px on
   every alignment, which is how the canary caught it. */
const paintish = v => v && v !== "none" && v !== "transparent";
const strokeEl = markup => els(markup).find(e =>
  /^<path|^<rect|^<g/.test(e) && paintish(attr(e, "stroke")));
const fillEl = markup => els(markup).find(e =>
  /^<path|^<g/.test(e) && paintish(attr(e, "fill")) && !/^#(000|fff)/i.test(attr(e, "fill")));

const distToPoly = (pt, r) => { let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++){
    const A = r[i], B = r[j], vx = B[0]-A[0], vy = B[1]-A[1], L = vx*vx + vy*vy;
    const u = L ? Math.max(0, Math.min(1, ((pt[0]-A[0])*vx + (pt[1]-A[1])*vy)/L)) : 0;
    best = Math.min(best, Math.hypot(pt[0]-(A[0]+u*vx), pt[1]-(A[1]+u*vy)));
  } return best; };
const inPoly = (pt, r) => { let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++){
    const A = r[i], B = r[j];
    if ((A[1] > pt[1]) !== (B[1] > pt[1]) &&
        pt[0] < (B[0]-A[0])*(pt[1]-A[1])/(B[1]-A[1]) + A[0]) c = !c;
  } return c; };

/* Does the border element paint this point? Honours the clip (inside) and the
   mask (outside); the mask is read as "the black outline region is removed",
   and the mask's own RECT is honoured too, so a rect that does not reach far
   enough shows up as a band that stops short. */
function paints(markup, pt){
  const el = strokeEl(markup);
  if (!el) return false;
  const sw = +(attr(el, "stroke-width") || 0);
  if (!(distToPoly(pt, TRI) <= sw/2)) return false;
  const inside = inPoly(pt, TRI);
  if (/clip-path="url\(/.test(el)) return inside;            // clipped to the outline
  const mid = (/mask="url\(#([^)]+)\)"/.exec(el) || [])[1];
  if (!mid) return true;                                     // unclipped, unmasked: centred
  const mask = (new RegExp(`<mask id="${mid}"[\\s\\S]*?</mask>`).exec(markup) || [""])[0];
  a(mask, `the stroke names mask #${mid} but no such mask is emitted`);
  const rw = +attr(mask, "width"), rh = +attr(mask, "height");
  const rx = +attr(mask, "x"), ry = +attr(mask, "y");
  if (Number.isFinite(rw) && (pt[0] < rx || pt[1] < ry || pt[0] > rx + rw || pt[1] > ry + rh)) return false;
  /* READ THE MASK'S LUMINANCE, do not assume it. An earlier version of this
     returned `!inside` for any mask at all, which meant a mask painting the
     outline WHITE, or its backing rect BLACK, or omitting the outline copy
     entirely, all measured identical to a correct one — three sabotages
     survived against it. A mask shows where it is light and hides where it is
     dark, and the outline is painted over the rect, so the later of the two
     wins wherever they overlap. */
  /* An ABSENT fill is not black — it is "this reader cannot judge it", and
     conflating the two made a missing outline copy read as a present one. */
  const lum = c => !c ? null
                 : /^#?0{3,6}$/i.test(c.replace("#", "")) ? 0
                 : /^#?f{3,6}$/i.test(c.replace("#", "")) ? 1 : null;
  /* NOT wrapped in a `<g>` before scanning: the wrapper was itself matched as
     the mask's cover element, so every mask read as "outline blacked out"
     whatever it actually painted, and three sabotages survived against it. */
  const body = mask.slice(mask.indexOf(">") + 1);
  const backing = els(body).find(e => /^<rect/.test(e));
  const cover = els(body).find(e => /^<path|^<g/.test(e));
  const backLum = lum(backing && attr(backing, "fill"));
  a(backLum !== null, `the mask's backing rect is painted ${backing && attr(backing, "fill")}, which this reader cannot judge`);
  if (!inside) return backLum > 0.5;
  if (!cover) return backLum > 0.5;                          // nothing subtracts the outline
  const coverLum = lum(attr(cover, "fill"));
  a(coverLum !== null, `the mask's outline copy is painted ${attr(cover, "fill")}`);
  return coverLum > 0.5;
}
/* How far the border reaches in and out, measured by bisection on the normal
   at a point well away from any corner. */
function reach(markup){
  const A = TRI[0], B = TRI[1];
  const mx = (A[0]+B[0])/2, my = (A[1]+B[1])/2;
  const L = Math.hypot(B[0]-A[0], B[1]-A[1]);
  let nx = -(B[1]-A[1])/L, ny = (B[0]-A[0])/L;
  if (inPoly([mx + nx*0.5, my + ny*0.5], TRI)){ nx = -nx; ny = -ny; }   // n points OUT
  const walk = sign => { let lo = 0, hi = 4*SW;
    if (!paints(markup, [mx + nx*sign*1e-4, my + ny*sign*1e-4])) return 0;
    for (let k = 0; k < 40; k++){ const m = (lo+hi)/2;
      if (paints(markup, [mx + nx*sign*m, my + ny*sign*m])) lo = m; else hi = m; }
    return lo; };
  return { out: walk(1), in: walk(-1) };
}
const near = (v, want, tol, what) => a(Math.abs(v - want) <= tol,
  `${what} is ${v.toFixed(3)}px, not ${want}`);

/* ---- CANARY: the reader separates the three settings (rules 22, 66, 68) ---- */
t("CANARY: the reach measure tells centre, inside and outside apart", () => {
  const m = R();
  const c = reach(m.shapeMarkup(closedPath({ strokeAlign: "center" })));
  const i = reach(m.shapeMarkup(closedPath({ strokeAlign: "inside" })));
  near(c.out, SW/2, 0.01, "centre's outward reach");
  near(c.in,  SW/2, 0.01, "centre's inward reach");
  near(i.out, 0,    0.01, "inside's outward reach");
  near(i.in,  SW,   0.01, "inside's inward reach");
  a(Math.abs(c.out - i.out) > 1, "the measure cannot tell centre from inside going out");
});

/* ---- the setting exists ---- */
t("outside is offered alongside centre and inside", () => {
  a(ALIGNS.includes("outside"), `STROKE_ALIGNS is ${JSON.stringify(ALIGNS)}`);
  a(ALIGNS.includes("center") && ALIGNS.includes("inside"), "an existing alignment was dropped");
});

t("the panel offers outside and keeps the chosen one selected", () => {
  const row = (/<div class="frow"><label>Align<\/label>[\s\S]{0,1400}?<\/select><\/div>/.exec(pro) || [""])[0];
  a(row, "the Align row is no longer recognisable");
  /* The options are BUILT from a list, so `value="outside"` never appears in
     the source as a literal — an earlier version of this assertion looked for
     the rendered string in the source and failed against a correct build.
     Rule 7: this proves the option EXISTS, and the reach test above proves the
     setting is executed. */
  a(/\["outside"\s*,\s*"outside"\]/.test(row), "the Align dropdown does not list outside");
  const tight = row.replace(/\s/g, "");
  a(!/\(s\.strokeAlign==="inside"\)\?"inside":"center"/.test(tight),
    "the dropdown still normalises every non-inside value to centre, so outside can never show as selected");
  a(/STROKE_ALIGNS\.includes\(s\.strokeAlign\)/.test(tight),
    "the selected option is not decided by STROKE_ALIGNS, so the list and the panel can drift apart");
  /* And they must actually AGREE, not merely share a lookup: an alignment the
     panel offers but the renderer refuses is a control that does nothing, and
     one the renderer accepts but the panel hides is unreachable. */
  const offered = [...tight.matchAll(/\["([a-z]+)","[a-z]+"\]/g)].map(m => m[1]);
  a(offered.length === ALIGNS.length && offered.every(v => ALIGNS.includes(v)),
    `the panel offers ${JSON.stringify(offered)} but STROKE_ALIGNS is ${JSON.stringify(ALIGNS)}`);
});

/* ---- the gate, shared with inside ---- */
t("outside is accepted and refused on the same terms as inside", () => {
  const m = R();
  a(m.strokeAlignOf(closedPath({ strokeAlign: "outside" })) === "outside", "a closed path refused outside");
  a(m.strokeAlignOf(prim({ strokeAlign: "outside" })) === "outside", "a primitive refused outside");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "outside",
      subpaths: [{ closed: false, pts: [{x:0,y:0},{x:1,y:1}] }] })) === "center",
    "an OPEN path was given an outside border");
  a(m.strokeAlignOf(prim({ type: "line", strokeAlign: "outside" })) === "center",
    "a line was given an outside border");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "outside", stroke: "none" })) === "center",
    "a shape with no border was given an alignment");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "outside", widthProfile: { on: true } })) === "center",
    "a width profile, which already replaced the stroke, was given an alignment");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "sideways" })) === "center",
    "an unknown alignment no longer falls back to centre");
});

/* ---- THE BEHAVIOUR ---- */
t("an outside border sits entirely outside the edge", () => {
  const r = reach(R().shapeMarkup(closedPath({ strokeAlign: "outside" })));
  near(r.out, SW, 0.01, "outside's outward reach");
  near(r.in,  0,  0.01, "outside's inward reach");
});

t("a primitive gets the same treatment as a path", () => {
  const m = R().shapeMarkup(prim({ strokeAlign: "outside" }));
  const el = strokeEl(m);
  a(el, "a primitive with outside alignment emits no border element");
  a(+attr(el, "stroke-width") === SW * 2, `the primitive's border is ${attr(el, "stroke-width")}, not doubled`);
  a(/mask="url\(/.test(el), "the primitive's border is not masked");
  a(/<mask id=/.test(m), "no mask was emitted for the primitive");
  /* The primitive's mask has to contain a DARK copy of the shape's own
     geometry, or there is nothing subtracting the interior and outside renders
     as a centred double-width border. Checked structurally because the reach
     measure above is built on the path fixture's polygon and cannot read a
     rounded rect; the geometry string is the stub's, so a mask built from a
     second construction of the outline would not match it either (rule 61). */
  const mask = (/<mask id="[^"]*"[\s\S]*?<\/mask>/.exec(m) || [""])[0];
  a(mask.includes(D_PRIM),
    "the primitive's mask carries no copy of its own geometry, so nothing is subtracted");
  const cover = (new RegExp(`<g[^>]*>\\s*${D_PRIM.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).exec(mask) || [""])[0];
  a(/fill="#000"/.test(cover), `the primitive's mask paints its outline ${cover ? "not black" : "nowhere"}`);
});

t("the fill and the border are on separate elements, and only the border is masked", () => {
  const m = R().shapeMarkup(closedPath({ strokeAlign: "outside" }));
  const sEl = strokeEl(m), fEl = fillEl(m);
  a(sEl && fEl, "fill and border are not both present");
  a(sEl !== fEl, "fill and border are still on ONE element, so the mask eats the fill");
  a((attr(sEl, "fill") || "none") === "none", `the border element still fills with ${attr(sEl, "fill")}`);
  a(/mask="url\(/.test(sEl), "the border element is not masked");
  a(!/mask="url\(/.test(fEl), "the FILL is masked too, which erases it");
});

t("a shape with no fill still gets an outside border", () => {
  /* The case the paint-the-stroke-underneath shortcut cannot do: with nothing
     covering the inner half, that route renders a centred double-width stroke. */
  const r = reach(R().shapeMarkup(closedPath({ strokeAlign: "outside", fill: "none" })));
  near(r.out, SW, 0.01, "an unfilled shape's outward reach");
  near(r.in,  0,  0.01, "an unfilled shape's inward reach — the inner half is showing");
});

t("the mask reaches far enough for the widest join the shape can have", () => {
  const m = R().shapeMarkup(closedPath({ strokeAlign: "outside", join: "miter", miter: 9 }));
  const mask = (/<mask id="[^"]*"[^>]*>/.exec(m) || [""])[0];
  a(mask, "no mask element was emitted");
  const x = +attr(mask, "x"), w = +attr(mask, "width");
  a(Number.isFinite(x) && Number.isFinite(w), "the mask has no explicit region, so it falls back to a bbox");
  /* A doubled stroke of 2*SW reaches SW past the edge, and a miter of limit L
     reaches L*(2*SW)/2 = L*SW. DERIVED from the shape, not restated (rule 24) —
     and with an absolute floor beside it so the assertion cannot scale with a
     sabotage on the constant it reads (rule 71). */
  a(-x >= SW * 9, `the mask starts at ${x}, which does not cover a miter limit of 9 at width ${SW}`);
  a(-x >= 100, `the mask reaches only ${-x}px out — far too little for any join`);
  a(w >= 200 + 2 * SW * 9, `the mask is ${w} wide for a 200-wide shape`);
});

/* ---- GUARDS: green before and after ---- */
t("GUARD: centre and inside are untouched", () => {
  const m = R();
  const c = m.shapeMarkup(closedPath({ strokeAlign: "center" }));
  a(+attr(strokeEl(c), "stroke-width") === SW, "a centred border is no longer drawn at its own width");
  a(!/mask="url\(/.test(c), "a centred border acquired a mask");
  const i = m.shapeMarkup(closedPath({ strokeAlign: "inside" }));
  a(+attr(strokeEl(i), "stroke-width") === SW * 2, "an inside border is no longer doubled");
  a(/clip-path="url\(/.test(i), "an inside border no longer clips");
  a(!/<mask id=/.test(i), "an inside border acquired a mask");
});

t("GUARD: the dash pattern is still scaled by the REAL width, not the doubled one", () => {
  /* The doubled width is a rendering trick and must not leak into anything
     measured in stroke widths — the note N+60 left on the inside branch. */
  const src = grab("shapeMarkup");
  a(!/dashArr\(s\.dash,\s*sw\b/.test(src), "the dash pattern is being scaled by the doubled width");
  const n = (src.match(/dashArr\(s\.dash,\s*s\.strokeW/g) || []).length;
  a(n >= 2, `only ${n} dash call(s) pass the real width; both geometry branches need it`);
});

t("GUARD: the export carries the same alignment as the screen", () => {
  const m = R().shapeMarkup(closedPath({ strokeAlign: "outside" }), true);
  a(/<mask id=/.test(m), "the SVG export drops the mask, so an outside border exports centred");
  a(+attr(strokeEl(m), "stroke-width") === SW * 2, "the export draws the border at the wrong width");
});

t("GUARD: two shapes do not share one mask id", () => {
  const m = R();
  const a1 = m.shapeMarkup(closedPath({ id: 41, strokeAlign: "outside" }));
  const a2 = m.shapeMarkup(closedPath({ id: 42, strokeAlign: "outside" }));
  const id1 = (/<mask id="([^"]+)"/.exec(a1) || [])[1];
  const id2 = (/<mask id="([^"]+)"/.exec(a2) || [])[1];
  a(id1 && id2 && id1 !== id2, `both shapes emit mask id ${id1}`);
});

console.log(`${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

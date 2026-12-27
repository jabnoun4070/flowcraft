/* Gradients — fills and borders.
 *
 * The data model is Poster's, deliberately and exactly. Pro and Poster hand
 * documents to each other, so a gradient invented here with its own field
 * names would travel one way and arrive as a flat colour. The first section
 * therefore checks the CONTRACT against Poster's own source, not against a
 * copy of it written down here — a constant restated in a test can drift from
 * the thing it claims to pin without either side noticing.
 *
 * What this CANNOT cover, and the browser must: whether a gradient looks right
 * on a rotated shape, whether the angle turns the way the eye expects, whether
 * the stop markers land under the pointer, and whether the preview bar matches
 * the canvas.
 *
 * Run against a different build with:  FC_PRO=… FC_POSTER=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const poster = readFileSync(new URL(process.env.FC_POSTER || "../flowcraft-poster.html", import.meta.url), "utf8");

const grab = (src, n) => {
  const i = src.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const G = new Function([
  grab(pro, "gradStops"), grab(pro, "gradCSS"), grab(pro, "gradSVGDef"),
  grab(pro, "fxHasGrad"), grab(pro, "fxHasStrokeGrad"), grab(pro, "gradDefsMarkup"),
  grab(pro, "fxStroke"),
  "return { gradStops, gradCSS, gradSVGDef, fxHasGrad, fxHasStrokeGrad, gradDefsMarkup, fxStroke };",
].join("\n"))();

/* Poster's own def builder, lifted from Poster. The contract is checked by
   running BOTH and comparing output. */
const PosterDef = new Function([
  grab(poster, "gradStops"), grab(poster, "gradSVGDef"),
  "return gradSVGDef;",
].join("\n"))();

/* Awkward on purpose: three stops not two, out of order, positions that are
   not multiples of ten, and an angle that is neither 0, 90 nor 180 — the three
   angles at which a wrong axis mapping still looks right. */
const GRAD = { type:"linear", angle:37, stops:[
  { color:"#7A5CFF", pos:71.5 }, { color:"#3D6BFF", pos:4 }, { color:"#E5484D", pos:38.25 },
]};
const RAD = { type:"radial", cx:31, cy:78, stops:[{ color:"#111111", pos:0 }, { color:"#EEEEEE", pos:100 }] };

/* ---------------- 1. the contract with Poster ---------------- */

t("Pro and Poster build the SAME gradient def", () => {
  /* Compared by running Poster's own function, not by restating its output
     here. A literal copied into a test drifts silently from the thing it is
     supposed to pin. */
  for (const g of [GRAD, RAD, { type:"linear", angle:0, stops:GRAD.stops },
                   { type:"linear", angle:180, stops:GRAD.stops },
                   { type:"radial", stops:GRAD.stops }]){
    const mine = G.gradSVGDef("x1", g, "#000000");
    const theirs = PosterDef("x1", g, "#000000");
    a(mine === theirs, `the two pages disagree:\n  Pro    ${mine}\n  Poster ${theirs}`);
  }
});

t("the field names are Poster's, so a document survives the round trip", () => {
  // Renaming any of these silently turns a gradient into a flat colour on the
  // way across, which is a data-loss bug that looks like a rendering one.
  const src = codeOnly(pro);
  for (const k of ["fillType", "strokeType", "grad", "strokeGrad"])
    a(new RegExp(`["'\\.]${k}\\b`).test(src), `Pro no longer uses the field ${k}`);
  for (const k of ["fillType", "grad", "strokeGrad"])
    a(new RegExp(`["'\\.]${k}\\b`).test(codeOnly(poster)), `Poster does not use ${k} — the contract moved`);
  a(/type:"linear"\|"radial"/.test(pro) || /"linear"/.test(pro), "the type values changed");
});

/* ---------------- 2. stops ---------------- */

t("stops come back sorted, whatever order they went in", () => {
  const out = G.gradStops(GRAD);
  a(out.map(s => s.pos).join() === "4,38.25,71.5", `not sorted: ${out.map(s => s.pos).join()}`);
  a(out[0].color === "#3D6BFF", "sorting lost the colours' pairing with their positions");
});

t("fewer than two stops is filled in rather than rendered empty", () => {
  // A one-stop gradient is not a gradient, and an empty <linearGradient>
  // renders as BLACK — the shape goes dark for no visible reason.
  for (const g of [null, {}, { stops: [] }, { stops: [{ color:"#ABCDEF", pos:0 }] }]){
    const out = G.gradStops(g, "#123456");
    a(out.length >= 2, `${JSON.stringify(g)} gave ${out.length} stops`);
    a(out.every(s => s.color), "a stop came back with no colour");
  }
  a(G.gradStops({ stops: [{ color:"#ABCDEF", pos:0 }] })[0].color === "#ABCDEF",
    "the one stop that WAS given was thrown away");
  a(G.gradStops(null, "#123456")[0].color === "#123456",
    "the shape's own colour is not used as the first stop");
});

t("positions outside 0..100 are clamped, not rendered", () => {
  const out = G.gradStops({ stops:[{ color:"#fff", pos:-40 }, { color:"#000", pos:1e6 }] });
  a(out[0].pos === 0 && out[1].pos === 100, `not clamped: ${out.map(s => s.pos).join()}`);
  a(!/NaN|Infinity/.test(G.gradSVGDef("i", { stops:[{ color:"#fff", pos:NaN }, { color:"#000", pos:50 }] })),
    "a non-numeric position reached the def");
});

/* ---------------- 3. the angle ---------------- */

t("the angle maps CSS's clockwise-from-up onto SVG's vector", () => {
  /* Wrong by 90° is invisible at 0 and 180 and wrong everywhere else, which is
     exactly why those are the angles a careless fixture picks. */
  const at = ang => {
    const d = G.gradSVGDef("i", { type:"linear", angle:ang, stops:GRAD.stops });
    const m = /x1="([-\d.]+)%" y1="([-\d.]+)%" x2="([-\d.]+)%" y2="([-\d.]+)%"/.exec(d);
    a(m, `no coordinates in ${d}`);
    return m.slice(1).map(Number);
  };
  // 90° in CSS runs left→right.
  const [x1, y1, x2, y2] = at(90);
  near(x1, 0, 0.2, "x1 at 90°"); near(x2, 100, 0.2, "x2 at 90°");
  near(y1, 50, 0.2, "y1 at 90°"); near(y2, 50, 0.2, "y2 at 90°");
  // 180° runs top→bottom.
  const b = at(180);
  near(b[1], 0, 0.2, "y1 at 180°"); near(b[3], 100, 0.2, "y2 at 180°");
  near(b[0], 50, 0.2, "x1 at 180°");
  // and the two are not the same vector
  a(at(90).join() !== at(180).join(), "90° and 180° produce the same gradient");
});

t("every angle stays on the unit box and turns monotonically", () => {
  let prev = null, turns = 0;
  for (let ang = 0; ang <= 360; ang += 7){
    const d = G.gradSVGDef("i", { type:"linear", angle:ang, stops:GRAD.stops });
    const [x1, y1, x2, y2] = /x1="([-\d.]+)%" y1="([-\d.]+)%" x2="([-\d.]+)%" y2="([-\d.]+)%"/.exec(d)
      .slice(1).map(Number);
    near((x1 + x2) / 2, 50, 0.2, `the axis is off-centre at ${ang}°`);
    near((y1 + y2) / 2, 50, 0.2, `the axis is off-centre at ${ang}°`);
    const th = Math.atan2(y2 - 50, x2 - 50);
    if (prev != null && Math.abs(((th - prev + Math.PI*3) % (Math.PI*2)) - Math.PI) > 0.4) turns++;
    prev = th;
  }
  a(turns <= 1, `the gradient axis jumps ${turns} times as the angle sweeps`);
});

/* ---------------- 4. radial ---------------- */

t("radial uses its centre and ignores the angle", () => {
  const d = G.gradSVGDef("i", RAD);
  a(/^<radialGradient/.test(d), `not a radial def: ${d.slice(0, 30)}`);
  a(/cx="31%"/.test(d) && /cy="78%"/.test(d), `the centre was dropped: ${d}`);
  const spun = G.gradSVGDef("i", { ...RAD, angle: 200 });
  a(spun === d, "the angle changes a radial gradient");
});

t("a radial with no centre falls back to the middle", () => {
  const d = G.gradSVGDef("i", { type:"radial", stops:GRAD.stops });
  a(/cx="50%"/.test(d) && /cy="50%"/.test(d), `no default centre: ${d}`);
});

/* ---------------- 5. what reaches the canvas ---------------- */

t("a gradient fill and a gradient border get separate defs", () => {
  const s = { id: 42, fill:"#3D6BFF", stroke:"#E5484D", fillType:"gradient", strokeType:"gradient",
              grad: GRAD, strokeGrad: RAD };
  const m = G.gradDefsMarkup(s);
  a(/id="grf42"/.test(m) && /id="grs42"/.test(m), `both slots are not defined: ${m.slice(0, 80)}`);
  a(m.indexOf("grf42") !== m.indexOf("grs42"), "the two slots share one id and would overwrite each other");
  a(/<linearGradient id="grf42"/.test(m), "the fill slot lost its own type");
  a(/<radialGradient id="grs42"/.test(m), "the border slot lost its own type");
});

t("no gradient means no def at all", () => {
  // A document that uses none must not pay for any, and an empty def would
  // still be a live id that something could reference by accident.
  a(G.gradDefsMarkup({ id:1, fill:"#fff", stroke:"none" }) === "", "a solid shape emitted a def");
  a(G.gradDefsMarkup({ id:1, fillType:"solid", grad: GRAD }) === "",
    "a shape with stops but set to solid still emitted a def");
});

t("'none' is not a gradient, however the stops are set", () => {
  /* Otherwise turning the fill off leaves the gradient painted, and the ∅
     button appears to do nothing. */
  a(!G.fxHasGrad({ fillType:"gradient", fill:"none", grad: GRAD }), "a 'none' fill still paints a gradient");
  a(!G.fxHasStrokeGrad({ strokeType:"gradient", stroke:"none", strokeGrad: GRAD }),
    "a 'none' border still paints a gradient");
  a(G.fxHasGrad({ fillType:"gradient", fill:"#fff", grad: GRAD }), "a real gradient fill is not detected");
});

t("the border reference is only used when there IS a border gradient", () => {
  a(G.fxStroke({ id:7, stroke:"#123456" }) === "#123456", "a solid border stopped being its own colour");
  a(G.fxStroke({ id:7, stroke:"#123456", strokeType:"gradient", strokeGrad: GRAD }) === "url(#grs7)",
    "a gradient border does not reference its def");
});

t("both emission sites paint the border through fxStroke", () => {
  /* Two branches build a shape — paths and everything else — and a gradient
     wired into only one of them works on rectangles and not on pen strokes.
     Rule 15: the same idea in two places needs checking in two places. */
  const mk = codeOnly(grab(pro, "shapeMarkup"));
  /* N+73 hoisted the border paint into a `paint` local per branch so the
     outside case could reuse it across two elements, so the old inline
     `stroke="${(wpd||…)?"none":fxStroke(s)}"` shape no longer appears. The
     claim is unchanged — BOTH branches must route the border through
     `fxStroke` and the fill through `fxFill` — so it is re-anchored on the
     assignment rather than on the attribute (rule 41). */
  const paints = mk.match(/const paint = \(wpd \|\| s\.stroke === "none"\) \? "none" : ([A-Za-z]+\(s\));/g) || [];
  a(paints.length === 2, `expected two border paint sites, found ${paints.length}`);
  for (const e of paints) a(/fxStroke\(s\)/.test(e), `a border is emitted raw: ${e}`);
  const fills = (mk.match(/fill="\$\{fxFill\(s\)\}"/g) || []).length;
  /* Outside splits each branch into a fill element and a border element, so
     there are now two fill emissions per branch, not one. */
  a(fills === 4, `expected four fill emissions across the two branches, found ${fills}`);
});

t("a pattern beats a gradient rather than the two fighting", () => {
  // Both are fills and only one can be painted. Left to the order of two
  // ternaries this becomes whichever was written first.
  const F = new Function([grab(pro, "fxHasPattern"), grab(pro, "fxHasGrad"), grab(pro, "fxFill"),
    "return fxFill;"].join("\n"))();
  const s = { id:9, fill:"#fff", fillType:"gradient", grad:GRAD, pattern:{ on:true }, type:"rect" };
  a(F(s) === "url(#pat9)", `the pattern lost to the gradient: ${F(s)}`);
  a(F({ ...s, pattern:{ on:false } }) === "url(#grf9)", "without a pattern the gradient is not used");
});

t("the defs block carries gradients alongside filters and patterns", () => {
  const src = codeOnly(grab(pro, "fxDefsMarkup"));
  a(/gradDefsMarkup\(s\)/.test(src), "gradients never reach <defs> — they would render black");
});

/* ---------------- 6. the panel ---------------- */

t("fill and border share ONE editor rather than two near-copies", () => {
  // Two copies is how one of them gets fixed and the other does not.
  const src = codeOnly(grab(pro, "gradRow"));
  a(/GRAD_SLOT\[slot\]/.test(src), "the editor is not driven by the slot table");
  for (const ctl of ["gradtype", "gradcolor", "gradpos", "gradadd", "graddel", "gradshape", "gradangle"])
    a(new RegExp(`data-${ctl}="\\$\\{slot\\}"`).test(src), `${ctl} is not per-slot`);
  a(/gradRow\(s, "fill"\)/.test(pro) && /gradRow\(s, "stroke"\)/.test(pro),
    "the editor is not mounted for both slots");
});

t("switching back to solid keeps the stops", () => {
  /* Turning a gradient off to compare it against a flat colour must not cost
     the stops — that is a destructive act behind an innocuous-looking select. */
  const h = codeOnly(pro.slice(pro.indexOf('[data-gradtype]')));
  const off = h.slice(0, h.indexOf("renderFormat()"));
  a(/sh\[k\.type\] = "solid"/.test(off), "solid is not set");
  a(!/delete sh\[k\.grad\]|sh\[k\.grad\] = null/.test(off), "going back to solid throws the stops away");
});

t("a minimum of two stops is enforced in the UI as well as the engine", () => {
  const src = codeOnly(grab(pro, "gradRow"));
  a(/g\.stops\.length <= 2 \? " disabled"/.test(src), "the remove button is offered on a two-stop gradient");
  const h = codeOnly(pro.slice(pro.indexOf('[data-graddel]')));
  a(/if \(g\.stops\.length > 2\)/.test(h.slice(0, 400)), "removing can take a gradient below two stops");
});

t("moving a stop past its neighbour keeps editing the SAME stop", () => {
  /* The list is re-sorted on every edit, so a selection held as an INDEX
     silently starts editing a different stop the moment one crosses another. */
  const h = codeOnly(pro.slice(pro.indexOf('[data-gradpos]')));
  a(/gradSel\[slot\] = Math\.max\(0, sorted\.findIndex/.test(h.slice(0, 700)),
    "the selected stop is not tracked across a re-sort");
});

/* ---------------- 7. the two commands that had to learn about gradients ---- */

t("Shift+X swaps gradients instead of flattening them", () => {
  /* Flattening would make the swap destructive on any shape carrying one, and
     the loss only shows up after the undo stack has moved on. */
  const src = codeOnly(grab(pro, "swapFillStroke"));
  a(/s\.grad = s\.strokeGrad/.test(src) && /s\.strokeGrad = gf/.test(src),
    "the two gradients are not exchanged");
  a(/s\.fillType = \(s\.strokeType === "gradient"\)/.test(src), "the fill type does not follow the border's");
  a(!/if \(s\.fillType && s\.fillType !== "solid"\) s\.fillType = "solid"/.test(src),
    "the old flatten-to-solid is still there");
});

t("D clears a gradient, because a gradient IS the fill", () => {
  const src = codeOnly(grab(pro, "defaultFillStroke"));
  a(/s\.fillType = "solid"/.test(src) && /s\.strokeType = "solid"/.test(src),
    "reset leaves a gradient painted, so D appears to do nothing");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

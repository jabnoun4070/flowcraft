/* Bleed, and the unit model it stands on — Poster Wave 1, item 1.
 *
 * Bleed is the first Poster feature that needs to know what a millimetre is,
 * so it is the one that has to establish the unit model. The file's only unit
 * constant was `const MM = 3.7795275591` — a ten-digit literal written by hand
 * for px-per-mm at 96dpi, sitting next to a bare `96` in the @page line that
 * meant px-per-inch. Two numbers describing one coordinate space, neither
 * named. This suite pins the single derivation that replaces them, and every
 * number bleed reads through it.
 *
 * Two habits this file is built around:
 *   • Rule 71 — a check DERIVED from a constant scales with a sabotage on that
 *     constant. Every derived assertion here has a flat absolute twin.
 *   • Rule 88 — run the function. `renderGuides` is executed against a fake
 *     SVG node rather than read, because the question is not whether the
 *     bleed markup exists in the source but whether the early return lets
 *     control reach it.
 *
 * What this CANNOT cover, and the browser must: whether `clip-path: inset()`
 * with a NEGATIVE length actually paints artwork outside the paper in Chrome
 * and Safari, whether the dashed bleed rectangle is legible against the
 * workspace dots, and whether the legacy print path still emits exactly one
 * page now that artwork can sit outside the trim.
 *
 * Run against a different build with:  FC_POSTER=… node bleed.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const poster = readFileSync(new URL(process.env.FC_POSTER || "../flowcraft-poster.html", import.meta.url), "utf8");

/* The house `grab` matches `\nfunction NAME(` only. `exportPNG` is declared
   `async function`, so the plain form silently handed back the throwing stub —
   and the absence assertion below would have passed against it, which is
   exactly the hole rule 33 exists to plug. */
const grab = (src, n) => {
  let i = src.indexOf(`\nfunction ${n}(`);
  if (i < 0) i = src.indexOf(`\nasync function ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
/* Lift a whole `const NAME = …;` declaration, expression and all. The house
   `constOf` matches `= [0-9.]+;` only, which is exactly the shape this session
   is removing. */
const declOf = (n) => {
  const m = new RegExp(`\\nconst ${n}\\s*=\\s*[^;\\n]+;`).exec(poster);
  return m ? m[0] : `\nconst ${n} = (()=>{ throw new Error("${n} is not in this build"); })();`;
};
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const NAMES = ["mmToPx", "pxToMm", "bleedPx", "bleedBox", "canvasClipCSS",
               "applyCanvasClip", "bleedGuideMarkup", "newDoc"];
/* Rule 19: lift LAZILY. A top-level lift of a declaration that is not in the
   build throws before the first test runs, kills the file with a stack trace,
   and every assertion below silently stops being checked. The proxy defers the
   build to first use, so a missing name fails the test that wanted it. */
let _U = null, _Uerr = null;
const lift = () => {
  if (_Uerr) throw _Uerr;
  if (_U) return _U;
  try {
    _U = new Function(
      [declOf("PX_PER_IN"), declOf("MM_PER_IN"), declOf("MM"), declOf("BLEED_DEFAULT_MM"),
       ...NAMES.map(n => grab(poster, n)),
       `return { PX_PER_IN, MM_PER_IN, MM, BLEED_DEFAULT_MM, ${NAMES.join(",")} };`].join("\n"))();
  } catch (e){ _Uerr = e; throw e; }
  return _U;
};
const U = new Proxy({}, { get: (_, k) => lift()[k] });

/* ---------------- 1. the unit model ---------------- */

/* The whole point. One number describes the coordinate space; everything
   physical is derived from it. A second hand-written px-per-mm literal is the
   failure this item exists to prevent, so it is asserted as an absence over
   the WHOLE file — comments stripped, because a comment naming the old value
   would satisfy nothing and defeat this (rule 29). */
t("px-per-mm appears in the source exactly once, as a derivation", () => {
  const code = codeOnly(poster);
  const lits = code.match(/3\.779\d*/g) || [];
  a(lits.length === 0,
    `a hand-written px-per-mm literal is still in the source: ${lits.join(", ")}`);
  a(/const MM\s*=\s*PX_PER_IN\s*\/\s*MM_PER_IN\s*;/.test(code),
    "MM is not derived from PX_PER_IN / MM_PER_IN");
});

t("MM is px-per-mm at 96dpi — flat bound, independent of the derivation", () => {
  near(U.MM, 3.779527559055118, 1e-9, "MM");
});

t("the two base constants are the inch and the CSS pixel", () => {
  a(U.PX_PER_IN === 96, `PX_PER_IN is ${U.PX_PER_IN}, not 96`);
  a(U.MM_PER_IN === 25.4, `MM_PER_IN is ${U.MM_PER_IN}, not 25.4`);
});

/* An exact identity, not a tolerance: 25.4mm is one inch is 96px by
   definition, so this holds to the last bit or the model is wrong. */
t("mmToPx and pxToMm run, and one inch is 25.4mm is 96px", () => {
  near(U.mmToPx(25.4), 96, 1e-9, "mmToPx(25.4)");
  near(U.pxToMm(96), 25.4, 1e-9, "pxToMm(96)");
  near(U.mmToPx(0), 0, 0, "mmToPx(0)");
  /* Awkward value on purpose (rule 12): a round 10mm hides a factor swap that
     a value with no clean px image does not. */
  near(U.pxToMm(U.mmToPx(7.37)), 7.37, 1e-12, "mm round trip");
});

t("mmToPx and pxToMm survive garbage rather than emitting NaN", () => {
  a(Number.isFinite(U.mmToPx(undefined)), "mmToPx(undefined) is not finite");
  a(Number.isFinite(U.mmToPx("banana")), 'mmToPx("banana") is not finite');
  a(Number.isFinite(U.pxToMm(null)), "pxToMm(null) is not finite");
});

/* Rule 71's flat twin for the derivation: the canvas presets are rounded to
   whole pixels, so a wrong MM shows up as a different integer. A0 at 841×1189
   is the widest lever in the table — 3179 pins MM to ±5.9e-4. These are the
   numbers the shipped build produces today and they must not move. */
t("deriving MM does not move a single canvas preset", () => {
  const want = [[210, 794], [297, 1123], [420, 1587], [594, 2245], [841, 3179], [1189, 4494]];
  for (const [mm, px] of want)
    a(Math.round(mm * U.MM) === px, `${mm}mm rounds to ${Math.round(mm * U.MM)}px, not ${px}px`);
});

/* The bare 96 in the @page rule was px-per-inch spelled as a digit pair. It is
   the second unit constant the standing note warned about, and it is in a
   bounded window (rule 32) so this cannot pass on a 96 somewhere else. */
t("the print @page rule reads px-per-inch from the unit model, not a literal 96", () => {
  const i = poster.indexOf('$("#printBtn").onclick');
  a(i > 0, "the print button handler is not in this build");
  const win = codeOnly(poster.slice(i, i + 1600));
  a(/@page/.test(win), "the @page rule is not in the print handler window");
  a(/PX_PER_IN/.test(win), "the @page rule does not use PX_PER_IN");
  a(!/\/\s*96\b/.test(win), "a bare /96 is still in the print handler");
});

/* ---------------- 2. bleedPx — the reader ---------------- */

t("BLEED_DEFAULT_MM is 3, the print-trade default", () => {
  a(U.BLEED_DEFAULT_MM === 3, `BLEED_DEFAULT_MM is ${U.BLEED_DEFAULT_MM}, not 3`);
});

/* Derived and flat, side by side (rule 71). The flat number is what stops a
   sabotage on BLEED_DEFAULT_MM or on MM from dragging the expectation along
   with it. */
t("a document with no bleed field reads the 3mm default", () => {
  const got = U.bleedPx({ w: 1123, h: 794 });
  near(got, U.mmToPx(U.BLEED_DEFAULT_MM), 1e-12, "default bleed (derived)");
  near(got, 11.338582677165354, 1e-9, "default bleed (flat)");
});

/* The fixture that separates `c.bleed || default` from `c.bleed ?? default`.
   Those two rules agree on every value except zero, which is the one a user
   who does not want bleed will actually type (rule 72). */
t("an explicit zero is honoured, not treated as absent", () => {
  a(U.bleedPx({ w: 1123, h: 794, bleed: 0 }) === 0,
    "bleed: 0 fell back to the default — the reader is using || where it needs ??");
});

/* Rule 18: the fixture has to VARY the thing. A value that happens to equal
   the default proves only that something returned a number. */
t("an explicit non-default bleed is returned unchanged", () => {
  near(U.bleedPx({ w: 1123, h: 794, bleed: 42.5 }), 42.5, 0, "explicit bleed");
  near(U.bleedPx({ w: 1123, h: 794, bleed: 75.59055118110236 }), 75.59055118110236, 0, "20mm bleed");
});

t("a negative bleed clamps to zero rather than inverting the box", () => {
  a(U.bleedPx({ w: 1123, h: 794, bleed: -9 }) === 0, "a negative bleed was not clamped");
});

t("garbage falls back to the default and never to NaN", () => {
  for (const v of [NaN, "banana", {}, Infinity]){
    const got = U.bleedPx({ w: 1123, h: 794, bleed: v });
    a(Number.isFinite(got), `bleed: ${String(v)} produced ${got}`);
    near(got, 11.338582677165354, 1e-9, `bleed: ${String(v)}`);
  }
  a(Number.isFinite(U.bleedPx(undefined)), "bleedPx(undefined) is not finite");
});

/* ---------------- 3. bleedBox — the geometry ---------------- */

/* Deliberately not square (1123 ≠ 794), and 1123-794 = 329 is not 2*17.3, so
   no two candidate answers coincide. A square canvas cannot tell a bleed
   applied to the width from one applied to the height. */
t("the bleed box outsets both axes, and the two are measured separately", () => {
  const B = U.bleedBox({ w: 1123, h: 794, bleed: 17.3 });
  near(B.x, -17.3, 1e-12, "box x");
  near(B.y, -17.3, 1e-12, "box y");
  near(B.w, 1123 + 34.6, 1e-12, "box w");
  near(B.h, 794 + 34.6, 1e-12, "box h");
  a(Math.abs((B.w - B.h) - (1123 - 794)) < 1e-12,
    "the outset changed the aspect — it is not being applied equally to both axes");
});

t("a zero bleed makes the bleed box the trim box exactly", () => {
  const B = U.bleedBox({ w: 1123, h: 794, bleed: 0 });
  a(B.x === 0 && B.y === 0 && B.w === 1123 && B.h === 794,
    `zero bleed gave ${B.x},${B.y} ${B.w}x${B.h}`);
});

t("the bleed box outsets by the SAME value the reader reports", () => {
  const c = { w: 900, h: 1600 };
  const b = U.bleedPx(c), B = U.bleedBox(c);
  near(B.x, -b, 1e-12, "box x vs reader");
  near(B.w, 900 + 2 * b, 1e-12, "box w vs reader");
});

/* ---------------- 4. the canvas clip ---------------- */

/* The sign is the whole assertion. A positive inset clips INSIDE the trim —
   the exact inversion of the feature — and reads as plausible CSS. */
t("the clip is a NEGATIVE inset, so artwork is clipped at the bleed edge", () => {
  const css = U.canvasClipCSS({ w: 1123, h: 794, bleed: 17.3 });
  a(/^inset\(-17\.3px\)$/.test(css), `clip css is "${css}"`);
  const n = parseFloat(/inset\((-?[0-9.]+)px\)/.exec(css)[1]);
  a(n < 0, `the inset is ${n} — a non-negative inset clips inside the trim`);
});

t("a zero bleed clips exactly at the trim, as the shipped build does", () => {
  a(U.canvasClipCSS({ w: 1123, h: 794, bleed: 0 }) === "inset(0px)",
    `zero bleed gave "${U.canvasClipCSS({ w: 1123, h: 794, bleed: 0 })}"`);
});

t("the default 3mm clip matches the default bleed", () => {
  const css = U.canvasClipCSS({ w: 1123, h: 794 });
  near(parseFloat(/inset\((-?[0-9.]+)px\)/.exec(css)[1]), -11.338582677165354, 1e-9, "default clip");
});

/* Rule 88 — run the thing that writes the style, do not read it. */
t("applyCanvasClip writes clipPath onto the element it is given", () => {
  const el = { style: {} };
  U.applyCanvasClip(el, { w: 1123, h: 794, bleed: 17.3 });
  a(el.style.clipPath === "inset(-17.3px)", `clipPath is "${el.style.clipPath}"`);
});

/* Rule 23 — the tests above call the helper, which does not protect its call
   site. Bounded window (rule 32) on renderCanvas itself. */
t("renderCanvas applies the clip", () => {
  const fn = codeOnly(grab(poster, "renderCanvas"));
  a(/applyCanvasClip\s*\(\s*canvasEl\s*,/.test(fn),
    "renderCanvas does not call applyCanvasClip(canvasEl, …)");
});

/* clip-path is measured from the border box; `overflow:hidden` clips at the
   padding box and would win, pinning the artwork back at the trim however
   negative the inset. The two cannot both be there. */
t("#canvasEl no longer clips with overflow, which would override the clip path", () => {
  const rule = /#canvasEl\{([^}]*)\}/.exec(poster);
  a(rule, "#canvasEl has no rule in the stylesheet");
  a(!/overflow\s*:\s*hidden/.test(rule[1]),
    "#canvasEl still has overflow:hidden — artwork stays clipped at the trim");
});

/* The legacy print path emits a trim-sized @page. Artwork sitting outside the
   trim can paginate, which turns a one-page poster into two. Until item 3
   replaces window.print(), print clips at the trim. */
t("the print stylesheet forces the clip back to the trim", () => {
  const i = poster.indexOf("@media print");
  a(i > 0, "there is no print stylesheet");
  const win = poster.slice(i, poster.indexOf("}\n", poster.indexOf("#canvasEl", i)) + 2);
  a(/#canvasEl\{[^}]*clip-path\s*:\s*inset\(0\)\s*!important/.test(win),
    "the print rule does not pin #canvasEl's clip-path to inset(0)");
});

/* ---------------- 5. the canvas overlay — renderGuides, RUN ---------------- */

const fakeG = () => ({ _vb: "", style: {}, innerHTML: "",
                       setAttribute(k, v){ if (k === "viewBox") this._vb = v; } });
const runGuides = (canvas, opts = {}) => {
  const g = fakeG();
  const fn = new Function("$", "doc", "view", "alignGuides", "marqueeRect", "selectedLayers",
    [grab(poster, "bleedGuideMarkup"), declOf("PX_PER_IN"), declOf("MM_PER_IN"), declOf("MM"),
     declOf("BLEED_DEFAULT_MM"), grab(poster, "bleedPx"), grab(poster, "bleedBox"),
     grab(poster, "renderGuides"), "return renderGuides;"].join("\n"))(
    () => g, { canvas, grid: opts.grid || { on: false, size: 50 } }, { z: opts.z || 1 },
    opts.alignGuides || [], opts.marqueeRect || null, () => opts.sel || []);
  fn();
  return g;
};
const rects = html => [...html.matchAll(/<rect\b[^>]*>/g)].map(m => m[0]);
const attr = (tag, k) => { const m = new RegExp(`${k}="([^"]*)"`).exec(tag); return m ? m[1] : null; };
const pick = (html, marker) => rects(html).find(r => r.includes(marker));

t("with only a bleed set, the overlay still draws — the early return lets it through", () => {
  const g = runGuides({ w: 1123, h: 794, bleed: 17.3 });
  a(g.innerHTML !== "", "renderGuides returned nothing with a bleed set");
});

/* The question asked out loud: is the trim line still drawn? It has to be —
   once artwork extends past the paper edge, the paper edge stops marking the
   cut line. */
t("the trim rectangle is drawn, at the canvas box exactly", () => {
  const g = runGuides({ w: 1123, h: 794, bleed: 17.3 });
  const r = pick(g.innerHTML, 'data-trim');
  a(r, "no trim rectangle in the overlay");
  a(attr(r, "x") === "0" && attr(r, "y") === "0", `trim rect at ${attr(r, "x")},${attr(r, "y")}`);
  a(attr(r, "width") === "1123" && attr(r, "height") === "794",
    `trim rect is ${attr(r, "width")}x${attr(r, "height")}`);
});

t("the bleed rectangle is drawn OUTSIDE the trim, on both axes", () => {
  const g = runGuides({ w: 1123, h: 794, bleed: 17.3 });
  const r = pick(g.innerHTML, 'data-bleed');
  a(r, "no bleed rectangle in the overlay");
  near(+attr(r, "x"), -17.3, 1e-9, "bleed rect x");
  near(+attr(r, "y"), -17.3, 1e-9, "bleed rect y");
  near(+attr(r, "width"), 1123 + 34.6, 1e-9, "bleed rect width");
  near(+attr(r, "height"), 794 + 34.6, 1e-9, "bleed rect height");
});

t("the two rectangles are visually distinguishable", () => {
  const g = runGuides({ w: 1123, h: 794, bleed: 17.3 });
  const tr = pick(g.innerHTML, 'data-trim'), br = pick(g.innerHTML, 'data-bleed');
  a(attr(tr, "stroke") !== attr(br, "stroke") || attr(br, "stroke-dasharray"),
    "the trim and bleed rectangles are drawn identically");
  a(attr(tr, "fill") === "none" && attr(br, "fill") === "none",
    "a filled boundary rectangle would cover the artwork it is describing");
});

/* Rule 87 — the default 3mm is 11.34px and the overlay already pads its
   viewBox by 30px, so a 3mm fixture cannot see this at all. 20mm can. */
t("the overlay's viewBox reaches the bleed box, at a bleed wider than the 30px pad", () => {
  const b = 75.59055118110236;                        // 20mm
  a(b > 30, "the fixture no longer exceeds the overlay pad — it cannot test this");
  const g = runGuides({ w: 1123, h: 794, bleed: b });
  const [vx, vy, vw, vh] = g._vb.split(/\s+/).map(Number);
  a(vx <= -b, `viewBox starts at ${vx}, which crops the bleed rectangle at ${-b}`);
  a(vy <= -b, `viewBox starts at ${vy}, which crops the bleed rectangle at ${-b}`);
  a(vx + vw >= 1123 + b, `viewBox ends at ${vx + vw}, short of ${1123 + b}`);
  a(vy + vh >= 794 + b, `viewBox ends at ${vy + vh}, short of ${794 + b}`);
});

/* The reduction that makes this change safe: at zero bleed the overlay is
   byte-for-byte what the shipped build draws, including the empty early
   return. */
t("at zero bleed the overlay is empty, exactly as before", () => {
  const g = runGuides({ w: 1123, h: 794, bleed: 0 });
  a(g.innerHTML === "", `zero bleed drew ${g.innerHTML.length} chars of overlay`);
});

t("at zero bleed the grid still draws, and draws no boundary rectangles", () => {
  const g = runGuides({ w: 1123, h: 794, bleed: 0 }, { grid: { on: true, size: 50 } });
  a(/<path /.test(g.innerHTML), "the grid stopped drawing");
  a(!pick(g.innerHTML, 'data-trim') && !pick(g.innerHTML, 'data-bleed'),
    "a boundary rectangle was drawn at zero bleed");
});

/* Zoom: the overlay scales its stroke widths by 1/z so lines stay hairline.
   A boundary drawn at a fixed width would be invisible zoomed out and a slab
   zoomed in. Two zooms, because one cannot show a number is moving. */
t("the boundary stroke width tracks the zoom, like every other guide", () => {
  const w1 = attr(pick(runGuides({ w: 1123, h: 794, bleed: 17.3 }, { z: 1 }).innerHTML, 'data-bleed'), "stroke-width");
  const w4 = attr(pick(runGuides({ w: 1123, h: 794, bleed: 17.3 }, { z: 4 }).innerHTML, 'data-bleed'), "stroke-width");
  a(+w1 > 0 && +w4 > 0, `stroke widths ${w1} / ${w4}`);
  near(+w1 / +w4, 4, 1e-6, "stroke width ratio between zoom 1 and zoom 4");
});

/* ---------------- 6. the document model ---------------- */

t("a new document records its bleed explicitly", () => {
  const d = U.newDoc();
  a(d.canvas.bleed !== undefined, "newDoc did not write a bleed");
  near(d.canvas.bleed, U.mmToPx(U.BLEED_DEFAULT_MM), 1e-12, "newDoc bleed (derived)");
  near(d.canvas.bleed, 11.338582677165354, 1e-9, "newDoc bleed (flat)");
});

/* Bleed lives on `canvas`, beside w and h, because Wave 2 makes w and h
   per-page and bleed has to travel with them without a migration. */
t("bleed is stored on doc.canvas, not as a new top-level key", () => {
  const d = U.newDoc();
  a(d.bleed === undefined, "a top-level doc.bleed exists as well — there are now two");
  a(Object.prototype.hasOwnProperty.call(d.canvas, "bleed"), "doc.canvas has no bleed");
});

/* ---------------- 7. what bleed must NOT touch ---------------- */

/* Rule 33 — an absence assertion needs an existence check in front of it, or
   it passes against a build where the whole function is missing. */
t("PNG export is unchanged by bleed, and still exports at the trim size", () => {
  const fn = grab(poster, "exportPNG");
  a(/toDataURL/.test(fn) && /c\.w/.test(fn), "exportPNG is not the real function in this build");
  const code = codeOnly(fn);
  a(!/bleed/i.test(code),
    "exportPNG now reads bleed — the PNG size was decided to be trim-only in Wave 1 item 1");
});

/* The preload exists because a print snapshot taken mid font-swap captures the
   fallback face. Nothing in bleed should have disturbed it. */
/* Matching /F\.preload/ is not enough: the guard `if (F && F.preload)` holds
   that string, so an assertion looking for it stays green against a handler
   whose CALL has been deleted. Measured — that sabotage survived. Match the
   awaited call, and check it happens BEFORE the @page rule is written, since
   the whole point is that the snapshot waits for the real face. */
t("the print path still awaits the font preload, before the snapshot", () => {
  const i = poster.indexOf('$("#printBtn").onclick');
  a(i > 0, "the print button handler is not in this build");
  const win = poster.slice(i, i + 1600);
  const call = win.search(/await\s+F\.preload\s*\(/);
  a(call >= 0, "the print handler no longer awaits FCFonts.preload");
  const page = win.indexOf("@page");
  a(page > call, "the @page rule is written before the fonts are awaited");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

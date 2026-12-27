/* Stroke alignment — INSIDE. Wave 9, slice 1.
 *
 * WHAT A USER ASKED FOR. A border currently straddles the edge: half inside,
 * half outside. A 120px square with a 20px border is silently 140px across.
 * "Inside" keeps it 120 and eats into the fill instead, which is what you want
 * when things have to line up.
 *
 * HOW, and why NOT by offsetting the path. `BACKLOG.md` said this had to be
 * Offset Path plus Outline Stroke internally. That is a plan, and rule 37 says
 * a plan is a hypothesis. Measured on `offsetPolyXY` before anything was built:
 * the offset of a flattened curve is only as round as the flattening, and the
 * chord error is FLAT in the stroke width — 0.8555px at every one of hw = 1, 4,
 * 10 and 25 on a 24-point circle, 0.0134 at 192 points. So an offset-built
 * border on a small circle sits nearly a pixel off the curve it belongs to, and
 * no amount of stroke width makes it better or worse.
 *
 * SVG can do this exactly instead, with no geometry at all: draw the stroke at
 * DOUBLE the width and clip it to the shape's own outline. The outer half is
 * cut away and what is left is a band of exactly `strokeW` running inward from
 * the edge. Renderer-exact on curves, and joins and caps come free.
 *
 * WHY INSIDE IS THE CHEAP HALF. Fill and stroke live on ONE element here, so
 * clipping the element clips the fill too. Inside, the fill is inside the
 * outline already and loses nothing. OUTSIDE would delete the fill, so it needs
 * the element split in two — a change that lands on gradients, effects, border
 * brushes, width profiles and both exporters. Deliberately a separate session.
 *
 * WHAT THIS CANNOT COVER, and a browser must: whether the clipped edge is
 * pixel-clean at the boundary, and how a miter join looks on a concave corner.
 * The join geometry is the RENDERER's, which is the whole argument for this
 * route, and there is no renderer here.
 *
 * The alignment is REFUSED rather than half-applied on anything whose outline
 * is not closed, or whose stroke has been replaced by a width profile. A
 * refusal that renders as plain centre alignment is the honest failure; a clip
 * against an open path would swallow the stroke entirely.
 *
 * No async tests, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

/* Lifted LAZILY; a missing name becomes a THROWING STUB rather than a
   top-level crash, which would print no summary line and read to the sabotage
   runner as zero failures (rules 19, 26). */
const grab = n => {
  let i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const lift = (names, free = {}) => {
  const keys = Object.keys(free);
  return new Function(...keys, names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")
    (...keys.map(k => free[k]));
};

/* The geometry stubs hand back DISTINCTIVE strings, because the claim under
   test is that the clip is built from the SAME geometry as the body. A stub
   returning "" would let a clip built from nothing pass (rule 8). */
const D_PATH = "M0 0L120 0L120 120L0 120Z";
const D_PRIM = '<rect width="120" height="120" rx="6"/>';
const D_DIAMOND = '<path d="M60 0L120 60L60 120L0 60Z"/>';
const FREE = {
  exportImgMap: null,
  brushMarkup: () => "",
  eqBody: () => "", tableMarkup: () => "", chartMarkup: () => "", mlMarkup: () => "",
  letterFxBody: () => "", cleanGroupMarkup: s => s,
  widthProfileD: s => s.widthProfile ? "M0 0L1 1Z" : "",
  pathD: () => D_PATH,
  fxFill: () => "#8FBCBB", fxStroke: () => "#3B4252",
  /* TYPE-AWARE, because "is this outline closed?" is derived from what
     shapePath emits and a stub that always hands back a <rect> cannot vary it.
     Written flat first, and three sabotages survived on exactly that (rule 34):
     an open polyline, an unclosed `d`, and a closed `d` all have to be
     reachable or the check is only ever asked one question. */
  shapePath: t => t === "line"    ? '<polyline points="0,0 120,120"/>'
                : t === "chevron" ? '<path d="M0 0L120 0L60 60"/>'
                : t === "diamond" ? D_DIAMOND
                : D_PRIM,
  fxFilterAttr: () => "", textMarkup: () => "", dcol: c => c,
  /* dashArr is handed the width it should scale the pattern by. It is stubbed
     to REPORT that width rather than a dash string, because "did the doubled
     width leak into the dash pattern?" is the one thing the markup alone
     cannot show. */
  dashArr: (dash, w) => `DASHW:${w}`,
  escXml: s => s, truncToWidth: s => s, fontFam: () => "sans-serif", ICONS: {},
  svgFromDataUrl: () => null, contiguousGroups: () => new Set(), exportGroupIds: () => new Map(),
  /* Read out of the source, never restated (rule 24): the panel and the
     renderer agreeing on the list is the point, and an inlined copy here would
     make a change in the page invisible. */
  STROKE_CAPS:  JSON.parse((/const STROKE_CAPS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"')),
  STROKE_JOINS: JSON.parse((/const STROKE_JOINS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"')),
  STROKE_ALIGNS: JSON.parse((/const STROKE_ALIGNS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"')),
};
/* `hasBrush` is LIFTED, not stubbed to false: a border brush REPLACES the
   plain border, and a stub that always says "no brush" cannot ask the question
   the browser asked (rule 43 — a stub kinder than the real thing hides the bug
   it was written to find). */
const R0 = () => lift(["shapeMarkup", "shapeTransform", "strokeStyleAttrs",
                      "strokeAlignOf", "closedOutlineShape", "hasBrush"], FREE);
/* The hit area is emitted FIRST inside the group, and it now carries its own
   stroke-width, linejoin and linecap. Every matcher in this file is about the
   BODY, and an unbounded match over the whole markup reads the hit area's
   attributes instead — rule 32 applied to markup, and rule 41: a new element
   made existing anchors ambiguous. Strip it here rather than bounding each
   matcher separately. `path-hit-area.test.mjs` owns the hit area itself, so
   nothing is left unwatched by removing it here. */
const stripHit = out => out.replace(/<(?:rect|path)\b[^>]*fill="transparent"[^>]*\/>/, "");
const R = () => { const m = R0(); return { ...m, shapeMarkup: (s, e) => stripHit(m.shapeMarkup(s, e)) }; };

const closedPath = o => ({ id: 12, type: "path", x: 10, y: 20, w: 120, h: 120, rot: 0,
  fill: "#8FBCBB", stroke: "#3B4252", strokeW: 7, dash: "solid", opacity: 1, text: "",
  subpaths: [{ closed: true, pts: [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}] }], ...o });
const prim = o => ({ id: 13, type: "rounded", x: 10, y: 20, w: 120, h: 120, rot: 0, radius: 6,
  fill: "#8FBCBB", stroke: "#3B4252", strokeW: 7, dash: "solid", opacity: 1, text: "", ...o });

/* The two branches put the evenodd rule in different places — on the clipPath
   element for a primitive, on the inner <path> for a path shape — so the
   matcher must not insist on `id="…">` with nothing between. Written the tight
   way first, it reported "no clipPath emitted" for markup that had one. */
const clipDefOf = out => {
  const m = /<clipPath id="([^"]+)"([^>]*)>([\s\S]*?)<\/clipPath>/.exec(out);
  return m ? { id: m[1], all: m[0], inner: m[3] } : null;
};
const clipRefOf = out => /clip-path="url\(#([^)]+)\)"/.exec(out);
const strokeWOf  = out => { const m = /stroke-width="([^"]+)"/.exec(out); return m ? +m[1] : null; };

/* ---------- the gate: where alignment means something ---------- */

t("a closed path and a primitive accept inside; an open path does not", () => {
  const m = R();
  a(m.strokeAlignOf(closedPath({ strokeAlign: "inside" })) === "inside", "a closed path refused inside");
  a(m.strokeAlignOf(prim({ strokeAlign: "inside" })) === "inside", "a primitive refused inside");
  const open = closedPath({ strokeAlign: "inside",
    subpaths: [{ closed: false, pts: [{x:0,y:0},{x:1,y:1}] }] });
  a(m.strokeAlignOf(open) === "center", "an OPEN path was given an inside border — the clip would swallow it");
  const mixed = closedPath({ strokeAlign: "inside", subpaths: [
    { closed: true,  pts: [{x:0,y:0},{x:1,y:0},{x:1,y:1}] },
    { closed: false, pts: [{x:0,y:0},{x:1,y:1}] }] });
  a(m.strokeAlignOf(mixed) === "center", "one open subpath among closed ones was not enough to refuse");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "inside", subpaths: [] })) === "center",
    "a path with NO subpaths was called closed — `every` is vacuously true on an empty list");
  /* The primitive side of the same question, asked three ways, because it is
     answered from what shapePath EMITS rather than from a list of type names. */
  a(m.strokeAlignOf(prim({ type: "line", strokeAlign: "inside" })) === "center",
    "a polyline outline was called closed");
  a(m.strokeAlignOf(prim({ type: "chevron", strokeAlign: "inside" })) === "center",
    "a `d` with no Z was called closed");
  a(m.strokeAlignOf(prim({ type: "diamond", strokeAlign: "inside" })) === "inside",
    "a `d` that DOES close was refused — the check answers no to everything");
});

t("alignment is refused where there is no stroke to align", () => {
  const m = R();
  a(m.strokeAlignOf(closedPath({ strokeAlign: "inside", stroke: "none" })) === "center", "aligned a stroke of none");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "inside", strokeW: 0 })) === "center", "aligned a zero-width stroke");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "inside", widthProfile: [[0,1],[1,0.2]] })) === "center",
    "aligned a stroke that a width profile has already replaced with a filled outline");
});

t("centre is the default and an unknown value falls back to it", () => {
  const m = R();
  a(m.strokeAlignOf(closedPath()) === "center", "a shape with no strokeAlign is not centred");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "center" })) === "center", "explicit centre changed meaning");
  /* N+60 pinned outside to CENTRE here, because half-applying it would have
     been worse than ignoring it. N+73 implemented it, so the pin is obsolete
     and this now checks the opposite. `stroke-align-outside.test.mjs` owns the
     behaviour; what is checked here is only that this slice's fallback did not
     swallow it. */
  a(m.strokeAlignOf(closedPath({ strokeAlign: "outside" })) === "outside",
    "outside is implemented as of N+73 and is being forced back to centre");
  a(m.strokeAlignOf(closedPath({ strokeAlign: "banana" })) === "center", "a junk value was accepted");
  a(m.strokeAlignOf(null) === "center", "a null shape threw or was aligned");
});

t("a border brush replaces the border, so there is nothing left to align", () => {
  /* REPORTED FROM A BROWSER: inside alignment works on a plain border and does
     nothing under a border brush. It is not a rendering fault — `shapeMarkup`
     blanks the stroke when a brush replaces it, so by the time anything is
     drawn there is no border to put anywhere. The fault was that the PANEL went
     on offering the choice. Answered here rather than in the renderer, so every
     caller gets the same answer. */
  const m = R();
  const brushed = closedPath({ strokeAlign: "inside", brush: { on: true, kind: "dot" } });
  a(m.strokeAlignOf(brushed) === "center",
    "a shape whose border is a brush was still told its border is aligned inside");
  const kept = closedPath({ strokeAlign: "inside", brush: { on: true, kind: "dot", keepStroke: true } });
  a(m.strokeAlignOf(kept) === "inside",
    "the plain border is kept underneath, so it is exactly the thing alignment applies to");
  const off = closedPath({ strokeAlign: "inside", brush: { on: false, kind: "dot" } });
  a(m.strokeAlignOf(off) === "inside", "a brush that is switched OFF refused the alignment");
});

t("the panel does not offer an alignment the brush will swallow", () => {
  /* Bounded on the row (rule 32), and it proves the disabling is WRITTEN, not
     that the select greys out — that is a browser's job (rule 7). */
  const i = pro.indexOf('data-p="strokeAlign"');
  a(i > 0, "no strokeAlign control in the panel");
  const start = pro.lastIndexOf('<div class="frow"', i);
  const end = pro.indexOf("</div>", i);
  const win = pro.slice(start, end + 6);
  a(/hasBrush\(/.test(win), "the Align row does not ask whether a brush has replaced the border");
  a(/disabled/.test(win), "the Align row is never disabled, so it offers a choice that does nothing");
  a(/keepStroke/.test(win), "the row does not name the setting that brings the choice back");
});

/* ---------- the markup, run rather than matched ---------- */

t("a centred border emits no clip and the width it was given", () => {
  const m = R();
  const out = m.shapeMarkup(closedPath());
  a(!clipDefOf(out), "a centred shape emitted a clipPath");
  a(!clipRefOf(out), "a centred shape referenced a clipPath");
  a(strokeWOf(out) === 7, `centred stroke-width is ${strokeWOf(out)}, not 7`);
});

t("a centred PRIMITIVE emits no clip either", () => {
  /* The two branches are separate code and a sabotage on one is invisible to a
     test of the other (rule 15). Written only for the path branch first, and
     "a centred shape gets a clip anyway" survived on the primitive one. */
  const m = R();
  const out = m.shapeMarkup(prim());
  a(!clipDefOf(out), "a centred primitive emitted a clipPath");
  a(!clipRefOf(out), "a centred primitive referenced a clipPath");
  a(strokeWOf(out) === 7, `centred primitive stroke-width is ${strokeWOf(out)}, not 7`);
});

t("an inside border is drawn at DOUBLE width and clipped to its own outline", () => {
  const m = R();
  const out = m.shapeMarkup(closedPath({ strokeAlign: "inside" }));
  a(strokeWOf(out) === 14, `inside stroke-width is ${strokeWOf(out)}, not double the 7 it was given`);
  const def = clipDefOf(out), ref = clipRefOf(out);
  a(def, "no clipPath was emitted for an inside border");
  a(ref, "the clipPath was defined but nothing referenced it");
  a(def.id === ref[1], `the reference points at ${ref[1]} but the definition is ${def.id}`);
  a(def.inner.includes(D_PATH), "the clip was not built from the shape's own path data");
});

t("the clip carries evenodd, or a shape with a hole loses its hole", () => {
  const m = R();
  const def = clipDefOf(m.shapeMarkup(closedPath({ strokeAlign: "inside" })));
  a(def, "no clipPath emitted");
  a(/clip-rule="evenodd"/.test(def.all),
    "the clip has no evenodd rule, so it disagrees with the body's fill-rule on a compound path");
});

t("a primitive clips against the same geometry its body draws", () => {
  const m = R();
  const out = m.shapeMarkup(prim({ strokeAlign: "inside" }));
  const def = clipDefOf(out), ref = clipRefOf(out);
  a(def && ref && def.id === ref[1], "the primitive branch did not emit a matching clip");
  a(def.inner.includes(D_PRIM), "the primitive's clip was not built from shapePath's own output");
  a(strokeWOf(out) === 14, `primitive inside stroke-width is ${strokeWOf(out)}, not 14`);
});

t("the DASH pattern is still scaled by the real width, not the doubled one", () => {
  /* The doubling is a rendering trick and must not leak into anything measured
     in stroke widths. A dash array built from 14 would double every dash and
     every gap, which reads as a different dash style rather than a bug. */
  const m = R();
  const out = m.shapeMarkup(closedPath({ strokeAlign: "inside" }));
  a(/DASHW:7\b/.test(out), `the dash pattern was scaled by ${(/DASHW:([\d.]+)/.exec(out)||[])[1]}, not by 7`);
  a(!/DASHW:14\b/.test(out), "the doubled width leaked into the dash pattern");
});

t("two shapes on a page get two different clip ids", () => {
  /* `byId` is scoped to the page and ids restart at 1 on each new page (rule
     31), which is why this matches the cclip convention already in the file
     rather than inventing a document-wide key. Within a page it must separate. */
  const m = R();
  const one = clipDefOf(m.shapeMarkup(closedPath({ id: 41, strokeAlign: "inside" })));
  const two = clipDefOf(m.shapeMarkup(closedPath({ id: 42, strokeAlign: "inside" })));
  a(one && two, "one of the two shapes emitted no clip");
  a(one.id !== two.id, `both shapes claimed clip id ${one.id}`);
});

t("the clip travels with the shape, so an export cannot forget it", () => {
  /* Same reasoning as the image mask: a def written into one exporter's <defs>
     is a def the other exporter does not know about. Emitted inside the
     shape's own <g>, it is carried by whoever carries the shape. */
  const m = R();
  const out = m.shapeMarkup(closedPath({ strokeAlign: "inside" }), true);
  const g = /<g class="shape"[^>]*>([\s\S]*)<\/g>$/.exec(out);
  a(g, "shapeMarkup no longer wraps the shape in a <g class=\"shape\">");
  a(/<clipPath/.test(g[1]), "the clipPath was emitted outside the shape's own group");
});

t("refused alignment renders EXACTLY as centre, byte for byte", () => {
  /* A refusal that renders nearly-centre is worse than one that renders
     centre: it would look like a working feature that is slightly wrong. */
  const m = R();
  for (const o of [{ stroke: "none" }, { strokeW: 0 }, { widthProfile: [[0,1],[1,0.3]] },
                   { subpaths: [{ closed: false, pts: [{x:0,y:0},{x:1,y:1}] }] }]){
    const plain = m.shapeMarkup(closedPath(o));
    const asked = m.shapeMarkup(closedPath({ ...o, strokeAlign: "inside" }));
    a(plain === asked, `a refused inside border differs from centre for ${JSON.stringify(Object.keys(o))}`);
  }
});

/* ---------- the panel ---------- */

t("the format panel offers the control, and stores it as a plain key", () => {
  /* A source assertion on a BOUNDED window (rule 32): it proves the control
     exists and is wired to the flat `data-p` writer, not that clicking it
     works. Anything more is a browser's job. */
  const i = pro.indexOf('data-p="strokeAlign"');
  a(i > 0, "no strokeAlign control in the panel");
  /* Bounded on the enclosing row, not on a character count (rule 32). Written
     as +/-400 chars first, it reported "does not offer both alignments" for a
     row that offers both — the control's own title text is longer than the
     window was. */
  const start = pro.lastIndexOf('<div class="frow"', i);
  const end = pro.indexOf("</div>", i);
  a(start > 0 && end > i, "the strokeAlign control is not inside a panel row");
  const win = pro.slice(start, end + 6);
  a(/<select[^>]*data-p="strokeAlign"/.test(win), "strokeAlign is not a select");
  /* The offered values are DERIVED from STROKE_ALIGNS rather than restated
     (rules 24, 25): the constant and the panel agreeing is the thing worth
     pinning, and a list spelled out here would go red for the next alignment
     with a message about the wrong thing. When outside lands it must land in
     both places or this names which one is missing. */
  const want = FREE.STROKE_ALIGNS;
  a(want.length >= 2, `STROKE_ALIGNS has ${want.length} entries — the panel cannot offer a choice`);
  const missing = want.filter(v => !win.includes(`"${v}"`));
  a(!missing.length, `STROKE_ALIGNS offers ${missing.join(", ")} but the panel row does not`);
  const extra = (win.match(/"(center|inside|outside)"/g) || [])
    .map(q => q.slice(1, -1)).filter(v => !want.includes(v));
  a(!extra.length, `the panel offers ${extra.join(", ")}, which STROKE_ALIGNS does not`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

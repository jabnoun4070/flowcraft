/* Shape effects in Pro (backlog 3.5) — glow/neon, inner bevel, pattern and
 * image-texture fills.
 *
 * Not a port of Poster's code. Poster composites HTML and builds these out of
 * CSS `filter:` and `mix-blend-mode`; Pro draws SVG, where CSS filters do not
 * apply at all and — worse — would vanish from the SVG export while still
 * showing on screen. So these are SVG <filter> and <pattern> chains, and what
 * this file checks is the two things about them that fail silently:
 *
 *   1. ONE filter per shape. SVG honours a single `filter` attribute, so a
 *      shape with both a shadow and a glow needs both in the same chain or the
 *      second one just doesn't happen.
 *   2. The bevel is INNER. Both its rims start from SourceAlpha, so they cannot
 *      spill outside the shape — which is the only thing separating an inner
 *      bevel from a pair of drop shadows.
 *
 * What this CANNOT cover: whether any of it looks like glow, metal or fabric.
 * Filter output is pixels, and there is no renderer here.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const F = new Function("escXml", [
  "const FX_PATTERNS = " + (pro.match(/const FX_PATTERNS = \[[\s\S]*?\];/) || ["[]"])[0].replace("const FX_PATTERNS = ", "") ,
  grab("fxHasFilter"), grab("fxHasPattern"), grab("fxGlowChain"), grab("fxBevelChain"),
  grab("fxFilterMarkup"), grab("fxPatternTile"), grab("fxPatternMarkup"),
  grab("fxFill"), grab("fxFilterAttr"), grab("fxDefsMarkup"),
  /* Gradients. fxFill and fxDefsMarkup both reach into these now, and a
     harness that lifts a function without its new lookups fails as
     "X is not defined" — the documented cost of adding one. */
  grab("gradStops"), grab("gradSVGDef"), grab("fxHasGrad"), grab("fxHasStrokeGrad"),
  grab("gradDefsMarkup"), grab("fxStroke"),
  grab("fxSetPath"), grab("fxPanelValue"),
  "const FX_NUMERIC = " + (pro.match(/const FX_NUMERIC = new Set\(\[[\s\S]*?\]\);/) || ["new Set()"])[0].replace("const FX_NUMERIC = ", ""),
  `return { fxHasFilter, fxHasPattern, fxFilterMarkup, fxPatternTile, fxPatternMarkup,
            fxFill, fxFilterAttr, fxDefsMarkup, fxSetPath, fxPanelValue, FX_PATTERNS };`,
].join("\n"))(x => String(x));

const shape = extra => ({ id: 7, type: "rect", fill: "#FFEE88", w: 100, h: 60, ...extra });
const glowing = () => shape({ fx: { glow: { on:true, color:"#FF0000", size:9, strength:80 } } });
const bevelled = () => shape({ fx: { bevel: { on:true, depth:5, angle:135 } } });

/* ---------- one filter, or the second effect silently doesn't happen ---------- */

t("a shape with no effects produces no defs and no filter attribute", () => {
  const s = shape();
  a(F.fxFilterMarkup(s) === "", "an unfiltered shape still emitted a <filter>");
  a(F.fxFilterAttr(s) === "", `it still got ${F.fxFilterAttr(s)}`);
  a(F.fxDefsMarkup([s, shape({ id:8 })]) === "", "a plain document still fills the defs block");
  // …and a gradient is one of the things that must reach it.
  a(F.fxDefsMarkup([shape({ id:9, fillType:"gradient", grad:{ stops:[{color:"#000",pos:0},{color:"#fff",pos:100}] } })])
      .includes('id="grf9"'), "a gradient never reaches the defs block");
});

t("shadow and glow land in the SAME filter, not two", () => {
  /* THE ONE THAT FAILS SILENTLY. Two `filter=` attributes cannot coexist on an
     element — the second replaces the first — so a shape with both effects has
     to produce a single chain. */
  const s = glowing(); s.shadow = true;
  const m = F.fxFilterMarkup(s);
  a((m.match(/<filter /g) || []).length === 1, `expected one <filter>, got ${(m.match(/<filter /g)||[]).length}`);
  a(/feDropShadow/.test(m), "the shadow was dropped when a glow was added");
  a(/feFlood flood-color="#FF0000"/.test(m), "the glow was dropped when a shadow was added");
  a((F.fxFilterAttr(s).match(/url\(/g) || []).length === 1, "the element got more than one filter reference");
});

t("the shadow is applied to the composite, so it follows the glow", () => {
  const s = glowing(); s.shadow = true;
  const m = F.fxFilterMarkup(s);
  const merge = m.indexOf("<feMerge"), shadow = m.indexOf("<feDropShadow");
  a(merge < shadow, "the shadow is computed before the merge, so it ignores the glow entirely");
  a(/<feDropShadow in="f7_out"/.test(m), "the shadow doesn't take the merged result as its input");
});

t("glow goes under the graphic and the bevel goes over it", () => {
  const s = shape({ fx: { glow:{ on:true, size:6 }, bevel:{ on:true, depth:4 } } });
  const m = F.fxFilterMarkup(s);
  const mg = m.match(/<feMerge result="[^"]*">([\s\S]*?)<\/feMerge>/);
  a(mg, "no merge node at all");
  const inner = mg[1];
  const glow = inner.indexOf('in="f7_g"'), src = inner.indexOf("SourceGraphic"), lt = inner.indexOf('in="f7_lt"');
  a(glow >= 0 && src >= 0 && lt >= 0, `a layer is missing from the merge: ${inner}`);
  a(glow < src, "the glow is painted OVER the shape, which would wash it out");
  a(src < lt, "the bevel rims are painted UNDER the shape, so they'd be invisible");
});

/* ---------- the bevel is inner ---------- */

t("both bevel rims start from SourceAlpha, so neither can spill outside", () => {
  /* This is the whole difference between an inner bevel and two drop shadows.
     `SourceAlpha OUT (offset blur)` is a crescent that is by construction a
     subset of the shape. */
  const m = F.fxFilterMarkup(bevelled());
  const outs = m.match(/<feComposite in="SourceAlpha" in2="[^"]*" operator="out"/g) || [];
  a(outs.length === 2, `expected a light rim and a dark rim clipped to the shape, got ${outs.length}`);
  a(/flood-color="#FFFFFF"/.test(m) && /flood-color="#000000"/.test(m),
    "a bevel needs a lit edge and a shaded one");
});

t("the highlight sits on the light side, with screen y accounted for", () => {
  // 135 degrees means up-and-left. Screen y grows downward, so the light
  // offset must have a NEGATIVE y or the bevel lights from the wrong side.
  const m = F.fxFilterMarkup(shape({ fx:{ bevel:{ on:true, depth:6, angle:135 } } }));
  const lt = m.match(/<feOffset in="f7_bb" dx="(-?[\d.]+)" dy="(-?[\d.]+)" result="f7_lto"/);
  a(lt, "no light-side offset");
  a(+lt[1] < 0, `light dx is ${lt[1]} — 135° should push it left`);
  a(+lt[2] < 0, `light dy is ${lt[2]} — 135° should push it UP, and up is negative y`);
});

t("engraved is the raised bevel with the light reversed", () => {
  const raised = F.fxFilterMarkup(shape({ fx:{ bevel:{ on:true, depth:6, angle:135, style:"raised" } } }));
  const eng    = F.fxFilterMarkup(shape({ fx:{ bevel:{ on:true, depth:6, angle:135, style:"engraved" } } }));
  const lx = m => +m.match(/<feOffset in="f7_bb" dx="(-?[\d.]+)" dy="(-?[\d.]+)" result="f7_lto"/)[1];
  a(lx(raised) === -lx(eng), `raised and engraved light from the same side: ${lx(raised)} vs ${lx(eng)}`);
  a(raised !== eng, "the style setting changes nothing at all");
});

/* ---------- glow ---------- */

t("neon stacks the glow, plain glow does not", () => {
  const one = F.fxFilterMarkup(shape({ fx:{ glow:{ on:true, size:8 } } }));
  const neon = F.fxFilterMarkup(shape({ fx:{ glow:{ on:true, size:8, neon:true } } }));
  const count = m => (m.match(/<feMergeNode in="f7_g"\/>/g) || []).length;
  a(count(one) === 1, `plain glow merged ${count(one)} passes`);
  a(count(neon) > count(one), "neon didn't stack anything, so it looks identical to plain glow");
});

t("strength is a 0-1 opacity, not the slider's 0-100", () => {
  const m = F.fxFilterMarkup(shape({ fx:{ glow:{ on:true, size:8, strength:80 } } }));
  const op = +m.match(/flood-opacity="([\d.]+)"/)[1];
  a(op > 0 && op <= 1, `flood-opacity is ${op}; anything above 1 is clamped and every strength looks the same`);
  a(Math.abs(op - 0.8) < 1e-6, `80% strength gave ${op}`);
});

t("the filter region is wide enough for a large glow", () => {
  // The SVG default is -10%/120%, which crops a 30px glow on a small shape to
  // nothing — and cropping looks exactly like the effect not working.
  const m = F.fxFilterMarkup(glowing());
  const x = +m.match(/<filter id="fx7" x="(-?\d+)%/)[1];
  const w = +m.match(/width="(\d+)%"/)[1];
  a(x <= -50, `filter x is ${x}%, too tight for a wide glow`);
  a(w >= 200, `filter width is ${w}%, too tight for a wide glow`);
});

/* ---------- patterns ---------- */

t("a pattern replaces the fill, and turning it off gives the colour back", () => {
  const s = shape();
  a(F.fxFill(s) === "#FFEE88", "a plain shape lost its fill colour");
  s.pattern = { on:true, kind:"dots", size:10 };
  a(F.fxFill(s) === "url(#pat7)", `patterned fill is ${F.fxFill(s)}`);
  s.pattern.on = false;
  a(F.fxFill(s) === "#FFEE88", "turning the pattern off didn't restore the colour");
});

t("tiles are in user space, so they don't stretch with the shape", () => {
  /* objectBoundingBox units would scale the tile with the box, and a dot fill
     on a wide rectangle would come out as ovals. */
  const s = shape({ pattern:{ on:true, kind:"dots", size:10 } });
  const m = F.fxPatternMarkup(s);
  a(/patternUnits="userSpaceOnUse"/.test(m), "the tile scales with the shape and will distort");
  a(/width="10" height="10"/.test(m), `tile box is wrong: ${m.slice(0, 80)}`);
});

t("every pattern in the picker actually draws something", () => {
  a(F.FX_PATTERNS.length >= 5, `only ${F.FX_PATTERNS.length} patterns offered`);
  for (const [kind, label] of F.FX_PATTERNS){
    const tile = F.fxPatternTile(kind, 12, "#123456", 1.5);
    a(tile && tile.length > 10, `"${label}" produced nothing`);
    a(/#123456/.test(tile), `"${label}" ignores the ink colour`);
    a(!/NaN|undefined/.test(tile), `"${label}" has NaN or undefined in it: ${tile}`);
  }
});

t("an unknown pattern name falls back rather than drawing nothing", () => {
  const tile = F.fxPatternTile("no-such-pattern", 12, "#123456", 1.5);
  a(tile && /#123456/.test(tile), "a stale saved document with an unknown pattern renders an empty fill");
});

t("an image texture tiles the picture instead of drawing ink", () => {
  const s = shape({ pattern:{ on:true, kind:"image", href:"data:image/png;base64,AAA", size:24 } });
  const m = F.fxPatternMarkup(s);
  a(/<image /.test(m), "the image texture drew a procedural tile instead");
  a(/preserveAspectRatio="xMidYMid slice"/.test(m), "the texture will squash to the tile box");
  a(!/<circle/.test(m), "it drew dots as well as the image");
});

t("an image pattern with no picture yet doesn't render a broken image", () => {
  const m = F.fxPatternMarkup(shape({ pattern:{ on:true, kind:"image", size:24 } }));
  a(!/<image /.test(m), "an <image> with no href was emitted");
  a(m.length > 0, "it produced no pattern at all, so the fill would be empty");
});

t("images don't take pattern fills — the picture IS the fill", () => {
  const s = shape({ type:"image", pattern:{ on:true, kind:"dots" } });
  a(F.fxHasPattern(s) === false, "an image shape would have its picture replaced by dots");
});

/* ---------- the dotted-path writer ---------- */

t("a dotted path builds the objects on the way down", () => {
  /* The flat `data-p` loop would do s["fx.glow.size"] = 9 — which stores,
     saves and reloads perfectly and never renders, because nothing reads it. */
  const s = shape();
  F.fxSetPath(s, "fx.glow.size", 9);
  a(s.fx && s.fx.glow && s.fx.glow.size === 9, `wrote ${JSON.stringify(s.fx)}`);
  a(!("fx.glow.size" in s), "it created a literal dotted key, which will never render");
});

t("writing one path doesn't wipe the siblings next to it", () => {
  const s = shape({ fx:{ glow:{ on:true, color:"#ABCDEF" } } });
  F.fxSetPath(s, "fx.glow.size", 12);
  a(s.fx.glow.color === "#ABCDEF", "setting the size threw the colour away");
  F.fxSetPath(s, "fx.bevel.on", true);
  a(s.fx.glow.on === true, "adding a bevel turned the glow off");
});

t("slider values are coerced to numbers", () => {
  // stdDeviation="8" as a string renders in some browsers and not others,
  // which is the sort of bug that only appears on someone else's machine.
  a(F.fxPanelValue("fx.glow.size", "8", false) === 8, "a range value stayed a string");
  a(F.fxPanelValue("fx.bevel.angle", "135", false) === 135, "the angle stayed a string");
  a(F.fxPanelValue("fx.glow.color", "#FF0000", false) === "#FF0000", "a colour was coerced to a number");
  a(F.fxPanelValue("fx.glow.on", true, true) === true, "a checkbox lost its value");
  a(F.fxPanelValue("pattern.kind", "lines", false) === "lines", "a select value was coerced");
});

/* ---------- wiring ---------- */

t("the effects reach the canvas and the export, not just the defs function", () => {
  a(/const shadow = fxFilterAttr\(s\);/.test(pro), "shapeMarkup still hardcodes the shared shadow filter");
  a((pro.match(/fill="\$\{fxFill\(s\)\}"/g) || []).length >= 2,
    "some shape types still emit s.fill directly and will ignore a pattern");
  a(/fxd\.innerHTML = fxDefsMarkup\(state\.shapes\)/.test(pro), "the defs are never built on repaint");
  a((pro.match(/\$\{fxDefsMarkup\(state\.shapes\)\}<\/defs>/g) || []).length === 2,
    "the SVG export drops the effect defs, so the file won't match the canvas");
});

t("defs are written before the shapes that reference them", () => {
  const body = grab("paintShapes");
  a(body.indexOf("fxDefsMarkup") < body.indexOf("frameLayer.innerHTML"),
    "shapes are painted before their filters exist, so effects flicker off on repaint");
});

t("the panel is reachable and writes through the dotted-path setter", () => {
  a(/html \+= fxPanelHTML\(s\);/.test(pro), "the Effects section is never added to the panel");
  a(/data-fxp="fx\.glow\.on"/.test(pro) && /data-fxp="fx\.bevel\.on"/.test(pro) && /data-fxp="pattern\.on"/.test(pro),
    "one of the three effects has no control");
  a(/shapes\.forEach\(sh => fxSetPath\(sh, path, val\)\)/.test(pro), "the panel doesn't write to the selection");
  a(/if \(inp\.type === "checkbox" \|\| inp\.tagName === "SELECT"\) renderFormat\(\);/.test(pro),
    "either the panel never reveals its sub-controls, or it rebuilds mid-slider-drag and kills the drag");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Two panel faults reported from a browser — N+62.
 *
 * 1. CHANGING THE BRUSH ELEMENT DID NOTHING. Switch the border brush from Dot
 *    to Dash and the canvas keeps drawing dots; nudge Spacing, Size or Turn by
 *    one and the dashes appear. The handler ends:
 *
 *      if (k === "on" || k === "kind") renderFormat(); else scheduleRender();
 *
 *    `renderFormat` rebuilds the PANEL. It does not repaint the canvas. The two
 *    keys that need the panel rebuilt are the two that never got a repaint, and
 *    every other key got the repaint and no rebuild — so the fault is exactly
 *    inverted from what the comment above it claims. Toggling the brush ON has
 *    the same fault for the same reason, which nobody reported because the very
 *    next thing anyone does is move a slider.
 *
 * 2. THE BORDER TYPE ROW SITS ON THE SWATCHES. `.swatches` carries `margin-top`
 *    and no bottom margin, so the row after it starts with no gap at all while
 *    every other row in the panel is separated by `.frow`'s 8px. Reported as
 *    "almost overlapping", and it is: a 30px-tall select against a swatch grid
 *    with nothing between them.
 *
 * WHAT THESE TESTS ARE, HONESTLY. Both faults live in a DOM event listener and
 * in a stylesheet, neither of which exists on this bench. The assertions below
 * are SOURCE assertions on bounded windows: they prove the repaint call is
 * there and that the rule has a bottom margin, not that a click repaints or
 * that the gap looks right (rules 7, 32). The sabotage sweep is what gives them
 * teeth. A browser is still what settles both.
 *
 * The spacing value is DERIVED from `.frow`'s own margin rather than restated
 * (rule 24): the two agreeing is the whole claim, and a number typed in here
 * would let the panel's rhythm drift without a word.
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
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

/* The [data-br] input listener, bounded on its own parentheses. */
const brushHandler = () => {
  const i = pro.indexOf('fmt.querySelectorAll("[data-br]").forEach(inp => inp.addEventListener("input"');
  if (i < 0) return null;
  const open = pro.indexOf("(", pro.indexOf(".forEach", i));
  let d = 0, j = open;
  for (; j < pro.length; j++){ if (pro[j] === "(") d++; else if (pro[j] === ")"){ d--; if (!d) break; } }
  return pro.slice(i, j + 1);
};
/* A CSS rule body, by selector. */
const cssRule = sel => {
  const i = pro.indexOf(sel + "{");
  if (i < 0) return null;
  const j = pro.indexOf("}", i);
  return j > i ? pro.slice(i + sel.length + 1, j) : null;
};
const marginPx = (body, side) => {
  if (!body) return null;
  const one = new RegExp(`margin-${side}\\s*:\\s*(-?[\\d.]+)px`).exec(body);
  if (one) return +one[1];
  const all = /margin\s*:\s*([^;]+)/.exec(body);
  if (!all) return null;
  const parts = all[1].trim().split(/\s+/).map(v => parseFloat(v));
  if (parts.some(Number.isNaN)) return null;
  const [T, R, B, L] = parts.length === 1 ? [parts[0], parts[0], parts[0], parts[0]]
                     : parts.length === 2 ? [parts[0], parts[1], parts[0], parts[1]]
                     : parts.length === 3 ? [parts[0], parts[1], parts[2], parts[1]]
                     : parts;
  return { top: T, right: R, bottom: B, left: L }[side];
};

/* ---------- the brush element repaint ---------- */

t("changing the brush ELEMENT repaints the canvas, not just the panel", () => {
  const h = brushHandler();
  a(h, "the [data-br] input handler is not where this expects it");
  const s = strip(h);
  const m = /if\s*\(k === "on" \|\| k === "kind"\)([\s\S]*?)else([\s\S]*?)$/.exec(s);
  a(m, "the handler no longer branches on `on` and `kind` — this test is pinned to the wrong shape");
  a(/renderAll\(\)|scheduleRender\(\)|paintShapes\(\)/.test(m[1]),
    "the on/kind branch rebuilds the panel and never repaints the canvas — the reported fault");
});

t("changing the brush element still rebuilds the panel", () => {
  /* The other half, and it must not be traded away: `kind` decides WHICH rows
     exist — Icon, Text and Image each add one — so a repaint without a rebuild
     would hide the control you just asked for. */
  const h = brushHandler();
  a(h, "the [data-br] input handler is missing");
  const s = strip(h);
  const m = /if\s*\(k === "on" \|\| k === "kind"\)([\s\S]*?)else([\s\S]*?)$/.exec(s);
  a(m && /renderFormat\(\)/.test(m[1]), "the on/kind branch no longer rebuilds the panel");
});

t("a slider still takes the cheap path", () => {
  /* One history entry per gesture is the reason `scheduleRender` exists here.
     A slider that rebuilt the panel on every pointer sample would tear the
     control out from under the cursor mid-drag. */
  const h = brushHandler();
  const s = strip(h);
  const m = /if\s*\(k === "on" \|\| k === "kind"\)([\s\S]*?)else([\s\S]*?)$/.exec(s);
  a(m, "the handler no longer branches on `on` and `kind`");
  a(!/renderFormat\(\)/.test(m[2]), "every brush control now rebuilds the panel, including the sliders");
  a(/scheduleRender\(\)/.test(m[2]), "the slider path no longer repaints");
});

/* ---------- the swatch grid's bottom edge ---------- */

t("the swatch grid leaves the same gap below it as every other row", () => {
  const sw = cssRule(".swatches"), fr = cssRule(".frow");
  a(sw, ".swatches has no rule");
  a(fr, ".frow has no rule");
  const want = marginPx(fr, "bottom");
  a(want > 0, `.frow's bottom margin reads ${want} — the panel has no rhythm to match`);
  const got = marginPx(sw, "bottom");
  a(got === want, `.swatches leaves ${got}px below it where every row leaves ${want}px — the next row sits on the swatches`);
});

t("the gap above the swatches is unchanged", () => {
  /* A guard: the reported fault is the BOTTOM edge, and a fix that also opened
     the top would push the grid away from the colour it belongs to. */
  const sw = cssRule(".swatches");
  a(marginPx(sw, "top") === 8, `.swatches now leaves ${marginPx(sw, "top")}px above it, not 8`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

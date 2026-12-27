/* Overlapping hit targets on the canvas.

   Reported bug: shapes could not be resized. Cause — the connector
   "edge-hit" band runs along the shape outline with a 20px stroke, which
   is exactly where the 9px resize handles sit. The band is emitted after
   the handles, so in SVG it paints on top and won every pointerdown.

   Neither `node --check` nor a load test can see this; it is pure
   geometry plus paint order. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const PRO = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* Mirror the sizing rules from renderOverlay(). */
const hz = 1;
const HANDLE_HALF = 4.5 * hz;
const holeHalf = (w, h) => Math.max(5*hz, Math.min(8*hz, Math.min(w, h) / 6));

t("the mask hole always covers the whole resize handle", () => {
  for (const [w,h] of [[200,120],[80,60],[40,30],[24,24],[300,40],[1000,20]]){
    const hh = holeHalf(w,h);
    a(hh >= HANDLE_HALF,
      `${w}x${h}: hole ${hh*2}px does not cover a ${HANDLE_HALF*2}px handle`);
  }
});

t("a linkable run survives between the holes on every size", () => {
  for (const [w,h] of [[200,120],[80,60],[40,30],[24,24],[300,40]]){
    const hh = holeHalf(w,h);
    const run = (w/2) - hh*2;
    a(run > 0, `${w}x${h}: no linkable edge left between holes`);
  }
});

t("the band narrows when handles are showing", () => {
  a(PRO.includes("const edgeBand = handlesShowing ? 12 : 20"),
    "band width does not adapt to the handles");
});

t("all eight handle positions are masked", () => {
  const i = PRO.indexOf("const pts = [[0,0],[hs.w/2,0]");
  a(i > 0, "mask hole positions not found");
  const line = PRO.slice(i, PRO.indexOf("\n", i));
  const count = (line.match(/\[/g) || []).length - 1;   // minus the outer array
  a(count === 8, `expected 8 handle positions, found ${count}`);
});

t("the mask is only applied while handles are visible", () => {
  a(PRO.includes('${handlesShowing?`mask="url(#fcHandleMask'),
    "mask applied unconditionally — would block linking on unselected shapes");
});

t("mask ids are per-shape, so two hovered shapes cannot collide", () => {
  a(PRO.includes("fcHandleMask${hs.id}"), "mask id is not unique per shape");
});

t("resize wins outright if a handle is under the pointer", () => {
  // Defence in depth: whatever the paint order, a handle beats a link.
  const i = PRO.indexOf("if (t.dataset.edge)");
  a(i > 0, "edge handler missing");
  const block = PRO.slice(i, i + 700);
  a(block.includes("elementsFromPoint"), "no fallback check for a handle under the pointer");
  a(block.includes('kind:"resize"'), "fallback does not start a resize");
});

t("ports still render for a selected shape", () => {
  // An earlier attempt hid the ports entirely when a shape was selected,
  // which made it impossible to draw a connector from a selected shape.
  a(!PRO.includes("&& !hsHasHandles"),
    "ports are suppressed for selected shapes — connectors would be unusable");
});

console.log(`\n${pass} passed, ${fail} failed`);

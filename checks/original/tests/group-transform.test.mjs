/* Regression tests: flip and rotate now work on a multi-layer selection
   (a group), transforming the whole selection around its centre — not just
   single layers. The geometry helpers are extracted from the shipped file and
   executed. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

const grab = re => (poster.match(re) || [])[0];
const src = [
  grab(/function selBounds\(cs\)\{[\s\S]*?\n\}/),
  grab(/function flipSel\(axis\)\{[\s\S]*?\n\}/),
  grab(/function rotateSel\(deg\)\{[\s\S]*?\n\}/),
].join("\n");

function api(layers){
  const ctx = { sel: layers };
  return new Function(
    "selectedLayers","pushHistory","renderAll","save",
    src + "; return { flipSel, rotateSel, selBounds };"
  )(() => ctx.sel, () => {}, () => {}, () => {});
}

t("the group panel exposes flip and rotate controls", () => {
  a(/data-gflip="h"/.test(poster) && /data-gflip="v"/.test(poster), "no group flip buttons");
  a(/data-grot="90"/.test(poster) && /data-grot="-90"/.test(poster) && /data-grot="180"/.test(poster),
    "no group rotate buttons");
  a(/\[data-gflip\]/.test(poster) && /flipSel\(b\.dataset\.gflip\)/.test(poster), "flip not wired");
  a(/\[data-grot\]/.test(poster) && /rotateSel\(\+b\.dataset\.grot\)/.test(poster), "rotate not wired");
});

t("flipping a group mirrors each layer's position across the centre", () => {
  const layers = [
    { id:"A", x:0,   y:0, w:100, h:50 },
    { id:"B", x:200, y:0, w:100, h:50 },
  ];
  api(layers).flipSel("h");
  a(layers[0].x === 200 && layers[1].x === 0, "positions not mirrored: " + layers.map(l=>l.x).join(","));
  a(layers[0].flipH && layers[1].flipH, "layers not individually mirrored");
});

t("a single-layer flip happens in place (no move)", () => {
  const layers = [{ id:"A", x:50, y:50, w:100, h:50 }];
  api(layers).flipSel("h");
  a(layers[0].x === 50, "single layer moved when it shouldn't");
  a(layers[0].flipH === true, "flip flag not set");
});

t("double flip is the identity", () => {
  const layers = [
    { id:"A", x:0,   y:0, w:100, h:50 },
    { id:"B", x:200, y:0, w:100, h:50 },
  ];
  const g = api(layers);
  g.flipSel("h"); g.flipSel("h");
  a(layers[0].x === 0 && layers[1].x === 200, "positions not restored");
  a(!layers[0].flipH && !layers[1].flipH, "flip flags not cleared");
});

t("rotating a group 90° swaps each box's width/height", () => {
  const layers = [{ id:"A", x:0, y:0, w:100, h:50 }, { id:"B", x:200, y:0, w:100, h:50 }];
  api(layers).rotateSel(90);
  a(layers[0].w === 50 && layers[0].h === 100, "w/h not swapped: " + layers[0].w + "x" + layers[0].h);
  a(layers[0].rot === 90, "rotation not recorded");
});

t("rotating a horizontal pair 90° makes it vertical", () => {
  const layers = [{ id:"A", x:0, y:0, w:100, h:50 }, { id:"B", x:200, y:0, w:100, h:50 }];
  api(layers).rotateSel(90);
  a(layers[0].y !== layers[1].y, "layers did not stack vertically");
  a(Math.abs(layers[0].x - layers[1].x) < 1, "layers not aligned on one column");
});

t("rotating a group 180° keeps the footprint but flips positions", () => {
  const layers = [{ id:"A", x:0, y:0, w:100, h:50 }, { id:"B", x:200, y:0, w:100, h:50 }];
  api(layers).rotateSel(180);
  a(layers[0].w === 100 && layers[0].h === 50, "footprint changed on 180°");
  a(layers[0].x === 200 && layers[1].x === 0, "positions not flipped");
});

t("locked layers in the selection are left untouched", () => {
  const layers = [
    { id:"A", x:0,   y:0, w:100, h:50 },
    { id:"B", x:200, y:0, w:100, h:50, locked:true },
  ];
  api(layers).flipSel("h");
  // Only A is eligible; a single unlocked layer flips in place.
  a(layers[1].x === 200 && !layers[1].flipH, "a locked layer was transformed");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Regression test: flattening a group pads the crop box by each layer's real
   visual overhang (drop shadow, glow, border, stroke, rotation), so a shape's
   border/shadow is no longer cropped at the edges. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

t("flatten no longer uses a flat 2px pad", () => {
  a(!/const pad = 2;/.test(poster), "still using the fixed 2px pad that cropped borders");
  a(/const overhang = l =>/.test(poster), "no per-layer overhang calc");
});

// Rebuild the bbox using the shipped overhang + accumulation logic.
const block = poster.slice(
  poster.indexOf("const overhang = l =>"),
  poster.indexOf("const w = Math.max(1,Math.round(maxX-minX))")
);
const overhang = new Function("l",
  block.slice(0, block.indexOf("let minX=Infinity")) + "; return overhang(l);"
);
const visualBounds = l => (l.rot ? null : { x:l.x, y:l.y, w:l.w, h:l.h });

function bbox(layers){
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for (const l of layers){
    const { ox, oy } = overhang(l);
    const vbx = visualBounds(l);
    minX=Math.min(minX,vbx.x-ox); minY=Math.min(minY,vbx.y-oy);
    maxX=Math.max(maxX,vbx.x+vbx.w+ox); maxY=Math.max(maxY,vbx.y+vbx.h+oy);
  }
  return { minX, minY, maxX, maxY };
}

t("a plain layer gets only a small safety pad", () => {
  const b = bbox([{ x:100, y:100, w:200, h:100 }]);
  a(b.minX === 98 && b.maxX === 302 && b.minY === 98 && b.maxY === 202, "plain pad wrong: " + JSON.stringify(b));
});

t("a bordered, shadowed shape expands the crop box past its border + shadow", () => {
  const b = bbox([{ x:100, y:100, w:200, h:100, border:"#c9a227", borderW:12, shadow:true, shBlur:30, shX:0, shY:18 }]);
  // X overhang = blur(30) + border(12) + 2 = 44
  a(b.minX === 56 && b.maxX === 344, "border+shadow not covered in X: " + JSON.stringify(b));
  // Y overhang = (blur30 + |shY|18) + border12 + 2 = 62
  a(b.minY === 38 && b.maxY === 262, "shadow offset not covered in Y: " + JSON.stringify(b));
});

t("a glow effect widens the crop box by ~2× its size", () => {
  const b = bbox([{ x:0, y:0, w:100, h:100, fx:{ glow:{ amt:60, size:10 } } }]);
  a(b.minX === -22 && b.maxX === 122, "glow spill not covered: " + JSON.stringify(b));
});

t("a stroke widens the crop box by the stroke width", () => {
  const b = bbox([{ x:50, y:50, w:100, h:100, strokeW:8 }]);
  a(b.minX === 50 - (8 + 2) && b.maxX === 150 + (8 + 2), "stroke not covered: " + JSON.stringify(b));
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

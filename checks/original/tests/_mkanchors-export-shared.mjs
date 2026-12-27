/* Generate _sabotage-export-shared.json from flowcraft-export.js.
 * Rule 100: counts each anchor and REFUSES to write unless it occurs exactly
 * once.  node _mkanchors-export-shared.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync(new URL("../flowcraft-export.js", import.meta.url), "utf8");
const OUT = new URL("./_sabotage-export-shared.json", import.meta.url);

const canary = ["CANARY — toPNG returns nothing",
  [["  async toPNG(svgStr, w, h, targetW, bg) {", "  async toPNG(svgStr, w, h, targetW, bg) { if (1) return null;"]]];

const sabotages = [
  ["the SVG is rasterised through a blob: URL again, tainting the canvas",
    [['    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgStr);',
      '    const url = URL.createObjectURL(new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" }));']]],
  ["the data: URL is built but the SVG is not put in it",
    [['"data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgStr)',
      '"data:image/svg+xml;charset=utf-8," + encodeURIComponent("")']]],
  ["the rasteriser never draws the image onto the canvas",
    [["      ctx.drawImage(img, 0, 0, cw, ch);", "      ;"]]],
  ["the oversized-canvas guard is dropped",
    [["    if (cw > 16000 || ch > 16000)", "    if (false)"]]],
  ["the oversized-canvas guard fires only after the canvas is drawn",
    [["    if (cw > 16000 || ch > 16000)\n      throw new Error(`Image would be ${cw}×${ch}px — too large. Choose a smaller size.`);",
      ""]]],
  ["the SVG preset claims it is editable in Illustrator again",
    [['    note: "Infinitely scalable; opens in Illustrator, Inkscape and Figma" },',
      '    note: "Infinitely scalable, editable in Illustrator/Inkscape" },']]],
  ["the SVG preset is emptied instead of corrected",
    [['    note: "Infinitely scalable; opens in Illustrator, Inkscape and Figma" },', '    note: "" },']]],
];

let bad = 0;
for (const [name, reps] of [canary, ...sabotages])
  for (const [from] of reps){
    const n = src.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0, 110))}`); }
  }
if (bad){ console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once.`); process.exit(1); }
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote _sabotage-export-shared.json — ${sabotages.length} sabotages`);

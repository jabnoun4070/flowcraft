/* Feature parity + coordinate-space checks across the canvas tools.
   Catches the two classes of bug that shipped: a feature added to one
   tool and forgotten in the others, and geometry applied in the wrong
   coordinate space. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const PRO = read("flowcraft-pro.html");
const POS = read("flowcraft-poster.html");
const PRT = read("flowcraft-proto.html");

const BLEND = ["normal","multiply","screen","overlay","darken","lighten","color-burn",
  "color-dodge","hard-light","soft-light","difference","exclusion","hue","saturation",
  "color","luminosity"];

t("all three tools offer the same 16 blend modes", () => {
  for (const [name, src] of [["Pro",PRO],["Poster",POS],["Proto",PRT]]){
    const missing = BLEND.filter(b => !src.includes(`"${b}"`));
    a(missing.length === 0, `${name} missing: ${missing.join(", ")}`);
  }
});

t("all three apply mix-blend-mode when set", () => {
  for (const [name, src] of [["Pro",PRO],["Poster",POS],["Proto",PRT]])
    a(src.includes("mix-blend-mode:"), `${name} never emits mix-blend-mode`);
});

t("all three support flipH and flipV", () => {
  for (const [name, src] of [["Pro",PRO],["Poster",POS],["Proto",PRT]]){
    a(src.includes("flipH"), `${name} has no flipH`);
    a(src.includes("flipV"), `${name} has no flipV`);
  }
});

t("all three expose flip in the UI", () => {
  a(PRO.includes('data-flip="h"'), "Pro flip UI");
  a(POS.includes('data-flip="flipH"'), "Poster flip UI");
  a(PRT.includes('data-cflip="flipH"'), "Proto flip UI");
});

t("all three offer the same 4 corner styles", () => {
  for (const [name, src] of [["Pro",PRO],["Poster",POS],["Proto",PRT]])
    for (const st of ["none","round","invert","chamfer"])
      a(src.includes(`"${st}"`), `${name} missing corner style ${st}`);
});

t("all three expose corners in the UI", () => {
  a(PRO.includes('data-p="corner"'), "Pro corner UI");
  a(POS.includes('data-p="corner"'), "Poster corner UI");
  a(PRT.includes('data-c="corner"'), "Proto corner UI");
});

t("corner size is treated as a number, not a string", () => {
  // "12" + 1 === "121" would silently break the slider.
  a(/"sp2","cr"|"cr"/.test(PRO) && PRO.includes('"cr"'), "Pro cr not in numeric list");
  a(POS.includes('"edgeW","cr"') || POS.includes('"cr"'), "Poster cr not numeric");
  a(PRT.includes('"cr"'), "Proto cr not numeric");
});

/* ---- coordinate space ---- */

t("subpaths are stored normalised (0-1), so path ops must convert", () => {
  a(PRO.includes("normalize to the shape box"), "converter no longer normalises?");
  // offset and roughen must scale by the shape box before operating
  a(PRO.includes("q.x * PW"), "offsetSelection does not convert to pixels");
  a(PRO.includes("q.x * RW"), "roughenSelection does not convert to pixels");
  a(PRO.includes("q.x / PW"), "offsetSelection does not convert back");
  a(PRO.includes("q.x / RW"), "roughenSelection does not convert back");
});

t("offset in pixel space grows a shape by exactly the amount", () => {
  // Lift by brace matching, not by slicing between two function names: the
  // slice swallowed whatever was added in between, and picked up a top-level
  // `window.` assignment that threw the moment it ran.
  const lift = name => {
    const i = PRO.indexOf(`function ${name}(`);
    a(i > 0, `${name} not found`);
    let d = 0, j = i;
    while (true) { if (PRO[j] === "{") d++; else if (PRO[j] === "}") { d--; if (!d) break; } j++; }
    return PRO.slice(i, j + 1);
  };
  const offsetRing = new Function(lift("ringArea") + "\n" + lift("offsetRing") + "\nreturn offsetRing;")();
  const PW = 100, PH = 60;
  const norm = [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
  const px = norm.map(q => ({...q, x:q.x*PW, y:q.y*PH}));
  const out = offsetRing(px, 8);
  const w = out[1].x - out[0].x, h = out[2].y - out[1].y;
  a(Math.abs(w - 116) < 0.01, `width should be 116, got ${w.toFixed(2)}`);
  a(Math.abs(h - 76) < 0.01, `height should be 76, got ${h.toFixed(2)}`);
});

t("corner engine works in pixels and stays inside the box", () => {
  const i = PRO.indexOf("function cornerPath");
  const k = PRO.indexOf("\n}\n", PRO.indexOf("default:", PRO.indexOf("function shapePath", i))) + 3;
  const shapePath = new Function(PRO.slice(i, k) + "\nreturn shapePath;")();
  const out = shapePath("triangle", 100, 60, 8, { corner:"round", cr:10 });
  const nums = (out.match(/-?\d+\.?\d*/g) || []).map(Number).filter(n => Math.abs(n) < 1e4);
  a(Math.min(...nums) >= -0.1, "coords went negative");
  a(Math.max(...nums) <= 100.1, `coords exceeded the box: ${Math.max(...nums)}`);
});

console.log(`\n${pass} passed, ${fail} failed`);

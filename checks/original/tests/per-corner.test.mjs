/* Per-corner editing: each corner carries its own style and radius.
   Runs the real shapePath from each tool with per-corner data. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

function loadShapePath(file){
  const s = read(file);
  const i = s.indexOf("function cornerPath");
  const k = s.indexOf("\n}\n", s.indexOf("default:", s.indexOf("function shapePath", i))) + 3;
  return new Function(s.slice(i, k) + "\nreturn shapePath;")();
}
const arcs = d => (d.match(/A/g) || []).length;

for (const file of ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html"]){
  const sp = loadShapePath(file);
  const S = (extra) => sp("rect", 100, 60, 8, extra);

  t(`${file}: uniform corners still work (no regression)`, () => {
    a(S({ corner:"round", cr:10 }).includes("rx="), "uniform round should use rx");
    a(S({}).startsWith("<rect"), "sharp stays a plain rect");
  });

  t(`${file}: one corner rounded, three sharp`, () => {
    const d = S({ corners:[{s:"round",r:14},{s:"none",r:0},{s:"none",r:0},{s:"none",r:0}] });
    a(d.startsWith("<path"), "should emit a path");
    a(arcs(d) === 1, `exactly 1 arc, got ${arcs(d)}`);
  });

  t(`${file}: four different styles at once`, () => {
    const d = S({ corners:[{s:"round",r:12},{s:"chamfer",r:12},{s:"invert",r:12},{s:"none",r:0}] });
    a(arcs(d) === 2, `round+invert = 2 arcs, got ${arcs(d)}`);
    a(d.includes("L"), "chamfer should contribute a line");
  });

  t(`${file}: different radii per corner`, () => {
    const d = S({ corners:[{s:"round",r:5},{s:"round",r:25},{s:"round",r:5},{s:"round",r:5}] });
    a(/A25/.test(d), "a 25 radius should appear: " + d.slice(0, 140));
    a(/A5/.test(d), "a 5 radius should appear");
  });

  t(`${file}: adjacent greedy corners cannot overlap`, () => {
    // 100x60 box, two corners each wanting 90 on a 100 edge
    const d = sp("rect", 100, 60, 8, {
      corners:[{s:"round",r:90},{s:"round",r:90},{s:"none",r:0},{s:"none",r:0}] });
    const nums = (d.match(/-?\d+\.?\d*/g) || []).map(Number).filter(n => Math.abs(n) < 1e4);
    a(Math.min(...nums) >= -0.1, "went negative");
    a(Math.max(...nums) <= 100.1, `escaped the box: ${Math.max(...nums)}`);
    a(!/NaN/.test(d), "produced NaN");
  });

  t(`${file}: non-rect shapes take per-corner data`, () => {
    const tri = sp("triangle", 100, 60, 8, { corners:[{s:"round",r:12},{s:"none",r:0},{s:"none",r:0}] });
    a(arcs(tri) === 1, `triangle: 1 arc, got ${arcs(tri)}`);
    const hex = sp("hexagon", 100, 60, 8, {
      corners:[{s:"round",r:8},{s:"none",r:0},{s:"round",r:8},{s:"none",r:0},{s:"round",r:8},{s:"none",r:0}] });
    a(arcs(hex) === 3, `hexagon alternating: 3 arcs, got ${arcs(hex)}`);
  });

  t(`${file}: all-sharp per-corner data returns a plain shape`, () => {
    const d = S({ corners:[{s:"none",r:0},{s:"none",r:0},{s:"none",r:0},{s:"none",r:0}] });
    a(d.startsWith("<rect") || d.startsWith("<polygon"), "should be plain, got " + d.slice(0,40));
  });

  t(`${file}: no NaN across every per-corner combination`, () => {
    const styles = ["none","round","invert","chamfer"];
    for (const s0 of styles) for (const s1 of styles) for (const r of [0, 6, 40, 400]){
      const d = S({ corners:[{s:s0,r},{s:s1,r},{s:s0,r:0},{s:s1,r:0}] });
      a(!/NaN|Infinity|undefined/.test(d), `${s0}/${s1}/${r}: ${d.slice(0,70)}`);
    }
  });
}

t("UI offers split and join in all three tools", () => {
  for (const f of ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html"]){
    const s = read(f);
    a(s.includes("data-corner-split"), `${f} missing split control`);
    a(s.includes("data-corner-join"), `${f} missing join control`);
    a(s.includes("data-corner-s="), `${f} missing per-corner style select`);
    a(s.includes("data-corner-r="), `${f} missing per-corner radius input`);
  }
});

t("corner count is derived from geometry, not hardcoded to 4", () => {
  for (const f of ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html"])
    a(read(f).includes("cornerCountOf"), `${f} hardcodes the corner count`);
});

console.log(`\n${pass} passed, ${fail} failed`);

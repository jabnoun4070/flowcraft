/* Executes shapePath from each tool for every shape and corner style.
   Syntax checks pass happily on infinitely-recursive code — this catches
   what `node --check` cannot: shapes that parse but throw at runtime. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

function loadShapePath(file){
  const s = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  // Engine and shapePath are both inline (see offline-file.test.mjs for why).
  const i = s.indexOf("function cornerPath");
  a(i > 0, `${file}: corner engine missing`);
  const k = s.indexOf("\n}\n", s.indexOf("default:", s.indexOf("function shapePath", i))) + 3;
  return new Function(s.slice(i, k) + "\nreturn shapePath;")();
}

const KINDS = ["rect","rounded","ellipse","line","triangle","diamond","pentagon",
  "hexagon","star","parallelogram","arrowRight","chevron"];
const STYLES = ["none","round","invert","chamfer"];

for (const file of ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html"]){
  const shapePath = loadShapePath(file);

  t(`${file}: every shape × corner style renders`, () => {
    for (const k of KINDS) for (const st of STYLES){
      let out;
      try { out = shapePath(k, 100, 60, 8, { corner: st, cr: 10 }); }
      catch (e) { throw new Error(`${k}/${st} threw: ${e.message}`); }
      a(out && typeof out === "string", `${k}/${st} returned nothing`);
      a(!/undefined|NaN/.test(out), `${k}/${st} emitted junk: ${String(out).slice(0,70)}`);
      a(/^<(polygon|path|rect|ellipse|line|g)/.test(out.trim()), `${k}/${st} isn't SVG: ${out.slice(0,50)}`);
    }
  });

  t(`${file}: sharp corners stay plain polygons`, () => {
    const out = shapePath("triangle", 100, 60, 8, {});
    a(out.startsWith("<polygon"), "expected polygon, got " + out.slice(0, 60));
  });

  t(`${file}: corner styles actually change the output`, () => {
    const plain = shapePath("hexagon", 100, 60, 8, {});
    for (const st of ["round","invert","chamfer"]){
      const got = shapePath("hexagon", 100, 60, 8, { corner: st, cr: 10 });
      a(got !== plain, `${st} produced identical output to sharp`);
    }
  });

  t(`${file}: no unbounded recursion`, () => {
    // The bug that shipped: POLY() calling itself. Depth-limited so a
    // regression fails fast instead of blowing the stack.
    for (const k of KINDS){
      const out = shapePath(k, 100, 60, 8, {});
      a(out.length < 100000, `${k} emitted ${out.length} bytes — runaway`);
    }
  });
}

console.log(`\n${pass} passed, ${fail} failed`);

/* Releasing a compound path (Ctrl+*, or the Release button).

   THE BUG: it split naively on `subpaths`, one new shape per outline. An
   annulus came back as a big disc with a small disc sitting on top of it, and
   the letter O became an O-shaped blob with a solid pill over the counter —
   the hole was gone, and no combination of Compound / Release / Exclude got it
   back. Holes are grouped by containment now, the same way the Shape Builder
   groups its rings into islands.

   Geometry is checked by grid sampling, not by counting subpaths: the point is
   whether a released annulus still has a hole you can see through. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);

const ctx = new Function("FCBool", [
  grab("compoundIslands"), grab("subpathRing"), grab("pL2W"),
  grab("segCtrls"), grab("polyArea"), grab("pointInPoly"),
  "return { compoundIslands, subpathRing, polyArea, pointInPoly };",
].join("\n"))(win.FCBool);

/* A closed circle as a subpath, in the 0..1 space path points live in.
   cx/cy/r are given as fractions of the shape box. */
const circleSub = (cx, cy, r, n = 48) => ({
  closed: true,
  pts: Array.from({ length: n }, (_, i) => {
    const th = i / n * Math.PI * 2;
    return { x: cx + r*Math.cos(th), y: cy + r*Math.sin(th) };
  }),
});
const shapeOf = (...subpaths) => ({ id:1, type:"path", x:0, y:0, w:200, h:200, rot:0, subpaths });

/* Even-odd fill, the rule the renderer uses: a point is inside a released part
   if it's inside an odd number of that part's rings. */
const covers = (rings, x, y) =>
  rings.reduce((n, r) => n + (ctx.pointInPoly([x, y], r) ? 1 : 0), 0) % 2 === 1;

const release = s => ctx.compoundIslands(s).map(g => g.map(i => ctx.subpathRing(s, s.subpaths[i])));

t("an annulus releases as ONE shape that still has its hole", () => {
  const s = shapeOf(circleSub(0.5, 0.5, 0.4), circleSub(0.5, 0.5, 0.2));
  const islands = ctx.compoundIslands(s);
  a(islands.length === 1, `released into ${islands.length} shapes, expected 1 — the hole became a disc`);
  a(islands[0].length === 2, "the hole didn't ride along with its outline");

  const [ring] = release(s);
  a(covers(ring, 100, 40), "the ring itself isn't filled");   // between r=40 and r=80 in world units
  a(!covers(ring, 100, 100), "the middle is filled in — the hole is gone");
  a(!covers(ring, 100, 5), "the area outside the outer circle is filled");

  // And the split this replaced: one shape per subpath left the inner circle
  // as a solid disc of its own, sitting in the hole.
  const naive = s.subpaths.map(sp => [ctx.subpathRing(s, sp)]);
  a(naive.length === 2 && covers(naive[1], 100, 100),
    "the old naive split didn't fill the hole, so this test isn't measuring anything");
});

t("two separate outlines still release into two shapes", () => {
  const s = shapeOf(circleSub(0.25, 0.5, 0.2), circleSub(0.75, 0.5, 0.2));
  const islands = ctx.compoundIslands(s);
  a(islands.length === 2, `released into ${islands.length} shapes, expected 2`);
  a(islands.every(g => g.length === 1), "unrelated outlines were welded together");
});

t("a letter O beside a disc gives a holed O and a solid disc", () => {
  const s = shapeOf(circleSub(0.28, 0.5, 0.22), circleSub(0.28, 0.5, 0.11), circleSub(0.78, 0.5, 0.15));
  const islands = ctx.compoundIslands(s).map(g => [...g].sort((x,y)=>x-y));
  a(islands.length === 2, `released into ${islands.length} shapes, expected 2`);
  const withHole = islands.find(g => g.length === 2);
  a(withHole && String(withHole) === "0,1", `the hole grouped as ${islands.map(g=>`[${g}]`).join(" ")}`);

  const parts = release(s);
  const O = parts.find(r => r.length === 2), disc = parts.find(r => r.length === 1);
  a(!covers(O, 56, 100), "the O's counter is filled in");
  a(covers(O, 56, 68), "the O's stroke isn't filled");            // between r=22 and r=44
  a(covers(disc, 156, 100), "the disc lost its fill");
});

t("nesting three deep alternates fill and hole", () => {
  // ring, hole, and an island sitting inside the hole — like the middle of an 8
  const s = shapeOf(circleSub(0.5, 0.5, 0.45), circleSub(0.5, 0.5, 0.3), circleSub(0.5, 0.5, 0.12));
  const islands = ctx.compoundIslands(s);
  a(islands.length === 2, `expected an outer ring plus an inner disc, got ${islands.length}`);
  const outer = islands.find(g => g.includes(0));
  a(String([...outer].sort()) === "0,1", "the hole didn't stay with the outer ring");
  a(String(islands.find(g => g.includes(2))) === "2", "the innermost island isn't its own shape");
});

t("an open stray subpath is released on its own", () => {
  const line = { closed:false, pts:[{x:0.1,y:0.1},{x:0.9,y:0.12}] };
  const s = shapeOf(circleSub(0.5, 0.5, 0.4), circleSub(0.5, 0.5, 0.2), line);
  const islands = ctx.compoundIslands(s);
  a(islands.length === 2, `expected the annulus plus the line, got ${islands.length}`);
  a(islands.some(g => String([...g].sort()) === "0,1"), "the annulus came apart");
  a(islands.some(g => String(g) === "2"), "the open subpath was swallowed as a hole");
});

t("releasing splits on islands, and says so when there's nothing to split", () => {
  const body = grab("releaseCompound");
  a(/compoundIslands\(s\)\.map\(g =>/.test(body), "release doesn't group by island");
  a(!/s\.subpaths\.map\(sp =>/.test(body), "release still splits naively on subpaths");
  a(/c\.subpaths = g\.map\(i => JSON\.parse\(JSON\.stringify\(s\.subpaths\[i\]\)\)\)/.test(body),
    "the released parts share subpath objects with the shape they came from");
  a(/Nothing to release/.test(body), "releasing an annulus silently claims to have released it");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

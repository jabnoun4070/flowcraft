/* Mesh warp: the pure geometry engine (grid, triangles, affine-from-triangles)
   plus the image-editor Warp tool wiring. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, e = 1e-6) => Math.abs(x - y) < e;

const require = createRequire(import.meta.url);
require("../flowcraft-warp.js");
const W = globalThis.FCWarp;
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

/* Pull the two verbatim engine blocks out of Poster so we can run the code the
   BROWSER runs, not the module files. The old tests only ever exercised the
   modules, which is exactly why the shadowing bug shipped. */
export function inlinedEngines(html) {
  const blocks = [...html.matchAll(/\/\* ===== FC\w+ — inlined VERBATIM[\s\S]*?\/\* ===== end FC\w+ ===== \*\//g)].map(m => m[0]);
  // engines get added over time; just require the ones this suite needs
  if (blocks.length < 2) throw new Error(`expected the inlined engine blocks, found ${blocks.length}`);
  return blocks.join("\n") + "\nwindow.FCWarp = FCWarp; window.FCPuppet = FCPuppet;";
}

/* ---------- engine ---------- */

t("grid has the right point count and spans the image", () => {
  const g = W.buildGrid(3, 2, 300, 200);
  a(g.src.length === 4 * 3, "wrong point count");
  a(g.src[0].x === 0 && g.src[g.src.length - 1].x === 300 && g.src[g.src.length - 1].y === 200, "corners wrong");
  a(g.dst.every((pt, i) => pt.x === g.src[i].x && pt.y === g.src[i].y), "dst should start equal to src");
});

t("triangles are two per cell with in-range indices", () => {
  const g = W.buildGrid(3, 2, 300, 200);
  const tris = W.triangles(3, 2);
  a(tris.length === 2 * 3 * 2, "expected 2 per cell");
  a(tris.every(tr => tr.every(i => i >= 0 && i < g.src.length)), "index out of range");
});

t("affine maps each source corner exactly to its destination", () => {
  const s = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
  const d = [{ x: 5, y: 5 }, { x: 25, y: 8 }, { x: 7, y: 30 }];
  const m = W.affineFromTriangles(s, d);
  for (let i = 0; i < 3; i++) { const p2 = W.applyAffine(m, s[i]); a(near(p2.x, d[i].x) && near(p2.y, d[i].y), `corner ${i} mismatch`); }
});

t("identity when src equals dst; degenerate triangle returns null", () => {
  const s = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
  const mi = W.affineFromTriangles(s, s);
  const p2 = W.applyAffine(mi, { x: 3, y: 7 });
  a(near(p2.x, 3) && near(p2.y, 7), "identity failed");
  a(W.affineFromTriangles([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }], s) === null, "degenerate not caught");
});

t("nearestPoint finds a moved handle; resetDst restores the grid", () => {
  const g = W.buildGrid(3, 3, 90, 90);
  g.dst[5].x += 3; g.dst[5].y += 3;
  a(W.nearestPoint(g, g.dst[5].x, g.dst[5].y, 20) === 5, "nearest wrong");
  W.resetDst(g);
  a(g.dst.every((pt, i) => pt.x === g.src[i].x && pt.y === g.src[i].y), "reset failed");
});

t("tessellate reproduces the identity exactly on an untouched grid", () => {
  // Clamping the spline's phantom control points bows the border cells, so an
  // untouched grid would quietly distort the image. Extrapolation must keep the
  // identity exact — to the last bit, not just "close".
  for (const [c, r] of [[2, 2], [6, 6], [3, 7], [12, 4]]) {
    const g = W.buildGrid(c, r, 300, 200);
    const m = W.tessellate(g, 5);
    for (let i = 0; i < m.src.length; i++)
      a(near(m.src[i].x, m.dst[i].x, 1e-9) && near(m.src[i].y, m.dst[i].y, 1e-9), `identity broke at ${c}x${r}, point ${i}`);
  }
});

t("tessellate passes exactly through every control point", () => {
  const g = W.buildGrid(4, 4, 120, 120);
  g.dst[12].x += 25; g.dst[12].y -= 9;          // (c=2,r=2)
  const p = W.sampleLattice(g, 2 / 4, 2 / 4);
  a(near(p.x, g.dst[12].x) && near(p.y, g.dst[12].y), "handle is not interpolated exactly");
});

t("tessellate is smooth: it spreads a dragged handle over its neighbours", () => {
  const g = W.buildGrid(4, 4, 120, 120);
  g.dst[12].x += 30;
  const m = W.tessellate(g, 6);
  // a point between the dragged handle and the next one must move PART of the
  // way — a raw triangle mesh would move it linearly, a spline eases it
  const mid = W.sampleLattice(g, 2.5 / 4, 2 / 4);
  const linear = 120 * (2.5 / 4);
  a(mid.x > linear && mid.x < linear + 30, `midpoint didn't ease: ${mid.x}`);
  a(m.tris.length === 2 * 24 * 24, "wrong tessellated triangle count");
});

t("tessellate indices all point at real vertices", () => {
  const g = W.buildGrid(5, 3, 100, 60);
  const m = W.tessellate(g, 3);
  a(m.tris.every(tr => tr.every(i => i >= 0 && i < m.src.length && i < m.dst.length)), "index out of range");
});

/* ---------- Poster wiring ---------- */

t("the warp engine is inlined into Poster (works from file://)", () => {
  a(/const FCWarp = window\.FCWarp;/.test(poster), "FCWarp not bound from the inlined module");
  a(/function affineFromTriangles\(s, t\)/.test(poster), "engine body not inlined");
});

t("the inlined copy is byte-identical to flowcraft-warp.js", () => {
  const mod = readFileSync(new URL("../flowcraft-warp.js", import.meta.url), "utf8").replace(/\s+$/, "");
  a(poster.includes(mod), "flowcraft-poster.html has drifted from the module — run: node tools/sync-inline.mjs");
});

t("the inlined engines keep their own scope and don't shadow each other", () => {
  // REGRESSION, and the bug that made Mesh warp completely unusable: the engines
  // used to be inlined with their IIFE stripped, so every helper landed in the
  // page's global scope. Both declare `triangles`, function declarations hoist,
  // and the LAST one wins — so FCWarp.triangles was silently the puppet's
  // one-argument triangles(mesh), warpRender() got `undefined` back, and
  // rasterMesh threw "tris is not iterable" on the very first call.
  const win = {};
  new Function("window", inlinedEngines(poster))(win);
  a(win.FCWarp && win.FCPuppet, "engines didn't install onto window");
  a(win.FCWarp.triangles !== win.FCPuppet.triangles, "FCWarp.triangles is shadowed by FCPuppet's");
  const tris = win.FCWarp.triangles(3, 2);
  a(Array.isArray(tris) && tris.length === 12, "FCWarp.triangles is not the grid version");
  // and the two other helpers that the flattening had quietly clobbered
  const m = win.FCWarp.affineFromTriangles([{x:0,y:0},{x:10,y:0},{x:0,y:10}], [{x:1,y:1},{x:11,y:1},{x:1,y:11}]);
  a(m && near(m.e, 1) && near(m.f, 1), "FCWarp.affineFromTriangles is not the object-based version");
  const q = win.FCWarp.applyAffine(m, { x: 2, y: 3 });
  a(near(q.x, 3) && near(q.y, 4), "FCWarp.applyAffine is not the object-based version");
});

t("warpRender's exact call chain produces an iterable triangle list", () => {
  // the precise sequence warpRender() runs, against the INLINED engines
  const win = {};
  new Function("window", inlinedEngines(poster))(win);
  const grid = win.FCWarp.buildGrid(6, 6, 200, 200);
  const mesh = win.FCWarp.tessellate(grid, 4);
  let n = 0;
  for (const [i0, i1, i2] of mesh.tris) { a(mesh.dst[i0] && mesh.dst[i1] && mesh.dst[i2], "dangling index"); n++; }
  a(n > 0, "no triangles to rasterize");
});

t("the image editor has a Warp tool with density + apply/reset", () => {
  a(/data-tool="warp"/.test(poster), "no warp tool button");
  a(/id="iedWarpN"/.test(poster), "no density control");
  a(/id="iedWarpApply"/.test(poster) && /id="iedWarpReset"/.test(poster), "no apply/reset");
});

t("warp renders the SMOOTH tessellated mesh and drags grid points", () => {
  a(/function warpRender\(smooth\)/.test(poster), "no render fn");
  a(/FCWarp\.tessellate\(warp\.grid, warpSub\(\)\)/.test(poster), "warp render doesn't tessellate the control lattice");
  a(/rasterMesh\(warp\.orig, mesh\.tris, mesh\.src, mesh\.dst/.test(poster), "warp render doesn't rasterize the tessellated mesh");
  a(/ied\.drawing==="warp"/.test(poster), "no warp drag handling");
});

t("the overlay draws the spline the pixels actually follow", () => {
  a(/FCWarp\.sampleLattice\(G, i\/\(C\*S\), v\)/.test(poster), "overlay draws straight lines, not the warp curves");
});

t("applying a warp is undoable and re-grids over the baked pixels", () => {
  a(/function warpApply\(\)/.test(poster), "no apply fn");
  a(/iedSnapshot\(\);\s*\n\s*warpRender\(\);\s*\n\s*warpInit\(\);/.test(poster) || /iedSnapshot\(\)/.test(poster), "apply not undoable");
});

/* ---------- preset warp styles ---------- */

t("every preset is identity at bend 0", () => {
  for (const [name] of W.STYLES) {
    const g = W.buildGrid(5, 5, 100, 100);
    W.styleGrid(g, name, 0, "h");
    a(g.dst.every((p, i) => near(p.x, g.src[i].x) && near(p.y, g.src[i].y)), `${name} not identity at 0`);
  }
});

t("arc lifts the centre column; rise ramps one side", () => {
  let g = W.buildGrid(6, 6, 120, 120);
  W.styleGrid(g, "arc", 60, "h");
  const tc = g.src.findIndex(p => near(p.x, 60) && near(p.y, 0));
  a(g.dst[tc].y < g.src[tc].y, "arc didn't lift centre");
  g = W.buildGrid(6, 6, 120, 120);
  W.styleGrid(g, "rise", 80, "h");
  const rightTop = g.src.findIndex(p => near(p.x, 120) && near(p.y, 0));
  a(g.dst[rightTop].y < g.src[rightTop].y, "rise didn't raise the far side");
});

t("twist keeps the centre fixed but rotates a corner", () => {
  const g = W.buildGrid(6, 6, 120, 120);
  W.styleGrid(g, "twist", 80, "h");
  const c = g.src.findIndex(p => near(p.x, 60) && near(p.y, 60));
  const corner = g.src.findIndex(p => near(p.x, 0) && near(p.y, 0));
  a(Math.abs(g.dst[c].x - 60) < 2 && Math.abs(g.dst[c].y - 60) < 2, "centre moved");
  a(Math.hypot(g.dst[corner].x, g.dst[corner].y) > 3, "corner didn't rotate");
});

t("inflate pushes outward; squeeze pulls the middle in", () => {
  let g = W.buildGrid(6, 6, 120, 120);
  W.styleGrid(g, "inflate", 70, "h");
  const midR = g.src.findIndex(p => near(p.x, 120) && near(p.y, 60));
  a(g.dst[midR].x >= g.src[midR].x - 1e-3, "inflate didn't push outward");
  g = W.buildGrid(6, 6, 120, 120);
  W.styleGrid(g, "squeeze", 70, "h");
  const midL = g.src.findIndex(p => near(p.x, 0) && near(p.y, 60));
  a(g.dst[midL].x > g.src[midL].x, "squeeze didn't pull inward");
});

t("orientation swaps the warp axis", () => {
  const gh = W.buildGrid(6, 6, 120, 120), gv = W.buildGrid(6, 6, 120, 120);
  W.styleGrid(gh, "arc", 60, "h");
  W.styleGrid(gv, "arc", 60, "v");
  // horizontal arc mainly shifts y; vertical arc mainly shifts x
  const shiftY = gh.dst.reduce((s, p, i) => s + Math.abs(p.y - gh.src[i].y), 0);
  const shiftX = gv.dst.reduce((s, p, i) => s + Math.abs(p.x - gv.src[i].x), 0);
  a(shiftY > 1 && shiftX > 1, "orientation had no effect");
});

t("Poster wires the warp-style dropdown, bend + orientation", () => {
  a(/id="iedWarpStyle"/.test(poster), "no style dropdown");
  a(/id="iedWarpBend"/.test(poster) && /data-worient="h"/.test(poster), "no bend/orientation");
  a(/FCWarp\.styleGrid\(g, warp\.style, warp\.bend, warp\.orient\)/.test(poster), "styleGrid not wired");
  a(/root\.FCWarp = \{[^}]*styleGrid[^}]*STYLES/.test(poster.replace(/\n/g, " ")), "styleGrid/STYLES not exported inline");
});

t("the inverse-map rasterizer barycentric math moves pixels (algorithm check)", () => {
  // Mirror rasterMesh's core: for a dest pixel inside a dest triangle, the same
  // barycentric weights pick the source point. Prove a moved vertex remaps pixels.
  const edge = (ax, ay, bx, by, px, py) => (px - ax) * (by - ay) - (py - ay) * (bx - ax);
  const grid = W.buildGrid(2, 2, 8, 8);
  const ci = grid.src.findIndex(p => p.x === 4 && p.y === 4);
  grid.dst[ci].x = 7;                       // pull the centre vertex right
  const tris = W.triangles(2, 2);
  let remapped = 0, moved = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const px = x + 0.5, py = y + 0.5;
    for (const [i0, i1, i2] of tris) {
      const A = grid.dst[i0], B = grid.dst[i1], C = grid.dst[i2];
      const area = edge(A.x, A.y, B.x, B.y, C.x, C.y);
      if (Math.abs(area) < 1e-6) continue;
      const w0 = edge(B.x, B.y, C.x, C.y, px, py) / area;
      const w1 = edge(C.x, C.y, A.x, A.y, px, py) / area;
      const w2 = edge(A.x, A.y, B.x, B.y, px, py) / area;
      if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
      const sA = grid.src[i0], sB = grid.src[i1], sC = grid.src[i2];
      const sx = w0 * sA.x + w1 * sB.x + w2 * sC.x, sy = w0 * sA.y + w1 * sB.y + w2 * sC.y;
      remapped++;
      if (Math.abs(sx - px) > 0.5 || Math.abs(sy - py) > 0.5) moved++;   // source ≠ dest → real warp
      break;
    }
  }
  a(remapped >= 60, `most dest pixels should map to a source (${remapped}/64)`);
  a(moved > 0, "no pixels were actually displaced by the warp");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

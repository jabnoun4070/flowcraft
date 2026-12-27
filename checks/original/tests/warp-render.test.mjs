/* End-to-end pixel test for the image editor's deformers.
 *
 * The other suites check geometry (modules) and wiring (regexes on the HTML).
 * Neither would have caught the bug that actually shipped — FCWarp.triangles
 * being shadowed by FCPuppet's, so warpRender() threw on its first call. So this
 * suite lifts rasterMesh STRAIGHT OUT of flowcraft-poster.html, runs it against
 * the INLINED engines, and checks real pixels come out the far end. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

/* ---------- lift the real code out of the page ---------- */

function inlinedEngines(html) {
  const blocks = [...html.matchAll(/\/\* ===== FC\w+ — inlined VERBATIM[\s\S]*?\/\* ===== end FC\w+ ===== \*\//g)].map(m => m[0]);
  // engines get added over time; just require the ones this suite needs
  if (blocks.length < 2) throw new Error(`expected the inlined engine blocks, found ${blocks.length}`);
  return blocks.join("\n");
}
function rasterMeshSource(html) {
  const m = html.match(/function rasterMesh\(origCanvas, tris, srcPts, dstPts, region, smooth\)\{[\s\S]*?\n  return out;\n\}/);
  if (!m) throw new Error("rasterMesh not found in flowcraft-poster.html");
  return m[0];
}

// browser shims: just enough for rasterMesh
class FakeImageData {
  constructor(data, w, h) { this.data = data; this.width = w; this.height = h; }
}
function fakeCanvas(w, h, fill) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fill(data, (y * w + x) * 4, x, y);
  let reads = 0;
  const cv = {
    width: w, height: h,
    get _reads() { return reads; },
    getContext: () => ({ getImageData: () => { reads++; return new FakeImageData(new Uint8ClampedArray(data), w, h); } }),
  };
  return cv;
}

const win = {};
const sandbox = new Function("window", "ImageData",
  inlinedEngines(poster) + "\n" + rasterMeshSource(poster) +
  "\nreturn { FCWarp: window.FCWarp, FCPuppet: window.FCPuppet, rasterMesh };");
const { FCWarp, FCPuppet, rasterMesh } = sandbox(win, FakeImageData);

const px = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; };

/* ---------- mesh warp ---------- */

// a 64x64 image: left half red / right half blue, over 4px vertical stripes.
// The halves make direction measurable; the stripes make ANY displacement show
// up as a colour change, which a flat fill would hide.
const W = 64, H = 64;
const stripes = () => fakeCanvas(W, H, (d, i, x) => {
  const band = (x >> 2) & 1;
  d[i] = (x < W / 2 ? 220 : 20) - (band ? 40 : 0);
  d[i + 1] = band ? 30 : 90;
  d[i + 2] = (x < W / 2 ? 20 : 220) - (band ? 40 : 0);
  d[i + 3] = 255;
});

t("an untouched warp grid rasterizes the image back unchanged", () => {
  const cv = stripes();
  const grid = FCWarp.buildGrid(6, 6, W, H);
  const mesh = FCWarp.tessellate(grid, 4);
  const out = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, { x: 0, y: 0, w: W, h: H }, false);
  const ref = cv.getContext().getImageData();
  let diff = 0;
  for (let i = 0; i < out.data.length; i++) if (out.data[i] !== ref.data[i]) diff++;
  a(diff === 0, `${diff} channels changed on an identity warp`);
});

t("dragging a handle actually moves pixels, and every pixel stays opaque", () => {
  const cv = stripes();
  const grid = FCWarp.buildGrid(6, 6, W, H);
  const before = FCWarp.tessellate(grid, 4);
  const ref = rasterMesh(cv, before.tris, before.src, before.dst, { x: 0, y: 0, w: W, h: H }, false);
  // pull the centre handle hard to the right
  const ci = grid.dst.findIndex(q => q.x === W / 2 && q.y === H / 2);
  a(ci >= 0, "no centre handle");
  grid.dst[ci].x += 18;
  const mesh = FCWarp.tessellate(grid, 4);
  const out = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, { x: 0, y: 0, w: W, h: H }, false);
  let moved = 0, holes = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const A = px(out, x, y), B = px(ref, x, y);
    if (A[0] !== B[0] || A[1] !== B[1] || A[2] !== B[2]) moved++;
    if (A[3] === 0) holes++;
  }
  a(moved > 200, `warp barely changed anything (${moved} px)`);
  a(holes === 0, `${holes} pixels came out transparent — the mesh left gaps`);
  // the red/blue seam near the centre row must have shifted right
  const seam = (img, y) => { for (let x = 0; x < W; x++) if (px(img, x, y)[2] > 150) return x; return -1; };
  a(seam(out, H / 2) > seam(ref, H / 2) + 8, "the seam didn't follow the handle");
});

t("a warp preset bends the image without tearing it", () => {
  const cv = stripes();
  const grid = FCWarp.buildGrid(10, 10, W, H);
  FCWarp.styleGrid(grid, "arc", 60, "h");
  const mesh = FCWarp.tessellate(grid, 3);
  const out = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, { x: 0, y: 0, w: W, h: H }, true);
  let opaque = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px(out, x, y)[3] > 200) opaque++;
  a(opaque > W * H * 0.55, `arc left too much of the frame empty (${opaque}/${W * H})`);
});

t("the pristine source is read once, not once per triangle", () => {
  const cv = stripes();
  const grid = FCWarp.buildGrid(6, 6, W, H);
  const mesh = FCWarp.tessellate(grid, 4);
  rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, null, false);
  const afterFirst = cv._reads;
  for (let i = 0; i < 5; i++) rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, null, false);
  a(afterFirst === 1, `first render read the source ${afterFirst} times`);
  a(cv._reads === 1, `${cv._reads} reads after 6 frames — the cache isn't holding`);
});

t("bilinear sampling smooths the result without inventing colour", () => {
  const cv = stripes();
  const grid = FCWarp.buildGrid(4, 4, W, H);
  const ci = grid.dst.findIndex(q => q.x === W / 2 && q.y === H / 2);
  // must move HORIZONTALLY: the stripes only vary in x, so a purely vertical
  // displacement resamples the same columns and the two filters agree
  grid.dst[ci].x += 9; grid.dst[ci].y += 11;
  const mesh = FCWarp.tessellate(grid, 4);
  const nn = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, null, false);
  const bl = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, null, true);
  let softened = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const A = px(nn, x, y), B = px(bl, x, y);
    if (A[0] !== B[0]) softened++;
    a(B[0] <= 221 && B[2] <= 221 && B[1] <= 91, "bilinear pushed a channel outside the source range");
  }
  a(softened > 0, "bilinear produced an identical image to nearest-neighbour");
});

/* ---------- "Limit warp to the current selection" ---------- */

// exactly what warpInit() does: build the grid over the region, then shift every
// point by the region origin
function regionGrid(cols, rows, rg) {
  const g = FCWarp.buildGrid(cols, rows, rg.w, rg.h);
  for (const q of g.src) { q.x += rg.x; q.y += rg.y; }
  for (const q of g.dst) { q.x += rg.x; q.y += rg.y; }
  return g;
}
// exactly what warpStyleRegion() does
function styleInRegion(g, rg, name, bend, orient) {
  for (const q of g.src) { q.x -= rg.x; q.y -= rg.y; }
  for (const q of g.dst) { q.x -= rg.x; q.y -= rg.y; }
  g.w = rg.w; g.h = rg.h;
  FCWarp.styleGrid(g, name, bend, orient);
  for (const q of g.src) { q.x += rg.x; q.y += rg.y; }
  for (const q of g.dst) { q.x += rg.x; q.y += rg.y; }
  return g;
}

const RG = { x: 16, y: 12, w: 32, h: 40 };

// The `stripes` image only varies along x, so a mostly-vertical displacement
// resamples the same colour and looks like "nothing happened". This one varies
// in both axes, so any movement in any direction shows up.
const checker = () => fakeCanvas(W, H, (d, i, x, y) => {
  const c = ((x >> 2) + (y >> 2)) & 1;
  d[i] = c ? 230 : 25; d[i + 1] = (x * 3) & 255; d[i + 2] = c ? 25 : 230; d[i + 3] = 255;
});

t("a region-limited grid spans exactly the selection, not the image", () => {
  const g = regionGrid(6, 6, RG);
  const xs = g.src.map(q => q.x), ys = g.src.map(q => q.y);
  a(Math.min(...xs) === RG.x && Math.max(...xs) === RG.x + RG.w, "grid x doesn't match the selection");
  a(Math.min(...ys) === RG.y && Math.max(...ys) === RG.y + RG.h, "grid y doesn't match the selection");
  // and the tessellator must pick the region origin up from src[0], not assume 0,0
  const mesh = FCWarp.tessellate(g, 4);
  const mxs = mesh.src.map(q => q.x), mys = mesh.src.map(q => q.y);
  a(Math.abs(Math.min(...mxs) - RG.x) < 1e-9 && Math.abs(Math.max(...mxs) - (RG.x + RG.w)) < 1e-9, "tessellated src escaped the region in x");
  a(Math.abs(Math.min(...mys) - RG.y) < 1e-9 && Math.abs(Math.max(...mys) - (RG.y + RG.h)) < 1e-9, "tessellated src escaped the region in y");
});

t("warping inside a selection leaves every pixel outside it untouched", () => {
  const cv = checker();
  const ref = cv.getContext().getImageData();
  const g = regionGrid(6, 6, RG);
  const ci = g.dst.findIndex(q => Math.abs(q.x - (RG.x + RG.w / 2)) < 1e-9 && Math.abs(q.y - (RG.y + RG.h / 2)) < 1e-9);
  a(ci >= 0, "no centre handle in the region grid");
  g.dst[ci].x += 5; g.dst[ci].y -= 6;
  const mesh = FCWarp.tessellate(g, 4);
  const out = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, RG, false);
  let leaked = 0, changedInside = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const inside = x >= RG.x && x < RG.x + RG.w && y >= RG.y && y < RG.y + RG.h;
    const same = out.data[i] === ref.data[i] && out.data[i + 1] === ref.data[i + 1]
              && out.data[i + 2] === ref.data[i + 2] && out.data[i + 3] === ref.data[i + 3];
    if (!inside && !same) leaked++;
    if (inside && !same) changedInside++;
  }
  a(leaked === 0, `${leaked} pixels changed OUTSIDE the selection`);
  // A Catmull-Rom handle's support is +/-1 control cell, so with a 6x6 grid over
  // a 32x40 selection only about 11x13 px can move at all — of which ~114 shift
  // by more than half a pixel. Anything near that means the warp is landing.
  a(changedInside > 60, `the warp barely touched the selection (${changedInside} px)`);
});

t("a region-limited warp doesn't punch a hole in the selection", () => {
  const cv = stripes();
  const g = regionGrid(6, 6, RG);
  const ci = g.dst.findIndex(q => Math.abs(q.x - (RG.x + RG.w / 2)) < 1e-9 && Math.abs(q.y - (RG.y + RG.h / 2)) < 1e-9);
  g.dst[ci].x += 8;
  const mesh = FCWarp.tessellate(g, 4);
  const out = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, RG, false);
  let holes = 0;
  for (let y = RG.y; y < RG.y + RG.h; y++) for (let x = RG.x; x < RG.x + RG.w; x++)
    if (out.data[(y * W + x) * 4 + 3] === 0) holes++;
  a(holes === 0, `${holes} transparent pixels left inside the selection`);
});

/* ---------- warp styles ---------- */

t("every style is an exact identity at bend 0, region offset included", () => {
  for (const [name] of FCWarp.STYLES) for (const orient of ["h", "v"]) {
    const g = styleInRegion(regionGrid(8, 8, RG), RG, name, 0, orient);
    for (let i = 0; i < g.src.length; i++)
      a(Math.abs(g.dst[i].x - g.src[i].x) < 1e-9 && Math.abs(g.dst[i].y - g.src[i].y) < 1e-9,
        `${name}/${orient} is not identity at bend 0 inside a region`);
  }
});

t("styles are applied relative to the SELECTION, not the whole image", () => {
  // arc's parabola is zero at u=0 and u=1, so the region's left and right edges
  // must not move. If the style were normalised against the image instead, the
  // region's edges would land mid-parabola and shift.
  const g = styleInRegion(regionGrid(8, 8, RG), RG, "arc", 70, "h");
  for (let i = 0; i < g.src.length; i++) {
    const onEdge = Math.abs(g.src[i].x - RG.x) < 1e-9 || Math.abs(g.src[i].x - (RG.x + RG.w)) < 1e-9;
    if (onEdge) a(Math.abs(g.dst[i].y - g.src[i].y) < 1e-6, "arc moved the selection's left/right edge");
  }
  const topMid = g.src.findIndex(q => Math.abs(q.x - (RG.x + RG.w / 2)) < 1e-9 && Math.abs(q.y - RG.y) < 1e-9);
  a(topMid >= 0 && g.dst[topMid].y < g.src[topMid].y - 1, "arc didn't lift the selection's centre");
});

t("no style throws or produces NaN, at either polarity and both axes", () => {
  for (const [name] of FCWarp.STYLES) for (const orient of ["h", "v"]) for (const bend of [-100, -35, 35, 100]) {
    const g = styleInRegion(regionGrid(6, 6, RG), RG, name, bend, orient);
    for (const q of g.dst)
      a(Number.isFinite(q.x) && Number.isFinite(q.y), `${name}/${orient}@${bend} produced a non-finite point`);
    const mesh = FCWarp.tessellate(g, 3);
    for (const q of mesh.dst)
      a(Number.isFinite(q.x) && Number.isFinite(q.y), `${name}/${orient}@${bend} tessellated to a non-finite point`);
  }
});

t("every style actually deforms the grid at full bend", () => {
  for (const [name] of FCWarp.STYLES) {
    if (name === "custom") continue;
    const g = styleInRegion(regionGrid(8, 8, RG), RG, name, 100, "h");
    const shift = g.dst.reduce((s, q, i) => s + Math.hypot(q.x - g.src[i].x, q.y - g.src[i].y), 0);
    a(shift > 1, `${name} did nothing at bend 100`);
  }
});

t("every style renders real pixels through the region-limited rasterizer", () => {
  for (const [name] of FCWarp.STYLES) {
    if (name === "custom") continue;
    const cv = stripes();
    const g = styleInRegion(regionGrid(8, 8, RG), RG, name, 60, "h");
    const mesh = FCWarp.tessellate(g, 3);
    const out = rasterMesh(cv, mesh.tris, mesh.src, mesh.dst, RG, false);
    let leaked = 0, painted = 0;
    const ref = cv.getContext().getImageData();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const inside = x >= RG.x && x < RG.x + RG.w && y >= RG.y && y < RG.y + RG.h;
      if (!inside && out.data[i] !== ref.data[i]) leaked++;
      if (inside && out.data[i + 3] > 0) painted++;
    }
    a(leaked === 0, `${name} painted outside the selection`);
    a(painted > RG.w * RG.h * 0.35, `${name} left the selection mostly empty (${painted}/${RG.w * RG.h})`);
  }
});

/* ---------- puppet ---------- */

// a horizontal arm on a transparent field
function armCanvas() {
  const w = 96, h = 48;
  return {
    cv: fakeCanvas(w, h, (d, i, x, y) => {
      const on = y >= 18 && y < 30 && x >= 6 && x < 90;
      d[i] = 200; d[i + 1] = 120; d[i + 2] = 60; d[i + 3] = on ? 255 : 0;
    }), w, h,
  };
}
function armMask(w, h) {
  const m = new Uint8Array(w * h);
  for (let y = 18; y < 30; y++) for (let x = 6; x < 90; x++) m[y * w + x] = 1;
  return m;
}

t("the puppet mesh rasterizes the cutout back unchanged at rest", () => {
  const { cv, w, h } = armCanvas();
  const mesh = FCPuppet.buildMeshFromMask(armMask(w, h), w, h, 8);
  const out = rasterMesh(cv, mesh.tris, mesh.rest, mesh.verts, { x: 0, y: 0, w, h }, false);
  let lost = 0;
  const ref = cv.getContext().getImageData();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (ref.data[i + 3] > 200 && out.data[i + 3] < 128) lost++;
  }
  a(lost === 0, `${lost} opaque pixels dropped out at rest — the mesh is cutting inside its own alpha edge`);
});

t("the rasterized mesh never paints outside the cutout's alpha", () => {
  // THE SCREENSHOT BUG: the old whole-cell mesh reached a full cell past the
  // alpha edge, so warping smeared pixels into what should stay transparent.
  const { cv, w, h } = armCanvas();
  const mesh = FCPuppet.buildMeshFromMask(armMask(w, h), w, h, 8);
  const out = rasterMesh(cv, mesh.tris, mesh.rest, mesh.verts, { x: 0, y: 0, w, h }, false);
  let bled = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const far = y < 15 || y >= 33 || x < 3 || x >= 93;   // well clear of the arm
    if (far && out.data[(y * w + x) * 4 + 3] > 40) bled++;
  }
  a(bled === 0, `${bled} pixels painted outside the silhouette`);
});

t("pinning one end and lifting the other bends the arm in the output pixels", () => {
  const { cv, w, h } = armCanvas();
  const mesh = FCPuppet.buildMeshFromMask(armMask(w, h), w, h, 8);
  let li = -1, ri = -1, lx = 1e9, rx = -1e9;
  for (let i = 0; i < mesh.verts.length; i++) {
    const v = mesh.verts[i];
    if (Math.abs(v.y - 24) > 7) continue;
    if (v.x < lx) { lx = v.x; li = i; }
    if (v.x > rx) { rx = v.x; ri = i; }
  }
  const pos = FCPuppet.solve(mesh, [
    { index: li, x: mesh.verts[li].x, y: mesh.verts[li].y },
    { index: ri, x: mesh.verts[ri].x, y: mesh.verts[ri].y - 14 },
  ], 150);
  const out = rasterMesh(cv, mesh.tris, mesh.rest, pos, { x: 0, y: 0, w, h }, true);
  // centre of mass of the right-hand third should have risen
  const com = (img, x0, x1) => {
    let s = 0, n = 0;
    for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) {
      const al = img.data[(y * w + x) * 4 + 3];
      if (al > 128) { s += y; n++; }
    }
    return n ? s / n : NaN;
  };
  const ref = cv.getContext().getImageData();
  const before = com(ref, 62, 88), after = com(out, 62, 88);
  a(!Number.isNaN(after), "the far end of the arm vanished");
  a(after < before - 3, `far end didn't lift: ${before.toFixed(1)} → ${after.toFixed(1)}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

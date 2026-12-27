/* Puppet warp (ARAP): the pure solver plus the image-editor wiring. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const require = createRequire(import.meta.url);
require("../flowcraft-puppet.js");
const P = globalThis.FCPuppet;
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const el = (pos, i, j) => Math.hypot(pos[i].x - pos[j].x, pos[i].y - pos[j].y);

/* ---------- engine ---------- */

t("mesh has the right vertex + triangle counts and adjacency", () => {
  const m = P.buildMesh(100, 100, 4, 4);
  a(m.verts.length === 25, "vert count");
  a(m.tris.length === 2 * 4 * 4, "tri count");
  a(m.nbrs.every(n => n.length >= 2), "adjacency missing");
});

t("no pins returns the rest shape untouched", () => {
  const m = P.buildMesh(100, 100, 4, 4);
  const out = P.solve(m, [], 10);
  a(out.every((q, i) => Math.abs(q.x - m.rest[i].x) < 1e-9 && Math.abs(q.y - m.rest[i].y) < 1e-9), "moved without pins");
});

t("pins are honoured exactly; held pins stay put", () => {
  const m = P.buildMesh(100, 100, 4, 4);
  const out = P.solve(m, [{ index: 0, x: 0, y: 0 }, { index: 24, x: 180, y: 180 }], 60);
  a(Math.abs(out[24].x - 180) < 1e-6 && Math.abs(out[24].y - 180) < 1e-6, "dragged pin off-target");
  a(Math.abs(out[0].x) < 1e-6 && Math.abs(out[0].y) < 1e-6, "held pin drifted");
});

t("interior vertices deform toward a dragged pin", () => {
  const m = P.buildMesh(100, 100, 4, 4);
  const out = P.solve(m, [{ index: 0, x: 0, y: 0 }, { index: 24, x: 180, y: 180 }], 60);
  a(out[12].x > m.rest[12].x && out[12].y > m.rest[12].y, "interior didn't follow");
});

t("the solve is deterministic (stable)", () => {
  const m = P.buildMesh(100, 100, 4, 4);
  const pins = [{ index: 0, x: 0, y: 0 }, { index: 24, x: 160, y: 160 }];
  const A = P.solve(m, pins, 50), B = P.solve(m, pins, 50);
  a(A.every((q, i) => Math.hypot(q.x - B[i].x, q.y - B[i].y) < 1e-9), "non-deterministic");
});

t("deformation stays as-rigid-as-possible (interior edges don't blow up)", () => {
  const m = P.buildMesh(100, 100, 4, 4);
  const pins = [{ index: 0, x: 0, y: 0 }, { index: 2, x: 50, y: 0 }, { index: 4, x: 100, y: 0 }, { index: 22, x: 50, y: 130 }];
  const out = P.solve(m, pins, 80);
  const rest = el(m.rest, 11, 12), cur = el(out, 11, 12);
  a(Math.abs(cur - rest) < rest * 0.9, `interior edge stretched too much: ${rest}→${cur}`);
});

t("nearestVert finds the closest mesh vertex", () => {
  const m = P.buildMesh(100, 100, 4, 4);
  const vi = P.nearestVert(m, 26, 24);   // near the (25,25) vertex
  a(Math.abs(m.verts[vi].x - 25) < 1e-6 && Math.abs(m.verts[vi].y - 25) < 1e-6, "wrong nearest vertex");
});

/* ---------- Poster wiring ---------- */

t("the puppet engine is inlined into Poster (works from file://)", () => {
  a(/const FCPuppet = window\.FCPuppet;/.test(poster), "FCPuppet not bound from the inlined module");
  a(/function arapPass\(mesh, pos, pinned\)/.test(poster), "solver body not inlined");
});

t("the inlined copy is byte-identical to flowcraft-puppet.js", () => {
  const mod = readFileSync(new URL("../flowcraft-puppet.js", import.meta.url), "utf8").replace(/\s+$/, "");
  a(poster.includes(mod), "flowcraft-poster.html has drifted from the module — run: node tools/sync-inline.mjs");
});

t("the image editor has a Puppet tool with pins + apply/clear", () => {
  a(/data-tool="puppet"/.test(poster), "no puppet tool");
  a(/id="iedPuppetClear"/.test(poster) && /id="iedPuppetApply"/.test(poster), "no clear/apply");
  a(/id="iedPuppetShowMesh"/.test(poster), "no show-mesh toggle");
});

t("puppet drops pins, solves on drag, and renders deformed triangles", () => {
  a(/function puppetSolve\(quick\)/.test(poster) && /FCPuppet\.solve\(puppet\.mesh, P, iters,/.test(poster), "solve not wired");
  a(/ied\.drawing==="puppet"/.test(poster), "no puppet drag handling");
  a(/rasterMesh\(puppet\.orig, puppet\.mesh\.tris, puppet\.mesh\.rest, puppet\.pos/.test(poster), "puppet doesn't rasterize the deformed mesh");
  a(/function puppetApply\(\)/.test(poster) && /iedSnapshot\(\)/.test(poster), "apply not undoable");
});

t("puppet works on the whole silhouette, with no dead selection code", () => {
  // There was a puppetRegion() that clipped to the selection bbox and was never
  // called — the old test asserted on it and passed, which read as a working
  // feature. Puppet is full-image ON PURPOSE: the mesh follows the whole alpha
  // outline, so a bbox clip would slice limbs off mid-solve.
  a(!/function puppetRegion\(\)/.test(poster), "dead puppetRegion() is back");
  a(/puppet\.region = \{ x:0, y:0, w:W, h:H \};/.test(poster), "puppet no longer renders full-image");
  a(/id="iedWarpSel"/.test(poster), "Mesh warp lost its limit-to-selection option");
  a(!/iedPuppetSel/.test(poster), "puppet advertises a selection limit it doesn't implement");
});

t("an un-applied warp reverts its pixels when the tool ends", () => {
  a(/if \(warp\.orig && !warp\.committed && !keepPixels\)/.test(poster), "warp doesn't revert on end without apply");
  a(/warp\.committed = true;/.test(poster), "warp apply doesn't mark committed");
});

t("an un-applied puppet warp reverts its pixels when the tool ends", () => {
  a(/if \(puppet\.orig && !puppet\.committed && !keepPixels\)/.test(poster), "puppet doesn't revert on end without apply");
  a(/puppet\.committed = true;/.test(poster), "puppet apply doesn't mark committed");
});

t("clone-stamp source is reset when a new image opens", () => {
  a(/ied\.cloneSrc = null; ied\.cloneOff = null;/.test(poster), "clone source leaks between images");
});

t("warp/puppet render via the inverse-map rasterizer (no self-draw vanish)", () => {
  // Regression: the clip+setTransform+drawImage technique could vanish/blank the
  // image. Rendering now inverse-maps each dest pixel to the pristine source via
  // rasterMesh — deterministic, no canvas-state quirks.
  a(/function rasterMesh\(origCanvas, tris, srcPts, dstPts, region, smooth\)/.test(poster), "no rasterMesh");
  a(/rasterMesh\(warp\.orig, mesh\.tris, mesh\.src, mesh\.dst/.test(poster), "warp doesn't use rasterMesh");
  a(/rasterMesh\(puppet\.orig, puppet\.mesh\.tris/.test(poster), "puppet doesn't use rasterMesh");
  a(/const sx=w0\*sA\.x\+w1\*sB\.x\+w2\*sC\.x/.test(poster), "rasterizer doesn't barycentric-map source");
});

t("leaving the canvas keeps the selection marquee visible", () => {
  // Regression: pointerleave blanked the overlay, so the selection vanished when
  // the cursor left the image. It must repaint the selection instead.
  a(/pointerleave[\s\S]{0,320}iedPaintSel\(\)/.test(poster), "pointerleave doesn't repaint the selection");
});

t("buildMeshFromMask follows the silhouette and does NOT bridge gaps", () => {
  // two separate vertical bars (like two legs) with a gap between them
  const W = 60, H = 60, mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if ((x >= 10 && x < 22) || (x >= 38 && x < 50)) mask[y * W + x] = 1;
  const m = P.buildMeshFromMask(mask, W, H, 10);
  a(m.verts.length > 0 && m.tris.length > 0, "empty silhouette mesh");
  let spansGap = false;
  for (const [i0, i1, i2] of m.tris) {
    const xs = [m.verts[i0].x, m.verts[i1].x, m.verts[i2].x];
    if (Math.min(...xs) < 25 && Math.max(...xs) > 35) spansGap = true;
  }
  a(!spansGap, "mesh bridged the gap between separate limbs");
});

t("a pinned limb bends rigidly (length preserved, whole limb rotates)", () => {
  const AW = 120, AH = 20, arm = new Uint8Array(AW * AH).fill(1);
  const m = P.buildMeshFromMask(arm, AW, AH, 10);
  const midY = 10; let li = -1, ri = -1, lx = 1e9, rx = -1e9;
  for (let i = 0; i < m.verts.length; i++) { const v = m.verts[i];
    if (Math.abs(v.y - midY) < 6) { if (v.x < lx) { lx = v.x; li = i; } if (v.x > rx) { rx = v.x; ri = i; } } }
  const restLen = Math.hypot(m.verts[ri].x - m.verts[li].x, m.verts[ri].y - m.verts[li].y);
  const pins = [{ index: li, x: m.verts[li].x, y: m.verts[li].y },
                { index: ri, x: m.verts[ri].x, y: m.verts[ri].y - 60 }];
  const pos = P.solve(m, pins, 150);
  a(pos[ri].y < m.verts[ri].y - 30, "far end didn't swing up");
  const newLen = Math.hypot(pos[ri].x - pos[li].x, pos[ri].y - pos[li].y);
  a(Math.abs(newLen - restLen) / restLen < 0.35, `limb stretched like rubber: ${restLen.toFixed(0)}→${newLen.toFixed(0)}`);
});

t("Poster builds the puppet mesh from the alpha silhouette", () => {
  a(/const mask = new Uint8Array\(W\*H\)/.test(poster), "no alpha mask built");
  a(/px\[i\*4\+3\] > 12/.test(poster), "mask doesn't read the alpha channel");
  a(/FCPuppet\.buildMeshFromMask\(mask, W, H, spacing\)/.test(poster), "puppetInit doesn't use the silhouette mesh");
});

/* ---------- Photoshop-style triangular cover ---------- */

// an L-shaped blob with a deep notch, plus a detached speck
function shapes() {
  const W = 160, H = 160, mask = new Uint8Array(W * H);
  const set = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask[y * W + x] = 1; };
  set(20, 20, 60, 140);        // vertical bar
  set(20, 110, 130, 140);      // foot of the L
  set(140, 10, 152, 22);       // detached speck, far away
  return { W, H, mask };
}

t("the mesh stops AT the alpha edge instead of overshooting it", () => {
  // THE BUG in the screenshot: whole grid cells were kept whenever they touched
  // one opaque pixel, so the mesh hung a full cell outside the cutout on every
  // side. A triangulated cover must not stray more than about a pixel out.
  const { W, H, mask } = shapes();
  const spacing = 10;
  const m = P.buildMeshFromMask(mask, W, H, spacing);
  const opaque = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x];
  // distance from each vertex to the nearest opaque pixel, by local search
  let worst = 0;
  for (const v of m.verts) {
    let best = Infinity;
    for (let r = 0; r <= 6 && best === Infinity; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
        if (opaque(Math.round(v.x) + dx, Math.round(v.y) + dy)) best = Math.min(best, Math.hypot(dx, dy));
    worst = Math.max(worst, best === Infinity ? 99 : best);
  }
  a(worst <= 2.5, `a mesh vertex sits ${worst.toFixed(1)}px outside the cutout (a whole cell is ${spacing}px)`);
});

t("no triangle covers mostly-transparent area (the notch stays empty)", () => {
  const { W, H, mask } = shapes();
  const m = P.buildMeshFromMask(mask, W, H, 10);
  const opaque = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !!mask[y * W + x];
  let bad = 0;
  for (const [i0, i1, i2] of m.tris) {
    const A = m.verts[i0], B = m.verts[i1], C = m.verts[i2];
    let hit = 0, tot = 0;
    for (let u = 1; u <= 4; u++) for (let v = 1; u + v <= 5; v++) {
      const w = 6 - u - v; if (w < 1) continue;
      tot++;
      if (opaque(Math.round((A.x * u + B.x * v + C.x * w) / 6), Math.round((A.y * u + B.y * v + C.y * w) / 6))) hit++;
    }
    if (tot && hit / tot < 0.4) bad++;
  }
  a(bad === 0, `${bad} triangles sit over transparent pixels`);
});

t("the notch is never bridged: no triangle spans the concave corner", () => {
  const { W, H, mask } = shapes();
  const m = P.buildMeshFromMask(mask, W, H, 10);
  // the empty region right of the bar and above the foot is x>70, y<100
  let spans = false;
  for (const [i0, i1, i2] of m.tris) {
    const xs = [m.verts[i0].x, m.verts[i1].x, m.verts[i2].x];
    const ys = [m.verts[i0].y, m.verts[i1].y, m.verts[i2].y];
    const cx = (xs[0] + xs[1] + xs[2]) / 3, cy = (ys[0] + ys[1] + ys[2]) / 3;
    if (cx > 70 && cx < 135 && cy < 100) spans = true;   // (>135 is the detached speck)
  }
  a(!spans, "the mesh bridged the notch");
});

t("triangles are well-shaped, not slivers", () => {
  const { W, H, mask } = shapes();
  const m = P.buildMeshFromMask(mask, W, H, 10);
  let slivers = 0;
  for (const [i0, i1, i2] of m.tris) {
    const A = m.verts[i0], B = m.verts[i1], C = m.verts[i2];
    const e = [Math.hypot(B.x - A.x, B.y - A.y), Math.hypot(C.x - B.x, C.y - B.y), Math.hypot(A.x - C.x, A.y - C.y)];
    const area = Math.abs((B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y)) / 2;
    const longest = Math.max(...e);
    if (area / (longest * longest) < 0.04) slivers++;   // very thin
  }
  a(slivers / m.tris.length < 0.2, `${slivers}/${m.tris.length} triangles are slivers`);
});

t("the mesh covers the silhouette (no big unmeshed holes)", () => {
  const { W, H, mask } = shapes();
  const m = P.buildMeshFromMask(mask, W, H, 10);
  const inTri = (px, py, A, B, C) => {
    const d = (ax, ay, bx, by) => (px - ax) * (by - ay) - (py - ay) * (bx - ax);
    const s = Math.sign(d(A.x, A.y, B.x, B.y)) + Math.sign(d(B.x, B.y, C.x, C.y)) + Math.sign(d(C.x, C.y, A.x, A.y));
    return Math.abs(s) === 3;
  };
  let opaqueSamples = 0, covered = 0;
  for (let y = 2; y < H; y += 5) for (let x = 2; x < W; x += 5) {
    if (!mask[y * W + x]) continue;
    opaqueSamples++;
    for (const [i0, i1, i2] of m.tris)
      if (inTri(x, y, m.verts[i0], m.verts[i1], m.verts[i2])) { covered++; break; }
  }
  a(covered / opaqueSamples > 0.9, `only ${(covered / opaqueSamples * 100).toFixed(0)}% of the cutout is meshed`);
});

t("a detached speck gets its own island — never joined to the main shape", () => {
  const { W, H, mask } = shapes();
  const m = P.buildMeshFromMask(mask, W, H, 10);
  for (const [i0, i1, i2] of m.tris) {
    const xs = [m.verts[i0].x, m.verts[i1].x, m.verts[i2].x];
    a(!(Math.min(...xs) < 65 && Math.max(...xs) > 135), "a triangle reaches from the shape to the speck");
  }
});

t("holes in the cutout are meshed as holes", () => {
  const W = 120, H = 120, mask = new Uint8Array(W * H);
  for (let y = 10; y < 110; y++) for (let x = 10; x < 110; x++) mask[y * W + x] = 1;
  for (let y = 45; y < 75; y++) for (let x = 45; x < 75; x++) mask[y * W + x] = 0;   // punch a hole
  const m = P.buildMeshFromMask(mask, W, H, 8);
  let inHole = 0;
  for (const [i0, i1, i2] of m.tris) {
    const cx = (m.verts[i0].x + m.verts[i1].x + m.verts[i2].x) / 3;
    const cy = (m.verts[i0].y + m.verts[i1].y + m.verts[i2].y) / 3;
    if (cx > 50 && cx < 70 && cy > 50 && cy < 70) inHole++;
  }
  a(inHole === 0, `${inHole} triangles were meshed across the hole`);
});

t("mesh density is resolution-independent (same shape, 4x pixels ≈ same mesh)", () => {
  const build = (k) => {
    const W = 100 * k, H = 100 * k, mask = new Uint8Array(W * H);
    for (let y = 10 * k; y < 90 * k; y++) for (let x = 10 * k; x < 90 * k; x++) mask[y * W + x] = 1;
    return P.buildMeshFromMask(mask, W, H, 8 * k);
  };
  const a1 = build(1), a4 = build(4);
  const ratio = a4.tris.length / a1.tris.length;
  a(ratio > 0.6 && ratio < 1.6, `triangle count swung with image size: ${a1.tris.length} vs ${a4.tris.length}`);
});

t("contour tracing closes its loops and follows the outline", () => {
  const W = 40, H = 40, mask = new Uint8Array(W * H);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) mask[y * W + x] = 1;
  const isIn = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !!mask[y * W + x];
  const loops = P.traceContours(isIn, { x0: 10, y0: 10, x1: 29, y1: 29 });
  a(loops.length === 1, `expected one outline, got ${loops.length}`);
  a(Math.abs(P.polyArea(loops[0]) - 400) < 45, `outline area off: ${P.polyArea(loops[0])}`);
  for (const pt of loops[0]) a(pt.x >= 9.4 && pt.x <= 30.1 && pt.y >= 9.4 && pt.y <= 30.1, "outline point strayed");
});

t("Delaunay is a valid triangulation (empty circumcircles)", () => {
  const pts = [];
  for (let i = 0; i < 60; i++) pts.push({ x: (i * 37 % 100) + (i % 7) * 0.31, y: (i * 61 % 100) + (i % 5) * 0.27 });
  const tris = P.delaunay(pts);
  a(tris.length > 30, `too few triangles: ${tris.length}`);
  let violations = 0;
  for (const [i0, i1, i2] of tris) {
    const A = pts[i0], B = pts[i1], C = pts[i2];
    const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
    if (Math.abs(d) < 1e-9) continue;
    const a2 = A.x * A.x + A.y * A.y, b2 = B.x * B.x + B.y * B.y, c2 = C.x * C.x + C.y * C.y;
    const ux = (a2 * (B.y - C.y) + b2 * (C.y - A.y) + c2 * (A.y - B.y)) / d;
    const uy = (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / d;
    const r2 = (A.x - ux) ** 2 + (A.y - uy) ** 2;
    for (let k = 0; k < pts.length; k++) {
      if (k === i0 || k === i1 || k === i2) continue;
      if ((pts[k].x - ux) ** 2 + (pts[k].y - uy) ** 2 < r2 * (1 - 1e-6)) { violations++; break; }
    }
  }
  a(violations === 0, `${violations} triangles have a point inside their circumcircle`);
});

/* ---------- Poster wiring for the new mesh ---------- */

t("Poster exposes a mesh-density control that rebuilds the triangulation", () => {
  a(/id="iedPuppetDensity"/.test(poster), "no density control");
  a(/function puppetSpacing\(W, H\)/.test(poster), "spacing isn't derived from the density setting");
  a(/const spacing = puppetSpacing\(W, H\);/.test(poster), "puppetInit ignores the density setting");
  a(/iedPuppetDensity"\)\?\.addEventListener/.test(poster), "density change doesn't rebuild the mesh");
});

t("changing density bakes an un-applied pose instead of discarding it", () => {
  a(/if \(puppet\.pins\.length\) puppetApply\(\);\s*\n\s*else puppetInit\(\);/.test(poster),
    "rebuilding the mesh would silently throw away the user's pose");
});

t("the triangular cover is shown by default", () => {
  a(/showMesh:true/.test(poster), "mesh overlay defaults off");
  a(/id="iedPuppetShowMesh" checked/.test(poster), "show-mesh checkbox doesn't match the default");
  a(/puppet\.showMesh !== false/.test(poster), "overlay doesn't draw the mesh");
});

/* ---------- image-editor tool switching ---------- */

t("switching deformers ends the old one BEFORE starting the new one", () => {
  // REGRESSION: setIedTool ran warpInit() first and puppetEnd() second. puppetEnd
  // wipes the overlay unconditionally, so the warp grid was erased the instant it
  // was drawn; and warpInit() snapshotted ied.work while it still held
  // puppet-deformed pixels, so dragging a handle painted the old pose back.
  const m = poster.match(/function setIedTool\(tool\)\{[\s\S]*?\n\}/);
  a(m, "setIedTool not found");
  const body = m[0].replace(/\/\/[^\n]*/g, "");   // the comment names these calls too
  const iWarpEnd = body.indexOf("warpEnd()"), iPuppetEnd = body.indexOf("puppetEnd()");
  const iWarpInit = body.indexOf("warpInit()"), iPuppetInit = body.indexOf("puppetInit()");
  a(iWarpEnd >= 0 && iPuppetEnd >= 0 && iWarpInit >= 0 && iPuppetInit >= 0, "missing init/end calls");
  a(iWarpEnd < iWarpInit && iWarpEnd < iPuppetInit, "warpEnd must run before any Init");
  a(iPuppetEnd < iWarpInit && iPuppetEnd < iPuppetInit, "puppetEnd must run before any Init");
});

t("a deformer that was never active doesn't wipe the other one's overlay", () => {
  for (const fn of ["warpEnd", "puppetEnd"]) {
    const m = poster.match(new RegExp(`function ${fn}\\(keepPixels\\)\\{[\\s\\S]*?\\n\\}`));
    a(m, `${fn} not found`);
    a(/wasActive/.test(m[0]), `${fn} clears the overlay even when it had nothing on it`);
  }
});

t("the rasterizer caches the pristine source instead of re-reading it per frame", () => {
  a(/origCanvas\._fcSrc/.test(poster), "getImageData runs twice a frame during a drag");
  a(/function rasterMesh\(origCanvas, tris, srcPts, dstPts, region, smooth\)/.test(poster), "no smooth flag");
  a(/rasterMesh\(puppet\.orig, puppet\.mesh\.tris, puppet\.mesh\.rest, puppet\.pos, rg, !ied\.drawing\)/.test(poster),
    "puppet doesn't bilinear-sample once the drag settles");
});

t("the image editor's point-in-polygon no longer collides with the pattern engine's", () => {
  // both were global `pointInPoly`; the later declaration won, so the pattern
  // scatter silently ran the image editor's copy (which lacks its /0 guard)
  const globals = [...poster.matchAll(/^function pointInPoly\(/gm)];
  a(globals.length === 1, `expected one global pointInPoly, found ${globals.length}`);
  a(/function iedPointInPoly\(/.test(poster), "image-editor copy not renamed");
  a(/return iedPointInPoly\(p\.x,p\.y,s\.pts\)/.test(poster), "lasso hit-test not repointed");
});

/* ---------- pin interaction ---------- */

t("a click only drops a pin where the mesh actually is", () => {
  // REGRESSION: nearestVert() was called with no distance limit, so a click
  // anywhere on the canvas — including far out in the transparent margin —
  // returned SOME vertex and a pin was flung onto it. Every stray click added
  // a pin, and it landed nowhere near the pointer.
  a(/function puppetVertexAt\(pt\)/.test(poster), "no mesh hit-test");
  a(/const vi = puppetVertexAt\(p\);/.test(poster), "pointerdown still pins via unbounded nearestVert");
  a(/if \(vi < 0\)\{ puppet\.selPin = -1; puppetOverlay\(\); return; \}/.test(poster),
    "a click that misses the mesh still adds a pin");
  a(!/FCPuppet\.nearestVert\(puppet\.mesh, p\.x, p\.y\)/.test(poster), "unbounded nearestVert still in use");
});

t("puppetVertexAt returns -1 off the mesh and a real vertex on it", () => {
  // same containment logic the page runs, checked against a known mesh
  const W = 80, H = 80, mask = new Uint8Array(W * H);
  for (let y = 30; y < 50; y++) for (let x = 20; x < 60; x++) mask[y * W + x] = 1;
  const mesh = P.buildMeshFromMask(mask, W, H, 8);
  const pos = mesh.verts;
  const at = (px, py) => {
    const side = (ax, ay, bx, by) => (px - ax) * (by - ay) - (py - ay) * (bx - ax);
    for (const [i0, i1, i2] of mesh.tris) {
      const A = pos[i0], B = pos[i1], C = pos[i2];
      const d0 = side(A.x, A.y, B.x, B.y), d1 = side(B.x, B.y, C.x, C.y), d2 = side(C.x, C.y, A.x, A.y);
      if ((d0 <= 0 && d1 <= 0 && d2 <= 0) || (d0 >= 0 && d1 >= 0 && d2 >= 0)) return i0;
    }
    return -1;
  };
  a(at(40, 40) >= 0, "a click in the middle of the shape found no triangle");
  a(at(5, 5) === -1, "a click far outside the shape matched a triangle");
  a(at(70, 70) === -1, "a click in the transparent corner matched a triangle");
});

t("a second click on an already-pinned vertex grabs that pin, not a duplicate", () => {
  a(/const already = puppet\.pins\.findIndex\(pn => pn\.vi === vi\);/.test(poster), "duplicate pins can stack on one vertex");
});

t("Move-only mode never adds pins", () => {
  a(/data-pmode="add"/.test(poster) && /data-pmode="move"/.test(poster), "no pin-mode control");
  a(/\} else if \(puppet\.mode === "move"\)\{/.test(poster), "move mode isn't checked before adding a pin");
  a(/iedPuppetRow \[data-pmode\]/.test(poster), "mode buttons not wired");
});

t("the selected pin survives the drag so Delete has a target", () => {
  a(/puppet\.selPin/.test(poster), "no persistent pin selection");
  a(/const active = puppet\.dragPin >= 0 \? puppet\.dragPin : puppet\.selPin;/.test(poster),
    "overlay doesn't highlight the selected pin once the drag ends");
  a(/function iedKey\(e\)/.test(poster), "no keyboard handler for the editor");
  a(/e\.key==="Delete"\|\|e\.key==="Backspace"/.test(poster), "Delete doesn't remove a pin");
});

t("editor shortcuts don't leak through to the canvas behind the modal", () => {
  // Delete used to reach the page handler and delete the LAYER behind the editor
  a(/if \(\$\("#imgEdDlg"\)\?\.open\)\{ iedKey\(e\); return; \}/.test(poster),
    "the canvas keydown handler still fires while the image editor is open");
});

t("the cursor says what a click will do before it happens", () => {
  a(/ov\.style\.cursor = overPin \? \(e\.altKey \? "not-allowed" : "grab"\)/.test(poster), "no hover feedback over pins");
  a(/puppet\.mode === "add" && puppetVertexAt\(p\) >= 0 \? "copy" : "default"/.test(poster), "no hover feedback over the mesh");
});

t("the pin count is reported and kept in sync", () => {
  a(/function puppetCount\(\)/.test(poster), "no pin counter");
  for (const site of ["puppetCount\\(\\); return; \\} \\/\\/ alt-click", "puppet\\.pins=\\[\\]; puppet\\.selPin=-1"])
    a(new RegExp(site).test(poster), `pin count not refreshed at: ${site}`);
});

/* ---------- anchor / pivot / handle, the standard Puppet Warp workflow ---------- */

// a side-profile figure: head, torso, one leg, one foot
function figure() {
  const W = 120, H = 320, m = new Uint8Array(W * H);
  const box = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 1; };
  box(48, 12, 74, 40);     // head
  box(54, 38, 68, 54);     // neck
  box(44, 52, 78, 145);    // torso
  box(48, 143, 72, 288);   // leg
  box(44, 285, 86, 302);   // foot
  return { W, H, mask: m };
}
const nearest = (mesh, x, y) => {
  let b = -1, bd = Infinity;
  mesh.verts.forEach((v, i) => { const d = Math.hypot(v.x - x, v.y - y); if (d < bd) { bd = d; b = i; } });
  return b;
};
const meanStretch = (mesh, pos) => {
  let s = 0, n = 0;
  for (const [i, j, k] of mesh.tris) for (const [p, q] of [[i, j], [j, k], [k, i]]) {
    const r = Math.hypot(mesh.verts[p].x - mesh.verts[q].x, mesh.verts[p].y - mesh.verts[q].y);
    const c = Math.hypot(pos[p].x - pos[q].x, pos[p].y - pos[q].y);
    s += Math.abs(c - r) / r; n++;
  }
  return s / n * 100;
};

t("every pin is a fixed pivot: pinned vertices do not move at all", () => {
  const { W, H, mask } = figure();
  const mesh = P.buildMeshFromMask(mask, W, H, 9);
  const A = nearest(mesh, 62, 295), B = nearest(mesh, 61, 145), D = nearest(mesh, 61, 60);
  const pos = P.solve(mesh, [
    { index: A, x: mesh.verts[A].x, y: mesh.verts[A].y },
    { index: B, x: mesh.verts[B].x, y: mesh.verts[B].y },
    { index: D, x: mesh.verts[D].x + 55, y: mesh.verts[D].y + 45 },
  ], 260);
  for (const [name, i] of [["A (foot anchor)", A], ["B (hip pivot)", B]])
    a(Math.hypot(pos[i].x - mesh.verts[i].x, pos[i].y - mesh.verts[i].y) < 1e-9, `${name} drifted`);
  a(Math.abs(pos[D].x - (mesh.verts[D].x + 55)) < 1e-9, "the dragged handle didn't land where it was dropped");
});

t("the figure rotates AROUND the pivot: below it holds, above it swings", () => {
  const { W, H, mask } = figure();
  const mesh = P.buildMeshFromMask(mask, W, H, 9);
  const A = nearest(mesh, 62, 295), B = nearest(mesh, 61, 145), D = nearest(mesh, 61, 60);
  const hipY = mesh.verts[B].y;
  const pos = P.solve(mesh, [
    { index: A, x: mesh.verts[A].x, y: mesh.verts[A].y },
    { index: B, x: mesh.verts[B].x, y: mesh.verts[B].y },
    { index: D, x: mesh.verts[D].x + 55, y: mesh.verts[D].y + 45 },
  ], 260);
  let below = 0, nb = 0, above = 0, na = 0;
  mesh.verts.forEach((v, i) => {
    const d = Math.hypot(pos[i].x - v.x, pos[i].y - v.y);
    if (v.y > hipY + 25) { below += d; nb++; }
    if (v.y < hipY - 25) { above += d; na++; }
  });
  a(below / nb < 5, `the leg moved ${(below / nb).toFixed(1)}px — the pivot isn't holding it`);
  a(above / na > 25, `the torso only moved ${(above / na).toFixed(1)}px — the drag isn't propagating`);
});

t("suspending the pivot lets the whole body follow instead", () => {
  const { W, H, mask } = figure();
  const mesh = P.buildMeshFromMask(mask, W, H, 9);
  const A = nearest(mesh, 62, 295), B = nearest(mesh, 61, 145), D = nearest(mesh, 61, 60);
  const hipY = mesh.verts[B].y;
  const drag = { index: D, x: mesh.verts[D].x + 55, y: mesh.verts[D].y + 45 };
  const anchor = { index: A, x: mesh.verts[A].x, y: mesh.verts[A].y };
  const withPivot = P.solve(mesh, [anchor, { index: B, x: mesh.verts[B].x, y: mesh.verts[B].y }, drag], 260);
  const without = P.solve(mesh, [anchor, drag], 260);
  const legMove = (pos) => {
    let s = 0, n = 0;
    mesh.verts.forEach((v, i) => { if (v.y > hipY + 25) { s += Math.hypot(pos[i].x - v.x, pos[i].y - v.y); n++; } });
    return s / n;
  };
  a(legMove(without) > legMove(withPivot) * 3,
    `dropping the pivot barely changed the leg (${legMove(withPivot).toFixed(1)} → ${legMove(without).toFixed(1)}px)`);
});

t("a limb keeps its length while it swings (waving-hand case)", () => {
  const W = 120, H = 200, mask = new Uint8Array(W * H);
  for (let y = 40; y < 180; y++) for (let x = 48; x < 72; x++) mask[y * W + x] = 1;
  const mesh = P.buildMeshFromMask(mask, W, H, 8);
  const base = nearest(mesh, 60, 175), tip = nearest(mesh, 60, 45);
  const rest = Math.hypot(mesh.verts[tip].x - mesh.verts[base].x, mesh.verts[tip].y - mesh.verts[base].y);
  const pos = P.solve(mesh, [
    { index: base, x: mesh.verts[base].x, y: mesh.verts[base].y },
    { index: tip, x: mesh.verts[tip].x + 55, y: mesh.verts[tip].y + 30 },
  ], 300);
  const now = Math.hypot(pos[tip].x - pos[base].x, pos[tip].y - pos[base].y);
  a(Math.abs(now - rest) / rest < 0.22, `the limb changed length by ${(Math.abs(now - rest) / rest * 100).toFixed(0)}%`);
  a(meanStretch(mesh, pos) < 14, `mesh stretched ${meanStretch(mesh, pos).toFixed(1)}% — not rigid enough`);
});

/* ---------- solver convergence ---------- */

t("the drag-time solve actually reaches the far side of the mesh", () => {
  // THE BUG: arapPass is Jacobi, so a pin's influence advanced ONE vertex per
  // iteration. On a figure ~40 vertices tall, 40 iterations moved the mid-back
  // barely a quarter of the way — the pose lagged the pointer and never settled.
  const { W, H, mask } = figure();
  const mesh = P.buildMeshFromMask(mask, W, H, 9);
  const A = nearest(mesh, 62, 295), B = nearest(mesh, 61, 145), D = nearest(mesh, 61, 60), C = nearest(mesh, 61, 100);
  const pins = [
    { index: A, x: mesh.verts[A].x, y: mesh.verts[A].y },
    { index: B, x: mesh.verts[B].x, y: mesh.verts[B].y },
    { index: D, x: mesh.verts[D].x + 55, y: mesh.verts[D].y + 45 },
  ];
  const converged = P.solve(mesh, pins, 3000);
  const quick = P.solve(mesh, pins, 14);
  const settled = P.solve(mesh, pins, 220);
  const err = (pos) => Math.hypot(pos[C].x - converged[C].x, pos[C].y - converged[C].y);
  a(err(settled) < 2, `the settle solve is ${err(settled).toFixed(1)}px off the converged pose`);
  a(err(quick) < err(settled) + 25, "even the quick solve should be in the right neighbourhood");
});

t("warm-starting from the previous frame converges during the drag", () => {
  const { W, H, mask } = figure();
  const mesh = P.buildMeshFromMask(mask, W, H, 9);
  const A = nearest(mesh, 62, 295), D = nearest(mesh, 61, 60), C = nearest(mesh, 61, 100);
  const pins = (t2) => [
    { index: A, x: mesh.verts[A].x, y: mesh.verts[A].y },
    { index: D, x: mesh.verts[D].x + 55 * t2, y: mesh.verts[D].y + 45 * t2 },
  ];
  const converged = P.solve(mesh, pins(1), 3000);
  let warm = null;
  for (let f = 1; f <= 30; f++) warm = P.solve(mesh, pins(f / 30), 14, { start: warm });
  const cold = P.solve(mesh, pins(1), 14);
  const err = (pos) => Math.hypot(pos[C].x - converged[C].x, pos[C].y - converged[C].y);
  a(err(warm) < err(cold) / 2,
    `warm start didn't help: warm ${err(warm).toFixed(1)}px vs cold ${err(cold).toFixed(1)}px`);
});

t("solve is stable — no NaN, no blow-up, under extreme drags", () => {
  const { W, H, mask } = figure();
  const mesh = P.buildMeshFromMask(mask, W, H, 9);
  const A = nearest(mesh, 62, 295), D = nearest(mesh, 61, 60);
  for (const d of [0, 5, 200, 2000, -1500]) {
    const pos = P.solve(mesh, [
      { index: A, x: mesh.verts[A].x, y: mesh.verts[A].y },
      { index: D, x: mesh.verts[D].x + d, y: mesh.verts[D].y - d },
    ], 260);
    for (const v of pos) a(Number.isFinite(v.x) && Number.isFinite(v.y), `drag of ${d}px produced NaN`);
  }
  // two pins on the same vertex, and a pin with no drag at all
  const pos = P.solve(mesh, [{ index: A, x: 5, y: 5 }, { index: A, x: 9, y: 9 }], 60);
  for (const v of pos) a(Number.isFinite(v.x) && Number.isFinite(v.y), "duplicate pins produced NaN");
});

t("no pins means no deformation", () => {
  const { W, H, mask } = figure();
  const mesh = P.buildMeshFromMask(mask, W, H, 9);
  const pos = P.solve(mesh, [], 100);
  for (let i = 0; i < pos.length; i++)
    a(pos[i].x === mesh.verts[i].x && pos[i].y === mesh.verts[i].y, "the mesh moved with no pins set");
});

t("Poster carries the pose forward and honours suspended pins", () => {
  a(/FCPuppet\.solve\(puppet\.mesh, P, iters, \{ start: puppet\.pos \}\)/.test(poster), "no warm start");
  a(/puppet\.pins\.filter\(pn=>!pn\.off\)/.test(poster), "suspended pins still constrain the solve");
  a(/if \(e\.shiftKey\)\{ \/\/ shift-click suspends/.test(poster), "no way to suspend a pin");
  a(/function arapSweep\(mesh, pos, pinned, omega, reverse\)/.test(poster), "Gauss-Seidel sweep not inlined");
});

/* ---------- undo ---------- */

t("Ctrl+Z reaches the image editor at all", () => {
  // It never did. The page keydown handler caught Ctrl+Z and ran the DOCUMENT
  // undo, rolling back a layer edit behind the open dialog. Nothing was wired
  // to the editor's own stack, for any tool.
  a(/function iedKey\(e\)/.test(poster), "no editor keyboard handler");
  a(/if \(meta && e\.key\.toLowerCase\(\)==="z" && !e\.shiftKey\)\{ iedUndoStep\(\); e\.preventDefault\(\); return; \}/.test(poster),
    "Ctrl+Z isn't bound to the editor's undo");
  a(/\$\("#iedUndo"\)\.onclick = iedUndoStep;/.test(poster), "the undo button and Ctrl+Z take different paths");
});

t("undo tears the deformer down before restoring, and rebuilds it after", () => {
  // Popping the pixel stack alone isn't enough: warp/puppet each keep a pristine
  // copy of ied.work, so the next render — or just leaving the tool — paints the
  // pre-undo pixels straight back over the restored ones.
  const m = poster.match(/function iedUndoStep\(\)\{[\s\S]*?\n\}/);
  a(m, "no iedUndoStep");
  const body = m[0];
  a(/warpEnd\(true\)/.test(body) && /puppetEnd\(true\)/.test(body), "undo doesn't drop the deformer's stale copy");
  a(/iedRestore\(ied\.undo\.pop\(\), \(\)=>\{/.test(body), "rebuild isn't in the restore callback (image load is async)");
  const cb = body.slice(body.indexOf("iedRestore("));
  a(/warpInit\(\)/.test(cb) && /puppetInit\(\)/.test(cb), "deformer isn't rebuilt over the restored pixels");
});

t("keepPixels lets a deformer be dropped without writing its copy back", () => {
  a(/function warpEnd\(keepPixels\)/.test(poster), "warpEnd can't be told to keep the pixels");
  a(/function puppetEnd\(keepPixels\)/.test(poster), "puppetEnd can't be told to keep the pixels");
  a(/if \(warp\.orig && !warp\.committed && !keepPixels\)\{/.test(poster), "warpEnd ignores keepPixels");
  a(/if \(puppet\.orig && !puppet\.committed && !keepPixels\)\{/.test(poster), "puppetEnd ignores keepPixels");
});

t("undo reverts a live warp before touching the pixel stack", () => {
  a(/function warpIsDirty\(\)/.test(poster), "no way to tell a live warp from a clean grid");
  a(/if \(ied\.tool==="warp" && warpIsDirty\(\)\)\{/.test(poster), "undo skips the un-applied warp");
  a(/FCWarp\.resetDst\(warp\.grid\);/.test(poster), "undo doesn't reset the live grid");
});

t("undo on the puppet removes the last pin, like Photoshop", () => {
  a(/if \(ied\.tool==="puppet" && puppet\.pins\.length\)\{\s*\n\s*puppet\.pins\.pop\(\);/.test(poster),
    "undo doesn't step back through pins");
});

t("the undo button is enabled for un-baked work too", () => {
  a(/const live = \(ied\.tool==="warp" && typeof warpIsDirty==="function" && warpIsDirty\(\)\)/.test(poster),
    "undo button ignores a live warp");
  a(/\$\("#iedUndo"\)\.disabled = !ied\.undo\.length && !live;/.test(poster), "undo button state not updated");
});

t("Reset also rebuilds the deformer instead of leaving it stale", () => {
  const m = poster.match(/\$\("#iedReset"\)\.onclick = \(\)=>\{[\s\S]*?\n\};/);
  a(m, "no reset handler");
  a(/warpEnd\(\)/.test(m[0]) && /puppetEnd\(\)/.test(m[0]), "reset leaves the deformer holding stale pixels");
  a(/warpInit\(\)/.test(m[0]) && /puppetInit\(\)/.test(m[0]), "reset doesn't rebuild the deformer");
});

/* ---------- undo memory / stalls ---------- */

t("undo snapshots are canvases, not PNG data URLs", () => {
  // toDataURL PNG-encodes synchronously — a multi-hundred-ms freeze on every
  // edit of a large photo — and eight base64 strings of a 4000x3000 image is
  // hundreds of MB sitting in the stack.
  a(!/ied\.undo\.push\(ied\.work\.toDataURL/.test(poster), "snapshots still PNG-encode the canvas");
  a(/ied\.undo\.push\(cv\);/.test(poster), "snapshots aren't canvas copies");
  a(/const IED_UNDO_BYTES/.test(poster), "the undo stack isn't capped by memory");
  a(/bytes > IED_UNDO_BYTES \|\| ied\.undo\.length > 12/.test(poster), "no byte-based eviction");
});

t("restoring a canvas snapshot is synchronous", () => {
  a(/if \(src && typeof src !== "string" && src\.width\)\{ put\(/.test(poster),
    "iedRestore still routes canvases through an async Image load");
  a(/img\.onerror = \(\)=>\{ toast\("Couldn't restore that step"\); \}/.test(poster),
    "a failed restore fails silently");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

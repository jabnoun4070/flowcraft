/* Vectorize in Pro (backlog 3.1) — the dialog around the tracer.
 *
 * The tracer itself is covered by vectorize.test.mjs. What is new here is the
 * glue, and the glue is where a silent wrong answer lives: the trace comes back
 * in ITS OWN pixel space (the downscaled canvas), and the paths have to land in
 * the source image's box on the canvas. Two different coordinate systems, one
 * of which the user never sees.
 *
 * Everything below runs without a canvas, because the arithmetic was split out
 * of the DOM code for exactly that reason. What it CANNOT cover: whether the
 * preview renders, whether the sliders move, whether the modal is the right
 * size, or whether a traced photo looks like the photo.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const require = createRequire(import.meta.url);
require("../flowcraft-vectorize.js");
const V = globalThis.FCVectorize;
a(V && V.trace, "FCVectorize didn't load");

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const F = new Function("FCVectorize", [
  grab("vecTraceOpts"), grab("vecSvgMarkup"), grab("vecPlacement"), grab("vecPathDefs"),
  grab("vecInsertAt"),
  "return { vecTraceOpts, vecSvgMarkup, vecPlacement, vecPathDefs, vecInsertAt };",
].join("\n"))(V);

/* ---------- slider positions -> engine options ---------- */

t("the mode toggle is what decides curves, not the smoothness slider", () => {
  a(F.vecTraceOpts(8, 50, 30, "curved", 1e4).smooth === true, "Curved didn't ask for curves");
  a(F.vecTraceOpts(8, 50, 30, "poly", 1e4).smooth === false, "Polygon still asked for curves");
  // and the smoothness slider is a 0..1 fraction, not the raw 0..100
  a(F.vecTraceOpts(8, 50, 30, "curved", 1e4).smoothness === 0.5,
    "the smoothness slider is being handed straight to the engine as 0-100");
});

t("the panel's mode reaches the engine", () => {
  /* The three presets are the whole point of the mode row, and a mapping that
     quietly always says "color" leaves the buttons highlighting correctly
     while every trace comes out the same. */
  for (const kind of ["bw", "gray", "color"]){
    const o = F.vecTraceOpts(8, 50, 30, "curved", 1e4, { kind });
    a(o.mode === kind, `panel mode "${kind}" reached the engine as "${o.mode}"`);
  }
  // black & white has no count of its own, so the count slider becomes the
  // threshold — and must actually move it
  const lo = F.vecTraceOpts(4, 50, 30, "curved", 1e4, { kind:"bw" }).threshold;
  const hi = F.vecTraceOpts(20, 50, 30, "curved", 1e4, { kind:"bw" }).threshold;
  a(hi > lo, `the black & white threshold is inert: ${lo} -> ${hi}`);
  a(lo > 0 && hi < 1, `threshold out of range: ${lo}, ${hi}`);
  // and the two extra controls are not dropped on the floor
  a(F.vecTraceOpts(8, 50, 30, "curved", 1e4, { kind:"color", corners:80 }).corners === 0.8, "corners lost");
  a(F.vecTraceOpts(8, 50, 30, "curved", 1e4, { kind:"color", ignoreWhite:true }).ignoreWhite === true, "ignore white lost");
});

t("noise reduction scales with the image, not in raw pixels", () => {
  /* THE POINT. The noise floor is a fraction of the traced area. A fixed pixel count
     would drop everything in a small image and nothing in a large one, so the
     same slider position would mean two different things. */
  const small = F.vecTraceOpts(8, 50, 60, "curved", 100*100).noise;
  const large = F.vecTraceOpts(8, 50, 60, "curved", 1000*1000).noise;
  a(large > small * 50, `minArea barely moved with image size: ${small} -> ${large}`);
  // and it is never zero, or the engine would keep single-pixel specks
  a(F.vecTraceOpts(8, 50, 0, "curved", 1).noise >= 2, "a tiny image gets a zero noise floor");
});

t("more noise reduction always means a bigger floor", () => {
  const px = 500*500;
  let prev = -1;
  for (const n of [0, 25, 50, 75, 100]){
    const v = F.vecTraceOpts(8, 50, n, "curved", px).noise;
    a(v > prev, `the noise slider went backwards at ${n}: ${v} after ${prev}`);
    prev = v;
  }
});

/* ---------- the result lands on the image it came from ---------- */

t("the traced paths take the source image's exact box", () => {
  /* Poster drops its result 24px down-right of the source layer. Pro puts it
     ON the image, because a shape's position in a diagram means something and
     because you judge a trace by looking at it over the original. */
  const src = { x: 120, y: 60, w: 300, h: 200 };
  const box = F.vecPlacement(src, { width: 1000, height: 400 });
  a(box.x === 120 && box.y === 60, `box origin is ${box.x},${box.y} — not the image's`);
  a(box.w === 300 && box.h === 200, `box size is ${box.w}x${box.h} — not the image's`);
});

t("with no source shape it falls back to the trace's own aspect ratio", () => {
  const box = F.vecPlacement(null, { width: 800, height: 400 });
  a(box.w > 0 && box.h > 0, `degenerate fallback box ${box.w}x${box.h}`);
  a(Math.abs(box.w / box.h - 2) < 0.02, `fallback ignored the 2:1 source: ${box.w}x${box.h}`);
});

/* ---------- trace layers -> Pro shapes ---------- */

const fakeRes = {
  width: 200, height: 100,
  layers: [
    { color: "#ff0000", d: "M0,0 L100,0 L100,50 L0,50 Z" },
    { color: "#0000ff", d: "M100,50 L200,50 L200,100 L100,100 Z" },
  ],
};

t("each colour layer becomes one path shape, keeping its colour", () => {
  const defs = F.vecPathDefs(fakeRes, { x:0, y:0, w:400, h:200 });
  a(defs.length === 2, `expected 2 defs, got ${defs.length}`);
  a(defs.every(d => d.t === "path"), "a layer came back as something other than a path");
  a(defs[0].fill === "#ff0000" && defs[1].fill === "#0000ff", "the layer colours were not carried over");
  a(defs.every(d => d.stroke === "none" && d.strokeW === 0),
    "traced regions came back with a border, which the source image did not have");
});

t("geometry is normalised against the TRACE, not the destination box", () => {
  /* The trap. The `d` is in the traced canvas's pixels (200x100 here) while the
     shape is 400x200 on the page. Normalising against the destination would put
     everything at half scale in the corner, and it would still render. */
  const defs = F.vecPathDefs(fakeRes, { x:0, y:0, w:400, h:200 });
  const pts = defs[0].subpaths[0].pts;
  const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
  a(Math.min(...xs) === 0, `left edge normalised to ${Math.min(...xs)}`);
  a(Math.abs(Math.max(...xs) - 0.5) < 1e-9, `the 100px-wide region should span half of a 200px trace, got ${Math.max(...xs)}`);
  a(Math.abs(Math.max(...ys) - 0.5) < 1e-9, `the 50px-tall region should span half of a 100px trace, got ${Math.max(...ys)}`);
  a(xs.every(v => v >= 0 && v <= 1) && ys.every(v => v >= 0 && v <= 1),
    "normalised points fell outside the unit box");
});

t("the second layer keeps its offset instead of being reset to the origin", () => {
  const defs = F.vecPathDefs(fakeRes, { x:0, y:0, w:200, h:100 });
  const pts = defs[1].subpaths[0].pts;
  a(Math.abs(Math.min(...pts.map(q => q.x)) - 0.5) < 1e-9,
    "the second region was moved to the left edge — the layers would stack on each other");
});

t("layers stay back-to-front", () => {
  // trace() returns them in paint order; reversing it would put background
  // colours over the detail and the result would look like a flat blob.
  const defs = F.vecPathDefs(fakeRes, { x:0, y:0, w:200, h:100 });
  a(defs[0].fill === fakeRes.layers[0].color, "layer order was reversed on the way in");
});

/* ---------- the baked SVG ---------- */

t("the preview SVG has an intrinsic size, or it renders as nothing at all", () => {
  /* THE PREVIEW BUG. An <svg> with only a viewBox has no intrinsic size. In the
     preview pane its `max-width:100%` resolved against a container sized by its
     own content — circular — and it collapsed: element present, paths correct,
     nothing drawn. The source <img> next to it looked fine because a bitmap
     brings its own dimensions. */
  const svg = F.vecSvgMarkup(fakeRes);
  a(/width="200"/.test(svg), `no intrinsic width: ${svg.slice(0, 110)}`);
  a(/height="100"/.test(svg), `no intrinsic height: ${svg.slice(0, 110)}`);
  const w = +svg.match(/width="(\d+)"/)[1], h = +svg.match(/height="(\d+)"/)[1];
  const vb = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  a(w === +vb[1] && h === +vb[2], "the intrinsic size disagrees with the viewBox, so the preview is distorted");
});

t("the preview pane gives its child a width to measure against", () => {
  /* The mask modal reuses these rules through a parallel class, so both forms
     have to be checked — matching only the id would have silently stopped
     testing anything the moment the selector was shared. */
  const stage = pro.match(/#vecStage[^{]*\{[^}]*\}/)[0];
  a(!/place-items:center/.test(stage),
    "the stage centres with grid again, which sizes the item from its content and re-collapses the SVG");
  a(/#vecStage[^{]*\{[^}]*flex:1/.test(pro), "the stage rule lost its flex sizing");
  a(/#vecPreview[^{]*\{[^}]*width:100%/.test(pro), "the preview wrapper has no width of its own");
  a(/\.fcm-preview[^{]*\{[^}]*width:100%/.test(pro),
    "the mask modal's preview doesn't inherit the fix, so its SVG collapses the same way");
});

t("the baked SVG carries a viewBox in the trace's own pixels", () => {
  const svg = F.vecSvgMarkup(fakeRes);
  a(/viewBox="0 0 200 100"/.test(svg), `viewBox is wrong: ${svg.slice(0, 90)}`);
  a((svg.match(/<path /g) || []).length === 2, "not one path per colour layer");
  a(/fill-rule="evenodd"/.test(svg), "without even-odd, holes in a traced region fill in solid");
  a(/fill="#ff0000"/.test(svg), "the layer colour is missing from the baked output");
});

t("a real trace survives the whole chain", () => {
  /* End to end on pixels this file makes itself: a blue square on white. Not a
     rendering check — it proves the engine's output is shaped the way the glue
     assumes, which is the thing that breaks when either side changes. */
  const W = 40, H = 40, data = new Uint8ClampedArray(W*H*4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const i = (y*W + x)*4, inside = x >= 10 && x < 30 && y >= 10 && y < 30;
    data[i] = inside ? 0 : 255; data[i+1] = inside ? 0 : 255; data[i+2] = 255; data[i+3] = 255;
  }
  const res = V.trace({ data, width: W, height: H }, F.vecTraceOpts(4, 50, 10, "poly", W*H));
  a(res && res.layers.length >= 1, "the tracer found nothing in a solid square");
  const defs = F.vecPathDefs(res, { x:10, y:10, w:80, h:80 });
  a(defs.length === res.layers.length, "a layer was lost between the tracer and the shapes");
  for (const d of defs){
    a(d.subpaths.length >= 1, "a layer produced no subpaths");
    for (const sp of d.subpaths) for (const q of sp.pts)
      a(Number.isFinite(q.x) && Number.isFinite(q.y), `NaN in a traced point: ${q.x},${q.y}`);
  }
  a(/^#/.test(defs[0].fill), `the fill isn't a colour: ${defs[0].fill}`);
});

/* ---------- wiring ---------- */

t("the tracer is reachable from the canvas, not just from the console", () => {
  a(/data-cx="vectorize"/.test(pro), "no context-menu item");
  a(/if \(act === "vectorize"\)\{ openVectorize\(s\); return; \}/.test(pro),
    "the context-menu item isn't dispatched, or falls into the switch below it");
  a(/data-vec-open/.test(pro), "no button in the format panel");
  a(/\[data-vec-open\]"\)\?\.addEventListener\("click", \(\) => openVectorize\(s\)\)/.test(pro),
    "the format-panel button isn't wired");
  a(/id="vecOverlay"/.test(pro) && /id="vecApply"/.test(pro), "the modal markup is missing");
});

t("Apply is disabled until something has actually been traced", () => {
  // Otherwise the first click runs a trace synchronously with no feedback, and
  // the app looks hung on any photo worth tracing.
  a(/id="vecApply" disabled/.test(pro), "Add to canvas starts enabled");
  a(/\$\("#vecApply"\)\.disabled = false;/.test(pro), "nothing ever enables it");
  a(/\$\("#vecApply"\)\.disabled = true;/.test(pro), "it is never reset when reopened or when a trace finds nothing");
});

t("the result is inserted above the source image, not on top of the drawing", () => {
  /* This assertion used to be a regex for `indexOf(src) + 1` in the page
     source. That string also occurs in an unrelated feature further down the
     file, so it passed whether or not this code existed — it was green for the
     wrong reason. Measured now, against a stack. */
  const A = { id:1 }, IMG = { id:2 }, B = { id:3 };
  const stack = [A, IMG, B];
  a(F.vecInsertAt(stack, IMG) === 2,
    `traced shapes go in at ${F.vecInsertAt(stack, IMG)}, which is not directly above the image`);
  // above the image means BELOW whatever was covering it
  const after = stack.slice();
  const traced = { id:99 };
  after.splice(F.vecInsertAt(stack, IMG), 0, traced);
  a(after.indexOf(traced) < after.indexOf(B),
    "the traced result was placed over a shape that used to cover the image");
  a(F.vecInsertAt(stack, null) === 3, "with no source it should land on top, not at the bottom");
  a(F.vecInsertAt(stack, { id:404 }) === 3, "an image that isn't in the stack should not insert at index 0");
  a(/state\.shapes\.splice\(at, 0, \.\.\.made\)/.test(pro), "the insert doesn't use that position");
});

t("more than one traced region comes out grouped", () => {
  a(/made\.forEach\(s => s\.grp = gid\)/.test(pro),
    "a twelve-colour trace would drop twelve loose shapes on the canvas");
});

t("a modal blocks canvas shortcuts, but not its own fields", () => {
  const g = grab("modalKeyGuard");
  a(/if \(!modalIsOpen\(\)\) return;/.test(g), "the guard fires when no modal is open");
  a(/stopImmediatePropagation/.test(g), "other listeners still see the key");
  /* Every modal the page can open must be exempt, or its own sliders and text
     fields stop working. Derived from setModalOpen's keys rather than pinned as
     a literal list — the literal went red for the fourth modal and again for
     the fifth, both times reporting "keys are swallowed" when the real news was
     simply that a modal had been added. */
  const keys = [...new Set([...pro.matchAll(/setModalOpen\("(\w+)"\)/g)].map(m => m[1]))];
  const listed = (g.match(/#(\w+)Overlay/g) || []).map(x => x.slice(1).replace("Overlay", ""));
  for (const k of keys)
    a(listed.some(l => l.startsWith(k)), `${k}'s overlay is not exempt — keys aimed at its own inputs are swallowed`);
  a(/e\.key === "Escape"/.test(g), "Escape doesn't close the modal");
  // registered in the capture phase, or the main handler runs first anyway
  a(/window\.addEventListener\("keydown", function modalKeyGuard[\s\S]*?\}, true\);/.test(pro),
    "the guard isn't a capture listener");
});

t("every modal open and close keeps the tracked state honest", () => {
  /* One variable, and two of them reading "open" at once should not be
     representable — so every path in and out has to set it.

     Derived from the source rather than compared to a magic number: the
     hardcoded 3 here went stale the moment a fourth modal was added, and it
     failed by counting rather than by naming what was missing. */
  const keys = [...new Set([...pro.matchAll(/setModalOpen\("(\w+)"\)/g)].map(m => m[1]))];
  const closes = (pro.match(/setModalOpen\(null\)/g) || []).length;
  a(keys.length >= 3, `only ${keys.length} modals found — the regex has stopped matching`);
  a(closes === keys.length, `${keys.length} modals open (${keys.join(", ")}) but ${closes} clear the state`);
  // and each one is reachable by Escape, or it can only be closed by mouse
  const top = pro.match(/function closeTopModal\(\)\{[\s\S]*?\n\}/)[0];
  for (const k of keys) a(top.includes(`"${k}"`), `${k} has no branch in closeTopModal — Escape leaves it open`);
  // and the guard lets its own inputs through, or its sliders stop working
  const guard = pro.match(/function modalKeyGuard\([\s\S]*?\n\}, true\);/)[0];
  const listed = (guard.match(/#(\w+)Overlay/g) || []).length;
  a(listed >= keys.length, `${listed} overlays are exempt from the guard but ${keys.length} modals exist`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

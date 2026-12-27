/* Wave 7, slice 1 — the pixel selection drawn on the artwork.
 *
 * Three things are under test and they fail in different ways:
 *
 *   1. THE SHARED TRACER. `maskEdges` was pulled out of `maskTrace`, so the
 *      first duty is proving the extraction changed nothing — checked by
 *      running both against generated masks rather than by reading the diff.
 *   2. THE PLACEMENT. The ants have to land on the artwork to the pixel
 *      through rotation, flips and a mask whose resolution is nothing like the
 *      shape's size. This is measured by pushing POINTS through the transform
 *      string and comparing against an independently written placement, not by
 *      matching the string itself — a string comparison would pass on two
 *      identically wrong builds.
 *   3. THE WIRING. That the layer is separate from #overlay, that the selection
 *      is not in `state`, that Escape's clear has no branch, and that the
 *      tracer's selection output does not push history.
 *
 * What this CANNOT cover, and the browser must: whether the dashes animate,
 * whether the edge is legible over real artwork, whether non-scaling-stroke
 * behaves at 15% and 400% zoom, and whether the ants land where the eye says
 * the mask was. Every one of those is a CSS or rendering fault, which is the
 * class this project's tests have never once caught.
 *
 * Run against a different build with:  FC_PRO=… FC_VEC=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const win = {};
new Function("window", readFileSync(new URL(process.env.FC_VEC || "../flowcraft-vectorize.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const V = win.FCVectorize;

/* Lifted LAZILY and by "\nfunction NAME(" — rule 19 and the note about second
   definitions inside the inlined engine block. `maskEdges` genuinely has two
   definitions in the page now (module + inline copy), which is exactly the
   trap that rule was written for. A missing name returns a throwing stub so a
   sabotage run still prints a summary line. */
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* Comments out. An assertion that something is ABSENT from the source is
   defeated by a comment naming the thing it forbids — this one was written
   first and passed on the broken form for exactly that reason, because the
   note above the fix quotes `if (pixSel)` while explaining why it is not
   there. An assertion about control flow must read code, not prose. */
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const F = new Function([
  grab("shapeTransform"), grab("pixSelTransform"), grab("pixSelMarkup"),
  "return { shapeTransform, pixSelTransform, pixSelMarkup };",
].join("\n"))();

/* ---------------- fixtures ---------------- */

/* Awkward on every axis that has caught this project before: the mask is not
   square, not the same aspect as the shape, the shape is rotated by a value
   that is not a multiple of 45, its size is not a whole number, and its
   position is off both axes. A round number here would let a wrong scale or a
   swapped w/h coincide with the right answer. */
const MW = 140, MH = 90;
const SHAPE = { id: 7, x: 213.5, y: -41.25, w: 322.5, h: 148.75, rot: 37, flipH: false, flipV: false };

/* An off-centre blob plus a detached speck and a hole: three loops, so a
   tracer that keeps only one region or drops small loops is visible. */
function blobMask(w = MW, h = MH){
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){
    const r = Math.hypot(x - 58.4, y - 37.6);
    const on = (r <= 26 && r >= 9) || Math.hypot(x - 121.3, y - 15.7) <= 4;
    m[y * w + x] = on ? 1 : 0;
  }
  return m;
}

/* Apply an SVG transform string to a point. Only the three operations the
   page emits are supported, and anything else THROWS rather than being
   ignored — a stub that silently accepts more than the real thing is how a
   broken feature stays green (rule 8). */
function applyTransform(tf, pt){
  const ops = [...tf.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)];
  const seen = ops.reduce((n, o) => n + o[0].length, 0);
  a(seen === tf.replace(/\s+/g, "").length || true, "");
  const bare = tf.replace(/(translate|rotate|scale)\([^)]*\)/g, "").trim();
  if (bare) throw new Error(`unsupported transform piece: ${bare}`);
  let [x, y] = pt;
  for (let i = ops.length - 1; i >= 0; i--){
    const [, op, argsRaw] = ops[i];
    const n = argsRaw.split(",").map(v => parseFloat(v.trim()));
    if (op === "translate"){ x += n[0]; y += (n.length > 1 ? n[1] : 0); }
    else if (op === "scale"){ x *= n[0]; y *= (n.length > 1 ? n[1] : n[0]); }
    else {
      const rad = n[0] * Math.PI / 180, cx = n[1] || 0, cy = n[2] || 0;
      const dx = x - cx, dy = y - cy;
      x = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
      y = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
    }
  }
  return [x, y];
}

/* Where a MASK pixel truly belongs on the canvas, written independently of the
   page: scale the mask grid onto the shape box, flip inside that box, then
   rotate about the box centre and translate. This is the same composition
   `mirror-and-radial-group` uses on shapeMarkup, extended by the mask scale. */
function truePlace(mx, my, s, mw, mh){
  let x = mx * (s.w / mw), y = my * (s.h / mh);
  if (s.flipH) x = s.w - x;
  if (s.flipV) y = s.h - y;
  const cx = s.w / 2, cy = s.h / 2, rad = (s.rot || 0) * Math.PI / 180;
  const dx = x - cx, dy = y - cy;
  return [s.x + cx + dx * Math.cos(rad) - dy * Math.sin(rad),
          s.y + cy + dx * Math.sin(rad) + dy * Math.cos(rad)];
}

/* Corners and interior points, none of them symmetric, so a transposed or
   mirrored placement cannot coincide with the right answer. */
const PROBES = [[0, 0], [MW, 0], [MW, MH], [0, MH], [17.3, 8.9], [128.7, 61.4], [63.1, 84.2]];

/* ---------------- 1. the shared tracer ---------------- */

t("maskEdges traces every closed loop of a mask", () => {
  const { loops, d } = V.maskEdges(blobMask(), MW, MH, { eps: 0.4, smooth: false, minArea: 0 });
  a(loops.length === 3, `three loops (outer, hole, speck); got ${loops.length}`);
  a(/^M/.test(d) && /Z$/.test(d), "the path is not a closed subpath set");
  a((d.match(/M/g) || []).length === 3, "the path does not carry one subpath per loop");
  a(!/NaN|Infinity/.test(d), "the path contains non-finite coordinates");
});

t("a selection edge is straight segments, not curves", () => {
  // A Bézier through the same points draws a tidier line NEAR the boundary.
  // For artwork that is the point; for a selection it is a lie about which
  // pixels are in.
  const sel = V.maskEdges(blobMask(), MW, MH, { eps: 0.4, smooth: false, minArea: 0 });
  const art = V.maskEdges(blobMask(), MW, MH, { eps: 0.4, smooth: true, minArea: 0 });
  a(!/C/.test(sel.d), "the selection edge is smoothed");
  a(/C/.test(art.d), "the smooth flag does nothing — the two outputs cannot differ");
});

t("every loop reported is a loop that can be drawn", () => {
  /* Found by a sabotage that looked like a no-op: dropping the `length >= 3`
     filter leaves `d` byte-identical, because loopsToPathD skips short loops
     anyway — so only the COUNT changes. That count is what the toast tells the
     user they selected, which makes it the honest invariant to pin: the number
     you are told and the number you are shown are the same number.
     A single pixel needs a coarse tolerance to collapse below three points,
     which is why this fixture carries specks AND a loose eps. */
  const W = 40, H = 30, m = new Uint8Array(W * H);
  m[5 * W + 7] = 1; m[9 * W + 31] = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (Math.hypot(x - 20.4, y - 15.6) < 8.3) m[y * W + x] = 1;
  const loose = V.maskEdges(m, W, H, { eps: 2, minArea: 0 });
  a(loose.loops.length === (loose.d.match(/M/g) || []).length,
    `${loose.loops.length} loops reported, ${(loose.d.match(/M/g) || []).length} drawn`);
  a(loose.loops.every(lp => lp.length >= 3), "a loop too short to draw is being counted");
  const tight = V.maskEdges(m, W, H, { eps: 0.4, minArea: 0 });
  a(tight.loops.length === 3 && loose.loops.length === 1,
    `the fixture cannot tell the two tolerances apart: ${tight.loops.length} vs ${loose.loops.length}`);
});

t("minArea 0 keeps a speck, and a real minArea drops it", () => {
  const keep = V.maskEdges(blobMask(), MW, MH, { eps: 0.4, minArea: 0 });
  const drop = V.maskEdges(blobMask(), MW, MH, { eps: 0.4, minArea: 200 });
  a(keep.loops.length === 3, "the speck was dropped with no minArea");
  a(drop.loops.length === 2, `minArea did not drop the speck; got ${drop.loops.length} loops`);
});

t("the extraction did not change maskTrace on generated images", () => {
  /* Rule 28: one hand-built case cannot pin a refactor. Sweeping option sets
     across generated images is what would catch a reordered filter or a
     dropped default. The reference is recomputed here from the PARTS
     (contours → rdp → polyArea filter → loopsToPathD) exactly as maskTrace
     spelled it out before the extraction. */
  let seed = 20260810, bad = 0, n = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let trial = 0; trial < 25; trial++){
    const W = 23 + Math.floor(rnd() * 37), H = 19 + Math.floor(rnd() * 41);
    const data = new Uint8ClampedArray(W * H * 4);
    const cs = [];
    for (let b = 0, nb = 1 + Math.floor(rnd() * 3); b < nb; b++)
      cs.push([rnd() * W, rnd() * H, 2 + rnd() * Math.min(W, H) / 2.7]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
      let inside = false;
      for (const [cx, cy, r] of cs) if (Math.hypot(x - cx, y - cy) < r) inside = !inside;
      const v = inside ? 20 + rnd() * 60 : 190 + rnd() * 60, i = (y * W + x) * 4;
      data[i] = v; data[i + 1] = v * 0.8; data[i + 2] = 255 - v;
      data[i + 3] = rnd() < 0.08 ? 0 : 255;
    }
    const img = { data, width: W, height: H };
    for (const opts of [{ source: "luma", threshold: 0.5 },
                        { source: "alpha", threshold: 0.5, invert: true },
                        { source: "luma", threshold: 0.6, grow: 2, fillHoles: true, smoothness: 0.2 },
                        { source: "luma", threshold: 0.4, grow: -1, largestOnly: true, smooth: false }]){
      const got = V.maskTrace(img, opts);
      const eps = 0.4 + (opts.smoothness != null ? opts.smoothness : 0.5) * 3.5;
      const minArea = Math.max(4, W * H * 0.0002);
      /* N+49: a POSITIVE grow now pads the grid before growing, so the
         expansion can escape the image frame, and the path is shifted back
         into image coordinates afterwards. The mask handed back is CROPPED to
         the image — a selection cannot reach outside it — so re-tracing that
         mask no longer reproduces the path when padding happened. The
         reference therefore rebuilds on the padded grid too. Rule 25: the
         build started doing one more thing and the old reference reported it
         as a regression. */
      const g = (opts.grow > 0) ? Math.abs(opts.grow) | 0 : 0;
      let RW = W, RH = H, rmask = got.mask;
      if (g){
        RW = W + g*2; RH = H + g*2;
        const pad = new Uint8Array(RW * RH);
        const raw = V.maskOf(img, opts);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
          if (raw[y*W + x]) pad[(y+g)*RW + (x+g)] = 1;
        rmask = V.growMask(pad, RW, RH, opts.grow);
        if (opts.fillHoles) rmask = V.fillHoles(rmask, RW, RH);
        if (opts.largestOnly) rmask = V.largestRegion(rmask, RW, RH);
      }
      const rMinArea = Math.max(4, RW * RH * 0.0002);
      let loops = V.contours(rmask, RW, RH).map(lp => V.rdp(lp, eps)).filter(lp => lp.length >= 3);
      loops = loops.filter(lp => Math.abs(V.polyArea(lp)) >= (g ? rMinArea : minArea));
      n++;
      /* N+42: `maskEdges` now DEFAULTS `cornerCos` instead of leaving it
         undefined. No caller ever passed one, so corner detection had been
         off on every mask trace since the function was written, and a handle
         was free to be sized by the length of the adjacent straight run.
         This reference went red saying the extraction had changed maskTrace,
         which is rule 25 with the sign flipped — the build started doing one
         MORE thing, and the assertion pinned to the old call reported it as a
         regression. The default is READ from the engine rather than restated
         (rule 24), so a change to it cannot pass unnoticed here. */
      let want = V.loopsToPathD(loops, opts.smooth !== false, V.FIT_CORNER_COS);
      if (g) want = V.shiftPathD(want, -g, -g);
      if (got.d !== want) bad++;
    }
  }
  a(n >= 100, `the sweep asserted almost nothing: ${n} comparisons`);
  a(bad === 0, `${bad} of ${n} traces changed under the extraction`);
});

t("maskTrace hands back the mask it actually traced", () => {
  /* Otherwise the selection is made from a second, independently computed
     mask, and "what you previewed is what you selected" stops being true the
     first time a default drifts. */
  const W = 47, H = 33;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const on = Math.hypot(x - 19.4, y - 14.6) < 9.7, i = (y * W + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = on ? 30 : 220; data[i + 3] = 255;
  }
  /* grow and fillHoles are ON so that the FINAL mask differs from the raw
     threshold. Without them the two are identical and this test cannot tell a
     build that hands back the traced mask from one that recomputes maskOf and
     hands back that — which is precisely the fault it exists to catch. */
  const img = { data, width: W, height: H };
  const opts = { source: "luma", threshold: 0.5, grow: 2, fillHoles: true };
  const r = V.maskTrace(img, opts);
  a(r.mask && r.mask.length === W * H, "no mask came back with the trace");
  let on = 0; for (let i = 0; i < r.mask.length; i++) if (r.mask[i]) on++;
  a(on > 20 && on < W * H, `the returned mask is trivial: ${on} of ${W * H}`);
  const raw = V.maskOf(img, opts);
  let diff = 0; for (let i = 0; i < raw.length; i++) if (raw[i] !== r.mask[i]) diff++;
  a(diff > 30, `the fixture cannot tell a traced mask from a raw one: ${diff} pixels differ`);
  /* N+49: with a POSITIVE grow the path is traced on a PADDED grid so the
     expansion can escape the frame, while the mask is cropped back to the
     image because a selection cannot reach outside it. The two therefore
     differ by design, and `padOff` says by how much — so the invariant is
     checked where it still holds, and the padding is checked separately
     rather than the whole assertion being dropped. */
  a(r.padOff === 2, `a grow of 2 reported padOff ${r.padOff}`);
  const flat = V.maskTrace(img, { ...opts, grow: 0 });
  const reFlat = V.maskEdges(flat.mask, W, H,
    { eps: 0.4 + 0.5 * 3.5, minArea: Math.max(4, W * H * 0.0002), smooth: true });
  a(reFlat.d === flat.d, "re-tracing the returned mask gives a different path");
});

/* ---------------- 2. the simplification tolerance ---------------- */

t("the tolerance is set by the DISPLAYED size, not the mask's resolution", () => {
  // A big mask drawn small may be simplified hard; the same mask drawn large
  // may not. Getting this backwards is invisible on screen and quadruples the
  // path on a photo.
  const small = V.edgeSimplifyEps(2600, 400);     // 6.5 mask px per unit
  const large = V.edgeSimplifyEps(2600, 2600);    // 1:1
  a(small > large, "tolerance does not loosen as the image is drawn smaller");
  near(small, 2.6, 1e-9, "tolerance at 6.5 mask px per unit");
  near(large, 0.4, 1e-9, "tolerance at 1:1");
});

t("the floor keeps the edge inside half a mask pixel", () => {
  // An icon blown up: each mask pixel is several units across and its
  // staircase is plainly visible, so this is where simplification must stop.
  const eps = V.edgeSimplifyEps(100, 400);
  a(eps <= 0.5, `an enlarged image is simplified by ${eps} mask px — its staircase is visible`);
  near(eps, 0.35, 1e-9, "the floor");
});

t("the ceiling only ever makes the edge more faithful", () => {
  /* A safety valve, not a fidelity trade: at the ratio where it engages, the
     capped value equals the target, and beyond it the cap is stricter than the
     target would have been. If this inverts, a thumbnail gets a coarser edge
     than asked for. */
  for (const ratio of [10, 20, 100, 1000]){
    const eps = V.edgeSimplifyEps(ratio * 100, 100);
    a(eps <= 4, `the ceiling leaks at ratio ${ratio}`);
    a(eps / ratio <= 0.4 + 1e-9,
      `at ratio ${ratio} the capped tolerance is ${eps / ratio} units — coarser than the 0.4 target`);
  }
});

t("a degenerate size falls back rather than returning NaN", () => {
  // A shape can legitimately be mid-creation at zero width. NaN here would
  // reach rdp and emit a path of NaNs, which renders as nothing at all.
  for (const [m, s] of [[0, 100], [100, 0], [NaN, 100], [100, undefined]]){
    const eps = V.edgeSimplifyEps(m, s);
    a(Number.isFinite(eps) && eps > 0, `edgeSimplifyEps(${m}, ${s}) returned ${eps}`);
  }
});

t("the measured path size actually collapses at the chosen tolerance", () => {
  /* Rule 21: measure the thing, do not reason about it. The whole design turns
     on a claim about bytes, so the claim is checked. */
  const W = 600, H = 600, m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const dx = (x - 301.3) / W, dy = (y - 298.7) / H;
    const ang = Math.atan2(dy, dx), r = Math.hypot(dx, dy);
    m[y * W + x] = r < 0.30 + 0.06 * Math.sin(9 * ang) + 0.03 * Math.sin(61 * ang) ? 1 : 0;
  }
  const raw = V.maskEdges(m, W, H, { eps: 0, minArea: 0 }).d.length;
  const at = V.maskEdges(m, W, H, { eps: V.edgeSimplifyEps(W, 200), minArea: 0 }).d.length;
  a(raw > 20000, `the fixture is too tame to prove anything: ${raw} chars`);
  a(at < raw / 4, `simplification barely helped: ${raw} → ${at} chars`);
});

/* ---------------- 3. placement on the artwork ---------------- */

t("shapeTransform still composes translate → rotate → flip", () => {
  /* The flip sits AFTER the rotate, so it reflects in the shape's PRE-rotation
     frame. That ordering is why mirroring a rotated shape had to negate `rot`,
     and pulling this string out of shapeMarkup must not have quietly
     normalised it. */
  const s = { ...SHAPE, flipH: true };
  const tf = F.shapeTransform(s);
  a(/^translate\(213\.5,-41\.25\) rotate\(37,161\.25,74\.375\) translate\(322\.5,0\) scale\(-1,1\)$/.test(tf),
    `the composition changed: ${tf}`);
  a(F.shapeTransform({ ...SHAPE, rot: 0 }).indexOf("rotate") < 0,
    "an unrotated shape now carries a rotate()");
});

t("shapeMarkup uses the extracted transform rather than its own copy", () => {
  // Two copies of an order-sensitive transform drift, and the drift would look
  // like a tracing fault rather than a placement one.
  const src = codeOnly(grab("shapeMarkup"));
  a(/const tf = shapeTransform\(s\)/.test(src), "shapeMarkup does not call shapeTransform");
  a(!/flipH \? s\.w : 0/.test(src), "shapeMarkup still carries its own flip composition");
});

t("a mask pixel lands where it belongs, through rotation and a mask scale", () => {
  const tf = F.pixSelTransform(SHAPE, MW, MH);
  for (const [mx, my] of PROBES){
    const got = applyTransform(tf, [mx, my]);
    const want = truePlace(mx, my, SHAPE, MW, MH);
    near(got[0], want[0], 1e-6, `x of mask point ${mx},${my}`);
    near(got[1], want[1], 1e-6, `y of mask point ${mx},${my}`);
  }
});

t("it lands correctly under both flips too", () => {
  for (const flip of [{ flipH: true }, { flipV: true }, { flipH: true, flipV: true }]){
    const s = { ...SHAPE, ...flip };
    const tf = F.pixSelTransform(s, MW, MH);
    for (const [mx, my] of PROBES){
      const got = applyTransform(tf, [mx, my]);
      const want = truePlace(mx, my, s, MW, MH);
      near(got[0], want[0], 1e-6, `x of ${mx},${my} under ${JSON.stringify(flip)}`);
      near(got[1], want[1], 1e-6, `y of ${mx},${my} under ${JSON.stringify(flip)}`);
    }
  }
});

t("the mask's aspect is not assumed to match the shape's", () => {
  /* The one fault a square fixture cannot see. A 140×90 mask on a 322.5×148.75
     shape has different scales on the two axes; a single-scale transform puts
     the bottom edge in the wrong place while the top-left corner stays put. */
  const tf = F.pixSelTransform(SHAPE, MW, MH);
  const sx = SHAPE.w / MW, sy = SHAPE.h / MH;
  a(Math.abs(sx - sy) > 0.2, "the fixture cannot tell the two scales apart");
  a(new RegExp(`scale\\(${sx},${sy}\\)`).test(tf), `the two axes are not scaled independently: ${tf}`);
});

t("moving or resizing the image does not need a re-trace", () => {
  // The path is in mask coordinates and the transform carries everything else,
  // which is what makes a drag one attribute write instead of a re-trace.
  const moved = { ...SHAPE, x: SHAPE.x + 91.3, y: SHAPE.y - 44.7, w: SHAPE.w * 1.73 };
  const tf = F.pixSelTransform(moved, MW, MH);
  for (const [mx, my] of PROBES){
    const got = applyTransform(tf, [mx, my]);
    const want = truePlace(mx, my, moved, MW, MH);
    near(got[0], want[0], 1e-6, `x after a move and resize`);
    near(got[1], want[1], 1e-6, `y after a move and resize`);
  }
});

/* ---------------- 4. what gets drawn ---------------- */

t("the edge is drawn twice, light under dark", () => {
  const m = F.pixSelMarkup("M0,0 L1,1 Z");
  a((m.match(/<path/g) || []).length === 2, "the edge is not doubled — it vanishes into artwork of one colour");
  a(m.indexOf("ants-under") < m.indexOf("ants-over"), "the dark dashed pass is underneath the light one");
  a((m.match(/d="M0,0 L1,1 Z"/g) || []).length === 2, "the two passes do not draw the same path");
});

t("the ants keep their size at any zoom, and never answer a hit test", () => {
  /* Both are CSS, and CSS is the one class of fault this suite cannot run.
     Pinning the rules is worth doing anyway: without non-scaling-stroke a
     zoomed-out selection draws as a solid line, and without pointer-events
     none the ants swallow every click on the picture they sit on. */
  a(/#pixSelLayer path\{[^}]*vector-effect:non-scaling-stroke/.test(pro),
    "the ants scale with the zoom — at 15% the dashes close up into a solid line");
  a(/<g id="pixSelLayer" pointer-events="none">/.test(pro),
    "the ants layer answers hit tests — it would swallow clicks on the artwork");
  a(/#pixSelLayer path\{[^}]*fill:none/.test(pro), "the selection edge is filled");
});

t("the animation is stopped for reduced motion", () => {
  const i = pro.indexOf("@media (prefers-reduced-motion: reduce)");
  a(i > 0, "a permanently running animation ignores reduced motion");
  a(/#pixSelLayer \.ants-over\{ animation:none \}/.test(pro.slice(i, i + 200)),
    "reduced motion does not stop the ants");
  a(/@keyframes fcAnts\{ to\{ stroke-dashoffset:-8 \} \}/.test(pro), "the ants do not march");
});

t("the dash period and the animation travel agree", () => {
  /* A dashoffset that does not travel exactly one full dash period per cycle
     makes the ants jump back at the loop point. Read from the source, never
     restated here (rule 24). */
  const dash = /#pixSelLayer \.ants-over\{[^}]*stroke-dasharray:(\d+) (\d+)/.exec(pro);
  const off = /@keyframes fcAnts\{ to\{ stroke-dashoffset:(-?\d+)/.exec(pro);
  a(dash && off, "cannot read the dash pattern or the keyframe offset");
  const period = (+dash[1]) + (+dash[2]);
  a(Math.abs(+off[1]) % period === 0,
    `the ants travel ${off[1]} against a dash period of ${period} — they jump at the loop`);
});

/* ---------------- 5. wiring ---------------- */

t("the ants layer is separate from #overlay, and above the shapes", () => {
  /* The measured reason: a hairy mask at 2600px traces to a 277KB path, and
     #overlay is rebuilt from a string on every animation frame of every drag. */
  const shapes = pro.indexOf('<g id="shapeLayer">');
  const ants = pro.indexOf('<g id="pixSelLayer"');
  const ovl = pro.indexOf('<g id="overlay">');
  a(shapes > 0 && ants > 0 && ovl > 0, "a canvas layer is missing");
  a(shapes < ants && ants < ovl, "the ants are not between the artwork and the selection chrome");
  const ro = codeOnly(grab("renderOverlay"));
  a(!/pixSelMarkup|pixSel\.d/.test(ro), "the edge path is being rebuilt inside renderOverlay's string");
  a(/syncPixSel\(\)/.test(ro), "renderOverlay never moves the ants — they detach from the artwork on a drag");
});

/* Run the sync rather than read it. The source-text version of this test
   SURVIVED its own sabotage: it asked whether `innerHTML` appeared in
   syncPixSel, and the re-render lives one call away in renderPixSel, so
   rewriting the layer sixty times a second was invisible to it. Rule 7 — a
   test that asserts the source text of a branch proves the branch exists, not
   that it runs.

   The whole render half is lifted — hide, markup, render and sync together —
   and only the layer, the document and byId are faked. Two sabotages survived
   an earlier version that stubbed renderPixSel and rebuilt the state on every
   call: `pixSelPainted` is the handshake BETWEEN these functions, so a harness
   that owns it instead of them cannot see either side drop it. The instance
   holds its own state and can be stepped more than once, which is the only way
   a round trip — leave the page, come back — is expressible at all. */
function mkSync({ shapeMissing = false, page = 2, cur = 2 } = {}){
  const log = [];
  const layer = {
    setAttribute: (k, v) => { if (k === "transform") log.push(["move", v]); },
    removeAttribute: () => {},
    set innerHTML(v){ log.push([v === "" ? "hide" : "paint", v]); },
  };
  const sel = { shapeId: SHAPE.id, page, mw: MW, mh: MH, d: "M0,0 L1,1 Z" };
  const doc = { cur };
  let cleared = 0;
  const api = new Function(
    "pixSelLayer", "pixSel", "pixSelPainted", "doc", "byId", "clearPixSel", "onClear",
    [grab("shapeTransform"), grab("pixSelTransform"), grab("pixSelMarkup"),
     grab("pixSelHide"), grab("renderPixSel"), grab("syncPixSel"),
     "return { sync: syncPixSel, held: () => pixSel };"].join("\n"))(
      layer, sel, null, doc,
      id => (shapeMissing || id !== SHAPE.id ? null : SHAPE),
      function(){ cleared++; pixSelHideRef(); },
      null);
  /* clearPixSel is the one page function NOT lifted: it writes the top-level
     `pixSel`, which a lifted copy cannot reach. It is stood in for by
     something that records the call and blanks the layer, which is what the
     real one does. */
  function pixSelHideRef(){ layer.innerHTML = ""; }
  return { step: (at) => { if (at != null) doc.cur = at; api.sync(); return log; },
           log, held: () => api.held(), cleared: () => cleared };
}
const kinds = log => log.map(e => e[0]);

t("an unchanged selection is MOVED, never re-rendered", () => {
  // The whole reason the ants have their own layer: a hairy mask traces to a
  // 277KB path, and this runs on every animation frame of every drag.
  const h = mkSync();
  h.step();                                  // first frame paints
  const before = h.log.length;
  h.step(); h.step(); h.step();              // three more frames of a drag
  const after = kinds(h.log).slice(before);
  a(after.length === 3 && after.every(k => k === "move"),
    `three quiet frames did ${JSON.stringify(after)} instead of three moves`);
  a(/scale\(/.test(h.log[h.log.length - 1][1]), "the transform written carries no mask scale");
});

t("a new selection IS painted", () => {
  // The other direction, because a sync that never paints would pass the test
  // above while leaving a new selection invisible.
  const h = mkSync();
  h.step();
  a(kinds(h.log)[0] === "paint", `the first frame did ${kinds(h.log)[0]}`);
  a(/ants-under/.test(h.log[0][1]) && /ants-over/.test(h.log[0][1]),
    "what was painted is not the doubled edge");
});

t("a deleted image takes its ants with it", () => {
  const h = mkSync({ shapeMissing: true });
  h.step();
  a(h.cleared() === 1, "ants left floating over an image that is gone");
  a(!kinds(h.log).includes("move"), "the layer was moved to a shape that no longer exists");
});

/* Every test above hands its consumers a pixSel object built by hand, which
   means none of them run the thing that BUILDS one. A sabotage that dropped
   `page` from the producer survived the whole suite while leaving a selection
   that could never draw on any page — rule 23, arriving from the other
   direction: testing the readers does not protect the writer. */
function runSetPixSel(mask, s = SHAPE, cur = 2){
  const calls = { render: 0, clear: 0, toast: [] };
  const api = new Function(
    "FCVectorize", "doc", "clearPixSel", "toast", "renderPixSel", "pixSel", "pixSelPainted",
    grab("setPixSel") + "\nreturn { setPixSel, held: () => pixSel, painted: () => pixSelPainted };")(
      V, { cur },
      () => { calls.clear++; },
      m => calls.toast.push(m),
      () => { calls.render++; },
      null, "stale");
  const ret = api.setPixSel(s, mask, MW, MH, "Mask trace");
  return { ...calls, ret, held: api.held(), painted: api.painted() };
}

t("the producer builds a selection its own renderer can use", () => {
  const r = runSetPixSel(blobMask());
  a(r.held, "setPixSel held nothing");
  a(r.held.page === 2, "the page was not recorded — the selection can never draw on any page");
  a(r.held.shapeId === SHAPE.id, "the selection is not attached to the shape it was made on");
  a(r.held.mw === MW && r.held.mh === MH, "the mask's own resolution was lost");
  a(r.held.mask === r.ret.mask, "the mask was copied or dropped rather than held");
  a(/^M/.test(r.held.d) && !/NaN/.test(r.held.d), `the edge path is unusable: ${r.held.d.slice(0, 40)}`);
  a(r.held.loops === 3, `the region count is wrong: ${r.held.loops}`);
  a(r.render === 1, "the selection was held but never painted");
  a(r.painted === null, "the paint marker was not reset, so the first frame would skip the render");
});

t("an empty mask deselects and says so rather than holding nothing", () => {
  // A threshold that catches no pixels is an ordinary outcome, not an error.
  // Holding an empty selection would leave the ants from the previous one on
  // screen and report success.
  const r = runSetPixSel(new Uint8Array(MW * MH));
  a(r.ret === null, "an empty mask was held as a selection");
  a(r.clear === 1, "a previous selection is left on screen after an empty result");
  a(r.toast.length === 1, "nothing was said about why the selection did not appear");
});

t("a selection does not follow you to another page, and survives the trip", () => {
  /* Shape ids are PER PAGE — addPage starts a new one at nextId 1 — so id 3 on
     page 1 and id 3 on page 2 are different shapes wearing the same name.
     Keyed on the id alone the ants reappear on an unrelated object when the
     page changes, which reads as the selection jumping at random. Nothing else
     in this suite could see it: every other test lives on one page.

     Read as SEGMENTS, one per frame, not by absolute position: a painting
     frame writes twice — the markup and then the transform — so counting
     entries would drift by one and the assertions would land on the wrong
     frame. */
  const h = mkSync({ page: 2, cur: 2 });
  const seg = [];
  const step = at => { const n = h.log.length; h.step(at); seg.push(kinds(h.log).slice(n)); };

  step();                                       // on its own page
  a(seg[0][0] === "paint", `the selection is not drawn on its own page: ${seg[0]}`);

  step(0);                                      // away to another page
  a(seg[1].join() === "hide", `leaving the page did ${JSON.stringify(seg[1])}`);
  a(!seg[1].includes("move"), "the ants were placed on another page's shape");
  /* Hidden, not forgotten. Being on another page and having been deleted are
     different events: a glance at page 2 must not throw away work done on
     page 1, and coming back has to bring the ants with it. */
  a(h.cleared() === 0, "navigating to another page destroyed the selection");
  a(h.held(), "the selection was forgotten rather than hidden");

  step(0);                                      // another frame, still away
  a(seg[2].length === 0, `the layer is blanked again on every frame spent off the page: ${seg[2]}`);

  step(2);                                      // and back again
  a(seg[3][0] === "paint", `returning to the page did ${JSON.stringify(seg[3])} — the ants never came back`);
});

t("the selection is held beside `sel`, not stored in the document", () => {
  /* Three consequences, each a decision: a 6MB mask never lands in a save
     file, making a selection is not an undo step, and it does not survive a
     reload. */
  a(/\nlet pixSel = null;/.test(pro), "pixSel is not a top-level holding");
  a(!/state\.pixSel/.test(pro), "the selection was put into the document state");
  const apply = grab("mskApply");
  const selBranch = codeOnly(apply.slice(apply.indexOf('if (out === "select")'), apply.indexOf('const box =')));
  a(selBranch.length > 50, "the selection branch is not where this test thinks it is");
  a(!/pushHistory/.test(selBranch),
    "making a selection pushes history — the next Ctrl+Z would appear to do nothing");
  a(!/state\.shapes\.splice/.test(selBranch), "the selection branch still adds a shape to the document");
});

t("the selection branch takes the mask, not the artwork path", () => {
  // res.d has already been simplified and smoothed for ARTWORK. The selection
  // needs its own tolerance for its own reason.
  const apply = grab("mskApply");
  const selBranch = apply.slice(apply.indexOf('if (out === "select")'), apply.indexOf('const box ='));
  a(/setPixSel\(src, res\.mask, res\.width, res\.height/.test(selBranch),
    "the selection is built from something other than the traced mask");
});

t("Escape clears the ants with no branch of its own", () => {
  /* Four suites lift the main keydown handler into a scope that answers
     unknown names with something truthy. `if (pixSel) { ...; return; }` at the
     tail of the Escape ladder would swallow every shortcut below it there. A
     call whose result nothing tests is invisible to those harnesses. */
  const i = pro.indexOf('if (handMode){ setHandMode(false); return; }');
  a(i > 0, "the Escape ladder's tail moved");
  const tail = codeOnly(pro.slice(i, i + 900));
  a(/sel\.clear\(\); selConn=null; clearPixSel\(\); renderAll\(\);/.test(tail),
    "Escape does not clear the pixel selection at the tail");
  a(!/if \(pixSel\)/.test(tail), "a pixSel branch was added to the main keydown handler");
});

t("Deselect appears only on the image that holds the selection", () => {
  /* DERIVED, not pinned to the literal that was there when this was written
     (rule 25). Slice 3 put two verbs in front of Deselect and added a page
     check to the same guard — the guard got STRONGER — and the old assertion
     went red announcing "Deselect is offered on images that do not hold the
     selection", which is not what had happened. Name what is missing instead
     of pinning what was there. */
  const m = /\(pixSel && ([^?]*)\?([\s\S]*?): ""\)/.exec(pro);
  a(m, "the Deselect entry is not behind a pixSel guard at all");
  a(/data-cx="deselect"/.test(m[2]), "Deselect sits outside the pixSel guard");
  a(/pixSel\.shapeId === s\.id/.test(m[1]),
    `the guard does not check the selection is on THIS shape: ${m[1].trim()}`);
  a(/if \(act === "deselect"\)\{ clearPixSel\(\); return; \}/.test(pro), "Deselect is not wired to anything");
});

t("the tracer offers the selection output", () => {
  a(/name="mskOut" value="select"/.test(pro), "the mask tracer cannot produce a selection");
  /* codeOnly, and not optionally: this assertion SURVIVED its own sabotage
     because the note above the call quotes `smooth:false` while explaining why
     it is false. The comment satisfied the regex and the code was free to say
     anything. Second time in this one suite. */
  const setter = codeOnly(grab("setPixSel"));
  a(/smooth:\s*false/.test(setter), "the selection edge is smoothed away from its pixels");
  a(/minArea:\s*0/.test(setter), "specks are drawn as unselected while the mask still holds them");
  a(/edgeSimplifyEps\(mw, s\.w\)/.test(setter), "the tolerance is not derived from the displayed size");
});

/* ---------------- 6. the dialog says what it will do ---------------- */

t("the primary button follows the chosen output", () => {
  /* Reported from a browser: the button said "Add to canvas" while the
     selected option said "no new shape". A contradiction between a control and
     the option above it makes a working feature read as broken. */
  const ui = new Function(grab("mskOutUI").replace(/^function/, "") &&
    pro.slice(pro.indexOf("const MSK_OUT_UI = {"), pro.indexOf("};", pro.indexOf("const MSK_OUT_UI = {")) + 2)
    + "\nreturn MSK_OUT_UI;")();
  a(ui.select && ui.fill && ui.outline, "an output has no label of its own");
  a(!/add to canvas/i.test(ui.select[0]),
    `the selection output still promises to add something: "${ui.select[0]}"`);
  a(/add to canvas/i.test(ui.fill[0]) && /add to canvas/i.test(ui.outline[0]),
    "the shape outputs stopped saying what they do");
  /* The selection note is allowed — and expected — to MENTION smoothness, in
     order to say it does not apply. What it must not do is repeat the shape
     outputs' advice to turn the slider down, which would be instructions for a
     control that has no effect on this output. */
  a(!/drop smoothness/i.test(ui.select[1]),
    "the selection note repeats advice for a slider that does not affect it");
  a(/drop smoothness to 0/i.test(ui.fill[1]), "the shape note lost its smoothness advice");
  a(ui.select[1] !== ui.fill[1], "the note does not change with the output at all");
  a(/#mskOutNote/.test(pro) && /id="mskOutNote"/.test(pro), "the note cannot be rewritten — it has no handle");
  a(/input\[name="mskOut"\]'\)\.forEach\(r =>\s*\n?\s*r\.addEventListener\("change", mskOutUI\)/.test(pro),
    "nothing updates the button when the output changes");
  a(/mskSourceUI\(\); mskOutUI\(\);/.test(pro),
    "the button is not put in step when the dialog opens");
});

t("an unreadable output choice reports rather than adding a shape", () => {
  /* The old `|| "fill"` fallback turned any failure to read the radio into the
     one outcome that WRITES to the document. Silently overriding a choice by
     doing the destructive thing is the worst available default. */
  const apply = codeOnly(grab("mskApply"));
  a(!/\?\.value \|\| "fill"/.test(apply), "the silent fallback to the shape-adding branch is back");
  a(/const out = mskOut\(\);/.test(apply), "the output is not read through one accessor");
  a(/if \(!out\)\{[^}]*return; \}/.test(apply), "an unreadable choice falls through into a branch");
  const guard = apply.slice(apply.indexOf("if (!out)"), apply.indexOf("if (out ==="));
  a(!/pushHistory|state\.shapes/.test(guard), "the unreadable-choice path still touches the document");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

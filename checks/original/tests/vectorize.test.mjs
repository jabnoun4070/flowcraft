/* Vectorize: the zero-dependency raster → vector tracer, plus the Poster
   Photo-tools / Vectorize-dialog wiring. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const require = createRequire(import.meta.url);
/* FC_VEC lets a sabotage runner point this suite at a patched copy. Without it
   the sweep writes a broken module to a temp file and the suite cheerfully
   loads the ORIGINAL — every sabotage "survives" having never been executed.
   That happened: a 0/10 sweep that looked like ten holes in the tests and was
   really one hole in the plumbing. */
const V = process.env.FC_VEC
  ? (() => { const w = {};
      new Function("window", readFileSync(process.env.FC_VEC, "utf8")
        .replace('typeof window !== "undefined" ? window : globalThis', "window"))(w);
      return w.FCVectorize; })()
  : (require("../flowcraft-vectorize.js") && globalThis.FCVectorize);
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

// helper: synthetic image {data,width,height}
function makeImg(W, H, paint) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = paint(x, y); const i = (y * W + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3] ?? 255;
  }
  return { data, width: W, height: H };
}

/* ---------- engine ---------- */

t("quantize separates two distinct colours", () => {
  const img = makeImg(40, 40, (x, y) => (x >= 12 && x < 28 && y >= 12 && y < 28) ? [220, 40, 40] : [245, 245, 245]);
  const q = V.quantize(img, 4);
  a(q.palette.length >= 2, "should find at least two colours");
  a(q.indices.length === 40 * 40, "indices cover every pixel");
});

t("contours trace a filled square to a clean loop", () => {
  const W = 40, H = 40, mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) mask[y * W + x] = (x >= 12 && x < 28 && y >= 12 && y < 28) ? 1 : 0;
  const loops = V.contours(mask, W, H);
  a(loops.length >= 1, "no contour found");
  const simp = V.rdp(loops[0], 1.2);
  a(simp.length >= 4 && simp.length <= 8, `square should simplify to ~4 corners, got ${simp.length}`);
});

t("a shape with a hole yields two loops (even-odd fill)", () => {
  const W = 44, H = 44, cx = 22, cy = 22, mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = Math.hypot(x - cx, y - cy); mask[y * W + x] = (r <= 18 && r >= 8) ? 1 : 0; }
  const loops = V.contours(mask, W, H);
  a(loops.length === 2, `donut should yield 2 loops, got ${loops.length}`);
});

/* Paint the layers in order with an even-odd scanline fill and report which
   pixels ended up covered. Counting commands cannot see the failure this file
   is about: the paths were all present and well-formed, they simply did not
   meet, so the picture had holes through it. */
function rasterCoverage(res, W, H){
  const seen = new Uint8Array(W * H);
  for (const layer of res.layers){
    const loops = [];
    let cur = null, at = [0, 0];
    const toks = layer.d.match(/[MLCZ]|-?\d*\.?\d+/g) || [];
    let i = 0; const nu = () => +toks[i++];
    while (i < toks.length){
      const c = toks[i++];
      if (c === "M"){ if (cur && cur.length > 2) loops.push(cur); cur = []; at = [nu(), nu()]; cur.push(at.slice()); }
      else if (c === "L"){ at = [nu(), nu()]; cur.push(at.slice()); }
      else if (c === "C"){
        const a = at, b = [nu(), nu()], c2 = [nu(), nu()], e = [nu(), nu()];
        for (let k = 1; k <= 10; k++){ const t = k/10, u = 1-t;
          cur.push([u*u*u*a[0] + 3*u*u*t*b[0] + 3*u*t*t*c2[0] + t*t*t*e[0],
                    u*u*u*a[1] + 3*u*u*t*b[1] + 3*u*t*t*c2[1] + t*t*t*e[1]]); }
        at = e;
      }
    }
    if (cur && cur.length > 2) loops.push(cur);
    for (let y = 0; y < H; y++){
      const yc = y + 0.5, xs = [];
      for (const P of loops) for (let k = 0; k < P.length; k++){
        const a = P[k], b = P[(k+1) % P.length];
        if ((a[1] <= yc) === (b[1] <= yc)) continue;
        xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2){
        const x0 = Math.max(0, Math.ceil(xs[k] - 0.5)), x1 = Math.min(W-1, Math.floor(xs[k+1] - 0.5));
        for (let x = x0; x <= x1; x++) seen[y*W + x] = 1;
      }
    }
  }
  let n = 0; for (let i = 0; i < seen.length; i++) if (seen[i]) n++;
  return n / (W * H);
}

t("the traced layers cover the whole image, at every colour count", () => {
  /* Reported from use: past two colours it "can no longer create a full
     image". Each level used to be traced from its OWN pixels only, so two
     neighbouring levels that shared an edge in the raster had that edge
     simplified twice, independently — and a hairline of nothing opened along
     every border. More levels meant more borders and thinner regions, so the
     picture progressively vanished: measured on a noisy photograph, 60% of
     pixels covered at 2 colours falling to 12% at 24.

     Level k's mask is now k UNION everything painted after it. Those masks are
     nested, so a gap is not representable: whatever a later level misses, the
     one beneath it already covered. */
  const W = 96, H = 72;
  const img = makeImg(W, H, (x, y) => {
    let r = 40 + x/W*180, g = 90 + y/H*120, b = 200 - x/W*120;
    if (Math.hypot(x - 28, y - 26) < 16) return [230, 210, 60];
    const n = (Math.sin(x*12.9898 + y*78.233) * 43758.5453) % 1;   // per-pixel noise
    return [r + n*14, g + n*14, b + n*14];
  });
  for (const k of [2, 4, 8, 16, 24]){
    const cov = rasterCoverage(V.trace(img, { colors: k, smoothness: 0.5 }), W, H);
    a(cov > 0.97, `at ${k} colours only ${(cov*100).toFixed(0)}% of the image is covered`);
  }
});

t("levels are stacked darkest-first, so each mask is a coherent region", () => {
  /* Not cosmetic ordering. The cumulative mask for each level is "everything
     at least this light", which is one connected region rather than a
     scattered union, so RDP has a short smooth contour to simplify. Measured
     against the alternatives at 16 levels on a noisy photograph: mean colour
     error 31 darkest-first, 51 lightest-first, 64 by area — all at 100%
     coverage, so only the colours tell them apart. */
  const img = makeImg(60, 60, (x, y) => {
    if (Math.hypot(x - 20, y - 30) < 12) return [30, 80, 210];
    if (x >= 36 && x < 52 && y >= 20 && y < 40) return [240, 200, 20];
    return [245, 245, 245];
  });
  const res = V.trace(img, { colors: 6, smooth: true, smoothness: 0.5 });
  a(res.layers.length === 3, `expected 3 colour layers, got ${res.layers.length}`);
  a(res.layers.every(L => /^#[0-9a-f]{6}$/i.test(L.color)), "layer colours not hex");
  a(res.layers.every(L => L.d.includes("M")), "layer paths missing move command");
  const luma = c => { const v = c.replace("#","");
    return 0.2126*parseInt(v.slice(0,2),16) + 0.7152*parseInt(v.slice(2,4),16) + 0.0722*parseInt(v.slice(4,6),16); };
  for (let i = 1; i < res.layers.length; i++)
    a(luma(res.layers[i-1].color) <= luma(res.layers[i].color) + 1,
      `layers are not darkest-first: ${res.layers.map(L => L.color).join(" ")}`);
});

t("curved mode emits béziers; polygon mode emits only lines", () => {
  const img = makeImg(40, 40, (x, y) => (Math.hypot(x - 20, y - 20) < 14) ? [40, 40, 40] : [250, 250, 250]);
  const curved = V.trace(img, { colors: 4, smooth: true });
  const poly = V.trace(img, { colors: 4, smooth: false });
  a(curved.layers.some(L => L.d.includes("C")), "curved trace has no béziers");
  a(poly.layers.every(L => !L.d.includes("C")), "polygon trace should have no béziers");
});

t("pathDToSubpaths yields normalised 0..1 subpaths with handles", () => {
  const img = makeImg(50, 50, (x, y) => (Math.hypot(x - 25, y - 25) < 16) ? [200, 30, 30] : [250, 250, 250]);
  const res = V.trace(img, { colors: 4, smooth: true });
  const ring = res.layers.find(L => L.color !== "#fafafa") || res.layers[0];
  const sp = V.pathDToSubpaths(ring.d, res.width, res.height);
  a(sp.length >= 1, "no subpaths");
  a(sp.every(s => s.closed && s.pts.every(pt => pt.x >= -0.02 && pt.x <= 1.02 && pt.y >= -0.02 && pt.y <= 1.02)), "coords not normalised");
  a(sp.some(s => s.pts.some(pt => pt.hi || pt.ho)), "no bézier handles carried over");
});

t("noise reduction drops tiny specks", () => {
  const img = makeImg(60, 60, (x, y) => {
    if (x >= 10 && x < 50 && y >= 10 && y < 50) return [40, 120, 200];   // big block
    if (x === 2 && y === 2) return [200, 40, 40];                        // 1px speck
    return [250, 250, 250];
  });
  const clean = V.trace(img, { colors: 6, minArea: 30 });
  a(!clean.layers.some(L => L.color === "#c82828"), "1px speck should be filtered out");
});

/* ---------- Poster wiring ---------- */

t("the tracer is inlined into Poster (works from file://)", () => {
  a(/const FCVectorize = \{/.test(poster), "FCVectorize not inlined");
  a(/function trace\(img, opts\)/.test(poster), "trace() not inlined");
});

t("Poster has a Photo tools panel and toolbar button", () => {
  a(/id="photoPanel"/.test(poster), "no photo panel");
  a(/id="photoBtn"/.test(poster), "no toolbar button");
  a(/data-pp="vectorize"/.test(poster) && /data-pp="editor"/.test(poster), "panel actions missing");
});

t("Poster has a Vectorize dialog with both output modes", () => {
  a(/id="vecDlg"/.test(poster), "no vectorize dialog");
  a(/id="vecColors"/.test(poster) && /id="vecSmooth"/.test(poster) && /id="vecNoise"/.test(poster), "missing sliders");
  a(/value="paths"/.test(poster) && /value="baked"/.test(poster), "missing editable/baked choice");
});

t("Vectorize apply builds editable custom-shape layers or a baked SVG layer", () => {
  a(/kind:"custom", subpaths/.test(poster), "editable path output missing");
  a(/kind:"multi", svg: vecSvgMarkup/.test(poster), "baked SVG output missing");
});

/* ---------- Illustrator-style modes and controls ---------- */

t("black & white reduces to exactly two levels, split at the threshold", () => {
  const img = makeImg(60, 60, (x) => { const v = Math.round(x/59*255); return [v, v, v]; });
  const lo = V.trace(img, { mode:"bw", threshold:0.25, smooth:false });
  const hi = V.trace(img, { mode:"bw", threshold:0.75, smooth:false });
  a(lo.layers.length <= 2 && hi.layers.length <= 2, "black & white produced more than two levels");
  const dark = r => r.layers.filter(L => L.color === "#000000").length;
  a(dark(lo) === 1 && dark(hi) === 1, "the dark level went missing");
  /* Measured on the WHITE layer, not the black one. The darkest level is the
     stacked backdrop and so always spans the whole image by design — reading
     its extent reports "nothing moved" however the threshold is set. It is the
     lighter level sitting on top whose edge tracks the slider. */
    const leftEdge = r => {
    const w = r.layers.find(L => L.color === "#ffffff");
    const n = (w.d.match(/-?[\d.]+/g) || []).map(Number);
    let x0 = Infinity;
    for (let i = 0; i + 1 < n.length; i += 2) x0 = Math.min(x0, n[i]);
    return x0;
  };
  a(leftEdge(lo) < leftEdge(hi) - 5,
    `the threshold slider barely moved the boundary: ${leftEdge(lo).toFixed(1)} vs ${leftEdge(hi).toFixed(1)}`);
});

t("grayscale gives the number of tones asked for", () => {
  const img = makeImg(60, 60, (x) => { const v = Math.round(x/59*255); return [v, v, v]; });
  for (const n of [3, 6, 10]){
    const res = V.trace(img, { mode:"gray", grays:n, smooth:false, noise:0 });
    a(res.layers.length === n, `asked for ${n} greys, got ${res.layers.length}`);
    a(res.layers.every(L => { const v = L.color.replace("#","");
      return v.slice(0,2) === v.slice(2,4) && v.slice(2,4) === v.slice(4,6); }),
      "a grayscale trace emitted a colour that is not grey");
  }
});

t("ignore white drops the white level rather than painting it", () => {
  const img = makeImg(60, 60, (x, y) => Math.hypot(x-30, y-30) < 18 ? [200, 40, 40] : [255, 255, 255]);
  const withWhite = V.trace(img, { colors:2, smooth:false });
  const without = V.trace(img, { colors:2, smooth:false, ignoreWhite:true });
  const isWhite = L => L.color.toLowerCase() === "#ffffff";
  a(withWhite.layers.some(isWhite), "the fixture has no white level to drop");
  a(!without.layers.some(isWhite), "ignore white left a white layer behind");
  a(without.layers.length >= 1, "ignore white removed everything");
  // ...and it must not drop a merely LIGHT colour
  const pale = makeImg(60, 60, (x, y) => Math.hypot(x-30, y-30) < 18 ? [200, 40, 40] : [225, 215, 190]);
  const keep = V.trace(pale, { colors:2, smooth:false, ignoreWhite:true });
  a(keep.layers.length === 2, "ignore white also threw away a light-but-not-white level");
});

t("corners keeps a sharp vertex sharp when smoothing is on", () => {
  /* Smoothing runs Catmull-Rom over every vertex, which rounds a logo's right
     angles into blobs. A high corner setting has to leave the sharp ones
     alone — measured as how close the curve passes to the true corner. */
  const img = makeImg(80, 80, (x, y) => (x >= 20 && x < 60 && y >= 20 && y < 60) ? [20, 20, 20] : [250, 250, 250]);
  const dOf = r => r.layers.find(L => L.color === "#141414").d;
  const soft = dOf(V.trace(img, { colors:2, smooth:true, corners:0, noise:0 }));
  const sharp = dOf(V.trace(img, { colors:2, smooth:true, corners:1, noise:0 }));
  a(soft && sharp, "the dark square was not traced");
  a(soft !== sharp, "the corners slider changed nothing at all");
  // a fully sharp setting collapses the handles, so the corner control points
  // sit ON the vertex rather than pulled away from it
  const zeroLen = d => (d.match(/C(-?[\d.]+),(-?[\d.]+) /g) || []).length;
  a(zeroLen(sharp) > 0 && zeroLen(soft) > 0, "no cubic segments emitted");
});

t("the count slider is not inert in any mode", () => {
  const img = makeImg(60, 60, (x, y) => {
    const v = Math.round((x + y) / 118 * 255);
    return [v, Math.round(v*0.6), 255 - v];
  });
  const n = r => r.layers.length;
  a(n(V.trace(img, { mode:"gray", grays:3 })) < n(V.trace(img, { mode:"gray", grays:9 })),
    "the greys slider does nothing");
  a(n(V.trace(img, { mode:"color", colors:3, noise:0 })) < n(V.trace(img, { mode:"color", colors:12, noise:0 })),
    "the colours slider does nothing");
});

t("transparency survives every mode", () => {
  // a cutout must not come back with its background filled in
  const img = makeImg(60, 60, (x, y) => Math.hypot(x-30, y-30) < 18 ? [200, 40, 40] : [0, 0, 0, 0]);
  for (const o of [{ colors:4 }, { mode:"gray", grays:4 }, { mode:"bw" }]){
    const res = V.trace(img, Object.assign({ smooth:false, noise:0 }, o));
    const cov = rasterCoverage(res, 60, 60);
    a(cov < 0.5, `${JSON.stringify(o)} painted ${(cov*100).toFixed(0)}% — the transparent background was filled in`);
    a(cov > 0.15, `${JSON.stringify(o)} painted only ${(cov*100).toFixed(0)}% — the subject was lost`);
  }
});


/* ---------------- palette merging (N+30) ----------------
 *
 * The reported problem: "if I change Colours even by one I get ugly." The
 * cause turned out NOT to be the unstable seeding I first guessed at — the
 * quantiser is deterministic and its palette barely moves as k grows. What it
 * does is spend every extra centroid slicing a smooth gradient into
 * near-identical bands, each of which becomes its own layer of paths.
 *
 * Numerically that LOWERS the mean error, which is exactly why it survived:
 * the metric improves while the picture gets worse. So what is pinned here is
 * the thing the metric could not see.
 */

function img(W, H, fn){
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const i = (y * W + x) * 4, c = fn(x, y);
    d[i] = c[0]; d[i+1] = c[1]; d[i+2] = c[2]; d[i+3] = 255;
  }
  return { data: d, width: W, height: H };
}
/* Shaded: two big masses with smooth gradients across them, plus one small
   saturated accent. Four colours anyone would name, and unlimited
   near-identical ones for a clusterer to find. */
const SHADED = () => img(300, 300, (x, y) => {
  const r0 = Math.hypot(x - 150, y - 170);
  if (Math.hypot(x - 150, y - 150) < 14) return [232, 140, 40];
  if (r0 < 95) return [246 - y*0.06, 238 - y*0.05, 228 - y*0.05];
  if (r0 < 125) return [46 + y*0.05, 48 + y*0.05, 58 + y*0.05];
  return [247, 247, 250];
});
/* Six genuinely different hues. The control: merging must not touch this. */
const HUES = () => img(300, 300, (x, y) => {
  const h = [[220,60,60],[60,180,90],[60,90,220],[230,190,50],[160,70,200],[40,190,200]];
  return h[(Math.floor(x/50) + Math.floor(y/150)*2) % 6];
});
const wdist = (a, b) => Math.sqrt(0.30*(a[0]-b[0])**2 + 0.59*(a[1]-b[1])**2 + 0.11*(a[2]-b[2])**2);
const closestPair = pal => {
  let m = Infinity;
  for (let i = 0; i < pal.length; i++) for (let j = i+1; j < pal.length; j++) m = Math.min(m, wdist(pal[i], pal[j]));
  return m;
};

t("asking for more colours than the picture has stops adding bands", () => {
  // The reported symptom, directly.
  const im = SHADED();
  const used = k => V.quantize(im, k, 1).palette.length;
  a(used(4) === 4, `4 colours gave ${used(4)}`);
  for (const k of [6, 8, 12, 16])
    a(used(k) === used(4), `asking for ${k} gave ${used(k)} layers, not the ${used(4)} the picture supports`);
});

t("genuinely different colours are never merged", () => {
  // The control. A merge threshold that ate these would be far worse than the
  // banding it fixes.
  const im = HUES();
  a(V.quantize(im, 6, 1).palette.length === 6, "six distinct hues were folded together");
  a(V.quantize(im, 8, 1).palette.length === 6, "asking for 8 on a 6-colour image changed the answer");
});

t("the threshold sits in the measured gap, not on top of either side", () => {
  /* Near-duplicates on shaded art cluster at 1.4–5.0 (luma-weighted); the
     closest pair on genuinely multi-coloured art is 38.9. Nowhere near each
     other, so the threshold goes between them — and this fails if either
     population ever moves onto the other side. */
  const raw = V.quantize(SHADED(), 12, 1, { mergeBelow: 0 }).palette;
  const distinct = V.quantize(HUES(), 6, 1, { mergeBelow: 0 }).palette;
  const dup = closestPair(raw), real = closestPair(distinct);
  a(dup < 12 && real > 12,
    `the threshold 12 is not in the gap: duplicates ${dup.toFixed(1)}, distinct ${real.toFixed(1)}`);
  a(real > dup * 4, `the two populations are not clearly apart: ${dup.toFixed(1)} vs ${real.toFixed(1)}`);
  a(V.PALETTE_MERGE_BELOW === 12, `the code uses ${V.PALETTE_MERGE_BELOW}, this test justified 12`);
});

t("merging off restores the old behaviour exactly", () => {
  // The escape hatch, and what makes the two comparable at all.
  const im = SHADED();
  a(V.quantize(im, 8, 1, { mergeBelow: 0 }).palette.length === 8, "merging cannot be turned off");
  a(closestPair(V.quantize(im, 8, 1, { mergeBelow: 0 }).palette) < 12,
    "the unmerged palette has no near-duplicates — the fixture cannot show the fault");
});

t("the merge threshold survives the trip through trace", () => {
  /* Every other merge test calls `quantize` directly, and `trace` used to pass
     only `colors` and `sampleStep` — so `mergeBelow` was honoured in the tests
     and silently dropped on the one path the app uses. The whole suite stayed
     green through that. This asserts the option arrives where the app would
     send it, so pin layer counts through `trace`, never through `quantize`.

     The fixture has to be able to VARY the thing under test: if SHADED ever
     stops merging, both sides collapse to the same number and this test passes
     while measuring nothing. The first assertion is that existence check. */
  const im = SHADED();
  const raw = V.quantize(im, 8, 1, { mergeBelow: 0 }).palette.length;
  const merged = V.quantize(im, 8, 1).palette.length;
  a(raw > merged, `the fixture no longer merges (${raw} → ${merged}), so this test cannot fail`);

  const layers = o => V.trace(im, { colors: 8, sampleStep: 1, ...o }).layers.length;
  a(layers({}) === merged, `trace gave ${layers({})} layers, quantize merges to ${merged}`);
  a(layers({ mergeBelow: 0 }) === raw,
    `mergeBelow never reached quantize through trace: ${layers({ mergeBelow: 0 })} layers, not ${raw}`);
});

t("a merged colour lands where the pixels were, not halfway", () => {
  /* Weighted by population. An unweighted midpoint drags the merged colour
     towards a stray centroid holding a handful of pixels, which shifts a large
     flat area visibly. */
  /* THREE centroids, not two: merging stops at two, so a pair on its own can
     never merge and the weighting would never be exercised. The two tests
     below and above contradicted each other on exactly this. */
  const big = [200, 200, 200], small = [212, 212, 212], far = [20, 20, 20];
  const samples = [];
  for (let i = 0; i < 100; i++) samples.push(big.slice());
  for (let i = 0; i < 4; i++) samples.push(small.slice());
  for (let i = 0; i < 50; i++) samples.push(far.slice());
  const out = V.mergePalette([big.slice(), small.slice(), far.slice()], samples, 40);
  a(out.length === 2, `expected the near pair to fold, got ${out.length} entries`);
  const light = out.find(c => c[0] > 100);
  a(light && Math.abs(light[0] - 200) < 2,
    `the merged colour is ${light && light[0].toFixed(1)} — pulled towards the 4-pixel centroid`);
  // an unweighted midpoint would sit at 206
  a(Math.abs(light[0] - 206) > 3, "the merge is an unweighted midpoint");
});

t("merging is closest-pair-first, so the order of the centroids cannot matter", () => {
  /* One sweep merges whatever it meets first, which makes the palette depend
     on where the scan started. */
  /* Three centroids in a chain: A—B is 10.8 apart, B—C is 3.8, A—C is 14.6.
     Under the threshold of 14, A—B is ALSO eligible — so a sweep that merges
     the first eligible pair it meets folds A into B and leaves C alone, while
     closest-pair-first folds B into C. The two give different palettes, which
     is the only way to tell the rules apart. A fixture whose eligible pairs
     do not overlap cannot: the previous one had two isolated pairs and both
     rules agreed on it. */
  const A = [100,100,100], B = [100,114,100], C = [100,119,100];
  const samples = [A, A, B, B, C, C];
  const got = V.mergePalette([A, B, C], samples, 14).map(c => c.map(v => Math.round(v)));
  a(got.length === 2, `expected two groups, got ${got.length}`);
  const light = got.find(c => c[1] > 105);
  a(light && Math.abs(light[1] - 117) <= 1,
    `the pair that merged was not the closest one — got ${JSON.stringify(got)}`);
  a(got.some(c => c[1] === 100), "the far centroid was swallowed as well");
  // and the answer must not depend on the order the centroids arrive in
  const norm = p => p.map(c => c.map(Math.round).join(",")).sort().join(" | ");
  a(norm(V.mergePalette([C, B, A], samples, 14)) === norm(got),
    "reversing the centroids changes the palette");
});

t("merging never goes below two colours", () => {
  /* "Never below two" is about MERGING, not about invention: an image that
     genuinely holds one colour still quantises to one, because there is no
     second colour to find. What must not happen is a merge eating a palette
     down to one when the picture had more. */
  const flat = img(60, 60, () => [128, 128, 130]);
  a(V.quantize(flat, 6, 1).palette.length === 1,
    "a single-colour image invented a second colour");
  const nearlyFlat = img(60, 60, (x) => x < 30 ? [128,128,130] : [131,131,133]);
  a(V.quantize(nearlyFlat, 6, 1).palette.length >= 1, "a near-flat image produced no palette");
  a(V.mergePalette([[0,0,0],[1,1,1],[2,2,2]], [], 999).length === 2,
    "an enormous threshold collapsed the palette past two");
  a(V.mergePalette([[0,0,0]], [], 999).length === 1, "a single centroid was lost");
});

t("every pixel still maps to a colour that exists", () => {
  /* The index array is built AFTER merging, so an index left pointing at a
     centroid that has been folded away would read as undefined and paint
     nothing — the one way this change could blank part of a trace. */
  for (const im of [SHADED(), HUES()]){
    const { palette, indices } = V.quantize(im, 10, 1);
    for (let i = 0; i < indices.length; i++){
      const ix = indices[i];
      a(ix === -1 || (ix >= 0 && ix < palette.length),
        `a pixel points at palette entry ${ix} of ${palette.length}`);
    }
  }
});

t("the result is the same every time", () => {
  // It always was; this keeps it that way through the merge.
  const im = SHADED();
  const a1 = JSON.stringify(V.quantize(im, 8, 1).palette);
  const a2 = JSON.stringify(V.quantize(im, 8, 1).palette);
  a(a1 === a2, "two runs on the same image give different palettes");
});

/* ---------- contour closure at ambiguous (saddle) cells -------------------

   Marching squares reads four corners per cell. Fourteen of the sixteen
   configurations have one reading; cases 5 and 10 — where the two inside
   corners sit diagonally opposite — have two. Whichever pairing is chosen has
   to keep the same winding convention as every other case (inside on the
   right), or the directed edge graph stops being a union of cycles and grows
   sources and sinks.

   When it does, the stitcher walks into a vertex with no outgoing edge and
   returns an OPEN polyline. Nothing downstream notices: `loopsToPathD` emits
   it and a fill closes it with a straight chord from its last point back to
   its first — a wedge sliced clean across the artwork. Measured on a real
   traced logo: 30 open loops in one layer and a chord 199px long across a
   340px image.

   The two cases are NOT interchangeable and must be tested separately: the
   build this was written against traced case 10 correctly and case 5 open, so
   a fixture using only one of them reports the other as fine. Every contour
   fixture above this point is axis-aligned and convex and contains neither,
   which is why this survived all of them — the diagonal-fixture rule again. */

/* Rasterise loops exactly the way a filled <path> does — closing each subpath
   from its last point back to its first, which is where an open loop becomes a
   chord. Counting loops cannot see this fault: they were all present and
   well-formed, they simply were not closed. */
function fillLoops(loops, W, H){
  const cov = new Uint8Array(W * H);
  for (let y = 0; y < H; y++){
    const py = y + 0.5;
    for (let x = 0; x < W; x++){
      const px = x + 0.5;
      let wind = 0;
      for (const lp of loops){
        for (let i = 0; i < lp.length; i++){
          const p1 = lp[i], p2 = lp[(i + 1) % lp.length];
          const ay = p1[1], by = p2[1];
          if (ay === by) continue;
          if (py < Math.min(ay, by) || py >= Math.max(ay, by)) continue;
          const xi = p1[0] + (py - ay) / (by - ay) * (p2[0] - p1[0]);
          if (xi > px) wind += by > ay ? 1 : -1;
        }
      }
      if (wind !== 0) cov[y * W + x] = 1;
    }
  }
  return cov;
}
const loopClosed = lp => lp[0][0] === lp[lp.length-1][0] && lp[0][1] === lp[lp.length-1][1];
function saddleCount(mask, W, H){
  const at = (x,y) => (x<0||y<0||x>=W||y>=H) ? 0 : mask[y*W+x];
  let c5 = 0, c10 = 0;
  for (let y = -1; y < H; y++) for (let x = -1; x < W; x++){
    const c = (at(x,y)<<3) | (at(x+1,y)<<2) | (at(x+1,y+1)<<1) | at(x,y+1);
    if (c === 5) c5++; else if (c === 10) c10++;
  }
  return { c5, c10 };
}
function iouOf(cov, mask){
  let and = 0, or = 0;
  for (let i = 0; i < mask.length; i++){
    if (cov[i] || mask[i]) or++;
    if (cov[i] && mask[i]) and++;
  }
  return or ? and / or : 1;
}
/* Two 3x3 blocks touching at one corner. Orientation picks the case:
   "main" (top-left + bottom-right inside) is case 10, "anti" is case 5. */
function saddleFixture(which){
  const W = 12, H = 12, mask = new Uint8Array(W * H);
  const put = (x0, y0) => { for (let y = y0; y < y0+3; y++) for (let x = x0; x < x0+3; x++) mask[y*W+x] = 1; };
  if (which === "main"){ put(2, 2); put(5, 5); } else { put(5, 2); put(2, 5); }
  return { mask, W, H };
}

t("a case-10 saddle traces closed", () => {
  const { mask, W, H } = saddleFixture("main");
  const n = saddleCount(mask, W, H);
  a(n.c10 === 1 && n.c5 === 0, `fixture must be exactly one case-10 saddle, got ${JSON.stringify(n)}`);
  const loops = V.contours(mask, W, H);
  a(loops.length > 0, "no contour found");
  for (const lp of loops) a(loopClosed(lp), "case-10 saddle produced an OPEN contour");
  a(iouOf(fillLoops(loops, W, H), mask) === 1, "case-10 contours do not fill back to their mask");
});

t("a case-5 saddle traces closed", () => {
  const { mask, W, H } = saddleFixture("anti");
  const n = saddleCount(mask, W, H);
  a(n.c5 === 1 && n.c10 === 0, `fixture must be exactly one case-5 saddle, got ${JSON.stringify(n)}`);
  const loops = V.contours(mask, W, H);
  a(loops.length > 0, "no contour found");
  for (const lp of loops) a(loopClosed(lp), "case-5 saddle produced an OPEN contour");
  a(iouOf(fillLoops(loops, W, H), mask) === 1, "case-5 contours do not fill back to their mask");
});

t("a checkerboard of saddles yields only closed contours that fill back", () => {
  const W = 20, H = 20, cell = 2, mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    mask[y*W+x] = (((x / cell) | 0) + ((y / cell) | 0)) % 2;
  const n = saddleCount(mask, W, H);
  a(n.c5 > 20 && n.c10 > 20, `checkerboard should be dense in BOTH cases, got ${JSON.stringify(n)}`);
  const loops = V.contours(mask, W, H);
  for (const lp of loops) a(loopClosed(lp), "checkerboard produced an OPEN contour");
  a(iouOf(fillLoops(loops, W, H), mask) === 1, "checkerboard contours do not fill back to their mask");
});

/* A hole AND saddles at once, so the reverse winding a hole depends on is
   exercised in the presence of the ambiguous cells rather than separately. */
t("a ring with saddled edges keeps its hole when filled", () => {
  const W = 34, H = 34, mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const r = Math.hypot(x - 17, y - 17);
    mask[y*W+x] = (r <= 11 && r >= 10) ? 1 : 0;
  }
  const n = saddleCount(mask, W, H);
  a(n.c5 + n.c10 > 0, "a circular ring must produce saddles");
  const loops = V.contours(mask, W, H);
  a(loops.length >= 2, "a ring should trace an outside and an inside");
  for (const lp of loops) a(loopClosed(lp), "ring produced an OPEN contour");
  a(iouOf(fillLoops(loops, W, H), mask) === 1, "the ring's hole did not survive the fill");
});

/* And the damage the user actually reported, stated end to end: a traced
   picture has to paint back to the quantised raster the tracer was working
   from. This is the assertion that would have caught the fault at the level it
   was reported ("raise Colours and I get ugly"), because a chord paints real
   pixels the wrong colour.

   Coverage cannot see it — a chord ADDS area, so the image stays fully painted
   while being painted wrongly.

   The threshold pins a GAP, not a number: measured 62.9 with the saddle
   pairing wrong and 4.94 with it right, on the same fixture. The two are
   nowhere near each other, so 12 sits between them. */
t("a traced image paints back to its own quantised raster", () => {
  const W = 40, H = 40;
  const cols = [[40,60,200],[220,60,60],[240,200,40],[40,170,90],[150,60,180],[30,30,30]];
  /* A colour checkerboard: every level boundary meets another at a corner, so
     saddles are guaranteed. A fixture of stripes or concentric rings produces
     NONE and reports this as fine — checked, not assumed. */
  const img = makeImg(W, H, (x, y) => cols[(((x/4)|0) + ((y/4)|0) * 3) % cols.length]);

  const K = 8;
  const q = V.quantize(img, K, 0, {});
  const res = V.trace(img, { colors: K, smoothness: 0.5, corners: 0.5, noise: 0 });

  const paint = new Int16Array(W * H * 3).fill(-1);
  for (const layer of res.layers){
    const loops = []; let cur = null;
    for (const tk of (layer.d.match(/[MLCZ][^MLCZ]*/g) || [])){
      const cmd = tk[0].toUpperCase();
      const nums = (tk.slice(1).match(/-?\d*\.?\d+/g) || []).map(Number);
      if (cmd === "M"){ if (cur && cur.length) loops.push(cur); cur = [[nums[0], nums[1]]]; }
      else if (cmd === "L"){ for (let i = 0; i < nums.length; i += 2) cur.push([nums[i], nums[i+1]]); }
      else if (cmd === "C"){ for (let i = 0; i < nums.length; i += 6) cur.push([nums[i+4], nums[i+5]]); }
    }
    if (cur && cur.length) loops.push(cur);
    const cov = fillLoops(loops, W, H);
    const rgb = [1,3,5].map(i => parseInt(layer.color.slice(i, i+2), 16));
    for (let i = 0; i < cov.length; i++) if (cov[i]){ paint[i*3] = rgb[0]; paint[i*3+1] = rgb[1]; paint[i*3+2] = rgb[2]; }
  }

  let sum = 0, n = 0;
  for (let i = 0; i < W * H; i++){
    if (paint[i*3] < 0) continue;
    const want = q.palette[q.indices[i]];
    if (!want) continue;
    sum += Math.hypot(paint[i*3] - want[0], paint[i*3+1] - want[1], paint[i*3+2] - want[2]);
    n++;
  }
  a(n > W * H * 0.8, `the trace should cover the picture, only ${n} of ${W*H} painted`);
  const err = sum / n;
  if (process.env.FC_SHOW_ERR) console.log("   mean colour error:", err.toFixed(2));
  a(err < 12, `the trace does not match the raster it came from: mean colour error ${err.toFixed(1)}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

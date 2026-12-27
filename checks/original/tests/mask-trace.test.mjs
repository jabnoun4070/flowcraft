/* Mask / outline tracer (B3.7).
 *
 * The engine half is verified by MEASURING the mask it produces — pixel counts,
 * region counts, effective radii — rather than by checking that a branch
 * exists. Every fixture is deliberately awkward: an annulus (so a hole can be
 * lost), a stray speck (so "largest region" has something to drop), and an
 * off-centre disc (so a symmetric error can't hide).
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

/* ---------------- fixtures ---------------- */

const W = 121, H = 121;
/* Off-centre on purpose: a centred fixture cannot see an error that is
   symmetric about the middle, and this project has been caught by an
   axis-aligned fixture twice. */
const CX = 58, CY = 63;
function makeImg(fn){
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const [r, g, b, al] = fn(x, y);
    const i = (y * W + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = al;
  }
  return { data, width: W, height: H };
}
const dist = (x, y, cx, cy) => Math.hypot(x - cx, y - cy);
/* An annulus (outer 40, hole 13) plus a detached speck. Three loops, two
   regions, one hole — enough for every option to be wrong in a visible way. */
const annulusAlpha = makeImg((x, y) => {
  const r = dist(x, y, CX, CY);
  const on = (r <= 40 && r >= 13) || dist(x, y, 14, 17) <= 5;
  return [0, 0, 0, on ? 255 : 0];
});
/* Same shape, opaque, dark on light — the line-art case. */
const annulusLuma = makeImg((x, y) => {
  const r = dist(x, y, CX, CY);
  const on = (r <= 40 && r >= 13) || dist(x, y, 14, 17) <= 5;
  return on ? [20, 20, 20, 255] : [245, 245, 245, 255];
});
/* A red subject on a green background — the colour-key case. */
const onGreen = makeImg((x, y) =>
  dist(x, y, CX, CY) <= 30 ? [200, 40, 40, 255] : [40, 200, 40, 255]);

const count = m => { let n = 0; for (let i = 0; i < m.length; i++) if (m[i]) n++; return n; };
const AREA_RING = Math.PI * (40 * 40 - 13 * 13), AREA_SPECK = Math.PI * 25;

/* ---------------- source selection ---------------- */

t("an opaque image is not offered an alpha threshold", () => {
  // alpha on an opaque photo selects the whole rectangle, which reads as a
  // broken tool rather than a threshold that needs moving
  a(V.suggestSource(annulusLuma) === "luma", "brightness wasn't suggested for an opaque image");
  a(V.suggestSource(annulusAlpha) === "alpha", "alpha wasn't suggested for a cut-out");
  a(V.hasAlpha(annulusAlpha) === true && V.hasAlpha(annulusLuma) === false, "hasAlpha disagrees");
});

t("a handful of stray soft pixels is not mistaken for transparency", () => {
  const almost = makeImg((x, y) => [0, 0, 0, (x === 3 && y === 4) ? 100 : 255]);
  a(V.hasAlpha(almost) === false, "one antialiased pixel flipped the whole suggestion");
});

/* ---------------- the three threshold sources ---------------- */

t("alpha, brightness and colour all find the same subject", () => {
  const byAlpha = V.maskOf(annulusAlpha, { source:"alpha", threshold:0.5 });
  const byLuma  = V.maskOf(annulusLuma,  { source:"luma",  threshold:0.5 });
  near(count(byAlpha), AREA_RING + AREA_SPECK, 60, "alpha mask area");
  near(count(byLuma),  AREA_RING + AREA_SPECK, 60, "luma mask area");
  const byKey = V.maskOf(onGreen, { source:"color", key:[40, 200, 40], tolerance:0.25 });
  near(count(byKey), Math.PI * 900, 60, "colour-key mask area");
});

t("the colour key selects what is UNLIKE the key, not what matches it", () => {
  // keying the background must return the subject; the other way round returns
  // its complement, which still renders as a plausible mask
  const m = V.maskOf(onGreen, { source:"color", key:[40, 200, 40], tolerance:0.25 });
  const i = (y, x) => y * W + x;
  a(m[i(CY, CX)] === 1, "the subject is outside the mask");
  a(m[i(2, 2)] === 0, "the background is inside the mask");
});

t("invert swaps inside and out and nothing else", () => {
  const on  = V.maskOf(annulusAlpha, { source:"alpha", threshold:0.5 });
  const off = V.maskOf(annulusAlpha, { source:"alpha", threshold:0.5, invert:true });
  a(count(on) + count(off) === W * H, "invert lost or gained pixels");
  for (let i = 0; i < on.length; i += 997) a(on[i] !== off[i], `pixel ${i} agrees with its own inverse`);
});

t("brightness uses perceptual weights, not a flat channel average", () => {
  /* Every other fixture here is greyscale, where (r+g+b)/3 and the Rec.709
     weights agree exactly — so none of them can see this. Pure green is the
     case that separates them: luma 0.72, flat average 0.33. */
  const green = makeImg(() => [0, 255, 0, 255]);
  const blue  = makeImg(() => [0, 0, 255, 255]);
  // at a 0.5 cut-off, green is LIGHT (outside) and blue is DARK (inside)
  a(count(V.maskOf(green, { source:"luma", threshold:0.5 })) === 0,
    "green read as dark — the channel weights have been flattened");
  a(count(V.maskOf(blue, { source:"luma", threshold:0.5 })) === W * H,
    "blue read as light — the channel weights have been flattened");
});

t("a brightness cut-off actually moves the boundary", () => {
  const ramp = makeImg((x) => { const v = Math.round(255 * x / (W - 1)); return [v, v, v, 255]; });
  const lo = count(V.maskOf(ramp, { source:"luma", threshold:0.25 }));
  const mid = count(V.maskOf(ramp, { source:"luma", threshold:0.5 }));
  const hi = count(V.maskOf(ramp, { source:"luma", threshold:0.75 }));
  a(lo < mid && mid < hi, `not monotonic: ${lo}, ${mid}, ${hi}`);
  near(mid / (W * H), 0.5, 0.03, "half-brightness cut-off doesn't take half the ramp");
});

/* ---------------- morphology ---------------- */

t("expanding and contracting move the edge by the radius asked for", () => {
  const disc = V.maskOf(makeImg((x, y) => [0, 0, 0, dist(x, y, CX, CY) <= 25 ? 255 : 0]),
                        { source:"alpha", threshold:0.5 });
  for (const r of [-6, -3, 4, 8]){
    const g = V.growMask(disc, W, H, r);
    // measured as an effective radius, not a pixel count: an area comparison
    // hides an error that scales with the shape
    near(Math.sqrt(count(g) / Math.PI), 25 + r, 0.75, `radius after grow(${r})`);
  }
});

t("grow(0) is the identity, not a rebuild", () => {
  const disc = V.maskOf(annulusAlpha, { source:"alpha", threshold:0.5 });
  a(V.growMask(disc, W, H, 0) === disc, "grow(0) copied the mask instead of returning it");
});

t("contracting does not eat in from the image border", () => {
  // a subject cropped by the frame touches the edge; treating outside-the-image
  // as background would erode a side that isn't really an edge
  const half = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < 50; x++) half[y * W + x] = 1;
  const e = V.growMask(half, W, H, -4);
  let leftIntact = 0;
  for (let y = 0; y < H; y++) if (e[y * W]) leftIntact++;
  a(leftIntact === H, `the border column was eroded on ${H - leftIntact} rows`);
  // and the real edge did move by four columns: 46..49 gone, 45 kept
  let kept = 0; for (let y = 0; y < H; y++) if (e[y * W + 45]) kept++;
  let gone = 0; for (let y = 0; y < H; y++) if (e[y * W + 46]) gone++;
  a(kept === H && gone === 0, `the real edge landed wrong: col45=${kept}, col46=${gone}`);
});

/* ---------------- holes and regions ---------------- */

t("fill holes closes the counter without flooding the background", () => {
  // the border test IS the definition of a hole; without it this returns a
  // solid rectangle, which still looks like a mask
  const m = V.maskOf(annulusAlpha, { source:"alpha", threshold:0.5 });
  const filled = V.fillHoles(m, W, H);
  near(count(filled), Math.PI * 1600 + AREA_SPECK, 70, "area after filling the counter");
  a(count(filled) < W * H * 0.6, "fill holes flooded the whole background");
});

t("largest region drops the speck and keeps the hole", () => {
  const m = V.maskOf(annulusAlpha, { source:"alpha", threshold:0.5 });
  a(V.labelRegions(m, W, H, 1).sizes.length === 2, "the fixture doesn't have two regions to choose between");
  const big = V.largestRegion(m, W, H);
  near(count(big), AREA_RING, 50, "area of the kept region");
  const i = (y, x) => y * W + x;
  a(big[i(17, 14)] === 0, "the speck survived");
  a(big[i(CY, CX)] === 0, "the hole was filled in — it should still be a hole");
  a(big[i(CY, CX + 25)] === 1, "the ring itself was dropped");
});

t("largest region is a no-op when there is only one", () => {
  const one = V.maskOf(makeImg((x, y) => [0, 0, 0, dist(x, y, CX, CY) <= 20 ? 255 : 0]),
                       { source:"alpha", threshold:0.5 });
  a(V.largestRegion(one, W, H) === one, "rebuilt a mask that had nothing to drop");
});

t("region labelling survives a region bigger than the call stack", () => {
  // an explicit stack, not recursion: a full-frame region is ~15k pixels here
  // and real ones are millions
  const full = new Uint8Array(W * H).fill(1);
  const { sizes } = V.labelRegions(full, W, H, 1);
  a(sizes.length === 1 && sizes[0] === W * H, `labelled ${sizes.length} regions of ${sizes[0]}`);
});

/* ---------------- the traced result ---------------- */

t("two blobs touching only at a corner are two regions, not one", () => {
  /* 4-connected, deliberately. The speck in the main fixture is nowhere near
     the ring, so it cannot tell 4 from 8 — a diagonal contact is the only
     fixture that can. */
  const m = new Uint8Array(W * H);
  const put = (x, y) => { m[y * W + x] = 1; };
  for (let y = 10; y < 14; y++) for (let x = 10; x < 14; x++) put(x, y);
  for (let y = 14; y < 18; y++) for (let x = 14; x < 18; x++) put(x, y);   // corner-to-corner
  a(V.labelRegions(m, W, H, 1).sizes.length === 2,
    "a diagonal touch merged two regions — 8-connectivity swallows adjacent specks");
});

t("contracting runs BEFORE holes are filled", () => {
  /* Contraction can break a thin wall open. Filling after closes the hole that
     made; filling first and contracting after leaves it open. Expanding
     commutes with hole filling, so a positive grow cannot see this — the
     fixture has to contract a thin annulus. */
  const thin = makeImg((x, y) => {
    const r = dist(x, y, CX, CY);
    return [0, 0, 0, (r <= 40 && r >= 36) ? 255 : 0];
  });
  const shipped = V.maskTrace(thin,
    { source:"alpha", smooth:false, smoothness:0, grow:-2, fillHoles:true, minArea:2 });
  const swapped = V.fillHoles(V.growMask(V.maskOf(thin, { source:"alpha", threshold:0.5 }), W, H, 0), W, H);
  const filledFirst = V.growMask(swapped, W, H, -2);
  let n = 0; for (let i = 0; i < filledFirst.length; i++) if (filledFirst[i]) n++;
  a(Math.abs(shipped.coverage * W * H - n) > 500,
    `the two orders agree (${Math.round(shipped.coverage * W * H)} vs ${n}) — the fixture's wall is not thin enough to break`);
});

t("expanding runs BEFORE the largest region is picked", () => {
  /* Two discs with a gap, plus a smaller blob. Grown enough to bridge the gap,
     the pair is the largest region; picked first, each disc is judged alone and
     one of them is thrown away. The order is the whole behaviour. */
  const two = makeImg((x, y) =>
    [0, 0, 0, (dist(x, y, 40, 60) <= 14 || dist(x, y, 71, 60) <= 14 || dist(x, y, 25, 105) <= 17) ? 255 : 0]);
  const gap = 71 - 40 - 28;                                   // 3px between the two discs
  a(gap > 0 && gap < 6, `fixture gap is ${gap}px — the bridge test needs a real gap`);
  const bare = V.maskTrace(two, { source:"alpha", smooth:false, smoothness:0, largestOnly:true });
  const grown = V.maskTrace(two, { source:"alpha", smooth:false, smoothness:0, grow:3, largestOnly:true });
  // ungrown, the lone big blob wins; grown, the bridged pair does
  a(bare.coverage < grown.coverage,
    `growing didn't change which region won (${bare.coverage.toFixed(4)} vs ${grown.coverage.toFixed(4)})`);
  a(grown.coverage * W * H > 2 * Math.PI * 14 * 14,
    "the winning region is smaller than the two discs together — they were never bridged");
});

t("coverage reports what is KEPT, not what was found", () => {
  /* Measured against the same trace with the option off, not against an
     analytic area: the discrete mask differs from πr² by more than the speck
     does, so an analytic tolerance loose enough to pass would be too loose to
     see this. */
  const all = V.maskTrace(annulusAlpha, { source:"alpha", smooth:false, smoothness:0 });
  const big = V.maskTrace(annulusAlpha, { source:"alpha", smooth:false, smoothness:0, largestOnly:true });
  const dropped = (all.coverage - big.coverage) * W * H;
  near(dropped, AREA_SPECK, 25, "pixels dropped with the speck");
  a(big.coverage < all.coverage, "coverage was measured before the speck was discarded");
});

t("the trace returns one loop per boundary, hole included", () => {
  const res = V.maskTrace(annulusAlpha, { source:"alpha", smooth:false, smoothness:0 });
  a(res.loops === 3, `expected outer + hole + speck = 3 loops, got ${res.loops}`);
  a(res.regions === 2, `expected 2 regions, got ${res.regions}`);
  near(res.coverage, (AREA_RING + AREA_SPECK) / (W * H), 0.01, "coverage");
});

t("largest + fill holes collapses it to a single silhouette", () => {
  const res = V.maskTrace(annulusAlpha,
    { source:"alpha", smooth:false, smoothness:0, largestOnly:true, fillHoles:true });
  a(res.loops === 1, `a silhouette should be one loop, got ${res.loops}`);
  near(res.coverage, (Math.PI * 1600) / (W * H), 0.01, "coverage of the filled disc");
});

t("every emitted coordinate is finite", () => {
  // NaN geometry does not throw and is not empty; it renders as nothing
  for (const opts of [{ smooth:true }, { smooth:false }, { smooth:true, grow:3, fillHoles:true }]){
    const res = V.maskTrace(annulusAlpha, Object.assign({ source:"alpha" }, opts));
    const nums = res.d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
    a(nums.length > 8, `barely any coordinates emitted for ${JSON.stringify(opts)}`);
    for (const n of nums) a(Number.isFinite(+n), `non-finite coordinate in ${JSON.stringify(opts)}`);
  }
});

t("smoothness 0 emits a polygon and above 0 emits curves", () => {
  const poly = V.maskTrace(annulusAlpha, { source:"alpha", smooth:false });
  const curved = V.maskTrace(annulusAlpha, { source:"alpha", smooth:true });
  a(!/C/.test(poly.d), "a hard polygon still contains curve segments");
  a(/C/.test(curved.d), "the smooth trace emitted no curves");
});

t("an empty mask returns nothing rather than a degenerate path", () => {
  const blank = makeImg(() => [0, 0, 0, 0]);
  const res = V.maskTrace(blank, { source:"alpha" });
  a(res.loops === 0 && !res.d, `empty image produced ${JSON.stringify(res.d).slice(0, 60)}`);
  a(res.coverage === 0, "an empty mask reported coverage");
});

t("the traced outline lands where the mask is", () => {
  /* Grid-sampled against the path's own bounding box rather than the analytic
     circle: the outline is a simplified polygon and disagrees with the true
     circle by up to the RDP tolerance, which would report failures that aren't
     there. */
  const res = V.maskTrace(annulusAlpha,
    { source:"alpha", smooth:false, smoothness:0, largestOnly:true, fillHoles:true });
  const nums = (res.d.match(/-?[\d.]+/g) || []).map(Number);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2){
    x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]);
    y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]);
  }
  near((x0 + x1) / 2, CX, 2, "outline centre x");
  near((y0 + y1) / 2, CY, 2, "outline centre y");
  near(x1 - x0, 80, 3, "outline width");
  near(y1 - y0, 80, 3, "outline height");
});

/* ---------------- panel → engine mapping ---------------- */

const lift = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i >= 0, `${name} not found in the page`);
  // walk candidate ends and take the first that compiles — brace counting does
  // not survive the template literals elsewhere in this page
  for (let j = pro.indexOf("\n}", i); j > 0; j = pro.indexOf("\n}", j + 1)){
    const src = pro.slice(i, j + 2);
    try { new Function(src + `;return ${name};`); return src; } catch { /* keep walking */ }
  }
  throw new Error(`could not slice ${name}`);
};
/* Lifted lazily. Done eagerly at the top level, a renamed or missing function
   throws before any test runs and the whole file dies with a stack trace —
   every assertion after it silently stops being checked. This way one test
   goes red and the rest still report. */
const lazy = name => (...args) => new Function(lift(name) + `;return ${name};`)()(...args);
const mskTraceOpts = lazy("mskTraceOpts");
const mskAdvice = lazy("mskAdvice");
const mskSampleAt = lazy("mskSampleAt");

t("the panel's sliders reach the options they name", () => {
  const o = mskTraceOpts({ source:"luma", threshold:70, invert:true, grow:-4,
                           smoothness:30, fillHoles:true, largestOnly:false, pixels:10000 });
  a(o.source === "luma", "source lost");
  near(o.threshold, 0.7, 1e-9, "threshold");
  near(o.grow, -4, 1e-9, "grow kept its sign");
  near(o.smoothness, 0.3, 1e-9, "smoothness");
  a(o.invert === true && o.fillHoles === true && o.largestOnly === false, "a toggle was dropped or inverted");
});

t("smoothness 0 turns curve fitting off", () => {
  a(mskTraceOpts({ source:"alpha", threshold:50, smoothness:0, pixels:1e4 }).smooth === false,
    "zero smoothness still fits béziers, so the polygon option does nothing");
  a(mskTraceOpts({ source:"alpha", threshold:50, smoothness:1, pixels:1e4 }).smooth === true,
    "any smoothing at all is being discarded");
});

t("the one slider feeds threshold or tolerance depending on the source", () => {
  const o = mskTraceOpts({ source:"color", threshold:25, key:[1,2,3], smoothness:50, pixels:1e4 });
  near(o.tolerance, 0.25, 1e-9, "tolerance");
  a(o.key.join() === "1,2,3", "the picked key colour didn't reach the engine");
});

t("the mapped options actually drive the engine end to end", () => {
  // the mapping is only correct if the engine agrees; run it rather than
  // inspecting the object
  const opts = mskTraceOpts({ source:"color", threshold:25, key:[40,200,40],
                              smoothness:0, largestOnly:true, pixels:W*H });
  const res = V.maskTrace(onGreen, Object.assign({ smooth:false }, opts));
  near(res.coverage, (Math.PI * 900) / (W * H), 0.02, "coverage through the panel mapping");
  a(res.loops === 1, `expected one loop, got ${res.loops}`);
});

t("the status line names the failure instead of showing an empty frame", () => {
  a(/Invert/i.test(mskAdvice({ loops:0, coverage:0, regions:0 })),
    "an empty result gives no hint about what to change");
  a(/Invert/i.test(mskAdvice({ loops:1, coverage:0.999, regions:1 })),
    "selecting the whole image gives no hint — it just looks like a rectangle");
  const ok = mskAdvice({ loops:3, coverage:0.32, regions:2 });
  a(/32%/.test(ok) && /3 outlines/.test(ok) && /2 separate regions/.test(ok), `unhelpful summary: ${ok}`);
  a(!/separate regions/.test(mskAdvice({ loops:1, coverage:0.3, regions:1 })),
    "a single region is described as if there were several");
});

/* ---------------- the eyedropper's coordinate mapping ---------------- */

t("a picked colour is sampled from the pixel actually clicked", () => {
  /* The preview is scaled to fit and the trace canvas is capped at 1000px, so
     the click arrives in neither space. A deliberately non-square, non-integer
     ratio: a 1:1 fixture cannot see an axis swap or a dropped scale factor. */
  const rect = { left:100, top:40, width:300, height:150 };
  const cv = { width:800, height:250 };
  const at = mskSampleAt(rect, 100 + 77, 40 + 91, cv);
  a(at, "sampling returned nothing for a click inside the image");
  near(at.x, Math.floor((77 / 300) * 800), 1, "sampled x");
  near(at.y, Math.floor((91 / 150) * 250), 1, "sampled y");
  a(at.x !== at.y, "x and y came out equal — the axes may be swapped");
});

t("a click outside the image samples nothing", () => {
  const rect = { left:100, top:40, width:300, height:150 };
  a(mskSampleAt(rect, 50, 60, { width:800, height:250 }) === null, "a click left of the image was sampled");
  a(mskSampleAt(rect, 200, 500, { width:800, height:250 }) === null, "a click below the image was sampled");
  a(mskSampleAt({ left:0, top:0, width:0, height:0 }, 0, 0, { width:8, height:8 }) === null,
    "an unlaid-out image was sampled anyway");
});

t("the far corner clamps inside the canvas", () => {
  // fx === 1 floors to exactly width, which is one past the last pixel
  const at = mskSampleAt({ left:0, top:0, width:100, height:100 }, 100, 100, { width:60, height:40 });
  a(at.x === 59 && at.y === 39, `bottom-right sampled ${at.x},${at.y} — out of bounds reads undefined`);
});

/* ---------------- page wiring ---------------- */

t("the tool is reachable from the panel and the context menu", () => {
  a(/data-msk-open/.test(pro), "no button in the image panel");
  a(/\[data-msk-open\][\s\S]{0,80}openMaskTrace/.test(pro), "the panel button isn't wired");
  a(/data-cx="masktrace"/.test(pro), "no context menu entry");
  a(/act === "masktrace"[\s\S]{0,40}openMaskTrace\(s\); return;/.test(pro),
    "the context menu action falls through into the switch instead of returning");
});

t("it is offered as a separate tool, not a Vectorize option", () => {
  // Vectorize quantises to two colours minimum and cannot produce one region;
  // folding this in as a checkbox there would promise something it can't do
  const vecModal = pro.slice(pro.indexOf('<div id="vecOverlay">'), pro.indexOf('<div id="mskOverlay"'));
  a(!/msk/i.test(vecModal), "mask controls leaked into the Vectorize dialog");
  a(pro.includes('<div id="mskOverlay"'), "the mask dialog doesn't exist");
});

t("Escape and the modal guard know about it", () => {
  const top = pro.match(/function closeTopModal\(\)\{[\s\S]*?\n\}/)[0];
  a(/"msk"/.test(top), "Escape can't close the mask dialog");
  a(/#mskOverlay/.test(pro.match(/function modalKeyGuard\([\s\S]*?\n\}, true\);/)[0]),
    "the guard swallows keys aimed at the mask dialog's own sliders");
});

t("the result goes above the source image, not on top of the document", () => {
  const fn = pro.match(/function mskApply\(\)\{[\s\S]*?\n\}/)[0];
  a(/vecInsertAt\(state\.shapes, src\)/.test(fn), "the mask lands on top of everything");
  a(/pushHistory\(\)/.test(fn), "the insert can't be undone");
  a(/fill = "none"[\s\S]{0,60}strokeW = 2/.test(fn), "the outline option produces a filled shape");
});

t("the mask overlay is anchored to the IMAGE, not the panel", () => {
  /* Reported from a browser: the tool "doesn't recognize the boundaries at all
     under any mode". The trace was correct all along — the OVERLAY was pinned
     to #mskPreview, which is width:100% of the stage, while the <img> inside it
     is width:auto capped at 38vh and so shrink-wraps and sits centred, usually
     far narrower. With preserveAspectRatio="none" the mask was then stretched
     across the whole panel and offset from the picture, which looks identical
     for every threshold mode — hence "under any mode".

     The overlay now lives in a wrapper that shrink-wraps the image, so the SVG
     box and the image box are the same rectangle. */
  a(/\.mskwrap\{[^}]*display:inline-block/.test(pro),
    "the overlay wrapper does not shrink-wrap, so it spans the panel again");
  a(/\.mskwrap\{[^}]*position:relative/.test(pro), "the wrapper is not a positioning context");
  const svgRule = pro.match(/#mskPreview \.mskwrap svg\{([^}]*)\}/);
  a(svgRule, "the overlay is no longer scoped to the wrapper");
  a(/position:absolute/.test(svgRule[1]), "the overlay is not positioned over the image");
  a(/max-width:none/.test(svgRule[1]) && /max-height:none/.test(svgRule[1]),
    "the shared .fcm-preview caps still apply to the overlay, so it cannot match the image box");
  // the markup has to actually build that wrapper, and the redraw must stay inside it
  a(/mskPreview"\)\.innerHTML = `<div class="mskwrap">/.test(pro),
    "the preview is built without the wrapper");
  a(/wrap\.innerHTML = im\.outerHTML \+ mskPreviewMarkup\(res\)/.test(pro),
    "the redraw replaces the whole panel, which throws the wrapper away");
  // and the trace is emitted in the image's own pixel space
  a(/viewBox="0 0 \$\{res\.width\} \$\{res\.height\}"/.test(pro),
    "the overlay viewBox is not the traced image's own pixels");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

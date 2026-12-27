/* Wave 7, slice 3 — the first two verbs: Remove and Invert.
 *
 * The direction is HANDOFF's, not paraphrased here: "Non-destructive by
 * default. The selection becomes a mask on the image shape; the original
 * pixels stay. Today's background remover REPLACES the pixels, which is a
 * decision you cannot revisit. Flatten remains as a named, deliberate, one-way
 * step."
 *
 * Four things are under test and they fail differently:
 *
 *   1. THE DOCUMENT MASK. `s.imgMask` is a path in 0..1 of the image box. It
 *      has to reproduce the mask it was traced from, and a SECOND Remove has
 *      to intersect rather than replace. The trap there is real and was
 *      measured before it was coded: appending the new selection's loops with
 *      reversed winding subtracts correctly for disjoint selections and
 *      RESURRECTS the overlap for intersecting ones, because nonzero reads
 *      1-1-1 as -1 and fills it. So the combine goes through a raster.
 *   2. THAT IT IS DRAWN. `shapeMarkup` has to emit the <mask> and reference
 *      it. This is checked by RUNNING shapeMarkup, not by matching its source
 *      text — a source-text assertion passes on a build where the branch
 *      exists and never runs (rule 7).
 *   3. THAT IT PERSISTS. Save, reload, undo, SVG export and Copy as SVG. The
 *      first three are JSON round trips of the whole document and the last two
 *      go through `groupedShapeMarkup`; both are exercised, because "it is a
 *      plain field so JSON carries it" is an argument and a field whitelist
 *      added later would break it silently.
 *   4. THE VERBS THEMSELVES, run for real with recording stubs. Remove is an
 *      undo step and consumes the selection; Invert is neither.
 *
 * What this CANNOT cover, and the browser must: whether the removed region
 * looks like the region the ants enclosed, whether Flatten's canvas composite
 * produces the right pixels (Path2D and toDataURL do not exist here), and
 * whether the context-menu wording reads sensibly.
 *
 * Run against a different build with:  FC_PRO=… FC_VEC=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const win = {};
new Function("window", readFileSync(new URL(process.env.FC_VEC || "../flowcraft-vectorize.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const V = win.FCVectorize;

/* Lifted LAZILY, and a missing name becomes a THROWING STUB rather than a
   top-level crash: a crash prints a stack trace and no summary line, which the
   sabotage runner reads as zero failures (rule 19, rule 26). */
const grab = n => {
  /* `async function` is a different declaration from `function`, and searching
     only for the latter returns a throwing stub for a function that is right
     there — a red for the wrong reason. Both forms, longest prefix first. */
  let i = pro.indexOf(`\nasync function ${n}(`);
  if (i < 0) i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const lift = (names, free = {}) => {
  const keys = Object.keys(free);
  return new Function(...keys,
    names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};"
  )(...keys.map(k => free[k]));
};

/* ------------------------------------------------------------------
   A rasteriser the TESTS own, so "the stored path means these pixels" is
   answered by something other than the code that wrote the path. Checked on
   two cases whose answer is known by construction before it is trusted
   anywhere else (rule 22) — a rasteriser that always returns zeros would
   otherwise make every round-trip test agree with every broken build.
   ------------------------------------------------------------------ */
function fillPath(d, W, H, sx, sy){
  const subs = d.split("M").filter(s => s.trim()).map(s =>
    s.replace(/[LZ]/g, " ").trim().split(/\s+/).filter(Boolean)
     .map(tok => { const [x, y] = tok.split(",").map(Number); return [x * sx, y * sy]; }));
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++){
    const sy2 = y + 0.5, xs = [];
    for (const pts of subs) for (let i = 0; i < pts.length; i++){
      const p0 = pts[i], p1 = pts[(i + 1) % pts.length];
      if ((p0[1] <= sy2) === (p1[1] <= sy2)) continue;
      xs.push([p0[0] + (sy2 - p0[1]) / (p1[1] - p0[1]) * (p1[0] - p0[0]), p1[1] > p0[1] ? 1 : -1]);
    }
    xs.sort((u, v) => u[0] - v[0]);
    let w = 0;
    for (let i = 0; i < xs.length - 1; i++){
      w += xs[i][1];
      if (w !== 0) for (let x = Math.max(0, Math.ceil(xs[i][0] - 0.5)); x <= Math.min(W - 1, Math.floor(xs[i + 1][0] - 0.5)); x++)
        out[y * W + x] = 1;
    }
  }
  return out;
}
t("the tests' own rasteriser reports a case it should get wrong", () => {
  /* A rasteriser that fills everything, or nothing, would make every mask
     round trip below pass on any build at all. Two known answers first. */
  const full = fillPath("M0,0 L1,0 L1,1 L0,1 Z", 8, 6, 8, 6);
  let on = 0; for (const v of full) if (v) on++;
  a(on === 48, `a unit square should fill all 48 pixels, filled ${on}`);
  /* Left half only, and the right half must NOT be filled — an always-fill
     rasteriser passes the line above and fails this one. */
  const half = fillPath("M0,0 L0.5,0 L0.5,1 L0,1 Z", 8, 6, 8, 6);
  let left = 0, right = 0;
  for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++){
    if (x < 4) left += half[y * 8 + x]; else right += half[y * 8 + x];
  }
  a(left === 24 && right === 0, `left half should be 24 on / 0 off, got ${left} / ${right}`);
});

const diff = (x, y) => { let n = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) n++; return n; };

/* ------------------------------------------------------------------
   Fixtures. Deliberately not square and not centred, so a transposed or
   mirrored read cannot land on the right answer by symmetry (rule 13).
   ------------------------------------------------------------------ */
const MW = 41, MH = 29;
const mkMask = fn => { const m = new Uint8Array(MW * MH);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) m[y * MW + x] = fn(x, y) ? 1 : 0;
  return m; };
const count = m => { let n = 0; for (const v of m) if (v) n++; return n; };

/* A blob with a HOLE in it. Holes are what separate a mask that is traced
   properly from one that is filled by its outer loop alone, and a solid
   fixture cannot tell the two apart (rule 18). */
const SEL = mkMask((x, y) => x >= 7 && x < 26 && y >= 4 && y < 21 && !(x >= 13 && x < 19 && y >= 9 && y < 15));

/* READ from the page, never restated (rule 24). The stored mask's tolerance is
   the thing that decides whether the path is faithful to the pixels, and a
   harness holding its own copy could not see the page's move away from it. */
const EPS = (() => {
  const m = /const IMG_MASK_EPS = ([\d.]+);/.exec(pro);
  return m ? +m[1] : null;
})();

t("the stored mask's tolerance is readable from the page", () => {
  /* Every fidelity assertion below runs the engine at whatever the page says,
     so a harness that could not find the constant would be testing a default
     of its own invention. */
  a(EPS != null, "IMG_MASK_EPS is not in this build");
  a(EPS > 0 && EPS < 1, `IMG_MASK_EPS is ${EPS}, which is not a sub-pixel tolerance`);
});

/* `imgMaskCombine` grew a feather argument later in N+41 and now reads this,
   so the harness has to hand it over — READ from the page, never restated. */
const FEATHER_K = (() => {
  const m = /const FEATHER_SIGMA_PER_PX = ([\d.]+);/.exec(pro);
  return m ? +m[1] : null;
})();

const MASK_FNS = ["imgMaskFromMask", "imgMaskRaster", "imgMaskCombine"];
const M = () => lift(MASK_FNS, { FCVectorize: V, IMG_MASK_EPS: EPS, FEATHER_SIGMA_PER_PX: FEATHER_K });

t("a mask stored on the shape reads back as the pixels it was traced from", () => {
  a(count(SEL) > 0 && count(SEL) < MW * MH, `fixture is all-or-nothing: ${count(SEL)} of ${MW * MH}`);
  /* EXISTENCE: without a hole this test cannot tell a properly wound path from
     one that fills its outer loop, and would pass on a build that lost holes. */
  let hole = 0; for (let y = 9; y < 15; y++) for (let x = 13; x < 19; x++) if (!SEL[y * MW + x]) hole++;
  a(hole === 36, `fixture has no hole to lose: ${hole} pixels`);

  const im = M().imgMaskFromMask(SEL, MW, MH);
  a(im && typeof im.d === "string" && im.d.length, "imgMaskFromMask produced no path");
  const back = fillPath(im.d, MW, MH, MW, MH);
  a(diff(back, SEL) === 0,
    `the stored path differs from its own mask in ${diff(back, SEL)} of ${MW * MH} pixels`);
});

t("the stored path is in 0..1 of the image box, so resizing the image rescales it", () => {
  /* Mask pixels would make the mask a fixed size on a shape whose box moves.
     0..1 is also the app's own convention for path points (rule 4). */
  const im = M().imgMaskFromMask(SEL, MW, MH);
  const nums = im.d.match(/-?\d+(\.\d+)?/g).map(Number);
  a(nums.length > 8, `only ${nums.length} coordinates in the path`);
  const lo = Math.min(...nums), hi = Math.max(...nums);
  a(lo >= 0 && hi <= 1, `coordinates run ${lo}..${hi}, which is not 0..1 — this looks like mask pixels`);
  /* EXISTENCE: a path of all zeros is also within 0..1. It has to USE the
     range, or "normalised" is unfalsifiable here. */
  a(hi > 0.5, `the path never exceeds ${hi}, so it cannot be spanning the box`);
});

t("Remove keeps everything the selection did not cover", () => {
  const keep = M().imgMaskCombine(null, SEL, MW, MH);
  a(keep && keep.d, "imgMaskCombine produced no mask");
  const px = fillPath(keep.d, MW, MH, MW, MH);
  const want = new Uint8Array(MW * MH);
  for (let i = 0; i < want.length; i++) want[i] = SEL[i] ? 0 : 1;
  a(diff(px, want) === 0,
    `${diff(px, want)} pixels took the wrong side — Remove deletes the SELECTED pixels, and an inverted mask removes everything else instead`);
});

t("a second Remove intersects with the first instead of replacing it", () => {
  /* The whole reason the combine goes through a raster. Two DISJOINT
     selections, so this one is about accumulation only and the overlap trap
     gets its own test below. */
  const A = mkMask((x, y) => x >= 3 && x < 11 && y >= 3 && y < 12);
  const B = mkMask((x, y) => x >= 24 && x < 35 && y >= 15 && y < 25);
  let both = 0; for (let i = 0; i < A.length; i++) if (A[i] && B[i]) both++;
  a(count(A) > 0 && count(B) > 0 && both === 0,
    `fixtures are not two disjoint non-empty regions: ${count(A)}, ${count(B)}, overlap ${both}`);

  const m = M();
  const keep = m.imgMaskCombine(m.imgMaskCombine(null, A, MW, MH), B, MW, MH);
  const px = fillPath(keep.d, MW, MH, MW, MH);
  let aBack = 0, bBack = 0, rest = 0;
  for (let i = 0; i < px.length; i++){
    if (A[i]) aBack += px[i]; else if (B[i]) bBack += px[i]; else rest += px[i] ? 0 : 1;
  }
  a(aBack === 0, `${aBack} pixels of the FIRST removal came back — the second Remove replaced the mask instead of intersecting`);
  a(bBack === 0, `${bBack} pixels of the second removal were kept`);
  a(rest === 0, `${rest} pixels outside both removals were dropped`);
});

t("two Removes that OVERLAP do not resurrect the overlap", () => {
  /* Measured before it was coded: appending the second selection's loops with
     reversed winding leaves the overlap at winding -1, which nonzero fills.
     The region comes back looking like a rectangle of restored picture in the
     middle of an erased one. */
  const A = mkMask((x, y) => x >= 5 && x < 22 && y >= 5 && y < 20);
  const B = mkMask((x, y) => x >= 14 && x < 31 && y >= 11 && y < 26);
  let both = 0; for (let i = 0; i < A.length; i++) if (A[i] && B[i]) both++;
  a(both > 20, `the two selections barely overlap (${both} px), so this test cannot see the fault`);

  const m = M();
  const keep = m.imgMaskCombine(m.imgMaskCombine(null, A, MW, MH), B, MW, MH);
  const px = fillPath(keep.d, MW, MH, MW, MH);
  let back = 0;
  for (let i = 0; i < px.length; i++) if (A[i] && B[i] && px[i]) back++;
  a(back === 0, `${back} of ${both} overlapping pixels were restored by the second Remove`);
});

t("a mask made on one grid removes the right pixels on another, away from the edge", () => {
  /* The mask tracer caps at 1000px and the background remover at 2600, so two
     selections on one image genuinely arrive on different grids. Nothing in
     the document records which, because the stored form is 0..1.

     Re-tracing a stored path onto a DIFFERENT grid costs up to half a pixel at
     the boundary, and the name says "away from the edge" because that is what
     is being claimed: the marching-squares outline chamfers a corner across
     half a cell, and after a 2x resample the chamfer can pass exactly through
     a pixel centre. Measured rather than assumed — on the SAME grid the round
     trip is exact on all of full-frame, frame-touching, interior, holed and
     cropped-disc fixtures, so this band is the resample's own cost and not a
     fault in the combine.

     The band is excluded on that principle, not fitted to make a number pass:
     a build that scaled the grids wrongly would be wrong in BULK, and the
     interior count below is what says so. */
  const m = M();
  const first = m.imgMaskCombine(null, mkMask((x, y) => x < 20), MW, MH);
  const W2 = 82, H2 = 58;                                   // exactly 2x
  const sel2 = new Uint8Array(W2 * H2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) sel2[y * W2 + x] = y >= 40 ? 1 : 0;
  a(count(sel2) > 0 && count(sel2) < W2 * H2, "second-grid fixture is all-or-nothing");

  const keep = m.imgMaskCombine(first, sel2, W2, H2);
  const px = fillPath(keep.d, W2, H2, W2, H2);
  const want = (x, y) => (x < 40 || y >= 40) ? 0 : 1;
  /* EXISTENCE: the interior has to be most of the frame, or "no interior pixel
     is wrong" would be a claim about almost nothing. */
  let interior = 0, wrongIn = 0, wrongEdge = 0;
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++){
    let onEdge = false;
    for (let dy = -1; dy <= 1 && !onEdge; dy++) for (let dx = -1; dx <= 1; dx++){
      const nx = x + dx, ny = y + dy;
      /* The FRAME counts as boundary. Where the kept region reaches the edge
         of the image the traced outline runs along it, corner chamfer and all
         — so a frame pixel is as much "at the boundary" as one beside the
         region's own edge, and the pixel this excludes is a frame CORNER. */
      if (nx < 0 || ny < 0 || nx >= W2 || ny >= H2){ onEdge = true; break; }
      if (want(nx, ny) !== want(x, y)) { onEdge = true; break; }
    }
    if (onEdge){ if (px[y * W2 + x] !== want(x, y)) wrongEdge++; continue; }
    interior++;
    if (px[y * W2 + x] !== want(x, y)) wrongIn++;
  }
  a(interior > W2 * H2 * 0.9, `only ${interior} of ${W2 * H2} pixels are interior, so this test barely measures anything`);
  a(wrongIn === 0, `${wrongIn} of ${interior} interior pixels are wrong after combining across grids — a bulk error means the grids were not reconciled`);
  a(wrongEdge <= 2, `${wrongEdge} boundary pixels moved, which is more than a half-pixel resample can account for`);
});

/* ------------------------------------------------------------------
   That it is DRAWN — shapeMarkup run for real, not matched as text.
   ------------------------------------------------------------------ */
const RENDER_FREE = {
  /* N+44: `shapeMarkup` gained a read of `exportImgMap`, the map of remote
     images inlined for a PNG export. These tests are about MASKS and supply
     null, which is what a normal on-screen render passes — a rule-25 update,
     not a change of subject. */
  exportImgMap: null,
  hasBrush: () => false, brushMarkup: () => "",
  eqBody: () => "", tableMarkup: () => "", chartMarkup: () => "", mlMarkup: () => "",
  letterFxBody: () => "", cleanGroupMarkup: s => s, widthProfileD: () => "",
  pathD: () => "", fxFill: () => "none", fxStroke: () => "none", shapePath: () => "",
  fxFilterAttr: () => "", textMarkup: () => "", dcol: c => c, dashArr: () => "none",
  escXml: s => s, truncToWidth: s => s, fontFam: () => "sans-serif", ICONS: {},
  svgFromDataUrl: () => null, contiguousGroups: () => new Set(), exportGroupIds: () => new Map(),
};
const R = () => lift(["shapeMarkup", "imageMarkup", "shapeTransform", "imgMaskMarkup", "groupedShapeMarkup"], RENDER_FREE);
const mkImg = imgMask => ({ id: 7, type: "image", href: "data:image/png;base64,AAAA",
                            x: 10, y: 20, w: 300, h: 200, rot: 0, opacity: 1, imgMask });

/* The render tests hold the stored path BY HAND rather than tracing one.
   Written the other way they die on `imgMaskFromMask is not in this build`,
   which is a red for the wrong reason: it says nothing about whether
   shapeMarkup draws a mask it is given. Hand-held, the same tests run the real
   shapeMarkup on the previous build and go red because it emits no <mask> —
   which is the behaviour under test. */
const HAND = { d: "M0.10,0.10 L0.90,0.10 L0.90,0.60 L0.10,0.60 Z" };

t("an image carrying a mask renders through an SVG <mask>", () => {
  const im = HAND;
  const out = R().shapeMarkup(mkImg(im));
  const def = /<mask id="([^"]+)"/.exec(out);
  a(def, "shapeMarkup emitted no <mask> for an image that carries one");
  a(out.includes(`mask="url(#${def[1]})"`),
    "the <mask> was defined but nothing references it, so it does not mask anything");
  a(out.includes(im.d), "the <mask> does not contain the stored path");
  /* The image itself has to be inside what the mask covers. A mask attribute
     on a wrapper that does not contain the <image> hides nothing. */
  const wrap = new RegExp(`mask="url\\(#${def[1]}\\)"[^>]*>\\s*<image`, "").test(out)
            || /<image[^>]*mask="url\(#/.test(out);
  a(wrap, "the mask is not applied to anything containing the <image>");
});

t("the mask scales with the image box rather than with the mask's own grid", () => {
  /* The stored path is 0..1 and the image is drawn at w×h, so the mask content
     needs that scale. Without it the mask collapses into a one-unit speck in
     the top-left corner — the same class of fault as the mask-tracer overlay
     in N+16, and invisible to any test that only checks the <mask> is present. */
  const s = mkImg(HAND);
  const out = R().shapeMarkup(s);
  const m = /<mask id="[^"]*"[^>]*>([\s\S]*?)<\/mask>/.exec(out);
  a(m, "no <mask> body to inspect");
  a(new RegExp(`scale\\(\\s*${s.w}\\s*,\\s*${s.h}\\s*\\)`).test(m[1]),
    `the mask body does not scale by the image box (${s.w},${s.h}): ${m[1].slice(0, 160)}`);
});

t("removing every pixel hides the picture rather than showing it", () => {
  /* An EMPTY stored path is a real answer, not an absent one, and reading it
     as "no mask" makes Remove-everything show everything. Not a corner case:
     the mask tracer's own note says an alpha threshold on an OPAQUE image
     returns the whole rectangle, which is most images — measured here, a fully
     opaque fixture selects 2400 of 2400 pixels and traces to a loop setPixSel
     accepts, so one Remove reaches this. */
  const W = 60, H = 40;
  const all = new Uint8Array(W * H).fill(1);
  a(count(all) === W * H, "fixture does not cover the frame, so nothing is left empty");
  const keep = M().imgMaskCombine(null, all, W, H);
  a(keep && keep.d === "", `removing everything left the path as ${JSON.stringify(keep && keep.d)}`);

  const out = R().shapeMarkup(mkImg(keep));
  a(/<mask id="/.test(out) && /mask="url\(#/.test(out),
    "an image with every pixel removed rendered with no mask, so the whole picture is still on screen");
});

t("an image with no mask renders no <mask> at all", () => {
  /* EXISTENCE for the two above: a build that emitted a mask unconditionally
     would satisfy them and break every unmasked image in the document. */
  const out = R().shapeMarkup(mkImg(null));
  a(!/<mask\b/.test(out), "an unmasked image emitted a <mask> anyway");
  a(!/mask="url\(/.test(out), "an unmasked image referenced a mask");
  a(/<image\b/.test(out), "the fixture did not render an image at all, so this proves nothing");
});

t("SVG export and Copy as SVG carry the mask", () => {
  /* Both export paths build their own <defs>, and there are two of them. The
     <mask> travels inside the shape's own <g> precisely so neither has to know
     about it — this runs the function they SHARE (rule 23). */
  const im = HAND;
  const out = R().groupedShapeMarkup([mkImg(im)], true);
  a(/<mask id="/.test(out), "the exported markup carries no <mask>");
  a(/mask="url\(#/.test(out), "the exported markup defines a mask nothing uses");
  a(out.includes(im.d), "the exported <mask> does not contain the stored path");
});

t("the mask survives a save and reload of the document", () => {
  /* saveWork stringifies the whole doc and undo/duplicate/paste all deep-clone
     through JSON, so this is free TODAY — and a field whitelist added later
     would break it in silence. The assertion that can actually fail is that
     the revived shape still RENDERS masked. */
  const im = HAND;
  const state = { shapes: [mkImg(im)] };
  const revived = JSON.parse(JSON.stringify(state)).shapes[0];
  a(revived.imgMask && revived.imgMask.d === im.d,
    "the stored mask did not survive the JSON round trip a save, an undo and a paste all use");
  const out = R().shapeMarkup(revived);
  a(/<mask id="/.test(out) && out.includes(im.d),
    "the image came back from a reload unmasked");
});

/* ------------------------------------------------------------------
   THE VERBS, run for real.
   ------------------------------------------------------------------ */
function verbWith(o){
  const calls = [];
  const rec = name => (...args) => { calls.push({ name, args }); };
  const shape = { id: 4, type: o.type || "image", href: "ORIGINAL-PIXELS", w: 200, h: 100,
                  imgMask: o.imgMask || undefined };
  /* `pixSel` and what `byId` HANDS BACK are two different things and the rig
     must not feed them from one field (rule 30): a build that wrote the mask
     onto `pixSel.shape` instead of onto the document's shape would be
     indistinguishable from one that did it right. */
  const pixSel = o.pixSel === null ? null
    : { shapeId: 4, page: 0, mw: MW, mh: MH, mask: o.mask || SEL, d: "M0,0 L1,0 L1,1 L0,1 Z", loops: 1, label: "Selection" };
  const fns = lift(MASK_FNS, { FCVectorize: V, IMG_MASK_EPS: EPS, FEATHER_SIGMA_PER_PX: FEATHER_K });
  const run = new Function(
    "pixSel", "doc", "byId", "toast", "pushHistory", "renderAll", "renderFormat",
    "scheduleAutosave", "setPixSel", "clearPixSel",
    "imgMaskCombine", "imgMaskFromMask", "imgMaskRaster", "which",
    grab("pixSelRemove") + "\n" + grab("pixSelInvert") +
    "\nreturn which === 'remove' ? pixSelRemove() : pixSelInvert();"
  )(
    pixSel,
    { cur: o.page != null ? o.page : 0 },
    id => (o.detached ? null : (id === 4 ? shape : null)),
    rec("toast"), rec("pushHistory"), rec("renderAll"), rec("renderFormat"),
    rec("scheduleAutosave"),
    (...args) => { calls.push({ name: "setPixSel", args }); return { loops: 1 }; },
    () => { calls.push({ name: "clearPixSel", args: [] }); },
    fns.imgMaskCombine, fns.imgMaskFromMask, fns.imgMaskRaster, o.which
  );
  return { calls, shape, of: n => calls.filter(c => c.name === n) };
}

t("Remove writes the mask onto the DOCUMENT's shape and leaves the pixels alone", () => {
  const r = verbWith({ which: "remove" });
  a(r.shape.imgMask && r.shape.imgMask.d, "Remove left the shape with no mask");
  a(r.shape.href === "ORIGINAL-PIXELS",
    `Remove replaced the pixels with ${r.shape.href} — non-destructive is the whole point of the slice`);
  const px = fillPath(r.shape.imgMask.d, MW, MH, MW, MH);
  let wrong = 0; for (let i = 0; i < px.length; i++) if (px[i] !== (SEL[i] ? 0 : 1)) wrong++;
  a(wrong === 0, `${wrong} pixels of the written mask are wrong — Remove hid the wrong side of the selection`);
});

t("Remove is an undo step and KEEPS the selection", () => {
  /* Reversed in N+41 after a browser pass. Remove used to consume the
     selection, on the theory that ants around hidden pixels are confusing.
     Undo restores the DOCUMENT and not what you are holding, so Ctrl+Z after a
     Remove left nothing selected and getting back to where you were meant
     running the whole background remove again. Photoshop keeps the selection
     after a delete for the same reason. */
  const r = verbWith({ which: "remove" });
  a(r.of("pushHistory").length === 1,
    "Remove changed the document without pushing history, so Ctrl+Z steps past it");
  a(r.of("clearPixSel").length === 0,
    "Remove dropped the selection — undoing it would leave nothing to act on");
  a(r.of("scheduleAutosave").length === 1, "a document change was not scheduled for autosave");
});

t("Remove with no selection changes nothing", () => {
  const r = verbWith({ which: "remove", pixSel: null });
  a(r.shape.imgMask === undefined, "Remove wrote a mask with nothing selected");
  a(r.of("pushHistory").length === 0, "history was pushed for a change that did not happen");
});

t("Remove on top of an existing mask keeps both removals", () => {
  /* The call site, not just the helper (rule 23): a build whose Remove passed
     `null` instead of `s.imgMask` into the combine would pass every helper
     test above and quietly undo the previous removal. */
  const A = mkMask((x, y) => x < 12);
  const first = M().imgMaskCombine(null, A, MW, MH);
  a(first && first.d, "no starting mask for the second removal");
  const B = mkMask((x, y) => y >= 22);
  const r = verbWith({ which: "remove", imgMask: first, mask: B });
  const px = fillPath(r.shape.imgMask.d, MW, MH, MW, MH);
  let back = 0; for (let i = 0; i < px.length; i++) if (A[i] && px[i]) back++;
  a(back === 0, `${back} pixels of the earlier removal came back — Remove ignored the mask already on the shape`);
});

t("Invert hands back the complement of the held mask", () => {
  const r = verbWith({ which: "invert" });
  const c = r.of("setPixSel");
  a(c.length === 1, `setPixSel was called ${c.length} times, wanted once`);
  const got = c[0].args[1];
  a(got && got.length === SEL.length, "Invert handed over a mask of the wrong size");
  let wrong = 0; for (let i = 0; i < got.length; i++) if (got[i] !== (SEL[i] ? 0 : 1)) wrong++;
  a(wrong === 0, `${wrong} of ${SEL.length} pixels were not flipped`);
  a(c[0].args[2] === MW && c[0].args[3] === MH,
    `the mask grid was handed over as ${c[0].args[2]}×${c[0].args[3]}, wanted ${MW}×${MH}`);
});

t("Invert is not an undo step and does not touch the document", () => {
  /* A selection is a thing you are HOLDING, not a thing the document contains
     — the rule slice 1 set and the reason Ctrl+Z after a selection does what
     it would have done anyway. */
  const r = verbWith({ which: "invert" });
  a(r.of("setPixSel").length === 1, "Invert did not run to completion, so an absent pushHistory proves nothing");
  a(r.of("pushHistory").length === 0, "inverting a selection pushed history");
  a(r.shape.imgMask === undefined, "Invert wrote to the document mask");
});

t("Invert twice returns the selection it started from", () => {
  const once = verbWith({ which: "invert" }).of("setPixSel")[0].args[1];
  const twice = verbWith({ which: "invert", mask: once }).of("setPixSel")[0].args[1];
  a(twice.length === SEL.length, "round trip changed the mask size");
  let wrong = 0; for (let i = 0; i < twice.length; i++) if (twice[i] !== SEL[i]) wrong++;
  a(wrong === 0, `${wrong} pixels differ after inverting twice`);
});

t("Remove refuses a selection held on another page", () => {
  /* Shape ids are PER PAGE — `addPage` starts every page at nextId 1 — so
     `byId` on the wrong page hands back a DIFFERENT shape wearing the same id
     (rule 31). Without the guard, a selection made on page 1 writes its mask
     onto an unrelated image on page 2 and the ants are not even on screen to
     say so. */
  const r = verbWith({ which: "remove", page: 1 });
  a(r.shape.imgMask === undefined, "Remove wrote a mask from a selection belonging to another page");
  a(r.of("pushHistory").length === 0, "history was pushed for a cross-page write that should not happen");
});

/* ---------------- the menu that reaches them ---------------- */

/* Bounded to the context-menu builder's own text, never `/A.*?B/s` over the
   file (rule 32), and comments stripped before matching (rule 29). */
const CTX = (() => {
  const i = pro.indexOf('ctxMenu.innerHTML = html;');
  const j = pro.lastIndexOf('ctxAt = toWorld(e);', i);
  if (i < 0 || j < 0) return "";
  return pro.slice(j, i).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
})();

t("the verbs are offered only while that image holds the selection", () => {
  a(CTX.length > 400, `the context-menu builder was not found (${CTX.length} chars lifted)`);
  a(/data-cx="pxremove"/.test(CTX) && /data-cx="pxinvert"/.test(CTX),
    "the context menu offers neither Remove nor Invert");
  /* Both must sit inside the same guard the Deselect entry uses, and that
     guard has to include the PAGE — an entry offered for a selection held on
     another page acts on whatever shape shares its id there. */
  const guard = /\(pixSel && ([^?]*)\?/.exec(CTX);
  a(guard, "the selection-only entries are not behind a pixSel guard");
  a(/pixSel\.page/.test(guard[1]),
    `the guard does not consult the page: ${guard[1].trim()}`);
  a(/pixSel\.shapeId === s\.id/.test(guard[1]),
    `the guard does not check the selection is on THIS shape: ${guard[1].trim()}`);
});

t("the mask entries are offered by the mask, not by the selection", () => {
  /* Remove consumes the selection, so entries gated on `pixSel` would vanish
     the moment there was a mask to undo — leaving no way back but Ctrl+Z. */
  a(/data-cx="maskrestore"/.test(CTX) && /data-cx="maskflatten"/.test(CTX),
    "the context menu offers no way to restore or flatten a mask");
  const m = /\(s\.imgMask \?([\s\S]*?): ""\)/.exec(CTX);
  a(m, "the mask entries are not gated on s.imgMask");
  a(/maskrestore/.test(m[1]) && /maskflatten/.test(m[1]),
    "the mask entries sit outside the s.imgMask guard");
  a(!/pixSel/.test(m[1]), "the mask entries are also gated on there being a selection");
});

t("every context-menu action the image block offers has a handler", () => {
  /* A `data-cx` with no branch is a menu entry that silently does nothing —
     and the dispatcher is a chain of ifs above a switch, so a missing one does
     not throw. */
  const acts = [...CTX.matchAll(/data-cx="([a-z]+)"/g)].map(m => m[1]);
  a(acts.length > 10, `only ${acts.length} actions found, so this proves little`);
  const disp = pro.slice(pro.indexOf('ctxMenu.addEventListener("click"'));
  const missing = [...new Set(acts)].filter(k =>
    !new RegExp(`act === "${k}"`).test(disp) && !new RegExp(`case "${k}"`).test(disp));
  a(missing.length === 0, `no handler for: ${missing.join(", ")}`);
});

/* ---------------- Flatten ---------------- */

/* Async, and the pixels it composes cannot be checked here: Path2D, drawImage
   and toDataURL are browser APIs. What IS checkable is the ORDER and the
   document change — that the mask is filled under destination-in, scaled to
   the canvas, and that the shape comes back with new pixels and no mask. */
async function flattenWith(o){
  const ops = [], calls = [];
  const rec = n => (...args) => { calls.push({ name: n, args }); };
  const shape = { id: 4, type: "image", href: "ORIGINAL-PIXELS", w: 200, h: 100,
                  imgMask: o.imgMask === undefined ? HAND : o.imgMask };
  const ctx = {
    globalCompositeOperation: "source-over", fillStyle: "",
    drawImage: () => ops.push(["drawImage"]),
    scale: (x, y) => ops.push(["scale", x, y]),
    fill: pth => ops.push(["fill", pth.d, ctx.globalCompositeOperation]),
  };
  const cv = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "FLATTENED-PNG" };
  const fn = new Function(
    "Image", "document", "Path2D", "toast", "pushHistory", "renderAll",
    "renderFormat", "scheduleAutosave",
    grab("imgMaskFlatten") + "\nreturn imgMaskFlatten;"
  )(
    function(){ const im = { naturalWidth: 640, naturalHeight: 480 };
      Object.defineProperty(im, "src", { set(){ setTimeout(() => o.broken ? im.onerror() : im.onload(), 0); } });
      return im; },
    { createElement: () => cv },
    function(d){ this.d = d; },
    rec("toast"), rec("pushHistory"), rec("renderAll"), rec("renderFormat"), rec("scheduleAutosave")
  );
  await fn(shape);
  return { ops, calls, shape, cv, of: n => calls.filter(c => c.name === n) };
}

const asyncTests = [];
const ta = (n, fn) => asyncTests.push([n, fn]);

ta("Flatten bakes the mask into the pixels and drops it", async () => {
  const r = await flattenWith({});
  a(r.shape.href === "FLATTENED-PNG", `Flatten left href as ${r.shape.href}`);
  a(!r.shape.imgMask, "the mask is still on the shape, so the pixels would be masked twice");
  a(r.of("pushHistory").length === 1, "a one-way step was not pushed to history");
});

ta("Flatten composes the mask as a cut-out, at the canvas's own size", () => flattenWith({}).then(r => {
  const fill = r.ops.find(o => o[0] === "fill");
  a(fill, "the mask path was never filled onto the canvas");
  a(fill[1] === HAND.d, "a path other than the stored mask was filled");
  a(fill[2] === "destination-in",
    `the mask was filled under ${fill[2]} — anything but destination-in paints the mask instead of cutting with it`);
  const scale = r.ops.find(o => o[0] === "scale");
  a(scale, "the 0..1 path was filled with no scale, so the mask is a one-unit speck");
  a(scale[1] === r.cv.width && scale[2] === r.cv.height,
    `filled at scale ${scale[1]},${scale[2]} but the canvas is ${r.cv.width}x${r.cv.height}`);
  /* EXISTENCE: the canvas has to be the IMAGE's own resolution, not the
     shape's box, or flattening quietly downsamples the picture to 200x100. */
  a(r.cv.width === 640 && r.cv.height === 480,
    `the canvas is ${r.cv.width}x${r.cv.height}, not the decoded image's 640x480`);
}));

ta("Flatten on an image that cannot be decoded changes nothing", async () => {
  const r = await flattenWith({ broken: true });
  a(r.shape.href === "ORIGINAL-PIXELS", "the pixels were replaced from a failed decode");
  a(r.shape.imgMask, "the mask was dropped even though nothing was baked");
  a(r.of("pushHistory").length === 0, "history was pushed for a flatten that did not happen");
});

ta("Flatten with no mask changes nothing", async () => {
  const r = await flattenWith({ imgMask: null });
  a(r.shape.href === "ORIGINAL-PIXELS", "the pixels were rewritten with no mask to bake");
  a(r.of("pushHistory").length === 0, "history was pushed for a no-op");
});

for (const [n, fn] of asyncTests){
  try { await fn(); console.log("PASS", n); p++; }
  catch (e){ console.log("FAIL", n, "->", e.message); f++; }
}

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

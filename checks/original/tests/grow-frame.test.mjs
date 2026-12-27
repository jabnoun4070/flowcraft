/* Expand/Contract is clipped by the image frame — BACKLOG item 2, N+49.
 *
 * THE REPORT. A subject whose limbs run to the edge: expanding cuts the
 * corners flat instead of growing outward. `growMask` works on the W x H
 * grid, which IS the image bounds, so the expansion has nowhere to go.
 *
 * THE DECISION, already made in BACKLOG and implemented here unchanged:
 * the two callers want OPPOSITE answers.
 *   - the TRACER pads its grid, because a Filled shape or an Outline is a
 *     shape and not a crop, and should be free to spill past the picture.
 *   - `pixSelGrow` clamps, because a pixel SELECTION has no pixels out
 *     there to select, and a mask reaching outside the image would break
 *     `maskBBox`, `cropToMask` and the 0..1 normalisation of `imgMask`.
 * One change for both would be wrong, and a test that only checked "the
 * expansion escapes" would pass a build that had broken the selection.
 *
 * WHAT THIS CANNOT COVER: whether a spilled shape lands where the user
 * expects it on canvas. The path is checked to come back in IMAGE
 * coordinates; where the placement code then puts it is `vecPlacement`'s.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext(readFileSync(new URL(process.env.FC_VEC || "../flowcraft-vectorize.js", import.meta.url), "utf8"), sandbox);
const V = sandbox.FCVectorize;
const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

/* A disc centred ON the left frame, so half of it is cropped away and the cut
   edge is exactly the case that was reported. */
const W = 200, H = 200, R = 60;
function discImage(){
  const data = new Uint8ClampedArray(W*H*4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const on = x*x + (y-100)**2 < R*R, q = (y*W+x)*4;
    data[q] = data[q+1] = data[q+2] = on ? 20 : 240; data[q+3] = 255;
  }
  return { data, width: W, height: H };
}
const xsOf = d => (d.match(/-?[\d.]+/g) || []).map(Number).filter((_, i) => i % 2 === 0);
/* The threshold is STATED. With maskOf's defaults this fixture masks all
   40000 pixels — the whole image — and every assertion below passes for the
   wrong reason: the "disc" reaches x=0 because the frame does, and grows past
   it because everything does. Caught by the one assertion that compared a
   grown mask against an ungrown one. */
const OPTS = { source: "luma", threshold: 0.5, smooth: false, minArea: 0 };
/* The bounding box of a path, so a pad that is short on one side shows up. */
const box = d => {
  const v = (d.match(/-?[\d.]+/g) || []).map(Number);
  const xs = v.filter((_, i) => i % 2 === 0), ys = v.filter((_, i) => i % 2 === 1);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

t("the fixture is a disc the frame really does cut", () => {
  const r = V.maskTrace(discImage(), { ...OPTS, grow: 0 });
  a(r && r.d, "the fixture traced to nothing");
  const xs = xsOf(r.d);
  a(Math.min(...xs) === 0, `the untouched trace starts at x=${Math.min(...xs)}, so nothing is being cut`);
  a(Math.max(...xs) > 50, "the fixture has no width to speak of");
  /* And it must be cut, not merely touching: a real chord of pixels sits in
     column 0, or growing has nothing to escape from. */
  let col0 = 0;
  for (let y = 0; y < H; y++) if (r.mask[y*r.width]) col0++;
  a(col0 > 50, `only ${col0} rows touch the frame — the disc is not cropped`);
  /* And it must be a DISC, not the whole image: roughly half of pi*R*R. */
  let on = 0; for (let i = 0; i < r.mask.length; i++) on += r.mask[i];
  a(on > 4000 && on < 8000, `the fixture masks ${on} pixels — expected a half-disc of about 5655`);
});

t("expanding escapes the frame, by exactly the amount asked for", () => {
  /* The measurement recorded in BACKLOG: reaching x = -6, -12, -20. */
  for (const g of [6, 12, 20]){
    const r = V.maskTrace(discImage(), { ...OPTS, grow: g });
    const left = Math.min(...xsOf(r.d));
    a(Math.abs(left + g) < 0.51, `grow ${g} reached x=${left}, expected about ${-g}`);
  }
});

t("expanding still grows the OTHER edges, so nothing is traded for the fix", () => {
  /* Padding only the grid could be made to pass the test above while the
     expansion stopped working anywhere else. */
  const base = Math.max(...xsOf(V.maskTrace(discImage(), { ...OPTS, grow: 0 }).d));
  for (const g of [6, 20]){
    const right = Math.max(...xsOf(V.maskTrace(discImage(), { ...OPTS, grow: g }).d));
    a(right > base + g*0.7, `grow ${g} moved the free edge from ${base} to ${right}`);
  }
});

t("CONTRACTING is not padded — there is nothing to escape into", () => {
  /* A negative grow pulls inward and needs no room. Padding it would move the
     result by the pad offset for no reason. */
  const r = V.maskTrace(discImage(), { ...OPTS, grow: -8 });
  a(r.width === W && r.height === H, `contracting padded the grid to ${r.width}x${r.height}`);
  a(!r.padOff, `contracting reported a pad offset of ${r.padOff}`);
  const left = Math.min(...xsOf(r.d));
  a(left >= 0, `contracting reached x=${left}, outside the image`);
});

t("a grow of zero changes neither the grid nor the path", () => {
  const z = V.maskTrace(discImage(), { ...OPTS, grow: 0 });
  const n = V.maskTrace(discImage(), { ...OPTS });
  a(z.width === W && z.height === H, `grow 0 padded the grid to ${z.width}x${z.height}`);
  a(z.d === n.d, "grow 0 and no grow at all gave different paths");
});

t("the padded grid is reported, so a caller can still read the mask", () => {
  /* `maskTrace` hands its mask over for callers that turn a trace into a
     selection. If the grid grew, they need to know its size AND the offset,
     or they will read it as though it were the image. */
  /* The mask is cropped back to the IMAGE grid even when the path spilled,
     because the only thing that consumes it is a caller building a pixel
     SELECTION, and a selection cannot reach outside the image. So: the path
     spills, the mask clamps, and both halves of the backlog decision are
     satisfied inside maskTrace rather than left to the caller. */
  const r = V.maskTrace(discImage(), { ...OPTS, grow: 10 });
  a(r.width === W && r.height === H, `the grid was reported as ${r.width}x${r.height}, expected the image's`);
  a(r.mask.length === W * H, "the mask does not match the image grid");
  a(r.padOff === 10, `padOff reported as ${r.padOff}, expected 10`);
  /* And the mask really is the grown one, clamped — not the ungrown one. */
  const g0 = V.maskTrace(discImage(), { ...OPTS, grow: 0 });
  let on = 0, on0 = 0;
  for (let i = 0; i < r.mask.length; i++){ on += r.mask[i]; on0 += g0.mask[i]; }
  a(on > on0 * 1.2, `the grown mask covers ${on} against ${on0} ungrown — it was not grown`);
});

t("shiftPathD moves coordinates in pairs and refuses what it cannot handle", () => {
  /* The path is emitted on the padded grid and shifted back into image
     coordinates. A naive number-replacer would corrupt an `A` command, whose
     first five operands are not coordinates — so it refuses rather than
     silently mangling one. */
  a(typeof V.shiftPathD === "function", "shiftPathD is not exported by this build");
  a(V.shiftPathD("M10,20 L30,40 Z", -5, -5) === "M5,15 L25,35 Z",
    `got ${V.shiftPathD("M10,20 L30,40 Z", -5, -5)}`);
  a(V.shiftPathD("M10,20 C1,2 3,4 5,6 Z", -1, -2) === "M9,18 C0,0 2,2 4,4 Z",
    `got ${V.shiftPathD("M10,20 C1,2 3,4 5,6 Z", -1, -2)}`);
  a(V.shiftPathD("M10,20 Z", 0, 0) === "M10,20 Z", "a zero shift rewrote the path");
  let threw = false;
  try { V.shiftPathD("M0,0 A5,5 0 0 1 10,10", -1, -1); } catch (e){ threw = true; }
  a(threw, "shiftPathD accepted an arc, whose operands are not all coordinates");
});

t("pixSelGrow CLAMPS — it does not get the tracer's padding", () => {
  /* The other half of the decision, and the half a careless fix would break.
     A selection is stored on the image's own grid and every consumer assumes
     that; growing it must not change the grid. Checked by reading the call,
     because running it needs the whole selection stack — and paired with the
     assertions above, which prove the tracer DOES pad, so this is not just
     "neither of them pads". */
  const i = pro.indexOf("function pixSelGrow(");
  a(i > 0, "pixSelGrow is not in this build");
  const body = pro.slice(i, pro.indexOf("\n}", i));
  a(/growMask\(pixSel\.mask, pixSel\.mw, pixSel\.mh, n\)/.test(body),
    "pixSelGrow no longer grows on the selection's own grid");
  a(/setPixSel\(s, out, pixSel\.mw, pixSel\.mh/.test(body),
    "pixSelGrow stores the result on a different grid than it started with");
  a(!/pad/i.test(body), "pixSelGrow has grown padding, which would break maskBBox and cropToMask");
});

/* A bar spanning the FULL width, so growing it must escape left AND right.
   The cropped disc escapes only on the left, which makes a pad of g
   indistinguishable from a pad of g*2 — measured, byte-identical output. A
   fixture that cannot vary the property under test proves nothing (rule 18). */
function barImage(){
  const data = new Uint8ClampedArray(W*H*4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const on = y > 80 && y < 120, q = (y*W+x)*4;
    data[q] = data[q+1] = data[q+2] = on ? 20 : 240; data[q+3] = 255;
  }
  return { data, width: W, height: H };
}

t("the bar fixture touches BOTH side frames", () => {
  const b = box(V.maskTrace(barImage(), { ...OPTS, grow: 0 }).d);
  a(b.x0 === 0, `the bar starts at x=${b.x0}, not against the left frame`);
  a(b.x1 === W, `the bar ends at x=${b.x1}, not against the right frame`);
});

t("the pad is the FULL expansion on every side, not half of it", () => {
  /* A pad of g rather than g*2 leaves the grid one side short: the shape
     escapes on the left and is clipped on the right, which reads as "it
     works" until you look at the far edge. Checked against the ungrown
     bounding box on all four sides. */
  const b = box(V.maskTrace(barImage(), { ...OPTS, grow: 0 }).d);
  for (const g of [6, 20]){
    const q = box(V.maskTrace(barImage(), { ...OPTS, grow: g }).d);
    a(Math.abs(q.x0 - (b.x0 - g)) < 1.5, `grow ${g}: left went to ${q.x0}, expected ${b.x0 - g}`);
    a(Math.abs(q.x1 - (b.x1 + g)) < 1.5, `grow ${g}: right went to ${q.x1}, expected ${b.x1 + g}`);
    a(Math.abs(q.y0 - (b.y0 - g)) < 1.5, `grow ${g}: top went to ${q.y0}, expected ${b.y0 - g}`);
    a(Math.abs(q.y1 - (b.y1 + g)) < 1.5, `grow ${g}: bottom went to ${q.y1}, expected ${b.y1 + g}`);
  }
});

t("the cropped mask is aligned to the image, not shifted by the pad", () => {
  /* Cropping from the wrong origin gives a mask that is the right SIZE and
     the wrong PLACE — which nothing else here would notice, because every
     other assertion is about the path. Compared against the ungrown mask:
     a grown mask must CONTAIN it. */
  const g0 = V.maskTrace(discImage(), { ...OPTS, grow: 0 });
  const g8 = V.maskTrace(discImage(), { ...OPTS, grow: 8 });
  a(g8.mask.length === g0.mask.length, "the grids disagree");
  let missing = 0, extra = 0;
  for (let i = 0; i < g0.mask.length; i++){
    if (g0.mask[i] && !g8.mask[i]) missing++;
    if (!g0.mask[i] && g8.mask[i]) extra++;
  }
  a(missing === 0, `${missing} pixels of the ungrown mask are absent from the grown one — it is shifted`);
  a(extra > 500, `the grown mask only added ${extra} pixels`);
});

t("coverage is measured against the IMAGE, not the padded grid", () => {
  /* `coverage` is a fraction the dialog shows. Left measured against the
     padded grid it silently understates every expansion. */
  const r = V.maskTrace(discImage(), { ...OPTS, grow: 12 });
  let on = 0; for (let i = 0; i < r.mask.length; i++) on += r.mask[i];
  a(Math.abs(r.coverage - on / (W * H)) < 1e-6,
    `coverage ${r.coverage} does not match ${on}/${W*H} = ${(on/(W*H)).toFixed(4)}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

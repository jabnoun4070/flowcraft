/* Photo adjustments: the pure pixel engine (tone/colour/filters/effects) plus
   the image-editor Adjust panel + clone-stamp wiring. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const require = createRequire(import.meta.url);
require("../flowcraft-adjust.js");
const A = globalThis.FCAdjust;
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

const mk = (r, g, b, w = 4, h = 4) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; }
  return { data: d, width: w, height: h };
};
const px = (img, i = 0) => [img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]];
const spread = arr => Math.max(...arr) - Math.min(...arr);

/* ---------- tone / colour ---------- */

t("brightness raises and lowers values", () => {
  a(px(A.apply(mk(100, 100, 100), { brightness: 40 }))[0] > 100, "up failed");
  a(px(A.apply(mk(100, 100, 100), { brightness: -40 }))[0] < 100, "down failed");
});

t("contrast pushes away from mid-grey", () => {
  a(px(A.apply(mk(200, 200, 200), { contrast: 50 }))[0] > 200, "bright side");
  a(px(A.apply(mk(60, 60, 60), { contrast: 50 }))[0] < 60, "dark side");
});

t("grayscale equalises the channels", () => {
  const r = px(A.apply(mk(200, 50, 10), { grayscale: true }));
  a(r[0] === r[1] && r[1] === r[2], "channels not equal");
});

t("invert flips every channel", () => {
  const r = px(A.apply(mk(10, 20, 30), { invert: true }));
  a(r[0] === 245 && r[1] === 235 && r[2] === 225, "wrong inverse");
});

t("temperature warms (red up, blue down)", () => {
  const r = px(A.apply(mk(120, 120, 120), { temperature: 50 }));
  a(r[0] > 120 && r[2] < 120, "not warmed");
});

t("saturation widens channel spread; threshold binarises", () => {
  const base = mk(180, 120, 90);
  a(spread(px(A.apply(base, { saturation: 60 }))) > spread(px(base)), "no sat change");
  a(px(A.apply(mk(200, 200, 200), { threshold: 128 }))[0] === 255, "hi not white");
  a(px(A.apply(mk(50, 50, 50), { threshold: 128 }))[0] === 0, "lo not black");
});

t("posterize snaps to level boundaries; alpha preserved", () => {
  const r = A.apply(mk(130, 130, 130), { posterize: 2 });
  a(px(r)[0] === 0 || px(r)[0] === 255, "not posterized");
  a(r.data[3] === 255, "alpha changed");
});

/* ---------- effects ---------- */

t("blur smooths a checkerboard toward mid values", () => {
  const W = 8, H = 8, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const on = (x + y) % 2; d[i] = d[i + 1] = d[i + 2] = on ? 255 : 0; d[i + 3] = 255; }
  const bl = A.blur({ data: d, width: W, height: H }, 2, 3);
  let mid = false; for (let i = 0; i < bl.data.length; i += 4) if (bl.data[i] > 40 && bl.data[i] < 215) { mid = true; break; }
  a(mid, "no smoothing"); a(bl.data[3] === 255, "alpha lost");
});

t("vignette darkens corners more than centre", () => {
  const dd = new Uint8ClampedArray(20 * 20 * 4).fill(200);
  for (let i = 3; i < dd.length; i += 4) dd[i] = 255;
  const vg = A.vignette({ data: dd, width: 20, height: 20 }, 60, 40);
  a(vg.data[0] < vg.data[(10 * 20 + 10) * 4], "corner not darker");
});

t("grain perturbs pixels within range; sharpen stays valid", () => {
  const dd = new Uint8ClampedArray(12 * 12 * 4).fill(180);
  for (let i = 3; i < dd.length; i += 4) dd[i] = 255;
  const img = { data: dd, width: 12, height: 12 };
  const gr = A.grain(img, 40, 7);
  let changed = 0; for (let i = 0; i < gr.data.length; i += 4) if (gr.data[i] !== 180) changed++;
  a(changed > 0 && gr.data.every(v => v >= 0 && v <= 255), "grain bad");
  a(A.sharpen(img, 80, 1).data.every(v => v >= 0 && v <= 255), "sharpen out of range");
});

/* ---------- histogram / auto ---------- */

t("histogram counts every opaque pixel", () => {
  const dd = new Uint8ClampedArray(20 * 20 * 4).fill(200);
  for (let i = 3; i < dd.length; i += 4) dd[i] = 255;
  const h = A.histogram({ data: dd, width: 20, height: 20 });
  let sum = 0; for (let i = 0; i < 256; i++) sum += h.l[i];
  a(sum === 400 && h.l[200] === 400, "histogram wrong");
});

t("auto-levels finds an inset black/white point on a low-contrast image", () => {
  const dd = new Uint8ClampedArray(10 * 10 * 4);
  for (let i = 0; i < 100; i++) { const v = 100 + (i % 20); dd[i * 4] = dd[i * 4 + 1] = dd[i * 4 + 2] = v; dd[i * 4 + 3] = 255; }
  const al = A.autoLevels({ data: dd, width: 10, height: 10 });
  a(al.black > 0 && al.white < 255, "range not stretched");
});

/* ---------- presets ---------- */

t("presets return distinct fresh objects", () => {
  a(A.preset("bw").grayscale === true, "bw not grayscale");
  a(A.preset("warm").temperature > 0, "warm not warm");
  a(A.preset("cool").temperature < 0, "cool not cool");
  a(A.preset("bw") !== A.preset("bw"), "not a fresh copy");
});

/* ---------- curves + gradient map ---------- */

t("splineLUT: identity diagonal is ~identity with exact endpoints", () => {
  const lut = A.splineLUT([{ x: 0, y: 0 }, { x: 128, y: 128 }, { x: 255, y: 255 }]);
  a(lut[0] === 0 && lut[255] === 255, "endpoints not exact");
  let ident = true; for (let i = 0; i < 256; i++) if (Math.abs(lut[i] - i) > 1) ident = false;
  a(ident, "not ~identity");
});

t("splineLUT: a lifted midpoint brightens mids and stays monotonic", () => {
  const lut = A.splineLUT([{ x: 0, y: 0 }, { x: 128, y: 190 }, { x: 255, y: 255 }]);
  a(lut[128] > 150 && lut[0] === 0 && lut[255] === 255, "mid not lifted");
  let mono = true; for (let i = 1; i < 256; i++) if (lut[i] < lut[i - 1] - 0.5) mono = false;
  a(mono, "curve overshoots / non-monotonic");
});

t("master curve and per-channel curves apply correctly", () => {
  const master = A.apply(mk(128, 128, 128), { curve: A.splineLUT([{ x: 0, y: 0 }, { x: 128, y: 200 }, { x: 255, y: 255 }]) });
  a(px(master)[0] > 150, "master curve didn't brighten mids");
  const onlyR = A.apply(mk(100, 100, 100), { curveR: A.splineLUT([{ x: 0, y: 40 }, { x: 255, y: 255 }]) });
  a(px(onlyR)[0] > px(onlyR)[1] && px(onlyR)[1] === 100, "per-channel R curve leaked to other channels");
});

t("gradientMapLUT maps luminance endpoints to the gradient stops", () => {
  const gm = A.gradientMapLUT([{ pos: 0, color: [10, 20, 30] }, { pos: 1, color: [240, 230, 220] }]);
  const black = A.apply(mk(0, 0, 0), { gradientMap: { lut: gm, amount: 100 } });
  const white = A.apply(mk(255, 255, 255), { gradientMap: { lut: gm, amount: 100 } });
  a(Math.abs(px(black)[0] - 10) < 3 && Math.abs(px(black)[2] - 30) < 3, "black not mapped to low stop");
  a(Math.abs(px(white)[0] - 240) < 3, "white not mapped to high stop");
});

t("gradient map amount blends toward the mapped colour", () => {
  const gm = A.gradientMapLUT([{ pos: 0, color: [10, 20, 30] }, { pos: 1, color: [240, 230, 220] }]);
  const half = A.apply(mk(0, 0, 0), { gradientMap: { lut: gm, amount: 50 } });
  a(px(half)[0] > 2 && px(half)[0] < 8, "amount 50 didn't blend halfway");
});

t("gradient presets exist and are usable", () => {
  a(Array.isArray(A.GRADIENTS.fire) && A.GRADIENTS.fire.length >= 2, "fire preset missing");
  const gm = A.gradientMapLUT(A.GRADIENTS.cyanorange);
  a(gm.r.length === 256 && gm.g.length === 256 && gm.b.length === 256, "preset LUT malformed");
});

t("the inlined engine exposes curves + gradient map (works from file://)", () => {
  a(/function splineLUT\(points\)/.test(poster), "splineLUT not inlined");
  a(/function gradientMapLUT\(stops\)/.test(poster), "gradientMapLUT not inlined");
  a(/const GRADIENTS = \{/.test(poster), "GRADIENTS not inlined");
});

t("the Adjust panel wires a Curves editor and gradient-map presets", () => {
  a(/id="iedCurve"/.test(poster) && /data-cchan="rgb"/.test(poster), "no curve editor / channel buttons");
  a(/function iedDrawCurve\(\)/.test(poster) && /FCAdjust\.splineLUT\(iedCurvePts\(\)\)/.test(poster), "curve editor not drawing spline");
  a(/id="iedGradPresets"/.test(poster) && /data-fx="gradamt"/.test(poster), "no gradient presets / amount");
  a(/p\.curve\s*=\s*FCAdjust\.splineLUT/.test(poster) && /p\.gradientMap = \{ lut: FCAdjust\.gradientMapLUT/.test(poster), "params don't include curves/gradient map");
});

t("the base adjust engine is inlined into Poster", () => {
  a(/const FCAdjust = \{/.test(poster), "FCAdjust not inlined");
  a(/function toneLUT\(p\)/.test(poster), "engine body not inlined");
});

t("the image editor has an Adjust panel with sliders + presets + histogram", () => {
  a(/id="iedAdjBox"/.test(poster), "no adjust box");
  a(/data-adj="brightness"/.test(poster) && /data-adj="saturation"/.test(poster), "missing sliders");
  a(/id="iedPresets"/.test(poster) && /id="iedHist"/.test(poster), "missing presets/histogram");
  a(/id="iedAuto"/.test(poster) && /id="iedAdjApply"/.test(poster), "missing auto/apply");
});

t("live preview uses a cached base and re-bakes on apply", () => {
  a(/function iedAdjPreview\(\)/.test(poster), "no preview fn");
  a(/iedAdj\.base = null;\s*\/\/ bake/.test(poster) || /iedAdj\.base = null;/.test(poster), "apply doesn't re-bake base");
});

t("clone stamp tool exists with Alt-set-source + aligned offset", () => {
  a(/data-tool="clone"/.test(poster), "no clone button");
  a(/"blur","sharpen","smudge","dodge","burn","pixelate","clone"/.test(poster), "clone not an effect tool");
  a(/ied\.cloneSrc = \{ x:p\.x, y:p\.y \}/.test(poster), "no source set on alt-click");
  a(/tool==="clone"/.test(poster), "no clone stamp copy");
});

t("the adjust sliders live INSIDE #iedAdjBox (queries must resolve)", () => {
  // Regression: the tab reorg once left #iedAdjBox empty while the sliders sat in
  // a sibling, so every `#iedAdjBox [data-adj]` query matched nothing and the
  // whole Adjust panel was silently dead.
  const m = poster.match(/id="iedAdjBox"[^>]*>([\s\S]*?)<div class="ied-stagewrap"/);
  a(m, "iedAdjBox container not found");
  const inner = m[1];
  const adjCount = (inner.match(/data-adj=/g) || []).length;
  const fxCount = (inner.match(/data-fx=/g) || []).length;
  a(adjCount >= 10, `expected the adjust sliders inside #iedAdjBox, found ${adjCount}`);
  a(fxCount >= 4, `expected the fx sliders inside #iedAdjBox, found ${fxCount}`);
  a(/id="iedCurve"/.test(inner) && /id="iedGradPresets"/.test(inner), "curves/gradient not inside iedAdjBox");
});

t("leaving the Adjust tab reverts an un-applied preview", () => {
  a(/cur === "adjust" && sec !== "adjust" && iedAdj\.base/.test(poster), "no revert-on-leave for adjust preview");
});

t("temperature/tint presets don't black out (fractional LUT index bug)", () => {
  // Regression: temperature made channels fractional, and lut[fractional] returns
  // undefined → 0 → a black frame. Every warm/cool/cine/vintage preset must stay
  // colourful.
  const base = mk(150, 140, 130);
  for (const name of ["warm", "cool", "cinematic", "vintage"]) {
    const out = A.apply(base, A.preset(name));
    const [r, g, b] = px(out);
    a(r + g + b > 30, `${name} produced a near-black frame: ${r},${g},${b}`);
  }
  // and a bare temperature value must not zero the red/blue channels
  const t2 = px(A.apply(mk(150, 140, 130), { temperature: 28 }));
  a(t2[0] > 100 && t2[2] > 80, `temperature blacked channels: ${t2}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

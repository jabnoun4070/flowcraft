/* Background remover (B3.6).
 *
 * Every failure mode here produces a perfectly valid image — the wrong pixels
 * are simply transparent. So these read ALPHA at named coordinates rather than
 * counting anything, and each fixture is built so that a plausible-looking
 * wrong answer is measurably different from the right one.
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
new Function("window", readFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const V = win.FCVectorize;

/* ---------------- fixtures ---------------- */

const W = 200, H = 200;
/* Off-centre, and the "eye" is off-axis too: a fixture symmetric about the
   middle cannot see an error that is also symmetric. */
const CX = 94, CY = 106, R = 70;
function img(fn){
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const [r, g, b, al] = fn(x, y);
    const i = (y * W + x) * 4;
    data[i] = r; data[i+1] = g; data[i+2] = b; data[i+3] = al == null ? 255 : al;
  }
  return { data, width: W, height: H };
}
const dist = (x, y, cx, cy) => Math.hypot(x - cx, y - cy);

/* A red subject on a near-white backdrop, with a WHITE PATCH INSIDE it.
   That patch is the whole point: a plain colour key erases it too. */
const EYE_X = 72, EYE_Y = 82, EYE_R = 15;
const onWhite = img((x, y) => {
  if (dist(x, y, CX, CY) > R) return [250, 250, 250];
  return dist(x, y, EYE_X, EYE_Y) < EYE_R ? [252, 252, 252] : [200, 50, 50];
});
const alphaAt = (res, x, y) => res.data[(y * W + x) * 4 + 3];
const colorAt = (res, x, y) => [res.data[(y*W+x)*4], res.data[(y*W+x)*4+1], res.data[(y*W+x)*4+2]];

/* ---------------- the key ---------------- */

t("the background colour is found without a click", () => {
  /* Sampled from the BORDER only. Averaging the whole image would return a
     blend of subject and backdrop and key neither. */
  const k = V.edgeColor(onWhite);
  near(k[0], 250, 3, "auto key R"); near(k[1], 250, 3, "auto key G"); near(k[2], 250, 3, "auto key B");
});

t("a subject filling the middle does not outvote the border", () => {
  // most of this image is red; the border is still blue, and that is the key
  const big = img((x, y) => (x < 6 || y < 6 || x >= W-6 || y >= H-6) ? [40, 60, 220] : [200, 50, 50]);
  const k = V.edgeColor(big);
  a(k[2] > 150 && k[0] < 100, `keyed the subject instead of the border: rgb(${k.join(",")})`);
});

t("a noisy border out-votes a small patch of flat colour", () => {
  /* Colours are voted in QUANTISED buckets, not exact matches. On a real
     photograph a noisy backdrop takes hundreds of distinct exact values, so
     each one is a bucket of a few — and any small patch of perfectly flat
     colour along the edge wins instead.

     The earlier fixture used eleven discrete noise levels, which is still
     thousands of pixels per exact value, so it passed either way and proved
     nothing. This one is continuously noisy, with a flat green tab on the
     border as the distractor. */
    const rnd = (x, y) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return Math.round((v - Math.floor(v)) * 30) - 15; };
  const noisy = img((x, y) => {
    const onEdge = x < 6 || y < 6 || x >= W-6 || y >= H-6;
    if (!onEdge) return [30, 30, 30];
    if (y < 6 && x > 40 && x < 90) return [20, 180, 90];      // flat green tab
    const n = rnd(x, y);
    return [235 + n, 235 + n, 235 + n];
  });
  const k = V.edgeColor(noisy);
  a(k[0] > 200 && k[1] > 200 && k[2] > 200,
    `keyed the flat patch instead of the noisy backdrop: rgb(${k.join(",")})`);
});

/* ---------------- what actually gets removed ---------------- */

t("the background goes and the subject stays", () => {
  const res = V.removeBackground(onWhite, { tolerance: 0.12 });
  a(alphaAt(res, 2, 2) === 0, "the corner survived");
  a(alphaAt(res, W-3, H-3) === 0, "the far corner survived");
  a(alphaAt(res, CX, CY + 40) === 255, "the subject was removed");
  near(res.removed * 100, 100 - (Math.PI*R*R)/(W*H)*100, 2, "percentage removed");
});

t("a white patch INSIDE the subject survives — the reason this isn't a colour key", () => {
  /* The failure that makes a naive remover useless: keying white also punches
     out the white of an eye, a shirt, a page. Only background that REACHES THE
     FRAME is removed. */
  const res = V.removeBackground(onWhite, { tolerance: 0.12 });
  a(alphaAt(res, EYE_X, EYE_Y) === 255,
    "the white patch inside the subject was punched out along with the backdrop");
  // and it really is the same colour as the backdrop, or the fixture proves nothing
  const patch = colorAt({ data: onWhite.data }, EYE_X, EYE_Y);
  const back = colorAt({ data: onWhite.data }, 2, 2);
  a(Math.hypot(patch[0]-back[0], patch[1]-back[1], patch[2]-back[2]) < 6,
    `the fixture's patch is not close enough to the backdrop to test this: ${patch} vs ${back}`);
});

t("`everywhere` deliberately does punch it out", () => {
  const res = V.removeBackground(onWhite, { tolerance: 0.12, everywhere: true });
  a(alphaAt(res, EYE_X, EYE_Y) === 0, "everywhere mode left the interior patch alone");
  a(alphaAt(res, 2, 2) === 0, "everywhere mode missed the actual background");
  a(alphaAt(res, CX, CY + 40) === 255, "everywhere mode ate the subject");
});

t("tolerance moves the boundary, in the right direction", () => {
  // reaching a real 255: x alone tops out at 199, so nothing was ever within
  // tolerance of white and the tightest setting removed nothing for the wrong
  // reason
  const grad = img((x) => { const v = Math.round(x/(W-1)*255); return [v, v, v]; });
  const lo = V.removeBackground(grad, { key: [255,255,255], tolerance: 0.05 }).removed;
  const mid = V.removeBackground(grad, { key: [255,255,255], tolerance: 0.25 }).removed;
  const hi = V.removeBackground(grad, { key: [255,255,255], tolerance: 0.6 }).removed;
  a(lo < mid && mid < hi, `not monotonic: ${lo.toFixed(3)}, ${mid.toFixed(3)}, ${hi.toFixed(3)}`);
  a(lo > 0, "the tightest tolerance removed nothing at all");
});

t("an explicit key overrides the automatic one", () => {
  // key the SUBJECT instead, and the subject is what should go
  const res = V.removeBackground(onWhite, { key: [200, 50, 50], tolerance: 0.12, everywhere: true });
  a(alphaAt(res, CX, CY + 40) === 0, "the picked colour was ignored");
  a(alphaAt(res, 2, 2) === 255, "the backdrop was removed even though it wasn't keyed");
});

t("already-transparent pixels stay transparent", () => {
  const cut = img((x, y) => dist(x, y, CX, CY) < R ? [200, 50, 50, 255] : [0, 0, 0, 0]);
  const res = V.removeBackground(cut, { tolerance: 0.12 });
  a(alphaAt(res, 2, 2) === 0, "a transparent pixel came back opaque");
  a(alphaAt(res, CX, CY) === 255, "the subject of a cutout was removed");
});

t("background reaching the frame THROUGH a transparent margin still counts", () => {
  /* Why transparent pixels are seeded as background rather than merely left
     alone — and the previous test cannot see it, because a pixel that is
     already clear stays clear either way, so the alpha is identical.

     Here a white backdrop is boxed in by a transparent border. It only reaches
     the frame through that margin. If transparency is not part of the
     background, the white ring is judged as enclosed — an interior patch — and
     survives untouched. */
  const margin = 12;
  const boxed = img((x, y) => {
    if (x < margin || y < margin || x >= W - margin || y >= H - margin) return [0, 0, 0, 0];
    return dist(x, y, CX, CY) < R ? [200, 50, 50, 255] : [250, 250, 250, 255];
  });
  const res = V.removeBackground(boxed, { key: [250, 250, 250], tolerance: 0.12 });
  a(alphaAt(res, margin + 3, margin + 3) === 0,
    "the white backdrop was kept — it could only reach the frame through the transparent margin");
  a(alphaAt(res, CX, CY) === 255, "the subject was removed");
});

/* ---------------- the edge ---------------- */

t("feathering ramps the alpha inward instead of cutting it hard", () => {
  const hard = V.removeBackground(onWhite, { tolerance: 0.12, feather: 0 });
  const soft = V.removeBackground(onWhite, { tolerance: 0.12, feather: 5 });
  const row = res => Array.from({ length: 24 }, (_, k) => alphaAt(res, CX - R - 4 + k, CY));
  const h = row(hard), s = row(soft);
  a(h.every(v => v === 0 || v === 255), `a hard edge produced intermediate alpha: ${h.join(",")}`);
  const partial = s.filter(v => v > 0 && v < 255).length;
  a(partial >= 3, `feathering produced only ${partial} intermediate pixels: ${s.join(",")}`);
  // the ramp climbs INWARD, and the interior is still fully opaque
  a(alphaAt(soft, CX, CY + 40) === 255, "feathering reached the middle of the subject");
  for (let k = 1; k < s.length; k++) a(s[k] >= s[k-1] - 1, `the ramp goes backwards at ${k}: ${s.join(",")}`);
});

t("trimming the halo eats into the subject, not out of it", () => {
  const none = V.removeBackground(onWhite, { tolerance: 0.12, shrink: 0 });
  const trim = V.removeBackground(onWhite, { tolerance: 0.12, shrink: 4 });
  a(trim.removed > none.removed, "shrink removed no more than not shrinking");
  // measured as an effective radius: a pixel count hides an error that scales
  const rOf = res => { let n = 0;
    for (let i = 3; i < res.data.length; i += 4) if (res.data[i] > 128) n++;
    return Math.sqrt(n / Math.PI); };
  near(rOf(trim), rOf(none) - 4, 1.2, "radius after a 4px trim");
});

t("the source buffer is never written to", () => {
  /* It is read again on the next Preview. Writing through would key the second
     pass against an image that had already lost its background. */
  const before = Uint8ClampedArray.from(onWhite.data);
  const res = V.removeBackground(onWhite, { tolerance: 0.12, feather: 3 });
  a(onWhite.data.every((v, i) => v === before[i]), "removeBackground mutated its input");
  a(res.data !== onWhite.data, "it returned the same buffer it was given");
});

t("the colours under the removed pixels are left alone", () => {
  // only alpha changes; a remover that also zeroed RGB would show black
  // fringing the moment anything was feathered or composited
  const res = V.removeBackground(onWhite, { tolerance: 0.12 });
  const c = colorAt(res, 2, 2);
  a(c[0] > 200 && c[1] > 200, `the removed pixel's colour was zeroed too: rgb(${c.join(",")})`);
});

/* ---------------- the messages that keep it from reading as broken ---------------- */

const lift = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i >= 0, `${name} not found in the page`);
  for (let j = pro.indexOf("\n}", i); j > 0; j = pro.indexOf("\n}", j + 1)){
    const src = pro.slice(i, j + 2);
    try { new Function(src + `;return ${name};`); return src; } catch { /* keep walking */ }
  }
  throw new Error(`could not slice ${name}`);
};
const lazy = name => (...args) => new Function(lift(name) + `;return ${name};`)()(...args);
const bgrAdvice = lazy("bgrAdvice");

t("removing everything, or nothing, says which", () => {
  /* Both render as a plausible picture of failure — an empty frame, or the
     original untouched — and neither tells you which slider to move. */
  a(/lower the tolerance/i.test(bgrAdvice({ removed: 1 })), "removing the whole image gives no hint");
  a(/raise the tolerance/i.test(bgrAdvice({ removed: 0 })), "removing nothing gives no hint");
  const ok = bgrAdvice({ removed: 0.62 });
  a(/62%/.test(ok), `unhelpful summary: ${ok}`);
  a(!/tolerance/i.test(ok), "a normal result is described as a problem");
});

/* ---------------- page wiring ---------------- */

t("it is reachable from the panel and the context menu", () => {
  a(/data-bgr-open/.test(pro), "no button in the image panel");
  a(/\[data-bgr-open\][\s\S]{0,80}openBgRemove/.test(pro), "the panel button isn't wired");
  a(/data-cx="bgremove"/.test(pro), "no context menu entry");
  a(/act === "bgremove"[\s\S]{0,40}openBgRemove\(s\); return;/.test(pro),
    "the context menu action falls through into the switch instead of returning");
});

t("it REPLACES the image rather than stacking something over it", () => {
  /* A background still sitting underneath has not been removed. */
  const fn = lift("bgrApply");
  a(/s\.href = res\.href/.test(fn), "the image's own source is not replaced");
  a(/pushHistory\(\)/.test(fn), "the replacement can't be undone");
  a(!/addShape|state\.shapes\.splice/.test(fn), "it inserts a shape instead of replacing the image");
  a(/state\.shapes\.includes\(s\)/.test(fn),
    "a shape deleted while the dialog was open would be written to anyway");
});

t("the preview is composed onto a FRESH canvas", () => {
  const fn = lift("runBgRemove");
  a(/document\.createElement\("canvas"\)/.test(fn),
    "the result is written back onto the source canvas, so the next Preview keys against an image that already lost its background");
  a(/getImageData\(0, 0, cv\.width, cv\.height\)/.test(fn), "the source is not read at full size");
});

t("Escape and the modal guard know about it", () => {
  const top = pro.match(/function closeTopModal\(\)\{[\s\S]*?\n\}/)[0];
  a(/"bgr"/.test(top), "Escape can't close the dialog");
  a(/#bgrOverlay/.test(pro.match(/function modalKeyGuard\([\s\S]*?\n\}, true\);/)[0]),
    "the guard swallows keys aimed at the dialog's own sliders");
});

t("the preview sits on a checkerboard", () => {
  // "the background is gone" and "the background is white" look identical
  // against a white panel
  a(/#bgrPreview img\{background-image:/.test(pro),
    "there is nothing behind the preview, so a removed background is invisible");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Image analysis and the settings it suggests.
 *
 * Split in two on purpose, and tested that way:
 *   · `imageStats` MEASURES. Its outputs are objective and are checked against
 *     images generated with known properties — a four-colour flat logo really
 *     does have four colours, a transparent sticker really is 58% clear.
 *   · `suggestSettings` JUDGES. Its outputs are opinions, so what is pinned is
 *     the ORDERING and the reasoning — a photo gets more smoothing than flat
 *     art, a transparent image picks Alpha — rather than exact numbers, which
 *     are meant to be retuned without a test needing to be rewritten.
 *
 * Pinning exact slider values would make every future tuning pass a test
 * failure and would teach whoever hits it to edit the number until green,
 * which is how a suite starts certifying whatever the code happens to do.
 *
 * What this CANNOT cover, and the browser must: whether the suggested settings
 * actually LOOK better on a real photograph, which is the only thing that
 * matters and the one thing no fixture can say.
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
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

/* ---------------- fixtures with known properties ---------------- */

let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
function mk(W, H, fn){
  seed = 7;
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const i = (y * W + x) * 4, c = fn(x, y);
    d[i] = c[0]; d[i+1] = c[1]; d[i+2] = c[2]; d[i+3] = c.length > 3 ? c[3] : 255;
  }
  return { data: d, width: W, height: H };
}
const FLAT = () => mk(300, 300, (x, y) => {          // 4 colours, white border
  const r = Math.hypot(x - 150, y - 150);
  if (r < 60) return [230, 70, 60];
  if (r < 100) return [40, 60, 180];
  if (x > 240 && y > 240) return [250, 200, 40];
  return [255, 255, 255];
});
const PHOTO = () => mk(300, 300, (x, y) => {          // smooth, busy, no flat border
  const n = () => (rnd() - 0.5) * 22;
  return [120 + x * 0.35 + n(), 90 + y * 0.4 + n(), 200 - x * 0.2 + n()];
});
const STICKER = () => mk(300, 300, (x, y) =>          // transparent surround
  Math.hypot(x - 150, y - 150) < 110 ? [40, 40, 50, 255] : [0, 0, 0, 0]);
const NOISY = () => mk(300, 300, () => rnd() < 0.12 ? [0, 0, 0] : [250, 250, 250]);
/* Anti-aliased flat art. Real logos have soft edges, and every soft edge mints
   a swarm of one-pixel colour buckets — the thing the "count colours, not
   pixel values" floor exists for. The hard-edged fixture above cannot see it,
   because it has no blended pixels at all. */
const AA_FLAT = () => mk(300, 300, (x, y) => {
  const r = Math.hypot(x - 150, y - 150);
  const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
  const red = [230, 70, 60], blue = [40, 60, 180], white = [255, 255, 255];
  if (r < 58) return red;
  if (r < 62) return mix(red, blue, (r - 58) / 4);
  if (r < 98) return blue;
  if (r < 102) return mix(blue, white, (r - 98) / 4);
  return white;
});
/* A flat background that is NOT white, so "keyed the background" can be told
   apart from "returned a constant". */
const GREENBG = () => mk(300, 300, (x, y) =>
  Math.hypot(x - 150, y - 150) < 90 ? [40, 40, 45] : [46, 168, 92]);
/* Transparent AND white-bordered at once: the only shape that can tell
   "offer to drop white" from "offer it only when alpha is not already doing
   that job". */
const CLEAR_AND_WHITE = () => mk(300, 300, (x, y) => {
  if (x > 250 && y > 250) return [0, 0, 0, 0];
  return Math.hypot(x - 140, y - 140) < 70 ? [30, 30, 40, 255] : [255, 255, 255, 255];
});
const STRIPES = dir => mk(300, 300, (x, y) =>
  ((dir === "h" ? y : x) % 40 < 4) ? [10, 10, 10] : [255, 255, 255]);

const STUDIO = () => mk(300, 300, (x, y) => {         // photo subject, flat backdrop
  if (Math.hypot(x - 150, y - 160) > 110) return [244, 244, 246];
  return [150 + (rnd() - 0.5) * 40, 100 + y * 0.2 + (rnd() - 0.5) * 40, 80 + (rnd() - 0.5) * 40];
});

/* ---------------- 1. the measurements ---------------- */

t("distinct colours counts colours, not pixel values", () => {
  /* Every photograph has thousands of one-pixel buckets and not one of them is
     a colour anyone would name, so buckets under a fiftieth of a percent are
     not counted. A count that included them would be "millions" for every
     photo and useless to everything downstream. */
  a(V.imageStats(FLAT()).distinct === 4, `flat art: got ${V.imageStats(FLAT()).distinct}, wanted 4`);
  a(V.imageStats(STICKER()).distinct === 1, "a one-colour sticker is not one colour");
  a(V.imageStats(PHOTO()).distinct > 20, "a photograph reports as few colours as flat art");
  /* The case the hard-edged fixture above cannot see: anti-aliased art mints a
     swarm of one-pixel buckets along every soft edge. Without the floor this
     reports dozens of "colours" and the vectoriser is told to use them. */
  const aa = V.imageStats(AA_FLAT()).distinct;
  a(aa <= 6, `anti-aliased two-colour art reports ${aa} colours — the blend pixels are being counted`);
});

t("transparency is measured, not just detected", () => {
  const st = V.imageStats(STICKER());
  a(st.alphaFrac > 0.4 && st.alphaFrac < 0.7, `alpha fraction ${st.alphaFrac}`);
  a(V.imageStats(FLAT()).alphaFrac === 0, "an opaque image reports transparency");
});

t("flatness separates poster art from photographs", () => {
  a(V.imageStats(FLAT()).flatness > 0.95, "flat art is not flat");
  a(V.imageStats(PHOTO()).flatness < 0.2, "a photograph is as concentrated as flat art");
});

t("speckle finds noise, and does not fire on detail", () => {
  /* The distinction the noise-reduction slider lives or dies on: an EDGE pixel
     differs from a neighbour, a SPECKLE differs from all four. Line art is
     nothing but edges and must not read as noise, or the suggestion would
     destroy it. */
  const lines = mk(300, 300, (x, y) => (x % 40 < 4 || y % 40 < 4) ? [10, 10, 10] : [255, 255, 255]);
  const l = V.imageStats(lines), n = V.imageStats(NOISY());
  a(l.edgeDensity > 0.1, "line art has no edges");
  a(l.speckle < 0.02, `line art reads as noise (speckle ${l.speckle})`);
  a(n.speckle > l.speckle * 3, `noise does not out-speckle line art (${n.speckle} vs ${l.speckle})`);
  /* Both axes, because a walk that only compares sideways sees horizontal
     stripes as blank canvas. The same trap as the diagonal-fixture rule: a
     fixture aligned to one axis cannot catch an error on the other. */
  const h = V.imageStats(STRIPES("h")), v = V.imageStats(STRIPES("v"));
  a(h.edgeDensity > 0.1 && v.edgeDensity > 0.1,
    `stripes are invisible on one axis: h=${h.edgeDensity.toFixed(3)} v=${v.edgeDensity.toFixed(3)}`);
  a(Math.abs(h.edgeDensity - v.edgeDensity) < 0.06,
    `edges are counted differently by axis: h=${h.edgeDensity.toFixed(3)} v=${v.edgeDensity.toFixed(3)}`);
});

t("the background is found only when there IS one", () => {
  const flat = V.imageStats(FLAT()), photo = V.imageStats(PHOTO());
  a(flat.background && flat.background.uniformity > 0.8, "a plain white border is not recognised");
  a(flat.background.color.every(c => c > 240), `wrong background colour: ${flat.background.color}`);
  a(!photo.background || photo.background.uniformity < 0.3,
    "a busy photograph claims a uniform background");
  const studio = V.imageStats(STUDIO());
  a(studio.background.uniformity > 0.9, "a studio backdrop is not recognised");
});

t("the threshold comes with a measure of whether it means anything", () => {
  /* Otsu always returns a number. On a smooth gradient that number is
     meaningless, and that is exactly when a brightness mask disappoints — so
     the separability is the half worth having. */
  const lines = V.imageStats(mk(200, 200, (x) => x < 100 ? [15, 15, 15] : [240, 240, 240]));
  a(lines.luma.separability > 0.9, "a hard black/white split has low separability");
  const ramp = V.imageStats(mk(200, 200, (x) => [x + 20, x + 20, x + 20]));
  a(ramp.luma.separability < lines.luma.separability,
    "a smooth ramp separates as well as a hard split");
});

t("the same picture measures the same at any size", () => {
  // The stride is derived from area. If it were fixed, every ratio would mean
  // something different on a big image than on a small one.
  const at = n => V.imageStats(mk(n, n, (x, y) => {
    const r = Math.hypot(x - n/2, y - n/2) / n;
    return r < 0.2 ? [230, 70, 60] : r < 0.34 ? [40, 60, 180] : [255, 255, 255];
  }));
  const small = at(200), big = at(900);
  a(small.distinct === big.distinct, `${small.distinct} vs ${big.distinct} colours`);
  a(Math.abs(small.flatness - big.flatness) < 0.05, "flatness drifts with size");
  a(Math.abs(small.background.uniformity - big.background.uniformity) < 0.1,
    "background uniformity drifts with size");
  /* And the COST is bounded, which is the other half of deriving the stride
     from area: a 900px image must not cost twenty times a 200px one. Ratios
     alone cannot see this — they stay right while the probe gets slower and
     slower until it stalls the dialog on a big photo. */
  a(big.samples < small.samples * 3,
    `sampling grows with the image: ${small.samples} → ${big.samples}`);
  a(big.samples < 60000, `a 900px image takes ${big.samples} samples`);
});

t("an empty or fully transparent image is answered, not crashed on", () => {
  const clear = mk(40, 40, () => [0, 0, 0, 0]);
  const st = V.imageStats(clear);
  a(st.empty === true, "a fully transparent image is not flagged");
  for (const tool of ["vectorize", "mask", "background"]){
    const g = V.suggestSettings(tool, st);
    a(g && typeof g.why === "string", `${tool} gave no answer for an empty image`);
  }
  a(V.suggestSettings("vectorize", null).why, "a missing analysis throws instead of answering");
});

/* ---------------- 2. the judgements ---------------- */

t("a photograph is smoothed and denoised more than flat art", () => {
  // Ordering, not numbers: the numbers are meant to be retunable.
  const flat = V.suggestSettings("vectorize", V.imageStats(FLAT()), { mode:"color" });
  const photo = V.suggestSettings("vectorize", V.imageStats(PHOTO()), { mode:"color" });
  a(photo.smoothness > flat.smoothness, "a photograph is smoothed no more than flat art");
  a(photo.noise > flat.noise, "a photograph gets no more noise reduction than flat art");
  a(photo.colors > flat.colors, "a photograph is given no more colours than a 4-colour logo");
  a(flat.corners > photo.corners, "flat art keeps no more corners than a photograph");
});

t("the colour count follows the picture", () => {
  const flat = V.suggestSettings("vectorize", V.imageStats(FLAT()), { mode:"color" });
  a(flat.colors <= 6, `a 4-colour logo was given ${flat.colors} colours`);
  a(flat.colors >= 2, "a suggestion below two colours is not a picture");
  const photo = V.suggestSettings("vectorize", V.imageStats(PHOTO()), { mode:"color" });
  a(photo.colors <= 16, `a photograph was given ${photo.colors} colours — past a dozen it is layers for nothing`);
});

t("the modes give different answers for the same image", () => {
  /* Black & white, greyscale and colour genuinely want different settings; a
     suggestion that ignored the mode would be wrong for two of the three. */
  const st = V.imageStats(PHOTO());
  const bw = V.suggestSettings("vectorize", st, { mode:"bw" });
  const gray = V.suggestSettings("vectorize", st, { mode:"gray" });
  const color = V.suggestSettings("vectorize", st, { mode:"color" });
  a(bw.colors === 2, `black & white asked for ${bw.colors} colours`);
  a(gray.colors > 2 && gray.colors < color.colors,
    `greyscale (${gray.colors}) is not between black&white and colour (${color.colors})`);
  a(bw.why !== color.why, "every mode gives the same explanation");
});

t("noise reduction rises with noise and not with detail", () => {
  const noisy = V.suggestSettings("vectorize", V.imageStats(NOISY()), { mode:"color" });
  const lines = V.suggestSettings("vectorize",
    V.imageStats(mk(300, 300, (x, y) => (x % 40 < 4 || y % 40 < 4) ? [10,10,10] : [255,255,255])),
    { mode:"color" });
  a(noisy.noise > lines.noise + 5,
    `noise reduction does not tell noise (${noisy.noise}) from line art (${lines.noise})`);
});

t("'ignore white' is offered only when it would help", () => {
  a(V.suggestSettings("vectorize", V.imageStats(FLAT()), { mode:"color" }).ignoreWhite,
    "a white-bordered logo is not offered a clear background");
  /* STICKER has no white border at all, so it cannot tell "offer it" from
     "offer it only when alpha is not already doing the job". This one has
     both: transparent corner AND a white surround. */
  const both = V.imageStats(CLEAR_AND_WHITE());
  a(both.alphaFrac > 0.02 && both.background && Math.min(...both.background.color) > 232,
    "the fixture does not actually have transparency AND a white border");
  a(!V.suggestSettings("vectorize", both, { mode:"color" }).ignoreWhite,
    "an image that is ALREADY transparent is told to drop white as well");
  a(!V.suggestSettings("vectorize", V.imageStats(PHOTO()), { mode:"color" }).ignoreWhite,
    "a photograph with no white border is told to drop white");
});

t("curved-vs-polygon is deliberately NOT suggested", () => {
  /* Nothing measured here can tell a circular logo from a rectangular one, and
     a confident wrong answer would ruin the round one. Guessing everything is
     worse than guessing what the measurements support. */
  for (const im of [FLAT(), PHOTO(), STICKER()]){
    const g = V.suggestSettings("vectorize", V.imageStats(im), { mode:"color" });
    a(g.curve === undefined, "a curve style is being suggested from measurements that cannot support it");
  }
  a(!/curve:/.test(codeOnly(readFileSync(new URL(process.env.FC_VEC || "../flowcraft-vectorize.js", import.meta.url), "utf8"))),
    "the curve suggestion is back");
});

/* ---------------- 3. the other two tools ---------------- */

t("the mask tracer picks alpha, then a flat key, then brightness", () => {
  a(V.suggestSettings("mask", V.imageStats(STICKER())).source === "alpha",
    "a transparent image does not use the channel that already says what is in");
  a(V.suggestSettings("mask", V.imageStats(FLAT())).source === "color",
    "a flat border is not keyed");
  a(V.suggestSettings("mask", V.imageStats(PHOTO())).source === "luma",
    "a busy photograph with no flat border falls back to something other than brightness");
});

t("the keyed colour is the background that was actually found", () => {
  /* On a white-bordered image, "the background" and "a hard-coded white" are
     the same three numbers — so the fixture has to be a background that is not
     white, or a constant passes. */
  const g = V.suggestSettings("mask", V.imageStats(GREENBG()));
  a(Array.isArray(g.key), "no key returned");
  a(Math.abs(g.key[0] - 46) < 12 && Math.abs(g.key[1] - 168) < 12 && Math.abs(g.key[2] - 92) < 12,
    `keyed ${g.key} instead of the green background`);
  const w = V.suggestSettings("mask", V.imageStats(FLAT()));
  a(w.key.every(c => c > 240), `a white background keyed as ${w.key}`);
});

t("the split cutoff sits in the gap between splitting and not", () => {
  /* Measured, not picked. Anything that genuinely splits scores ~1.00 —
     including a LOW-CONTRAST split — and anything that does not scores
     0.64…0.75. The two populations do not overlap, so the cutoff belongs
     between them. This test fails if either population moves onto the other
     side, which is the thing that would make the warning wrong. */
  const sep = im => V.imageStats(im).luma.separability;
  const splits = [
    mk(200, 200, x => x < 100 ? [15,15,15] : [240,240,240]),
    mk(200, 200, (x, y) => Math.hypot(x-100, y-100) < 70 ? [40,40,45] : [245,245,247]),
    mk(200, 200, x => x < 100 ? [110,110,110] : [150,150,150]),   // low contrast, still a split
  ].map(sep);
  const smooth = [
    mk(200, 200, x => [x + 20, x + 20, x + 20]),
    mk(200, 200, (x, y) => { const v = 128 + 60*Math.sin(x/40)*Math.cos(y/37); return [v,v,v]; }),
    mk(200, 200, () => { const v = 90 + rnd()*90; return [v,v,v]; }),
  ].map(sep);
  a(Math.min(...splits) > Math.max(...smooth) + 0.05,
    `the two populations overlap: splits ${splits.map(v=>v.toFixed(2))} vs smooth ${smooth.map(v=>v.toFixed(2))}`);
  const cut = 0.85;
  a(cut > Math.max(...smooth) && cut < Math.min(...splits),
    `the cutoff ${cut} is not in the gap ${Math.max(...smooth).toFixed(2)}…${Math.min(...splits).toFixed(2)}`);
  // and the cutoff in the SOURCE is the one this test just justified
  const src = readFileSync(new URL(process.env.FC_VEC || "../flowcraft-vectorize.js", import.meta.url), "utf8");
  a(new RegExp(`separability > ${cut}`).test(src), `the code uses a different cutoff than ${cut}`);
});

t("the mask tracer says when brightness is a bad bet", () => {
  // Saying "this is a starting point, not a good bet" is the difference
  // between a tool that looks broken and one that set expectations.
  const ramp = V.imageStats(mk(200, 200, (x) => [x + 20, x + 20, x + 20]));
  const g = V.suggestSettings("mask", ramp);
  a(g.source === "luma", "a smooth ramp is keyed rather than thresholded");
  a(/not a good bet|starting point/i.test(g.why), `no warning given: "${g.why}"`);
});

t("the background remover chooses Colour or Smart by the background", () => {
  /* Choosing Smart FOR the user on a busy photo is most of the value here:
     keying one colour cannot work, and finding that out by trying is the slow
     way round. */
  a(V.suggestSettings("background", V.imageStats(FLAT())).mode === "color",
    "a flat backdrop is sent to Smart mode");
  a(V.suggestSettings("background", V.imageStats(PHOTO())).mode === "smart",
    "a busy photograph is offered a colour key that cannot work");
  a(V.suggestSettings("background", V.imageStats(STUDIO())).mode === "color",
    "a studio backdrop is sent to Smart mode");
});

t("tolerance and feather rise with how photographic the image is", () => {
  const flat = V.suggestSettings("background", V.imageStats(FLAT()));
  const photo = V.suggestSettings("background", V.imageStats(PHOTO()));
  a(photo.tolerance > flat.tolerance, "a photograph gets no more tolerance than flat art");
  a(photo.feather >= flat.feather, "a photograph gets a harder edge than flat art");
});

t("every tool explains itself", () => {
  for (const tool of ["vectorize", "mask", "background"])
    for (const im of [FLAT(), PHOTO(), STICKER()]){
      const g = V.suggestSettings(tool, V.imageStats(im), { mode:"color" });
      a(g.why && g.why.length > 12, `${tool} gave no reason`);
    }
});

t("suggestions are within the ranges the sliders actually allow", () => {
  /* A value outside a slider's min/max is silently clamped by the browser, so
     the panel would disagree with what was suggested and nothing would say so.
     The bounds are read from the page, never restated here. */
  const bound = id => {
    const m = new RegExp(`id="${id}"[^>]*min="(-?\\d+)"[^>]*max="(-?\\d+)"`).exec(pro)
           || new RegExp(`min="(-?\\d+)" max="(-?\\d+)"[^>]*id="${id}"`).exec(pro);
    a(m, `cannot read the range of #${id}`);
    return [ +m[1], +m[2] ];
  };
  const chk = (id, v, what) => {
    const [lo, hi] = bound(id);
    a(v >= lo && v <= hi, `${what}: ${v} is outside #${id}'s ${lo}..${hi}`);
  };
  for (const im of [FLAT(), PHOTO(), STICKER(), NOISY(), STUDIO()]){
    const st = V.imageStats(im);
    for (const mode of ["color", "gray", "bw"]){
      const g = V.suggestSettings("vectorize", st, { mode });
      chk("vecColors", g.colors, "colours"); chk("vecSmooth", g.smoothness, "smoothness");
      chk("vecCorners", g.corners, "corners"); chk("vecNoise", g.noise, "noise");
    }
    const m = V.suggestSettings("mask", st);
    chk("mskThresh", m.threshold, "mask threshold"); chk("mskGrow", m.grow, "grow");
    chk("mskSmooth", m.smoothness, "mask smoothness");
    const b = V.suggestSettings("background", st);
    chk("bgrTol", b.tolerance, "tolerance"); chk("bgrFeather", b.feather, "feather");
  }
});

/* ---------------- 4. wiring ---------------- */

t("writing a slider in code also updates the number beside it", () => {
  /* The labels are separate spans kept in step by `input` listeners, and a
     value written in code fires no event — so a helper that forgot this would
     leave every number on screen lying about what is set. */
  const els = {};
  const fn = new Function("$", grab("setRange") + "\nreturn setRange;")(
    id => (els[id] = els[id] || { value: "", textContent: "" }));
  fn("vecColors", 7);
  a(els["#vecColors"].value === 7, "the slider was not set");
  a(els["#vecColorsV"].textContent === 7 || els["#vecColorsV"].textContent === "7",
    `the label beside it says "${els["#vecColorsV"].textContent}"`);
});

t("all three dialogs probe the image on open", () => {
  const src = codeOnly(pro);
  for (const [fnName, opener] of [["vecApplyAuto", "openVectorize"],
                                  ["mskApplyAuto", "openMaskTrace"],
                                  ["bgrApplyAuto", "openBgRemove"]]){
    const body = codeOnly(grab(opener));
    a(/statsOfCanvas\(cv\)/.test(body), `${opener} never measures the image`);
    a(new RegExp(`${fnName}\\(st\\)`).test(body), `${opener} never applies the suggestion`);
  }
  a(/imageStats\(/.test(src), "nothing calls the analysis");
});

t("the reason is shown, not just used", () => {
  // A number that appears with no reason given is one people distrust and drag
  // away from immediately.
  for (const info of ["vecInfo", "mskInfo", "bgrInfo"])
    a(new RegExp(`#${info}"\\)\\.textContent =[\\s\\S]{0,400}why`).test(codeOnly(pro)),
      `#${info} never shows the explanation`);
});

t("switching vectorize mode re-suggests instead of resetting to a constant", () => {
  /* The fixed 8/6/12 defaults were the reason switching mode undid the
     auto-settings you had just been given. */
  const h = codeOnly(pro.slice(pro.indexOf('[data-veckind]')));
  const block = h.slice(0, h.indexOf("vecKindUI()"));
  a(/vecApplyAuto\(vecState\.stats\)/.test(block), "switching mode does not re-suggest");
  a(/if \(!why\)/.test(block), "the old fixed defaults are no longer a fallback");
});

t("auto only sets the opening position — it is not a mode", () => {
  // Nothing may re-run behind the user while they are dragging.
  for (const fn of ["vecApplyAuto", "mskApplyAuto", "bgrApplyAuto"]){
    /* Existence first. An absence assertion over a function that is not there
       passes on a stub containing nothing — this was the ONE test in the file
       that stayed green against the build with no auto-settings at all, which
       makes it a test that cannot fail when the feature is missing. */
    a(pro.includes(`\nfunction ${fn}(`), `${fn} is not in this build`);
    const src = codeOnly(grab(fn));
    a(!/addEventListener|setInterval|requestAnimationFrame/.test(src),
      `${fn} keeps running after the dialog opens`);
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

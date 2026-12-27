/* FlowCraft FX — procedural materials and light effects.
 *
 * These textures can't be eyeballed in CI, so every test below measures a
 * property that actually DEFINES the material: how far the grain runs in each
 * direction, whether the tone curve saturates, whether the hue family is right,
 * whether it survives a change of seed or tile size. Two real bugs were caught
 * exactly this way and both have a regression test here. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-fx.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const FX = win.FCFx;

/* ---------- measurement helpers ---------- */
const lum = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
function measure(tile) {
  const { data: d, w, h } = tile, n = w * h;
  const L = new Float64Array(n);
  let r = 0, g = 0, b = 0, sat = 0;
  for (let i = 0; i < n; i++) {
    L[i] = lum(d, i * 4);
    const R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2];
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    r += R; g += G; b += B; sat += (mx - mn) / (mx || 1);
  }
  r /= n; g /= n; b /= n;
  const mean = L.reduce((s, v) => s + v, 0) / n;
  let v = 0; for (const x of L) v += (x - mean) * (x - mean);
  // directional autocorrelation — how far the grain runs along each axis
  const corr = (dx, dy) => {
    let s = 0, sa = 0, sb = 0;
    for (let y = 0; y < h - dy; y++) for (let x = 0; x < w - dx; x++) {
      const A = L[y * w + x] - mean, B2 = L[(y + dy) * w + x + dx] - mean;
      s += A * B2; sa += A * A; sb += B2 * B2;
    }
    return s / Math.sqrt(sa * sb || 1);
  };
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let hue = 0;
  if (mx !== mn) {
    if (mx === r) hue = 60 * (((g - b) / (mx - mn)) % 6);
    else if (mx === g) hue = 60 * ((b - r) / (mx - mn) + 2);
    else hue = 60 * ((r - g) / (mx - mn) + 4);
  }
  if (hue < 0) hue += 360;
  const S = Array.from(L).sort((x, y) => x - y);
  const q = k => S[Math.floor(k * (S.length - 1))];
  return { mean, sd: Math.sqrt(v / n), sat: sat / n, hue, corrX: corr(6, 0), corrY: corr(0, 6),
           p2: q(0.02), p50: q(0.5), p98: q(0.98) };
}

/* ---------- basics ---------- */

t("all six materials render, fully opaque, in range", () => {
  a(FX.MATERIALS.length === 6, `expected 6 materials, got ${FX.MATERIALS.length}`);
  for (const [id, label] of FX.MATERIALS) {
    a(typeof label === "string" && label.length, `${id} has no label`);
    const tile = FX.material(id, 64, 48, { seed: 3 });
    a(tile.data.length === 64 * 48 * 4, `${id} wrong buffer size`);
    for (let i = 0; i < tile.data.length; i += 4) {
      a(Number.isFinite(tile.data[i]), `${id} produced NaN`);
      a(tile.data[i + 3] === 255, `${id} is not opaque`);
    }
  }
});

t("textures are deterministic — a saved document reloads identically", () => {
  for (const [id] of FX.MATERIALS) {
    const x = FX.material(id, 48, 32, { seed: 42 });
    const y = FX.material(id, 48, 32, { seed: 42 });
    a(x.data.every((v, i) => v === y.data[i]), `${id} is not reproducible from its seed`);
    const z = FX.material(id, 48, 32, { seed: 43 });
    a(!z.data.every((v, i) => v === x.data[i]), `${id} ignores its seed`);
  }
});

t("no material uses Math.random", () => {
  const src = readFileSync(new URL("../flowcraft-fx.js", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");   // the comments discuss it
  a(!/Math\.random/.test(src), "Math.random would make saved documents irreproducible");
});

/* ---------- what makes each material that material ---------- */

t("brushed metal's grain runs ALONG the surface, not across it", () => {
  // REGRESSION: grainX/grainY were swapped, so the "brushed" streaks ran the
  // wrong way and the material was nearly isotropic (0.90 vs 0.84) — it just
  // looked like noisy grey.
  const m = measure(FX.material("brushed", 320, 120, { seed: 9 }));
  a(m.corrX > 0.9, `streaks don't run along x (corrX ${m.corrX.toFixed(2)})`);
  a(m.corrX - m.corrY > 0.15, `not anisotropic enough: ${m.corrX.toFixed(2)} vs ${m.corrY.toFixed(2)}`);
});

t("copper is brushed too, and orange", () => {
  const m = measure(FX.material("copper", 320, 120, { seed: 9 }));
  a(m.corrX - m.corrY > 0.05, "copper lost its brushed direction");
  a(m.hue > 10 && m.hue < 40, `copper hue is ${m.hue.toFixed(0)}deg, expected orange`);
  a(m.sat > 0.45, `copper is washed out (sat ${m.sat.toFixed(2)})`);
});

t("chrome has mirror contrast without blowing out to white", () => {
  // REGRESSION: `sharp` doubled the deviation and then clamped, so p50 hit 252
  // and over half the surface was pure white.
  const m = measure(FX.material("chrome", 320, 120, { seed: 9 }));
  a(m.sd > 45, `chrome is too flat (sd ${m.sd.toFixed(0)}) — it should read as a mirror`);
  a(m.p2 < 90, `chrome has no deep tone (p2 ${m.p2.toFixed(0)})`);
  a(m.p50 < 240, `chrome is blown out (p50 ${m.p50.toFixed(0)})`);
  a(m.sat < 0.25, `chrome should be near-neutral, sat is ${m.sat.toFixed(2)}`);
});

t("steel is isotropic and mid-tone", () => {
  const m = measure(FX.material("steel", 320, 120, { seed: 9 }));
  a(Math.abs(m.corrX - m.corrY) < 0.2, "steel shouldn't have a brush direction");
  a(m.mean > 110 && m.mean < 180, `steel mean tone ${m.mean.toFixed(0)} is off`);
  a(m.sat < 0.2, "steel should be near-neutral");
});

t("gold foil is yellow, crumpled and isotropic", () => {
  const m = measure(FX.material("gold", 320, 120, { seed: 9 }));
  a(m.hue > 35 && m.hue < 60, `gold hue is ${m.hue.toFixed(0)}deg`);
  a(m.sat > 0.5, `gold is washed out (sat ${m.sat.toFixed(2)})`);
  a(m.sd > 30, `no crumple relief (sd ${m.sd.toFixed(0)})`);
  a(Math.abs(m.corrX - m.corrY) < 0.15, "crumple shouldn't favour an axis");
});

t("rust is patchy, orange, and has several patches per tile", () => {
  // REGRESSION: the blotch noise ran at 0.010 cycles/px, so a 320px tile spanned
  // barely three lattice cells — whether it came out all-rust or all-bare-metal
  // was pure luck of the seed. It has to vary WITHIN one tile.
  const m = measure(FX.material("rust", 320, 120, { seed: 9 }));
  a(m.hue > 12 && m.hue < 45, `rust hue is ${m.hue.toFixed(0)}deg`);
  a(m.sat > 0.3, `rust is too grey (sat ${m.sat.toFixed(2)}) — the metal base is swamping it`);
  a(Math.abs(m.corrX - m.corrY) < 0.15, "rust shouldn't have a direction");
  // count distinct corroded regions by scanning the middle row for transitions
  const tile = FX.material("rust", 320, 120, { seed: 9 });
  let flips = 0, wasRusty = null;
  for (let x = 0; x < 320; x++) {
    const i = (60 * 320 + x) * 4;
    const R = tile.data[i], G = tile.data[i + 1], B = tile.data[i + 2];
    const rusty = (Math.max(R, G, B) - Math.min(R, G, B)) / (Math.max(R, G, B) || 1) > 0.35;
    if (wasRusty !== null && rusty !== wasRusty) flips++;
    wasRusty = rusty;
  }
  a(flips >= 2, `only ${flips} rust/metal transitions across the tile — the blotches are larger than the tile`);
});

t("materials hold their character across seeds AND tile sizes", () => {
  for (const [id] of FX.MATERIALS) {
    const runs = [[320, 120, 9], [160, 160, 77], [640, 240, 1234], [96, 96, 5]]
      .map(([w, h, s]) => measure(FX.material(id, w, h, { seed: s })));
    const sds = runs.map(r => r.sd), sats = runs.map(r => r.sat);
    a(Math.max(...sds) - Math.min(...sds) < Math.max(...sds) * 0.45,
      `${id} contrast swings with size/seed: ${sds.map(v => v.toFixed(0)).join("/")}`);
    a(Math.max(...sats) - Math.min(...sats) < 0.25,
      `${id} colour swings with size/seed: ${sats.map(v => v.toFixed(2)).join("/")}`);
  }
});

t("angle rotates the grain", () => {
  const flat = measure(FX.material("brushed", 200, 200, { seed: 4, angle: 0 }));
  const turned = measure(FX.material("brushed", 200, 200, { seed: 4, angle: 90 }));
  a(flat.corrX > flat.corrY, "baseline grain isn't horizontal");
  a(turned.corrY > turned.corrX, "90deg didn't turn the grain vertical");
});

t("contrast and tint do what they say", () => {
  const flat = measure(FX.material("steel", 160, 120, { seed: 4, contrast: 0.4 }));
  const punchy = measure(FX.material("steel", 160, 120, { seed: 4, contrast: 1.8 }));
  a(punchy.sd > flat.sd * 1.4, "contrast has no effect");
  const tinted = measure(FX.material("steel", 160, 120, { seed: 4, tint: [255, 0, 0], tintAmt: 0.6 }));
  a(tinted.hue < 20 || tinted.hue > 340, `tint didn't push steel red (hue ${tinted.hue.toFixed(0)})`);
});

/* ---------- bokeh ---------- */

t("bokeh leaves the background transparent", () => {
  const b = FX.bokeh(300, 200, { seed: 11, count: 30 });
  let opaque = 0;
  for (let i = 0; i < 300 * 200; i++) if (b.data[i * 4 + 3] > 20) opaque++;
  const cover = opaque / (300 * 200);
  a(cover > 0.05 && cover < 0.75, `bokeh covers ${(cover * 100).toFixed(0)}% — should be scattered lights, not a wash`);
});

t("bokeh discs are brighter at the rim than the centre", () => {
  // a defocused point of light renders as a ring; a plain radial gradient reads
  // as a soft blob and doesn't look like bokeh at all
  const b = FX.bokeh(400, 400, { seed: 2, count: 1, minR: 60, maxR: 60, spread: 0, ring: 0.6 });
  const at = (x, y) => { const i = (y * 400 + x) * 4; return b.data[i + 3] / 255 * (b.data[i] / 255); };
  const centre = at(200, 200), rim = at(200 + 55, 200);
  a(rim > centre * 1.15, `rim ${rim.toFixed(3)} is not brighter than centre ${centre.toFixed(3)}`);
  a(at(200 + 70, 200) < 0.02, "the disc has no clean outer edge");
});

t("bokeh is deterministic and scales its disc count", () => {
  const x = FX.bokeh(120, 90, { seed: 8 }), y = FX.bokeh(120, 90, { seed: 8 });
  a(x.data.every((v, i) => v === y.data[i]), "bokeh isn't reproducible");
  const few = FX.bokeh(300, 200, { seed: 8, count: 4, sparkle: 0 });
  const many = FX.bokeh(300, 200, { seed: 8, count: 60, sparkle: 0 });
  const cov = t2 => { let n = 0; for (let i = 0; i < 300 * 200; i++) if (t2.data[i * 4 + 3] > 20) n++; return n; };
  a(cov(many) > cov(few) * 1.5, "count doesn't change how much is lit");
});

/* ---------- gradient blur ---------- */

t("gradient blur is smooth — no banding at any size", () => {
  for (const [w, h] of [[200, 150], [800, 600], [64, 64]]) {
    const g = FX.gradientBlur(w, h, { seed: 5, points: 5 });
    let worst = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      worst = Math.max(worst, Math.abs(lum(g.data, i) - lum(g.data, i - 4)));
    }
    a(worst < 12, `banding at ${w}x${h}: a ${worst.toFixed(0)}-level jump between neighbouring pixels`);
  }
});

t("gradient blur fades to transparent at the edge, opaque in the middle", () => {
  const g = FX.gradientBlur(200, 150, { seed: 5 });
  const alpha = (x, y) => g.data[(y * 200 + x) * 4 + 3];
  a(alpha(100, 75) > 240, "the centre should be solid");
  a(alpha(1, 75) < 30 && alpha(198, 75) < 30, "the left/right edges should fade out");
  a(alpha(100, 1) < 30 && alpha(100, 148) < 30, "the top/bottom edges should fade out");
  const sq = FX.gradientBlur(120, 120, { seed: 5, shape: "square" });
  a(sq.data[(60 * 120 + 2) * 4 + 3] === 255, "square mode should fill to the edge");
});

t("gradient blur actually uses all its colours", () => {
  const g = FX.gradientBlur(240, 240, { seed: 6, points: 4, colors: [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]] });
  let sawR = false, sawG = false, sawB = false;
  for (let i = 0; i < 240 * 240; i++) {
    const R = g.data[i * 4], G = g.data[i * 4 + 1], B = g.data[i * 4 + 2];
    if (R > 170 && G < 110 && B < 110) sawR = true;
    if (G > 170 && R < 110 && B < 110) sawG = true;
    if (B > 170 && R < 110 && G < 110) sawB = true;
  }
  a(sawR && sawG && sawB, "the colour centres got averaged away");
});

/* ---------- Poster wiring ---------- */

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

t("the FX engine is inlined into Poster, verbatim and in its own scope", () => {
  const mod = readFileSync(new URL("../flowcraft-fx.js", import.meta.url), "utf8").replace(/\s+$/, "");
  a(poster.includes(mod), "flowcraft-poster.html has drifted — run: node tools/sync-inline.mjs");
  a(/const FCFx = window\.FCFx;/.test(poster), "FCFx isn't bound from the inlined module");
});

t("there is a Textures & FX palette you can actually click", () => {
  a(/id="fxPal"/.test(poster), "no palette container");
  a(/function buildFxPal\(\)/.test(poster), "palette is never built");
  a(/buildFxPal\(\);\n\}/.test(poster), "buildFxPal isn't called from renderPals");
  a(/data-fx="\$\{it\.id\}"/.test(poster), "palette items carry no fx id");
  a(/\[data-myimg\],\[data-fx\]/.test(poster), "data-fx isn't in the palette click selector");
});

t("every generator has a palette entry", () => {
  a(/\.\.\.FCFx\.MATERIALS\.map/.test(poster), "materials aren't listed from the engine");
  for (const id of ["bokeh", "gradientBlur"]) a(poster.includes(`id: "${id}"`), `${id} has no palette entry`);
});

t("thumbnails are painted by the same generator as the real layer", () => {
  // if the swatch were drawn any other way it could promise something the drop
  // doesn't deliver
  a(/function fxCanvas\(item, w, h, opts\)/.test(poster), "no shared render helper");
  a(/cx\.drawImage\(fxCanvas\(it, cv\.width, cv\.height/.test(poster), "thumbnails don't use fxCanvas");
});

t("dropping a texture creates an image layer carrying its settings", () => {
  a(/if \(el\.dataset\.fx\)\{/.test(poster), "palette click makes no spec");
  a(/props:\{ name: it\.label, img: cv\.toDataURL\("image\/png"\), fit:"cover",/.test(poster), "no bitmap on the layer");
  a(/fx:\{ id: it\.id, seed, w: it\.w, h: it\.h, angle:0, contrast:1, count:34 \}/.test(poster), "settings aren't stored");
});

t("a placed texture can be restyled, re-rolled and re-angled", () => {
  for (const id of ["fxKind", "fxAngle", "fxContrast", "fxReroll"])
    a(new RegExp(`id="${id}"`).test(poster), `no ${id} control`);
  a(/\$\("#fxReroll"\)\?\.addEventListener\("click"/.test(poster), "re-roll isn't wired");
  a(/l\.fx\.seed=\(Math\.random\(\)\*1e9\)\|0/.test(poster), "re-roll doesn't change the seed");
  a(/const regen = \(\)=>\{/.test(poster), "no regeneration path");
});

t("procedural textures are NOT persisted as bitmaps", () => {
  // ~60 bytes of settings vs ~1MB of base64 per texture; a handful would blow
  // the 4.5MB autosave ceiling on their own
  a(/if \(c\.fx\)\{ delete c\.img; delete c\.imgRef; \}/.test(poster), "docForSave keeps the baked PNG");
  a(/if \(l && l\.fx && !l\.img && !l\.imgRef && typeof FCFx !== "undefined"\)\{/.test(poster),
    "textures aren't rebuilt on load");
  a((poster.match(/^function docForSave\(\)/gm) || []).length === 1, "docForSave is declared more than once");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

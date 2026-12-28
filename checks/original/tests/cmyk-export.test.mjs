/* CMYK export — Poster Wave 1, item 5.
 *
 * The backlog set the terms: "the app works in sRGB, so this is a documented
 * conversion with a named profile, not a claim of colour accuracy." Everything
 * below follows from taking that literally.
 *
 * WHAT THIS IS. A naive full-GCR conversion from sRGB, with no colour
 * management, no ICC transform and no destination profile — because there is
 * no ICC engine in a single-file app and inventing one would be worse than
 * saying so. The SOURCE profile is named (sRGB), the transform is written down
 * in the PDF's own Info dictionary, and nothing in the UI or the file claims
 * the result matches a press condition.
 *
 * WHAT MAKES IT A FEATURE RATHER THAN A FORMULA. Full GCR gives a provable
 * total-ink bound: every colour converts to at most 300% coverage. An
 * uncontrolled naive conversion puts 400% on blacks, which is not a slightly
 * wrong colour — it is a sheet that cannot dry. That bound is asserted here
 * EXHAUSTIVELY over all 16,777,216 representable colours, not sampled, and it
 * is asserted to be TIGHT so it cannot pass vacuously.
 *
 * WHAT THIS IS NOT, and must not be described as: colour-managed, accurate, or
 * matched to FOGRA, SWOP or any other condition. Same discipline as the vector
 * claim in item 3 and the Illustrator claim in the SVG preset.
 *
 * Run against a different build with:  FC_POSTER=… node cmyk-export.test.mjs
 */
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const asyncTests = [];
const ta = (n, fn) => asyncTests.push([n, fn]);

const poster = readFileSync(new URL(process.env.FC_POSTER || "../flowcraft-poster.html", import.meta.url), "utf8");
const grab = (src, n) => {
  let i = src.indexOf(`\nfunction ${n}(`);
  if (i < 0) i = src.indexOf(`\nasync function ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
const declOf = (n) => {
  const m = new RegExp(`\\nconst ${n}\\s*=\\s*[^;\\n]+;`).exec(poster);
  return m ? m[0] : `\nconst ${n} = (()=>{ throw new Error("${n} is not in this build"); })();`;
};
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const CONSTS = ["PX_PER_IN", "MM_PER_IN", "MM", "BLEED_DEFAULT_MM", "PT_PER_IN",
                "PDF_MARK_RESERVE_MM", "MARK_LEN_MM", "MARK_WEIGHT_PT", "REG_RADIUS_MM",
                "REG_CROSS_MM", "PDF_DEFAULT_DPI", "PDF_MAX_SIDE_PX", "PDF_DPI_CHOICES",
                "PDF_DPI_KEY", "PDF_COLOR_MODES", "PDF_COLOR_KEY", "PDF_MAX_TAC",
                "PDF_SOURCE_PROFILE"];
const NAMES = ["mmToPx", "pxToMm", "pxToPt", "bleedPx", "bleedBox", "pdfBoxes",
               "pdfFitDpi", "pdfRasterSize", "srgbToCmyk8", "pdfMarksOps", "pdfBytes"];
let _U = null, _E = null;
const lift = () => {
  if (_E) throw _E;
  if (_U) return _U;
  try {
    _U = new Function([...CONSTS.map(declOf), ...NAMES.map(n => grab(poster, n)),
                       `return { ${CONSTS.join(",")}, ${NAMES.join(",")} };`].join("\n"))();
  } catch (e){ _E = e; throw e; }
  return _U;
};
const U = new Proxy({}, { get: (_, k) => lift()[k] });

const A4 = { w: 794, h: 1123, bleed: 3 * (96 / 25.4) };
const asText = u8 => Buffer.from(u8).toString("latin1");

/* ---------------- 1. the terms of the item ---------------- */

t("the colour modes are named, and RGB is the default", () => {
  const m = U.PDF_COLOR_MODES;
  a(Array.isArray(m) && m.length === 2, `PDF_COLOR_MODES is ${JSON.stringify(m)}`);
  a(JSON.stringify(m) === '["rgb","cmyk"]', `the modes are ${JSON.stringify(m)}, not ["rgb","cmyk"]`);
  a(m[0] === "rgb", "CMYK is the default — an uncalibrated conversion must be opted into");
  a(typeof U.PDF_COLOR_KEY === "string" && U.PDF_COLOR_KEY.length > 0, "no storage key for the mode");
});

/* "a named profile" — the SOURCE is what this app can honestly name. There is
   no destination profile, and pretending otherwise is the failure this item
   was written to avoid. */
t("the source profile is named, and no destination profile is claimed", () => {
  a(/sRGB/i.test(U.PDF_SOURCE_PROFILE), `PDF_SOURCE_PROFILE is ${U.PDF_SOURCE_PROFILE}, which does not name sRGB`);
  const src = codeOnly(grab(poster, "srgbToCmyk8") + grab(poster, "pdfBytes"));
  for (const claim of ["FOGRA", "SWOP", "GRACoL", "ISOcoated", "OutputIntent", "DestOutputProfile"])
    a(!new RegExp(claim, "i").test(src),
      `the writer names ${claim} — there is no ICC transform here, so that is a claim it cannot support`);
});

/* ---------------- 2. the transform ---------------- */

t("srgbToCmyk8 runs, and the corners of the cube are right", () => {
  const eq = (got, want, what) =>
    a(JSON.stringify(got) === JSON.stringify(want), `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  eq(U.srgbToCmyk8(255, 255, 255), [0, 0, 0, 0], "white must use no ink at all");
  eq(U.srgbToCmyk8(0, 0, 0), [0, 0, 0, 255], "black must be pure K, not four-colour");
  eq(U.srgbToCmyk8(255, 0, 0), [0, 255, 255, 0], "red");
  eq(U.srgbToCmyk8(0, 255, 0), [255, 0, 255, 0], "green");
  eq(U.srgbToCmyk8(0, 0, 255), [255, 255, 0, 0], "blue");
  /* Full GCR: a neutral grey carries no chromatic ink. Anything else means a
     grey ramp prints with a colour cast wherever the plates misregister. */
  eq(U.srgbToCmyk8(128, 128, 128), [0, 0, 0, 127], "mid grey must be pure K under full GCR");
  for (const v of [17, 64, 200, 233]){
    const [c, m, y] = U.srgbToCmyk8(v, v, v);
    a(c === 0 && m === 0 && y === 0, `grey ${v} converted to c=${c} m=${m} y=${y}, not pure K`);
  }
});

/* THE bound, and the reason this is a feature rather than a formula. An
   uncontrolled naive conversion puts 400% ink on black, which is not a
   slightly wrong colour — it is a sheet that cannot dry. Swept EXHAUSTIVELY:
   every representable colour, not a sample, because a sampled bound is a
   hypothesis. */
t("total ink coverage never exceeds 300%, across all 16,777,216 colours", () => {
  const f = U.srgbToCmyk8;
  const cap = U.PDF_MAX_TAC * 255;
  let worst = -1, worstAt = null, bad = 0, badAt = null;
  for (let r = 0; r < 256; r++)
    for (let g = 0; g < 256; g++)
      for (let b = 0; b < 256; b++){
        const v = f(r, g, b);
        const tac = v[0] + v[1] + v[2] + v[3];
        if (tac > worst){ worst = tac; worstAt = [r, g, b, v]; }
        if (tac > cap && !badAt){ badAt = [r, g, b, v]; }
        if (tac > cap) bad++;
      }
  a(bad === 0,
    `${bad} colours exceed ${U.PDF_MAX_TAC * 100}% ink, first at rgb(${badAt && badAt.slice(0,3)}) -> ${JSON.stringify(badAt && badAt[3])}`);
  /* And TIGHT: a transform that emitted zeros would satisfy the bound while
     printing nothing. Rule 72 — the passing answer and the broken one must
     give different results. */
  a(worst > cap * 0.98,
    `the worst case is only ${(worst / 255 * 100).toFixed(1)}% ink — the bound is vacuous, at rgb(${worstAt.slice(0,3)})`);
});

t("every channel is a whole number in 0..255, everywhere", () => {
  const f = U.srgbToCmyk8;
  for (let r = 0; r < 256; r += 3)
    for (let g = 0; g < 256; g += 5)
      for (let b = 0; b < 256; b += 7){
        const v = f(r, g, b);
        a(v.length === 4, `rgb(${r},${g},${b}) produced ${v.length} channels`);
        for (const s of v)
          a(Number.isInteger(s) && s >= 0 && s <= 255,
            `rgb(${r},${g},${b}) produced an out-of-range sample ${s} in ${JSON.stringify(v)}`);
      }
  for (const junk of [[NaN, 0, 0], [-5, 300, 0], ["x", null, undefined]]){
    const v = f(...junk);
    for (const s of v) a(Number.isInteger(s) && s >= 0 && s <= 255,
      `garbage input ${JSON.stringify(junk)} produced ${JSON.stringify(v)}`);
  }
});

/* Not a claim of accuracy — but not nonsense either. Converting back through
   the inverse must land near where it started, or the transform has a bug
   rather than a limitation. */
t("the conversion round-trips to within a rounding step", () => {
  const back = ([c, m, y, k]) => {
    const K = k / 255;
    return [c, m, y].map(v => Math.round(255 * (1 - Math.min(1, v / 255 * (1 - K) + K))));
  };
  /* Seeded, not left null: the failure message is an argument and is built
     whether or not the assertion fails, so a PERFECT round-trip would crash
     the test that was meant to celebrate it. */
  let worst = -1, at = [0, 0, 0, [0, 0, 0]];
  for (let r = 0; r < 256; r += 7)
    for (let g = 0; g < 256; g += 11)
      for (let b = 0; b < 256; b += 13){
        const got = back(U.srgbToCmyk8(r, g, b));
        const d = Math.max(Math.abs(got[0]-r), Math.abs(got[1]-g), Math.abs(got[2]-b));
        if (d > worst){ worst = d; at = [r, g, b, got]; }
      }
  a(worst <= 2, `round-trip drifts by ${worst} at rgb(${at.slice(0,3)}) -> ${JSON.stringify(at[3])}`);
});

/* ---------------- 3. the samples that reach the file ---------------- */

const fakeCanvas = (w, h, rgba) => ({
  width: w, height: h,
  getContext: k => { if (k !== "2d") throw new Error("unexpected context " + k);
    return { getImageData: () => ({ data: rgba }),
             save(){}, restore(){}, setTransform(){}, fillRect(){}, set fillStyle(v){}, set globalCompositeOperation(v){} }; },
  toDataURL: () => "data:image/jpeg;base64,QUJD",
});
/* `lossless: false` shadows the global CompressionStream inside the lifted
   function, which is the only way to REACH the JPEG fallback from Node — and
   rule 45 says a source test cannot tell whether a branch runs. */
const runStream = async (mode, rgba, w = 2, h = 1, lossless = true) => {
  const toasts = [];
  const env = { toast: m => toasts.push(m), console: { warn(){} },
                PDF_JPEG_QUALITY: 0.92, atob: s => Buffer.from(s, "base64").toString("latin1"),
                srgbToCmyk8: U.srgbToCmyk8, PDF_COLOR_MODES: U.PDF_COLOR_MODES,
                CompressionStream: lossless ? CompressionStream : undefined };
  const keys = Object.keys(env);
  const fn = new Function(...keys, grab(poster, "pdfImageStream") + "\nreturn pdfImageStream;")
    (...keys.map(k => env[k]));
  return { out: await fn(fakeCanvas(w, h, rgba), mode), toasts };
};

ta("RGB mode packs three components per pixel, as it always did", async () => {
  const { out } = await runStream("rgb", new Uint8ClampedArray([255,0,0,255, 0,0,255,255]));
  a(out.comps === 3, `RGB mode reported ${out.comps} components`);
  a(out.filter === "FlateDecode", `RGB mode used ${out.filter}`);
  const raw = inflateSync(Buffer.from(out.bytes));
  a(raw.length === 6, `RGB packed ${raw.length} bytes for 2 pixels, not 6`);
  a([...raw].join(",") === "255,0,0,0,0,255", `RGB samples came out as ${[...raw].join(",")}`);
});

ta("CMYK mode packs four components, converted, and says so", async () => {
  const { out } = await runStream("cmyk", new Uint8ClampedArray([255,255,255,255, 0,0,0,255]));
  a(out.comps === 4, `CMYK mode reported ${out.comps} components`);
  const raw = inflateSync(Buffer.from(out.bytes));
  a(raw.length === 8, `CMYK packed ${raw.length} bytes for 2 pixels, not 8`);
  a([...raw].join(",") === "0,0,0,0,0,0,0,255",
    `white then black came out as ${[...raw].join(",")}, not no-ink then pure K`);
});

/* Transparency is composited over PAPER before conversion, not after. A
   half-transparent black over white is a mid grey and must convert to mid K;
   converting first and compositing after would put ink on bare paper. */
ta("alpha is composited over white before the conversion, not after", async () => {
  const { out } = await runStream("cmyk", new Uint8ClampedArray([0,0,0,0, 0,0,0,128]));
  const raw = inflateSync(Buffer.from(out.bytes));
  a(raw[0] === 0 && raw[1] === 0 && raw[2] === 0 && raw[3] === 0,
    `a fully transparent pixel used ink: ${[...raw.slice(0,4)].join(",")}`);
  a(raw[7] > 100 && raw[7] < 160, `a half-transparent black gave K=${raw[7]}, not a mid grey`);
  a(raw[4] === 0 && raw[5] === 0 && raw[6] === 0, "a neutral pixel picked up chromatic ink");
});

/* A canvas cannot produce a CMYK JPEG. If the fallback reported four
   components the writer would declare /DeviceCMYK over RGB JPEG samples, and
   the file would open with wildly wrong colour — worse than the RGB the user
   did not ask for. Both halves matter: it must say three, and it must SAY so. */
ta("the JPEG fallback reports three components and announces the downgrade", async () => {
  const { out, toasts } = await runStream("cmyk", new Uint8ClampedArray([0,0,0,255, 255,255,255,255]), 2, 1, false);
  a(out.filter === "DCTDecode", `the fallback used ${out.filter}, so it was never reached`);
  a(out.comps === 3,
    `the JPEG fallback reported ${out.comps} components — a canvas cannot produce CMYK JPEG, so the file would declare a colourspace its pixels are not in`);
  a(toasts.length === 1, `the fallback produced ${toasts.length} messages`);
  a(/CMYK/i.test(toasts[0]) && /RGB/i.test(toasts[0]),
    `a CMYK request that came back RGB said only: ${toasts[0]}`);
});

ta("an RGB request through the fallback is reported differently", async () => {
  const { toasts } = await runStream("rgb", new Uint8ClampedArray([0,0,0,255, 255,255,255,255]), 2, 1, false);
  a(toasts.length === 1 && !/CMYK/i.test(toasts[0]),
    `an RGB fallback mentioned CMYK: ${toasts[0]}`);
});

/* ---------------- 4. the file ---------------- */

const bytesFor = (comps) => asText(U.pdfBytes(U.pdfBoxes(A4),
  { bytes: new Uint8Array([1,2,3,4]), w: 2, h: 1, filter: "FlateDecode", comps }));

t("the image dictionary follows the samples, not a setting", () => {
  const rgb = bytesFor(3), cmyk = bytesFor(4);
  a(/\/ColorSpace\s*\/DeviceRGB/.test(rgb), "three-component samples are not DeviceRGB");
  a(!/DeviceCMYK/.test(rgb.slice(rgb.indexOf("/Subtype /Image"), rgb.indexOf("stream", rgb.indexOf("/Subtype /Image")))),
    "an RGB image was declared CMYK");
  a(/\/ColorSpace\s*\/DeviceCMYK/.test(cmyk), "four-component samples are not DeviceCMYK");
});

/* The colour mode must not touch the page, exactly as the DPI must not
   (rule 101). Two halves again: the colourspace changes AND the geometry
   does not. */
t("the colour mode changes the colourspace and nothing about the page", () => {
  const box = s => /\/MediaBox\s*\[([^\]]*)\]/.exec(s)[1].trim();
  const trim = s => /\/TrimBox\s*\[([^\]]*)\]/.exec(s)[1].trim();
  const rgb = bytesFor(3), cmyk = bytesFor(4);
  a(box(rgb) === box(cmyk), `the MediaBox changes with the colour mode: ${box(rgb)} vs ${box(cmyk)}`);
  a(trim(rgb) === trim(cmyk), "the TrimBox changes with the colour mode");
  a(box(rgb) === "0 0 640.8543 887.6043", `the A4 MediaBox is [${box(rgb)}], not the measured value`);
});

/* Item 2's marks are drawn in /Separation /All, which is defined against
   DeviceCMYK and is independent of how the artwork is encoded. They must
   survive both modes untouched. */
t("the registration marks are unaffected by the colour mode", () => {
  for (const comps of [3, 4]){
    const s = bytesFor(comps);
    a(/\/Separation\s*\/All\s*\/DeviceCMYK/.test(s), `the All separation is missing in ${comps}-component mode`);
    a(/\/All\s+CS/.test(s), `the marks do not select the All separation in ${comps}-component mode`);
    a(/\/C1\s*\[\s*1\s+1\s+1\s+1\s*\]/.test(s), `the tint transform changed in ${comps}-component mode`);
  }
});

/* "A documented conversion" — written into the file, where a printer opening
   it can read what was done, not only into a comment in the source. */
t("the file documents the conversion and names the source profile", () => {
  const s = bytesFor(4);
  a(/\/Info\s+\d+\s+0\s+R/.test(s), "the trailer has no /Info dictionary");
  const i = s.indexOf("/Producer");
  a(i > 0, "the Info dictionary names no producer");
  const info = s.slice(s.lastIndexOf("obj", i), s.indexOf("endobj", i));
  a(/sRGB/i.test(info), "the Info dictionary does not name the source profile");
  a(/uncalibrated|not colou?r.managed/i.test(info),
    "the Info dictionary does not say the conversion is uncalibrated");
  a(/GCR/i.test(info) && /300/.test(info),
    "the Info dictionary does not state the K-generation strategy and the ink limit");
  for (const claim of ["FOGRA", "SWOP", "GRACoL", "accurate", "colour accuracy", "color accuracy"])
    a(!new RegExp(claim, "i").test(info), `the Info dictionary claims ${claim}`);
});

/* ---------------- 5. the control ---------------- */

const DECLS = ["PDF_COLOR_MODES", "PDF_COLOR_KEY", "PDF_DPI_CHOICES", "PDF_DEFAULT_DPI", "PDF_DPI_KEY"]
  .map(declOf).join("\n");
const chosenColor = (value, present = true) => {
  const $ = sel => (present && sel === "#pdfColor") ? { value } : null;
  return new Function("$", DECLS + grab(poster, "chosenExportColor") + "\nreturn chosenExportColor();")($);
};

t("the mode reader refuses anything that is not an offered mode", () => {
  a(chosenColor("cmyk") === "cmyk", "a valid mode was not read");
  a(chosenColor("rgb") === "rgb", "a valid mode was not read");
  for (const bad of ["", "CMYK", "lab", "banana", "0", "rgba"])
    a(chosenColor(bad) === "rgb", `a value of ${JSON.stringify(bad)} produced ${chosenColor(bad)} rather than rgb`);
  a(chosenColor("cmyk", false) === "rgb", "an absent control does not fall back to RGB");
});

t("the control is in the export menu, defaults to RGB, and says uncalibrated", () => {
  const i = poster.indexOf('<div id="exportMenu"');
  a(i > 0, "there is no export menu in this build");
  const menu = poster.slice(i, poster.indexOf("\n</div>", i) + 7);
  a(/<select[^>]*id="pdfColor"/.test(menu), "there is no #pdfColor control in the export menu");
  const opts = [...menu.matchAll(/<option[^>]*value="(rgb|cmyk)"/g)].map(m => m[1]);
  a(JSON.stringify(opts) === JSON.stringify(U.PDF_COLOR_MODES),
    `the menu offers ${JSON.stringify(opts)}, the source says ${JSON.stringify(U.PDF_COLOR_MODES)}`);
  const sel = /<option[^>]*value="(real|rgb|cmyk)"[^>]*selected/.exec(menu);
  a(sel && ["real", "rgb"].includes(sel[1]), `the menu preselects ${sel && sel[1]}, not RGB (real since 1.6: also RGB)`);
  a(/uncalibrated/i.test(menu), "nothing in the menu says the CMYK conversion is uncalibrated");
  a(!/accurate|colou?r.managed|FOGRA|SWOP/i.test(menu), "the menu claims colour accuracy");
  a(/<label[^>]*for="pdfColor"/.test(menu), "the control has no label");
});

t("the chosen mode reaches the export", () => {
  a(/\$\("#pdfBtn"\)\.onclick\s*=\s*\(\)\s*=>\s*exportPDF\(\s*chosenExportDpi\(\)\s*,\s*chosenExportColor\(\)\s*\)/.test(poster),
    "#pdfBtn does not pass the colour mode, so the control does nothing");
  const fn = grab(poster, "exportPDF");
  a(/pdfImageStream\(\s*cv\s*,\s*\w+\s*\)/.test(fn), "exportPDF does not hand the mode to the encoder");
  /* And validates it. An unrecognised mode falls through the encoder's
     `mode === "cmyk"` test and exports RGB in silence — the same quiet
     downgrade the fallback toast exists to prevent. */
  a(/PDF_COLOR_MODES\.includes\(\s*color\s*\)/.test(fn),
    "exportPDF does not check the mode it was handed against the offered modes");
});

/* The wiring is shared with the DPI preference (rules 53, 61), so the subtle
   part — ignoring a stored value no longer on offer — cannot diverge. It still
   has to be exercised against THIS list. */
const wireColor = (stored) => {
  const el = { value: "rgb", _on: {}, addEventListener: (ev, fn) => { el._on[ev] = fn; } };
  const store = { data: stored === undefined ? {} : { [U.PDF_COLOR_KEY]: stored }, writes: 0 };
  const $ = sel => sel === "#pdfColor" ? el : null;
  const ls = { getItem: k => (k in store.data ? store.data[k] : null),
               setItem: (k, v) => { store.writes++; store.data[k] = String(v); } };
  new Function("$", "localStorage",
    DECLS + grab(poster, "wireExportPref") + grab(poster, "wirePdfColor") + "\nwirePdfColor();")($, ls);
  return { el, store };
};

t("the colour choice is remembered, and junk in storage is ignored", () => {
  a(/^\s*wirePdfColor\(\);/m.test(poster), "wirePdfColor is never called, so the choice resets every session");
  a(wireColor("cmyk").el.value === "cmyk", "a saved cmyk choice was not restored");
  for (const junk of ["CMYK", "lab", "", "1", "banana"])
    a(wireColor(junk).el.value === "rgb", `a stored ${JSON.stringify(junk)} was applied`);
  const { el, store } = wireColor(undefined);
  a(store.writes === 0, "loading the control wrote to storage");
  el.value = "cmyk";
  el._on.change();
  a(store.data[U.PDF_COLOR_KEY] === "cmyk", `the change stored ${store.data[U.PDF_COLOR_KEY]}`);
});

/* Rule 51 — the JPEG fallback cannot carry CMYK at all: a canvas cannot
   produce CMYK JPEG. Falling back silently would hand a printer an RGB file
   that was asked to be CMYK. */
t("a CMYK export that cannot be encoded losslessly says so rather than quietly going RGB", () => {
  const enc = grab(poster, "pdfImageStream");
  a(/typeof CompressionStream === "function"/.test(enc), "the lossless gate is gone");
  a(/DCTDecode/.test(enc), "the fallback encoder is gone");
  const tail = enc.slice(enc.indexOf("DCTDecode") - 900);
  a(/toast\(/.test(tail), "the fallback is silent");
  a(/cmyk/i.test(enc), "the encoder never looks at the colour mode");
  a(/comps/.test(enc), "the encoder does not report its component count");
});

/* ---------------- 6. what must not move ---------------- */

t("PNG and the DPI control are untouched by the colour mode", () => {
  const png = codeOnly(grab(poster, "exportPNG"));
  a(/toDataURL/.test(png), "exportPNG is not the real function in this build");
  a(!/cmyk|srgbToCmyk8|chosenExportColor/i.test(png), "PNG export now converts colour — PNG is sRGB by decision");
  a(U.PDF_DPI_CHOICES.length === 3 && U.PDF_DEFAULT_DPI === 300, "item 4's choices moved");
  a(!/dpi/i.test(codeOnly(grab(poster, "srgbToCmyk8"))), "the colour transform reads a resolution");
});

a(asyncTests.length > 0, "no async tests were registered");
for (const [n, fn] of asyncTests){
  try { await fn(); console.log("PASS", n); p++; }
  catch (e){ console.log("FAIL", n, "->", e.message); f++; }
}
console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

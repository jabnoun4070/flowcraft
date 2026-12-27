/* Preflight — Poster Wave 1, item 6, and the last of the wave.
 *
 * Four checks, named by the backlog: images under the target DPI, text nearer
 * the trim than the safe margin, layers straddling the trim without reaching
 * the bleed, and missing fonts.
 *
 * The third is the one that earns the feature. A layer that crosses the trim
 * and stops short of the bleed leaves a white sliver when the guillotine
 * drifts by half a millimetre, and it looks completely correct on screen, in
 * the PNG, and in the PDF. Nothing else in this app can see it.
 *
 * `preflightFindings` takes its inputs as arguments — canvas, layers, dpi, and
 * a font-availability predicate — so the whole thing runs in Node. The browser
 * supplies the predicate in one line at the call site. Rule 88: the checks are
 * RUN against built fixtures, not read out of the source.
 *
 * Honest about what it is NOT: a preflight report is a list of CLAIMS, and the
 * rule that governs item 5 governs this too. It must not say a document is
 * press-ready, colour-accurate, or fit for any condition this app cannot
 * verify — only what it actually measured.
 *
 * Run against a different build with:  FC_POSTER=… node preflight.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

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
                "PDF_MARK_RESERVE_MM", "PDF_DEFAULT_DPI", "SAFE_MARGIN_MM",
                "IMG_HEADER_SCAN_BYTES"];
const NAMES = ["mmToPx", "pxToMm", "bleedPx", "bleedBox", "pdfBoxes", "visualBounds",
               "imageNaturalSize", "preflightFindings"];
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

/* ---- real image headers, built here so the sizes are known ---- */
const b64 = bytes => Buffer.from(bytes).toString("base64");
const be32 = n => [(n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const be16 = n => [(n >> 8) & 255, n & 255];
const pngOf = (w, h) => "data:image/png;base64," + b64([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be32(w), ...be32(h), 8, 6, 0, 0, 0]);
const gifOf = (w, h) => "data:image/gif;base64," + b64([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, (w >> 8) & 255, h & 255, (h >> 8) & 255, 0, 0, 0]);
/* `pad` inserts a filler APP segment before the frame header, which is what a
   real photograph's EXIF and ICC blocks do — the size is not at a fixed
   offset, it has to be found by walking the segments. */
const jpegOf = (w, h, pad = 0) => {
  const bytes = [0xFF, 0xD8];
  if (pad){ bytes.push(0xFF, 0xE1, ...be16(pad + 2)); for (let i = 0; i < pad; i++) bytes.push(0x20); }
  bytes.push(0xFF, 0xC0, ...be16(11), 8, ...be16(h), ...be16(w), 1, 1, 0x11, 0);
  return "data:image/jpeg;base64," + b64(bytes);
};

const A4 = { w: 794, h: 1123, bleed: 3 * (96 / 25.4) };
const NOBLEED = { w: 794, h: 1123, bleed: 0 };
const STACK = "Inter, 'Segoe UI', sans-serif";
const allFontsOk = () => true;
const run = (canvas, layers, dpi = 300, fontOk = allFontsOk) =>
  U.preflightFindings(canvas, layers, dpi, fontOk);
const codes = fs => fs.map(x => x.code).sort();
const of = (fs, code) => fs.filter(x => x.code === code);

/* ---------------- 1. reading an image's real size ---------------- */

t("imageNaturalSize reads PNG, GIF and JPEG headers", () => {
  const eq = (got, w, h, what) =>
    a(got && got.w === w && got.h === h, `${what}: got ${JSON.stringify(got)}, wanted ${w}×${h}`);
  eq(U.imageNaturalSize(pngOf(1234, 567)), 1234, 567, "PNG");
  eq(U.imageNaturalSize(pngOf(1, 1)), 1, 1, "a one-pixel PNG");
  eq(U.imageNaturalSize(gifOf(640, 480)), 640, 480, "GIF");
  eq(U.imageNaturalSize(jpegOf(800, 600)), 800, 600, "JPEG");
  /* A photograph's EXIF and ICC blocks sit between the start marker and the
     frame header, so the size is not at a fixed offset. */
  eq(U.imageNaturalSize(jpegOf(4032, 3024, 2000)), 4032, 3024, "JPEG behind a 2KB APP1 block");
});

t("an unreadable source is null, not a guess", () => {
  for (const src of ["", null, undefined, "https://example.invalid/a.png",
                     "data:image/webp;base64,AAAA", "data:image/png;base64,!!!!",
                     "data:image/png;base64," + b64([0x89, 0x50]),
                     "data:text/plain;base64," + b64([1, 2, 3])])
    a(U.imageNaturalSize(src) === null, `${String(src).slice(0, 40)} produced ${JSON.stringify(U.imageNaturalSize(src))}`);
  /* An SVG has no intrinsic pixel count. Reporting one would be an invention,
     and reporting it as low-resolution would be worse — it is the one format
     that never has a resolution problem. */
  a(U.imageNaturalSize("data:image/svg+xml;charset=utf-8,%3Csvg/%3E") === null, "an SVG was given a pixel size");
  a(U.imageNaturalSize("data:image/svg+xml;base64," + b64([...Buffer.from("<svg/>")])) === null,
    "a base64 SVG was given a pixel size");
  /* The signature is eight bytes and the IHDR chunk name is four more. A file
     that merely opens with 0x89 is not a PNG, and reading a size out of it
     invents one — which is worse than unknown, because it is believed. */
  const notPng = [0x89, 1, 2, 3, 4, 5, 6, 7, 0, 0, 0, 13, 9, 9, 9, 9, 0, 0, 4, 0, 0, 0, 3, 0, 8];
  a(U.imageNaturalSize("data:image/png;base64," + b64(notPng)) === null,
    "a file that only starts with 0x89 was read as a PNG and given a size");
});

/* Rule 63 — do not learn a limit by consuming it. A JPEG whose frame header
   sits past the scan budget is reported as unknown rather than by decoding
   megabytes of base64 to find out. */
t("the header scan is bounded, and says nothing rather than reading the whole file", () => {
  a(U.IMG_HEADER_SCAN_BYTES >= 4096, `IMG_HEADER_SCAN_BYTES is ${U.IMG_HEADER_SCAN_BYTES}`);
  const within = U.imageNaturalSize(jpegOf(300, 200, U.IMG_HEADER_SCAN_BYTES - 1000));
  a(within && within.w === 300, "a frame header inside the budget was missed");
  a(U.imageNaturalSize(jpegOf(300, 200, U.IMG_HEADER_SCAN_BYTES + 5000)) === null,
    "a frame header past the budget was found — the scan is unbounded");
});

/* ---------------- 2. images under the target DPI ---------------- */

const img = (o) => ({ id: "I", type: "image", x: 100, y: 100, w: 200, h: 100, ...o });

t("effective resolution is the image's pixels over the size it is placed at", () => {
  /* 400px of image across 200 CSS px is 2 device pixels per CSS pixel, and a
     CSS pixel is 1/96 inch — so 192 DPI. */
  const fs = of(run(A4, [img({ img: pngOf(400, 200) })], 300), "lowres");
  a(fs.length === 1, `expected one low-resolution finding, got ${fs.length}`);
  near(fs[0].dpi, 192, 0.5, "effective DPI");
  a(/192/.test(fs[0].message), `the message does not state the measured DPI: ${fs[0].message}`);
  a(/300/.test(fs[0].message), `the message does not state the target: ${fs[0].message}`);
});

/* Rule 18 — vary the thing under test, and rule 72 — the fixture must be able
   to disagree. An image comfortably above the target must produce NOTHING. */
t("an image at or above the target is not flagged", () => {
  a(of(run(A4, [img({ img: pngOf(700, 350) })], 300), "lowres").length === 0,
    "an image at 336 DPI was flagged as low resolution");
  a(of(run(A4, [img({ img: pngOf(625, 313) })], 300), "lowres").length === 0,
    "an image at exactly the target was flagged");
  a(of(run(A4, [img({ img: pngOf(400, 200) })], 150), "lowres").length === 0,
    "192 DPI was flagged against a 150 DPI target");
  a(of(run(A4, [img({ img: pngOf(400, 200) })], 600), "lowres").length === 1,
    "192 DPI was not flagged against a 600 DPI target");
});

/* The limiting axis is the one that matters: an image stretched on one axis
   only is soft on that axis, and taking the larger of the two would hide it. */
t("the worse of the two axes decides", () => {
  const fs = of(run(A4, [img({ img: pngOf(2000, 100), w: 200, h: 100 })], 300), "lowres");
  a(fs.length === 1, "a badly stretched image was not flagged");
  near(fs[0].dpi, 96, 0.5, "effective DPI should follow the starved axis, not the generous one");
});

t("an image whose size cannot be read is reported as unknown, not as fine", () => {
  const fs = run(A4, [img({ img: "data:image/webp;base64,AAAA" })], 300);
  a(of(fs, "lowres").length === 0, "an unreadable image was reported with a resolution it does not have");
  a(of(fs, "unknown-image").length === 1, "an unreadable image was silently treated as acceptable");
});

t("vector and non-image layers are not asked about resolution", () => {
  const fs = run(A4, [{ id: "S", type: "shape", x: 100, y: 100, w: 200, h: 100 },
                      img({ img: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E" })], 600);
  a(of(fs, "lowres").length === 0, "a vector layer was flagged for resolution");
  a(of(fs, "unknown-image").length === 0, "an SVG was reported as an unreadable bitmap");
});

/* ---------------- 3. text and the safe margin ---------------- */

const text = (o) => ({ id: "T", type: "text", x: 300, y: 500, w: 100, h: 40, font: STACK, text: "hi", ...o });

t("the safe margin is named, and inside the trim", () => {
  a(U.SAFE_MARGIN_MM === 5, `SAFE_MARGIN_MM is ${U.SAFE_MARGIN_MM}, not 5`);
  near(U.mmToPx(U.SAFE_MARGIN_MM), 18.8976, 0.001, "the safe margin in px — flat bound");
});

t("text well inside the page is not flagged", () => {
  a(run(A4, [text()]).length === 0, "text in the middle of the page produced findings");
});

t("text within the safe margin is a warning, and the distance is stated", () => {
  const fs = of(run(A4, [text({ x: 10 })]), "text-outside-safe");
  a(fs.length === 1, `expected one safe-margin finding, got ${fs.length}`);
  a(fs[0].severity === "warning", `severity is ${fs[0].severity}`);
  a(/2\.6|2\.7/.test(fs[0].message), `the message does not state the 2.6mm gap: ${fs[0].message}`);
});

/* Rule 15 — each edge separately, and each fixture is far from the other three
   so a check that only ever looks left and up cannot pass by accident. */
t("the safe margin is measured on all four edges", () => {
  for (const [what, o] of [["left", { x: 10, y: 500 }], ["top", { x: 300, y: 10 }],
                           ["right", { x: A4.w - 110, y: 500 }],
                           ["bottom", { x: 300, y: A4.h - 50 }]]){
    const fs = of(run(A4, [text(o)]), "text-outside-safe");
    a(fs.length === 1, `text near the ${what} trim edge was not flagged`);
  }
});

/* Crossing the trim is a different fault from being close to it: the text
   will be CUT, not merely at risk. Rule 15 — both branches, separately. */
t("text crossing the trim is an error, on every edge", () => {
  for (const [what, o] of [["left", { x: -20 }], ["right", { x: A4.w - 50 }],
                           ["top", { y: -10 }], ["bottom", { y: A4.h - 20 }]]){
    const fs = run(A4, [text(o)]);
    a(of(fs, "text-crosses-trim").length === 1, `text over the ${what} trim edge was not flagged`);
    a(of(fs, "text-crosses-trim")[0].severity === "error", `the ${what} case is not an error`);
    a(of(fs, "text-outside-safe").length === 0, `the ${what} case was reported twice`);
  }
});

/* Rule 75 — visualBounds already exists and is what align and distribute use.
   Preflight must see what the eye sees, or a rotated headline that pokes over
   the trim passes. */
t("rotation is taken into account, using the bounds the app already trusts", () => {
  /* Tall and thin, so turning it on its side makes it WIDER — a wide box
     rotated 90 degrees gets narrower and could not cross anything. */
  const upright = { id: "T", type: "text", x: 22, y: 500, w: 20, h: 100, font: STACK, rot: 0 };
  const turned  = { ...upright, rot: 90 };
  a(of(run(A4, [upright]), "text-crosses-trim").length === 0, "the upright fixture already crosses the trim");
  const b = U.visualBounds(turned);
  a(b.x < 0, `fixture fault: the rotated box starts at ${b.x} and does not cross the trim`);
  a(of(run(A4, [turned]), "text-crosses-trim").length === 1,
    "a rotated layer's real extent was ignored — the un-rotated box was used");
});

/* ---------------- 4. straddling the trim ---------------- */

const shape = (o) => ({ id: "S", type: "shape", x: 0, y: 0, w: 100, h: 100, ...o });

/* THE check that earns the feature: it is invisible on screen, in the PNG and
   in the PDF, and it produces a white sliver on the cut sheet. */
t("a layer crossing the trim but stopping short of the bleed is an error", () => {
  const fs = of(run(A4, [shape({ x: -5, y: 400, w: 200, h: 100 })]), "straddle");
  a(fs.length === 1, `expected one straddle finding, got ${fs.length}`);
  a(fs[0].severity === "error", `severity is ${fs[0].severity}`);
  a(/bleed/i.test(fs[0].message), `the message does not name the bleed: ${fs[0].message}`);
});

/* Rule 72 — the three candidate positions must give three different answers,
   or the check is passing by luck. */
t("the three positions are told apart", () => {
  const bleed = U.bleedPx(A4);
  const inside  = shape({ x: 20, y: 400, w: 200, h: 100 });            // never reaches the trim
  const short   = shape({ x: -5, y: 400, w: 200, h: 100 });            // over the trim, short of the bleed
  const through = shape({ x: -bleed - 5, y: 400, w: 300, h: 100 });    // past the bleed
  a(of(run(A4, [inside]), "straddle").length === 0, "a layer inside the trim was flagged");
  a(of(run(A4, [short]), "straddle").length === 1, "a straddling layer was not flagged");
  a(of(run(A4, [through]), "straddle").length === 0, "a layer bleeding correctly was flagged");
});

t("every edge is checked, not just the first", () => {
  const bleed = U.bleedPx(A4);
  for (const [what, o] of [["left", { x: -5, y: 400, w: 100, h: 100 }],
                           ["right", { x: A4.w - 95, y: 400, w: 100, h: 100 }],
                           ["top", { x: 300, y: -5, w: 100, h: 100 }],
                           ["bottom", { x: 300, y: A4.h - 95, w: 100, h: 100 }]]){
    a(of(run(A4, [shape(o)]), "straddle").length === 1, `the ${what} edge was not checked`);
    a(bleed > 5, "fixture fault: the bleed is too small to distinguish these cases");
  }
});

/* At zero bleed there is nothing to reach, so the check must produce nothing
   rather than flagging every layer that touches the edge. */
t("a document with no bleed reports no straddling", () => {
  a(of(run(NOBLEED, [shape({ x: -5, y: 400, w: 200, h: 100 })]), "straddle").length === 0,
    "a bleedless document reported straddling, which it cannot have");
});

/* ---------------- 5. missing fonts ---------------- */

t("a font the app no longer has is an error, named once per font", () => {
  const ok = s => s === STACK;
  const fs = of(run(A4, [text(), text({ id: "T2", font: "Gone, sans-serif" }),
                         text({ id: "T3", font: "Gone, sans-serif" })], 300, ok), "missing-font");
  a(fs.length === 1, `expected one finding for one missing font used twice, got ${fs.length}`);
  a(fs[0].severity === "error", `severity is ${fs[0].severity}`);
  a(/Gone/.test(fs[0].message), `the message does not name the font: ${fs[0].message}`);
});

t("both font fields on a layer are checked", () => {
  const ok = s => s === STACK;
  a(of(run(A4, [text({ tFont: "AlsoGone, serif" })], 300, ok), "missing-font").length === 1,
    "the secondary font field was not checked");
});

t("a document whose fonts are all present reports none", () => {
  a(of(run(A4, [text(), text({ id: "T2" })], 300, s => s === STACK), "missing-font").length === 0,
    "a present font was reported missing");
});

/* ---------------- 6. the report as a whole ---------------- */

t("a clean document produces an empty report", () => {
  const fs = run(A4, [text(), img({ img: pngOf(700, 350) }),
                      shape({ x: 200, y: 200, w: 100, h: 100 })], 300, allFontsOk);
  a(fs.length === 0, `a clean document produced ${JSON.stringify(codes(fs))}`);
});

t("hidden layers are not preflighted", () => {
  const fs = run(A4, [img({ img: pngOf(10, 10), hidden: true }),
                      text({ id: "T2", x: -50, hidden: true })], 300);
  a(fs.length === 0, `hidden layers produced ${JSON.stringify(codes(fs))}`);
});

t("every finding names its layer and carries a severity the UI can sort on", () => {
  const fs = run(A4, [img({ img: pngOf(10, 10) }), text({ id: "T2", x: -50 }),
                      shape({ id: "S2", x: -5, y: 400, w: 200, h: 100 })], 300,
                 s => false);
  a(fs.length >= 4, `expected findings from every check, got ${JSON.stringify(codes(fs))}`);
  for (const x of fs){
    a(typeof x.code === "string" && x.code, "a finding has no code");
    a(x.severity === "error" || x.severity === "warning", `severity is ${x.severity}`);
    a(typeof x.message === "string" && x.message.length > 10, `message is ${JSON.stringify(x.message)}`);
    if (x.code !== "missing-font") a(x.layer, `a ${x.code} finding names no layer`);
  }
});

t("garbage in the document does not throw", () => {
  for (const layers of [[], [{}], [{ type: "image" }], [{ type: "text", x: NaN, y: 0, w: 10, h: 10 }],
                        [{ type: "shape", x: 0, y: 0, w: "x", h: null }]]){
    const fs = run(A4, layers, 300);
    a(Array.isArray(fs), `preflight returned ${typeof fs} for ${JSON.stringify(layers)}`);
    for (const x of fs) a(!/NaN|undefined/.test(x.message), `NaN reached a message: ${x.message}`);
  }
  a(Array.isArray(run({ w: 0, h: 0 }, [text()], 300)), "a zero-size canvas threw");
});

/* ---------------- 7. the wiring, and the claims it must not make ---------------- */

t("preflight is reachable from the export menu and before the PDF export", () => {
  const i = poster.indexOf('<div id="exportMenu"');
  a(i > 0, "there is no export menu in this build");
  const menu = poster.slice(i, poster.indexOf("\n</div>", i) + 7);
  a(/id="preflightBtn"/.test(menu), "there is no preflight item in the export menu");
  a(/\$\("#preflightBtn"\)\.onclick/.test(poster), "#preflightBtn is not wired");
  const fn = grab(poster, "exportPDF");
  a(/preflightFindings\s*\(|runPreflight\s*\(/.test(fn),
    "the PDF export does not run preflight, so nothing happens BEFORE an export");
});

/* The call site supplies the two things the pure function cannot know. */
t("the caller supplies the font check and the chosen DPI", () => {
  const fn = codeOnly(grab(poster, "runPreflight"));
  a(/FONTS\.some|FONTS\.find/.test(fn),
    "the font check does not consult the font list, so it cannot know what is missing");
  a(/chosenExportDpi\s*\(/.test(fn), "preflight does not use the DPI the export will actually use");
});

/* Rule 103, applied to a report instead of a colour profile. A preflight
   report is a list of claims, and this app cannot verify press-readiness. */
t("the report claims only what it measured", () => {
  const i = poster.indexOf('<dialog id="pfDlg"');
  a(i > 0, "there is no preflight dialog in this build");
  const dlg = poster.slice(i, poster.indexOf("</dialog>", i));
  const ui = dlg + codeOnly(grab(poster, "renderPreflight")) + codeOnly(grab(poster, "preflightFindings"));
  for (const claim of ["press.ready", "print.ready", "certified", "guaranteed",
                       "colour.managed", "color.managed", "FOGRA", "SWOP", "PDF/X"])
    a(!new RegExp(claim, "i").test(ui),
      `the preflight UI claims ${claim} — this app cannot verify that`);
  a(/checked|found|no issues|nothing/i.test(ui),
    "the report has no wording for a document with no findings");
});

/* Rule 88 — the report was asserted by reading the source for a few words,
   and a sabotage that replaced the whole footnote with "Done." kept enough of
   them to pass. So render it and read what it actually says. */
const render = (layers, dpi = 300) => {
  let html = null;
  const env = {
    $: sel => sel === "#pfBody" ? { set innerHTML(v){ html = v; } } : null,
    doc: { canvas: A4, layers },
    FONTS: [[STACK, "Inter"]],
    chosenExportDpi: () => dpi,
    SAFE_MARGIN_MM: U.SAFE_MARGIN_MM,
    preflightFindings: U.preflightFindings,
  };
  const keys = Object.keys(env);
  new Function(...keys, grab(poster, "runPreflight") + grab(poster, "renderPreflight") + "\nreturn renderPreflight();")
    (...keys.map(k => env[k]));
  return html;
};

t("the rendered report states what it measured against", () => {
  const clean = render([text()], 600);
  a(clean, "renderPreflight wrote nothing");
  a(/600/.test(clean), `the report does not state the DPI it checked against: ${clean}`);
  a(new RegExp(U.SAFE_MARGIN_MM + "mm").test(clean), "the report does not state the safe margin it used");
  a(/nothing found/i.test(clean), "a clean document is not reported as clean");
});

t("findings are rendered worst first, and escaped", () => {
  const html = render([text({ id: "<b>x</b>", x: -50 }), img({ img: pngOf(10, 10) })], 300);
  a(html.indexOf("pferror") < html.indexOf("pfwarning"), "warnings are listed above errors");
  a(!/<b>x<\/b>/.test(html), "a layer name was interpolated into the report unescaped");
  a(/&lt;b&gt;/.test(html), "the layer name was dropped rather than escaped");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

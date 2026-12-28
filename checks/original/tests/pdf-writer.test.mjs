/* A real PDF writer — Poster Wave 1, item 3.
 *
 * Until this item the 🖨 button was `window.print()` with an `@page` size: the
 * browser chose the DPI, nothing carried the bleed, and the one-page guarantee
 * rested entirely on `#canvasEl{clip-path:inset(0) !important}` in the print
 * stylesheet. This suite covers a writer that emits PDF bytes directly, so the
 * page count is a property of the file rather than of a print stylesheet.
 *
 * Three habits this file is built around:
 *   • Rule 71 — every check DERIVED from a constant has a flat absolute twin,
 *     because a derived check scales with a sabotage on the constant.
 *   • Rule 88 — RUN the writer. Reading `/MediaBox` out of the source proves a
 *     template exists; parsing it out of bytes the function actually produced
 *     proves the arithmetic. The xref check below is only expressible by
 *     running it.
 *   • Rule 72 — the fixture must be one where the candidate answers DISAGREE.
 *     A page whose bleed is zero cannot tell a bleed media box from a trim
 *     one, and a reserve equal to the bleed cannot tell either from a media
 *     box that is merely the bleed box. Every box fixture here has a trim, a
 *     bleed and a reserve that are three different numbers.
 *
 * What this CANNOT cover, and a PDF viewer must: whether the bytes open, at
 * what physical size, and with the artwork reaching the bleed edge. The
 * shortest check is in START-HERE-POSTER.md.
 *
 * Run against a different build with:  FC_POSTER=… node pdf-writer.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const poster = readFileSync(new URL(process.env.FC_POSTER || "../flowcraft-poster.html", import.meta.url), "utf8");

/* Rule 91 — the house `grab` matches `\nfunction NAME(` only and hands back a
   throwing stub for an `async function`. Everything in an export path is
   async, so the widened form is not optional here. */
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
                "PDF_DEFAULT_DPI", "PDF_MARK_RESERVE_MM", "PDF_MAX_SIDE_PX",
                "PDF_JPEG_QUALITY", "MARK_LEN_MM", "MARK_WEIGHT_PT",
                /* pdfBytes writes the documented conversion into an Info object (item 5). */
                "REG_RADIUS_MM", "REG_CROSS_MM", "PDF_SOURCE_PROFILE", "PDF_MAX_TAC"];
const NAMES = ["mmToPx", "pxToMm", "pxToPt", "bleedPx", "bleedBox",
               /* pdfBytes calls pdfMarksOps for item 2's marks; lifting the writer
                  without it throws at call time, not at lift time, so every
                  assertion below would fail with the same unhelpful message. */
               "pdfMarksOps", "pdfBoxes", "pdfFitDpi", "pdfBytes"];

/* Rule 19 — lift LAZILY. A top-level lift of a name that is not in the build
   throws before the first test runs and every assertion below silently stops
   being checked. */
let _U = null, _Uerr = null;
const lift = () => {
  if (_Uerr) throw _Uerr;
  if (_U) return _U;
  try {
    _U = new Function(
      [...CONSTS.map(declOf), ...NAMES.map(n => grab(poster, n)),
       `return { ${CONSTS.join(",")}, ${NAMES.join(",")} };`].join("\n"))();
  } catch (e){ _Uerr = e; throw e; }
  return _U;
};
const U = new Proxy({}, { get: (_, k) => lift()[k] });

/* Three canvases whose trim, bleed and reserve are all different numbers.
   A4 is the flat-twin fixture; the custom one is deliberately awkward
   (rule 12) and not square (rule 13); the zero-bleed one exists to separate
   "media = bleed box" from "media = bleed box + reserve". */
const A4     = { w: 794, h: 1123, bleed: 3 * (96 / 25.4) };
const ODD    = { w: 837, h: 1291, bleed: 7.3 * (96 / 25.4) };
const NOBLEED= { w: 837, h: 1291, bleed: 0 };

/* ---------------- 1. the unit model the writer stands on ---------------- */

/* PDF user space is 1/72 inch by definition, which is a different physical
   fact from the CSS pixel — so it is a second named constant, not a second
   spelling of the first. What must NOT come back is an unnamed pair: the
   shared flowcraft-export.js writes `w * 72 / 96` with both numbers bare,
   which is exactly the two-unnamed-numbers state item 1 removed from Poster. */
t("points-per-inch is named, and px→pt is derived from the two named constants", () => {
  a(U.PT_PER_IN === 72, `PT_PER_IN is ${U.PT_PER_IN}, not 72`);
  a(U.PX_PER_IN === 96, `PX_PER_IN is ${U.PX_PER_IN}, not 96 — item 1's reference moved`);
  const src = codeOnly(grab(poster, "pxToPt"));
  a(/PT_PER_IN/.test(src) && /PX_PER_IN/.test(src),
    "pxToPt does not read the two named constants");
  a(!/\b72\b/.test(src) && !/\b96\b/.test(src) && !/0\.75/.test(src),
    "pxToPt still carries a bare unit literal: " + src);
});

t("pxToPt runs, and one inch is 96px is 72pt", () => {
  near(U.pxToPt(96), 72, 1e-12, "pxToPt(96)");
  near(U.pxToPt(0), 0, 0, "pxToPt(0)");
  /* Awkward value (rule 12): a round 96 hides a factor swap that 137.4 does not. */
  near(U.pxToPt(137.4), 103.05, 1e-9, "pxToPt(137.4)");
  a(Number.isFinite(U.pxToPt("banana")), 'pxToPt("banana") is not finite');
});

/* Rule 24 — the DPI is read from the source, never restated. Rule 71 — and
   the derivation is pinned to PX_PER_IN so a third px-per-inch constant
   cannot creep in beside it (item 4 reads this seam). */
t("the export DPI is a named target, derived against PX_PER_IN", () => {
  a(U.PDF_DEFAULT_DPI === 300, `PDF_DEFAULT_DPI is ${U.PDF_DEFAULT_DPI}, not 300`);
  const src = codeOnly(grab(poster, "pdfFitDpi"));
  a(/PX_PER_IN/.test(src), "pdfFitDpi does not scale against PX_PER_IN");
  a(!/\b96\b/.test(src), "pdfFitDpi carries a bare 96 — that is the third unit constant item 1 removed");
});

/* ---------------- 2. the three boxes ---------------- */

t("pdfBoxes runs and returns trim, bleed and media in canvas pixels", () => {
  const B = U.pdfBoxes(A4);
  for (const k of ["trim", "bleed", "media"])
    a(B[k] && Number.isFinite(B[k].w) && Number.isFinite(B[k].h) && Number.isFinite(B[k].x) && Number.isFinite(B[k].y),
      `pdfBoxes().${k} is missing or not finite`);
  a(Number.isFinite(B.reserve), "pdfBoxes() does not report the mark reserve");
});

/* The trim is the finished page and nothing else. Flat, absolute. */
t("the trim box is exactly the canvas", () => {
  const B = U.pdfBoxes(A4);
  a(B.trim.x === 0 && B.trim.y === 0, `trim origin is ${B.trim.x},${B.trim.y}, not 0,0`);
  a(B.trim.w === 794 && B.trim.h === 1123, `trim is ${B.trim.w}×${B.trim.h}, not 794×1123`);
});

/* Rule 75 — `bleedBox` was written in item 1 and nothing consumed it. This is
   its first consumer, and the point is that there is ONE definition of where
   the bleed edge is, not two that agree by luck. Asserted on the values AND on
   the call, because agreeing values can come from a copied formula. */
t("the bleed box is bleedBox(), not a second copy of the same arithmetic", () => {
  for (const c of [A4, ODD, NOBLEED]){
    const B = U.pdfBoxes(c), want = U.bleedBox(c);
    near(B.bleed.x, want.x, 0, "bleed.x"); near(B.bleed.y, want.y, 0, "bleed.y");
    near(B.bleed.w, want.w, 0, "bleed.w"); near(B.bleed.h, want.h, 0, "bleed.h");
  }
  a(/bleedBox\s*\(/.test(codeOnly(grab(poster, "pdfBoxes"))),
    "pdfBoxes does not call bleedBox — the bleed edge is defined twice");
});

/* Rule 18/66 — sweep the parameter the box is supposed to depend on. A media
   box that does not MOVE with the bleed is not carrying the bleed. */
t("the media box grows with the bleed, two pixels of paper per pixel of bleed", () => {
  const at = mm => U.pdfBoxes({ w: 837, h: 1291, bleed: U.mmToPx(mm) }).media;
  const m0 = at(0), m3 = at(3), m73 = at(7.3);
  near(m3.w - m0.w, 2 * U.mmToPx(3), 1e-9, "media widening at 3mm bleed");
  near(m73.w - m0.w, 2 * U.mmToPx(7.3), 1e-9, "media widening at 7.3mm bleed");
  near(m73.h - m0.h, 2 * U.mmToPx(7.3), 1e-9, "media heightening at 7.3mm bleed");
  a(m73.w > m3.w && m3.w > m0.w, "the media box is flat across bleed");
});

/* Rule 72 — the fixture where the two candidate answers disagree. At bleed
   zero, "media = bleed box" and "media = bleed box + a reserve for marks" give
   different numbers, and only this fixture can tell them apart. The reserve is
   the paper item 2 draws crop and registration marks into; deciding it NOW is
   what keeps item 2 a drawing job rather than a re-architecture. */
t("the media box reserves paper outside the bleed even when the bleed is zero", () => {
  const B = U.pdfBoxes(NOBLEED);
  near(B.bleed.w, 837, 0, "bleed box at zero bleed");
  a(B.media.w > B.bleed.w,
    "the media box equals the bleed box — there is no room outside the bleed for item 2's marks");
  near(B.media.w - B.bleed.w, 2 * U.mmToPx(U.PDF_MARK_RESERVE_MM), 1e-9, "reserve on the width");
  near(B.media.h - B.bleed.h, 2 * U.mmToPx(U.PDF_MARK_RESERVE_MM), 1e-9, "reserve on the height");
  near(B.reserve, U.mmToPx(U.PDF_MARK_RESERVE_MM), 1e-9, "reported reserve");
});

/* Rule 71's flat twin for both derivations at once. A4, 3mm bleed, 5mm
   reserve: 794 + 2×8mm of paper. These numbers do not move. */
t("A4 with a 3mm bleed measures 854.472 × 1183.472 px of paper — flat bound", () => {
  const B = U.pdfBoxes(A4);
  near(B.media.w, 854.472441, 0.001, "media.w");
  near(B.media.h, 1183.472441, 0.001, "media.h");
  near(B.bleed.w, 816.677165, 0.001, "bleed.w");
  near(B.media.x, -30.236220, 0.001, "media.x");
  a(B.media.x + B.media.w > B.trim.w, "the media box does not reach past the trim on the far side");
  near(B.media.x + B.media.w, 794 + 30.236220, 0.001, "media far edge");
});

t("the reserve is symmetric, so the trim sits centred on the paper", () => {
  for (const c of [A4, ODD, NOBLEED]){
    const B = U.pdfBoxes(c);
    near(-B.media.x, B.media.x + B.media.w - B.trim.w, 1e-9, "media not centred on the trim");
    near(-B.media.y, B.media.y + B.media.h - B.trim.h, 1e-9, "media not centred vertically");
  }
});

/* ---------------- 3. the bytes ---------------- */

const IMG = { bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
              w: 41, h: 57, filter: "FlateDecode" };
const bytesFor = (c, img) => U.pdfBytes(U.pdfBoxes(c), img || IMG);
const asText = u8 => Buffer.from(u8).toString("latin1");

t("pdfBytes runs and produces a PDF header and trailer", () => {
  const out = bytesFor(A4);
  a(out instanceof Uint8Array, "pdfBytes did not return bytes");
  const s = asText(out);
  a(s.startsWith("%PDF-"), "no %PDF- header");
  a(s.trimEnd().endsWith("%%EOF"), "no %%EOF trailer");
  a(out.length > 200, `implausibly short PDF: ${out.length} bytes`);
});

/* THE PAGE-COUNT CHECK. The legacy path's one-page guarantee was a print
   stylesheet rule and could not be asserted here at all — the browser decided.
   A writer that emits the bytes makes the page count a property of the file.
   `/Type /Pages` contains `/Type /Page` as a substring, so the page matcher
   has to refuse the plural or it counts the tree node as a page. */
t("the file declares exactly one page, and says so twice consistently", () => {
  const s = asText(bytesFor(A4));
  const pages = s.match(/\/Type\s*\/Page(?!s)/g) || [];
  a(pages.length === 1, `${pages.length} page objects in the file, not 1`);
  const cnt = /\/Count\s+(\d+)/.exec(s);
  a(cnt, "the page tree carries no /Count");
  a(cnt[1] === "1", `/Count is ${cnt[1]}, not 1`);
});

/* Rule 9 — NaN geometry does not throw and is not empty. In a PDF it renders
   as a file a viewer rejects, which looks exactly like a corrupt download. */
t("no NaN or Infinity reaches the bytes", () => {
  for (const c of [A4, ODD, NOBLEED, { w: 794, h: 1123 }, { w: 794, h: 1123, bleed: "banana" }]){
    const s = asText(bytesFor(c));
    a(!/NaN|Infinity|undefined/.test(s), `NaN/Infinity/undefined in the PDF for ${JSON.stringify(c)}`);
  }
});

/* Rule 67 — "I could not build a fixture that varies it" is a statement about
   the fixtures. pdfBoxes cleans its own inputs, so no canvas reaches pdfBytes
   with a NaN in it and the writer's own boundary guard looked untestable. But
   `boxes` is an ARGUMENT, and item 2 is about to construct one: a caller
   handing over a malformed box is the reachable case, and it is the one that
   turns a PDF into a file every viewer rejects. */
t("a malformed box handed straight to the writer still produces a valid file", () => {
  const bad = [
    { trim:{x:0,y:0,w:NaN,h:1123}, bleed:{x:-1,y:-1,w:796,h:1125}, media:{x:-2,y:-2,w:798,h:1127}, reserve:1 },
    { trim:{x:0,y:0,w:794,h:1123}, bleed:{x:-1,y:-1,w:796,h:Infinity}, media:{x:-2,y:-2,w:798,h:1127}, reserve:1 },
    { trim:{x:0,y:0,w:794,h:1123}, bleed:{x:-1,y:-1,w:796,h:1125}, media:{x:"?",y:-2,w:798,h:1127}, reserve:undefined },
  ];
  for (const boxes of bad){
    const s = asText(U.pdfBytes(boxes, IMG));
    a(!/NaN|Infinity|undefined/.test(s),
      `a malformed box wrote NaN/Infinity into the file: ${JSON.stringify(boxes)}`);
    a(/\/Type\s*\/Page(?!s)/.test(s) && /startxref/.test(s), "the file is not structurally complete");
  }
});

/* The three prepress boxes, in points, read back out of the file the writer
   produced. Derived from the geometry — and the fixture has a nonzero bleed
   and a nonzero reserve, so all three boxes are different numbers and an
   assertion cannot pass by confusing them (rule 72). */
t("MediaBox, BleedBox and TrimBox are all present, all different, all correct", () => {
  const s = asText(bytesFor(A4));
  const box = n => {
    const m = new RegExp(`/${n}\\s*\\[\\s*([-\\d.]+)\\s+([-\\d.]+)\\s+([-\\d.]+)\\s+([-\\d.]+)\\s*\\]`).exec(s);
    a(m, `/${n} is not in the file`);
    return m.slice(1).map(Number);
  };
  const media = box("MediaBox"), bleed = box("BleedBox"), trim = box("TrimBox");
  /* PDF user space starts at the media box origin; keeping it at 0 0 means the
     reserve is carried by the placement, not by a negative origin that half
     the world's imposition software mishandles. */
  near(media[0], 0, 1e-9, "MediaBox x0"); near(media[1], 0, 1e-9, "MediaBox y0");
  near(media[2], 640.854331, 0.002, "MediaBox width in pt");
  near(media[3], 887.604331, 0.002, "MediaBox height in pt");
  near(bleed[2] - bleed[0], 612.507874, 0.002, "BleedBox width in pt");
  near(trim[2] - trim[0], 595.500000, 0.002, "TrimBox width in pt");
  near(trim[3] - trim[1], 842.250000, 0.002, "TrimBox height in pt");
  a(media[2] > bleed[2] && bleed[2] > trim[2], "the three boxes do not nest");
  near(trim[0], 30.236220 * 0.75, 0.002, "TrimBox is not inset by bleed + reserve");
  near(bleed[0], 18.897638 * 0.75, 0.002, "BleedBox is not inset by the reserve");
});

/* The commonest way a hand-rolled PDF writer is wrong: every object is
   present and well-formed, and the cross-reference offsets point somewhere
   else, so the file opens in one viewer and not in another. Only expressible
   by running the writer and parsing what it produced. The writer already in
   the tree — flowcraft-export.js — has never had this assertion. */
t("every xref offset lands on the object it claims", () => {
  const s = asText(bytesFor(A4));
  const sx = /startxref\s+(\d+)/.exec(s);
  a(sx, "no startxref");
  const start = Number(sx[1]);
  a(s.slice(start, start + 4) === "xref", `startxref points at ${JSON.stringify(s.slice(start, start + 12))}`);
  const head = /xref\s+(\d+)\s+(\d+)/.exec(s.slice(start));
  a(head, "the xref table has no subsection header");
  const first = Number(head[1]), count = Number(head[2]);
  a(first === 0, `xref starts at object ${first}, not 0`);
  const body = s.slice(start + head[0].length).replace(/^\s*/, "");
  for (let i = 1; i < count; i++){
    const ent = body.slice(i * 20, i * 20 + 20);
    a(/^\d{10} \d{5} [nf] /.test(ent), `xref entry ${i} is malformed: ${JSON.stringify(ent)}`);
    if (ent[17] !== "n") continue;
    const off = Number(ent.slice(0, 10));
    a(new RegExp(`^${i}\\s+0\\s+obj`).test(s.slice(off)),
      `xref says object ${i} is at ${off}, where the file reads ${JSON.stringify(s.slice(off, off + 16))}`);
  }
  const size = /\/Size\s+(\d+)/.exec(s);
  a(size && Number(size[1]) === count, `trailer /Size is ${size && size[1]}, xref declares ${count}`);
});

/* A stream whose /Length disagrees with its payload is the other half of the
   same family: viewers that trust /Length truncate the image, viewers that
   scan for `endstream` do not, and the bug shows on one machine only. */
t("the image stream's /Length is the real byte count", () => {
  const out = bytesFor(A4);
  const s = asText(out);
  const m = /\/Length\s+(\d+)\s*>>\s*stream\r?\n/g;
  let hit, checked = 0;
  while ((hit = m.exec(s))){
    const len = Number(hit[1]);
    const from = hit.index + hit[0].length;
    a(s.slice(from + len, from + len + 12).replace(/^\r?\n/, "").startsWith("endstream"),
      `a stream declaring ${len} bytes is not followed by endstream at that offset`);
    checked++;
  }
  a(checked >= 2, `only ${checked} streams found — expected the image and the content stream`);
});

/* Rule 18 — vary the thing under test. The image dictionary must describe the
   image it was handed, not a size baked into the template. */
t("the image dictionary reports the pixels it was given, and its filter", () => {
  const s = asText(bytesFor(A4, { bytes: IMG.bytes, w: 41, h: 57, filter: "FlateDecode" }));
  a(/\/Width\s+41\b/.test(s), "/Width is not 41");
  a(/\/Height\s+57\b/.test(s), "/Height is not 57");
  a(/\/Filter\s*\/FlateDecode/.test(s), "/Filter does not follow the encoder");
  const s2 = asText(bytesFor(A4, { bytes: IMG.bytes, w: 9, h: 8, filter: "DCTDecode" }));
  a(/\/Width\s+9\b/.test(s2) && /\/Height\s+8\b/.test(s2), "the image size is baked into the template");
  a(/\/Filter\s*\/DCTDecode/.test(s2), "the filter is baked into the template");
  a(/\/BitsPerComponent\s+8/.test(s) && /\/ColorSpace\s*\/DeviceRGB/.test(s),
    "the image is not 8-bit DeviceRGB");
});

/* Where the artwork is clipped, and at what box: the raster covers the BLEED
   box and is placed inside the media box at the reserve offset. The reserve
   band is paper the artwork must never reach — it is where item 2's marks go,
   and a mark printed over artwork is not a mark. */
t("the artwork is placed at the bleed box, inset by the reserve, at bleed size", () => {
  const s = asText(bytesFor(A4));
  const m = /q\s+([-\d.]+)\s+0\s+0\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm\s*\/Im0\s+Do\s+Q/.exec(s);
  a(m, "no image placement operator in the content stream");
  const [w, h, x, y] = m.slice(1).map(Number);
  near(w, 612.507874, 0.002, "placed width in pt");
  near(h, 859.257874, 0.002, "placed height in pt");
  near(x, 14.173228, 0.002, "placement x — should be the reserve, in pt");
  near(y, 14.173228, 0.002, "placement y — should be the reserve, in pt");
});

/* Rule 18 again, on the other axis: the placement must move when the bleed
   moves, or the writer is placing a trim-sized image and calling it bleed. */
t("the placement follows the bleed, not the trim", () => {
  const at = mm => {
    const s = asText(bytesFor({ w: 837, h: 1291, bleed: U.mmToPx(mm) }));
    const m = /q\s+([-\d.]+)\s+0\s+0\s+([-\d.]+)\s+/.exec(s);
    a(m, "no placement operator"); return Number(m[1]);
  };
  const w0 = at(0), w73 = at(7.3);
  near(w73 - w0, U.pxToPt(2 * U.mmToPx(7.3)), 0.01, "placed width does not follow the bleed");
  a(w73 > w0, "the placed width is flat across bleed");
});

/* The reserve band is paper. If it is left unpainted the marks in item 2 land
   on whatever the viewer defaults to, and a transparent PDF handed to a press
   is a support call. */
t("the paper outside the bleed is painted white, over the whole media box", () => {
  const s = asText(bytesFor(A4));
  const m = /([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+rg\s+0\s+0\s+([\d.]+)\s+([\d.]+)\s+re\s*f/.exec(s);
  a(m, "the media box is never filled — the reserve band has no paper under it");
  const [r, g, b, w, h] = m.slice(1).map(Number);
  a(r === 1 && g === 1 && b === 1, `the paper is filled ${r},${g},${b}, not white`);
  near(w, 640.854331, 0.002, "the paper fill is not the full media width");
  near(h, 887.604331, 0.002, "the paper fill is not the full media height");
});

/* ---------------- 4. the DPI seam item 4 builds on ---------------- */

t("pdfFitDpi returns the asked DPI when it fits", () => {
  a(U.pdfFitDpi(794, 1123, 300) === 300, "300 DPI on A4 does not fit and should");
  a(U.pdfFitDpi(3179, 4494, 300) === 300, "300 DPI on A0 does not fit and should");
});

/* Rule 62 — an accurate refusal is still a refusal. When the limit is knowable,
   compute what fits and do THAT. Rule 63 — and do not learn the limit by
   allocating it. */
/* The last four pairs are chosen, not guessed: swept across sizes, they are
   where flooring and ceiling the DPI give DIFFERENT answers about whether the
   result fits, so a fitter that rounds the wrong way lands a pixel over the
   cap here and nowhere else (rule 89). A0 does NOT separate them — at 4494px
   tall both roundings still fit, so a fixture list of posters alone would have
   reported a wrong rounding as harmless. */
t("pdfFitDpi reduces rather than refusing, and what it returns actually fits", () => {
  const cases = [[3179, 4494, 600], [3179, 4494, 4000], [794, 1123, 1200],
                 [1080, 1920, 1200], [1640, 624, 1200], [2245, 3179, 600], [1587, 2245, 1200]];
  for (const [w, h, ask] of cases){
    const got = U.pdfFitDpi(w, h, ask);
    a(Number.isFinite(got) && got > 0, `pdfFitDpi(${w},${h},${ask}) returned ${got}`);
    a(got <= ask, `pdfFitDpi raised the DPI from ${ask} to ${got}`);
    const s = got / U.PX_PER_IN;
    const pw = Math.round(w * s), ph = Math.round(h * s);
    a(pw <= U.PDF_MAX_SIDE_PX && ph <= U.PDF_MAX_SIDE_PX,
      `fitted DPI ${got} on ${w}×${h} gives ${pw}×${ph}, over the ${U.PDF_MAX_SIDE_PX} cap`);
  }
});

/* Rule 71 — the checks above are DERIVED from the caps and scale with a
   sabotage on them, so they need a flat absolute twin. A0 at 4000 DPI is
   132500 px on the long side; anything that comes back saying that fits is
   reading a cap that has been opened. */
t("the cap is a real number, not whatever the source says it is", () => {
  a(U.PDF_MAX_SIDE_PX <= 16384, `PDF_MAX_SIDE_PX is ${U.PDF_MAX_SIDE_PX} — beyond any browser canvas`);
  const got = U.pdfFitDpi(3179, 4494, 4000);
  a(got < 400, `A0 at 4000 DPI came back as ${got} — the cap has been opened`);
  a(Math.round(4494 * got / 96) <= 16384, "the fitted A0 is still over 16384px tall");
  /* Both sides, separately (rule 15): a cap applied to the long edge only is
     invisible on a portrait fixture and wrong on a landscape one. */
  const wide = U.pdfFitDpi(1640, 624, 9000);
  a(Math.round(1640 * wide / 96) <= 16384, "the cap is not applied to the width");
});

t("pdfFitDpi survives garbage rather than emitting NaN", () => {
  for (const v of [undefined, null, "banana", NaN, -5, 0]){
    const got = U.pdfFitDpi(794, 1123, v);
    a(Number.isFinite(got) && got > 0, `pdfFitDpi(…, ${String(v)}) returned ${got}`);
  }
});

/* ---------------- 5. what the PDF path renders ---------------- */

/* exportHTML is hard-wired to the trim — `width:c.w;height:c.h;overflow:hidden`
   — and has exactly one caller, the <foreignObject> in exportPNG. Widening it
   would take PNG export with it, so the PDF path gets its own assembly.
   Rule 33: the existence check comes first, or this passes on a build with the
   whole function missing. */
t("exportHTML is still trim-sized and still knows nothing about bleed", () => {
  const fn = grab(poster, "exportHTML");
  a(/foreignObject|width:\$\{c\.w\}px/.test(fn) || /c\.w/.test(fn),
    "exportHTML is not the real function in this build");
  a(/width:\$\{c\.w\}px;height:\$\{c\.h\}px/.test(fn), "exportHTML is no longer trim-sized");
  a(/overflow:hidden/.test(fn), "exportHTML lost its trim clip");
  a(!/bleed/i.test(codeOnly(fn)), "exportHTML now reads bleed — that takes PNG export with it");
});

t("exportPNG is untouched: no bleed, no PDF box, still trim-sized", () => {
  const fn = grab(poster, "exportPNG");
  a(/toDataURL/.test(fn) && /c\.w/.test(fn), "exportPNG is not the real function in this build");
  const code = codeOnly(fn);
  a(!/bleed/i.test(code), "exportPNG now reads bleed — PNG export is trim-sized by decision");
  a(!/pdfBoxes|exportBoxHTML|pdfBytes/.test(code), "exportPNG has been routed through the PDF path");
});

/* The bleed-aware assembly. Run it: the question is not whether the markup
   exists in the source but what box it sizes itself to. Strict stubs (rule 8,
   rule 43) — anything the real helpers would refuse, these refuse too. */
const boxHTML = (box, layers) => {
  const src = grab(poster, "exportBoxHTML");
  const env = {
    doc: { canvas: A4, layers: layers || [] },
    canvasBG: () => "rgb(1,2,3)",
    layerStyle: (l, i) => { if (!l || typeof l.x !== "number") throw new Error("layerStyle got a non-layer"); return `left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px;z-index:0;`; },
    layerHTML: l => { if (!l) throw new Error("layerHTML got nothing"); return `<i>${l.id}</i>`; },
    d3wrap: (l, h) => { if (typeof h !== "string") throw new Error("d3wrap got a non-string"); return h; },
    fxOverlayHTML: l => "",
    exportFontStyleTag: () => "<style/>",
  };
  const keys = Object.keys(env);
  return new Function(...keys, src + "\nreturn exportBoxHTML(arguments[arguments.length-1]);")
    (...keys.map(k => env[k]), box);
};

t("exportBoxHTML runs, and sizes its outer box to the box it is given", () => {
  const B = U.pdfBoxes(A4);
  const html = boxHTML(B.bleed);
  a(typeof html === "string" && html.length > 40, "exportBoxHTML produced nothing");
  const outer = /^<div [^>]*style="([^"]*)"/.exec(html);
  a(outer, "no outer div");
  a(outer[1].includes(`width:${B.bleed.w}px`), `outer width is not the bleed box: ${outer[1]}`);
  a(outer[1].includes(`height:${B.bleed.h}px`), `outer height is not the bleed box: ${outer[1]}`);
  a(outer[1].includes("overflow:hidden"), "the outer box does not clip — artwork would reach the marks band");
});

/* Rule 72 — the candidate answers must disagree. With a nonzero bleed the
   trim box and the bleed box are different sizes, so "the background is the
   trim" and "the background is whatever box we export" are separable. With a
   zero bleed they are the same string and this proves nothing. */
t("the background stops at the trim even when the exported box is the bleed", () => {
  const B = U.pdfBoxes(A4);
  a(B.bleed.w !== B.trim.w, "fixture fault: this canvas cannot separate trim from bleed");
  const html = boxHTML(B.bleed);
  const bg = new RegExp(`width:${B.trim.w}px;height:${B.trim.h}px;background:rgb\\(1,2,3\\)`);
  a(bg.test(html), "the canvas background is not painted at exactly the trim box");
  a(!html.includes(`height:${B.bleed.h}px;background:`), "the background was stretched to the bleed box");
});

/* The origin shift is the whole trick: one container carries the offset so
   every layer keeps the coordinates it is stored with. A writer that shifted
   each layer instead would be a second coordinate convention to maintain. */
t("layers keep their stored coordinates; one container carries the offset", () => {
  const B = U.pdfBoxes(A4);
  const html = boxHTML(B.bleed, [{ id: "L1", x: 137.4, y: -22.5, w: 300, h: 210 }]);
  a(html.includes("left:137.4px;top:-22.5px"), "a layer's stored coordinates were rewritten");
  a(html.includes(`left:${-B.bleed.x}px;top:${-B.bleed.y}px`),
    "no container carries the box offset — the artwork would be drawn at the wrong origin");
  a(html.includes("<i>L1</i>"), "the layer's own markup never reached the output");
});

t("hidden layers are omitted, exactly as exportHTML omits them", () => {
  const B = U.pdfBoxes(A4);
  const html = boxHTML(B.bleed, [{ id: "L1", x: 0, y: 0, w: 10, h: 10, hidden: true },
                                 { id: "L2", x: 5, y: 5, w: 10, h: 10 }]);
  a(!html.includes("<i>L1</i>"), "a hidden layer was exported");
  a(html.includes("<i>L2</i>"), "a visible layer was dropped");
});

/* Rule 61 — two implementations of the same thing must mean the same thing,
   and that is worth its own assertion. exportHTML keeps its own copy of the
   font preamble because poster-fixes.test.mjs pins `fcEmbeddedFontCSS` inside
   it; this checks the PDF path reaches the same two sources rather than
   drifting into a build where only one export embeds fonts. */
t("both export assemblies embed fonts from the same two sources", () => {
  const tag = codeOnly(grab(poster, "exportFontStyleTag"));
  a(/__fcInlinedFontCSS/.test(tag), "exportFontStyleTag does not use the warmed inlined CSS");
  a(/fcEmbeddedFontCSS/.test(tag), "exportFontStyleTag does not fall back to local @font-face rules");
  a(/exportFontStyleTag\s*\(/.test(codeOnly(grab(poster, "exportBoxHTML"))),
    "the PDF assembly does not embed fonts at all");
});

/* ---------------- 6. the wiring ---------------- */

/* Rule 90 — a presence check on the name is satisfied by the GUARD. Match the
   awaited CALL, and assert the ORDER, because the whole reason the preload
   exists is that a snapshot taken mid-swap captures the fallback face. */
t("the PDF export awaits the font preload BEFORE it rasterises", () => {
  const fn = grab(poster, "exportPDF");
  a(/pdfBytes|pdfBoxes/.test(fn), "exportPDF is not the real function in this build");
  const call = fn.search(/await\s+F\.preload\s*\(/);
  a(call >= 0, "exportPDF does not await FCFonts.preload — the PDF would bake the fallback face");
  const draw = fn.search(/drawImage|exportBoxHTML/);
  a(draw > call, "exportPDF rasterises before the fonts are awaited");
});

/* The survivor this assertion exists for: rasterising the TRIM box inside a
   bleed-sized sheet leaves every other assertion in this file green and drops
   the bleed from the PDF entirely — which is the whole item. Rule 32: matched
   in a bounded window, not across the document. */
t("exportPDF rasterises the BLEED box, not the trim", () => {
  const fn = grab(poster, "exportPDF");
  a(/exportBoxHTML/.test(fn), "exportPDF is not the real function in this build");
  const svg = /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\$\{([^}]*)\}" height="\$\{([^}]*)\}"/.exec(fn);
  a(svg, "exportPDF does not build a sized export SVG");
  a(/\bB\.w\b/.test(svg[1]) && /\bB\.h\b/.test(svg[2]),
    `the export SVG is sized ${svg[1]}×${svg[2]}, not the bleed box`);
  a(/exportBoxHTML\(\s*B\s*\)/.test(fn),
    "exportBoxHTML is handed a box that is not the bleed box");
  const bDecl = /const B = ([^;]+);/.exec(fn);
  a(bDecl && /boxes\.bleed/.test(bDecl[1]), `B is ${bDecl && bDecl[1]}, not boxes.bleed`);
});

/* Rule 44 — an async command with no catch that toasts leaves a bug report
   saying "it does nothing". Rule 51 — and a SILENT fallback restores the
   original bug with nothing on screen to report. */
t("the PDF export reports its failures and does not fall back silently", () => {
  const fn = grab(poster, "exportPDF");
  /* Rule 44 asks for a catch that TOASTS. A catch that merely exists, or one
     whose message has been deleted leaving the console.warn, is the bug report
     that says "it does nothing" — and it survived this assertion in its first
     form, which only checked that the word `catch` was present. */
  const cIdx = fn.lastIndexOf("catch");
  a(cIdx > 0, "exportPDF has no catch — a throw would be an invisible unhandled rejection");
  const tail = fn.slice(cIdx);
  a(/toast\(\s*["`]/.test(tail), "exportPDF's catch does not toast — the failure would be silent");
  a((fn.match(/toast\(/g) || []).length >= 2, "exportPDF has fewer than two distinct messages");
  /* Rule 45 — a test that reads source cannot tell whether a branch is
     REACHABLE, and an unreachable fallback reads exactly like a reachable one.
     Matching the bare name `CompressionStream` stayed green against
     `if (false){ … }`, so match the capability TEST that gates it. */
  const enc = grab(poster, "pdfImageStream");
  a(/typeof CompressionStream === "function"/.test(enc),
    "the lossless encoder is not gated on a real capability test — it may be unreachable");
  a(/new CompressionStream\(\s*"deflate"\s*\)/.test(enc),
    "the lossless path does not produce zlib-wrapped deflate, which is what /FlateDecode reads");
  a(/DCTDecode/.test(enc), "there is no fallback encoder");
  a(/toast\(/.test(enc), "the JPEG fallback is silent — rule 51");
});

/* The legacy path is KEPT, deliberately. It is the only route to a vector PDF
   (the browser's own print-to-PDF emits vector text), and its one-page
   guarantee is the print stylesheet rule below. Item 3 does not lift that rule
   because item 3 does not use window.print() at all. */
t("the legacy print button is untouched and still clips at the trim", () => {
  const i = poster.indexOf('$("#printBtn").onclick');
  a(i > 0, "the legacy print handler has been removed — its font preload went with it");
  const win = poster.slice(i, i + 1600);
  a(/@page/.test(win) && /PX_PER_IN/.test(win), "the legacy @page rule changed");
  a(/\bprint\(\)/.test(win), "the legacy handler no longer prints");
  a(/#canvasEl\{[^}]*clip-path:inset\(0\)\s*!important/.test(poster),
    "the print stylesheet's trim clip is gone — the legacy path can now paginate");
});

t("the PDF button exists, is wired, and is not the print button", () => {
  a(/id="pdfBtn"/.test(poster), "no #pdfBtn in the toolbar");
  a(/\$\("#pdfBtn"\)\.onclick/.test(poster), "#pdfBtn is not wired to anything");
  a(/id="printBtn"/.test(poster), "the legacy print button was removed from the toolbar");
});

/* The honest label. The output is a high-DPI raster inside a correctly sized
   PDF wrapper; the backlog asked for vector and this item does not deliver it.
   A button that says otherwise is the claim rule 6 exists to stop. */
/* Matched over the WHOLE element, not the opening tag. When the buttons moved
   into the export menu the description became a child <span>, and an assertion
   scoped to `<button …>` stopped being able to see the very words it exists to
   police — it would have passed a menu item reading "true vector output". */
t("the button does not claim vector output", () => {
  const i = poster.indexOf('id="pdfBtn"');
  a(i > 0, "no #pdfBtn markup");
  const start = poster.lastIndexOf("<button", i);
  const end = poster.indexOf("</button>", i);
  a(start > 0 && end > start, "the #pdfBtn element is not well formed");
  const el = poster.slice(start, end + 9);
  a(!/vector/i.test(el), "the PDF button claims vector output, which this writer does not produce");
  a(/bleed/i.test(el), "the PDF button does not say what it is for");
  /* FlowCraft 1.6: words and shapes are real by default (flowcraft-poster-pdf.js, checks/test_pdf.py). What this
     writer makes is still one picture, and the choice of colours beside the button has to say so. */
  const pick = poster.slice(poster.indexOf('id="pdfColor"'), poster.indexOf("</select>", poster.indexOf('id="pdfColor"')));
  a(/value="rgb">[^<]*one picture/i.test(pick), "the choice does not say that this PDF is one picture");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Crop and registration marks — Poster Wave 1, item 2.
 *
 * Item 3 reserved the paper these are drawn on: the MediaBox is the trim plus
 * twice (bleed + PDF_MARK_RESERVE_MM), so there is a 5 mm band of bare white
 * outside the BleedBox on every side. That decision is what makes this item a
 * drawing job rather than a re-architecture, and it was confirmed against a
 * real export before this suite was written.
 *
 * Two decisions worth stating, because both are places where a mark can LOOK
 * right and be useless:
 *
 *  • Marks are VECTOR operators appended to the content stream, never pixels
 *    in the raster. The raster covers the BleedBox only; a mark baked into it
 *    could not reach the band it belongs in, and would resample with the DPI.
 *  • Marks are drawn in /Separation /All, not in black. That is the whole
 *    point of a registration mark: it has to appear on EVERY plate so the
 *    plates can be aligned against each other. A bullseye drawn in DeviceRGB
 *    black separates onto K alone, which is a decoration, not a registration
 *    mark — and it is indistinguishable from the real thing on screen.
 *
 * What this CANNOT cover, and a viewer must: that the marks are visible at
 * 0.25 pt on a real RIP, and that /Separation /All is honoured rather than
 * silently converted.
 *
 * Run against a different build with:  FC_POSTER=… node crop-marks.test.mjs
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
                "PDF_MARK_RESERVE_MM", "MARK_LEN_MM", "MARK_WEIGHT_PT",
                "REG_RADIUS_MM", "REG_CROSS_MM", "PDF_SOURCE_PROFILE", "PDF_MAX_TAC"];
const NAMES = ["mmToPx", "pxToMm", "pxToPt", "bleedPx", "bleedBox", "pdfBoxes",
               "pdfMarksOps", "pdfBytes"];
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

const A4  = { w: 794, h: 1123, bleed: 3 * (96 / 25.4) };
const ODD = { w: 837, h: 1291, bleed: 7.3 * (96 / 25.4) };
const NOBLEED = { w: 837, h: 1291, bleed: 0 };
const IMG = { bytes: new Uint8Array([1,2,3,4]), w: 4, h: 4, filter: "FlateDecode" };
const asText = u8 => Buffer.from(u8).toString("latin1");
const bytesFor = c => asText(U.pdfBytes(U.pdfBoxes(c), IMG));

/* Every `x y m x y l S` in a fragment, as numbers. */
const segsOf = src => [...src.matchAll(/([-\d.]+)\s+([-\d.]+)\s+m\s+([-\d.]+)\s+([-\d.]+)\s+l\s+S/g)]
  .map(m => m.slice(1).map(Number));
/* The marks fragment for a canvas, produced by RUNNING the generator. */
const opsFor = c => {
  const B = U.pdfBoxes(c);
  const W = U.pxToPt(B.media.w), H = U.pxToPt(B.media.h);
  return { ops: U.pdfMarksOps(W, H, U.pxToPt(B.reserve), U.pxToPt(-B.media.x)),
           W, H, rIn: U.pxToPt(B.reserve), tIn: U.pxToPt(-B.media.x) };
};

/* ---------------- 1. the constants ---------------- */

/* Rule 24 — read from the source, never restated. Rule 71 — and paired with a
   flat bound, since a derived check moves with a sabotage on the constant. */
t("the mark geometry is named, and every piece of it fits the reserved band", () => {
  a(U.PDF_MARK_RESERVE_MM === 5, `PDF_MARK_RESERVE_MM is ${U.PDF_MARK_RESERVE_MM}, not 5 — item 3 set this`);
  a(U.MARK_LEN_MM === 4, `MARK_LEN_MM is ${U.MARK_LEN_MM}, not 4`);
  a(U.REG_RADIUS_MM === 1.5, `REG_RADIUS_MM is ${U.REG_RADIUS_MM}, not 1.5`);
  a(U.REG_CROSS_MM === 2.25, `REG_CROSS_MM is ${U.REG_CROSS_MM}, not 2.25`);
  a(U.MARK_WEIGHT_PT === 0.25, `MARK_WEIGHT_PT is ${U.MARK_WEIGHT_PT}, not the 0.25pt prepress hairline`);
  /* A crop mark runs inward from the sheet edge to the bleed line, so it must
     be shorter than the band; a registration mark is centred in the band, so
     its half-extent must clear HALF the band. Two different bounds. */
  a(U.MARK_LEN_MM < U.PDF_MARK_RESERVE_MM,
    "crop marks are longer than the reserved band — they would run off the sheet");
  a(U.REG_CROSS_MM < U.PDF_MARK_RESERVE_MM / 2,
    "the registration crosshair is wider than half the band — it would cross the bleed line or the sheet edge");
  a(U.REG_RADIUS_MM < U.REG_CROSS_MM, "the crosshair does not extend past the circle");
});

/* ---------------- 2. crop marks ---------------- */

t("pdfMarksOps runs and draws eight crop marks, two per corner", () => {
  const { ops } = opsFor(A4);
  a(typeof ops === "string" && ops.length > 40, "pdfMarksOps produced nothing");
  const segs = segsOf(ops);
  a(segs.length >= 8, `only ${segs.length} line segments — a crop mark per trim line needs 8`);
  const axis = segs.slice(0, 8).map(([x1,y1,x2,y2]) => (Math.abs(y1-y2) < 1e-6 ? "h" : Math.abs(x1-x2) < 1e-6 ? "v" : "?"));
  a(!axis.includes("?"), "a crop mark is neither horizontal nor vertical");
  a(axis.filter(v => v === "h").length === 4 && axis.filter(v => v === "v").length === 4,
    `crop marks split ${axis.join("")} — expected four horizontal and four vertical`);
});

/* THE assertion for this item. A mark inside the bleed box is printed over
   artwork; a mark outside the media box is not on the sheet at all. Rule 72 —
   the fixture has a nonzero bleed AND a nonzero reserve, so "outside the trim",
   "outside the bleed" and "inside the sheet" are three different bounds. */
t("every mark lies outside the bleed box and inside the sheet", () => {
  for (const c of [A4, ODD, NOBLEED]){
    const { ops, W, H, rIn } = opsFor(c);
    const pts = [];
    for (const [x1,y1,x2,y2] of segsOf(ops)) pts.push([x1,y1],[x2,y2]);
    for (const m of ops.matchAll(/([-\d.]+)\s+([-\d.]+)\s+(?:m|l|c)\b/g)) pts.push([+m[1], +m[2]]);
    a(pts.length > 0, "no mark geometry at all");
    /* The operators are written at four decimal places, so a point sitting
       exactly ON the bleed edge — which every crop mark's inner end does by
       design — rounds to either side of it. The tolerance has to clear that
       rounding (5e-5) while staying far below any real geometry here, the
       smallest of which is 0.7pt. */
    const EPS = 1e-3;
    for (const [x, y] of pts){
      a(x >= -EPS && x <= W + EPS && y >= -EPS && y <= H + EPS,
        `a mark point (${x}, ${y}) is off the sheet ${W}×${H}`);
      const insideBleed = x > rIn + EPS && x < W - rIn - EPS && y > rIn + EPS && y < H - rIn - EPS;
      a(!insideBleed, `a mark point (${x}, ${y}) is INSIDE the bleed box — it would print over artwork`);
    }
  }
});

/* A crop mark is only a crop mark if it is collinear with a trim edge. One
   that merely sits in the band is a tick in the margin. */
t("each crop mark is collinear with a trim edge and stops at the bleed line", () => {
  const { ops, W, H, rIn, tIn } = opsFor(A4);
  const trimX = [tIn, W - tIn], trimY = [tIn, H - tIn];
  const eq = (v, list) => list.some(u => Math.abs(u - v) < 1e-4);
  let horiz = 0, vert = 0;
  for (const [x1,y1,x2,y2] of segsOf(ops).slice(0, 8)){
    if (Math.abs(y1 - y2) < 1e-6){
      a(eq(y1, trimY), `a horizontal crop mark sits at y=${y1}, which is not a trim edge`);
      const inner = Math.max(x1, x2) < W / 2 ? Math.max(x1, x2) : Math.min(x1, x2);
      a(eq(inner, [rIn, W - rIn]), `a horizontal crop mark's inner end is ${inner}, not the bleed line`);
      horiz++;
    } else {
      a(eq(x1, trimX), `a vertical crop mark sits at x=${x1}, which is not a trim edge`);
      const inner = Math.max(y1, y2) < H / 2 ? Math.max(y1, y2) : Math.min(y1, y2);
      a(eq(inner, [rIn, H - rIn]), `a vertical crop mark's inner end is ${inner}, not the bleed line`);
      vert++;
    }
  }
  a(horiz === 4 && vert === 4, `${horiz} horizontal and ${vert} vertical marks`);
});

/* Rule 71 — flat absolute twin. A4 at 3mm bleed and a 5mm reserve: the left
   crop marks run from 2.8346 pt to 14.1732 pt. These numbers do not move. */
t("A4's left crop marks span 2.8346..14.1732 pt — flat bound", () => {
  const { ops } = opsFor(A4);
  const segs = segsOf(ops);
  const { W, H, tIn } = opsFor(A4);
  const onTrimY = y => Math.abs(y - tIn) < 1e-3 || Math.abs(y - (H - tIn)) < 1e-3;
  /* Collinear with a trim edge is what MAKES it a crop mark. Selecting on
     "horizontal and near the left" instead also caught the left registration
     mark's crosshair, which is horizontal and sits in the same band. */
  const left = segs.filter(([x1,y1,x2,y2]) => Math.abs(y1-y2) < 1e-6 && onTrimY(y1) && Math.max(x1,x2) < W/2);
  a(left.length === 2, `${left.length} crop marks on the left edge, not 2`);
  for (const [x1,,x2] of left){
    near(Math.min(x1,x2), 2.8346, 0.002, "outer end of a left crop mark");
    near(Math.max(x1,x2), 14.1732, 0.002, "inner end of a left crop mark");
  }
  const ys = left.map(s => s[1]).sort((u,v) => u-v);
  near(ys[0], 22.6772, 0.002, "bottom trim line");
  near(ys[1], 864.9272, 0.002, "top trim line");
});

/* Rule 18 — vary the thing under test. The marks follow the TRIM, and the trim
   moves inward as the bleed grows, so a generator that pinned them to the
   sheet would sit still here. */
t("crop marks follow the trim as the bleed changes", () => {
  const at = mm => {
    const { ops, W, H, tIn } = opsFor({ w: 837, h: 1291, bleed: U.mmToPx(mm) });
    const h = segsOf(ops).filter(([x1,y1,x2,y2]) =>
      Math.abs(y1-y2) < 1e-6 && Math.max(x1,x2) < W/2 &&
      (Math.abs(y1 - tIn) < 1e-3 || Math.abs(y1 - (H - tIn)) < 1e-3));
    a(h.length === 2, `expected 2 left crop marks, found ${h.length}`);
    return Math.min(...h.map(s => s[1]));
  };
  const a0 = at(0), a3 = at(3), a73 = at(7.3);
  near(a3 - a0, U.pxToPt(U.mmToPx(3)), 0.01, "bottom trim line at 3mm bleed");
  near(a73 - a0, U.pxToPt(U.mmToPx(7.3)), 0.01, "bottom trim line at 7.3mm bleed");
  a(a73 > a3 && a3 > a0, "the crop marks do not move with the bleed");
});

/* ---------------- 3. registration marks ---------------- */

t("there is a registration mark centred in each of the four bands", () => {
  const { ops, W, H, rIn } = opsFor(A4);
  const centres = [[rIn/2, H/2], [W - rIn/2, H/2], [W/2, rIn/2], [W/2, H - rIn/2]];
  const pts = [...ops.matchAll(/([-\d.]+)\s+([-\d.]+)\s+(?:m|l|c)\b/g)].map(m => [+m[1], +m[2]]);
  for (const [cx, cy] of centres){
    const near_ = pts.filter(([x,y]) => Math.hypot(x-cx, y-cy) < U.pxToPt(U.mmToPx(U.REG_CROSS_MM)) + 0.01);
    a(near_.length >= 4, `no registration mark near (${cx.toFixed(2)}, ${cy.toFixed(2)}) — found ${near_.length} points`);
  }
});

t("the registration mark is a circle with a crosshair, at the named size", () => {
  const { ops, rIn, H } = opsFor(A4);
  a(/\bc\b/.test(ops), "there are no curve operators — the bullseye has no circle");
  const cx = rIn/2, cy = H/2;
  const r = U.pxToPt(U.mmToPx(U.REG_RADIUS_MM));
  const cross = U.pxToPt(U.mmToPx(U.REG_CROSS_MM));
  const segs = segsOf(ops).filter(([x1,y1,x2,y2]) => Math.hypot((x1+x2)/2-cx, (y1+y2)/2-cy) < 0.01);
  a(segs.length === 2, `the crosshair at the left band has ${segs.length} strokes, not 2`);
  const lens = segs.map(([x1,y1,x2,y2]) => Math.hypot(x2-x1, y2-y1)).sort((u,v)=>u-v);
  near(lens[0], 2*cross, 0.01, "crosshair length");
  near(lens[1], 2*cross, 0.01, "crosshair length");
  a(cross > r, "the crosshair does not reach past the circle");
  near(r, 4.2520, 0.002, "registration circle radius in pt — flat bound");
});

/* Rule 88 — the circle was asserted by the presence of a `c` operator, and
   two sabotages walked straight through that: drawing the bullseye at the
   CROSSHAIR radius, and a Bézier control ratio of 0.2 instead of 0.5523, which
   makes a visibly lozenge-shaped "circle". Both left a `c` in the stream. So
   evaluate the curves: a Bézier circle's midpoint sits at r from the centre,
   and a wrong control ratio moves it by 19%. */
const circlesOf = ops => ops.split("\n")
  .filter(l => / m /.test(l) && /c\s+S\s*$/.test(l.trim()))
  .map(l => {
    const v = l.match(/[-\d.]+/g).map(Number);
    a(v.length === 26, `a circle has ${v.length} numbers, not the 26 of four Béziers`);
    let P = [v[0], v[1]];
    const on = [], mid = [];
    for (let i = 0; i < 4; i++){
      const c1 = [v[2+6*i], v[3+6*i]], c2 = [v[4+6*i], v[5+6*i]], p3 = [v[6+6*i], v[7+6*i]];
      mid.push([(P[0] + 3*c1[0] + 3*c2[0] + p3[0]) / 8, (P[1] + 3*c1[1] + 3*c2[1] + p3[1]) / 8]);
      on.push(p3); P = p3;
    }
    const cx = on.reduce((t, q) => t + q[0], 0) / 4, cy = on.reduce((t, q) => t + q[1], 0) / 4;
    return { cx, cy,
             onR: on.map(q => Math.hypot(q[0]-cx, q[1]-cy)),
             midR: mid.map(q => Math.hypot(q[0]-cx, q[1]-cy)) };
  });

t("the bullseye is a real circle at the named radius, not just a curve operator", () => {
  const { ops } = opsFor(A4);
  const cs = circlesOf(ops);
  a(cs.length === 4, `${cs.length} circles, not one per band`);
  const r = U.pxToPt(U.mmToPx(U.REG_RADIUS_MM));
  for (const c of cs){
    for (const v of c.onR) near(v, r, 0.01, "a circle's on-curve radius");
    /* A cubic Bézier circle is accurate to 0.027% at the arc midpoint. At a
       control ratio of 0.2 the midpoint falls to 0.81r, so 1% separates a
       circle from a lozenge without being brittle about the exact constant. */
    for (const v of c.midR) near(v, r, r * 0.01, "a circle's midpoint radius — the arc is not round");
  }
  near(cs[0].onR[0], 4.2520, 0.002, "registration circle radius in pt — flat bound");
});

/* An unbalanced q/Q leaves the All separation and the 0.25pt width set for
   whatever is drawn next — item 6's preflight furniture, or anything a later
   wave appends — and a content stream with more q than Q is malformed. */
t("the marks save and restore the graphics state they change", () => {
  const { ops } = opsFor(A4);
  const q = (ops.match(/\bq\b/g) || []).length, Q = (ops.match(/\bQ\b/g) || []).length;
  a(q === 1 && Q === 1, `the marks fragment has ${q} q and ${Q} Q — the state is not balanced`);
  a(/^\s*q\b/.test(ops), "the fragment does not open with q, so it changes state it did not save");
  a(/\bQ\s*$/.test(ops.trim() + " ") || /Q\s*$/.test(ops.trimEnd()), "the fragment does not end with Q");
  const pdf = bytesFor(A4);
  const i = pdf.indexOf("stream\n1 1 1 rg"), j = pdf.indexOf("endstream", i);
  const content = pdf.slice(i, j);
  const cq = (content.match(/\bq\b/g) || []).length, cQ = (content.match(/\bQ\b/g) || []).length;
  a(cq === cQ, `the whole content stream has ${cq} q and ${cQ} Q — it is malformed`);
});

/* ---------------- 4. the ink they are drawn in ---------------- */

/* The one that separates a registration mark from a decoration. Drawn in
   DeviceRGB black it lands on the K plate alone and is useless for aligning
   plates — and looks identical on screen, which is why this is asserted on the
   colour operator and on the colourspace object, not on appearance. */
t("marks are drawn in /Separation /All, not in black", () => {
  const { ops } = opsFor(A4);
  a(/\/All\s+CS/.test(ops), "the stroke colourspace is never set to the All separation");
  a(/\bSCN\b/.test(ops), "the tint is set with SC rather than SCN — wrong operator for a Separation");
  a(!/\b0\s+0\s+0\s+RG\b/.test(ops) && !/\b0\s+g\b/.test(ops),
    "the marks are stroked in black — they would separate onto the K plate alone");
  const pdf = bytesFor(A4);
  a(/\/Separation\s*\/All\s*\/DeviceCMYK/.test(pdf),
    "the file has no /Separation /All colourspace for the marks to use");
  a(/\/FunctionType\s+2/.test(pdf), "the separation has no tint transform function");
  const c1 = /\/C1\s*\[([^\]]*)\]/.exec(pdf);
  a(c1, "the tint transform has no /C1");
  const vals = c1[1].trim().split(/\s+/).map(Number);
  a(vals.length === 4 && vals.every(v => v === 1),
    `/C1 is [${c1[1].trim()}] — a full tint must put ink on ALL four plates`);
  a(/\/ColorSpace\s*<<\s*\/All\s+\d+\s+0\s+R/.test(pdf),
    "the page resources do not expose the All separation, so /All CS refers to nothing");
});

t("the marks are hairlines at the named weight", () => {
  const { ops } = opsFor(A4);
  const m = /([\d.]+)\s+w\b/.exec(ops);
  a(m, "the mark fragment never sets a line width");
  near(Number(m[1]), U.MARK_WEIGHT_PT, 1e-6, "mark line width");
  near(Number(m[1]), 0.25, 1e-6, "mark line width in pt — flat bound");
});

/* ---------------- 5. where they are, and are not ---------------- */

t("the marks reach the page, after the artwork", () => {
  const pdf = bytesFor(A4);
  const art = pdf.indexOf("/Im0 Do Q");
  const marks = pdf.search(/\/All\s+CS/);
  a(art > 0, "the artwork placement is gone");
  a(marks > 0, "the marks never reach the content stream");
  a(marks > art, "the marks are drawn before the artwork and would be covered by it");
});

/* Rule 18, two-sided: a document with no bleed still gets marks, and the whole
   fragment scales with the sheet rather than being a fixed template. */
t("marks are emitted at every bleed, including none", () => {
  for (const c of [A4, ODD, NOBLEED]){
    const pdf = bytesFor(c);
    a(/\/All\s+CS/.test(pdf), `no marks in the PDF for bleed ${c.bleed}`);
    a(!/NaN|Infinity|undefined/.test(pdf), `NaN reached the marks for bleed ${c.bleed}`);
  }
});

/* Item 2's other half: "on export only, never on canvas". The raster covers
   the BLEED box, so a mark drawn into it could not reach the band at all —
   and would resample with the DPI instead of staying a hairline. */
t("no mark is drawn into the raster or onto the canvas", () => {
  for (const n of ["exportBoxHTML", "exportPNG", "exportHTML", "renderGuides", "exportPDF"]){
    const fn = codeOnly(grab(poster, n));
    a(!/pdfMarksOps|MARK_LEN_MM|REG_RADIUS_MM/.test(fn),
      `${n} draws crop marks — item 2 is export-only, and the raster cannot reach the reserve band`);
  }
  a(/pdfMarksOps\s*\(/.test(codeOnly(grab(poster, "pdfBytes"))),
    "pdfBytes does not call pdfMarksOps — the marks are built and never used");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

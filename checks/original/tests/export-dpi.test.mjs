/* Export DPI — Poster Wave 1, item 4.
 *
 * The backlog asks for "a stated bound and a measurement, not a number that
 * looks right", and that phrase is the whole design brief. A dropdown reading
 * "600 DPI" is a label; what makes it a resolution is that the raster actually
 * contains that many pixels per inch, that the page is the same physical size
 * whichever value is chosen, and that a value which cannot fit is REDUCED and
 * reported rather than promised.
 *
 * The failure this suite exists to prevent is the classic one: wiring the
 * control to the page geometry instead of the sample count, so that picking
 * 600 DPI produces a poster twice the size at the same resolution. On screen
 * that looks like it worked.
 *
 * Item 4 does NOT add a constant. `exportPDF(dpi)` and `pdfFitDpi(w, h, dpi)`
 * have taken the argument since item 3; this wires a control to a seam that
 * already existed, and extracts `pdfRasterSize` so the arithmetic can be
 * measured in Node rather than only inside an async browser function.
 *
 * NOT item 4: the effective resolution of PLACED IMAGES. A page rendered at
 * 600 DPI does not put detail into a 200px logo, and reporting that is item
 * 6's first bullet — "images under the target DPI". The seam is named in
 * BACKLOG-POSTER; it is not half-built here.
 *
 * Run against a different build with:  FC_POSTER=… node export-dpi.test.mjs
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
                "REG_RADIUS_MM", "REG_CROSS_MM", "PDF_DEFAULT_DPI",
                "PDF_MAX_SIDE_PX", "PDF_DPI_CHOICES", "PDF_DPI_KEY", "PDF_SOURCE_PROFILE", "PDF_MAX_TAC"];
const NAMES = ["mmToPx", "pxToMm", "pxToPt", "bleedPx", "bleedBox", "pdfBoxes",
               "pdfFitDpi", "pdfRasterSize", "pdfMarksOps", "pdfBytes"];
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
const A0  = { w: 3179, h: 4494, bleed: 3 * (96 / 25.4) };
const ODD = { w: 837, h: 1291, bleed: 7.3 * (96 / 25.4) };
const IMG = { bytes: new Uint8Array([1,2,3,4]), w: 4, h: 4, filter: "FlateDecode" };
const rasterFor = (c, dpi) => { const B = U.pdfBoxes(c).bleed; return U.pdfRasterSize(B.w, B.h, dpi); };

/* ---------------- 1. the choices ---------------- */

t("the DPI choices are named, ordered, and include the default", () => {
  const ch = U.PDF_DPI_CHOICES;
  a(Array.isArray(ch) && ch.length >= 2, `PDF_DPI_CHOICES is ${JSON.stringify(ch)}`);
  a(ch.every(v => Number.isInteger(v) && v > 0), "a DPI choice is not a positive integer");
  a(ch.every((v, i) => i === 0 || v > ch[i-1]), "the choices are not in ascending order");
  a(ch.includes(U.PDF_DEFAULT_DPI),
    `the default ${U.PDF_DEFAULT_DPI} is not among the choices ${JSON.stringify(ch)}`);
  /* Flat twin (rule 71): a derived check moves with a sabotage on the list. */
  a(JSON.stringify(ch) === "[150,300,600]", `the choices are ${JSON.stringify(ch)}, not [150,300,600]`);
});

/* Item 4 wires a control to a seam that already exists. A third unit constant
   beside PX_PER_IN is exactly what item 1 removed and item 3 refused to
   reintroduce. */
t("item 4 adds no new unit constant", () => {
  a(U.PX_PER_IN === 96, "PX_PER_IN moved");
  a(U.PT_PER_IN === 72, "PT_PER_IN moved");
  const src = codeOnly(grab(poster, "pdfRasterSize"));
  a(/PX_PER_IN/.test(src), "pdfRasterSize does not scale against PX_PER_IN");
  a(!/\b96\b/.test(src), "pdfRasterSize carries a bare 96");
  a(/pdfFitDpi\s*\(/.test(src), "pdfRasterSize does not go through the fitter, so the cap is bypassed");
});

/* ---------------- 2. the measurement ---------------- */

/* THE flat bound, and it is not a number that looks right: 2552 × 3580 is what
   was DECOMPRESSED out of a real browser export in W1e. The Node arithmetic is
   pinned to a measurement of the shipped path. */
t("A4 at 300 DPI is 2552 × 3580 px — the size measured off a real export", () => {
  const r = rasterFor(A4, 300);
  a(r.w === 2552 && r.h === 3580, `got ${r.w}×${r.h}, not the measured 2552×3580`);
  a(r.dpi === 300, `the fitter changed 300 to ${r.dpi} on A4, which fits comfortably`);
});

/* A resolution control multiplies the SAMPLE COUNT. If it multiplied the page
   geometry instead — the classic miswiring — the pixel count would also grow,
   and this assertion alone would not catch it. The page-size assertion below
   is the other half; neither is sufficient on its own. */
t("the pixel count scales with the DPI, on both axes", () => {
  for (const c of [A4, ODD]){
    const lo = rasterFor(c, 150), mid = rasterFor(c, 300), hi = rasterFor(c, 600);
    near(mid.w / lo.w, 2, 0.005, "300 vs 150 on the width");
    near(mid.h / lo.h, 2, 0.005, "300 vs 150 on the height");
    near(hi.w / mid.w, 2, 0.005, "600 vs 300 on the width");
    near(hi.h / mid.h, 2, 0.005, "600 vs 300 on the height");
  }
  /* Flat twins for the other two choices on A4. */
  const lo = rasterFor(A4, 150), hi = rasterFor(A4, 600);
  a(lo.w === 1276 && lo.h === 1790, `150 DPI gives ${lo.w}×${lo.h}, not 1276×1790`);
  a(hi.w === 5104 && hi.h === 7160, `600 DPI gives ${hi.w}×${hi.h}, not 5104×7160`);
});

/* The half that catches the miswiring. A resolution control must not touch the
   page. Asserted on the bytes, because that is the artefact a printer opens. */
t("the page is the same physical size at every DPI", () => {
  const box = dpi => {
    /* pdfBytes takes no dpi at all, by construction — so this also checks that
       nobody has threaded one in. */
    const s = Buffer.from(U.pdfBytes(U.pdfBoxes(A4), { ...IMG, w: rasterFor(A4, dpi).w, h: rasterFor(A4, dpi).h }))
      .toString("latin1");
    return /\/MediaBox\s*\[([^\]]*)\]/.exec(s)[1].trim();
  };
  const at150 = box(150), at300 = box(300), at600 = box(600);
  a(at150 === at300 && at300 === at600,
    `the MediaBox changes with the DPI: 150 -> [${at150}], 600 -> [${at600}] — the control is wired to the page, not the samples`);
  a(at300 === "0 0 640.8543 887.6043", `the A4 MediaBox is [${at300}], not the measured 640.8543 × 887.6043`);
  a(!/\bdpi\b/i.test(codeOnly(grab(poster, "pdfBytes"))),
    "pdfBytes reads a DPI — page geometry must not depend on resolution");
});

/* Rule 62 — the stated bound. A0 at 600 DPI is 20010 px on the long side,
   past any browser canvas, so the honest answer is a lower DPI and a report,
   not a promise. */
t("a DPI that cannot fit is reduced, and what comes back actually fits", () => {
  const r = rasterFor(A0, 600);
  a(r.dpi < 600, `A0 at 600 DPI came back as ${r.dpi} — the cap is not applied`);
  a(r.w <= U.PDF_MAX_SIDE_PX && r.h <= U.PDF_MAX_SIDE_PX,
    `the reduced raster is still ${r.w}×${r.h}, over the ${U.PDF_MAX_SIDE_PX} cap`);
  a(r.dpi === 348, `A0 at 600 DPI fits at ${r.dpi} DPI, not the computed 348`);
  const ok = rasterFor(A0, 300);
  a(ok.dpi === 300, `A0 at 300 DPI was reduced to ${ok.dpi} and should not have been`);
});

t("every offered choice is honoured or reduced, never silently ignored", () => {
  for (const c of [A4, ODD, A0])
    for (const d of U.PDF_DPI_CHOICES){
      const r = rasterFor(c, d);
      a(r.dpi <= d, `asking for ${d} returned a HIGHER ${r.dpi}`);
      a(r.w >= 1 && r.h >= 1 && Number.isInteger(r.w) && Number.isInteger(r.h),
        `raster ${r.w}×${r.h} is not a whole number of pixels`);
    }
});

/* ---------------- 3. the control ---------------- */

t("the resolution control lives in the export menu, with the named choices", () => {
  const i = poster.indexOf('<div id="exportMenu"');
  a(i > 0, "there is no export menu in this build");
  const menu = poster.slice(i, poster.indexOf("\n</div>", i) + 7);
  a(/<select[^>]*id="pdfDpi"/.test(menu), "there is no #pdfDpi control in the export menu");
  const opts = [...menu.matchAll(/<option[^>]*value="(\d+)"/g)].map(m => +m[1]);
  a(JSON.stringify(opts) === JSON.stringify(U.PDF_DPI_CHOICES),
    `the menu offers ${JSON.stringify(opts)}, the source says ${JSON.stringify(U.PDF_DPI_CHOICES)}`);
  const sel = /<option[^>]*value="(\d+)"[^>]*selected/.exec(menu);
  a(sel && +sel[1] === U.PDF_DEFAULT_DPI,
    `the menu preselects ${sel && sel[1]}, not the default ${U.PDF_DEFAULT_DPI}`);
  a(/<label[^>]*for="pdfDpi"/.test(menu), "the control has no label");
});

/* Strict fake (rule 8): the reader must refuse anything not on the list,
   including a value someone has typed into the DOM by hand. */
const DECLS = ["PDF_DPI_CHOICES", "PDF_DEFAULT_DPI", "PDF_DPI_KEY"].map(declOf).join("\n");
/* wirePdfDpi delegates to wireExportPref — one implementation for both export
   preferences, so the subtle part (ignoring a stored value that is no longer
   on offer) cannot diverge between them (rules 53, 61). */
const PREF = grab(poster, "wireExportPref") + "\n";
const chosen = (value, present = true) => {
  const $ = sel => (present && sel === "#pdfDpi") ? { value } : null;
  return new Function("$", DECLS + grab(poster, "chosenExportDpi") + "\nreturn chosenExportDpi();")($);
};

t("the reader takes the control's value, and refuses anything else", () => {
  a(chosen("600") === 600, "a valid choice was not read");
  a(chosen("150") === 150, "a valid choice was not read");
  for (const bad of ["", "banana", "0", "-300", "1e9", "301", "72"])
    a(chosen(bad) === U.PDF_DEFAULT_DPI,
      `a value of ${JSON.stringify(bad)} produced ${chosen(bad)} rather than falling back to the default`);
  a(chosen("300", false) === U.PDF_DEFAULT_DPI, "an absent control does not fall back to the default");
});

/* The control has to reach the export, or it is decoration. */
t("the PDF export is given the chosen DPI, not the constant", () => {
  /* Item 5 added a colour argument beside the DPI. Widened to allow it, and
     no further: the DPI must still be the FIRST argument and must still come
     from the reader, or the control is decoration again (rule 99). */
  a(/\$\("#pdfBtn"\)\.onclick\s*=\s*\(\)\s*=>\s*exportPDF\(\s*chosenExportDpi\(\)\s*[,)]/.test(poster),
    "#pdfBtn does not pass chosenExportDpi() as its first argument, so the control does nothing");
  const fn = grab(poster, "exportPDF");
  a(/pdfRasterSize\s*\(/.test(fn), "exportPDF does not size its canvas through pdfRasterSize");
  /* Rule 95 — that the call is PRESENT does not mean its result is USED. A
     sabotage that kept the call and sized the canvas by hand survived this
     assertion in its first form, which is the whole reason pdfRasterSize was
     extracted: the measured arithmetic has to be the arithmetic that ships. */
  a(/cv\.width\s*=\s*size\.w\b/.test(fn) && /cv\.height\s*=\s*size\.h\b/.test(fn),
    "exportPDF sizes its canvas by hand rather than from pdfRasterSize — the measurement and the export can now drift");
  a(/const use = size\.dpi\b/.test(fn),
    "the DPI reported to the user is not the one pdfRasterSize settled on");
  a(/toast\(`PDF exported at \$\{/.test(fn), "exportPDF no longer reports the DPI it used");
});

/* ---------------- 4. the choice sticks ---------------- */

/* Follows the existing preference at line ~5937 — a single key, read inside a
   try, validated against a known range before it is applied. A stored value
   that is no longer offered must be ignored rather than selected. */
const wire = (stored) => {
  const el = { value: String(U.PDF_DEFAULT_DPI), _on: {},
               addEventListener: (ev, fn) => { el._on[ev] = fn; } };
  const store = { data: stored === undefined ? {} : { [U.PDF_DPI_KEY]: stored }, writes: 0 };
  const env = {
    $: sel => sel === "#pdfDpi" ? el : null,
    localStorage: {
      getItem: k => (k in store.data ? store.data[k] : null),
      setItem: (k, v) => { store.writes++; store.data[k] = String(v); },
    },
  };
  new Function("$", "localStorage",
    DECLS + PREF + grab(poster, "wirePdfDpi") + "\nwirePdfDpi();")(env.$, env.localStorage);
  return { el, store };
};

t("a saved resolution is restored on load", () => {
  const { el } = wire("600");
  a(el.value === "600", `the saved 600 was not restored — the control reads ${el.value}`);
});

t("a stored value that is not on offer is ignored, not selected", () => {
  for (const junk of ["banana", "0", "-1", "301", "99999", ""]){
    const { el } = wire(junk);
    a(el.value === String(U.PDF_DEFAULT_DPI),
      `a stored ${JSON.stringify(junk)} was applied, leaving the control at ${el.value}`);
  }
  const { el } = wire(undefined);
  a(el.value === String(U.PDF_DEFAULT_DPI), "an empty store did not leave the default in place");
});

t("changing the control saves it, and nothing is written before that", () => {
  const { el, store } = wire(undefined);
  a(store.writes === 0, "loading the control wrote to storage");
  a(typeof el._on.change === "function", "nothing listens for a change, so the choice never sticks");
  el.value = "150";
  el._on.change();
  a(store.data[U.PDF_DPI_KEY] === "150", `the change stored ${store.data[U.PDF_DPI_KEY]}, not 150`);
});

/* Rule 97 — "not applicable" is a third outcome: a page without the control
   must not throw at load and take every later handler with it. */
t("the wiring leaves a page without the control alone", () => {
  new Function("$", "localStorage",
    DECLS + PREF + grab(poster, "wirePdfDpi") + "\nwirePdfDpi();")(() => null, { getItem(){ return null; }, setItem(){} });
});

/* ---------------- 5. what must not move ---------------- */

t("PNG export is untouched by the resolution control", () => {
  const png = codeOnly(grab(poster, "exportPNG"));
  a(/toDataURL/.test(png), "exportPNG is not the real function in this build");
  a(!/chosenExportDpi|pdfDpi|PDF_DPI_CHOICES/.test(png),
    "PNG export now reads the print resolution — PNG is trim-sized and screen-scaled by decision");
  a(!/bleed/i.test(png), "exportPNG now reads bleed");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

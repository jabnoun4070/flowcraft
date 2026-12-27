/* Poster's FC_EXPORT_SOURCE — the shared export dialog's view of the document.
 *
 * THE DEFECT THIS SUITE EXISTS FOR, measured by executing the function rather
 * than reading it (rule 88): `svgString` called `buildExportSVG` and then
 * `exportSVGString`, NEITHER OF WHICH EXISTS in Poster — the only mentions in
 * the file were the two guards naming them — and fell through to serialising
 * `document.querySelector("#stage svg")`. The only SVG inside `#stage` is
 * `<svg id="guides">`. Poster's layers are DOM divs, so every preset in the
 * shared dialog (PNG, SVG, PDF, print) exported the GUIDE RECTANGLES. A probe
 * run against the shipped build returned the serialised overlay and none of
 * the document's text.
 *
 * The fix is Poster-local on purpose. `flowcraft-export.js` is imported by
 * Pro's `cloud-ui-pro.js` and by `flowcraft-data.html`; `flowcraft-cloud-ui.js`
 * is loaded by Proto and Schema as well as Poster. Neither is touched.
 *
 * What this CANNOT cover, and a browser must: whether the warm-up wrapper
 * actually runs before the dialog paints, and whether a foreignObject SVG
 * opens in Illustrator (it does not — see BACKLOG-POSTER).
 *
 * Run against a different build with:  FC_POSTER=… node export-source.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const asyncTests = [];
const ta = (n, fn) => asyncTests.push([n, fn]);

const poster = readFileSync(new URL(process.env.FC_POSTER || "../flowcraft-poster.html", import.meta.url), "utf8");

/* Rule 91 — widened for `async function`; this is an export path. */
const grab = (src, n) => {
  let i = src.indexOf(`\nfunction ${n}(`);
  if (i < 0) i = src.indexOf(`\nasync function ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
const sourceObj = () => {
  const m = /window\.FC_EXPORT_SOURCE = \{[\s\S]*?\n\};/.exec(poster);
  a(m, "window.FC_EXPORT_SOURCE is not in this build");
  return m[0];
};

/* Strict stubs (rules 8 and 43): each refuses exactly what the real helper
   would refuse, so a rig that is kinder than the code cannot hide a bug. The
   probes record what the build did rather than what it says it does. */
const BG = "rgb(1,2,3)";
function build(layers, opts, cache){
  const seen = { toasts: [], mapDuringBuild: "unset", defsCalled: 0 };
  const env = {
    doc: { canvas: { w: 794, h: 1123, bg1: BG }, layers: layers || [], title: "t" },
    canvasBG: () => BG,
    layerStyle: (l, i) => { if (!l || typeof l.x !== "number") throw new Error("layerStyle got a non-layer"); return `left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px;z-index:0;`; },
    layerHTML: l => { if (!l) throw new Error("layerHTML got nothing"); seen.mapDuringBuild = env.__peek(); return `<i>${l.id}</i>`; },
    d3wrap: (l, h) => { if (typeof h !== "string") throw new Error("d3wrap got a non-string"); return h; },
    fxOverlayHTML: () => "",
    exportFontStyleTag: () => "<style/>",
    exportDefs: () => { seen.defsCalled++; return ""; },
    assetOf: k => (k === "A1" ? "https://example.invalid/asset.png" : null),
    layerFaceImgs: l => l.faceImgs || null,
    toast: m => { if (typeof m !== "string") throw new Error("toast got a non-string"); seen.toasts.push(m); },
    __peek: null,
  };
  const keys = Object.keys(env);
  const body = [
    "let _exportImgMap = null;",
    `const _imgDataUrlCache = new Map(${JSON.stringify([...(cache || [])])});`,
    grab(poster, "exportBoxHTML"),
    grab(poster, "cachedExportImgMap"),
    grab(poster, "posterExportSVG"),
    "__peek = () => _exportImgMap;",
    "return { posterExportSVG, exportBoxHTML, after: () => _exportImgMap };",
  ].join("\n");
  const api = new Function(...keys, body)(...keys.map(k => env[k]));
  env.__peek = api.after;
  const out = api.posterExportSVG(opts || {});
  return { out, seen, after: api.after(), api, env };
}

/* ---------------- 1. the defect ---------------- */

/* Rule 88 — the claim is about behaviour, so run the function. A source-text
   assertion that `querySelector` is absent would also pass on a build where
   svgString had been deleted entirely. */
t("the export carries the document's layers, not the guides overlay", () => {
  const { out, seen } = build([{ id: "L1", x: 10, y: 10, w: 100, h: 40 },
                               { id: "L2", x: 40, y: 90, w: 60, h: 60 }]);
  a(out && typeof out.str === "string", "svgString returned nothing");
  a(out.str.includes("<i>L1</i>") && out.str.includes("<i>L2</i>"),
    "the document's layers are not in the export — this is the guides-overlay defect");
  a(/<foreignObject/.test(out.str), "the export is not a foreignObject SVG");
  a(seen.defsCalled === 1, `exportDefs was called ${seen.defsCalled} times, not once`);
});

/* The three names the old implementation reached for. Two of them have never
   existed in Poster, and a call to a function that is not in the build is the
   fault that made this silently take the DOM fallback. */
t("the export source calls nothing that is absent from the build", () => {
  const src = codeOnly(sourceObj() + "\n" + grab(poster, "posterExportSVG"));
  for (const n of ["buildExportSVG", "exportSVGString"]){
    a(!new RegExp(n).test(src), `the export source still reaches for ${n}, which is not in this build`);
    a(poster.indexOf(`function ${n}`) < 0, `${n} now exists — this assertion needs rewriting, not deleting`);
  }
  a(!/querySelector/.test(src),
    "the export source still reads a live DOM node — that is how it found the guides overlay");
});

/* ---------------- 2. what it produces ---------------- */

t("the SVG is trim-sized, and reports the size it drew", () => {
  const { out } = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10 }]);
  a(out.w === 794 && out.h === 1123, `reported ${out.w}×${out.h}, not the trim 794×1123`);
  a(/width="794" height="1123"/.test(out.str), "the SVG element is not sized to the trim");
  a(out.str.includes("width:794px;height:1123px"), "the exported box is not the trim box");
});

/* Rule 72 — the two candidate answers must disagree. A canvas whose
   background is already absent could not tell "transparent is honoured" from
   "transparent is ignored", so the fixture paints a real colour. */
t("the transparent flag is honoured, and only when it is asked for", () => {
  const opaque = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10 }], { transparent: false });
  const clear  = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10 }], { transparent: true });
  a(opaque.out.str.includes(`background:${BG}`), "an opaque export lost the canvas background");
  a(!clear.out.str.includes(`background:${BG}`),
    "a transparent export still paints the canvas background — the Transparent PNG preset is silently wrong");
  a(opaque.out.str !== clear.out.str, "the transparent flag changes nothing");
});

t("selection-only export is not offered, since it is not implemented", () => {
  const src = sourceObj();
  const m = /hasSelection:\s*\(\)\s*=>\s*([^,\n]+)/.exec(src);
  a(m, "FC_EXPORT_SOURCE has no hasSelection");
  a(/^false\b/.test(m[1].trim()),
    `hasSelection returns ${m[1].trim()} — the dialog offers a checkbox that svgString ignores`);
  a(!/selectionOnly/.test(codeOnly(grab(poster, "posterExportSVG"))),
    "posterExportSVG reads selectionOnly but hasSelection says there is never one");
});

/* ---------------- 3. the image map ---------------- */

/* `_exportImgMap` is not only the url→dataURL lookup: text switches to
   `overflow:visible` while it is set, so an export that leaves it null lays
   text out differently from every other export path. And leaving it SET after
   the build would keep the live canvas pointing at stale data URLs. */
t("the export map is set during the build and restored after it", () => {
  const { seen, after } = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10 }]);
  a(seen.mapDuringBuild && typeof seen.mapDuringBuild === "object",
    "the export image map was not set while the markup was being built");
  a(after === null, `the export image map was left as ${JSON.stringify(after)} — the live canvas keeps stale URLs`);
});

t("the map is restored even when the build throws", () => {
  let threw = false;
  try {
    build([{ id: "L1", x: 0, y: 0, w: 10, h: 10 }], { __boom: true });
  } catch(e){ threw = true; }
  /* The stub cannot be made to throw from outside, so assert the shape that
     guarantees it: the restore is in a finally, not on the happy path. */
  const src = codeOnly(grab(poster, "posterExportSVG"));
  a(/finally\s*\{[^}]*_exportImgMap\s*=/.test(src),
    "the export map is restored on the happy path only — a throw leaves the canvas mapped");
});

/* Rule 18 — vary the thing under test. A layer whose image is already a data
   URL needs nothing; a remote one that is cached is embedded; a remote one
   that is cold cannot be, and rule 57 says the incomplete output must SAY so
   rather than quietly hand back a file with a hole in it. */
t("cached linked images are embedded and cold ones are reported, not dropped", () => {
  const REMOTE = "https://example.invalid/logo.png";
  const cold = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10, img: REMOTE }]);
  a(cold.seen.toasts.length === 1,
    `a cold linked image produced ${cold.seen.toasts.length} messages — a silent hole in the export (rule 57)`);
  a(/image/i.test(cold.seen.toasts[0]), `the message does not mention images: ${cold.seen.toasts[0]}`);

  const warm = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10, img: REMOTE }], {},
                     [[REMOTE, "data:image/png;base64,AAA"]]);
  a(warm.seen.toasts.length === 0, `a cached image still warned: ${warm.seen.toasts[0]}`);
  a(warm.seen.mapDuringBuild[REMOTE] === "data:image/png;base64,AAA",
    "a cached linked image was not put into the export map");

  const inline = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10, img: "data:image/png;base64,AAA" }]);
  a(inline.seen.toasts.length === 0, "an already-inline image was reported as missing");
});

/* Rule 18 again, on every branch of the collector separately (rule 15). A
   layer built by the pattern tool stores `imgRef` rather than inline base64;
   face images and the mosaic source are two more. A fixture list of plain
   `l.img` layers cannot tell a collector that reads all four from one that
   reads the first, and the difference is a silent hole in the file. */
t("the collector reads every place a layer can keep an image", () => {
  const cases = [
    ["imgRef (pattern tool)", { id: "P", x: 0, y: 0, w: 10, h: 10, imgRef: "A1" }],
    ["faceImgs",              { id: "F", x: 0, y: 0, w: 10, h: 10, faceImgs: { front: "https://example.invalid/face.png" } }],
    ["_mosaicSrc",            { id: "M", x: 0, y: 0, w: 10, h: 10, _mosaicSrc: "https://example.invalid/mosaic.png" }],
  ];
  for (const [what, layer] of cases){
    const cold = build([layer]);
    a(cold.seen.toasts.length === 1,
      `a cold ${what} image was not reported — the export has a hole and says nothing (rule 57)`);
  }
  /* And the same three, warm: collected means EMBEDDED, not merely counted. */
  const warm = build([cases[0][1]], {}, [["https://example.invalid/asset.png", "data:image/png;base64,ZZZ"]]);
  a(warm.seen.toasts.length === 0, `a cached imgRef image still warned: ${warm.seen.toasts[0]}`);
  a(warm.seen.mapDuringBuild["https://example.invalid/asset.png"] === "data:image/png;base64,ZZZ",
    "a cached imgRef image was not put into the export map");
});

/* ---------------- 4. the warm-up wrapper ---------------- */

/* FCExport's svgString contract is synchronous, so it cannot fetch. The
   wrapper warms both caches before the dialog opens. It wraps at RUNTIME in
   Poster's own file rather than editing a module Pro, Data, Proto and Schema
   load. */
t("Poster warms the export caches before the shared dialog opens", () => {
  a(/window\.FCExport/.test(poster), "Poster never reaches FCExport, so the dialog opens cold");
  const i = poster.indexOf("window.FCExport");
  const win = poster.slice(i - 400, i + 1200);
  a(/warmExportCaches/.test(win), "the wrapper does not warm anything");
  const fn = grab(poster, "warmExportCaches");
  a(/inlineImageMap\s*\(/.test(fn), "the warm-up does not fetch linked images");
  a(/await\s+F\.preload\s*\(/.test(fn),
    "the warm-up does not await the font preload — rule 90 says match the call, not the guard");
  a(/embeddedCSS\s*\(/.test(fn), "the warm-up does not inline Google faces");
});

/* Rule 45 — a test that reads source cannot tell whether a branch is
   REACHABLE, and three sabotages proved it here: `if (1) return;` inside the
   wrapper, a dropped idempotence guard, and `if (0)` in front of the warm-up
   all left every string this used to grep for standing in the file, and all
   three SURVIVED a green suite. So run the wrapper. */
const wrapperSrc = () =>
  grab(poster, "patchFCExport") + "\n" + grab(poster, "installFCExportPatches") + "\ninstallFCExportPatches();";
/* Strict fake (rule 8): `open` records that it ran, and nothing else is
   provided, so the wrapper touching anything it should not will throw. */
const applyWrapper = (X, order, warm, extra) => {
  const env = {
    window: { FCExport: X },
    warmExportCaches: warm || (async () => { order.push("warm"); }),
    toast: m => { if (typeof m !== "string") throw new Error("toast got a non-string"); order.push("toast"); },
    console: { warn: () => order.push("warn") },
    PDF_MAX_SIDE_PX: 16384,
    document: (extra && extra.document) || { createElement(){ throw new Error("unexpected createElement"); } },
    Image: (extra && extra.Image) || function(){ throw new Error("unexpected Image"); },
  };
  const keys = Object.keys(env);
  new Function(...keys, wrapperSrc())(...keys.map(k => env[k]));
  return X;
};

t("the wrapper replaces open(), marks itself, and refuses to wrap twice", () => {
  const order = [];
  const orig = () => order.push("open");
  const X = { open: orig };
  applyWrapper(X, order);
  a(X.open !== orig, "open() was never wrapped — the dialog opens cold");
  a(X.__fcPosterWarm === true, "the wrapper leaves no mark, so a second load stacks another one");
  const once = X.open;
  applyWrapper(X, order);
  a(X.open === once, "the wrapper double-wrapped — the warm-up would run twice per open");
});

/* An FCExport with no open() is not an error, it is a configuration this
   wrapper does not apply to — so it must pass in silence AND leave no mark.
   The mark is the part that bites: branding an object that was never wrapped
   means a later, valid attempt is refused by the guard meant to prevent
   double-wrapping. Both were survivors until this fixture existed. */
t("an FCExport with no open() is left alone, unmarked and unremarked", () => {
  const order = [];
  const X = { toPNG(){} };
  applyWrapper(X, order);
  a(typeof X.open !== "function", "the wrapper invented an open() on an object that had none");
  a(!X.__fcPosterWarm,
    "the wrapper marked an object it never wrapped — if open() appears later the guard will refuse it");
  a(!order.includes("warn"),
    "a configuration this wrapper does not apply to was logged as a failure");
});

ta("the warm-up finishes BEFORE the dialog opens", async () => {
  const order = [];
  const X = { open: () => order.push("open") };
  applyWrapper(X, order);
  await X.open();
  a(order.join(">") === "warm>open",
    `the order was ${order.join(">") || "(nothing ran)"}, not warm>open`);
});

/* Rule 44 — nothing awaits this call, so a throw inside it is an invisible
   unhandled rejection and the bug report reads "it does nothing". The dialog
   must still open, and the user must be told the export may be short. */
ta("a warm-up failure still opens the dialog, and says so", async () => {
  const order = [];
  const X = { open: () => order.push("open") };
  applyWrapper(X, order, async () => { order.push("warm"); throw new Error("network"); });
  await X.open();
  a(order.includes("open"), "a warm-up failure stopped the dialog opening at all");
  a(order.includes("toast"), "a warm-up failure is silent — the export is quietly missing images");
});

/* ---------------- 4b. the raster mechanism ---------------- */

/* MEASURED IN A BROWSER, from a bug report: the preset dialog failed with
   "Failed to execute 'toBlob' on 'HTMLCanvasElement': Tainted canvases may not
   be exported."

   The shared `FCExport.toPNG` rasterises the SVG through a `blob:` URL. All
   THREE of Poster's own SVG-to-canvas sites use a `data:` URL, and all three
   work in that same browser — the PNG and PDF they produced were measured byte
   by byte in W1e. Same markup, same drawImage, one difference: the URL scheme.
   An SVG image loaded from a blob URL is treated as cross-origin in Firefox and
   WebKit, which taints the canvas and gives exactly this error.

   Replaced at runtime in Poster's own file. Editing flowcraft-export.js would
   reach Pro's cloud-ui-pro.js and flowcraft-data.html, which needs saying out
   loud first — so Pro and Data still have this defect. */
t("the raster patch exists, and shares one guard with the open patch", () => {
  const f = grab(poster, "patchFCExport");
  a(/window\.FCExport/.test(f), "patchFCExport is not in this build");
  const inst = codeOnly(grab(poster, "installFCExportPatches"));
  a(/patchFCExport\(\s*"open"/.test(inst), "the open patch no longer goes through patchFCExport");
  a(/patchFCExport\(\s*"toPNG"/.test(inst), "there is no toPNG patch");
  a(/__fcPosterWarm/.test(inst) && /__fcPosterDataUrl/.test(inst),
    "the two patches do not carry distinct markers, so one would block the other");
});

const rasterRig = (opts = {}) => {
  const seen = { src: null, drew: null, fills: [], toBlobCalls: 0 };
  const blob = opts.blob === undefined ? { size: 9 } : opts.blob;
  const ctx = { fillStyle: null, fillRect: (...v) => seen.fills.push(v),
                drawImage: (...v) => { seen.drew = v.slice(1); } };
  const document = { createElement: k => {
    if (k !== "canvas") throw new Error("unexpected createElement " + k);
    return { width: 0, height: 0,
             getContext: g => { if (g !== "2d") throw new Error("bad context " + g); return ctx; },
             toBlob: (cb, type) => { seen.toBlobCalls++;
               if (type !== "image/png") throw new Error("bad type " + type); cb(blob); } };
  } };
  function Image(){
    const i = {};
    Object.defineProperty(i, "src", { set(v){ seen.src = v;
      queueMicrotask(() => (opts.failLoad ? i.onerror : i.onload)()); } });
    return i;
  }
  const X = { open(){}, toPNG: async () => { throw new Error("the original toPNG was called"); } };
  applyWrapper(X, [], undefined, { document, Image });
  return { X, seen };
};

ta("the replacement rasterises through a data: URL, never a blob: URL", async () => {
  const { X, seen } = rasterRig();
  const out = await X.toPNG("<svg/>", 100, 50, 200, "#FFFFFF");
  a(seen.src && seen.src.startsWith("data:image/svg+xml"),
    `the SVG was loaded from ${String(seen.src).slice(0, 40)} — a blob: URL taints the canvas here`);
  a(out && out.size === 9, "the replacement did not return the PNG blob");
  a(JSON.stringify(seen.drew) === "[0,0,200,100]", `drew ${JSON.stringify(seen.drew)}, not the scaled 200x100`);
  a(seen.fills.length === 1, "the background was not painted before the artwork");
  a(!/createObjectURL/.test(codeOnly(grab(poster, "installFCExportPatches"))),
    "the replacement still reaches for createObjectURL");
});

/* Rule 52 — toBlob hands back null rather than throwing when it cannot encode,
   and the shared version returns that null to its caller, which then fails
   somewhere else entirely. */
ta("a browser that returns no image data is reported, not passed on as null", async () => {
  const { X } = rasterRig({ blob: null });
  let threw = null;
  try { await X.toPNG("<svg/>", 100, 50, 100, null); } catch(e){ threw = e; }
  a(threw, "a null from toBlob was handed back to the caller instead of being reported");
  a(/no image data|could not/i.test(threw.message), `the message was: ${threw.message}`);
});

ta("an SVG that will not load is reported in terms the user can act on", async () => {
  const { X } = rasterRig({ failLoad: true });
  let threw = null;
  try { await X.toPNG("<svg/>", 100, 50, 100, null); } catch(e){ threw = e; }
  a(threw, "a failed load resolved successfully");
  a(/image/i.test(threw.message), `the message was: ${threw.message}`);
});

ta("the size guard survives, and reads the cap from the source", async () => {
  const { X } = rasterRig();
  let threw = null;
  try { await X.toPNG("<svg/>", 1000, 1000, 40000, null); } catch(e){ threw = e; }
  a(threw && /too large/i.test(threw.message), `a 40000px export was allowed: ${threw && threw.message}`);
  const src = codeOnly(grab(poster, "installFCExportPatches"));
  a(/PDF_MAX_SIDE_PX/.test(src), "the raster patch does not read the cap from the source");
  a(!/\b16000\b/.test(src), "the raster patch carries a bare 16000");
});

t("the raster patch is idempotent and skips an FCExport without toPNG", () => {
  const { X } = rasterRig();
  const once = X.toPNG;
  applyWrapper(X, []);
  a(X.toPNG === once, "the raster patch was applied twice");
  const order = [];
  const Y = { open(){} };
  applyWrapper(Y, order);
  a(typeof Y.toPNG !== "function", "the patch invented a toPNG on an object that had none");
  a(!Y.__fcPosterDataUrl, "the patch marked an object it never patched");
  a(!order.includes("warn"), "a configuration the patch does not apply to was logged as a failure");
});

/* ---------------- 5. what must not have moved ---------------- */

t("the PDF and PNG paths are untouched by this fix", () => {
  const png = grab(poster, "exportPNG");
  a(/toDataURL/.test(png) && /c\.w/.test(png), "exportPNG is not the real function in this build");
  a(!/bleed/i.test(codeOnly(png)), "exportPNG now reads bleed");
  a(!/posterExportSVG/.test(codeOnly(png)), "exportPNG has been routed through the export source");
  const pdf = grab(poster, "exportPDF");
  a(/pdfBytes/.test(pdf), "exportPDF is not the real function in this build");
  a(!/posterExportSVG/.test(codeOnly(pdf)), "exportPDF has been routed through the export source");
});

/* The bg override is an OPTIONAL parameter; leaving it out must give exactly
   the behaviour the PDF path already relies on (rule 72 — the fixture paints a
   real colour, so "defaults to canvasBG" and "defaults to none" disagree). */
t("exportBoxHTML still defaults to the canvas background when asked for nothing", () => {
  const { api } = build([{ id: "L1", x: 0, y: 0, w: 10, h: 10 }]);
  const plain = api.exportBoxHTML({ x: 0, y: 0, w: 794, h: 1123 });
  a(plain.includes(`background:${BG}`), "exportBoxHTML no longer defaults to the canvas background");
  const clear = api.exportBoxHTML({ x: 0, y: 0, w: 794, h: 1123 }, { bg: "none" });
  a(!clear.includes(`background:${BG}`), "the bg override is ignored");
});

/* Rule 46 — the drain lives at the very END of the file and the list is
   asserted non-empty, or a test registered below it silently never runs and
   the suite still says green. */
a(asyncTests.length > 0, "no async tests were registered");
for (const [n, fn] of asyncTests){
  try { await fn(); console.log("PASS", n); p++; }
  catch (e){ console.log("FAIL", n, "->", e.message); f++; }
}

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

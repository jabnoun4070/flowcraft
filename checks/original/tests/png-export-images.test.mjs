/* PNG export drops embedded pictures — reported from a browser (N+43).
 *
 * THE REPORT. A traced logo exported at 4x came out with every vector present
 * and the photograph missing. The SVG export of the same document, opened in
 * the same browser, showed the picture correctly. Brave (Chromium), and the
 * picture had been dragged in from disk, so it is a `data:` URL in the
 * document — not a remote href, which rules out the cause that was fixed in
 * the Poster tool in July (`inlineImageMap`, see image-export.test.mjs).
 *
 * THE DIAGNOSIS. `exportPNG` rasterises by handing the SVG to an `<img>` and
 * drawing that onto a canvas inside `img.onload`. `onload` says the SVG
 * DOCUMENT arrived. It does not reliably say the raster images NESTED inside
 * it are decoded and paintable, and an undecoded `<image>` paints as nothing
 * while every vector around it paints normally — which is the reported
 * symptom exactly. `img.decode()` resolves when the image is actually
 * paintable.
 *
 * WHAT THIS FILE CAN AND CANNOT SHOW. It can show that the export WAITS —
 * that `drawImage` happens after `decode` resolves and not before — by
 * running the real function against a fake that throws if the order is wrong.
 * A test that matched `decode` in the source could not: an unreachable call
 * reads exactly like a reachable one (rule 45), and this whole class of bug
 * is invisible to source matching.
 * It CANNOT show that decoding was the browser's actual reason for dropping
 * the picture. That needs the browser that reported it. The fix is safe
 * either way — it changes ordering, never output — but it is a HYPOTHESIS
 * until a browser says otherwise (rule 37).
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const asyncTests = [];
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const ta = (n, fn) => asyncTests.push([n, fn]);
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  let i = pro.indexOf(`\nasync function ${n}(`);
  if (i < 0) i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const lift = (names, free = {}) => {
  const keys = Object.keys(free);
  return new Function(...keys, names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")(...keys.map(k => free[k]));
};

/* ------------------------------------------------------------------
   A STRICT rig. Every fake here refuses the thing the real object would
   refuse, rather than being helpful — a stub kinder than the function it
   replaces hides the bug it was written to find (rule 43). In particular
   `drawImage` THROWS if the image has not been decoded, which is the whole
   point: a build that draws on `onload` fails here rather than passing
   quietly the way the browser did.
   ------------------------------------------------------------------ */
function rig({ withDecode = true, decodeRejects = false, blobIsNull = false,
               fetchFails = false, httpStatus = 200, shapes = null } = {}){
  const log = [];
  const toasts = [];
  const downloads = [];
  let decoded = false;

  class FakeImage {
    constructor(){ this.onload = null; this.onerror = null; this._src = null; }
    set src(v){
      this._src = v; log.push("src");
      /* The browser fires load asynchronously. Firing it synchronously would
         let a build that draws immediately pass by accident.
         The throw from an early `drawImage` is CAUGHT and recorded rather
         than left to escape: escaping a microtask kills the whole process and
         the red-verification against the unfixed build becomes a stack trace
         instead of a sentence. This is rule 44 seen from the test's side. */
      queueMicrotask(() => {
        log.push("onload");
        try { this.onload && this.onload(); }
        catch (e){ log.push("THREW:" + e.message); }
      });
    }
    get src(){ return this._src; }
    decode(){
      log.push("decode");
      if (decodeRejects) return Promise.reject(new Error("decode failed"));
      return Promise.resolve().then(() => { decoded = true; log.push("decoded"); });
    }
  }
  if (!withDecode) delete FakeImage.prototype.decode;

  /* One canvas serves both roles: the raster-cap PROBE (a 1px-tall canvas
     whose pixel is read back) and the real render. Answering as a browser
     with a 16384-per-side cap means fitRasterScale is exercised for real
     rather than stubbed away — a stub there would hide the very back-off
     this suite is meant to check. */
  const CAP = 16384;
  const ctx = {
    fillStyle: "",
    fillRect: () => {},
    getImageData: () => ({ data: [0, 0, 0, canvas.width <= CAP && canvas.height <= CAP ? 255 : 0] }),
    scale: () => log.push("scale"),
    drawImage: () => {
      log.push("drawImage");
      if (!decoded) throw new Error("drew the page before its pictures were decoded");
    },
  };
  const canvas = {
    _w: 0, _h: 0,
    set width(v){ this._w = v; }, get width(){ return this._w; },
    set height(v){ this._h = v; }, get height(){ return this._h; },
    getContext: () => ctx,
    toBlob: (cb) => { log.push("toBlob"); queueMicrotask(() => cb(blobIsNull ? null : { _blob: true })); },
  };

  /* The map handed to exportSVGString is recorded, so a test can assert that
     the REMOTE href was replaced and the data one was left alone. */
  let seenMap = null;
  const fetched = [];
  const env = {
    exportSVGString: (tr, sc, map) => { seenMap = map; return { str: "<svg/>", w: 400, h: 300 }; },
    /* The two pictures from the document that reported this (N+44): one
       dragged from disk, one placed from the asset library. They look alike
       on screen, which is why "the remote one vanished" read as "the image
       export is broken". */
    state: { shapes: shapes || [
      { type: "image", href: "data:image/png;base64,AAAA" },
      { type: "image", href: "https://example.supabase.co/storage/v1/object/public/project-assets/logo.png" },
    ] },
    fetch: async (u) => {
      fetched.push(u);
      if (fetchFails) throw new Error("network");
      if (httpStatus !== 200) return { ok: false, status: httpStatus, blob: async () => ({ _blob: "ERRORPAGE" }) };
      return { ok: true, blob: async () => ({ _blob: u }) };
    },
    FileReader: class {
      readAsDataURL(b){ queueMicrotask(() => { this.result = "data:image/png;base64,INLINED"; this.onload && this.onload(); }); }
    },
    Map,
    Set,
    Promise,
    /* The real module-level cache. Leaving it out made `inlineImageMap` throw,
       the export swallow it, and every test pass while nothing was inlined —
       which is how the swallowed-catch flaw in the fix was found. */
    _imgDataUrlCache: new Map(),
    toast: m => { toasts.push(m); log.push("toast"); },
    download: (b, n) => { downloads.push(n); log.push("download"); },
    URL: { createObjectURL: () => "blob:fake", revokeObjectURL: () => log.push("revoke") },
    Blob: class { constructor(){} },
    Image: FakeImage,
    /* The probe asks for a 1px-tall canvas and reads a pixel back; the rig
       answers as a browser with a 16384 cap would, so `fitRasterScale` is
       exercised for real rather than stubbed out. */
    document: { createElement: () => canvas },
    _rasterCap: null,
    navigator: {}, window: {}, ClipboardItem: undefined,
    console,
  };
  return { env, log, toasts, downloads, canvas, fetched,
           seenMap: () => seenMap, isDecoded: () => decoded };
}
const settle = () => new Promise(r => setTimeout(r, 0));
/* Call and wait, whether or not the function is async. Without this every
   test below fails on a build where `exportPNG` is still SYNCHRONOUS with
   "cannot read properties of undefined", which is a red about the function's
   SHAPE and says nothing about whether it inlines anything. Red-verification
   that cannot tell those apart is not verification (rule 47's cousin). */
const call = (fn, ...a) => Promise.resolve(fn(...a)).then(settle);

/* ------------------------------------------------------------------ */

t("the rig's own fake would catch a draw that happens too early", () => {
  /* Rule 22: a rig that cannot fail makes every test below meaningless.
     Drive the fake directly, in the wrong order, and check it objects. */
  const { env } = rig();
  const ctx = env.document.createElement().getContext();
  let threw = null;
  try { ctx.drawImage({}, 0, 0); } catch (e) { threw = e.message; }
  a(threw && /before its pictures were decoded/.test(threw),
    `the fake accepted an undecoded draw: ${threw}`);
});

ta("PNG export waits for the pictures to decode before drawing", async () => {
  const { env, log, downloads } = rig();
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], env);
  await call(exportPNG, 4, false);
  a(log.includes("drawImage"), `the export never drew: ${log.join(" ")}`);
  a(log.indexOf("decode") < log.indexOf("drawImage"),
    `drew before decoding: ${log.join(" ")}`);
  a(downloads.length === 1, `the export produced ${downloads.length} files`);
});

ta("a browser with no decode() still exports", async () => {
  /* `decode` is not universal and the old path is correct for a drawing with
     no pictures in it. Refusing to export would be a worse bug than the one
     being fixed. */
  const r = rig({ withDecode: false });
  /* The fake's drawImage still refuses an undecoded draw, so relax exactly
     that one thing here — this test is about the fallback existing, not
     about ordering, and asserting only what its name claims. */
  const ctxOrig = r.env.document.createElement().getContext();
  ctxOrig.drawImage = () => r.log.push("drawImage");
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  await call(exportPNG, 2, false);
  a(!r.log.includes("decode"), "called decode on a browser that has none");
  a(r.downloads.length === 1, `no file was produced: ${r.log.join(" ")}`);
});

ta("a decode that REJECTS still exports, and says the pictures may be missing", async () => {
  /* Some browsers have `decode` and reject it for an SVG blob. Falling back
     is right; falling back SILENTLY is not, because the user then has the
     original bug and nothing on screen to report. */
  const r = rig({ decodeRejects: true });
  const ctx = r.env.document.createElement().getContext();
  ctx.drawImage = () => r.log.push("drawImage");
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  await call(exportPNG, 4, false);
  a(r.downloads.length === 1, `the fallback produced no file: ${r.log.join(" ")}`);
  a(r.toasts.some(m => /picture/i.test(m)),
    `nothing warned that the pictures might be missing: ${JSON.stringify(r.toasts)}`);
});

ta("a document with no pictures is not warned about pictures", async () => {
  /* The warning above must be tied to the document actually containing an
     image, or it cries wolf on every text diagram and stops being read. */
  const r = rig({ decodeRejects: true });
  r.env.state.shapes = [{ type: "rect" }];
  const ctx = r.env.document.createElement().getContext();
  ctx.drawImage = () => r.log.push("drawImage");
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  await call(exportPNG, 4, false);
  a(!r.toasts.some(m => /picture/i.test(m)),
    `warned about pictures in a document with none: ${JSON.stringify(r.toasts)}`);
});

ta("an encode that returns no blob is reported, not swallowed", async () => {
  /* `toBlob` hands back null when the canvas is too large, which is exactly
     what a 4x export of a big page risks. The old code called `download(null)`
     and said "Exported PNG" — a success message for a file that never
     existed. Every distinct failure gets its own message (rule 44). */
  const r = rig({ blobIsNull: true });
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  await call(exportPNG, 4, false);
  a(r.downloads.length === 0, "downloaded a file that was never encoded");
  a(r.toasts.some(m => /too large|encoding/i.test(m)),
    `the encode failure was not reported: ${JSON.stringify(r.toasts)}`);
  a(!r.toasts.some(m => /^Exported PNG/.test(m)),
    `reported success for a file that does not exist: ${JSON.stringify(r.toasts)}`);
});

ta("the four failure messages are all different", async () => {
  /* One message covering several causes told the last browser pass nothing
     and cost a whole round trip. Read out of the function rather than
     restated, so a message that is edited to match another is caught. */
  /* N+47: exportPNG became a one-line wrapper that remembers the scale the
     user ASKED for, so the messages live in exportPNGAt. */
  const body = grab("exportPNGAt");
  const msgs = [...body.matchAll(/toast\(\s*[`"']([^`"']+)/g)].map(m => m[1]);
  a(msgs.length >= 4, `exportPNGAt carries only ${msgs.length} messages`);
  a(new Set(msgs).size === msgs.length, `two failures share a message: ${JSON.stringify(msgs)}`);
});

ta("a HIDDEN picture does not trigger the picture warning", () => {
  /* A hidden image is not in the export at all, so warning that it might be
     missing is warning about something the user cannot see and did not ask
     for. `exportShapeList` already drops hidden shapes; the warning has to
     agree with it or it contradicts the file it is describing. */
  const r = rig({ decodeRejects: true });
  r.env.state.shapes = [{ type: "image", href: "data:image/png;base64,AAAA", hidden: true }];
  const ctx = r.env.document.createElement().getContext();
  ctx.drawImage = () => r.log.push("drawImage");
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => {
    a(!r.toasts.some(m => /picture/i.test(m)),
      `warned about a hidden picture: ${JSON.stringify(r.toasts)}`);
  });
});

ta("a draw that throws is reported, not swallowed", () => {
  /* `drawImage` throws on a tainted canvas, which is how a cross-origin
     picture fails. Swallowing it leaves the export doing nothing at all with
     no message — the exact shape of the bug this file exists for, one step
     further along. */
  const r = rig();
  const ctx = r.env.document.createElement().getContext();
  ctx.drawImage = () => { r.log.push("drawImage"); throw new Error("tainted"); };
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 2, false).then(() => {
    a(r.downloads.length === 0, "downloaded a file after the draw threw");
    a(r.toasts.some(m => /drawing/i.test(m)),
      `the draw failure was not reported: ${JSON.stringify(r.toasts)}`);
  });
});

/* ==================================================================
   THE ACTUAL BUG (N+44). Everything above this line was written for a
   hypothesis that turned out to be WRONG — the decode race. The document
   JSON settled it: the picture that vanished carried a Supabase URL, and
   the one beside it that exported fine carried a data URL.
   ================================================================== */

ta("a REMOTE image is inlined before the page is rasterised", () => {
  /* The whole bug in one assertion. An SVG rendered as an image cannot fetch,
     so a remote href paints nothing — silently. */
  const r = rig();
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => {
    const map = r.seenMap();
    a(map, "the export never built an image map at all");
    const remote = "https://example.supabase.co/storage/v1/object/public/project-assets/logo.png";
    a(map[remote] === "data:image/png;base64,INLINED",
      `the remote picture was not inlined: ${JSON.stringify(map)}`);
  });
});

ta("a data: image is NOT fetched — it is already inline", () => {
  /* Fetching every picture would re-download megabytes on every export and,
     worse, could fail for a URL that was never remote to begin with. Only
     the remote one is asked for. */
  const r = rig();
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 1, false).then(() => {
    a(r.fetched.length === 1, `fetched ${r.fetched.length} urls, expected 1: ${JSON.stringify(r.fetched)}`);
    a(/^https:/.test(r.fetched[0]), `fetched something that was not remote: ${r.fetched[0]}`);
  });
});

ta("a picture that cannot be fetched is REPORTED, not silently blank", () => {
  /* The failure mode this whole session was spent chasing: an export that
     hands back a quietly incomplete file. If the fetch fails the picture is
     still blank — but now the export says so and names SVG as the way out. */
  const r = rig({ fetchFails: true });
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => {
    a(r.downloads.length === 1, "a fetch failure stopped the export entirely");
    a(r.toasts.some(m => /could not be fetched/i.test(m)),
      `the fetch failure was not reported: ${JSON.stringify(r.toasts)}`);
  });
});

ta("a document with only local pictures fetches nothing and warns about nothing", () => {
  /* The warning must be tied to a real failure, or every export of a normal
     document cries wolf and the message stops being read. */
  const r = rig({ shapes: [{ type: "image", href: "data:image/png;base64,AAAA" }, { type: "rect" }] });
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 2, false).then(() => {
    a(r.fetched.length === 0, `fetched ${r.fetched.length} urls for an all-local document`);
    a(!r.toasts.some(m => /could not be fetched/i.test(m)),
      `warned about fetching on an all-local document: ${JSON.stringify(r.toasts)}`);
    a(r.downloads.length === 1, "the all-local export produced no file");
  });
});

ta("the clipboard copy inlines too", () => {
  /* It had the identical defect and is worse for being invisible — nobody
     opens the clipboard to check what landed in it. */
  const r = rig();
  r.env.navigator = { clipboard: { write: async () => {} } };
  r.env.ClipboardItem = class { constructor(o){ this.o = o; } };
  const { copyPNGToClipboard, inlineImageMap } = lift(["copyPNGToClipboard","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(copyPNGToClipboard, false).then(() => {
    a(r.fetched.length === 1, `the clipboard path fetched ${r.fetched.length} urls, expected 1`);
    const map = r.seenMap();
    a(map && Object.keys(map).length === 1, `the clipboard path built no image map: ${JSON.stringify(map)}`);
  });
});

t("imageMarkup SUBSTITUTES from the map — the fix reaches the output", () => {
  /* Building the map and handing it over proves nothing if the markup then
     ignores it. This sabotage SURVIVED until this test existed: every
     assertion about fetching and mapping passed while `<image href>` still
     carried the remote URL, which is the bug, untouched. */
  const remote = "https://example.supabase.co/storage/v1/object/public/project-assets/logo.png";
  const m = lift(["imageMarkup","svgFromDataUrl"], { DOMParser: undefined, atob: undefined });
  const out = m.imageMarkup(remote, 100, 80, { [remote]: "data:image/png;base64,INLINED" });
  a(/href="data:image\/png;base64,INLINED"/.test(out), `the markup kept the remote url: ${out.slice(0,120)}`);
  a(!out.includes("supabase"), `the remote url survived into the markup: ${out.slice(0,120)}`);
  /* And with no map it must pass the href straight through, or a normal
     on-screen render would break. */
  a(m.imageMarkup(remote, 100, 80, null).includes(remote), "the href was dropped when there is no map");
});

ta("an HTTP error page is not mistaken for a picture", () => {
  /* A 404 from the asset store returns a BODY. Reading it as an image would
     inline an error page as the picture — worse than blank, because it looks
     deliberate and nothing warns. */
  const r = rig({ httpStatus: 404 });
  const { exportPNG, inlineImageMap } = lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 2, false).then(() => {
    const map = r.seenMap();
    a(!map || !Object.keys(map).length, `a 404 was inlined as a picture: ${JSON.stringify(map)}`);
    a(r.toasts.some(m => /could not be fetched/i.test(m)),
      `the 404 was not reported: ${JSON.stringify(r.toasts)}`);
  });
});

const REMOTE = "https://example.supabase.co/storage/v1/object/public/project-assets/logo.png";

/* The free variables `shapeMarkup` needs to run for an IMAGE and nothing
   else. Everything here returns something inert, so a branch that is not the
   image branch cannot accidentally satisfy an assertion about images. */
const MARKUP_FREE = () => ({
  hasBrush: () => false, brushMarkup: () => "",
  eqBody: () => "", tableMarkup: () => "", chartMarkup: () => "", mlMarkup: () => "",
  letterFxBody: () => "", cleanGroupMarkup: x => x, widthProfileD: () => "",
  pathD: () => "", fxFill: () => "none", fxStroke: () => "none", shapePath: () => "",
  fxFilterAttr: () => "", textMarkup: () => "", dcol: c => c, dashArr: () => "none",
  escXml: x => x, truncToWidth: x => x, fontFam: () => "sans-serif", ICONS: {},
  imgMaskMarkup: () => ({ def: "", attr: "" }),
  shapeTransform: () => "", DOMParser: undefined, atob: undefined,
  darkMode: false, renderingExport: false,
  state: { shapes: [], conns: [] }, doc: { cur: 1 },
});

t("shapeMarkup passes the map through ON EXPORT, and withholds it otherwise", () => {
  /* Building the map, handing it to the builder and substituting inside
     imageMarkup are three separate steps, and the middle one had no test —
     the sabotage that removed it SURVIVED. On screen the map must NOT be
     applied: the canvas can load a remote url perfectly well, and inlining
     there would swap a shared href for a megabyte of base64 per shape. */
  const M = lift(["shapeMarkup", "imageMarkup", "svgFromDataUrl"],
    { ...MARKUP_FREE(), exportImgMap: { [REMOTE]: "data:image/png;base64,INLINED" } });
  const img = { id: 7, type: "image", href: REMOTE, x: 0, y: 0, w: 100, h: 80, rot: 0, opacity: 1 };
  const onExport = M.shapeMarkup(img, true);
  a(/INLINED/.test(onExport), `the export markup kept the remote url: ${onExport.slice(0, 200)}`);
  a(!onExport.includes("supabase"), `the remote url survived the export: ${onExport.slice(0, 200)}`);
  const onScreen = M.shapeMarkup(img, false);
  a(onScreen.includes(REMOTE), "the on-screen render lost the remote url");
  a(!/INLINED/.test(onScreen), "the on-screen render inlined the picture, bloating every redraw");
});

t("the map does not leak out of the export into normal rendering", () => {
  /* `exportImgMap` is set for the span of one export and cleared after. If it
     is left set, every later on-screen render substitutes too — the leak is
     invisible until a document is edited after an export.
     Lifted TOGETHER so they share one closure, which is the only way to see
     the variable being reset from outside. */
  const F = lift(["exportSVGString", "shapeMarkup", "imageMarkup", "svgFromDataUrl", "groupedShapeMarkup"],
    { ...MARKUP_FREE(),
      exportImgMap: null,
      letterFxExportScale: 1,
      bbox: () => ({ x: 0, y: 0, w: 100, h: 80 }),
      connMarkup: () => "", layConns: l => l.join(""), exportShapeList: () => [], fxDefsMarkup: () => "",
      contiguousGroups: () => new Map(), exportGroupIds: () => new Map() });
  const img = { id: 7, type: "image", href: REMOTE, x: 0, y: 0, w: 100, h: 80, rot: 0, opacity: 1 };
  a(!/INLINED/.test(F.shapeMarkup(img, true)), "the map was set before any export ran");
  F.exportSVGString(false, 2, { [REMOTE]: "data:image/png;base64,INLINED" });
  const after = F.shapeMarkup(img, true);
  a(!/INLINED/.test(after), `the export map leaked past the export: ${after.slice(0, 200)}`);
  a(after.includes(REMOTE), "the render after an export lost the href entirely");
});

/* ==================================================================
   THE RASTER CAP (N+47). A 4x export of a large page asked for
   22340x27816 and produced nothing — 621 megapixels, and 27816 on a side
   against a browser cap of 16384. 1x and 2x worked.
   ================================================================== */

t("the raster cap is PROBED, and cheaply", () => {
  /* Probing 16384x16384 to find out whether 16384x16384 works would allocate
     a gigabyte. The probe must be one pixel tall. */
  const r = rig();
  const { rasterCap } = lift(["rasterCap"], r.env);
  const cap = rasterCap();
  a(cap.dim === 16384, `the probe found a cap of ${cap.dim}, expected 16384`);
});

t("a scale that would overflow the cap is REDUCED, not refused", () => {
  /* The reported page: 5585x6954 at 1x. 4x is 22340x27816 and cannot be
     rasterised; the largest that fits is 16384/6954 = 2.35x. */
  const r = rig();
  const { fitRasterScale, rasterCap } = lift(["fitRasterScale","rasterCap"], r.env);
  a(fitRasterScale(5585, 6954, 1) === 1, "1x was reduced when it fits");
  a(fitRasterScale(5585, 6954, 2) === 2, "2x was reduced when it fits");
  const f4 = fitRasterScale(5585, 6954, 4);
  a(f4 < 4 && f4 > 2.2 && f4 < 2.4, `4x was fitted to ${f4}, expected about 2.356`);
  /* And it must not throw away pixels while rounding: the fitted scale should
     land WITHIN one pixel of the cap on the limiting side, not 42 short. */
  a(Math.round(6954 * f4) === 16384, `the fitted scale reaches ${Math.round(6954*f4)}px, the cap is 16384`);
  a(Math.round(5585 * f4) <= 16384, `the fitted scale overshoots the cap on the other side`);
  /* The nudge: a page whose fitted scale rounds UP across the cap must be
     stepped back. Swept a range so the case is actually hit rather than
     hoped for — one contrived height would be a fixture chosen to pass. */
  for (let h = 6900; h <= 7000; h++){
    const f = fitRasterScale(5585, h, 8);
    a(Math.round(h * f) <= 16384, `height ${h} fitted to ${f}, giving ${Math.round(h*f)}px past the 16384 cap`);
  }
  const f3 = fitRasterScale(5585, 6954, 3);
  a(f3 < 3, `3x was not reduced, but 16755x20862 is past the cap`);
});

ta("the export actually falls back, and says what it did", () => {
  const r = rig();
  r.env.exportSVGString = (tr, sc, map) => ({ str: "<svg/>", w: 5585, h: 6954 });
  const { exportPNG, exportPNGAt, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => {
    a(r.downloads.length === 1, `the oversized export produced ${r.downloads.length} files`);
    a(r.toasts.some(m => /past what this browser can rasterise/.test(m)),
      `nothing explained the fallback: ${JSON.stringify(r.toasts)}`);
    a(r.toasts.some(m => /4×/.test(m)), "the message did not name the scale that was asked for");
    a(r.canvas.width <= 16384 && r.canvas.height <= 16384,
      `the canvas was still ${r.canvas.width}x${r.canvas.height}`);
  });
});

ta("a scale that fits is left alone and says nothing about the cap", () => {
  /* The fallback must not fire on a normal export, or it cries wolf. */
  const r = rig();
  r.env.exportSVGString = (tr, sc, map) => ({ str: "<svg/>", w: 400, h: 300 });
  const { exportPNG, exportPNGAt, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => {
    a(r.downloads.length === 1, "a normal export produced no file");
    a(!r.toasts.some(m => /rasterise/.test(m)),
      `a normal export warned about the cap: ${JSON.stringify(r.toasts)}`);
    a(r.toasts.some(m => /Exported PNG at 4×/.test(m)),
      `the normal export did not report 4x: ${JSON.stringify(r.toasts)}`);
  });
});

ta("an encode that fails anyway RETRIES smaller instead of stopping", () => {
  /* The area limit cannot be probed without allocating it, so a canvas can
     pass the dimension check and still encode to nothing. Giving up there
     leaves the user exactly where the report started. */
  const r = rig({ blobIsNull: true });
  r.env.exportSVGString = (tr, sc, map) => ({ str: "<svg/>", w: 4000, h: 4000 });
  const { exportPNG, exportPNGAt, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => settle()).then(() => settle()).then(() => {
    const encodes = r.log.filter(x => x === "toBlob").length;
    a(encodes > 1, `the export gave up after ${encodes} encode attempt`);
    /* Counting attempts is not enough: a retry that shrinks by a hair also
       retries, and would spin for hundreds of rounds before bottoming out.
       Each attempt must be MEANINGFULLY smaller than the last. */
    a(encodes < 12, `the retry took ${encodes} attempts — it is barely shrinking`);
    a(r.toasts.some(m => /more than this browser will encode/.test(m)),
      `the final failure was not reported: ${JSON.stringify(r.toasts)}`);
  });
});

ta("the clipboard copy respects the cap too", () => {
  /* Same cap, and the clipboard is worse for exceeding it — nobody opens the
     clipboard to check what landed there. */
  const r = rig();
  r.env.exportSVGString = (tr, sc, map) => ({ str: "<svg/>", w: 9000, h: 9000 });
  /* The guard reads `window.ClipboardItem`, not a bare global — a rig that
     only supplies the bare one returns early and every assertion after the
     fetch step silently measures nothing. */
  r.env.navigator = { clipboard: { write: async () => {} } };
  r.env.ClipboardItem = class { constructor(o){ this.o = o; } };
  r.env.window = { ClipboardItem: r.env.ClipboardItem };
  const { copyPNGToClipboard, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["copyPNGToClipboard","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(copyPNGToClipboard, false).then(() => {
    a(r.canvas.width <= 16384 && r.canvas.height <= 16384,
      `the clipboard canvas was ${r.canvas.width}x${r.canvas.height}, past the cap`);
    a(r.toasts.some(m => /rasterise/.test(m)), `the clipboard fallback was silent: ${JSON.stringify(r.toasts)}`);
  });
});

t("the cap probe never allocates the canvas it is testing", () => {
  /* Probing 16384x16384 to learn whether 16384x16384 works allocates a
     gigabyte and can crash the tab — the exact opposite of what a
     size-safety check is for. Every probe canvas must be one pixel tall. */
  const r = rig();
  const sizes = [];
  const spy = {
    _w: 0, _h: 0,
    set width(v){ this._w = v; }, get width(){ return this._w; },
    set height(v){ this._h = v; sizes.push([this._w, v]); }, get height(){ return this._h; },
    getContext: () => ({ fillStyle: "", fillRect(){}, getImageData: () => ({ data: [0,0,0, spy._w <= 16384 ? 255 : 0] }) }),
  };
  r.env.document = { createElement: () => spy };
  r.env._rasterCap = null;
  const { rasterCap } = lift(["rasterCap"], r.env);
  rasterCap();
  a(sizes.length >= 2, `the probe tried ${sizes.length} sizes`);
  for (const [w, h] of sizes)
    a(h === 1, `the probe allocated ${w}x${h} — it must be one pixel tall`);
});

ta("the re-render happens at the FITTED scale, not the asked-for one", () => {
  /* Falling back but rendering the page at the original scale puts the
     letterpress rasters at the wrong resolution inside a smaller canvas. */
  const r = rig();
  const scales = [];
  r.env.exportSVGString = (tr, sc, map) => { scales.push(sc); return { str: "<svg/>", w: 5585, h: 6954 }; };
  const { exportPNG, exportPNGAt, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => {
    a(scales.length === 2, `exportSVGString ran ${scales.length} times, expected 2`);
    a(scales[0] === 4, `the first render was at ${scales[0]}, expected the asked-for 4`);
    a(scales[1] < 4 && scales[1] > 2.2, `the re-render was at ${scales[1]}, expected the fitted scale`);
  });
});

ta("PNG · Max exports at the largest scale that fits, and does not apologise", () => {
  /* Someone printing for a wall should not have to binary-search the menu.
     "max" asks for far more than any browser allows and is clamped down —
     and because being clamped is the POINT, it must not also be told that it
     was clamped. */
  const r = rig();
  r.env.exportSVGString = (tr, sc, map) => ({ str: "<svg/>", w: 5585, h: 6954 });
  const { exportPNG, exportPNGAt, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNGAt, 64, false, "max").then(() => {
    a(r.downloads.length === 1, `PNG Max produced ${r.downloads.length} files`);
    a(!r.toasts.some(m => /past what this browser can rasterise/.test(m)),
      `Max complained about being clamped, which is what it asked for: ${JSON.stringify(r.toasts)}`);
    a(r.canvas.height === 16384, `Max produced ${r.canvas.width}x${r.canvas.height}, expected the cap on the long side`);
    a(r.toasts.some(m => /Exported PNG at/.test(m)), "Max never reported what it produced");
  });
});

ta("a normal export still SAYS when it was clamped", () => {
  /* The counterpart of the test above: suppressing the message for "max"
     must not suppress it for someone who picked 4x and got 2.36x. */
  const r = rig();
  r.env.exportSVGString = (tr, sc, map) => ({ str: "<svg/>", w: 5585, h: 6954 });
  const { exportPNG, exportPNGAt, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 4, false).then(() => {
    a(r.toasts.some(m => /past what this browser can rasterise/.test(m)),
      `an explicit 4x was clamped silently: ${JSON.stringify(r.toasts)}`);
  });
});

ta("the export reports a PRINT size, not just pixels", () => {
  /* "Is this big enough for a wall?" is not answerable from a pixel count. */
  const r = rig();
  r.env.exportSVGString = (tr, sc, map) => ({ str: "<svg/>", w: 1000, h: 800 });
  const { exportPNG, exportPNGAt, inlineImageMap, fitRasterScale, rasterCap } =
    lift(["exportPNG","exportPNGAt","inlineImageMap","fitRasterScale","rasterCap"], r.env);
  return call(exportPNG, 3, false).then(() => {
    const done = r.toasts.find(m => /Exported PNG at/.test(m));
    a(done, `no success message: ${JSON.stringify(r.toasts)}`);
    a(/cm/.test(done), `the success message gives no print size: ${done}`);
    /* 3000px at 300dpi is 25.4cm — the number must be right, not just present. */
    a(/\b25×20cm\b/.test(done) || /25×20/.test(done), `the print size is wrong: ${done}`);
  });
});

/* The drain loop sits at the very END of the file, and asserts the list is
   not empty. A test registered below the loop is never awaited and the suite
   still says green (rule 46). */
if (!asyncTests.length){ console.log("FAIL no async tests were registered"); f++; }
for (const [n, fn] of asyncTests){
  try { await fn(); console.log("PASS", n); p++; }
  catch (e) { console.log("FAIL", n, "->", e.message); f++; }
}

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

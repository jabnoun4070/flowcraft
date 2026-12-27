/* Regression tests for the 24 July poster image bugs:
     - PNG export produced text only (remote images dropped / tainted the canvas)
     - "Edit image" did nothing on a Storage-hosted image (cross-origin taint)
     - PDF export lost effects (fades/gradients) — no print-color-adjust
   Where the logic is pure it's extracted from the shipped file and executed. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const ta = async (n, fn) => { try { await fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

/* ---------- image inlining (executed) ---------- */

const grab = re => (poster.match(re) || [])[0];
const src = [
  grab(/const _imgDataUrlCache = new Map\(\);/),
  grab(/async function inlineImageMap\(\)\{[\s\S]*?\n\}/),
  grab(/let _exportImgMap = null;[\s\S]*?function layerImg\(l\)\{[\s\S]*?\n\}/),
].join("\n");

function buildModule(doc){
  const assetOf = k => (k && doc.assets && doc.assets[k]) || null;
  const layerFaceImgs = () => null;
  const fetched = [];
  const fetch = async u => { fetched.push(u); return { ok:true, blob: async()=>({ _u:u }) }; };
  const FileReader = class { readAsDataURL(b){ this.result = "data:X-" + b._u.split("/").pop(); this.onload(); } };
  const mod = new Function("doc","assetOf","layerFaceImgs","fetch","FileReader","console",
    src + "; return { inlineImageMap, layerImg, setMap:m=>{_exportImgMap=m;} };"
  )(doc, assetOf, layerFaceImgs, fetch, FileReader, console);
  mod.fetched = fetched;
  return mod;
}

await ta("every remote image is fetched and inlined; data URLs are skipped", async () => {
  const doc = { assets:{ a1:"https://cdn/x/logo.png" }, layers:[
    { type:"image", img:"https://cdn/x/table.jpg" },
    { type:"image", img:"data:image/png;base64,AAAA" },
    { type:"image", imgRef:"a1" },
  ]};
  const mod = buildModule(doc);
  const map = await mod.inlineImageMap();
  a(mod.fetched.length === 2, "expected 2 fetches, got " + mod.fetched.length);
  a(!mod.fetched.some(u => /^data:/.test(u)), "a data: URL was fetched");
  a(map["https://cdn/x/table.jpg"] && map["https://cdn/x/logo.png"], "map missing entries");
});

await ta("layerImg swaps to the inlined URL only while the map is active", async () => {
  const doc = { assets:{}, layers:[{ type:"image", img:"https://cdn/x/table.jpg" }] };
  const mod = buildModule(doc);
  const live = mod.layerImg(doc.layers[0]);
  a(live === "https://cdn/x/table.jpg", "should return live URL before export");
  mod.setMap(await mod.inlineImageMap());
  a(/^data:/.test(mod.layerImg(doc.layers[0])), "should return data URL during export");
  mod.setMap(null);
  a(mod.layerImg(doc.layers[0]) === "https://cdn/x/table.jpg", "should revert after export");
});

/* ---------- export wiring (structural) ---------- */

t("exportPNG inlines images before building the SVG", () => {
  const i = poster.indexOf("async function exportPNG");
  const body = poster.slice(i, i + 2800);
  a(/_exportImgMap = await inlineImageMap\(\)/.test(body), "export does not inline images");
  const mapAt = body.indexOf("_exportImgMap = await inlineImageMap()");
  const svgAt = body.indexOf("const svg =");
  a(mapAt > -1 && svgAt > -1 && mapAt < svgAt, "SVG built before images were inlined");
});

t("exportPNG clears the map in a finally", () => {
  const i = poster.indexOf("async function exportPNG");
  const body = poster.slice(i, i + 3400);
  a(/finally\s*\{[\s\S]*?_exportImgMap = null/.test(body), "map not reset after export");
});

t("the layer/group rasterizer inlines images too", () => {
  const i = poster.indexOf("async function renderLayersToCanvas");
  const body = poster.slice(i, i + 500);
  a(/inlineImageMap\(\)/.test(body), "layer rasterizer does not inline images");
});

/* ---------- edit image (structural) ---------- */

t("openImageEditor requests CORS and tolerates a tainted canvas", () => {
  const i = poster.indexOf("function openImageEditor");
  const body = poster.slice(i, i + 900);
  a(/crossOrigin = "anonymous"/.test(body), "no crossOrigin request — canvas will taint");
  a(/drawFromLoaded/.test(body), "no shared draw path");
});

t("openImageEditor has a fetch fallback when the CORS load fails", () => {
  const i = poster.indexOf("function openImageEditor");
  const body = poster.slice(i, i + 1200);
  a(/onerror = async/.test(body), "no fetch fallback on load error");
  a(/readAsDataURL/.test(body), "fallback does not build a data URL");
});

t("drawFromLoaded guards toDataURL against a tainted canvas", () => {
  const i = poster.indexOf("function drawFromLoaded");
  const body = poster.slice(i, i + 700);
  a(/try \{ ied\.orig = ied\.work\.toDataURL/.test(body), "toDataURL not guarded — a taint throws and the dialog never opens");
});

/* ---------- PDF effects ---------- */

t("print CSS forces exact colour/effect rendering", () => {
  const i = poster.indexOf("@media print{");
  const body = poster.slice(i, i + 400);
  a(/print-color-adjust:exact/.test(body), "no print-color-adjust — PDF drops fades/gradients");
  a(/-webkit-print-color-adjust:exact/.test(body), "missing -webkit- prefix for Chromium");
});


/* ---- font preload + wrapping fix ---- */

t("exportPNG preloads fonts (decodes glyphs) before rasterising", () => {
  const i = poster.indexOf("async function exportPNG");
  const body = poster.slice(i, i + 2800);
  a(/F\.preload\(used, usedText\)/.test(body), "export does not preload/decode fonts");
  const preAt = body.indexOf("F.preload(used, usedText)");
  const svgAt = body.indexOf("const svg =");
  a(preAt > -1 && svgAt > -1 && preAt < svgAt, "fonts not decoded before the SVG is built");
});

t("FCFonts.preload loads used data-URL faces via the FontFace API", () => {
  const extras = readFileSync(new URL("../flowcraft-extras.js", import.meta.url), "utf8");
  a(/async preload\(usedStacks/.test(extras), "no preload method");
  const i = extras.indexOf("async preload(usedStacks");
  const body = extras.slice(i, i + 1400);
  a(/new FontFace\(/.test(body), "preload does not use the FontFace API");
  a(/document\.fonts\.add/.test(body), "loaded face is never added to the document");
  a(/await document\.fonts\.ready/.test(body), "preload does not await readiness");
});

t("export relaxes the vertical text clip so a near-fit line isn't lost", () => {
  a(/overflow:\$\{_exportImgMap\?"visible":"hidden"\}/.test(poster),
    "text still hard-clips during export — a heading's last line can vanish");
});

t("the print handler decodes fonts before the PDF snapshot", () => {
  const i = poster.indexOf('$("#printBtn").onclick');
  const body = poster.slice(i, i + 600);
  a(/F\.preload\(used, usedText\)/.test(body), "print does not preload fonts — PDF can catch a fallback face");
});


/* ---- register embedded faces so the SVG rasteriser honours them ---- */

t("export registers embedded faces on the document before rasterising", () => {
  const i = poster.indexOf("async function exportPNG");
  const body = poster.slice(i, i + 2800);
  a(/registerFacesFromCSS\(window\.__fcInlinedFontCSS\)/.test(body),
    "export does not register the inlined faces — the <img> SVG ignores @font-face");
});

ta("registerFacesFromCSS parses @font-face and loads data-URL faces", async () => {
  const fn = (poster.match(/async function registerFacesFromCSS\(css\)\{[\s\S]*?\n\}/) || [])[0];
  a(fn, "registerFacesFromCSS not found");
  const loaded = [];
  const FontFace = class { constructor(f,s,d){ this.family=f; this.desc=d||{}; } async load(){ loaded.push({ family:this.family, weight:this.desc.weight }); return this; } };
  const document = { fonts:{ _a:[], add(f){ this._a.push(f.family); }, get ready(){ return Promise.resolve(); } } };
  const reg = new Function("FontFace","document", fn + "; return registerFacesFromCSS;")(FontFace, document);
  const css = [
    '@font-face{font-family:"Cairo";src:url("data:font/ttf;base64,AAAA")}',
    '@font-face{font-family:Amiri;font-weight:700;src:url(data:font/woff2;base64,BBBB) format("woff2")}',
    '@font-face{font-family:Net;src:url(https://x/y.woff2)}',
  ].join("\n");
  await reg(css);
  a(loaded.some(f => f.family === "Cairo"), "uploaded face not loaded");
  a(loaded.some(f => f.family === "Amiri" && String(f.weight).trim() === "700"), "weighted face not loaded");
  a(!loaded.some(f => f.family === "Net"), "network-only src should be skipped");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

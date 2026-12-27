/* Regression tests for the Pro -> Poster handoff round, 24 July 2026:
     H1. "send to poster" lost the font and came out low quality
     H2. "save as custom shape" lost the text entirely
   Plus the Google-font inlining that H1 depends on. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const ta = async (n, fn) => { try { await fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = x => readFileSync(new URL(`../${x}`, import.meta.url), "utf8");

const poster = read("flowcraft-poster.html");
const pro    = read("flowcraft-pro.html");

/* ============ H1a. vector, not raster ============ */

t("Pro can build vector markup for a selection", () => {
  a(/function selectionToVector\(\)/.test(pro), "no selectionToVector helper");
  const i = pro.indexOf("function selectionToVector()");
  const body = pro.slice(i, i + 1400);
  a(/shapeMarkup\(s, true\)/.test(body), "does not use the real shape renderer");
  a(/connMarkup\(c, true\)/.test(body), "connectors would be dropped");
});

t("the handoff prefers vector and only falls back to raster", () => {
  const i = pro.indexOf("async function sendSelectionToPoster()");
  const body = pro.slice(i, i + 1600);
  a(/selectionToVector\(\)/.test(body), "still rasterises unconditionally");
  a(/kind:"svg"/.test(body), "no vector payload");
  const vecAt = body.indexOf("selectionToVector()");
  const pngAt = body.indexOf("selectionToPNGDataURL");
  a(vecAt > -1 && pngAt > -1 && vecAt < pngAt, "raster is attempted before vector");
});

t("Poster accepts the vector handoff as a crisp multi shape", () => {
  a(/p\.kind === "svg"/.test(poster), "poster ignores vector handoffs");
  const i = poster.indexOf('p.kind === "svg"');
  const body = poster.slice(i, i + 500);
  a(/kind: "multi"/.test(body), "not placed as a vector shape layer");
  a(/svg: p\.svg/.test(body), "markup not carried onto the layer");
});

t("the legacy raster handoff still works", () => {
  a(/p\.kind === "image"/.test(poster), "old image payloads would be ignored");
});

/* ============ H1b. Google fonts get inlined ============ */

const extrasSrc = read("flowcraft-extras.js")
  .replace(/^\s*import\s[^\n]*$/gm, "")
  .replace(/^\s*window\.[A-Za-z_$][\w$]*\s*=[^\n]*$/gm, "")
  .replace(/^\s*Object\.assign\(window[^\n]*$/gm, "")
  .replace(/^\s*globalThis\.[^\n]*$/gm, "");
const { FCFonts } = await import("data:text/javascript;base64," +
  Buffer.from(extrasSrc).toString("base64"));

function stubNetwork(css){
  let fetched = 0;
  globalThis.fetch = async (u) => u.includes("css2")
    ? { ok:true, text: async()=>css }
    : (fetched++, { ok:true, blob: async()=>({ _b:u }) });
  globalThis.FileReader = class {
    readAsDataURL(b){ this.result = "data:font/woff2;base64,X-"+b._b.split("/").pop(); this.onload(); }
  };
  return () => fetched;
}

await ta("a Google font is fetched and inlined as data URLs", async () => {
  stubNetwork(`@font-face{font-family:Caveat;font-weight:400;src:url(https://fonts.gstatic.com/s/latin.woff2) format("woff2");unicode-range:U+0000-00FF;}`);
  FCFonts._cssCache.clear();
  FCFonts.installed = [{ id:"g1", name:"Caveat", source:"google", href:"https://fonts.googleapis.com/css2?family=Caveat" }];
  const css = await FCFonts.embeddedCSS(new Set([`"Caveat", sans-serif`]));
  a(css.includes("data:font/woff2;base64,"), "font file not inlined: " + css);
  a(!/url\(https:\/\//.test(css), "a live URL survived — it resolves to nothing inside an <img>");
});

await ta("Google subsets are kept by the script actually used, not assumed Latin", async () => {
  let CSS = "";
  for (const w of [300,400,500,600,700,800,900])
    for (const [n,ur] of [["cyrillic","U+0400-045F"],["greek","U+0370-03FF"],["latin","U+0000-00FF"]])
      CSS += `@font-face{font-family:Caveat;font-weight:${w};src:url(https://fonts.gstatic.com/s/${n}-${w}.woff2) format("woff2");unicode-range:${ur};}\n`;
  FCFonts.installed = [{ id:"g1", name:"Caveat", source:"google", href:"https://fonts.googleapis.com/css2?family=Caveat" }];

  // Latin text → only latin kept.
  stubNetwork(CSS); FCFonts._cssCache.clear();
  let css = await FCFonts.embeddedCSS(new Set([`"Caveat", sans-serif`]), "Hello");
  a(css.includes("latin"), "latin subset dropped for Latin text");
  a(!css.includes("cyrillic") && !css.includes("greek"), "unused scripts kept for Latin text");

  // Cyrillic text → cyrillic kept (this is the bug that broke Arabic posters).
  const count = stubNetwork(CSS); FCFonts._cssCache.clear();
  css = await FCFonts.embeddedCSS(new Set([`"Caveat", sans-serif`]), "Привет");
  a(css.includes("cyrillic"), "cyrillic subset dropped for Cyrillic text — the export-blank bug");
  a(count() <= 24, "fetch cap exceeded: " + count());
});

await ta("uploaded fonts still embed without any network call", async () => {
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  FCFonts._cssCache.clear();
  FCFonts.installed = [{ id:"f1", name:"My Font", source:"file", dataUrl:"data:font/ttf;base64,AAA" }];
  const css = await FCFonts.embeddedCSS(new Set([`"My Font", sans-serif`]));
  a(css.includes(`font-family:"My Font"`), css);
});

await ta("fonts not used by the document are excluded", async () => {
  FCFonts._cssCache.clear();
  FCFonts.installed = [{ id:"f1", name:"My Font", source:"file", dataUrl:"data:font/ttf;base64,AAA" }];
  const css = await FCFonts.embeddedCSS(new Set([`"Something Else", sans-serif`]));
  a(css.trim() === "", "unused font embedded: " + css);
});

t("Poster's export warms the inlined CSS before rasterising", () => {
  const i = poster.indexOf("async function exportPNG");
  const body = poster.slice(i, i + 2200);
  a(/embeddedCSS\(/.test(body), "export does not inline Google faces");
  a(/__fcInlinedFontCSS/.test(body), "warmed CSS never handed to exportHTML");
  a(/document\.fonts\.ready/.test(body), "does not wait for fonts to load");
});

/* ============ H2. custom shape keeps its text ============ */

t("saving a single custom shape keeps the caption", () => {
  const i = pro.indexOf("async function saveCustomShape(s)");
  const body = pro.slice(i, i + 2000);
  a(/text: s\.text \|\| ""/.test(body), "text still discarded");
  a(/fontSize: s\.fontSize/.test(body), "text styling not preserved");
  a(/tColor: s\.tColor/.test(body), "text colour not preserved");
});

t("Poster rebuilds that caption as an editable shape label", () => {
  const i = poster.indexOf('kind:"custom"');
  const body = poster.slice(i, i + 700);
  a(/text: cs\.text/.test(body), "caption not mapped onto the layer");
  a(/tFont: cs\.font/.test(body), "font not mapped to the label");
  a(/tSize:/.test(body) && /tColor:/.test(body), "label styling not mapped");
});

t("dropping a custom shape back into Pro restores its text", () => {
  const i = pro.indexOf("function defFromLibEl(elm)");
  const body = pro.slice(i, i + 900);
  a(/text:c\.text\|\|""/.test(body), "Pro placement drops the caption");
  const j = pro.indexOf('if (def.t === "path")');
  const pb = pro.slice(j, j + 600);
  a(/def\.fontSize/.test(pb) && /def\.tColor/.test(pb), "text styling not applied on placement");
});

t("the group save path is unchanged", () => {
  a(/async function saveCustomShapeGroup\(\)/.test(pro), "group save disappeared");
  const i = pro.indexOf("async function saveCustomShapeGroup()");
  a(/svg: markup/.test(pro.slice(i, i + 2600)), "group path no longer stores markup");
});


await ta("the unicode-range parser handles ranges and wildcards", async () => {
  const extras = readFileSync(new URL("../flowcraft-extras.js", import.meta.url), "utf8");
  const fn = extras.match(/_parseUnicodeRange\(block\) \{[\s\S]*?\n  \},/)[0];
  const obj = new Function("return { " + fn.replace(/,$/, "") + " };")();
  const arabic = obj._parseUnicodeRange('src:url(x);unicode-range:U+0600-06FF,U+FB50-FDFF');
  a(arabic.some(([lo,hi]) => 0x0627 >= lo && 0x0627 <= hi), "Arabic alef not covered");
  const wild = obj._parseUnicodeRange('unicode-range:U+04??');
  a(wild[0][0] === 0x0400 && wild[0][1] === 0x04FF, "wildcard not expanded: " + JSON.stringify(wild));
  a(obj._parseUnicodeRange("no range here") === null, "should return null when absent");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

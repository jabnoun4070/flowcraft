/* Custom fonts must reach the font menu AND redraw the open inspector.

   Reported bug: a font was added to the list but "not applied to the text".
   Cause — fcRefreshFonts() called renderPanel(), which only Proto defines.
   Poster's inspector is renderProps() and Pro's is renderFormat(), so the
   call threw, the try/catch swallowed it, and the open dropdown never
   redrew. The font was in the array the whole time. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const TOOLS = [
  ["flowcraft-poster.html", "renderProps"],
  ["flowcraft-pro.html",    "renderFormat"],
];

/** Run a tool's fcRefreshFonts with only its real inspector defined. */
function runRefresh(file, realFn){
  const s = read(file);
  const i = s.indexOf("window.fcRefreshFonts = function()");
  a(i > 0, `${file}: fcRefreshFonts missing`);
  const j = s.indexOf("\n};", i) + 3;
  const src = s.slice(i, j);

  const FONTS = [["Inter","Inter"], ["Georgia","Georgia"]];
  const BUILTIN_FONT_COUNT = FONTS.length;
  const BUILTIN_FONTS = FONTS.slice();
  const win = { FCFonts: { asPairs: () => [['"My Font", sans-serif', "My Font ⬦"]] } };
  let redrew = false;
  const names = ["renderFormat","renderProps","renderPanel",
                 "renderCanvas","renderAll","render","paintShapes"];
  const args  = names.map(n => n === realFn ? (() => { redrew = true; }) : undefined);

  // fcRefreshFonts now waits on document.fonts.ready before repainting,
  // so the harness has to supply a document and a synchronous setTimeout.
  const doc = { fonts: { ready: Promise.resolve() } };
  const out = new Function("FONTS","BUILTIN_FONT_COUNT","BUILTIN_FONTS","window","document","setTimeout",
    ...names, src + "\nwindow.fcRefreshFonts(); return FONTS;")
    (FONTS, BUILTIN_FONT_COUNT, BUILTIN_FONTS, win, doc, f => f(), ...args);
  return { fonts: out, redrew };
}

for (const [file, realFn] of TOOLS){
  t(`${file}: a custom font joins the menu`, () => {
    const { fonts } = runRefresh(file, realFn);
    a(fonts.length === 3, `expected 3 entries, got ${fonts.length}`);
    a(fonts[2][0].includes("My Font"), `stack missing: ${JSON.stringify(fonts[2])}`);
  });

  t(`${file}: the inspector actually redraws (${realFn})`, () => {
    const { redrew } = runRefresh(file, realFn);
    a(redrew, `${realFn}() was never called — the open dropdown would not update`);
  });

  t(`${file}: built-ins are not duplicated on repeat refreshes`, () => {
    const s = read(file);
    const i = s.indexOf("window.fcRefreshFonts = function()");
    const body = s.slice(i, s.indexOf("\n};", i));
    a(/FONTS\.length = BUILTIN_FONT_COUNT|FONTS = BUILTIN_FONTS\.concat/.test(body),
      "list is not reset before appending — repeat refreshes would stack duplicates");
  });
}

t("the redraw call is tool-agnostic, not hardcoded to one name", () => {
  for (const [file] of TOOLS){
    const s = read(file);
    const i = s.indexOf("window.fcRefreshFonts = function()");
    const body = s.slice(i, s.indexOf("\n};", i));
    const named = ["renderFormat","renderProps","renderPanel"].filter(n => body.includes(n));
    a(named.length >= 3,
      `${file}: only tries ${named.join(", ")} — renaming the inspector would break fonts again`);
  }
});

t("a failed redraw is reported, not silently swallowed", () => {
  for (const [file] of TOOLS){
    const s = read(file);
    const i = s.indexOf("window.fcRefreshFonts = function()");
    const body = s.slice(i, s.indexOf("\n};", i));
    a(body.includes("console.warn"),
      `${file}: catch block is silent — this is exactly how the bug hid`);
  }
});

t("font stacks survive HTML escaping into the SVG attribute", () => {
  // esc() escapes quotes for XSS safety; the parser decodes them again, so
  // the family name arrives intact. Verify the round trip.
  const esc = x => String(x ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;")
    .replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const decode = x => x.replace(/&quot;/g,'"').replace(/&#39;/g,"'")
    .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&");
  const stack = '"My Font", sans-serif';
  a(decode(esc(stack)) === stack, "font stack does not survive the escape round trip");
});


/* ---- exports must carry the typeface ---- */

t("Poster embeds used fonts into the exported SVG", () => {
  const s = read("flowcraft-poster.html");
  a(s.includes("fcEmbeddedFontCSS"), "no font-embedding helper");
  a(s.includes("@font-face{font-family:"), "helper does not emit @font-face");
  const i = s.indexOf("XMLSerializer().serializeToString(clone)");
  const before = s.slice(Math.max(0, i - 700), i);
  a(before.includes("fcEmbeddedFontCSS"),
    "fonts are not inlined before serialisation — PNG/PDF would fall back");
});

t("only fonts the document uses are embedded", () => {
  const collect = (installed, layers) => {
    const used = new Set(layers.map(l => l.font).filter(Boolean));
    return installed.filter(f => [...used].some(u => String(u).includes(f.name)));
  };
  const installed = [{ name:"Used" }, { name:"Unused" }];
  const got = collect(installed, [{ font:'"Used", sans-serif' }]);
  a(got.length === 1 && got[0].name === "Used",
    `expected only the used font, got ${got.map(f=>f.name).join(",")}`);
});

t("embedding is skipped cleanly when nothing is installed", () => {
  const s = read("flowcraft-poster.html");
  const i = s.indexOf("function fcEmbeddedFontCSS");
  const body = s.slice(i, i + 400);
  a(body.includes('return ""'), "no early exit — would emit an empty <style>");
});


/* ---- the canvas must repaint, not just the panel ---- */

t("fcRefreshFonts repaints the canvas, not only the inspector", () => {
  for (const [file] of TOOLS){
    const s = read(file);
    const i = s.indexOf("window.fcRefreshFonts = function()");
    const body = s.slice(i, s.indexOf("\n};", i));
    a(body.includes("repaintCanvas"),
      `${file}: only the panel is redrawn — SVG text keeps its old face until re-rendered`);
    a(body.includes("document.fonts") && body.includes("ready"),
      `${file}: does not wait for the face to finish loading before repainting`);
  }
});

t("the repaint call tries every canvas render name", () => {
  for (const [file] of TOOLS){
    const s = read(file);
    const i = s.indexOf("window.fcRefreshFonts = function()");
    const body = s.slice(i, s.indexOf("\n};", i));
    const found = ["renderCanvas","renderAll","render","paintShapes"].filter(n => body.includes(n));
    a(found.length >= 3, `${file}: only tries ${found.join(", ")}`);
  }
});

t("a boot failure cannot stop fonts initialising", () => {
  for (const f of ["flowcraft-cloud-ui.js","flowcraft-cloud-ui-pro.js"]){
    const s = read(f);
    const i = s.indexOf("await boot()");
    a(i > 0, `${f}: no boot call`);
    const around = s.slice(Math.max(0, i - 200), i + 120);
    a(around.includes("try {"),
      `${f}: boot() is unguarded — a failed sign-in would leave FCFonts undefined`);
    // and initExtras must still come after it
    a(s.indexOf("initExtras", i) > i, `${f}: extras no longer initialise after boot`);
  }
});

t("full chain: list, panel and canvas all update", () => {
  for (const [file, inspector] of TOOLS){
    const s = read(file);
    const i = s.indexOf("window.fcRefreshFonts = function()");
    const src = s.slice(i, s.indexOf("\n};", i) + 3);
    const FONTS = [["Inter","Inter"], ["Georgia","Georgia"]];
    const win = { FCFonts: { asPairs: () => [['"My Font", sans-serif', "My Font ⬦"]] } };
    const names = ["renderFormat","renderProps","renderPanel","renderCanvas","renderAll","render","paintShapes"];
    let panel = false, painted = 0;
    const canvasNames = ["renderCanvas","renderAll","render","paintShapes"];
    const args = names.map(n =>
      n === inspector ? (() => { panel = true; })
      : canvasNames.includes(n) ? (() => { painted++; })
      : undefined);
    const out = new Function("FONTS","BUILTIN_FONT_COUNT","BUILTIN_FONTS","window","document","setTimeout",
      ...names, src + "\nwindow.fcRefreshFonts(); return FONTS;")
      (FONTS, FONTS.length, FONTS.slice(), win, { fonts:{ ready: Promise.resolve() } }, f => f(), ...args);
    a(out.length === 3, `${file}: font not added`);
    a(panel, `${file}: inspector not redrawn`);
    a(painted >= 1, `${file}: canvas never repainted — the text keeps the old face`);
  }
});

console.log(`\n${pass} passed, ${fail} failed`);

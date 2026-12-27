/* The letterpress effect where it meets the page: caching, the drag path, and
   export scale.

   These lift the real functions out of flowcraft-pro.html and run them, rather
   than asserting that the source contains the right branch — ground rule 7. The
   difference matters here more than usual, because the whole design is about
   WHEN the expensive render runs, and "the code contains a dragCtx check" says
   nothing about whether the check is reached.

   FCLetter.render is stubbed with a counter. That is the point: what is being
   measured is how many times the pipeline is invoked and at what scale, not
   what it draws. The engine's own output is covered by letterpress.test.mjs. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* Brace-count a named function out of the page. Template literals in the page
   defeat naive counting elsewhere, but these four are free of them. */
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found in flowcraft-pro.html`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const grabDecl = re => { const m = re.exec(pro); a(m, `declaration not found: ${re}`); return m[0]; };

/* Build a sandbox with the page's own cache maps and functions. */
function sandbox() {
  const calls = [];
  const FCLetter = {
    cacheKey: o => [o.style, o.text, o.w, o.h, o.scale || 1, (o.cols || []).join(","),
                    o.seed, o.size, o.depth].join("|"),
    render(o) {
      calls.push({ scale: o.scale, w: o.w, h: o.h, text: o.text });
      return { canvas: { toDataURL: () => `data:png,${calls.length}` },
               font: { requested: "Bungee", actual: "Bungee", substituted: false } };
    },
  };
  const src = [
    grabDecl(/const letterFxCache = new Map\(\);[^\n]*\n/),
    grabDecl(/const letterFxLast = new Map\(\);[^\n]*\n/),
    grabDecl(/const letterFxFont = new Map\(\);[^\n]*\n/),
    "let letterFxTimer = 0, letterFxDirty = false;",
    "let letterFxExportScale = 1;",
    grab("letterFxKey"), grab("letterFxRender"),
    grab("letterFxFontOf"), grab("letterFxDefer"), grab("letterFxBody"),
    `return { letterFxKey, letterFxRender, letterFxBody, letterFxFontOf,
              cache: letterFxCache, last: letterFxLast,
              setExportScale: v => { letterFxExportScale = v; },
              setDrag: v => { dragCtx = v; } };`,
  ].join("\n");

  let dragCtx = null;
  const api = new Function("FCLetter", "fontFam", "scheduleFullRender", "setTimeout",
                           "clearTimeout", "dragCtxRef",
    `let dragCtx = null;
     const __ret = (function(){ ${src} })();
     return __ret;`)(
    FCLetter, () => "Inter, sans-serif", () => {}, () => 1, () => {}, null);
  return { api, calls, FCLetter };
}

const shape = over => ({ id: 1, type: "text", text: "HELLO", w: 300, h: 150,
                         letterFx: { style: "graffiti", seed: 1 }, ...over });

/* ------------------------------------------------------------------ */

t("the first render is computed, the second is served from cache", () => {
  const { api, calls } = sandbox();
  const s = shape();
  const one = api.letterFxBody(s, false);
  const two = api.letterFxBody(s, false);
  a(calls.length === 1, `expected 1 pipeline run, got ${calls.length}`);
  a(one === two, "the same shape should give the same markup");
  a(/^<image href="data:png,/.test(one), `body was ${one.slice(0, 40)}`);
});

t("moving a shape does not re-render — the key has no x or y in it", () => {
  const { api, calls } = sandbox();
  const s = shape();
  api.letterFxBody(s, false);
  s.x = 900; s.y = -40; s.rot = 30; s.opacity = 0.4;
  api.letterFxBody(s, false);
  a(calls.length === 1, `moving re-ran the pipeline ${calls.length} times`);
});

t("retyping re-renders", () => {
  const { api, calls } = sandbox();
  const s = shape();
  api.letterFxBody(s, false);
  s.text = "HELLO!";
  api.letterFxBody(s, false);
  a(calls.length === 2, `expected a re-render after retyping, got ${calls.length} runs`);
});

t("resizing mid-drag stretches the last bitmap instead of re-rendering", () => {
  const { api, calls } = sandbox();
  const s = shape();
  const before = api.letterFxBody(s, false);
  a(calls.length === 1, "setup");

  api.setDrag({ kind: "resize" });
  for (let i = 1; i <= 20; i++) { s.w = 300 + i * 7; api.letterFxBody(s, false); }
  a(calls.length === 1, `a 20-frame drag ran the pipeline ${calls.length} times`);

  // ...and the stale frame is stretched to the CURRENT box, so it tracks the handle
  const mid = api.letterFxBody(s, false);
  a(mid.includes(`width="${s.w}"`), `mid-drag body did not follow the box: ${mid}`);
  a(mid.includes(before.match(/href="([^"]+)"/)[1]), "mid-drag should reuse the last bitmap");

  // on commit, the real render lands
  api.setDrag(null);
  api.letterFxBody(s, false);
  a(calls.length === 2, `commit should render exactly once, got ${calls.length - 1}`);
});

t("CONTROL — without the drag guard the same gesture would render every frame", () => {
  // The measurement above is only meaningful if a 20-frame resize genuinely
  // changes the cache key each frame. Confirm it does, by running the same
  // sweep with no drag in progress.
  const { api, calls } = sandbox();
  const s = shape();
  for (let i = 1; i <= 20; i++) { s.w = 300 + i * 7; api.letterFxBody(s, false); }
  a(calls.length === 20, `expected 20 distinct renders undragged, got ${calls.length}`);
});

t("a shape with no bitmap yet draws nothing mid-drag rather than throwing", () => {
  const { api, calls } = sandbox();
  const s = shape();
  api.setDrag({ kind: "move" });
  const body = api.letterFxBody(s, false);
  a(body === "", `expected an empty body, got ${body}`);
  a(calls.length === 0, "nothing should have rendered inside the drag");
});

t("export renders at the export scale, not the screen scale", () => {
  const { api, calls } = sandbox();
  const s = shape();
  api.letterFxBody(s, false);
  a(calls[0].scale === 1, `screen render was at scale ${calls[0].scale}`);
  api.setExportScale(3);
  api.letterFxBody(s, true);
  a(calls.length === 2, "export should not reuse the 1x bitmap");
  a(calls[1].scale === 3, `export ran at scale ${calls[1].scale}, expected 3`);
});

t("export renders even mid-drag — a deferred render would miss the file", () => {
  const { api, calls } = sandbox();
  const s = shape();
  api.setDrag({ kind: "resize" });
  api.setExportScale(2);
  const body = api.letterFxBody(s, true);
  a(calls.length === 1, `export inside a drag ran ${calls.length} times, expected 1`);
  a(calls[0].scale === 2, `export ran at scale ${calls[0].scale}`);
  a(body.includes("<image"), "export body should still be an image");
});

t("the cache is bounded, and drops its oldest entries", () => {
  const { api } = sandbox();
  const s = shape();
  for (let i = 0; i < 120; i++) { s.text = "T" + i; api.letterFxBody(s, false); }
  a(api.cache.size <= 48, `cache grew to ${api.cache.size}`);
});

t("the font actually used is reported per shape", () => {
  const { api } = sandbox();
  const s = shape();
  a(api.letterFxFontOf(s) === null || api.letterFxFontOf(s) === undefined,
    "nothing rendered yet, so there is nothing to report");
  api.letterFxBody(s, false);
  const font = api.letterFxFontOf(s);
  a(font && font.actual === "Bungee", `font came back as ${JSON.stringify(font)}`);
});

/* ------------------------------------------------------------------
   Wiring that has to be true of the page itself. Kept to structural facts
   that cannot be checked by running one function in isolation.
   ------------------------------------------------------------------ */

t("shapeMarkup routes an effect text shape to the raster body", () => {
  const src = grab("shapeMarkup");
  a(/s\.type === "text" && s\.letterFx\s*\)\s*\?\s*letterFxBody/.test(src),
    "the text branch does not call letterFxBody");
});

t("the live <text> layer is suppressed for an effect shape", () => {
  // Both would otherwise draw: the bitmap glyphs and a live <text> on top.
  const src = grab("shapeMarkup");
  a(/noText\s*=[^;]*s\.type==="text" && s\.letterFx/.test(src),
    "textMarkup is not suppressed when an effect is active");
});

t("both PNG paths hand their raster scale to the SVG builder", () => {
  /* N+44: both paths became async and gained an image-inlining step before
     the builder call, so the old regex — which pinned the two statements as
     ADJACENT — went red while the scale was still being passed correctly.
     Re-anchored on the call itself rather than on its position, which is what
     the test's name actually claims. */
  a(/exportSVGString\(transparent, scale, [\w.]+\)/.test(pro),
    "exportPNG does not pass its scale — the export would upscale a 1x bitmap");
  a(/exportSVGString\(transparent, 2, [\w.]+\)/.test(pro),
    "the clipboard path does not pass its scale");
});

t("the engine is inlined verbatim, so it survives file://", () => {
  const mod = readFileSync(new URL("../flowcraft-letterpress.js", import.meta.url), "utf8").replace(/\s+$/, "");
  const i = pro.indexOf("/* ===== FCLetter — inlined VERBATIM");
  a(i > 0, "no FCLetter block in the page");
  const j = pro.indexOf("/* ===== end FCLetter ===== */", i);
  a(pro.slice(i, j).includes(mod), "the inlined copy has drifted — run node tools/sync-inline.mjs");
  a(pro.slice(i, j).includes("(function (root) {"),
    "the IIFE was flattened — that is how the Mesh warp tool was killed once");
});

t("the lettering effect has its own Font control, and it is a string", () => {
  /* Reported from use: "the font and the style seem not linked". The effect
     renders from `s.letterFx`; the Text panel's Font dropdown writes `s.font`,
     which the effect never reads — so choosing a font up there did nothing at
     all to a lettering text. A control that silently does nothing is worse
     than a missing one, so the effect got its own. */
  a(/data-lfx="font"/.test(pro), "there is no font control on the lettering panel");
  /* Scoped to the SELECT, not the whole file: the phrase appears in prose
     elsewhere, so a document-wide grep passed against a control that had lost
     its default option entirely. */
  const selBlock = pro.slice(pro.indexOf('<label>Font</label><select class="fsel" data-lfx="font"'));
  const selEnd = selBlock.indexOf("</select>");
  a(selEnd > 0, "the lettering font select is not closed");
  const opts = selBlock.slice(0, selEnd);
  a(/preset default<\/option>/.test(opts),
    "the preset's own face is not offered as the empty default");
  a(/value=""/.test(opts), "there is no way back to the preset's own face");
  a(/fxFonts\.map/.test(opts), "the lettering fonts are not listed");

  /* The whole listener, not up to the first `});` — the commit function closes
     with one of those long before the wiring below it, so the short slice cut
     the assertions off mid-handler and reported them missing. */
  const h = pro.slice(pro.indexOf('fmt.querySelectorAll("[data-lfx]")'));
  const body = h.slice(0, h.indexOf('fmt.querySelectorAll("[data-lfxswash]")'));
  a(/k === "font"/.test(body), "the handler treats the font like a slider");
  a(/sh\.letterFx\.font = inp\.value/.test(body),
    "the font is coerced with `+`, which would store NaN and render nothing");
  a(/if \(inp\.value\) sh\.letterFx\.font = inp\.value; else delete sh\.letterFx\.font/.test(body),
    "an empty choice does not fall back to the preset's own face");
  a(/k !== "style" && k !== "font"/.test(body),
    "the font would overwrite a slider's percentage readout");
  a(/\(k === "style" \|\| k === "font"\) \? "change" : "input"/.test(body),
    "the font select is wired to `input` rather than `change`");
});


t("the Text panel does not offer a Font that cannot reach the render", () => {
  /* The other half of "not linked". With an effect on, `s.font` never touches
     the bitmap — so a live dropdown there is a control that silently does
     nothing, which is worse than no control at all. */
  const i = pro.indexOf('html += `<div class="fsec"><h4>Text</h4>');
  a(i > 0, "the Text panel was not found");
  const body = pro.slice(i, i + 1200);
  a(/const fxOn = shapes\.some\(sh => sh\.letterFx\)/.test(pro.slice(i - 800, i)),
    "the panel does not check whether a lettering effect is on");
  a(/\$\{fxOn/.test(body), "the Font row is offered regardless of the effect");
  a(/Set by the lettering effect above/.test(body),
    "it hides the dead control without saying where the live one is");
  a(/data-p="font"/.test(body), "the plain-text case lost its Font dropdown");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

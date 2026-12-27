/* flowcraft-export.js — the SHARED export module, imported by Pro (via
 * flowcraft-cloud-ui-pro.js), by Poster and by Data.
 *
 * Two defects were fixed here in D5, with the owner's permission, because a
 * defect in a shared module is a decision and not a fix (rule 106):
 *
 *   1. `toPNG` rasterised the SVG through `URL.createObjectURL`. An SVG loaded
 *      into an <img> from a blob: URL is treated as CROSS-ORIGIN by Firefox and
 *      WebKit, which taints the canvas — and the failure surfaces only at
 *      toBlob, as "Tainted canvases may not be exported", long after the
 *      drawing looked fine. Poster worked around it locally; this is the
 *      upstream fix and it reaches all three apps.
 *   2. The SVG preset promised the file was "editable in Illustrator/Inkscape".
 *      Those applications open it, but what they get is rendered geometry, not
 *      a chart with data behind it. Rule 103: name what you can, never what you
 *      cannot.
 *
 * The first is tested by RUNNING the rasteriser against fakes and asking them
 * what happened, not by grepping for a string — a presence check on
 * `data:image/svg` is satisfied by a guard or by dead code that merely mentions
 * it (rules 90, 95, 96). The fake `URL.createObjectURL` THROWS, so any use of
 * it fails loudly rather than being reasoned about (rule 8).
 *
 * A COVERAGE pass for everything except those two, which were red before the
 * fix (rules 16, 109). `_sabotage-export-shared.mjs` is the evidence.
 *
 * Run against a different build with:  FC_EXPORT=… node export-shared.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const asyncTests = [];
const ta = (n, fn) => asyncTests.push([n, fn]);
const a = (c, m) => { if (!c) throw new Error(m); };

const src = readFileSync(new URL(process.env.FC_EXPORT || "../flowcraft-export.js", import.meta.url), "utf8");

/* Lift one method off the FCExport object literal. Rule 111: walk the
   parameter list to its closing paren before counting braces, so a
   destructured default cannot close the count on the signature. */
const grabMethod = (name) => {
  const i = src.search(new RegExp(`\\n  (?:async )?${name}\\s*\\(`));
  if (i < 0) return null;
  let j = src.indexOf("(", i), pd = 0;
  while (j < src.length){ if (src[j] === "(") pd++; else if (src[j] === ")"){ pd--; if (!pd){ j++; break; } } j++; }
  const sig = src.slice(src.indexOf("(", i), j);
  while (j < src.length && src[j] !== "{") j++;
  let d = 0, k = j;
  while (k < src.length){ if (src[k] === "{") d++; else if (src[k] === "}"){ d--; if (!d) break; } k++; }
  return { args: sig.slice(1, -1), body: src.slice(j + 1, k) };
};

/* A rig that records what the rasteriser reaches for. Every fake is at least
   as strict as the real thing: createObjectURL throws outright, and toBlob
   refuses if the canvas was never drawn into. */
function runToPNG(svgStr, opts = {}){
  const m = grabMethod("toPNG");
  a(m, "toPNG is not in this build");
  const log = { objectUrls: 0, srcs: [], drew: false, revoked: 0 };
  const fake = {
    Image: class { set src(v){ log.srcs.push(v); queueMicrotask(() => this.onload && this.onload()); }
                   get src(){ return log.srcs[log.srcs.length - 1]; } },
    URL: { createObjectURL(){ log.objectUrls++; throw new Error("createObjectURL reached"); },
           revokeObjectURL(){ log.revoked++; } },
    Blob: class { constructor(parts){ this.parts = parts; } },
    document: { createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({ fillRect(){}, drawImage(){ log.drew = true; }, set fillStyle(v){} }),
      toBlob: cb => cb(log.drew ? { type: "image/png" } : null),
    }) },
  };
  const fn = new Function("Image", "URL", "Blob", "document",
    `return async function(${m.args}){${m.body}};`)(fake.Image, fake.URL, fake.Blob, fake.document);
  return fn.call({}, svgStr, opts.w ?? 100, opts.h ?? 50, opts.targetW ?? null, opts.bg ?? null)
    .then(r => ({ ...log, result: r }), e => ({ ...log, threw: e.message }));
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="9" height="9"/></svg>`;

/* ---------------- 1. the tainted-canvas fix ---------------- */

ta("toPNG never creates an object URL for the SVG it rasterises", async () => {
  const r = await runToPNG(SVG);
  a(!r.threw, `toPNG threw: ${r.threw}`);
  a(r.objectUrls === 0,
    "toPNG called URL.createObjectURL — an SVG loaded from a blob: URL taints the canvas in Firefox and WebKit");
});

ta("the image is loaded from a data: URL that carries the SVG itself", async () => {
  const r = await runToPNG(SVG);
  a(r.srcs.length === 1, `${r.srcs.length} images were loaded, expected 1`);
  const url = r.srcs[0];
  a(/^data:image\/svg\+xml/.test(url), `the rasteriser loaded ${url.slice(0, 40)}…`);
  /* The URL must actually carry the document, not merely have the right
     scheme — a data: URL of an empty string would satisfy the check above and
     rasterise nothing (rule 72). */
  a(decodeURIComponent(url.slice(url.indexOf(",") + 1)).includes(`<rect width="9"`),
    "the data: URL does not contain the SVG that was passed in");
});

ta("the canvas is drawn into and a blob comes back", async () => {
  const r = await runToPNG(SVG);
  a(r.drew, "drawImage was never called — the rasteriser produced an empty canvas");
  a(r.result && r.result.type === "image/png", `toPNG returned ${JSON.stringify(r.result)}`);
});

ta("nothing is revoked, because nothing was allocated", async () => {
  const r = await runToPNG(SVG);
  /* A revoke left behind after the blob: URL was removed is harmless but
     misleading — it reads as though a handle is being managed. */
  a(r.revoked === 0, "a URL was revoked that was never created");
});

ta("an absurd canvas is refused before it is allocated", async () => {
  const r = await runToPNG(SVG, { w: 100, h: 50, targetW: 900000 });
  a(r.threw && /too large/i.test(r.threw), `a 900000px-wide export was not refused: ${JSON.stringify(r)}`);
  a(!r.drew, "the oversized canvas was drawn into before the size was checked (rule 63)");
});

/* ---------------- 2. the SVG preset's claim ---------------- */

/* Rule 29: the comment recording this fix names the claim it removed, so it
   both satisfies a presence check and defeats an absence check. Strip comments
   before matching — and note that the absence assertion below reads only the
   note STRINGS, which is the narrower and better-scoped fix. */
const presetSrc = () => src.slice(src.indexOf("PRESETS"), src.indexOf("export const FCExport"))
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

t("no preset claims the export is editable in a named application", () => {
  const presets = presetSrc();
  const notes = [...presets.matchAll(/note:\s*"([^"]*)"/g)].map(m => m[1]);
  a(notes.length >= 4, `only ${notes.length} preset notes found — the block moved`);
  for (const n of notes)
    a(!/\beditable\b/i.test(n),
      `a preset promises editability it cannot deliver: "${n}". Illustrator opens the file; what it gets is rendered geometry, not a chart with data behind it (rule 103).`);
});

t("the SVG preset still says what it CAN say", () => {
  const m = /id:\s*"vector"[\s\S]{0,400}?note:\s*"([^"]*)"/.exec(presetSrc());
  a(m, "the vector preset has no note at all");
  /* Removing a false claim must not leave the preset silent — an empty note is
     the same failure with the opposite sign (rule 103: name what you CAN). */
  a(m[1].length > 12, `the vector preset's note was emptied rather than corrected: "${m[1]}"`);
  a(/scalable/i.test(m[1]), `the vector preset no longer says what it is for: "${m[1]}"`);
});

for (const [n, fn] of asyncTests)
  await fn().then(() => { console.log("PASS", n); p++; })
            .catch(e => { console.log("FAIL", n, "->", e.message); f++; });

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

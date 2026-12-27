/* Sabotage sweep for export-source.test.mjs — Poster, W1c.
 *
 * Rule 35 gates on a green baseline, rule 36 puts a canary first, rule 26
 * counts a run with no report as a catch, and a SKIP is not a pass.
 *
 * The sabotages aimed at `cachedExportImgMap` matter more than they look: the
 * whole family of "quietly incomplete output" bugs (rule 57) lives there — a
 * map that misses a URL hands back a file with a hole in it and reports
 * success, which is exactly what the guides-overlay defect did for a year.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const posterSrc = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcexp-");
const SUITE = "export-source.test.mjs";

/* The defect this item fixed, put straight back: the export carries no layers.
   If this is not caught, nothing below is reaching the code. */
const CANARY = ["CANARY — the export carries no layers at all",
  [['    const body = exportBoxHTML({ x:0, y:0, w:c.w, h:c.h },\n                               o.transparent ? { bg:"none" } : undefined);',
    '    const body = "";']]];

const S = [
  /* ---- the defect itself ---- */
  ["svgString goes back to serialising a live DOM node",
   [['  svgString: (o) => posterExportSVG(o || {}),',
     '  svgString: (o) => { const el = document.querySelector("#stage svg"); return el ? { str:String(el), w:doc.canvas.w, h:doc.canvas.h } : null; },']]],
  ["svgString reaches for a builder that is not in the build",
   [['  svgString: (o) => posterExportSVG(o || {}),',
     '  svgString: (o) => (typeof buildExportSVG === "function") ? buildExportSVG(o) : posterExportSVG(o || {}),']]],
  ["the export is not wrapped in a foreignObject, so the HTML never renders",
   [['              + `<foreignObject width="100%" height="100%">${body}</foreignObject></svg>`;',
     '              + `${body}</svg>`;']]],
  /* exportPNG and exportPDF hold the identical line — three matches, so the
     narrow anchor went SKIP. Widened onto the comment below it. */
  ["the defs are dropped, so filters and masks render as nothing",
   [['    const defs = exportDefs();\n    // Trim-sized, matching PNG.',
     '    const defs = "";\n    // Trim-sized, matching PNG.']]],
  ["the SVG reports the canvas height as its width",
   [['    const str = `<svg xmlns="http://www.w3.org/2000/svg" width="${c.w}" height="${c.h}">`',
     '    const str = `<svg xmlns="http://www.w3.org/2000/svg" width="${c.h}" height="${c.h}">`']]],
  ["the reported size does not match the box that was drawn",
   [['    return { str, w:c.w, h:c.h };', '    return { str, w:c.w * 2, h:c.h };']]],

  /* ---- transparency ---- */
  ["the transparent flag is ignored, so the Transparent PNG preset paints paper",
   [['                               o.transparent ? { bg:"none" } : undefined);',
     '                               undefined);']]],
  ["every export is transparent, so ordinary PNGs lose the background",
   [['                               o.transparent ? { bg:"none" } : undefined);',
     '                               { bg:"none" });']]],
  ["the bg override is ignored inside the assembly",
   [['  const bg = (opts && opts.bg !== undefined) ? opts.bg : canvasBG();',
     '  const bg = canvasBG();']]],
  ["the assembly defaults to no background, which silently strips paper from the PDF",
   [['  const bg = (opts && opts.bg !== undefined) ? opts.bg : canvasBG();',
     '  const bg = (opts && opts.bg !== undefined) ? opts.bg : "none";']]],

  /* ---- the selection checkbox ---- */
  ["the dialog offers a selection checkbox again while svgString ignores it",
   [['  hasSelection: () => false,',
     '  hasSelection: () => (typeof selIds !== "undefined" && selIds && selIds.size > 0),']]],

  /* ---- the image map (rule 57: quietly incomplete output) ---- */
  ["the export map is never set, so text lays out differently from every other export",
   [['  _exportImgMap = got.map;', '  ;']]],
  ["the export map is left set, so the live canvas keeps stale data URLs",
   [['  } finally {\n    // Restored in a finally, or a throw leaves the live canvas pointing at\n    // stale data URLs for the rest of the session.\n    _exportImgMap = had;\n  }',
     '  } finally {\n    ;\n  }']]],
  /* Rule 17 — this sabotage's first form ADDED a restore before the return and
     left the finally standing, so it changed nothing and its "SURVIVED" was
     meaningless. It has to MOVE the restore out. */
  ["the map is restored on the happy path only, so a throw strands the canvas",
   [['  try {\n    const defs = exportDefs();', '  {\n    const defs = exportDefs();'],
    ['    return { str, w:c.w, h:c.h };\n  } finally {\n    // Restored in a finally, or a throw leaves the live canvas pointing at\n    // stale data URLs for the rest of the session.\n    _exportImgMap = had;\n  }',
     '    _exportImgMap = had;\n    return { str, w:c.w, h:c.h };\n  }']]],
  ["a cold linked image is dropped in silence — the export has a hole and says nothing",
   [['    if (got.cold.length)\n      toast(', '    if (false)\n      toast(']]],
  ["the cache is never consulted, so no linked image is ever embedded",
   [['    if (_imgDataUrlCache.has(u)) map[u] = _imgDataUrlCache.get(u);',
     '    if (false) map[u] = _imgDataUrlCache.get(u);']]],
  ["inline data URLs are counted as missing, so every export warns",
   [['    if (!u || /^data:/i.test(u)) return;', '    if (!u) return;']]],
  /* inlineImageMap holds the byte-identical collection block — correctly, since
     both walk the same four places — so the narrow anchor went SKIP (matches
     2x), and a skip is not a pass. Widened onto the line above, which belongs
     to cachedExportImgMap alone. */
  ["only the primary image is collected; face and mosaic images are missed",
   [['    add(l.img || assetOf(l.imgRef));\n    const faces = l.faceImgs || (l.faceImgRefs ? layerFaceImgs(l) : null);\n    if (faces) for (const k in faces) add(faces[k]);\n    if (l._mosaicSrc) add(l._mosaicSrc);',
     '    add(l.img || assetOf(l.imgRef));']]],
  ["pattern-tool layers are missed because only inline images are read",
   [['    add(l.img || assetOf(l.imgRef));', '    add(l.img);']]],

  /* ---- the warm-up ---- */
  ["the warm-up stops fetching linked images, so the dialog always opens cold",
   [['  await inlineImageMap();          // populates _imgDataUrlCache as a side effect',
     '  ;']]],
  /* Rule 90 — deleting the CALL leaves the guard `if (F.preload)` standing. */
  ["the font preload CALL is deleted, leaving only the guard that names it",
   [['  if (F.preload) await F.preload(used, usedText);\n  if (F.embeddedCSS)',
     '  if (F.preload) { }\n  if (F.embeddedCSS)']]],
  ["the preload is fired and not awaited, so the dialog can open mid font-swap",
   [['  if (F.preload) await F.preload(used, usedText);\n  if (F.embeddedCSS)',
     '  if (F.preload) F.preload(used, usedText);\n  if (F.embeddedCSS)']]],
  /* exportPNG and exportPDF hold the same line — three matches, so SKIP.
     Anchored onto the preload line above it, which at this indent belongs to
     warmExportCaches alone. */
  ["Google faces stop being inlined, so they fall back in every dialog export",
   [['  if (F.preload) await F.preload(used, usedText);\n  if (F.embeddedCSS) window.__fcInlinedFontCSS = await F.embeddedCSS(used, usedText);',
     '  if (F.preload) await F.preload(used, usedText);']]],

  /* ---- the wrapper ---- */
  ["the wrapper is never applied, so the dialog opens cold",
   [['    const orig = X[name].bind(X);', '    if (1) throw new Error("skip"); const open = X.open.bind(X);']]],
  ["the idempotence guard is dropped and the warm-up stacks on every load",
   [['    if (!X || typeof X[name] !== "function" || X[marker]) return;',
     '  if (X && typeof X.open === "function"){']]],
  ["the wrapper does not check there is an open() to wrap",
   [['    if (!X || typeof X[name] !== "function" || X[marker]) return;',
     '    if (!X || X[marker]) return;']]],
  ["the guard is simplified and the mark moves up, so a failed wrap can never be retried",
   [['    if (!X || typeof X[name] !== "function" || X[marker]) return;',
     '    if (!X || X[marker]) return;'],
    ['    const orig = X[name].bind(X);', '    X[marker] = true;\n    const orig = X[name].bind(X);']]],
  ["a warm-up failure is swallowed, and the export is quietly missing images",
   [['      console.warn("export warm-up failed:", e);\n      toast("Could not pre-load linked images — the export may be missing some");',
     '      console.warn("export warm-up failed:", e);']]],
  ["the warm-up throw becomes an invisible unhandled rejection",
   [['    try { await warmExportCaches(); }\n    catch(e){', '    if (0) try { await warmExportCaches(); }\n    catch(e){']]],

  /* ---- the raster mechanism (the tainted-canvas bug report) ---- */
  ["the raster goes back to a blob URL, and the canvas is tainted again",
   [["      i.src = \"data:image/svg+xml;charset=utf-8,\" + encodeURIComponent(svgStr);", "      i.src = URL.createObjectURL(new Blob([svgStr], { type: \"image/svg+xml\" }));"]]],
  ["a null from toBlob is handed back to the caller",
   [["    const out = await new Promise(r => c.toBlob(r, \"image/png\"));\n    if (!out) throw new Error(\"The browser returned no image data for this export.\");\n    return out;", "    return await new Promise(r => c.toBlob(r, \"image/png\"));"]]],
  ["the size guard is dropped, so an absurd canvas is attempted",
   [["    if (cw > PDF_MAX_SIDE_PX || ch > PDF_MAX_SIDE_PX)\n      throw new Error(`Image would be ${cw}x${ch}px \u2014 too large. Choose a smaller size.`);", "    ;"]]],
  ["the size guard reintroduces a bare literal beside the named cap",
   [["    if (cw > PDF_MAX_SIDE_PX || ch > PDF_MAX_SIDE_PX)", "    if (cw > 16000 || ch > 16000)"]]],
  ["the background is never painted, so a transparent preset comes out black",
   [["    if (bg){ ctx.fillStyle = bg; ctx.fillRect(0, 0, cw, ch); }", "    ;"]]],
  ["the artwork is drawn unscaled, so every sized preset exports a crop",
   [["    ctx.drawImage(img, 0, 0, cw, ch);", "    ctx.drawImage(img, 0, 0);"]]],
  ["the load failure is never reported, so a blocked image hangs the dialog",
   [["      i.onerror = () => rej(new Error(\"Could not render the image. An embedded picture may be blocked.\"));", "      ;"]]],
  ["the raster patch is never installed",
   [["  patchFCExport(\"toPNG\", \"__fcPosterDataUrl\", () => async (svgStr, w, h, targetW, bg) => {", "  if (0) patchFCExport(\"toPNG\", \"__fcPosterDataUrl\", () => async (svgStr, w, h, targetW, bg) => {"]]],
  ["both patches share one marker, so applying either blocks the other",
   [["patchFCExport(\"toPNG\", \"__fcPosterDataUrl\"", "patchFCExport(\"toPNG\", \"__fcPosterWarm\""]]],

  /* ---- what must not move ---- */
  ["PNG export is routed through the dialog's export source",
   [['<foreignObject width="100%" height="100%">${exportHTML()}</foreignObject></svg>`;',
     '<foreignObject width="100%" height="100%">${posterExportSVG({}).str}</foreignObject></svg>`;']]],
  ["the PDF writer is routed through the dialog's export source",
   [['    const stream = await pdfImageStream(cv, mode);', '    posterExportSVG({}); const stream = await pdfImageStream(cv);']]],
];

function run(name, reps){
  let out = posterSrc;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const posterPath = dir + "/poster.html";
  writeFileSync(posterPath, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_POSTER: posterPath }, encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 180000 }); }
  catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
  if (!/ 0 failed$/.test(r.trim().split("\n").pop())){
    console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
  }
  const n = +(/(\d+) passed/.exec(r) || [0, 0])[1];
  if (n < minAssertions){
    console.error(`WRONG SUITE — ${suite} ran ${n} assertions, expected at least ${minAssertions}.`);
    process.exit(2);
  }
  console.log(`baseline green — ${suite}, ${n} assertions`);
}
if (process.argv.includes("--validate")){
  let bad = 0;
  for (const [name, reps] of [CANARY, ...S])
    for (const [from] of reps){
      const n = posterSrc.split(from).length - 1;
      if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0, 110))}`); }
    }
  console.log(bad ? `\n${bad} anchors do not match the source` : "all anchors match the source exactly once");
  process.exit(bad ? 1 : 0);
}
requireGreenBaseline(SUITE, 22);

const canary = run(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [name, reps] of S){
  const res = run(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++; else survivors.push(name);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} SKIPPED — a skip is not a pass)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

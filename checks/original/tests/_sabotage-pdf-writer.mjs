/* Sabotage sweep for pdf-writer.test.mjs — Poster Wave 1, item 3.
 *
 * Rule 26 — a run that produces NO REPORT is a catch, not a pass. Rule 35 —
 * gate on a green baseline. Rule 36 — canary first. Rule 38 — a SKIP is not a
 * pass, and every skip here is reported and counted against the total.
 *
 * The sabotages are chosen against the failure modes a hand-rolled PDF writer
 * actually has, not against the ones that are easy to write: an xref offset
 * that points at the wrong object, a /Length that disagrees with its payload,
 * boxes that nest in the wrong order, a placement sized to the trim while the
 * media box says bleed. Each of those produces a file that opens in one viewer
 * and not another, which is the bug class no visual check finds.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const posterSrc = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcpdf-");
const SUITE = "pdf-writer.test.mjs";

/* The item switched off at its root: the media box collapses onto the bleed
   box, so there is no paper outside the bleed and item 2 has nowhere to draw.
   If this is not caught, nothing below is reaching the code. */
const CANARY = ["CANARY — the mark reserve is zero, so the media box IS the bleed box",
  [['const PDF_MARK_RESERVE_MM = 5;', 'const PDF_MARK_RESERVE_MM = 0;']]];

const S = [
  /* ---- the unit model ---- */
  ["points-per-inch is confused with px-per-inch, so every dimension is 4/3 too big",
   [['const PT_PER_IN = 72;', 'const PT_PER_IN = 96;']]],
  ["px→pt is written as a bare ratio again — the unnamed-pair state item 1 removed",
   [['function pxToPt(px){ const n = +px; return Number.isFinite(n) ? n / PX_PER_IN * PT_PER_IN : 0; }',
     'function pxToPt(px){ const n = +px; return Number.isFinite(n) ? n * 72 / 96 : 0; }']]],
  ["px→pt is the identity, so the PDF is 4/3 oversize and nothing else changes",
   [['function pxToPt(px){ const n = +px; return Number.isFinite(n) ? n / PX_PER_IN * PT_PER_IN : 0; }',
     'function pxToPt(px){ const n = +px; return Number.isFinite(n) ? n : 0; }']]],
  ["garbage reaches px→pt and NaN travels into the file",
   [['function pxToPt(px){ const n = +px; return Number.isFinite(n) ? n / PX_PER_IN * PT_PER_IN : 0; }',
     'function pxToPt(px){ return (+px) / PX_PER_IN * PT_PER_IN; }']]],
  ["the export DPI default drops to screen resolution",
   [['const PDF_DEFAULT_DPI = 300;', 'const PDF_DEFAULT_DPI = 96;']]],

  /* ---- the boxes ---- */
  ["pdfBoxes stops calling bleedBox and inlines the arithmetic — two definitions of the bleed edge",
   [['  const bleed = bleedBox(c);\n  const reserve = mmToPx(PDF_MARK_RESERVE_MM);',
     '  const bl = bleedPx(c);\n  const bleed = { x:-bl, y:-bl, w:(+(c&&c.w)||0)+2*bl, h:(+(c&&c.h)||0)+2*bl };\n  const reserve = mmToPx(PDF_MARK_RESERVE_MM);']]],
  ["the media box grows by one reserve, not two — the far side has no room for marks",
   [['    media: { x:bleed.x - reserve, y:bleed.y - reserve,\n             w:bleed.w + 2*reserve, h:bleed.h + 2*reserve },',
     '    media: { x:bleed.x - reserve, y:bleed.y - reserve,\n             w:bleed.w + reserve, h:bleed.h + reserve },']]],
  ["the media origin is not moved, so the reserve lands on two sides only",
   [['    media: { x:bleed.x - reserve, y:bleed.y - reserve,\n             w:bleed.w + 2*reserve, h:bleed.h + 2*reserve },',
     '    media: { x:bleed.x, y:bleed.y,\n             w:bleed.w + 2*reserve, h:bleed.h + 2*reserve },']]],
  ["the media box widens but does not heighten",
   [['             w:bleed.w + 2*reserve, h:bleed.h + 2*reserve },',
     '             w:bleed.w + 2*reserve, h:bleed.h },']]],
  ["the trim box carries the canvas height as its width",
   [['    trim:  { x:0, y:0, w, h },', '    trim:  { x:0, y:0, w:h, h },']]],
  ["the reserve is derived from the bleed, so a bleedless poster gets no marks band",
   [['  const reserve = mmToPx(PDF_MARK_RESERVE_MM);',
     '  const reserve = bleedPx(c);']]],

  /* ---- the DPI fitter ---- */
  ["the fitter refuses instead of reducing, handing back the asked-for DPI regardless",
   [['  const scale = Math.min(d / PX_PER_IN, maxScale);',
     '  const scale = d / PX_PER_IN;']]],
  /* Rule 15 — sabotage each branch separately. A cap applied to one axis only
     is invisible on a fixture that is tall and wrong on one that is wide. */
  ["the cap is applied to the width only, so a tall poster overflows its height",
   [['  const maxScale = Math.min(PDF_MAX_SIDE_PX / w, PDF_MAX_SIDE_PX / h);',
     '  const maxScale = PDF_MAX_SIDE_PX / w;']]],
  ["the cap is applied to the height only, so a wide banner overflows its width",
   [['  const maxScale = Math.min(PDF_MAX_SIDE_PX / w, PDF_MAX_SIDE_PX / h);',
     '  const maxScale = PDF_MAX_SIDE_PX / h;']]],
  ["the side cap is opened past any real browser canvas",
   [['const PDF_MAX_SIDE_PX = 16384;', 'const PDF_MAX_SIDE_PX = 200000;']]],
  ["the fitter takes the ceiling rather than the floor, landing one pixel over the cap",
   [['  return Math.max(1, Math.floor(scale * PX_PER_IN));',
     '  return Math.max(1, Math.ceil(scale * PX_PER_IN));']]],
  ["a zero or negative DPI is passed straight through",
   [['  if (!Number.isFinite(d) || d <= 0) d = PDF_DEFAULT_DPI;', '  ;']]],
  ["the fitter scales against a bare 96 instead of the unit model",
   [['  const scale = Math.min(d / PX_PER_IN, maxScale);',
     '  const scale = Math.min(d / 96, maxScale);']]],

  /* ---- the bytes: the boxes as written ---- */
  ["the media box is written at the bleed size, so the marks band is off the sheet",
   [['  const W = pxToPt(boxes.media.w), H = pxToPt(boxes.media.h);',
     '  const W = pxToPt(boxes.bleed.w), H = pxToPt(boxes.bleed.h);']]],
  ["TrimBox and BleedBox are swapped, so the press trims at the bleed line",
   [['       + `/BleedBox [${num(rIn)} ${num(rIn)} ${num(W - rIn)} ${num(H - rIn)}] `\n       + `/TrimBox [${num(tIn)} ${num(tIn)} ${num(W - tIn)} ${num(H - tIn)}] `',
     '       + `/BleedBox [${num(tIn)} ${num(tIn)} ${num(W - tIn)} ${num(H - tIn)}] `\n       + `/TrimBox [${num(rIn)} ${num(rIn)} ${num(W - rIn)} ${num(H - rIn)}] `']]],
  ["the TrimBox is inset by the reserve only, so the bleed is inside the trim",
   [['  const tIn = pxToPt(-boxes.media.x);         // media -> trim inset (reserve + bleed)',
     '  const tIn = pxToPt(boxes.reserve);']]],
  ["the BleedBox is dropped entirely, leaving the press to guess",
   [['       + `/BleedBox [${num(rIn)} ${num(rIn)} ${num(W - rIn)} ${num(H - rIn)}] `\n', '       + ``\n']]],
  ["the boxes are written in pixels, not points — a 33% oversize sheet",
   [['  const W = pxToPt(boxes.media.w), H = pxToPt(boxes.media.h);',
     '  const W = boxes.media.w, H = boxes.media.h;']]],

  /* ---- the bytes: structure ---- */
  ["the page tree claims two pages",
   [['  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");',
     '  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 2 >>");']]],
  ["every xref offset is shifted by one byte — the file opens in some viewers only",
   [['  for (let i = 1; i <= 8; i++) push(String(offsets[i]).padStart(10, "0") + " 00000 n \\n");',
     '  for (let i = 1; i <= 8; i++) push(String(offsets[i] + 1).padStart(10, "0") + " 00000 n \\n");']]],
  ["the xref is written before the objects it indexes, so every offset is zero",
   [['  const xref = len;\n  push(`xref\\n0 9\\n0000000000 65535 f \\n`);',
     '  const xref = len;\n  offsets.fill(0);\n  push(`xref\\n0 9\\n0000000000 65535 f \\n`);']]],
  ["startxref points at the head of the file rather than the xref table",
   [['  push(`trailer\\n<< /Size 9 /Root 1 0 R /Info 8 0 R >>\\nstartxref\\n${xref}\\n%%EOF`);',
     '  push(`trailer\\n<< /Size 6 /Root 1 0 R >>\\nstartxref\\n0\\n%%EOF`);']]],
  ["the trailer /Size disagrees with the xref subsection count",
   [['  push(`trailer\\n<< /Size 9 /Root 1 0 R /Info 8 0 R >>\\nstartxref\\n${xref}\\n%%EOF`);',
     '  push(`trailer\\n<< /Size 14 /Root 1 0 R /Info 8 0 R >>\\nstartxref\\n${xref}\\n%%EOF`);']]],
  ["the image /Length is the JS string length of the dictionary, not the payload",
   [['/Filter /${filter} /Length ${bytes.length} >>\\nstream\\n`);',
     '/Filter /${filter} /Length ${bytes.length + 4} >>\\nstream\\n`);']]],
  ["the content stream /Length counts UTF-16 units instead of encoded bytes",
   [['  obj(5, `<< /Length ${enc.encode(content).length} >>\\nstream\\n${content}\\nendstream`);',
     '  obj(5, `<< /Length ${content.length + 3} >>\\nstream\\n${content}\\nendstream`);']]],
  /* The guard that USED to sit in `num` is gone: it was a second clamp behind
     pxToPt's and could never fire, so a sabotage on it survived a green suite
     (rule 42). The single clamp is sabotaged as "garbage reaches px→pt" above,
     and the malformed-box fixture in the suite reaches the writer through it. */
  ["the writer rounds to whole points, losing sub-point placement accuracy",
   [['  const num = v => (+v).toFixed(4);', '  const num = v => (+v).toFixed(0);']]],

  /* ---- the bytes: the image and its placement ---- */
  ["the image dictionary reports a fixed size, ignoring the pixels it was handed",
   [['  push(`4 0 obj\\n<< /Type /XObject /Subtype /Image /Width ${Math.max(1, Math.round(+(img && img.w) || 1))} `',
     '  push(`4 0 obj\\n<< /Type /XObject /Subtype /Image /Width 1000 `']]],
  ["the filter name is pinned to Flate whatever the encoder actually produced",
   [['  const filter = (img && img.filter) === "DCTDecode" ? "DCTDecode" : "FlateDecode";',
     '  const filter = "FlateDecode";']]],
  ["the artwork is placed at TRIM size inside a bleed-sized sheet, leaving white edges",
   [['  const bw = pxToPt(boxes.bleed.w), bh = pxToPt(boxes.bleed.h);',
     '  const bw = pxToPt(boxes.trim.w), bh = pxToPt(boxes.trim.h);']]],
  ["the artwork is placed at the media origin, so the bleed runs off two edges",
   [['                + `q ${num(bw)} 0 0 ${num(bh)} ${num(rIn)} ${num(rIn)} cm /Im0 Do Q\\n`',
     '                + `q ${num(bw)} 0 0 ${num(bh)} 0 0 cm /Im0 Do Q`;']]],
  ["the artwork is placed at the trim inset, overlapping the marks band by the bleed",
   [['                + `q ${num(bw)} 0 0 ${num(bh)} ${num(rIn)} ${num(rIn)} cm /Im0 Do Q\\n`',
     '                + `q ${num(bw)} 0 0 ${num(bh)} ${num(tIn)} ${num(tIn)} cm /Im0 Do Q`;']]],
  ["the paper is never painted, so the marks band is whatever the viewer defaults to",
   [['  const content = `1 1 1 rg 0 0 ${num(W)} ${num(H)} re f\\n`\n', '  const content = ``\n']]],
  ["the paper fill covers the bleed box only, leaving the marks band unpainted",
   [['  const content = `1 1 1 rg 0 0 ${num(W)} ${num(H)} re f\\n`',
     '  const content = `1 1 1 rg 0 0 ${num(bw)} ${num(bh)} re f\\n`']]],
  ["the paper is painted black",
   [['  const content = `1 1 1 rg 0 0 ${num(W)} ${num(H)} re f\\n`',
     '  const content = `0 0 0 rg 0 0 ${num(W)} ${num(H)} re f\\n`']]],

  /* ---- the render path ---- */
  ["the bleed-aware assembly is sized to the trim, so the bleed never reaches the raster",
   [['  const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${box.w}px;height:${box.h}px;',
     '  const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${c.w}px;height:${c.h}px;']]],
  /* Anchored past the shared prefix: exportHTML carries the identical
     `overflow:hidden;font-family:Inter` run, and the narrow form went SKIP
     (matches 2x) — which is not a pass (rule 38). */
  ["the outer box stops clipping, so artwork spills into the marks band",
   [['overflow:hidden;font-family:Inter,\'Segoe UI\',sans-serif">${exportFontStyleTag()}',
     'overflow:visible;font-family:Inter,\'Segoe UI\',sans-serif">${exportFontStyleTag()}']]],
  ["the canvas background is stretched to the exported box, so it prints into the bleed",
   [['left:${-box.x}px;top:${-box.y}px;width:${c.w}px;height:${c.h}px;background:${bg}">',
     'left:0px;top:0px;width:${box.w}px;height:${box.h}px;background:${bg}">']]],
  ["the origin container drops its offset, so the artwork is drawn a bleed too far down and right",
   [['left:${-box.x}px;top:${-box.y}px;width:${c.w}px;height:${c.h}px;background:${bg}">',
     'left:0px;top:0px;width:${c.w}px;height:${c.h}px;background:${bg}">']]],
  ["the offset takes the wrong sign, moving the artwork away from the sheet",
   [['left:${-box.x}px;top:${-box.y}px;width:${c.w}px;height:${c.h}px;background:${bg}">',
     'left:${box.x}px;top:${box.y}px;width:${c.w}px;height:${c.h}px;background:${bg}">']]],
  ["hidden layers are exported",
   [['  const layers = doc.layers.map((l,idx)=> l.hidden ? "" : `<div style="position:absolute;${layerStyle(l, idx)}">',
     '  const layers = doc.layers.map((l,idx)=> false ? "" : `<div style="position:absolute;${layerStyle(l, idx)}">']]],
  ["the PDF assembly stops embedding fonts, so custom faces fall back in print only",
   [['overflow:hidden;font-family:Inter,\'Segoe UI\',sans-serif">${exportFontStyleTag()}<div style="position:absolute;',
     'overflow:hidden;font-family:Inter,\'Segoe UI\',sans-serif"><div style="position:absolute;']]],
  ["the font tag stops preferring the warmed CSS, so Google faces fall back",
   [['    fontCSS = window.__fcInlinedFontCSS ||\n              ((typeof fcEmbeddedFontCSS === "function") ? fcEmbeddedFontCSS() : "");\n  } catch(e){}\n  return fontCSS ?',
     '    fontCSS = (typeof fcEmbeddedFontCSS === "function") ? fcEmbeddedFontCSS() : "";\n  } catch(e){}\n  return fontCSS ?']]],

  /* ---- the command ---- */
  /* Rule 90 — deleting the CALL leaves the guard `if (F.preload)` standing, and
     a presence check on the name stays green against it. */
  /* exportPNG holds the byte-identical preload line — correctly, since both
     exports need it — so both of these went SKIP on the narrow anchor. Widened
     onto the comment that belongs to exportPDF alone (rule 38: widen the
     anchor, do not reword the code to make a test's life easy). */
  ["the font preload CALL is deleted, leaving only the guard that names it",
   [['        // the fallback face into the PDF and there is no fixing it after.\n        if (F.preload) await F.preload(used, usedText);',
     '        // the fallback face into the PDF and there is no fixing it after.\n        if (F.preload) { }']]],
  ["the preload is fired and not awaited, so the snapshot races the font swap",
   [['        // the fallback face into the PDF and there is no fixing it after.\n        if (F.preload) await F.preload(used, usedText);',
     '        // the fallback face into the PDF and there is no fixing it after.\n        if (F.preload) F.preload(used, usedText);']]],
  ["the export rasterises at the trim box, so the PDF carries no bleed at all",
   [['    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${B.w}" height="${B.h}">${defs?`<defs>${defs}</defs>`:""}<foreignObject width="100%" height="100%">${exportBoxHTML(B)}</foreignObject></svg>`;',
     '    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${c.w}" height="${c.h}">${defs?`<defs>${defs}</defs>`:""}<foreignObject width="100%" height="100%">${exportBoxHTML(boxes.trim)}</foreignObject></svg>`;']]],
  ["the catch is removed, so a failure is an invisible unhandled rejection",
   [['    toast("PDF export failed in this browser — use 🖨 Print instead (print → Save as PDF)");',
     '    ;']]],
  ["the JPEG fallback goes silent, restoring the bug with nothing on screen to report",
   [['  toast(cmyk\n    ? "Lossless encoding unavailable here, and JPEG cannot carry CMYK — exported in RGB instead"\n    : "Lossless PDF encoding unavailable here — using JPEG, so type edges soften");', '  ;']]],
  ["the lossless encoder is dropped and every PDF is a JPEG",
   [['  if (typeof CompressionStream === "function"){', '  if (false){']]],

  /* ---- what must NOT change ---- */
  ["exportPNG is routed through the bleed assembly, taking PNG past the trim",
   [['<foreignObject width="100%" height="100%">${exportHTML()}</foreignObject></svg>`;',
     '<foreignObject width="100%" height="100%">${exportBoxHTML(pdfBoxes(c).bleed)}</foreignObject></svg>`;']]],
  ["exportHTML is widened to the bleed, which takes PNG export with it",
   [['  const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${c.w}px;height:${c.h}px;position:relative;overflow:hidden;background:${canvasBG()};font-family:Inter,\'Segoe UI\',sans-serif">${styleTag}${',
     '  const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${bleedBox(c).w}px;height:${bleedBox(c).h}px;position:relative;overflow:hidden;background:${canvasBG()};font-family:Inter,\'Segoe UI\',sans-serif">${styleTag}${']]],
  ["the legacy print path's trim clip is lifted, so a bleeding poster can paginate",
   [['  #canvasEl{box-shadow:none; left:0 !important; top:0 !important; clip-path:inset(0) !important}',
     '  #canvasEl{box-shadow:none; left:0 !important; top:0 !important}']]],
  ["the legacy print handler is removed, taking its font preload with it",
   [['$("#printBtn").onclick = async ()=>{', '$("#pdfBtnX").onclick = async ()=>{']]],
  ["the PDF button is left unwired",
   [['$("#pdfBtn").onclick = ()=>exportPDF(chosenExportDpi(), chosenExportColor());', ';']]],
  /* Anchored on the child span, which is where the description moved when the
     buttons became menu items — and the reason the assertion above had to be
     widened from the opening tag to the whole element. */
  ["the button claims vector output it does not produce",
   [['<span class="exsub">Carries the bleed, reserves paper for crop marks, 300 DPI raster</span>',
     '<span class="exsub">Carries the bleed, true vector output</span>']]],
  ["the button stops saying the artwork is raster at all",
   [['<span class="exsub">Carries the bleed, reserves paper for crop marks, 300 DPI raster</span>',
     '<span class="exsub">Carries the bleed</span>']]],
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
/* `node _sabotage-pdf-writer.mjs --validate` checks every anchor against the
   source and prints the ones that do not occur exactly once, without running a
   single suite. Re-anchoring after a shared edit (rule 41) otherwise means
   fix-run-read-repeat at ~30 suite runs a cycle, and hand-escaping the same
   PDF-operator text twice over goes wrong in both directions (rule 100). */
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
requireGreenBaseline(SUITE, 34);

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

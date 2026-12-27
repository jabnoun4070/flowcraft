/* Sabotage sweep for bleed.test.mjs — Poster Wave 1, item 1.
 *
 * This is Poster's FIRST sweep. Rule 35 gates on a green baseline, rule 36
 * puts a canary in front, rule 26 counts a run that produces no report as a
 * catch, and a SKIP is not a pass.
 *
 * It patches flowcraft-poster.html and points the suite at the copy through
 * FC_POSTER, which is the whole reason rule 73 says a new suite must read that
 * variable. 36 of Poster's 38 suites cannot be swept this way; this one can.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const posterSrc = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcbleed-");
const SUITE = "bleed.test.mjs";

/* The feature switched off at the source: every reader says zero, so nothing
   clips outside the trim and no boundary is drawn. If this is not caught, the
   sabotages below are not reaching the code. */
const CANARY = ["CANARY — bleed is always zero",
  [['  if (v === undefined || v === null) return mmToPx(BLEED_DEFAULT_MM);',
    '  return 0;']]];

const S = [
  /* ---- the unit model ---- */
  ["the inch is rounded to 25mm, so every millimetre is 1.6% short",
   [['const MM_PER_IN = 25.4;', 'const MM_PER_IN = 25;']]],
  ["px-per-inch is confused with points-per-inch",
   [['const PX_PER_IN = 96;', 'const PX_PER_IN = 72;']]],
  ["MM is written back as a hand-typed literal — the two-number state this item removed",
   [['const MM = PX_PER_IN / MM_PER_IN;', 'const MM = 3.7795275591;']]],
  ["mmToPx divides where it should multiply",
   [['function mmToPx(mm){ const n = +mm; return Number.isFinite(n) ? n * MM : 0; }',
     'function mmToPx(mm){ const n = +mm; return Number.isFinite(n) ? n / MM : 0; }']]],
  ["pxToMm is the identity, so the panel shows px while claiming mm",
   [['function pxToMm(px){ const n = +px; return Number.isFinite(n) ? n / MM : 0; }',
     'function pxToMm(px){ const n = +px; return Number.isFinite(n) ? n : 0; }']]],
  ["garbage reaches the arithmetic and mmToPx hands back NaN",
   [['function mmToPx(mm){ const n = +mm; return Number.isFinite(n) ? n * MM : 0; }',
     'function mmToPx(mm){ return (+mm) * MM; }']]],
  ["the @page rule goes back to a bare 96",
   [['  st.textContent = `@page{ size:${(c.w/PX_PER_IN).toFixed(3)}in ${(c.h/PX_PER_IN).toFixed(3)}in; margin:0 }`;',
     '  st.textContent = `@page{ size:${(c.w/96).toFixed(3)}in ${(c.h/96).toFixed(3)}in; margin:0 }`;']]],

  /* ---- the reader ---- */
  ["the default is 5mm rather than the print-trade 3mm",
   [['const BLEED_DEFAULT_MM = 3;', 'const BLEED_DEFAULT_MM = 5;']]],
  ["an explicit zero falls back to the default — the || that ?? was written to avoid",
   [['  const v = c ? c.bleed : undefined;\n  if (v === undefined || v === null) return mmToPx(BLEED_DEFAULT_MM);',
     '  const v = c ? c.bleed : undefined;\n  if (!v) return mmToPx(BLEED_DEFAULT_MM);']]],
  ["a negative bleed is passed through, inverting the box",
   [['  return Math.max(0, n);\n}\nfunction bleedBox(c){', '  return n;\n}\nfunction bleedBox(c){']]],
  ["a non-finite bleed is passed through as NaN",
   [['  if (!Number.isFinite(n)) return mmToPx(BLEED_DEFAULT_MM);\n  return Math.max(0, n);',
     '  return Math.max(0, n);']]],

  /* ---- the geometry ---- */
  ["the bleed box outsets the width but not the height",
   [['  return { x:-b, y:-b, w:w + 2*b, h:h + 2*b, b };',
     '  return { x:-b, y:-b, w:w + 2*b, h:h, b };']]],
  ["the box grows by one bleed, not two — the far edge is left inside the trim",
   [['  return { x:-b, y:-b, w:w + 2*b, h:h + 2*b, b };',
     '  return { x:-b, y:-b, w:w + b, h:h + b, b };']]],
  ["the origin is not moved, so the box grows down and right only",
   [['  return { x:-b, y:-b, w:w + 2*b, h:h + 2*b, b };',
     '  return { x:0, y:0, w:w + 2*b, h:h + 2*b, b };']]],

  /* ---- the clip ---- */
  ["the clip loses its minus sign, so artwork is clipped INSIDE the trim",
   [['function canvasClipCSS(c){ return `inset(${-bleedPx(c)}px)`; }',
     'function canvasClipCSS(c){ return `inset(${bleedPx(c)}px)`; }']]],
  ["the clip is pinned at the trim whatever the bleed",
   [['function canvasClipCSS(c){ return `inset(${-bleedPx(c)}px)`; }',
     'function canvasClipCSS(c){ return `inset(0px)`; }']]],
  ["the clip is written to the wrong style property and silently does nothing",
   [['function applyCanvasClip(el, c){ el.style.clipPath = canvasClipCSS(c); }',
     'function applyCanvasClip(el, c){ el.style.webkitClipPath = canvasClipCSS(c); }']]],
  ["renderCanvas never applies the clip, so it stays at the stylesheet default",
   [['  applyCanvasClip(canvasEl, c);', '  ;']]],
  ["overflow:hidden comes back and overrides the clip path at the padding box",
   [['#canvasEl{position:absolute; left:0; top:0; box-shadow:0 12px 44px rgba(23,26,33,.22); overflow:visible; clip-path:inset(0px)}',
     '#canvasEl{position:absolute; left:0; top:0; box-shadow:0 12px 44px rgba(23,26,33,.22); overflow:hidden; clip-path:inset(0px)}']]],
  ["print stops pinning the clip to the trim, so a bleeding poster can paginate",
   [['  #canvasEl{box-shadow:none; left:0 !important; top:0 !important; clip-path:inset(0) !important}',
     '  #canvasEl{box-shadow:none; left:0 !important; top:0 !important}']]],

  /* ---- the overlay ---- */
  ["the overlay early-returns when only a bleed is set, so nothing is drawn",
   [['  if (!alignGuides.length && !boxes.length && !gridOn && !(bleedB>0)){ g.innerHTML=""; return; }',
     '  if (!alignGuides.length && !boxes.length && !gridOn){ g.innerHTML=""; return; }']]],
  ["the overlay bounds ignore the bleed, cropping the boundary out of the viewBox",
   [['  let x1=-bleedB,y1=-bleedB,x2=doc.canvas.w+bleedB,y2=doc.canvas.h+bleedB;',
     '  let x1=0,y1=0,x2=doc.canvas.w,y2=doc.canvas.h;']]],
  ["the boundaries are never appended to the overlay markup",
   [['  m += bleedGuideMarkup(doc.canvas, w);', '  ;']]],
  ["the trim rectangle is dropped, leaving nothing marking the cut line",
   [['  return `<rect data-trim="1" x="0" y="0" width="${c.w}" height="${c.h}" fill="none" stroke="#8A93A6" stroke-width="${sw}" opacity=".9"/>`\n       + ',
     '  return ']]],
  ["the bleed rectangle is drawn at the trim, so the two boundaries coincide",
   [['`<rect data-bleed="1" x="${B.x}" y="${B.y}" width="${B.w}" height="${B.h}"',
     '`<rect data-bleed="1" x="0" y="0" width="${c.w}" height="${c.h}"']]],
  ["the boundaries are drawn at zero bleed too, where there is no bleed to show",
   [['  if (!(b > 0)) return "";', '  if (b < 0) return "";']]],
  ["the boundary stroke is a fixed width and stops tracking the zoom",
   [['function bleedGuideMarkup(c, sw){', 'function bleedGuideMarkup(c, sw){ sw = 1.4;']]],
  ["the two boundaries are drawn identically and cannot be told apart",
   [['stroke="#E5484D" stroke-width="${sw}" stroke-dasharray="${sw*5} ${sw*4}" opacity=".85"/>`;',
     'stroke="#8A93A6" stroke-width="${sw}" opacity=".85"/>`;']]],
  ["the boundary rectangles are filled, covering the artwork they describe",
   [['<rect data-bleed="1" x="${B.x}" y="${B.y}" width="${B.w}" height="${B.h}" fill="none"',
     '<rect data-bleed="1" x="${B.x}" y="${B.y}" width="${B.w}" height="${B.h}" fill="#fff"']]],

  /* ---- the document, and what bleed must not touch ---- */
  ["a new document no longer records its bleed",
   [['canvas:{ w, h, preset:"a4p", bleed:mmToPx(BLEED_DEFAULT_MM), bgType:"solid"',
     'canvas:{ w, h, preset:"a4p", bgType:"solid"']]],
  ["bleed is moved to a second top-level key beside the one on canvas",
   [['  return { v:2, nextId:1, canvas:{ w, h, preset:"a4p", bleed:mmToPx(BLEED_DEFAULT_MM), bgType:"solid"',
     '  return { v:2, nextId:1, bleed:mmToPx(BLEED_DEFAULT_MM), canvas:{ w, h, preset:"a4p", bleed:mmToPx(BLEED_DEFAULT_MM), bgType:"solid"']]],
  ["PNG export starts sizing itself to the bleed box — the decision this item pinned",
   [['    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${c.w}" height="${c.h}">',
     '    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${bleedBox(c).w}" height="${bleedBox(c).h}">']]],
  ["the print path stops preloading fonts and snapshots the fallback face",
   [['      await F.preload(used, usedText);\n    }\n  } catch(e){}\n  let st = $("#pageStyle");',
     '      void used; void usedText;\n    }\n  } catch(e){}\n  let st = $("#pageStyle");']]],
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
requireGreenBaseline(SUITE, 30);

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
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

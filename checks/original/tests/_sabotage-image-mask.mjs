/* Sabotage sweep for image-mask.test.mjs — Wave 7 slice 3.
 *
 * One target file, but cloned from the two-file runner so the shape is the
 * same: writes to a temp dir and points the suite at it with FC_PRO / FC_VEC,
 * so the working tree is never mutated and no `finally` has to put it back.
 *
 * A run that cannot finish — a hang or a top-level throw — counts as CAUGHT,
 * never as survived (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fcim-");

/* ONE name, used by the baseline AND every run. Two copies diverged twice in
   one session and both times the sweep reported a clean run on a suite it was
   not testing. */
const SUITE = "image-mask.test.mjs";

const CANARY = ["pro", "CANARY — an image never renders its mask",
  [["    const imk = imgMaskMarkup(s);", "    const imk = { attr:\"\", def:\"\" };"]]];

const S = [
  /* ---- what Remove hides ---- */
  ["pro", "Remove hides the pixels the selection did NOT cover",
   [["  for (let i = 0; i < n; i++) if (sel[i]) keep[i] = 0;",
     "  for (let i = 0; i < n; i++) if (!sel[i]) keep[i] = 0;"]]],
  ["pro", "Remove hides nothing at all",
   [["  for (let i = 0; i < n; i++) if (sel[i]) keep[i] = 0;", "  for (let i = 0; i < n; i++) {}"]]],
  ["pro", "a second Remove starts from a blank sheet, discarding the first",
   [["  const keep = prev ? imgMaskRaster(prev, mw, mh) : new Uint8Array(mw * mh).fill(1);",
     "  const keep = new Uint8Array(mw * mh).fill(1);"]]],
  ["pro", "the combine forgets to seed the keep region, so everything is hidden",
   [["new Uint8Array(mw * mh).fill(1);", "new Uint8Array(mw * mh);"]]],
  /* Re-anchored: Remove gained a feather argument later in N+41 (rule 38). */
  ["pro", "Remove passes null instead of the mask already on the shape",
   [["  s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather);",
     "  s.imgMask = imgMaskCombine(null, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather);"]]],
  ["pro", "Remove commits the pixels the way the old background remover did",
   [["  s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather);",
     "  s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather); s.href = \"COMMITTED\";"]]],
  ["pro", "Remove is not an undo step",
   [["  pushHistory();\n  s.imgMask = imgMaskCombine", "  s.imgMask = imgMaskCombine"]]],
  /* Reversed in N+41: Remove now KEEPS the selection, so the sabotage is the
     other way round — dropping it is the fault. */
  ["pro", "Remove drops the selection, so undo leaves nothing to act on",
   [["  s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather);\n  /* The selection SURVIVES.",
     "  s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather);\n  clearPixSel();\n  /* The selection SURVIVES."]]],
  /* Widened: `pixSelExtract` now carries the same page guard, correctly, so
     the old two-line anchor matched twice and scored nothing. Anchored through
     to Remove's own pushHistory, which is its alone. */
  ["pro", "Remove writes a mask from a selection held on another page",
   [["  if (pixSel.page !== doc.cur){ toast(\"That selection is on another page\"); return; }\n  const s = byId(pixSel.shapeId);\n  if (!s || s.type !== \"image\"){ toast(\"That image is no longer on the canvas\"); return; }\n  pushHistory();",
     "  const s = byId(pixSel.shapeId);\n  if (!s || s.type !== \"image\"){ toast(\"That image is no longer on the canvas\"); return; }\n  pushHistory();"]]],
  ["pro", "Remove acts with nothing selected",
   [["  if (!pixSel){ toast(\"Nothing is selected on the picture\"); return; }\n  /* Shape ids are PER PAGE",
     "  if (!pixSel){ }\n  /* Shape ids are PER PAGE"]]],

  /* ---- the stored form ---- */
  ["pro", "the stored path is in mask pixels rather than 0..1",
   [["    const at = i => `${(lp[i][0] / mw).toFixed(5)},${(lp[i][1] / mh).toFixed(5)}`;",
     "    const at = i => `${lp[i][0].toFixed(5)},${lp[i][1].toFixed(5)}`;"]]],
  ["pro", "the two axes are normalised by each other's extent",
   [["    const at = i => `${(lp[i][0] / mw).toFixed(5)},${(lp[i][1] / mh).toFixed(5)}`;",
     "    const at = i => `${(lp[i][0] / mh).toFixed(5)},${(lp[i][1] / mw).toFixed(5)}`;"]]],
  ["pro", "the stored tolerance is loose enough to move the edge visibly",
   [["const IMG_MASK_EPS = 0.35;", "const IMG_MASK_EPS = 6;"]]],
  ["pro", "holes are dropped, so a mask is filled by its outer loop alone",
   [["  for (const lp of loops){\n    if (lp.length < 3) continue;", "  for (const lp of [loops[0]]){\n    if (!lp || lp.length < 3) continue;"]]],

  /* ---- reading it back ---- */
  ["pro", "the raster samples pixel corners instead of centres",
   [["    const sy = y + 0.5, xs = [];", "    const sy = y + 0.0, xs = [];"]]],
  ["pro", "the raster ignores winding and fills every span",
   [["      if (w === 0) continue;", "      if (false) continue;"]]],
  ["pro", "the raster reads the path at unit size, ignoring the grid it was asked for",
   [["      .map(tok => { const c = tok.split(\",\"); return [+c[0] * mw, +c[1] * mh]; });",
     "      .map(tok => { const c = tok.split(\",\"); return [+c[0], +c[1]]; });"]]],

  /* ---- drawing it ---- */
  ["pro", "the mask is defined but never referenced",
   [["    attr: ` mask=\"url(#${id})\"`,", "    attr: ``,"]]],
  /* Re-anchored: the mask body gained a blur wrapper later in N+41. */
  ["pro", "the mask content is not scaled to the image box",
   [["  const inner = `<g transform=\"scale(${s.w},${s.h})\"><path d=\"${im.d}\" fill=\"#FFFFFF\"/></g>`;",
     "  const inner = `<g><path d=\"${im.d}\" fill=\"#FFFFFF\"/></g>`;"]]],
  ["pro", "the mask is scaled by the height on both axes",
   [["scale(${s.w},${s.h})", "scale(${s.h},${s.h})"]]],
  ["pro", "the mask wraps nothing, so the image is drawn outside it",
   [["    body = imk.def + (imk.attr ? `<g${imk.attr}>${pic}</g>` : pic);",
     "    body = imk.def + pic;"]]],
  ["pro", "an empty mask is read as no mask, so removing everything shows everything",
   [["  if (!im || typeof im.d !== \"string\") return { attr: \"\", def: \"\" };",
     "  if (!im || !im.d) return { attr: \"\", def: \"\" };"]]],
  ["pro", "every image gets a mask whether it has one or not",
   [["  if (!im || typeof im.d !== \"string\") return { attr: \"\", def: \"\" };",
     "  if (false) return { attr: \"\", def: \"\" };"]]],

  /* ---- Invert ---- */
  ["pro", "Invert hands back the mask it was given",
   [["  for (let i = 0; i < src.length; i++) inv[i] = src[i] ^ 1;",
     "  for (let i = 0; i < src.length; i++) inv[i] = src[i];"]]],
  ["pro", "Invert selects everything rather than the complement",
   [["  for (let i = 0; i < src.length; i++) inv[i] = src[i] ^ 1;",
     "  for (let i = 0; i < src.length; i++) inv[i] = 1;"]]],
  /* Re-anchored: Invert now forwards the feather it was holding. */
  ["pro", "Invert is pushed to history, so Ctrl+Z appears to do nothing",
   [["  setPixSel(s, inv, pixSel.mw, pixSel.mh, \"Inverted selection\", pixSel.feather);",
     "  pushHistory(); setPixSel(s, inv, pixSel.mw, pixSel.mh, \"Inverted selection\", pixSel.feather);"]]],
  ["pro", "Invert hands over the grid transposed",
   [["  setPixSel(s, inv, pixSel.mw, pixSel.mh, \"Inverted selection\", pixSel.feather);",
     "  setPixSel(s, inv, pixSel.mh, pixSel.mw, \"Inverted selection\", pixSel.feather);"]]],

  /* ---- Flatten ---- */
  /* Widened: `cropToMask` cuts with destination-in too, correctly, so the bare
     line matched twice. Anchored through to Flatten's own scale call. */
  ["pro", "Flatten paints the mask over the picture instead of cutting with it",
   [["  ctx.globalCompositeOperation = \"destination-in\";\n  ctx.scale(cv.width, cv.height);",
     "  ctx.globalCompositeOperation = \"source-over\";\n  ctx.scale(cv.width, cv.height);"]]],
  ["pro", "Flatten fills the 0..1 path with no scale, so it masks a single unit",
   [["  ctx.scale(cv.width, cv.height);", "  ctx.scale(1, 1);"]]],
  ["pro", "Flatten rasterises at the shape's box, downsampling the picture",
   [["  cv.width = src.naturalWidth || src.width; cv.height = src.naturalHeight || src.height;",
     "  cv.width = s.w; cv.height = s.h;"]]],
  ["pro", "Flatten leaves the mask on the shape, so the pixels are masked twice",
   [["  delete s.imgMask;\n  renderAll(); renderFormat(); scheduleAutosave();\n  toast(\"Flattened",
     "  renderAll(); renderFormat(); scheduleAutosave();\n  toast(\"Flattened"]]],
  ["pro", "Flatten commits even when the image could not be decoded",
   [["  if (!src){ toast(\"Could not read that image\"); return; }", "  if (!src){ }"]]],
  ["pro", "Flatten is not an undo step",
   [["  pushHistory();\n  s.href = cv.toDataURL(\"image/png\");", "  s.href = cv.toDataURL(\"image/png\");"]]],

  /* ---- the menu ---- */
  ["pro", "the verbs are offered whatever image is right-clicked",
   [["      (pixSel && pixSel.page === doc.cur && pixSel.shapeId === s.id ? `",
     "      (pixSel ? `"]]],
  ["pro", "the verbs are offered for a selection held on another page",
   [["      (pixSel && pixSel.page === doc.cur && pixSel.shapeId === s.id ? `",
     "      (pixSel && pixSel.shapeId === s.id ? `"]]],
  ["pro", "Remove is offered but wired to nothing",
   [['  if (act === "pxremove"){ pixSelRemove(); return; }\n', ""]]],
  ["pro", "the mask entries vanish with the selection Remove consumes",
   [["      (s.imgMask ? `", "      (pixSel && s.imgMask ? `"]]],
];

function run(target, name, reps){
  const base = target === "pro" ? proSrc : vecSrc;
  let out = base;
  for (const [from, to] of reps){
    /* Rule 14: a non-unique anchor patches the FIRST match, which may be
       thousands of lines from the code the sabotage means to break. */
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const proPath = dir + "/pro.html", vecPath = dir + "/vec.js";
  if (target === "pro"){ writeFileSync(proPath, out); copyFileSync(vecURL, vecPath); }
  else { writeFileSync(vecPath, out); copyFileSync(proURL, proPath); }
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_VEC: vecPath },
        encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

/* Green baseline AND suite identity. The assertion count is not
   belt-and-braces: a cloned runner still pointing at the suite it was cloned
   from reports every sabotage as survived. */
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 120000 }); }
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
requireGreenBaseline(SUITE, 29);

const canary = run(CANARY[0], CANARY[1], CANARY[2]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code");

let caught = 0, skipped = 0;
for (const [target, name, reps] of S){
  const res = run(target, name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", `[${target}]`, name, "|", res.why);
  if (res.red) caught++;
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === total && !skipped ? 0 : 1);

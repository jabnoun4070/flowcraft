/* Sabotage sweep for pixel-verbs.test.mjs — Grow, Contract, Feather, Copy, Cut.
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
const dir = mkdtempSync(tmpdir() + "/fcpv-");

/* ONE name, used by the baseline AND every run. Two copies diverged twice in
   one session and both times the sweep reported a clean run on a suite it was
   not testing. */
const SUITE = "pixel-verbs.test.mjs";

const CANARY = ["pro", "CANARY — Grow never reaches growMask",
  [["  const out = FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, n);",
    "  const out = pixSel.mask;"]]];

const S = [
  /* ---- Grow and Contract ---- */
  ["pro", "Grow and Contract both grow",
   [["  const out = FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, n);",
     "  const out = FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, Math.abs(n));"]]],
  ["pro", "Grow reads the grid transposed",
   [["  const out = FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, n);",
     "  const out = FCVectorize.growMask(pixSel.mask, pixSel.mh, pixSel.mw, n);"]]],
  ["pro", "Grow hands setPixSel the grid transposed",
   [["  setPixSel(s, out, pixSel.mw, pixSel.mh,\n            n > 0 ? `Grown ${n}px` : `Contracted ${-n}px`, pixSel.feather);",
     "  setPixSel(s, out, pixSel.mh, pixSel.mw,\n            n > 0 ? `Grown ${n}px` : `Contracted ${-n}px`, pixSel.feather);"]]],
  ["pro", "Grow forgets the feather it was holding",
   [["            n > 0 ? `Grown ${n}px` : `Contracted ${-n}px`, pixSel.feather);",
     "            n > 0 ? `Grown ${n}px` : `Contracted ${-n}px`);"]]],
  ["pro", "Grow is an undo step",
   [["  const out = FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, n);",
     "  pushHistory(); const out = FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, n);"]]],
  ["pro", "a zero-pixel grow still rewrites the selection",
   [["  if (!n) return;                                    // a zero-pixel grow is not an edit", "  "]]],

  /* ---- Feather ---- */
  /* Re-anchored: consolidating the feather clamp into setPixSel rewrote these
     two lines in the same session that wrote them (rule 38 does not only apply
     to UI text). */
  ["pro", "Feather rewrites the mask, moving the selection",
   [["  setPixSel(s, pixSel.mask, pixSel.mw, pixSel.mh,",
     "  setPixSel(s, FCVectorize.growMask(pixSel.mask, pixSel.mw, pixSel.mh, -Math.round(f/2)), pixSel.mw, pixSel.mh,"]]],
  ["pro", "Feather is recorded but never stored",
   [["            f > 0 ? `Feathered ${Math.round(f)}px` : \"Selection\", f);",
     "            f > 0 ? `Feathered ${Math.round(f)}px` : \"Selection\", 0);"]]],
  ["pro", "setPixSel does not clamp the feather it is handed",
   [["             feather: Math.min(Math.max(mw, mh), Math.max(0, +feather || 0)) };",
     "             feather: +feather || 0 };"]]],
  ["pro", "the feather sigma is off by the factor that keeps the edge still",
   [["const FEATHER_SIGMA_PER_PX = 0.39015;", "const FEATHER_SIGMA_PER_PX = 1.0;"]]],
  ["pro", "a feathered Remove stores no blur",
   [["  if (s2 > 0) out.blur = { x: s2 / mw, y: s2 / mh };", "  "]]],
  ["pro", "the blur is stored in mask pixels rather than as a fraction of the box",
   [["  if (s2 > 0) out.blur = { x: s2 / mw, y: s2 / mh };", "  if (s2 > 0) out.blur = { x: s2, y: s2 };"]]],
  ["pro", "an unfeathered Remove is blurred anyway",
   [["  if (s2 > 0) out.blur = { x: s2 / mw, y: s2 / mh };", "  out.blur = { x: (s2 || 1) / mw, y: (s2 || 1) / mh };"]]],
  ["pro", "the two blur axes are swapped",
   [["  if (s2 > 0) out.blur = { x: s2 / mw, y: s2 / mh };", "  if (s2 > 0) out.blur = { x: s2 / mh, y: s2 / mw };"]]],
  ["pro", "the mask blur filter is defined but nothing uses it",
   [["         filt + (b ? `<g filter=\"url(#${fid})\">${inner}</g>` : inner) + `</mask>`,",
     "         filt + inner + `</mask>`,"]]],
  ["pro", "the blur is emitted without the box scale",
   [["`<feGaussianBlur stdDeviation=\"${b.x * s.w} ${b.y * s.h}\"/></filter>`",
     "`<feGaussianBlur stdDeviation=\"${b.x} ${b.y}\"/></filter>`"]]],
  ["pro", "Remove drops the feather on the way to the mask",
   [["  s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather);",
     "  s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh);"]]],
  ["pro", "Invert forgets the feather it was holding",
   [["  setPixSel(s, inv, pixSel.mw, pixSel.mh, \"Inverted selection\", pixSel.feather);",
     "  setPixSel(s, inv, pixSel.mw, pixSel.mh, \"Inverted selection\");"]]],

  /* ---- the bounding box and the placement ---- */
  ["pro", "the bounding box is a pixel short on the far side",
   [["  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };   // half-open, like the tracer",
     "  return x1 < 0 ? null : { x0, y0, x1, y1 };"]]],
  ["pro", "the bounding box axes are swapped",
   [["    if (x < x0) x0 = x;\n    if (x > x1) x1 = x;\n    if (y < y0) y0 = y;\n    if (y > y1) y1 = y;",
     "    if (y < x0) x0 = y;\n    if (y > x1) x1 = y;\n    if (x < y0) y0 = x;\n    if (x > y1) y1 = x;"]]],
  ["pro", "an empty selection reports a bounding box anyway",
   [["  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };   // half-open, like the tracer",
     "  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };"]]],
  ["pro", "the copy ignores the source's rotation when placing itself",
   [["  const A = (s.rot || 0) * Math.PI / 180, ca = Math.cos(A), sa = Math.sin(A);",
     "  const A = 0, ca = Math.cos(A), sa = Math.sin(A);"]]],
  ["pro", "the copy is not rotated to match the source",
   [["  return { w, h, rot: s.rot || 0,", "  return { w, h, rot: 0,"]]],
  ["pro", "the placement rotates the offset the wrong way",
   [["           cx: s.x + cx + dx * ca - dy * sa,\n           cy: s.y + cy + dx * sa + dy * ca };",
     "           cx: s.x + cx + dx * ca + dy * sa,\n           cy: s.y + cy - dx * sa + dy * ca };"]]],
  ["pro", "the copy's size is taken from the whole image, not the selection",
   [["  const w = (bb.x1 - bb.x0) / mw * s.w, h = (bb.y1 - bb.y0) / mh * s.h;",
     "  const w = s.w, h = s.h;"]]],

  /* ---- Copy and Cut ---- */
  ["pro", "Copy also removes, so copying destroys",
   [["  if (alsoRemove) s.imgMask = imgMaskCombine", "  s.imgMask = imgMaskCombine"]]],
  ["pro", "Cut copies but never removes",
   [["  if (alsoRemove) s.imgMask = imgMaskCombine(s.imgMask, pixSel.mask, pixSel.mw, pixSel.mh, pixSel.feather);", "  "]]],
  ["pro", "Cut pushes history twice, so one Ctrl+Z leaves the copy over the hole",
   [["  pushHistory();\n  const ns = makeShape(", "  pushHistory(); if (alsoRemove) pushHistory();\n  const ns = makeShape("]]],
  ["pro", "the pixels are read after the document is changed",
   /* Re-anchored: the crop now returns {href} or {error}. */
   [["  const got = await cropToMask(s, pixSel.mask, pixSel.mw, pixSel.mh, bb, pixSel.feather);\n  if (!got || got.error){ toast(got && got.error ? got.error : \"Could not read those pixels\"); return; }\n  const href = got.href;\n  const pl = subRectPlacement(s, bb, pixSel.mw, pixSel.mh);\n  pushHistory();",
     "  const pl = subRectPlacement(s, bb, pixSel.mw, pixSel.mh);\n  pushHistory();\n  const got = await cropToMask(s, pixSel.mask, pixSel.mw, pixSel.mh, bb, pixSel.feather);\n  const href = got && got.href;"]]],
  ["pro", "Copy commits the source's pixels",
   [["  ns.rot = pl.rot;", "  ns.rot = pl.rot; s.href = href;"]]],
  ["pro", "an empty selection is copied as a shape anyway",
   [["  if (!bb){ toast(\"Nothing is selected on the picture\"); return; }", "  if (!bb){ }"]]],

  /* ---- reported from a browser (N+41) ---- */
  ["pro", "the copy is built and never put in the document",
   [["  state.shapes.splice(vecInsertAt(state.shapes, s), 0, ns);", "  "]]],
  ["pro", "the copy is inserted UNDER the image it came from",
   [["  state.shapes.splice(vecInsertAt(state.shapes, s), 0, ns);",
     "  state.shapes.splice(state.shapes.indexOf(s), 0, ns);"]]],
  ["pro", "Cut consumes the selection",
   [["  sel = new Set([ns.id]); selConn = null;\n  renderAll(); renderFormat(); scheduleAutosave();\n  toast(alsoRemove",
     "  if (alsoRemove) clearPixSel();\n  sel = new Set([ns.id]); selConn = null;\n  renderAll(); renderFormat(); scheduleAutosave();\n  toast(alsoRemove"]]],

  ["pro", "a long menu runs off the screen with no way to scroll it",
   [["  max-height:calc(100vh - 16px); overflow-y:auto; overscroll-behavior:contain}", "}"]]],

  ["pro", "a failed crop is reported with one message for every cause",
   [['  if (!src) return { error: "That image could not be decoded" };', '  if (!src) return { error: "" };']]],
  ["pro", "an async verb throws into the void",
   [['  if (act === "pxcopy"){ pixSelCopy().catch(err => toast("Copy failed: " + (err && err.message || err))); return; }',
     '  if (act === "pxcopy"){ pixSelCopy(); return; }']]],
  ["pro", "toDataURL is left unguarded, so a tainted canvas kills the verb silently",
   [["  try {\n    return { href: cv.toDataURL(\"image/png\") };\n  } catch (err) {",
     "  return { href: cv.toDataURL(\"image/png\") };\n  if (0) try { } catch (err) {"]]],
  ["pro", "an image with no intrinsic size is refused instead of using its box",
   [["    iw = Math.max(1, Math.round(s.w || 0)); ih = Math.max(1, Math.round(s.h || 0));",
     "    return { error: \"no size\" };\n    iw = Math.max(1, Math.round(s.w || 0)); ih = Math.max(1, Math.round(s.h || 0));"]]],

  /* ---- Trace to vector ---- */
  ["pro", "Trace uses the ants' literal outline instead of a smoothed one",
   [["    { eps: FCVectorize.edgeSimplifyEps(pixSel.mw, src.w), smooth: true, minArea: 0 });",
     "    { eps: FCVectorize.edgeSimplifyEps(pixSel.mw, src.w), smooth: false, minArea: 0 });"]]],
  ["pro", "the traced path is not placed over the image",
   [["  ns.x = box.x; ns.y = box.y; ns.w = box.w; ns.h = box.h;", "  ns.x = 0; ns.y = 0;"]]],
  ["pro", "Trace reads the mask grid transposed",
   [["    subpaths: FCVectorize.pathDToSubpaths(res.d, pixSel.mw, pixSel.mh),",
     "    subpaths: FCVectorize.pathDToSubpaths(res.d, pixSel.mh, pixSel.mw),"]]],
  /* Widened: `mskApply` pushes history and calls `vecInsertAt` on the next
     line too, correctly, so the two-line anchor matched twice. Carried through
     to the makeShape call, whose `name` belongs to this verb alone. */
  ["pro", "Trace is not an undo step",
   [["  pushHistory();\n  const at = vecInsertAt(state.shapes, src);\n  const ns = makeShape({ t: \"path\",",
     "  const at = vecInsertAt(state.shapes, src);\n  const ns = makeShape({ t: \"path\","]]],
  ["pro", "Trace consumes the selection",
   [["  sel = new Set([ns.id]); selConn = null;\n  renderAll(); renderFormat(); scheduleAutosave();\n  toast(`Traced",
     "  sel = new Set([ns.id]); selConn = null; clearPixSel();\n  renderAll(); renderFormat(); scheduleAutosave();\n  toast(`Traced"]]],
  ["pro", "an empty selection is traced anyway",
   [['  if (!res || !res.d){ toast("That selection is too small to trace"); return; }', "  if (!res){ }"]]],
  ["pro", "the traced path is never added to the document",
   [["  state.shapes.splice(at, 0, ns);", "  "]]],
  ["pro", "Trace commits the image's pixels",
   [["  ns.fill = \"none\"; ns.stroke = \"#171A21\"; ns.strokeW = 2;",
     "  ns.fill = \"none\"; ns.stroke = \"#171A21\"; ns.strokeW = 2; src.href = \"COMMITTED\";"]]],
  ["pro", "Trace is offered but wired to nothing",
   [['  if (act === "pxtrace"){ pixSelTrace(); return; }\n', ""]]],

  /* ---- the menu ---- */
  ["pro", "Grow is offered but wired to nothing",
   [['  if (act === "pxgrow"){ pixSelGrow(2); return; }\n', ""]]],
  ["pro", "Cut is offered but wired to nothing",
   [['  if (act === "pxcut"){ pixSelCut().catch(err => toast("Cut failed: " + (err && err.message || err))); return; }\n', ""]]],
  ["pro", "Contract is offered but grows",
   [['  if (act === "pxshrink"){ pixSelGrow(-2); return; }', '  if (act === "pxshrink"){ pixSelGrow(2); return; }']]],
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
requireGreenBaseline(SUITE, 21);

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

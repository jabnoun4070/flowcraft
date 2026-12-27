/* Sabotage sweep for pixel-selection.test.mjs.
 *
 * The suite going red against the ORIGINAL build only proves the functions are
 * new. These break the logic inside the build that has them, which is the only
 * evidence that the assertions are load-bearing.
 *
 * Two targets, because the feature is split across two files: `vec` patches
 * flowcraft-vectorize.js (the tracer and the tolerance) and `pro` patches
 * flowcraft-pro.html (placement, layering and wiring). A sabotage aimed at the
 * wrong file would land on nothing and report a hole that is not there.
 *
 * A run that cannot finish — a hang or a top-level throw — counts as CAUGHT,
 * never as survived: reading "no failures reported" as "no failures" is rule 26.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const vecSrc = readFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcpix-");

const S = [
  // ---- the shared tracer ---------------------------------------------------
  /* N+42: re-anchored. `maskEdges` gained a `cornerCos` default and an
     opt-in fitter branch, so the old one-line landmark
     `d: loopsToPathD(loops, !!opts.smooth, opts.cornerCos)` no longer exists
     and this went SKIP (landmark moved) — rule 38, and a skip is not a pass.
     Widened onto the surrounding two lines, which belong to this return and
     to nothing else. */
  ["vec", "the selection edge is smoothed like artwork",
   [[`    return { loops, d: loopsToPathD(loops, !!opts.smooth, cornerCos) };`,
     `    return { loops, d: loopsToPathD(loops, true, cornerCos) };`]]],
  ["vec", "specks are dropped from the drawing while the mask still holds them",
   [[`    if (minArea > 0) loops = loops.filter(lp => Math.abs(polyArea(lp)) >= minArea);`,
     `    loops = loops.filter(lp => Math.abs(polyArea(lp)) >= 200);`]]],
  ["vec", "minArea stops dropping anything at all",
   [[`    if (minArea > 0) loops = loops.filter(lp => Math.abs(polyArea(lp)) >= minArea);`, ``]]],
  /* N+42: re-anchored for the same reason — `contours(...)` moved out of
     this line into `raw` above it so the fitter branch could share it. The
     replacement carries the `raw` form through, so this still tests only the
     dropping of short loops (rule 17). */
  ["vec", "open ends are kept as loops",
   [[`    let loops = raw.map(lp => rdp(lp, eps)).filter(lp => lp.length >= 3);\n    if (minArea > 0)`,
     `    let loops = raw.map(lp => rdp(lp, eps));\n    if (minArea > 0)`]]],

  // ---- the trace hands back its mask ---------------------------------------
  ["vec", "the trace stops handing back its mask",
   [[`    return { width: W, height: H, d, mask,`, `    return { width: W, height: H, d,`]]],
  /* The one that a naive fixture cannot see: a RAW threshold mask is the same
     array as the traced one until grow or fillHoles has moved it. */
  ["vec", "the mask handed back is recomputed rather than the one traced",
   [[`    return { width: W, height: H, d, mask,`, `    return { width: W, height: H, d, mask: maskOf(img, opts),`]]],

  // ---- the tolerance -------------------------------------------------------
  ["vec", "tolerance is read off the mask's resolution instead of the display size",
   [[`    return Math.min(4, Math.max(0.35, t * (maskPx / displayUnits)));`,
     `    return Math.min(4, Math.max(0.35, t * (displayUnits / maskPx)));`]]],
  ["vec", "the tolerance is a constant",
   [[`    return Math.min(4, Math.max(0.35, t * (maskPx / displayUnits)));`, `    return 1;`]]],
  ["vec", "the floor is gone, so an enlarged image loses its staircase",
   [[`    return Math.min(4, Math.max(0.35, t * (maskPx / displayUnits)));`,
     `    return Math.min(4, t * (maskPx / displayUnits));`]]],
  ["vec", "the ceiling leaks and a thumbnail gets a coarser edge than asked for",
   [[`    return Math.min(4, Math.max(0.35, t * (maskPx / displayUnits)));`,
     `    return Math.min(40, Math.max(0.35, t * (maskPx / displayUnits)));`]]],
  ["vec", "a zero-width shape yields NaN, which renders as nothing",
   [[`    if (!(maskPx > 0) || !(displayUnits > 0)) return 0.5;`, ``]]],

  // ---- placement on the artwork -------------------------------------------
  ["pro", "the mask is scaled by one axis, so the bottom edge drifts",
   [[`  return \`\${shapeTransform(s)} scale(\${s.w / mw},\${s.h / mh})\`;`,
     `  return \`\${shapeTransform(s)} scale(\${s.w / mw},\${s.w / mw})\`;`]]],
  ["pro", "the mask scale is applied before the shape is placed",
   [[`  return \`\${shapeTransform(s)} scale(\${s.w / mw},\${s.h / mh})\`;`,
     `  return \`scale(\${s.w / mw},\${s.h / mh}) \${shapeTransform(s)}\`;`]]],
  ["pro", "the two axes are swapped",
   [[`  return \`\${shapeTransform(s)} scale(\${s.w / mw},\${s.h / mh})\`;`,
     `  return \`\${shapeTransform(s)} scale(\${s.h / mh},\${s.w / mw})\`;`]]],
  ["pro", "the rotation centre moves to the origin",
   [[`  return \`translate(\${s.x},\${s.y})\` + (s.rot?\` rotate(\${s.rot},\${s.w/2},\${s.h/2})\`:"") + flip;`,
     `  return \`translate(\${s.x},\${s.y})\` + (s.rot?\` rotate(\${s.rot})\`:"") + flip;`]]],
  /* The ordering the mirror bug was made of: a flip BEFORE the rotate reflects
     in world space instead of the shape's own frame. */
  ["pro", "the flip moves ahead of the rotate",
   [[`  return \`translate(\${s.x},\${s.y})\` + (s.rot?\` rotate(\${s.rot},\${s.w/2},\${s.h/2})\`:"") + flip;`,
     `  return \`translate(\${s.x},\${s.y})\` + flip + (s.rot?\` rotate(\${s.rot},\${s.w/2},\${s.h/2})\`:"");`]]],
  ["pro", "shapeMarkup keeps its own copy of the transform",
   [[`  const tf = shapeTransform(s);`,
     `  const tf = \`translate(\${s.x},\${s.y})\` + (s.rot?\` rotate(\${s.rot},\${s.w/2},\${s.h/2})\`:"");`]]],

  // ---- what gets drawn -----------------------------------------------------
  ["pro", "the edge is drawn once, so it vanishes into artwork of its colour",
   [[`  return \`<path class="ants-under" d="\${d}"/><path class="ants-over" d="\${d}"/>\`;`,
     `  return \`<path class="ants-over" d="\${d}"/>\`;`]]],
  ["pro", "the dark pass is drawn underneath the light one",
   [[`  return \`<path class="ants-under" d="\${d}"/><path class="ants-over" d="\${d}"/>\`;`,
     `  return \`<path class="ants-over" d="\${d}"/><path class="ants-under" d="\${d}"/>\`;`]]],
  ["pro", "the two passes draw different paths",
   [[`  return \`<path class="ants-under" d="\${d}"/><path class="ants-over" d="\${d}"/>\`;`,
     `  return \`<path class="ants-under" d="\${d}"/><path class="ants-over" d="M0,0"/>\`;`]]],
  ["pro", "the ants scale with the zoom",
   [[`#pixSelLayer path{ fill:none; vector-effect:non-scaling-stroke }`,
     `#pixSelLayer path{ fill:none }`]]],
  ["pro", "the selection edge is filled",
   [[`#pixSelLayer path{ fill:none; vector-effect:non-scaling-stroke }`,
     `#pixSelLayer path{ vector-effect:non-scaling-stroke }`]]],
  ["pro", "reduced motion no longer stops the animation",
   [[`@media (prefers-reduced-motion: reduce){ #pixSelLayer .ants-over{ animation:none } }`, ``]]],
  ["pro", "the ants jump backwards once per cycle",
   [[`@keyframes fcAnts{ to{ stroke-dashoffset:-8 } }`, `@keyframes fcAnts{ to{ stroke-dashoffset:-6 } }`]]],

  // ---- layering and per-frame cost ----------------------------------------
  ["pro", "the ants swallow clicks on the artwork they sit on",
   [[`<g id="pixSelLayer" pointer-events="none"></g>`, `<g id="pixSelLayer"></g>`]]],
  ["pro", "the ants are drawn beneath the artwork",
   [[`        <g id="shapeLayer"></g>`, `        <g id="pixSelLayerMOVED"></g>\n        <g id="shapeLayer"></g>`],
    [`        <g id="pixSelLayer" pointer-events="none"></g>\n`, ``],
    [`<g id="pixSelLayerMOVED"></g>`, `<g id="pixSelLayer" pointer-events="none"></g>`]]],
  ["pro", "renderOverlay stops moving the ants, so they detach on a drag",
   [[`  overlay.innerHTML = m;\n  syncPixSel();`, `  overlay.innerHTML = m;`]]],
  ["pro", "the whole layer is rewritten on every frame",
   [[`  if (pixSelPainted !== pixSel){ renderPixSel(); return; }`, `  renderPixSel(); return;`]]],
  ["pro", "a deleted image leaves its ants floating over nothing",
   [[`  if (!s){ clearPixSel(); return; }\n  if (pixSelPainted !== pixSel)`,
     `  if (!s){ return; }\n  if (pixSelPainted !== pixSel)`]]],

  // ---- the page guard ------------------------------------------------------
  ["pro", "the selection follows you onto another page's shape of the same id",
   [[`  if (pixSel.page !== doc.cur){ if (pixSelPainted) pixSelHide(); return; }`, ``]]],
  ["pro", "the selection is drawn on no page at all",
   [[`  if (pixSel.page !== doc.cur){ if (pixSelPainted) pixSelHide(); return; }`,
     `  if (pixSel.page === doc.cur){ if (pixSelPainted) pixSelHide(); return; }`]]],
  ["pro", "a glance at another page throws the selection away",
   [[`  if (pixSel.page !== doc.cur){ if (pixSelPainted) pixSelHide(); return; }`,
     `  if (pixSel.page !== doc.cur){ clearPixSel(); return; }`]]],
  ["pro", "hiding forgets the selection as well as blanking it",
   [[`function pixSelHide(){\n  if (pixSelLayer){ pixSelLayer.innerHTML = ""; pixSelLayer.removeAttribute("transform"); }\n  pixSelPainted = null;\n}`,
     `function pixSelHide(){\n  if (pixSelLayer){ pixSelLayer.innerHTML = ""; pixSelLayer.removeAttribute("transform"); }\n  pixSel = null; pixSelPainted = null;\n}`]]],
  ["pro", "hiding keeps the paint marker, so returning to the page shows nothing",
   [[`  pixSelPainted = null;\n}\n\nfunction pixSelMarkup(d){`, `}\n\nfunction pixSelMarkup(d){`]]],
  ["pro", "the page is never recorded, so the guard can never match",
   [[`  pixSel = { shapeId: s.id, page: doc.cur, mw, mh, mask, d, loops: loops.length,`,
     `  pixSel = { shapeId: s.id, mw, mh, mask, d, loops: loops.length,`]]],

  // ---- wiring --------------------------------------------------------------
  ["pro", "Escape leaves the ants behind",
   [[`    sel.clear(); selConn=null; clearPixSel(); renderAll();`, `    sel.clear(); selConn=null; renderAll();`]]],
  ["pro", "making a selection becomes an undo step that undoes nothing",
   [[`  if (out === "select"){\n    if (!state.shapes.includes(src)){`,
     `  if (out === "select"){\n    pushHistory();\n    if (!state.shapes.includes(src)){`]]],
  ["pro", "the selection is built from the artwork path's mask-free result",
   [[`    const ps = setPixSel(src, res.mask, res.width, res.height, "Mask trace");`,
     `    const ps = setPixSel(src, null, res.width, res.height, "Mask trace");`]]],
  ["pro", "the selection edge is smoothed at the call site",
   [[`  const { loops, d } = FCVectorize.maskEdges(mask, mw, mh, { eps, smooth:false, minArea:0 });`,
     `  const { loops, d } = FCVectorize.maskEdges(mask, mw, mh, { eps, smooth:true, minArea:0 });`]]],
  ["pro", "specks are dropped at the call site",
   [[`  const { loops, d } = FCVectorize.maskEdges(mask, mw, mh, { eps, smooth:false, minArea:0 });`,
     `  const { loops, d } = FCVectorize.maskEdges(mask, mw, mh, { eps, smooth:false, minArea:24 });`]]],
  ["pro", "the tolerance stops depending on the displayed size",
   [[`  const eps = FCVectorize.edgeSimplifyEps(mw, s.w);`, `  const eps = 1;`]]],
  /* Re-anchored for slice 3, which added a page check to this guard and put
     two verbs in front of Deselect (rule 38: adding UI text strands one-line
     anchors, including in sweeps the session did not otherwise touch). The
     replacement still tests only what it CLAIMS — the guard is dropped
     entirely, so Deselect is offered on every image. */
  ["pro", "Deselect is offered on images that hold no selection",
   [[`      (pixSel && pixSel.page === doc.cur && pixSel.shapeId === s.id ? \``, `      (true ? \``]]],
  ["pro", "Deselect is wired to nothing",
   [[`  if (act === "deselect"){ clearPixSel(); return; }`, ``]]],
  /* Anchored on the label PLUS the first line of its note. Wave 7 slice 2 gave
     the background remover a `BGR_OUT_UI` with a byte-identical
     `select: ["Select on the image",` line — deliberately, since the two
     dialogs should say the same thing for the same outcome — and the one-line
     form then matched twice and was skipped. A skip is not a pass. The note is
     what makes this one MSK's. */
  ["pro", "the button promises to add a shape when nothing will be added",
   [[`  select:  ["Select on the image",\n            "Nothing is added to the canvas`,
     `  select:  ["Add to canvas",\n            "Nothing is added to the canvas`]]],
  ["pro", "the note stops changing with the output",
   [[`  select:  ["Select on the image",\n            "Nothing is added to the canvas and the document does not change. The edge appears on the picture as a moving dashed line; smoothness does not apply, because a selection has to sit on the pixels rather than near them. Esc, or right-click the image → Deselect."],`,
     `  select:  ["Select on the image",\n            "Traces ONE region, unlike Vectorize — which always splits an image into two or more colours. Curves are smoothed; drop smoothness to 0 for a hard polygon."],`]]],
  ["pro", "nothing updates the button when the radio changes",
   [[`document.querySelectorAll('#mskOverlay input[name="mskOut"]').forEach(r =>\n  r.addEventListener("change", mskOutUI));`, ``]]],
  ["pro", "the button is not put in step when the dialog opens",
   [[`    mskSourceUI(); mskOutUI();`, `    mskSourceUI();`]]],
  ["pro", "an unreadable choice silently adds a shape again",
   [[`  const out = mskOut();\n  if (!out){ toast("Couldn't read the Result option — nothing was changed"); return; }`,
     `  const out = mskOut() || "fill";`]]],
  ["pro", "the tracer loses its selection output",
   [[`        <label class="vradio"><input type="radio" name="mskOut" value="select"> Selection on the image (no new shape)</label>\n`, ``]]],
  ["pro", "the selection is stored in the document instead of held",
   [[`\nlet pixSel = null;`, `\nstate.pixSel = null;`]]],
];


/* ---- Baseline gate -----------------------------------------------------
   A sweep run against a build whose own suite is ALREADY RED is worthless:
   every sabotage "fails the suite" because the suite was failing anyway, and
   the run reports a clean sweep having proved nothing. This happened for real
   — a 45/45 was collected while one assertion was red — so the baseline is
   checked before any sabotage is applied, and the sweep refuses to start.
   Rule 26 says an unfinished run counts as caught; this is its other half. */
async function requireGreenBaseline(suite){
  try {
    const cwd = new URL(".", import.meta.url).pathname;
    const r = execFileSync("node", [suite], { cwd, encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    if (!/ 0 failed$/.test(last)){
      console.error(`BASELINE IS RED — refusing to sweep. ${suite}: ${last}`);
      process.exit(2);
    }
  } catch (e) {
    console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`);
    process.exit(2);
  }
}

await requireGreenBaseline("pixel-selection.test.mjs");

let caught = 0, skipped = 0;
for (const [target, name, reps] of S){
  const base = target === "pro" ? proSrc : vecSrc;
  let out = base, ok = true;
  for (const [from, to] of reps){
    // Rule 14: a non-unique anchor patches the FIRST match, which may be
    // thousands of lines from the code the sabotage means to break.
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); ok = false; skipped++; break; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}×):`, name); ok = false; skipped++; break; }
    out = out.replace(from, to);
  }
  if (!ok) continue;

  const proPath = dir + "/pro.html", vecPath = dir + "/vec.js";
  if (target === "pro"){ writeFileSync(proPath, out); copyFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), vecPath); }
  else { writeFileSync(vecPath, out); copyFileSync(new URL("../flowcraft-pro.html", import.meta.url), proPath); }

  let red = false, why = "";
  try {
    const r = execFileSync("node", ["pixel-selection.test.mjs"],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_VEC: vecPath },
        encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    red = !/ 0 failed$/.test(last);
    why = last;
  } catch (e) {
    red = true;                       // non-zero exit, a throw, or a timeout
    why = e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw");
  }
  console.log(red ? "CAUGHT  " : "SURVIVED", "—", `[${target}]`, name, "|", why);
  if (red) caught++;
}
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

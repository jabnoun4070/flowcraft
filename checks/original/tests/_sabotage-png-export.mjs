/* Sabotage sweep for png-export-images.test.mjs — N+43.
 *
 * Cloned from _sabotage-pixel-verbs.mjs: two-file form, temp dir via
 * FC_PRO / FC_VEC, gated on a single SUITE plus an assertion count.
 * A run that cannot finish counts as CAUGHT (rule 26). A SKIP is not a pass.
 *
 * Everything here is `pro` — the export path has no engine half.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fcpng-");

const SUITE = "png-export-images.test.mjs";

const CANARY = ["pro", "CANARY — the export draws straight from onload again",
  [["    if (typeof img.decode === \"function\"){\n      img.decode().then(paint, () => {", "    if (false){\n      img.decode().then(paint, () => {"]]];

const S = [
  /* ---- the decode wait, which is the reported bug ---- */
  ["pro", "the export draws before decoding, as it did when this was reported",
   [["    if (typeof img.decode === \"function\"){\n      img.decode().then(paint, () => {", "    if (false){\n      img.decode().then(paint, () => {"]]],
  ["pro", "decode is awaited but the draw happens anyway, first",
   [["  img.onload = () => {\n    /* `decode` is not in every browser", "  img.onload = () => {\n    paint();\n    /* `decode` is not in every browser"]]],
  ["pro", "a browser without decode is refused instead of falling back",
   [["    } else paint();", "    }"]]],
  ["pro", "a rejected decode gives up instead of falling back",
   [["      img.decode().then(paint, () => {\n        if (hasPics) toast(\"The pictures may not have finished loading — check the PNG, or export as SVG\");\n        paint();\n      });",
     "      img.decode().then(paint, () => {\n        if (hasPics) toast(\"The pictures may not have finished loading — check the PNG, or export as SVG\");\n      });"]]],
  ["pro", "a rejected decode falls back SILENTLY",
   [["        if (hasPics) toast(\"The pictures may not have finished loading — check the PNG, or export as SVG\");\n        paint();", "        paint();"]]],
  ["pro", "the picture warning fires on every document, pictures or not",
   [["  const hasPics = state.shapes.some(s => s.type === \"image\" && s.href && !s.hidden);", "  const hasPics = true;"]]],
  ["pro", "a hidden picture still counts as one",
   [["  const hasPics = state.shapes.some(s => s.type === \"image\" && s.href && !s.hidden);",
     "  const hasPics = state.shapes.some(s => s.type === \"image\" && s.href);"]]],

  /* ---- the actual N+44 bug: remote images must be inlined ---- */
  ["pro", "remote images are not inlined, as before the fix",
   [["  let out = exportSVGString(transparent, scale, inl.map);", "  let out = exportSVGString(transparent, scale, null);"]]],
  /* Re-anchored: `imageMarkup` took the map as a PARAMETER when reading a
     module global made it unliftable and took three suites red. */
  ["pro", "the inlined map never reaches the markup",
   [["  const src = (map && map[href]) || href;", "  const src = href;"]]],
  ["pro", "shapeMarkup hands the markup no map even on export",
   [["    const pic = imageMarkup(s.href, s.w, s.h, forExport ? exportImgMap : null);",
     "    const pic = imageMarkup(s.href, s.w, s.h, null);"]]],
  ["pro", "data: urls are fetched too, re-downloading the document on every export",
   [["    if (s.type === \"image\" && typeof s.href === \"string\" && !/^data:/i.test(s.href)) urls.add(s.href);",
     "    if (s.type === \"image\" && typeof s.href === \"string\") urls.add(s.href);"]]],
  ["pro", "nothing is collected, so nothing is inlined",
   [["    if (s.type === \"image\" && typeof s.href === \"string\" && !/^data:/i.test(s.href)) urls.add(s.href);",
     "    if (false) urls.add(s.href);"]]],
  ["pro", "a failed fetch is swallowed and the file exports quietly blank",
   [["  if (inl.failed.length)\n    toast(`${inl.failed.length} image${inl.failed.length === 1 ? \"\" : \"s\"} could not be fetched and will be blank — export as SVG to keep ${inl.failed.length === 1 ? \"it\" : \"them\"}`);", "  "]]],
  ["pro", "the failure list is never filled, so nothing is ever reported",
   [["      failed.push(u);", "      "]]],
  ["pro", "a non-ok HTTP response is treated as a picture",
   [["      if (!res.ok) throw new Error(\"HTTP \" + res.status);", "      "]]],
  ["pro", "the clipboard path stops inlining",
   [["  let out = exportSVGString(transparent, 2, inl.map);   // the clipboard path rasterises at 2x",
     "  let out = exportSVGString(transparent, 2, null);   // the clipboard path rasterises at 2x"]]],
  ["pro", "the export map leaks out of the export and into normal rendering",
   [["  exportImgMap = null;\n  return { str:", "  return { str:"]]],

  /* ---- the raster cap (N+47) ---- */
  ["pro", "the scale is not fitted to the cap, so a big page exports nothing",
   [["  const fit = fitRasterScale(out.w, out.h, scale);", "  const fit = scale;"]]],
  ["pro", "the fallback is silent, so a smaller PNG arrives unexplained",
   [["    toast(`${asked}× would be ${Math.round(out.w*scale)}×${Math.round(out.h*scale)}px, past what this browser can rasterise — exporting at ${fit}× instead`);", "    "]]],
  ["pro", "the page is not re-rendered at the fitted scale",
   [["    out = exportSVGString(transparent, fit, inl.map);", "    out = exportSVGString(transparent, scale, inl.map);"]]],
  ["pro", "the fitted scale is never actually used for the canvas",
   [["    scale = fit;", "    "]]],
  ["pro", "the cap probe allocates the canvas it is testing",
   [["  for (const d of [8192, 16384, 32767]){ if (ok(d, 1)) dim = d; else break; }",
     "  for (const d of [8192, 16384, 32767]){ if (ok(d, d)) dim = d; else break; }"]]],
  ["pro", "the probe never reads a pixel back, so a silent clamp passes",
   [["      return x.getImageData(w-1, h-1, 1, 1).data[3] === 255;", "      return true;"]]],
  ["pro", "a failed encode gives up instead of retrying smaller",
   [["        if (scale > 0.1){", "        if (false){"]]],
  ["pro", "the retry does not shrink, so it loops at the same size",
   [["          exportPNGAt(Math.max(0.05, Math.floor(scale * 50) / 100), transparent, asked);",
     "          exportPNGAt(scale * 0.999, transparent, asked);"]]],
  ["pro", "the clipboard path ignores the cap",
   [["  let cscale = fitRasterScale(out.w, out.h, 2);", "  let cscale = 2;"],
    ["    cnv.width = Math.round(out.w*cscale); cnv.height = Math.round(out.h*cscale);",
     "    cnv.width = Math.round(out.w*2); cnv.height = Math.round(out.h*2);"]]],

  ["pro", "Max apologises for the clamping it asked for",
   [["    if (asked !== \"max\")", "    if (true)"]]],
  ["pro", "an explicit scale is clamped SILENTLY",
   [["    if (asked !== \"max\")", "    if (false)"]]],
  ["pro", "the fitted scale is rounded coarsely, throwing away pixels",
   [["  return Math.max(0.0001, Math.floor(raw * 10000) / 10000);", "  return Math.max(0.05, Math.floor(raw * 100) / 100);"]]],
  ["pro", "the print size is dropped from the success message",
   [["      toast(`Exported PNG at ${scale}× (${cnv.width}×${cnv.height}px — prints ${cm(cnv.width)}×${cm(cnv.height)}cm at 300dpi, double that at 150)`);",
     "      toast(`Exported PNG at ${scale}× (${cnv.width}×${cnv.height}px)`);"]]],
  ["pro", "the print size is computed at the wrong dpi",
   [["      const cm = d => Math.round(d / 300 * 2.54);", "      const cm = d => Math.round(d / 72 * 2.54);"]]],

  /* ---- the encode failure, found on the way ---- */
  ["pro", "a null blob is downloaded and reported as a success",
   [["        toast(`Export failed while encoding — ${cnv.width}×${cnv.height} is more than this browser will encode`);\n        return;", "        "]]],
  ["pro", "the encode failure shares its message with the draw failure",
   [["        toast(`Export failed while encoding — ${cnv.width}×${cnv.height} is more than this browser will encode`);",
     "        toast(\"Export failed while drawing the page — please report this\");"]]],
  ["pro", "the draw failure is swallowed rather than toasted",
   [["    catch (e){ URL.revokeObjectURL(url); toast(\"Export failed while drawing the page — please report this\"); return; }",
     "    catch (e){ URL.revokeObjectURL(url); return; }"]]],
  ["pro", "the load failure message goes back to saying nothing useful",
   [["  img.onerror = () => { URL.revokeObjectURL(url); toast(\"Export failed — the page could not be read as an image\"); };\n  img.src = url;\n}\n/* Copy the drawing",
     "  img.onerror = () => { URL.revokeObjectURL(url); toast(\"Export failed while drawing the page — please report this\"); };\n  img.src = url;\n}\n/* Copy the drawing"]]],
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

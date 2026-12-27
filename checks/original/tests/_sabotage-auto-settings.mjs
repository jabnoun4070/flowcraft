/* Sabotage sweep for auto-settings.test.mjs.
   Two targets: `vec` patches flowcraft-vectorize.js (the measuring and the
   judging), `pro` patches flowcraft-pro.html (the wiring into the dialogs).
   A run that cannot finish counts as CAUGHT, never as survived (rule 26). */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const vecSrc = readFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcas-");

const S = [
  // ---- measuring ----------------------------------------------------------
  ["every one-pixel bucket counts as a colour",
   ["vec", [["    const floor = Math.max(1, n * 0.002);", "    const floor = 1;"]]]],
  ["distinct counts buckets that are not there",
   ["vec", [["    const solid = [...buckets.values()].filter(e => e.n >= floor).sort((a, b) => b.n - a.n);",
     "    const solid = [...buckets.values()].sort((a, b) => b.n - a.n);"]]]],
  ["flatness is read off one bucket instead of the top few",
   ["vec", [["    const flatness = solid.slice(0, 8).reduce((t, e) => t + e.n, 0) / n;",
     "    const flatness = solid.length ? solid[0].n / n : 0;"]]]],
  ["speckle fires on edges, so line art reads as noise",
   ["vec", [["        if (Math.min(...d) > 26) speck++;", "        if (Math.max(...d) > 26) speck++;"]]]],
  ["edges are only counted in one direction",
   ["vec", [["        const d = [L(p - 4 * step), L(p + 4 * step), L(p - 4 * W * step), L(p + 4 * W * step)]",
     "        const d = [L(p - 4 * step), L(p + 4 * step)]"]]]],
  ["the stride is fixed, so measurements drift with image size",
   ["vec", [["  function statStride(W, H){ return Math.max(1, Math.round(Math.sqrt((W * H) / STAT_TARGET))); }",
     "  function statStride(W, H){ return 2; }"]]]],
  ["transparency is detected but not measured",
   ["vec", [["      alphaFrac: seen ? alphaOut / seen : 0,", "      alphaFrac: alphaOut > 0 ? 1 : 0,"]]]],
  ["the background is claimed however busy the border",
   ["vec", [["      if (best) bg = { color: [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)],\n                       uniformity: best.n / edgeN };",
     "      if (best) bg = { color: [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)],\n                       uniformity: 1 };"]]]],
  ["separability is always reported as perfect",
   ["vec", [["    const sep = varTotal > 0 ? (best * total) / varTotal : 0;", "    const sep = 1;"]]]],
  ["an empty image is not flagged and falls through",
   ["vec", [["    if (!n) return { empty: true, width: W, height: H, opaque: 0, alphaFrac: 1,",
     "    if (false) return { empty: true, width: W, height: H, opaque: 0, alphaFrac: 1,"]]]],

  // ---- judging ------------------------------------------------------------
  ["a photograph is smoothed no more than flat art",
   ["vec", [["      const smoothness = clamp(18 + photo * 45 + st.speckle * 120, 5, 90);", "      const smoothness = 40;"]]]],
  ["noise reduction ignores how noisy the picture is",
   ["vec", [["      const noise = clamp(photo * 30 + st.speckle * 260, 0, 60);", "      const noise = 20;"]]]],
  ["the colour count ignores the picture",
   ["vec", [["        : clamp(Math.min(st.distinct, 4 + photo * 10), 2, 16);", "        : 8;"]]]],
  ["black & white asks for more than two colours",
   ["vec", [["      const colors = mode === \"bw\" ? 2", "      const colors = mode === \"bw\" ? 9"]]]],
  ["greyscale is given the same count as colour",
   ["vec", [["        : mode === \"gray\" ? clamp(3 + photo * 5, 3, 8)", "        : mode === \"gray\" ? clamp(Math.min(st.distinct, 4 + photo * 10), 2, 16)"]]]],
  ["corners no longer favour flat art",
   ["vec", [["        mode, colors, smoothness, corners: clamp((1 - photo) * 22, 0, 40), noise,",
     "        mode, colors, smoothness, corners: clamp(photo * 22, 0, 40), noise,"]]]],
  ["'ignore white' is offered to an already-transparent image",
   ["vec", [["        ignoreWhite: bgIsWhite && st.alphaFrac < 0.02,", "        ignoreWhite: bgIsWhite,"]]]],
  ["'ignore white' is offered whatever the border colour",
   ["vec", [["      const bgIsWhite = !!st.background && st.background.uniformity > 0.6\n        && Math.min(...st.background.color) > 232;",
     "      const bgIsWhite = true;"]]]],
  ["a curve style is suggested again",
   ["vec", [["        ignoreWhite: bgIsWhite && st.alphaFrac < 0.02,",
     "        ignoreWhite: bgIsWhite && st.alphaFrac < 0.02,\n        curve: \"curved\","]]]],
  ["alpha is no longer preferred when it exists",
   ["vec", [["      if (st.alphaFrac > 0.02)", "      if (false)"]]]],
  ["a flat border is not keyed",
   ["vec", [["      if (st.background && st.background.uniformity > 0.72)", "      if (false)"]]]],
  ["any border is keyed, however busy",
   ["vec", [["      if (st.background && st.background.uniformity > 0.72)", "      if (st.background)"]]]],
  ["the key is a constant instead of the background found",
   ["vec", [["        return { source: \"color\", key: st.background.color,", "        return { source: \"color\", key: [255,255,255],"]]]],
  ["the split cutoff drops back below a plain ramp",
   ["vec", [["      const splits = st.luma.separability > 0.85;", "      const splits = st.luma.separability > 0.5;"]]]],
  ["the background remover always keys a colour",
   ["vec", [["      const flatBg = !!st.background && st.background.uniformity > 0.66;", "      const flatBg = true;"]]]],
  ["the background remover always goes Smart",
   ["vec", [["      const flatBg = !!st.background && st.background.uniformity > 0.66;", "      const flatBg = false;"]]]],
  ["tolerance stops following the picture",
   ["vec", [["        tolerance: clamp(14 + photo * 26, 8, 55),", "        tolerance: 20,"]]]],
  ["a suggestion escapes the slider's range",
   ["vec", [["      const smoothness = clamp(18 + photo * 45 + st.speckle * 120, 5, 90);", "      const smoothness = 140;"]]]],
  ["nothing explains itself",
   ["vec", [["  function suggestSettings(tool, st, opts){", "  function suggestSettings(tool, st, opts){\n    if (1) return { why: \"\", colors:4, smoothness:40, corners:10, noise:10, source:\"alpha\", threshold:50, grow:0, mode:\"color\", tolerance:20, feather:1, key:[255,255,255] };"]]]],

  // ---- wiring -------------------------------------------------------------
  ["setting a slider leaves its label lying",
   ["pro", [["  const lbl = $(\"#\" + id + \"V\"); if (lbl) lbl.textContent = el.value;", ""]]]],
  ["the vectoriser stops probing the image",
   ["pro", [["    const st = statsOfCanvas(cv);\n    vecState = { srcCanvas: cv, mode: vecState.mode || \"curved\",", "    const st = null;\n    vecState = { srcCanvas: cv, mode: vecState.mode || \"curved\","]]]],
  ["the mask tracer stops applying its suggestion",
   ["pro", [["    const why = mskApplyAuto(st);", "    const why = \"\";"]]]],
  ["the background remover stops applying its suggestion",
   ["pro", [["    const why = bgrApplyAuto(st);", "    const why = \"\";"]]]],
  ["the vectoriser never shows the reason",
   ["pro", [["      + (why ? \" — \" + why : \"\");\n    $(\"#vecPreview\")", "      + \"\";\n    $(\"#vecPreview\")"]]]],
  ["switching mode resets to the old fixed constants",
   ["pro", [["  const why = vecState.stats ? vecApplyAuto(vecState.stats) : \"\";", "  const why = \"\";"]]]],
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

await requireGreenBaseline("auto-settings.test.mjs");

let caught = 0, skipped = 0;
for (const [name, [target, reps]] of S){
  const base = target === "pro" ? proSrc : vecSrc;
  let out = base, ok = true;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); ok = false; skipped++; break; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); ok = false; skipped++; break; }
    out = out.replace(from, to);
  }
  if (!ok) continue;
  const proPath = dir + "/pro.html", vecPath = dir + "/vec.js";
  if (target === "pro"){ writeFileSync(proPath, out); copyFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), vecPath); }
  else { writeFileSync(vecPath, out); copyFileSync(new URL("../flowcraft-pro.html", import.meta.url), proPath); }
  let red = false, why = "";
  try {
    const r = execFileSync("node", ["auto-settings.test.mjs"],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_VEC: vecPath }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    red = !/ 0 failed$/.test(last); why = last;
  } catch (e) {
    red = true; why = e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw");
  }
  console.log(red ? "CAUGHT  " : "SURVIVED", "—", `[${target}]`, name, "|", why);
  if (red) caught++;
}
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

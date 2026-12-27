/* Sabotage sweep for gradient.test.mjs.
   A run that cannot finish counts as CAUGHT, never as survived (rule 26). */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const here = new URL(".", import.meta.url).pathname;
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcgr-");

const S = [
  ["the angle loses its CSS-to-SVG correction",
   [["  const a = (((g && g.angle) ?? 90) - 90) * Math.PI / 180;", "  const a = (((g && g.angle) ?? 90)) * Math.PI / 180;"]]],
  ["the gradient axis stops being centred",
   [['  const x1 = (100 - x2).toFixed(1), y1 = (100 - y2).toFixed(1);', '  const x1 = "0.0", y1 = "0.0";']]],
  ["the angle is ignored entirely",
   [["  const a = (((g && g.angle) ?? 90) - 90) * Math.PI / 180;", "  const a = 0;"]]],
  ["radial loses its centre",
   [['    return `<radialGradient id="${id}" cx="${g.cx ?? 50}%" cy="${g.cy ?? 50}%" r="75%">${stops}</radialGradient>`;',
     '    return `<radialGradient id="${id}" cx="50%" cy="50%" r="75%">${stops}</radialGradient>`;']]],
  ["radial defs come out linear",
   [['  if (g && g.type === "radial"){\n    return `<radialGradient', '  if (false){\n    return `<radialGradient']]],
  ["stops are no longer sorted",
   [["    .sort((a, b) => a.pos - b.pos);", ";"]]],
  ["stops are no longer clamped",
   [["    .map(st => ({ color: st.color, pos: Math.max(0, Math.min(100, +st.pos || 0)) }))",
     "    .map(st => ({ color: st.color, pos: +st.pos }))"]]],
  ["a one-stop gradient renders as an empty def",
   [["  const out = raw.length >= 2 ? raw : [", "  const out = raw.length >= 0 ? raw : ["]]],
  ["the shape's own colour stops seeding the first stop",
   [['    { color: (raw[0] && raw[0].color) || fallback || "#3D6BFF", pos: 0 },',
     '    { color: "#3D6BFF", pos: 0 },']]],
  ["the fill and border defs share one id",
   [['  if (fxHasStrokeGrad(s)) m += gradSVGDef(`grs${s.id}`, s.strokeGrad, s.stroke);',
     '  if (fxHasStrokeGrad(s)) m += gradSVGDef(`grf${s.id}`, s.strokeGrad, s.stroke);']]],
  ["a border gradient never gets a def",
   [['  if (fxHasStrokeGrad(s)) m += gradSVGDef(`grs${s.id}`, s.strokeGrad, s.stroke);', ""]]],
  ["a 'none' fill still paints its gradient",
   [['function fxHasGrad(s){ return !!(s && s.fillType === "gradient" && s.fill !== "none"); }',
     'function fxHasGrad(s){ return !!(s && s.fillType === "gradient"); }']]],
  ["a 'none' border still paints its gradient",
   [['function fxHasStrokeGrad(s){ return !!(s && s.strokeType === "gradient" && s.stroke !== "none"); }',
     'function fxHasStrokeGrad(s){ return !!(s && s.strokeType === "gradient"); }']]],
  ["a solid shape still emits a def",
   [['  if (fxHasGrad(s)) m += gradSVGDef(`grf${s.id}`, s.grad, s.fill);',
     '  m += gradSVGDef(`grf${s.id}`, s.grad, s.fill);']]],
  ["the gradient beats the pattern",
   [['  if (fxHasPattern(s)) return `url(#pat${s.id})`;\n  if (fxHasGrad(s)) return `url(#grf${s.id})`;',
     '  if (fxHasGrad(s)) return `url(#grf${s.id})`;\n  if (fxHasPattern(s)) return `url(#pat${s.id})`;']]],
  ["gradients never reach the defs block",
   [["  return (shapes || []).map(s => fxFilterMarkup(s) + fxPatternMarkup(s) + gradDefsMarkup(s)).join(\"\");",
     "  return (shapes || []).map(s => fxFilterMarkup(s) + fxPatternMarkup(s)).join(\"\");"]]],
  ["the path branch paints its border raw",
   [['    body = `<path d="${pathD(s)}" fill-rule="evenodd" fill="${fxFill(s)}" stroke="${(wpd || s.stroke==="none")?"none":fxStroke(s)}"',
     '    body = `<path d="${pathD(s)}" fill-rule="evenodd" fill="${fxFill(s)}" stroke="${(wpd || s.stroke==="none")?"none":s.stroke}"']]],
  ["the non-path branch paints its border raw",
   [['    body = `<g fill="${fxFill(s)}" stroke="${(wpd || s.stroke==="none")?"none":fxStroke(s)}"',
     '    body = `<g fill="${fxFill(s)}" stroke="${(wpd || s.stroke==="none")?"none":s.stroke}"']]],
  ["fxStroke references a def that is never built",
   [['function fxStroke(s){ return fxHasStrokeGrad(s) ? `url(#grs${s.id})` : s.stroke; }',
     'function fxStroke(s){ return `url(#grs${s.id})`; }']]],
  ["the editor is copied per slot instead of shared",
   [['  const k = GRAD_SLOT[slot];\n  const on = s[k.type] === "gradient";',
     '  const k = { type:"fillType", grad:"grad", colour:"fill", label:"Fill" };\n  const on = s[k.type] === "gradient";']]],
  ["going back to solid throws the stops away",
   [['    else applyAll(sh => { sh[k.type] = "solid"; });',
     '    else applyAll(sh => { sh[k.type] = "solid"; sh[k.grad] = null; });']]],
  ["the remove button is offered on a two-stop gradient",
   [['${g.stops.length <= 2 ? " disabled" : ""}', '']]],
  ["removing can take a gradient below two stops",
   [['    gradEdit(slot, g => { if (g.stops.length > 2) g.stops.splice(Math.min(gradSel[slot], g.stops.length - 1), 1); });',
     '    gradEdit(slot, g => { g.stops.splice(Math.min(gradSel[slot], g.stops.length - 1), 1); });']]],
  ["the selected stop is not tracked across a re-sort",
   [['      gradSel[slot] = Math.max(0, sorted.findIndex(x => x === st || (x.pos === st.pos && x.color === st.color)));', '']]],
  ["Shift+X flattens gradients again",
   [['    const ft = s.fillType, gf = s.grad;\n    s.fillType = (s.strokeType === "gradient") ? "gradient" : "solid";\n    s.grad = s.strokeGrad;\n    s.strokeType = (ft === "gradient") ? "gradient" : "solid";\n    s.strokeGrad = gf;',
     '    if (s.fillType && s.fillType !== "solid") s.fillType = "solid";']]],
  ["D leaves a gradient painted",
   [['    s.fillType = "solid";\n    s.strokeType = "solid";', '']]],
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

await requireGreenBaseline("gradient.test.mjs");

let caught = 0, skipped = 0;
for (const [name, reps] of S){
  let out = pro, ok = true;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); ok = false; skipped++; break; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); ok = false; skipped++; break; }
    out = out.replace(from, to);
  }
  if (!ok) continue;
  const path = dir + "/pro.html";
  writeFileSync(path, out);
  let red = false, why = "";
  try {
    const r = execFileSync("node", ["gradient.test.mjs"],
      { cwd: here, env: { ...process.env, FC_PRO: path }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    red = !/ 0 failed$/.test(last); why = last;
  } catch (e) {
    red = true; why = e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw");
  }
  console.log(red ? "CAUGHT  " : "SURVIVED", "—", name, "|", why);
  if (red) caught++;
}
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

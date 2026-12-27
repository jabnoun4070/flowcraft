/* Sabotage sweep for hidden-and-selection.test.mjs.
   The suite reads flowcraft-pro.html through FC_PRO, so the patched copy goes
   to a temp file and the page on disk is never touched — unlike the corner
   sweep, which has to swap the real file and restore it.
   Baseline red = the run counts as nothing (rule 35); a run that cannot finish
   counts as CAUGHT (rule 26); a surviving canary voids the whole run. */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const cwd = new URL(".", import.meta.url).pathname;
const src = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fchid-");
const target = dir + "/flowcraft-pro.html";

function requireGreenBaseline(suite){
  try {
    const r = execFileSync("node", [suite], { cwd, encoding: "utf8", timeout: 120000 });
    if (!/ 0 failed$/.test(r.trim().split("\n").pop())){
      console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
    }
  } catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
}
requireGreenBaseline("hidden-and-selection.test.mjs");

const CANARY = ["CANARY — the export list returns nothing at all",
  [['function exportShapeList(){ return state.shapes.filter(s => s.type !== "frame" && !s.hidden); }',
    'function exportShapeList(){ return []; }']]];

const S = [
  ["hidden shapes go back into the export",
   [['function exportShapeList(){ return state.shapes.filter(s => s.type !== "frame" && !s.hidden); }',
     'function exportShapeList(){ return state.shapes.filter(s => s.type !== "frame"); }']]],
  ["the export filter is inverted, so ONLY hidden shapes export",
   [['function exportShapeList(){ return state.shapes.filter(s => s.type !== "frame" && !s.hidden); }',
     'function exportShapeList(){ return state.shapes.filter(s => s.type !== "frame" && s.hidden); }']]],
  ["the frame filter is dropped",
   [['function exportShapeList(){ return state.shapes.filter(s => s.type !== "frame" && !s.hidden); }',
     'function exportShapeList(){ return state.shapes.filter(s => !s.hidden); }']]],
  ["hidden shapes go back into the bounding box",
   [["  for (const s of state.shapes) if (!s.hidden) for (const [px,py] of shapeCorners(s)) eat(px,py);",
     "  for (const s of state.shapes) for (const [px,py] of shapeCorners(s)) eat(px,py);"]]],
  ["the all-hidden guard is removed, so the box comes back as Infinity",
   [["  if (!(x1 <= x2 && y1 <= y2)) return null;", ""]]],
  ["the all-hidden guard fires on every box",
   [["  if (!(x1 <= x2 && y1 <= y2)) return null;", "  if (true) return null;"]]],
  ["connectors stop counting toward the box",
   [["  for (const c of state.conns) for (const p of routePoints(c)) eat(p[0],p[1]);", ""]]],
  ["click-select goes back to the immediate group",
   [["                      ? state.shapes.filter(x => shapeRootGroup(x) === root0).map(x => x.id)",
     "                      ? state.shapes.filter(x => x.grp === clicked.grp).map(x => x.id)"]]],
  ["click-select takes the whole page instead of the group",
   [["                      ? state.shapes.filter(x => shapeRootGroup(x) === root0).map(x => x.id)",
     "                      ? state.shapes.map(x => x.id)"]]],
  ["Ctrl/Cmd+click stops reaching inside the group",
   [["    const deep = e.ctrlKey || e.metaKey;", "    const deep = false;"]]],
  ["a pie slice stops answering alone",
   [['    const sliceSolo = (clicked?.sliceOf === "pie" || clicked?.sliceOf === "grid") && !e.altKey;',
     "    const sliceSolo = false;"]]],
  ["clicking a hidden row selects it again",
   [["    const sh = byId(id);\n    if (sh && sh.hidden) return;", ""]]],
  ["a group row re-selects its hidden members",
   [["    const members = groupMemberShapes(grow.dataset.lgroup).filter(m => !m.hidden);",
     "    const members = groupMemberShapes(grow.dataset.lgroup);"]]],
  ["the panel rebuilds on every render again",
   [["  if (sig === layersSig && host.children.length === rows.length){",
     "  if (false){"]]],
  ["the panel NEVER rebuilds, so a rename or a hide never shows",
   [["  if (sig === layersSig && host.children.length === rows.length){",
     "  if (host.children.length === rows.length){"]]],
  ["the signature stops noticing a shape's hidden state",
   [["    : `s:${r.shape.id}:${r.depth}:${layerLabel(r.shape)}:${r.shape.hidden ? 1 : 0}:${r.shape.locked ? 1 : 0}:${layerSwatch(r.shape)}`",
     "    : `s:${r.shape.id}:${r.depth}:${layerLabel(r.shape)}:${layerSwatch(r.shape)}`"]]],
  ["the signature starts depending on the selection",
   [["    : `s:${r.shape.id}:${r.depth}:${layerLabel(r.shape)}:${r.shape.hidden ? 1 : 0}:${r.shape.locked ? 1 : 0}:${layerSwatch(r.shape)}`",
     "    : `s:${r.shape.id}:${r.depth}:${layerLabel(r.shape)}:${r.shape.hidden ? 1 : 0}:${r.shape.locked ? 1 : 0}:${layerSwatch(r.shape)}:${sel.has(r.shape.id) ? 1 : 0}`"]]],
];

function applyAndRun(name, reps){
  let out = src;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  writeFileSync(target, out);
  try {
    const r = execFileSync("node", ["hidden-and-selection.test.mjs"],
      { cwd, env: { ...process.env, FC_PRO: target }, encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

const canary = applyAndRun(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code\n");

let caught = 0, skipped = 0;
for (const [name, reps] of S){
  const res = applyAndRun(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++;
}
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

/* Sabotage sweep for layers-panel.test.mjs.
   A run that cannot finish counts as CAUGHT, never as survived (rule 26). */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const here = new URL(".", import.meta.url).pathname;
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fclp-");

/* ONE SABOTAGE DELIBERATELY NOT LISTED, because it is a NO-OP rather than a
   gap (rule 27, and it was measured before being dismissed):

   · Removing the `parentMap[gid] !== gid` guard from `parentOf` changes
     nothing here. A self-parented group is already stopped by the seen-set one
     iteration later, and both versions return the identical row list. The
     guard is kept as a statement of intent — and the same check in
     `groupParentOf` IS load-bearing and is covered by `nested-groups`. */
const S = [
  ["the list is built back to front",
   [["  for (let i = shapes.length - 1; i >= 0; i--){\n    const s = shapes[i];", "  for (let i = 0; i < shapes.length; i++){\n    const s = shapes[i];"]]],
  ["groups are opened innermost first",
   [["    const outward = chain.slice().reverse();", "    const outward = chain.slice();"]]],
  ["a group is listed once per member",
   [["      if (!emitted.has(gid)){\n        emitted.add(gid);\n        if (!hidden) rows.push({ kind: \"group\", gid, depth });\n      }",
     "      if (!hidden) rows.push({ kind: \"group\", gid, depth });"]]],
  ["every row is flat, with no indent",
   [["    if (!hidden) rows.push({ kind: \"shape\", shape: s, depth });", "    if (!hidden) rows.push({ kind: \"shape\", shape: s, depth: 0 });"]]],
  ["collapsing hides only the direct children",
   [["      if (!isOpen(gid)) hidden = true;", "      if (!isOpen(gid) && depth === 0) hidden = false;"]]],
  ["collapsing hides the group row itself",
   [["      if (!emitted.has(gid)){\n        emitted.add(gid);\n        if (!hidden) rows.push({ kind: \"group\", gid, depth });\n      }\n      // a collapsed group hides everything below it, at any depth\n      if (!isOpen(gid)) hidden = true;",
     "      if (!isOpen(gid)) hidden = true;\n      if (!emitted.has(gid)){\n        emitted.add(gid);\n        if (!hidden) rows.push({ kind: \"group\", gid, depth });\n      }"]]],
  ["collapsing does nothing at all",
   [["      if (!isOpen(gid)) hidden = true;", ""]]],
  ["a cycle in the group map hangs the list",
   [["  const chainOf = gid => { const out = []; const seen = new Set();\n    let g = gid; while (g != null && !seen.has(g) && out.length < 32){ seen.add(g); out.push(g); g = parentOf(g); }\n    return out; };",
     "  const chainOf = gid => { const out = [];\n    let g = gid; while (g != null){ out.push(g); g = parentOf(g); }\n    return out; };"]]],
  ["a text shape is labelled by its type",
   [["  const txt = String(s.text || \"\").trim();\n  if (txt) return txt.length > 22 ? txt.slice(0, 21) + \"…\" : txt;", ""]]],
  ["a long label is never truncated",
   [["  if (txt) return txt.length > 22 ? txt.slice(0, 21) + \"…\" : txt;", "  if (txt) return txt;"]]],
  ["an explicit name is ignored",
   [["  if (s.name) return String(s.name);", ""]]],
  ["the swatch ignores the border",
   [["              : (s.stroke && s.stroke !== \"none\") ? s.stroke : null;", "              : null;"]]],
  ["an unpainted shape is shown as black",
   [["  return paint ? `background:${escXml(paint)}` : \"background:transparent\";", "  return `background:${escXml(paint)}`;"]]],
  ["the swatch colour is not escaped",
   [["  return paint ? `background:${escXml(paint)}` : \"background:transparent\";", "  return paint ? `background:${paint}` : \"background:transparent\";"]]],
  ["hidden shapes are still painted",
   [["  const vis = state.shapes.filter(s => !s.hidden);", "  const vis = state.shapes;"]]],
  ["only the frame layer respects hiding",
   [["  shapeLayer.innerHTML = vis.filter(s=>s.type!==\"frame\").map(s=>shapeMarkup(s)).join(\"\");",
     "  shapeLayer.innerHTML = state.shapes.filter(s=>s.type!==\"frame\").map(s=>shapeMarkup(s)).join(\"\");"]]],
  ["a hidden shape stays selected",
   [["if (s.hidden) sel.delete(s.id); renderAll(); }", "renderAll(); }"]]],
  ["hiding a group leaves its shapes selected",
   [["    members.forEach(m => { m.hidden = anyVisible; if (anyVisible) sel.delete(m.id); });", "    members.forEach(m => { m.hidden = anyVisible; });"]]],
  ["a marquee sweeps up hidden shapes",
   [["        if (!s.hidden && s.x < r.x+r.w", "        if (s.x < r.x+r.w"]]],
  ["the list never repaints",
   [["  renderFormat();\n  renderLayers();", "  renderFormat();"]]],
  /* The hidden-member filter is carried through to the replacement on purpose.
     A sabotage tests what it CHANGES (rule 17): dropping `.filter(m =>
     !m.hidden)` here as well would break nesting and hidden-skipping at once,
     and a red would no longer say which. The anchor lost its match when that
     filter was appended and the sabotage reported SKIP for four sessions. */
  ["a group row selects only its direct members",
   [["    const members = groupMemberShapes(grow.dataset.lgroup).filter(m => !m.hidden);",
     "    const members = state.shapes.filter(s => s.grp === grow.dataset.lgroup).filter(m => !m.hidden);"]]],
  ["shift-clicking a group replaces the selection",
   [["    if (!e.shiftKey) sel.clear();\n    members.forEach(m => sel.add(m.id));", "    sel.clear();\n    members.forEach(m => sel.add(m.id));"]]],
  ["typing in a rename box reaches the canvas shortcuts",
   [["    e.stopPropagation();          // the canvas shortcuts must not see typing", ""]]],
  ["Escape does not cancel a rename",
   [["    else if (e.key === \"Escape\"){ e.preventDefault(); finish(false); }", ""]]],
  ["a rename cannot be undone",
   [["    if (commit){ pushHistory(); apply(input.value.trim()); }", "    if (commit){ apply(input.value.trim()); }"]]],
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

await requireGreenBaseline("layers-panel.test.mjs");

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
    const r = execFileSync("node", ["layers-panel.test.mjs"],
      { cwd: here, env: { ...process.env, FC_PRO: path }, encoding: "utf8", timeout: 45000 });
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

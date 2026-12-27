/* Sabotage sweep for nested-groups.test.mjs.
   A run that cannot finish counts as CAUGHT, never as survived (rule 26). */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const here = new URL(".", import.meta.url).pathname;
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcng-");

const S = [
  ["the chain stops at the immediate parent",
   [["  while (g != null && !seen.has(g) && out.length < GROUP_MAX_DEPTH){ seen.add(g); out.push(g); g = groupParentOf(g); }",
     "  if (g != null){ out.push(g); const p = groupParentOf(g); if (p != null) out.push(p); }"]]],
  ["the root is read off the front of the chain",
   [["function groupRootOf(gid){ const c = groupChain(gid); return c.length ? c[c.length - 1] : null; }",
     "function groupRootOf(gid){ const c = groupChain(gid); return c.length ? c[0] : null; }"]]],
  ["a self-parent is followed",
   [["  return p != null && p !== gid ? p : null;", "  return p != null ? p : null;"]]],
  ["the cycle guard is gone, so a corrupt file hangs",
   [["  while (g != null && !seen.has(g) && out.length < GROUP_MAX_DEPTH){ seen.add(g); out.push(g); g = groupParentOf(g); }",
     "  while (g != null){ out.push(g); g = groupParentOf(g); }"]]],
  ["nesting a group inside its own descendant is allowed",
   [["  return gid === parent || groupChain(parent).includes(gid);", "  return false;"]]],
  ["descendants stop one level down",
   [["  let grew = true, guard = 0;\n  while (grew && guard++ < GROUP_MAX_DEPTH){",
     "  let grew = true, guard = 0;\n  while (grew && guard++ < 1){"]]],
  ["a group only counts the shapes held directly",
   [["  const under = groupDescendants(gid);\n  return state.shapes.filter(s => s.grp != null && under.has(s.grp));",
     "  return state.shapes.filter(s => s.grp === gid);"]]],
  ["a member resolves to its immediate group, not the outer one",
   [["function shapeRootGroup(s){ return s && s.grp != null ? groupRootOf(s.grp) : null; }",
     "function shapeRootGroup(s){ return s && s.grp != null ? s.grp : null; }"]]],
  ["grouping flattens the inner group again",
   [["    if (unit != null){\n      if (!nested.has(unit) && !groupWouldCycle(unit, gid)){ nested.add(unit); groupParents()[unit] = gid; }\n    } else s.grp = gid;",
     "    s.grp = gid;"]]],
  ["a part-selected group is treated as a whole unit",
   [["    if (members.length && members.every(x => sel.has(x.id))) best = gid;\n    else break;",
     "    best = gid;"]]],
  ["the wholly-selected walk stops at the first group",
   [["    if (members.length && members.every(x => sel.has(x.id))) best = gid;\n    else break;",
     "    if (members.length && members.every(x => sel.has(x.id))) { best = gid; break; }\n    else break;"]]],
  ["ungrouping collapses the whole tree at once",
   [["    for (const [child, parent] of Object.entries(map))\n      if (parent === gid){ if (up != null) map[child] = up; else delete map[child]; }",
     "    for (const [child, parent] of Object.entries(map))\n      if (groupDescendants(gid).has(parent)) delete map[child];"]]],
  ["ungrouping promotes the same shapes twice",
   [["    if (unit.get(s.id) != null || s.grp == null) continue;", "    if (s.grp == null) continue;"]]],
  ["ungrouping decides after mutating instead of before",
   [["  const unit = new Map(items.map(s => [s.id, topWhollySelectedGroup(s)]));\n  const whole = new Set([...unit.values()].filter(g => g != null));",
     "  const unit = new Map();\n  const whole = new Set(items.map(s => topWhollySelectedGroup(s)).filter(g => g != null));"]]],
  ["ungrouping drops its shapes on the floor instead of moving them up",
   [["    for (const s of state.shapes) if (s.grp === gid){ if (up != null) s.grp = up; else delete s.grp; }",
     "    for (const s of state.shapes) if (s.grp === gid){ delete s.grp; }"]]],
  ["a copied tree loses its nesting",
   [["function carryGroupNames(gmap){\n  carryGroupParents(gmap);", "function carryGroupNames(gmap){"]]],
  ["a copy points back at the original outer group",
   [["      groupParents()[idOf(gid)] = idOf(up);", "      groupParents()[idOf(gid)] = up;"]]],
  ["the copy carries only the first level",
   [["    for (const gid of groupChain(from)){", "    for (const gid of [from]){"]]],
  ["the marquee pulls in immediate groups again",
   [["      const roots = new Set([...sel].map(id=>shapeRootGroup(byId(id))).filter(g=>g!=null));\n      if (roots.size) for (const s of state.shapes) if (roots.has(shapeRootGroup(s))) sel.add(s.id);",
     "      const roots = new Set([...sel].map(id=>byId(id)?.grp).filter(g=>g!=null));\n      if (roots.size) for (const s of state.shapes) if (roots.has(s.grp)) sel.add(s.id);"]]],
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

await requireGreenBaseline("nested-groups.test.mjs");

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
    const r = execFileSync("node", ["nested-groups.test.mjs"],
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

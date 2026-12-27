/* Sabotage sweep for align-panel.test.mjs.
 *
 * A run that cannot finish — a hang or a top-level throw — counts as CAUGHT,
 * never as survived (rule 26).
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcal-");

/* TWO SABOTAGES DELIBERATELY NOT LISTED, because they are NO-OPS rather than
   gaps — rule 27 asks for that to be shown before a fixture is chased:

   · Deleting the `boxes.length < 2` guard changes nothing observable. With one
     box every op computes a zero offset and `push` drops zero moves, so the
     plan comes back empty either way. The guard is kept as a cheap statement
     of intent for ops added later, not because anything today depends on it.
   · Deleting the `boxes.length < 3` guard on distribute is the same story, and
     it is arithmetic rather than luck: with two boxes the step is exactly the
     distance between them, so both land where they already were.

   Neither is a defect, so neither is scored. Both were measured, not reasoned
   about. */
const S = [
  // ---- align --------------------------------------------------------------
  ["right aligns origins instead of right edges",
   [[`  right:  b => b.x + b.w,`, `  right:  b => b.x,`]]],
  ["bottom aligns origins instead of bottom edges",
   [[`  bottom: b => b.y + b.h,`, `  bottom: b => b.y,`]]],
  ["centring uses the origin",
   [[`  hcenter: b => b.x + b.w/2,`, `  hcenter: b => b.x,`]]],
  ["a horizontal op also moves things vertically",
   [[`      push(b, axis === "x" ? d : 0, axis === "x" ? 0 : d);\n    }\n    return out;\n  }\n\n  const dist`,
     `      push(b, d, d);\n    }\n    return out;\n  }\n\n  const dist`]]],
  ["the vertical ops are treated as horizontal",
   [[`  left:"x", hcenter:"x", right:"x", top:"y", vcenter:"y", bottom:"y",`,
     `  left:"x", hcenter:"x", right:"x", top:"x", vcenter:"x", bottom:"x",`]]],
  ["shapes that do not move are listed as movers",
   [[`  const push = (b, dx, dy) => { if (dx || dy) out.push({ id:b.id, dx, dy }); };`,
     `  const push = (b, dx, dy) => { out.push({ id:b.id, dx, dy }); };`]]],

  // ---- the key object ------------------------------------------------------
  ["the key object is ignored",
   [[`  const key = keyId != null ? boxes.find(b => b.id === keyId) : null;`, `  const key = null;`]]],
  ["an unknown key empties the target instead of falling back",
   [[`  if (key) return { x:key.x, y:key.y, w:key.w, h:key.h };`,
     `  if (keyId != null) return key ? { x:key.x, y:key.y, w:key.w, h:key.h } : { x:0, y:0, w:0, h:0 };`]]],
  ["the key is the first shape selected rather than the last",
   [[`  return ids[ids.length - 1];`, `  return ids[0];`]]],
  ["the key is used even when Align-to says selection",
   [[`  if (!alignToKey || sel.size < 2) return null;`, `  if (sel.size < 2) return null;`]]],

  // ---- distribute objects --------------------------------------------------
  ["distributing centres spaces the left edges instead",
   [[`    const st = [...boxes].sort((a, b) => ALIGN_EDGE[k](a) - ALIGN_EDGE[k](b));\n    const lo = ALIGN_EDGE[k](st[0]), hi = ALIGN_EDGE[k](st[st.length-1]);`,
     `    const st = [...boxes].sort((a, b) => a.x - b.x);\n    const lo = st[0].x, hi = st[st.length-1].x;`]]],
  ["distributing moves the outermost two as well",
   [[`    const step = (hi - lo) / (st.length - 1);`, `    const step = (hi - lo) / st.length;`]]],
  ["distribute objects becomes distribute spacing",
   [[`  const dist = /^dist-(.+)$/.exec(op);`, `  const dist = null;`],
    [`  if (op === "space-h" || op === "space-v"){`, `  if (/^(space-h|space-v|dist-)/.test(op)){`],
    [`    const horiz = op === "space-h";`, `    const horiz = op === "space-h" || /^dist-(left|hcenter|right)$/.test(op);`]]],

  // ---- distribute spacing --------------------------------------------------
  ["a typed gap of zero is swallowed as 'auto'",
   [[`    let gap = opts.spacing;\n    if (gap == null){`, `    let gap = opts.spacing;\n    if (!gap){`]]],
  ["the auto gap divides by the wrong count",
   [[`      gap = (extent - st.reduce((t, b) => t + size(b), 0)) / (st.length - 1);`,
     `      gap = (extent - st.reduce((t, b) => t + size(b), 0)) / st.length;`]]],
  ["auto spacing ignores the shapes' own sizes",
   [[`      gap = (extent - st.reduce((t, b) => t + size(b), 0)) / (st.length - 1);`,
     `      gap = extent / (st.length - 1);`]]],
  ["the first shape is dragged to the origin",
   [[`    let at = pos(st[0]);`, `    let at = 0;`]]],
  ["spacing stacks position on position instead of position plus size",
   [[`      at += size(b) + gap;`, `      at += gap;`]]],
  ["a negative gap is clamped away",
   [[`    let gap = opts.spacing;`, `    let gap = Math.max(0, opts.spacing);`]]],
  ["vertical spacing works on x",
   [[`    const pos = b => horiz ? b.x : b.y, size = b => horiz ? b.w : b.h;`,
     `    const pos = b => b.x, size = b => b.w;`]]],

  // ---- rotation ------------------------------------------------------------
  ["alignment goes back to the unrotated box",
   [[`    const b = shapesBBox([s]) || { x:s.x, y:s.y, w:s.w, h:s.h };`,
     `    const b = { x:s.x, y:s.y, w:s.w, h:s.h };`]]],
  ["applyAlign feeds the engine raw shapes",
   [[`  const plan = alignPlan(alignBoxes(items), op, opts);`, `  const plan = alignPlan(items, op, opts);`]]],

  // ---- wiring --------------------------------------------------------------
  ["the gap field's blank state stops meaning auto",
   [[`  const v = el && el.value !== "" ? +el.value : NaN;`, `  const v = el ? +el.value : NaN;`]]],
  ["a typed 0 in the gap field is read as auto",
   [[`  return Number.isFinite(v) ? v : null;`, `  return v || null;`]]],
  ["choosing an Align-to target closes the menu",
   [[`  if (al === "keysel" || al === "keykey"){ alignToKey = (al === "keykey"); alignUI(); return; }\n  $("#alignMenu").classList.remove("open");`,
     `  $("#alignMenu").classList.remove("open");\n  if (al === "keysel" || al === "keykey"){ alignToKey = (al === "keykey"); alignUI(); return; }`]]],
  ["the gap field disappears",
   [[`<input type="number" id="alSpacing"`, `<input type="number" id="alSpacingX"`]]],
  ["the distribute-centres button is lost",
   [[`data-al="dist-hcenter"`, `data-al="dist-hcenterX"`]]],

  // ---- fill / border swatch ------------------------------------------------
  ["no fill and a white fill look the same",
   [[`  const isNone = v => v === undefined || v === "none";`, `  const isNone = v => false;`]]],
  ["the border swatch is drawn as a solid block",
   [[`.fsswap .fsstroke{left:16px; top:16px; z-index:1; border-width:6px; background:transparent;`,
     `.fsswap .fsstroke{left:16px; top:16px; z-index:1; border-width:6px; background:var(--c);`]]],
  ["the border swatch ignores its own colour",
   [[`  border-color:var(--c); box-shadow:0 0 0 1.5px var(--line), inset 0 0 0 1.5px var(--line)}`,
     `  border-color:var(--line); box-shadow:0 0 0 1.5px var(--line), inset 0 0 0 1.5px var(--line)}`]]],
  ["the fill square falls behind the border one",
   [[`.fsswap .fsfill{left:0; top:0; z-index:2}`, `.fsswap .fsfill{left:0; top:0; z-index:0}`]]],
  ["reset stops matching what a new shape arrives with",
   [[`const FS_DEFAULT = Object.freeze({ fill: "#FFFFFF", stroke: "none" });`,
     `const FS_DEFAULT = Object.freeze({ fill: "#FFFFFF", stroke: "#171A21" });`]]],
  ["plain D duplicates instead of resetting",
   [[`  else if (!meta && !e.shiftKey && !e.altKey && e.key.toLowerCase()==="d"){ defaultFillStroke([...sel].map(byId).filter(Boolean)); e.preventDefault(); }`, ``]]],
  ["reset edits locked shapes",
   [[`function defaultFillStroke(shapes){\n  const targets = shapes.filter(s => !s.locked);`,
     `function defaultFillStroke(shapes){\n  const targets = shapes.filter(s => true);`]]],
  ["reset pushes an undo step with nothing selected",
   [[`  const targets = shapes.filter(s => !s.locked);\n  if (!targets.length) return;\n  pushHistory();\n  for (const s of targets){\n    s.fill = FS_DEFAULT.fill;`,
     `  const targets = shapes.filter(s => !s.locked);\n  pushHistory();\n  for (const s of targets){\n    s.fill = FS_DEFAULT.fill;`]]],
  ["the swap button is unwired",
   [[`  fmt.querySelector("[data-fsswap]")?.addEventListener("click", ()=> swapFillStroke(shapes.filter(Boolean)));`, ``]]],
  ["the reset button is unwired",
   [[`  fmt.querySelector("[data-fsdefault]")?.addEventListener("click", ()=> defaultFillStroke(shapes.filter(Boolean)));`, ``]]],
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

await requireGreenBaseline("align-panel.test.mjs");

let caught = 0, skipped = 0;
for (const [name, reps] of S){
  let out = pro, ok = true;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); ok = false; skipped++; break; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}×):`, name); ok = false; skipped++; break; }
    out = out.replace(from, to);
  }
  if (!ok) continue;
  const path = dir + "/pro.html";
  writeFileSync(path, out);
  let red = false, why = "";
  try {
    const r = execFileSync("node", ["align-panel.test.mjs"],
      { cwd: here, env: { ...process.env, FC_PRO: path }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    red = !/ 0 failed$/.test(last);
    why = last;
  } catch (e) {
    red = true;
    why = e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw");
  }
  console.log(red ? "CAUGHT  " : "SURVIVED", "—", name, "|", why);
  if (red) caught++;
}
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

/* Sabotage sweep for tier1-commands.test.mjs — the Tier-1 command row.
 *
 * Single-file form (Pro only), temp dir via FC_PRO, gated on a single SUITE
 * plus an assertion count so the working tree is never mutated and a runner
 * still pointed at the suite it was cloned from cannot report a clean sweep.
 *
 * A run that cannot finish counts as CAUGHT, never as survived (rule 26).
 * A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fct1-");

const SUITE = "tier1-commands.test.mjs";

/* The canary breaks the shared definition outright — if this survives,
   nothing below reached the code. */
const CANARY = ["CANARY — selectableIds stops filtering anything",
  [["  return (shapes || []).filter(s => s && !s.hidden).map(s => s.id);",
    "  return (shapes || []).map(s => s.id);"]]];

const S = [
  /* ---- the shared definition of "everything" ---- */
  ["selectableIds drops LOCKED shapes as well, which are still on screen",
   [["  return (shapes || []).filter(s => s && !s.hidden).map(s => s.id);",
     "  return (shapes || []).filter(s => s && !s.hidden && !s.locked).map(s => s.id);"]]],
  ["Select all goes back to taking the shape list whole",
   [["  sel = new Set(selectableIds(state.shapes)); selConn = null; renderAll();",
     "  sel = new Set(state.shapes.map(s => s.id)); selConn = null; renderAll();"]]],
  ["Select all stops clearing the connector",
   [["  sel = new Set(selectableIds(state.shapes)); selConn = null; renderAll();",
     "  sel = new Set(selectableIds(state.shapes)); renderAll();"]]],

  /* ---- inverse ---- */
  ["the inverse is taken over the whole document, not what is selectable",
   [["  sel = new Set(selectableIds(state.shapes).filter(id => !had.has(id)));",
     "  sel = new Set(state.shapes.map(s => s.id).filter(id => !had.has(id)));"]]],
  ["the inverse keeps what was already selected",
   [["  sel = new Set(selectableIds(state.shapes).filter(id => !had.has(id)));",
     "  sel = new Set(selectableIds(state.shapes).filter(id => had.has(id)));"]]],
  ["Select none leaves the connector selected",
   [['function selectNone(){ sel = new Set(); selConn = null; renderAll(); }',
     'function selectNone(){ sel = new Set(); renderAll(); }']]],

  /* ---- the three document-level toggles ---- */
  ["Lock All skips the shapes that are hidden",
   [["  const t = state.shapes.filter(s => !s.locked);",
     "  const t = state.shapes.filter(s => !s.locked && !s.hidden);"]]],
  ["Unlock All skips the shapes that are hidden",
   [["  const t = state.shapes.filter(s => s.locked);",
     "  const t = state.shapes.filter(s => s.locked && !s.hidden);"]]],
  ["Show All clears the locks too",
   [["  pushHistory(); for (const s of t) s.hidden = false; renderAll();",
     "  pushHistory(); for (const s of t) { s.hidden = false; s.locked = false; } renderAll();"]]],
  ["Lock All pushes an undo step even when there is nothing to lock",
   [['  if (!t.length){ toast("Everything is already locked"); return; }',
     '  if (!t.length){ pushHistory(); toast("Everything is already locked"); return; }']]],
  ["Show All pushes an undo step even when there is nothing to reveal",
   [['  if (!t.length){ toast("Everything is already visible"); return; }',
     '  if (!t.length){ pushHistory(); toast("Everything is already visible"); return; }']]],

  /* ---- paste ---- */
  ["the in-place flag is ignored, so every paste offsets",
   [["  let dx = opts.inPlace ? 0 : 30, dy = opts.inPlace ? 0 : 30;",
     "  let dx = 30, dy = 30;"]]],
  ["the in-place flag is inverted, so the ordinary paste stops offsetting",
   [["  let dx = opts.inPlace ? 0 : 30, dy = opts.inPlace ? 0 : 30;",
     "  let dx = opts.inPlace ? 30 : 0, dy = opts.inPlace ? 30 : 0;"]]],
  /* RE-ANCHORED in N+76. Both used to key on the single line
       `if (opts.behind) state.shapes.unshift(...made); else state.shapes.push(...made);`
     which the relative front/back work split into three. Left alone they came
     back SKIP, and a SKIP is not a pass. */
  ["Paste behind goes to the front like every other paste",
   [["  if (insertAt != null) state.shapes.splice(insertAt, 0, ...made);\n  else state.shapes.push(...made);",
     "  state.shapes.push(...made);"]]],
  ["every paste goes behind",
   [["  if (insertAt != null) state.shapes.splice(insertAt, 0, ...made);\n  else state.shapes.push(...made);",
     "  state.shapes.unshift(...made);"]]],

  /* ---- Paste in Front / Paste in Back, relative to the selection ---- */
  ["front and back stop reading the selection and use the whole stack",
   [["    if (idx.length) insertAt = opts.behind ? Math.min(...idx) : Math.max(...idx) + 1;\n    else insertAt = opts.behind ? 0 : state.shapes.length;",
     "    insertAt = opts.behind ? 0 : state.shapes.length;"]]],
  ["front takes the BOTTOM of the selection instead of the top",
   [["    if (idx.length) insertAt = opts.behind ? Math.min(...idx) : Math.max(...idx) + 1;",
     "    if (idx.length) insertAt = opts.behind ? Math.min(...idx) : Math.min(...idx) + 1;"]]],
  ["back takes the TOP of the selection instead of the bottom",
   [["    if (idx.length) insertAt = opts.behind ? Math.min(...idx) : Math.max(...idx) + 1;",
     "    if (idx.length) insertAt = opts.behind ? Math.max(...idx) : Math.max(...idx) + 1;"]]],
  ["front loses its +1 and lands BELOW the selection",
   [["    if (idx.length) insertAt = opts.behind ? Math.min(...idx) : Math.max(...idx) + 1;",
     "    if (idx.length) insertAt = opts.behind ? Math.min(...idx) : Math.max(...idx);"]]],
  ["both take whichever member of the selection was clicked first",
   [["    if (idx.length) insertAt = opts.behind ? Math.min(...idx) : Math.max(...idx) + 1;",
     "    if (idx.length) insertAt = opts.behind ? idx[0] : idx[0] + 1;"]]],
  ["Paste in Place starts following the selection too",
   [["  if (opts.front || opts.behind){", "  if (true){"]]],
  ["paste stops selecting what it pasted",
   [["  sel = new Set(fresh); selConn = null; renderAll();",
     "  selConn = null; renderAll();"]]],

  /* ---- reachability: a command nothing calls is not shipped ---- */
  ["Ctrl+Shift+A stops reaching Select none",
   [['  else if (meta && e.key.toLowerCase()==="a" && e.shiftKey){ selectNone(); e.preventDefault(); }\n',
     '']]],
  ["Ctrl+Shift+V stops asking for a paste in place",
   [['  else if (meta && e.key.toLowerCase()==="v" && e.shiftKey){ pasteClip(null, { inPlace: true }); e.preventDefault(); }\n',
     '']]],
  ["the menu stops offering Select inverse",
   [['      <button class="mi" data-cx="selinv">Select inverse</button>\n', '']]],
  ["the menu dispatcher loses its Paste behind case",
   [['    case "pastebehind": pasteClip(null, { inPlace: true, behind: true }); break;\n', '']]],
  ["Ctrl+Shift+F stops asking for a paste in front",
   [['  else if (meta && e.key.toLowerCase()==="f" && e.shiftKey){ pasteClip(null, { inPlace: true, front: true }); e.preventDefault(); }\n', '']]],
  ["Ctrl+Shift+B stops asking for a paste behind",
   [['  else if (meta && e.key.toLowerCase()==="b" && e.shiftKey){ pasteClip(null, { inPlace: true, behind: true }); e.preventDefault(); }\n', '']]],
  ["Ctrl+Shift+F pastes but lets the browser keep the key",
   [['pasteClip(null, { inPlace: true, front: true }); e.preventDefault(); }',
     'pasteClip(null, { inPlace: true, front: true }); }']]],
  ["the menu stops offering Paste in front",
   [['      <button class="mi" data-cx="pastefront" ${clipboard?"":"disabled"}>Paste in front <span class="hint">Ctrl+Shift+F</span></button>\n', '']]],
  ["Find drops its shift guard, so Ctrl+Shift+F is one reorder from opening it",
   [['  else if (meta && !e.shiftKey && e.key.toLowerCase()==="f"){ openFind(); e.preventDefault(); }',
     '  else if (meta && e.key.toLowerCase()==="f"){ openFind(); e.preventDefault(); }']]],
];

function run(name, reps){
  let out = proSrc;
  for (const [from, to] of reps){
    /* Rule 14: a non-unique anchor patches the FIRST match, which may be
       thousands of lines from the code the sabotage means to break. */
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const proPath = dir + "/pro.html";
  writeFileSync(proPath, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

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
requireGreenBaseline(SUITE, 14);

const canary = run(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code");

let caught = 0, skipped = 0;
for (const [name, reps] of S){
  const res = run(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++;
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === total && !skipped ? 0 : 1);

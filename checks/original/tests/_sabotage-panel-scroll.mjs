/* Sabotage sweep for panel-scroll.test.mjs — N+64.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcsc-");
const SUITE = "panel-scroll.test.mjs";

/* The reported jump, put back: the panel rebuilds and lands at the top. */
const CANARY = ["CANARY — renderFormat rebuilds without keeping its place",
  [['function renderFormat(){ keepPanelScroll(() => { renderFormatBody(); applyFloatPanels(); }); }',
    'function renderFormat(){ renderFormatBody(); applyFloatPanels(); }']]];

const S = [
  ["the offset is read AFTER the rebuild, when it is already zero",
   [['  const top = el.scrollTop || 0;\n  const out = rebuild();', '  const out = rebuild();\n  const top = el.scrollTop || 0;']]],
  ["the offset is restored BEFORE the rebuild wipes it",
   [['  const out = rebuild();\n  const max = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));\n  el.scrollTop = (el.scrollHeight == null || el.clientHeight == null) ? top : Math.min(top, max);\n  return out;',
     '  el.scrollTop = top;\n  const out = rebuild();\n  return out;']]],
  ["the panel is always sent back to the top",
   [['  el.scrollTop = (el.scrollHeight == null || el.clientHeight == null) ? top : Math.min(top, max);', '  el.scrollTop = 0;']]],
  ["a shortened panel is left past its own end",
   [['  el.scrollTop = (el.scrollHeight == null || el.clientHeight == null) ? top : Math.min(top, max);', '  el.scrollTop = top;']]],
  ["the clamp uses the whole height instead of the scrollable part",
   [['  const max = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));', '  const max = el.scrollHeight || 0;']]],
  /* Re-anchored in N+67: `letterFxUnavailableNote` was added between
     keepPanelScroll and renderFormat, so the adjacency this used for
     uniqueness broke and it went SKIP — which is not a pass (rule 38). Bound
     on the line ABOVE instead, which belongs to keepPanelScroll alone. */
  ["the rebuild's return value is swallowed",
   [['el.scrollTop = (el.scrollHeight == null || el.clientHeight == null) ? top : Math.min(top, max);\n  return out;',
     'el.scrollTop = (el.scrollHeight == null || el.clientHeight == null) ? top : Math.min(top, max);\n  return undefined;']]],
  ["a missing panel skips the rebuild entirely",
   [['  if (!el) return rebuild();', '  if (!el) return;']]],
  ["the rebuild runs twice",
   [['  const out = rebuild();\n  const max =', '  rebuild();\n  const out = rebuild();\n  const max =']]],
  ["renderFormat stops building the panel at all",
   [['function renderFormat(){ keepPanelScroll(() => { renderFormatBody(); applyFloatPanels(); }); }',
     'function renderFormat(){ keepPanelScroll(() => { applyFloatPanels(); }); }']]],
  ["the misleading comment comes back over the width-point handlers",
   [['  /* The number fields go through `wpEditStops`, which ends in `renderAll` —',
     '  /* The number fields do NOT call renderFormat: re-rendering the panel on\n     every keystroke would rebuild the input being typed into.\n     The number fields go through `wpEditStops`, which ends in `renderAll` —']]],
];

function run(name, reps){
  let out = proSrc;
  for (const [from, to] of reps){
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
requireGreenBaseline(SUITE, 6);

const canary = run(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [name, reps] of S){
  const res = run(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++; else survivors.push(name);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

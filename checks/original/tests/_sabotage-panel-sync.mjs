/* Sabotage sweep for panel-sync.test.mjs — N+61.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcps-");
const SUITE = "panel-sync.test.mjs";

/* The reported bug, put back: nothing but the source is ever written to. */
const CANARY = ["CANARY — the sync writes to nothing but the control you used",
  [["    if (el !== src){\n      if (el.type === \"checkbox\") el.checked = !!val;\n      else el.value = val;\n    }",
    "    if (false){\n      if (el.type === \"checkbox\") el.checked = !!val;\n      else el.value = val;\n    }"]]];

const S = [
  ["the source is written back to, so a number box eats the digit you typed",
   [["    if (el !== src){", "    if (true){"]]],
  ["a checkbox is given a value instead of a checked state",
   [['      if (el.type === "checkbox") el.checked = !!val;\n      else el.value = val;', '      el.value = val;']]],
  ["every control in the panel follows, not just the ones on this key",
   [['root.querySelectorAll(`[data-${attr}="${key}"]`)', 'root.querySelectorAll(`[data-${attr}]`)']]],
  ["the key is ignored and the attribute alone selects",
   [['root.querySelectorAll(`[data-${attr}="${key}"]`)', 'root.querySelectorAll(`[data-p="${key}"]`)']]],
  ["the readout is the NEXT sibling whatever it is — the original fault",
   [['    if (sib && sib.classList && sib.classList.contains("val")) sib.textContent = text;',
     '    if (sib) sib.textContent = text;']]],
  ["the readout never updates",
   [['    if (sib && sib.classList && sib.classList.contains("val")) sib.textContent = text;', '']]],
  ["the readout ignores the formatter, so opacity reads 0.4 rather than 40%",
   [['  const text = fmtVal ? fmtVal(val) : String(val);', '  const text = String(val);']]],
  ["a missing root throws instead of returning",
   [['  if (!root || !key) return;', '  if (!key) return;']]],
  ["the shape panel goes back to writing its sibling directly",
   [['      syncPanelControls(fmt, "p", k, val, inp, k === "opacity" ? v => Math.round(v*100)+"%" : null);',
     '      if (inp.type==="range" && inp.nextElementSibling) inp.nextElementSibling.textContent = k==="opacity"?Math.round(val*100)+"%":val;']]],
  ["the shape panel syncs the wrong key, so nothing matches",
   [['      syncPanelControls(fmt, "p", k, val, inp, k === "opacity"', '      syncPanelControls(fmt, "p", "strokeW", val, inp, k === "opacity"']]],
  ["the connector panel stops syncing",
   [['        syncPanelControls(fmt, "c", k, conn[k], inp, k === "opacity" ? v => Math.round(v*100)+"%" : null);', '']]],
  ["a SECOND paired row appears under a handler that does not sync",
   /* The "check all" claim, attacked directly: the scan must NAME it. */
   [['<div class="frow"><label>Rotation</label><input class="fnum" type="number" data-p="rot" value="${Math.round(s.rot)}"><span class="val">deg</span></div>',
     '<div class="frow"><label>Rotation</label><input type="range" min="0" max="360" data-c2="rot" value="${Math.round(s.rot)}"><input class="fnum" type="number" data-c2="rot" value="${Math.round(s.rot)}"><span class="val">deg</span></div>']]],
  ["a second range joins an opacity panel and steals its readout",
   [['      <div class="frow"><label>Opacity</label><input type="range" min="0.1" max="1" step="0.05" data-c2="opacity" value="${s.opacity}"><span class="val">${Math.round(s.opacity*100)}%</span></div>',
     '      <div class="frow"><label>Opacity</label><input type="range" min="0.1" max="1" step="0.05" data-c2="opacity" value="${s.opacity}"><span class="val">${Math.round(s.opacity*100)}%</span></div>\n      <div class="frow"><label>Weight</label><input type="range" min="1" max="9" data-c2="strokeW" value="${s.strokeW}"><span class="val">${s.strokeW}</span></div>']]],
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
requireGreenBaseline(SUITE, 9);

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

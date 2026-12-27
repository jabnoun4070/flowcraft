/* Sabotage sweep for export-menu.test.mjs.
 *
 * Rule 96 is the reason this file is worth its length: the last wrapper this
 * project wrote was source-grepped and three sabotages walked through it. A
 * dropdown is the same shape — handlers registered on elements, where "the
 * string is present" and "the branch runs" are different questions — so most
 * of what follows breaks behaviour the source still describes correctly.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const posterSrc = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcmenu-");
const SUITE = "export-menu.test.mjs";

const CANARY = ["CANARY — the trigger never opens the panel",
  [['    setOpen(true);', '    setOpen(false);']]];

const S = [
  /* ---- the markup ---- */
  ["the trigger loses the aria wiring a menu button needs",
   [['<button class="tbtn prim" id="exportBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="exportMenu"',
     '<button class="tbtn prim" id="exportBtn"']]],
  ["the preset dialog loses its button, so cloud-ui.js never wires it",
   [['  <button role="menuitem" id="fcExportBtn" aria-label="Export presets">⋯ Presets',
     '  <button role="menuitem" id="fcExportBtnX" aria-label="Export presets">⋯ Presets']]],
  ["the PDF item is left loose in the toolbar as well as in the menu",
   [['  <button class="tbtn prim" id="exportBtn"',
     '  <button class="tbtn" id="pdfBtn">PDF</button>\n  <button class="tbtn prim" id="exportBtn"']]],
  ["the panel starts visible and covers the canvas on load",
   [['  box-shadow:var(--shadow); padding:6px; min-width:252px; display:none}',
     '  box-shadow:var(--shadow); padding:6px; min-width:252px; display:block}']]],
  ["the panel has no open state, so it can never be shown",
   [['#exportMenu.open{display:block}', '#exportMenu.open{display:none}']]],
  /* The reason #appsMenuX is in that rule already. */
  ["the panel is not hidden in print, so a print taken with it open paints the menu",
   [['  #topbar,#side,#right,#credit,.toast,#appsMenuX,#exportMenu,#guides,dialog{display:none !important}',
     '  #topbar,#side,#right,#credit,.toast,#appsMenuX,#guides,dialog{display:none !important}']]],

  /* ---- the controller ---- */
  ["the panel toggles open but never closes on a second click",
   [['    if (m.classList.contains("open")){ close(false); return; }', '    ;']]],
  ["aria-expanded is set once in the markup and never updated",
   [['    b.setAttribute("aria-expanded", on ? "true" : "false");', '    ;']]],
  ["aria-expanded is inverted, so a screen reader is told the opposite",
   [['    b.setAttribute("aria-expanded", on ? "true" : "false");',
     '    b.setAttribute("aria-expanded", on ? "false" : "true");']]],
  ["the panel is never positioned and opens wherever the stylesheet left it",
   [['    m.style.top = (r.bottom + 6) + "px";', '    ;']]],
  ["choosing an item leaves the panel open over the canvas",
   [['  m.addEventListener("click", e => { if (e.target.closest("button")) close(false); }, true);', '  ;']]],
  /* The one that only a RUN test can see: the listener is still there, still
     closes, and still reads correctly in the source — it just runs too late,
     after window.print() has already painted the page. */
  ["the item close moves to the bubble phase, so Print paints the open menu",
   [['  m.addEventListener("click", e => { if (e.target.closest("button")) close(false); }, true);',
     '  m.addEventListener("click", e => { if (e.target.closest("button")) close(false); }, false);']]],
  ["a click outside no longer dismisses the panel",
   [['  document.addEventListener("pointerdown", e => { if (!m.contains(e.target) && e.target !== b) close(false); });', '  ;']]],
  ["clicking inside the panel is treated as clicking outside it",
   [['  document.addEventListener("pointerdown", e => { if (!m.contains(e.target) && e.target !== b) close(false); });',
     '  document.addEventListener("pointerdown", e => { close(false); });']]],
  ["Escape does not close the panel",
   [['    if (e.key === "Escape" && m.classList.contains("open")) close(true);', '    ;']]],
  ["Escape closes without returning focus, stranding a keyboard user",
   [['    if (e.key === "Escape" && m.classList.contains("open")) close(true);',
     '    if (e.key === "Escape" && m.classList.contains("open")) close(false);']]],
  ["Escape steals focus even when the panel is already closed",
   [['    if (e.key === "Escape" && m.classList.contains("open")) close(true);',
     '    if (e.key === "Escape") close(true);']]],
  /* Rule 97 — "not applicable" is a third outcome. */
  ["the controller throws on a page without the panel, killing every later handler",
   [['  if (!b || !m) return;', '  ;']]],
];

function run(name, reps){
  let out = posterSrc;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const posterPath = dir + "/poster.html";
  writeFileSync(posterPath, out);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_POSTER: posterPath }, encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 180000 }); }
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
if (process.argv.includes("--validate")){
  let bad = 0;
  for (const [name, reps] of [CANARY, ...S])
    for (const [from] of reps){
      const n = posterSrc.split(from).length - 1;
      if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0, 110))}`); }
    }
  console.log(bad ? `\n${bad} anchors do not match the source` : "all anchors match the source exactly once");
  process.exit(bad ? 1 : 0);
}
requireGreenBaseline(SUITE, 10);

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
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} SKIPPED — a skip is not a pass)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

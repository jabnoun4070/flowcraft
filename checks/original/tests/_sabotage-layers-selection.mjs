/* Sabotage sweep for layers-selection.test.mjs — N+65.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fclyr-");
const SUITE = "layers-selection.test.mjs";

/* The reported fault, put straight back: the click branch stops refreshing
   the panel. */
const CANARY = ["CANARY — the click branch drops renderLayers again",
  [['    renderOverlay(); renderFormat(); renderLayers(); return;',
    '    renderOverlay(); renderFormat(); return;']]];

const S = [
  ["the text editor's open drops it too",
   [['  sel.clear(); sel.add(s.id); renderOverlay(); renderLayers();   // same omission as the click branch',
     '  sel.clear(); sel.add(s.id); renderOverlay();']]],

  /* --- the mechanism the fault was WRONGLY blamed on --- */
  ["the re-class path stops classing anything",
   [['      el.classList.toggle("sel", on);', '      el.classList.toggle("sel", false);']]],
  ["the re-class path classes every row instead of the selected ones",
   [['      el.classList.toggle("sel", on);', '      el.classList.toggle("sel", true);']]],
  ["the re-class path reads the row list backwards",
   [['    rows.forEach((r, i) => {\n      const el = host.children[i];',
     '    rows.forEach((r, i) => {\n      const el = host.children[rows.length - 1 - i];']]],
  ["the rebuild classes the row above the selected one",
   [['    return `<div class="lrow${sel.has(s.id) ? " sel" : ""}${s.hidden ? " hid" : ""}" data-lrow="${s.id}"${pad}>`',
     '    return `<div class="lrow${sel.has(s.id + 1) ? " sel" : ""}${s.hidden ? " hid" : ""}" data-lrow="${s.id}"${pad}>`']]],
  ["the signature starts including the selection, so every click rebuilds the panel",
   [[': `s:${r.shape.id}:${r.depth}:${layerLabel(r.shape)}:${r.shape.hidden ? 1 : 0}:${r.shape.locked ? 1 : 0}:${layerSwatch(r.shape)}`',
     ': `s:${r.shape.id}:${r.depth}:${layerLabel(r.shape)}:${r.shape.hidden ? 1 : 0}:${r.shape.locked ? 1 : 0}:${layerSwatch(r.shape)}:${sel.has(r.shape.id)?1:0}`']]],
  ["the fast path is taken even when the rows have changed",
   [['  if (sig === layersSig && host.children.length === rows.length){',
     '  if (host.children.length === rows.length){']]],

  /* --- the swatch, which is a DIFFERENT question and is pinned separately --- */
  ["a stroke-only shape stops borrowing its stroke for the swatch",
   [['  const paint = (s.fill && s.fill !== "none") ? s.fill\n              : (s.stroke && s.stroke !== "none") ? s.stroke : null;',
     '  const paint = (s.fill && s.fill !== "none") ? s.fill : null;']]],
  ["an unpainted shape is given a colour it does not have",
   [['  return paint ? `background:${escXml(paint)}` : "background:transparent";',
     '  return `background:${escXml(paint || "#888888")}`;']]],
  ["the swatch loses the border that tells it apart from a group row",
   [['.lrow .lswatch{ width:12px; height:12px; border-radius:3px; border:1px solid var(--line);',
     '.lrow .lswatch{ width:12px; height:12px; border-radius:3px;']]],
  ["a group row grows a swatch, so the two causes stop being distinguishable",
   [['      return `<div class="lrow${allSel ? " sel" : ""}${allHidden ? " hid" : ""}" data-lgroup="${escXml(r.gid)}"${pad}>`\n        + `<span class="gexp"',
     '      return `<div class="lrow${allSel ? " sel" : ""}${allHidden ? " hid" : ""}" data-lgroup="${escXml(r.gid)}"${pad}>`\n        + `<span class="lswatch" style="background:#999"></span>`\n        + `<span class="gexp"']]],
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
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 120000 });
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

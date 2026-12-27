/* Sabotage sweep for lettering-note.test.mjs — N+67.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fclfx-");
const SUITE = "lettering-note.test.mjs";

/* The reported state, put straight back: the section vanishes without a word. */
const CANARY = ["CANARY — the section goes back to saying nothing at all",
  [['  else html += letterFxUnavailableNote(shapes);', '  ;']]];

const S = [
  /* Anchored on the RETURN, not on the heading alone: the same heading opens
     the live section a few hundred lines above, so the bare string matched
     twice and both of these went SKIP — which is not a pass (rule 38). */
  ["the note loses its heading, so it is not where it was looked for",
   [['  return `<div class="fsec"><h4>Lettering effect</h4>', '  return `<div class="fsec"><h4>Text notes</h4>']]],
  ["the note stops being a panel section",
   [['  return `<div class="fsec"><h4>Lettering effect</h4>', '  return `<div><h4>Lettering effect</h4>']]],
  ["a live control is put back, which is the wrong fix wearing a disguise",
   [['    <div class="frow"><span class="val" style="text-align:left;min-width:0;flex:1">Lettering effects apply to',
     '    <div class="frow"><select class="fsel" data-lfx="style"><option>None</option></select></div>\n    <div class="frow"><span class="val" style="text-align:left;min-width:0;flex:1">Lettering effects apply to']]],
  ["the note fires on every shape, label or not",
   [['  if (!list.some(sh => sh && String(sh.text || "").trim())) return "";', '  ;']]],
  ["whitespace counts as a label, so a blank box gets the note",
   [['  if (!list.some(sh => sh && String(sh.text || "").trim())) return "";',
     '  if (!list.some(sh => sh && (sh.text || "") !== "")) return "";']]],
  ["a missing selection is no longer survivable",
   [['  const list = shapes || [];', '  const list = shapes;']]],
  ["the note stops naming what lettering applies to",
   [['Lettering effects apply to a <b>text object</b>, not to a label written inside a shape.',
     'Lettering effects are not available here.']]],
  ["the note stops naming a way across",
   [['    <div class="frow"><span class="val" style="text-align:left;min-width:0;flex:1">To use one: <b>double-click empty canvas</b> (or right-click &rarr; <b>Add text here</b>) for a text object, type the words there, drag it over this shape, then select both and press <b>Ctrl+G</b> so they move together.</span></div>\n',
     '']]],
  ["the note offers a route this build does not have",
   [['<b>double-click empty canvas</b> (or right-click &rarr; <b>Add text here</b>)',
     '<b>double-click empty canvas</b> (or press <b>Ctrl+Shift+T</b>)']]],
  ["the note's markup is left unbalanced, taking every section under it with it",
   [['    <div class="frow"><span class="val" style="text-align:left;min-width:0;flex:1">Lettering effects apply to a <b>text object</b>',
     '    <div class="frow"><div><span class="val" style="text-align:left;min-width:0;flex:1">Lettering effects apply to a <b>text object</b>']]],
  ["the note escapes the LIVE section instead of following it",
   [['  else html += letterFxUnavailableNote(shapes);', '  html += letterFxUnavailableNote(shapes);']]],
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
requireGreenBaseline(SUITE, 8);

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

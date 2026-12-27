/* Sabotage sweep for clipboard-ui-text.test.mjs — N+67.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcclip-");
const SUITE = "clipboard-ui-text.test.mjs";

/* The reported fault, put straight back: Ctrl+C takes the shapes regardless. */
const CANARY = ["CANARY — Ctrl+C stops asking whether words are highlighted",
  [['  else if (meta && e.key.toLowerCase()==="c"){ if (uiTextSelected()) return; copySel(); e.preventDefault(); }',
    '  else if (meta && e.key.toLowerCase()==="c"){ copySel(); e.preventDefault(); }']]];

const S = [
  ["Ctrl+X stops asking, so a stray highlight costs you the shapes",
   [['  else if (meta && e.key.toLowerCase()==="x"){ if (uiTextSelected()) return; cutSel(); e.preventDefault(); }',
     '  else if (meta && e.key.toLowerCase()==="x"){ cutSel(); e.preventDefault(); }']]],
  ["the guard returns the wrong way round",
   [['    return !(svg && svg.contains && svg.contains(el));',
     '    return !!(svg && svg.contains && svg.contains(el));']]],
  /* The `s.isCollapsed` test that used to sit beside the trim was DELETED in
     N+67 rather than left untestable: the two cannot disagree, since a
     collapsed selection stringifies to "" (rule 42). What replaces it is the
     null check, which can. */
  ["a missing selection object is treated as highlighted text",
   [['    if (!s) return false;', '    if (!s) return true;']]],
  ["whitespace counts as text worth copying",
   [['    if (!String(s).trim()) return false;', '    if (false) return false;']]],
  ["a selection inside the CANVAS disarms the shape copy too",
   [['    return !(svg && svg.contains && svg.contains(el));', '    return true;']]],
  ["a selection with no anchor node is treated as UI text",
   [['    if (!el) return false;', '    if (!el) return true;']]],
  ["the guard stops taking an injected selection, so nothing can test it",
   [['    const g = getSel || (typeof window !== "undefined" && window.getSelection',
     '    const g = (typeof window !== "undefined" && window.getSelection']]],
  ["a throw inside the guard stops being swallowed",
   [['  } catch (e){ return false; }\n}\n\nfunction copySel(){',
     '  } finally { }\n}\n\nfunction copySel(){']]],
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

/* Sabotage sweep for the P1 audit — flowcraft-pro.html and flowcraft-starters.js.
 *
 * Three suites, because the audit found three things and they do not share a
 * subject:
 *
 *   pro-mermaid-roundtrip.test.mjs   the Mermaid export/import lap (rule 133)
 *   pro-sheet-formulas.test.mjs      the table's formula engine (rule 108)
 *   pro-starters.test.mjs            the starter gallery wiring (rules 143, 144)
 *
 * Two of the three are COVERAGE suites (rule 109): most of their assertions
 * pass against the code as found, so this sweep is their entire evidence.
 *
 * Every entry names its file AND its suite. Rule 123 requires a canary per
 * FILE, because a sweep that silently stopped writing the second file would
 * report every sabotage aimed at it as SURVIVED. Running more than one suite
 * needs the same treatment one axis over: a canary per SUITE, or an entry
 * routed to a suite that is not really being run reads as a hole in the tests
 * rather than as a broken rig (rule 165). Both kinds are below — three suite
 * canaries, and the starters entries reach the second file.
 *
 * Anchors in _sabotage-pro-audit.json, generated and validated by
 * _mkanchors-pro-audit.mjs, which refuses to write if any anchor occurs other
 * than exactly once (rule 100). Re-run it after ANY edit to either file and
 * after any code MOVE (rules 41, 149).
 *
 *   node _sabotage-pro-audit.mjs --validate   check anchors, run nothing
 *   node _sabotage-pro-audit.mjs              the sweep
 *   node _sabotage-pro-audit.mjs --only=sheet run one suite's entries
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const SRC = {
  pro:      readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8"),
  starters: readFileSync(new URL("../flowcraft-starters.js", import.meta.url), "utf8"),
};
const { canaries, sabotages } =
  JSON.parse(readFileSync(new URL("./_sabotage-pro-audit.json", import.meta.url), "utf8"));
const dir = mkdtempSync(tmpdir() + "/fcpro-");

function run(name, reps, file, suite) {
  const which = file || "pro";
  let out = SRC[which];
  for (const [from, to] of reps) {
    const n = out.split(from).length - 1;
    if (n === 0) { console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1) { console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  /* Both paths are always passed and the file NOT being sabotaged is written
     verbatim rather than left to default to the repo copy — which works right
     up until one sabotage needs both at once (rule 123). */
  const proPath = dir + "/pro.html", stPath = dir + "/starters.js";
  writeFileSync(proPath, which === "pro" ? out : SRC.pro);
  writeFileSync(stPath, which === "starters" ? out : SRC.starters);
  try {
    const r = execFileSync("node", [suite],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_STARTERS: stPath },
        encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

function requireGreenBaseline(suite, minAssertions) {
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 180000 }); }
  catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
  if (!/ 0 failed$/.test(r.trim().split("\n").pop())) {
    console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
  }
  const n = +(/(\d+) passed/.exec(r) || [0, 0])[1];
  if (n < minAssertions) {
    console.error(`WRONG SUITE — ${suite} ran ${n} assertions, expected at least ${minAssertions}.`);
    process.exit(2);
  }
  console.log(`baseline green — ${suite}, ${n} assertions`);
}

if (process.argv.includes("--validate")) {
  let bad = 0;
  for (const [name, reps, file] of [...canaries, ...sabotages]) {
    const src = SRC[file || "pro"];
    for (const [from] of reps) {
      const n = src.split(from).length - 1;
      if (n !== 1) { bad++; console.log(`occurs ${n}x in ${file || "pro"} — ${name}\n    ${JSON.stringify(from.slice(0, 110))}`); }
    }
  }
  console.log(bad ? `\n${bad} anchors do not match the source` : "all anchors match the source exactly once");
  process.exit(bad ? 1 : 0);
}

const only = (process.argv.find(x => x.startsWith("--only=")) || "").slice(7);
const wanted = e => !only || e[3].includes(only);

const MINS = { "pro-mermaid-roundtrip.test.mjs": 15, "pro-sheet-formulas.test.mjs": 20, "pro-starters.test.mjs": 10 };
const suites = [...new Set(sabotages.filter(wanted).map(e => e[3]))];
for (const s of suites) requireGreenBaseline(s, MINS[s] || 5);

/* A canary per suite, run before that suite's entries. */
for (const [name, reps, file, suite] of canaries) {
  if (!suites.includes(suite)) continue;
  const c = run(name, reps, file, suite);
  if (!c || !c.red) {
    console.error(`CANARY SURVIVED (${suite}) — sabotages are not reaching that suite.`);
    process.exit(3);
  }
  console.log(`canary ok — ${suite} |`, c.why);
}

let caught = 0, skipped = 0;
const survivors = [];
for (const [name, reps, file, suite] of sabotages.filter(wanted)) {
  const res = run(name, reps, file, suite);
  if (!res) { skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", `[${file || "pro"}/${suite.replace("pro-", "").replace(".test.mjs", "")}]`, name, "|", res.why);
  if (res.red) caught++; else survivors.push(`[${file || "pro"}/${suite}] ${name}`);
}
const total = sabotages.filter(wanted).length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} SKIPPED — a skip is not a pass)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));

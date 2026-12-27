/* Generate _sabotage-data-view.json.
 *
 * This sweep predates rule 100: its anchors were hand-maintained in the JSON,
 * with nothing checking that each still matched the source exactly once. A
 * stale anchor there reports as SKIP, and a skip reads like a suite that is
 * merely quiet. The existing entries are carried through unchanged and now
 * VALIDATED alongside the new ones; new entries are written here as ordinary
 * strings so they never have to be hand-escaped.
 *
 *   node _mkanchors-data-view.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
const OUT = new URL("./_sabotage-data-view.json", import.meta.url);
const SRC = readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8");
const existing = JSON.parse(readFileSync(OUT, "utf8"));

/* New in D14 — the filter-operator prompt, reported from the walkthrough. */
const added = [
  ["a value typed with the operator is thrown away, so the prompt asks twice",
    [['  const m = raw.match(/^(<>|>=|<=|==|!=|=|>|<)\\s*(.*)$/)', '  const m = raw.match(/^(<>|>=|<=|==|!=|=|>|<)()$/)']]],
  ["the operator is not lowercased, so CONTAINS is refused",
    [["  const head = m[1].toLowerCase(), rest = m[2].trim();", "  const head = m[1], rest = m[2].trim();"]]],
  ["= and != stop being understood",
    [['  const ALIAS = { "=":"equals", "==":"equals", "!=":"notequals", "<>":"notequals" };', "  const ALIAS = {};"]]],
  [">= is silently mapped onto >, applying a comparison rowMatches never implements",
    [['  if (head === ">=" || head === "<=")\n    return { error: `“${head}” is not supported — use ${head[0]} , or “between” for a range.` };',
      '  if (head === ">=" || head === "<=") return { op: head[0], val: rest };']]],
  ["a refusal stops naming what the person typed",
    [["    return { error: `Couldn't read an operator from “${raw}”. Try one of: ${VALID.join(\", \")}.` };",
      '    return { error: "Unknown operator" };']]],
  ["an operator outside what rowMatches implements is accepted",
    [["  if (!VALID.includes(op))", "  if (false)"]]],
  ["the prompt ignores the parse result and takes the raw text",
    [["  const r = parseFilterOp(op);\n  if (r.error){ toast(r.error); return; }\n  const o = r.op;",
      "  const r = parseFilterOp(op);\n  const o = op.trim().toLowerCase();"]]],
];

/* The generator reads its own output, so the new entries must be excluded from
   the carried set or a second run appends them again — the count went 34, then
   41, and the anchor check still passed because it counts occurrences in the
   SOURCE, not duplicates in the list. Keyed by label, which is unique. */
const names = new Set(added.map(e => e[0]));
const carried = existing.sabotages.filter(e => !names.has(e[0]));
const all = [...carried, ...added];
let bad = 0;
for (const [name, reps] of [existing.canary, ...all])
  for (const [from] of reps){
    const n = SRC.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0,110))}`); }
  }
if (bad){ console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once.`); process.exit(1); }
console.log(`all ${1 + all.length} entries anchor exactly once (${carried.length} carried, ${added.length} new)`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary: existing.canary, sabotages: all }, null, 1) + "\n");
console.log(`wrote _sabotage-data-view.json — ${all.length} sabotages`);

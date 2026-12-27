/* Generate _sabotage-schema-roundtrip.json from the source.
 *
 * Rule 100: anchors live here as ordinary JavaScript strings, this script
 * COUNTS each one in the source, and it REFUSES to write if any occurs other
 * than exactly once. Re-run after ANY edit to flowcraft-schema.html (rule 41).
 *
 * One file, unlike Data's sweeps — every call site of the round trip lives in
 * flowcraft-schema.html.
 *
 *   node _mkanchors-schema-roundtrip.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
const OUT = new URL("./_sabotage-schema-roundtrip.json", import.meta.url);
const SRC = readFileSync(new URL("../flowcraft-schema.html", import.meta.url), "utf8");

const canary = ["CANARY — genSQL emits nothing at all",
  [["function genSQL(dialect){", "function genSQL(dialect){ if (1) return \"\";"]]];

const sabotages = [
  /* ---- the type vocabulary ---- */
  ["types stop being lowercased, so the serial guard misses after an import",
    [["const normType = t => String(t || \"\").trim().toLowerCase().replace(/\\s+/g, \" \")",
      "const normType = t => String(t || \"\").trim().replace(/\\s+/g, \" \")"]]],
  ["imported types are not normalised at all",
    [["      let type = normType(cm2[2]);", "      let type = cm2[2].trim();"]]],
  ["MySQL's auto-increment is not recovered, so a serial comes back as a plain int",
    [["      if (/\\bauto_increment\\b/i.test(p)) type = \"serial\";", ""]]],
  ["the serial guard compares against the raw type again",
    [["      if (f.nn && !f.pk && normType(f.t)!==\"serial\") l += \" NOT NULL\";",
      "      if (f.nn && !f.pk && f.t!==\"serial\") l += \" NOT NULL\";"]]],

  /* ---- the capture defect this wave exists for ---- */
  ["the column regex swallows the NOT of NOT NULL again",
    [["      const cm2 = p.match(/^([`\"\\[\\]\\w]+)\\s+([\\w]+(?:\\s*\\([^)]*\\))?(?:\\s+(?!not\\b|null\\b|primary\\b|unique\\b|references\\b|default\\b|check\\b|constraint\\b|auto_increment\\b|generated\\b|collate\\b|comment\\b)\\w+)?)/i);",
      "      const cm2 = p.match(/^([`\"\\[\\]\\w]+)\\s+([\\w]+(?:\\s*\\([^)]*\\))?(?:\\s+\\w+)?)/i);"]]],
  ["the regex stops taking a second word at all, so two-word types are truncated",
    [["(?:\\s+(?!not\\b|null\\b|primary\\b|unique\\b|references\\b|default\\b|check\\b|constraint\\b|auto_increment\\b|generated\\b|collate\\b|comment\\b)\\w+)?)/i);",
      ")/i);"]]],

  /* ---- nullability and uniqueness across the trip ---- */
  ["NOT NULL is emitted on primary keys again, which breaks SQLite idempotence",
    [["      if (f.nn && !f.pk && normType(f.t)!==\"serial\") l += \" NOT NULL\";",
      "      if (f.nn && normType(f.t)!==\"serial\") l += \" NOT NULL\";"]]],
  ["an imported column loses its NOT NULL",
    [["      if (/\\bnot\\s+null\\b/i.test(p)) f.nn = true;", ""]]],
  ["an imported column loses its UNIQUE",
    [["      if (/\\bunique\\b/i.test(p)) f.uq = true;", ""]]],
  ["UNIQUE is not emitted",
    [["      if (f.uq) l += \" UNIQUE\";", ""]]],

  /* ---- dependency ordering ---- */
  ["CREATE TABLE goes back to canvas order",
    [["  const { order, deferred } = tableOrder();", "  const { deferred } = tableOrder(); const order = doc.tables;"]]],
  ["the order is computed and then ignored for the relationships",
    [["  for (const t of order){", "  for (const t of doc.tables){"]]],
  ["a table is emitted before the ones it depends on",
    [["        done.add(t.id); order.push(t); moved = true;", "        done.add(t.id); order.unshift(t); moved = true;"]]],
  ["a self-reference is treated as a dependency, so the table can never be emitted",
    [["  const edges = doc.rels.filter(r => r.from.table !== r.to.table", "  const edges = doc.rels.filter(r => true"]]],
  ["the dependency direction is inverted",
    [["  for (const r of edges) needs.get(r.from.table).add(r.to.table);",
      "  for (const r of edges) needs.get(r.to.table).add(r.from.table);"]]],
  ["a table whose dependencies are unmet is emitted anyway",
    [["      if ([...needs.get(t.id)].every(d => done.has(d))){", "      if (true){"]]],

  /* ---- cycles ---- */
  ["a cycle's closing constraint is emitted inline, where it cannot run",
    [["      if (deferred.has(R.id)) alters.push(dialect===\"sqlite\"", "      if (false) alters.push(dialect===\"sqlite\""]]],
  ["nothing is ever deferred, so a cycle is silently mis-ordered",
    [["    for (const r of edges) if (!deferredSafe(r, order)) deferred.add(r.id);", ""]]],
  ["the deferred statements are never appended",
    [["  if (alters.length) out += alters.join(\"\\n\") + \"\\n\\n\";", ""]]],
  ["the deferred statements are emitted before the tables exist",
    [["  if (alters.length) out += alters.join(\"\\n\") + \"\\n\\n\";\n  return out;",
      "  if (alters.length) out = alters.join(\"\\n\") + \"\\n\\n\" + out;\n  return out;"]]],
  ["SQLite is handed an ALTER it cannot run instead of a stated refusal",
    [["      if (deferred.has(R.id)) alters.push(dialect===\"sqlite\"\n        ? `-- unsupported: SQLite cannot ADD a FOREIGN KEY after CREATE, so ${t.name}.${ff.n} -> ${tt.name}.${tf.n} is not enforced`\n        : ",
      "      if (deferred.has(R.id)) alters.push(false\n        ? `-- unsupported: SQLite cannot ADD a FOREIGN KEY after CREATE, so ${t.name}.${ff.n} -> ${tt.name}.${tf.n} is not enforced`\n        : "]]],
  ["deferred foreign keys are not read back, so a cyclic schema loses an edge per import",
    [["  for (const m of sql.matchAll(/alter\\s+table\\s+", "  for (const m of \"\".matchAll(/alter\\s+table\\s+"]]],

  /* ---- the rest of the trip ---- */
  /* ---- reachability (S4) ---- */
  ["the import control is removed from the SQL dialog again",
    [['<button class="stbtn" id="importSql">Import SQL…</button><span style="flex:1"></span>', '']]],
  ["the import control is wired to nothing",
    [['$("#importSql").onclick = ()=>{ if (window.fcOpenSQLImport){ $("#sqlDlg").close(); window.fcOpenSQLImport(); } else toast("SQL import is unavailable — the schema module did not load."); };',
      '$("#importSql").onclick = ()=>{};']]],
  ["the import control is called unguarded, so a failed module load throws",
    [['if (window.fcOpenSQLImport){ $("#sqlDlg").close(); window.fcOpenSQLImport(); } else toast("SQL import is unavailable — the schema module did not load.");',
      '$("#sqlDlg").close(); window.fcOpenSQLImport();']]],

  ["the primary key is not emitted",
    [["    if (pks.length) lines.push(`  PRIMARY KEY (${pks.join(\", \")})`);", ""]]],
  ["inline foreign keys are not emitted",
    [["      else lines.push(`  FOREIGN KEY (${q(ff.n)}) REFERENCES ${q(tt.name)} (${q(tf.n)})`);", ""]]],
];

let bad = 0;
for (const [name, reps] of [canary, ...sabotages])
  for (const [from] of reps){
    const n = SRC.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0,120))}`); }
  }
if (bad){ console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once.`); process.exit(1); }
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote _sabotage-schema-roundtrip.json — ${sabotages.length} sabotages`);

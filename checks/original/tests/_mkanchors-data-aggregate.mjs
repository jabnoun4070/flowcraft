/* Generate _sabotage-data-aggregate.json from the source.
 *
 * Rule 100: a sabotage anchor is source text quoted inside source text, and
 * hand-escaping it goes wrong in BOTH directions — silently, as SKIPs. The
 * anchors live here as ordinary JavaScript strings, this script COUNTS each one
 * in its source file, and it REFUSES to write if any occurs other than exactly
 * once.
 *
 * This sweep is the first in the repo that patches TWO files. Wave 4 item 1 is
 * one feature with five call sites — the recorder and `runSpec` in
 * flowcraft-data.html, and three emitters in flowcraft-dataml.js — and rule 15
 * says to sabotage each separately, because a fix applied to one is not applied
 * to the others. Each entry therefore names the file it patches; the default is
 * "data". Nothing in this repo could sabotage flowcraft-dataml.js before, so
 * the emitters, planPipeline, parsePipeline and exportPipeline had never been
 * swept at all.
 *
 *   node _mkanchors-data-aggregate.mjs          check and write
 *   node _mkanchors-data-aggregate.mjs --check  check only, write nothing
 *
 * Re-run after ANY edit to either file (rule 41).
 */
import { readFileSync, writeFileSync } from "node:fs";

const OUT = new URL("./_sabotage-data-aggregate.json", import.meta.url);
const SRC = {
  data: readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8"),
  ml:   readFileSync(new URL("../flowcraft-dataml.js", import.meta.url), "utf8"),
};

/* CANARY (rule 36): one sabotage that MUST be caught, run before the others. */
const canary = ["CANARY — the aggregate returns the table unchanged",
  [["function aggregateDataset(keyIdx, aggs, sizeAs){",
    "function aggregateDataset(keyIdx, aggs, sizeAs){ if (1) return ds.rows.length;"]], "data"];

/* Each entry: [label, [[from, to], …], file]. A sabotage tests what it
   CHANGES, not what its label says (rule 17), so the labels are written from
   the diff. */
const sabotages = [

  /* ---- 1. the operation ---- */
  ["the output is left in first-seen order instead of sorted by key",
    [["  groups.sort((x, y) => {\n    if (keyIsNum){", "  if (0) groups.sort((x, y) => {\n    if (keyIsNum){"]]],
  ["a numeric key is sorted lexicographically, so 10 comes before 2",
    [["  const keyIsNum = colType(keyIdx) === \"num\";", "  const keyIsNum = false;"]]],
  ["the aggregate reads the filtered view rather than the whole table",
    [["  const groups = groupRows(ds.rows.map((_, i) => i), keyIdx,",
      "  const groups = groupRows(viewIdx(), keyIdx,"]]],
  ["the group size column is dropped from the header but kept in the rows",
    [["  ds.columns = [keyName, ...(sizeAs ? [sizeAs] : []), ...aggs.map(x => x.as)];",
      "  ds.columns = [keyName, ...aggs.map(x => x.as)];"]]],
  ["an aggregate with nothing usable in it reports 0 rather than missing",
    [["  ds.rows = groups.map(g => [g.key, ...g.values.map(v => v == null ? \"\" : String(v))]);",
      "  ds.rows = groups.map(g => [g.key, ...g.values.map(v => String(v == null ? 0 : v))]);"]]],
  ["the group size is requested as an aggregate over column 0 instead of a count",
    [["    sizeAs ? [{ col: -1, kind: \"count\" }, ...specs] : specs);",
      "    sizeAs ? [{ col: 0, kind: \"count\" }, ...specs] : specs);"]]],
  ["every aggregate is computed over the first aggregate's column",
    [["  const specs = aggs.map(x => ({ col: x.idx, kind: x.kind }));",
      "  const specs = aggs.map(x => ({ col: aggs[0].idx, kind: x.kind }));"]]],
  ["every aggregate is computed with the first aggregate's function",
    [["  const specs = aggs.map(x => ({ col: x.idx, kind: x.kind }));",
      "  const specs = aggs.map(x => ({ col: x.idx, kind: aggs[0].kind }));"]]],

  /* ---- 2. the state that holds stale column indices ---- */
  ["filters survive a column change, so a filter on index 3 now means something else",
    [["  filters = []; searchQ = \"\"; sortCol = -1; sortDir = 1; page = 0;",
      "  searchQ = \"\"; sortCol = -1; sortDir = 1; page = 0;"]]],
  ["the sort column and page survive a column change",
    [["  filters = []; searchQ = \"\"; sortCol = -1; sortDir = 1; page = 0;",
      "  filters = []; searchQ = \"\";"]]],
  ["the plot config survives, so the chart plots a column the user did not choose",
    [["  plotCfg = null;\n  invalidate();\n  return groups.length;",
      "  invalidate();\n  return groups.length;"]]],
  ["a forced column type carries over to whatever is now at that index",
    [["  colTypes = []; retype();", "  retype();"]]],

  /* ---- 3. naming ---- */
  ["a generated name that collides is silently reused rather than suffixed",
    [["  if (taken.includes(n)){\n    let i = 2;\n    while (taken.includes(`${n}_${i}`)) i++;\n    n = `${n}_${i}`;\n  }",
      ""]]],
  ["the key column is not reserved, so an aggregate can take its name",
    [["  const taken = [String(keyName)];", "  const taken = [];"]]],
  ["the size column is named before the key is reserved",
    [["  const sizeAs = size ? uniqueColName(\"n\", taken) : null;",
      "  const sizeAs = size ? \"n\" : null;"]]],
  ["column names stop being sanitised into identifiers",
    [["  let n = String(base).replace(/\\s+/g, \"_\").replace(/[^\\w.]/g, \"\") || \"col\";",
      "  let n = String(base) || \"col\";"]]],
  ["the aggregate name is built from the column alone, so two kinds collide",
    [["  return { sizeAs, as: aggs.map(x => uniqueColName(`${x.kind}_${x.col}`, taken)) };",
      "  return { sizeAs, as: aggs.map(x => uniqueColName(`${x.col}`, taken)) };"]]],

  /* ---- 4. the recorder (call site 1 of 5) ----
     Re-anchored once the handler moved out of the inline `onclick` into
     `opAggregate`, which is what made the recorder reachable from Node at all.
     The generator REFUSED TO WRITE on the first run afterwards and was right
     to: all five had shifted by two spaces (rules 100, 41). */
  ["the recorded spec carries no output column names, so the replay must invent them",
    [["  }, { op:\"aggregate\", col:keyName, keyType: colType(ki), size: size, sizeAs:nm.sizeAs,\n       aggs: chosen.map((x,j)=>({ col:ds.columns[x.idx], kind:x.kind, as:nm.as[j] })) });",
      "  }, { op:\"aggregate\", col:keyName, keyType: colType(ki), size: size, sizeAs:nm.sizeAs,\n       aggs: chosen.map((x)=>({ col:ds.columns[x.idx], kind:x.kind })) });"]]],
  ["the recorded spec forgets whether the group size was included",
    [["  }, { op:\"aggregate\", col:keyName, keyType: colType(ki), size: size, sizeAs:nm.sizeAs,",
      "  }, { op:\"aggregate\", col:keyName, keyType: colType(ki), sizeAs:nm.sizeAs,"]]],
  ["nothing records the operation at all, so it cannot be reproduced",
    [["  }, { op:\"aggregate\", col:keyName, keyType: colType(ki), size: size, sizeAs:nm.sizeAs,\n       aggs: chosen.map((x,j)=>({ col:ds.columns[x.idx], kind:x.kind, as:nm.as[j] })) });",
      "  });"]]],
  ["the UI entry point no longer reaches the recorder",
    [["  $(\"#opAggregate\").onclick = opAggregate;", "  $(\"#opAggregate\").onclick = ()=>{};"]]],
  ["the app computes the output names but stores different ones on the spec",
    [["  const resolved = chosen.map((x,j)=>({ idx:x.idx, kind:x.kind, as:nm.as[j] }));",
      "  const resolved = chosen.map((x,j)=>({ idx:x.idx, kind:x.kind, as:nm.as[j]+\"_x\" }));"]]],
  ["the recorder aggregates nothing rather than refusing",
    [["  if (!size && !chosen.length){ toast(\"Pick at least one aggregate, or keep the row count\"); return; }", ""]]],
  ["the recorder reads the aggregate kind from the wrong control",
    [["  const chosen = [0,1,2].map(k=>({ idx:+$(`#aggCol${k}`).value, kind:$(`#aggKind${k}`).value }))",
      "  const chosen = [0,1,2].map(k=>({ idx:+$(`#aggCol${k}`).value, kind:$(`#aggKind0`).value }))"]]],

  /* ---- 5. runSpec (call site 2 of 5) ---- */
  ["runSpec accepts an aggregate whose columns are absent and produces blank columns",
    [["        if (aggs.some(x => x.idx < 0 || !x.as || !x.kind)) return false;", ""]]],
  ["runSpec accepts a size column with no name, producing a column called undefined",
    [["        if (spec.size && !spec.sizeAs) return false;", ""]]],
  ["runSpec accepts an aggregate that computes nothing",
    [["        if (!spec.size && !aggs.length) return false;", ""]]],
  ["runSpec resolves the aggregate columns against the wrong names",
    [["        const aggs = (spec.aggs || []).map(x => ({ idx: ds.columns.indexOf(x.col), kind: x.kind, as: x.as }));",
      "        const aggs = (spec.aggs || []).map(x => ({ idx: 0, kind: x.kind, as: x.as }));"]]],
  ["runSpec ignores the recorded size flag on replay",
    [["        applyOp(label, ()=>{ aggregateDataset(i, aggs, spec.size ? spec.sizeAs : null); }, spec);",
      "        applyOp(label, ()=>{ aggregateDataset(i, aggs, null); }, spec);"]]],
  ["runSpec replays the aggregate without recording it, so a second replay differs",
    [["        applyOp(label, ()=>{ aggregateDataset(i, aggs, spec.size ? spec.sizeAs : null); }, spec);",
      "        aggregateDataset(i, aggs, spec.size ? spec.sizeAs : null);"]]],

  /* ---- 6. the pandas emitter (call site 3 of 5) ---- */
  ["pandas: the generated script does not group at all",
    [["          L.push(`${table} = ${table}.groupby(${pyStr(c)}, as_index=False).agg(**{${named.join(\", \")}})`);",
      "          L.push(`# grouped`);"]], "ml"],
  ["pandas: every aggregate is emitted as a mean",
    [["          for (const g of parts.aggs) named.push(`${pyStr(g.as)}: (${pyStr(g.col)}, ${pyStr(g.kind === \"mean\" ? \"mean\" : g.kind)})`);",
      "          for (const g of parts.aggs) named.push(`${pyStr(g.as)}: (${pyStr(g.col)}, ${pyStr(\"mean\")})`);"]], "ml"],
  ["pandas: the output columns are named by the emitter rather than read off the spec",
    [["          for (const g of parts.aggs) named.push(`${pyStr(g.as)}: (${pyStr(g.col)}, ${pyStr(g.kind === \"mean\" ? \"mean\" : g.kind)})`);",
      "          for (const g of parts.aggs) named.push(`${pyStr(g.col + \"_\" + g.kind)}: (${pyStr(g.col)}, ${pyStr(g.kind)})`);"]], "ml"],
  ["pandas: the group size is omitted from the generated script",
    [["          if (parts.sizeAs) named.push(`${pyStr(parts.sizeAs)}: (${pyStr(c)}, \"size\")`);", ""]], "ml"],
  ["pandas: the generated script does not sort, so its row order differs from the app's",
    [["          L.push(`${table} = ${table}.sort_values(${pyStr(c)}).reset_index(drop=True)`);", ""]], "ml"],

  /* ---- 7. the polars emitter (call site 4 of 5) ---- */
  ["polars: the generated script does not group at all",
    [["          L.push(`${table} = ${table}.group_by(${pyStr(c)}).agg([${es.join(\", \")}])${sort}`);",
      "          L.push(`# grouped`);"]], "ml"],
  ["polars: the aggregates are emitted without their aliases",
    [["          for (const g of parts.aggs) es.push(`pl.col(${pyStr(g.col)}).${PL_AGG[g.kind]}().alias(${pyStr(g.as)})`);",
      "          for (const g of parts.aggs) es.push(`pl.col(${pyStr(g.col)}).${PL_AGG[g.kind]}()`);"]], "ml"],
  ["polars: every aggregate is emitted as a sum",
    [["const PL_AGG = { sum: \"sum\", mean: \"mean\", median: \"median\", min: \"min\", max: \"max\" };",
      "const PL_AGG = { sum: \"sum\", mean: \"sum\", median: \"sum\", min: \"sum\", max: \"sum\" };"]], "ml"],
  ["polars: the group size is omitted from the generated script",
    [["          if (parts.sizeAs) es.push(`pl.len().alias(${pyStr(parts.sizeAs)})`);", ""]], "ml"],

  /* ---- 8. the SQL emitter (call site 5 of 5) ----
     Re-anchored in D10, when the single-statement accumulator became a chain
     of CTE stages. The generator REFUSED TO WRITE on the first run afterwards
     and named all eight (rules 100, 41). */
  ["SQL: no GROUP BY clause is emitted for a recorded aggregate",
    [["    L.push(`${p}GROUP BY ${keyExpr}`);", ""]], "ml"],
  ["SQL: the aggregate is not treated as a stage boundary, so it is dropped",
    [["      aggs.push({ key: s.col, ...parts });\n      stages.push([]);\n      continue;", "      continue;"]], "ml"],
  ["SQL: the select list keeps a bare star, which is not legal with GROUP BY",
    [["  if (agg) {\n    const keyExpr = acc.exprs.get(agg.key) || sqlId(agg.key);\n    cols.push(",
      "  if (0) {\n    const keyExpr = acc.exprs.get(agg.key) || sqlId(agg.key);\n    cols.push("]], "ml"],
  ["SQL: every aggregate is emitted as a SUM",
    [["const SQL_AGG = { sum: \"SUM\", mean: \"AVG\", min: \"MIN\", max: \"MAX\" };",
      "const SQL_AGG = { sum: \"SUM\", mean: \"SUM\", min: \"SUM\", max: \"SUM\" };"]], "ml"],
  ["SQL: the aggregates are emitted without their aliases",
    [["        : `${p}  , ${SQL_AGG[g.kind]}(${src}) AS ${sqlId(g.as)}`);",
      "        : `${p}  , ${SQL_AGG[g.kind]}(${src})`);"]], "ml"],
  ["SQL: the group size is not counted",
    [["    if (agg.sizeAs) cols.push(`${p}  , COUNT(*) AS ${sqlId(agg.sizeAs)}`);", ""]], "ml"],
  ["SQL: the final statement is not ordered by key, so it diffs against the app's output",
    [["    if (!indent) L.push(`${p}ORDER BY ${keyExpr}`);", ""]], "ml"],
  ["SQL: intermediate CTEs are ordered too, which some dialects reject outright",
    [["    if (!indent) L.push(`${p}ORDER BY ${keyExpr}`);", "    L.push(`${p}ORDER BY ${keyExpr}`);"]], "ml"],
  ["SQL: a step after the aggregate is put in the same stage, before its columns exist",
    [["    stages[stages.length - 1].push(step);", "    stages[0].push(step);"]], "ml"],
  ["SQL: only the first stage is emitted, so everything after the aggregate is lost",
    [["  for (let i = 0; i < parts.length - 1; i++) {", "  for (let i = 0; i < 0; i++) {"]], "ml"],
  ["SQL: the outer statement reads from the source table, not from the last stage",
    [["  L.push(...sqlStageLines(sqlId(`stage_${parts.length - 1}`), last.acc, last.agg, false));",
      "  L.push(...sqlStageLines(sqlId(table), last.acc, last.agg, false));"]], "ml"],
  ["SQL: every stage reads from the source table instead of the one before it",
    [["    const from = i === 0 ? sqlId(table) : sqlId(`stage_${i}`);", "    const from = sqlId(table);"]], "ml"],
  ["SQL: a lone aggregate gains a pointless CTE wrapper",
    [["  while (parts.length > 1 && !parts[parts.length - 1].agg && sqlAccIsEmpty(parts[parts.length - 1].acc))\n    parts.pop();", ""]], "ml"],
  ["SQL: a stage that does real work is dropped as if it were empty",
    [["function sqlAccIsEmpty(a) {\n  return !a.wheres.length", "function sqlAccIsEmpty(a) {\n  if (1) return true;\n  return !a.wheres.length"]], "ml"],

  /* ---- 8b. the generated sort (D11) ---- */
  ["the recorder does not write the key's type, so no emitter can match the app's row order",
    [["  }, { op:\"aggregate\", col:keyName, keyType: colType(ki), size: size, sizeAs:nm.sizeAs,",
      "  }, { op:\"aggregate\", col:keyName, size: size, sizeAs:nm.sizeAs,"]]],
  ["the recorder records the wrong column's type",
    [["  }, { op:\"aggregate\", col:keyName, keyType: colType(ki), size: size, sizeAs:nm.sizeAs,",
      "  }, { op:\"aggregate\", col:keyName, keyType: \"cat\", size: size, sizeAs:nm.sizeAs,"]]],
  ["the key's type is dropped on the way to the emitters",
    [["  return { sizeAs: s.size ? s.sizeAs : null, aggs, keyType: s.keyType || null };",
      "  return { sizeAs: s.size ? s.sizeAs : null, aggs, keyType: null };"]], "ml"],
  ["an absent key type is treated as text rather than as unknown",
    [["  return { sizeAs: s.size ? s.sizeAs : null, aggs, keyType: s.keyType || null };",
      "  return { sizeAs: s.size ? s.sizeAs : null, aggs, keyType: s.keyType || \"cat\" };"]], "ml"],
  ["pandas: a numeric key is sorted as text again",
    [["          if (parts.keyType === \"num\")", "          if (0)"]], "ml"],
  ["pandas: the column is coerced rather than the sort key, changing the exported data",
    [["            L.push(`${table} = ${table}.sort_values(${pyStr(c)}, key=lambda s: pd.to_numeric(s, errors=\"coerce\")).reset_index(drop=True)`);",
      "            L.push(`${table} = pd.to_numeric(${table}[${pyStr(c)}], errors=\"coerce\")`);"]], "ml"],
  ["pandas: an unparseable key raises instead of sorting last",
    [["key=lambda s: pd.to_numeric(s, errors=\"coerce\")", "key=lambda s: pd.to_numeric(s)"]], "ml"],
  ["polars: a numeric key is sorted as text again",
    [["          const sort = parts.keyType === \"num\"", "          const sort = false"]], "ml"],
  ["polars: unparseable keys lead the table instead of trailing it",
    [["            ? `.sort(pl.col(${pyStr(c)}).cast(pl.Float64, strict=False), nulls_last=True)`",
      "            ? `.sort(pl.col(${pyStr(c)}).cast(pl.Float64, strict=False))`"]], "ml"],
  ["polars: an unparseable key raises instead of becoming null",
    [["cast(pl.Float64, strict=False), nulls_last=True)", "cast(pl.Float64), nulls_last=True)"]], "ml"],
  ["an older preset is sorted with nothing saying its order may differ (pandas)",
    [["            if (!parts.keyType) L.push(`# this preset predates recorded key types — row order may differ from the app`);\n            L.push(`${table} = ${table}.sort_values(${pyStr(c)}).reset_index(drop=True)`);",
      "            L.push(`${table} = ${table}.sort_values(${pyStr(c)}).reset_index(drop=True)`);"]], "ml"],
  ["an older preset is sorted with nothing saying its order may differ (polars)",
    [["          if (!parts.keyType) L.push(`# this preset predates recorded key types — row order may differ from the app`);\n          L.push(`${table} = ${table}.group_by(",
      "          L.push(`${table} = ${table}.group_by("]], "ml"],

  /* ---- 9. the shared refusal, and the plan ---- */
  ["the emitters accept a spec with no output names and write undefined into the script",
    [["  for (const g of aggs) if (!g.col || !g.as || !AGG_KINDS.includes(g.kind)) return null;", ""]], "ml"],
  ["the emitters accept an aggregate that computes nothing",
    [["  if (!s.size && !aggs.length) return null;", ""]], "ml"],
  ["planPipeline checks only the key column, so an unrunnable step is offered as ready",
    [["    const absent = (s.spec.aggs || []).map(g => g.col).filter(n => !columns.includes(n));",
      "    const absent = [];"]], "ml"],
];

let bad = 0;
for (const [name, reps, file] of [canary, ...sabotages]){
  const src = SRC[file || "data"];
  for (const [from] of reps){
    const n = src.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x in ${file || "data"} — ${name}\n    ${JSON.stringify(from.slice(0, 120))}`); }
  }
}

if (bad){
  console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once in their source.`);
  process.exit(1);
}
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote ${OUT.pathname.split("/").pop()} — ${sabotages.length} sabotages`);

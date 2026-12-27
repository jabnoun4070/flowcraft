#!/usr/bin/env node
/* Round-trip verification of the generated code. BACKLOG-DATA Wave 5.
 *
 * Every assertion about `toPython` and `toSQL` in the test suite is made by
 * READING the emitted text. That catches a missing alias and a wrong function
 * name; it cannot catch code that is well-formed and produces a different
 * table. This script closes that: it runs a recipe through `runSpec` to get
 * the app's answer, EXECUTES the generated pandas and polars against the same
 * fixture, and compares the two tables cell by cell.
 *
 * NOT part of `tests/run.sh`, deliberately. It needs Python with pandas and
 * polars installed, and a suite that SKIPS when a dependency is missing
 * reports green on a machine that never ran it — which is the failure mode
 * this whole test estate is built to avoid (a skip is not a pass, rule 109).
 * It is a manual gate instead, run when the emitters change, and it says
 * plainly which flavours it could not check.
 *
 *   node tools/verify-codegen.mjs
 *
 * Exit 0 = every flavour it could run agreed with the app.
 * Exit 1 = a disagreement. Exit 2 = it could not run anything.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const root = new URL("..", import.meta.url);
const data = readFileSync(new URL("flowcraft-data.html", root), "utf8");
const ml = await import(new URL("flowcraft-dataml.js", root).href);

const grabFrom = (src, n) => {
  for (const pre of ["\nfunction ", "\nexport function "]){
    const i = src.indexOf(pre + n + "(");
    if (i < 0) continue;
    let j = i + pre.length + n.length, pd = 0;
    while (j < src.length){ if (src[j] === "(") pd++; else if (src[j] === ")"){ pd--; if (!pd){ j++; break; } } j++; }
    while (j < src.length && src[j] !== "{") j++;
    let d = 0;
    while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
    return src.slice(i, j + 1).replace(/^\s*export\s+/, "");
  }
  throw new Error(`${n} is not in this build`);
};
const grabConstFrom = (src, n) => {
  const k = src.indexOf(`\nconst ${n} = `);
  let d = 0, j = k + 1;
  while (j < src.length){
    const ch = src[j];
    if ("{([".includes(ch)) d++; else if ("})]".includes(ch)) d--;
    else if (ch === ";" && d === 0) break;
    j++;
  }
  return src.slice(k, j + 1);
};
const g = n => grabFrom(data, n), gc = n => grabConstFrom(data, n);

/* The same lift the suites use, so this verifies the SHIPPED functions. */
const APP = new Function(`
let ds = null, colTypes = [], filters = [], searchQ = "";
let sortCol = -1, sortDir = 1, page = 0, plotCfg = null;
let recipe = [], undoStack = [], redoStack = [];
let statsCache = new Map(), viewCache = null;
const toast = () => {}; const refresh = () => {}; const updHist = () => {};
function snapCap(){ return 20; }
const window = {};
` + gc("isMissing") + g("toNum") + g("inferType") + g("quantile") + g("colType")
  + g("retype") + g("invalidate") + g("pushHistory") + g("restore")
  + g("applyOp") + g("agg") + g("groupRows") + g("uniqueColName") + g("aggNames")
  + g("aggregateDataset") + g("runSpec") + `
return {
  load(columns, rows){ ds = { name:"t", columns, rows }; colTypes = []; retype();
    filters = []; recipe = []; undoStack = []; invalidate(); },
  run(spec, label){ return runSpec(spec, label); },
  table(){ return { columns: ds.columns, rows: ds.rows }; },
  colType,
};
`)();

const dir = mkdtempSync(tmpdir() + "/fcgen-");
const have = (mod) => {
  try { execFileSync("python3", ["-c", `import ${mod}`], { stdio: "ignore" }); return true; }
  catch { return false; }
};

/* ---- fixtures ----
   Rule 72 applies here as much as anywhere: a fixture whose lexicographic and
   numeric key order agree cannot tell a correct generated sort from a wrong
   one, and that was the exact fault D11 fixed. `bucket` is numeric-with-junk:
   19 of 20 cells parse, which `inferType` calls `num` at its 92% threshold
   while pandas reads the column as `object`. */
const FIXTURES = [
  {
    name: "numeric key with one unparseable cell",
    columns: ["bucket", "amount", "note"],
    rows: [
      ["10", "5", "a"], ["2", "7", "b"], ["100", "1", "c"], ["2", "3", "a"],
      ["10", "9", "b"], ["100", "4", "c"], ["2", "8", "a"], ["10", "6", "b"],
      ["100", "2", "c"], ["2", "5", "a"], ["10", "4", "b"], ["100", "7", "c"],
      ["2", "1", "a"], ["10", "3", "b"], ["100", "9", "c"], ["2", "6", "a"],
      ["10", "8", "b"], ["100", "5", "c"], ["2", "2", "a"], ["oops", "4", "b"],
    ],
    spec: { op: "aggregate", col: "bucket", keyType: "num", size: true, sizeAs: "n",
            aggs: [{ col: "amount", kind: "sum", as: "sum_amount" },
                   { col: "amount", kind: "mean", as: "mean_amount" }] },
  },
  {
    name: "text key, several aggregates",
    columns: ["region", "amount", "qty"],
    rows: [
      ["north", "10", "1"], ["south", "20", "2"], ["east", "30", "3"],
      ["north", "40", "4"], ["south", "50", "5"], ["north", "60", "6"],
      ["east", "70", "7"], ["south", "80", "8"], ["north", "90", "9"],
    ],
    spec: { op: "aggregate", col: "region", keyType: "cat", size: true, sizeAs: "n",
            aggs: [{ col: "amount", kind: "min", as: "min_amount" },
                   { col: "amount", kind: "max", as: "max_amount" },
                   { col: "qty", kind: "sum", as: "sum_qty" }] },
  },
];

const csv = (columns, rows) =>
  [columns.join(","), ...rows.map(r => r.map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(","))].join("\n") + "\n";

/* Compared as STRINGS after normalising the way a CSV round trip would: the
   app holds "27.5" and pandas holds 27.5, and a mismatch that is only float
   formatting is not the fault this is looking for. A difference in the number
   itself, in a column name, or in ROW ORDER still shows. */
const norm = v => {
  const s = String(v).trim();
  if (s === "" || s.toLowerCase() === "nan" || s === "None") return "";
  const n = Number(s);
  return Number.isFinite(n) ? String(Math.round(n * 1e6) / 1e6) : s;
};
const shape = (columns, rows) => JSON.stringify({ columns, rows: rows.map(r => r.map(norm)) });

let ran = 0, bad = 0;
const skipped = [];
for (const mod of ["pandas", "polars"]) if (!have(mod)) skipped.push(mod);

for (const fx of FIXTURES) {
  APP.load(fx.columns.slice(), fx.rows.map(r => r.slice()));
  const step = [{ text: `Grouped by “${fx.spec.col}”`, spec: fx.spec }];
  if (APP.run(fx.spec, step[0].text) !== true) {
    console.log(`FAIL  ${fx.name} — the app itself refused the spec, so there is nothing to compare`);
    bad++; continue;
  }
  const want = APP.table();
  const inPath = `${dir}/in.csv`;
  writeFileSync(inPath, csv(fx.columns, fx.rows));

  for (const flavour of ["pandas", "polars"]) {
    if (skipped.includes(flavour)) continue;
    const code = ml.toPython(step, { flavour, source: inPath })
      .replace(/"cleaned\.csv"/, `"${dir}/out_${flavour}.csv"`);
    writeFileSync(`${dir}/gen_${flavour}.py`, code);
    let out;
    try {
      execFileSync("python3", [`${dir}/gen_${flavour}.py`], { stdio: "pipe", timeout: 120000 });
      out = readFileSync(`${dir}/out_${flavour}.csv`, "utf8");
    } catch (e) {
      console.log(`FAIL  ${flavour} — ${fx.name}: the generated script did not run`);
      console.log(`      ${String(e.stderr || e.message).trim().split("\n").slice(-3).join("\n      ")}`);
      bad++; ran++; continue;
    }
    const lines = out.trim().split("\n");
    const got = { columns: lines[0].split(","), rows: lines.slice(1).map(l => l.split(",")) };
    ran++;
    if (shape(got.columns, got.rows) === shape(want.columns, want.rows)) {
      console.log(`ok    ${flavour} — ${fx.name}`);
    } else {
      bad++;
      console.log(`FAIL  ${flavour} — ${fx.name}: the generated script produced a different table`);
      console.log(`      app:  ${JSON.stringify(want.columns)}`);
      console.log(`            ${JSON.stringify(want.rows.map(r => r.map(norm)))}`);
      console.log(`      ${flavour}: ${JSON.stringify(got.columns)}`);
      console.log(`            ${JSON.stringify(got.rows.map(r => r.map(norm)))}`);
    }
  }
}

console.log("");
if (skipped.length) console.log(`NOT CHECKED: ${skipped.join(", ")} — not installed. A skip is not a pass.`);
console.log(`${ran - bad}/${ran} generated scripts reproduced the app's table exactly`);
if (!ran) { console.log("nothing could be run"); process.exit(2); }
process.exit(bad ? 1 : 0);

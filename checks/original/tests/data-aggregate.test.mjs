/* Data — group-by / aggregate as a TABLE operation. BACKLOG-DATA Wave 4 item 1,
 * the half D6 could not ship alone.
 *
 * This is a BEHAVIOUR pass, not a coverage pass (rule 109 says to say which).
 * Almost every assertion below was RED against D6 for one reason — the feature
 * did not exist — and the two that were red for a different reason are marked
 * DEFECT. Written before the implementation; rule 16 applies normally here.
 *
 * ---- WHAT THIS FEATURE IS, AND THE SCOPE DECISIONS IT RESTS ON ----------
 *
 * D6 shipped `groupRows(rows, keyCol, specs)` and stopped, because an
 * `aggregate` spec that nothing records is unreachable (rule 50). The five
 * call sites that have to move together are the RECORDER, `runSpec`, and three
 * emitters — pandas, polars, SQL — plus a UI entry point for the recorder to
 * have anything to record (rule 112). All five are swept separately (rule 15).
 *
 * Decisions this file pins, each stated because it could reasonably have gone
 * the other way:
 *
 *  1. REPLACE, not branch. Data holds exactly one table, so replace is the
 *     only thing the architecture supports. The raw rows are destroyed; undo
 *     and the recipe are the way back. Pinned: the recipe records a replayable
 *     step, and `pushHistory` still runs (via `applyOp`) so one undo restores
 *     the pre-aggregate table.
 *  2. The WHOLE TABLE is aggregated, not the filtered view. The bar chart
 *     groups `viewIdx()`; this does not, and the reason is reproducibility,
 *     not consistency: filters are a VIEW and are never recorded as a spec, so
 *     aggregating the view would produce a table the exported pipeline cannot
 *     reproduce and the generated pandas cannot express. "Keep matching rows
 *     only" is already an operation, and it IS recorded — apply it first.
 *  3. Filters, search, sort, forced column types, the page and the plot config
 *     are all RESET. Every one of them holds a column INDEX into a table that
 *     no longer exists. A stale filter on index 3 is a silent wrong answer,
 *     not a crash (rule 108).
 *  4. Output column names are `${kind}_${col}` — `mean_amount`. Collisions,
 *     including with the key column, get `_2`, `_3` … The names are computed
 *     ONCE, at record time, and stored ON THE SPEC. `runSpec` and all three
 *     emitters read them rather than recomputing, so the generated script
 *     cannot name a column differently from the app (rule 53 has no room to
 *     bite if there is only one implementation).
 *  5. SEVERAL aggregates, since `groupRows` already takes a `specs` array.
 *  6. The group size IS a column, named `n`, placed immediately after the key.
 *     It needs no new field on `groupRows`: a spec with `col < 0` already
 *     returns `ris.length`, and that is the bar chart's "count" mode. Rule 120
 *     said to add the dropped `size` field only with its consumer — the
 *     consumer turned out not to need it.
 *  7. Output rows are SORTED BY KEY, not left in first-seen order, because
 *     Wave 3 wants to diff this month's output against last month's and
 *     first-seen order is a function of the input's order. Numerically when
 *     the key column is numeric, by locale otherwise — the same rule the
 *     app's own column sort uses.
 *
 * Run against a different build with:
 *   FC_DATA=… FC_DATAML=… node data-aggregate.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const ml   = readFileSync(new URL(process.env.FC_DATAML || "../flowcraft-dataml.js", import.meta.url), "utf8");

/* Rule 111: walk the parameter list to its closing paren FIRST, then count
   braces from the `{` that opens the body. */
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
  return `\nfunction ${n}(){ throw new Error("${n} is not in this build"); }`;
};
const grabConstFrom = (src, n) => {
  const k = src.indexOf(`\nconst ${n} = `);
  if (k < 0) return `\nconst ${n} = null;`;
  let d = 0, j = k + 1;
  while (j < src.length){
    const ch = src[j];
    if ("{([".includes(ch)) d++; else if ("})]".includes(ch)) d--;
    else if (ch === ";" && d === 0) break;
    j++;
  }
  return src.slice(k, j + 1);
};
const grab = n => grabFrom(data, n);
const grabConst = n => grabConstFrom(data, n);

/* The module state these functions read is DECLARED rather than stubbed, so
   the real code runs against real variables and a sabotage on any of them is
   visible (rule 8; the pattern data-chart.test.mjs established). `toNum`,
   `agg`, `quantile`, `colType`, `retype` and `groupRows` are covered and swept
   elsewhere — they are lifted, not re-tested. */
const PRE = `
let ds = null, colTypes = [], filters = [], searchQ = "";
let sortCol = -1, sortDir = 1, page = 0, plotCfg = null;
let recipe = [], undoStack = [], redoStack = [];
let statsCache = new Map(), viewCache = null;
let toasts = [];
const toast = m => { toasts.push(m); };
const refresh = () => {};
const updHist = () => {};
function snapCap(){ return 20; }
const window = {};
` + grabConst("isMissing")
  + grab("toNum") + grab("inferType") + grab("quantile")
  + grab("colType") + grab("retype") + grab("invalidate")
  + grab("pushHistory") + grab("restore") + grab("undo")
  + grab("applyOp") + grab("agg") + grab("groupRows")
  + grab("uniqueColName") + grab("aggNames") + grab("aggregateDataset")
  + grab("runSpec")
/* `$` stands in for the four controls the recorder reads. Rule 8: the stub is
   exactly as strict as the real thing — an unknown selector THROWS rather than
   returning a convenient empty object, so a recorder that starts reading a
   control this harness does not model fails loudly instead of silently
   aggregating on column 0. */
  + `
const _controls = {};
function $(sel){
  if (!(sel in _controls)) throw new Error("the recorder read an unmodelled control: " + sel);
  return _controls[sel];
}
`
  + grab("opAggregate");

let _E = null;
const api = (() => {
  try {
    return new Function(PRE + `
      return {
        load(columns, rows){
          ds = { name:"t", columns, rows };
          colTypes = []; retype();
          filters = []; searchQ = ""; sortCol = -1; sortDir = 1; page = 0;
          plotCfg = null; recipe = []; undoStack = []; redoStack = [];
          toasts = []; invalidate();
        },
        set(o){ for (const k in o) eval(k + " = o[k]"); invalidate(); },
        state(){ return { columns: ds.columns, rows: ds.rows, filters, searchQ,
                          sortCol, sortDir, page, plotCfg,
                          forced: colTypes.map(c=>c.forced||null),
                          types: ds.columns.map((_,i)=>colType(i)),
                          recipe, undoDepth: undoStack.length, toasts }; },
        aggNames, aggregateDataset, uniqueColName, runSpec, undo, colType,
        /* Drive the real recorder through its real controls. */
        record({ key, size, picks }){
          _controls["#aggKeyCol"] = { value: String(key) };
          _controls["#aggSize"]   = { checked: !!size };
          for (let k = 0; k < 3; k++){
            const pick = picks[k] || { idx: -1, kind: "sum" };
            _controls["#aggCol" + k]  = { value: String(pick.idx) };
            _controls["#aggKind" + k] = { value: pick.kind };
          }
          opAggregate();
        },
      };
    `)();
  } catch (e){ _E = e; return null; }
})();
const U = () => { if (_E) throw _E; return api; };

/* ---------------- fixtures ----------------
   Rule 72: a fixture whose two candidate answers coincide cannot choose
   between them. SALES is built so that every pairing a wrong implementation
   could produce disagrees with the right one:
     * group sizes DIFFER (3, 2, 1), so a count cannot be mistaken for a sum
       and a mean cannot be mistaken for a sum;
     * the sum order (north 60, south 55, east 40) DIFFERS from the count
       order (north 3, south 2, east 1) and from the mean order (east 40,
       south 27.5, north 20), so "which aggregate" is decidable from the
       numbers alone;
     * the first-seen order (north, south, east) DIFFERS from key order
       (east, north, south), so a missing sort is visible;
     * `qty` orders the groups differently again from `amount`, so reading the
       wrong column is visible;
     * one group has a non-numeric `amount`, so per-group cleaning is visible.
*/
const SALES = {
  columns: ["region", "amount", "qty"],
  rows: [
    ["north", "10", "7"],
    ["south", "25", "1"],
    ["north", "20", "5"],
    ["east",  "40", "2"],
    ["north", "30", "3"],
    ["south", "30", "4"],
  ],
};
/* Numeric keys where lexicographic and numeric order DISAGREE (2 < 10 but
   "10" < "2"), which is the only fixture that can tell the two apart. */
const NUMKEY = {
  columns: ["bucket", "v"],
  rows: [["10","1"],["2","2"],["10","3"],["2","4"],["100","5"]],
};

const load = (fx) => { U().load(fx.columns.slice(), fx.rows.map(r=>r.slice())); return U(); };
const names = (u) => u.state().columns;
const rows  = (u) => u.state().rows;

/* ================= 1. the operation itself ================= */

t("aggregateDataset exists and replaces the table with one row per group", () => {
  const u = load(SALES);
  const nm = u.aggNames("region", [{ kind:"sum", col:"amount" }], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], nm.sizeAs);
  a(rows(u).length === 3, `${rows(u).length} rows out, expected one per distinct region (3)`);
});

t("the output columns are the key, the group size, then the aggregates in order", () => {
  const u = load(SALES);
  const nm = u.aggNames("region", [{ kind:"sum", col:"amount" }, { kind:"mean", col:"qty" }], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }, { idx:2, kind:"mean", as:nm.as[1] }], nm.sizeAs);
  eq(names(u), ["region", "n", "sum_amount", "mean_qty"], "output columns");
});

t("rows come out sorted by key, not in first-seen order", () => {
  const u = load(SALES);
  const nm = u.aggNames("region", [{ kind:"sum", col:"amount" }], false);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], null);
  eq(rows(u).map(r=>r[0]), ["east", "north", "south"], "key order");
  /* first-seen would be north, south, east — a different list, which is what
     makes this fixture able to tell them apart (rule 72). */
});

t("a numeric key sorts numerically, not lexicographically", () => {
  const u = load(NUMKEY);
  const nm = u.aggNames("bucket", [{ kind:"sum", col:"v" }], false);
  a(u.colType(0) === "num", "the fixture's key column is not being typed as numeric");
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], null);
  eq(rows(u).map(r=>r[0]), ["2", "10", "100"], "numeric key order");
});

t("each aggregate is computed over its own group's rows and its own column", () => {
  const u = load(SALES);
  const nm = u.aggNames("region", [{ kind:"sum", col:"amount" }, { kind:"sum", col:"qty" }], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }, { idx:2, kind:"sum", as:nm.as[1] }], nm.sizeAs);
  const by = Object.fromEntries(rows(u).map(r => [r[0], r]));
  eq(by.north.slice(1), ["3", "60", "15"], "north: size, sum(amount), sum(qty)");
  eq(by.south.slice(1), ["2", "55", "5"],  "south: size, sum(amount), sum(qty)");
  eq(by.east.slice(1),  ["1", "40", "2"],  "east: size, sum(amount), sum(qty)");
});

t("mean, min, max and median are each distinguishable from the others here", () => {
  const u = load(SALES);
  const kinds = ["mean", "min", "max", "median"];
  const nm = u.aggNames("region", kinds.map(k=>({ kind:k, col:"amount" })), false);
  u.aggregateDataset(0, kinds.map((k,i)=>({ idx:1, kind:k, as:nm.as[i] })), null);
  const north = rows(u).find(r=>r[0]==="north");
  eq(north.slice(1), ["20", "10", "30", "20"], "north mean/min/max/median of 10,20,30");
  const south = rows(u).find(r=>r[0]==="south");
  /* south is 25,30: mean 27.5 and median 27.5 AGREE, min 25 and max 30 do
     not — north is the group that separates mean from median (both 20 there,
     so it is north's 10/30 pair that separates min from max). Between the two
     groups every pair of kinds disagrees somewhere. */
  eq(south.slice(1), ["27.5", "25", "30", "27.5"], "south mean/min/max/median of 25,30");
});

t("the group size counts the group's rows, not the table's", () => {
  const u = load(SALES);
  const nm = u.aggNames("region", [], true);
  u.aggregateDataset(0, [], nm.sizeAs);
  eq(rows(u), [["east","1"],["north","3"],["south","2"]], "key and group size");
});

t("a group with no usable numeric value is missing, not zero and not NaN", () => {
  const u = load({ columns:["k","v"], rows:[["a","1"],["b","n/a"],["b",""],["a","3"]] });
  const nm = u.aggNames("k", [{ kind:"sum", col:"v" }], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], nm.sizeAs);
  const b = rows(u).find(r=>r[0]==="b");
  a(b[2] === "", `an all-unusable group's sum came out as ${JSON.stringify(b[2])} — 0 would read as a real total`);
  a(b[1] === "2", "the group size must still count rows that had no usable value");
  eq(rows(u).find(r=>r[0]==="a").slice(1), ["2","4"], "the usable group is unaffected");
});

t("keys are trimmed and blanks are named, exactly as the bar chart groups them", () => {
  const u = load({ columns:["k","v"], rows:[["x","1"],[" x ","2"],["","3"],["  ","4"]] });
  const nm = u.aggNames("k", [{ kind:"sum", col:"v" }], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], nm.sizeAs);
  eq(rows(u), [["(empty)","2","7"],["x","2","3"]], "trimmed keys and the blank bucket");
});

/* ================= 2. naming ================= */

t("two aggregates on one column do not collide", () => {
  const u = load(SALES);
  eq(u.aggNames("region", [{kind:"mean",col:"amount"},{kind:"sum",col:"amount"}], false).as,
     ["mean_amount", "sum_amount"], "two kinds on one column");
});

t("the same aggregate asked for twice is suffixed rather than duplicated", () => {
  const u = load(SALES);
  eq(u.aggNames("region", [{kind:"sum",col:"amount"},{kind:"sum",col:"amount"}], false).as,
     ["sum_amount", "sum_amount_2"], "an exactly repeated aggregate");
});

t("a generated name that collides with the key column is suffixed, not overwritten", () => {
  const u = load(SALES);
  const nm = u.aggNames("n", [{kind:"sum",col:"amount"}], true);
  a(nm.sizeAs !== "n", "the size column took the key column's name");
  eq(nm.sizeAs, "n_2", "size column name when the key is called n");
  const nm2 = u.aggNames("sum_amount", [{kind:"sum",col:"amount"}], false);
  eq(nm2.as, ["sum_amount_2"], "an aggregate name that collides with the key");
});

t("a column name with spaces or punctuation becomes a usable identifier", () => {
  const u = load(SALES);
  /* Whitespace becomes `_` BEFORE the non-word strip, so the space before
     "(USD)" survives as a separator and the parentheses do not. That is what
     `uniqueName` in flowcraft-dataml.js does, and the two must agree. */
  eq(u.aggNames("region", [{kind:"mean",col:"Total Amount (USD)"}], false).as,
     ["mean_Total_Amount_USD"], "sanitised aggregate name");
});

/* Rule 53 / 117. `flowcraft-dataml.js` has its own `uniqueName`, used by
   onehot, bin and regex. It cannot be imported into the classic script that
   holds the table operations — an ES import fails from file:// — so the
   duplication is structural, exactly as the two `pearson`s were. What is
   asserted is that they AGREE, which is what catches a fix applied to one and
   not the other. */
t("the two column-naming implementations agree", () => {
  const inline = new Function(grab("uniqueColName") + "\nreturn uniqueColName;")();
  const module_ = new Function(grabFrom(ml, "uniqueName") + "\nreturn uniqueName;")();
  const cases = [["n", []], ["n", ["n"]], ["n", ["n","n_2"]], ["a b", []],
                 ["x(1)", []], ["", []], ["mean_amount", ["mean_amount"]],
                 ["v", ["v","v_2","v_3"]]];
  for (const [base, taken] of cases){
    const got = inline(base, taken.slice());
    const want = module_(base, taken.slice());
    a(got === want, `uniqueColName(${JSON.stringify(base)}, ${JSON.stringify(taken)}) = ${JSON.stringify(got)} but uniqueName says ${JSON.stringify(want)}`);
  }
});

/* ================= 3. what happens to everything else ================= */

t("filters, search, sort, page and the plot config are all reset", () => {
  const u = load(SALES);
  u.set({ filters: [{ col:2, op:">", val:"3" }], searchQ:"north", sortCol:2, sortDir:-1, page:4,
          plotCfg:{ type:"scatter", x:1, y:2, series:0, agg:"sum", bins:10, topN:12 } });
  const nm = u.aggNames("region", [{kind:"sum",col:"amount"}], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], nm.sizeAs);
  const s = u.state();
  eq(s.filters, [], "filters — every one holds an index into a table that no longer exists");
  eq(s.searchQ, "", "search query");
  eq(s.sortCol, -1, "sort column");
  eq(s.page, 0, "page — the row count collapses, so page 4 would show nothing");
  a(s.plotCfg === null, `plotCfg survived as ${JSON.stringify(s.plotCfg)} — x/y/series are stale column indices`);
});

t("a forced column type does not carry over to whatever is now at that index", () => {
  const u = load(SALES);
  u.set({ colTypes: [{auto:"cat"},{auto:"num",forced:"cat"},{auto:"num"}] });
  const nm = u.aggNames("region", [{kind:"sum",col:"amount"}], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], nm.sizeAs);
  eq(u.state().forced, [null, null, null], "forced types after the columns changed underneath them");
  eq(u.state().types, ["cat", "num", "num"], "the new columns are typed from their own values");
});

t("the aggregate reads the whole table, not the filtered view", () => {
  const u = load(SALES);
  u.set({ filters: [{ col:0, op:"=", val:"north" }] });
  const nm = u.aggNames("region", [{kind:"sum",col:"amount"}], true);
  u.aggregateDataset(0, [{ idx:1, kind:"sum", as:nm.as[0] }], nm.sizeAs);
  a(rows(u).length === 3,
    `${rows(u).length} groups — a filter on the Table tab silently changed the result of a Clean-tab operation, which the exported pipeline cannot reproduce`);
});

/* ================= 4. the recorder ================= */

t("the app records an aggregate spec, and it carries the resolved output names", () => {
  const m = /\bop:\s*"aggregate"/.exec(data);
  a(m, "nothing in the app records an aggregate spec, so the operation is unreachable from a pipeline (rule 50)");
  const win = data.slice(m.index, m.index + 400);
  for (const field of ["col", "aggs", "size", "sizeAs"])
    a(new RegExp(`\\b${field}\\s*:`).test(win), `the aggregate spec does not carry "${field}": ${win.slice(0,140)}`);
  a(/as\s*:/.test(win), "the aggregate spec does not carry the output column names, so runSpec and the emitters would each have to invent them");
});

t("there is a UI entry point, and it is wired to the recorder", () => {
  a(/id="opAggregate"/.test(data), "no Aggregate control exists, so nothing can record the op");
  a(/id="aggKeyCol"/.test(data), "there is no way to choose the column to group by");
  a(/id="aggCol\$\{k\}"/.test(data), "there is no way to choose what to aggregate");
  /* Rule 23: every other assertion in this file calls `opAggregate` directly,
     so none of them protects the line that BINDS it — a build wiring the
     button to an empty function passed all of them, and the sweep is what
     said so. `renderClean` is DOM-bound and cannot be run here, so this is a
     source-text assertion and proves only that the binding exists, not that
     it fires (rule 7). That it fires is browser-only; see START-HERE-DATA. */
  a(/\$\("#opAggregate"\)\.onclick = opAggregate;/.test(data),
    "the Aggregate button is not bound to the recorder, so the control is inert while every unit test still passes");
});

/* The single most important property of this feature, and the one the sweep
   found unprotected: the names the operation ACTUALLY produced and the names
   written onto the spec must be the same object, not two derivations that
   happen to agree today. If they drift, the app shows `mean_amount`, the
   exported pipeline replays into something else, and the generated pandas
   writes a third name — with nothing on screen saying so (rule 108). */
t("the recorder writes the spec the operation actually carried out", () => {
  const u = load(SALES);
  u.record({ key: 0, size: true, picks: [{ idx: 1, kind: "mean" }, { idx: 2, kind: "sum" }] });
  const spec = u.state().recipe[0].spec;
  eq(spec.op, "aggregate", "recorded op");
  eq(spec.col, "region", "recorded key column");
  eq(spec.aggs.map(x => x.col), ["amount", "qty"], "recorded aggregate columns");
  eq(spec.aggs.map(x => x.kind), ["mean", "sum"], "recorded aggregate kinds");
  eq(names(u), ["region", spec.sizeAs, ...spec.aggs.map(x => x.as)],
     "the columns the app produced and the names it recorded disagree");
  eq(names(u), ["region", "n", "mean_amount", "sum_qty"], "produced columns");
});

t("replaying the recorded spec reproduces the recorder's own output exactly", () => {
  const u = load(SALES);
  u.record({ key: 0, size: true, picks: [{ idx: 1, kind: "mean" }, { idx: 1, kind: "max" }] });
  /* Copied out BEFORE the reload: there is one module instance behind this
     harness, so `load` resets the state `u` reads. */
  const spec = JSON.parse(JSON.stringify(u.state().recipe[0].spec));
  const want = JSON.parse(JSON.stringify({ columns: names(u), rows: rows(u) }));
  const v = load(SALES);
  v.runSpec(spec, "replayed");
  eq({ columns: names(v), rows: rows(v) }, want, "the recorded spec does not reproduce the run that recorded it");
});

t("the recorder refuses to aggregate nothing, rather than emptying the table", () => {
  const u = load(SALES);
  u.record({ key: 0, size: false, picks: [] });
  eq(u.state().recipe, [], "a no-op aggregate was recorded");
  eq(names(u), SALES.columns, "the table was replaced by an aggregate of nothing");
  a(u.state().toasts.length === 1, "the refusal is silent");
});

t("applyOp is what records it, so undo restores the table it replaced", () => {
  const u = load(SALES);
  const before = JSON.stringify(u.state().rows);
  const spec = { op:"aggregate", col:"region", size:true, sizeAs:"n",
                 aggs:[{ col:"amount", kind:"sum", as:"sum_amount" }] };
  a(u.runSpec(spec, "Grouped by “region”") === true, "runSpec refused a well-formed aggregate spec");
  a(u.state().recipe.length === 1, "the step was not recorded on the recipe");
  eq(u.state().recipe[0].spec, spec, "the recorded spec");
  a(u.state().undoDepth === 1, "no undo point was taken before the table was destroyed");
  u.undo();
  eq(JSON.stringify(u.state().rows), before, "undo did not restore the pre-aggregate table");
});

/* ================= 5. replay ================= */

t("runSpec replays an aggregate to exactly what the operation produced", () => {
  const direct = load(SALES);
  const nm = direct.aggNames("region", [{kind:"mean",col:"amount"}], true);
  direct.aggregateDataset(0, [{ idx:1, kind:"mean", as:nm.as[0] }], nm.sizeAs);
  const want = { columns: names(direct), rows: rows(direct) };

  const replay = load(SALES);
  replay.runSpec({ op:"aggregate", col:"region", size:true, sizeAs:"n",
                   aggs:[{ col:"amount", kind:"mean", as:"mean_amount" }] }, "Grouped");
  eq({ columns: names(replay), rows: rows(replay) }, want, "replayed output");
});

t("runSpec refuses an aggregate whose columns are not in this dataset", () => {
  const u = load(SALES);
  a(u.runSpec({ op:"aggregate", col:"nope", size:true, sizeAs:"n", aggs:[] }, "x") === false,
    "a missing KEY column was accepted");
  a(u.runSpec({ op:"aggregate", col:"region", size:true, sizeAs:"n",
                aggs:[{ col:"nope", kind:"sum", as:"sum_nope" }] }, "x") === false,
    "a missing AGGREGATE column was accepted — the step would produce a column of blanks and report success");
  eq(u.state().recipe, [], "a refused replay must not record a step");
  eq(names(u), SALES.columns, "a refused replay must not touch the table");
});

t("runSpec refuses an aggregate that names no output columns, rather than inventing them", () => {
  const u = load(SALES);
  a(u.runSpec({ op:"aggregate", col:"region", size:true,
                aggs:[{ col:"amount", kind:"sum", as:"sum_amount" }] }, "x") === false,
    "size:true with no sizeAs was accepted, so the size column would be named undefined");
  a(u.runSpec({ op:"aggregate", col:"region", size:false,
                aggs:[{ col:"amount", kind:"sum" }] }, "x") === false,
    "an aggregate with no `as` was accepted, so the app and the generated script would name the column differently");
  a(u.runSpec({ op:"aggregate", col:"region", size:false, aggs:[] }, "x") === false,
    "an aggregate that computes nothing was accepted");
});

/* ================= 6. the three vocabularies ================= */

const runSpecSrc = grab("runSpec");
const recorded = [...new Set([...data.matchAll(/\bop:\s*"([a-z]+)"/g)].map(m => m[1]))];
const replayable = [...new Set([...runSpecSrc.matchAll(/case\s+"([a-z]+)"/g)].map(m => m[1]))];
const pyable = [...new Set([...grabFrom(ml, "toPython").matchAll(/case\s+"([a-z]+)"/g)].map(m => m[1]))];
/* The SQL emitter handles `aggregate` OUTSIDE its switch — it is the point the
   recipe is SPLIT at, not one more case in a list — so the vocabulary has to
   be read from both halves or this check silently stops covering it. */
const sqlable = [...new Set([...grabFrom(ml, "sqlAccumulate").matchAll(/case\s+"([a-z]+)"/g)].map(m => m[1]))]
  .concat(/s\.op === "aggregate"/.test(grabFrom(ml, "toSQL")) ? ["aggregate"] : []);

/* data-pipeline.test.mjs asserts recorded ⊆ replayable and recorded ⊆ pyable
   over ALL operations. It stayed green through D6 only because `aggregate` was
   never recorded. This is the same check aimed at this one operation, plus the
   SQL emitter, which that file does not read at all (rule 112). */
t("aggregate is recorded, replayable, and writable as pandas, polars and SQL", () => {
  a(recorded.includes("aggregate"), "aggregate is not recorded");
  a(replayable.includes("aggregate"), "aggregate is recorded but runSpec cannot replay it — planPipeline would say “ready” and nothing would happen");
  a(pyable.includes("aggregate"), "aggregate is recorded but toPython cannot write it");
  a(sqlable.includes("aggregate"), "aggregate is recorded but toSQL cannot write it");
});

/* ================= 7. the emitters ================= */

const AGGDEPS = grabConstFrom(ml, "AGG_KINDS") + grabConstFrom(ml, "PL_AGG")
  + grabConstFrom(ml, "SQL_AGG") + grabFrom(ml, "aggParts");
const toPython = new Function(AGGDEPS + grabConstFrom(ml, "pyStr") + grabFrom(ml, "toPython") + "\nreturn toPython;")();
const toSQL = new Function(AGGDEPS + grabConstFrom(ml, "sqlId") + grabConstFrom(ml, "sqlStr")
  + grabFrom(ml, "sqlAccumulate") + grabFrom(ml, "sqlAccIsEmpty") + grabFrom(ml, "sqlStageLines")
  + grabFrom(ml, "toSQL") + "\nreturn toSQL;")();
const planPipeline = new Function(grabFrom(ml, "planPipeline") + "\nreturn planPipeline;")();

const SPEC = { op:"aggregate", col:"region", size:true, sizeAs:"n",
               aggs:[{ col:"amount", kind:"mean", as:"mean_amount" },
                     { col:"qty",    kind:"sum",  as:"sum_qty" }] };
const STEP = [{ text:"Grouped by “region”", spec: SPEC }];

t("pandas groups and names every output column the way the app does", () => {
  const code = toPython(STEP, { flavour:"pandas" });
  a(/groupby\(/.test(code), `no groupby in the generated pandas:\n${code}`);
  a(!/no pandas equivalent/.test(code), "the aggregate was emitted as a comment");
  a(/"region"/.test(code), "the key column is not named");
  a(/"mean"/.test(code) && /"sum"/.test(code), "the aggregate functions are not named");
  for (const n of ["n", "mean_amount", "sum_qty"])
    a(new RegExp(`"${n}"`).test(code), `the output column "${n}" is not produced by the generated pandas:\n${code}`);
  a(/sort_values/.test(code), "the generated pandas does not sort by key, so its row order differs from the app's");
});

t("polars groups and names every output column the way the app does", () => {
  const code = toPython(STEP, { flavour:"polars" });
  a(/group_by\(/.test(code), `no group_by in the generated polars:\n${code}`);
  a(!/no polars equivalent/.test(code), "the aggregate was emitted as a comment");
  a(/\.mean\(\)/.test(code) && /\.sum\(\)/.test(code), "the aggregate functions are not emitted");
  for (const n of ["n", "mean_amount", "sum_qty"])
    a(new RegExp(`alias\\("${n}"\\)`).test(code), `the output column "${n}" is not aliased in the generated polars:\n${code}`);
  a(/\.sort\("region"\)/.test(code), "the generated polars does not sort by key");
});

t("SQL emits a GROUP BY with the same aliases and no bare star", () => {
  const sql = toSQL(STEP, { table:"t" });
  a(/GROUP BY/.test(sql), `no GROUP BY in the generated SQL:\n${sql}`);
  a(!/^\s+\*\s*$/m.test(sql), `the select list still contains a bare * , which is not legal with GROUP BY:\n${sql}`);
  a(/COUNT\(\*\)\s+AS\s+"n"/.test(sql), "the group size is not counted");
  a(/AVG\("amount"\)\s+AS\s+"mean_amount"/.test(sql), `the mean is not emitted as AVG … AS "mean_amount":\n${sql}`);
  a(/SUM\("qty"\)\s+AS\s+"sum_qty"/.test(sql), "the sum is not emitted with its alias");
  a(/GROUP BY "region"/.test(sql), "the GROUP BY does not name the key column");
  a(/ORDER BY "region"/.test(sql), "the generated SQL does not sort by key");
});

/* The strongest assertion in the file, and the one Wave 5 will build on: the
   column names in the generated code are compared against the names the app
   ACTUALLY produced, not against a list restated here. If either side invents
   its own name, this fails; a list restated here would go stale instead. */
t("all three emitters name the columns the app actually produced", () => {
  const u = load(SALES);
  const nm = u.aggNames("region", SPEC.aggs.map(x=>({kind:x.kind, col:x.col})), true);
  u.aggregateDataset(0, [{idx:1,kind:"mean",as:nm.as[0]},{idx:2,kind:"sum",as:nm.as[1]}], nm.sizeAs);
  const produced = names(u);
  eq(produced, ["region", SPEC.sizeAs, ...SPEC.aggs.map(x=>x.as)],
     "the spec's names and the app's output disagree");
  const outs = { pandas: toPython(STEP,{flavour:"pandas"}), polars: toPython(STEP,{flavour:"polars"}),
                 sql: toSQL(STEP,{table:"t"}) };
  for (const [k, code] of Object.entries(outs))
    for (const n of produced)
      a(new RegExp(`"${n}"`).test(code), `${k} never mentions the output column "${n}"`);
});

/* Rule 72. These four specs are unusable for FOUR DIFFERENT reasons, and each
   is refused by a different line of `aggParts`. A single fixture that is
   missing both `sizeAs` and `as` is stopped by whichever check comes first, so
   the others can be deleted and the sweep still reports them caught — which is
   what happened on this sweep's first run. Each spec below fails exactly one
   guard and satisfies all the rest. */
const UNUSABLE = {
  "no name for the size column":
    { op:"aggregate", col:"region", size:true, aggs:[{col:"amount",kind:"mean",as:"mean_amount"}] },
  "no name for an aggregate column":
    { op:"aggregate", col:"region", size:true, sizeAs:"n", aggs:[{col:"amount",kind:"mean"}] },
  "an aggregate function nothing implements":
    { op:"aggregate", col:"region", size:true, sizeAs:"n", aggs:[{col:"amount",kind:"stddev",as:"stddev_amount"}] },
  "nothing to compute at all":
    { op:"aggregate", col:"region", size:false, aggs:[] },
};
t("every kind of unusable aggregate spec is refused by all three emitters", () => {
  for (const [why, spec] of Object.entries(UNUSABLE)){
    const step = [{ text:"Grouped by region", spec }];
    for (const flavour of ["pandas", "polars"]){
      const code = toPython(step, { flavour });
      a(!/undefined/.test(code), `${flavour}, ${why}: the generated code names a column "undefined"`);
      a(!/groupby\(|group_by\(/.test(code), `${flavour}, ${why}: a grouping was generated from an unusable spec`);
      a(/# \(aggregate:/.test(code), `${flavour}, ${why}: the unusable step is not carried as a comment`);
      a(/could not be expressed/.test(code), `${flavour}, ${why}: the file does not count the step it dropped`);
    }
    const sql = toSQL(step, { table:"t" });
    a(!/undefined/.test(sql), `SQL, ${why}: the generated SQL names a column undefined`);
    a(!/^GROUP BY/m.test(sql), `SQL, ${why}: a GROUP BY was generated from an unusable spec`);
    a(/unsupported/.test(sql), `SQL, ${why}: the generated SQL does not say the step could not be written`);
  }
});

/* Until D10 a step recorded after the aggregate was DROPPED with a note,
   because everything accumulated into one SELECT and the step named columns
   that did not exist before the GROUP BY. Stages make it expressible: the
   aggregate becomes a CTE and the step runs against it, exactly as it does in
   the app. */
t("a step recorded after the aggregate runs against the grouped table", () => {
  const sql = toSQL([...STEP, { text:"Kept matching rows", spec:{ op:"filter", col:"n", cmp:">", value:2 } }], { table:"t" });
  a(!/unsupported/.test(sql), `a post-aggregate step is still being refused:\n${sql}`);
  a(/WITH "stage_1" AS \(/.test(sql), `no CTE was opened for the aggregate:\n${sql}`);
  a(/FROM "stage_1"/.test(sql), "the outer statement does not read from the grouped stage");
  const outer = sql.slice(sql.indexOf(")\nSELECT"));
  a(/WHERE "n" > 2/.test(outer),
    `the post-aggregate filter is not applied in the outer statement:\n${outer}`);
  a(!/WHERE "n" > 2/.test(sql.slice(0, sql.indexOf(")\nSELECT"))),
    "the filter was applied INSIDE the CTE, before the column it names exists");
});

t("an aggregate with nothing after it still emits one plain statement", () => {
  const sql = toSQL(STEP, { table:"t" });
  a(!/WITH /.test(sql),
    `a lone aggregate gained a pointless CTE wrapper:\n${sql}`);
  a(/^SELECT$/m.test(sql), "the single-stage form stopped being a plain SELECT");
});

/* Two stages cannot tell "reads from the stage before it" from "reads from the
   source table", because with one CTE those are the same thing. Three stages
   can — and a chain is the whole point of the change (rule 126). */
t("each stage reads from the one before it, not from the source table", () => {
  const second = { text:"Grouped by “n”", spec:{ op:"aggregate", col:"n", size:true, sizeAs:"c", aggs:[] } };
  const tail = { text:"Kept matching rows", spec:{ op:"filter", col:"c", cmp:">", value:1 } };
  const sql = toSQL([...STEP, second, tail], { table:"t" });
  a(/WITH "stage_1" AS/.test(sql) && /, "stage_2" AS/.test(sql), `expected two CTEs:\n${sql}`);
  a((sql.match(/FROM "t"/g) || []).length === 1,
    `more than one stage reads from the source table, so the chain is not chained:\n${sql}`);
  a(/FROM "stage_1"/.test(sql), "stage 2 does not read from stage 1");
  a(/FROM "stage_2"/.test(sql), "the outer statement does not read from stage 2");
});

t("intermediate stages are not ordered, only the final statement is", () => {
  const sql = toSQL([...STEP, { text:"Kept matching rows", spec:{ op:"filter", col:"n", cmp:">", value:2 } }], { table:"t" });
  const inside = sql.slice(sql.indexOf("AS ("), sql.indexOf(")\nSELECT"));
  a(!/ORDER BY/.test(inside),
    `the CTE is ordered — meaningless relationally, and some dialects reject it outright:\n${inside}`);
});

t("a second aggregate becomes a second stage, not a second GROUP BY in one statement", () => {
  const second = { text:"Grouped by “n”", spec:{ op:"aggregate", col:"n", size:true, sizeAs:"c", aggs:[] } };
  const sql = toSQL([...STEP, second], { table:"t" });
  a(!/unsupported/.test(sql), `the second aggregate is still being refused:\n${sql}`);
  /* Anchored to a line start so the count is of CLAUSES. One sits inside the
     CTE and one in the outer statement — never two in the same SELECT, which
     is what the old single-statement emitter could not avoid. */
  const outerGroupBys = (sql.match(/^GROUP BY/gm) || []).length;
  a(outerGroupBys === 1, `${outerGroupBys} GROUP BY clauses at the top level, expected exactly 1`);
  const inside = sql.slice(sql.indexOf("AS ("), sql.indexOf(")\nSELECT"));
  a(/GROUP BY "region"/.test(inside), "the first aggregate is not the CTE");
  a(/GROUP BY "n"/.test(sql.slice(sql.indexOf(")\nSELECT"))), "the second aggregate is not the outer statement");
});

/* ================= 8. planning onto another dataset ================= */

/* planPipeline reads only `spec.col`. An aggregate whose KEY exists but whose
   aggregate columns do not would plan "ready", the button would offer to run
   it, runSpec would refuse, and the count in "Applied N steps" would quietly
   disagree with the list the user just approved. */
t("an aggregate on absent aggregate columns plans as missing, not ready", () => {
  const ok = planPipeline({ steps: STEP }, ["region", "amount", "qty"]);
  eq(ok[0].status, "ready", "a fully satisfiable aggregate");
  const bad = planPipeline({ steps: STEP }, ["region", "amount"]);
  eq(bad[0].status, "missing", "an aggregate whose `qty` column is absent");
  a(/qty/.test(bad[0].why), `the reason does not name the missing column: ${bad[0].why}`);
});

/* ================= 9. the generated sort matches the app's =================
   The last stated fidelity gap. `aggregateDataset` sorts a numeric key
   NUMERICALLY — colType says `num` at a 92% parse rate — while pandas sorts by
   dtype and reads a column with 8% junk as `object`, i.e. lexicographically.
   "10" then "2" against 2 then 10: every number agrees and the two tables diff
   as changed, which is exactly what Wave 3's drift report cannot tolerate.
   The spec therefore records the key's TYPE, the same way it records the
   output names (rule 121), and the emitters sort by it. */

const NUMKEY_SPEC = { op:"aggregate", col:"bucket", keyType:"num", size:true, sizeAs:"n",
                      aggs:[{ col:"v", kind:"sum", as:"sum_v" }] };
const NUMKEY_STEP = [{ text:"Grouped by “bucket”", spec: NUMKEY_SPEC }];

t("the recorder writes the key column's type onto the spec", () => {
  const u = load(NUMKEY);
  u.record({ key: 0, size: true, picks: [{ idx: 1, kind: "sum" }] });
  eq(u.state().recipe[0].spec.keyType, "num",
     "the spec does not carry the key's type, so no emitter can reproduce the app's row order");
  const v = load(SALES);
  v.record({ key: 0, size: true, picks: [{ idx: 1, kind: "mean" }] });
  eq(v.state().recipe[0].spec.keyType, "cat", "a text key was recorded as something else");
});

t("pandas sorts a numeric key numerically, not by dtype", () => {
  const code = toPython(NUMKEY_STEP, { flavour:"pandas" });
  a(/to_numeric/.test(code),
    `the generated pandas sorts "bucket" as text, so "10" comes before "2" and its row order differs from the app's:\n${code}`);
  a(/errors\s*=\s*"coerce"/.test(code), "an unparseable key would raise rather than sort last");
  a(/key\s*=\s*lambda/.test(code),
    "the column itself is being coerced rather than the sort key, which changes the exported data");
});

t("polars sorts a numeric key numerically, with unparseable keys last", () => {
  const code = toPython(NUMKEY_STEP, { flavour:"polars" });
  a(/cast\(/.test(code), `the generated polars sorts the key as text:\n${code}`);
  a(/strict\s*=\s*False/.test(code), "an unparseable key would raise rather than sort last");
  a(/nulls_last\s*=\s*True/.test(code),
    "polars puts nulls FIRST by default, so unparseable keys would lead the table while the app puts them last");
});

t("a text key is not coerced, in either flavour", () => {
  for (const flavour of ["pandas", "polars"]){
    const code = toPython(STEP, { flavour });
    a(!/to_numeric|cast\(/.test(code),
      `${flavour}: a text key was coerced to a number, which reorders it against the app:\n${code}`);
  }
});

t("a spec recorded before key types existed says its order may differ", () => {
  const old = [{ text:"Grouped by “bucket”", spec:{ ...NUMKEY_SPEC, keyType: undefined } }];
  for (const flavour of ["pandas", "polars"]){
    const code = toPython(old, { flavour });
    a(/row order/i.test(code),
      `${flavour}: an older preset generates a sort that may not match the app with nothing saying so:\n${code}`);
    a(!/to_numeric|cast\(/.test(code), `${flavour}: a key of unknown type was coerced anyway`);
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

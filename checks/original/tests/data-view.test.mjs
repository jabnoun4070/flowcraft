/* Data — column statistics and the filter/view pipeline.
 * BACKLOG-DATA Wave 1 item 4.
 *
 * `colStats` feeds the overview, the inspector, the outlier panel and the
 * quality score. `rowMatches` and `viewIdx` decide which rows the user is
 * looking at — and therefore which rows every cleaning operation applies to,
 * since "keep only rows matching filters" and "remove rows matching filters"
 * both run through them. A fault here does not draw the wrong picture: it
 * deletes the wrong rows.
 *
 * Measured before this suite existed: `colStats`, `rowMatches` and `viewIdx`
 * could each be replaced by a constant and all 13 of Data's suites stayed
 * green.
 *
 * A COVERAGE pass (rule 109): the assertions pass against the code as found and
 * `_sabotage-data-view.mjs` is the evidence.
 *
 * Run against a different build with:  FC_DATA=… node data-view.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const grabFn = (n) => {
  const i = data.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (j < data.length){ if (data[j] === "{") d++; else if (data[j] === "}"){ d--; if (!d) break; } j++; }
  return data.slice(i, j + 1);
};
const grabConst = (n) => {
  const k = data.indexOf(`\nconst ${n} = `);
  if (k < 0) return `\nconst ${n} = null;`;
  let d = 0, j = k + 1;
  while (j < data.length){
    const ch = data[j];
    if ("{([".includes(ch)) d++; else if ("})]".includes(ch)) d--;
    else if (ch === ";" && d === 0) break;
    j++;
  }
  return data.slice(k, j + 1);
};

/* The module state these functions read is declared here rather than stubbed,
   so the real code runs against real variables and a sabotage on any of them
   is visible (rule 8). */
const PRE = `
let ds = null, colTypes = [], filters = [], searchQ = "";
let sortCol = -1, sortDir = 1, viewCache = null;
let statsCache = new Map();
` + grabConst("isMissing")
  + grabFn("toNum") + grabFn("inferType") + grabFn("quantile")
  + grabFn("colType") + grabFn("retype") + grabFn("invalidate")
  + grabFn("colStats") + grabFn("rowMatches") + grabFn("viewIdx") + grabFn("niceTicks");

let _E = null;
const api = (() => {
  try {
    return new Function(PRE + `
      return {
        load(columns, rows, forced){
          ds = { name:"t", columns, rows };
          colTypes = columns.map(()=>({}));
          retype();
          if (forced) for (const k in forced) colTypes[+k].forced = forced[k];
          filters = []; searchQ = ""; sortCol = -1; sortDir = 1;
          invalidate();
        },
        set(o){ if ("filters" in o) filters = o.filters; if ("searchQ" in o) searchQ = o.searchQ;
                if ("sortCol" in o) sortCol = o.sortCol; if ("sortDir" in o) sortDir = o.sortDir;
                invalidate(); },
        colStats, rowMatches, viewIdx, niceTicks, colType,
        rowAt: i => ds.rows[i],
      };
    `)();
  } catch (e){ _E = e; return null; }
})();
const U = () => { if (_E) throw _E; return api; };

const NUMS = [["a", "b"], [["1", "x"], ["2", "y"], ["3", "x"], ["", "z"], ["10", "x"]]];
const load = (...args) => { U().load(...args); return U(); };

/* ---------------- 1. column statistics ---------------- */

t("counts, missing and uniques are what they say", () => {
  const s = load(...NUMS).colStats(1);
  a(s.count === 5, `count is ${s.count}`);
  a(s.missing === 0, `missing is ${s.missing}`);
  a(s.uniques === 3, `uniques is ${s.uniques} — x, y, z`);
  const n = U().colStats(0);
  a(n.missing === 1, `a blank cell was not counted as missing: ${n.missing}`);
  a(n.count === 5, "count should be every row, present or not");
  /* Column a is 1, 2, 3, blank, 10 — so counting the blank as a value gives
     five uniques instead of four. `missing` is computed separately and cannot
     tell the two apart. */
  a(n.uniques === 4, `the blank cell was counted as a distinct value: ${n.uniques}`);
});

t("numeric summaries are computed on the present values only", () => {
  const s = load(...NUMS).colStats(0);
  a(s.type === "num", `column type is ${s.type}`);
  a(s.min === 1 && s.max === 10, `min/max are ${s.min}/${s.max}`);
  near(s.mean, 4, 1e-12, "mean of 1,2,3,10");
  near(s.median, 2.5, 1e-12, "median of 1,2,3,10");
  eq(s.nums, [1, 2, 3, 10], "the sorted numeric values");
});

/* A cell that is present but not a number — a stray word in a numeric column,
   which type inference tolerates up to 8% — must be dropped from the numeric
   summary, not carried through as a null that sorts to the front and becomes
   the minimum. The blank in NUMS cannot show this: `isMissing` removes it
   before `toNum` is ever asked. */
t("a present but non-numeric cell is dropped from the numeric summary", () => {
  const rows = [["5"], ["6"], ["7"], ["8"], ["9"], ["10"], ["11"], ["12"],
                ["13"], ["14"], ["15"], ["16"], ["oops"]];
  const s = load(["v"], rows).colStats(0);
  a(s.type === "num", `12 numbers and one word should still be a numeric column, got ${s.type}`);
  a(s.nums.length === 12, `the word survived into the numeric values: ${JSON.stringify(s.nums)}`);
  a(s.min === 5, `the minimum is ${s.min} — a null sorted to the front and became it`);
  a(s.nums.every(v => typeof v === "number"), "a null reached the numeric values");
});

/* The standard deviation is the SAMPLE one (n-1). Pinned because the
   difference is invisible on screen and changes every z-score and every
   outlier judgement built on it. */
t("the standard deviation divides by n-1, and survives a single value", () => {
  const s = load(["v"], [["2"], ["4"], ["4"], ["4"], ["5"], ["5"], ["7"], ["9"]]).colStats(0);
  near(s.mean, 5, 1e-12, "mean");
  near(s.std, 2.13808993529939, 1e-9, "sample standard deviation, not the population one (2.0)");
  const one = load(["v"], [["3"]]).colStats(0);
  a(Number.isFinite(one.std), `a single value gave std ${one.std}`);
});

t("quartiles, outliers, zeros and negatives", () => {
  const s = load(["v"], [["1"], ["2"], ["3"], ["4"], ["100"], ["0"], ["-5"]]).colStats(0);
  a(s.zeros === 1, `zeros is ${s.zeros}`);
  a(s.negatives === 1, `negatives is ${s.negatives}`);
  a(s.outliers >= 1, `100 was not counted as an outlier: ${s.outliers}`);
  a(s.q1 <= s.median && s.median <= s.q3, "quartiles are out of order");
});

t("skewness has the sign the tail has", () => {
  const right = load(["v"], [["1"], ["1"], ["1"], ["2"], ["9"]]).colStats(0);
  a(right.skew > 0, `a right tail gave skew ${right.skew}`);
  const left = load(["v"], [["9"], ["9"], ["9"], ["8"], ["1"]]).colStats(0);
  a(left.skew < 0, `a left tail gave skew ${left.skew}`);
});

t("a categorical column gets frequencies and no numeric summary", () => {
  const s = load(...NUMS).colStats(1);
  a(s.type !== "num", "a text column was typed numeric");
  a(s.mean === undefined, "a text column got a mean");
  /* The most frequent value must not merely be the first one SEEN. In NUMS
     "x" is both, so it cannot tell a sorted table from an unsorted one. */
  eq(s.top[0], ["x", 3], "the most frequent value");
  const c = load(["v"], [["rare"], ["common"], ["common"], ["common"]]).colStats(0);
  eq(c.top[0], ["common", 3], "the frequency table was not sorted by count");
});

/* The cache is keyed by column index and cleared by invalidate(). A stale
   entry means the panel shows the statistics of data that no longer exists. */
t("statistics are cached per column and cleared when the data changes", () => {
  const c = load(...NUMS);
  a(c.colStats(0).max === 10, "first read");
  c.load(["a"], [["1"], ["2"]]);
  a(c.colStats(0).max === 2, "a stale cached summary survived a reload");
});

/* ---------------- 2. row filtering ---------------- */

const withFilter = (op, val, val2) => {
  const c = load(...NUMS);
  c.set({ filters: [{ col: 0, op, val, val2 }] });
  return c.viewIdx();
};

t("each filter operator selects what it claims", () => {
  eq(withFilter(">", "2"), [2, 4], "greater than 2 is 3 and 10");
  eq(withFilter("<", "3"), [0, 1], "less than 3 is 1 and 2");
  eq(withFilter("between", "2", "3"), [1, 2], "between 2 and 3");
  eq(withFilter("equals", "2"), [1], "equals");
  eq(withFilter("notequals", "2"), [0, 2, 3, 4], "not equals");
  eq(withFilter("missing"), [3], "missing");
  eq(withFilter("notmissing"), [0, 1, 2, 4], "not missing");
  eq(withFilter("contains", "1"), [0, 4], "contains 1 is \"1\" and \"10\"");
  /* Equals must be exact: as a substring test, "1" would also match "10". */
  eq(withFilter("equals", "1"), [0], "equals matched a substring rather than the whole value");
  const c = load(["v"], [["Alpha"], ["beta"]]);
  c.set({ filters: [{ col: 0, op: "contains", val: "ALPHA" }] });
  eq(c.viewIdx(), [0], "contains became case-sensitive");
});

/* A cell that is not a number must fail a numeric comparison rather than be
   coerced — otherwise a blank row passes `> 2` and gets deleted by "remove
   rows matching filters". */
t("a non-numeric cell fails every numeric comparison", () => {
  /* The thresholds matter: `null > 0` is false anyway, so a `>` fixture cannot
     tell a real null check from its absence. `null < 999` is TRUE, and that is
     the row a "remove rows matching filters" would then delete. */
  a(!withFilter(">", "0").includes(3), "the blank row passed >");
  /* `null` coerces to 0, so `null > 0` is false and a zero threshold cannot
     tell the null check from its absence. `null > -1` is TRUE. */
  a(!withFilter(">", "-1").includes(3), "the blank row passed > against a negative threshold");
  a(!withFilter("<", "999").includes(3), "the blank row passed < — a filter would delete it");
  a(!withFilter("between", "-99", "999").includes(3), "the blank row passed between");
});

t("search looks across every column, case-insensitively", () => {
  const c = load(...NUMS);
  c.set({ searchQ: "Z" });
  eq(c.viewIdx(), [3], "search should match column b's z on the blank row");
  c.set({ searchQ: "nothing here" });
  eq(c.viewIdx(), [], "a search matching nothing should give no rows");
});

t("filters combine with each other and with search", () => {
  const c = load(...NUMS);
  c.set({ filters: [{ col: 1, op: "equals", val: "x" }], searchQ: "1" });
  eq(c.viewIdx(), [0, 4], "b equals x AND something contains 1");
});

/* ---------------- 3. the view ---------------- */

t("with no filter the view is every row, in order", () => {
  eq(load(...NUMS).viewIdx(), [0, 1, 2, 3, 4], "the unfiltered view");
});

t("sorting is numeric on a numeric column and textual otherwise", () => {
  const c = load(...NUMS);
  c.set({ sortCol: 0, sortDir: 1 });
  eq(c.viewIdx(), [3, 0, 1, 2, 4], "numeric ascending — 10 must come after 3, not after 1");
  c.set({ sortCol: 0, sortDir: -1 });
  eq(c.viewIdx(), [4, 2, 1, 0, 3], "numeric descending");
  c.set({ sortCol: 1, sortDir: 1 });
  eq(c.viewIdx().map(i => c.rowAt(i)[1]), ["x", "x", "x", "y", "z"], "textual ascending");
});

/* With only positive values a missing cell treated as 0 still sorts first, so
   NUMS cannot tell "missing sorts to the end" from "missing becomes zero".
   Negative values put zero in the middle, where the difference shows. */
t("missing values sort to one end rather than scattering through the data", () => {
  const c = load(["v"], [["-5"], [""], ["-1"], ["3"]]);
  c.set({ sortCol: 0, sortDir: 1 });
  eq(c.viewIdx(), [1, 0, 2, 3], "the blank should sort before -5, not between -1 and 3");
});

t("the view is cached, and the cache is dropped when anything changes", () => {
  const c = load(...NUMS);
  eq(c.viewIdx(), [0, 1, 2, 3, 4], "first view");
  c.set({ filters: [{ col: 0, op: ">", val: "2" }] });
  eq(c.viewIdx(), [2, 4], "a stale view survived a filter change");
  c.set({ filters: [] });
  eq(c.viewIdx(), [0, 1, 2, 3, 4], "a stale view survived the filter being removed");
});

/* ---------------- 4. axis ticks ---------------- */

t("niceTicks spans the data and uses round steps", () => {
  const ticks = U().niceTicks(0, 100, 5);
  a(Array.isArray(ticks) && ticks.length >= 2, `got ${JSON.stringify(ticks)}`);
  a(ticks[0] <= 0 && ticks[ticks.length - 1] >= 100, "the ticks do not span the data");
  const step = ticks[1] - ticks[0];
  a(ticks.every((v, i) => i === 0 || Math.abs((v - ticks[i - 1]) - step) < 1e-9), "the ticks are not evenly spaced");
  a(U().niceTicks(5, 5, 5).length >= 1, "a zero-width range produced no ticks");
  for (const [lo, hi] of [[0, 1], [-10, 10], [0.001, 0.002], [1e6, 1e6 + 1]])
    a(U().niceTicks(lo, hi, 5).every(Number.isFinite), `non-finite ticks for ${lo}..${hi}`);
});

/* ================= the filter operator prompt =================
   REPORTED FROM THE WALKTHROUGH, not found by a test: "filter always says
   Unknown operator". The whitelist was correct for every valid input — the
   fault was everything ADJACENT to valid. A prompt that asks for an
   "operator?" is answered by a person typing `>5` or `> 5`, and both were
   rejected by a message that named nothing about what it had received.
   Rule 57's shape in a UI: refusing is fine, refusing mutely is not. */
const parseFilterOp = new Function(grabFn("parseFilterOp") + "\nreturn parseFilterOp;")();

t("an operator typed with its value attached is accepted", () => {
  for (const [input, op, val] of [
    [">5", ">", "5"], ["> 5", ">", "5"], ["<100", "<", "100"], ["< 100", "<", "100"],
    [">-3", ">", "-3"], ["> 2.5", ">", "2.5"],
  ]){
    const r = parseFilterOp(input);
    a(!r.error, `${JSON.stringify(input)} was rejected: ${r.error}`);
    eq([r.op, r.val], [op, val], `parsing ${JSON.stringify(input)}`);
  }
});

t("a bare operator still works and asks for its value separately", () => {
  for (const o of ["contains", "equals", "notequals", ">", "<", "between", "missing", "notmissing"]){
    const r = parseFilterOp(o);
    a(!r.error, `${o} was rejected: ${r.error}`);
    eq(r.op, o, `bare ${o}`);
    a(r.val === "", `${o} invented a value: ${JSON.stringify(r.val)}`);
  }
});

t("the symbols people actually type are understood", () => {
  eq(parseFilterOp("=").op, "equals", "=");
  eq(parseFilterOp("==").op, "equals", "==");
  eq(parseFilterOp("!=").op, "notequals", "!=");
  eq(parseFilterOp("<>").op, "notequals", "<>");
  eq(parseFilterOp("= north").val, "north", "a value after =");
  eq(parseFilterOp("  >  5  ").op, ">", "surrounding whitespace");
  eq(parseFilterOp("CONTAINS").op, "contains", "case");
});

/* `>=` and `<=` are NOT supported by rowMatches, and pretending otherwise
   would silently apply the wrong comparison — worse than refusing (rule 108). */
t("an operator that exists but is not implemented says so specifically", () => {
  for (const o of [">=", "<="]){
    const r = parseFilterOp(o);
    a(r.error, `${o} was accepted, and rowMatches has no case for it`);
    a(/not supported|use /i.test(r.error), `the refusal of ${o} does not say what to use instead: ${r.error}`);
    a(!/unknown/i.test(r.error), `${o} is a known operator and should not be called unknown`);
  }
});

t("an unparseable answer names what it received", () => {
  const r = parseFilterOp("bucket > 5");
  a(r.error, "a whole expression was accepted as an operator");
  a(/bucket > 5/.test(r.error),
    `the refusal does not quote what the person typed, so they cannot see what went wrong: ${r.error}`);
});

t("every operator parseFilterOp returns is one rowMatches implements", () => {
  const cases = [...grabFn("rowMatches").matchAll(/case\s+"([^"]+)"/g)].map(m => m[1]);
  for (const o of ["contains","equals","notequals",">","<","between","missing","notmissing"]){
    const r = parseFilterOp(o);
    a(!r.error && cases.includes(r.op),
      `parseFilterOp accepts ${JSON.stringify(o)} but rowMatches has no case for ${JSON.stringify(r.op)}`);
  }
});

/* Rule 23, and the same hole D7 found in the Aggregate recorder: every
   assertion above calls `parseFilterOp` directly, so none of them protects the
   line that USES it. `opFilterPrompt` is DOM-bound — it calls `prompt` — and a
   build that parsed correctly and then went back to the raw text passed all
   six. Source-text pin, and it proves the wiring exists, not that it fires
   (rule 7); that it fires is the walkthrough's job. */
t("the prompt uses what parseFilterOp returned, not the raw text", () => {
  const src = grabFn("opFilterPrompt");
  a(/const r = parseFilterOp\(op\);/.test(src), "the prompt does not call parseFilterOp");
  a(/if \(r\.error\)\{ toast\(r\.error\); return; \}/.test(src),
    "the prompt does not surface parseFilterOp's reason, so a refusal is mute again");
  a(/const o = r\.op;/.test(src),
    "the operator is re-derived from the raw text instead of taken from the parse result");
  a(!/op\.trim\(\)\.toLowerCase\(\)/.test(src),
    "the raw prompt text is still being normalised in the handler, which is the bug this replaced");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

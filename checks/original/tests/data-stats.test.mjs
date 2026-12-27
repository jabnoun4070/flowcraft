/* Data — the numeric core, and the first sweepable suite this app has had.
 *
 * WHY THIS FILE EXISTS, measured rather than assumed. `SUITE-AUDIT.md` recorded
 * that no app but Pro has a sabotage sweep, so none of those suites has been
 * shown to fail. That was re-tested against this app directly:
 *
 *   pearson  -> return 0.5   : all 12 Data suites stayed green
 *   quantile -> return 0     : all 12 Data suites stayed green
 *
 * Every correlation and every percentile in the app can be replaced by a
 * constant and nothing notices. That is the shape of fault this project keeps
 * relearning to fear — not the one that breaks the screen, but the one that
 * hands you a number and lets you believe it.
 *
 * There are TWO pearsons: this one, inline in flowcraft-data.html, and an
 * exported one in flowcraft-dataml.js. Only the module's was tested, and they
 * do not agree on their contracts. Asserted below rather than silently
 * reconciled — which of the two is right is a decision about displayed
 * results, not a tidy-up (BACKLOG-DATA item 1).
 *
 * A COVERAGE pass, not a bug fix, so rule 16 reads differently here: most of
 * these assertions pass against the code as found, and the proof they are
 * worth anything is `_sabotage-data-stats.mjs`, not a red run. The one
 * exception is the Infinity case, which was red.
 *
 * Run against a different build with:  FC_DATA=… node data-stats.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const dataml = readFileSync(new URL("../flowcraft-dataml.js", import.meta.url), "utf8");
const grab = (src, n) => {
  for (const pre of ["\nfunction ", "\nexport function ", "\nasync function "]){
    const i = src.indexOf(pre + n + "(");
    if (i < 0) continue;
    let d = 0, j = i;
    while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
    return src.slice(i, j + 1).replace(/^\nexport /, "\n");
  }
  /* Several helpers are const-arrow rather than function declarations —
     `isMissing` here, `num` and `mean` in the module — and a grab that only
     knows the declaration form returns a throwing stub for them, which fails
     at lift time and takes every assertion with it. */
  const k = src.indexOf(`\nconst ${n} = `);
  if (k >= 0){
    /* Scan to the terminating semicolon at brace depth zero — a one-line arrow
       and a multi-line one with semicolons in its body both have to work, and
       a regex stopping at the first `;` produces a syntax error rather than a
       missing-function message. */
    let d = 0, j = k + 1;
    while (j < src.length){
      const ch = src[j];
      if (ch === "{" || ch === "(" || ch === "[") d++;
      else if (ch === "}" || ch === ")" || ch === "]") d--;
      else if (ch === ";" && d === 0) break;
      j++;
    }
    return src.slice(k, j + 1);
  }
  return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
};

/* `isMissing` is a helper inferType leans on; lifted with it so the type
   inference runs against the real definition rather than a friendlier stub. */
const NAMES = ["toNum", "isMissing", "inferType", "quantile", "pearson", "agg"];
let _U = null, _E = null;
const lift = () => {
  if (_E) throw _E;
  if (_U) return _U;
  try { _U = new Function(NAMES.map(n => grab(data, n)).join("\n") + `\nreturn { ${NAMES.join(",")} };`)(); }
  catch (e){ _E = e; throw e; }
  return _U;
};
const U = new Proxy({}, { get: (_, k) => lift()[k] });

/* ---------------- 1. reading a number out of a cell ---------------- */

t("toNum reads the numbers a spreadsheet actually contains", () => {
  const eq = (v, want) => a(U.toNum(v) === want,
    `toNum(${JSON.stringify(v)}) gave ${U.toNum(v)}, wanted ${want}`);
  eq("42", 42); eq("-3.5", -3.5); eq(".5", 0.5); eq("1e5", 100000);
  eq("1,234", 1234);          // thousands separator
  eq("1 000", 1000);          // and the space form of it
  eq(" 7 ", 7);
});

t("a cell that is not a number is null, not a guess", () => {
  for (const v of ["", " ", "abc", "--5", "1.2.3", null, undefined, true, false, "N/A", "-"])
    a(U.toNum(v) === null, `toNum(${JSON.stringify(v)}) gave ${U.toNum(v)} rather than null`);
});

/* MEASURED DEFECT. `isNaN("Infinity")` is false, so a cell reading Infinity
   became an infinite number — and an infinity in a column does not look
   broken. It makes the mean infinite, the standard deviation NaN, the
   correlation NaN and the chart axis unplottable, and every one of those
   renders as a value rather than an error. */
t("Infinity in a cell is not a number", () => {
  for (const v of ["Infinity", "-Infinity", "+Infinity", "infinity", " Infinity "])
    a(U.toNum(v) === null,
      `toNum(${JSON.stringify(v)}) gave ${U.toNum(v)} — an infinity in one cell makes the whole column's statistics meaningless`);
  a(Number.isFinite(U.toNum("1e308")), "a large but finite number was rejected");
  a(U.toNum("1e309") === null, "a literal that overflows to Infinity was accepted");
});

/* ---------------- 2. what type a column is ---------------- */

const col = (...v) => U.inferType(v);

t("column types follow the majority, not the first row", () => {
  a(col("1", "2", "3", "4", "5") === "num", "a numeric column was not read as numeric");
  a(col("a", "b", "c") === "cat", "a text column was not read as categorical");
  a(col("true", "false", "yes", "no") === "bool", "a boolean column was not read as boolean");
  a(col("2020-01-01", "2021-06-30", "1999-12-31") === "date", "a date column was not read as a date");
  a(col() === "cat", "an empty column threw or was not categorical");
});

/* Rule 72 — the thresholds are the thing under test, so the fixtures have to
   straddle them. 92% for numeric: 12 of 13 is above, 11 of 13 is below. */
t("one stray value does not change a column's type, and many do", () => {
  const nums = n => Array.from({ length: n }, (_, i) => String(i + 1));
  a(U.inferType([...nums(12), "oops"]) === "num", "12 numbers and one word was not numeric");
  a(U.inferType([...nums(11), "a", "b"]) !== "num", "11 numbers and two words was still numeric");
  a(U.inferType([...nums(12), "", "", ""]) === "num",
    "blank cells were counted against the column instead of skipped");
});

/* ---------------- 3. percentiles ---------------- */

t("quantile interpolates between the two neighbouring values", () => {
  const s = [1, 2, 3, 4, 5];
  a(U.quantile(s, 0) === 1, "q=0 is not the minimum");
  a(U.quantile(s, 1) === 5, "q=1 is not the maximum");
  a(U.quantile(s, 0.5) === 3, "the median of 1..5 is not 3");
  near(U.quantile([1, 2, 3, 4], 0.5), 2.5, 1e-12, "the median of an even-length set");
  near(U.quantile([0, 10], 0.25), 2.5, 1e-12, "an interpolated quartile");
  a(U.quantile([], 0.5) === null, "an empty column did not give null");
  a(U.quantile([7], 0.5) === 7, "a single value is not its own median");
});

/* The quartiles are what the box plot and the outlier bounds are built on, so
   they get a flat absolute check rather than only a derived one (rule 71). */
t("the quartiles of 1..9 are 3, 5 and 7 — flat bound", () => {
  const s = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  a(U.quantile(s, 0.25) === 3, `Q1 is ${U.quantile(s, 0.25)}`);
  a(U.quantile(s, 0.5) === 5, `the median is ${U.quantile(s, 0.5)}`);
  a(U.quantile(s, 0.75) === 7, `Q3 is ${U.quantile(s, 0.75)}`);
});

/* ---------------- 4. correlation ---------------- */

t("pearson is 1, -1 and 0 where it should be", () => {
  near(U.pearson([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]), 1, 1e-12, "a perfect positive relation");
  near(U.pearson([1, 2, 3, 4, 5], [10, 8, 6, 4, 2]), -1, 1e-12, "a perfect negative relation");
  near(U.pearson([1, 2, 3, 4], [2, 1, 1, 2]), 0, 1e-12, "no relation");
});

/* A known value, so a transform that merely preserves the signs of the
   extremes cannot pass (rule 71's flat twin, applied to a statistic). */
t("a known correlation comes out at its known value", () => {
  near(U.pearson([1, 2, 3, 4, 5], [2, 1, 4, 3, 5]), 0.8, 1e-9, "r for a mildly noisy pair");
  near(U.pearson([10, 20, 30], [1, 3, 2]), 0.5, 1e-9, "r for three points");
});

t("pearson refuses rather than inventing a number", () => {
  a(U.pearson([1, 2], [3, 4]) === null, "two points produced a correlation");
  a(U.pearson([], []) === null, "an empty pair produced a correlation");
  a(U.pearson([5, 5, 5, 5], [1, 2, 3, 4]) === null,
    "a constant column produced a correlation, which is a division by zero dressed up as a result");
});

/* Rule 53 — the same statistic is implemented twice, and until D5 the two
   copies disagreed on three points. The disagreement is now GONE rather than
   recorded, and this asserts they agree so a fix applied to one and not the
   other is caught.

   Why the duplicate survives at all: the module reaches the page only through
   a `<script type="module">` that sets `window.ML`, and the classic script
   holding `corrSVG` cannot import it — an ES module import fails outright from
   `file://`, which is why every use of ML is guarded. The duplication is
   structural. What could be removed was the difference.

   The contract, and why each half was chosen:
     * `null` as the refusal sentinel. MEASURED, not preferred: the app's
       callers test `r != null` and `NaN == null` is false, so a NaN would
       print as the text "NaN" in a heatmap cell; the module's callers test
       `Number.isFinite(r)` and `Number.isFinite(null)` is ALSO false, so they
       work under either. `null` is the only sentinel both already handle.
     * unusable values dropped PAIRWISE inside the function.
     * mismatched lengths defended rather than trusted. */
t("the two pearson implementations agree, on every point they used to differ on", () => {
  const M = new Function(
    grab(dataml, "num") + grab(dataml, "mean") + grab(dataml, "pearson") + "\nreturn pearson;")();
  const both = (xs, ys) => [U.pearson(xs, ys), M(xs, ys)];
  const agree = (xs, ys, what) => {
    const [app, mod] = both(xs, ys);
    if (app === null || mod === null) a(app === mod, `${what}: app ${app}, module ${mod}`);
    else a(Math.abs(app - mod) < 1e-9, `${what}: app ${app}, module ${mod}`);
  };
  agree([1, 2, 3, 4, 5], [2, 4, 6, 8, 10], "a clean pair");
  agree([1, 2, 3, 4, 5], [2, 1, 4, 3, 5], "a noisy pair");
  /* The three points they used to part company on. */
  agree([1, 2], [3, 4], "too few points — the refusal sentinel");
  agree([1, 2, 3, 4, 5], [2, 4, 6], "mismatched lengths");
  agree([1, 2, 3, 4, null], [2, 4, 6, 8, 10], "a null in the data — pairwise cleaning");
  agree([1, 2, 3, 4, "x"], [2, 4, 6, 8, 10], "a non-numeric cell");
  agree([5, 5, 5, 5], [1, 2, 3, 4], "a constant column");
  /* And the sentinel itself, stated flatly in both, because "they agree" is
     satisfied by both being wrong together (rule 72). */
  a(U.pearson([1, 2], [3, 4]) === null, "the app's refusal sentinel is not null");
  a(M([1, 2], [3, 4]) === null, "the module's refusal sentinel is not null");
});

/* Both callers of the inline copy pre-clean their input, so pairwise cleaning
   changes no number on screen — measured over 20,000 generated pairs, zero
   differ. What it changes is the case a caller gets WRONG. Before D5 a null in
   the data coerced to 0 and destroyed the correlation silently, and raw string
   cells were concatenated by `reduce((a,b)=>a+b,0)` into one long number,
   producing a plausible near-perfect r from nonsense. */
t("pearson cleans its own input rather than trusting the caller", () => {
  near(U.pearson([1, 2, 3, 4, null], [2, 4, 6, 8, 10]), 1, 1e-12,
    "a null was treated as zero instead of dropping the pair");
  near(U.pearson(["1", "2", "3", "4"], ["2", "4", "6", "9"]), 0.99437617, 1e-6,
    "string cells were summed as text — the old code reported 0.9999998 here");
  a(U.pearson([1, 2, null, null], [2, 4, 6, 8]) === null,
    "two usable pairs after cleaning should refuse, not report a correlation");
  near(U.pearson([1, 2, 3, 4, 5], [2, 4, 6], 0), 1, 1e-12,
    "a mismatched length was not truncated to the shorter of the two");
});

/* ---------------- 5. the duplication itself ---------------- */

t("both copies of pearson are still where the audit found them", () => {
  a(/\nfunction pearson\(xs,ys\)\{/.test(data), "the app's inline pearson has moved or gone");
  a(/\nexport function pearson\(xs, ys\)/.test(dataml), "the module's pearson has moved or gone");
  /* The duplication is structural — see above — so it is pinned rather than
     removed, and the agreement assertion above is what keeps a fix applied to
     one from missing the other (rule 53). */
});

/* ---------------- 6. aggregation ---------------- */

/* MEASURED DEFECT. `agg` used `Math.min(...ns)`, spreading the whole column
   into an argument list. 125,000 values were fine; 200,000 threw RangeError:
   Maximum call stack size exceeded. Every bar or line chart with a min or max
   aggregate over a large CSV failed, while the same chart with sum or mean
   worked — so it looked like a chart-type problem rather than a size one. */
t("aggregation survives a column larger than the argument limit", () => {
  const big = Array.from({ length: 200000 }, (_, i) => i);
  a(U.agg(big, "min") === 0, "min over 200,000 values");
  a(U.agg(big, "max") === 199999, "max over 200,000 values");
  a(U.agg(big, "sum") === 19999900000, "sum over 200,000 values");
});

t("each aggregate does what it says, and skips missing values", () => {
  const v = [1, 2, 3, 4];
  a(U.agg(v, "sum") === 10, "sum"); a(U.agg(v, "mean") === 2.5, "mean");
  a(U.agg(v, "min") === 1, "min");  a(U.agg(v, "max") === 4, "max");
  a(U.agg(v, "median") === 2.5, "the default aggregate should be the median");
  a(U.agg([1, null, 3], "sum") === 4, "nulls were counted into the sum");
  a(U.agg([1, null, 3], "min") === 1, "nulls were compared as values");
  a(U.agg([1, null, 3], "mean") === 2, "the mean divided by the unfiltered length, not the count of real values");
  /* Lexical and numeric order agree on 1..4, so that fixture cannot tell a
     numeric sort from a default one. These disagree: lexically [10, 2, 9],
     numerically [2, 9, 10]. */
  a(U.agg([10, 9, 2], "median") === 9, `the median sorted lexically: got ${U.agg([10, 9, 2], "median")}`);
  a(U.agg([100, 9, 20], "median") === 20, "the median sorted lexically on three digits");
  a(U.agg([], "sum") === null, "an empty column did not give null");
  a(U.agg([null, null], "mean") === null, "an all-missing column did not give null");
});

t("negative values are not confused with missing ones", () => {
  a(U.agg([-5, -1, -3], "min") === -5, "min over negatives");
  a(U.agg([-5, -1, -3], "max") === -1, "max over negatives");
  a(U.agg([0, -1], "min") === -1, "zero was treated as missing");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

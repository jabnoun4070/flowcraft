/* Pro's table formula engine — `evalCell`, `evalArith`, and the aggregate and
 * statistics functions behind them.
 *
 * Rule 109: this is a COVERAGE suite. Nothing in the estate referenced
 * `evalCell`, `evalArith`, `AGG_FNS` or `tableComputed` before this file, so
 * most assertions pass against the code as found by design, and the sweep
 * (_sabotage-pro-audit.mjs) is the evidence that they are worth having.
 *
 * Rule 108 is why it exists at all. Pro is a drawing tool, so the reflex is to
 * rank its faults by what they look like — but a table cell reporting the wrong
 * number looks exactly like a table cell reporting the right one. This engine
 * carries SUM, AVERAGE, MEDIAN, STDEV, PERCENTILE, CORREL, SLOPE and RSQ, and
 * a user reads those the way they read Data's.
 *
 * Two reds when written, both BEHAVIOUR:
 *   - an aggregate over a range with no numbers in it reported 0, so an
 *     average of nothing read as a real zero. MIN and MAX already return NaN
 *     here precisely so it surfaces as #ERR; the comment in the source says
 *     "0 would look like a real minimum". The same argument applies unchanged
 *     to AVERAGE, MEDIAN, STDEV, STDEVP, VAR and VARP, and none of them did it.
 *   - the same over a column of words.
 */
import { readFileSync } from "node:fs";
import { grabBand } from "./_lift.mjs";

const PRO = process.env.FC_PRO || new URL("../flowcraft-pro.html", import.meta.url);
const pro = readFileSync(PRO, "utf8");

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, tol, m) => a(Math.abs(x - y) <= tol, `${m}: ${x} vs ${y}`);

/* The whole sheet-maths band in one lift: colIdx … tableComputed. Lifting the
   band rather than a list of names keeps the harness honest about what it is
   testing — if a helper moves out of the band the lift fails loudly. */
const F = new Function(grabBand(pro, "function colIdx(a){", "/* The drawing itself is flowcraft-chart.js. */") +
  "\nreturn { evalCell, evalArith, tableComputed, quantile, pearson, linreg, sampleStd, parseNum, fmtNum, AGG_FNS, isCellErr };")();

const cell = (rows, r, c) => F.evalCell({ data: rows }, r, c, new Set());
const one = expr => cell([["3", "4"], ["5", "6"], [expr]], 2, 0);

/* ---------- arithmetic ---------- */

t("precedence and grouping", () => {
  a(one("=1+2*3") === "7", one("=1+2*3"));
  a(one("=(1+2)*3") === "9", one("=(1+2)*3"));
  a(one("=2+3^2") === "11", one("=2+3^2"));
});

t("exponentiation is right-associative", () => {
  a(one("=2^3^2") === "512", `2^3^2 came out ${one("=2^3^2")}, expected 512`);
});

t("division and modulo by zero report #DIV/0!, not Infinity or NaN", () => {
  a(one("=1/0") === "#DIV/0!", one("=1/0"));
  a(one("=1%0") === "#DIV/0!", one("=1%0"));
});

t("a trailing percent divides by a hundred", () => {
  a(one("=50%") === "0.5", one("=50%"));
  a(one("=50%*2") === "1", one("=50%*2"));
  a(one("=1+50%") === "1.5", one("=1+50%"));
});

/* Rule 161: the percent rewrite is a generated-looking literal whose
   neighbourhood is easy to match and whose BEHAVIOUR is the whole point, so it
   is run here against inputs that must rewrite and inputs that must not. */
t("a percent followed by an operand is the modulo operator", () => {
  a(one("=10%3") === "1", `10%3 came out ${one("=10%3")}`);
  a(one("=(10)%3") === "1", `(10)%3 came out ${one("=(10)%3")}`);
  a(one("=10%3") === one("=MOD(10,3)"), `10%3 and MOD(10,3) disagree: ${one("=10%3")} vs ${one("=MOD(10,3)")}`);
  a(cell([["10", "=A1%3"]], 0, 1) === "1", cell([["10", "=A1%3"]], 0, 1));
});

t("malformed input is an error, not a silent partial answer", () => {
  a(F.isCellErr(one("=1+")), one("=1+"));
  a(F.isCellErr(one("=(1+2")), one("=(1+2"));
  a(F.isCellErr(one("=2 3")), `"=2 3" came out ${one("=2 3")}`);
});

t("comparisons collapse to 1 and 0", () => {
  a(one("=3>2") === "1", one("=3>2"));
  a(one("=3<=2") === "0", one("=3<=2"));
  a(one("=2=2") === "1", one("=2=2"));
  a(one("=2<>2") === "0", one("=2<>2"));
});

/* ---------- references ---------- */

t("a cell reference reads the cell", () => {
  a(cell([["10", "=A1*2"]], 0, 1) === "20", cell([["10", "=A1*2"]], 0, 1));
});

t("an absolute reference is the same reference", () => {
  a(cell([["10", "=$A$1*2"]], 0, 1) === "20", cell([["10", "=$A$1*2"]], 0, 1));
});

t("a range sums down a column", () => {
  a(cell([["1"], ["2"], ["3"], ["=SUM(A1:A3)"]], 3, 0) === "6",
    cell([["1"], ["2"], ["3"], ["=SUM(A1:A3)"]], 3, 0));
});

t("a whole-column range stops at the last row and excludes the formula's own cell", () => {
  a(cell([["1"], ["2"], ["3"], ["=SUM(A:A)"]], 3, 0) === "6",
    cell([["1"], ["2"], ["3"], ["=SUM(A:A)"]], 3, 0));
});

t("a range that starts past the table is #REF, not a clamped plausible answer", () => {
  a(cell([["1", "=SUM(A9:A12)"]], 0, 1) === "#REF", cell([["1", "=SUM(A9:A12)"]], 0, 1));
});

t("a cell that refers to itself is #CYCLE", () => {
  a(cell([["=A1+1"]], 0, 0) === "#CYCLE", cell([["=A1+1"]], 0, 0));
});

t("arithmetic on a text cell is #VALUE, not zero", () => {
  a(cell([["alpha", "=A1*2"]], 0, 1) === "#VALUE", cell([["alpha", "=A1*2"]], 0, 1));
});

t("an error propagates through a reference instead of becoming a number", () => {
  a(F.isCellErr(cell([["=1/0"], ["=A1+1"]], 1, 0)), cell([["=1/0"], ["=A1+1"]], 1, 0));
});

/* ---------- aggregates over nothing ---------- */

const blanks = fn => cell([["", `=${fn}(A1:A3)`], [""], [""]], 0, 1);
const words = fn => cell([["alpha", `=${fn}(A1:A3)`], ["beta"], ["gamma"]], 0, 1);

t("SUM and COUNT over an empty range are 0 — that is the right answer", () => {
  a(blanks("SUM") === "0", blanks("SUM"));
  a(blanks("COUNT") === "0", blanks("COUNT"));
});

t("an average, median or spread over NO numbers is an error, not zero", () => {
  for (const fn of ["AVERAGE", "AVG", "MEAN", "MEDIAN", "STDEV", "STDEVP", "VAR", "VARP"])
    a(F.isCellErr(blanks(fn)), `${fn} over an empty range reported ${blanks(fn)}`);
});

t("the same over a column of words", () => {
  for (const fn of ["AVERAGE", "MEDIAN", "STDEV"])
    a(F.isCellErr(words(fn)), `${fn} over text reported ${words(fn)}`);
});

t("MIN and MAX already refused, and still do", () => {
  a(F.isCellErr(blanks("MIN")), blanks("MIN"));
  a(F.isCellErr(blanks("MAX")), blanks("MAX"));
});

t("an aggregate over real numbers is unaffected", () => {
  const rows = [["2", "=AVERAGE(A1:A4)"], ["4"], ["6"], ["8"]];
  a(cell(rows, 0, 1) === "5", cell(rows, 0, 1));
  a(cell([["2", "=MEDIAN(A1:A4)"], ["4"], ["6"], ["8"]], 0, 1) === "5", "median of 2,4,6,8");
});

/* ---------- statistics, against an independent computation ---------- */

const xs = [1, 2, 3, 4, 5, 6, 7, 9], ys = [2, 4, 5, 4, 5, 7, 8, 10];
const mean = v => v.reduce((x, y) => x + y, 0) / v.length;

t("pearson agrees with the textbook formula", () => {
  const ma = mean(xs), mb = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - ma) * (ys[i] - mb); sxx += (xs[i] - ma) ** 2; syy += (ys[i] - mb) ** 2; }
  near(F.pearson(xs, ys), sxy / Math.sqrt(sxx * syy), 1e-12, "pearson");
});

t("a quantile interpolates between the bracketing order statistics", () => {
  near(F.quantile(xs, 0.25), 2.75, 1e-12, "q25");
  near(F.quantile(xs, 0.5), 4.5, 1e-12, "median");
  near(F.quantile(xs, 1), 9, 1e-12, "max");
});

t("the sample standard deviation divides by n-1", () => {
  const m = mean(xs);
  near(F.sampleStd(xs), Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1)), 1e-12, "stdev");
  a(F.sampleStd([5]) === 0, "a single value has no sample spread");
});

t("the regression line reproduces the points it was fitted to", () => {
  const r = F.linreg([3, 5, 7, 9], [1, 2, 3, 4]);   // y = 2x + 1
  near(r.m, 2, 1e-12, "slope");
  near(r.b, 1, 1e-12, "intercept");
  near(r.r2, 1, 1e-12, "r2");
});

t("CORREL, SLOPE, INTERCEPT and RSQ reach those implementations from a cell", () => {
  const rows = [["1", "3", "=CORREL(A1:A4,B1:B4)", "=SLOPE(B1:B4,A1:A4)", "=INTERCEPT(B1:B4,A1:A4)"],
                ["2", "5"], ["3", "7"], ["4", "9"]];
  near(+cell(rows, 0, 2), 1, 1e-9, "CORREL of a perfect line");
  near(+cell(rows, 0, 3), 2, 1e-9, "SLOPE");
  near(+cell(rows, 0, 4), 1, 1e-9, "INTERCEPT");
});

t("PERCENTILE accepts both 0.9 and 90", () => {
  const rows = [["1", "=PERCENTILE(A1:A5,0.5)", "=PERCENTILE(A1:A5,50)"], ["2"], ["3"], ["4"], ["5"]];
  a(cell(rows, 0, 1) === cell(rows, 0, 2), `${cell(rows, 0, 1)} vs ${cell(rows, 0, 2)}`);
  near(+cell(rows, 0, 1), 3, 1e-9, "median of 1..5");
});

t("nested calls resolve innermost first", () => {
  const rows = [["1.234", "=ROUND(AVERAGE(A1:A3),2)"], ["2.345"], ["3.456"]];
  near(+cell(rows, 0, 1), 2.35, 1e-9, "ROUND(AVERAGE(...),2)");
});

t("a call nest deeper than the guard is an error, not a fall-through", () => {
  a(F.isCellErr(one("=" + "ABS(".repeat(70) + "1" + ")".repeat(70))), "deep nest");
});

/* ---------- the whole table ---------- */

t("tableComputed evaluates every cell and leaves literals alone", () => {
  const out = F.tableComputed({ data: [["1", "2", "=A1+B1"], ["text", "", "=SUM(A1:B1)"]] });
  a(out[0][2] === "3", out[0][2]);
  a(out[1][0] === "text", out[1][0]);
  a(out[1][2] === "3", out[1][2]);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

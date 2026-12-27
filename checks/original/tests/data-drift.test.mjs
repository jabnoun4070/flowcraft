/* Data — the drift report. BACKLOG-DATA Wave 3 item 3, and the thesis the
 * whole backlog is organised around: work that carries forward.
 *
 * A BEHAVIOUR pass (rule 109). Every assertion was red against D8 because the
 * function did not exist.
 *
 * ---- WHAT THIS IS, AND THE DECISIONS IT RESTS ON -----------------------
 *
 * A pipeline preset carries a profile of the data it was authored against
 * (D8). `driftReport` compares that profile to a NEW dataset and says what
 * changed. It is the answer to "I ran last month's recipe on this month's
 * export and the numbers look odd" — which is the failure this app exists to
 * catch, because nothing on screen says anything is wrong (rule 108).
 *
 *  1. INPUT-SIDE, one profile. The comparison is authored-against versus
 *     handed-now, taken before the recipe runs. A mid-recipe profile would
 *     need the aggregate-as-a-step decision; this does not, and the useful
 *     report does not want it.
 *  2. It reports FINDINGS, not a diff. A diff of two profiles is noise — every
 *     count moves. A finding is a thing a person would act on, carries a
 *     level, and names the column.
 *  3. It says what it CANNOT know. A capped category set (D8's
 *     `categoriesTruncated`) cannot answer "is this category new?", so the
 *     report emits an explicit `unknown` finding rather than diffing the two
 *     lists and reporting the truncated members as removed. Silence would be a
 *     wrong answer; a diff would be a worse one.
 *  4. Thresholds are ARGUMENTS with defaults, not constants, because "moved
 *     enough to mention" is a judgement that differs per dataset — and because
 *     a constant cannot be tested at its boundary without editing the source.
 *  5. Order is deterministic: findings sort by column index then kind, so two
 *     runs over the same pair produce byte-identical reports. The whole point
 *     is comparing this month's report to last month's.
 *
 * Run against a different build with:
 *   FC_DATA=… FC_DATAML=… node data-drift.test.mjs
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

const MLPRE = grabConstFrom(ml, "num") + grabConstFrom(ml, "isBlank")
  + grabConstFrom(ml, "colVals") + grabConstFrom(ml, "numVals")
  + grabConstFrom(ml, "quantile") + grabConstFrom(ml, "mean") + grabConstFrom(ml, "std")
  + grabConstFrom(ml, "isMissingCell") + grabConstFrom(ml, "numCell")
  + grabConstFrom(ml, "PROFILE_CATEGORY_CAP") + grabConstFrom(ml, "DRIFT_DEFAULTS")
  + grabFrom(ml, "datasetProfile");
const lift = (name) => new Function(MLPRE + grabFrom(ml, name) + `\nreturn ${name};`)();

let _E = null, datasetProfile, driftReport;
try { datasetProfile = lift("datasetProfile"); driftReport = lift("driftReport"); }
catch (e) { _E = e; }
const need = () => { if (_E) throw _E; };

/* The app's own type rule, lifted rather than restated, so the profile under
   test and the dataset it is compared against are typed the same way. */
const appTypes = (() => {
  const src = grabConstFrom(data, "isMissing") + grabFrom(data, "toNum") + grabFrom(data, "inferType");
  const inferType = new Function(src + "\nreturn inferType;")();
  return ds => ds.columns.map((_, i) => inferType(ds.rows.map(r => r[i])));
})();

const mk = (columns, rows) => ({ columns, rows });
const profOf = (ds) => datasetProfile(ds, appTypes(ds), { name: "base" });
const run = (base, next, opts) => driftReport(profOf(base), next, appTypes(next), opts);
const kinds = (r) => r.findings.map(x => x.kind);
const of = (r, kind) => r.findings.filter(x => x.kind === kind);

/* Rule 72: a numeric column of 20 clean values, so a LATER dataset can differ
   in exactly one respect at a time and the finding it produces is unambiguous.
   Anything smaller and a changed median also changes the missing rate. */
const nums = (n, f) => Array.from({ length: n }, (_, i) => String(f(i)));
const BASE = mk(["region", "amount"],
  nums(20, i => 10 + i).map((v, i) => [["north", "south", "east"][i % 3], v]));

/* ================= 1. no drift ================= */

t("driftReport exists and reports nothing when the data has not moved", () => {
  need();
  const r = run(BASE, BASE);
  eq(r.findings, [], "an identical dataset produced findings");
  a(r.ok === true, "an identical dataset was not reported as ok");
});

t("the report is deterministic, so two months of reports can be compared", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.concat([["west", "999"]]));
  const one = JSON.stringify(run(BASE, next).findings);
  const two = JSON.stringify(run(BASE, next).findings);
  eq(one, two, "two runs over the same pair disagreed");
});

/* ================= 2. the shape of the table ================= */

t("a column the recipe needs and the new file lacks is the loudest finding", () => {
  need();
  const next = mk(["region"], BASE.rows.map(r => [r[0]]));
  const fs = of(run(BASE, next), "column-missing");
  a(fs.length === 1, `expected one missing column, got ${JSON.stringify(kinds(run(BASE, next)))}`);
  eq(fs[0].col, "amount", "which column went missing");
  eq(fs[0].level, "error", "a column the recipe reads being absent is not a warning");
});

t("a column the new file has and the profile does not is reported, but quietly", () => {
  need();
  const next = mk(["region", "amount", "extra"], BASE.rows.map(r => [...r, "x"]));
  const fs = of(run(BASE, next), "column-new");
  eq(fs.map(x => x.col), ["extra"], "which column is new");
  a(fs[0].level === "info", "a new column does not break a recipe and should not read as an error");
});

t("a column whose type changed under the same name is reported", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.map(r => [r[0], "v" + r[1]]));
  const fs = of(run(BASE, next), "type-changed");
  eq(fs.map(x => x.col), ["amount"], "which column changed type");
  a(/num/.test(fs[0].detail) && /cat/.test(fs[0].detail),
    `the finding does not say what it changed from and to: ${fs[0].detail}`);
});

/* ================= 3. the three findings Wave 3 named ================= */

t("new category members are named, because that is what breaks a mapping", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.concat([["WEST", "5"], ["west", "6"]]));
  const fs = of(run(BASE, next), "categories-new");
  eq(fs.map(x => x.col), ["region"], "which column gained categories");
  eq(fs[0].values.sort(), ["WEST", "west"], "the new members are not listed");
  a(/region/.test(fs[0].title), "the finding does not name the column in its title");
});

t("categories that disappeared are reported separately from ones that appeared", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.filter(r => r[0] !== "east"));
  const fs = of(run(BASE, next), "categories-gone");
  eq(fs.map(x => x.col), ["region"], "which column lost categories");
  eq(fs[0].values, ["east"], "the departed members are not listed");
  eq(of(run(BASE, next), "categories-new"), [], "a departure was also reported as an arrival");
});

t("a parse failure rate that was zero and is not any more is reported", () => {
  need();
  /* The case Wave 3 names by hand: the column still types as numeric, still
     has no missing values, and 3 of 20 cells have quietly stopped parsing. */
  /* ONE cell in twenty, not three: three is 85% parseable and `inferType`
     needs 92%, so the column would stop being numeric and this would be
     testing the type-changed path instead. Wave 3's own example is 4%. */
  const rows = BASE.rows.map((r, i) => [r[0], i < 1 ? r[1] + "kg" : r[1]]);
  const next = mk(["region", "amount"], rows);
  eq(appTypes(next)[1], "num", "the fixture stopped being numeric, so it tests something else");
  const fs = of(run(BASE, next), "parse-rate");
  eq(fs.map(x => x.col), ["amount"], "which column started failing to parse");
  a(/0%/.test(fs[0].detail) && /5%/.test(fs[0].detail),
    `the finding does not give both rates: ${fs[0].detail}`);
  a(fs[0].level === "warn", "a column that silently stopped parsing is at least a warning");
});

t("a median that moved beyond the threshold is reported, and one that has not is not", () => {
  need();
  const shifted = mk(["region", "amount"], BASE.rows.map(r => [r[0], String(+r[1] * 10)]));
  eq(of(run(BASE, shifted), "median-moved").map(x => x.col), ["amount"], "a tenfold shift");
  const nudged = mk(["region", "amount"], BASE.rows.map((r, i) => [r[0], String(+r[1] + (i === 0 ? 1 : 0))]));
  eq(of(run(BASE, nudged), "median-moved"), [], "a one-cell nudge was reported as drift");
});

t("a missing rate that jumped is reported", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.map((r, i) => [r[0], i < 8 ? "" : r[1]]));
  const fs = of(run(BASE, next), "missing-rate");
  eq(fs.map(x => x.col), ["amount"], "which column got emptier");
  a(fs[0].level === "warn", "a column going 0% to 40% empty is at least a warning");
});

t("a row count that collapsed is reported", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.slice(0, 2));
  const fs = of(run(BASE, next), "row-count");
  a(fs.length === 1, `expected a row-count finding, got ${JSON.stringify(kinds(run(BASE, next)))}`);
  a(/20/.test(fs[0].detail) && /2/.test(fs[0].detail), `the finding does not give both counts: ${fs[0].detail}`);
});

/* ================= 4. what it refuses to guess ================= */

/* The one thing that separates this from a diff. D8 caps a category set at 50
   and records `categoriesTruncated`. Diffing a truncated list would report
   every member beyond the cap as REMOVED — dozens of confident, wrong
   findings. Silence would be a quieter wrong answer. Saying so is the only
   honest option (rule 57). */
t("a truncated category set produces an admission, not a diff", () => {
  need();
  const wide = mk(["id"], Array.from({ length: 300 }, (_, i) => ["v" + i]));
  const p = profOf(wide);
  a(p.columns[0].categoriesTruncated === true, "the fixture's category set was not truncated");
  const next = mk(["id"], Array.from({ length: 300 }, (_, i) => ["w" + i]));
  const r = driftReport(p, next, appTypes(next));
  eq(of(r, "categories-gone"), [], "a truncated set was diffed and its unseen members reported as removed");
  const un = of(r, "categories-unknown");
  eq(un.map(x => x.col), ["id"], "the report does not admit it cannot compare this column");
  a(un[0].level === "info", "an admission of ignorance is not a warning about the data");
});

t("a column with no numeric summary is not compared as if it had one", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.map(r => ["z" + r[0], r[1]]));
  const r = run(BASE, next);
  eq(of(r, "median-moved"), [], "a categorical column was compared on its median");
  eq(of(r, "parse-rate"), [], "a categorical column was compared on its parse rate");
});

t("thresholds are arguments, so the boundary can be tested without editing the source", () => {
  need();
  const next = mk(["region", "amount"], BASE.rows.map((r, i) => [r[0], i < 2 ? "" : r[1]]));
  eq(of(run(BASE, next, { missing: 0.5 }), "missing-rate"), [], "a 10% jump fired against a 50% threshold");
  eq(of(run(BASE, next, { missing: 0.05 }), "missing-rate").map(x => x.col), ["amount"],
     "a 10% jump did not fire against a 5% threshold");
});

t("a profile from a preset that has none is refused rather than compared to nothing", () => {
  need();
  for (const bad of [null, undefined, {}, { columns: "nope" }]){
    let msg = null;
    try { driftReport(bad, BASE, appTypes(BASE)); } catch (e) { msg = e.message; }
    a(msg, `driftReport accepted ${JSON.stringify(bad)} as a profile`);
    a(/profile/i.test(msg), `the refusal is not about the profile: ${msg}`);
  }
});

t("a types array that does not match the new dataset is refused", () => {
  need();
  let msg = null;
  try { driftReport(profOf(BASE), BASE, ["num"]); } catch (e) { msg = e.message; }
  a(msg && /column/i.test(msg), `a one-element types array for a 2-column dataset was accepted: ${msg}`);
});

/* ================= 5. cases the first sweep pass proved were not covered ==
   Every assertion below exists because a sabotage SURVIVED the fixtures above:
   each one made two candidate implementations produce identical output, which
   is rule 72 in its purest form. */

t("a column whose type changed is not then compared on rules that no longer hold", () => {
  need();
  /* cat -> num. Comparing anyway would diff the old category set against the
     new numbers and report every value as both arrived and departed — three
     confident findings about a column whose real problem is one. */
  const next = mk(["region", "amount"], BASE.rows.map((r, i) => [String(i), r[1]]));
  eq(kinds(run(BASE, next)), ["type-changed"],
     "a type change produced follow-on findings from comparisons the change invalidated");
});

t("a truncated set in the PROFILE stops the comparison, not just one in the new file", () => {
  need();
  const wide = mk(["id"], Array.from({ length: 300 }, (_, i) => ["v" + i]));
  const narrow = mk(["id"], [["a"], ["b"], ["c"]]);
  const r = driftReport(profOf(wide), narrow, appTypes(narrow));
  eq(of(r, "categories-gone"), [],
     "the profile's set was capped but was diffed anyway, reporting its unrecorded values as removed");
  eq(of(r, "categories-unknown").map(x => x.col), ["id"], "the report does not admit it cannot compare");
});

t("the parse rate is measured against present cells, not against the whole column", () => {
  need();
  /* 20 rows: 6 blank, 14 present, 1 of those unparseable. Against present that
     is 7%; against the whole column 5%. Both clear the threshold, so only the
     NUMBER in the finding can tell the two denominators apart. Six blanks, not
     eight: at twelve present cells one bad one is 91.7% and `inferType` needs
     92%, so the column would stop being numeric. */
  const rows = BASE.rows.map((r, i) => [r[0], i < 6 ? "" : (i === 6 ? r[1] + "kg" : r[1])]);
  const next = mk(["region", "amount"], rows);
  eq(appTypes(next)[1], "num", "the fixture stopped being numeric");
  const fs = of(run(BASE, next), "parse-rate");
  a(fs.length === 1, "no parse-rate finding");
  a(/7%/.test(fs[0].detail),
    `the rate was taken over the whole column rather than the present cells: ${fs[0].detail}`);
});

t("a median move is scaled by the profiled spread, not compared raw", () => {
  need();
  /* Values around 100000 with a spread of ~19. A move of 1 is nothing here and
     everything to an unscaled comparison, which would flag every column whose
     units happen to be large. */
  const big = mk(["v"], nums(20, i => 100000 + i).map(v => [v]));
  const nudged = mk(["v"], big.rows.map((r, i) => [String(+r[0] + (i < 10 ? 1 : 0))]));
  eq(of(run(big, nudged), "median-moved"), [],
     "a move of 1 on a column with a spread of 19 was reported as drift");
  const moved = mk(["v"], big.rows.map(r => [String(+r[0] + 40)]));
  eq(of(run(big, moved), "median-moved").map(x => x.col), ["v"], "a move of twice the spread was not reported");
});

t("the median is compared against the median, not against the mean", () => {
  need();
  /* Skewed: nineteen values near 10 and one at 10000, so the new mean is far
     from the new median. A comparison that read the mean would fire; the
     median has barely moved. */
  const skewed = mk(["v"], nums(20, i => (i === 19 ? 10000 : 10 + (i % 3))).map(v => [v]));
  const flat = mk(["v"], nums(20, i => 10 + (i % 3)).map(v => [v]));
  eq(of(run(flat, skewed), "median-moved"), [],
     "one outlier moved the mean and the report treated that as the middle moving");
});

t("findings come back in column order, and ok disagrees with an empty list", () => {
  need();
  /* The new column is FIRST, so it has the lowest index and is discovered
     LAST — profiled columns are walked before new ones. Any fixture that
     appends the new column instead is already in order and cannot tell a
     sorted report from an unsorted one, which is how a sabotage on the sort
     survived the first pass. */
  const next = mk(["extra", "region", "amount"],
    BASE.rows.map((r, i) => ["x", i < 15 ? "west" : r[0], i < 12 ? "" : r[1]]));
  const r = run(BASE, next);
  a(r.findings.length >= 3, `expected findings on several columns, got ${JSON.stringify(kinds(r))}`);
  const ix = r.findings.map(x => x.index);
  eq(ix, [...ix].sort((m, n) => m - n), "the findings are not in column order, so two reports diff on ordering alone");
  a(r.ok === false, "findings were reported and the report still called itself ok");
});

/* The two sides are typed by the SAME rule or the comparison is meaningless.
   This column sits between the app's 92% threshold and the 80% one the module's
   own `profile()` uses, so it is `cat` under the app's rule and `num` under the
   looser one — and only under the app's rule do its values get compared. */
t("both sides are typed by the app's rule, not by a looser one", () => {
  need();
  const mixed = (tag) => mk(["m"], nums(20, i => (i < 17 ? String(i) : tag)).map(v => [v]));
  const base = mixed("x"), next = mixed("y");
  eq(appTypes(base), ["cat"], "the fixture is not sitting between the two thresholds any more");
  const r = run(base, next);
  eq(of(r, "categories-new").map(x => x.col), ["m"],
     "an 85%-numeric column was compared as a number, so its changed values went unreported");
});
/* ================= the report has to be reachable =================
   `driftReport` was built and swept in D9 and had NO entry point. The
   walkthrough could not exercise it, and it is rule 50's fourth appearance in
   this codebase — `aggregateDataset` (D6), `datasetProfile` (D8),
   `parseSQLSchema` (S4, found by a user rather than a test). The lesson from
   S4 is that the door goes in WITH the feature, so these pins exist first.

   `loadPipelineFile` builds a modal and cannot be run here (rule 23), so these
   are source-text assertions: they prove the wiring exists, not that it fires
   (rule 7). That it fires is the walkthrough's job. */
const uiSrc = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const grabUI = (n) => {
  const i = uiSrc.indexOf("\nfunction " + n + "(");
  if (i < 0) return "";
  let j = i + 10 + n.length, pd = 0;
  while (j < uiSrc.length){ if (uiSrc[j] === "(") pd++; else if (uiSrc[j] === ")"){ pd--; if (!pd){ j++; break; } } j++; }
  while (j < uiSrc.length && uiSrc[j] !== "{") j++;
  let d = 0;
  while (j < uiSrc.length){ if (uiSrc[j] === "{") d++; else if (uiSrc[j] === "}"){ d--; if (!d) break; } j++; }
  return uiSrc.slice(i, j + 1);
};

t("importing a preset runs the drift report against the profile it carries", () => {
  const fn = grabUI("loadPipelineFile");
  a(fn, "loadPipelineFile is not in this build");
  a(/driftReport\(/.test(fn),
    "the import panel never calls driftReport — built and swept since D9 with no way in (rule 50)");
  a(/p\.profile/.test(fn),
    "the report is not run against the profile the preset carries, which is the only thing it can compare to");
  a(/ds\.columns\.map\(\(_,\s*i\)\s*=>\s*colType\(i\)\)/.test(fn),
    "the new dataset is typed by something other than the app's own rule, so the two sides are compared through different definitions (rule 121)");
});

t("a preset with no profile says so rather than comparing against nothing", () => {
  const fn = grabUI("loadPipelineFile");
  a(/if\s*\(\s*p\.profile\s*\)/.test(fn),
    "driftReport is called unconditionally — a version 1 preset carries no profile and driftReport REFUSES one, so every older file would fail to import");
  a(/no profile|older preset|cannot be compared/i.test(fn),
    "a preset without a profile is silently treated as having no drift, which is not the same thing as having none");
});

t("the findings are rendered with their level and the column they name", () => {
  const fn = grabUI("loadPipelineFile");
  for (const field of ["level", "title", "col"])
    a(new RegExp(`\\.${field}\\b`).test(fn), `the panel does not render each finding's ${field}`);
  /* Matches a bare object key as well as a quoted string — the level map is
     written `{ error:[…], warn:[…] }` and distinguishes them perfectly well.
     The first version of this assertion demanded quotes and failed a correct
     implementation, which is a test being specific about syntax when it meant
     to be specific about behaviour. */
  /* Matches a bare object key as well as a quoted string — the level map is
     written `{ error:[…], warn:[…] }` and distinguishes them perfectly well.
     The first version demanded quotes and failed a correct implementation:
     a test being specific about syntax when it meant to be specific about
     behaviour. */
  a(/\berror\s*[:"']/.test(fn) && /\bwarn\s*[:"']/.test(fn),
    "the panel does not distinguish an error from a warning, so a missing column reads like a nudge");
  /* Distinguishing them by NAME is not enough — a map whose three entries
     render identically passed the line above. The three markers must differ.
     The sweep found that; reading did not. */
  const lvl = /const LEVEL = \{[^;]*\};/.exec(fn);
  a(lvl, "no level map found");
  const marks = [...lvl[0].matchAll(/\[\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\]/g)].map(m => m[1] + "|" + m[2]);
  a(marks.length === 3, `expected three levels, found ${marks.length}`);
  a(new Set(marks).size === 3,
    `the three levels render identically, so an error is indistinguishable from a note: ${JSON.stringify(marks)}`);
  a(/drift\.findings\.map\(/.test(fn),
    "the findings are counted but never iterated, so the panel reports a number and shows nothing");
  a(/\$\{driftHTML\}/.test(fn),
    "the drift block is computed and never inserted into the panel body");
});

console.log(`
${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Data — the dataset profile. BACKLOG-DATA Wave 3 item 2.
 *
 * A BEHAVIOUR pass (rule 109 says to say which). Every assertion below was red
 * against D7 for one of two reasons, and each is marked: "does not exist yet",
 * or DEFECT for the one thing that was already wrong.
 *
 * ---- WHAT A PROFILE IS FOR, AND THE DECISIONS IT RESTS ON --------------
 *
 * A profile is not a summary for the screen — `colStats` and the Overview tab
 * already do that. It is the ARTEFACT SAVED ALONGSIDE A PIPELINE so that next
 * month's file can be compared against last month's (Wave 3 item 3, the drift
 * report). That makes it a serialisation format, and the questions are the ones
 * formats have: what does it carry, what does it round, and what does it admit
 * it does not know.
 *
 *  1. It carries what DRIFT needs, not what a summary needs. Wave 3 item 3
 *     names three findings — new categories, moved medians, a parse failure
 *     rate that was 0% and is now 4% — so the profile carries the CATEGORY SET
 *     (not just its size), the quartiles (not just the mean), and the count of
 *     cells in a numeric column that do not parse.
 *  2. Types come from the CALLER, not from a rule of its own. `profile()` in
 *     flowcraft-dataml.js has its own numeric heuristic — 80% of present
 *     values — and the app's `inferType` uses 92%. MEASURED: on a column that
 *     is 85% numeric the two DISAGREE, one saying num and the other cat. A
 *     profile is worthless if it records a type the app does not hold, so
 *     `datasetProfile` takes the resolved types as an argument and has no
 *     heuristic to disagree with. It REFUSES a types array that does not match
 *     the column count rather than falling back to guessing (rule 121: a
 *     fallback is the second implementation arriving by the back door).
 *  3. The category set is CAPPED, and says when it was capped. An id column
 *     would otherwise write every value in the dataset into the preset file.
 *     A truncated set cannot support "these categories are new", so it is
 *     marked, and the drift report that reads it has to check.
 *  4. It is stored IN the pipeline file, because a profile in a separate file
 *     is a profile nobody has when they need it. `exportPipeline` gains it;
 *     `parsePipeline` returns it; version 1 files, which have none, still load.
 *
 * Run against a different build with:
 *   FC_DATA=… FC_DATAML=… node data-profile.test.mjs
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

/* The module's own helpers are lifted, not re-implemented, so a sabotage on
   any of them is visible here too (rule 8). All of them are `const` arrow
   declarations; grabbing both forms declared each one twice and the whole
   harness failed to parse. */
const MLPRE = grabConstFrom(ml, "num") + grabConstFrom(ml, "isBlank")
  + grabConstFrom(ml, "colVals") + grabConstFrom(ml, "numVals")
  + grabConstFrom(ml, "quantile") + grabConstFrom(ml, "mean") + grabConstFrom(ml, "std")
  + grabConstFrom(ml, "isMissingCell") + grabConstFrom(ml, "numCell")
  + grabConstFrom(ml, "PROFILE_CATEGORY_CAP");
const lift = (name) => new Function(MLPRE + grabFrom(ml, name) + `\nreturn ${name};`)();

let _E = null;
let datasetProfile, exportPipeline, parsePipeline;
try {
  datasetProfile = lift("datasetProfile");
  exportPipeline = lift("exportPipeline");
  parsePipeline  = lift("parsePipeline");
} catch (e) { _E = e; }
const need = () => { if (_E) throw _E; };

/* The app's own type rule, lifted from flowcraft-data.html so the two are
   compared against each other rather than against a restated constant. */
const appTypes = (() => {
  const src = grabConstFrom(data, "isMissing") + grabFrom(data, "toNum") + grabFrom(data, "inferType");
  const inferType = new Function(src + "\nreturn inferType;")();
  return ds => ds.columns.map((_, i) => inferType(ds.rows.map(r => r[i])));
})();

/* ---------------- fixtures ----------------
   Rule 72: every quantity the profile records has to be separable from the
   others, so `amount` has missing 2, unparseable 1, present 14 and distinct 11
   — four different numbers — and a mean of 116.2 against a median of 40, so a
   profile recording one where it meant the other would show.

   The first draft of this fixture was WRONG and the app said so: one bad cell
   in six is 80% parseable, and `inferType` needs 92%, so `amount` typed as
   `cat` and there would have been no numeric summary to assert on. Thirteen
   parseable cells against one bad one is 92.9%. Measured, not assumed. */
const SALES = {
  columns: ["region", "amount", "note"],
  rows: [
    ["north", "10",   "a"],
    ["south", "20",   "b"],
    ["north", "30",   ""],
    ["east",  "1000", "c"],
    ["south", "10",   "a"],
    ["north", "20",   "n/a"],
    ["east",  "30",   "b"],
    ["south", "40",   "a"],
    ["north", "50",   "c"],
    ["east",  "60",   "b"],
    ["south", "70",   "a"],
    ["north", "80",   "c"],
    ["east",  "90",   "b"],
    ["south", "oops", "a"],
    ["north", "",     "c"],
    ["east",  "",     " b "],
  ],
};
/* amount: 16 cells — 2 blank (missing), 1 "oops" (present, unparseable),
   13 usable. missing 2, unparseable 1, distinct 11, present 14 — no two of
   them equal, which the suite checks before trusting the other assertions. mean 116.2, median 40 — far apart on purpose.
   region: 3 categories, 0 missing. note: 2 missing ("" and "n/a" are both
   missing by the app's rule), 3 distinct present values. */

const prof = () => datasetProfile(SALES, appTypes(SALES), { name: "sales.csv" });
const col = (name) => prof().columns.find(c => c.name === name);

/* ================= 1. the shape ================= */

t("datasetProfile exists and describes every column", () => {
  need();
  const p = prof();
  eq(p.columns.map(c => c.name), SALES.columns, "profiled columns");
  eq(p.rowCount, 16, "row count");
  a(typeof p.created === "string" && p.created.length > 10, "the profile does not say when it was taken");
  a(p.name === "sales.csv", "the profile does not carry the dataset name");
});

t("the profile records the type the APP holds, not a rule of its own", () => {
  need();
  eq(prof().columns.map(c => c.type), appTypes(SALES),
     "the profile's types and inferType's types disagree");
});

/* DEFECT, measured against D7 and not previously known. `profile()` in
   flowcraft-dataml.js calls a column numeric at 80% of present values; the
   app's `inferType` needs 92%. On an 85% column they disagree outright. A
   profile carrying the looser answer would tell a drift report to compare
   quartiles on a column the app renders as text. */
t("the module's looser numeric heuristic cannot reach the profile", () => {
  need();
  const rows = [];
  for (let i = 0; i < 100; i++) rows.push([i < 85 ? String(i) : "x" + i]);
  const ds = { columns: ["v"], rows };
  eq(appTypes(ds), ["cat"], "the app should call an 85% numeric column categorical");
  eq(datasetProfile(ds, appTypes(ds), {}).columns[0].type, "cat",
     "the profile called an 85% numeric column numeric, disagreeing with the app that displays it");
});

t("a types array that does not match the columns is refused, not guessed around", () => {
  need();
  for (const bad of [[], ["num"], null, undefined, ["num", "cat", "cat", "num"]]){
    /* The message is checked, not merely that something threw: a build whose
       fallback calls a helper this harness has not lifted throws a
       ReferenceError and would look refused (rule 8). The sweep found exactly
       that — a sabotage replacing the refusal with a heuristic SURVIVED. */
    let msg = null;
    try { datasetProfile(SALES, bad, {}); } catch (e) { msg = e.message; }
    a(msg, `datasetProfile accepted ${JSON.stringify(bad)} for a 3-column dataset and profiled it anyway`);
    a(/type per column|columns/.test(msg),
      `the refusal of ${JSON.stringify(bad)} is not about the types: ${msg}`);
  }
});

/* ================= 2. what every column carries ================= */

t("missing, distinct and unparseable are three separate counts", () => {
  need();
  const amount = col("amount");
  eq(amount.missing, 2, "amount: missing cells");
  eq(amount.present, 14, "amount: present cells");
  eq(amount.distinct, 11, "amount: distinct present values");
  eq(amount.unparseable, 1, "amount: present cells that are not a number (\"oops\")");
  a(amount.missing !== amount.unparseable && amount.distinct !== amount.present,
    "this fixture cannot tell the three counts apart");
});

t("a categorical column reports no parse failures rather than reporting them all", () => {
  need();
  eq(col("note").unparseable, null,
     "a text column counted its cells as parse failures, which would read as 100% drift on every text column");
  eq(col("region").missing, 0, "region: missing");
  eq(col("region").distinct, 3, "region: distinct");
  /* " b " and "b" are the SAME category. Without a value that has surrounding
     whitespace no fixture can tell a trimming profile from one that does not
     (rule 72), and the sweep said so. */
  eq(col("note").distinct, 3, "note: distinct — \" b \" and \"b\" are one value");
  eq(col("note").categories, ["a", "b", "c"], "note: categories are trimmed");
});

t("missing counts what the app calls missing, not just the empty string", () => {
  need();
  /* "n/a" is blank by isMissing and must not be counted as a category. If it
     were, the drift report would announce "n/a" as a new category. */
  eq(col("note").missing, 2, "note: \"\" and \"n/a\" are both missing");
  a(!col("note").categories.includes("n/a"), "a missing marker was recorded as a category");
});

/* ================= 3. the numeric summary ================= */

t("a numeric column carries the quartiles drift needs, not only the mean", () => {
  need();
  const s = col("amount").numeric;
  a(s, "the numeric column has no numeric summary");
  eq(s.min, 10, "min"); eq(s.max, 1000, "max");
  near(s.mean, 1510/13, 0.001, "mean");
  near(s.median, 40, 0.001, "median");
  a(s.mean !== s.median, "this fixture cannot tell the mean from the median");
  a(s.q1 < s.median && s.median < s.q3, `quartiles are not ordered: ${JSON.stringify(s)}`);
});

t("the numeric summary is computed over the parseable cells only", () => {
  need();
  /* "oops" must not become 0 and drag the minimum down, and the blank must not
     become 0 either — both are the classic silent-wrong-number shape. */
  eq(col("amount").numeric.min, 10, "an unusable cell was coerced to 0 and became the minimum");
  eq(col("amount").numeric.count, 13, "the numeric summary's n");
});

t("a categorical column has no numeric summary, and vice versa", () => {
  need();
  a(col("region").numeric === null, "a text column was given a numeric summary");
  a(col("amount").categories === null,
    "a numeric column recorded a category set, which for a numeric column is just its values");
});

/* ================= 4. the category set ================= */

t("a categorical column records the SET, because drift needs new members", () => {
  need();
  eq(col("region").categories, ["east", "north", "south"],
     "categories are not recorded as a sorted set");
  a(col("region").categoriesTruncated === false, "a 3-value column was marked truncated");
});

t("a high-cardinality column is capped, and SAYS it was capped", () => {
  need();
  const rows = [];
  for (let i = 0; i < 500; i++) rows.push(["id-" + i, "1"]);
  const ds = { columns: ["id", "v"], rows };
  const c = datasetProfile(ds, appTypes(ds), {}).columns[0];
  a(c.categories.length < 500,
    `every one of 500 distinct values was written into the profile (${c.categories.length})`);
  a(c.categoriesTruncated === true,
    "the category set was capped without saying so, so a drift report would call the missing values new");
  eq(c.distinct, 500, "the distinct COUNT must still be exact even though the set is capped");
});

/* ================= 5. it is saved with the pipeline ================= */

t("exportPipeline carries the profile, and parsePipeline gives it back", () => {
  need();
  const recipe = [{ text: "Dropped column “a”", spec: { op: "drop", col: "a" } }];
  const json = exportPipeline(recipe, { name: "t", columns: SALES.columns, profile: prof() });
  a(/"profile"/.test(json), "the exported preset does not contain the profile at all");
  const back = parsePipeline(json);
  a(!back.error, `re-import failed: ${back.error}`);
  a(back.profile, "the re-imported preset has no profile");
  eq(back.profile.columns.map(c => c.name), SALES.columns, "the profile's columns did not survive the round trip");
  eq(back.profile.columns.find(c => c.name === "region").categories, ["east", "north", "south"],
     "the category set did not survive the round trip, which is the one thing drift reads");
  eq(back.steps.length, 1, "the steps were lost when the profile was added");
});

t("a preset saved without a profile still loads, and says it has none", () => {
  need();
  const json = exportPipeline([], { name: "t", columns: ["a"] });
  const back = parsePipeline(json);
  a(!back.error, `a profile-less preset was refused: ${back.error}`);
  a(back.profile === null, `a preset with no profile returned ${JSON.stringify(back.profile)} rather than null`);
});

/* Version 1 presets were written before profiles existed. Refusing them would
   throw away every pipeline saved so far, which is the opposite of what this
   wave is for (rule 57 — say what is missing, do not fail). */
t("a version 1 preset written before profiles existed still loads", () => {
  need();
  const v1 = JSON.stringify({
    format: "flowcraft-pipeline", version: 1, created: "2026-01-01T00:00:00.000Z",
    name: "old", sourceColumns: ["a", "b"],
    steps: [{ text: "Dropped column “a”", spec: { op: "drop", col: "a" } }],
  });
  const back = parsePipeline(v1);
  a(!back.error, `a version 1 preset was refused: ${back.error}`);
  eq(back.steps.length, 1, "a version 1 preset lost its steps");
  a(back.profile === null, "a version 1 preset invented a profile it never had");
});

t("a preset whose profile is the wrong shape is refused with a reason", () => {
  need();
  for (const bad of ['{"format":"flowcraft-pipeline","version":2,"steps":[],"profile":"nope"}',
                     '{"format":"flowcraft-pipeline","version":2,"steps":[],"profile":{"columns":"nope"}}']){
    const r = parsePipeline(bad);
    a(r && r.error, `${bad.slice(0, 60)}… was accepted`);
    a(/profile/i.test(r.error), `the refusal does not mention the profile: ${r.error}`);
  }
});

/* Rules 53 and 117, for the third time in this codebase. `isMissingCell` and
   `numCell` in flowcraft-dataml.js restate `isMissing` and `toNum` from the
   page, because the classic script cannot ES-import the module from file://.
   They are not reconcilable, so what is asserted is that they AGREE — and the
   inputs below are the ones where the module's OWN `isBlank` and `num` get a
   different answer, so this cannot pass by both being wrong together (rule 72). */
t("the profile's missing rule agrees with the app's", () => {
  need();
  const src = grabConstFrom(data, "isMissing");
  const appIsMissing = new Function(src + "\nreturn isMissing;")();
  const mod = new Function(grabConstFrom(ml, "isMissingCell") + "\nreturn isMissingCell;")();
  for (const v of ["", " ", "n/a", "N/A", "na", "null", "NONE", "nan", "-", "a", "0",
                   "false", "n / a", null, undefined, "  n/a  "])
    a(mod(v) === appIsMissing(v),
      `isMissingCell(${JSON.stringify(v)}) = ${mod(v)} but the app's isMissing says ${appIsMissing(v)}`);
});

t("the profile's number rule agrees with the app's", () => {
  need();
  const appToNum = new Function(grabFrom(data, "toNum") + "\nreturn toNum;")();
  const mod = new Function(grabConstFrom(ml, "numCell") + "\nreturn numCell;")();
  for (const v of ["1", "1.5", "-2", "1,000", "1 000", "0x10", "Infinity", "-Infinity",
                   "NaN", "", "  7  ", "1e3", "abc", "12 34"])
    /* Object.is, not the JSON eq helper: JSON.stringify(Infinity) is "null",
       so eq() reported an Infinity-accepting build as agreeing with a
       null-returning one. Two sabotages survived on that alone. */
    a(Object.is(mod(v), appToNum(v)),
      `numCell(${JSON.stringify(v)}) = ${mod(v)} but the app's toNum says ${appToNum(v)}`);
});

t("the module's own isBlank would have got this wrong, which is why the pair exists", () => {
  need();
  const isBlank = new Function(grabConstFrom(ml, "isBlank") + "\nreturn isBlank;")();
  a(isBlank("n/a") === false,
    "isBlank now treats n/a as blank, so the duplication this pair exists to avoid has gone — reconcile them");
  a(!col("note").categories.includes("n/a"),
    "a missing marker reached the category set, which would be reported as a new category next month");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

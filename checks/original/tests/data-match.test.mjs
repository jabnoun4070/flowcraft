/* Data — matching a saved pipeline to a file by its column signature.
 * BACKLOG-DATA Wave 3 item 4, and the last item in the thesis wave.
 *
 * A BEHAVIOUR pass (rule 109). Every assertion was red against D18 because
 * nothing existed.
 *
 * ---- WHY ---------------------------------------------------------------
 *
 * Four sessions in a row found a working feature nobody could reach:
 * `datasetProfile` had no caller (D15), `parseSQLSchema` had no door (S4),
 * `driftReport` had no door (D17), and the pipeline controls had a door nobody
 * would think to open (D18). Each fix made the feature FINDABLE. This item is
 * the next step and the one that matters most: the offer is MADE rather than
 * found. Open next month's export and the app says "you have steps for a file
 * shaped like this — run them?"
 *
 * The decisions this file pins:
 *
 *  1. A signature is an ORDER-INDEPENDENT set of column names, compared
 *     case-insensitively after trimming. Exports reorder columns and change
 *     case between systems all the time, and a match that breaks on either is
 *     a match that never fires in practice.
 *  2. Matching is GRADED, not boolean. "Exactly this shape", "has everything
 *     the recipe needs plus extras", and "missing something" are three
 *     different answers, and collapsing them either hides usable pipelines or
 *     offers broken ones.
 *  3. A pipeline missing a column it NEEDS is still surfaced, ranked last,
 *     with the missing column named. `planPipeline` already reports per-step
 *     what it cannot run; hiding the pipeline entirely would leave a person
 *     wondering why last month's recipe vanished.
 *  4. Ranking is deterministic and by usefulness, then by recency. Two runs
 *     over the same store must produce the same order or the offer moves
 *     under the pointer.
 *  5. It matches on the columns the recipe was AUTHORED against —
 *     `sourceColumns`, fixed in D15 — never on the columns it produces.
 *
 * Run against a different build with:
 *   FC_DATA=… FC_DATAML=… node data-match.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const ML = await import(new URL(process.env.FC_DATAML || "../flowcraft-dataml.js", import.meta.url).href);
const { columnSignature, matchPipelines } = ML;

const grabFn = (n) => {
  const i = data.indexOf("\nfunction " + n + "(");
  if (i < 0) return "";
  let j = i + 10 + n.length, pd = 0;
  while (j < data.length){ if (data[j] === "(") pd++; else if (data[j] === ")"){ pd--; if (!pd){ j++; break; } } j++; }
  while (j < data.length && data[j] !== "{") j++;
  let d = 0;
  while (j < data.length){ if (data[j] === "{") d++; else if (data[j] === "}"){ d--; if (!d) break; } j++; }
  return data.slice(i, j + 1);
};

const P = (name, columns, saved) => ({ name, sourceColumns: columns, saved: saved || 1 });
const JAN = ["region", "bucket", "amount", "qty", "note"];

/* ================= 1. the signature ================= */

t("a signature ignores column ORDER", () => {
  a(columnSignature, "columnSignature is not exported");
  eq(columnSignature(["a", "b", "c"]), columnSignature(["c", "a", "b"]),
     "reordering the columns changed the signature — exports reorder all the time");
});

t("a signature ignores case and surrounding whitespace", () => {
  eq(columnSignature([" Region ", "AMOUNT"]), columnSignature(["region", "amount"]),
     "case or whitespace changed the signature");
});

t("a signature still separates genuinely different shapes", () => {
  a(columnSignature(["a", "b"]) !== columnSignature(["a", "b", "c"]),
    "an extra column did not change the signature");
  a(columnSignature(["a", "b"]) !== columnSignature(["a", "z"]),
    "a renamed column did not change the signature");
  /* Rule 72: a signature built by concatenating names would make
     ["ab","c"] and ["a","bc"] identical. */
  a(columnSignature(["ab", "c"]) !== columnSignature(["a", "bc"]),
    "the signature is a concatenation, so different splits collide");
});

t("a duplicated column name does not silently become one column", () => {
  a(columnSignature(["a", "a", "b"]) !== columnSignature(["a", "b"]),
    "a duplicate column name was collapsed, so two different files share a signature");
});

/* ================= 2. grading ================= */

t("an exact shape match is reported as exact", () => {
  const m = matchPipelines([P("jan", JAN)], JAN);
  eq(m.length, 1, "one stored pipeline, one result");
  eq(m[0].level, "exact", "same columns, same shape");
  eq(m[0].missing, [], "nothing missing");
});

t("a file with extra columns still matches, but is not called exact", () => {
  const m = matchPipelines([P("jan", JAN)], [...JAN, "channel"]);
  eq(m[0].level, "covers", "the file has everything the recipe needs, plus one");
  eq(m[0].missing, [], "nothing the recipe needs is absent");
});

t("a file missing a needed column is still offered, ranked last, and says which", () => {
  const m = matchPipelines([P("jan", JAN)], JAN.filter(c => c !== "qty"));
  eq(m.length, 1, "the pipeline was hidden rather than offered with a caveat");
  eq(m[0].level, "partial", "grade");
  eq(m[0].missing, ["qty"], "the missing column is not named");
});

t("a pipeline sharing nothing with the file is not offered at all", () => {
  const m = matchPipelines([P("jan", JAN)], ["x", "y", "z"]);
  eq(m, [], "a pipeline with no columns in common was offered anyway");
});

/* ================= 3. ranking ================= */

t("better matches come first, and ties break by recency", () => {
  const store = [
    P("partial", ["region", "amount", "missing_one"], 500),
    P("covers",  ["region", "amount"], 100),
    P("exact",   JAN, 100),
  ];
  eq(matchPipelines(store, JAN).map(x => x.pipeline.name), ["exact", "covers", "partial"],
     "the ranking is not by usefulness");
  /* The names are chosen so ALPHABETICAL order DISAGREES with recency. With
     "covers-old" and "covers-new" the two coincide, and a build that dropped
     the recency comparator entirely fell through to the name comparator and
     produced the same list — which is what survived the first sweep. */
  const older = P("aaa-older", ["region", "amount"], 50);
  const newer = P("zzz-newer", ["region", "amount"], 900);
  eq(matchPipelines([older, newer], JAN).map(x => x.pipeline.name), ["zzz-newer", "aaa-older"],
     "equally good matches are not ordered by recency");
});

t("the ranking is deterministic, so the offer does not move under the pointer", () => {
  const store = [P("a", ["region"], 1), P("b", ["amount"], 1), P("c", ["qty"], 1)];
  eq(matchPipelines(store, JAN).map(x => x.pipeline.name),
     matchPipelines(store, JAN).map(x => x.pipeline.name), "two runs disagreed");
});

/* ================= 4. what it refuses ================= */

t("a stored entry with no source columns is skipped, not treated as matching everything", () => {
  /* A version 1 preset, or one saved before D15, records no usable
     `sourceColumns`. An empty set is a SUBSET of every file, so a naive
     implementation offers it for everything — confidently and wrongly. */
  for (const bad of [P("none", []), P("none", null), P("none", undefined), { name: "none", saved: 1 }])
    eq(matchPipelines([bad], JAN), [], `a pipeline with ${JSON.stringify(bad.sourceColumns)} source columns was offered`);
});

t("an empty store and an empty file are both answered with nothing", () => {
  eq(matchPipelines([], JAN), [], "an empty store produced a match");
  eq(matchPipelines([P("jan", JAN)], []), [], "a file with no columns matched something");
});

/* ================= 5. it has to be reachable ================= */

/* The point of this item is that the offer is MADE. A matcher nothing calls
   would be the fifth unreachable feature in six sessions (rules 143, 50), so
   the pins go in with it. `loadDataset` is DOM-bound and cannot run here — the
   walkthrough is what proves these fire (rules 7, 23). */

t("loading a file looks for a pipeline that matches its shape", () => {
  const fn = grabFn("loadDataset");
  a(/matchPipelines\(/.test(fn),
    "nothing offers a saved pipeline when a file is loaded — the matcher would be unreachable (rule 50)");
});

t("what gets remembered is written when a pipeline is saved or applied", () => {
  a(/function rememberPipeline\(/.test(data),
    "nothing records the pipelines this person has used, so the store is always empty and the matcher never has anything to offer");
  const save = grabFn("savePipelineFile"), load = grabFn("loadPipelineFile");
  a(/rememberPipeline\(/.test(save), "saving a pipeline does not remember it");
  a(/rememberPipeline\(/.test(load), "applying a pipeline does not remember it");
  /* The CALL is what decides which columns get stored — checking only
     `rememberPipeline`'s body left a build passing `ds.columns` (the recipe's
     OUTPUT after it has run) undetected. The sweep found that. */
  a(/rememberPipeline\([^)]*srcColumns/.test(save),
    "the save path stores the CURRENT columns — after a recipe has run those are its output, not its input (D15's fault one level up)");
  a(/rememberPipeline\([^)]*p\.sourceColumns/.test(load),
    "the apply path does not store the preset's own source columns");
});

t("the offer says when a matched pipeline cannot fully run", () => {
  const fn = grabFn("loadDataset");
  a(/h\.level === "partial"/.test(fn),
    "the offer does not distinguish a pipeline that will run from one missing a column, so a broken run is announced as a ready one");
  a(/h\.missing/.test(fn), "the offer does not name what is missing");
});

t("the store is matched on the columns the recipe was authored against", () => {
  const fn = grabFn("rememberPipeline");
  a(fn, "rememberPipeline is not in this build");
  a(/!Array\.isArray\(sourceColumns\) \|\| !sourceColumns\.length/.test(fn),
    "an entry with no source columns is written to the store, and the empty set is a subset of every file");
  a(/sourceColumns/.test(fn),
    "the store does not record the source columns, so the match would be made against whatever the recipe produced (D15's fault, one level up)");
  a(!/ds\.columns/.test(fn),
    "the store records the CURRENT columns — after a recipe has run those are its output, not its input");
});

t("a full store does not break loading a file", () => {
  const fn = grabFn("rememberPipeline");
  a(/try\s*\{/.test(fn) && /catch/.test(fn),
    "localStorage throws when it is full or blocked, and this runs on every save — an unguarded write would break the app for anyone with a full quota");
  a(/slice\(|splice\(|\.length\s*>/.test(fn),
    "the store grows without limit, so it eventually fills localStorage and takes the session autosave down with it");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

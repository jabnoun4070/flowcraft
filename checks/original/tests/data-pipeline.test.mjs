/* Data — pipeline replay and reproducibility. BACKLOG-DATA Wave 2 items 1 and 3,
 * and Wave 1 item 6.
 *
 * Data's strongest claim is that an analysis can leave the tool: export a
 * pipeline, re-import it onto another dataset, and re-run the steps; or export
 * the whole thing as pandas, polars or SQL. That claim rests entirely on the
 * optional third argument to `applyOp` — the structured `spec`. A step without
 * one is honest but inert: `planPipeline` marks it "skip", and the generated
 * code carries it as `# … (no code equivalent recorded)`.
 *
 * MEASURED before this work: the emitters could express about eighteen
 * operations, and the app recorded a spec for eight. Ten operations the
 * generators already knew how to write were never recorded, so an exported
 * script quietly did less than the analysis did. The expensive half was built
 * and the cheap half was missing.
 *
 * The two halves have to move together, and that is what most of this file
 * checks: a spec the emitters can write but `runSpec` cannot execute is WORSE
 * than no spec, because `planPipeline` reports the step "ready" and then
 * nothing happens.
 *
 * Run against a different build with:  FC_DATA=… node data-pipeline.test.mjs
 */
import { readFileSync } from "node:fs";
/* The module is imported rather than lifted here, because these assertions are
   about exportPipeline and parsePipeline AGREEING across a round trip, and a
   lift of each half separately could not tell that apart. FC_DATAML is honoured
   so a sweep can still swap it. */
const ML = await import(new URL(process.env.FC_DATAML || "../flowcraft-dataml.js", import.meta.url).href);

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const ml = readFileSync(new URL("../flowcraft-dataml.js", import.meta.url), "utf8");
/* Brace counting has to START AT THE BODY. Several of these functions take a
   destructured options object with defaults — `toPython(recipe, { flavour =
   "pandas" } = {})` — and counting from the signature closes on the parameter
   list's brace, returning a fragment with no cases in it. That failed as
   "toPython handles only 0 operations", which reads like a missing function
   rather than a broken lift. */
const grab = (src, n) => {
  for (const pre of ["\nfunction ", "\nexport function "]){
    const i = src.indexOf(pre + n + "(");
    if (i < 0) continue;
    let k = src.indexOf("(", i), pd = 0;
    while (k < src.length){
      if (src[k] === "(") pd++;
      else if (src[k] === ")"){ pd--; if (!pd) break; }
      k++;
    }
    const body = src.indexOf("{", k);
    let d = 0, j = body;
    while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
    return (src.slice(i, body) + src.slice(body, j + 1)).replace(/^\s*export\s+/, "");
  }
  return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
};
const grabConst = (src, n) => {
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

/* Every `op:"…"` the app records, and every `case "…"` runSpec executes. Read
   from the source rather than restated, so the two lists cannot drift from the
   code they describe (rule 24). */
const recorded = [...new Set([...data.matchAll(/\bop:\s*"([a-z]+)"/g)].map(m => m[1]))].sort();
const runSpecSrc = grab(data, "runSpec");
const replayable = [...new Set([...runSpecSrc.matchAll(/case\s+"([a-z]+)"/g)].map(m => m[1]))].sort();
const emitterSrc = grab(ml, "toPython");
const emittable = [...new Set([...emitterSrc.matchAll(/case\s+"([a-z]+)"/g)].map(m => m[1]))].sort();

/* ---------------- 1. the three vocabularies ---------------- */

t("the three vocabularies are read from the source, not restated here", () => {
  a(recorded.length >= 10, `only ${recorded.length} operations record a spec: ${recorded.join(", ")}`);
  a(replayable.length >= 10, `runSpec handles only ${replayable.length}: ${replayable.join(", ")}`);
  a(emittable.length >= 15, `toPython handles only ${emittable.length}: ${emittable.join(", ")}`);
});

/* THE assertion this item exists for. A spec the emitters can write but
   runSpec cannot execute makes planPipeline report the step "ready" and then
   do nothing — a silent no-op in the middle of a replayed analysis. */
t("everything the app records can also be replayed", () => {
  const orphan = recorded.filter(op => !replayable.includes(op));
  a(orphan.length === 0,
    `recorded but not replayable, so planPipeline would say "ready" and nothing would happen: ${orphan.join(", ")}`);
});

t("everything the app records can also be written as code", () => {
  const orphan = recorded.filter(op => !emittable.includes(op));
  a(orphan.length === 0, `recorded but not expressible as Python: ${orphan.join(", ")}`);
});

/* The gap this item closed, pinned so it cannot silently reopen. Before Wave 2
   the app recorded 8 operations; these six were added, and each is one the
   emitters already knew how to write. */
t("the six operations added in Wave 2 are recorded, replayable and emittable", () => {
  for (const op of ["astype", "dedupe", "dropna", "fillna", "sample", "sort"]){
    a(recorded.includes(op), `${op} records no spec, so it cannot be reproduced`);
    a(replayable.includes(op), `${op} is recorded but runSpec cannot replay it`);
    a(emittable.includes(op), `${op} is recorded but toPython cannot write it`);
  }
});

t("the operations that already worked still do", () => {
  for (const op of ["drop", "rename", "trim", "scale", "onehot", "bin", "regex", "merge"]){
    a(recorded.includes(op), `${op} stopped recording a spec`);
    a(replayable.includes(op), `${op} stopped being replayable`);
  }
});

/* The root of all of it: applyOp has to put the spec INTO the recipe. Every
   vocabulary assertion above reads source text, so none of them notices a
   build that collects specs correctly and then throws them away — which is
   exactly what the canary for this sweep does. */
t("applyOp records the spec it was given, and null when it was given none", () => {
  const src = grab(data, "applyOp");
  a(/recipe\.push\(/.test(src), "applyOp does not push onto the recipe at all");
  a(/spec:\s*spec\s*\|\|\s*null/.test(src),
    "applyOp does not store the spec on the step — every operation would be unreproducible");
  a(/text/.test(src), "applyOp does not store the human-readable text");
  const nop = () => {};
  const run = new Function("pushHistory,retype,invalidate,refresh,updHist,undoStack,window", `
    const recipe = [];
    ${src}
    applyOp("did a thing", ()=>{}, { op:"drop", col:"a" });
    applyOp("did another", ()=>{});
    applyOp("aborted", ()=>false, { op:"drop", col:"b" });
    return recipe;`)(nop, nop, nop, nop, nop, { pop: nop }, {});
  a(run.length === 2, `${run.length} steps recorded, expected 2 — an aborted operation must not be logged`);
  a(JSON.stringify(run[0].spec) === '{"op":"drop","col":"a"}', `the spec was stored as ${JSON.stringify(run[0].spec)}`);
  a(run[1].spec === null, `a specless step stored ${JSON.stringify(run[1].spec)} rather than null`);
  a(run[0].text === "did a thing", "the step text was not stored");
});

/* ---------------- 2. planning against another dataset ---------------- */

const plan = new Function(grab(ml, "planPipeline") + "\nreturn planPipeline;")();
const parse = new Function(grab(ml, "parsePipeline") + "\nreturn parsePipeline;")();
const exportP = new Function(grab(ml, "exportPipeline") + "\nreturn exportPipeline;")();

t("a step is ready, missing or skipped, and says which", () => {
  const steps = [
    { text: "Dropped a", spec: { op: "drop", col: "a" } },
    { text: "Dropped z", spec: { op: "drop", col: "z" } },
    { text: "Something manual", spec: null },
  ];
  const out = plan({ steps }, ["a", "b"]);
  a(out[0].status === "ready", `a step on an existing column is ${out[0].status}`);
  a(out[1].status === "missing", `a step on an absent column is ${out[1].status}`);
  a(out[2].status === "skip", `a step with no spec is ${out[2].status}`);
  for (const x of out.slice(1)) a(x.why && x.why.length > 5, `${x.status} has no explanation`);
  a(/z/.test(out[1].why), "the missing-column message does not name the column");
});

t("a step with no column requirement plans as ready anywhere", () => {
  const out = plan({ steps: [{ text: "Removed duplicate rows", spec: { op: "dedupe" } }] }, ["x"]);
  a(out[0].status === "ready", `a column-less step is ${out[0].status} on an unrelated dataset`);
});

/* ---------------- 3. the round trip ---------------- */

/* Nothing tested this before: export a pipeline, re-import it, and check the
   steps survive intact. A round trip that quietly drops the spec turns every
   step into a "skip" on the far side, and the file still looks right. */
t("a pipeline survives export and re-import unchanged", () => {
  const recipe = [
    { text: "Dropped column “a”", spec: { op: "drop", col: "a" }, at: 1 },
    { text: "Sorted by “b” ascending", spec: { op: "sort", col: "b", dir: "asc" }, at: 2 },
    { text: "Filled missing in “c” with 0", spec: { op: "fillna", col: "c", value: "0" }, at: 3 },
    { text: "Something manual", spec: null, at: 4 },
  ];
  const json = exportP(recipe, { name: "t", columns: ["a", "b", "c"] });
  a(typeof json === "string" && json.length > 20, "exportPipeline produced nothing");
  const back = parse(json);
  a(!back.error, `re-import failed: ${back.error}`);
  a(back.steps.length === recipe.length, `${back.steps.length} steps came back, not ${recipe.length}`);
  for (let i = 0; i < recipe.length; i++){
    a(back.steps[i].text === recipe[i].text, `step ${i}'s text changed`);
    a(JSON.stringify(back.steps[i].spec) === JSON.stringify(recipe[i].spec),
      `step ${i}'s spec changed: ${JSON.stringify(back.steps[i].spec)}`);
  }
  const replan = plan(back, ["a", "b", "c"]);
  a(replan.filter(x => x.status === "ready").length === 3,
    "the re-imported pipeline does not plan the same way as the original");
});

t("a malformed pipeline file is refused with a reason", () => {
  for (const src of ["", "{}", "not json", '{"steps":"nope"}']){
    const r = parse(src);
    a(r && r.error, `${JSON.stringify(src)} was accepted`);
    a(typeof r.error === "string" && r.error.length > 5, "the refusal has no reason");
  }
});

/* ---------------- 4. generated code ---------------- */

const toPython = new Function(grabConst(ml, "pyStr") + grab(ml, "toPython") + "\nreturn toPython;")();

t("a recorded step becomes real code, in both flavours", () => {
  const recipe = [{ text: "Dropped column a", spec: { op: "drop", col: "a" } },
                  { text: "Sorted by b", spec: { op: "sort", col: "b", dir: "desc" } }];
  for (const flavour of ["pandas", "polars"]){
    const code = toPython(recipe, { flavour });
    a(/import/.test(code), `${flavour}: no import`);
    a(/drop/.test(code), `${flavour}: the drop step produced no code`);
    a(!/no code equivalent/.test(code), `${flavour}: a recorded step was emitted as a comment`);
  }
});

/* Rule 57 — a quietly incomplete result must say so. A specless step is
   emitted as a comment AND counted in a note at the top, so a script that does
   less than the analysis says which parts are missing. */
t("a step with no spec is a comment, and the file says how many", () => {
  const code = toPython([{ text: "Manual thing", spec: null },
                         { text: "Another one", spec: null }], { flavour: "pandas" });
  a(/# Manual thing/.test(code), "the specless step is not carried as a comment");
  a(/no code equivalent/.test(code), "the comment does not say why");
  a(/2 steps could not be expressed/.test(code),
    "the generated file does not say how many steps are missing from it");
});

t("the code writes the table out at the end", () => {
  a(/to_csv/.test(toPython([], { flavour: "pandas" })), "pandas: no write");
  a(/write_csv/.test(toPython([], { flavour: "polars" })), "polars: no write");
});

/* ---------------- 5. what runSpec refuses ---------------- */

t("runSpec refuses a spec it does not know, rather than doing nothing quietly", () => {
  a(/default:\s*return false/.test(runSpecSrc), "an unknown op does not return false");
  a(/if \(spec\.col && i < 0\) return false/.test(runSpecSrc),
    "runSpec does not check the column exists before acting on its index");
  a(/catch/.test(runSpecSrc), "runSpec has no catch, so one bad step aborts the whole replay");
  /* A spec recorded with no column gets index -1, planPipeline calls it
     "ready" because there is no column name to fail to find, and the step then
     reads r[-1] — undefined, which isMissing calls missing. A dropna would
     delete every row in the dataset. */
  a(/if \(!spec\.col && spec\.op !== "dedupe"\) return false/.test(runSpecSrc),
    "runSpec runs column-scoped ops with no column, which acts on index -1");
});

/* The emitters read named fields off the spec — `s.dir`, `s.value`, `s.to`,
   `s.n`. A spec recorded without them emits code that silently does something
   else: a descending sort becomes ascending, a fill inserts undefined. */
t("each recorded spec carries the fields its emitter reads", () => {
  const need = { sort: "dir", fillna: "value", astype: "to", sample: "n",
                 rename: "to", scale: "method", regex: "pattern" };
  for (const [op, field] of Object.entries(need)){
    const m = new RegExp(`op:\\s*"${op}"[^}]*`).exec(data);
    a(m, `no ${op} spec is recorded anywhere`);
    a(new RegExp(`\\b${field}\\b`).test(m[0]),
      `the ${op} spec does not carry "${field}", which its emitter reads: ${m[0].slice(0, 90)}`);
  }
});

/* The whole-table case of "drop rows with any missing value" cannot be
   expressed as a single-column dropna, so it must record NOTHING rather than a
   spec with an undefined column. */
t("an operation that cannot be expressed records no spec at all", () => {
  const i = data.indexOf('op:"dropna"');
  a(i > 0, "dropna is not recorded");
  const win = data.slice(i - 200, i + 80);
  a(/ci<0 \? null :/.test(win),
    "the whole-table case records a dropna spec with no column, which would delete every row on replay");
});

/* Every branch reports whether it ran, because the caller counts them and
   tells the user "Applied N steps". A branch that returns nothing counts as a
   failure and the number quietly disagrees with what happened. */
t("every replay branch reports that it ran", () => {
  const cases = runSpecSrc.split(/case\s+"/).slice(1);
  for (const c of cases){
    const name = c.slice(0, c.indexOf('"'));
    a(/return true/.test(c.split("case ")[0]), `the ${name} branch does not report that it ran`);
  }
});

/* ================= the preset describes its SOURCE =================
   REPORTED FROM THE WALKTHROUGH. A preset exported after a group-by came back
   with `"profile": null` and
   `"sourceColumns": ["bucket","n","sum_amount","mean_amount"]` — the columns
   the recipe PRODUCED, recorded as the columns it was built FROM.

   Both are the same fault: the export reads the CURRENT dataset, and by then
   the recipe has already replaced it. A preset that misdescribes its own input
   is worse than one that omits it — `planPipeline` is handed the target's
   columns so it survives, but a person reading the file, and the drift report
   that compares against the profile, are both told something false with
   nothing saying so (rule 108).

   And `datasetProfile` had no caller at all: built and swept in D8, never
   reachable from the app. Rule 50, the same position `groupRows` was in after
   D6 and `driftReport` still is. */

t("the source shape is captured at load, before any operation can change it", () => {
  const src = grab(data, "loadDataset");
  a(/srcColumns\s*=/.test(src),
    "loadDataset does not record the columns the file arrived with, so nothing can describe the recipe's input once it has run");
  /* `srcProfile = null` also matches a loose /srcProfile\s*=/, so the pin has
     to name the CALL. `loadDataset` touches the DOM and cannot be run here, so
     this proves the line exists and not that it fires (rule 7) — the
     walkthrough is what proves that. Both loose forms survived the sweep. */
  a(/datasetProfile\(/.test(src),
    "loadDataset never calls datasetProfile — it has been unreachable from the app since D8 (rule 50), which is why every preset carried \"profile\": null");
  a(/datasetProfile\(ds,\s*ds\.columns\.map\(\(_,\s*i\)\s*=>\s*colType\(i\)\)/.test(src),
    "the profile is taken with types the app does not hold — datasetProfile refuses to guess for exactly this reason (rule 121)");
});

t("the exported preset carries the source columns, not the current ones", () => {
  const call = /ML\.exportPipeline\(([^;]*?)\)\]/.exec(data);
  a(call, "the export call site could not be found");
  a(!/columns\s*:\s*cols\b/.test(call[1]),
    `the preset records the CURRENT columns as its source: ${call[1]}`);
  a(/columns\s*:\s*srcColumns/.test(call[1]),
    `the preset does not record the source columns: ${call[1]}`);
  a(/profile\s*:\s*srcProfile/.test(call[1]),
    `the preset does not carry the profile, so it exports "profile": null: ${call[1]}`);
});

t("a profile of the source is what exportPipeline stores, and it round trips", () => {
  /* exportPipeline and parsePipeline already handle this (D8) — what was
     missing was a caller. Pinned end to end so a future edit cannot quietly
     drop the profile again and leave the format claiming to support it. */
  const ds = { columns:["region","amount"], rows:[["north","10"],["south","20"],["north","30"]] };
  const prof = ML.datasetProfile(ds, ["cat","num"], { name:"t.csv" });
  const json = ML.exportPipeline([{ text:"x", spec:{ op:"drop", col:"amount" } }],
    { name:"t.csv", columns: ds.columns, profile: prof });
  const back = ML.parsePipeline(json);
  a(back.profile, "the profile did not survive the round trip");
  eq(back.sourceColumns, ["region","amount"], "the source columns did not survive");
  eq(back.profile.columns.map(c=>c.name), ["region","amount"], "the profile's columns");
});

/* ================= the pipeline has to be findable =================
   BACKLOG-DATA Wave 3 item 1. `exportPipeline`, `parsePipeline`,
   `planPipeline` and `runSpec` all work — and they were filed at
   Export → Code, beside "Python — pandas". Nobody looking for "clean this
   month's file the way I cleaned last month's" opens an export menu. It is not
   an export format; it is the only feature in the app that makes work carry
   forward.

   This is the same fault as `parseSQLSchema` in Schema S4, one notch milder:
   there the feature had NO door, here it has one nobody would think to open.
   Both present identically — as "I couldn't find it" — and neither is visible
   to any test that lifts a function and calls it (rules 143, 144).

   The Recipe card is where the steps already are, so it is where a person
   asking "can I keep these?" is already looking. Source-text pins: the card is
   built by `renderClean` and cannot be rendered here (rules 7, 23). */

t("the Recipe card offers to save the pipeline and to apply one", () => {
  a(/id="recipeSave"/.test(data),
    "the Recipe card has no save control — the only route is Export → Code, next to the pandas emitter (Wave 3 item 1)");
  a(/id="recipeLoad"/.test(data),
    "the Recipe card has no way to apply a saved pipeline to this file");
  a(/\$\("#recipeSave"\)\.onclick/.test(data), "the save control is markup with no handler");
  a(/\$\("#recipeLoad"\)\.onclick/.test(data), "the apply control is markup with no handler");
});

t("the two controls reach the functions that already exist, not new copies", () => {
  const save = /\$\("#recipeSave"\)\.onclick[^;]*;/.exec(data);
  const load = /\$\("#recipeLoad"\)\.onclick[^;]*;/.exec(data);
  a(save && load, "one of the handlers is missing");
  a(/savePipelineFile|exportPipeline/.test(save[0]),
    `the save control does not reach the exporter: ${save[0]}`);
  a(/loadPipelineFile/.test(load[0]),
    `the apply control does not reach loadPipelineFile — a second implementation would drift from it: ${load[0]}`);
});

t("saving a pipeline goes through one implementation, not two", () => {
  /* The export menu and the Recipe card must call the SAME thing. Two writers
     of the same file is rule 53 with a format in the middle, and the one that
     drifts is whichever is edited second. */
  a(/function savePipelineFile\(/.test(data),
    "there is no single function that writes a preset, so the menu and the card each build their own");
  const menu = /if \(a==="pipe"\)[^;]*;/.exec(data);
  a(menu, "the export menu row for the preset is missing");
  a(/savePipelineFile\(\)/.test(menu[0]),
    `the export menu still builds its own preset instead of calling the shared writer: ${menu[0]}`);
});

t("saving an empty recipe is refused, not written out as a preset with no steps", () => {
  /* Promoting the control into the Recipe card means it is visible from the
     first second, when there is nothing to save — so the empty case became
     reachable in a way it never was from the export menu. A preset with zero
     steps imports fine and does nothing, which is the quietest possible way to
     waste someone's afternoon (rule 108). */
  const fn = grab(data, "savePipelineFile");
  a(fn, "savePipelineFile is not in this build");
  a(/if\s*\(!recipe\.length\)/.test(fn),
    "an empty recipe is written out as a preset with no steps — it imports, plans zero steps, and reports nothing wrong");
  a(/toast\(/.test(fn), "the refusal is silent, so the button looks broken rather than inapplicable");
});

t("applying a pipeline is offered even before any step has been recorded", () => {
  /* The reason to look for this feature is that you have a NEW file and an old
     recipe — so gating the control on a non-empty recipe hides it at exactly
     the moment it is wanted. */
  const card = data.slice(data.indexOf('<h3>Recipe'), data.indexOf('<h3>Recipe') + 1400);
  a(/id="recipeLoad"/.test(card), "the apply control is not in the Recipe card");
  const gated = /recipe\.length\s*\?[^`]*id="recipeLoad"/.test(card);
  a(!gated, "the apply control is hidden when the recipe is empty, which is when it is most useful");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

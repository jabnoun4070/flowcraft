# FlowCraft Data — backlog

Read `DATA-AUDIT.md` first: it is the measured inventory this list comes from,
including the three findings that shaped the waves and one earlier claim of
mine that it corrects. `SUITE-AUDIT.md`'s amendment covers why Data came ahead
of Proto.

The one-line version *was*: eight of nine central functions could be replaced
by a constant and all 13 of Data's suites stayed green. **As of D4 that is no
longer true of any of them — Wave 1 is complete.** Six sweeps, 174 sabotages,
0 skipped.

## Wave 1 — Trust the numbers

Coverage debt, and a precondition for the rest. Nothing here can be changed
safely while a central function can be neutered unnoticed.

1. ~~**Numeric core.**~~ **DONE, D1.** `data-stats.test.mjs` (12 assertions,
   reads `FC_DATA`) over `toNum`, `inferType`, `quantile`, `pearson`;
   `_sabotage-data-stats.mjs` 16/16, 0 skipped — **this app's first sweep**.
   One defect fixed: `toNum("Infinity")` returned `Infinity`, because
   `isNaN("Infinity")` is false.
2. ~~**`parseCSV` and `parseJSON`.**~~ **DONE, D2.** `data-parse.test.mjs`
   (16), sweep 21/21. Three defects fixed: cells beyond the header were
   discarded silently (now counted and reported at load); JSON keys first seen
   after row 300 were dropped (now scans every row); an array of scalars was
   accepted as a table with no columns (now refused).
3. ~~**`evalExpr`.**~~ **DONE, D2.** `data-expr.test.mjs` (19), sweep 22/22 —
   precedence, associativity, comparison binding, division by zero, string
   variables, the function table, the refusals. No fix needed. **Recorded:** no
   boolean or power operators, so `a > 1 && b < 2` returns NaN in every row
   with no explanation. Pinned by behaviour; see Wave 4.
4. ~~**`colStats`, `rowMatches`, `viewIdx`.**~~ **DONE, D3.**
   `data-view.test.mjs` (17), sweep 26/26. No defects, but seven sabotages
   survived the first run — every one a fixture too weak to separate the right
   answer from the wrong one. See DATA-AUDIT.md.
5. ~~**`agg` and `buildChart`.**~~ **DONE, D2 and D4.** `data-chart.test.mjs`
   (42), sweep **63/63**, covering all seven chart types and `corrSVG`
   separately. Three defects fixed: the correlation heatmap ignored the
   filter while the panel said it did not (r read 0.00 where the scatter of
   the same columns read 1.000); the `Math.min(...ns)` spread crash D2 fixed
   in `agg` was still standing in the histogram and the line chart (measured:
   125,000 fine, 130,000 `RangeError`); and four `Math.min(0,mn)` clamps could
   never fire and were deleted. **Escaping was checked and is clean** — no
   crafted column name or cell value escapes any of the seven types — and is
   now pinned and swept rather than left as a reading.
6. **`runSpec`** — vocabulary, refusals and the column guard covered in D3 via
   `data-pipeline.test.mjs`. What remains is running a real pipeline against a
   real dataset end to end, which is the same work as Wave 2 item 3 and should
   be done there.

## Wave 2 — Reproducibility

Data's strongest claim is that an analysis can leave the tool. It is true for 8
operations out of ~18.

1. ~~**Record a `spec` at the call sites that have none.**~~ **DONE, D3.**
   Six added — `astype`, `dedupe`, `dropna`, `fillna`, `sample`, `sort` —
   taking the recorded vocabulary from **8 to 14**. No new emitters written.
   `runSpec` learned them at the same time, because a spec the emitters can
   write but `runSpec` cannot execute is worse than no spec: `planPipeline`
   says "ready" and nothing happens. `data-pipeline.test.mjs` (17), sweep
   18/18. Two defects found: a column-less `dropna` would have deleted every
   row on replay, and the sort spec did not carry its direction.
   **Still unrecorded:** `filter` (needs the filter set expressed as one
   comparison), `clip`, `nullout` and `outfilter` (recorded by the ML path but
   with the outlier factor implicit).
2. ~~**Reconcile the two `pearson` implementations.**~~ **DONE, D5.** One
   contract: `null` as the refusal sentinel, pairwise cleaning inside the
   function, length trusted to the cleaning. **Delete-one was not available** —
   `dataml.js` reaches the page only via the module script that sets
   `window.ML`, and an ES import fails from `file://`, so the duplication is
   structural; the DIFFERENCE was deleted instead and `data-stats.test.mjs`
   now pins the agreement. Measured over 20,000 generated pairs: **zero
   displayed correlations change.** One defect found by the diff: raw string
   cells were concatenated by `reduce((a,b)=>a+b,0)` into one long number,
   reporting r = 0.9999998 from nonsense. Two guards died in the unification
   and the sweep found both (rule 118).
3. **Round-trip test.** Export a pipeline, re-import, apply to the same data,
   assert the result is identical. D3 covers export → re-import → re-plan; what
   is missing is APPLYING it and comparing the data. Wave 1 item 6 folds in
   here.
4. **Say how many steps are replayable** before the user relies on it.

## Wave 3 — Work that carries forward *(the thesis)*

Everything before this wave makes a SESSION good. This wave is the only one
that makes the NEXT session cheaper, and it is the difference between a nice
tool and one people organise their month around.

1. ~~**Promote the pipeline out of the export menu.**~~ **DONE — D18.** Both controls are in the Recipe card; the export-menu row calls the same writer. Original note: `exportPipeline`,
   `parsePipeline`, `planPipeline` and `runSpec` all exist and work. They are
   filed at Export → Code → rows 4 and 5, next to "Python — pandas". Nobody
   looking for "clean this month's file the way I cleaned last month's" will
   look in an export menu. It is not an export format; it is the only feature
   in the app that makes work carry forward.
2. ~~**Dataset profile.**~~ **DONE — D8.** `datasetProfile(ds, types, meta)`
   in `flowcraft-dataml.js`, saved INSIDE the pipeline preset (format v2; v1
   presets still load). Carries the app's types, missing/present/distinct, and
   either a capped category SET or a numeric summary with quartiles plus an
   `unparseable` count — the three things item 3 needs. Note: the pre-existing
   `profile()` is a different, looser artefact for the red-flag scan and
   disagrees with the app about types; do not confuse them.
3. ~~**Drift report.**~~ **DONE — D9.** `driftReport(profile, ds, types, opts)`
   in `flowcraft-dataml.js`. INPUT-SIDE: it compares the authored-against
   profile to the new file before the recipe runs — the mid-recipe variant was
   the only thing that needed the aggregate-as-a-step decision, and it is a
   nice-to-have. **No UI surface yet**: wire it to the preset-import panel WITH
   its entry point in one change (rule 50). It reported, when built: new categories, moved medians, a parse failure rate
   that was zero last month and is 4% now. This is the feature people tell
   colleagues about, and nothing in the lightweight tier does it.
4. ~~**Match a pipeline to a file by column signature.**~~ **DONE — D19.**
   `columnSignature` and `matchPipelines` in `flowcraft-dataml.js`; a capped
   localStorage store and a load-time toast in the app. Graded exact/covers/
   partial, keyed on `sourceColumns`. **Wave 3 is complete.**

## Wave 4 — Interrogation

Turns "I look at charts" into "I question data". All client-side, all pure
logic under the UI.

1. ~~**Group-by / aggregate as a TABLE operation.**~~ **DONE — D6 extracted
   `groupRows()`, D7 shipped the operation.** Replaces the dataset (Data holds
   one table); groups the WHOLE table rather than the filtered view, because
   filters are not recorded as a spec and a filtered result could not be
   reproduced; output is `key, n, ${kind}_${col}…` sorted by key. Recorded,
   replayable, and writable as pandas, polars and SQL — five call sites swept
   separately. Output column names are resolved once at record time and carried
   on the spec (rule 121). **Open at the Wave 3 boundary:** whether an
   aggregate output should become a pipeline step that downstream steps run
   against. `toSQL` builds one `SELECT`, so a step recorded after a `GROUP BY`
   is currently refused with a note naming it rather than folded in silently.
2. **Cross-filtering.** Click a bar, a bin or a slice; the table filters to
   those rows. `filters`, `viewIdx()` and the chart's own category keys are all
   in place — this is wiring, not architecture, and it is the single change
   that most alters how the tool feels.
3. **Drill-through** from a mark to the rows behind it. This is the consumer
   for `groupRows`' row-indices field, which rule 120 says to add back only
   with it — it is still dropped.
4. **Smart wrangling suggestions.** "Column 4 is 12% missing; 3 rows are exact
   duplicates; `date` mixes two formats" — one click to fix, recorded into the
   recipe. Same profile substrate as Wave 3.
5. **Driver analysis** — which segment explains a change. A COMPUTED quantity
   (contribution analysis), not an LLM feature: local, provable, sweepable.
6. **Date parsing done properly.** Explicit formats. The line chart currently
   uses `Date.parse(v)`, which for `03/04/2024` is implementation-defined and
   browser-dependent — the same file plots differently in Chrome and Safari
   with nothing on screen saying so. Rule 108's shape.
7. **Pivot / crosstab**, once group-by exists. **Unblocked as of D7.**
   `groupRows` and `aggNames` are the substrate; a crosstab is two key columns
   rather than one, and the naming rule and the spec-carries-the-names
   discipline (rule 121) carry over unchanged.
8. **Read from a URL** — `fetch` a CSV or JSON client-side. The only piece of
   the "connectivity" story that needs no backend.

## Wave 5 — Proof

**D10: `toSQL` now emits CTE stages.** A step recorded after an aggregate, and a
second aggregate, are both expressible — they used to be dropped with an
`-- unsupported:` note. **D11: the generated sort now matches the app.** The spec carries the key's
type; pandas and polars sort through a computed key rather than by dtype.
Remaining: nothing in the repo RUNS the generated code. A round-trip harness
that executes it against the same fixture and compares to `aggregateDataset`
is the real Wave 5 item, and it needs Python in the test environment.

The claim no competitor makes, and the reason to prefer this tool for work that
has to be defensible. Each item is only worth shipping if it is TRUE: a
verification that passes on a divergent script is worse than none (rule 108).

1. **Verified codegen.** Embed the expected result in the generated script —
   row count, column set, per-column checksums — so running it prints
   "reproduces FlowCraft output" or names the step that diverged. GUI-to-pandas
   codegen is "close but subtly different" in every tool that ships it; this is
   the sabotage-sweep method as a product feature.
2. **Provenance.** Which steps touched this column, and what changed.
3. **Before/after diff** — cells modified, rows dropped, by which step.

## Wave 6 — Verification debt

11 of Data's suites still hardcode the source path and cannot be swept
(rule 73). One session, mechanical, no behaviour change. Was Wave 5.

**Larger than it looked, measured in D7.** Those suites hardcode
`flowcraft-dataml.js` as well, so until D7 no sweep in the repo could sabotage
that file at all: `toPython`, `toSQL`, `planPipeline`, `parsePipeline`,
`exportPipeline` and the entire feature-engineering module reported green for
their whole life with no sabotage aimed at them. `data-aggregate.test.mjs`
reads `FC_DATAML` and its sweep patches either file, with a canary per file
(rule 123). The pattern to copy is there; the other eleven suites still need
it, and a suite needs an env var for EVERY source it reads, not just the one
the app is named after.

## Product invariants — not features, constraints

Load-bearing for the whole strategy. Breaking one costs the only defensible
property the tool has.

* **No server-side processing.** The moment a CSV is parsed anywhere but the
  browser, the claim dies. `flowcraft-session.js` already states the design:
  "deliberately stateless on the server: datasets stay on the device."
* **Recipes and pipelines may sync; DATASETS may not.** "Save my work to the
  cloud" sounds like one feature and is two, with completely different risk.
  Split them in the architecture before someone builds the obvious version.
* **No LLM panel over the data.** Needs the data or its schema to leave.
* **Say it on the page.** An invisible privacy property is worth zero. Once
  this is a website with a login screen, every user will assume their file was
  uploaded, because every other website works that way.

## Deliberately not doing

Warehouse connectors, pushdown execution, streaming, scheduled distribution,
row-level RBAC, real-time co-authoring, embedded-analytics SDKs, "billions of
rows". All need the backend this tool does not have and should not grow. That
list describes Looker; competing with it on its own terms is unwinnable and
abandons the wedge.

**DuckDB-WASM is a genuine fork, not a feature.** It would give a real SQL
editor, columnar speed, Parquet, and an order of magnitude more rows — all
client-side, all still private. It also breaks "single file, no build step, no
external dependencies", which has been deliberate since the beginning. Decide
it on purpose or not at all.

**`dropCols` leaves `plotCfg` stale.** It remaps `filters` and `sortCol` for
the removed indices and leaves `plotCfg.x/y/series` pointing at shifted
columns, so dropping a column silently charts a different one. Found in D7
while deciding what the aggregate had to reset, deliberately not fixed there —
it is a defect in a neighbouring operation and belongs to its own change.
Rule 108's shape: nothing on screen says anything is wrong.

**Measure the row ceiling and publish it.** The chart path threw past ~125,000
rows until D5 and nobody had measured the table render at 500,000. An honest
stated limit beats a discovered one.

/* Hub — quick actions and batch conversion.
 *
 * A BEHAVIOUR pass (rule 109). Hub had four suites and NO sweep of any kind
 * before this; it is the front door and has the least evidence in the estate.
 *
 * The decisions pinned here:
 *
 *  1. BATCH IS THE DEFAULT. `runBatch` returns one result per input, in input
 *     order, INCLUDING failures. A batch that stops at the first bad file makes
 *     the user find it by bisection; one that drops it silently is worse
 *     (rule 108).
 *  2. FIDELITY IS REPORTED. Every conversion that loses something says so.
 *     Nesting cannot survive a table; a tab inside a TSV value is a hazard.
 *  3. TYPE CONVERSION IS CONSERVATIVE. A delimited file holds strings. A value
 *     becomes a JSON number only when it round-trips to the SAME text, so
 *     `007` stays a zip code and `1e5` stays what the user typed.
 *  4. THE MENU IS FILTERED BY WHAT THE FILES CAN FEED. Offering an action that
 *     will fail after the click is the same fault as an unreachable one, from
 *     the other side (rules 143, 57).
 *
 * Run against a different build with:
 *   FC_QA=… node hub-quickactions.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);

const QA = await import(new URL(process.env.FC_QA || "../flowcraft-quickactions.js", import.meta.url).href);
const ML = await import(new URL(process.env.FC_DATAML || "../flowcraft-dataml.js", import.meta.url).href);
const hub = readFileSync(new URL(process.env.FC_HUB || "../flowcraft-hub.html", import.meta.url), "utf8");

/* Rule 72: every field here separates something. `name` holds a comma AND a
   quote so the delimiter and the escape are both decidable; `zip` holds 007 so
   conservative typing is decidable; `note` holds a tab so the TSV hazard is
   decidable; `qty` is a plain integer so a build that typed NOTHING would show. */
const CSV = 'name,zip,qty,note\n"Ada, L",007,3,plain\n"He said ""hi""",90210,12,"a\tb"\n';

/* ================= 1. parsing ================= */

t("quoted delimiters and doubled quotes are read correctly", () => {
  const { columns, rows } = QA.parseDelimited(CSV);
  eq(columns, ["name", "zip", "qty", "note"], "columns");
  eq(rows.length, 2, "row count — a trailing newline must not make a third row");
  eq(rows[0][0], "Ada, L", "a quoted comma was split");
  eq(rows[1][0], 'He said "hi"', "a doubled quote was not unescaped");
});

t("a short row is padded rather than shifting every later column", () => {
  const { rows } = QA.parseDelimited("a,b,c\n1,2\n");
  eq(rows[0], ["1", "2", ""], "a ragged row");
});

t("the delimiter is detected when the file is tab separated", () => {
  const { columns, rows } = QA.parseDelimited("a\tb\n1\t2\n");
  eq(columns, ["a", "b"], "tab-detected columns");
  eq(rows[0], ["1", "2"], "tab-detected row");
});

/* ================= 2. conservative typing ================= */

t("a value becomes a number only when it round-trips to the same text", () => {
  eq(QA.looseNumber("3"), 3, "a plain integer");
  eq(QA.looseNumber("1.5"), 1.5, "a decimal");
  eq(QA.looseNumber("-2"), -2, "a negative");
  for (const s of ["007", "1e5", "+3", "1.50", "0x10", "", " ", "abc", "1,000", "Infinity", "NaN"])
    eq(QA.looseNumber(s), null, `${JSON.stringify(s)} must stay text`);
});

t("CSV to JSON keeps a leading-zero code as a string and a count as a number", () => {
  const r = QA.runTextAction("csv-to-json", "people.csv", CSV, ML);
  const o = JSON.parse(r.text);
  eq(o[0].zip, "007", "a zip code was converted to a number and lost its zeros");
  eq(o[0].qty, 3, "a plain integer was not converted");
  eq(o[0].name, "Ada, L", "the quoted value did not survive");
  eq(r.name, "people.json", "output filename");
});

/* ================= 3. fidelity is reported ================= */

t("nesting that a table cannot hold is reported, not dropped", () => {
  const json = JSON.stringify([{ id: 1, meta: { a: 1 } }, { id: 2, meta: null }]);
  const r = QA.runTextAction("json-to-csv", "x.json", json, ML);
  a(r.notes.some(n => /nest/i.test(n)),
    `a nested value was flattened with nothing saying so: ${JSON.stringify(r.notes)}`);
  a(/\{""a"":1\}|\{"a":1\}/.test(r.text), "the nested value was dropped entirely rather than stored as text");
});

t("a tab inside a value going into a TSV is reported", () => {
  const r = QA.runTextAction("csv-to-tsv", "x.csv", CSV, ML);
  a(r.notes.some(n => /tab/i.test(n)),
    `a value containing a tab was written into a TSV with nothing saying so: ${JSON.stringify(r.notes)}`);
});

t("a clean conversion reports no notes, so a note means something", () => {
  const r = QA.runTextAction("csv-to-json", "x.csv", "a,b\n1,2\n", ML);
  eq(r.notes, [], "a lossless conversion invented a warning");
});

/* ================= 4. round trips ================= */

t("CSV to JSON and back preserves every value", () => {
  const one = QA.runTextAction("csv-to-json", "x.csv", CSV, ML);
  const two = QA.runTextAction("json-to-csv", "x.json", one.text, ML);
  const before = QA.parseDelimited(CSV), after = QA.parseDelimited(two.text);
  eq(after.columns, before.columns, "columns did not survive the round trip");
  eq(after.rows, before.rows, "values did not survive the round trip");
});

t("a ragged JSON array keeps the columns only some rows have", () => {
  const json = JSON.stringify([{ a: 1 }, { b: 2 }]);
  const r = QA.runTextAction("json-to-csv", "x.json", json, ML);
  const back = QA.parseDelimited(r.text);
  eq(back.columns, ["a", "b"], "a key present on only one row was dropped");
  eq(back.rows, [["1", ""], ["", "2"]], "the ragged rows");
});

/* ================= 5. the menu ================= */

t("only the actions the dropped files can feed are offered", () => {
  const ids = QA.actionsFor(["a.csv", "b.csv"]).map(x => x.id);
  a(ids.includes("csv-to-json"), "a CSV cannot be offered CSV → JSON");
  a(!ids.includes("json-to-csv"), "a CSV was offered JSON → CSV, which fails after the click");
  a(!ids.includes("remove-bg"), "a CSV was offered an image action");
});

t("a mixed drop offers only what suits every file", () => {
  eq(QA.actionsFor(["a.csv", "b.png"]), [],
     "a mixed drop offered an action that would fail on half the files");
  const both = QA.actionsFor(["a.png", "b.jpg"]).map(x => x.id);
  a(both.includes("remove-bg") && both.includes("vectorize"), "two images were not offered the image actions");
  a(!both.includes("png-to-jpeg"), "a set including a JPEG was offered → JPEG");
});

t("the menu order is stable, so it does not reshuffle between drops", () => {
  eq(QA.actionsFor(["a.csv"]).map(x => x.id), QA.actionsFor(["a.csv"]).map(x => x.id), "two calls disagreed");
});

t("an unknown extension offers nothing rather than guessing", () => {
  eq(QA.actionsFor(["notes.xyz"]), [], "an unknown type was offered an action");
  eq(QA.actionsFor([]), [], "an empty drop offered actions");
  eq(QA.kindOf("photo.JPG"), "jpeg", "extensions are case sensitive");
  eq(QA.kindOf("noextension"), "", "a file with no extension");
});

/* ================= 6. batch ================= */

const fakeRun = async (id, file) => {
  if (file.name.includes("bad")) throw new Error("could not read this file");
  return { name: file.name + ".out", text: "x", notes: [] };
};

/* AWAITED HERE, not inside t(). The runner is synchronous: a test that returns
   a Promise is reported PASS the moment it returns, and its assertions settle
   afterwards with nobody listening. Three batch sabotages survived on exactly
   that — the suite was green because the assertions never ran. */
const BATCH = await QA.runBatch("csv-to-json",
  [{ name: "a.csv" }, { name: "bad.csv" }, { name: "c.csv" }], fakeRun);

t("a batch returns one result per input, including the failures", () => {
  eq(BATCH.length, 3, "a failing file removed a result — the user would have to find it by bisection");
  eq(BATCH.map(r => r.input), ["a.csv", "bad.csv", "c.csv"], "the output order does not match the input order");
  eq(BATCH.map(r => r.ok), [true, false, true], "which files succeeded");
  a(/could not read/.test(BATCH[1].error), "the failure does not carry its reason");
  a(BATCH[2].ok, "the batch stopped at the first failure instead of continuing");
});

t("the batch summary counts successes, failures and notes separately", () => {
  const res = [{ ok: true, notes: [] }, { ok: true, notes: ["lost something"] }, { ok: false }];
  const s = QA.batchSummary(res);
  a(/2 of 3/.test(s), `successes not counted: ${s}`);
  a(/1 failed/.test(s), `failures not counted: ${s}`);
  a(/1 with notes/.test(s), `notes not counted, so a lossy conversion looks identical to a clean one: ${s}`);
  a(!/failed/.test(QA.batchSummary([{ ok: true, notes: [] }])), "a clean batch mentions failures");
  a(!/with notes/.test(QA.batchSummary([{ ok: true, notes: [] }])), "a clean batch mentions notes");
});

t("the Markdown and SQL actions produce what their modules produce", () => {
  /* Neither had an assertion, and an action nothing exercises is an action
     that fails on its first real click. Both delegate to dataml.js rather than
     re-implementing, so what is checked is the DELEGATION and the filename. */
  const md = QA.runTextAction("csv-to-md", "people.csv", CSV, ML);
  eq(md.name, "people.md", "markdown filename");
  a(/\|/.test(md.text) && /name/.test(md.text), `not a markdown table:\n${md.text}`);
  const sql = QA.runTextAction("csv-to-sql", "people.csv", CSV, ML, { table: "people" });
  eq(sql.name, "people.sql", "sql filename");
  a(/INSERT INTO/i.test(sql.text), `not SQL inserts:\n${sql.text}`);
  a(/people/.test(sql.text), "the table name was not used");
});

t("an unknown action is refused by name rather than producing an empty file", () => {
  let msg = null;
  try { QA.runTextAction("nope", "x.csv", CSV, ML); } catch (e) { msg = e.message; }
  a(msg && /nope/.test(msg), `an unknown action did not name itself: ${msg}`);
});

/* ================= 7. the image actions, reported broken =================
   Both failed on their first real image, and both for the same reason: I
   guessed what FCVectorize returns instead of reading it (rule 152 again, one
   session later).
     · removeBackground returns { data, width, height, removed, key } — a plain
       object, NOT an ImageData, so putImageData refused it.
     · trace returns { width, height, layers } — NOT an SVG string, so the
       download was a bare object and the browser showed an XML tree.
     · a .svg written as text/plain is not an image to the browser either. */

t("layers become an SVG document, not a bare object", () => {
  const res = { width: 40, height: 20, layers: [
    { d: "M0 0H10V10H0Z", color: "#123456" }, { d: "M5 5H8V8H5Z", color: "#abcdef" } ] };
  const svg = QA.layersToSVG(res);
  a(/^<svg /.test(svg), `not an SVG document:\n${svg}`);
  a(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg),
    "no xmlns — a browser shows this as an XML tree rather than an image, which is exactly what was reported");
  a(/width="40"/.test(svg) && /height="20"/.test(svg),
    "no intrinsic size: an <svg> with only a viewBox collapses to nothing in an auto-width container");
  a(/viewBox="0 0 40 20"/.test(svg), "no viewBox");
  eq((svg.match(/<path /g) || []).length, 2, "one path per layer");
  a(/fill="#123456"/.test(svg) && /fill-rule="evenodd"/.test(svg), "the layer colour or fill rule was dropped");
});

t("an empty trace produces a valid empty document rather than broken markup", () => {
  const svg = QA.layersToSVG({ width: 10, height: 10, layers: [] });
  a(/^<svg /.test(svg) && /<\/svg>$/.test(svg), `an empty trace produced malformed markup:\n${svg}`);
  eq((svg.match(/<path /g) || []).length, 0, "paths were invented");
});

/* Rules 53 and 117: Pro's `vecSvgMarkup` does the same job and lives in
   flowcraft-pro.html, which cannot be imported. The duplication is structural,
   so what is asserted is that the two AGREE. */
t("the Hub's SVG assembly agrees with Pro's", () => {
  const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
  const i = pro.indexOf("\nfunction vecSvgMarkup(");
  a(i > 0, "vecSvgMarkup is not in Pro any more — reconcile the two");
  let j = pro.indexOf("{", i), d = 0, k = j;
  while (k < pro.length){ if (pro[k] === "{") d++; else if (pro[k] === "}"){ d--; if (!d) break; } k++; }
  const vecSvgMarkup = new Function(pro.slice(i, k + 1) + "\nreturn vecSvgMarkup;")();
  const res = { width: 7, height: 3, layers: [{ d: "M0 0H1V1H0Z", color: "#000" }] };
  eq(QA.layersToSVG(res), vecSvgMarkup(res), "the two SVG assemblers disagree");
});

t("a download is given the media type its extension implies", () => {
  eq(QA.mimeFor("x.svg"), "image/svg+xml",
     "an .svg served as text/plain is shown by the browser as an XML tree, not an image");
  eq(QA.mimeFor("x.json"), "application/json", "json");
  eq(QA.mimeFor("x.csv"), "text/csv", "csv");
  eq(QA.mimeFor("x.md"), "text/markdown", "markdown");
  eq(QA.mimeFor("x.unknown"), "text/plain", "an unknown extension falls back rather than throwing");
});

/* ================= 8. UI scale is not engine scale =================
   MEASURED on the image the owner reported: `suggestSettings` returns
   `tolerance: 18` and `removeBackground` computes `tolerance * MAX_RGB_DIST`,
   so it wants 0..1. Passing the suggestion through unconverted was 100x too
   high and removed 160,000 of 160,000 pixels. Two correct functions, one
   silently wrong composition (rule 108). */

t("the background tolerance is converted from the UI scale to the engine scale", () => {
  const o = QA.bgOpts({ tolerance: 18, feather: 1, shrink: 0, everywhere: false }, [1, 2, 3]);
  eq(o.tolerance, 0.18, "a suggested tolerance of 18 must reach the engine as 0.18, not 18");
  eq(o.feather, 1, "feather is already in engine units and must NOT be divided");
  eq(o.key, [1, 2, 3], "the sampled key colour was dropped");
  eq(o.everywhere, false, "the everywhere flag");
});

t("the trace options are built, not passed through raw", () => {
  const o = QA.vecTraceOpts(6, 30, 10, "curved", 160000, { kind: "color", corners: 50, ignoreWhite: true });
  eq(o.colors, 6, "colours");
  eq(o.smoothness, 0.3, "smoothness must reach the engine as 0..1");
  eq(o.corners, 0.5, "corners must reach the engine as 0..1");
  a(o.smooth === true, "curved mode did not set smooth");
  a(o.noise > 2, `noise is an absolute pixel area scaled by image size, got ${o.noise}`);
  a(o.mode === "color", "the trace mode was lost");
});

/* Rules 53 and 117: Pro's `vecTraceOpts` and `bgrAdvice` do the same jobs and
   live in un-importable HTML, so what is asserted is that they AGREE. */
t("the option conversions agree with Pro's", () => {
  const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
  const lift = (n) => {
    const i = pro.indexOf("\nfunction " + n + "(");
    a(i > 0, `${n} is not in Pro any more — reconcile the two`);
    let k = pro.indexOf("{", i), d = 0;
    while (k < pro.length){ if (pro[k] === "{") d++; else if (pro[k] === "}"){ d--; if (!d) break; } k++; }
    return new Function(pro.slice(i, k + 1) + `\nreturn ${n};`)();
  };
  const proOpts = lift("vecTraceOpts");
  for (const args of [[6, 30, 10, "curved", 160000, { kind: "color", corners: 50, ignoreWhite: true }],
                      [2, 0, 0, "straight", 1e4, { kind: "bw", corners: 0 }],
                      [24, 100, 100, "curved", 5e5, { kind: "gray", corners: 100, whiteEverywhere: true }]])
    eq(QA.vecTraceOpts(...args), proOpts(...args), `vecTraceOpts disagrees on ${JSON.stringify(args[0])}`);
});

t("removing everything or nothing is reported, because both look like a picture of failure", () => {
  a(/whole image/i.test(QA.bgAdvice(1)), "removing 100% is not called out");
  a(/almost nothing/i.test(QA.bgAdvice(0)), "removing 0% is not called out");
  eq(QA.bgAdvice(0.4), "", "a reasonable result invented a warning");
});

t("the image actions expose the same dials as Pro, with the same scales", () => {
  a(/const DIALS = \{\s*\n\s*"remove-bg"/.test(hub), "there are no parameter controls — the suggestion is the only setting, and it was measured removing 100% of a real image");
  /* Pinned on the DIAL TUPLE, not the bare name: every one of these words also
     appears in the options object and in the engine call, so a build with the
     control deleted still matched the loose pin (rule 154). */
  for (const [k, label] of [["tolerance","Tolerance"], ["feather","Feather"], ["shrink","Shrink edge"]])
    a(hub.includes(`["${k}","${label}"`), `the background remover has no ${k} control`);
  for (const [k, label] of [["colors","Colours"], ["smoothness","Smoothness"], ["corners","Corners"], ["noise","Ignore specks"]])
    a(hub.includes(`["${k}","${label}"`), `the vectorizer has no ${k} control`);
  a(/QA\.bgOpts\(/.test(hub), "the Hub passes the raw suggestion to removeBackground, which is 100x too high");
  a(/QA\.vecTraceOpts\(/.test(hub), "the Hub passes the raw suggestion to trace, which is not the shape it takes");
  a(/\$\("#qaReset"\)\.onclick/.test(hub), "there is no way back to the suggested values after moving a dial");
});

t("an image result is previewed, because a cutout is judged by looking", () => {
  a(/const prev = /.test(hub),
    "there is no preview — the dials are guesswork with a download between every attempt, and the first version shipped a blank PNG nobody could see was blank");
  a(hub.includes("${prev}"), "the preview is computed and never inserted");
  a(hub.includes("background-image:linear-gradient(45deg"),
    "no checkerboard behind the preview, so a transparent cutout is indistinguishable from a white one");
  /* The regex is LIFTED FROM THE SOURCE AND RUN, not matched as text. It
     shipped as /\\.(png|svg)$/ — a doubled backslash from an escaping mistake,
     matching a literal backslash and therefore nothing — and the previous
     assertion passed because one of its alternatives matched the bare words
     "png|svg" somewhere in the line. A pin that tests for the presence of a
     regex cannot tell whether the regex WORKS (rule 154). */
  const m = /const prev = (\/.*?\/i?)\.test\(r\.name\)/.exec(hub);
  a(m, "the preview's file-type test could not be found");
  let re;
  try { re = new Function(`return ${m[1]};`)(); }
  catch { throw new Error(`the preview's file-type test is not a valid regex: ${m[1]}`); }
  for (const n of ["a-nobg.png", "b.svg", "c.jpeg", "d.webp"])
    a(re.test(n), `${n} would not be previewed — the test is ${m[1]}`);
  for (const n of ["e.csv", "f.json", "g.sql"])
    a(!re.test(n), `${n} would be previewed as an image — the test is ${m[1]}`);
});

t("the top bar is opaque, so nothing scrolls through it", () => {
  a(!/backdrop-filter:saturate\(1\.6\) blur\(12px\)/.test(hub),
    "the header is still translucent with a blur — content passing under it shows through, which is what the reported overlap was");
  a(/position:sticky;top:0;z-index:200;/.test(hub), "the header lost its raised stacking order");
});

/* ================= 9. reachable from the Hub ================= */

/* Five features in this codebase were built, covered and unreachable. These
   pins go in with the feature (rules 50, 143). The Hub page is DOM-bound, so
   they prove the wiring exists, not that it fires (rule 7). */

t("the Hub imports the quick actions and the modules they delegate to", () => {
  a(/flowcraft-quickactions\.js/.test(hub), "the Hub does not load the quick actions at all");
  a(/flowcraft-dataml\.js/.test(hub), "the Hub does not load the data module the text actions delegate to");
  a(/import ["']\.\/flowcraft-vectorize\.js["']/.test(hub),
    "the Hub does not IMPORT the vectorize module — a nav link to it is not the same thing, and remove-bg would fail after the click");
});

t("the Hub has a drop target and offers the actions it computes", () => {
  a(/id="qaDrop"/.test(hub), "there is no drop target, so nothing can be converted");
  a(/actionsFor\(/.test(hub), "the Hub does not filter the actions by what the files can feed");
  a(/runBatch\(id, picked, runOne\)/.test(hub),
    "the Hub does not pass the WHOLE picked set to the batch runner, so a multi-file drop silently loses files");
  /* Pinned on the EXPRESSION, not the identifier: `r.notes` also appears in
     the line that renders them, so a build that computed `const note = false`
     and left the dead render behind still matched. Same for the JPEG note —
     `hasAlpha(` survived a build whose true branch returned []. Both survived
     the sweep on the looser pin. */
  a(/\(r\.notes \|\| \[\]\)\.length/.test(hub),
    "the Hub does not test whether a conversion produced notes, so a lossy one looks clean");
  a(/Transparency was flattened/.test(hub),
    "the Hub writes a JPEG without saying transparency was flattened — JPEG has no alpha channel");
  /* The three faults reported from the first real image. */
  a(/new ImageData\(/.test(hub),
    "removeBackground's plain {data,width,height} is passed straight to putImageData, which refuses it");
  /* The call moved into `suggested()`, which caches it so moving a slider does
     not re-analyse the image. Pinned on the tool NAME wherever it is asked
     for — "vector" is not one suggestSettings knows. */
  a(/suggested\(img, "vectorize"\)/.test(hub),
    "the vectorize action asks suggestSettings for a tool name it does not know, so it gets no settings back");
  a(/layersToSVG\(/.test(hub),
    "trace's {width,height,layers} is written out as-is — the browser shows an XML tree, not an image");
  a(/mimeFor\(/.test(hub),
    "downloads are all text/plain, so an .svg opens as XML rather than an image");
});

t("the Hub offers to refine an image action in the tool that owns it", () => {
  /* The point of the handoff: Hub gives the automatic result in one drop, and
     Pro is one click away for the cases where a person has to look at it. */
  a(/refine/i.test(hub), "there is no route from a quick action into the tool that owns it");
  a(/flowcraft-handoff|sendToPro|fcHandoff/.test(hub),
    "the refine route does not use the existing handoff channel, so it would be a second implementation (rule 53)");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

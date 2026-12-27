/* Data — the file parsers. BACKLOG-DATA Wave 1 item 2.
 *
 * `parseCSV` and `parseJSON` are the first thing that touches a user's file and
 * the last thing anyone checks. Measured before this suite existed: both could
 * be replaced by `return { columns:["a"], rows:[["1"]] }` and all 13 of Data's
 * suites stayed green.
 *
 * A parser fault does not look like a fault. It does not throw, it does not
 * draw the wrong shape — it hands you a table that is missing something, and
 * every statistic, chart and export downstream is computed correctly from the
 * wrong data. Both defects fixed here are of that kind: cells that vanished
 * without a word.
 *
 * Run against a different build with:  FC_DATA=… node data-parse.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const grab = (src, n) => {
  const i = src.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
let _U = null, _E = null;
const lift = () => {
  if (_E) throw _E;
  if (_U) return _U;
  try { _U = new Function(grab(data, "parseCSV") + grab(data, "parseJSON")
        + "\nreturn { parseCSV, parseJSON };")(); }
  catch (e){ _E = e; throw e; }
  return _U;
};
const U = new Proxy({}, { get: (_, k) => lift()[k] });
const csv = (...args) => U.parseCSV(...args);

/* ---------------- 1. the shape of a file ---------------- */

t("a plain CSV becomes columns and rows", () => {
  const r = csv("a,b\n1,2\n3,4");
  eq(r.columns, ["a", "b"], "columns");
  eq(r.rows, [["1", "2"], ["3", "4"]], "rows");
});

t("a header cell that is blank gets a positional name", () => {
  eq(csv("a,,c\n1,2,3").columns, ["a", "col_2", "c"], "columns");
  eq(csv(" a , b \n1,2").columns, ["a", "b"], "header whitespace should be trimmed");
});

t("nothing at all is null, and a header with no rows is an empty table", () => {
  a(csv("") === null, "an empty file did not give null");
  a(csv("\n\n") === null, "a file of blank lines did not give null");
  const r = csv("a,b");
  eq(r.columns, ["a", "b"], "a header-only file lost its columns");
  eq(r.rows, [], "a header-only file invented rows");
});

/* Rule 15 — each delimiter separately. Detection reads the first line only, so
   a file whose header happens to contain another delimiter is the case that
   tells a real detector from one that counts the wrong thing. */
t("the delimiter is detected, and can be overridden", () => {
  eq(csv("a,b\n1,2").columns, ["a", "b"], "comma");
  eq(csv("a;b\n1;2").columns, ["a", "b"], "semicolon");
  eq(csv("a\tb\n1\t2").columns, ["a", "b"], "tab");
  eq(csv("a|b\n1|2").columns, ["a", "b"], "pipe");
  eq(csv("a;b\n1;2", ",").columns, ["a;b"], "an explicit delimiter was ignored");
  eq(csv('"a,x",b\n1,2').columns, ["a,x", "b"], "a quoted header containing the delimiter");
  /* Detection reads the HEADER LINE, not the whole file. This fixture is the
     one that tells the two apart: a comma-delimited file whose data happens to
     contain many semicolons. Counting over the whole text picks the wrong
     delimiter and the table comes out as one column. */
  eq(csv("a,b\n1;2;3;4;5,x\n6;7;8;9;0,y").columns, ["a", "b"],
     "the delimiter was counted over the whole file instead of the header line");
});

t("quoting survives delimiters, newlines and doubled quotes", () => {
  eq(csv('a,b\n"x,y",2').rows, [["x,y", "2"]], "a delimiter inside quotes ended the field");
  eq(csv('a,b\n"x\ny",2').rows, [["x\ny", "2"]], "a newline inside quotes ended the row");
  eq(csv('a,b\n"x""y",2').rows, [['x"y', "2"]], "a doubled quote did not become one quote");
});

t("line endings do not change the result", () => {
  const want = [["1", "2"], ["3", "4"]];
  eq(csv("a,b\n1,2\n3,4").rows, want, "LF");
  eq(csv("a,b\r\n1,2\r\n3,4\r\n").rows, want, "CRLF");
  eq(csv("a,b\r1,2\r3,4").rows, want, "CR");
  eq(csv("a,b\n1,2\n3,4\n\n").rows, want, "a trailing blank line became a row");
  /* The CRLF skip and the blank-row filter overlap: measured across twelve
     inputs, removing the skip changes nothing, because the empty row that the
     lone \n then produces is filtered out anyway. So the skip is not a second
     guard on the same bound (rule 42) — it is a mechanism whose effect is
     currently MASKED by another. Both are pinned here, because a change to the
     blank-row policy would expose the skip's absence as broken CRLF parsing,
     and nothing else would notice. */
  eq(csv("a,b\r\n\r\n1,2").rows, [["1", "2"]], "a blank CRLF line became a row");
  eq(csv("a\r\n1\r\n2").rows, [["1"], ["2"]], "a single-column CRLF file");
});

/* Excel writes a byte-order mark at the front of a CSV. If it survives into
   the first column's name, that column can never be matched by name again —
   every pipeline spec referring to it silently fails to plan. */
t("a byte-order mark does not end up in the first column's name", () => {
  eq(csv("\uFEFFa,b\n1,2").columns, ["a", "b"], "the BOM reached the column name");
});

/* ---------------- 2. rows that do not match the header ---------------- */

t("a short row is padded, not dropped", () => {
  eq(csv("a,b,c\n1").rows, [["1", "", ""]], "a short row lost its place");
});

/* MEASURED DEFECT. `header.map((_, i) => r[i] ?? "")` keeps exactly as many
   cells as the header has, so anything beyond it was discarded — silently.
   One unescaped quote or one stray delimiter in a 200,000-row file and a
   column's worth of values disappears with no error, no warning and no
   visible change in shape. Every statistic afterwards is computed correctly
   from data that is missing something. */
t("cells beyond the header are counted and reported, not silently discarded", () => {
  const r = csv("a,b\n1,2,3");
  eq(r.rows, [["1", "2"]], "the row shape should still follow the header");
  a(r.dropped === 1, `${r.dropped} cells reported dropped, expected 1 — a discarded cell must not be silent`);
  const many = csv("a,b\n1,2,3,4\n5,6\n7,8,9");
  a(many.dropped === 3, `${many.dropped} cells reported dropped across two ragged rows, expected 3`);
  a(csv("a,b\n1,2").dropped === 0, "a well-formed file reported dropped cells");
  a(csv("a,b").dropped === 0, "a header-only file reported dropped cells");
});

/* ---------------- 3. JSON ---------------- */

t("an array of objects becomes a table", () => {
  const r = U.parseJSON('[{"a":1,"b":"x"},{"a":2,"b":"y"}]');
  eq(r.columns, ["a", "b"], "columns");
  eq(r.rows, [["1", "x"], ["2", "y"]], "rows");
});

t("an array nested inside an object is found", () => {
  eq(U.parseJSON('{"meta":1,"data":[{"a":1}]}').columns, ["a"], "the nested array was not found");
});

t("null becomes empty and a nested value becomes its JSON", () => {
  const r = U.parseJSON('[{"a":null,"b":{"x":1},"c":[1,2]}]');
  eq(r.rows, [["", '{"x":1}', "[1,2]"]], "cell rendering");
});

t("a file with no usable array is refused", () => {
  for (const src of ["[]", '{"a":1}', "[1,2,3]"]){
    let threw = false;
    try { U.parseJSON(src); } catch { threw = true; }
    a(threw, `${src} was accepted and should not have been`);
  }
});

/* MEASURED DEFECT. The column scan read `data.slice(0, 300)`, so a key that
   first appears on row 301 never became a column and its values were dropped
   from every row. JSON exports commonly put optional fields on later records —
   an error field, a second address — and the effect is a table that looks
   complete and is not. The scan now reads every row: 100,000 rows of
   Object.keys costs milliseconds, which is not worth losing a column over. */
t("a key that first appears late still becomes a column", () => {
  const rows = Array.from({ length: 400 }, (_, i) => (i === 350 ? { a: i, late: "here" } : { a: i }));
  const r = U.parseJSON(JSON.stringify(rows));
  eq(r.columns, ["a", "late"], "a key first seen on row 351 was dropped");
  a(r.rows[350][1] === "here", `the late value is ${JSON.stringify(r.rows[350][1])}`);
  a(r.rows[0][1] === "", "rows without the key should be blank, not missing");
});

t("column order follows first appearance", () => {
  eq(U.parseJSON('[{"b":1,"a":2},{"c":3}]').columns, ["b", "a", "c"], "column order");
});

/* Rule 95 — counting the loss is only half the fix; the count has to reach the
   user. A `dropped` field nobody reads is the silent discard with extra steps. */
t("the load path reports discarded cells to the user", () => {
  const i = data.indexOf("loadDataset(f.name, parsed)");
  a(i > 0, "the file-load path is not in this build");
  const win = data.slice(i, i + 700);
  a(/parsed\.dropped/.test(win), "the load path never looks at the dropped count");
  a(/toast\(/.test(win), "the load path does not tell the user anything about it");
  a(/> 0/.test(win) || /dropped\s*&&/.test(win),
    "a well-formed file would be reported as having discarded cells");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

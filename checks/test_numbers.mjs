// How a cell becomes a number: grouped thousands, decimal commas, and what is no number. The page and its library must agree.
import fs from "fs"; import * as ML from "../flowcraft/web/flowcraft-dataml.js";
const page = fs.readFileSync(new URL("../flowcraft/web/flowcraft-data.html", import.meta.url), "utf8"), lib = fs.readFileSync(new URL("../flowcraft/web/flowcraft-dataml.js", import.meta.url), "utf8");
const cut = (a, b) => page.slice(page.indexOf(a), page.indexOf(b, page.indexOf(a))), line = (t, a) => t.slice(t.indexOf(a), t.indexOf("\n", t.indexOf(a)));
const P = new Function(line(page, "const isMissing") + "\n" + line(page, "function toNum") + "\n" + cut("function parseCSV", "/* A column of numbers") + cut("function decimalCommas", "function parseJSON") + line(lib, "const numCell") + "\nreturn { toNum, parseCSV, decimalCommas, numCell };")();
let good = 0, bad = 0; const ok = (c, n) => { c ? good++ : bad++; if (!c) console.log("FAIL", n); };

for (const [t, v] of [["12,5", 12.5], ["9,25", 9.25], ["0,125", .125], ["-3,5", -3.5], [",5", .5], ["1,2345", 1.2345], ["1.234,5", 1234.5], ["1 234,5", 1234.5], ["1\u202f234,5", 1234.5], ["1,234", 1234], ["1,234,567", 1234567], ["1,234.5", 1234.5], ["12,34,567", 1234567], ["1,5e3", 1500], ["1.234", 1.234], ["42", 42], ["1,2,3", null], ["1,,5", null], [",", null], ["12,", null], ["1.2.3", null], ["abc", null], ["", null], ["Infinity", null]]) for (const f of ["toNum", "numCell"]) ok(P[f](t) === v, `${f}(${JSON.stringify(t)}) gave ${P[f](t)}, wanted ${v}`);

const open = t => { const d = P.parseCSV(t); return [P.decimalCommas(d), d.rows]; };
{ const [c, r] = open("nom;note;coef\nAli;12,5;2\nÉmilie;13,75;1\nSami;9,25;3\n"); ok(c.join() === "note" && r.map(x => x[1]).join() === "12.5,13.75,9.25", "marks out of twenty: " + r.map(x => x[1])); }
{ const [c, r] = open("a;b\nx;1,234\ny;12,5\nz;\n"); ok(c.join() === "b" && r.map(x => x[1]).join("|") === "1.234|12.5|", "one sure cell decides for its column"); }
{ const [c, r] = open('a,b\nx,"1,234"\ny,"12,500"\n'); ok(!c.length && r[0][1] === "1,234", "grouped thousands stay as they are"); }
{ const [c, r] = open('a,b\nx,"1,234.50"\ny,"2,5"\n'); ok(!c.length && r[1][1] === "2,5", "a column that contradicts itself is left alone"); }
{ const [c, r] = open("a;b\nx;12,5\ny;Tunis, Sfax\n"); ok(!c.length && r[0][1] === "12,5", "a column with words is left alone"); }
ok(ML.toSqlInserts("t", ["n"], [["12,5"], ["1,234"]]).includes("12.5") && ML.toSqlInserts("t", ["n"], [["1,234"]]).includes("1234"), "SQL writes the same numbers");
console.log(`${good} passed, ${bad} failed`); process.exit(bad ? 1 : 0);

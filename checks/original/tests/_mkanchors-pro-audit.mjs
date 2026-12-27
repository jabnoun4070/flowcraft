/* Generate _sabotage-pro-audit.json from the source.
 *
 * Rule 100: a sabotage anchor is source text quoted inside source text, and
 * hand-escaping it goes wrong in BOTH directions — silently, as SKIPs. The
 * anchors live here as ordinary JavaScript strings, this script COUNTS each one
 * in its source file, and it REFUSES to write if any occurs other than exactly
 * once.
 *
 * This sweep covers the three findings of the P1 audit, which land in three
 * different suites:
 *
 *   pro-mermaid-roundtrip.test.mjs   the Mermaid export/import lap
 *   pro-sheet-formulas.test.mjs      the table's formula engine
 *   pro-starters.test.mjs            the starter gallery wiring
 *
 * Every entry therefore names its SUITE as well as its file, and the runner
 * runs that suite. Rule 123 says a sweep that patches two files needs a canary
 * per file; the same argument applies one axis over — a sweep that runs three
 * suites needs a canary per SUITE, or a sabotage aimed at a suite that is not
 * actually being run reports SURVIVED and reads as a hole in the tests rather
 * than as a broken rig (rule 165).
 *
 *   node _mkanchors-pro-audit.mjs          check and write
 *   node _mkanchors-pro-audit.mjs --check  check only, write nothing
 *
 * Re-run after ANY edit to either file, and after any code MOVE (rules 41, 149).
 * Run it twice: the second run is its idempotence assertion (rule 140).
 */
import { readFileSync, writeFileSync } from "node:fs";

const OUT = new URL("./_sabotage-pro-audit.json", import.meta.url);
const SRC = {
  pro:      readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8"),
  starters: readFileSync(new URL("../flowcraft-starters.js", import.meta.url), "utf8"),
};

const MERMAID  = "pro-mermaid-roundtrip.test.mjs";
const SHEET    = "pro-sheet-formulas.test.mjs";
const STARTERS = "pro-starters.test.mjs";

/* CANARY per suite (rule 36, rule 165): one sabotage each that MUST be caught,
   run before the others. Each proves that the rig reaches that suite at all. */
const canaries = [
  ["CANARY (mermaid) — the exporter emits nothing",
    [["function copyMermaid(){", "function copyMermaid(){ if (1) { console.log(\"graph TD\"); return; }"]],
    "pro", MERMAID],
  ["CANARY (sheet) — every formula evaluates to 1",
    [["function evalCell(t, r, c, seen){", "function evalCell(t, r, c, seen){ if (1) return \"1\";"]],
    "pro", SHEET],
  ["CANARY (starters) — the gallery is never offered",
    [["const fcOpenStarters = () => { if (!FCStarters.fromURL()) FCStarters.maybeShow(); };",
      "const fcOpenStarters = () => {};"]],
    "pro", STARTERS],
];

/* Each entry: [label, [[from, to], …], file, suite]. A sabotage tests what it
   CHANGES, not what its label says (rule 17), so the labels are written from
   the diff. */
const sabotages = [

  /* ---- 1. the Mermaid quote-aware layer: the fault this audit found ---- */
  ["the comment strip ignores quoting again, so %% inside a label truncates it",
    [["    if (line[i]===\"%\" && line[i+1]===\"%\" && !m[i]) return line.slice(0,i);",
      "    if (line[i]===\"%\" && line[i+1]===\"%\") return line.slice(0,i);"]], "pro", MERMAID],
  ["the statement splitter ignores quoting, so a label with a semicolon becomes two nodes",
    [["    if (line[i]===\";\" && !m[i]){ out.push(line.slice(start,i)); start = i+1; }",
      "    if (line[i]===\";\"){ out.push(line.slice(start,i)); start = i+1; }"]], "pro", MERMAID],
  ["the quote mask never enters a quoted region, so every helper is blind again",
    [["    if (s[i] === '\"'){ mask[i] = true; q = !q; continue; }",
      "    if (s[i] === '\"'){ mask[i] = true; continue; }"]], "pro", MERMAID],
  ["the quote mask never leaves a quoted region, so everything after the first quote is protected",
    [["  let q = false;\n  for (let i=0;i<s.length;i++){\n    if (s[i] === '\"'){ mask[i] = true; q = !q; continue; }",
      "  let q = false;\n  for (let i=0;i<s.length;i++){\n    if (s[i] === '\"'){ mask[i] = true; q = true; continue; }"]], "pro", MERMAID],
  ["a quoted node falls back to the regex, which stops at the first bracket",
    [["        const qn = mmdQuotedNode(rest);", "        const qn = null;"]], "pro", MERMAID],
  ["the quoted-label scanner stops at the first bracket instead of the closing quote",
    [["    while (j < rest.length && rest[j] !== '\"') j++;",
      "    while (j < rest.length && rest[j] !== '\"' && !rest.startsWith(close, j)) j++;"]], "pro", MERMAID],
  ["a quoted label is accepted without checking that its bracket closes",
    [["    if (!rest.startsWith(close, j+1)) return null;        // not this bracket",
      "    if (false) return null;        // not this bracket"]], "pro", MERMAID],
  ["the bracket table is searched shortest-first, so (( is read as ( and the type is lost",
    [["const MMD_BRACKETS = [[\"((\",\"))\"],[\"([\",\"])\"],[\"[(\",\")]\"],[\"[/\",\"/]\"],[\"{{\",\"}}\"],[\"{\",\"}\"],[\"(\",\")\"],[\"[\",\"]\"]];",
      "const MMD_BRACKETS = [[\"(\",\")\"],[\"[\",\"]\"],[\"((\",\"))\"],[\"([\",\"])\"],[\"[(\",\")]\"],[\"[/\",\"/]\"],[\"{{\",\"}}\"],[\"{\",\"}\"]];"]], "pro", MERMAID],
  ["the consumed length is measured from the regex match, so a quoted label leaves a tail behind",
    [["        rest = rest.slice(qn ? qn.len : nm[0].length).trim();",
      "        rest = rest.slice(qn ? qn.br.length : nm[0].length).trim();"]], "pro", MERMAID],
  ["an edge label keeps the quotes the exporter wrote around it",
    [["    prev = { a:id, label:mmdDecode((em[2]||\"\").trim().replace(/^\"([\\s\\S]*)\"$/,\"$1\")),",
      "    prev = { a:id, label:mmdDecode((em[2]||\"\").trim()),"]], "pro", MERMAID],
  ["an entity-encoded pipe is left encoded in the edge label",
    [["const mmdDecode = t => String(t).replace(/&#124;/g, \"|\");",
      "const mmdDecode = t => String(t);"]], "pro", MERMAID],
  ["the exporter writes edge labels unquoted, so a semicolon in one loses the link",
    [["(c.label ? '|\"' + esc(c.label).replace(/\\|/g, \"&#124;\") + '\"|' : \"\")",
      "(c.label ? '|' + esc(c.label).replace(/\\|/g, \"&#124;\") + '|' : \"\")"]], "pro", MERMAID],
  ["the exporter leaves a raw pipe in an edge label, which is the delimiter",
    [["esc(c.label).replace(/\\|/g, \"&#124;\")", "esc(c.label)"]], "pro", MERMAID],
  ["a newline in a node label is emitted raw instead of as a line break",
    [["  const esc = t => String(t||\"\").replace(/\"/g,\"'\").replace(/\\n/g,\"<br/>\").trim();",
      "  const esc = t => String(t||\"\").replace(/\"/g,\"'\").trim();"]], "pro", MERMAID],
  ["every exported node is a rectangle, whatever it was on the canvas",
    [["      case \"diamond\": return \"{\"+lbl+\"}\";", "      case \"diamond\": return \"[\"+lbl+\"]\";"]], "pro", MERMAID],
  ["a dashed connector is exported as a solid one",
    [["    const dashed = c.dash === \"dashed\" || c.dash === \"dotted\";",
      "    const dashed = false;"]], "pro", MERMAID],
  ["an arrowless connector is exported with an arrowhead",
    [["    const arr = dashed ? (c.endArrow!==\"none\" ? \"-.->\" : \"-.-\") : (c.endArrow!==\"none\" ? \"-->\" : \"---\");",
      "    const arr = dashed ? \"-.->\" : \"-->\";"]], "pro", MERMAID],
  ["images and charts are exported as nodes, so their links point at boxes that are not there",
    [["  const shapes = state.shapes.filter(s => ![\"image\",\"chart\",\"frame\"].includes(s.type));",
      "  const shapes = state.shapes.slice();"]], "pro", MERMAID],
  ["a link whose endpoint was not exported is emitted anyway",
    [["    if (!a || !b) continue;\n    const dashed", "    if (false) continue;\n    const dashed"]], "pro", MERMAID],
  ["the importer forgets the direction header, so LR diagrams come back top-down",
    [["      const m = line.match(/\\b(TD|TB|LR|RL|BT)\\b/i); if (m) dir = m[1].toUpperCase(); continue;",
      "      continue;"]], "pro", MERMAID],
  ["unsupported statements are dropped without being counted",
    [["    if (/^(subgraph\\b|end$|classdef\\b|class\\b|style\\b|linkstyle\\b|click\\b|direction\\b)/i.test(low)){ skipped++; continue; }",
      "    if (/^(subgraph\\b|end$|classdef\\b|class\\b|style\\b|linkstyle\\b|click\\b|direction\\b)/i.test(low)){ continue; }"]], "pro", MERMAID],
  ["a <br/> in an imported label stays as markup instead of becoming a line break",
    [["    const label = (txt ?? \"\").trim().replace(/^\"(.*)\"$/s,\"$1\").replace(/<br\\s*\\/?>/gi,\"\\n\").trim() || id;",
      "    const label = (txt ?? \"\").trim().replace(/^\"(.*)\"$/s,\"$1\").trim() || id;"]], "pro", MERMAID],
  ["a node with no label comes back blank rather than showing its id",
    [["    const label = (txt ?? \"\").trim().replace(/^\"(.*)\"$/s,\"$1\").replace(/<br\\s*\\/?>/gi,\"\\n\").trim() || id;\n",
      "    const label = (txt ?? \"\").trim().replace(/^\"(.*)\"$/s,\"$1\").replace(/<br\\s*\\/?>/gi,\"\\n\").trim();\n"]], "pro", MERMAID],

  /* ---- 2. the table's formula engine ---- */
  ["an average over nothing reports a real-looking zero again",
    [["  AVERAGE: v => v.length ? v.reduce((a,b)=>a+b,0)/v.length : NaN,",
      "  AVERAGE: v => v.length ? v.reduce((a,b)=>a+b,0)/v.length : 0,"]], "pro", SHEET],
  ["a median over nothing reports zero",
    [["  MEDIAN: v => v.length ? quantile(v, .5) : NaN,", "  MEDIAN: v => quantile(v, .5),"]], "pro", SHEET],
  ["a standard deviation over nothing reports zero",
    [["  STDEV: v => v.length ? sampleStd(v) : NaN,", "  STDEV: v => sampleStd(v),"]], "pro", SHEET],
  ["a variance over nothing reports zero",
    [["  VAR: v => v.length ? sampleStd(v)**2 : NaN,", "  VAR: v => sampleStd(v)**2,"]], "pro", SHEET],
  ["a sum over an empty range becomes an error rather than zero",
    [["  SUM: v => v.reduce((a,b)=>a+b,0),", "  SUM: v => v.length ? v.reduce((a,b)=>a+b,0) : NaN,"]], "pro", SHEET],
  ["the percent rewrite eats the modulo operator again",
    [["      s2 = s2.replace(/(\\d+(?:\\.\\d+)?)%(?![\\d.(A-Z])/g, (mm,d) => String(parseFloat(d)/100));",
      "      s2 = s2.replace(/(\\d+(?:\\.\\d+)?)%/g, (mm,d) => String(parseFloat(d)/100));"]], "pro", SHEET],
  ["a trailing percent stops being a percent",
    [["      s2 = s2.replace(/(\\d+(?:\\.\\d+)?)%(?![\\d.(A-Z])/g, (mm,d) => String(parseFloat(d)/100));\n",
      "\n"]], "pro", SHEET],
  ["division by zero returns Infinity instead of #DIV/0!",
    [["        const d = parseUnary();\n        if (d === 0) throw new Error(\"div0\");\n        v /= d;",
      "        const d = parseUnary();\n        v /= d;"]], "pro", SHEET],
  ["exponentiation binds left to right, so 2^3^2 is 64",
    [["    if (s[i] === \"^\"){ i++; return Math.pow(base, parseUnary()); }",
      "    if (s[i] === \"^\"){ i++; return Math.pow(base, parseAtom()); }"]], "pro", SHEET],
  ["multiplication no longer binds tighter than addition",
    [["  function parseAdd(){\n    let v = parseMul();", "  function parseAdd(){\n    let v = parseUnary();"]], "pro", SHEET],
  ["trailing junk after a valid expression is ignored instead of reported",
    [["  if (i !== s.length) throw new Error(\"trailing input\");", "  if (false) throw new Error(\"trailing input\");"]], "pro", SHEET],
  ["a two-character comparison is read as its first character, so <= becomes <",
    [["      for (const o of [\"<>\", \"<=\", \">=\", \"==\", \"!=\", \"<\", \">\", \"=\"]){",
      "      for (const o of [\"<\", \">\", \"=\", \"<>\", \"<=\", \">=\", \"==\", \"!=\"]){"]], "pro", SHEET],
  ["a range that starts past the last row is clamped to a plausible wrong answer",
    [["      if (Math.min(r1,r2) > maxR || Math.min(c1,c2) > maxC || r1 < 0 || c1 < 0){\n        err = \"#REF\"; return [];\n      }",
      "      if (false){\n        err = \"#REF\"; return [];\n      }"]], "pro", SHEET],
  ["a range includes the cell holding the formula, which then reports a cycle",
    [["          if (rr === r && cc === c) continue;   // never include self", "          if (false) continue;   // never include self"]], "pro", SHEET],
  ["text in a referenced cell is read as zero instead of #VALUE",
    [["      if (isNaN(v)){ err = \"#VALUE\"; return 0; }", "      if (isNaN(v)){ return 0; }"]], "pro", SHEET],
  ["a self-referring cell recurses instead of reporting #CYCLE",
    [["  if (seen.has(key)) return \"#CYCLE\";", "  if (false) return \"#CYCLE\";"]], "pro", SHEET],
  ["a whole-column range runs one row past the table",
    [["    const lastRow = Math.max(1, (t.data ? t.data.length : 1));",
      "    const lastRow = Math.max(1, (t.data ? t.data.length : 1) + 1);"]], "pro", SHEET],
  ["absolute references stop being stripped, so $A$1 is not a reference",
    [["    ex = ex.replace(/\\$/g, \"\");", "    ex = ex;"]], "pro", SHEET],
  ["the sample standard deviation divides by n instead of n-1",
    [["  return Math.sqrt(v.reduce((a,x)=>a+(x-m)*(x-m),0)/(n-1));",
      "  return Math.sqrt(v.reduce((a,x)=>a+(x-m)*(x-m),0)/n);"]], "pro", SHEET],
  ["the correlation drops the covariance term's mean correction",
    [["  return dd > 0 ? (n*sxy - sx*sy)/Math.sqrt(dd) : NaN;", "  return dd > 0 ? (n*sxy)/Math.sqrt(dd) : NaN;"]], "pro", SHEET],
  ["the quantile takes the lower of the two bracketing values instead of interpolating",
    [["  return s[lo] + (s[hi]-s[lo]) * (i-lo);", "  return s[lo];"]], "pro", SHEET],
  ["the regression slope and intercept are swapped",
    [["  const m = (n*sxy - sx*sy)/den, b = (sy - m*sx)/n;", "  const b = (n*sxy - sx*sy)/den, m = (sy - b*sx)/n;"]], "pro", SHEET],
  ["a nested call that never resolves falls through to the scalar parser",
    [["    if (!err && FNRE.test(ex)) err = \"#ERR\";", "    if (false) err = \"#ERR\";"]], "pro", SHEET],
  ["PERCENTILE stops accepting 90 for the 90th percentile",
    [["      let pp = numExpr(args[1] ?? \"0.5\"); if (pp > 1) pp /= 100;",
      "      let pp = numExpr(args[1] ?? \"0.5\");"]], "pro", SHEET],

  /* ---- 3. the starter gallery wiring ---- */
  ["init() is never called again, which is the state four apps shipped in",
    [["FCStarters.init({\n  tool: \"pro\",", "FCStarters.noinit({\n  tool: \"pro\","]], "pro", STARTERS],
  ["the gallery is registered under a tool name nothing looks up",
    [["FCStarters.init({\n  tool: \"pro\",", "FCStarters.init({\n  tool: \"diagram\","]], "pro", STARTERS],
  ["the emptiness test ignores connectors, so a document of pure links looks empty",
    [["  isEmpty: () => !state.shapes.length && !(state.conns || []).length,",
      "  isEmpty: () => !state.shapes.length,"]], "pro", STARTERS],
  ["the emptiness test is inverted",
    [["  isEmpty: () => !state.shapes.length && !(state.conns || []).length,",
      "  isEmpty: () => !!state.shapes.length,"]], "pro", STARTERS],
  ["the gallery opens at module-evaluation time, before the restore has finished",
    [["if (window.__fcReady) fcOpenStarters();\nelse window.addEventListener(\"fc-ready\", fcOpenStarters, { once: true });",
      "fcOpenStarters();"]], "pro", STARTERS],
  ["a tab that finished loading first is left waiting for an event already fired",
    [["if (window.__fcReady) fcOpenStarters();", "if (false) fcOpenStarters();"]], "pro", STARTERS],
  ["the deep link is never consulted, so ?starter= falls back to the gallery",
    [["const fcOpenStarters = () => { if (!FCStarters.fromURL()) FCStarters.maybeShow(); };",
      "const fcOpenStarters = () => { FCStarters.maybeShow(); };"]], "pro", STARTERS],
  ["the gallery opens on top of a deep-linked starter",
    [["const fcOpenStarters = () => { if (!FCStarters.fromURL()) FCStarters.maybeShow(); };",
      "const fcOpenStarters = () => { FCStarters.fromURL(); FCStarters.maybeShow(); };"]], "pro", STARTERS],
  ["the app never announces that it has finished loading",
    [["  window.dispatchEvent(new CustomEvent(\"fc-ready\"));", "  void 0;"]], "pro", STARTERS],
  ["the ready flag is never set, so a late module waits forever",
    [["  window.__fcReady = true;", "  void 0;"]], "pro", STARTERS],
  ["an unknown ?starter= id reports itself handled and leaves a blank canvas",
    [["    if (!s || !s.build) return false;", "    if (!s || !s.build) return true;"]], "starters", STARTERS],
  ["the gallery offers itself on every load, not only the first",
    [["    if (this._shown) return false;", "    if (false) return false;"]], "starters", STARTERS],
  ["the gallery ignores whether the document is empty",
    [["    try { if (this._isEmpty && !this._isEmpty()) return false; } catch (e) { return false; }",
      "    try { if (false) return false; } catch (e) { return false; }"]], "starters", STARTERS],
  ["a deep link builds the starter but also lets the gallery through afterwards",
    [["    this._shown = true;                     // don't also pop the gallery", "    void 0;"]], "starters", STARTERS],
];

/* ---- count every anchor, refuse to write if any is not unique ---- */
let bad = 0;
for (const [name, reps, file] of [...canaries, ...sabotages]) {
  const src = SRC[file];
  if (!src) { bad++; console.log(`unknown file "${file}" — ${name}`); continue; }
  for (const [from] of reps) {
    const n = src.split(from).length - 1;
    if (n !== 1) { bad++; console.log(`occurs ${n}x in ${file} — ${name}\n    ${JSON.stringify(from.slice(0, 110))}`); }
  }
}
console.log(`${canaries.length} canaries + ${sabotages.length} sabotages checked against ${Object.keys(SRC).length} sources`);
if (bad) { console.error(`\n${bad} anchors do not occur exactly once — REFUSING TO WRITE.`); process.exit(1); }
if (process.argv.includes("--check")) { console.log("all anchors unique — nothing written (--check)"); process.exit(0); }

/* The file is rewritten from these lists every time, so running the generator
   twice is a no-op rather than an append (rule 140). */
writeFileSync(OUT, JSON.stringify({ canaries, sabotages }, null, 1) + "\n");
console.log(`wrote ${OUT.pathname}`);

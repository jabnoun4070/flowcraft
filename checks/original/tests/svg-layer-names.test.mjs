/* SVG export: group -> Illustrator layer name.
 *
 * The exporter has wrapped contiguous groups in <g id="..."> for a long time,
 * so the layer STRUCTURE arrived in Illustrator correctly. What arrived with
 * it was the internal group id, so every layer was called something like
 * `g1731954882119`. `state.groupNames` already held the human name for every
 * group a generator makes — pie, table, radial, lettering — and was simply
 * never consulted.
 *
 * The thing that is easy to miss: names are NOT unique. Two pie charts are
 * both "Pie (5)", and duplicate ids are invalid XML. That case cannot happen
 * with raw gids, so it did not exist before and has to be tested now.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grabTop = n => {
  const i = pro.indexOf(`\nfunction ${n}(`) + 1;
  a(i > 0, `${n} not found at the top level`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* 4.6 split the id rule out of groupedShapeMarkup into `contiguousGroups`,
   `svgGroupIdBase` and `exportGroupIds`, so the Group panel can preview the
   real exported id without a second copy of the rule. The behaviour under test
   is unchanged — `groupedShapeMarkup`'s output is asserted byte-for-byte in
   group-names.test.mjs — but the lifted function now needs its helpers. */
const build = groupNames => new Function("state", [
  grabTop("groupedShapeMarkup"),
  grabTop("contiguousGroups"), grabTop("svgGroupIdBase"),
  grabTop("exportGroupIds"), grabTop("groupNameOf"),
  // Stands in for the whole shape renderer: the ids are what is under test,
  // and a marker makes it obvious if a shape lands outside its group.
  `function shapeMarkup(s){ return "<x id='s" + s.id + "'/>"; }`,
  "return groupedShapeMarkup;",
].join("\n"))({ groupNames });

const S = (id, grp) => ({ id, grp, type: "rect" });
const ids = out => [...out.matchAll(/<g id="([^"]*)"/g)].map(m => m[1]);

t("a named group exports under its NAME, not its internal id", () => {
  const gm = build({ 7: "Pie (5)" });
  const out = gm([S(1, 7), S(2, 7)], true);
  a(ids(out).length === 1, `expected one group, got ${ids(out).length}`);
  a(ids(out)[0] === "Pie_5", `layer id is "${ids(out)[0]}" — a person cannot read that as a layer name`);
});

t("an unnamed group still exports, falling back to its id", () => {
  // A plain Ctrl+G group has no name; only the four generators set one. It
  // must still be wrapped or the layer structure disappears entirely.
  const gm = build({});
  const out = gm([S(1, 42), S(2, 42)], true);
  a(ids(out).length === 1, "an unnamed group lost its <g> wrapper");
  a(ids(out)[0] === "g42", `expected a gid fallback, got "${ids(out)[0]}"`);
});

t("two groups with the SAME name get distinct ids", () => {
  /* Two pie charts are both "Pie (5)". Duplicate ids are invalid XML and this
     case could not arise while raw gids were used, so it arrived WITH the
     fix rather than being fixed by it. */
  const gm = build({ 1: "Pie (5)", 2: "Pie (5)", 3: "Pie (5)" });
  const out = gm([S(1,1), S(2,1), S(3,2), S(4,2), S(5,3), S(6,3)], true);
  const got = ids(out);
  a(got.length === 3, `expected three groups, got ${got.length}`);
  a(new Set(got).size === 3, `duplicate ids in the export: ${got.join(", ")}`);
  a(got[0] === "Pie_5", `first should keep the clean name, got "${got[0]}"`);
});

t("a name that is not a legal XML id is made into one", () => {
  const gm = build({ 1: "Letters: hello world!", 2: "3D bits", 3: "   " });
  const out = gm([S(1,1), S(2,1), S(3,2), S(4,2), S(5,3), S(6,3)], true);
  for (const id of ids(out)){
    a(/^[A-Za-z_][\w.-]*$/.test(id), `"${id}" is not a legal XML id — Illustrator may reject the file`);
    a(!/\s/.test(id), `"${id}" contains whitespace`);
  }
  // An id may not begin with a digit, and an empty name must not produce id="".
  a(ids(out)[1].startsWith("g"), `a name starting with a digit was not prefixed: "${ids(out)[1]}"`);
});

t("a name carrying XML metacharacters cannot break out of the attribute", () => {
  /* The id path does NOT use escXml, and should not: escXml handles & < > and
     leaves QUOTES alone, which is no protection for something going inside a
     quoted attribute. The `[\w.-]` whitelist is what makes this safe.

     The test is that the name cannot ESCAPE — not that the id avoids some
     word. `evil" onload="x` correctly becomes `evil_onload_x`, which contains
     "onload" as ordinary characters and is inert. Asserting the substring were
     absent would have failed on a correct sanitiser. */
  const gm = build({ 1: `evil" onload="x`, 2: `</g><script>alert(1)</script` });
  const out = gm([S(1,1), S(2,1), S(3,2), S(4,2)], true);
  a(ids(out).length === 2, `the markup was broken apart:\n${out}`);
  a(!/["'<>]/.test(ids(out).join("")), `a metacharacter survived: ${ids(out).join(", ")}`);
  for (const id of ids(out)) a(/^[A-Za-z_][\w.-]*$/.test(id), `"${id}" is not a legal XML id`);
  a((out.match(/<g /g) || []).length === 2, "extra elements were injected");
  a(!/<script/.test(out), "a script element was injected into the export");
});

t("shapes still land inside their group, and ungrouped ones outside", () => {
  // The id change must not disturb the run detection underneath it.
  const gm = build({ 5: "Table 3x4" });
  const out = gm([S(1, null), S(2, 5), S(3, 5), S(4, null)], true);
  a(/<x id='s1'\/><g id="Table_3x4"><x id='s2'\/><x id='s3'\/><\/g><x id='s4'\/>/.test(out),
    `grouping is wrong:\n${out}`);
});

t("a NON-contiguous group is not wrapped at all", () => {
  // Pre-existing rule, re-checked because the id path now runs beside it: a
  // group whose members are interleaved with other shapes cannot become one
  // <g> without reordering the document, which would change what is drawn on
  // top of what.
  const gm = build({ 9: "Radial (3)" });
  const out = gm([S(1, 9), S(2, null), S(3, 9)], true);
  a(ids(out).length === 0, "an interleaved group was wrapped, which reorders the drawing");
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);

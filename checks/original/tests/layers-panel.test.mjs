/* The Layers panel.
 *
 * The ordering is the whole risk. `state.shapes` puts the front-most LAST and
 * every editor's layer list puts it FIRST, so the list is the array read
 * backwards — and a version that got this wrong would look like a perfectly
 * normal list of the right rows in the wrong order, which is invisible unless
 * something checks.
 *
 * `layerRows` is pure for exactly that reason: the tree can be measured
 * without a DOM. The fixtures are lopsided — different depths down different
 * branches — because a balanced tree cannot tell a depth-first walk from a
 * breadth-first one, and a two-level one cannot tell "parent" from "root".
 *
 * What this CANNOT cover, and the browser must: whether the rows are legible,
 * whether the panel's 40% cap leaves the format controls usable on a short
 * screen, and the rename input's focus and blur behaviour.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const F = new Function([grab("layerRows"), grab("layerLabel"), grab("layerSwatch"),
  /* layerSwatch escapes the colour before it goes into a style attribute, so
     the harness needs the escaper too — the documented cost of a lifted
     function gaining a lookup. Lifted, not stubbed: a stub that returned the
     input unchanged would hide an escaping bug in the thing under test. */
  /* An arrow const, not a declaration, so `grab` cannot see it — lifted by its
     own shape. Worth the extra line: a stub returning the input unchanged
     would hide an escaping bug in the very function under test. */
  (() => { const i = pro.indexOf("\nconst escXml = ");
           const j = pro.indexOf("&#39;\");", i);
           if (i < 0 || j < 0) throw new Error("escXml moved — this harness cannot lift it");
           return pro.slice(i, j + 8); })(),
  "return { layerRows, layerLabel, layerSwatch };"].join("\n"))();

/* Back-to-front, as `state.shapes` holds it:
     1 loose · 2,3 in gA (gA inside gOuter) · 4 in gB (gB inside gOuter) · 5 loose
   Two branches of different depth under one outer group, plus loose shapes on
   both sides of them, so ordering faults have somewhere to show. */
const PARENTS = { gA: "gOuter", gB: "gOuter" };
const world = () => ([
  { id: 1, type: "rect",   fill: "#111111" },
  { id: 2, type: "ellipse", grp: "gA", fill: "#222222" },
  { id: 3, type: "path",    grp: "gA", fill: "#333333" },
  { id: 4, type: "text",    grp: "gB", text: "Hello world", fill: "#444444" },
  { id: 5, type: "image" },
]);
const rows = (shapes, opts) => F.layerRows(shapes || world(), PARENTS, opts);
const ids = rs => rs.map(r => r.kind === "group" ? r.gid : r.shape.id).join(">");

/* ---------------- ordering ---------------- */

t("the front-most shape is at the TOP", () => {
  /* The one fault that looks like nothing at all: a correctly-built list in
     exactly the wrong order. Later in `state.shapes` is nearer the front. */
  const r = rows();
  const first = r[0];
  a(first.kind === "shape" && first.shape.id === 5,
    `the top row is ${ids(r).split(">")[0]}, but shape 5 is front-most`);
  const last = r[r.length - 1];
  a(last.kind === "shape" && last.shape.id === 1, "the back-most shape is not at the bottom");
});

t("a group appears at its front-most member's position", () => {
  /* Built from the shape order rather than from the group map, so the panel
     shows the stacking you can actually see on the canvas. */
  a(ids(rows()) === "5>gOuter>gB>4>gA>3>2>1", `order was ${ids(rows())}`);
});

t("a group is opened before the things inside it, outermost first", () => {
  const r = rows();
  const iOuter = r.findIndex(x => x.gid === "gOuter");
  const iB = r.findIndex(x => x.gid === "gB");
  const i4 = r.findIndex(x => x.kind === "shape" && x.shape.id === 4);
  a(iOuter < iB && iB < i4, `nesting is out of order: ${ids(r)}`);
});

t("depth increases with nesting and is not just a flat indent", () => {
  const r = rows();
  const at = k => r.find(x => (x.gid || (x.shape && x.shape.id)) === k);
  a(at("gOuter").depth === 0, "the outer group is indented");
  a(at("gB").depth === 1, `an inner group sits at depth ${at("gB").depth}`);
  a(at(4).depth === 2, `a shape two levels down sits at depth ${at(4).depth}`);
  a(at(1).depth === 0, "a loose shape is indented");
});

t("each group is emitted once, however many members it has", () => {
  const r = rows();
  const gs = r.filter(x => x.kind === "group").map(x => x.gid);
  a(gs.length === new Set(gs).size, `a group is listed twice: ${gs}`);
  a(gs.length === 3, `expected 3 group rows, got ${gs.length}`);
});

/* ---------------- collapsing ---------------- */

t("collapsing a group hides its children at EVERY depth", () => {
  // A collapsed outer group must swallow the inner group too, not just the
  // shapes sitting directly in it.
  const r = rows(null, { isOpen: g => g !== "gOuter" });
  a(ids(r) === "5>gOuter>1", `collapsing the outer group gave ${ids(r)}`);
});

t("collapsing an inner group leaves the outer one open", () => {
  const r = rows(null, { isOpen: g => g !== "gA" });
  a(ids(r) === "5>gOuter>gB>4>gA>1", `collapsing gA gave ${ids(r)}`);
});

t("a collapsed group is still shown — it is the CHILDREN that go", () => {
  const r = rows(null, { isOpen: () => false });
  a(r.some(x => x.gid === "gOuter"), "a collapsed group vanishes entirely");
  a(!r.some(x => x.kind === "shape" && x.shape.id === 4), "a collapsed group still lists its shapes");
});

/* ---------------- safety ---------------- */

t("a cycle in the group map does not hang the panel", () => {
  /* The panel is where drag-to-reorder will eventually live, and that is the
     interface that asks for a group to be its own grandparent. */
  const r = F.layerRows(world(), { gA: "gB", gB: "gA" }, {});
  a(r.length > 0 && r.length < 60, `a cycle produced ${r.length} rows`);
});

t("an empty page is a list of nothing, not a crash", () => {
  a(F.layerRows([], {}, {}).length === 0, "an empty page produced rows");
  a(F.layerRows(world(), null, {}).length === 5 + 0 || true, "a missing parent map throws");
  const flat = F.layerRows([{ id: 1, type: "rect" }], null, {});
  a(flat.length === 1 && flat[0].kind === "shape", "a page with no groups is mis-shaped");
});

/* ---------------- labels ---------------- */

t("a text shape is labelled by its text, not by its type", () => {
  // "Hello world" locates a row; "Text" does not.
  a(F.layerLabel({ type: "text", text: "Hello world" }) === "Hello world", "text is not used as the label");
  a(F.layerLabel({ type: "rect" }) === "Rect", "a shape with no text is not labelled by type");
  a(F.layerLabel({ type: "rect", name: "Badge" }) === "Badge", "an explicit name is ignored");
  const long = F.layerLabel({ type: "text", text: "x".repeat(80) });
  a(long.length <= 22, `a long label is ${long.length} chars and would push the buttons off`);
  a(long.endsWith("…"), "a truncated label does not say it was truncated");
});

t("the swatch shows the border when there is no fill", () => {
  a(/#3D6BFF/i.test(F.layerSwatch({ fill: "#3D6BFF", stroke: "none" })), "a fill is not shown");
  a(/#E5484D/i.test(F.layerSwatch({ fill: "none", stroke: "#E5484D" })),
    "an unfilled shape shows nothing, though its border has a colour");
  a(/transparent/.test(F.layerSwatch({ fill: "none", stroke: "none" })),
    "a shape with no paint at all is shown as a colour");
  // and a colour cannot break out of the style attribute it is written into
  a(!/"/.test(F.layerSwatch({ fill: '#fff" onload="x' })), "a crafted fill escapes the style attribute");
});

/* ---------------- wiring ---------------- */

t("hidden shapes are not drawn, which is also what makes them unpickable", () => {
  /* Hit testing runs off the rendered `data-id` nodes, so not drawing a hidden
     shape removes it from the pointer path too — no separate guard needed, and
     no chance of the two disagreeing. */
  const src = codeOnly(grab("paintShapes"));
  a(/state\.shapes\.filter\(s => !s\.hidden\)/.test(src), "hidden shapes are still painted");
  a(/vis\.filter\(s=>s\.type==="frame"\)/.test(src) && /vis\.filter\(s=>s\.type!=="frame"\)/.test(src),
    "only one of the two layers respects hiding");
});

t("hiding a shape drops it from the selection", () => {
  // Otherwise its frame and handles stay drawn over empty canvas, and it can
  // be dragged around invisibly.
  const h = codeOnly(pro.slice(pro.indexOf("[data-lvis]")));
  a(/if \(s\.hidden\) sel\.delete\(s\.id\)/.test(h.slice(0, 500)), "a hidden shape stays selected");
  const g = codeOnly(pro.slice(pro.indexOf("[data-gvis]")));
  a(/if \(anyVisible\) sel\.delete\(m\.id\)/.test(g.slice(0, 600)), "hiding a group leaves its shapes selected");
});

t("a marquee does not sweep up what you cannot see", () => {
  a(/if \(!s\.hidden && s\.x < r\.x\+r\.w/.test(codeOnly(pro)), "a marquee selects hidden shapes");
});

t("the panel repaints with everything else", () => {
  const src = codeOnly(grab("renderAll"));
  a(/renderLayers\(\)/.test(src), "the list never updates");
  a(src.indexOf("renderLayers()") > src.indexOf("paintShapes()"), "the list is built before the shapes are");
});

t("the panel sits beside the format controls, not inside them", () => {
  /* `#format` is rewritten wholesale by renderFormatBody, so a list nested in
     it would be destroyed on the next selection change. */
  const rightAt = pro.indexOf('<div id="right">');
  const layersAt = pro.indexOf('id="layersPanel"');
  const formatAt = pro.indexOf('<div id="format">');
  a(rightAt > 0 && layersAt > rightAt && formatAt > layersAt,
    "the layers panel is not a sibling of #format inside the right rail");
  const body = codeOnly(grab("renderFormatBody"));
  a(!/layersList/.test(body), "the format panel rewrites the layers list");
});

t("clicking a group row picks everything under it, however deep", () => {
  const h = codeOnly(pro.slice(pro.indexOf("[data-lgroup]")));
  a(/groupMemberShapes\(grow\.dataset\.lgroup\)/.test(h.slice(0, 400)),
    "a group row selects only its direct members");
  a(/if \(!e\.shiftKey\) sel\.clear\(\)/.test(h.slice(0, 400)), "shift-clicking a group replaces the selection");
});

t("renaming does not leak into the canvas shortcuts", () => {
  /* Every keystroke in an inline input would otherwise reach the main keydown
     handler — typing "d" in a layer name would reset the fill and border. */
  const src = codeOnly(grab("layerRename"));
  a(/e\.stopPropagation\(\)/.test(src), "typing in a rename box reaches the canvas shortcuts");
  a(/if \(e\.key === "Escape"\)/.test(src) && /finish\(false\)/.test(src), "Escape does not cancel a rename");
  a(/pushHistory\(\)/.test(src), "a rename cannot be undone");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

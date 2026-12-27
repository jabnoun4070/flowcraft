/* Wave 4.6 — naming a group, and getting that name into the SVG.
 *
 * The spec's item 9 asks for `<g id="Layer_Name">` so Illustrator opens real
 * named layers. 4.5 built the exporter half. This is the half that lets a
 * name exist at all, plus the repair of a defect 4.5's own note papered over:
 * two of the four generators it credits with setting `state.groupNames` were
 * guarded on an object that does not exist on a fresh document, so they never
 * set anything.
 *
 * The reason that survived a full suite is worth stating, because it is a
 * harness failure rather than a code one: EVERY existing test that touches
 * `groupNames` seeds `groupNames:{}` into its sandbox state
 * (mirror-and-radial-group, pie-slice, grid-slice, wave3-wiring). The tests
 * supplied the precondition the app never establishes. The tests below build
 * their state from the literal the PAGE really uses, read out of the page, so
 * they cannot drift back into that.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* Brace-walk a named function out of the page. Template literals defeat naive
   counting, so candidate end points are compiled until one parses — the trick
   modifier-paths.test.mjs pays for. */
function grab(name){
  const i = pro.indexOf("function " + name + "(");
  if (i < 0) throw new Error("function not found in page: " + name);
  for (let j = i; j < pro.length; j++){
    if (pro[j] !== "}") continue;
    const src = pro.slice(i, j + 1);
    try { new Function(src + "; return " + name + ";"); return src; } catch (e){}
  }
  throw new Error("could not close function: " + name);
}

/* ---------------------------------------------------------------------------
   1. The state literal really is missing groupNames.

   This is the root of the defect, and it is asserted against the page rather
   than restated, so restoring `groupNames` to the literal one day does not
   leave a test claiming it is absent.
--------------------------------------------------------------------------- */

const STATE_LITERAL = (pro.match(/let state = (\{[^}]*\});/) || [])[1];

t("the page's initial state literal is found", () => {
  a(STATE_LITERAL, "could not read `let state = {...}` out of the page");
});

t("a fresh document has no groupNames object — which is why the accessor exists", () => {
  const st = new Function("return " + STATE_LITERAL)();
  a(st.groupNames === undefined,
    "the state literal now ships groupNames; the accessor is still correct but this test's premise moved");
});

/* ---------------------------------------------------------------------------
   2. The accessor, and the four generators routed through it.
--------------------------------------------------------------------------- */

function accessorApp(literal){
  return new Function([
    grab("groupNames"), grab("groupNameOf"),
    "let state = " + literal + ";",
    "return { groupNames, groupNameOf, get state(){ return state; } };",
  ].join("\n"))();
}

t("groupNames() creates the map on a state that has none", () => {
  const A = accessorApp(STATE_LITERAL);
  A.groupNames()["g1"] = "Logo";
  a(A.state.groupNames && A.state.groupNames.g1 === "Logo", "the name did not land");
});

t("groupNames() does not replace a map that already exists", () => {
  const A = accessorApp('{ shapes: [], conns: [], nextId: 1, groupNames: { g1: "Kept" } }');
  A.groupNames()["g2"] = "New";
  a(A.state.groupNames.g1 === "Kept", "an existing name was wiped");
  a(A.state.groupNames.g2 === "New", "the new name did not land");
});

t("groupNameOf reads without creating state — an export must not dirty the document", () => {
  const A = accessorApp(STATE_LITERAL);
  a(A.groupNameOf("g1") === "", "a missing name should read as empty");
  a(A.state.groupNames === undefined,
    "reading a name created the map; exporting a document would then mutate it");
});

t("no generator still guards on the bare `state.groupNames` before writing", () => {
  /* The exact shape of the bug: `if (state.groupNames) state.groupNames[gid] = …`
     is a write that silently does nothing on a fresh page. */
  a(!/if\s*\([^)]*state\.groupNames\s*\)\s*state\.groupNames\[/.test(pro),
    "a generator is still guarding its own write on the map's existence");
});

t("all four generators write through the accessor", () => {
  /* Matched on each generator's own name TEMPLATE, not a loose label. A first
     version searched for "Table " and hit a heading in the sheet editor 8000
     lines earlier, which is the ordinary hazard of grepping an 865KB page:
     the assertion failed while the code was correct. */
  const gens = [
    ['"Pie ("+made.length+")"', "pie"],
    ["`Table ${rows}×${cols}`", "table"],
    ["`Radial (${made.length + src.length})`", "radial"],
    ["`Letters: ${String(src.text).trim().slice(0, 24)}`", "lettering"],
  ];
  for (const [tpl, name] of gens){
    const i = pro.indexOf(tpl);
    a(i > 0, "generator name template not found in page: " + name);
    const line = pro.slice(pro.lastIndexOf("\n", i) + 1, pro.indexOf("\n", i));
    a(/groupNames\(\)\[/.test(line),
      `the ${name} generator does not write through groupNames(): ${line.trim()}`);
  }
});

/* ---------------------------------------------------------------------------
   3. Radial repeat, end to end, on the REAL state.

   This is the assertion that was failing before the fix. Watched: reverting
   the write to `if (grouping && state.groupNames) …` puts it back to red.
--------------------------------------------------------------------------- */

function radialApp(literal){
  return new Function([
    grab("radialRepeat"), grab("radialPlacements"),
    grab("shapeCorners"), grab("shapesBBox"), grab("radialAnchorPoint"), grab("radialPivot"), grab("pL2W"),
    grab("groupNames"), grab("groupNameOf"),
    `const RADIAL_ANCHORS = { nw:[0,0], n:[0.5,0], ne:[1,0], w:[0,0.5],
                              center:[0.5,0.5], e:[1,0.5], sw:[0,1], s:[0.5,1], se:[1,1] };`,
    "let radialOpts = { count:4, sweep:360, px:0, py:0, spin:true, scale:1, fade:1, group:true, anchor:'center' };",
    "let sel = new Set(), selConn = null;",
    "let state = " + literal + ";",
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "function pushHistory(){}",
    "function renderAll(){}",
    "function toast(){}",
    "return { radialRepeat, get state(){ return state; } };",
  ].join("\n"))();
}

t("a radial repeat on a FRESH document names its group", () => {
  const A = radialApp(STATE_LITERAL);
  const s = { id: 1, type: "rect", x: 100, y: 100, w: 40, h: 40, rot: 0, opacity: 1 };
  A.state.shapes.push(s);
  A.radialRepeat([s]);
  a(s.grp != null, "the ring was not grouped at all");
  a(A.state.groupNames && A.state.groupNames[s.grp] === "Radial (4)",
    `the group exported as its raw id instead of a name (got ${JSON.stringify(
      A.state.groupNames && A.state.groupNames[s.grp])})`);
});

t("an ungrouped radial repeat still names nothing", () => {
  const A = radialApp(STATE_LITERAL);
  const s = { id: 1, type: "rect", x: 100, y: 100, w: 40, h: 40, rot: 0, opacity: 1 };
  A.state.shapes.push(s);
  A.radialRepeat([s], { group: false });
  const names = Object.keys(A.state.groupNames || {});
  a(names.length === 0, "an ungrouped ring invented a group name: " + names.join());
});

/* ---------------------------------------------------------------------------
   4. Export ids — the rule, and the refactor that must not have changed it.
--------------------------------------------------------------------------- */

function idApp(names){
  return new Function([
    grab("contiguousGroups"), grab("svgGroupIdBase"), grab("exportGroupIds"),
    grab("groupNameOf"),
    "let state = { shapes: [], conns: [], nextId: 1, groupNames: " + JSON.stringify(names) + " };",
    "return { contiguousGroups, svgGroupIdBase, exportGroupIds, get state(){ return state; } };",
  ].join("\n"))();
}
const sh = (id, grp) => (grp == null ? { id, type: "rect" } : { id, type: "rect", grp });

t("a name becomes a legal XML id", () => {
  const A = idApp({});
  a(A.svgGroupIdBase("Pie (5)") === "Pie_5", "got " + A.svgGroupIdBase("Pie (5)"));
  a(A.svgGroupIdBase("Table 3×4") === "Table_3_4", "got " + A.svgGroupIdBase("Table 3×4"));
});

t("an id cannot start with a digit", () => {
  const A = idApp({});
  a(A.svgGroupIdBase("3 wheels") === "g3_wheels", "got " + A.svgGroupIdBase("3 wheels"));
});

t("a name that sanitises to nothing still yields an id", () => {
  const A = idApp({});
  a(A.svgGroupIdBase("!!!") === "g", "got " + A.svgGroupIdBase("!!!"));
});

t("quotes are removed, not escaped — the id sits inside a quoted attribute", () => {
  const A = idApp({});
  const out = A.svgGroupIdBase('a" onload="x');
  a(!out.includes('"'), "a quote survived into the id: " + out);
});

t("a lone member is not wrapped as a group", () => {
  const A = idApp({ G1: "Solo" });
  const ids = A.exportGroupIds([sh(1, "G1"), sh(2)]);
  a(!ids.has("G1"), "a one-member group was given a <g>");
});

t("a group split by an intervening shape gets no id — it exports flat", () => {
  const A = idApp({ G1: "Split" });
  const ids = A.exportGroupIds([sh(1, "G1"), sh(2), sh(3, "G1")]);
  a(!ids.has("G1"), "a non-contiguous group was wrapped, which would reorder the drawing");
});

t("two groups sharing a name do not collide", () => {
  const A = idApp({ G1: "Pie (5)", G2: "Pie (5)" });
  const ids = A.exportGroupIds([sh(1, "G1"), sh(2, "G1"), sh(3, "G2"), sh(4, "G2")]);
  a(ids.get("G1") === "Pie_5", "first got " + ids.get("G1"));
  a(ids.get("G2") === "Pie_5_2", "second got " + ids.get("G2") + " — duplicate ids are invalid XML");
});

t("the suffix follows first-member order, not map order", () => {
  const A = idApp({ G2: "Ring", G1: "Ring" });
  const ids = A.exportGroupIds([sh(1, "G1"), sh(2, "G1"), sh(3, "G2"), sh(4, "G2")]);
  a(ids.get("G1") === "Ring", "the group nearer the bottom of the stack should take the plain id");
});

t("an unnamed group still falls back to its raw id", () => {
  const A = idApp({});
  const ids = A.exportGroupIds([sh(1, "g17"), sh(2, "g17")]);
  a(ids.get("g17") === "g17", "got " + ids.get("g17"));
});

/* The refactor's real risk: `groupedShapeMarkup` was rewritten to call the
   three helpers instead of holding the logic inline. Its output has to be
   what it was, character for character, or every exported file changes. */
t("groupedShapeMarkup emits exactly what it did before the split", () => {
  const A = new Function([
    grab("contiguousGroups"), grab("svgGroupIdBase"), grab("exportGroupIds"),
    grab("groupNameOf"), grab("groupedShapeMarkup"),
    'let state = { shapes: [], conns: [], nextId: 1, groupNames: { G1:"Pie (5)", G2:"Pie (5)" } };',
    'function shapeMarkup(s){ return `<r id="${s.id}"/>`; }',
    "return { groupedShapeMarkup };",
  ].join("\n"))();
  const out = A.groupedShapeMarkup(
    [sh(1), sh(2, "G1"), sh(3, "G1"), sh(4, "G2"), sh(5, "G2"), sh(6, "G3"), sh(7)], true);
  a(out === '<r id="1"/><g id="Pie_5"><r id="2"/><r id="3"/></g>'
          + '<g id="Pie_5_2"><r id="4"/><r id="5"/></g><r id="6"/><r id="7"/>',
    "markup changed:\n" + out);
});

/* ---------------------------------------------------------------------------
   5. The selection export groups too.

   The file export and the clipboard export had diverged: one wrapped groups,
   the other emitted a flat list. The clipboard is the path the spec names for
   Illustrator, so it was the more important of the two to get right.
--------------------------------------------------------------------------- */

t("copying a selection to SVG wraps its groups", () => {
  const src = grab("exportSelectionSVGString");
  a(/groupedShapeMarkup\(/.test(src),
    "the selection export still maps shapeMarkup flat — pasted vectors lose their layers");
});

/* ---------------------------------------------------------------------------
   6. A name survives being copied.
--------------------------------------------------------------------------- */

t("carryGroupNames moves a name onto the copy's fresh group id", () => {
  const A = new Function([
    /* Nesting (N+25) came in under these; a harness that lifts a function
       without its new lookups fails as 'X is not defined'. */
    grab("groupParents"), grab("groupParentOf"), grab("groupChain"), grab("groupRootOf"), grab("groupWouldCycle"), grab("groupDescendants"), grab("groupMemberShapes"), grab("shapeRootGroup"), grab("groupPrune"), grab("carryGroupParents"), grab("topWhollySelectedGroup"), "const GROUP_MAX_DEPTH = 32;",
    grab("carryGroupNames"), grab("groupNames"),
    'let state = { shapes: [], conns: [], nextId: 1, groupNames: { g1:"Logo" } };',
    "return { carryGroupNames, get state(){ return state; } };",
  ].join("\n"))();
  A.carryGroupNames(new Map([["g1", "g9"]]));
  a(A.state.groupNames.g9 === "Logo", "the copy lost the name");
  a(A.state.groupNames.g1 === "Logo", "the original lost the name");
});

t("carryGroupNames invents nothing for an unnamed group", () => {
  const A = new Function([
    /* Nesting (N+25) came in under these; a harness that lifts a function
       without its new lookups fails as 'X is not defined'. */
    grab("groupParents"), grab("groupParentOf"), grab("groupChain"), grab("groupRootOf"), grab("groupWouldCycle"), grab("groupDescendants"), grab("groupMemberShapes"), grab("shapeRootGroup"), grab("groupPrune"), grab("carryGroupParents"), grab("topWhollySelectedGroup"), "const GROUP_MAX_DEPTH = 32;",
    grab("carryGroupNames"), grab("groupNames"),
    "let state = { shapes: [], conns: [], nextId: 1, groupNames: {} };",
    "return { carryGroupNames, get state(){ return state; } };",
  ].join("\n"))();
  A.carryGroupNames(new Map([["g1", "g9"]]));
  a(Object.keys(A.state.groupNames).length === 0, "a name was invented");
});

t("all three copy paths carry group names", () => {
  /* Alt+drag clone, Ctrl+D and paste each mint fresh gids. Counting the call
     sites rather than naming them, because the point is that none is missed. */
  const n = (pro.match(/(?<!function )carryGroupNames\(gmap\);/g) || []).length;
  a(n === 3, `expected 3 copy paths to carry names, found ${n}`);
});

/* ---------------------------------------------------------------------------
   7. Ungrouping cleans up after itself — but only when the group is really gone.
--------------------------------------------------------------------------- */

function ungroupApp(shapes, selIds){
  return new Function([
    /* Nesting (N+25) came in under these; a harness that lifts a function
       without its new lookups fails as 'X is not defined'. */
    grab("groupParents"), grab("groupParentOf"), grab("groupChain"), grab("groupRootOf"), grab("groupWouldCycle"), grab("groupDescendants"), grab("groupMemberShapes"), grab("shapeRootGroup"), grab("groupPrune"), grab("carryGroupParents"), grab("topWhollySelectedGroup"), "const GROUP_MAX_DEPTH = 32;",
    grab("ungroupSel"),
    "let sel = new Set(" + JSON.stringify(selIds) + ");",
    "let state = { shapes: " + JSON.stringify(shapes)
      + ', conns: [], nextId: 1, groupNames: { G1:"Logo" } };',
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "function pushHistory(){}",
    "function renderAll(){}",
    "function toast(){}",
    "return { ungroupSel, get state(){ return state; } };",
  ].join("\n"))();
}

t("ungrouping the whole group drops its name", () => {
  const A = ungroupApp([sh(1, "G1"), sh(2, "G1")], [1, 2]);
  A.ungroupSel();
  a(!A.state.groupNames.G1, "a dead name is now in every save from here on");
});

t("ungrouping PART of a group keeps the name for the members left behind", () => {
  const A = ungroupApp([sh(1, "G1"), sh(2, "G1")], [1]);
  A.ungroupSel();
  a(A.state.shapes[1].grp === "G1", "the unselected member was ungrouped too");
  a(A.state.groupNames.G1 === "Logo", "the surviving group lost its name");
});

/* ---------------------------------------------------------------------------
   8. The panel.
--------------------------------------------------------------------------- */

function selGroupApp(shapes, selIds){
  return new Function([
    grab("selGroupId"),
    "let sel = new Set(" + JSON.stringify(selIds) + ");",
    "let state = { shapes: " + JSON.stringify(shapes) + ", conns: [], nextId: 1 };",
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "return selGroupId;",
  ].join("\n"))();
}

t("a whole group selected resolves to that group", () => {
  a(selGroupApp([sh(1, "G1"), sh(2, "G1")], [1, 2])() === "G1", "did not resolve");
});

t("one deep-selected member still names the group it belongs to", () => {
  a(selGroupApp([sh(1, "G1"), sh(2, "G1")], [1])() === "G1", "did not resolve");
});

t("a selection spanning two groups names neither", () => {
  a(selGroupApp([sh(1, "G1"), sh(2, "G2")], [1, 2])() === null, "resolved a mixed selection");
});

t("a loose shape alongside a group names neither", () => {
  a(selGroupApp([sh(1, "G1"), sh(2)], [1, 2])() === null, "resolved a partly-loose selection");
});

t("an empty selection names nothing", () => {
  a(selGroupApp([], [])() === null, "resolved an empty selection");
});

t("the panel offers a name field for a group", () => {
  a(/data-grpname/.test(pro), "no rename field in the format panel");
  a(/selGroupId\(\)/.test(pro), "the panel does not resolve the selection to a group");
});

/* Each of these locates the handler FIRST and says so. Without that guard,
   `indexOf` returns -1 on a page with no handler, `slice(-1, …)` hands back
   the last character, and a "the handler does not do X" assertion passes
   because there is no handler at all. One of these did exactly that when
   watched against the original build — a green tick for absent code. */
const renameBlock = () => {
  const i = pro.indexOf('const gin = fmt.querySelector("[data-grpname]")');
  if (i < 0) throw new Error("rename handler not found in page");
  return pro.slice(i, i + 900);
};

t("the rename commits one undo step, not one per keystroke", () => {
  const block = renameBlock();
  a(/commitPanel\(\)/.test(block), "the rename is not undoable");
  a(!/pushHistory\(\)/.test(block), "the rename pushes history per keystroke");
});

t("the rename does not re-render the panel mid-edit", () => {
  a(!/renderAll\(\)|renderFormat\(\)/.test(renameBlock()),
    "the handler rebuilds the panel, which would throw the caret on every keystroke");
});

t("clearing the field removes the name rather than storing an empty one", () => {
  a(/delete state\.groupNames\[/.test(renameBlock()), "an empty name is stored instead of deleted");
});

t("the panel previews the id through the exporter's own rule", () => {
  const i = pro.indexOf('<h4>Group</h4>');
  a(i > 0, "no Group section in the panel");
  const block = pro.slice(i - 1400, i + 1600);
  a(/exportGroupIds\(exportShapeList\(\)\)/.test(block),
    "the preview does not use exportGroupIds — a second copy of the rule would drift");
});

t("the panel warns when a group will export flat", () => {
  const i = pro.indexOf('<h4>Group</h4>');
  a(i > 0, "no Group section in the panel");
  const block = pro.slice(i, i + 1600);
  a(/aren't stacked together/.test(block),
    "nothing tells the user their name will be silently discarded");
});

t("the panel and the exporter ask about the same shape list", () => {
  a(/function exportShapeList\(\)/.test(pro), "no shared export list helper");
  a(/groupedShapeMarkup\(exportShapeList\(\), true\)/.test(pro),
    "the exporter no longer uses the shared list, so the panel's warning is about a different document");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

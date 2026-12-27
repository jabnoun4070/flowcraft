/* Nested groups.
 *
 * `s.grp` keeps exactly its old meaning — the group a shape belongs to
 * DIRECTLY — and nesting lives in a separate child→parent map. Forty-nine
 * sites read `s.grp` and none of them changed, which is the property most
 * worth pinning: this is an additive model, not a migration.
 *
 * The fixtures are deep and lopsided on purpose. A two-level tree cannot tell
 * "walk to the parent" from "walk to the root", and a balanced one cannot tell
 * a depth-first walk from a breadth-first one.
 *
 * What this CANNOT cover, and the browser must: whether clicking a member
 * feels like it picks the right level, and the drag-and-drop that a layers
 * panel will eventually put on top of this.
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

const NAMES = ["groupParents","groupParentOf","groupChain","groupRootOf","groupWouldCycle",
  "groupDescendants","groupMemberShapes","shapeRootGroup","groupPrune","topWhollySelectedGroup",
  "carryGroupParents","carryGroupNames","groupNames","groupSel","ungroupSel"];

/* A lopsided tree, four levels down one branch and two down another:
     gRoot ── gA ── gB ── gC   (shapes 1,2 in gC; shape 3 in gB)
           └─ gD              (shape 4 in gD)
     shape 5 loose            */
function app(){
  const shapes = [
    { id:1, grp:"gC" }, { id:2, grp:"gC" }, { id:3, grp:"gB" }, { id:4, grp:"gD" }, { id:5 },
  ];
  return new Function([
    ...NAMES.map(grab), "const GROUP_MAX_DEPTH = 32;",
    `let state = { shapes: ${JSON.stringify(shapes)}, conns: [], nextId: 90,
       groupNames: {}, groupParent: { gC:"gB", gB:"gA", gA:"gRoot", gD:"gRoot" } };`,
    "let sel = new Set();",
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "function pushHistory(){} function renderAll(){}",
    "const toasts = []; function toast(m){ toasts.push(m); }",
    `return { ${NAMES.join(", ")}, toasts, get state(){ return state; },
       get sel(){ return sel; }, pick(...ids){ sel = new Set(ids); } };`,
  ].join("\n"))();
}

/* ---------------- walking ---------------- */

t("the chain runs child to root, in order", () => {
  const A = app();
  a(A.groupChain("gC").join(">") === "gC>gB>gA>gRoot", A.groupChain("gC").join(">"));
  a(A.groupRootOf("gC") === "gRoot", "the root of a four-deep branch is wrong");
  a(A.groupRootOf("gD") === "gRoot", "the root of a shallow branch is wrong");
  // The fixture must be able to tell parent from root, or this proves nothing.
  a(A.groupParentOf("gC") === "gB" && A.groupRootOf("gC") !== "gB",
    "the fixture is too shallow to tell a parent from a root");
});

t("a shape's root group is the OUTERMOST one", () => {
  const A = app();
  a(A.shapeRootGroup(A.state.shapes[0]) === "gRoot", "a deep member does not resolve to the outer group");
  a(A.shapeRootGroup(A.state.shapes[4]) === null, "a loose shape claims a group");
});

t("descendants and members reach all the way down", () => {
  const A = app();
  const d = A.groupDescendants("gA");
  a(d.has("gA") && d.has("gB") && d.has("gC"), `missing descendants: ${[...d]}`);
  a(!d.has("gD") && !d.has("gRoot"), `reached outside the branch: ${[...d]}`);
  a(A.groupMemberShapes("gRoot").length === 4, "the root does not hold every shape beneath it");
  a(A.groupMemberShapes("gC").map(s => s.id).join() === "1,2", "a leaf group holds the wrong shapes");
  a(A.groupMemberShapes("gB").map(s => s.id).join() === "1,2,3",
    "a mid-level group misses the shapes held by its child");
});

/* ---------------- cycles ---------------- */

t("a cycle is refused rather than hung on", () => {
  /* Not a wrong picture — a HANG. A group graph gets edited by dragging, which
     is exactly the interface that eventually asks for a group to be its own
     grandparent. */
  const A = app();
  a(A.groupWouldCycle("gA", "gC"), "nesting an ancestor inside its own descendant is allowed");
  a(A.groupWouldCycle("gA", "gA"), "a group can be its own parent");
  a(!A.groupWouldCycle("gD", "gC"), "an unrelated nesting is refused");
  // and if one is somehow already in the file, the walk still terminates
  A.state.groupParent.gRoot = "gC";
  const chain = A.groupChain("gC");
  a(chain.length <= 32 && new Set(chain).size === chain.length,
    `a corrupt file loops: ${chain.join(">")}`);
  a(A.groupRootOf("gC") != null, "a corrupt chain has no root at all");
});

t("a group that points at itself is treated as having no parent", () => {
  const A = app();
  A.state.groupParent.gX = "gX";
  a(A.groupParentOf("gX") === null, "a self-parent is followed");
});

/* ---------------- grouping nests ---------------- */

t("grouping a whole group with a loose shape NESTS it", () => {
  /* The old behaviour reassigned every member's `grp`, so the inner group
     simply ceased to exist. On a deep tree that is silent structural loss. */
  const A = app();
  A.pick(1, 2, 3, 4, 5);            // everything under gRoot, plus the loose one
  A.groupSel();
  const gid = A.state.shapes[4].grp;
  a(gid && gid !== "gRoot", "the loose shape did not join a new group");
  a(A.groupParentOf("gRoot") === gid, "the existing tree was not nested inside the new group");
  a(A.state.shapes[0].grp === "gC", "a deep member was torn out of its own group");
  a(A.groupRootOf("gC") === gid, "the tree no longer resolves to the new outer group");
});

t("a PARTLY selected group is not treated as a unit", () => {
  // Illustrator's rule: half a group is not a group.
  const A = app();
  A.pick(1, 5);                      // one of gC's two members, plus the loose shape
  A.groupSel();
  const gid = A.state.shapes[4].grp;
  a(A.state.shapes[0].grp === gid, "the selected member did not move into the new group");
  a(A.state.shapes[1].grp === "gC", "an UNSELECTED member was dragged along");
  a(A.groupParentOf("gC") === "gB", "the part-selected group was re-parented");
});

t("grouping never closes a loop", () => {
  const A = app();
  A.pick(1, 2, 3, 4, 5);
  A.groupSel();
  for (const gid of Object.keys(A.state.groupParent))
    a(A.groupChain(gid).length < 32, `${gid} loops after grouping`);
});

/* ---------------- ungrouping peels one level ---------------- */

t("ungrouping dissolves ONE level and leaves the inner tree standing", () => {
  const A = app();
  A.pick(1, 2, 3, 4);               // everything under gRoot
  A.ungroupSel();
  a(A.groupParentOf("gA") === null, "gA was not lifted out of the dissolved root");
  a(A.groupParentOf("gD") === null, "gD was not lifted out of the dissolved root");
  a(A.groupParentOf("gC") === "gB" && A.groupParentOf("gB") === "gA",
    "the inner tree collapsed along with the outer group");
  a(A.state.shapes[0].grp === "gC", "a deep member lost its own group");
});

t("ungrouping PART of a group leaves the rest alone", () => {
  /* Pinned by `group-names` before nesting existed, and worth pinning here
     too: a version that dissolved the whole group would silently ungroup
     shapes the user never selected. */
  const A = app();
  A.pick(1);
  A.ungroupSel();
  a(A.state.shapes[1].grp === "gC", "the unselected member was ungrouped too");
  a(A.state.shapes[0].grp === "gB", "the selected shape did not move up one level");
});

t("ungrouping a top-level group leaves its shapes loose", () => {
  const A = app();
  A.pick(4);
  A.ungroupSel();                    // gD holds only shape 4, so it is wholly selected
  a(A.state.shapes[3].grp === "gRoot", "the shape did not move up into gD's parent");
  a(A.groupParentOf("gD") === null, "the dissolved group is still in the map");
});

/* ---------------- copying ---------------- */

t("a copied tree keeps its nesting", () => {
  /* Copy, duplicate and paste all mint FRESH group ids. Without carrying the
     map across, a pasted tree keeps its new ids and loses every parent link —
     the copy flattens, silently, and only on the copy. */
  const A = app();
  const gmap = new Map([["gC", "n1"], ["gB", "n2"]]);
  A.carryGroupParents(gmap);
  a(A.groupParentOf("n1") === "n2", "the copy lost its immediate nesting");
  const root = A.groupRootOf("n1");
  a(A.groupChain("n1").length === 4, `the copy's chain is ${A.groupChain("n1").join(">")}`);
  a(root !== "gRoot", "the copy points back at the ORIGINAL outer group and would move with it");
});

t("carrying names also carries the nesting", () => {
  // One call site, so a copy path that remembers names cannot forget parents.
  const src = codeOnly(grab("carryGroupNames"));
  a(/carryGroupParents\(gmap\)/.test(src), "the copy paths carry names but not nesting");
});

/* ---------------- the model stayed additive ---------------- */

t("s.grp still means the DIRECT group, so nothing else had to change", () => {
  const A = app();
  a(A.state.shapes[0].grp === "gC", "a shape's own group is no longer its direct parent");
  const src = codeOnly(pro);
  a(!/s\.grp\s*=\s*\[/.test(src) && !/\.grp\.push/.test(src),
    "s.grp became a list — every one of the 49 readers would need revisiting");
  a(/state\.groupParent/.test(src), "the nesting is not held in its own map");
});

t("nesting is absent from a document that never nested anything", () => {
  // No migration step, and no new bytes in a flat saved file.
  const A = app();
  A.state.groupParent = undefined;
  a(A.groupParentOf("gC") === null, "an un-nested document reports a parent");
  a(A.groupRootOf("gC") === "gC", "a flat group is not its own root");
  a(A.shapeRootGroup({ grp:"gC" }) === "gC", "a flat member does not resolve to its own group");
});

t("the marquee pulls in whole trees, not immediate groups", () => {
  const src = codeOnly(pro);
  a(/shapeRootGroup\(byId\(id\)\)/.test(src) && /roots\.has\(shapeRootGroup\(s\)\)/.test(src),
    "brushing one member of a nested group returns half a tree");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

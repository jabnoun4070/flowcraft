/* Wave 3 — features whose engines already existed and only needed reaching.

   The interesting risk in all three is not "does the engine work" (it is
   already covered elsewhere) but "does wiring it up change something else".
   Two of these tests exist entirely to pin a side effect:

     - grouping the SVG export must not reorder the stack
     - flattening must not move the artwork

   Both are the kind of thing that looks right in a screenshot of one simple
   case and is wrong the moment the document is not simple. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* ------------------------------------------------------------------
   Grouped SVG export
   ------------------------------------------------------------------ */

/* Run the real groupedShapeMarkup with a shapeMarkup stub that just emits an
   identifiable tag, so the ORDER and the NESTING are what is measured. */
function grouper() {
  const sc = {
    shapeMarkup: (s) => `<i id="${s.id}"/>`,
    escXml: (x) => String(x),
    /* groupedShapeMarkup reads `state.groupNames` to put the HUMAN group name
       on the <g> rather than the internal group id — see 4.5 and
       svg-layer-names.test.mjs, which covers the naming itself. Left empty
       here on purpose: these tests are about ORDER and NESTING, and an empty
       map makes them fall back to the gid, which is what they assert. Adding a
       lookup to a lifted page function means adding it to every harness that
       lifts it; this is the third time that tax has come due. */
    state: { groupNames: {} },
    Map, Set, String,
  };
  /* Fourth time this tax has come due, and now for a helper split rather than
     a lookup added: 4.6 moved the contiguity test and the id rule out of
     groupedShapeMarkup so the Group panel could reuse them. Order and nesting,
     which is what these tests measure, are unchanged. */
  const src = [grab("groupedShapeMarkup"), grab("contiguousGroups"),
               grab("svgGroupIdBase"), grab("exportGroupIds"), grab("groupNameOf")].join("\n");
  return new Function("scope", `with(scope){ ${src}\n return groupedShapeMarkup; }`)(sc);
}
const ids = out => (out.match(/<i id="(\d+)"\/>/g) || []).map(m => +m.match(/\d+/)[0]);

t("a contiguous group is wrapped in a named <g>", () => {
  const g = grouper();
  const out = g([{ id:1 }, { id:2, grp:"g7" }, { id:3, grp:"g7" }, { id:4 }], true);
  a(out.includes('<g id="g7">'), `no group element: ${out}`);
  a((out.match(/<\/g>/g)||[]).length === 1, "unbalanced group tags");
  a(out.indexOf('<g id="g7">') < out.indexOf('<i id="2"/>'), "the group opens after its first member");
});

t("THE HAZARD: a non-contiguous group is left flat rather than reordered", () => {
  // Group 1 and 3, then send 2 between them. Wrapping would lift 1 and 3
  // together and 2 would jump from the middle of the stack to the bottom —
  // the exported file would no longer look like the canvas.
  const g = grouper();
  const list = [{ id:1, grp:"g7" }, { id:2 }, { id:3, grp:"g7" }];
  const out = g(list, true);
  a(ids(out).join(",") === "1,2,3", `stacking order changed: ${ids(out).join(",")}`);
  a(!out.includes('<g id="g7">'), "it wrapped a split group and silently reordered the stack");
});

t("z-order is preserved exactly in every case", () => {
  const g = grouper();
  const list = [{ id:1 }, { id:2, grp:"a" }, { id:3, grp:"a" }, { id:4 },
                { id:5, grp:"b" }, { id:6, grp:"b" }, { id:7 }];
  a(ids(g(list, true)).join(",") === "1,2,3,4,5,6,7", "order changed");
});

t("two adjacent groups get one element each, not one shared", () => {
  const g = grouper();
  const out = g([{ id:1, grp:"a" }, { id:2, grp:"a" }, { id:3, grp:"b" }, { id:4, grp:"b" }], true);
  a((out.match(/<g id=/g)||[]).length === 2, `expected 2 group elements: ${out}`);
  a((out.match(/<\/g>/g)||[]).length === 2, "unbalanced");
  a(out.indexOf('<g id="a">') < out.indexOf('<g id="b">'), "groups came out in the wrong order");
});

t("a group of one is not worth an element", () => {
  const g = grouper();
  const out = g([{ id:1, grp:"solo" }, { id:2 }], true);
  a(!out.includes("<g id="), "wrapped a single-member group");
  a(ids(out).join(",") === "1,2", "order changed");
});

t("a group id is sanitised into a legal XML id", () => {
  const g = grouper();
  const out = g([{ id:1, grp:'has "quotes" & <brackets>' }, { id:2, grp:'has "quotes" & <brackets>' }], true);
  const m = out.match(/<g id="([^"]*)">/);
  a(m, `no group element: ${out}`);
  a(/^[\w.-]+$/.test(m[1]), `id is not XML-safe: ${m[1]}`);
});

t("no shapes at all produces nothing, not an empty group", () => {
  const g = grouper();
  a(g([], true) === "", "empty list should give an empty string");
});

t("the SVG export routes through the grouper", () => {
  /* Matches the CALL, not the argument expression. The original pinned
     `groupedShapeMarkup(state.shapes.filter` and went red when 4.6 hoisted
     that filter into `exportShapeList()` so the Group panel could ask about
     the same list — a refactor with no behavioural change. Pinning the shape
     of an argument is the source-text trap ground rule 7 is about: it fails on
     correct code and proves nothing extra when it passes. What matters is that
     the export goes through the grouper at all. */
  const src = grab("exportSVGString");
  a(/groupedShapeMarkup\(/.test(src),
    "exportSVGString still emits a flat pile of shapes");
});

t("Copy as SVG writes text, not an image blob", () => {
  const src = grab("copySVGToClipboard");
  a(/FCClip\.write\(out\.str\)/.test(src), "it does not write the SVG source");
  a(!/toBlob|image\/svg\+xml["']\s*\}/.test(src),
    "it tried to put a blob on the clipboard — Illustrator does not read that");
  a(/console\.log\(out\.str\)/.test(src), "no fallback when the clipboard is blocked");
});

/* ------------------------------------------------------------------
   Fill enclosed areas
   ------------------------------------------------------------------ */

/* Run the real combine the command uses, so "concentric outlines become a ring"
   is measured rather than asserted about the source. Lifted the same way
   boolean.test.mjs does it. */
const afterEngine = pro.indexOf("function shapeRings(");
const grabAt = (n, from) => {
  const i = pro.indexOf(`function ${n}(`, from || 0);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
// The module is an IIFE that hangs itself on a root object, not an ES export.
const bwin = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(bwin);
const FCBool = bwin.FCBool;
a(FCBool && FCBool.buildArrangement, "FCBool did not load");
const combineMod = new Function("FCBool", [
  grabAt("combineRingSets"), grabAt("operandsOf"), grabAt("faceInteriorPoint"),
  grabAt("islandInteriorPoint"), grabAt("pointInPoly", afterEngine), grabAt("polyArea", afterEngine),
  "return { combineRingSets, pointInPoly, polyArea };",
].join("\n"))(FCBool);

const sq = (cx, cy, r) => [[cx-r,cy-r],[cx+r,cy-r],[cx+r,cy+r],[cx-r,cy+r]];
const evenOdd = (pt, rings) =>
  rings.reduce((c, r) => c + (combineMod.pointInPoly(pt, r) ? 1 : 0), 0) % 2 === 1;

t("THE POINT: two concentric outlines fill as a ring, with a real hole", () => {
  // Union would give a solid disc. The hole is the whole reason the command
  // exists, so measure the hole: sample the middle and the band between.
  const outer = [sq(0, 0, 100)], inner = [sq(0, 0, 40)];
  const res = combineMod.combineRingSets([[outer], [inner]], "exclude");
  a(res && res.length >= 2, `expected at least two rings, got ${res ? res.length : 0}`);
  a(evenOdd([70, 0], res), "the band between the outlines should be filled");
  a(!evenOdd([0, 0], res), "the centre should be a HOLE — this is a disc, not a ring");
  a(!evenOdd([150, 0], res), "it filled outside the outer outline");
});

t("CONTROL — union on the same pair gives a solid disc", () => {
  // Proves the test above is measuring the even-odd rule and not something
  // that would hold for any combine.
  const res = combineMod.combineRingSets([[[sq(0,0,100)]], [[sq(0,0,40)]]], "union");
  a(evenOdd([0, 0], res), "union should have filled the centre, so the ring test means something");
});

t("the enclosed area is outer minus inner, not outer", () => {
  const res = combineMod.combineRingSets([[[sq(0,0,100)]], [[sq(0,0,40)]]], "exclude");
  const area = res.reduce((n, r) => n + Math.abs(combineMod.polyArea(r)), 0);
  // 200x200 minus 80x80 = 40000 - 6400 = 33600, summed as absolute areas
  a(Math.abs(area - (40000 + 6400)) < 1 || Math.abs(area - 33600) < 1,
    `area came out ${area}, expected the ring not the disc (40000)`);
  a(Math.abs(area - 40000) > 1, "the area is the whole square — the hole was lost");
});

t("Fill areas asks for even-odd rather than union", () => {
  const src = grab("fillEnclosed");
  a(/combineRingSets\(operandsOf\(usedShapes, ringSets\), "exclude"\)/.test(src),
    "fillEnclosed is not using the even-odd combine");
});

t("Fill areas always produces a fill — that is what separates it from Exclude", () => {
  const src = grab("fillEnclosed");
  a(/ns\.fill = paint/.test(src), "the result is not given a fill");
  a(/top\.stroke && top\.stroke !== "none"/.test(src),
    "an unfilled outline has no fill to inherit; it should fall back to the stroke colour");
});

t("a single closed shape is allowed through", () => {
  // Requiring two would make the command useless on one self-overlapping path,
  // which is a case the even-odd rule handles well.
  const src = grab("fillEnclosed");
  a(/if \(!usable\.length\)/.test(src), "it still demands two shapes");
  a(/usable\.length > 1[\s\S]{0,120}ringSets\[0\]/.test(src),
    "a single shape does not bypass the combine");
});

/* ------------------------------------------------------------------
   Flatten to image
   ------------------------------------------------------------------ */

t("flattening keeps the artwork where it was", () => {
  // The image is placed on the selection's own bounding box. Taking the box
  // from anywhere else — the first shape, the viewport — makes the drawing jump
  // at the moment of flattening, which reads as the command breaking it.
  const src = grab("flattenSelectionToImage");
  a(/shapesBBox\(shapes\)/.test(src), "it does not use the selection's own box");
  a(/b\.x \+ b\.w\/2, b\.y \+ b\.h\/2/.test(src), "the image is not centred on that box");
});

t("flattening renders at 2x so the result survives a zoom", () => {
  const src = grab("flattenSelectionToImage");
  a(/selectionToPNGDataURL\(2\)/.test(src), "it rasterises at screen resolution");
});

t("flattening is undoable and says so", () => {
  const src = grab("flattenSelectionToImage");
  a(/pushHistory\(\)/.test(src), "no history entry — the vectors would be unrecoverable");
  a(/undo to get the vectors back/.test(src), "it does not tell the user it is one-way");
  a(src.indexOf("pushHistory()") > src.indexOf("selectionToPNGDataURL"),
    "history is pushed before the render can fail, leaving a stray undo step");
});

t("flattening keeps the selection's place in the stack", () => {
  const src = grab("flattenSelectionToImage");
  a(/Math\.min\(\.\.\.shapes\.map\(s=>state\.shapes\.indexOf\(s\)\)/.test(src),
    "the image is not inserted at the selection's z-position");
  a(/splice\(/.test(src), "it appends instead of inserting, so the image lands on top of everything");
});

t("flattening an image is refused rather than re-rasterising it", () => {
  const src = grab("flattenSelectionToImage");
  a(/That's already an image/.test(src), "no guard against flattening an image");
});

t("the context menu entry does not fall through into the switch", () => {
  // toposter has the same shape and returns early for the same reason: these
  // are async and the switch below assumes a single selected shape.
  a(/if \(act === "flatten"\)\{ flattenSelectionToImage\(\); return; \}/.test(pro),
    "the flatten action does not return early");
});


/* ------------------------------------------------------------------
   Wave 2.1 (first slice) — double-click edits text on every shape
   ------------------------------------------------------------------ */

/* Lift the dblclick listener and run it against fake events. What matters is
   which of openEditor / path-edit a given target reaches — the reported bug was
   that a `path` shape could not reach the text editor at all. */
function dblHandler() {
  const key = 'svg.addEventListener("dblclick", e => {';
  const i = pro.indexOf(key);
  a(i > 0, "dblclick handler not found");
  const start = i + key.length - 1;
  let d = 0, j = start;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  const body = pro.slice(start, j + 1);
  const log = [];
  const sc = {
    handMode: false, pathEditId: null, pathSel: null, selConn: null,
    sel: new Set(), editorActive: false,
    state: { shapes: [], conns: [] },
    byId: id => sc.state.shapes.find(x => x.id === id),
    openEditor: s2 => log.push(`text:${s2.id}`),
    openTableEditor: () => log.push("table"),
    openEquationEditor: () => log.push("equation"),
    addShape: () => ({ id: 99 }),
    snap: v => v, toWorld: () => ({ x:0, y:0 }),
    pushHistory(){}, renderAll(){ log.push("render"); }, paintShapes(){}, renderOverlay(){},
    toast(){}, cycleCornerStyle(){}, toggleAnchorSmooth(){},
    Set, Math, Number,
  };
  const fn = new Function("scope", `with(scope){ return function onDbl(e)${body}; }`)(sc);
  return { fn, log, sc };
}
const shapeEvent = id => ({ target: { dataset:{}, closest: sel2 => sel2 === ".shape" ? { dataset:{ id:String(id) } } : null,
                                      classList:{ contains:()=>false } } });

t("THE BUG: double-clicking a boolean result opens its text editor", () => {
  // A path shape used to go into node editing instead, and the label was
  // supposedly reachable by double-clicking again — except that by then the
  // anchor overlay is on top and the second click hits an anchor.
  const { fn, log, sc } = dblHandler();
  sc.state.shapes.push({ id: 5, type: "path", subpaths: [] });
  fn(shapeEvent(5));
  a(log.includes("text:5"), `path shape reached: ${log.join(", ") || "nothing"}`);
  a(sc.pathEditId === null, "it entered node editing instead of editing text");
});

t("a primitive still opens its text editor, as it always did", () => {
  const { fn, log } = dblHandler();
  const { sc } = { sc: null } , h = dblHandler();
  h.sc.state.shapes.push({ id: 6, type: "rect" });
  h.fn(shapeEvent(6));
  a(h.log.includes("text:6"), `rect reached: ${h.log.join(", ")}`);
});

t("both ends and the middle of a blend now behave the same way", () => {
  // The reported asymmetry: a blend's ends are primitives and opened the text
  // editor; its in-between steps are paths and did not.
  const h = dblHandler();
  h.sc.state.shapes.push({ id: 1, type: "rect" }, { id: 2, type: "path", subpaths: [] }, { id: 3, type: "rect" });
  h.fn(shapeEvent(1)); h.fn(shapeEvent(2)); h.fn(shapeEvent(3));
  a(h.log.filter(x => x.startsWith("text:")).length === 3,
    `only ${h.log.filter(x => x.startsWith("text:")).length} of 3 reached the text editor`);
});

t("tables and equations keep their own editors", () => {
  const h = dblHandler();
  h.sc.state.shapes.push({ id: 7, type: "table" }, { id: 8, type: "equation" });
  h.fn(shapeEvent(7)); h.fn(shapeEvent(8));
  a(h.log.includes("table"), "a table should open the data editor");
  a(h.log.includes("equation"), "an equation should open the equation editor");
});

t("double-clicking an anchor while node editing still toggles it", () => {
  // Node editing is still reachable — it is a tool, on C and Shift+C — and this
  // gesture inside it must not have been broken by the change above.
  const h = dblHandler();
  h.sc.pathEditId = 5;
  h.sc.state.shapes.push({ id: 5, type: "path", subpaths: [] });
  let toggled = false;
  h.sc.toggleAnchorSmooth = () => { toggled = true; };
  h.fn({ target: { dataset:{ pa:"0", psub:"0" }, closest: () => null, classList:{ contains:()=>false } } });
  a(toggled, "the anchor smooth/corner toggle stopped working");
});

t("node editing still has its own way in", () => {
  // If it did not, moving double-click to text would have removed the only
  // entry point instead of resolving the clash.
  a(/e\.key\.toLowerCase\(\)==="c"/.test(pro), "Shift+C no longer opens anchor editing");
  a(/window\.cornerToolToggle/.test(pro), "the corner/anchor tool button is gone");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

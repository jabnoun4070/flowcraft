/* Hidden shapes, exports, and what a click MEANS — the four defects from the
 * browser pass that all turn on the same question: when a shape is marked
 * hidden, or sits inside a nested group, which parts of the app agree?
 *
 * The answer was "most of them". The canvas render, the marquee and the layers
 * panel all honoured `hidden`; the EXPORTER did not, so a hidden shape looked
 * gone in every way you could check from inside the app and then rode out into
 * the SVG. That is the expensive shape of bug: it is discovered by whoever you
 * sent the file to.
 *
 * These lift the real predicates rather than restating them, so a filter that
 * is dropped or inverted in the page shows up here.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* ---------- the exporter ---------- */

const EX = shapes => new Function("state", `${grab("exportShapeList")} return exportShapeList();`)({ shapes });

t("a hidden shape is not exported", () => {
  const out = EX([
    { id: 1, type: "rect" },
    { id: 2, type: "rect", hidden: true },
    { id: 3, type: "ellipse" },
  ]);
  a(!out.some(s => s.id === 2), "a hidden shape reached the export list");
  a(out.length === 2, `the visible shapes should still export, got ${out.length}`);
});

t("frames are still excluded, and a hidden frame doubly so", () => {
  const out = EX([
    { id: 1, type: "frame" },
    { id: 2, type: "frame", hidden: true },
    { id: 3, type: "rect" },
  ]);
  a(out.length === 1 && out[0].id === 3, `only the rect should export, got ${out.map(s=>s.id)}`);
});

/* The bbox half. It drives the export viewBox AND Zoom-to-fit, so a hidden
   shape off to one side used to give an export a huge empty margin and make
   Zoom-to-fit zoom out to nothing. */
const BB = (shapes, conns) => new Function("state",
  `${grab("bbox")}
   function shapeCorners(s){ return [[s.x,s.y],[s.x+s.w,s.y],[s.x,s.y+s.h],[s.x+s.w,s.y+s.h]]; }
   function routePoints(c){ return c.pts || []; }
   return bbox();`)({ shapes, conns: conns || [] });

t("a hidden shape does not stretch the bounding box", () => {
  const visible = [{ id: 1, type: "rect", x: 0, y: 0, w: 100, h: 100 }];
  const withGhost = visible.concat([{ id: 2, type: "rect", x: 5000, y: 0, w: 50, h: 50, hidden: true }]);
  const b1 = BB(visible), b2 = BB(withGhost);
  a(b2 && Math.abs(b2.w - b1.w) < 0.001 && Math.abs(b2.h - b1.h) < 0.001,
    `hiding a distant shape changed the box: ${b1.w}x${b1.h} -> ${b2.w}x${b2.h}`);
});

t("everything hidden gives no box rather than an infinite one", () => {
  /* Returning the untouched Infinities makes a viewBox of "Infinity Infinity
     NaN NaN" and a blank file. Callers already treat null as "nothing to do". */
  const b = BB([{ id: 1, type: "rect", x: 0, y: 0, w: 10, h: 10, hidden: true }]);
  a(b === null, `an all-hidden page should have no box, got ${JSON.stringify(b)}`);
});

t("a connector still counts even when every shape is hidden", () => {
  const b = BB([{ id: 1, type: "rect", x: 0, y: 0, w: 10, h: 10, hidden: true }],
               [{ pts: [[0,0],[40,60]] }]);
  a(b && b.w === 40 && b.h === 60, `connectors should still set the box, got ${JSON.stringify(b)}`);
});

t("an empty page still gives no box", () => {
  a(BB([], []) === null, "an empty page should have no box");
});

/* ---------- what a click selects ---------- */

/* The root resolver the marquee and Select same already used. Click-select was
   the one path that did not, so a click and a rubber-band over the same shape
   gave different answers. */
const G = (parents) => new Function("state", `
  ${grab("groupParents")} ${grab("groupParentOf")} ${grab("groupChain")}
  ${grab("groupRootOf")} ${grab("shapeRootGroup")}
  const GROUP_MAX_DEPTH = 32;
  return { shapeRootGroup };`)({ groupParent: parents });

/* gInner sits inside gOuter; shape 3 is loose. */
const NEST = { gInner: "gOuter" };
const nested = () => [
  { id: 1, type: "rect", grp: "gInner" },
  { id: 2, type: "rect", grp: "gInner" },
  { id: 3, type: "rect", grp: "gOuter" },
  { id: 4, type: "rect" },
];

/* LIFT the click's member-resolution out of the page rather than restating it.
   The first version of this restated it, and passed against the build that had
   the bug — a test that reimplements its subject measures the reimplementation.
   The page's own text is the only thing worth running here. */
const membersExpr = (() => {
  /* Anchored on the branch above it and scanned to the statement's own
     semicolon at paren depth zero, so this keeps lifting across rewordings of
     the expression. An earlier version matched the exact new text and threw
     on any other build, which aborted the whole file rather than failing one
     assertion — a harness that cannot read an older build cannot tell you the
     fix is what changed the answer. */
  const anchor = pro.indexOf("const sliceSolo =");
  a(anchor > 0, "the click-select branch moved — this harness cannot lift it");
  const i = pro.indexOf("const members =", anchor);
  a(i > 0, "the member expression moved");
  let d = 0, j = i;
  for (; j < pro.length; j++){
    const c = pro[j];
    if (c === "(" || c === "[") d++;
    else if (c === ")" || c === "]") d--;
    else if (c === ";" && d === 0) break;
  }
  a(j < pro.length, "could not find the end of the member expression");
  return pro.slice(i, j + 1);
})();

/* `sliceSolo` and `deep` are lifted too, for the same reason as `members`:
   restating them here would let the page break either one with this suite
   staying green. */
const liftStmt = (needle, label, from) => {
  /* `from` lets a lift be anchored on its NEIGHBOUR rather than on its own
     text. Anchoring on the text meant a sabotage that rewrote the statement
     made this file throw instead of fail — counted as caught under rule 26,
     but caught for the wrong reason and telling you nothing about behaviour. */
  const i = pro.indexOf(needle, from || 0);
  a(i > 0, `${label} moved — this harness cannot lift it`);
  let d = 0, j = i;
  for (; j < pro.length; j++){
    const c = pro[j];
    if (c === "(" || c === "[") d++;
    else if (c === ")" || c === "]") d--;
    else if (c === ";" && d === 0) break;
  }
  return pro.slice(i, j + 1);
};
const sliceSoloExpr = liftStmt("const sliceSolo =", "sliceSolo");
const deepExpr = liftStmt("const deep =", "deep", pro.indexOf("const sliceSolo ="));

const clickMembers = (shapes, clickedId, opts) => {
  const o = opts || {};
  const src = `
    ${grab("groupParents")} ${grab("groupParentOf")} ${grab("groupChain")}
    ${grab("groupRootOf")} ${grab("shapeRootGroup")}
    const GROUP_MAX_DEPTH = 32;
    const id = clickedId;
    const clicked = state.shapes.find(s => s.id === id) || null;
    const g0 = clicked ? clicked.grp : null;
    ${sliceSoloExpr}
    ${deepExpr}
    const root0 = clicked ? shapeRootGroup(clicked) : null;
${membersExpr}
    return members;`;
  return new Function("state", "clickedId", "e", src)(
    { shapes, groupParent: NEST }, clickedId,
    { altKey: !!o.alt, ctrlKey: !!o.deep, metaKey: false });
};

t("clicking a member of a nested group selects the OUTERMOST group", () => {
  /* THE REPORTED CASE: clicking a rect in the inner group selected only the
     inner group, while a marquee over the same rect selected the whole tree. */
  const got = clickMembers(nested(), 1).sort();
  a(got.join(",") === "1,2,3",
    `should select the whole outer group, got ${got.join(",")}`);
});

t("the page really does resolve the click through shapeRootGroup", () => {
  /* The assertion above lifts the expression, so it would still pass if the
     page went back to `x.grp === g0`. This one reads the page. */
  const i = pro.indexOf("const deep = e.ctrlKey || e.metaKey;");
  a(i > 0, "the click-select branch moved");
  const block = pro.slice(i, i + 1200);
  a(/shapeRootGroup\(x\) === root0/.test(block),
    "click-select no longer resolves through shapeRootGroup");
});

t("Ctrl/Cmd+click still reaches one shape inside the group", () => {
  const got = clickMembers(nested(), 1, { deep: true });
  a(got.length === 1 && got[0] === 1, `deep click should pick one shape, got ${got}`);
});

t("a loose shape is still just itself", () => {
  const got = clickMembers(nested(), 4);
  a(got.length === 1 && got[0] === 4, `a loose shape should select alone, got ${got}`);
});

t("a pie slice still answers alone", () => {
  const shapes = nested().concat([{ id: 5, type: "path", grp: "gInner", sliceOf: "pie" }]);
  const got = clickMembers(shapes, 5);
  a(got.length === 1 && got[0] === 5, `a slice should select alone, got ${got}`);
  const withAlt = clickMembers(shapes, 5, { alt: true }).sort();
  a(withAlt.length > 1, "Alt on a slice should still take the group");
});

/* ---------- the layers panel ---------- */

/* Run the panel's REAL click handler against fake rows. The first version of
   these two asserted on the handler's source text and both sabotages survived
   it: deleting the guard left the word "hidden" elsewhere in the block, so the
   regex still matched. Source-text assertions pass for reasons that have
   nothing to do with behaviour — run the handler instead. */
const clickHandler = (() => {
  const open = '$("#layersList")?.addEventListener("click", e => {';
  const i = pro.indexOf(open);
  a(i > 0, "the layers click handler moved — this harness cannot lift it");
  const bodyStart = i + open.length;
  const end = pro.indexOf("\n});", bodyStart);
  a(end > bodyStart, "could not find the end of the click handler");
  return pro.slice(bodyStart, end);
})();

/* A row stands in for a DOM node: `closest` answers from the dataset it was
   built with, which is all the handler asks of it. */
const fakeRow = data => ({ dataset: data, closest(selq){
  const key = selq.replace(/[[\]]/g, "").replace(/^data-/, "").replace(/-(.)/g, (_,c)=>c.toUpperCase());
  return key in data ? this : null;
} });

function runClick(shapes, target, opts){
  const o = opts || {};
  const selSet = new Set(o.sel || []);
  const state = { shapes, groupParent: NEST, groupNames: {} };
  const env = {
    state, sel: selSet,
    byId: id => shapes.find(x => x.id === id) || null,
    groupMemberShapes: gid => shapes.filter(x => x.grp === gid || (NEST[x.grp] === gid)),
    groupIsOpen: () => true, groupOpenMap: () => ({}),
    renderLayers(){}, renderAll(){}, renderFormat(){}, pushHistory(){},
    selConn: null,
  };
  const fn = new Function("env", "e", `with(env){ ${clickHandler} }`);
  fn(env, { target, shiftKey: !!o.shift });
  return selSet;
}

t("clicking a hidden row does not select it", () => {
  const shapes = nested();
  shapes[0].hidden = true;
  const got = runClick(shapes, fakeRow({ lrow: "1" }));
  a(!got.has(1), `a hidden row joined the selection: ${[...got]}`);
  a(got.size === 0, `nothing should be selected, got ${[...got]}`);
});

t("clicking a visible row still selects it", () => {
  const got = runClick(nested(), fakeRow({ lrow: "2" }));
  a(got.has(2) && got.size === 1, `a visible row should select, got ${[...got]}`);
});

t("clicking a group row skips its hidden members", () => {
  const shapes = nested();
  shapes[0].hidden = true;                       // shape 1, in gInner
  const got = runClick(shapes, fakeRow({ lgroup: "gInner" }));
  a(!got.has(1), `a hidden member came back through the group row: ${[...got]}`);
  a(got.has(2), `the visible member should still select, got ${[...got]}`);
});

/* ---------- rename survives a selection change ---------- */

/* THE RENAME BUG, and the reason it is measured as a SIGNATURE rather than as
   a rendered string: clicking a row called renderAll, which replaced the whole
   panel's innerHTML, so the node pressed on was destroyed between the two
   halves of a double-click and `dblclick` never reached the name span. The fix
   is to reuse the rows when nothing structural changed — so what has to be
   true is that a selection change does NOT alter the signature. */
const SIG = (shapes, parents, selIds) => new Function("state", "sel", `
  ${grab("layerRows")} ${grab("layerLabel")} ${grab("layerSwatch")}
  ${grab("groupParents")} ${grab("groupParentOf")} ${grab("groupChain")}
  ${grab("groupMemberShapes")} ${grab("groupNameOf")} ${grab("groupNames")}
  ${grab("groupDescendants")}
  ${grab("layerRowsSig")}
  const GROUP_MAX_DEPTH = 32;
  const escXml = s => String(s);
  function groupIsOpen(){ return true; }
  const rows = layerRows(state.shapes, state.groupParent, { isOpen: groupIsOpen });
  return layerRowsSig(rows);`)(
    { shapes, groupParent: parents, groupNames: {} }, new Set(selIds || []));

t("selecting a row does not change the panel's signature", () => {
  const shapes = nested();
  const none = SIG(shapes, NEST, []);
  const one  = SIG(shapes, NEST, [1]);
  const many = SIG(shapes, NEST, [1, 2, 3]);
  a(none === one && one === many,
    "changing the selection changes the signature, so the panel still rebuilds and dblclick still cannot land");
});

t("hiding, renaming or locking DOES change the signature", () => {
  const base = SIG(nested(), NEST, []);
  const hid = nested(); hid[0].hidden = true;
  a(SIG(hid, NEST, []) !== base, "hiding a shape must rebuild the rows");
  const lok = nested(); lok[0].locked = true;
  a(SIG(lok, NEST, []) !== base, "locking a shape must rebuild the rows");
  const nam = nested(); nam[0].name = "Renamed";
  a(SIG(nam, NEST, []) !== base, "renaming a shape must rebuild the rows");
  const add = nested().concat([{ id: 9, type: "rect" }]);
  a(SIG(add, NEST, []) !== base, "adding a shape must rebuild the rows");
});

/* Run renderLayers itself against a fake host that COUNTS innerHTML writes.
   Asserting on its source text let two opposite sabotages through — one that
   rebuilt every time and one that never rebuilt at all — because both leave
   the words `layersSig` and `classList.toggle` sitting in the function. What
   matters is when the rows are actually replaced. */
t("a selection change re-classes the rows instead of replacing them", () => {
  /* `layersSig` is module state in the page, so the harness runs both renders
     inside ONE lifted copy — otherwise the second render starts with a fresh
     null signature and rebuilds no matter what the code does. */
  const shapes = nested();
  const out = new Function("state", "sel1", "sel2", "host", `
    ${grab("layerRows")} ${grab("layerLabel")} ${grab("layerSwatch")}
    ${grab("groupParents")} ${grab("groupParentOf")} ${grab("groupChain")}
    ${grab("groupMemberShapes")} ${grab("groupNameOf")} ${grab("groupNames")}
    ${grab("groupDescendants")}
    ${grab("layerRowsSig")}
    let layersSig = null;
    ${grab("renderLayers")}
    const GROUP_MAX_DEPTH = 32;
    const escXml = s => String(s);
    function groupIsOpen(){ return true; }
    function $(){ return host; }
    let sel = sel1;
    renderLayers();
    const after1 = host.__writes;
    sel = sel2;
    renderLayers();
    return { first: after1, second: host.__writes, toggles: host.__toggles };`
  )({ shapes, groupParent: NEST, groupNames: {} }, new Set(), new Set([1]),
     (() => { let writes = 0, toggles = 0;
       return { children: [], __get(){}, get __writes(){ return writes; },
         get __toggles(){ return toggles; },
         set innerHTML(v){ writes++;
           const n = (String(v).match(/class="lrow/g) || []).length;
           this.children = Array.from({ length: n }, () => ({
             classList: { toggle: () => { toggles++; } } })); },
         get innerHTML(){ return ""; } }; })());
  a(out.first === 1, `the first render should build the rows once, got ${out.first}`);
  a(out.second === 1,
    `a selection change rebuilt the panel (${out.second} writes) — dblclick cannot survive that`);
  a(out.toggles > 0, "the rows were never re-classed, so the selection would not show");
});

t("a structural change DOES replace the rows", () => {
  const shapes = nested();
  const out = new Function("state", "host", `
    ${grab("layerRows")} ${grab("layerLabel")} ${grab("layerSwatch")}
    ${grab("groupParents")} ${grab("groupParentOf")} ${grab("groupChain")}
    ${grab("groupMemberShapes")} ${grab("groupNameOf")} ${grab("groupNames")}
    ${grab("groupDescendants")}
    ${grab("layerRowsSig")}
    let layersSig = null;
    ${grab("renderLayers")}
    const GROUP_MAX_DEPTH = 32;
    const escXml = s => String(s);
    const sel = new Set();
    function groupIsOpen(){ return true; }
    function $(){ return host; }
    renderLayers();
    state.shapes[0].hidden = true;
    renderLayers();
    return host.__writes;`
  )({ shapes, groupParent: NEST, groupNames: {} },
     (() => { let writes = 0;
       return { children: [], get __writes(){ return writes; },
         set innerHTML(v){ writes++;
           const n = (String(v).match(/class="lrow/g) || []).length;
           this.children = Array.from({ length: n }, () => ({ classList: { toggle(){} } })); },
         get innerHTML(){ return ""; } }; })());
  a(out === 2, `hiding a shape must rebuild the rows, got ${out} writes`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

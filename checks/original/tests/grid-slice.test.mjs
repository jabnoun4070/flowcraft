/* Pro: split a rectangle into an editable table grid (rows×cols), merge adjacent
   cells, split a merged cell back, and hand the cells to Poster as editable
   layers. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const between = (from, to) => { const i = pro.indexOf(from); const j = pro.indexOf(to, i + from.length); return pro.slice(i, j); };

/* The group-name accessor is lifted from the page rather than restated here.
   4.6 routed the generators through `groupNames()` instead of writing to
   `state.groupNames` directly, and a lifted page function needs every helper
   it calls in scope — the same tax `nonPathType` and `eraserMode` levied on
   other harnesses. Lifting the real one-liner means it cannot drift from the
   page's. */
const groupNamesFn = pro.match(/function groupNames\(\)\{[^\n]*\}/)[0];

function api(){
  /* NOT seeded with `groupNames:{}` any more. That seed is exactly what hid a
     real defect for a whole wave: four harnesses supplied the map the app
     never creates, so two generators that guarded on its existence silently
     named nothing and every test still passed. The state here is now the shape
     the page really starts with. */
  const state = { shapes:[], nextId:1 };
  const src = groupNamesFn + "\n" + between("function sliceRectIntoGrid", "let pathEditId");
  const fns = new Function("state","selConn","pushHistory","renderAll","toast",
    "let sel=new Set();" + src +
    "; return { sliceRectIntoGrid, mergeGridCells, splitGridCell, getShapes:()=>state.shapes, getSel:()=>sel, setSel:(ids)=>{sel=new Set(ids);} };"
  )(state, null, ()=>{}, ()=>{}, ()=>{});
  return { ...fns, state };
}

t("splitting a rect makes rows×cols grouped cells", () => {
  const A = api();
  const rect = { id:1, type:"rect", x:0, y:0, w:300, h:150, rot:0, fill:"#eee", stroke:"#333", strokeW:2 };
  A.state.shapes.push(rect);
  const cells = A.sliceRectIntoGrid(rect, 3, 3, { gap:0 });
  a(cells.length === 9, "not 9 cells");
  a(new Set(cells.map(c => c.grp)).size === 1, "cells not one group");
  a(cells.every(c => c.type === "rect"), "cells not rects");
  a(cells[0].w === 100 && cells[0].h === 50, "cell size wrong");
  a(cells.every(c => c.sliceOf === "grid"), "cells not tagged grid");
});

t("cells carry their row/column position", () => {
  const A = api();
  A.state.shapes.push({ id:1, type:"rect", x:0, y:0, w:300, h:150, rot:0, fill:"#eee", stroke:"#333", strokeW:2 });
  const cells = A.sliceRectIntoGrid(A.state.shapes[0], 3, 3, {});
  a(cells[0].gridR === 0 && cells[0].gridC === 0, "first cell mis-indexed");
  a(cells[8].gridR === 2 && cells[8].gridC === 2, "last cell mis-indexed");
});

t("the original rectangle is replaced by its cells", () => {
  const A = api();
  A.state.shapes.push({ id:1, type:"rect", x:0, y:0, w:300, h:150, rot:0, fill:"#eee", stroke:"#333", strokeW:2 });
  A.sliceRectIntoGrid(A.state.shapes[0], 2, 2, {});
  a(A.state.shapes.length === 4, "original not replaced");
  a(!A.state.shapes.some(x => x.id === 1 && !x.sliceOf), "original rect still present");
});

t("merging a 2×2 block makes one spanning cell", () => {
  const A = api();
  A.state.shapes.push({ id:1, type:"rect", x:0, y:0, w:300, h:150, rot:0, fill:"#eee", stroke:"#333", strokeW:2 });
  const g = A.sliceRectIntoGrid(A.state.shapes[0], 3, 3, { gap:0 });
  const tl = g.filter(c => c.gridR <= 1 && c.gridC <= 1);
  A.setSel(tl.map(c => c.id));
  A.mergeGridCells();
  a(A.state.shapes.length === 6, "merge didn't remove the other three cells");
  const m = A.state.shapes.find(c => c.gridRSpan === 2 && c.gridCSpan === 2);
  a(m, "no merged 2×2 cell");
  a(m.w === 200 && m.h === 100, "merged cell doesn't cover the block");
});

t("splitting a merged cell restores its unit cells", () => {
  const A = api();
  A.state.shapes.push({ id:1, type:"rect", x:0, y:0, w:300, h:150, rot:0, fill:"#eee", stroke:"#333", strokeW:2 });
  const g = A.sliceRectIntoGrid(A.state.shapes[0], 3, 3, { gap:0 });
  A.setSel(g.filter(c => c.gridR <= 1 && c.gridC <= 1).map(c => c.id));
  A.mergeGridCells();
  const m = A.state.shapes.find(c => c.gridRSpan === 2);
  A.setSel([m.id]);
  A.splitGridCell();
  a(A.state.shapes.length === 9, "split didn't restore all cells");
  a(!A.state.shapes.some(c => (c.gridRSpan||1) > 1 || (c.gridCSpan||1) > 1), "a merged cell remains");
});

t("merge refuses cells from different tables", () => {
  const A = api();
  A.state.shapes.push({ id:1, type:"rect", x:0, y:0, w:100, h:100, rot:0, fill:"#eee", stroke:"#333", strokeW:2 });
  const g1 = A.sliceRectIntoGrid(A.state.shapes[0], 2, 1, {});
  A.state.shapes.push({ id:99, type:"rect", x:400, y:0, w:100, h:100, rot:0, fill:"#eee", stroke:"#333", strokeW:2 });
  const g2 = A.sliceRectIntoGrid(A.state.shapes.find(x=>x.id===99), 2, 1, {});
  const before = A.state.shapes.length;
  A.setSel([g1[0].id, g2[0].id]);
  A.mergeGridCells();
  a(A.state.shapes.length === before, "merge across tables should be a no-op");
});

t("the rect panel offers table splitting; grid cells offer merge/split", () => {
  a(/data-grid-slice/.test(pro), "no split-into-table button");
  a(/id="gridRows"/.test(pro) && /id="gridCols"/.test(pro), "no rows/cols controls");
  a(/data-grid-merge/.test(pro) && /data-grid-split/.test(pro), "no merge/split buttons");
});

t("grid cells hand over to Poster as editable layers", () => {
  a(/async function sendGridToPoster/.test(pro), "no grid send");
  a(/kind:"layers", group:"Table"/.test(pro), "grid send doesn't use the editable handoff");
  a(/p\.kind === "layers"/.test(poster), "Poster can't import the cells");
});

t("clicking one grid cell selects just that cell (not the whole table)", () => {
  const block = pro.match(/if \(shapeG\)\{[\s\S]*?const sliceSolo[^\n]*/)[0];
  a(/clicked\?\.sliceOf === "grid"/.test(block), "grid cells not individually selectable");
});

t("the grid send carries each cell's real corners (sharp stays sharp)", () => {
  const fn = pro.slice(pro.indexOf("async function sendGridToPoster"), pro.indexOf("\n}", pro.indexOf("async function sendGridToPoster"))+2);
  const run = new Function("cells",
    "let state={shapes:cells}; let sel=new Set(cells.map(x=>x.id));" +
    "const toast=()=>{}; const localStorage={setItem:(k,v)=>{globalThis.__gtest=v;}}; const window={open:()=>{}};" +
    fn + "; sendGridToPoster();"
  );
  run([
    { id:1, sliceOf:"grid", type:"rect", x:0,y:0,w:100,h:60, gridR:0,gridC:0, fill:"#fff",stroke:"#000",strokeW:2, radius:0, corner:"none" },
    { id:2, sliceOf:"grid", type:"rect", x:110,y:0,w:100,h:60, gridR:0,gridC:1, fill:"#fff",stroke:"#000",strokeW:2, radius:16 },
    { id:3, sliceOf:"grid", type:"rect", x:0,y:70,w:100,h:60, gridR:1,gridC:0, fill:"#fff",stroke:"#000",strokeW:2, corners:[{s:"chamfer",r:10},{s:"none",r:0},{s:"round",r:8},{s:"invert",r:6}] },
  ]);
  const L = JSON.parse(globalThis.__gtest).layers;
  a(L.every(l => l.kind === "rect"), "cells forced away from kind:rect");
  a(!L.some(l => l.kind === "rounded"), "a cell was forced to kind:rounded");
  a(L[0].corner === "none" && L[0].cr === 0 && !L[0].corners, "sharp cell didn't stay sharp");
  a(L[1].corner === "round" && L[1].cr === 16, "legacy radius not mapped to a round corner");
  a(Array.isArray(L[2].corners) && L[2].corners[0].s === "chamfer" && L[2].corners[3].s === "invert", "per-corner styles not passed through");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

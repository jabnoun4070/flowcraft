/* Poster: single-layer duplicate (inside or outside a group), a right-click
   context menu of layer functions, and a perspective tilt on any layer. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const grab = re => { const m = poster.match(re); if (!m) throw new Error("not found: " + re); return m[0]; };

/* ---------- single-layer copy ---------- */

function runCopy(startGrp){
  const layers = JSON.stringify([{id:"A",x:0,y:0,name:"a"},{id:"B",x:10,y:10,name:"b",grp:startGrp},{id:"C",x:20,y:20,name:"c",grp:startGrp}]);
  return new Function(
    `let doc={layers:${layers},nextId:5}; let selIds=new Set(),selId=null,_n=100;` +
    `const nid=()=>"L"+(_n++); const layerById=id=>doc.layers.find(l=>l.id===id);` +
    `const pushHistory=()=>{},renderAll=()=>{},toast=()=>{};` +
    grab(/const DEFAULT_LAYER_NAMES = \{[^\n]*\n/) + grab(/function isDefaultLayerName\(l\)\{[\s\S]*?\n\}/) + 
    grab(/function copyLayer\(id\)\{[\s\S]*?\n\}/) +
    `; copyLayer("B"); return { doc, selIds };`
  )();
}

t("copyLayer duplicates a grouped layer, keeping its group", () => {
  const { doc, selIds } = runCopy("G1");
  const dup = doc.layers.find(l => !["A","B","C"].includes(l.id));
  a(dup, "no duplicate created");
  a(dup.grp === "G1", "duplicate left its group");
  a(dup.x === 34 && dup.y === 34, "not offset");
  a(selIds.has(dup.id) && selIds.size === 1, "duplicate not selected alone");
  a(dup.name === "b copy", "no copy suffix");
});

t("copyLayer duplicates a loose layer too", () => {
  const { doc } = runCopy(undefined);
  const dup = doc.layers.find(l => !["A","B","C"].includes(l.id));
  a(dup && !dup.grp, "loose duplicate should have no group");
});

t("the duplicate is inserted directly above the original", () => {
  const { doc } = runCopy("G1");
  const bi = doc.layers.findIndex(l => l.id === "B");
  a(doc.layers[bi+1] && !["A","B","C"].includes(doc.layers[bi+1].id), "copy not placed above original");
});

t("layer rows expose a duplicate button, wired to copyLayer", () => {
  a(/data-lcopy="\$\{l\.id\}"/.test(poster), "no per-row copy button");
  a(/closest\("\[data-lcopy\]"\)/.test(poster) && /copyLayer\(lcopy\.dataset\.lcopy\)/.test(poster), "copy button not wired");
});

/* ---------- context menu ---------- */

t("a right-click context menu is created and bound to the canvas", () => {
  a(/id = "posterCtx"/.test(poster), "no context menu element");
  a(/\$\("#canvasEl"\)\.addEventListener\("contextmenu"/.test(poster), "not bound to the canvas");
});

t("the menu offers the core layer functions", () => {
  for (const cx of ["dup","copy","del","front","fwd","bwd","back","group","ungroup","lock","hide"])
    a(new RegExp(`data-cx="${cx}"`).test(poster), `menu missing ${cx}`);
  a(/data-cx="paste"/.test(poster) && /data-cx="selall"/.test(poster), "no background menu actions");
});

t("front/back helpers move the whole selection", () => {
  const z = new Function(
    `let doc={layers:[{id:"A"},{id:"B"},{id:"C"}]};let selIds=new Set(["A"]);` +
    `const selectedLayers=()=>doc.layers.filter(l=>selIds.has(l.id));const pushHistory=()=>{},renderAll=()=>{};` +
    grab(/function bringSelToFront\(\)\{[\s\S]*?\n\}/) + grab(/function sendSelToBack\(\)\{[\s\S]*?\n\}/) +
    `; bringSelToFront(); const front=doc.layers.map(l=>l.id).join();` +
    `; sendSelToBack(); const back=doc.layers.map(l=>l.id).join(); return {front,back};`
  )();
  a(z.front === "B,C,A", "bring to front wrong: " + z.front);
  a(z.back === "A,B,C", "send to back wrong: " + z.back);
});

/* ---------- perspective tilt ---------- */

t("layerStyle emits a perspective tilt when tiltX/tiltY set", () => {
  const ls = grab(/function layerStyle\(l, idx\)\{[\s\S]*?\n\}/);
  a(/l\.tiltX \|\| l\.tiltY/.test(ls), "tilt not checked");
  a(/perspective\(\$\{persp\}px\)/.test(ls), "no perspective()");
  a(/rotateX\(\$\{l\.tiltX\}deg\)/.test(ls) && /rotateY\(\$\{l\.tiltY\}deg\)/.test(ls), "no rotateX/rotateY");
});

t("the panel exposes Tilt X / Tilt Y controls", () => {
  a(/data-p="tiltX"/.test(poster) && /data-p="tiltY"/.test(poster), "no tilt controls");
  a(/data-tilt-reset/.test(poster), "no tilt reset");
  a(/"tiltX","tiltY","tiltPersp"/.test(poster), "tilt props not numeric");
});

t("tilt renders identically in the export path (same layerStyle)", () => {
  // Both the on-screen render and the export use layerStyle(l, ...).
  a((poster.match(/layerStyle\(l, /g) || []).length >= 2, "export doesn't reuse layerStyle");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

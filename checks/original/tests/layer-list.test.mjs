/* Regression tests:
   - Text layers show a snippet of their actual text in the Layers list (not all
     the same "Text" label), while renamed layers keep their custom name.
   - Groups can be moved up/down in the list as a whole block (▲▼ and drag),
     including nested subtrees. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const grab = re => { const m = poster.match(re); if (!m) throw new Error("not found: " + re); return m[0]; };

/* ---------- text labels ---------- */

// layerLabel now defers to isDefaultLayerName, so the sandbox needs both
const layerLabel = new Function(grab(/const DEFAULT_LAYER_NAMES = \{[^\n]*\n/) + grab(/function isDefaultLayerName\(l\)\{[\s\S]*?\n\}/) + grab(/function layerLabel\(l\)\{[\s\S]*?\n\}/) + "; return layerLabel;")();

t("a default-named text layer shows its content", () => {
  a(layerLabel({ type:"text", name:"Text", text:"Grand Opening Sale" }) === "Grand Opening Sale", "content not shown");
});
t("a default heading shows its content", () => {
  a(layerLabel({ type:"text", name:"Heading", text:"SUMMER FEST" }) === "SUMMER FEST", "heading content not shown");
});
t("long text is truncated with an ellipsis", () => {
  const out = layerLabel({ type:"text", name:"Text", text:"This is a very long piece of text that keeps going and going" });
  a(out.length <= 29 && out.endsWith("…"), "not truncated: " + out);
});
t("a renamed text layer keeps its custom name", () => {
  a(layerLabel({ type:"text", name:"My Title", text:"whatever" }) === "My Title", "custom name lost");
});
t("empty text falls back to the name", () => {
  a(layerLabel({ type:"text", name:"Text", text:"" }) === "Text", "no fallback");
});
t("multiline text collapses whitespace", () => {
  a(layerLabel({ type:"text", name:"Text", text:"Line one\n   Line two" }) === "Line one Line two", "whitespace not collapsed");
});
t("non-text layers are unaffected", () => {
  a(layerLabel({ type:"image", name:"Photo" }) === "Photo", "image label changed");
});
t("the list row uses layerLabel, not raw name", () => {
  a(/data-lname="\$\{l\.id\}"[^>]*>\$\{esc\(layerLabel\(l\)\)\}/.test(poster), "row still prints l.name");
});

/* ---------- move group up/down ---------- */

const MOVE = [
  /function groupParentOf\(gid\)\{[^}]*\}/,
  /function rootGroupOf\(gid\)\{[\s\S]*?\n\}/,
  /function groupSubtree\(gid\)\{[\s\S]*?\n\}/,
  /function groupDescendantLayers\(gid\)\{[\s\S]*?\n\}/,
  /function moveGroupIdx\(gid, delta\)\{[\s\S]*?\n\}/,
].map(grab).join("\n");

function move(doc, gid, delta){
  new Function("doc","gid","delta","pushHistory","renderAll",
    MOVE + "; moveGroupIdx(gid, delta);"
  )(doc, gid, delta, ()=>{}, ()=>{});
  return doc.layers.map(l=>l.id).join();
}
const scene = () => ({ layers:[{id:"A"},{id:"G1a",grp:"G1"},{id:"G1b",grp:"G1"},{id:"B"}], groupParent:{}, groupNames:{} });

t("moving a group up shifts the whole block up one step", () => {
  a(move(scene(), "G1", 1) === "A,B,G1a,G1b", "group didn't move up as a unit");
});
t("moving a group down shifts the whole block down one step", () => {
  a(move(scene(), "G1", -1) === "G1a,G1b,A,B", "group didn't move down as a unit");
});
t("moving a group at the edge is a no-op", () => {
  a(move({ layers:[{id:"G1a",grp:"G1"},{id:"G1b",grp:"G1"},{id:"A"}], groupParent:{}, groupNames:{} }, "G1", -1) === "G1a,G1b,A", "edge move changed order");
});
t("moving a group keeps its members contiguous", () => {
  const ids = move(scene(), "G1", 1).split(",");
  a(Math.abs(ids.indexOf("G1a") - ids.indexOf("G1b")) === 1, "members split apart");
});
t("moving an outer group carries its whole nested subtree", () => {
  const doc = { layers:[{id:"X"},{id:"L1",grp:"GA"},{id:"L2",grp:"GA"},{id:"L3",grp:"GB"}], groupParent:{GA:"GB"}, groupNames:{} };
  a(move(doc, "GB", 1) === "X,L1,L2,L3", "nested subtree not moved together");
});

t("the ▲▼ buttons move a whole group, but reorder a single layer within it", () => {
  const body = (poster.match(/function moveLayerIdx\(delta\)\{[\s\S]*?\n\}/) || [""])[0];
  a(/moveGroupIdx\(rootGroupOf\(primary\.grp\), delta\)/.test(body), "move buttons don't handle groups");
  // ...and a lone selection inside a group is reordered among its SIBLINGS
  // rather than dragging the whole block with it
  a(/if \(primary\.grp && selIds\.size <= 1\)\{/.test(body), "can't reorder inside a group");
  a(/filter\(o=>o\.l\.grp===primary\.grp\)/.test(body), "sibling scope is wrong");
});

t("group rows are draggable to reorder", () => {
  a(/dragGroupId = grow\.dataset\.lgroup/.test(poster), "group dragstart not handled");
  a(/if \(dragGroupId\)\{/.test(poster), "group drop not handled");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

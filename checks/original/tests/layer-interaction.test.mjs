/* Layer selection, stacking and grouping behaviour.
 *
 * The geometry functions are lifted straight out of flowcraft-poster.html and
 * run here — they were written to be DOM-free precisely so this is possible.
 * The rest is checked against the source, because it's event wiring. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps = 1e-6) => Math.abs(x - y) < eps;

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

function lift(name) {
  const re = new RegExp(`function ${name}\\([^)]*\\)\\{[\\s\\S]*?\\n\\}`);
  const m = poster.match(re);
  if (!m) throw new Error(`couldn't lift ${name}() out of the page`);
  return m[0];
}
const { localPoint, imgSourcePoint, layerHitsPoint, isInsideGroup, groupClickPlan } =
  new Function(lift("localPoint") + lift("imgSourcePoint") + lift("layerHitsPoint") +
    lift("isInsideGroup") + lift("groupClickPlan") +
    "return { localPoint, imgSourcePoint, layerHitsPoint, isInsideGroup, groupClickPlan };")();

/* ---------- hit geometry ---------- */

t("localPoint maps world coords into the layer's own space", () => {
  const l = { x: 100, y: 50, w: 200, h: 100, rot: 0 };
  let q = localPoint(l, 100, 50); a(near(q.lx, 0) && near(q.ly, 0), "top-left is wrong");
  q = localPoint(l, 300, 150);    a(near(q.lx, 200) && near(q.ly, 100), "bottom-right is wrong");
  q = localPoint(l, 200, 100);    a(near(q.lx, 100) && near(q.ly, 50), "centre is wrong");
});

t("localPoint undoes rotation and flips", () => {
  const l = { x: 0, y: 0, w: 100, h: 100, rot: 90 };
  // a point to the right of centre in world space came from above centre in layer space
  const q = localPoint(l, 90, 50);
  a(near(q.lx, 50) && near(q.ly, 10), `rotation not undone: ${q.lx},${q.ly}`);
  const fl = localPoint({ x: 0, y: 0, w: 100, h: 100, rot: 0, flipH: true }, 10, 50);
  a(near(fl.lx, 90), "flipH not undone");
  const fv = localPoint({ x: 0, y: 0, w: 100, h: 100, rot: 0, flipV: true }, 50, 10);
  a(near(fv.ly, 90), "flipV not undone");
});

t("imgSourcePoint mirrors object-fit: contain letterboxes, cover crops", () => {
  // 200x100 box, 100x100 image
  const box = { x: 0, y: 0, w: 200, h: 100 };
  const contain = { ...box, fit: "contain" };
  // contain → drawn 100x100, centred, so x<50 is outside the picture
  a(imgSourcePoint(contain, 10, 50, 100, 100) === null, "contain should letterbox the left edge");
  const mid = imgSourcePoint(contain, 100, 50, 100, 100);
  a(mid && near(mid.u, 50) && near(mid.v, 50), "contain centre is wrong");
  // cover → drawn 200x200, cropped vertically, so every point in the box maps
  const cover = { ...box, fit: "cover" };
  a(imgSourcePoint(cover, 10, 50, 100, 100), "cover should fill the box");
  const c0 = imgSourcePoint(cover, 0, 50, 100, 100);
  a(c0 && near(c0.u, 0), "cover left edge should be image x=0");
});

t("imgSourcePoint honours object-position and zoom", () => {
  const l = { x: 0, y: 0, w: 200, h: 100, fit: "contain", imgX: 0, imgY: 50 };
  const q = imgSourcePoint(l, 10, 50, 100, 100);   // pinned left, so x=10 is inside now
  a(q && near(q.u, 10), `object-position ignored: ${q && q.u}`);
  const z = { x: 0, y: 0, w: 100, h: 100, fit: "fill", imgZoom: 2, imgX: 50, imgY: 50 };
  const c = imgSourcePoint(z, 50, 50, 100, 100);
  a(c && near(c.u, 50) && near(c.v, 50), "zoom should leave its origin fixed");
  const e = imgSourcePoint(z, 75, 50, 100, 100);
  a(e && near(e.u, 62.5), `zoom not applied: ${e && e.u}`);
});

t("a click on a transparent pixel falls through to the layer below", () => {
  // THE BUG: the browser hits the topmost element BOX, so a cut-out PNG with a
  // big transparent margin swallowed every click in its bounds and whatever was
  // visibly underneath could only be selected from the layers panel.
  const cutout = { id: "top", type: "image", x: 0, y: 0, w: 100, h: 100, fit: "fill", img: "x" };
  // opaque only in the middle third
  const alphaAt = () => ({ w: 100, h: 100, sample: (fu, fv) =>
    (fu > 0.33 && fu < 0.66 && fv > 0.33 && fv < 0.66) ? 255 : 0 });
  a(layerHitsPoint(cutout, 50, 50, alphaAt), "the solid middle should be clickable");
  a(!layerHitsPoint(cutout, 5, 5, alphaAt), "the transparent corner should NOT be clickable");
  a(!layerHitsPoint(cutout, 95, 50, alphaAt), "the transparent edge should NOT be clickable");
});

t("non-images and unmeasured images still use their box", () => {
  const shape = { type: "shape", x: 0, y: 0, w: 50, h: 50 };
  a(layerHitsPoint(shape, 25, 25, () => null), "a shape should be clickable anywhere in its box");
  const img = { type: "image", x: 0, y: 0, w: 50, h: 50, img: "x" };
  a(layerHitsPoint(img, 25, 25, () => null), "an image with no alpha map yet must stay clickable");
  a(!layerHitsPoint(img, 60, 60, () => null), "outside the box is never a hit");
});

t("hidden layers are never picked", () => {
  a(!layerHitsPoint({ type: "shape", x: 0, y: 0, w: 50, h: 50, hidden: true }, 25, 25, () => null),
    "a hidden layer was hit");
});

/* ---------- wiring ---------- */

t("picking walks the stack top-down and skips hidden and locked layers", () => {
  a(/function pickLayerAt\(wx, wy\)/.test(poster), "no pickLayerAt");
  a(/for \(let i = doc\.layers\.length - 1; i >= 0; i--\)/.test(poster), "doesn't walk top-down");
  a(/if \(l\.hidden \|\| l\.locked\) continue;/.test(poster), "doesn't skip hidden/locked");
  a(/const picked = pickLayerAt\(w\.x, w\.y\);/.test(poster), "pointerdown doesn't use it");
});

t("the alpha map is cached per layer and never saved", () => {
  a(/function layerAlphaInfo\(l\)/.test(poster), "no alpha map builder");
  a(/if \(l\._hit && l\._hit\.src === src\)/.test(poster), "alpha map isn't cached");
  a(/TRANSIENT_KEYS = \[[^\]]*"_hit"\]/.test(poster), "_hit would be serialised into the document");
  a(/catch\(e\)\{ rec\.ready = false; \}/.test(poster), "a tainted canvas would make the layer unclickable");
});

t("a layer inside a group can be reordered among its siblings", () => {
  // BUG: any selection touching a group moved the whole group block, so the
  // only way to rearrange inside a group was to drag it in the tree.
  const m = poster.match(/function moveLayerIdx\(delta\)\{[\s\S]*?\n\}/);
  a(m, "no moveLayerIdx");
  a(/if \(primary\.grp && selIds\.size <= 1\)\{/.test(m[0]), "single-layer case isn't handled");
  a(/filter\(o=>o\.l\.grp===primary\.grp\)/.test(m[0]), "doesn't restrict to siblings in the same group");
  a(/moveGroupIdx\(rootGroupOf\(primary\.grp\), delta\)/.test(m[0]), "lost the whole-group path");
});

t("new and pasted layers land above the selected layer, in its group", () => {
  a(/function insertIndexForNew\(\)/.test(poster), "no insertion-point helper");
  a(/function insertLayers\(list\)/.test(poster), "no shared insert");
  a(/if \(anchor\.grp\) while \(at < doc\.layers\.length && doc\.layers\[at\]\.grp === anchor\.grp\) at\+\+;/.test(poster),
    "paste can be wedged into the middle of a group");
  a(/insertLayers\(clones\);/.test(poster), "paste doesn't use it");
  a(/insertLayers\(\[l\]\);/.test(poster), "new layers don't use it");
  a((poster.match(/insertLayers\(\[l\]\)/g) || []).length >= 2, "image import still pushes to the top");
});

t("pasting a group keeps its own structure", () => {
  a(/const grps = new Set\(list\.map\(l => l\.grp\)\.filter\(Boolean\)\);/.test(poster), "no grouping check");
  a(/if \(grp && grps\.size <= 1\) for \(const l of list\) l\.grp = grp;/.test(poster),
    "a pasted multi-group selection would be flattened into the anchor's group");
});

/* ---------- entering and leaving a group ---------- */

// GB is nested inside GA; GC is unrelated
const PARENTS = { GB: "GA" };

t("outside a group, a click addresses the whole group", () => {
  const p = groupClickPlan("GA", null, PARENTS);
  a(p.whole === true, "clicking a grouped layer should select the whole group");
  a(p.entered === null, "a plain click shouldn't enter anything");
});

t("inside a group, a click addresses the single layer", () => {
  const p = groupClickPlan("GA", "GA", PARENTS);
  a(p.whole === false, "inside the group, clicks should address one layer");
  a(p.entered === "GA", "we should still be inside");
});

t("a nested subgroup counts as inside its parent", () => {
  a(isInsideGroup("GB", "GA", PARENTS), "GB is inside GA");
  a(!isInsideGroup("GA", "GB", PARENTS), "GA is not inside GB");
  const p = groupClickPlan("GB", "GA", PARENTS);
  a(p.entered === "GA" && p.whole === false, "clicking a nested layer shouldn't kick you out");
});

t("clicking a layer OUTSIDE the group leaves it", () => {
  // THE BUG: only bare canvas reset the entered group, but on a real poster
  // "outside the group" is almost always another layer — a background, a photo
  // — so you stayed stuck inside until you happened to miss everything.
  const other = groupClickPlan("GC", "GA", PARENTS);
  a(other.entered === null, "clicking another group didn't leave the first one");
  a(other.whole === true, "and it should select that other group as a whole");
  const ungrouped = groupClickPlan(null, "GA", PARENTS);
  a(ungrouped.entered === null, "clicking an ungrouped layer didn't leave the group");
  a(ungrouped.whole === false, "an ungrouped layer has no group to select");
});

t("leaving and re-entering works — one click for the whole, two to go back in", () => {
  let entered = null;
  ({ entered } = groupClickPlan("GA", entered, PARENTS));            // click the group
  a(entered === null, "a single click shouldn't enter");
  entered = "GA";                                                    // double-click enters
  a(groupClickPlan("GA", entered, PARENTS).whole === false, "not inside after entering");
  ({ entered } = groupClickPlan("GC", entered, PARENTS));            // click away
  a(entered === null, "click away didn't leave");
  a(groupClickPlan("GA", entered, PARENTS).whole === true, "the group isn't whole again after leaving");
});

t("the click handler routes through the shared plan", () => {
  a(/const plan = l \? groupClickPlan\(l\.grp, enteredGroup, doc\.groupParent\) : null;/.test(poster),
    "pointerdown doesn't use groupClickPlan");
  a(/if \(plan\) enteredGroup = plan\.entered;/.test(poster), "the exit isn't applied");
  a(/const groupIds = \(plan\.whole && !e\.altKey\) \? siblingUnitIds\(l\) : \[l\.id\];/.test(poster),
    "selection scope doesn't follow the plan");
});

t("a group moves as one unit until you double-click into it", () => {
  a(/let enteredGroup = null;/.test(poster), "no entered-group state");
  a(/function insideEntered\(l\)/.test(poster), "no containment test");
  a(/const groupIds = \(plan\.whole && !e\.altKey\) \? siblingUnitIds\(l\) : \[l\.id\];/.test(poster),
    "clicking a grouped layer doesn't respect the entered group");
  a(/enteredGroup = l\.grp;/.test(poster), "double-click doesn't enter the group");
});

t("Escape steps out one level, and clicking away leaves the group", () => {
  a(/enteredGroup = doc\.groupParent\?\.\[enteredGroup\] \|\| null;/.test(poster),
    "Escape doesn't walk back up the group tree");
  a(/if \(!addKey\)\{ clearSel\(\); enteredGroup = null; \}/.test(poster), "clicking empty canvas stays inside the group");
});

t("double-clicking an image opens the image editor", () => {
  a(/if \(l\.type === "image" && layerImg\(l\)\)\{\s*\n\s*drag = null; e\.preventDefault\(\);[\s\S]{0,120}openImageEditor\(l\);/.test(poster),
    "double-click doesn't open the editor");
  // and the backstop handler agrees
  const back = poster.match(/stage\.addEventListener\("dblclick"[\s\S]*?\n\}\);/);
  a(back && /openImageEditor\(l\)/.test(back[0]), "the dblclick backstop still only does inline edit");
  a(back && /if \(l\.grp && !insideEntered\(l\)\)/.test(back[0]), "the backstop doesn't enter groups");
});

t("double-click order is: into the group, then into the object", () => {
  const m = poster.match(/function maybeInlineEdit\(l, e\)\{[\s\S]*?\n\}/);
  a(m, "no maybeInlineEdit");
  const body = m[0];
  const iGroup = body.indexOf("enteredGroup = l.grp");
  const iImage = body.indexOf("openImageEditor");
  const iText = body.indexOf("beginInlineEdit");
  a(iGroup > 0 && iImage > iGroup, "entering the group must come before opening the editor");
  a(iText > iImage, "inline text edit should be the last resort");
});

/* ---------- duplicating keeps a text layer readable ---------- */

const { isDefaultLayerName, layerLabel } =
  new Function(lift("isDefaultLayerName") + lift("layerLabel") +
    'const DEFAULT_LAYER_NAMES = { text:"Text", shape:"Shape", shape3d:"3D Shape", picon:"Icon", glyph:"Emoji", image:"Image" };' +
    "return { isDefaultLayerName, layerLabel };")();

t("the layers list shows a text layer's words, not its generic name", () => {
  a(layerLabel({ type:"text", name:"Text", text:"Bonjour le monde" }) === "Bonjour le monde",
    "the default name should give way to the actual words");
  a(layerLabel({ type:"text", name:"Heading", text:"TITRE" }) === "TITRE", "same for Heading");
  a(layerLabel({ type:"text", name:"Slogan", text:"Bonjour" }) === "Slogan",
    "a name the user chose must be respected");
});

t("auto-assigned names are recognised for every layer type", () => {
  for (const [type, name] of Object.entries(
      { text:"Text", shape:"Shape", shape3d:"3D Shape", picon:"Icon", glyph:"Emoji", image:"Image" }))
    a(isDefaultLayerName({ type, name }), `${type}'s default name isn't recognised`);
  a(isDefaultLayerName({ type:"text" }), "a missing name is a default");
  a(isDefaultLayerName({ type:"text", name:"Heading" }), "Heading is a default for text");
  a(!isDefaultLayerName({ type:"text", name:"Text copy" }), "\"Text copy\" is not the default name");
  a(!isDefaultLayerName({ type:"shape", name:"Logo" }), "a real name isn't a default");
});

t("duplicating a text layer doesn't hide its words behind \"Text copy\"", () => {
  // THE BUG: duplication appended " copy" to EVERY name. "Text" became
  // "Text copy", which no longer matched the default, so the list treated it as
  // a user-chosen name and stopped showing the words in the layer.
  const dup = poster.match(/const clones = cs\.map\(l=>\{[\s\S]*?\n/);
  a(dup && /if \(!isDefaultLayerName\(n\)\) n\.name \+= " copy";/.test(poster),
    "duplicateSel still stamps \" copy\" onto auto-names");
  a(/if \(typeof c\.name === "string" && !isDefaultLayerName\(c\)\) c\.name \+= " copy";/.test(poster),
    "copyLayer still stamps \" copy\" onto auto-names");
  // a duplicated default-named text layer still resolves to its words
  a(layerLabel({ type:"text", name:"Text", text:"Bonjour" }) === "Bonjour", "regression");
});

t("repeated duplication doesn't pile up \"copy copy copy\"", () => {
  a(isDefaultLayerName({ type:"shape", name:"Shape" }), "precondition");
  // the guard means an untouched shape keeps the name "Shape" however many
  // times it's duplicated
  a(!/n\.name\+=" copy"/.test(poster.replace(/if \(!isDefaultLayerName\(n\)\) n\.name \+= " copy";/, "")),
    "an unguarded name append is still present");
});

/* ---------- bidirectional text ---------- */

t("text layers let the browser resolve direction from the content", () => {
  // Without dir="auto" every layer is forced left-to-right, so an Arabic line's
  // punctuation, digits and any embedded French words land on the wrong side.
  const hits = poster.match(/<div class="txt" dir="auto"/g) || [];
  a(hits.length >= 2, `only ${hits.length} of the text render paths set dir="auto"`);
});

t("the text inputs in the properties panel follow the same rule", () => {
  a(/<textarea class="ftext" dir="auto" data-p="text"/.test(poster), "the text box is forced LTR");
  a(/<input class="ftext" dir="auto" data-p="text"/.test(poster), "the shape label input is forced LTR");
});

/* ---------- moving a layer in and out of a group ---------- */

// lift the group-membership helpers with a fake document
function groupSandbox(doc) {
  return new Function("doc", "layerById", "pushHistory", "renderAll", "save", "toast",
    "selectOnly", "groupName", "selectedLayers", "let enteredGroup=null; let selIds=new Set(); let selId=null;" +
    lift("gcEmptyGroups") + lift("reparentDraggedLayer") + lift("leaveGroupSel") +
    "return { gcEmptyGroups, reparentDraggedLayer, leaveGroupSel, doc, sel:()=>[...selIds] };")(
      doc, id => doc.layers.find(l => l.id === id), () => {}, () => {}, () => {}, () => {},
      () => {}, g => g, () => doc.layers.filter(l => doc._sel.includes(l.id)));
}
const mkDoc = () => ({
  layers: [{ id:"bg" }, { id:"a", grp:"G1" }, { id:"b", grp:"G1" }, { id:"c", grp:"G1" }, { id:"z" }],
  groupNames: { G1:"Logo" }, groupOpen: { G1:true }, groupParent: {},
  _sel: [],
});

t("dropping a grouped layer onto a loose one takes it OUT of the group", () => {
  // THE BUG: the drop handler reordered doc.layers but never touched l.grp, so
  // dragging a layer out of a group only moved it in the stack — it stayed a
  // member, and ungrouping everything was the only way out.
  const doc = mkDoc(), S = groupSandbox(doc);
  const l = doc.layers.find(x => x.id === "b");
  a(S.reparentDraggedLayer(l, doc.layers.find(x => x.id === "z"), undefined) === true, "no change reported");
  a(!l.grp, "the layer is still in the group");
});

t("dropping onto a grouped layer takes it IN", () => {
  const doc = mkDoc(), S = groupSandbox(doc);
  const l = doc.layers.find(x => x.id === "z");
  a(S.reparentDraggedLayer(l, doc.layers.find(x => x.id === "a"), undefined) === true, "no change reported");
  a(l.grp === "G1", "the layer didn't join the group");
});

t("dropping on a group header joins that group, whatever the anchor row is", () => {
  const doc = mkDoc(), S = groupSandbox(doc);
  const l = doc.layers.find(x => x.id === "z");
  S.reparentDraggedLayer(l, doc.layers.find(x => x.id === "bg"), "G1");   // header wins
  a(l.grp === "G1", "the group header didn't take precedence");
});

t("a drop that changes nothing reports no change", () => {
  const doc = mkDoc(), S = groupSandbox(doc);
  const l = doc.layers.find(x => x.id === "b");
  a(S.reparentDraggedLayer(l, doc.layers.find(x => x.id === "a"), undefined) === false,
    "a same-group move shouldn't count as a reparent");
  a(l.grp === "G1", "membership changed when it shouldn't have");
});

t("emptying a group cleans up its name, state and parent entry", () => {
  const doc = mkDoc(), S = groupSandbox(doc);
  for (const l of doc.layers) if (l.grp === "G1") delete l.grp;
  S.gcEmptyGroups();
  a(!doc.groupNames.G1, "an empty group's name lingered");
  a(!doc.groupOpen.G1, "an empty group's open state lingered");
});

t("a group that still has members is never collected", () => {
  const doc = mkDoc(), S = groupSandbox(doc);
  delete doc.layers.find(x => x.id === "b").grp;
  S.gcEmptyGroups();
  a(doc.groupNames.G1 === "Logo", "a live group was collected");
});

t("a parent group survives while a child group still holds layers", () => {
  const doc = {
    layers: [{ id:"a", grp:"CHILD" }],
    groupNames: { PARENT:"Outer", CHILD:"Inner" }, groupOpen: {}, groupParent: { CHILD:"PARENT" }, _sel: [],
  };
  groupSandbox(doc).gcEmptyGroups();
  a(doc.groupNames.CHILD === "Inner", "the child group was collected");
  a(doc.groupNames.PARENT === "Outer", "the parent was collected even though a descendant is populated");
});

t("Remove from group lifts only the selected layer, leaving the group intact", () => {
  const doc = mkDoc();
  doc._sel = ["b"];
  const S = groupSandbox(doc);
  S.leaveGroupSel();
  a(!doc.layers.find(x => x.id === "b").grp, "the layer is still grouped");
  a(doc.layers.find(x => x.id === "a").grp === "G1", "it took the other layers out with it");
  a(doc.groupNames.G1 === "Logo", "the group was dissolved");
  a(doc.layers[doc.layers.length - 1].id === "b", "the layer wasn't lifted clear of the group's block");
});

t("Remove from group keeps the group contiguous", () => {
  const doc = mkDoc();
  doc._sel = ["a"];                      // the FIRST member of the block
  groupSandbox(doc).leaveGroupSel();
  const idx = doc.layers.map((l, i) => l.grp === "G1" ? i : -1).filter(i => i >= 0);
  a(idx.every((v, i) => i === 0 || v === idx[i - 1] + 1), `group split apart: ${idx.join(",")}`);
});

t("the drop handler and the menu both route through the shared helpers", () => {
  a(/const moved = reparentDraggedLayer\(l, anchor, targetRow\.dataset\.lgroup \|\| undefined\);/.test(poster),
    "the drop handler doesn't reparent");
  a(/if \(moved\) gcEmptyGroups\(\);/.test(poster), "empty groups aren't collected after a drop");
  a(/data-cx="leavegroup"/.test(poster) && /case "leavegroup": leaveGroupSel\(\); break;/.test(poster),
    "no menu route out of a group");
});

t("dropping on empty space below the list pulls the layer out", () => {
  a(/Dropped on the empty space below the list/.test(poster), "empty-space drop isn't handled");
  a(/delete l\.grp;\s*\n\s*doc\.layers\.push\(l\);/.test(poster), "it doesn't leave the group");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

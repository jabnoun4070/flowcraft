/* Regression tests for the Poster bugs reported 23 July 2026:
     1. added fonts don't apply on the canvas
     2. can't double-click a shape to type in it
     3. layers "stick together" after a Pro import
     4. text loses its style when sent from Pro
     5. (found in audit) a remote render eats in-progress typing
   Where possible the real shipped source is extracted and executed, so these
   fail if someone edits the implementation out from under them. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = x => readFileSync(new URL(`../${x}`, import.meta.url), "utf8");

const poster = read("flowcraft-poster.html");
const pro    = read("flowcraft-pro.html");

/* ============ 1. font escaping ============ */

// The esc() helper as shipped in poster.
const esc = t => String(t ?? "")
  .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
  .replace(/"/g,"&quot;").replace(/'/g,"&#39;");

// Minimal HTML attribute reader: returns the raw style="..." value.
const styleAttrOf = html => (html.match(/style="([^"]*)"/) || [])[1] ?? "";

t("custom font stack no longer truncates the style attribute", () => {
  const font = `"My Font", sans-serif`;                 // what FCFonts produces
  const good = `<div class="txt" style="font-family:${esc(font)};font-size:34px;color:#333">x</div>`;
  const st = styleAttrOf(good);
  a(st.includes("font-size:34px"), "size survived: " + st);
  a(st.includes("color:#333"), "colour survived: " + st);
});

t("the OLD unescaped form really did truncate (guards the diagnosis)", () => {
  const font = `"My Font", sans-serif`;
  const bad = `<div class="txt" style="font-family:${font};font-size:34px;color:#333">x</div>`;
  const st = styleAttrOf(bad);
  a(!st.includes("font-size"), "old form should lose everything after the quote, got: " + st);
});

t("built-in single-quoted stacks were always safe", () => {
  const st = styleAttrOf(`<div style="font-family:${esc("'Trebuchet MS', sans-serif")};font-size:20px">x</div>`);
  a(st.includes("font-size:20px"), st);
});

t("poster escapes the font in the text layer style", () => {
  a(/font-family:\$\{esc\(l\.font\)\}/.test(poster), "text layer style still interpolates l.font raw");
});

t("poster escapes the font in template previews", () => {
  a(!/font-family:\$\{l\.font\}/.test(poster), "an unescaped l.font interpolation remains");
});

/* ============ 2. shape labels + double-click ============ */

t("shapes render an editable label overlay", () => {
  a(/function shapeLabelHTML/.test(poster), "no shapeLabelHTML helper");
  a(/\$\{shapeLabelHTML\(l\)\}/.test(poster), "shape branch does not emit the label");
});

t("double-click accepts shapes, not only text layers", () => {
  a(!/if \(!l \|\| l\.locked \|\| l\.type!=="text"\) return;/.test(poster),
    "dblclick still early-returns on every non-text layer");
  a(/l\.type === "shape"/.test(poster), "dblclick does not mention shape layers");
});

t("line and multi shapes stay non-editable", () => {
  // The rule moved out of the dblclick handler into canInlineEdit(), which is
  // now shared by the pointerdown detection and the dblclick backstop.
  const i = poster.indexOf("function canInlineEdit");
  a(i > -1, "canInlineEdit not found");
  const body = poster.slice(i, i + 400);
  a(/kind !== "line"/.test(body), "a line has no interior but is editable");
  a(/kind !== "multi"/.test(body), "flattened Pro markup should not be editable");
});

t("label overlay stays click-through until edited", () => {
  const i = poster.indexOf("function shapeLabelHTML");
  const body = poster.slice(i, i + 1400);
  a(/pointer-events:\$\{editing \? "auto" : "none"\}/.test(body),
    "overlay would swallow drags on the shape");
});

t("shape label props are treated as numbers", () => {
  for (const k of ["tSize","tWeight","tPad","tLineHeight"])
    a(new RegExp(`"${k}"`).test(poster), k + " missing from the numeric prop list");
});

/* ============ 3. duplicate layer ids ============ */

// Extract and run the real normalizeDocIds from the shipped file.
const src = (poster.match(/function normalizeDocIds\(d\)\{[\s\S]*?\n\}/) || [])[0];
if (!src) throw new Error("normalizeDocIds not found in flowcraft-poster.html");
const normalizeDocIds = new Function(src + "; return normalizeDocIds;")();

t("nextId clears the highest id even when ids have gaps", () => {
  const d = normalizeDocIds({ layers:[{id:"L1"},{id:"L7"},{id:"L9"}] });
  a(d.nextId === 10, "expected 10, got " + d.nextId);   // old code gave 4
});

t("a document with no nextId no longer mints LNaN", () => {
  const d = normalizeDocIds({ layers:[{id:"L1"},{id:"L2"}] });
  let doc = d; const nid = () => "L" + (doc.nextId++);
  const made = [nid(), nid(), nid()];
  a(made.every(x => /^L\d+$/.test(x)), "got " + made.join(","));
  a(new Set(made).size === 3, "ids not unique: " + made.join(","));
});

t("group ids share the counter and are accounted for", () => {
  const d = normalizeDocIds({ layers:[{id:"L2", grp:"G14"}], groupNames:{ G14:"Group 1" } });
  a(d.nextId === 15, "expected 15, got " + d.nextId);
});

t("an already-correct nextId is never lowered", () => {
  a(normalizeDocIds({ nextId:99, layers:[{id:"L2"}] }).nextId === 99);
});

t("the reported scenario: Pro import then a new shape stay distinct", () => {
  // Layer minted against the pre-load document...
  let doc = { nextId:1, layers:[] };
  const nid = () => "L" + (doc.nextId++);
  const imported = { id:nid(), name:"From Pro" };
  // ...cloud load replaces the document wholesale...
  doc = normalizeDocIds({ nextId:1, canvas:{}, layers:[] });
  // ...fcApplyPendingImport re-mints on clash, then re-normalises after push.
  if (doc.layers.some(l => l.id === imported.id)) imported.id = nid();
  doc.layers.push(imported);
  normalizeDocIds(doc);
  const shape = { id:nid(), name:"Rect" };
  doc.layers.push(shape);
  a(imported.id !== shape.id, "import and new shape share id " + shape.id);
  const ids = doc.layers.map(l => l.id);
  a(ids.length === new Set(ids).size, "duplicate ids: " + ids.join(","));
});

t("an imported id above the counter cannot be reached later", () => {
  let doc = normalizeDocIds({ nextId:1, layers:[{id:"L1"},{id:"L2"},{id:"L3"}] });
  const imported = { id:"L50" };
  if (doc.layers.some(l => l.id === imported.id)) imported.id = "L" + (doc.nextId++);
  doc.layers.push(imported);
  normalizeDocIds(doc);                       // must jump past L50
  const nid = () => "L" + (doc.nextId++);
  const next = Array.from({length:60}, nid);
  a(!next.includes("L50"), "counter walked back into the imported id");
});

t("import applies once, by identity not by id", () => {
  const i = poster.indexOf("window.fcApplyPendingImport");
  const body = poster.slice(i, i + 1200);
  a(/doc\.layers\.includes\(layer\)/.test(body), "still de-duplicates by id, which drops the import");
});

t("every document entry point normalises", () => {
  a(/set:v=>\{ doc = normalizeDocIds\(v\); \}/.test(poster), "cloud load path not normalised");
  a(/doc=normalizeDocIds\(d\)/.test(poster), "JSON open path not normalised");
  a(!/doc\.nextId=doc\.layers\.length\+1/.test(poster), "unsafe length+1 recompute remains");
});

/* ============ 4. fonts survive the Pro handoff ============ */

t("Pro embeds font-face rules before rasterising", () => {
  a(/function proEmbeddedFontCSS/.test(pro), "no font embedding helper in Pro");
  const i = pro.indexOf("async function selectionToPNGDataURL");
  const body = pro.slice(i, i + 1200);
  a(/proEmbeddedFontCSS\(\)/.test(body), "handoff does not embed fonts");
  a(/document\.fonts\.ready/.test(body), "handoff does not wait for fonts to load");
});

t("Poster's own export embeds fonts too", () => {
  const i = poster.indexOf("function exportHTML()");
  const body = poster.slice(i, i + 1200);
  a(/fcEmbeddedFontCSS/.test(body), "exportHTML does not inline @font-face");
});

t("font collection covers shape labels", () => {
  const i = poster.indexOf("function fcEmbeddedFontCSS");
  const body = poster.slice(i, i + 900);
  a(/l\.tFont/.test(body), "shape label fonts would not be embedded");
});

/* ============ 5. re-render must not eat in-progress typing ============ */

t("renderCanvas flushes an in-progress edit first", () => {
  const i = poster.indexOf("function renderCanvas()");
  const body = poster.slice(i, i + 400);
  a(/commitInlineEdit\(\)/.test(body), "renderCanvas can still destroy live text");
});

t("commit tolerates the setup window before the node exists", () => {
  const i = poster.indexOf("function commitInlineEdit");
  const body = poster.slice(i, i + 800);
  a(/if \(!host\) return false;/.test(body), "would clear editingLayer before the label is painted");
});


/* ============ 2b. double-click actually fires (pointerdown detection) ============ */

// The real click-pairing logic, extracted and executed.
const dcSrc = [
  (poster.match(/function canInlineEdit\(l\)\{[\s\S]*?\n\}/) || [])[0],
  (poster.match(/let lastLayerClick = \{[^\n]*\n/) || [])[0],
  (poster.match(/function maybeInlineEdit\(l, e\)\{[\s\S]*?\n\}/) || [])[0],
].join("\n");
a(dcSrc.trim().length > 0, "double-click detection helpers not found");
let began = [];
let drag = null;
let editors = [], entered = [];
const dc = new Function("beginInlineEdit", "openImageEditor", "layerImg", "insideEntered",
  "selectOnly", "renderAll", "toast", "noteEnter",
  "let enteredGroup=null;\n" + dcSrc +
  "; return { go:maybeInlineEdit, reset:()=>{ lastLayerClick={id:null,t:0}; enteredGroup=null; } };"
)(l => { began.push(l.id); return true; },
  l => editors.push(l.id),
  l => l.img || null,
  () => false,
  () => {}, () => {}, () => {}, g => entered.push(g));
const hit = (l, over={}) => dc.go(l, { button:0, preventDefault(){}, ...over });
const RECT = { id:"L1", type:"shape", kind:"rect" };

t("a single click does not start editing", () => {
  began = []; dc.reset();
  hit(RECT);
  a(began.length === 0, "editing started on one click");
});

t("two quick clicks on a shape start editing", () => {
  began = []; dc.reset();
  hit(RECT); hit(RECT);
  a(began.length === 1, "double-click did not start editing");
});

t("text layers still open on double-click", () => {
  began = []; dc.reset();
  const T = { id:"L4", type:"text" };
  hit(T); hit(T);
  a(began.length === 1, "text layer no longer editable");
});

t("lines, Pro markup and locked layers stay non-editable", () => {
  for (const l of [{id:"a",type:"shape",kind:"line"},
                   {id:"b",type:"shape",kind:"multi"},
                   {id:"c",type:"image"},          // an image with no bitmap yet
                   {id:"d",type:"shape",kind:"rect",locked:true}]) {
    began = []; editors = []; dc.reset();
    hit(l); hit(l);
    a(began.length === 0, l.id + " should not be inline-editable");
  }
});

t("double-clicking an image opens the image editor", () => {
  began = []; editors = []; dc.reset();
  const IMG = { id:"P1", type:"image", img:"data:," };
  hit(IMG);
  a(editors.length === 0, "one click shouldn't open the editor");
  hit(IMG);
  a(editors.length === 1, "double-click didn't open the image editor");
  a(began.length === 0, "an image must not fall through to inline text editing");
});

t("clicks on two different layers never pair", () => {
  began = []; dc.reset();
  hit(RECT); hit({ id:"L9", type:"shape", kind:"rect" }); hit(RECT);
  a(began.length === 0, "unrelated clicks paired into a double-click");
});

t("modified clicks are ignored", () => {
  for (const mod of [{shiftKey:true}, {altKey:true}, {ctrlKey:true}, {metaKey:true}, {button:2}]) {
    began = []; dc.reset();
    hit(RECT, mod); hit(RECT, mod);
    a(began.length === 0, "modified click started editing: " + JSON.stringify(mod));
  }
});

t("a slow click pair is not a double-click", () => {
  const real = Date.now;
  let clock = 1000;
  Date.now = () => clock;
  try {
    began = []; dc.reset();
    hit(RECT); clock += 900; hit(RECT);
    a(began.length === 0, "900ms apart counted as a double-click");
    began = []; dc.reset();
    hit(RECT); clock += 200; hit(RECT);
    a(began.length === 1, "200ms apart should count");
  } finally { Date.now = real; }
});

t("detection is wired into pointerdown, not left to the dblclick event", () => {
  a(/if \(maybeInlineEdit\(l, e\)\) return;/.test(poster),
    "pointerdown does not check for a double-click");
});

t("starting an edit does not repaint when the node already exists", () => {
  const i = poster.indexOf("function beginInlineEdit");
  const body = poster.slice(i, i + 900);
  a(/needsPaint/.test(body), "no guard on the repaint");
  a(/if \(needsPaint\) renderCanvas\(\)/.test(body),
    "unconditional repaint would commit-and-clear the edit being started");
});

t("the dblclick backstop no-ops once editing has begun", () => {
  const i = poster.indexOf('stage.addEventListener("dblclick"');
  const body = poster.slice(i, i + 600);
  a(/if \(editingLayer\) return;/.test(body), "backstop could double-fire");
});


/* ============ multi (Pro group) fill/stroke controls ============ */

t("multi layers do not show the dead Fill/Stroke controls", () => {
  // The non-multi shape UI (fill, stroke, corners, label) is now inside an
  // `else` branch so it never renders for a baked Pro group.
  const i = poster.indexOf('if (l.kind==="multi"){');
  a(i > -1, "no multi branch in the shape inspector");
  const branch = poster.slice(i, i + 1400);
  a(/data-multi-tint/.test(branch), "no recolour control offered");
  a(/change it in Pro/.test(branch), "no guidance to edit in Pro");
});

t("multi shapes get a recolour tint that actually renders", () => {
  a(/function tintMarkup/.test(poster), "no tintMarkup helper");
  const i = poster.indexOf('if (l.kind==="multi" && l.svg){');
  const body = poster.slice(i, i + 600);
  a(/l\.multiTint \? tintMarkup/.test(body), "render path ignores the tint");
});

// Execute the real recolour logic.
const tintSrc = [
  (poster.match(/function isNearBlack\(hex\)\{[\s\S]*?\n\}/) || [])[0],
  (poster.match(/function tintMarkup\(svg, tint\)\{[\s\S]*?\n\}/) || [])[0],
].join("\n");
const { tintMarkup, isNearBlack } = new Function(tintSrc + "; return { tintMarkup, isNearBlack };")();

t("tint recolours shape fills and strokes", () => {
  const out = tintMarkup('<rect fill="#FFFFFF" stroke="#3B4252"/>', "#E5484D");
  a(out.includes('fill="#E5484D"'), "fill not tinted");
  a(out.includes('stroke="#E5484D"'), "stroke not tinted");
  a(!out.includes("#FFFFFF") && !out.includes("#3B4252"), "originals survived");
});

t("tint leaves the text label's dark ink alone", () => {
  const out = tintMarkup('<text fill="#171A21"><tspan>x</tspan></text>', "#E5484D");
  a(out.includes('fill="#171A21"'), "label ink got tinted — caption would vanish");
});

t("tint leaves fill=none and url() references untouched", () => {
  const out = tintMarkup('<rect fill="none" stroke="url(#g1)"/>', "#00F");
  a(out.includes('fill="none"'), "none was overwritten");
  a(out.includes("url(#g1)"), "gradient ref was overwritten");
});

t("isNearBlack classifies ink vs colour", () => {
  a(isNearBlack("#171A21") === true, "near-black not detected");
  a(isNearBlack("#FFFFFF") === false && isNearBlack("#3D6BFF") === false, "colour misread as ink");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

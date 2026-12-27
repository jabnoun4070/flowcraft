/* Create Outlines (Ctrl+Shift+O) — turn a label into a real path.
 *
 * Blend refuses text because there is no outline to interpolate; this removes
 * the reason. It is a TRACE of the rendered glyphs, not the font's own outlines
 * — see the comment on textRasterMask for why (no third-party font parser, and
 * these pages must work from file://).
 *
 * The canvas work can't run here, so it is split from the geometry on purpose:
 * `traceMaskToRings` takes a mask and does all the coordinate work, which is
 * where the bugs would be — rotation, flips, supersample scaling, placement.
 * Those are what this file tests, with masks it builds itself. What it CANNOT
 * cover is whether the glyphs land on the same pixels as the live text; that
 * needs eyes on a browser.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const require = createRequire(import.meta.url);
require("../flowcraft-vectorize.js");
const V = globalThis.FCVectorize;
a(V && V.contours, "FCVectorize didn't load");

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const geom = new Function("FCVectorize", [
  grab("traceMaskToRings"), grab("textTraceScale"),
  "return { traceMaskToRings, textTraceScale };",
].join("\n"))(V);

/* A solid rectangle of ink in a mask, in MASK pixels. */
function inkRect(W, H, x0, y0, w, h) {
  const mask = new Uint8Array(W * H);
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++)
    if (x >= 0 && y >= 0 && x < W && y < H) mask[y * W + x] = 1;
  return mask;
}
const bbox = rings => {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rings) for (const q of r) {
    x1 = Math.min(x1, q[0]); y1 = Math.min(y1, q[1]);
    x2 = Math.max(x2, q[0]); y2 = Math.max(y2, q[1]);
  }
  return { x1, y1, x2, y2 };
};

/* ---------- the mask survives tracing ---------- */

t("a block of ink comes back as one ring", () => {
  const scale = 4, s = { x: 0, y: 0, w: 100, h: 60, rot: 0 };
  const mask = inkRect(400, 240, 40, 40, 200, 100);
  const rings = geom.traceMaskToRings(mask, 400, 240, s, scale);
  a(rings.length === 1, `expected 1 ring, got ${rings.length}`);
});

t("ink is placed back at the right world coordinates and size", () => {
  // 200x100 mask pixels at 4x = a 50x25 world rectangle, starting 10,10 into a
  // shape that itself sits at 300,200.
  const scale = 4, s = { x: 300, y: 200, w: 100, h: 60, rot: 0 };
  const rings = geom.traceMaskToRings(inkRect(400, 240, 40, 40, 200, 100), 400, 240, s, scale);
  const b = bbox(rings);
  a(Math.abs(b.x1 - 310) < 1.5, `left edge at ${b.x1.toFixed(2)}, expected ~310`);
  a(Math.abs(b.y1 - 210) < 1.5, `top edge at ${b.y1.toFixed(2)}, expected ~210`);
  a(Math.abs((b.x2 - b.x1) - 50) < 1.5, `width ${(b.x2-b.x1).toFixed(2)}, expected ~50`);
  a(Math.abs((b.y2 - b.y1) - 25) < 1.5, `height ${(b.y2-b.y1).toFixed(2)}, expected ~25`);
});

t("the supersample factor is divided out, whatever it is", () => {
  // Same world geometry traced at 2x, 5x and 10x must land in the same place.
  const s = { x: 0, y: 0, w: 100, h: 60, rot: 0 };
  const boxes = [2, 5, 10].map(scale => {
    const W = 100 * scale, H = 60 * scale;
    return bbox(geom.traceMaskToRings(inkRect(W, H, 20*scale, 10*scale, 40*scale, 20*scale), W, H, s, scale));
  });
  for (const b of boxes) {
    a(Math.abs(b.x1 - 20) < 1.5, `left edge ${b.x1.toFixed(2)}, expected ~20 at every scale`);
    a(Math.abs((b.x2 - b.x1) - 40) < 1.5, `width ${(b.x2-b.x1).toFixed(2)}, expected ~40`);
  }
});

t("a counter — the hole in an 'o' — comes back as its own ring", () => {
  const scale = 4, s = { x: 0, y: 0, w: 100, h: 100, rot: 0 };
  const W = 400, H = 400;
  const mask = inkRect(W, H, 80, 80, 240, 240);
  for (let y = 140; y < 260; y++) for (let x = 140; x < 260; x++) mask[y*W + x] = 0;   // punch it
  const rings = geom.traceMaskToRings(mask, W, H, s, scale);
  a(rings.length === 2, `expected an outer ring and a counter, got ${rings.length}`);
  const areaOf = r => Math.abs(r.reduce((acc, q, i) => {
    const n = r[(i+1) % r.length]; return acc + (q[0]*n[1] - n[0]*q[1]); }, 0) / 2);
  const areas = rings.map(areaOf).sort((x, y) => y - x);
  a(areas[0] > areas[1] * 2, `the two rings are ${areas.map(v=>v.toFixed(0))} — one should enclose the other`);
});

/* ---------- rotation and flips ---------- */

t("a rotated shape's outlines are rotated with it", () => {
  // 90° about the box centre: a block on the LEFT should come back at the TOP.
  const scale = 4, W = 400, H = 400;
  const mask = inkRect(W, H, 20, 160, 80, 80);                    // left-middle
  const flat = bbox(geom.traceMaskToRings(mask, W, H, { x:0, y:0, w:100, h:100, rot:0 }, scale));
  const spun = bbox(geom.traceMaskToRings(mask, W, H, { x:0, y:0, w:100, h:100, rot:90 }, scale));
  a(flat.x1 < 10 && flat.y1 > 35, `the flat case isn't where expected: ${JSON.stringify(flat)}`);
  a(spun.y1 < 10, `after a 90° turn the ink should be near the top, got y1=${spun.y1.toFixed(1)}`);
  a(spun.x1 > 35, `after a 90° turn the ink should be off the left edge, got x1=${spun.x1.toFixed(1)}`);
});

t("rotation happens about the box centre, so the outline can't drift off", () => {
  const scale = 4, W = 400, H = 400;
  const mask = inkRect(W, H, 180, 180, 40, 40);                    // dead centre
  for (const rot of [0, 30, 90, 180, 270]) {
    const b = bbox(geom.traceMaskToRings(mask, W, H, { x:0, y:0, w:100, h:100, rot }, scale));
    const cx = (b.x1 + b.x2)/2, cy = (b.y1 + b.y2)/2;
    a(Math.abs(cx - 50) < 1.5 && Math.abs(cy - 50) < 1.5,
      `rot=${rot}: centred ink moved to ${cx.toFixed(1)},${cy.toFixed(1)} instead of 50,50`);
  }
});

t("flipH and flipV are baked in, as the renderer applies them", () => {
  // The flip is a render-time transform the trace knows nothing about, so it has
  // to be applied by hand or an outlined mirrored label comes out unmirrored.
  const scale = 4, W = 400, H = 400;
  const mask = inkRect(W, H, 20, 20, 80, 40);                     // top-left corner
  const plain = bbox(geom.traceMaskToRings(mask, W, H, { x:0, y:0, w:100, h:100, rot:0 }, scale));
  const flipH = bbox(geom.traceMaskToRings(mask, W, H, { x:0, y:0, w:100, h:100, rot:0, flipH:true }, scale));
  const flipV = bbox(geom.traceMaskToRings(mask, W, H, { x:0, y:0, w:100, h:100, rot:0, flipV:true }, scale));
  a(plain.x1 < 10, `plain ink should hug the left, got ${plain.x1.toFixed(1)}`);
  a(flipH.x2 > 90, `flipH should push it to the right edge, got x2=${flipH.x2.toFixed(1)}`);
  a(Math.abs(flipH.y1 - plain.y1) < 1.5, "flipH moved it vertically too");
  a(flipV.y2 > 90, `flipV should push it to the bottom, got y2=${flipV.y2.toFixed(1)}`);
  a(Math.abs(flipV.x1 - plain.x1) < 1.5, "flipV moved it horizontally too");
});

/* ---------- the supersample factor ---------- */

t("small text gets magnified more than large text", () => {
  // The whole reason the factor is driven by font SIZE and not by the box: a 9px
  // label needs the same glyph magnification whatever it's sitting in.
  const at = fontSize => geom.textTraceScale({ w: 200, h: 100, fontSize });
  a(at(9) > at(48), `9px got ${at(9)}x and 48px got ${at(48)}x — smaller text needs MORE`);
  a(at(9) >= 8, `a 9px font only got ${at(9)}x, which won't trace cleanly`);
  a(at(9) * 9 >= 90, `9px x ${at(9)} = ${(at(9)*9).toFixed(0)}px rasterised, too small to trace`);
  a(at(200) >= 2, `a huge font got ${at(200)}x — never go below 2x or the trace is blocky`);
});

t("the factor is capped, and never drops below 1x", () => {
  /* The first version of the cap multiplied by 0.8 while `scale > 1`, so on a
     3000x2000 box it exited at 0.82 — BOTH downsampling (an 8px font traced at
     6.5px, which is garbage) and still over the cap. Solved directly now, and
     floored at 1: downsampling to trace is never the right answer. */
  for (const region of [{ w:3000, h:2000 }, { w:8000, h:6000 }, { w:200, h:80 }]){
    const scale = geom.textTraceScale({ w: region.w, h: region.h, fontSize: 8 }, region);
    a(region.w * scale * region.h * scale <= 4e6 * 1.001,
      `${(region.w*scale*region.h*scale/1e6).toFixed(1)}MP at ${scale.toFixed(2)}x — over the cap`);
    // Below 1x is only acceptable when the text region alone busts the budget,
    // and then the glyphs are hundreds of pixels tall anyway.
    if (region.w * region.h <= 4e6)
      a(scale >= 1, `${JSON.stringify(region)} fits the budget but gave ${scale.toFixed(2)}x`);
  }
});

t("the raster is cropped to the TEXT, not to the shape, so a big box stays cheap", () => {
  /* A label in a 3000x2000 frame needs a canvas the size of the LABEL. Sizing it
     to the frame is what forced the cap to bite in the first place. */
  const src = grab("textLocalBounds");
  a(/measureCtx\.measureText/.test(src), "the text width isn't measured, so the crop can't be tight");
  a(/tAlign === "left"/.test(src) && /tAlign === "right"/.test(src),
    "the crop ignores alignment, so left- or right-aligned text would be cut off");
  a(/pad/.test(src), "no padding — descenders and accents would be clipped");
  a(/textRasterMask\(s, scale\)/.test(pro), "the mask isn't built from the cropped region");
  a(/traceMaskToRings\(r\.mask, r\.W, r\.H, s, scale, r\.ox, r\.oy\)/.test(pro),
    "the crop origin isn't passed back to the tracer, so the outline lands in the wrong place");
});

t("the mask origin is added back, or a cropped trace lands at the wrong spot", () => {
  // ox/oy is the crop's offset inside the shape. Dropping it would put every
  // outlined label up near the box's top-left corner.
  const scale = 4, W = 200, H = 80;
  const mask = inkRect(W, H, 0, 0, W, H);
  const s = { x: 0, y: 0, w: 400, h: 300, rot: 0 };
  const atOrigin = bbox(geom.traceMaskToRings(mask, W, H, s, scale));
  const offset  = bbox(geom.traceMaskToRings(mask, W, H, s, scale, 120, 90));
  a(Math.abs(offset.x1 - atOrigin.x1 - 120) < 1.5,
    `the 120px x-offset didn't move the outline (${atOrigin.x1.toFixed(1)} -> ${offset.x1.toFixed(1)})`);
  a(Math.abs(offset.y1 - atOrigin.y1 - 90) < 1.5, "the y-offset was dropped");
});

t("a box with no size doesn't produce a zero or negative factor", () => {
  for (const s of [{ w:0, h:0, fontSize:0 }, { w:1, h:1, fontSize:1 }, { w:10, h:10 }])
    a(geom.textTraceScale(s) >= 2, `${JSON.stringify(s)} gave ${geom.textTraceScale(s)}`);
  a(geom.textTraceScale({ w:100, h:50, fontSize:12 }, { w:0, h:0 }) >= 2, "a zero region gave a bad factor");
});

/* ---------- the command ---------- */

function app() {
  const src = [
    grab("outlineText"), grab("ringsToPathShape", "mergeStraddledCorners"), grab("refitPathBox"), grab("pathLocalBBox"), grab("segCtrls"), grab("cubicAt"), grab("mergeStraddledCorners"), grab("openEndHandles"), grab("rdp"),
    "let sel = new Set(), selConn = null, pathEditId = null, history = 0, toasts = [];",
    "let textOutOpts = { split: false, group: true };",
    grab("groupRingsIntoIslands"),
    /* `groupNames()` — outlineText names the letter group through it now. This
       harness's state was already the real shape (no seeded `groupNames:{}`),
       which is why the naming defect showed here as an absent function rather
       than as a quietly skipped write. */
    grab("groupNames"),
    "let state = { shapes: [], nextId: 100 };",
    // rot:999 deliberately. ringsToPathShape doesn't zero it, so if outlineText
    // stops doing so this shows up instead of hiding behind a helpful stub.
    "function makeShape(def, x, y){ return { id:state.nextId++, type:def.t, x:Math.round(x-def.w/2), y:Math.round(y-def.h/2), w:def.w, h:def.h, rot:999, subpaths:[] }; }",
    "function pushHistory(){ history++; }",
    "function renderAll(){}",
    "function toast(m){ toasts.push(m); }",
    // A stub trace: one square ring per shape, so the command's bookkeeping is
    // what's under test rather than the raster.
    /* Stub trace. `s.__letters` fakes N separate blobs of ink, one of which has
       a counter nested inside it — enough to check the split logic without a
       canvas. */
    "function textOutlineRings(s){",
    "  if (!String(s.text||'').trim()) return null;",
    "  const n = s.__letters || 0;",
    "  if (!n) return [[[s.x+2,s.y+2],[s.x+s.w-2,s.y+2],[s.x+s.w-2,s.y+s.h-2],[s.x+2,s.y+s.h-2]]];",
    "  const out = [];",
    "  for (let i=0;i<n;i++){",
    "    const x0 = s.x + i*40, y0 = s.y;",
    "    out.push([[x0,y0],[x0+30,y0],[x0+30,y0+30],[x0,y0+30]]);",
    "    if (i === 1) out.push([[x0+10,y0+10],[x0+20,y0+10],[x0+20,y0+20],[x0+10,y0+20]]);",
    "  }",
    "  return out;",
    "}",
    "return { outlineText, get state(){ return state; }, get sel(){ return sel; },",
    "         get history(){ return history; }, get toasts(){ return toasts; } };",
  ].join("\n");
  return new Function("FCBool", src)(require("../flowcraft-boolean.js") && globalThis.FCBool);
}
const textShape = (id, extra) => ({
  id, type: "text", x: 10, y: 10, w: 120, h: 40, rot: 0, text: "Hello",
  tColor: "#2244cc", fill: "none", opacity: 1, fontSize: 16, ...extra,
});

t("a text object BECOMES the path, keeping its id so connectors survive", () => {
  const A = app();
  const s = textShape(7);
  A.state.shapes.push(s);
  a(A.outlineText([s]) === 1, "nothing was outlined");
  a(A.state.shapes.length === 1, `expected the text to be replaced, got ${A.state.shapes.length} shapes`);
  const ns = A.state.shapes[0];
  a(ns.id === 7, `the id changed to ${ns.id} — connectors would detach`);
  a(ns.type === "path", `came back as ${ns.type}`);
  a(ns.fill === "#2244cc", `the path took fill ${ns.fill}, not the text colour`);
  a(ns.stroke === "none", "an outlined label shouldn't arrive with a border");
});

t("a LABELLED shape keeps its body and loses its label to a new path above it", () => {
  // The canvas must look identical afterwards, which is what an outline
  // operation means — so the label has to be cleared, not left doubled up.
  const A = app();
  const box = { id: 3, type: "rect", x: 0, y: 0, w: 200, h: 100, rot: 0, text: "Start",
                tColor: "#111111", fill: "#ffffff", opacity: 1, fontSize: 14 };
  A.state.shapes.push(box);
  a(A.outlineText([box]) === 1, "nothing was outlined");
  a(A.state.shapes.length === 2, `expected body + path, got ${A.state.shapes.length}`);
  a(A.state.shapes[0] === box, "the body moved");
  a(box.text === "", `the label is still on the body ("${box.text}") — it would render twice`);
  a(A.state.shapes[1].type === "path", "the new shape isn't a path");
});

t("shapes with no text are skipped, and an empty selection is refused", () => {
  const A = app();
  const bare = { id: 1, type: "rect", x: 0, y: 0, w: 50, h: 50, rot: 0, text: "" };
  A.state.shapes.push(bare);
  a(A.outlineText([bare]) === 0, "it outlined a shape with no text");
  a(A.history === 0, "it pushed an undo step for nothing");
  a(A.toasts.length === 1, "it refused silently");
  a(A.outlineText([]) === 0, "an empty selection wasn't refused");
});

t("whitespace-only text counts as no text", () => {
  const A = app();
  const s = textShape(1, { text: "   \n  " });
  A.state.shapes.push(s);
  a(A.outlineText([s]) === 0, "it tried to outline a blank label");
});

t("locked shapes are left alone", () => {
  const A = app();
  const s = textShape(1, { locked: true });
  A.state.shapes.push(s);
  a(A.outlineText([s]) === 0, "a locked text object was outlined");
  a(A.state.shapes[0].type === "text", "the locked shape was replaced anyway");
});

t("outlining several at once is one undo step, and selects the results", () => {
  const A = app();
  const a1 = textShape(1), a2 = textShape(2, { x: 200 }), a3 = textShape(3, { x: 400 });
  A.state.shapes.push(a1, a2, a3);
  a(A.outlineText([a1, a2, a3]) === 3, "not all three were outlined");
  a(A.history === 1, `took ${A.history} undo steps, expected 1`);
  a(A.sel.size === 3, `${A.sel.size} shapes selected afterwards, expected 3`);
});

t("the rotation is baked into the outline, not left on the shape", () => {
  // traceMaskToRings already put the geometry in world space, so a leftover rot
  // would rotate it a second time.
  const A = app();
  const s = textShape(1, { rot: 35 });
  A.state.shapes.push(s);
  A.outlineText([s]);
  a(A.state.shapes[0].rot === 0, `the path came back with rot=${A.state.shapes[0].rot}`);
});

/* ---------- wiring ---------- */

t("Ctrl+Shift+O reaches it, and doesn't collide with Outline Stroke", () => {
  const branch = pro.slice(pro.indexOf('e.altKey && e.key.toLowerCase()==="o"'));
  a(/e\.shiftKey && !e\.altKey && \(e\.key\.toLowerCase\(\)==="o" \|\| e\.code==="KeyO"\)/.test(branch.slice(0, 700)),
    "no Ctrl+Shift+O branch, or it doesn't exclude Alt");
  a(/outlineText\(\[\.\.\.sel\]\.map\(byId\)\.filter\(Boolean\)\)/.test(branch.slice(0, 900)),
    "the shortcut doesn't call outlineText");
});

t("the button lives in the TEXT section, not in Fill & border", () => {
  /* It was in Fill & border to begin with, next to Outline stroke, which reads
     as if it outlines the BORDER. It acts on the text, so it belongs with the
     font, size and colour controls. */
  const textSec = pro.indexOf('<h4>Text</h4>');
  const posSec  = pro.indexOf('<h4>Position &amp; size</h4>', textSec);
  const fillSec = pro.indexOf('<h4>Fill &amp; border</h4>');
  a(textSec > 0 && posSec > textSec && fillSec > 0, "couldn't find the panel sections");
  /* Position-based rather than slice-based. The panel is built in several
     branches, so "is it inside this slice of source" was fragile enough that
     moving the button back into Fill & border still passed. Every occurrence of
     the button must sit between the Text heading and the next section. */
  const hits = [];
  for (let i = pro.indexOf('data-pathcmd="textout"'); i >= 0; i = pro.indexOf('data-pathcmd="textout"', i + 1)) hits.push(i);
  a(hits.length === 1, `Create outlines appears ${hits.length} times, expected once`);
  a(hits[0] > textSec && hits[0] < posSec,
    "Create outlines isn't inside the Text section — Fill & border reads as if it outlines the BORDER");
  a(/data-pathcmd="outline"/.test(pro), "Outline stroke should stay where it is — it does act on the border");
  a(/pathcmd === "textout"/.test(pro), "the button isn't wired to anything");
});

t("the button only appears when the selection actually has text", () => {
  // The Text section shows for every shape that can carry a label, so an
  // unlabelled rect would otherwise offer to outline text it hasn't got.
  const textSec = pro.indexOf('<h4>Text</h4>');
  const inText = pro.slice(textSec, pro.indexOf('<h4>Position &amp; size</h4>', textSec));
  a(/shapes\.some\(sh => String\(sh\.text\|\|""\)\.trim\(\)\)/.test(inText),
    "the button isn't gated on the selection having text");
});


/* ---------- one shape per letter ---------- */

t("split mode gives one shape per blob of ink", () => {
  const A = app();
  const s = textShape(1, { text: "abc", w: 200, __letters: 3 });
  A.state.shapes.push(s);
  a(A.outlineText([s], { split: true }) === 3, "expected three letter shapes");
  a(A.state.shapes.length === 3, `got ${A.state.shapes.length} shapes`);
  a(A.state.shapes.every(x => x.type === "path"), "not every letter came back as a path");
});

t("a letter's counter stays a HOLE in that letter, not a separate shape", () => {
  /* The whole reason this goes through groupRingsIntoIslands: split naively per
     ring and an 'o' becomes two objects — a blob and a stray inner square —
     instead of one letter with a hole. */
  const A = app();
  const s = textShape(1, { text: "abc", w: 200, __letters: 3 });
  A.state.shapes.push(s);
  A.outlineText([s], { split: true });
  const counts = A.state.shapes.map(x => x.subpaths.length).sort();
  a(counts.join(",") === "1,1,2", `subpath counts were ${counts.join(",")} — expected one letter to keep 2`);
});

t("without split it's still a single path for the whole run", () => {
  const A = app();
  const s = textShape(1, { text: "abc", w: 200, __letters: 3 });
  A.state.shapes.push(s);
  a(A.outlineText([s], { split: false }) === 1, "split:false produced more than one shape");
  a(A.state.shapes.length === 1 && A.state.shapes[0].subpaths.length === 4,
    "the whole run should be one path carrying every ring");
});

t("the letters are grouped, so the run still moves as one until ungrouped", () => {
  const A = app();
  const s = textShape(1, { text: "abc", w: 200, __letters: 3 });
  A.state.shapes.push(s);
  A.outlineText([s], { split: true });
  const grps = new Set(A.state.shapes.map(x => x.grp));
  a(grps.size === 1 && [...grps][0] != null, `letters landed in ${grps.size} group(s), expected 1`);
});


t("letter grouping can be turned off, so each letter is its own layer", () => {
  // The point of splitting is being able to resize, rotate and node-edit each
  // letter. Forcing them into a group makes you ungroup first every time.
  const A = app();
  const s = textShape(1, { text: "abc", w: 200, __letters: 3 });
  A.state.shapes.push(s);
  A.outlineText([s], { split: true, group: false });
  a(A.state.shapes.length === 3, `got ${A.state.shapes.length} shapes`);
  a(A.state.shapes.every(x => x.grp == null), "the letters were grouped anyway");
});

t("a single letter isn't pointlessly grouped", () => {
  const A = app();
  const s = textShape(1, { text: "a", w: 60, __letters: 1 });
  A.state.shapes.push(s);
  A.outlineText([s], { split: true });
  a(A.state.shapes.length === 1, "one letter should give one shape");
  a(A.state.shapes[0].grp == null, "a lone letter was put in a group of one");
});

t("split keeps the source id on the first letter, so connectors survive", () => {
  const A = app();
  const s = textShape(9, { text: "abc", w: 200, __letters: 3 });
  A.state.shapes.push(s);
  A.outlineText([s], { split: true });
  a(A.state.shapes.some(x => x.id === 9), "the original id vanished — connectors would detach");
});

t("split letters replace the text in place, keeping z-order", () => {
  const A = app();
  const under = { id: 1, type: "rect", x: 0, y: 0, w: 10, h: 10, rot: 0, text: "" };
  const s = textShape(2, { text: "abc", w: 200, __letters: 3 });
  const over = { id: 3, type: "rect", x: 0, y: 0, w: 10, h: 10, rot: 0, text: "" };
  A.state.shapes.push(under, s, over);
  A.outlineText([s], { split: true });
  a(A.state.shapes[0] === under, "the shape below moved");
  a(A.state.shapes[A.state.shapes.length - 1] === over, "the shape above moved");
  a(A.state.shapes.length === 5, `expected 2 + 3 letters = 5, got ${A.state.shapes.length}`);
});

t("split is still one undo step however many letters come out", () => {
  const A = app();
  const s = textShape(1, { text: "abcdef", w: 400, __letters: 6 });
  A.state.shapes.push(s);
  A.outlineText([s], { split: true });
  a(A.history === 1, `took ${A.history} undo steps`);
  a(A.sel.size === 6, `${A.sel.size} selected, expected all 6 letters`);
});

t("the panel offers the choice, in the Text section, wired to both entry points", () => {
  const textSec = pro.indexOf('<h4>Text</h4>');
  const posSec = pro.indexOf('<h4>Position &amp; size</h4>', textSec);
  const i = pro.indexOf('data-textout="split"');
  a(i > textSec && i < posSec, "the split checkbox isn't in the Text section");
  a(/textOutOpts\[inp\.dataset\.textout\] = inp\.checked/.test(pro), "the checkbox isn't wired");
  a(/const split = \(opts && opts\.split !== undefined\) \? opts\.split : textOutOpts\.split/.test(pro),
    "outlineText doesn't fall back to the panel setting, so Ctrl+Shift+O would ignore the checkbox");
});

t("Pro's inlined FCVectorize matches the module byte for byte", () => {
  const mod = readFileSync(new URL("../flowcraft-vectorize.js", import.meta.url), "utf8").replace(/\s+$/, "");
  a(pro.includes(mod), "flowcraft-pro.html has drifted — run: node tools/sync-inline.mjs");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Crop — trim everything to the topmost shape, each keeping its own colour.
 * N+70, and asked for twice from a browser.
 *
 * "I have a fan and a rectangle and I want to delete the parts that are
 * outside the rectangle, and preserve the colours as they are."
 *
 * NEITHER EXISTING ROUTE DOES IT, and both were measured before this was
 * written.
 *
 * `Intersect` fuses every selected shape into ONE with one style — the source
 * says so: `styleFrom = op === "subtract" ? base : usedShapes[last]`, then a
 * single `ringsToPathShape`. Per-shape colour is gone by construction.
 *
 * Shape Builder can do it and should not have to. Reproduced on the reported
 * document, a rectangle and 8 outlined spokes:
 *
 *     81 faces, 65 of them under 50 square px, 5 with EXACTLY zero area
 *     about 12 are the regions anyone can see
 *
 * The spokes meet at a point, so once outlined they overlap EACH OTHER at the
 * hub and every overlap is another region. The returned file held 6 dark
 * pieces where the fan had 8 spokes.
 *
 * WHAT CROP IS: Illustrator's Pathfinder Crop. Intersect every selected shape
 * below the topmost with the topmost's rings, keep each shape's OWN style,
 * discard the topmost. It reuses `combineRingSets(…, "intersect")` once per
 * shape, so the geometry is the boolean engine's, already tested.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   does not exist .. cropToTop, and the button that reaches it
 *   behaviour ...... everything about what survives, what it keeps and what
 *                    it says
 *   green guards ... Intersect is UNCHANGED, and the refusals still refuse
 *
 * No async tests, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=… FC_BOOL=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const boolSrc = readFileSync(new URL(process.env.FC_BOOL || "../flowcraft-boolean.js", import.meta.url), "utf8");
const winB = {};
new Function("window", boolSrc.replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);
const FCBool = winB.FCBool;

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
class FakeDOMParser {
  parseFromString(str){
    const els = [];
    for (const m of str.matchAll(/<(\w+)([^>]*?)\/?>/g)){
      if (m[1] === "svg") continue;
      const attrs = {};
      for (const am of m[2].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = am[2];
      els.push({ tagName: m[1], getAttribute: k => (k in attrs ? attrs[k] : null) });
    }
    return { documentElement: { querySelectorAll: () => els } };
  }
}

const DEPS = ["cropToTop", "booleanCombine", "combineRingSets", "operandsOf", "shapeRings",
  "ringsToPathShape", "refitPathBox", "pathLocalBBox", "toEditablePath", "nonPathType", "shapePath", "svgMarkupToSubpaths",
  "subpathRing", "pL2W", "segCtrls", "cubicAt", "rectCornerPath", "cornerPath", "parsePathD",
  "arcToCubics", "polyArea", "pointInPoly", "faceInteriorPoint", "islandInteriorPoint",
  "mergeStraddledCorners", "openEndHandles", "distToPolyEdge", "shapeCorners", "shapesBBox"];

function app(shapes){
  const log = { toasts: [], history: 0, rendered: 0 };
  const sc = {
    state: { shapes: shapes.slice(), conns: [], nextId: 900 },
    sel: new Set(shapes.map(s => s.id)),
    selConn: null, pathEditId: null,
    undoStack: [],
    byId: id => sc.state.shapes.find(s => s.id === id),
    toast: m => log.toasts.push(String(m)),
    pushHistory(){ log.history++; sc.undoStack.push(1); },
    updateHistBtns(){},
    renderAll(){ log.rendered++; },
    renderFormat(){},
    FCBool, DOMParser: FakeDOMParser, rdp: FCBool.rdp,
    KAPPA: 0.5522847498307936,
    FS_DEFAULT: { fill: "#FFFFFF", stroke: "none" },
    /* `ringsToPathShape` builds its result through makeShape; the real one
       pulls defaults off the page, so the harness supplies the minimum a
       cropped path needs and nothing more. */
    makeShape: (d, cx, cy) => ({ id: sc.state.nextId++, type: "path", w: d.w, h: d.h,
      x: cx - d.w/2, y: cy - d.h/2, rot: 0, subpaths: [], text: "",
      fill: "#FFFFFF", stroke: "none", strokeW: 0, dash: "solid", opacity: 1 }),
  };
  const api = new Function("sc", `with(sc){ ${DEPS.map(grab).join("\n")}
    return { cropToTop, booleanCombine, get shapes(){ return state.shapes; },
             get sel(){ return sel; } }; }`)(sc);
  return { api, sc, log };
}

const RECT = (id, x, y, w, h, fill) => ({ id, type: "rect", x, y, w, h, rot: 0,
  fill, stroke: "none", strokeW: 0, dash: "solid", opacity: 1, radius: 0 });
const area = r => { let s = 0; for (let i = 0, n = r.length; i < n; i++){
  const u = r[i], v = r[(i+1)%n]; s += u[0]*v[1] - v[0]*u[1]; } return Math.abs(s/2); };
const shapeArea = (api, s) => (api.shapes && 0, 0);

/* Three coloured bars, half in and half out of a frame that sits on top. */
const scene = () => [
  RECT(1, 0, 0, 200, 40, "#ff0000"),
  RECT(2, 0, 60, 200, 40, "#00ff00"),
  RECT(3, 0, 120, 200, 40, "#0000ff"),
  RECT(9, 0, -20, 100, 200, "#cccccc"),     // the frame, topmost, x 0..100
];

/* ---- CONTROL ------------------------------------------------------------ */
t("CONTROL: the scene really does need cropping", () => {
  const { api } = app(scene());
  a(api.shapes.length === 4, "the fixture is not four shapes");
  const bars = api.shapes.filter(s => s.id !== 9);
  a(bars.every(s => s.x + s.w > 100),
    "every bar is already inside the frame, so cropping would change nothing");
});

/* ---- RED, behaviour ----------------------------------------------------- */
t("each cropped shape keeps its OWN colour", () => {
  const { api } = app(scene());
  api.cropToTop([...api.sel].map(id => api.shapes.find(s => s.id === id)).filter(Boolean));
  const fills = api.shapes.map(s => s.fill).sort();
  a(fills.join(",") === "#0000ff,#00ff00,#ff0000",
    `the colours came back as ${fills.join(",")}`);
});

t("the crop shape itself is consumed", () => {
  const { api } = app(scene());
  api.cropToTop(api.shapes.slice());
  a(!api.shapes.some(s => s.id === 9), "the frame survived the crop");
  a(api.shapes.length === 3, `${api.shapes.length} shapes left, expected 3`);
});

t("what is left is the OVERLAP, not the whole bar", () => {
  const { api } = app(scene());
  api.cropToTop(api.shapes.slice());
  for (const s of api.shapes){
    a(s.x >= -0.5 && s.x + s.w <= 100.5,
      `a cropped bar still spans x ${s.x.toFixed(1)}..${(s.x+s.w).toFixed(1)}, past the frame's 0..100`);
    a(s.w > 50, `a cropped bar is only ${s.w.toFixed(1)} wide — too much was taken`);
  }
});

t("a shape that misses the crop shape entirely is DELETED, not left whole", () => {
  /* This is the difference from Intersect, and the reason Crop is its own
     command: "delete the parts that are outside" means the parts, and a shape
     wholly outside is all parts. */
  const shapes = scene();
  shapes.splice(3, 0, RECT(4, 400, 400, 50, 50, "#ffff00"));   // nowhere near the frame
  const { api, log } = app(shapes);
  api.cropToTop(api.shapes.slice());
  a(!api.shapes.some(s => s.id === 4),
    "a shape with no overlap survived the crop untouched");
  a(api.shapes.length === 3, `${api.shapes.length} shapes left, expected 3`);
  a(/1 (shape|that)/i.test(log.toasts.join(" ")) || /outside/i.test(log.toasts.join(" ")),
    `it dropped a shape without saying so: "${log.toasts.join(" ")}"`);
});

t("the toast says the crop shape was used up", () => {
  /* Illustrator does this too and it surprises people every time. */
  const { api, log } = app(scene());
  api.cropToTop(api.shapes.slice());
  const said = log.toasts.join(" ");
  a(/crop/i.test(said), `it said nothing about cropping: "${said}"`);
  a(/top|frame|shape on top|used/i.test(said),
    `it never mentions what happened to the top shape: "${said}"`);
});

t("history is pushed once, and only when something is going to change", () => {
  const { api, log } = app(scene());
  api.cropToTop(api.shapes.slice());
  a(log.history === 1, `history was pushed ${log.history} times`);
  const lonely = app([RECT(1, 0, 0, 10, 10, "#f00")]);
  lonely.api.cropToTop(lonely.api.shapes.slice());
  a(lonely.log.history === 0, "a refused crop still cost an undo step");
});

t("nothing overlapping the top shape refuses BEFORE changing the document", () => {
  const { api, log } = app([
    RECT(1, 0, 0, 40, 40, "#f00"),
    RECT(9, 500, 500, 40, 40, "#ccc"),
  ]);
  api.cropToTop(api.shapes.slice());
  a(api.shapes.length === 2, "a crop that kept nothing still emptied the document");
  a(log.history === 0, "a refused crop pushed history");
  a(log.toasts.length === 1 && /overlap|nothing/i.test(log.toasts[0]),
    `it said: "${log.toasts.join(" ")}"`);
});

t("a selection of fewer than two shapes is refused with a reason", () => {
  for (const shapes of [[], [RECT(1, 0, 0, 10, 10, "#f00")]]){
    const { api, log } = app(shapes);
    api.cropToTop(api.shapes.slice());
    a(log.toasts.length === 1, `expected one explanation, got ${log.toasts.length}`);
    a(/two|crop/i.test(log.toasts[0]), `it said: "${log.toasts[0]}"`);
    a(log.history === 0, "it pushed history for a selection it refused");
  }
});

t("the selection afterwards is what survived", () => {
  const { api } = app(scene());
  api.cropToTop(api.shapes.slice());
  const ids = [...api.sel].sort((x, y) => x - y);
  a(ids.join(",") === "1,2,3", `the selection is ${ids.join(",")}`);
});

/* ---- RED, "does not exist yet": the way in ------------------------------ */
t("there is a button for it, next to the other combine operations", () => {
  a(/data-bool="crop"/.test(pro), "no Crop button in the format panel");
  const i = pro.indexOf('data-bool="crop"');
  const win = pro.slice(Math.max(0, i - 1200), i + 400);
  a(/data-bool="intersect"/.test(win),
    "the Crop button is not beside the other boolean buttons");
  a(/booleanCombine\(combinable, b\.dataset\.bool\)/.test(pro),
    "the boolean buttons no longer share one handler, so Crop may not be wired");
});

t("a sub-pixel overlap is DROPPED, not kept as an empty shape", () => {
  /* REPORTED FROM A BROWSER after the first release of Crop: eight spokes and
     a rectangle came back as three shapes, two of them
     `{ x: 2510, y: 520, w: 4, h: 4, subpaths: [] }` — completely empty, and
     both sitting at the fan's HUB.

     The mechanism, reproduced here exactly. The spokes are outlined strokes
     with round caps, so at the hub they overlap in a real but tiny sliver.
     `combineRingSets` keeps a face for it, so `rings.length` is truthy and the
     result was kept — but `rdp` at the simplify tolerance collapses the ring
     below three points and `ringsToPathShape` returns a shape with NO
     SUBPATHS, at the minimum 4x4 box. An invisible, unselectable husk.

     "The rings exist" is not the same question as "there is a shape here".
     0.2 x 0.2 px reproduces it without needing the whole fan.

     THE FIXTURE MOVED IN N+72 and the rule did not. It used to be a 0.2px
     OVERLAP with the frame; the seam fix simplifies each chain between
     crossings rather than each region as a whole, and a crossing is never
     dropped, so an overlap that used to straighten out of existence now comes
     back as real sub-pixel geometry — see the test below, which pins that.
     A shape wholly INSIDE the frame has no crossings at all, takes the
     unchanged whole-ring path, and still collapses. Rule 18: the fixture has to
     be one that can still reach the guard, or this test is decoration. */
  const { api, log } = app([
    RECT(1, 150, 150, 100, 100, "#ff0000"),
    RECT(2, 120, 120, 0.2, 0.2, "#00ff00"),      // wholly inside, 0.04 sq px
    RECT(9, 100, 100, 100, 100, "#cccccc"),
  ]);
  api.cropToTop(api.shapes.slice());
  for (const s of api.shapes){
    const pts = (s.subpaths || []).reduce((n, sp) => n + ((sp && sp.pts) || []).length, 0);
    a(pts >= 3, `id ${s.id} survived with ${pts} point(s) — an empty husk at ${s.x},${s.y} ${s.w}x${s.h}`);
  }
  a(!api.shapes.some(s => s.id === 2), "the sub-pixel sliver was kept instead of dropped");
  a(/fell outside|deleted/i.test(log.toasts.join(" ")),
    `it dropped a shape without saying so: "${log.toasts.join(" ")}"`);
});

t("a sub-pixel OVERLAP now comes back as real geometry, not a husk", () => {
  /* N+72, and a deliberate change of outcome rather than an accident. The seam
     fix stops the simplifier judging a shared boundary twice, and one
     consequence is that it can no longer straighten a sliver out of existence:
     a crossing is never dropped, so a region bounded by crossings keeps at
     least them. The reported husk fault is still fixed — this shape is
     SELECTABLE and has geometry — but the shape is no longer deleted.

     Measured on the fan the husks were reported from: 0 husks at 3, 5, 8 and 12
     spokes, and 4 pieces under 1 sq px at 5 spokes, 0 at the other three.
     Whether Crop should also refuse a piece below some area is a product call
     and has NOT been made here; `SB_MIN_FACE_AREA` already exists for Shape
     Builder if the answer is yes. */
  const { api } = app([
    RECT(1, 150, 150, 100, 100, "#ff0000"),
    RECT(2, 0, 0, 100.2, 100.2, "#00ff00"),      // overlaps the frame by 0.04 sq px
    RECT(9, 100, 100, 100, 100, "#cccccc"),
  ]);
  api.cropToTop(api.shapes.slice());
  const sliver = api.shapes.find(s => s.id === 2);
  a(sliver, "the sub-pixel overlap was deleted — that is the OLD outcome");
  const pts = (sliver.subpaths || []).reduce((n, sp) => n + ((sp && sp.pts) || []).length, 0);
  a(pts >= 3, `it came back as a husk with ${pts} point(s)`);
  a(api.sel.has(2), "it is not selectable after the crop");
});

t("a COMPOUND result drops the contour that collapsed and keeps the one that did not", () => {
  /* This pins a CONTRACT `cropToTop` leans on rather than anything crop does
     itself: `ringsToPathShape` drops a contour that simplified below three
     points, so crop only has to ask whether the whole shape emptied out.
     Measured directly — handing it one good ring and one 0.2px ring returns
     ONE subpath, not two. If that ever changes, crop's single guard becomes
     insufficient and this is where it shows. */
  const two = { id: 2, type: "path", x: 0, y: 0, w: 200, h: 200, rot: 0,
    fill: "#00ff00", stroke: "none", strokeW: 0, dash: "solid", opacity: 1, text: "",
    subpaths: [
      // overlaps the frame properly
      { closed: true, pts: [[120,120],[180,120],[180,180],[120,180]]
        .map(([x,y]) => ({ x: x/200, y: y/200, sm:false, hi:null, ho:null })) },
      // overlaps it by 0.2 x 0.2 px, at the far corner
      { closed: true, pts: [[0,0],[100.2,0],[100.2,100.2],[0,100.2]]
        .map(([x,y]) => ({ x: x/200, y: y/200, sm:false, hi:null, ho:null })) },
    ] };
  const { api } = app([two, RECT(9, 100, 100, 100, 100, "#cccccc")]);
  api.cropToTop(api.shapes.slice());
  a(api.shapes.length === 1, `${api.shapes.length} shapes left, expected 1`);
  const sps = api.shapes[0].subpaths || [];
  a(sps.length >= 1, "the whole shape was dropped, though one contour survived");
  for (const sp of sps)
    a((sp.pts || []).length >= 3,
      `a contour came back with ${(sp.pts||[]).length} point(s) — an empty contour inside a live shape`);
});

t("no crop ever produces a shape with no geometry", () => {
  /* Swept rather than tested at one size, because the fault appears only below
     a threshold and the whole point is not knowing where that is (rule 66). */
  const bad = [];
  for (const over of [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 20]){
    const { api } = app([
      RECT(1, 150, 150, 100, 100, "#ff0000"),
      RECT(2, 0, 0, 100 + over, 100 + over, "#00ff00"),
      RECT(9, 100, 100, 100, 100, "#cccccc"),
    ]);
    api.cropToTop(api.shapes.slice());
    for (const s of api.shapes){
      const pts = (s.subpaths || []).reduce((n, sp) => n + ((sp && sp.pts) || []).length, 0);
      if (pts < 3) bad.push(`overlap ${over}px -> id ${s.id} has ${pts} point(s)`);
    }
  }
  a(!bad.length, bad.join("; "));
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: Intersect is UNCHANGED — one shape, the topmost style", () => {
  /* Crop must not be implemented by changing what Intersect does. Two
     overlapping rectangles still come back as ONE shape wearing the top one's
     colour, which is what every existing boolean test was written against. */
  const { api } = app([
    RECT(1, 0, 0, 100, 100, "#ff0000"),
    RECT(2, 50, 50, 100, 100, "#00ff00"),
  ]);
  api.booleanCombine(api.shapes.slice(), "intersect");
  a(api.shapes.length === 1, `Intersect left ${api.shapes.length} shapes`);
  a(api.shapes[0].fill === "#00ff00", `Intersect used ${api.shapes[0].fill}, not the top shape's`);
});

t("GUARD: Crop leaves a shape that is wholly INSIDE the frame alone", () => {
  const { api } = app([
    RECT(1, 20, 20, 30, 30, "#ff0000"),
    RECT(9, 0, 0, 100, 100, "#cccccc"),
  ]);
  api.cropToTop(api.shapes.slice());
  a(api.shapes.length === 1, `${api.shapes.length} shapes left, expected 1`);
  const s = api.shapes[0];
  a(s.fill === "#ff0000", `it came back ${s.fill}`);
  a(Math.abs(s.w - 30) < 1.5 && Math.abs(s.h - 30) < 1.5,
    `a shape wholly inside was resized to ${s.w.toFixed(1)}x${s.h.toFixed(1)}`);
});

t("a crop FRAME with no area is refused", () => {
  /* A line on top cannot be a frame — it encloses nothing, so cropping to it
     would delete everything. Nothing else in this file puts a strokes-only
     shape on top, so removing this guard survived the whole suite. */
  const { api, log } = app([
    RECT(1, 0, 0, 100, 100, "#ff0000"),
    RECT(2, 20, 20, 60, 60, "#00ff00"),
    { id: 9, type: "line", x: 0, y: 50, w: 200, h: 20, rot: 0,
      fill: "none", stroke: "#333", strokeW: 8, dash: "solid", opacity: 1 },
  ]);
  api.cropToTop(api.shapes.slice());
  a(api.shapes.length === 3, `${api.shapes.length} shapes left — a line was used as a crop frame`);
  a(log.history === 0, "it pushed history for a crop it could not do");
  a(/no area|can't be a crop frame/i.test(log.toasts.join(" ")),
    `it said: "${log.toasts.join(" ")}"`);
});

t("the Crop button reaches cropToTop, not the boolean path", () => {
  /* The buttons share one handler so nothing can be added to that row and left
     unhooked — which means the branch that separates them is the only thing
     stopping Crop being run as a boolean. Bounded on the handler line; source,
     so it proves the wiring exists rather than that it ran (rule 7). */
  const i = pro.indexOf('querySelectorAll("[data-bool]")');
  a(i > 0, "the boolean buttons no longer share a handler");
  const win = pro.slice(i, i + 400);
  a(/dataset\.bool === "crop"\s*\?\s*cropToTop\(/.test(win),
    "the Crop button does not reach cropToTop");
});

t("GUARD: shapes with no AREA are skipped and said so, not silently dropped", () => {
  /* Same rule the booleans already follow: a line encloses nothing, so it
     cannot be cropped. Outline Stroke first — and the toast has to say it,
     because a fan of strokes is exactly what this was asked for. */
  const line = { id: 5, type: "line", x: 0, y: 30, w: 200, h: 20, rot: 0,
    fill: "none", stroke: "#333", strokeW: 8, dash: "solid", opacity: 1 };
  const { api, log } = app([RECT(1, 0, 0, 200, 40, "#ff0000"), line,
                            RECT(9, 0, -20, 100, 200, "#cccccc")]);
  api.cropToTop(api.shapes.slice());
  a(api.shapes.some(s => s.id === 5), "a line was consumed by the crop");
  a(/outline/i.test(log.toasts.join(" ")),
    `it skipped a stroke without naming the way forward: "${log.toasts.join(" ")}"`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

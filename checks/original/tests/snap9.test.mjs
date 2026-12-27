/* Wave 5.4 / spec item 5 — smart 9-point inward shape snapping.
 *
 * "Hovering over an existing shape renders 9 snap handles (4 corners, 4
 * midpoints, 1 center). Dragging from any of the 8 outer handles makes it the
 * fixed anchor, creating the new shape constrained inward inside the existing
 * shape. Center handle … making the parent shape's center the anchor point for
 * centered/concentric scaling. If shapes are identical, it forms a concentric
 * ring effect."
 *
 * The claim being measured throughout is INWARD: whatever the pointer does,
 * the new box stays within the target's bounds and the named handle does not
 * move. Both are checked against the target's own frame, so a rotated target
 * is tested as a first-class case rather than assumed away.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps = 1e-9) => Math.abs(x - y) <= eps;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

function grab(name){
  const i = pro.indexOf("\nfunction " + name + "(");
  if (i < 0) throw new Error("function not found in page: " + name);
  for (let j = i + 1; j < pro.length; j++){
    if (pro[j] !== "}") continue;
    const src = pro.slice(i + 1, j + 1);
    try { new Function(src + "; return " + name + ";"); return src; } catch (e){}
  }
  throw new Error("could not close function: " + name);
}

const NAMES = ["snap9Axis","snap9Point","snap9Place","snap9Span","snap9Box",
               "shapeLocalPoint","shapeLocalBoxToWorld"];
const API = new Function(NAMES.map(grab).join("\n") + "\nreturn {" + NAMES.join(",") + "};")();
const SNAP9 = ["nw","n","ne","w","c","e","sw","s","se"];

const snapGrid = v => Math.round(v/10)*10;
const px = v => Math.round(v);
const T = { x:100, y:200, w:300, h:200, rot:0 };            // deliberately not square
const TR = { x:100, y:200, w:300, h:200, rot:37 };          // and one that is turned

t("there are nine handles: four corners, four midpoints, a centre", () => {
  const m = pro.match(/const SNAP9 = \[([^\]]*)\]/);
  a(m, "SNAP9 not found");
  const names = m[1].split(",").map(s => s.trim().replace(/"/g, ""));
  a(names.length === 9, `${names.length} handles, not 9`);
  a(SNAP9.every(k => names.includes(k)), `missing handles: ${names}`);
  const pts = SNAP9.map(k => API.snap9Point(T, k));
  const uniq = new Set(pts.map(q => `${q.x},${q.y}`));
  a(uniq.size === 9, `two handles share a position: ${[...uniq].join(" | ")}`);
  a(pts.filter(q => (q.x===0||q.x===T.w) && (q.y===0||q.y===T.h)).length === 4, "not four corners");
  a(pts.filter(q => q.x===T.w/2 && q.y===T.h/2).length === 1, "not exactly one centre");
});

t("every handle sits on the target's own box", () => {
  for (const k of SNAP9){
    const q = API.snap9Point(T, k);
    a(q.x >= 0 && q.x <= T.w && q.y >= 0 && q.y <= T.h, `${k} at ${q.x},${q.y} is outside the target`);
  }
  a(near(API.snap9Point(T,"nw").x, 0) && near(API.snap9Point(T,"nw").y, 0), "nw is not the top-left");
  a(near(API.snap9Point(T,"se").x, T.w) && near(API.snap9Point(T,"se").y, T.h), "se is not the bottom-right");
  a(near(API.snap9Point(T,"n").x, T.w/2) && near(API.snap9Point(T,"n").y, 0), "n is not the top midpoint");
  a(near(API.snap9Point(T,"e").x, T.w) && near(API.snap9Point(T,"e").y, T.h/2), "e is not the right midpoint");
});

/* ---- the constraint the whole feature is named after ---- */

t("the new box never leaves the target, wherever the pointer goes", () => {
  const far = [[-9999,-9999],[9999,9999],[-9999,9999],[9999,-9999],
               [150,-400],[150,900],[-400,100],[900,100],[0,0],[300,200],[150,100]];
  // The centre handle is deliberately exempt — see the next test.
  for (const k of SNAP9.filter(k => k !== "c")) for (const [x,y] of far){
    const b = API.snap9Box(T, k, x, y, { snap:px });
    a(b.x >= -1e-9 && b.y >= -1e-9 && b.x + b.w <= T.w + 1e-9 && b.y + b.h <= T.h + 1e-9,
      `${k} at ${x},${y} escaped: ${b.x},${b.y} ${b.w}x${b.h}`);
    a(b.w > 0 && b.h > 0, `${k} at ${x},${y} collapsed to ${b.w}x${b.h}`);
  }
});

t("the handle you grabbed is the point that does not move", () => {
  for (const k of SNAP9) for (const [x,y] of [[10,10],[290,190],[150,100],[-500,400],[900,-900]]){
    const b = API.snap9Box(T, k, x, y, { snap:px });
    const anc = API.snap9Point(T, k);
    const ax = API.snap9Axis(k, "x"), ay = API.snap9Axis(k, "y");
    const gx = ax < 0 ? b.x : ax > 0 ? b.x + b.w : b.x + b.w/2;
    const gy = ay < 0 ? b.y : ay > 0 ? b.y + b.h : b.y + b.h/2;
    a(near(gx, anc.x, 1e-9) && near(gy, anc.y, 1e-9),
      `${k} at ${x},${y}: the anchor moved to ${gx},${gy} from ${anc.x},${anc.y}`);
  }
});

t("an outer handle grows inward, away from its own edge", () => {
  const b = API.snap9Box(T, "nw", 120, 80, { snap:px });
  a(b.x === 0 && b.y === 0, `nw box starts at ${b.x},${b.y}`);
  a(b.w === 120 && b.h === 80, `nw box is ${b.w}x${b.h}`);
  const se = API.snap9Box(T, "se", 120, 80, { snap:px });
  a(near(se.x + se.w, T.w) && near(se.y + se.h, T.h), "se box is not pinned to the far corner");
  a(se.w === T.w - 120 && se.h === T.h - 80, `se box is ${se.w}x${se.h}`);
});

t("an edge midpoint is centred on ONE axis and anchored on the other", () => {
  // The nine handles are not nine cases: each names min/centre/max per axis.
  const b = API.snap9Box(T, "n", 100, 60, { snap:px });
  a(b.y === 0, `the n handle did not stay on the top edge (y=${b.y})`);
  a(near(b.x + b.w/2, T.w/2), `the n handle did not stay centred horizontally (centre ${b.x + b.w/2})`);
  a(b.h === 60, `height ${b.h}, not the 60 dragged`);
  a(b.w === 100, `width ${b.w}: a 50-unit pull from the centre should open 100`);
});

t("the centre handle is NOT trapped inside the parent", () => {
  /* The spec puts "constrained inward inside the existing shape" on the eight
     OUTER handles. The centre handle is described only as the anchor for
     "centered/concentric scaling" — and the concentric RING the same sentence
     asks for cannot be drawn if the box may never leave the parent. Clamping
     it made the centre handle the least useful of the nine. */
  const b = API.snap9Box(T, "c", T.w/2 + 400, T.h/2 + 300, { snap:px });
  a(b.w > T.w && b.h > T.h, `the centre handle stopped at the parent: ${b.w}x${b.h}`);
  a(near(b.x + b.w/2, T.w/2) && near(b.y + b.h/2, T.h/2), "it grew off-centre");
  a(b.x < 0 && b.y < 0, "it never crossed the parent's edge");
  // An edge midpoint is centred on ONE axis and is still an outer handle, so
  // it stays inside on both.
  const n = API.snap9Box(T, "n", T.w/2 + 400, 900, { snap:px });
  a(n.x >= -1e-9 && n.x + n.w <= T.w + 1e-9 && n.y + n.h <= T.h + 1e-9,
    `the n handle escaped: ${n.x},${n.y} ${n.w}x${n.h}`);
});

t("the centre handle scales concentrically, on both axes", () => {
  for (const [x,y] of [[200,150],[100,50],[10,190],[290,10]]){
    const b = API.snap9Box(T, "c", x, y, { snap:px });
    a(near(b.x + b.w/2, T.w/2) && near(b.y + b.h/2, T.h/2),
      `the centre drifted to ${b.x + b.w/2},${b.y + b.h/2}`);
  }
  // "If shapes are identical, it forms a concentric ring effect" — the same
  // proportions, centred, is the ring.
  const b = API.snap9Box(T, "c", T.w/2 + 75, T.h/2 + 50, { snap:px });
  a(near(b.w / b.h, T.w / T.h, 1e-9), `ratio ${b.w/b.h} vs the target's ${T.w/T.h}`);
  a(b.w === 150 && b.h === 100, `expected half the target, got ${b.w}x${b.h}`);
});

t("Shift squares it WITHOUT pushing it out of the target", () => {
  for (const k of SNAP9) for (const [x,y] of [[290,20],[20,190],[299,199],[0,0],[-400,90]]){
    const b = API.snap9Box(T, k, x, y, { snap:px, constrain:true });
    a(near(b.w, b.h, 1e-9), `${k} at ${x},${y} is not square: ${b.w}x${b.h}`);
    a(b.x >= -1e-9 && b.y >= -1e-9 && b.x + b.w <= T.w + 1e-9 && b.y + b.h <= T.h + 1e-9,
      `${k} at ${x},${y} squared its way out: ${b.x},${b.y} ${b.w}x${b.h}`);
  }
  // The SMALLER side is the one that fits; taking the larger is the fault.
  const b = API.snap9Box(T, "nw", 280, 40, { snap:px, constrain:true });
  a(b.w === 40, `expected the smaller side (40), got ${b.w}`);
});

t("the quantiser is applied, and the clamp still wins", () => {
  const b = API.snap9Box(T, "nw", 137, 62, { snap:snapGrid });
  a(b.w === 140 && b.h === 60, `expected the grid, got ${b.w}x${b.h}`);
  // Snapping outward must not be allowed to overshoot the target's edge.
  const wide = API.snap9Box({ w:95, h:95 }, "nw", 94, 94, { snap:snapGrid });
  a(wide.w <= 95 && wide.h <= 95, `the grid pushed the box out to ${wide.w}x${wide.h}`);
});

t("a minimum size is honoured and still stays inside", () => {
  const b = API.snap9Box(T, "c", T.w/2, T.h/2, { snap:px, min:4 });
  a(b.w >= 4 && b.h >= 4, `collapsed to ${b.w}x${b.h}`);
  a(b.x >= 0 && b.y >= 0 && b.x + b.w <= T.w && b.y + b.h <= T.h, "the floor pushed it out");
  const tiny = API.snap9Box({ w:2, h:2 }, "nw", 50, 50, { snap:px, min:4 });
  a(tiny.w <= 2 && tiny.h <= 2, `a 2x2 target produced ${tiny.w}x${tiny.h} — the floor beat the clamp`);
});

/* ---- rotated targets ---- */

t("world and local frames are inverses of each other", () => {
  for (const s of [T, TR, { x:-40, y:12, w:80, h:250, rot:-113 }])
    for (const [lx,ly] of [[0,0],[s.w,0],[0,s.h],[s.w,s.h],[s.w/2,s.h/2],[13,71]]){
      const wp = API.shapeLocalBoxToWorld(s, { x:lx, y:ly, w:0, h:0 });
      const back = API.shapeLocalPoint(s, wp.x, wp.y);
      a(near(back.x, lx, 0.75) && near(back.y, ly, 0.75),
        `rot ${s.rot}: ${lx},${ly} -> ${wp.x},${wp.y} -> ${back.x},${back.y}`);
    }
});

t("a box drawn inside a turned shape comes out turned with it", () => {
  const g = API.shapeLocalBoxToWorld(TR, { x:10, y:20, w:100, h:50 });
  a(g.rot === 37, `the new shape carries ${g.rot}°, not the target's 37°`);
  a(API.shapeLocalBoxToWorld(T, { x:10, y:20, w:100, h:50 }).rot === 0,
    "an unturned target handed on a rotation");
});

t("the inward constraint holds on a turned target too", () => {
  // Measured in the TARGET'S frame, which is the only frame in which "inside"
  // is a box comparison at all.
  for (const k of SNAP9.filter(k => k !== "c")) for (const [wx,wy] of [[-500,-500],[900,900],[250,250],[110,210]]){
    const lp = API.shapeLocalPoint(TR, wx, wy);
    const b = API.snap9Box(TR, k, lp.x, lp.y, { snap:px });
    a(b.x >= -1e-9 && b.y >= -1e-9 && b.x + b.w <= TR.w + 1e-9 && b.y + b.h <= TR.h + 1e-9,
      `${k} from world ${wx},${wy} escaped a turned target: ${b.x},${b.y} ${b.w}x${b.h}`);
  }
});

/* ---- wiring ---- */

const has = (re, m) => a(re.test(pro), m);

t("the handles show only while a tool is armed and a shape is hovered", () => {
  has(/if \(pendingShape && hoverShapeId != null && !dragCtx\)\{/,
    "the handles are not gated on an armed tool over a hovered shape");
  has(/data-s9="\$\{k\}"/, "the handles carry no anchor name");
  has(/ts && !ts\.locked/, "a locked shape still offers handles");
});

t("pressing a handle anchors the drag to it, and captures the target", () => {
  has(/const s9 = t\.dataset && t\.dataset\.s9;/, "the press does not look for a handle");
  has(/dragCtx\.s9 = s9; dragCtx\.s9t = s9t;/, "the target is not captured on the drag");
  const move = pro.slice(pro.indexOf('if (d.kind === "drawNew"){'));
  a(/if \(d\.s9\)\{/.test(move.slice(0, 3000)), "the drag does not route through the snapped path");
});

t("Alt is ignored once a handle has named the anchor", () => {
  const i = pro.indexOf("if (d.s9){");
  const j = pro.indexOf("scheduleRender(); return;", i);
  const body = pro.slice(i, j);
  a(!/altKey|fromCentre|centre:\s*centre/.test(body),
    "the snapped drag still reads a centre modifier — two controls for one decision");
  a(/constrain:e\.shiftKey/.test(body), "Shift no longer squares a snapped drag");
});

t("a turned target is quantised by pixel, an upright one by the grid", () => {
  has(/const q = t9\.rot \? \(v => Math\.round\(v\)\) : snap;/,
    "a turned target still snaps to a world grid its frame is not aligned to");
});

t("a click with no drag tucks the default size into the handle", () => {
  const i = pro.indexOf("if (!d.drew){");
  const body = pro.slice(i, pro.indexOf("d.geom = null;", i));
  a(/if \(d\.s9 && d\.s9t\)\{/.test(body), "a click on a handle ignores the handle");
  a(body.indexOf("isLinearDraw(d.s.type)) d.s.rot = 0") < body.indexOf("if (d.s9 && d.s9t)"),
    "the line reset runs after the snap and would undo the target's rotation");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

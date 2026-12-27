/* Resize, and the second radial repeat.

   Both reported from a browser. The resize "snaps and shakes", drags the whole
   shape along when you pull a side, and goes the wrong way once the shape is
   rotated. A second radial repeat announced copies that never appeared.

   The resize branch is lifted and run against real numbers, because every one
   of those three symptoms is a specific arithmetic mistake and none of them
   shows up in a test that only checks the width changed. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const branch = (head) => {
  const i = pro.indexOf(head);
  a(i > 0, `${head} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const grab = name => branch(`function ${name}(`);

/* Run the real resize branch. GRID is 10 and snapping is on, which is what
   makes the quantisation bugs visible. */
const RESIZE = branch('if (d.kind === "resize"){');
function resize(shape, dir, to, opts){
  const o = opts || {};
  const d = { kind:"resize", s:shape, dir, ox:shape.x, oy:shape.y, ow:shape.w, oh:shape.h,
              wx:o.fromX ?? 0, wy:o.fromY ?? 0 };
  const scope = {
    d, w: to, e: { shiftKey: !!o.shift }, renderAll(){}, scheduleRender(){},
    state: { lockWH: !!o.lock }, snapOn: o.snapOn !== false, GRID: 10,
    snap: v => (o.snapOn !== false ? Math.round(v/10)*10 : Math.round(v)),
    // The sticky centre anchor (click the centre mark). Off unless asked for,
    // so every assertion below is still about a corner-anchored resize.
    centreAnchorOn: () => !!o.sticky,
  };
  new Function("scope", `with(scope){ ${RESIZE.replace(/(?:renderAll|scheduleRender)\(\); return;\s*\}$/, "}")} }`)(scope);
  return shape;
}
/* Where a corner of the box actually sits on screen, rotation included. */
const worldCorner = (s, fx, fy) => {
  const cx = s.x + s.w/2, cy = s.y + s.h/2;
  const r = (s.rot||0)*Math.PI/180, cos = Math.cos(r), sin = Math.sin(r);
  const px = s.x + s.w*fx, py = s.y + s.h*fy;
  return { x: cx + (px-cx)*cos - (py-cy)*sin, y: cy + (px-cx)*sin + (py-cy)*cos };
};
const near = (v, want, tol, m) => a(Math.abs(v - want) <= (tol ?? 0.001), `${m}: got ${v}, expected ${want}`);

t("dragging the east handle doesn't drag the whole shape along", () => {
  // THE BUG: `s.x = snap(x)` ran on every drag, including directions that
  // never touch x. A shape at x=105 with the grid at 10 jumped to 100 the
  // instant you grabbed the east handle — and the left edge is supposed to be
  // the anchor.
  const s = { x:105, y:63, w:80, h:40, rot:0 };
  resize(s, "e", { x:60, y:0 });
  near(s.x, 105, 0, "the left edge moved while resizing from the right");
  near(s.y, 63, 0, "the top edge moved while resizing from the right");
  a(s.w > 80, `the width didn't grow: ${s.w}`);
});

t("the anchored edge doesn't shake as the other one moves", () => {
  // THE BUG: x snapped to the 10-grid while w only rounded to the pixel, so
  // the two edges quantised differently and the far edge jittered.
  const seen = new Set();
  for (let dx = 0; dx < 60; dx++){
    const s = { x:105, y:60, w:80, h:40, rot:0 };
    resize(s, "w", { x:-dx, y:0 });
    seen.add(s.x + s.w);                       // the anchored right edge
  }
  a(seen.size === 1, `the right edge took ${seen.size} different positions while dragging the left one`);
});

t("a rotated shape resizes along its own axis, not the screen's", () => {
  // THE BUG: the drag delta was in world space and added straight to the
  // width. At 90° the east handle points DOWN the screen, so pulling right
  // did nothing to the width and pulling down changed it by the wrong amount.
  const s = { x:0, y:0, w:100, h:50, rot:90 };
  resize(s, "e", { x:0, y:40 });               // at 90°, "east" points down-screen
  near(s.w, 140, 0.001, "dragging along the shape's own east didn't widen it");
  const flat = { x:0, y:0, w:100, h:50, rot:90 };
  resize(flat, "e", { x:40, y:0 });            // across the shape's axis
  near(flat.w, 100, 0.001, "dragging across the axis changed the width anyway");
});

t("a rotated shape keeps its anchored corner pinned on screen", () => {
  // The box turns about its own centre, so changing w moves the centre and
  // swings the anchored edge away unless it's compensated.
  for (const rot of [30, 90, 137, -45]){
    const s = { x:40, y:20, w:120, h:60, rot };
    const before = worldCorner(s, 0, 0);                  // top-left, the anchor for an SE drag
    resize(s, "se", { x:35, y:25 });
    const after = worldCorner(s, 0, 0);
    near(after.x, before.x, 0.001, `at ${rot}° the anchored corner slid in x`);
    near(after.y, before.y, 0.001, `at ${rot}° the anchored corner slid in y`);
    // Which way the box grows depends on where the shape's own axes point at
    // that angle; that it CHANGED, with the anchor pinned, is the property.
    a(s.w !== 120 || s.h !== 60, `at ${rot}° nothing resized at all`);
  }
});

t("the north-west handle pins the south-east corner, rotated or not", () => {
  for (const rot of [0, 62]){
    const s = { x:100, y:100, w:90, h:70, rot };
    const before = worldCorner(s, 1, 1);
    resize(s, "nw", { x:-20, y:-20 });
    const after = worldCorner(s, 1, 1);
    near(after.x, before.x, 0.001, `at ${rot}° the far corner moved in x`);
    near(after.y, before.y, 0.001, `at ${rot}° the far corner moved in y`);
  }
});

t("it still refuses to go below the minimum, without teleporting", () => {
  const s = { x:100, y:100, w:80, h:40, rot:0 };
  resize(s, "w", { x:500, y:0 });              // dragged the left edge way past the right
  a(s.w === 12, `width should clamp to 12, got ${s.w}`);
  near(s.x + s.w, 180, 0, "clamping moved the anchored right edge");
});

t("Shift still constrains the proportions", () => {
  const s = { x:0, y:0, w:100, h:50, rot:0 };
  resize(s, "se", { x:100, y:0 }, { shift:true });
  near(s.w/s.h, 2, 0.05, `aspect drifted to ${(s.w/s.h).toFixed(2)}`);
});

/* ---------- the second radial repeat ---------- */

t("a second repeat rebuilds instead of stacking invisibly", () => {
  // THE BUG: eight copies of eight shapes, 56 in all, every one landing
  // exactly on a shape that was already there. The toast said it worked and
  // the canvas didn't change by a pixel.
  const body = grab("radialRepeat");
  a(/const origin = s\.radialOf != null \? byId\(s\.radialOf\) : null;/.test(body),
    "a copy doesn't resolve back to the shape it came from");
  a(/state\.shapes = state\.shapes\.filter\(s => !\(s\.radialOf != null && ids\.has\(s\.radialOf\)\)\);/.test(body),
    "the previous copies aren't cleared before rebuilding");
  a(/cp\.radialOf = s\.id/.test(body), "copies aren't tagged, so a rebuild can't find them");
  a(/sel = new Set\(src\.map\(s => s\.id\)\);/.test(body),
    "the whole group stays selected, which hides the rotation handle and blocks a second Alt+drag");
});

t("rebuilding from a copy lands the same shapes as rebuilding from the source", () => {
  const place = new Function(grab("radialPlacements") + "\nreturn radialPlacements;")();
  const c = { x:100, y:100 };
  const once = place(c, c, { count:8, sweep:360 }).map(p => `${p.x.toFixed(3)},${p.y.toFixed(3)}`);
  // The old behaviour: repeat every shape of the result again.
  const all = [c, ...place(c, c, { count:8, sweep:360 })];
  const twice = [];
  for (const s of all) for (const q of place({ x:s.x, y:s.y }, c, { count:8, sweep:360 }))
    twice.push(`${q.x.toFixed(3)},${q.y.toFixed(3)}`);
  const existing = new Set([`${c.x.toFixed(3)},${c.y.toFixed(3)}`, ...once]);
  a(twice.every(k => existing.has(k)),
    "this test is wrong: the old double-repeat should have put every copy on an existing shape");
  a(twice.length === 56, `the old path made ${twice.length} invisible copies`);
});

/* ---------- the smaller reports ---------- */

t("a new shape comes in without a border", () => {
  const body = grab("makeShape");
  a(/stroke: def\.stroke \|\| \(\["line","icon","ml","frame","table","chart","equation"\]\.includes\(def\.t\) \? "#3B4252" : "none"\)/.test(body),
    "a plain shape still arrives with a border drawn on");
  a(/if \(def\.t === "line"\)\{ s\.fill="none"; s\.stroke = def\.stroke \|\| "#3B4252"/.test(body),
    "a line lost the stroke that IS the line");
});

t("the border width goes past 10", () => {
  a(/max="80" step="0\.5" data-p="strokeW"/.test(pro), "the slider still stops at 10");
  a(/max="400" step="0\.5" data-p="strokeW"/.test(pro), "there's no way to type a width past the slider's end");
});

t("clicking a library shape arms a tool instead of dropping one", () => {
  a(/armShapeTool\(defFromLibEl\(it\), it\)/.test(pro), "a click still inserts at the centre of the view");
  a(/if \(it\.dataset\.tpl\)\{ insertTemplate/.test(pro), "templates should still drop in — there's nothing to draw");
  const down = branch("if (pendingShape){");
  a(/dragCtx = \{ kind:"drawNew"/.test(down), "the press doesn't start drawing");
  a(/cancelShapeTool\(\);/.test(down), "the tool stays armed after one shape");
  const up = branch('if (d.kind === "drawNew"){\n    if (!d.drew)');
  a(/d\.s\.w = d\.def\.w; d\.s\.h = d\.def\.h;/.test(up), "a click with no drag leaves a 1px shape behind");
  a(/if \(pendingShape\)\{ cancelShapeTool\(\)/.test(pro), "Esc doesn't disarm it");
});

t("library thumbnails can't push their tile out of shape", () => {
  a(/min-width:0; min-height:0; overflow:hidden;/.test(pro),
    "a grid item's min-height:auto still lets a big image stretch the tile");
  a(/\.lib-item\.img img\{width:84%; height:84%; object-fit:contain/.test(pro),
    "the thumbnail is still sized by a percentage max-height that can't resolve");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

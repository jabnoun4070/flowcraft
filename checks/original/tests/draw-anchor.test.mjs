/* Wave 4c — the fixed-anchor drag engine: lines at any angle, and drawing
 * from the centre.
 *
 * Spec item 13: "Base all path generation on an initial anchor point P0
 * established at pointerdown, adjusting path endpoint P1 dynamically during
 * pointermove." Spec item 1: "Click 2 (Drag): continuously expands segment
 * distance and direction along the drag vector relative to Point A."
 *
 * The defect: `shapeMarkup`'s line case is
 * `<line x1="0" y1="${h/2}" x2="${w}" y2="${h/2}">` — a line is always
 * horizontal across its box — and `drawNew` built an axis-aligned box from two
 * corners, so the drag vector's DIRECTION was thrown away at creation.
 *
 * Everything here is measured on the line's WORLD ENDPOINTS, reconstructed
 * through the same box+rot transform the renderer uses. Asserting on `rot`
 * alone would pass on a box that is the wrong size or in the wrong place, and
 * the whole bug was that the box and the drag disagreed.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps = 1e-9) => Math.abs(x - y) <= eps;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* Search for "\nfunction NAME(" rather than "function NAME(" — the inlined
   FCBool block carries second definitions of several page functions and comes
   first in the file. */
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

/* Lift a braced block starting at the first `if (…){` that matches `head` AND
   whose body mentions `contains` — `d.kind === "drawNew"` appears in both the
   pointermove and the pointerup handlers. */
function branch(head, contains){
  let from = 0;
  for (;;){
    const i = pro.indexOf(head, from);
    if (i < 0) throw new Error("branch not found: " + head);
    for (let j = i + head.length; j < pro.length; j++){
      if (pro[j] !== "}") continue;
      const src = pro.slice(i, j + 1);
      try { new Function("d", "e", "w", src); } catch (e){ continue; }
      if (src.includes(contains)) return src;
      from = i + 1; j = pro.length; break;
    }
    if (from <= i) throw new Error("branch not found with marker: " + contains);
  }
}

const API = new Function([
  grab("isLinearDraw"), grab("lineDragBox"), grab("drawDragBox"),
  grab("drawNewPreviewMarkup"),
  "return { isLinearDraw, lineDragBox, drawDragBox, drawNewPreviewMarkup };",
].join("\n"))();

const snapGrid = v => Math.round(v / 10) * 10;   // the app's default, GRID = 10
const snapPx   = v => Math.round(v);             // snapOn === false

/* The renderer's own arithmetic, backwards: where do the two ends of the drawn
   line actually land? A line is drawn at y = h/2 from x = 0 to x = w, inside a
   group rotated by `rot` about the box centre. */
function lineEnds(g){
  const th = (g.rot || 0) * Math.PI / 180;
  const cx = g.x + g.w / 2, cy = g.y + g.h / 2;
  const c = Math.cos(th), s = Math.sin(th);
  return [{ x: cx - c * g.w / 2, y: cy - s * g.w / 2 },
          { x: cx + c * g.w / 2, y: cy + s * g.w / 2 }];
}
const dist = (u, v) => Math.hypot(u.x - v.x, u.y - v.y);
const angleOf = (u, v) => Math.atan2(v.y - u.y, v.x - u.x) * 180 / Math.PI;
/* x and y are rounded to whole pixels, so an endpoint can sit up to half a
   pixel off in each axis. That is a TRANSLATION of the whole box, which is why
   the direction assertions below are exact and only the positions are loose. */
const PLACE_TOL = Math.SQRT1_2 + 1e-9;

/* ---------------------------------------------------------------------------
   1. The line follows the drag. This is the bug.
--------------------------------------------------------------------------- */

t("a diagonal drag draws a diagonal line, not a horizontal one", () => {
  const g = API.lineDragBox(100, 100, 200, 200, { snap: snapGrid, h: 24 });
  a(g.rot !== 0, "the line came out horizontal — the drag direction was thrown away");
  const [A, B] = lineEnds(g);
  a(near(angleOf(A, B), 45, 1e-9), `the line points at ${angleOf(A, B)}°, not 45°`);
  a(dist(A, { x:100, y:100 }) <= PLACE_TOL, "the fixed end drifted off P0");
});

t("P0 stays put and the direction is exact, at every angle", () => {
  for (const deg of [0, 17, 30, 45, 90, 117, 135, 180, 213, 270, 315, 359, -30, -90, -135]){
    const th = deg * Math.PI / 180;
    const x = 300 + Math.cos(th) * 137, y = 300 + Math.sin(th) * 137;
    const g = API.lineDragBox(300, 300, x, y, { snap: snapGrid, h: 24 });
    const [A, B] = lineEnds(g);
    a(dist(A, { x:300, y:300 }) <= PLACE_TOL, `${deg}°: P0 moved by ${dist(A, {x:300,y:300})}`);
    const want = ((deg % 360) + 360) % 360;
    const got = ((angleOf(A, B) % 360) + 360) % 360;
    a(near(got, want, 1e-9), `${deg}°: drawn at ${got}°`);
    a(g.rot >= 0 && g.rot < 360, `${deg}°: rot is ${g.rot}, outside 0..360`);
  }
});

t("the length is the drag's length, quantised the way the rest of the app is", () => {
  const g = API.lineDragBox(0, 0, 137, 0, { snap: snapGrid, h: 24 });
  a(g.w === 140, `expected 140 on a 10px grid, got ${g.w}`);
  const gp = API.lineDragBox(0, 0, 137, 0, { snap: snapPx, h: 24 });
  a(gp.w === 137, `with snap off the length should be exact, got ${gp.w}`);
  const gd = API.lineDragBox(0, 0, 30, 40, { snap: snapPx, h: 24 });   // 3-4-5
  a(gd.w === 50, `a 50-unit diagonal drag gave a ${gd.w}-unit line`);
});

t("a horizontal drag still lands exactly on the grid", () => {
  const g = API.lineDragBox(100, 200, 240, 200, { snap: snapGrid, h: 24 });
  a(g.rot === 0, "a straight-right drag should carry no rotation at all");
  const [A, B] = lineEnds(g);
  a(A.x === 100 && A.y === 200, `left end at ${A.x},${A.y} — not exactly on P0`);
  a(B.x === 240 && B.y === 200, `right end at ${B.x},${B.y}`);
});

t("the box keeps the line's own thickness", () => {
  const g = API.lineDragBox(0, 0, 100, 100, { snap: snapGrid, h: 24 });
  a(g.h === 24, `the hit box came out ${g.h} tall instead of the line's 24`);
  const g1 = API.lineDragBox(0, 0, 100, 100, { snap: snapGrid });
  a(g1.h >= 1, "a missing default must not produce a zero-height box");
});

t("a drag of nothing produces no NaN and no angle", () => {
  const g = API.lineDragBox(50, 50, 50, 50, { snap: snapGrid, h: 24 });
  for (const k of ["x","y","w","h","rot"]) a(Number.isFinite(g[k]), `${k} is ${g[k]}`);
  a(g.rot === 0, "a zero-length drag invented a direction");
  a(g.w >= 1 && g.h >= 1, "a zero-length drag produced a degenerate box");
});

/* ---------------------------------------------------------------------------
   2. Shift constrains the angle, and keeps the length.
--------------------------------------------------------------------------- */

t("Shift holds the line to 15° steps", () => {
  for (const deg of [3, 8, 22, 38, 47, 91, 137, -7, -52]){
    const th = deg * Math.PI / 180;
    const g = API.lineDragBox(200, 200, 200 + Math.cos(th)*100, 200 + Math.sin(th)*100,
                              { snap: snapGrid, constrain: true, h: 24 });
    a(near(g.rot % 15, 0, 1e-9) || near(g.rot % 15, 15, 1e-9),
      `a ${deg}° drag came out at ${g.rot}°, which is not a multiple of 15`);
    const off = (((g.rot - deg + 180) % 360) + 360) % 360 - 180;   // into (-180, 180]
    a(Math.abs(off) <= 7.5 + 1e-9,
      `a ${deg}° drag snapped to ${g.rot}°, ${Math.abs(off)}° away — further than half a step`);
  }
});

t("Shift does not collapse the line as the pointer swings off the axis", () => {
  // Projecting the length onto the constrained axis was the alternative; at
  // 80° off it leaves almost nothing on screen and reads as the tool breaking.
  const th = 82 * Math.PI / 180;
  const g = API.lineDragBox(0, 0, Math.cos(th)*200, Math.sin(th)*200,
                            { snap: snapPx, constrain: true, h: 24 });
  a(g.w === 200, `the length became ${g.w} instead of the drag's 200`);
});

t("an unshifted drag is not quietly snapped to 15° anyway", () => {
  const g = API.lineDragBox(0, 0, 100, 13, { snap: snapPx, h: 24 });
  a(!near(g.rot % 15, 0, 1e-6), `a free drag landed on ${g.rot}°, a multiple of 15`);
});

/* ---------------------------------------------------------------------------
   3. Drawing from the centre (4c.2).
--------------------------------------------------------------------------- */

t("a centred box drag keeps its centre exactly on P0", () => {
  for (const [dx, dy] of [[60,40],[-60,40],[60,-40],[-60,-40],[35,35],[-12,90]]){
    const g = API.drawDragBox(200, 200, 200 + dx, 200 + dy, { snap: snapGrid, fromCentre: true });
    a(g.x + g.w/2 === 200 && g.y + g.h/2 === 200,
      `centre landed at ${g.x + g.w/2},${g.y + g.h/2} for a ${dx},${dy} drag`);
  }
});

t("a centred drag grows in both directions at once", () => {
  const g = API.drawDragBox(200, 200, 260, 240, { snap: snapGrid, fromCentre: true });
  a(g.w === 120 && g.h === 80, `expected 120x80, got ${g.w}x${g.h}`);
  const c = API.drawDragBox(200, 200, 260, 240, { snap: snapGrid });
  a(c.w === 60 && c.h === 40, `the corner drag changed too: ${c.w}x${c.h}`);
});

t("Shift+Alt means square AND centred, not one or the other", () => {
  const g = API.drawDragBox(200, 200, 260, 220, { snap: snapGrid, fromCentre: true, constrain: true });
  a(g.w === g.h, `not square: ${g.w}x${g.h}`);
  a(g.x + g.w/2 === 200 && g.y + g.h/2 === 200, "not centred on P0");
  a(g.w === 120, `the square should take the LARGER half-extent: got ${g.w}`);
});

t("a centred drag still lands its edges on the grid", () => {
  // P0 is snapped at pointerdown, so snapping the HALF-extent puts both edges
  // on the grid too — while snapping the two edges instead would drift the
  // centre by half a square, which is the one thing this mode must not do.
  const g = API.drawDragBox(200, 200, 200 + 63, 200 + 27, { snap: snapGrid, fromCentre: true });
  for (const v of [g.x, g.y, g.x + g.w, g.y + g.h])
    a(v % 10 === 0, `edge at ${v} is off the grid`);
  a(g.x + g.w/2 === 200 && g.y + g.h/2 === 200, "the centre drifted off P0");
});

t("a centred LINE drag makes P0 its middle", () => {
  /* DIAGONAL on purpose. The horizontal version of this test could not see a
     fault in the y half at all — `sin(0)` is zero, so a centre that grows from
     the wrong end vertically is indistinguishable from a correct one. That
     fixture rule has now cost this project twice. */
  const g = API.lineDragBox(300, 300, 300 + 30, 300 + 40, { snap: snapGrid, fromCentre: true, h: 24 });
  const [A, B] = lineEnds(g);
  const mid = { x:(A.x+B.x)/2, y:(A.y+B.y)/2 };
  a(dist(mid, { x:300, y:300 }) <= PLACE_TOL, `the midpoint sits at ${mid.x},${mid.y}, not on P0`);
  a(g.w === 100, `a 50-unit drag from the centre should give a 100-unit line, got ${g.w}`);
  a(near(angleOf(A, B), angleOf({x:300,y:300}, {x:330,y:340}), 1e-9), "the direction was lost");
  a(A.y < 300 && B.y > 300, "both ends fell on the same side of P0 — it is not the middle");
});

t("the corner branch is untouched — the old arithmetic, exactly", () => {
  // The reference is the code that was inline in `drawNew` before this change.
  const old = (ox, oy, x, y, sq, snap) => {
    const x1 = Math.min(ox, x), y1 = Math.min(oy, y);
    const x2 = Math.max(ox, x), y2 = Math.max(oy, y);
    let W = snap(x2) - snap(x1), H = snap(y2) - snap(y1);
    if (sq){ const k = Math.max(W, H); W = k; H = k; }
    return { x: snap(x1), y: snap(y1), w: Math.max(1, W), h: Math.max(1, H) };
  };
  let n = 0;
  for (const sn of [snapGrid, snapPx]) for (const sq of [false, true])
    for (const dx of [-137, -41, -3, 0, 7, 62, 155]) for (const dy of [-91, -22, 0, 5, 48, 129]){
      const got = API.drawDragBox(123, 77, 123 + dx, 77 + dy, { snap: sn, constrain: sq });
      const want = old(123, 77, 123 + dx, 77 + dy, sq, sn);
      for (const k of ["x","y","w","h"])
        a(got[k] === want[k], `drag ${dx},${dy} sq=${sq}: ${k} ${got[k]} vs ${want[k]}`);
      n++;
    }
  a(n === 168, `expected 168 comparisons, ran ${n}`);
});

/* ---------------------------------------------------------------------------
   4. The handler routes to it — the engine being right is only half.
--------------------------------------------------------------------------- */

const MOVE = branch('if (d.kind === "drawNew"){', "d.geom = g");

function runMove(opts){
  const o = opts || {};
  const calls = [];
  const stub = name => (ox, oy, x, y, cfg) => {
    calls.push({ name, ox, oy, x, y, cfg });
    return name === "line"
      ? { x:1, y:2, w:3, h:4, rot:33, len: o.len === undefined ? 99 : o.len }
      : { x:5, y:6, w: o.w === undefined ? 99 : o.w, h: o.h === undefined ? 99 : o.h };
  };
  const d = { kind:"drawNew", s:{ type: o.type || "rect", rot: 7 }, def:{ h:24 },
              ox:10, oy:20, drew:false };
  const fn = new Function("d", "e", "w", "snap", "isLinearDraw", "lineDragBox",
                          "drawDragBox", "scheduleRender", MOVE);
  fn(d, { shiftKey:!!o.shift, altKey:!!o.alt, ctrlKey:!!o.ctrl, metaKey:!!o.meta },
     { x:100, y:200 }, snapGrid, API.isLinearDraw, stub("line"), stub("box"), () => {});
  return { d, calls };
}

t("a line drag is routed to the line engine, a rect drag is not", () => {
  a(runMove({ type:"line" }).calls[0].name === "line", "a line went through the box engine");
  a(runMove({ type:"rect" }).calls[0].name === "box", "a rect went through the line engine");
  a(runMove({ type:"ellipse" }).calls[0].name === "box", "an ellipse went through the line engine");
});

t("the anchor passed in is P0, not the pointer", () => {
  // Both engines, or a fault in one call is invisible behind the other.
  for (const type of ["rect", "line"]){
    const { calls } = runMove({ type });
    a(calls[0].ox === 10 && calls[0].oy === 20, `${type}: P0 is not the press point`);
    a(calls[0].x === 100 && calls[0].y === 200, `${type}: P1 is not the current pointer`);
  }
});

t("the result is written onto the shape, rotation included", () => {
  const { d } = runMove({ type:"line" });
  a(d.s.x === 1 && d.s.y === 2 && d.s.w === 3 && d.s.h === 4, "the box was not applied");
  a(d.s.rot === 33, `rot stayed ${d.s.rot} — the angle never reaches the shape`);
});

t("a box drag does not write a rotation", () => {
  const { d } = runMove({ type:"rect" });
  a(d.s.rot === 7, `rot became ${d.s.rot}; an undefined angle must not land on the shape`);
});

t("Shift constrains and Alt centres, and both reach the engine", () => {
  for (const type of ["rect", "line"]){
    a(runMove({ type, shift:true }).calls[0].cfg.constrain === true, `${type}: Shift is not passed through`);
    a(!runMove({ type }).calls[0].cfg.constrain, `${type}: an unshifted drag arrives constrained`);
    a(runMove({ type, alt:true }).calls[0].cfg.fromCentre === true, `${type}: Alt is not passed through`);
    a(!runMove({ type }).calls[0].cfg.fromCentre, `${type}: a plain drag arrives centred`);
  }
});

t("Ctrl and ⌘ centre too — Alt may never reach the page", () => {
  // 1.6's open question is whether GNOME/KDE swallow Alt+drag. A feature keyed
  // only to Alt would be dead on arrival there and read as a bug in itself.
  a(runMove({ ctrl:true }).calls[0].cfg.fromCentre === true, "Ctrl+drag does not centre");
  a(runMove({ meta:true }).calls[0].cfg.fromCentre === true, "⌘+drag does not centre");
});

t("the line's height comes from the definition", () => {
  a(runMove({ type:"line" }).calls[0].cfg.h === 24, "the line's box height is not passed in");
});

t("`drew` is measured along the line, and across the box", () => {
  a(runMove({ type:"line", len: 3 }).d.drew === false, "a 3px line counts as drawn");
  a(runMove({ type:"line", len: 40 }).d.drew === true, "a 40px line does not count as drawn");
  a(runMove({ type:"rect", w:2, h:2 }).d.drew === false, "a 2x2 box counts as drawn");
  a(runMove({ type:"rect", w:2, h:40 }).d.drew === true, "a tall thin box does not count as drawn");
  a(runMove({ type:"rect", w:40, h:2 }).d.drew === true, "a wide flat box does not count as drawn");
});

t("the drag geometry is kept for the readout, and cleared when the drag ends", () => {
  a(runMove({ type:"line" }).d.geom, "nothing is stored for the overlay to draw");
  a(runMove({ type:"line", alt:true }).d.centre === true, "the centre flag is not recorded");
  const up = branch('if (d.kind === "drawNew"){', "d.def.w");
  a(/d\.geom = null/.test(up), "the readout would survive the pointer coming up");
  a(/isLinearDraw\(d\.s\.type\)\) d\.s\.rot = 0/.test(up),
    "a click too short to draw leaves a stale angle on the default line");
  a(/d\.s\.w = d\.def\.w; d\.s\.h = d\.def\.h;/.test(up), "a click with no drag leaves a 1px shape");
});

/* ---------------------------------------------------------------------------
   5. The readout.
--------------------------------------------------------------------------- */

const previewOf = (geom, centre) =>
  API.drawNewPreviewMarkup({ geom, centre, ox:100, oy:100 }, 1);

/* The label is compared as a whole text node. A substring test cannot tell
   `90°` from `-90°`, which is exactly the mistake the angle convention below
   is there to prevent. */
const labelOf = m => (m.match(/>([^<>]*)<\/text>/) || [null, null])[1];

t("a line reports its length and angle", () => {
  const m = previewOf(API.lineDragBox(100, 100, 200, 100, { snap: snapGrid, h:24 }));
  a(labelOf(m) === "100 px · 0°", `label reads "${labelOf(m)}"`);
});

t("the angle shown is the one the panel will show", () => {
  /* Clockwise-positive, 0° pointing right: `rot`, not its negation. It
     disagrees with Illustrator, which would show 315° for a drag up and to the
     right, and agrees with the Rotation field beside it — which is the number
     the user sees the instant the pointer comes up. */
  const down = API.lineDragBox(100, 100, 100, 200, { snap: snapGrid, h:24 });
  a(down.rot === 90, `a downward drag stored ${down.rot}, not the 90 the panel shows`);
  a(labelOf(previewOf(down)) === "100 px · 90°", `label reads "${labelOf(previewOf(down))}"`);
  const upRight = API.lineDragBox(100, 100, 100 + 70.71, 100 - 70.71, { snap: snapPx, h:24 });
  a(upRight.rot === 315, `expected 315 (the panel's reading), got ${upRight.rot}`);
  a(labelOf(previewOf(upRight)) === "100 px · 315°",
    `label reads "${labelOf(previewOf(upRight))}" — Illustrator's 45° would be wrong here`);
});

t("a box reports its size instead", () => {
  const m = previewOf(API.drawDragBox(100, 100, 220, 180, { snap: snapGrid }));
  a(labelOf(m) === "120 × 80", `label reads "${labelOf(m)}"`);
  a(!/°/.test(m), "a rectangle has no angle to report");
});

t("a centred drag says so, and marks P0 differently", () => {
  const g = API.drawDragBox(100, 100, 160, 140, { snap: snapGrid, fromCentre:true });
  const on = previewOf(g, true), off = previewOf(g, false);
  a(/from centre/.test(on), "the mode is invisible");
  a(!/from centre/.test(off), "a plain drag claims to be centred");
  a(/<line /.test(on) && !/<circle /.test(on), "P0 is not marked with a cross");
  a(/<circle /.test(off) && !/<line /.test(off), "P0 is not marked with a dot");
});

t("the readout draws nothing when there is nothing to report", () => {
  a(API.drawNewPreviewMarkup({ ox:0, oy:0 }, 1) === "", "a drag with no geometry still draws");
  a(/pointer-events="none"/.test(previewOf(API.drawDragBox(0,0,50,50,{snap:snapPx}))),
    "the readout would swallow the pointer");
});

t("the overlay calls it, and only while something is being drawn", () => {
  const re = /if \(dragCtx && dragCtx\.kind === "drawNew" && dragCtx\.drew\) m \+= drawNewPreviewMarkup\(dragCtx, hz\);/;
  a(re.test(pro), "the readout is never drawn");
  a(pro.indexOf("function renderOverlay(") < pro.indexOf("drawNewPreviewMarkup(dragCtx"),
    "the call is not inside renderOverlay");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

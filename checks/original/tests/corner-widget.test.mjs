/* Live-corner widget geometry: the diamond must sit INSIDE the shape,
   along the angle bisector, at the current radius distance. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const src = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

const grab = name => {
  const i = src.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
const cornerWidgetPos = new Function(grab("cornerWidgetPos") + "\nreturn cornerWidgetPos;")();

const SQ = [[0,0],[100,0],[100,60],[0,60]];
const inside = (x,y) => x >= -0.01 && x <= 100.01 && y >= -0.01 && y <= 60.01;

t("widget sits inside the shape for every corner", () => {
  for (let i = 0; i < 4; i++){
    const [x,y] = cornerWidgetPos(SQ, i, 14);
    a(inside(x,y), `corner ${i} widget at (${x.toFixed(1)}, ${y.toFixed(1)}) is outside`);
  }
});

t("widget distance from the corner equals the radius", () => {
  for (let i = 0; i < 4; i++){
    const r = 20;
    const [x,y] = cornerWidgetPos(SQ, i, r);
    const d = Math.hypot(x - SQ[i][0], y - SQ[i][1]);
    a(Math.abs(d - r) < 0.01, `corner ${i}: distance ${d.toFixed(2)} should be ${r}`);
  }
});

t("zero radius still places the widget visibly (min 1px)", () => {
  const [x,y] = cornerWidgetPos(SQ, 0, 0);
  const d = Math.hypot(x, y);
  a(d >= 0.99, `should be nudged off the corner, got ${d.toFixed(3)}`);
  a(inside(x,y), "still inside");
});

t("bisector points inward, not outward", () => {
  // top-left corner of a rect: the bisector should head down-right
  const [x,y] = cornerWidgetPos(SQ, 0, 14);
  a(x > 0 && y > 0, `top-left widget should go inward, got (${x.toFixed(1)}, ${y.toFixed(1)})`);
  // bottom-right should head up-left
  const [x2,y2] = cornerWidgetPos(SQ, 2, 14);
  a(x2 < 100 && y2 < 60, `bottom-right should go inward, got (${x2.toFixed(1)}, ${y2.toFixed(1)})`);
});

t("works on a triangle (acute corners)", () => {
  const TRI = [[50,0],[100,60],[0,60]];
  for (let i = 0; i < 3; i++){
    const [x,y] = cornerWidgetPos(TRI, i, 10);
    a(Number.isFinite(x) && Number.isFinite(y), `corner ${i} produced NaN`);
    a(y >= -0.01 && y <= 60.01, `corner ${i} escaped vertically: ${y.toFixed(1)}`);
  }
});

t("collinear points do not divide by zero", () => {
  const FLAT = [[0,0],[50,0],[100,0],[100,60],[0,60]];
  const [x,y] = cornerWidgetPos(FLAT, 1, 10);   // the straight-through point
  a(Number.isFinite(x) && Number.isFinite(y), `NaN at collinear point: ${x}, ${y}`);
});

t("no NaN across radii and shapes", () => {
  for (const shape of [SQ, [[50,0],[100,60],[0,60]], [[0,0],[100,0],[100,60]]])
    for (const r of [0, 1, 14, 200, 5000])
      for (let i = 0; i < shape.length; i++){
        const [x,y] = cornerWidgetPos(shape, i, r);
        a(Number.isFinite(x) && Number.isFinite(y), `shape/${i}/r=${r} -> ${x},${y}`);
      }
});

/* wiring */
t("widget markup, drag and cycle are all wired", () => {
  a(src.includes('data-cw="'), "widgets carry a data-cw index");
  a(src.includes('kind:"corner"'), "pointerdown starts a corner drag");
  a(src.includes('d.kind === "corner"'), "pointermove handles the corner drag");
  a(src.includes('d.kind==="corner"'), "pointerup commits it to undo");
  a(src.includes("cycleCornerStyle"), "double-click cycles the style");
  a(src.includes("cornerToolBtn"), "toolbar button exists");
});

t("drag clamps the radius to half the shorter adjacent edge", () => {
  a(src.includes("eLen((i-1+n)%n)/2"), "no clamp against the previous edge");
  a(src.includes("eLen(i)/2"), "no clamp against the next edge");
});

t("dragging to zero returns the corner to sharp", () => {
  a(src.includes('if (r === 0) c.s = "none"'), "zero radius should reset the style");
});


/* rotation */
const toLocalPoint = new Function(grab("toLocalPoint") + "\nreturn toLocalPoint;")();

t("rotated shapes: world->local round-trips exactly", () => {
  const sh = { x:100, y:100, w:200, h:120, rot:45 };
  const rad = 45 * Math.PI/180;
  const toWorld = (px,py) => {
    const dx = px - sh.w/2, dy = py - sh.h/2;
    return [sh.x + sh.w/2 + dx*Math.cos(rad) - dy*Math.sin(rad),
            sh.y + sh.h/2 + dx*Math.sin(rad) + dy*Math.cos(rad)];
  };
  for (const [lx,ly] of [[0,0],[200,0],[200,120],[0,120],[57,33]]){
    const [wx,wy] = toWorld(lx,ly);
    const [bx,by] = toLocalPoint(sh, wx, wy);
    a(Math.hypot(bx-lx, by-ly) < 0.001, `(${lx},${ly}) round-trip error ${Math.hypot(bx-lx,by-ly).toFixed(3)}`);
  }
});

t("unrotated shapes pass through unchanged", () => {
  const [x,y] = toLocalPoint({ x:50, y:60, w:100, h:80 }, 150, 140);
  a(x === 100 && y === 80, `expected [100,80], got [${x},${y}]`);
});

t("drag uses the inverse rotation, not naive subtraction", () => {
  a(src.includes("toLocalPoint(s, w.x, w.y)"), "pointerdown must un-rotate");
  a(src.includes("toLocalPoint(sh, w.x, w.y)"), "pointermove must un-rotate");
});

console.log(`\n${pass} passed, ${fail} failed`);

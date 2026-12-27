/* Wave 5.1 / spec item 6 — custom border pattern brushes.
 *
 * "Extend path stroke rendering to support custom repeating elements (SVG
 * path/icon, text, or image) mapped along path parametric length t with
 * spacing, scale, and tangent rotation controls."
 *
 * "Along parametric LENGTH" is the claim under test, and it is the one that is
 * easy to get wrong: placing by point index instead bunches the markers
 * wherever the outline happened to be finely flattened — dense in a rounded
 * rectangle's corners, sparse along its sides. Every spacing assertion here is
 * therefore made on the DISTANCES BETWEEN CONSECUTIVE MARKERS, measured on
 * outlines that are deliberately uneven in point density.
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
const brushMarkers = new Function(grab("brushMarkers") + "\nreturn brushMarkers;")();

const gaps = ms => ms.slice(1).map((q, i) => Math.hypot(q.x - ms[i].x, q.y - ms[i].y));

/* A straight run whose POINTS are wildly uneven — tight for the first quarter,
   loose for the rest. Anything that walks by index will bunch here. */
const lumpy = () => {
  const pts = [];
  for (let i = 0; i <= 100; i++) pts.push([i * 0.25, 0]);      // 0..25, 100 points
  for (let i = 1; i <= 5; i++)   pts.push([25 + i * 15, 0]);   // 25..100, 5 points
  return pts;
};
const rect = (w, h) => [[0,0],[w,0],[w,h],[0,h]];

/* ---------------------------------------------------------------------------
   Spacing along arc length
--------------------------------------------------------------------------- */

t("markers are spaced by LENGTH, not by point index", () => {
  const ms = brushMarkers(lumpy(), false, 10);
  a(ms.length >= 9, `only ${ms.length} markers on a 100-unit run at 10 apart`);
  for (const g of gaps(ms))
    a(near(g, 10, 0.51), `gap of ${g} — the walk is following points, not distance`);
});

t("the spacing setting is the spacing you get", () => {
  for (const step of [5, 12, 25, 40]){
    const ms = brushMarkers([[0,0],[300,0]], false, step);
    for (const g of gaps(ms)) a(near(g, step, 1e-9), `asked ${step}, got ${g}`);
    a(ms.length === Math.floor(300/step) + 1, `${ms.length} markers at ${step} apart on 300`);
  }
});

t("the first marker sits at the start of an open run", () => {
  const ms = brushMarkers([[10,20],[110,20]], false, 25);
  a(near(ms[0].x, 10) && near(ms[0].y, 20), `first marker at ${ms[0].x},${ms[0].y}`);
});

t("nothing runs off the end of an open path", () => {
  for (const step of [7, 13, 60, 99, 140]){
    const ms = brushMarkers([[0,0],[100,0]], false, step);
    for (const q of ms) a(q.x >= -1e-9 && q.x <= 100 + 1e-9, `marker at ${q.x} left the path`);
    a(ms.length >= 1, `${step}: no markers at all`);
  }
});

/* ---------------------------------------------------------------------------
   Closed outlines — the seam
--------------------------------------------------------------------------- */

t("a closed outline is walked all the way round, including the last side", () => {
  // A 100x100 square is 400 round. Walking only the stored points would stop
  // at the fourth corner and miss the run back to the first.
  const ms = brushMarkers(rect(100,100), true, 40);
  a(ms.length === 10, `${ms.length} markers on a 400-long perimeter at 40 apart`);
  const total = gaps(ms).reduce((x,y)=>x+y, 0);
  a(total < 400 && total > 300, `markers span ${total} — they do not go round`);
});

t("a closed outline evens out its spacing so the seam does not show", () => {
  /* The one join a border brush must not show: at an exact spacing the last
     gap is whatever is left over, right at the start point.

     Measured on a CIRCLE, not on the square this test first used. Round a
     square the straight-line distance between two markers that straddle a
     corner is shorter than the distance along the outline, so the gaps looked
     uneven — 40 against 57 — when the spacing along the path was in fact
     perfectly even. The test was measuring chords and claiming they were arcs.
     On a circle every consecutive chord is equal by symmetry, so an uneven
     seam is the only thing that can make them differ. */
  const circle = Array.from({length:240}, (_,i) => {
    const th = i/240*Math.PI*2; return [Math.cos(th)*100, Math.sin(th)*100];
  });
  const ms = brushMarkers(circle, true, 60);            // 628 round: 60 leaves a stub
  const back = Math.hypot(ms[0].x - ms[ms.length-1].x, ms[0].y - ms[ms.length-1].y);
  const all = gaps(ms).concat([back]);
  const lo = Math.min(...all), hi = Math.max(...all);
  a(hi / lo < 1.03, `gaps run from ${lo.toFixed(1)} to ${hi.toFixed(1)} — the seam has a short gap`);
});

t("an OPEN run keeps the exact spacing instead of evening it out", () => {
  // The two rules differ on purpose: an open border has no seam to hide, and
  // silently stretching the gap would ignore the number the user typed.
  for (const g of gaps(brushMarkers([[0,0],[250,0]], false, 60)))
    a(near(g, 60, 1e-9), `an open run stretched its spacing to ${g}`);
});

t("the evened spacing stays close to what was asked for", () => {
  for (const step of [17, 33, 55]){
    const ms = brushMarkers(rect(100,100), true, step);
    const g = gaps(ms)[0];
    a(Math.abs(g - step) / step < 0.5, `asked ${step}, spread to ${g}`);
  }
});

t("a closed run does not put two markers on top of each other at the seam", () => {
  const ms = brushMarkers(rect(100,100), true, 40);
  const back = Math.hypot(ms[0].x - ms[ms.length-1].x, ms[0].y - ms[ms.length-1].y);
  a(back > 1, `the first and last markers are ${back} apart — the seam is doubled`);
});

/* ---------------------------------------------------------------------------
   Tangent rotation
--------------------------------------------------------------------------- */

t("each marker faces along the outline", () => {
  a(near(brushMarkers([[0,0],[100,0]], false, 25)[1].ang, 0, 1e-6), "a rightward run is not 0°");
  a(near(brushMarkers([[0,0],[0,100]], false, 25)[1].ang, 90, 1e-6), "a downward run is not 90°");
  a(near(Math.abs(brushMarkers([[100,0],[0,0]], false, 25)[1].ang), 180, 1e-6), "a leftward run is not 180°");
});

t("the angle turns with the outline, corner by corner", () => {
  // Round a square, each side should report its own direction.
  const ms = brushMarkers(rect(120,120), true, 10);
  const dirs = new Set(ms.map(q => Math.round(q.ang / 90) * 90).map(x => ((x % 360) + 360) % 360));
  a(dirs.size >= 4, `only ${dirs.size} directions round a square: ${[...dirs]}`);
});

t("the marker at the seam sees BOTH sides of the join", () => {
  /* Without wrapping the tangent window round the join, the first marker on a
     closed path measures over a clamped half-window and reports the direction
     of the following side ALONE.

     Measured at a CORNER, not on a circle. On a smooth curve the clamped
     half-window is wrong by only a fraction of a degree — the circle version
     of this test could not see the fault at all and a sabotage walked through
     it. A square's seam sits on a 90° corner, where the difference is 45°. */
  const ms = brushMarkers(rect(100,100), true, 50);
  a(near(ms[0].x, 0) && near(ms[0].y, 0), `the seam marker is not on the corner: ${ms[0].x},${ms[0].y}`);
  // The side leaving the corner runs +x (0°); the side arriving runs -y (-90°).
  const bisector = -45;
  a(Math.abs(ms[0].ang - bisector) < 10,
    `the seam marker faces ${ms[0].ang}° — it should split the corner at ${bisector}°, `
    + `not follow one side`);
});

/* ---------------------------------------------------------------------------
   Degenerate input
--------------------------------------------------------------------------- */

t("nothing sensible in, nothing broken out", () => {
  for (const bad of [null, [], [[1,1]], [[5,5],[5,5]]])
    a(Array.isArray(brushMarkers(bad, false, 10)) && brushMarkers(bad, false, 10).length === 0,
      `${JSON.stringify(bad)} produced markers`);
  for (const step of [0, -5, undefined, NaN]){
    const ms = brushMarkers([[0,0],[100,0]], false, step);
    a(ms.length > 0 && ms.length <= 400, `spacing ${step} produced ${ms.length} markers`);
    a(ms.every(q => Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.ang)),
      `spacing ${step} produced non-finite markers`);
  }
});

t("a tiny spacing on a long path is capped rather than left to run away", () => {
  const ms = brushMarkers([[0,0],[100000,0]], false, 1);
  a(ms.length <= 400, `${ms.length} markers — one bad slider drag would freeze the canvas`);
});

/* ---------------------------------------------------------------------------
   Wiring
--------------------------------------------------------------------------- */

const has = (re, m) => a(re.test(pro), m);

t("the brush is a stroke style, rendered live, not a scatter command", () => {
  has(/const brush = hasBrush\(s\) \? brushMarkup\(s, forExport\) : "";/,
    "the brush is not built inside shapeMarkup");
  has(/\$\{hit\}\$\{body\}\$\{brush\}/, "the brush is not drawn with the shape");
  // shapeMarkup IS the exporter, so an SVG export gets it with no extra code.
  a(/function shapeMarkup\(s, forExport=false\)/.test(pro), "shapeMarkup lost its export flag");
});

t("the brush REPLACES the plain border unless asked otherwise", () => {
  has(/if \(brush && !s\.brush\.keepStroke\) s = \{ \.\.\.s, stroke:"none" \};/,
    "a plain border still draws underneath the repeats");
  const i = pro.indexOf("const brush = hasBrush(s)");
  const j = pro.indexOf('if (brush && !s.brush.keepStroke)');
  a(i < j, "the stroke is cleared before the brush is built — it borrows that colour");
});

t("all four element sources from the spec are there", () => {
  for (const k of ["icon", "text", "image"])
    a(new RegExp(`b\\.kind === "${k}"`).test(pro), `${k} elements are not supported`);
  const m = pro.match(/const BRUSH_PATHS = \{[\s\S]*?\};/);
  a(m, "there are no built-in SVG path markers");
  a((m[0].match(/^\s+\w+:\s+"M/gm) || []).length >= 4, `only ${m[0]} marker paths`);
});

t("it is off by default and lives on the shape, not on a global", () => {
  const m = pro.match(/const BRUSH_DEFAULTS = Object\.freeze\(\{[\s\S]*?\}\)/);
  a(m && /on:false/.test(m[0]), `the brush is on by default: ${m && m[0]}`);
  has(/const b = sh\.brush = \{ \.\.\.BRUSH_DEFAULTS, \.\.\.\(sh\.brush \|\| \{\}\) \}/,
    "the settings are not written onto the selected shape");
  has(/sh\.brush/, "there is no per-shape brush at all");
});

t("dragging a slider is one undo step, not one per pixel", () => {
  has(/if \(!brushDragging\)\{ pushHistory\(\); brushDragging = true; \}/,
    "every pointer sample pushes history and buries the undo stack");
  has(/inp\.addEventListener\("pointerup", \(\) => \{ brushDragging = false; \}\)/,
    "the drag never ends, so the next change is not undoable separately");
});

t("the outline is taken in the shape's OWN frame", () => {
  const g = grab("shapeLocalPolys");
  a(/x:0, y:0, w:s\.w, h:s\.h, rot:0/.test(g),
    "the outline is measured in world space and would not line up with the drawn shape");
  a(!/flipH/.test(g),
    "the flip is baked in as well as being on the group transform — it would cancel out");
});

t("the panel only offers it where it means something", () => {
  const g = grab("brushRow");
  a(/if \(!single/.test(g), "a mixed selection gets sliders for a border that does not exist");
  a(/"image","text","emoji","ml","equation","table","chart","svggroup"/.test(g),
    "shapes with no outline still offer a border brush");
  a(pro.split("${brushRow(s, shapes.length === 1)}").length - 1 === 2,
    "the brush row is missing from one of the two Fill & border panels");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

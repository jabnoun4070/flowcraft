/* Curves come back rough after every operation but Outline Stroke — N+69.
 *
 * REPORTED FROM A BROWSER, after Shape Builder: "the rough surfaces came back".
 *
 * MEASURED on the reported document. The same spoke region, simplified two
 * ways:
 *
 *     as Shape Builder does it :  8 anchors,  3 of the 7 near the tip are CORNERS
 *     at the outline tolerance : 20 anchors,  0 corners
 *
 * N+68 fixed this by tightening the simplify tolerance AT ONE CALL SITE.
 * `ringsToPathShape` has EIGHT callers and seven still use the boolean
 * tolerance: Shape Builder, both boolean paths, the knife, the eraser, blend
 * and release-compound. Patching each one is not the fix either — Shape Builder
 * mixes outlined strokes with ordinary shapes in a single operation, so there
 * is no right answer per CALL, only per RING POINT.
 *
 * TWO CANDIDATE FIXES WERE RULED OUT BY MEASUREMENT, not by argument:
 *
 *   "derive the tolerance from how densely the ring is sampled" — a rounded
 *   rect's ring has a median point spacing of 1.57px, an outlined stroke's
 *   1.98px, an ellipse's 4.18px. The ordinary shape is sampled MORE finely
 *   than the thing that needed protecting, so spacing cannot separate them.
 *
 *   "pass the outline tolerance from each caller" — that is N+68, and this
 *   report is the same fault arriving from a second caller one session later.
 *
 * SO: the geometry declares what it is, once, where it is made. `capArc` knows
 * it is emitting an arc. The precedent is already load-bearing in this
 * codebase — `buildArrangement` writes `crossing` on nodes where more than two
 * edges meet and `fitHandles` reads it to force a corner however shallow the
 * turn. This is the same channel, in the other direction.
 *
 * The channel was traced end to end before any of this was written:
 *
 *     rdp                      keeps the SAME point objects   (61 of 61 marks)
 *     mergeFaces               emits the node objects         (marks survive)
 *     buildArrangement         makes FRESH [x,y] nodes        (marks LOST)
 *     crossing, end to end     2 nodes marked -> 6 in output  (channel works)
 *
 * One gap, in one function.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   does not exist .. capArc's mark; the arrangement carrying it; fitHandles
 *                     honouring it
 *   behaviour ...... the end-to-end one: a cap through the arrangement comes
 *                    back smooth
 *   green guards ... a genuine corner is still sharp, a crossing still beats
 *                    the mark, and booleans on rectangles are unchanged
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
const constOf = n => (pro.match(new RegExp(`const ${n} = [0-9.]+;`)) || [""])[0];
const CONSTS = pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS"));
const NAMES = ["widthProfileStops","widthProfileOn","widthAt","variableStrokeRings","strokeOutlineRings",
  "outlineRingsFor","resolveInwardOffset","ringCollapsed","offsetRebounded","offsetPolyFn","offsetPolyXY",
  "capArc","capArcSteps","wpResample","polyArcT","subpathRing","ringArea","polyArea","pointInPoly",
  "distToPolyEdge","faceInteriorPoint","islandInteriorPoint","pL2W","segCtrls","cubicAt","ringsToD",
  "mergeStraddledCorners","openEndHandles","ringsToPathShape","refitPathBox","pathLocalBBox"];
const F = new Function("FCBool", "rdp", "makeShape", "toEditablePath",
  [CONSTS, constOf("CAP_ARC_TOL"), ...NAMES.map(grab), `return {${NAMES.join(",")}};`].join("\n"))(
  FCBool, FCBool.rdp,
  (d, cx, cy) => ({ id: 1, type: "path", w: d.w, h: d.h, x: cx - d.w/2, y: cy - d.h/2, rot: 0,
                    subpaths: [], fill: "#000", stroke: "none", strokeW: 0 }),
  s => s.type === "path" ? JSON.parse(JSON.stringify(s))
     : (() => { throw new Error("toEditablePath reached for " + s.type); })());

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
const wedge = (len, sw) => ({ id: 1, type: "path", x: 0, y: 0, w: len, h: 100, rot: 0,
  fill: "none", stroke: "#333", strokeW: sw, dash: "solid", opacity: 1,
  subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }],
  widthProfile: { on: true, preset: "wedge" } });
const marked = pts => pts.filter(q => q && q.arc).length;

/* ---- CONTROL: the channel is real, and the gap is where it was traced ---- */
t("CONTROL: rdp keeps the same point objects, so a mark rides through it free", () => {
  const ring = [];
  for (let i = 0; i < 60; i++){
    const th = i/60 * Math.PI * 2, q = [200 + 80*Math.cos(th), 200 + 80*Math.sin(th)];
    q.arc = true; ring.push(q);
  }
  /* At 0.35 this circle keeps every point — rdp measures deviation from the
     CHORD between survivors, not the local sagitta, so a big smooth circle
     survives a tight tolerance intact. Ran that way first and the control
     failed on its own arithmetic. A coarse tolerance is what makes it drop
     points, which is what this control needs to see. */
  const kept = FCBool.rdp(ring.concat([ring[0]]), 6);
  a(kept.length > 4 && kept.length < ring.length, `rdp kept ${kept.length} of ${ring.length + 1}`);
  a(marked(kept) === kept.length, `only ${marked(kept)} of ${kept.length} survivors kept the mark`);
});

t("CONTROL: the crossing channel already reaches the output, so this is an extension not an invention", () => {
  const ring = [];
  for (let i = 0; i < 60; i++){
    const th = i/60 * Math.PI * 2;
    ring.push([200 + 80*Math.cos(th), 200 + 80*Math.sin(th)]);
  }
  const sq = [[200,120],[400,120],[400,280],[200,280]];      // genuinely straddles it
  const arr = FCBool.buildArrangement([ring, sq], { open: [] });
  a(arr.nodes.filter(n => n.crossing).length >= 2,
    "no node was marked as a crossing — the fixture does not cross, so nothing here measures anything");
  let out = 0;
  for (let i = 0; i < arr.faces.length; i++)
    for (const r of (FCBool.mergeFaces(arr, [i]) || []))
      out += r.filter(q => q.crossing).length;
  a(out >= 2, `the crossing mark reached ${out} output points`);
});

/* ---- RED, "does not exist yet" ------------------------------------------ */
t("capArc says its points are on an arc", () => {
  const pts = F.capArc([0,0], [-10,0], [0,-40], [0,40], 40);
  a(pts.length > 4, `capArc returned ${pts.length} points`);
  a(marked(pts) === pts.length, `${marked(pts)} of ${pts.length} cap points carry the mark`);
});

t("an outlined stroke's cap keeps the mark all the way to its rings", () => {
  const R = F.outlineRingsFor(wedge(600, 96))[0];
  const m = marked(R);
  a(m > 10, `only ${m} of ${R.length} ring points are marked as arc`);
  a(m < R.length, `every point is marked — the straight flanks are not arcs, so this measures nothing`);
});

t("buildArrangement carries the mark onto the nodes it makes", () => {
  /* The one gap, traced before writing any of this: rdp keeps the same
     objects and mergeFaces emits the node objects, but buildArrangement
     builds fresh [x,y] pairs and every mark stopped there. */
  const R = F.outlineRingsFor(wedge(600, 96))[0];
  const box = [[-200, 20], [400, 20], [400, 80], [-200, 80]];
  const arr = FCBool.buildArrangement([R, box], { open: [] });
  a(arr.nodes.filter(n => n.arc).length > 5,
    `${arr.nodes.filter(n => n.arc).length} of ${arr.nodes.length} nodes carry the mark`);
  let out = 0, tot = 0;
  for (let i = 0; i < arr.faces.length; i++)
    for (const r of (FCBool.mergeFaces(arr, [i]) || [])){ tot += r.length; out += marked(r); }
  a(out > 5, `the mark reached ${out} of ${tot} output points`);
});

t("fitHandles fits handles on a marked point even when the turn is sharp", () => {
  /* A coarse arc: five chords over 180 degrees turn 36 degrees each, past the
     32-degree corner threshold. Unmarked they are corners — that is the whole
     reported fault — and marked they must not be. */
  const arc = [], hw = 40;
  for (let i = 0; i <= 5; i++){
    const th = Math.PI/2 + Math.PI * (i/5);
    arc.push([hw*Math.cos(th), hw*Math.sin(th)]);
  }
  const ring = [[-60, hw], ...arc, [-60, -hw]];
  const plain = FCBool.fitHandles(ring.map(q => [q[0], q[1]]), { cornerDeg: 32 });
  const inner = (r) => r.slice(2, -2);
  a(inner(plain).some(q => !q.sm),
    "an unmarked coarse arc came back smooth, so this fixture cannot show the fix");
  const tagged = ring.map(q => { const c = [q[0], q[1]]; c.arc = true; return c; });
  const fitted = FCBool.fitHandles(tagged, { cornerDeg: 32 });
  const sharp = inner(fitted).filter(q => !q.sm).length;
  a(sharp === 0, `${sharp} marked arc points still came back sharp`);
  for (const q of inner(fitted))
    a(q.hi && q.ho && Number.isFinite(q.hi.x) && Number.isFinite(q.ho.y),
      "a marked point was called smooth but got no handles");   // rule 9
});

/* ---- RED, behaviour: the reported case, end to end ---------------------- */
t("a cap that has been through the arrangement comes back smooth", () => {
  /* The reported operation in miniature: an outlined tapered stroke cut by a
     box, rebuilt the way Shape Builder rebuilds it — at the BOOLEAN tolerance,
     which is the point. Before the fix the tip came back with corners in the
     middle of its arc. */
  /* A THIN stroke, because the fault is a small-radius one: at hw=48 the cap
     already survived the boolean tolerance (0.094px, no corners) and the
     fixture proved nothing. hw=7 is where rdp's turn angle crosses
     fitHandles' 32-degree threshold. Swept to find where: hw=12 came back
     with no sharp cap anchors at all, hw=7 with two, hw=5 with FOUR of five.
     A fixture at hw=48 or even hw=12 would have gone green before the fix and
     proved nothing (rule 18). */
  const R = F.outlineRingsFor(wedge(600, 10))[0];
  const box = [[-200, -40], [300, -40], [300, 140], [-200, 140]];
  const arr = FCBool.buildArrangement([R, box], { open: [] });
  const area = r => { let s = 0; for (let i = 0, n = r.length; i < n; i++){
    const u = r[i], v = r[(i+1)%n]; s += u[0]*v[1] - v[0]*u[1]; } return Math.abs(s/2); };
  let best = -1, ba = 0;
  for (let i = 0; i < arr.faces.length; i++){
    const rs = FCBool.mergeFaces(arr, [i]) || [];
    const s = rs.reduce((t2, r) => t2 + area(r), 0);
    if (s > ba && s < 1e5){ ba = s; best = i; }
  }
  a(best >= 0, "no face came out of the arrangement");
  const rings = FCBool.mergeFaces(arr, [best]);
  const sh = F.ringsToPathShape(rings, { fill: "#333" });     // boolean tolerance, deliberately
  const c = [0, 50], hw = 5;
  const sp = sh.subpaths[0];
  const cap = sp.pts.filter(q => {
    const W = [sh.x + q.x*sh.w, sh.y + q.y*sh.h];
    return Math.abs(Math.hypot(W[0]-c[0], W[1]-c[1]) - hw) < 0.8;
  });
  a(cap.length >= 4, `only ${cap.length} anchors landed on the cap`);
  const sharp = cap.filter(q => !q.sm).length;
  /* Two is the ceiling and it is not arbitrary: the arc's two ENDS meet the
     straight flanks and are genuine corners there. Anything beyond that is a
     corner in the middle of a curve. */
  a(sharp <= 2, `${sharp} of ${cap.length} cap anchors came back sharp`);
});

t("a HOLE keeps the mark too — it comes out of a different walk", () => {
  /* `mergeFaces` emits a picked region from the MERGE walk, but a nested face
     that was not picked becomes a hole and comes from `arr.faces[c].ring` —
     the FACE walk, a separate loop. Sabotaging that one survived every
     assertion here until this existed, and it is the same family as the
     long-standing `_sabotage-knife-corner` survivor "the face walk copies its
     nodes, so a hole loses the mark". A round hole faceting is the reported
     fault turned inside out. */
  const circle = [];
  for (let i = 0; i < 48; i++){
    const th = i/48 * Math.PI * 2;
    const q = [200 + 30*Math.cos(th), 200 + 30*Math.sin(th)];
    q.arc = true; circle.push(q);
  }
  const box = [[100,100],[300,100],[300,300],[100,300]];
  const arr = FCBool.buildArrangement([box, circle], { open: [] });
  const area = r => { let t2 = 0; for (let i = 0, n = r.length; i < n; i++){
    const u = r[i], v = r[(i+1)%n]; t2 += u[0]*v[1] - v[0]*u[1]; } return Math.abs(t2/2); };
  let outer = -1, ba = 0;
  for (let i = 0; i < arr.faces.length; i++){
    const rs = FCBool.mergeFaces(arr, [i]) || [];
    const s2 = rs.reduce((t2, r) => t2 + area(r), 0);
    if (s2 > ba && s2 < 1e6){ ba = s2; outer = i; }
  }
  a(outer >= 0, "no face came out");
  const rings = FCBool.mergeFaces(arr, [outer]) || [];
  a(rings.length >= 2, `expected an outline and a hole, got ${rings.length} ring(s)`);
  const hole = rings.reduce((m, r) => area(r) < area(m) ? r : m);
  a(hole.length > 8, `the hole has only ${hole.length} points`);
  a(marked(hole) === hole.length,
    `${marked(hole)} of ${hole.length} hole points kept the mark`);
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: a genuine CORNER is still sharp — the mark is not a blanket smoother", () => {
  const sq = [[0,0],[100,0],[100,100],[0,100]].map(q => { const c = [q[0], q[1]]; return c; });
  const fitted = FCBool.fitHandles(sq, { cornerDeg: 32 });
  a(fitted.every(q => !q.sm), "a square came back with smooth corners");
});

t("GUARD: a CROSSING still beats the mark, however smooth the arc it sits on", () => {
  /* Where two shapes cross, the vertex is a corner at any angle — that rule
     predates this one and must keep winning, or every boolean of two circles
     rounds off at the join. */
  const arc = [];
  for (let i = 0; i <= 6; i++){
    const th = Math.PI * (i/6);
    const q = [40*Math.cos(th), 40*Math.sin(th)]; q.arc = true; arc.push(q);
  }
  arc[3].crossing = true;
  const fitted = FCBool.fitHandles(arc, { cornerDeg: 32 });
  a(fitted[3].sm !== true, "a crossing on a marked arc was smoothed away");
});

t("GUARD: an ordinary boolean on rectangles is untouched", () => {
  const A = [[0,0],[100,0],[100,100],[0,100]];
  const B = [[50,50],[150,50],[150,150],[50,150]];
  const arr = FCBool.buildArrangement([A, B], { open: [] });
  const rings = FCBool.mergeFaces(arr, [0]) || [];
  a(rings.length >= 1, "two overlapping rectangles produced no face");
  const sh = F.ringsToPathShape(rings, { fill: "#000" });
  a(sh.subpaths[0].pts.every(q => !q.sm),
    "a rectangular boolean came back with smooth corners");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

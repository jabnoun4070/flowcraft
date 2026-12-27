/* The radial fan's hub, and what it does to the Shape Builder — N+66.
 *
 * REPORTED FROM A BROWSER, as two things: "the centre of the repeat fan is not
 * perfectly aligned, there is a circle in the middle", and — on a rectangle
 * plus that same fan — "these shapes don't overlap".
 *
 * MEASURED FIRST, and they are ONE fault with two faces on it.
 *
 * (a) `radialAnchorPoint` picks its pivot on the AXIS-ALIGNED bounding box, so
 *     for any rotated source the nine anchors are no longer points on the
 *     shape. Running the real placement arithmetic and reading the radius of
 *     the circle the copies' inner ends land on:
 *
 *         line, rot 0,  anchor w       ->  0.0000 px
 *         line, rot 0,  anchor nw      -> 20.0000 px   (a line sits at h/2)
 *         line, rot 10, anchor w       -> 26.2777 px
 *         line, rot 30, anchor w       -> 75.6637 px
 *
 * (b) The arrangement welds cutter ends only below about 1e-4 px. A spoke that
 *     stops in mid-air is a dangling edge and divides nothing, so the moment
 *     the hub is not exact every spoke stops cutting. Rectangle plus 18 spokes:
 *
 *         hub gap 0      -> 18 faces        hub gap 1e-4 -> 11 faces
 *         hub gap 1e-6   -> 18 faces        hub gap 1e-3 ->  1 face
 *         hub gap 0.01 .. 5 px              ->  1 face
 *
 * A thousandth of a pixel. So (a)'s 26px circle is 26,000x what (b) tolerates,
 * and the report about the fan's centre and the report about the Shape Builder
 * are the same sentence said twice.
 *
 * The message is wrong twice over as well: the shapes plainly DO overlap. What
 * failed is that the cutters do not close a region.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   behaviour ...... the tip scatter on a rotated source and on a corner
 *                    anchor; the fan dividing a rectangle at all; the wording
 *                    of the refusal
 *   does not exist .. radialPivot, weldOpenEnds
 *   green guards ... the axis-aligned + edge-anchor case that already worked,
 *                    the exact-hub arrangement, and the refusals that are
 *                    still correct
 *
 * No async tests, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=… node …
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
const constOf = name => {
  const m = pro.match(new RegExp(`const ${name} = [^;]+;`));
  return m ? m[0] : "";
};
const frozenOf = name => {
  const i = pro.indexOf(`const ${name} = Object.freeze(`);
  if (i < 0) return "";
  const s = pro.indexOf("(", i);
  let d = 0, j = s;
  while (true){ if (pro[j] === "(") d++; else if (pro[j] === ")"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1) + ";";
};

/* Enough DOMParser for the <line>/<rect> that shapePath emits. toEditablePath
   goes through real markup, so stubbing the parser keeps that route honest
   rather than hand-feeding subpaths the app never produces. */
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

const DEPS = ["radialAnchorPoint", "radialPivot", "radialPlacements", "pL2W", "pW2L",
  "shapesBBox", "shapeCorners", "shapeRings", "shapeOpenPolys", "subpathRing",
  "toEditablePath", "nonPathType", "shapePath", "svgMarkupToSubpaths", "segCtrls",
  "cubicAt", "rectCornerPath", "cornerPath", "parsePathD", "arcToCubics",
  "weldOpenEnds", "sbFaceArea", "sbBuild", "usableRings"];

function app(shapes, selIds){
  const log = { toasts: [] };
  const sc = {
    state: { shapes: shapes.slice(), conns: [], nextId: 1000 },
    sel: new Set(selIds || []),
    sbArr: null, sbShapes: [], sbCutters: [], sbPicked: new Set(), sbHover: -1, sbPaint: 0,
    toast: m => log.toasts.push(String(m)),
    byId: id => sc.state.shapes.find(s => s.id === id),
    FCBool, DOMParser: FakeDOMParser,
    KAPPA: 0.5522847498307936,
  };
  const src = [
    frozenOf("RADIAL_ANCHORS"), frozenOf("RADIAL_DEFAULTS"),
    constOf("SB_WELD_TOL"), constOf("SB_MIN_FACE_AREA"),
    ...DEPS.map(grab),
    "let radialOpts = { ...RADIAL_DEFAULTS };",
  ].join("\n");
  const api = new Function("sc", `with(sc){ ${src}
    return { radialPivot, radialAnchorPoint, radialPlacements, pL2W, shapeRings,
             shapeOpenPolys, weldOpenEnds, sbBuild, bboxOf: shapesBBox,
             get sbArr(){ return sbArr; }, get sbCutters(){ return sbCutters; } }; }`)(sc);
  return { api, sc, log };
}

const RADIAL_XY = { nw:[0,0], n:[.5,0], ne:[1,0], w:[0,.5], center:[.5,.5],
                    e:[1,.5], sw:[0,1], s:[.5,1], se:[1,1] };
const LINE = (id, x, y, w, h, rot) => ({ id, type: "line", x, y, w, h, rot: rot || 0,
  fill: "none", stroke: "#333", strokeW: 12, dash: "solid", opacity: 1,
  widthProfile: { on: true, preset: "wedge" } });
const RECT = (id, x, y, w, h) => ({ id, type: "rect", x, y, w, h, rot: 0,
  fill: "#e44", stroke: "none", strokeW: 0, dash: "solid", opacity: 1, radius: 8 });

/* The measure: lay a fan out with the REAL placement arithmetic, then read the
   radius of the circle the copies' inner ends land on. Zero means they meet. */
function tipScatter(api, s, anchor, count, tip){
  const [tx, ty] = tip || [0, 0.5];
  const o = { count, sweep: 360, spin: true, scale: 1, fade: 1, anchor, px: 0, py: 0 };
  const pivot = api.radialPivot([s], o);
  const c = { x: s.x + s.w/2, y: s.y + s.h/2 };
  const tips = [ api.pL2W(s, tx, ty) ];
  for (const pl of api.radialPlacements(c, pivot, o)){
    const cp = { ...s };
    cp.w = Math.max(1, s.w*pl.scale); cp.h = Math.max(1, s.h*pl.scale);
    cp.x = pl.x - cp.w/2; cp.y = pl.y - cp.h/2;
    cp.rot = (((s.rot||0) + pl.deg) % 360 + 360) % 360;
    tips.push(api.pL2W(cp, tx, ty));
  }
  const mx = tips.reduce((t, q) => t + q.x, 0)/tips.length;
  const my = tips.reduce((t, q) => t + q.y, 0)/tips.length;
  return Math.max(...tips.map(q => Math.hypot(q.x - mx, q.y - my)));
}
/* The same fan, as real shapes, so the Shape Builder can be run on it. */
function fanShapes(api, s, anchor, count){
  const o = { count, sweep: 360, spin: true, scale: 1, fade: 1, anchor, px: 0, py: 0 };
  const pivot = api.radialPivot([s], o);
  const c = { x: s.x + s.w/2, y: s.y + s.h/2 };
  const out = [s];
  let id = s.id;
  for (const pl of api.radialPlacements(c, pivot, o)){
    const cp = { ...s, id: ++id + 100 };
    cp.w = Math.max(1, s.w*pl.scale); cp.h = Math.max(1, s.h*pl.scale);
    cp.x = pl.x - cp.w/2; cp.y = pl.y - cp.h/2;
    cp.rot = (((s.rot||0) + pl.deg) % 360 + 360) % 360;
    out.push(cp);
  }
  return out;
}

/* ---- CONTROL: the measure can tell a good hub from a bad one ------------- */
t("CONTROL: the scatter measure reads zero on a hub that meets and non-zero on one that does not", () => {
  const { api } = app([], []);
  const s = LINE(1, 100, 200, 300, 40, 0);
  const good = tipScatter(api, s, "w", 18);
  const bad  = tipScatter(api, s, "center", 18);
  a(good < 1e-6, `an edge anchor on an unrotated line should meet exactly, measured ${good}`);
  a(bad > 100, `pivoting on the MIDPOINT should scatter by half the length, measured ${bad}`);
});

/* ---- RED, behaviour: the anchor must be a point on the SHAPE ------------- */
t("a rotated source still fans about its own end", () => {
  const { api } = app([], []);
  const bad = [];
  for (const rot of [10, 30, 45, 60, 135, 200]){
    const r = tipScatter(api, LINE(1, 100, 200, 300, 40, rot), "w", 18);
    if (r > 1e-6) bad.push(`rot=${rot} scattered ${r.toFixed(4)}px`);
  }
  a(!bad.length, `the pivot left the shape: ${bad.join("; ")}`);
});

t("every edge and corner anchor lands ON the shape, not on its bounding box", () => {
  /* Generated over the whole anchor set rather than the one that was reported
     (rule 67). `nw` scatters by h/2 even at rot 0, which is the version of
     this fault that needs no rotation at all to appear. */
  const { api } = app([], []);
  const s = LINE(1, 100, 200, 300, 40, 25);
  const bad = [];
  for (const k of ["nw","n","ne","w","center","e","sw","s","se"]){
    const p = api.radialPivot([s], { anchor: k, px: 0, py: 0 });
    const q = api.pL2W(s, ...RADIAL_XY[k]);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d > 1e-9) bad.push(`${k} is ${d.toFixed(4)}px off the shape`);
  }
  a(!bad.length, bad.join("; "));
});

/* An arm whose TIP is off the frame's mid-height by `off` of the height. That
   is what an outlined variable-width stroke actually gives you: the reported
   fan's arms each carry their tip 1.508px below the mid-right of their own
   frame, measured in the source file BEFORE any boolean ran. `off` = 0 is the
   case where the frame anchor and the shape's own extremity COINCIDE, which is
   the fixture that cannot tell the two rules apart (rule 72) and is therefore
   the guard, not the test. */
const ARM = (id, x, y, w, h, rot, off) => ({ id, type: "path", x, y, w, h, rot: rot || 0,
  fill: "#3B4252", stroke: "none", strokeW: 0, dash: "solid", opacity: 1,
  subpaths: [{ closed: true, pts: [
    { x: 0, y: 0,          hi: null, ho: null, sm: false },
    { x: 1, y: 0.5 + off,  hi: null, ho: null, sm: false },
    { x: 0, y: 1,          hi: null, ho: null, sm: false },
  ] }] });

t("a fan of tapered arms meets at ONE point, not on a circle", () => {
  /* THE REPORTED FAULT, second time round. N+66 took the anchor off the
     axis-aligned bounding box and onto the shape's own FRAME, which fixed the
     rotated case. It did not fix this one: the frame's mid-right is not the
     arm's tip when the geometry inside the frame is not centred on it, and
     every copy is then placed perfectly around the wrong centre.

     Measured in the user's source file, before Shape Builder or Crop touched
     it: eight tips on a circle of radius 1.5086px, spread 0.0005px, bearings
     exactly 45 degrees apart. */
  const { api } = app([], []);
  const off = 1.508 / 14;
  const s = ARM(1, 2303, 493, 307.278, 14, 0, off);
  const scatter = tipScatter(api, s, "e", 8, [1, 0.5 + off]);
  a(scatter < 1e-6, `the tips land on a circle of radius ${scatter.toFixed(4)}px`);
});

t("the scatter tracks HOW FAR off-centre the tip is", () => {
  /* Rule 66: a number that does not move when the thing it measures moves is
     not measuring it. Swept across the offset, the OLD rule returns the offset
     back; the new one returns zero at every offset. */
  const { api } = app([], []);
  const rows = [];
  for (const off of [0, 0.02, 0.05, 0.1077, 0.2]){
    const s = ARM(1, 2303, 493, 307.278, 14, 0, off);
    rows.push([off, tipScatter(api, s, "e", 8, [1, 0.5 + off])]);
  }
  const worst = Math.max(...rows.map(r => r[1]));
  a(worst < 1e-6,
    "scatter still tracks the offset: " +
    rows.map(([o, v]) => `off ${(o*14).toFixed(2)}px -> ${v.toFixed(4)}`).join(", "));
});

/* A closed path that FILLS its frame — every frame anchor is on the geometry
   already, so the old rule and the new one agree at all nine. */
const BOXPATH = (id, x, y, w, h, rot) => ({ id, type: "path", x, y, w, h, rot: rot || 0,
  fill: "#3B4252", stroke: "none", strokeW: 0, dash: "solid", opacity: 1,
  subpaths: [{ closed: true, pts: [
    { x: 0, y: 0, hi: null, ho: null, sm: false },
    { x: 1, y: 0, hi: null, ho: null, sm: false },
    { x: 1, y: 1, hi: null, ho: null, sm: false },
    { x: 0, y: 1, hi: null, ho: null, sm: false },
  ] }] });

t("GUARD: a shape whose extremities ARE the frame anchors is pivoted exactly as before", () => {
  /* The other half of rule 72, and the fixture matters. A TRIANGLE is the wrong
     guard here — it has nothing at the middle of its top edge, so its `n`
     anchor is SUPPOSED to move, and using one only proves the fixture was
     chosen badly. A path that fills its frame agrees at all nine, so this can
     only ever catch the new rule moving something it should not. */
  const { api } = app([], []);
  const bad = [];
  for (const rot of [0, 37, 90, 214]){
    const s = BOXPATH(1, 2303, 493, 307.278, 14, rot);
    for (const k of ["nw","n","ne","w","center","e","sw","s","se"]){
      const p = api.radialPivot([s], { anchor: k, px: 0, py: 0 });
      const q = api.pL2W(s, ...RADIAL_XY[k]);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d > 1e-9) bad.push(`rot ${rot} ${k} moved ${d.toFixed(4)}px`);
    }
  }
  a(!bad.length, bad.join("; "));
});

t("an anchor over empty space moves ONTO the shape — the intended change", () => {
  /* The flip side, pinned on purpose rather than discovered later. A wedge has
     nothing at the middle of its top edge; the frame's `n` anchor sits in fresh
     air beside the shape and fanning about it throws the copies wide. The new
     rule returns the wedge's actual topmost vertex. */
  const { api } = app([], []);
  const s = ARM(1, 2303, 493, 307.278, 14, 0, 0);       // (0,0) (1,0.5) (0,1)
  const n = api.radialPivot([s], { anchor: "n", px: 0, py: 0 });
  const want = api.pL2W(s, 0, 0);
  a(Math.hypot(n.x - want.x, n.y - want.y) < 1e-9,
    `n landed at (${n.x.toFixed(3)},${n.y.toFixed(3)}), not on the wedge's top vertex`);
  const frame = api.pL2W(s, 0.5, 0);
  a(Math.hypot(n.x - frame.x, n.y - frame.y) > 1,
    "n is still the frame anchor — this fixture cannot show the change");
  /* The CENTRE has no direction, so there is nothing to support against and it
     must not move. On this wedge the centroid is (0.333, 0.5), a third of the
     length away from the frame centre — so unlike the box path above, this
     fixture can actually tell the two apart (rule 18). */
  const c = api.radialPivot([s], { anchor: "center", px: 0, py: 0 });
  const cf = api.pL2W(s, 0.5, 0.5);
  a(Math.hypot(c.x - cf.x, c.y - cf.y) < 1e-9,
    `centre drifted ${Math.hypot(c.x - cf.x, c.y - cf.y).toFixed(3)}px, probably to the centroid`);
});

t("on a wide flat shape, NORTH-EAST is nearly due east — the frame sets the direction", () => {
  /* The anchor direction has to be measured in WORLD units, not in the frame's
     normalised ones, because normalised space is sheared by w/h. On a 400x10
     shape the frame's ne corner lies at (+200, -5) from the centre: 1.4 degrees
     above the horizontal, not 45. Two candidate vertices that the two readings
     rank DIFFERENTLY (rule 72) — one 2px to the right of centre, one 5px above
     it — and only the sheared reading picks the high one. */
  const { api } = app([], []);
  const s = { id: 1, type: "path", x: 0, y: 0, w: 400, h: 10, rot: 0,
    fill: "#3B4252", stroke: "none", strokeW: 0, dash: "solid", opacity: 1,
    subpaths: [{ closed: true, pts: [
      { x: 0.505, y: 0.5, hi: null, ho: null, sm: false },   // 2px right of centre
      { x: 0.5,   y: 0,   hi: null, ho: null, sm: false },   // 5px above centre
      { x: 0,     y: 1,   hi: null, ho: null, sm: false },
    ] }] };
  const p = api.radialPivot([s], { anchor: "ne", px: 0, py: 0 });
  const right = api.pL2W(s, 0.505, 0.5), up = api.pL2W(s, 0.5, 0);
  a(Math.hypot(p.x - right.x, p.y - right.y) < 1e-9,
    `ne landed on the point ${Math.hypot(p.x - up.x, p.y - up.y) < 1e-9 ? "ABOVE" : "neither"} the centre`);
});

t("GUARD: the anchor still lands on the frame for a shape with no subpaths", () => {
  /* A line, a rect and an ellipse fill their frames by definition, so there is
     no geometry to support against and the frame anchor is already right. */
  const { api } = app([], []);
  const bad = [];
  for (const s of [LINE(1, 100, 200, 300, 40, 25), RECT(2, 40, 40, 120, 60)]){
    for (const k of ["nw","n","ne","w","center","e","sw","s","se"]){
      const p = api.radialPivot([s], { anchor: k, px: 0, py: 0 });
      const q = api.pL2W(s, ...RADIAL_XY[k]);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d > 1e-9) bad.push(`${s.type} ${k} moved ${d.toFixed(4)}px`);
    }
  }
  a(!bad.length, bad.join("; "));
});

t("the nudge still applies on top of the anchor", () => {
  const { api } = app([], []);
  const s = LINE(1, 100, 200, 300, 40, 25);
  const base = api.radialPivot([s], { anchor: "w", px: 0, py: 0 });
  const moved = api.radialPivot([s], { anchor: "w", px: 17, py: -9 });
  a(Math.abs(moved.x - base.x - 17) < 1e-9 && Math.abs(moved.y - base.y + 9) < 1e-9,
    `the nudge did not compose: ${JSON.stringify(base)} -> ${JSON.stringify(moved)}`);
});

/* ---- RED, behaviour: the fan has to actually cut ------------------------- */
function faces(api, shapes){
  const rings = shapes.map(s => api.shapeRings(s));
  const { usable } = FCBool.usableRings(rings);
  const cut = [];
  for (const s of shapes) cut.push(...api.shapeOpenPolys(s));
  const arr = FCBool.buildArrangement(usable.map(u => u.rings).flat(), { open: cut });
  return arr.faces ? arr.faces.length : 0;
}

t("a fan of spokes divides the rectangle it sits on", () => {
  /* The spokes must REACH PAST the rectangle's edge. A fan entirely inside it
     is a tree — every outer end dangles too — and it divides nothing however
     exact its hub: the first version of this fixture used 280px spokes on a
     600px rectangle and measured 2 faces, which is the fixture failing to set
     up the thing under test rather than the code failing (rule 18). */
  const { api } = app([], []);
  const fan = fanShapes(api, LINE(1, 300, 280, 600, 40, 17), "w", 18);
  const n = faces(api, [RECT(1, 0, 0, 600, 600), ...fan]);
  a(n >= 18, `18 spokes over a rectangle produced ${n} face${n === 1 ? "" : "s"}`);
});

t("the arrangement survives a hub that is a fraction of a pixel out", () => {
  /* Even with the anchor fixed, nothing guarantees the placement lands
     bit-exact — a scaled fan moves every tip by construction. Sweep the gap
     rather than testing one value (rule 66). */
  const { api } = app([], []);
  const rect = RECT(1, 0, 0, 600, 600);
  const spokes = gap => {
    const out = [];
    for (let i = 0; i < 18; i++){
      const t = i * 20 * Math.PI/180, ca = Math.cos(t), sa = Math.sin(t);
      out.push([[300 + gap*ca, 300 + gap*sa], [300 + 500*ca, 300 + 500*sa]]);
    }
    return out;
  };
  const { usable } = FCBool.usableRings([api.shapeRings(rect)]);
  const rings = usable.map(u => u.rings).flat();
  /* The tolerance is a SEPARATION budget between two ends, so a hub whose ends
     sit on a circle of radius r has its widest pair 2r apart and needs
     2r <= SB_WELD_TOL. Sweeping past that and expecting a weld measured
     "gap 0.2 -> 15 faces" and read as a failure; it is the ceiling doing its
     job, and the sweep is bounded at it rather than the assertion widened. */
  const tolSrc = /const SB_WELD_TOL = ([0-9.]+)/.exec(pro);
  const TOL = tolSrc ? Number(tolSrc[1]) : 0.25;
  const bad = [];
  for (const gap of [0, 1e-6, 1e-4, 1e-3, 0.01, 0.05, TOL/4, TOL/2 - 1e-6]){
    const welded = api.weldOpenEnds(spokes(gap));
    const arr = FCBool.buildArrangement(rings, { open: welded });
    const n = arr.faces ? arr.faces.length : 0;
    if (n < 18) bad.push(`gap ${gap} -> ${n} faces`);
  }
  a(!bad.length, `sub-pixel hub gaps still collapse the arrangement: ${bad.join("; ")}`);
  /* And the ceiling is real, not decorative: a hub out by more than the budget
     is a placement fault and must NOT be silently dragged together. */
  /* ABSOLUTE, not relative. Reading the tolerance out of the source and then
     testing at four times it means the assertion scales with the sabotage —
     opening SB_WELD_TOL to 40px passed this happily (rule 24 cuts both ways).
     A weld you could see is not a tolerance, so the number itself is bounded. */
  a(TOL <= 1, `the weld tolerance is ${TOL}px — large enough to drag real geometry together`);
  const wide = api.weldOpenEnds([[[0, 0], [100, 0]], [[0, 2], [100, 2]]]);
  a(Math.abs(wide[0][0][1] - 0) < 1e-9 && Math.abs(wide[1][0][1] - 2) < 1e-9,
    "two ends 2px apart were welded — that is a placement fault being papered over");
});

t("welding moves nothing further than its tolerance, and leaves distinct ends alone", () => {
  const { api } = app([], []);
  const tolSrc = /const SB_WELD_TOL = ([0-9.]+)/.exec(pro);
  const TOL = tolSrc ? Number(tolSrc[1]) : 0.25;
  const far = [[[0, 0], [100, 0]], [[0, 4*TOL], [100, 4*TOL]]];
  const out = api.weldOpenEnds(far);
  a(Math.abs(out[0][0][1] - 0) < 1e-9 && Math.abs(out[1][0][1] - 4*TOL) < 1e-9,
    `two ends ${4*TOL}px apart were welded together`);
  const near = [[[0, 0], [100, 0]], [[0, TOL*0.4], [100, TOL*0.4]]];
  const w = api.weldOpenEnds(near);
  a(Math.abs(w[0][0][1] - w[1][0][1]) < 1e-9, "two ends inside the tolerance were not welded");
  /* The CENTRE of what joined, not whichever end happened to be first —
     otherwise a symmetric hub lands on one arbitrary spoke's tip and the
     result depends on document order. */
  a(Math.abs(w[0][0][1] - TOL*0.2) < 1e-9,
    `two ends at 0 and ${TOL*0.4} welded to ${w[0][0][1]}, expected their midpoint ${TOL*0.2}`);
  a(near[0][0][1] === 0 && near[1][0][1] === TOL*0.4,
    "welding mutated the polylines it was handed instead of returning new ones");
  for (const P of w) for (const q of P)
    a(Number.isFinite(q[0]) && Number.isFinite(q[1]), "welding produced a non-finite coordinate");  // rule 9
  /* INTERIOR points are not ends and must not move. Every fixture above is a
     two-point polyline, where interior and end are the same thing — so a weld
     that snapped every vertex was indistinguishable from one that snapped two. */
  const bent = [ [[0, 0], [50, 0], [100, 0]], [[50, TOL*0.3], [50, 200]] ];
  const wb = api.weldOpenEnds(bent);
  a(Math.abs(wb[0][1][0] - 50) < 1e-9 && Math.abs(wb[0][1][1] - 0) < 1e-9,
    `an interior vertex was dragged to ${JSON.stringify(wb[0][1])}`);
  const moved = Math.max(
    Math.abs(w[0][0][1] - near[0][0][1]), Math.abs(w[1][0][1] - near[1][0][1]));
  a(moved <= TOL + 1e-9, `welding moved an end ${moved}px, past its own tolerance`);
});

/* ---- RED, behaviour: the refusal has to name the real cause -------------- */
t("the refusal does not claim shapes overlap when they plainly do", () => {
  /* The rectangle and the spokes overlap on screen; what failed is that the
     cutters do not close a region. Rule 62 — an accurate-sounding refusal that
     points at the wrong thing costs more than no refusal. Measured on a fan
     that is deliberately still broken, by nudging the pivot off the end. */
  const s = LINE(1, 300, 280, 280, 40, 0);
  const boot = app([], []);
  const fan = fanShapes(boot.api, s, "nw", 18);        // corner anchor: hub is h/2 out
  const shapes = [RECT(1, 0, 0, 600, 600), ...fan];
  const { api, log } = app(shapes, shapes.map(x => x.id));
  const ok = api.sbBuild();
  if (ok) return;                                      // it built — nothing to word
  const said = log.toasts.join(" ");
  a(!/don't overlap|do not overlap/i.test(said), `it blamed overlap: "${said}"`);
  a(/stroke|outline|meet|close/i.test(said), `it named nothing actionable: "${said}"`);
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: an unrotated line on an edge anchor still meets exactly, as it always did", () => {
  const { api } = app([], []);
  /* Measured at the end the anchor names. Reading the LEFT tip while pivoting
     on `e` reported 63.95px of scatter and called it a regression — the fan was
     correct and the probe was looking at the wrong end of the line. */
  for (const [k, tip] of [["w", [0, 0.5]], ["e", [1, 0.5]]])
    a(tipScatter(api, LINE(1, 100, 200, 300, 40, 0), k, 18, tip) < 1e-9,
      `${k} on an unrotated line no longer meets`);
});

t("GUARD: a MULTI-shape selection still pivots on the bounding box", () => {
  /* Several shapes have no frame of their own, so the box is the only sensible
     one and that branch must not change. */
  const { api } = app([], []);
  /* The first shape is ROTATED and offset, so its own `nw` and the selection
     box's `nw` are far apart. With two upright shapes at the origin the two
     answers coincide and the branch cannot be seen at all — which is how a
     sabotage that took the single-shape path for every selection survived. */
  const s1 = LINE(1, 40, 60, 100, 40, 35), s2 = LINE(2, 200, 300, 100, 40, 0);
  const own = api.pL2W(s1, 0, 0);
  const box = api.shapesBBox ? null : null;
  const p = api.radialPivot([s1, s2], { anchor: "nw", px: 0, py: 0 });
  const bx = api.radialAnchorPoint(api.bboxOf([s1, s2]), "nw");
  a(Math.hypot(own.x - bx.x, own.y - bx.y) > 5,
    "the fixture's own frame and its box agree, so this guard measures nothing");
  a(Math.abs(p.x - bx.x) < 1e-9 && Math.abs(p.y - bx.y) < 1e-9,
    `two shapes pivoted at ${JSON.stringify(p)}, expected the box corner ${JSON.stringify(bx)}`);
});

t("sbBuild itself welds — not just the function next to it", () => {
  /* Calling `weldOpenEnds` directly proves the weld works, not that anything
     uses it. Deleting the call from sbBuild survived every assertion in this
     file until this one existed (rule 7: existence is not execution). */
  const rect = RECT(1, 0, 0, 600, 600);
  const spokes = [];
  for (let i = 0; i < 12; i++){
    const th = i * 30 * Math.PI/180, ca = Math.cos(th), sa = Math.sin(th);
    const gap = 0.05;                                    // well inside the tolerance
    const x1 = 300 + gap*ca, y1 = 300 + gap*sa, x2 = 300 + 500*ca, y2 = 300 + 500*sa;
    const w = Math.abs(x2 - x1) || 1, h = Math.abs(y2 - y1) || 1;
    spokes.push({ id: 20 + i, type: "path", x: Math.min(x1, x2), y: Math.min(y1, y2), w, h, rot: 0,
      fill: "none", stroke: "#333", strokeW: 8, dash: "solid", opacity: 1,
      subpaths: [{ closed: false, pts: [
        { x: (x1 - Math.min(x1,x2))/w, y: (y1 - Math.min(y1,y2))/h, hi: null, ho: null, sm: false },
        { x: (x2 - Math.min(x1,x2))/w, y: (y2 - Math.min(y1,y2))/h, hi: null, ho: null, sm: false } ] }] });
  }
  const shapes = [rect, ...spokes];
  const { api, log } = app(shapes, shapes.map(x => x.id));
  a(api.sbBuild() === true, `a fan 0.05px out of true was refused: "${log.toasts.join(" ")}"`);
  a(api.sbArr.faces.length >= 12,
    `it built, but only ${api.sbArr.faces.length} regions came out of 12 spokes`);
});

t("GUARD: the preview ghosts and the commit share ONE pivot", () => {
  /* They must agree or the ring you are shown is not the ring you get. A
     source match, so it proves the call exists and not that it runs (rule 7) —
     the arithmetic itself is measured by the assertions above. Bounded on the
     lifted function, never on a character count (rule 32). */
  const body = grab("radialPreviewMarkup");
  a(!/is not in this build/.test(body), "radialPreviewMarkup is gone");
  a(/radialPivot\(\s*\[s\]\s*,\s*radialOpts\s*\)/.test(body),
    "the preview works its pivot out for itself again");
  a(!/radialAnchorPoint\(/.test(body), "the preview still reaches for the bounding box directly");
});

t("GUARD: two shapes that really do NOT overlap are still told so", () => {
  /* The cutter wording must not swallow the case it replaced. Two SEPARATED
     RECTANGLES do not reach it — they are two faces and the build succeeds,
     which is correct and measured. What reaches it is a selection with one
     region and no cutters at all: a rectangle plus a picture, which has
     neither area nor an open subpath to offer. */
  const img = { id: 2, type: "image", x: 300, y: 300, w: 100, h: 100, rot: 0,
    fill: "none", stroke: "none", strokeW: 0, dash: "solid", opacity: 1, src: "x" };
  const shapes = [RECT(1, 0, 0, 100, 100), img];
  const { api, log } = app(shapes, [1, 2]);
  a(api.sbBuild() === false, "a rectangle and a picture built an arrangement");
  const said = log.toasts.join(" ");
  a(/don't overlap/i.test(said), `it said: "${said}"`);
  a(!/strokes cross/i.test(said), `it blamed strokes that are not there: "${said}"`);
});

t("GUARD: an exact hub still divides, and a single dangling spoke still does not", () => {
  const { api } = app([], []);
  const rect = RECT(1, 0, 0, 600, 600);
  const { usable } = FCBool.usableRings([api.shapeRings(rect)]);
  const rings = usable.map(u => u.rings).flat();
  const n = open => { const arr = FCBool.buildArrangement(rings, { open }); return arr.faces ? arr.faces.length : 0; };
  a(n([[[-50, 300], [650, 300]]]) === 2, "a chord right across no longer splits the rectangle in two");
  a(n([[[300, 300], [650, 300]]]) === 1,
    "a spoke that stops in mid-air started dividing something — that is the premise of this file");
});

t("GUARD: an empty selection and an all-strokes selection still say what they said", () => {
  const one = app([RECT(1, 0, 0, 100, 100)], [1]);
  a(one.api.sbBuild() === false, "a lone rectangle built an arrangement");
  a(/doesn't divide itself/i.test(one.log.toasts.join(" ")),
    `a lone shape said: "${one.log.toasts.join(" ")}"`);
  const strokes = app([LINE(1, 0, 0, 100, 40, 0), LINE(2, 0, 50, 100, 40, 0)], [1, 2]);
  a(strokes.api.sbBuild() === false, "two bare strokes built an arrangement");
  a(/Outline stroke/i.test(strokes.log.toasts.join(" ")),
    `two strokes said: "${strokes.log.toasts.join(" ")}"`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

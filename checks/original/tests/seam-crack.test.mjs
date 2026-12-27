/* Two pieces that share an edge crack apart along it — FIXED IN N+72.
 *
 * Parked outside `*.test.mjs` through N+71 while it was red. It is green now
 * and back in the gate.
 *
 * REPORTED FROM A BROWSER, on a cropped fan: "I think there are still some
 * small gaps in white?" There were. Grid-sampled the returned document at
 * 0.25px and found 2,040 uncovered points at least 3px inside the artwork:
 *
 *     median seam gap    0.038 px
 *     99th percentile    0.118 px
 *     widest             0.650 px, at (2510, 520) — the hub
 *
 * THE CAUSE, and there were TWO of them, one behind the other.
 *
 * `buildArrangement` cuts every ring against every other and hands each region
 * out as a chain of shared NODES, so two neighbouring regions genuinely share
 * their boundary. Then `ringsToPathShape` judged it twice:
 *
 *   1. rdp ran over a whole ring at once, so the same chain of nodes, reached
 *      from two different rings, kept a different subset each time. Fixed by
 *      simplifying each CHAIN between crossings once, in a canonical
 *      orientation, so both regions get the same survivors by construction.
 *   2. `mergeStraddledCorners` then replaced a run of close samples with one
 *      vertex recovered from the run's NEIGHBOURS — which differ region by
 *      region. A run that swallowed a crossing moved the very node the two
 *      regions were relying on. Fixed by stopping runs at a crossing, and
 *      putting N+69's corner back by MARKING the cluster rather than moving it.
 *
 * Fixing only (1) is what N+71 attempted and reverted: it takes 3 and 8 spokes
 * to zero and 5 and 12 to 1,008 and 2,148, which is the reported 0 / 890 / 0 /
 * 1,896 signature. That count does not move with the simplify tolerance because
 * the simplifier is no longer what is doing the damage (rule 66).
 *
 * THE OBVIOUS SHORTCUT IS NOT VIABLE, and was measured before being discarded:
 * turning simplification off closes the cracks but produces 3,290 anchors where
 * there were 188 — 17x what a user would have to edit.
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
const CONSTS = pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS"));
const capTol = (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0];
const NAMES = ["widthProfileStops","widthProfileOn","widthAt","variableStrokeRings","strokeOutlineRings",
  "outlineRingsFor","resolveInwardOffset","ringCollapsed","offsetRebounded","offsetPolyFn","offsetPolyXY",
  "capArc","capArcSteps","wpResample","polyArcT","subpathRing","ringArea","polyArea","pointInPoly",
  "distToPolyEdge","faceInteriorPoint","islandInteriorPoint","pL2W","segCtrls","cubicAt","ringsToD",
  "mergeStraddledCorners","openEndHandles","ringsToPathShape","refitPathBox","pathLocalBBox","shapeRings","toEditablePath","nonPathType",
  "shapePath","svgMarkupToSubpaths","rectCornerPath","cornerPath","parsePathD","arcToCubics","shapeCorners"];
const F = new Function("FCBool", "rdp", "makeShape", "DOMParser",
  [CONSTS, capTol, "const KAPPA = 0.5522847498307936;", ...NAMES.map(grab),
   `return {${NAMES.join(",")}};`].join("\n"))(
  FCBool, FCBool.rdp,
  (d, cx, cy) => ({ id: 1, type: "path", w: d.w, h: d.h, x: cx - d.w/2, y: cy - d.h/2, rot: 0,
                    subpaths: [], fill: "#000", stroke: "none", strokeW: 0 }),
  class { parseFromString(){ return { documentElement: { querySelectorAll: () => [] } }; } });

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
/* The reported artwork in miniature: a rectangle with a fan of outlined
   tapered strokes over it, cut into regions. Every seam between a spoke piece
   and a background piece is a chance to crack. */
function fanScene(spokes){
  /* The background as an explicit PATH, not a `rect`. `shapeRings` sends a
     non-path through `toEditablePath`, which needs a real DOMParser; stubbing
     that would put a second copy of the rectangle's geometry in the fixture.
     The ring is what matters here, so state it. */
  const rings = [[[0,0],[440,0],[440,400],[0,400]]];
  for (let i = 0; i < spokes; i++){
    const s = { id: 10 + i, type: "path", x: 10, y: 180, w: 420, h: 40, rot: i * (360/spokes),
      fill: "none", stroke: "#3B4252", strokeW: 14, dash: "solid", opacity: 1, text: "",
      subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }],
      widthProfile: { on: true, preset: "oval" } };
    for (const r of F.outlineRingsFor(s)) rings.push(r);
  }
  return rings;
}
const area = r => { let s = 0; for (let i = 0, n = r.length; i < n; i++){
  const u = r[i], v = r[(i+1)%n]; s += u[0]*v[1] - v[0]*u[1]; } return Math.abs(s/2); };

/* Build every region over a minimum size, the way Shape Builder and Crop do. */
function pieces(rings, opts){
  const arr = FCBool.buildArrangement(rings, { open: [] });
  const out = [];
  for (let i = 0; i < arr.faces.length; i++){
    const rs = FCBool.mergeFaces(arr, [i]) || [];
    /* EVERY face, not just the big ones. Filtering at 200 sq px first made the
       discarded regions read as cracks: 8,689 "uncovered points" that were
       simply regions this fixture had thrown away. The probe was measuring its
       own filter (rule 18). */
    if (rs.reduce((s, r) => s + area(r), 0) <= 0) continue;
    const sh = F.ringsToPathShape(rs, { fill: "#333" }, null, opts);
    if (!sh.subpaths.length) continue;
    out.push(sh);
  }
  return { arr, out };
}
/* Local to WORLD, honouring `rot`. The frames `ringsToPathShape` hands back can
   now be ORIENTED, and this function's old body — `sh.x + q.x*sh.w` — is the
   box's own plane rather than the canvas. Every region was therefore being
   dropped into the artwork unrotated, which reported 120376 uncovered points
   on a document with no crack in it: not a seam failure, a measure that had
   stopped knowing where the artwork was. Checked separately over 4000
   generated shapes: the re-fit moves geometry by at most 8e-13px. */
const worldRings = sh => {
  const cx = sh.x + sh.w/2, cy = sh.y + sh.h/2;
  const r = (sh.rot || 0) * Math.PI/180, ca = Math.cos(r), sa = Math.sin(r);
  return sh.subpaths.map(sp => sp.pts.map(q => {
    const x = sh.x + q.x*sh.w, y = sh.y + q.y*sh.h, dx = x-cx, dy = y-cy;
    return [cx + dx*ca - dy*sa, cy + dx*sa + dy*ca];
  }));
};
const inPoly = (pt, r) => { let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++){
    const A = r[i], B = r[j];
    if ((A[1] > pt[1]) !== (B[1] > pt[1]) &&
        pt[0] < (B[0]-A[0])*(pt[1]-A[1])/(B[1]-A[1]) + A[0]) c = !c;
  } return c; };
const covers = (pt, rings) => rings.reduce((c, r) => c + (inPoly(pt, r) ? 1 : 0), 0) % 2 === 1;

/* THE MEASURE, and it is the one that was run on the reported file: grid the
   artwork and count points that NO piece covers. A crack shows as a line of
   them; antialiasing does not show at all, because this is geometry. */
function holes(shapes, step, margin, box){
  const all = shapes.map(worldRings);
  /* Sampled inside the BACKGROUND, not inside everything's bounding box. The
     spokes overhang the rectangle, so a bbox-wide grid counts the legitimately
     empty air beside them as holes — 101,809 of them, which is the probe
     measuring the fixture's shape rather than its seams. Inside the background
     every point is covered by exactly one region unless a seam has cracked. */
  const b = box || [0, 0, 440, 400];
  const found = [];
  for (let y = b[1] + margin; y < b[3] - margin; y += step)
    for (let x = b[0] + margin; x < b[2] - margin; x += step){
      const pt = [x, y];
      if (!all.some(rs => covers(pt, rs))) found.push(pt);
    }
  return found;
}

/* ---- CONTROL ------------------------------------------------------------ */
t("CONTROL: the fixture makes real regions, and the hole probe can see a hole", () => {
  const { out } = pieces(fanScene(8));
  a(out.length >= 8, `the scene produced only ${out.length} pieces`);
  a(out.length < 400, `${out.length} pieces — the fixture has exploded`);
  const withGap = out.slice(0, -1);           // remove one piece on purpose
  a(holes(withGap, 2, 3).length > 20,
    "removing a whole region left no uncovered points — the probe cannot see a hole");
});

/* ---- RED, behaviour ----------------------------------------------------- */
t("neighbouring regions leave NO uncovered gap along their shared edge", () => {
  const { out } = pieces(fanScene(8));
  const gaps = holes(out, 0.25, 3);
  a(gaps.length === 0,
    `${gaps.length} uncovered points inside the artwork; first few ` +
    gaps.slice(0, 4).map(q => `(${q[0].toFixed(1)},${q[1].toFixed(1)})`).join(" "));
});

t("the seam survives however many spokes meet at the hub", () => {
  /* Swept, because the reported worst gap was AT the hub and the hub gets
     worse the more edges converge on it (rule 66). */
  const bad = [];
  for (const n of [3, 5, 8, 12]){
    const { out } = pieces(fanScene(n));
    const g = holes(out, 0.5, 3);
    if (g.length) bad.push(`${n} spokes -> ${g.length} uncovered points`);
  }
  a(!bad.length, bad.join("; "));
});

t("a node kept by one region is kept by EVERY region whose boundary crosses it", () => {
  /* THE PROPERTY UNDERNEATH THE PIXELS, and rule 72: the old rule (rdp per
     region) and the new one (one decision per node) DISAGREE here by
     construction, because a node reached from two different rings is the thing
     rdp is free to judge twice. The fixture is the hub, where three or more
     regions meet on one chain — anywhere two regions merely abut, both
     answers can coincide.

     Counted over NODES rather than over pairs of faces: for each arrangement
     node, R is how many face boundaries pass through it and K is how many
     output rings kept it. A node that is kept at all must be kept by all R,
     or the boundaries have parted. */
  const rings = fanScene(6);
  const arr = FCBool.buildArrangement(rings, { open: [] });
  const key = q => q[0].toFixed(6) + "," + q[1].toFixed(6);
  const raw = new Map(), kept = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  let faces = 0;
  for (let i = 0; i < arr.faces.length; i++){
    const rs = FCBool.mergeFaces(arr, [i]) || [];
    if (rs.reduce((s, r) => s + area(r), 0) <= 0) continue;
    const sh = F.ringsToPathShape(rs, { fill: "#333" }, null, undefined);
    if (!sh.subpaths.length) continue;
    faces++;
    const seenRaw = new Set(), seenOut = new Set();
    for (const r of rs) for (const q of r) seenRaw.add(key(q));
    for (const r of worldRings(sh)) for (const q of r) seenOut.add(key(q));
    for (const k of seenRaw) bump(raw, k);
    for (const k of seenOut) bump(kept, k);
  }
  a(faces > 10, `only ${faces} regions — the fixture cannot show a shared chain`);
  let shared = 0, split = 0, worst = null;
  for (const [k, r] of raw){
    if (r < 2) continue;
    shared++;
    const n = kept.get(k) || 0;
    if (n > 0 && n < r){ split++; if (!worst) worst = `${k} kept by ${n} of ${r}`; }
  }
  a(shared > 50, `only ${shared} nodes lie on more than one region`);
  a(split === 0,
    `${split} of ${shared} shared nodes were kept by some regions and dropped by others` +
    (worst ? ` — e.g. ${worst}` : ""));
});

t("two regions that share a chain hold the SAME points along it", () => {
  /* The property underneath the pixels: a point kept on one side of a seam has
     to be kept on the other. Compared as coordinates, since each region is
     built into its own shape afterwards. */
  const { arr, out } = pieces(fanScene(6));
  const key = q => q[0].toFixed(6) + "," + q[1].toFixed(6);
  const nodeKeys = new Set(arr.nodes.map(key));
  let shared = 0, mismatched = 0;
  const sets = out.map(sh => new Set(worldRings(sh).flat().map(key)));
  for (let i = 0; i < sets.length; i++)
    for (let j = i + 1; j < sets.length; j++){
      for (const k of sets[i]) if (sets[j].has(k)) shared++;
    }
  a(shared > 10, `only ${shared} points are shared between regions — nothing abuts`);
  for (const s of sets) for (const k of s)
    if (!nodeKeys.has(k)) mismatched++;
  a(mismatched === 0,
    `${mismatched} region points are not arrangement nodes — something moved them`);
});

t("no ring comes back with the chain join repeated", () => {
  /* Each chain hands its last point on to the next, because the two chains
     share that crossing. Emitting it twice is invisible in coverage and shows
     up as a duplicated anchor the user has to notice and delete. */
  const { out } = pieces(fanScene(8));
  let dupes = 0, pts = 0, worst = null;
  for (const sh of out) for (const r of worldRings(sh)){
    for (let i = 0; i < r.length; i++){
      pts++;
      const q = r[i], v = r[(i + 1) % r.length];
      if (Math.hypot(q[0]-v[0], q[1]-v[1]) < 1e-9){
        dupes++; if (!worst) worst = `(${q[0].toFixed(2)},${q[1].toFixed(2)})`;
      }
    }
  }
  a(pts > 100, `only ${pts} points across ${out.length} pieces`);
  a(dupes === 0, `${dupes} of ${pts} points repeat the point before them` +
                 (worst ? ` — e.g. ${worst}` : ""));
});

t("the arrangement's own nodes come back exactly as buildArrangement set them", () => {
  /* `ringsToPathShape` must not mutate its input: the second command to touch
     the same arrangement would otherwise get a different answer from the first.

     RULE 18, and the sweep said so. This fixture does NOT reach the
     corner-cluster mark — the fan has no run beside a crossing short enough to
     trigger it — so the sabotage that writes that mark onto the shared node
     instead of a copy survives HERE and is caught by the knife-corner sweep,
     where a fixture reaches it. What this test still bites on is the marks
     themselves matching the node degrees after the whole pipeline has run. */
  const arr = FCBool.buildArrangement(fanScene(6), { open: [] });
  const deg = arr.nodes.map(() => 0);
  const ix = new Map(); arr.nodes.forEach((p, i) => ix.set(p, i));
  for (const [u, v] of arr.edges){ deg[u]++; deg[v]++; }
  const before = arr.nodes.map(n => !!n.crossing);
  a(before.some(Boolean), "the fixture has no crossings at all");
  let ran = 0;
  for (let i = 0; i < arr.faces.length; i++){
    const rs = FCBool.mergeFaces(arr, [i]) || [];
    if (rs.reduce((sum, r) => sum + area(r), 0) <= 0) continue;
    F.ringsToPathShape(rs, { fill: "#333" }, null, undefined); ran++;
  }
  a(ran > 10, `only ${ran} regions were built`);
  const moved = arr.nodes.filter((n, i) => !!n.crossing !== before[i]).length;
  a(moved === 0, `${moved} arrangement nodes changed their crossing mark while regions were built`);
  a(arr.nodes.every((n, i) => !!n.crossing === (deg[i] > 2)),
    "the crossing marks no longer match the node degrees");
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: the anchor count stays near where it was — the fix is not 'stop simplifying'", () => {
  /* Measured before choosing this route: no simplification gives 3,290 anchors
     where the current tolerance gives 188. A fix that closes the cracks by
     keeping everything is not a fix anyone can edit. */
  const { out } = pieces(fanScene(8));
  const anchors = out.reduce((n, sh) => n + sh.subpaths.reduce((m, sp) => m + sp.pts.length, 0), 0);
  a(anchors < 700, `${anchors} anchors across ${out.length} pieces — simplification stopped working`);
  a(anchors > 40, `${anchors} anchors is too few — the outlines have been flattened away`);
});

t("GUARD: a plain ring with no marks is simplified exactly as before", () => {
  /* Outline Stroke does not go through an arrangement, so its rings carry no
     decision and must keep taking the old path. */
  const ring = [];
  for (let i = 0; i < 96; i++){
    const th = i/96 * Math.PI * 2;
    ring.push([200 + 80*Math.cos(th), 200 + 80*Math.sin(th)]);
  }
  const sh = F.ringsToPathShape([ring], { fill: "#000" });
  a(sh.subpaths[0].pts.length > 8 && sh.subpaths[0].pts.length < 96,
    `an unmarked circle came back with ${sh.subpaths[0].pts.length} of 96 points`);
});

t("GUARD: a CROSSING is never dropped, whatever the simplifier decides", () => {
  const ring = [];
  for (let i = 0; i < 60; i++){
    const th = i/60 * Math.PI * 2;
    ring.push([200 + 80*Math.cos(th), 200 + 80*Math.sin(th)]);
  }
  const sq = [[200,120],[400,120],[400,280],[200,280]];
  const arr = FCBool.buildArrangement([ring, sq], { open: [] });
  const crossings = arr.nodes.filter(n => n.crossing);
  a(crossings.length >= 2, "the fixture does not cross, so this guard measures nothing");
  for (const n of crossings)
    a(n.keep !== false, "a crossing node was marked for removal");
});

t("GUARD: the pieces still tile the artwork — nothing was double-counted away", () => {
  const { out } = pieces(fanScene(8));
  const total = out.reduce((s, sh) => s + worldRings(sh).reduce((m, r) => m + area(r), 0), 0);
  a(total > 440*400*0.9 && total < 440*400*1.1,
    `the pieces cover ${Math.round(total)} sq px of a 176000 sq px rectangle`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

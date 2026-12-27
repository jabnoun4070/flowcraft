/* The corner tool reaches only one subpath of a compound path — BACKLOG 3.
 *
 * THE REPORT. An Exclude of two diamonds: only one half gets handles.
 *
 * THE CAUSE, already diagnosed and confirmed by reading: `s.corners` is a
 * FLAT array indexed by anchor within a SINGLE subpath, and `pathCornerSub`
 * chooses which. `pathD` then treats corners only where `spi === ck`. Two
 * pieces of similar area means one wins and the other is silently ineligible.
 *
 * WHAT THE FIX HAS TO KEEP. Every saved document holds the flat form, and it
 * belongs to whichever subpath `pathCornerSub` ranks first. That ranking is
 * closed-contour-first on purpose: ranking closed and open contours together
 * would let a stray pen stroke outrank the outline it sits on and move the
 * corners of every existing document. Both properties are pinned below.
 *
 * WHAT THIS CANNOT COVER: where the diamonds land on screen, and whether the
 * format panel reads well once a compound path is selected. Both are clicks.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const has = n => pro.indexOf(`function ${n}(`) > 0;
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found — the build does not have it yet`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
/* Rule 19: lift lazily, and let a function that is not in the build fail its
   own test rather than killing the file. Rule 33's other half: `grabOpt`
   returning "" for a missing helper would let an absence test pass against a
   build with the whole feature missing, so every test that needs a NEW
   function asserts `has()` first. */
const grabOpt = n => (has(n) ? grab(n) : "");

const NEW = ["cornersAt", "cornersEnsure", "cornerSubs", "scaleCornerRadii"];

/* Rule 24: read the list out of the page, never restate it here. */
const cornerable = () => {
  const m = pro.match(/const CORNERABLE_TYPES = \[([\s\S]*?)\];/);
  a(m, "CORNERABLE_TYPES moved");
  return m[1].split(",").map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
};

let M = null;
const mod = () => M || (M = new Function("CORNERABLE_TYPES", [
  /* Rule 8/43: shapePath is NOT stubbed kindly. Every fixture here is a path,
     so cornerPointsOf must take its early return; a stub that answered would
     hide a fixture that had stopped being a path. */
  `function shapePath(){ throw new Error("shapePath reached — a fixture stopped being a path"); }`,
  grab("pathCornerSub"), grab("cornerTangents"), grab("pathCornerOK"),
  grab("pathFillet"), grab("segCtrls"), grab("cornerSeg"), grab("cornerSegAt"),
  grab("cornerSegLen"), grab("cornerSegParamAt"), grab("cornerSegTangent"),
  grab("cornerJoinCubic"), grab("cornerShare"), grab("cornerDemandAt"),
  grab("pathCornerCut"), grab("cornerSubSeg"), grab("cornerSplitAt"),
  grab("pathD"), grab("cornerPointsOf"), grab("shapeHasCorners"),
  grab("cornerStateOf"), grab("cornerWidgetPos"), grab("cornerWidgetSlots"), grab("cornerWidgetMarkup"),
  grab("cycleCornerStyle"), grab("toLocalPoint"),
  /* N+51 added a handle GROUP; the markup and the drag both read it. Lifted
     with the real declaration rather than a harness copy (rule 24). */
  pro.slice(pro.indexOf("let cornerSel ="), pro.indexOf("\n", pro.indexOf("let cornerSel ="))),
  grab("cornerSelKey"), grab("cornerSelClear"), grab("cornerSelHas"),
  grab("cornerSelToggle"), grab("cornerDragTargets"), grab("cornerApplyRadius"),
  ...NEW.map(grabOpt),
  "const CORNER_SAMPLES = 48;",
  `return { pathD, pathCornerSub, pathCornerOK, cornerPointsOf, shapeHasCorners,`,
  `  cornerWidgetMarkup, cycleCornerStyle, cornerStateOf, toLocalPoint,`,
  `  cornerSelClear, cornerSelToggle, cornerDragTargets, cornerApplyRadius,`,
  ...NEW.map(n => `  ${n}: typeof ${n} === "function" ? ${n} : null,`),
  `};`,
].join("\n"))(cornerable()));
const api = new Proxy({}, { get: (_, k) => {
  const v = mod()[k];
  if (typeof v !== "function") throw new Error(`${String(k)} is not in the build yet`);
  return (...args) => v(...args);
} });

/* ---------------- fixtures ---------------- */

const W = 400, H = 200;
const N = (x, y) => ({ x: x / W, y: y / H });
/* Two diamonds side by side, of SIMILAR but unequal area — which is the
   reported case exactly: an Exclude of two similar shapes, where one piece
   wins the ranking and the other is silently ineligible.
   Deliberately not square (rule 12 and N+45's lesson): a diamond 160 wide and
   160 tall has four 90-degree corners, the one angle at which the trim
   distance and the arc radius coincide. These are 124 tall, so they do not. */
const diamond = (cx, hw, hh) => ({ closed: true, pts: [
  N(cx, 100 - hh), N(cx + hw, 100), N(cx, 100 + hh), N(cx - hw, 100),
] });
const twoDiamonds = corners => ({
  id: 7, type: "path", x: 0, y: 0, w: W, h: H, rot: 0,
  subpaths: [diamond(100, 80, 62), diamond(300, 79, 61)],
  corners: corners || null,
});
/* World-space vertices, so a test can ask where the outline goes near one. */
const V = { s0: { top: [100, 38], right: [180, 100] },
            s1: { top: [300, 39], right: [379, 100] } };

const areaOf = sp => {
  const p = sp.pts, n = p.length;
  let A = 0;
  for (let i = 0; i < n; i++){ const q = p[(i+1)%n]; A += p[i].x*q.y - q.x*p[i].y; }
  return Math.abs(A) / 2;
};

t("FIXTURE: the two diamonds are what they claim to be", () => {
  const s = twoDiamonds();
  a(s.subpaths.length === 2, "not a compound path");
  for (const [k, sp] of s.subpaths.entries()){
    a(sp.closed === true, `subpath ${k} is not closed`);
    a(sp.pts.length === 4, `subpath ${k} has ${sp.pts.length} anchors, not 4`);
    for (let i = 0; i < 4; i++)
      a(api.pathCornerOK(sp, i) === true, `subpath ${k} anchor ${i} is not an eligible corner`);
  }
  const [A0, A1] = s.subpaths.map(areaOf);
  const ratio = Math.min(A0, A1) / Math.max(A0, A1);
  // Threshold stated: within 5% is "two pieces of similar area", which is what
  // makes the winner arbitrary. Equal area would be a tie and a different test.
  a(ratio > 0.95 && ratio < 1, `areas are ${A0.toFixed(4)} and ${A1.toFixed(4)}, ratio ${ratio.toFixed(4)}`);
  a(api.pathCornerSub(s) === 0, "the larger diamond is not the one the ranking picks");
  // and the corners really are not right angles
  const ang = Math.atan2(62, 80) * 2 * 180 / Math.PI;
  a(Math.abs(ang - 90) > 5, `the top corner is ${ang.toFixed(1)} degrees — too close to a right angle to see a radius/offset confusion`);
});

/* ---------------- the measure, and its canary ---------------- */

/* Flatten emitted path data into ONE POLYLINE PER SUBPATH. Splitting at `M`
   is the whole point: the fault is that one subpath is treated and the other
   is not, and a measure that flattened them together could not tell. */
function flattenSubpaths(d){
  const toks = d.match(/[MLCZAmlcza]|-?\d*\.?\d+/g) || [];
  let i = 0, cur = [0, 0], start = [0, 0];
  const subs = []; let out = null;
  const num = () => +toks[i++];
  while (i < toks.length){
    const c = toks[i++];
    if (c === "M" || c === "m"){ cur = [num(), num()]; start = cur.slice(); out = [cur.slice()]; subs.push(out); }
    else if (c === "L" || c === "l"){ cur = [num(), num()]; out.push(cur.slice()); }
    else if (c === "C" || c === "c"){
      const A = cur, b = [num(), num()], c2 = [num(), num()], e = [num(), num()];
      for (let k = 1; k <= 24; k++){ const u = 1 - k/24, tt = k/24;
        out.push([u*u*u*A[0] + 3*u*u*tt*b[0] + 3*u*tt*tt*c2[0] + tt*tt*tt*e[0],
                  u*u*u*A[1] + 3*u*u*tt*b[1] + 3*u*tt*tt*c2[1] + tt*tt*tt*e[1]]); }
      cur = e;
    }
    else if (c === "A" || c === "a"){
      /* Sampled as its CHORD. That is deliberate and it only ever makes the
         measure below more conservative: the chord lies further from the
         vertex than the arc it replaces, so a corner that this calls rounded
         is rounded by at least that much. */
      num(); num(); num(); num(); num();
      cur = [num(), num()]; out.push(cur.slice());
    }
    else if (c === "Z" || c === "z"){ out.push(start.slice()); cur = start.slice(); }
  }
  return subs;
}

/** Closest the outline comes to a point. Zero at a sharp vertex. */
function closestApproach(pts, P){
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++){
    const A = pts[i], B = pts[i+1];
    const dx = B[0]-A[0], dy = B[1]-A[1], L2 = dx*dx + dy*dy;
    let u = L2 ? ((P[0]-A[0])*dx + (P[1]-A[1])*dy) / L2 : 0;
    u = Math.max(0, Math.min(1, u));
    best = Math.min(best, Math.hypot(A[0]+u*dx - P[0], A[1]+u*dy - P[1]));
  }
  return best;
}
// A corner counts as TREATED when the outline stands this far off the vertex.
// A sharp vertex measures 0 exactly; the smallest radius the widget can hold
// after the drag clamp is 1, which pulls the outline back by more than this.
const TREATED = 0.5;

t("CANARY: the measure calls a hand-built SHARP compound path untreated", () => {
  /* Rule 59. Every other assertion in this file is "this number is large";
     this one hand-builds the broken answer — the outline the N+49 build emits
     when it ignores a subpath — and demands the measure say so. */
  const sharpBoth = "M100.00,38.00 L180.00,100.00 L100.00,162.00 L20.00,100.00 Z"
                  + "M300.00,39.00 L379.00,100.00 L300.00,161.00 L221.00,100.00 Z";
  const subs = flattenSubpaths(sharpBoth);
  a(subs.length === 2, `the measure lost a subpath: ${subs.length}`);
  a(closestApproach(subs[0], V.s0.top) < 1e-9, "a sharp vertex did not measure as sharp");
  a(closestApproach(subs[1], V.s1.top) < 1e-9, "a sharp vertex on the second subpath did not measure as sharp");
});

t("CANARY: the measure sees ONE treated subpath and one untreated", () => {
  /* The exact shape of the reported bug, written by hand: the first diamond's
     top corner cut off, the second left sharp. A measure that could not tell
     these apart would pass every test below on the broken build. */
  const half = "M100.00,38.00 L180.00,100.00 L100.00,162.00 L20.00,100.00 Z"
             .replace("M100.00,38.00 L180.00,100.00", "M112.90,48.00 L180.00,100.00")
             + "M300.00,39.00 L379.00,100.00 L300.00,161.00 L221.00,100.00 Z";
  const subs = flattenSubpaths(half);
  a(closestApproach(subs[0], V.s0.top) > 5, "the treated corner measured as sharp");
  a(closestApproach(subs[1], V.s1.top) < 1e-9, "the untreated corner measured as treated");
});

/* ---------------- the report ---------------- */

const perSub = (m) => ({ corners: m });
const round = r => ({ s: "round", r });
const sharp = { s: "none", r: 0 };

t("both halves of a compound path can carry corners at once", () => {
  /* Awkward, unequal radii (rule 12): equal ones could be produced by a build
     that copied one subpath's list onto the other. */
  const s = twoDiamonds({ 0: [round(17), sharp, sharp, sharp],
                          1: [round(23), sharp, sharp, sharp] });
  const subs = flattenSubpaths(api.pathD(s));
  a(subs.length === 2, `pathD emitted ${subs.length} subpaths`);
  const d0 = closestApproach(subs[0], V.s0.top), d1 = closestApproach(subs[1], V.s1.top);
  a(d0 > TREATED, `the first diamond's corner was not treated (${d0.toFixed(3)})`);
  a(d1 > TREATED, `the SECOND diamond's corner was not treated (${d1.toFixed(3)}) — the reported bug`);
  // and they are independent: 23 stands further off the vertex than 17
  a(d1 > d0 + 1, `the two radii produced the same offset (${d0.toFixed(3)} vs ${d1.toFixed(3)}) — one list is being used for both`);
});

t("a corner on the second subpath does not disturb the first", () => {
  const only1 = twoDiamonds({ 1: [round(23), sharp, sharp, sharp] });
  const subs = flattenSubpaths(api.pathD(only1));
  a(closestApproach(subs[0], V.s0.top) < 1e-9, "treating the second subpath rounded the first");
  a(closestApproach(subs[1], V.s1.top) > TREATED, "the second subpath was still ignored");
});

t("every eligible anchor of every subpath gets a widget", () => {
  /* The report in its original words: only one half gets handles. Eight
     anchors are eligible; N+49 emits four. */
  const m = api.cornerWidgetMarkup(twoDiamonds(), 1);
  const n = (m.match(/data-cw=/g) || []).length;
  a(n === 8, `${n} handles for 8 eligible anchors`);
});

t("a widget says which subpath it belongs to", () => {
  const m = api.cornerWidgetMarkup(twoDiamonds(), 1);
  const subs = (m.match(/data-cwsp="(\d+)"/g) || []).map(x => x.match(/\d+/)[0]);
  a(subs.length === 8, `${subs.length} handles carry a subpath index`);
  a(subs.filter(x => x === "0").length === 4 && subs.filter(x => x === "1").length === 4,
    `handles are not split 4/4 across the subpaths: ${subs.join(",")}`);
});

t("a shape whose LARGEST contour has no corners is still cornerable", () => {
  /* A circle with a triangle inside it — a traced glyph, or a boolean result.
     The ranking picks the circle, which has no straight-meeting anchor, so
     N+49 answers "no corners" and the triangle can never be rounded. */
  const circle = { closed: true, pts: [] };
  for (let i = 0; i < 24; i++){
    const th = i / 24 * Math.PI * 2;
    const cx = 100 + 90 * Math.cos(th), cy = 100 + 90 * Math.sin(th);
    const hx = -90 * Math.sin(th) * (Math.PI * 2 / 24) / 3, hy = 90 * Math.cos(th) * (Math.PI * 2 / 24) / 3;
    circle.pts.push({ x: cx / W, y: cy / H, sm: true,
                      hi: { x: hx / W, y: hy / H }, ho: { x: -hx / W, y: -hy / H } });
  }
  const tri = { closed: true, pts: [N(300, 55), N(355, 145), N(245, 145)] };
  const s = { id: 8, type: "path", x: 0, y: 0, w: W, h: H, subpaths: [circle, tri], corners: null };
  // fixture assertion: the circle really is smooth and really does win
  a(api.pathCornerSub(s) === 0, "the circle is not the contour the ranking picks");
  a(circle.pts.every((_, i) => !api.pathCornerOK(circle, i)), "the circle fixture has a corner in it");
  a(tri.pts.every((_, i) => api.pathCornerOK(tri, i)), "the triangle fixture has no corners in it");
  a(api.shapeHasCorners(s) === true, "the triangle inside the circle cannot be reached");
});

/* ---------------- what must not move ---------------- */

t("PIN (green before the fix too): the flat form still renders", () => {
  const flat = twoDiamonds([round(17), sharp, sharp, sharp]);
  const subs = flattenSubpaths(api.pathD(flat));
  a(closestApproach(subs[0], V.s0.top) > TREATED, "a saved document's corners stopped rendering");
  a(closestApproach(subs[1], V.s1.top) < 1e-9, "the flat list leaked onto the other subpath");
});

t("PIN (green before the fix too): the flat form follows closed-first ranking", () => {
  /* The note above `pathCornerSub` is load-bearing. A stray open pen stroke
     stored FIRST must not take the corners of the closed outline it sits on —
     if it did, every saved document with a stray stroke would move. */
  const stroke = { closed: false, pts: [N(20, 20), N(200, 25), N(380, 18)] };
  const s = { id: 9, type: "path", x: 0, y: 0, w: W, h: H,
              subpaths: [stroke, diamond(100, 80, 62)],
              corners: [round(17), sharp, sharp, sharp] };
  a(api.pathCornerSub(s) === 1, "an open contour outranked a closed one");
  const subs = flattenSubpaths(api.pathD(s));
  a(closestApproach(subs[1], V.s0.top) > TREATED,
    "the closed outline lost the corners the flat array gave it");
});

t("PIN: a single-subpath path is unchanged by the migration", () => {
  const one = { id: 10, type: "path", x: 0, y: 0, w: W, h: H,
                subpaths: [diamond(100, 80, 62)], corners: [round(17), sharp, sharp, sharp] };
  const d = api.pathD(one);
  a(closestApproach(flattenSubpaths(d)[0], V.s0.top) > TREATED, "a plain path lost its corner");
});

/* ---------------- writing ---------------- */

t("the helpers exist and the flat form reads through them", () => {
  for (const n of NEW) a(has(n), `${n} is not in the build`);
  const flat = twoDiamonds([round(17), sharp, sharp, sharp]);
  a(api.cornersAt(flat, 0)[0].r === 17, "the flat array did not resolve to the ranked subpath");
  a(api.cornersAt(flat, 1) === null, "the flat array resolved onto the WRONG subpath as well");
  const mapped = twoDiamonds({ 1: [round(23), sharp, sharp, sharp] });
  a(api.cornersAt(mapped, 1)[0].r === 23, "the per-subpath form did not read back");
  a(api.cornersAt(mapped, 0) === null, "an absent subpath answered with something");
});

t("writing to a subpath MIGRATES a flat document rather than overwriting it", () => {
  const s = twoDiamonds([round(17), sharp, sharp, sharp]);
  const arr = api.cornersEnsure(s, 1, 4);
  arr[0] = round(23);
  a(!Array.isArray(s.corners), "the shape is still in the flat form after a per-subpath write");
  a(api.cornersAt(s, 0)[0].r === 17, "the original flat corners were lost by the migration");
  a(api.cornersAt(s, 1)[0].r === 23, "the new corners did not land on subpath 1");
  // and the migrated shape survives a save/load round trip
  const back = JSON.parse(JSON.stringify(s));
  a(api.cornersAt(back, 0)[0].r === 17 && api.cornersAt(back, 1)[0].r === 23,
    "the per-subpath form does not survive JSON");
});

t("double-clicking a widget cycles that subpath's corner only", () => {
  const s = twoDiamonds();
  api.cycleCornerStyle(s, 0, 1);
  a(api.cornersAt(s, 1)[0].s === "round", "the style did not cycle on subpath 1");
  const other = api.cornersAt(s, 0);
  a(!other || !other[0] || other[0].s === "none", "cycling one subpath changed the other");
});

/* ---------------- scaling ---------------- */

t("scaling a shape scales the radii in BOTH forms", () => {
  a(has("scaleCornerRadii"), "scaleCornerRadii is not in the build");
  const flat = api.scaleCornerRadii([round(17), sharp], 2);
  a(Array.isArray(flat) && flat[0].r === 34, "the flat form did not scale");
  const mapped = api.scaleCornerRadii({ 1: [round(23), sharp] }, 2);
  a(!Array.isArray(mapped) && mapped[1][0].r === 46,
    "the per-subpath form did not scale — a scale would throw on a migrated shape");
  a(mapped[1][1].s === "none", "a sharp corner lost its style");
});

t("migration puts the flat array on the RANKED contour, not on contour 0", () => {
  /* The two-diamond fixture ranks contour 0, so it cannot tell a migration
     that honours the ranking from one that hardcodes 0 — rule 18. This one
     stores the stray stroke FIRST, so the ranked contour is 1. */
  const stroke = { closed: false, pts: [N(20, 20), N(200, 25), N(380, 18)] };
  const s = { id: 11, type: "path", x: 0, y: 0, w: W, h: H,
              subpaths: [stroke, diamond(100, 80, 62)],
              corners: [round(17), sharp, sharp, sharp] };
  a(api.pathCornerSub(s) === 1, "the fixture does not rank the second contour");
  api.cornersEnsure(s, 0, 3);
  a(api.cornersAt(s, 1)[0].r === 17,
    "the flat array was migrated onto the wrong contour — every saved document's corners would move");
});

t("cycling the same corner twice advances instead of resetting", () => {
  /* `cornersEnsure` must not rebuild a list that already exists. If it does,
     every cycle starts from scratch and the style never gets past round. */
  const s = twoDiamonds();
  api.cycleCornerStyle(s, 0, 1);
  api.cycleCornerStyle(s, 0, 1);
  a(api.cornersAt(s, 1)[0].s === "invert",
    `two cycles landed on ${api.cornersAt(s, 1)[0].s}, not invert — the list is being rebuilt each time`);
});

t("a fully smooth path offers no contour at all", () => {
  const c = { closed: true, pts: [] };
  for (let i = 0; i < 16; i++){
    const th = i / 16 * Math.PI * 2;
    const hx = -90 * Math.sin(th) * (Math.PI * 2 / 16) / 3, hy = 90 * Math.cos(th) * (Math.PI * 2 / 16) / 3;
    c.pts.push({ x: (200 + 90*Math.cos(th)) / W, y: (100 + 90*Math.sin(th)) / H, sm: true,
                 hi: { x: hx / W, y: hy / H }, ho: { x: -hx / W, y: -hy / H } });
  }
  const s = { id: 12, type: "path", x: 0, y: 0, w: W, h: H, subpaths: [c], corners: null };
  a(api.cornerSubs(s).length === 0, "a circle was offered as a cornerable contour");
  a(api.shapeHasCorners(s) === false, "a circle claimed to have corners");
  a(api.cornerWidgetMarkup(s, 1) === "", "a circle got diamonds");
});

t("the REAL drag branch writes to the contour the handle came from", () => {
  /* Rule 23: `cornersEnsure` being right proves nothing about the drag calling
     it with the handle's own contour. The branch is lifted out of the
     pointermove handler and run on a real dragCtx. */
  const key = `if (d.kind === "corner"){`;
  const i = pro.indexOf(key);
  a(i > 0, "the corner drag branch moved");
  let depth = 0, j = i + key.length - 1;
  while (true) { if (pro[j] === "{") depth++; else if (pro[j] === "}") { depth--; if (!depth) break; } j++; }
  let rendered = 0;
  const run = new Function("toLocalPoint", "cornerApplyRadius", "scheduleRender", "d", "w",
    pro.slice(i, j + 1))
    .bind(null, mod().toLocalPoint, mod().cornerApplyRadius, () => rendered++);

  const s = twoDiamonds();
  // Drag the second diamond's top handle out to a radius of about 20.
  api.cornerSelClear();
  const pts = api.cornerPointsOf(s, 1);
  const d = { kind: "corner", s, i: 0, spi: 1, pts, startR: 0, corner: pts[0], grab: 0,
              targets: api.cornerDragTargets(s, 1, 0) };
  run(d, { x: pts[0][0], y: pts[0][1] + 20 });
  a(rendered === 1, `the drag branch did not schedule a render (${rendered})`);
  const got = api.cornersAt(s, 1);
  a(got && got[0] && got[0].r === 20 && got[0].s === "round",
    `the dragged contour did not take the radius: ${JSON.stringify(got && got[0])}`);
  a(api.cornersAt(s, 0) === null, "the drag wrote to the ranked contour instead");
});

t("the REAL call site scales a migrated shape", () => {
  /* Rule 23: `scaleCornerRadii` being right proves nothing about `scaleSelPro`
     calling it. This lifts the real command and runs it. */
  const s = twoDiamonds({ 0: [round(17), sharp, sharp, sharp],
                          1: [round(23), sharp, sharp, sharp] });
  const shapes = [s];
  const fn = new Function("sel", "byId", "pushHistory", "renderAll", "scaleCornerRadii",
    grab("scaleSelPro") + "\nreturn scaleSelPro;")(
      new Set([s.id]), id => shapes.find(x => x.id === id), () => {}, () => {},
      mod().scaleCornerRadii);
  fn(2, "tl");
  a(api.cornersAt(s, 0)[0].r === 34, "the focus subpath's radius did not scale");
  a(api.cornersAt(s, 1)[0].r === 46, "the second subpath's radius did not scale");
});

t("the group-scale snapshot carries the per-subpath form", () => {
  /* Not liftable without the whole pointermove handler, so this is a bounded
     source assertion (rule 32) on the two lines that matter, plus the shared
     helper above. What it cannot tell you is whether the branch RUNS — that
     is a drag on a selection box, and it is on the click list. */
  const i = pro.indexOf(`if (d.kind === "gscale")`);
  a(i > 0, "the gscale branch moved");
  const body = pro.slice(i, i + 2200);
  a(/scaleCornerRadii\(sn\.corners/.test(body),
    "the group scale still maps s.corners itself — it would throw on a migrated shape");
  const j = pro.indexOf(`dragCtx = { kind:"gscale"`);
  const snap = pro.slice(Math.max(0, j - 700), j);
  a(/corners: s\.corners\?JSON\.parse\(JSON\.stringify\(s\.corners\)\):null/.test(snap),
    "the snapshot no longer deep-clones corners");
});

/* ---------------- the surfaces that are NOT affected ---------------- */

t("converting a primitive to a path still drops its corner data", () => {
  const i = pro.indexOf("function toEditablePath");
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  const body = pro.slice(i, j + 1);
  a(/delete ps\.corners;/.test(body), "the delete was lost");
  a(/if \(s\.type === "path"\) return/.test(body),
    "a path no longer returns early — the delete would now eat a compound path's corners");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

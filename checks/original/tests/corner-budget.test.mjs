/* How much edge a corner is allowed to eat.
 *
 * Reported from real work: on Shape Builder output off a polar grid — annulus
 * sectors, two radial edges and two arcs — the corner radius stops responding
 * long before the corner looks round, and at one radius setting the four
 * corners of a wedge stop matching because two of them froze and two kept
 * growing.
 *
 * Measured on a 60° sector, inner radius 40, outer 160: the inner arc is
 * 41.9px, so both corners on it cap at 20.9px however high the radius goes,
 * while the corners on the 120px radial edges keep going to 60.
 *
 * The cap was `Math.min(r, lin/2, lout/2)` — half the shorter adjacent side,
 * decided for each corner INDEPENDENTLY. Half of it is geometry and cannot be
 * lifted: two corners on a 41.9px edge cannot both trim 30px without eating
 * past each other and turning the edge inside out. The other half is policy —
 * the rule reserves half the edge for the neighbour even when the neighbour is
 * SHARP and will never use it.
 *
 * So the edge is a shared budget: each corner asks, and if the two demands fit
 * they are both granted in full; if they do not, the edge is split in
 * proportion to what was asked. Two equal demands still meet exactly at the
 * midpoint, which is the invariant that keeps a corner from eating a whole
 * edge, and it is what the pre-existing overlap tests pin.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const names = ["cornersAt", "cornersEnsure", "cornerSubs", "cornerFocusSub", "cornerFocusList",
  "pathCornerSub", "cornerTangents", "pathCornerOK", "pathFillet", "segCtrls",
  "cornerSeg", "cornerSegAt", "cornerSegLen", "cornerSegParamAt", "cornerSegTangent",
  "cornerJoinCubic", "cornerShare", "pathCornerCut", "cornerSubSeg", "cornerSplitAt", "pathD", "cornerDemandAt"];
const api = new Function(["const CORNER_SAMPLES = 48;", "const CORNERABLE_TYPES = [];",
  ...names.map(grab), `return { ${names.join(", ")} };`].join("\n"))();

/* The trim actually applied, measured as ARC LENGTH from the corner anchor to
   the trim point — which is the same quantity for a straight edge and a curved
   one, and is what the clamp is denominated in. */
const trimOut = (sp, i, W, H, r, style, rPrev, rNext) => {
  const cut = api.pathCornerCut(sp, i, W, H, r, style, rPrev, rNext);
  if (!cut) return 0;
  const seg = api.cornerSeg(sp.pts[i], sp.pts[(i + 1) % sp.pts.length], W, H);
  return api.cornerSegLen(api.cornerSubSeg(seg, 0, cut.tOut));
};
const edgeLen = (sp, i, W, H) =>
  api.cornerSegLen(api.cornerSeg(sp.pts[i], sp.pts[(i + 1) % sp.pts.length], W, H));

/* Straight fixture: a tall quad whose top edge is 40px and whose sides are
   100px, so corners 0 and 1 share a SHORT edge and the constraint bites there
   and nowhere else. */
const quad = () => ({ closed: true, pts: [
  { x: 0.0, y: 0.0 }, { x: 0.4, y: 0.0 }, { x: 0.4, y: 1.0 }, { x: 0.0, y: 1.0 },
].map(q => ({ ...q, sm: false, hi: null, ho: null })) });

/* Curved fixture: the reported shape. 60° annulus sector, inner radius 40,
   outer 160, centred in a 400x400 box. Built from real arc handles, so the
   short inner arc is a genuine curve and not a chord pretending to be one. */
function sector() {
  const W = 400, cx = 200, cy = 200, a0 = -Math.PI / 6, a1 = Math.PI / 6, ri = 40, ro = 160;
  const P = (rad, ang) => ({ x: (cx + rad * Math.cos(ang)) / W, y: (cy + rad * Math.sin(ang)) / W });
  const k = (4 / 3) * Math.tan((a1 - a0) / 4);
  const H = (rad, s, e, sign) => { const L = rad * k * sign; return {
    ho: { x: -Math.sin(s) * L / W, y: Math.cos(s) * L / W },
    hi: { x: Math.sin(e) * L / W, y: -Math.cos(e) * L / W } }; };
  const oh = H(ro, a0, a1, 1), ih = H(ri, a1, a0, -1);
  const pts = [
    { ...P(ri, a0), sm: false, hi: ih.hi, ho: null },
    { ...P(ro, a0), sm: false, hi: null, ho: oh.ho },
    { ...P(ro, a1), sm: false, hi: oh.hi, ho: null },
    { ...P(ri, a1), sm: false, hi: null, ho: ih.ho },
  ];
  return { closed: true, pts };
}

t("the reported shape really is limited by its short inner arc", () => {
  /* The existence check. If the fixture's inner arc ever stops being the
     binding edge, every number below is measuring something else. */
  const sp = sector();
  const inner = edgeLen(sp, 3, 400, 400), radial = edgeLen(sp, 0, 400, 400);
  a(Math.abs(inner - 41.9) < 1.5, `inner arc is ${inner.toFixed(1)}px, expected about 41.9`);
  a(radial > 2 * inner, `the radial edge (${radial.toFixed(1)}px) should dwarf the inner arc`);
});

t("two corners asking for the same radius still meet at the midpoint", () => {
  /* The invariant. Equal demands split equally, exactly as the old rule did —
     so nothing changes for the ordinary case of one radius across a shape. */
  const sp = quad(), L = edgeLen(sp, 0, 100, 100);
  a(Math.abs(L - 40) < 0.01, `the short edge is ${L}px, expected 40`);
  const got = trimOut(sp, 0, 100, 100, 30, "round", 30, 30);
  a(Math.abs(got - L / 2) < 0.5, `equal demands gave ${got.toFixed(2)}px, expected ${L / 2}`);
});

t("a corner whose neighbour is sharp gets the whole edge, not half of it", () => {
  // The change. Nothing is reserved for a neighbour that will never use it.
  const sp = quad(), L = edgeLen(sp, 0, 100, 100);
  const got = trimOut(sp, 0, 100, 100, 30, "round", 0, 0);
  a(Math.abs(got - 30) < 0.5,
    `asked 30 with a sharp neighbour on a ${L}px edge, got ${got.toFixed(2)} — half is still being reserved`);
});

t("an edge that cannot satisfy both is split in proportion to what was asked", () => {
  // 60 and 20 on a 40px edge: three to one, so 30 and 10.
  const sp = quad();
  const big = trimOut(sp, 0, 100, 100, 60, "round", 0, 20);
  a(Math.abs(big - 30) < 0.5, `the greedier corner got ${big.toFixed(2)}px, expected 30`);
  const small = trimOut(sp, 1, 100, 100, 20, "round", 60, 0);
  a(Math.abs(small - 10) < 0.5, `the smaller corner got ${small.toFixed(2)}px, expected 10`);
  a(Math.abs((big + small) - 40) < 0.5,
    `together they take ${(big + small).toFixed(2)}px of a 40px edge — they overlap`);
});

t("a corner still cannot trim past the whole edge", () => {
  // The greedy corner asks for far more than the edge and gets the edge.
  const sp = quad(), L = edgeLen(sp, 0, 100, 100);
  const got = trimOut(sp, 0, 100, 100, 9999, "round", 0, 0);
  a(got <= L + 0.5, `trimmed ${got.toFixed(2)}px off a ${L}px edge`);
  a(got > L - 2, `asked for everything and got only ${got.toFixed(2)}px of ${L}`);
});

t("the reported wedge's inner corner doubles when its neighbours are sharp", () => {
  /* The headline. On the measured sector the inner corners froze at 20.9px;
     with the arc no longer half-reserved for a sharp neighbour, the same
     corner reaches the 40px it was asked for. */
  const sp = sector(), inner = edgeLen(sp, 3, 400, 400);
  const shared = trimOut(sp, 3, 400, 400, 40, "round", 40, 40);
  a(Math.abs(shared - inner / 2) < 1,
    `two rounded inner corners should still split the arc, got ${shared.toFixed(2)}`);
  const alone = trimOut(sp, 3, 400, 400, 40, "round", 0, 0);
  a(alone > 39,
    `with sharp neighbours the inner corner reached only ${alone.toFixed(2)}px of the 40 asked for`);
});

t("omitting the neighbours reproduces the old half-the-shorter-side rule", () => {
  /* Backwards compatibility, and it is load-bearing: `pathCornerCut` is called
     directly by other suites and by the un-bake path, none of which know about
     neighbours. Defaulting a missing neighbour to this corner's OWN demand
     makes the shared budget collapse to exactly `min(r, lin/2, lout/2)`. */
  const sp = quad();
  const legacy = trimOut(sp, 0, 100, 100, 30, "round");
  const equal = trimOut(sp, 0, 100, 100, 30, "round", 30, 30);
  a(Math.abs(legacy - equal) < 1e-9,
    `omitting neighbours gave ${legacy.toFixed(4)}, equal demands gave ${equal.toFixed(4)}`);
  a(Math.abs(legacy - 20) < 0.5, `the old rule gave ${legacy.toFixed(2)}px, expected 20`);
});

t("a neighbour that is not actually rounded counts as demanding nothing", () => {
  /* What pathD has to pass. An anchor demands edge only if it is treated AND
     eligible: no corners entry, style none, zero radius, an open contour's
     endpoint, or an anchor pathCornerOK refuses all count as zero. */
  /* N+50: the first argument is the CONTOUR'S OWN list, not the shape. A
     compound path has one list per contour and passing the shape could only
     ever reach whichever one the ranking picked. */
  const sp = quad();
  const cs = [{ s: "round", r: 30 }, { s: "none", r: 30 }, null, { s: "round", r: 0 }];
  a(api.cornerDemandAt(cs, sp, 0) === 30, "a rounded corner did not report its demand");
  a(api.cornerDemandAt(cs, sp, 1) === 0, "a sharp corner claimed edge");
  a(api.cornerDemandAt(cs, sp, 2) === 0, "a missing corners entry claimed edge");
  a(api.cornerDemandAt(cs, sp, 3) === 0, "a zero radius claimed edge");
  const open = { closed: false, pts: quad().pts };
  const co = [{ s: "round", r: 30 }, { s: "round", r: 30 },
              { s: "round", r: 30 }, { s: "round", r: 30 }];
  a(api.cornerDemandAt(co, open, 0) === 0, "an open contour's first endpoint claimed edge");
  a(api.cornerDemandAt(co, open, 3) === 0, "an open contour's last endpoint claimed edge");
  a(api.cornerDemandAt(co, open, 1) === 30, "an interior anchor of an open contour was refused");
});

t("pathD grants the whole edge when the neighbour is sharp", () => {
  /* End to end, through the emitted path data rather than the helper — the
     budget is worthless if pathD does not pass the neighbours. Rounding one
     corner harder must move the outline further along the shared edge than
     rounding both corners the same amount does. */
  const base = { id: 1, type: "path", x: 0, y: 0, w: 100, h: 100, rot: 0, subpaths: [quad()] };
  const both = api.pathD({ ...base, corners: [{ s: "round", r: 30 }, { s: "round", r: 30 }, null, null] });
  const solo = api.pathD({ ...base, corners: [{ s: "round", r: 30 }, null, null, null] });
  const firstX = d => +/M([-\d.]+),/.exec(d)[1];
  a(Math.abs(firstX(both) - 20) < 0.5, `both rounded: outline starts at x=${firstX(both)}, expected 20`);
  a(Math.abs(firstX(solo) - 30) < 0.5,
    `one rounded: outline starts at x=${firstX(solo)}, expected 30 — pathD is not passing the neighbours`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

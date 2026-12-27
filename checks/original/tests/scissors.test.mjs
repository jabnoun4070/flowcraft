/* The Scissors tool — cut a path at ONE point: on a segment or on an anchor.
 *
 * WHAT ALREADY EXISTED, measured before any of this was written, and the
 * reason this file tests a GESTURE rather than a splitter:
 *
 *   `knSplitChain(segs, cuts)` already takes cuts as `{seg, t}` — which is
 *   exactly what one click produces — and `knPieces` already gives the
 *   scissors answer for the case that separates scissors from the knife:
 *
 *       closed path, one cut mid-segment -> 1 run   (the ring OPENED)
 *       closed path, one cut on an anchor -> 1 run
 *       open path,   one cut mid-segment -> 2 runs
 *       open path,   one cut on an anchor -> 2 runs
 *
 *   Measured on the N+74 build, and chord length is conserved to 0.000e+0.
 *   `knCross` is only the adapter that turns a knife STROKE into `{seg, t}`;
 *   it is not the geometry. No splitter is written here and none was needed.
 *
 * THE THREE THINGS THAT DID NOT EXIST, which is what this file is about:
 *
 *   1. A click-point -> `{seg, t}` hit-test. There was none anywhere in the
 *      build. `nearestAnchor` is a CONNECTOR attach point on the bounding-box
 *      SIDE, not a point on the path, and `knifeHover` is a bare pointer
 *      position. This is the only new geometry in the session.
 *   2. A way to hand `knSplitSubpath` a ready-made cut. It hardcoded
 *      `knCross(segs, cut)`, so a caller that already knew where to cut had
 *      to fake a crossing stroke through the point.
 *   3. The tool mode itself.
 *
 * THE SNAP RADIUS IS NOT A FLAT NUMBER (rule 69). It is read off the anchor
 * dot the user is aiming at — `hs = 4.6*hz`, `hz = 1/view.z` — so it is a
 * RESOLUTION OF the on-screen dot and has to be divided by the zoom the same
 * way the dot is. A world-space constant would mean a snap that swallows half
 * the path when you zoom out and cannot be hit when you zoom in. Swept below
 * across zoom (rule 66) and bounded absolutely as well as derivedly (rule 71).
 *
 * WHAT THE SNAP GUARANTEES, and it is the bound worth asserting: snapping
 * never moves the cut further than the snap radius. It lands the cut exactly
 * on the anchor or it does not fire.
 *
 * FIXTURES. Every path here is diagonal and off-origin with awkward
 * coordinates (rules 12, 13). The hit-test fixtures additionally run on a
 * ROTATED host with a NON-SYMMETRIC outline, because a hit-test is a map
 * through `pL2W` and rule 84 is explicit that a fixture symmetric about the
 * thing under test cannot test it — a hit-test that dropped the rotation
 * entirely still finds the right segment on a shape whose outline is
 * symmetric about the centre it is rotating around.
 *
 * No async tests here, so there is no drain loop to strand (rule 46).
 *
 * Run against a different build with:  FC_PRO=... node ...
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps, m) => a(Math.abs(x - y) < eps, `${m} — got ${x}, wanted ${y}`);

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* Lifted LAZILY (rule 19), and in TWO environments on purpose.
 *
 * `KN` holds only names that exist in the N+74 build. `F` adds the two new
 * ones. Keeping them apart is what lets this file answer the question the
 * brief asks — which reds are BEHAVIOUR and which are "does not exist yet" —
 * because a single environment would throw on the missing name and report the
 * three tests of already-shipped geometry as failures too. Those three must
 * be GREEN against the current build; if they are ever red, the geometry
 * claim this whole session rests on has moved. */
const KN_NAMES = ["knSegChord","knSplitSeg","knCross","knSplitChain","knPieces","knAnchors",
                  "knRunLen","knRunMid","knSegs","knSegInt","knSplitSubpath","knPathShape",
                  "pL2W","pW2L","segCtrls","cubicAt","makeShape","refitPathBox",
                  "pathLocalBBox","pointInPoly"];
const SC_NAMES = ["scisNearestOnSegs","scisHit"];

/* The constant lives at top level in the page, so it has to be injected into
   the lifted scope the way join-paths.test.mjs injects JOIN_MERGE_EPS. The
   placeholder is deliberately ABSURD rather than plausible: if the real line
   ever stops matching, every snap assertion below fails loudly instead of
   quietly testing a number this file made up. */
const SNAPLINE = /const SCIS_SNAP_PX = [\d.]+;/.exec(pro);

const build = names => new Function("state", [
  SNAPLINE ? SNAPLINE[0] : "const SCIS_SNAP_PX = -1;",
  ...names.map(grab),
  `return {${names.join(",")}, SCIS_SNAP_PX};`,
].join("\n"))({ shapes: [], nextId: 99 });

let KNENV = null, ENV = null;
const KN = () => KNENV || (KNENV = build(KN_NAMES));
const F  = () => ENV   || (ENV   = build([...KN_NAMES, ...SC_NAMES]));

/* ---------- fixtures ---------- */

// Off-origin, non-square, awkward numbers.
const host = (rot = 0) => ({ type:"path", x: 37, y: 61, w: 214, h: 173, rot });

/* A NON-SYMMETRIC quad: no centre symmetry, so a hit-test that forgets the
   host's rotation gives a different answer from one that applies it (rule 84).
   Diagonal on every edge (rule 13). */
const quad = [
  { x:0.07, y:0.13, sm:false, hi:null, ho:null },
  { x:0.83, y:0.21, sm:false, hi:null, ho:null },
  { x:0.91, y:0.79, sm:false, hi:null, ho:null },
  { x:0.19, y:0.87, sm:false, hi:null, ho:null },
];

/* A curved fixture whose extremes do NOT sit on its anchors — oblique handles
   (rule 78), so the nearest-point search has to actually walk the curve
   instead of getting the right answer off the anchors alone. */
const curvy = [
  { x:0.11, y:0.17, sm:true, hi:{ x:-0.13, y:-0.09 }, ho:{ x: 0.19, y: 0.14 } },
  { x:0.79, y:0.31, sm:true, hi:{ x:-0.17, y: 0.11 }, ho:{ x: 0.15, y:-0.10 } },
  { x:0.87, y:0.83, sm:true, hi:{ x: 0.09, y:-0.21 }, ho:{ x:-0.08, y: 0.18 } },
  { x:0.23, y:0.71, sm:true, hi:{ x: 0.16, y: 0.12 }, ho:{ x:-0.14, y:-0.11 } },
];

const shapeOf = (pts, closed, rot = 0) => ({ ...host(rot), subpaths: [{ closed, pts }] });

/* Brute-force nearest point on a chain, by dense sampling. This is the
   INDEPENDENT implementation rule 28 asks for: the thing under test is a
   refined search and a dense scan is a different algorithm reaching the same
   answer, so agreement between them is evidence and not a tautology. */
const bruteNearest = (E, segs, pt) => {
  let best = null;
  for (let i = 0; i < segs.length; i++){
    const s = segs[i];
    for (let k = 0; k <= 20000; k++){
      const tt = k / 20000;
      const q = s.line
        ? { x: s.p0.x + (s.p3.x - s.p0.x) * tt, y: s.p0.y + (s.p3.y - s.p0.y) * tt }
        : E.cubicAt(s.p0, s.c1, s.c2, s.p3, tt);
      const d = Math.hypot(q.x - pt.x, q.y - pt.y);
      if (!best || d < best.d) best = { seg: i, t: tt, d };
    }
  }
  return best;
};

const ptAt = (E, segs, seg, tt) => {
  const s = segs[seg];
  return s.line ? { x: s.p0.x + (s.p3.x - s.p0.x) * tt, y: s.p0.y + (s.p3.y - s.p0.y) * tt }
                : E.cubicAt(s.p0, s.c1, s.c2, s.p3, tt);
};

/* ---------- 1. the geometry that already exists ---------- */

t("a CLOSED path cut once comes back as ONE open run, not two shapes", () => {
  const E = KN();
  const segs = E.knSegs(host(), { closed:true, pts:quad });
  const { chain, breaks } = E.knSplitChain(segs, [{ seg:1, t:0.4137 }]);
  const runs = E.knPieces(chain, breaks, true).filter(r => r.length && E.knRunLen(r) > 0.5);
  a(runs.length === 1, `a ring cut once must give 1 run, got ${runs.length}`);
  // ...and it is the WHOLE ring, re-opened. Nothing is thrown away.
  const whole = E.knRunLen(segs);
  near(E.knRunLen(runs[0]), whole, 1e-9, "the opened ring is not the whole ring");
});

t("an OPEN path cut once comes back as TWO runs whose lengths sum to the original", () => {
  const E = KN();
  const segs = E.knSegs(host(), { closed:false, pts:quad });
  const before = E.knRunLen(segs);
  const { chain, breaks } = E.knSplitChain(segs, [{ seg:1, t:0.4137 }]);
  const runs = E.knPieces(chain, breaks, false).filter(r => r.length && E.knRunLen(r) > 0.5);
  a(runs.length === 2, `an open path cut once must give 2 runs, got ${runs.length}`);
  near(runs.reduce((s, r) => s + E.knRunLen(r), 0), before, 1e-9, "length was not conserved");
});

t("cutting exactly ON an anchor splits there without inventing a zero-length piece", () => {
  const E = KN();
  const segs = E.knSegs(host(), { closed:false, pts:quad });
  const { chain, breaks } = E.knSplitChain(segs, [{ seg:1, t:0 }]);
  a(chain.length === segs.length, `t=0 must not split a segment — chain grew to ${chain.length}`);
  const runs = E.knPieces(chain, breaks, false).filter(r => r.length);
  a(runs.length === 2, `expected 2 runs at an anchor, got ${runs.length}`);
  for (const r of runs) a(E.knRunLen(r) > 1e-6, "a zero-length run was emitted");
});

/* ---------- 2. the hit-test ---------- */

t("scisNearestOnSegs exists", () => {
  a(/function scisNearestOnSegs\(/.test(pro), "no scisNearestOnSegs in the build");
});

t("the hit-test agrees with a dense brute-force scan on a CURVED path", () => {
  /* Rule 28: cross-check against an independent implementation. A refined
     search and a 20000-step scan are different algorithms; agreeing to well
     under a pixel is evidence, and it is the assertion that would catch a
     search that returns the nearest SAMPLE rather than the nearest point. */
  const E = F();
  const segs = E.knSegs(host(), { closed:true, pts:curvy });
  /* A DETERMINISTIC GRID of 144 probes, not a handful of hand-picked ones.
     The first draft used six, and the sabotage that returns the nearest
     SAMPLE instead of the nearest POINT survived it: six probes happened to
     miss the places where a sample sits furthest from the true minimum.
     Measured over the grid, the refined search agrees with brute force to
     4.0e-3 px and the unrefined one is out by 0.4729 px, so a bound of 0.05
     sits an order of magnitude clear of both. Rule 71: the number is flat and
     absolute, not derived from anything the sabotage can move. */
  let worstD = 0, worstT = 0;
  for (let gx = 0; gx < 12; gx++) for (let gy = 0; gy < 12; gy++){
    const probe = { x: 20 + gx * 24.7, y: 40 + gy * 20.3 };
    const got = E.scisNearestOnSegs(segs, probe);
    const want = bruteNearest(E, segs, probe);
    a(got, "the hit-test returned nothing");
    a(Number.isFinite(got.t) && Number.isFinite(got.d), "the hit-test returned non-finite values");
    worstD = Math.max(worstD, Math.abs(got.d - want.d));
    if (got.seg === want.seg){
      const gp = ptAt(E, segs, got.seg, got.t), wp = ptAt(E, segs, want.seg, want.t);
      worstT = Math.max(worstT, Math.hypot(gp.x - wp.x, gp.y - wp.y));
    }
  }
  a(worstD < 0.05, `hit-test distance disagrees with brute force by ${worstD.toFixed(4)}px`);
  a(worstT < 0.05, `hit-test point disagrees with brute force by ${worstT.toFixed(4)}px`);
});

t("the hit-test HONOURS the host's rotation", () => {
  /* Rule 84. The fixture is a non-symmetric quad on a rotated host, and the
     probe is a point that sits ON the rotated outline. A hit-test that
     forgot pL2W would report a large distance for a point that is exactly on
     the path. The pivot is NOT zero and the outline is NOT symmetric about
     it, so the two builds genuinely disagree. */
  const E = F();
  const h = host(68.9);
  const segs = E.knSegs(h, { closed:true, pts:quad });
  // A point exactly on segment 2 at t = 0.3719, in world space.
  const on = ptAt(E, segs, 2, 0.3719);
  const got = E.scisNearestOnSegs(segs, on);
  a(got.d < 0.01, `a point ON the rotated path reads ${got.d.toFixed(4)}px away`);
  a(got.seg === 2, `expected segment 2, got ${got.seg}`);
  near(got.t, 0.3719, 0.01, "the parameter on the rotated path is wrong");
});

t("the rotated fixture is one where rotation MATTERS — control", () => {
  /* Rule 16 in reverse: prove the fixture above can fail. The same local
     point mapped through an UNROTATED host lands somewhere else entirely,
     so the assertion is not passing because the two agree. */
  const E = F();
  const rotSegs = E.knSegs(host(68.9), { closed:true, pts:quad });
  const flatSegs = E.knSegs(host(0), { closed:true, pts:quad });
  const on = ptAt(E, rotSegs, 2, 0.3719);
  const wrong = E.scisNearestOnSegs(flatSegs, on);
  a(wrong.d > 10, `the fixture cannot see rotation — the unrotated host reads only ${wrong.d.toFixed(3)}px away`);
});

t("a coarse sampler brackets the WRONG minimum on a doubling-back segment", () => {
  /* Rule 67 in full. The sample count came back as a safe no-op against every
     fixture in this file — 0.0000px difference over 4000 probes — and the
     honest reading of that was not "the constant does not matter" but "these
     fixtures cannot vary it". The segments above are all gentle, so a bracket
     of one-eighth still contains the true minimum and the refinement recovers
     it either way.

     A segment that DOUBLES BACK separates them, because squared distance then
     has several local minima and a coarse scan hands the refinement the wrong
     one to close on. Measured: 377px. That is the fixture the constant needed,
     and it is why the count is derived from the segment's own chord (rule 69)
     rather than being a flat number that happens to work on gentle curves. */
  const E = F();
  const seg = { p0:{ x:0, y:0 }, c1:{ x:900, y:-400 }, c2:{ x:-900, y:400 },
                p3:{ x:600, y:60 }, line:false };
  a(E.knSegChord(seg) > 600, "the fixture is not long enough to need a fine sampler");
  const probe = { x: 564.758, y: -283.968 };
  const got = E.scisNearestOnSegs([seg], probe);
  const want = bruteNearest(E, [seg], probe);
  const gp = ptAt(E, [seg], 0, got.t), wp = ptAt(E, [seg], 0, want.t);
  a(Math.hypot(gp.x - wp.x, gp.y - wp.y) < 1,
    `the cut landed ${Math.hypot(gp.x - wp.x, gp.y - wp.y).toFixed(1)}px from the true nearest point`);
});

t("a click far off the path CLAMPS to an end, it does not run past it", () => {
  /* A straight segment is solved by projection, and an unclamped projection
     reports a nearer "hit" at a parameter outside [0,1] — a point that is not
     on the segment at all. Sabotaged, probe (300,70) reads t=1.507 at 34.47px
     where the truth is t=1 at 89.65px: not merely wrong but CONFIDENTLY wrong,
     because the smaller distance also wins the nearest-segment race. */
  const E = F();
  const segs = E.knSegs(host(), { closed:true, pts:quad });
  for (const probe of [{ x: 400, y: 300 }, { x: -100, y: -60 }, { x: 300, y: 70 }]){
    const got = E.scisNearestOnSegs(segs, probe);
    a(got.t >= 0 && got.t <= 1, `the parameter escaped the segment: t=${got.t.toFixed(3)}`);
    const want = bruteNearest(E, segs, probe);
    a(Math.abs(got.d - want.d) < 0.05,
      `off-path probe reports ${got.d.toFixed(2)}px where brute force says ${want.d.toFixed(2)}px`);
  }
});

/* ---------- 3. the anchor snap ---------- */

t("SCIS_SNAP_PX is read off the anchor dot, not invented", () => {
  /* Rule 24: the harness must not restate the constant. Rule 71: a bound on
     it has to be ABSOLUTE as well, or a sabotage that opens it wide moves the
     assertion with it. Both are here. */
  const m = pro.match(/const SCIS_SNAP_PX\s*=\s*([\d.]+)/);
  a(m, "SCIS_SNAP_PX is not in the build");
  const v = parseFloat(m[1]);
  /* BOUNDED WINDOW (rule 32). The first draft matched /const hs = ([\d.]+)\*hz/
     across the whole document and picked up the RESIZE HANDLE at 4.5*hz, six
     thousand lines earlier, then reported the build wrong by 0.1px. There are
     exactly two `hs` half-sizes in the page and they are different numbers for
     good reasons. Anchor the search on the anchor dot's own markup and walk
     BACK to the nearest declaration, so it cannot drift onto the other one. */
  const dotAt = pro.indexOf('class="pa-dot"');
  a(dotAt > 0, "the anchor dot markup is not where it was");
  const before = pro.slice(0, dotAt);
  /* The LAST declaration before the markup, not the first. A backwards-looking
     regex anchored with `[^]*$` still matches greedily from the START of the
     slice, which is the same rule-32 fault one level down — it walked all the
     way back to the resize handle again. */
  const dotAll = [...before.matchAll(/const hs = ([\d.]+)\*hz;/g)];
  a(dotAll.length, "could not find the anchor dot's half-size to compare against");
  const dot = dotAll[dotAll.length - 1];
  const hsAll = [...pro.matchAll(/const hs = ([\d.]+)\*hz;/g)].map(m => m[1]);
  a(hsAll.length === 2 && new Set(hsAll).size === 2,
    `expected two DISTINCT hs half-sizes, found ${hsAll.join(", ")} — the anchor above may have drifted`);
  near(v, parseFloat(dot[1]), 1e-9,
       "the snap radius is not the anchor dot's half-size — it must be a resolution OF the dot");
  a(v > 0 && v <= 12, `SCIS_SNAP_PX = ${v} — outside the absolute ceiling of 12 screen px`);
});

t("the snap radius MOVES with zoom (rule 66)", () => {
  /* A world-space snap radius is flat in the zoom and would swallow half the
     path zoomed out. Swept across the parameter it is supposed to depend on;
     a flat reading fails here rather than being believed. */
  const E = F();
  const h = host();
  const segs = E.knSegs(h, { closed:true, pts:quad });
  const anchor = segs[1].p0;
  const seen = [];
  for (const z of [0.37, 1, 2.9, 8.3]){
    // A probe just far enough along the path that it snaps at low zoom only.
    const probe = ptAt(E, segs, 1, 0.035);
    const s = { ...h, subpaths: [{ closed:true, pts:quad }] };
    const hit = E.scisHit(s, probe, z);
    seen.push(hit.snapped ? 1 : 0);
  }
  a(new Set(seen).size > 1,
    `the snap fired the same way at every zoom (${seen.join(",")}) — it is not reading the zoom`);
  a(seen[0] === 1 && seen[seen.length - 1] === 0,
    `expected the snap to fire zoomed OUT and not zoomed IN, got ${seen.join(",")}`);
});

t("the snap never moves the cut further than the snap radius", () => {
  /* The bound that makes the snap safe. It lands the cut exactly on the
     anchor or it does not fire; there is no third outcome where the cut
     drifts. Checked over a sweep of positions along one segment. */
  const E = F();
  const h = host();
  const s = { ...h, subpaths: [{ closed:true, pts:quad }] };
  const segs = E.knSegs(h, { closed:true, pts:quad });
  const z = 1.6;
  a(E.SCIS_SNAP_PX > 0, "SCIS_SNAP_PX is a placeholder — the injected line stopped matching");
  const R = E.SCIS_SNAP_PX / z;
  let snaps = 0, frees = 0;
  for (let k = 0; k <= 200; k++){
    const tt = k / 200;
    const probe = ptAt(E, segs, 1, tt);
    const hit = E.scisHit(s, probe, z);
    const landed = ptAt(E, E.knSegs(h, { closed:true, pts:quad }), hit.seg, hit.t);
    const moved = Math.hypot(landed.x - probe.x, landed.y - probe.y);
    if (hit.snapped){ snaps++; a(moved <= R + 1e-6, `a snap moved the cut ${moved.toFixed(3)}px, past the radius ${R.toFixed(3)}px`); }
    else { frees++; a(moved < 0.5, `an unsnapped cut drifted ${moved.toFixed(3)}px off the click`); }
  }
  a(snaps > 0, "no probe snapped at all — the fixture cannot vary the thing under test");
  a(frees > 0, "every probe snapped — the fixture cannot vary the thing under test");
});

t("a snapped cut lands EXACTLY on the anchor, at t=0 or t=1", () => {
  const E = F();
  const h = host();
  const s = { ...h, subpaths: [{ closed:true, pts:quad }] };
  const segs = E.knSegs(h, { closed:true, pts:quad });
  const probe = ptAt(E, segs, 1, 0.004);
  const hit = E.scisHit(s, probe, 1);
  a(hit.snapped, "a probe a fraction of a percent along the segment did not snap");
  a(hit.t === 0 || hit.t === 1, `a snapped cut must sit on an anchor, got t=${hit.t}`);
});

/* ---------- 4. the way in to knSplitSubpath ---------- */

t("knSplitSubpath takes a READY-MADE cut without a crossing stroke", () => {
  /* Gap 2. The scissors knows exactly where it is cutting; making it fake a
     stroke through the point and letting knCross rediscover it would put an
     approximation between a click and an exact parameter for no reason. */
  const E = F();
  const h = host();
  const runs = E.knSplitSubpath(h, { closed:true, pts:quad }, null, [{ seg:1, t:0.4137 }]);
  a(runs, "knSplitSubpath refused a ready-made cut");
  a(runs.length === 1, `a ring cut once must give 1 run, got ${runs.length}`);
});

t("the ready-made path and the stroke path agree where both can be used", () => {
  /* Rule 15 / rule 61: two ways in must mean the same thing, or the scissors
     and the knife quietly diverge. A stroke drawn through the same point must
     give the same runs as handing the parameter over directly. */
  const E = F();
  const h = host();
  const segs = E.knSegs(h, { closed:true, pts:quad });
  const at = ptAt(E, segs, 1, 0.4137);
  // A short stroke straight through that point, normal-ish to the path.
  const stroke = [[at.x - 9, at.y - 7], [at.x + 9, at.y + 7]];
  const viaStroke = E.knSplitSubpath(h, { closed:true, pts:quad }, stroke);
  const viaCut = E.knSplitSubpath(h, { closed:true, pts:quad }, null, [{ seg:1, t:0.4137 }]);
  a(viaStroke && viaCut, "one of the two routes refused the cut");
  a(viaStroke.length === viaCut.length,
    `stroke gave ${viaStroke.length} runs, ready-made gave ${viaCut.length}`);
  near(E.knRunLen(viaCut[0]), E.knRunLen(viaStroke[0]), 0.5,
       "the two routes disagree about the run length");
});

t("the existing stroke callers are UNCHANGED by the widened signature", () => {
  /* Rule 23 / rule 60: widening a shared signature must not alter what the
     callers that did not ask for it get. Three-argument calls still route
     through knCross.

     Lifted from KN, not F, so it is green against the build BEFORE the
     widening as well as after. A regression guard that only comes into
     existence alongside the change it guards has never seen the other build
     and cannot testify about it (rule 16, read backwards). */
  const E = KN();
  const h = host();
  /* Diagonal and long enough to leave the ring on BOTH sides — measured at
     2 crossings. The first draft of this fixture was a short segment near the
     outline that crossed it ZERO times, and it reported "got 1" as though the
     build were broken. It was the fixture. */
  const stroke = [[10, 90], [290, 230]];
  const crossings = E.knCross(E.knSegs(h, { closed:true, pts:quad }), stroke);
  a(crossings.length === 2, `the fixture must cross twice to mean anything, it crosses ${crossings.length}`);
  const runs = E.knSplitSubpath(h, { closed:true, pts:quad }, stroke);
  a(runs && runs.length === 2, `a stroke clean through a ring must give 2 runs, got ${runs && runs.length}`);
});

t("an empty ready-made cut list means CUT NOWHERE, even with a stroke present", () => {
  /* Rule 72. The first draft passed `null` for the stroke as well, so the two
     candidate behaviours COINCIDED — falling through to knCross(segs, null)
     also returns nothing, and the fixture could not tell "the empty list was
     honoured" from "the empty list was ignored". Handing over a stroke that
     WOULD cut, alongside an empty list that says not to, is the fixture where
     they disagree. */
  const E = F();
  const h = host();
  const stroke = [[10, 90], [290, 230]];
  a(E.knSplitSubpath(h, { closed:true, pts:quad }, stroke).length === 2,
    "the control stroke does not cut, so this fixture proves nothing");
  const runs = E.knSplitSubpath(h, { closed:true, pts:quad }, stroke, []);
  a(runs === null, "an empty cut list was ignored and the stroke was cut with instead");
});

/* ---------- 5. the result is ONE OPEN path ---------- */

t("a cut ring becomes ONE shape with ONE OPEN subpath", () => {
  /* Scope, checked rather than assumed: knPathShape's closedFlags defaults to
     open, so the ring comes back open — which is what makes this scissors and
     not a boolean split. */
  const E = F();
  const h = host();
  const runs = E.knSplitSubpath(h, { closed:true, pts:quad }, null, [{ seg:1, t:0.4137 }]);
  const ns = E.knPathShape([E.knAnchors(runs[0])], { stroke:"#000", strokeW:2 });
  a(ns, "knPathShape returned nothing");
  a(ns.subpaths.length === 1, `expected 1 subpath, got ${ns.subpaths.length}`);
  a(ns.subpaths[0].closed === false, "the cut ring came back CLOSED — it must open");
  /* n + 2, and the arithmetic is worth spelling out because the first draft of
     this file said n + 1 and called the build wrong. Cutting mid-segment
     INVENTS one anchor at the cut, and that anchor then appears TWICE — once
     as the start of the opened ring and once as its end. 4 + 1 new + 1
     duplicate = 6. The anchor case below is n + 1 for the mirror reason: it
     invents nothing and only duplicates. */
  a(ns.subpaths[0].pts.length === quad.length + 2,
    `a ring of ${quad.length} anchors cut mid-segment must give ${quad.length + 2} anchors, got ${ns.subpaths[0].pts.length}`);
});

t("cutting a ring ON an anchor gives one open path with no duplicate anchor", () => {
  const E = F();
  const h = host();
  const runs = E.knSplitSubpath(h, { closed:true, pts:quad }, null, [{ seg:1, t:0 }]);
  a(runs && runs.length === 1, `expected 1 run, got ${runs && runs.length}`);
  const ns = E.knPathShape([E.knAnchors(runs[0])], { stroke:"#000", strokeW:2 });
  a(ns.subpaths[0].closed === false, "the ring did not open");
  /* The anchor cut ON becomes both ends of the open path, so it appears
     twice — once as the start, once as the end. That is the ring unrolled,
     and it is n+1 anchors for the same reason the mid-segment case is. */
  a(ns.subpaths[0].pts.length === quad.length + 1,
    `expected ${quad.length + 1} anchors, got ${ns.subpaths[0].pts.length}`);
});

t("the cut path is the SAME CURVE — sampled, not eyeballed", () => {
  /* The non-destructive claim, on a curved ring. Every point of the opened
     path must lie on the original. Sampled in world space; the box is refitted
     under it, so a fit that moved the artwork shows here. */
  const E = F();
  const h = host(23.4);
  const sp = { closed:true, pts:curvy };
  const before = E.knSegs(h, sp);
  const runs = E.knSplitSubpath(h, sp, null, [{ seg:2, t:0.5837 }]);
  const ns = E.knPathShape([E.knAnchors(runs[0])], { stroke:"#000", strokeW:2 });
  const after = E.knSegs(ns, ns.subpaths[0]);
  let worst = 0;
  for (const s of after) for (let k = 0; k <= 40; k++){
    const q = E.cubicAt(s.p0, s.c1, s.c2, s.p3, k / 40);
    let d = Infinity;
    for (const o of before) for (let j = 0; j <= 400; j++){
      const r = E.cubicAt(o.p0, o.c1, o.c2, o.p3, j / 400);
      d = Math.min(d, Math.hypot(q.x - r.x, q.y - r.y));
    }
    worst = Math.max(worst, d);
  }
  a(worst < 0.35, `the cut moved the curve by ${worst.toFixed(4)}px`);
});

/* ---------- 6. the tool mode, and that it is PLUGGED IN ---------- */

t("there is a scissorsMode flag and a setScissorsMode", () => {
  a(/let scissorsMode = false;/.test(pro), "scissorsMode is not declared");
  a(/function setScissorsMode\(on\)\{/.test(pro), "setScissorsMode does not exist");
});

t("all FIVE other tool setters disarm the scissors, and it disarms all five", () => {
  /* The failure this is written against: a sixth mode added with reciprocal
     disarms in only some of the five leaves TWO tools armed at once, and
     nothing on screen says which one will take the click. The standing note
     said four setters; there are five, and the list is derived from the source
     rather than restated (rule 25) so the next tool fails here by name. */
  const setters = [...pro.matchAll(/function (set(?:Hand|Pen|Knife|Eraser|ShapeBuilder)Mode)\(on\)\{/g)]
    .map(m => m[1]);
  a(setters.length === 5, `expected 5 sibling setters, found ${setters.length}: ${setters}`);
  for (const name of setters){
    const body = grab(name);
    a(/setScissorsMode\(false\)/.test(body), `${name} does not disarm the scissors`);
  }
  const mine = grab("setScissorsMode");
  for (const name of setters)
    a(new RegExp(`${name}\\(false\\)`).test(mine), `setScissorsMode does not disarm ${name}`);
});

t("the connector-port block stands down in scissors mode", () => {
  /* Rule 32: bounded window. The gate is one line and it is matched as one
     line, not across the document. */
  const line = pro.split("\n").find(l => l.includes("if (hs && connPortsOn && !dragCtx"));
  a(line, "the hover-port gate is not where it was");
  a(/!scissorsMode/.test(line), "the ports do not stand down for the scissors");
});

t("Escape leaves the tool and V resets it", () => {
  /* BOUNDED WINDOW, and the first draft was not. It anchored on
     `if (e.key === "Escape")` — with spaces — which matches an equation-editor
     handler two thousand lines earlier, so the assertion read a window that
     could never contain a tool mode and reported the wiring missing while it
     was sitting there correctly. The global handler is the `else if` form.
     Rule 14: check the anchor before believing "NOT CAUGHT". */
  const at = pro.indexOf('else if (e.key==="Escape"){');
  a(at > 0, "the global Escape handler is not where it was");
  const esc = pro.slice(at, at + 5000).replace(/\/\/[^\n]*/g, "").replace(/\/\*[^]*?\*\//g, "");
  a(/if \(scissorsMode\)\{\s*setScissorsMode\(false\)/.test(esc),
    "Escape does not leave scissors mode");
  const v = pro.split("\n").find(l => l.includes('e.key.toLowerCase()==="v"') && l.includes("setHandMode(false)"));
  a(v && /setScissorsMode\(false\)/.test(v), "V does not reset the scissors");
});

t("there is a toolbar button, and it is wired", () => {
  a(/id="scissorsBtn"/.test(pro), "no #scissorsBtn in the toolbar");
  a(/\$\("#scissorsBtn"\)\.onclick = \(\) => setScissorsMode\(!scissorsMode\);/.test(pro),
    "the scissors button has no onclick");
  const btn = pro.slice(pro.indexOf('id="scissorsBtn"'), pro.indexOf('id="scissorsBtn"') + 400);
  a(/Shift\+S/.test(btn), "the button does not name its shortcut");
});

t("the shortcut is bound and does not collide", () => {
  const line = pro.split("\n").find(l => /setScissorsMode\(!scissorsMode\)/.test(l) && /e\.key/.test(l));
  a(line, "Shift+S is not bound");
  a(/e\.shiftKey/.test(line), "the scissors shortcut is not shifted — plain S is not free to take");
  /* Rule 25: derive the collision rather than restate a list. Exactly one
     handler may claim shifted S. */
  const claims = pro.split("\n").filter(l => /e\.shiftKey && e\.key\.toLowerCase\(\)==="s"/.test(l));
  a(claims.length === 1, `${claims.length} handlers claim Shift+S`);
});

t("pointerdown routes to the scissors BEFORE the ordinary selection branches", () => {
  /* Rule 7 and the standing "test that it is plugged in" note: the engine can
     be perfect and unreachable. The scissors branch has to sit with the other
     tool branches, ahead of the marquee and the shape hit-test, or a click
     inside a filled shape selects it instead of cutting. */
  const down = pro.indexOf("if (knifeMode){", pro.indexOf("function onPointerDown"));
  const scis = pro.indexOf("if (scissorsMode){", pro.indexOf("function onPointerDown"));
  a(scis > 0, "no scissors branch in pointerdown");
  const marquee = pro.indexOf('dragCtx = { kind:"marquee"', pro.indexOf("function onPointerDown"));
  a(marquee < 0 || scis < marquee, "the scissors branch sits after the marquee branch");
  a(Math.abs(scis - down) < 6000, "the scissors branch is nowhere near the other tool branches");
});

t("applyScissors is ONE undo step and it says what it did", () => {
  const body = grab("applyScissors");
  const pushes = (body.match(/undoStack\.push\(/g) || []).length;
  a(pushes === 1, `applyScissors pushes ${pushes} undo entries — one cut is one undo`);
  a(/toast\(/.test(body), "applyScissors never reports back (rule 44's cousin: a verb that does nothing visible)");
  a(/sel = /.test(body), "applyScissors does not settle the selection");
});

/* ---------- 6b. applyScissors RUN, not read ---------- */

/* Rule 7: a test that asserts the source text of a branch proves the branch
   exists, not that it runs. The "only the clicked subpath is cut" guard is
   one `i === hit.sub` and it is exactly the kind of line a refactor drops, so
   it gets RUN against a real compound path rather than matched.

   The rig supplies the globals applyScissors reaches for. Every stub is at
   least as strict as the thing it replaces (rule 43): `toast` records rather
   than swallowing, `renderAll` is a no-op because there is no DOM, and
   `makeShape` is the page's own — a kinder stub that spliced its result into
   state would hide the very splice this test is checking. */
let RIG = null;
const rig = () => RIG || (RIG = (() => {
  const names = [...KN_NAMES, ...SC_NAMES, "knStyleOf", "nonPathType",
                 "strokeOnlyShape", "fxHasPattern", "scisPick", "applyScissors"];
  const src = [
    SNAPLINE ? SNAPLINE[0] : "const SCIS_SNAP_PX = -1;",
    ...names.map(grab),
    `let sel = new Set(), selConn = null, pathEditId = null, scisHover = null;
     let undoStack = [], redoStack = [];
     const view = { z: 1 };
     const toasts = [];
     const toast = m => toasts.push(m);
     const updateHistBtns = () => {};
     const renderAll = () => {};
     const toEditablePath = () => { throw new Error("a path fixture must never reach toEditablePath"); };
     return { applyScissors, scisPick,
              peek: () => ({ shapes: state.shapes, sel: [...sel], pathEditId,
                             undo: undoStack.length, toasts: toasts.slice() }) };`,
  ].join("\n");
  return st => new Function("state", src)(st);
})());

t("applyScissors cuts ONLY the subpath that was clicked", () => {
  /* A compound path: two rings. The click lands on the FIRST, and the second
     must come back untouched and still CLOSED. Sabotaged to cut every subpath,
     the second ring is handed a segment index it does not have, records no
     break, and is rebuilt as a single run — which knPathShape then writes out
     OPEN. A hole silently stops being a hole and nothing on screen says so. */
  const E = F();
  const inner = quad.map(pt => ({ ...pt, x: 0.35 + pt.x * 0.3, y: 0.35 + pt.y * 0.3 }));
  const shape = { id: 7, type:"path", ...host(), rot: 0,
                  stroke:"#000", strokeW: 2, fill:"none",
                  subpaths: [{ closed:true, pts: quad }, { closed:true, pts: inner }] };
  const st = { shapes: [shape], nextId: 50 };
  const R = rig()(st);
  // Click exactly on the OUTER ring, mid-segment.
  const segs = E.knSegs(shape, shape.subpaths[0]);
  const at = ptAt(E, segs, 1, 0.4137);
  R.applyScissors({ x: at.x, y: at.y });
  const out = R.peek();
  a(out.undo === 1, `expected one undo entry, got ${out.undo}`);
  a(out.shapes.length === 1, `expected 1 shape, got ${out.shapes.length}`);
  const sps = out.shapes[0].subpaths;
  a(sps.length === 2, `expected 2 subpaths, got ${sps.length}`);
  const openCount = sps.filter(sp => !sp.closed).length;
  a(openCount === 1, `exactly one contour must open; ${openCount} did`);
  /* And it must be the one that was CLICKED. A build that cut the wrong
     contour also opens exactly one, so the count alone cannot choose between
     them (rule 72) — the anchor count says which. */
  a(sps[0].pts.length === quad.length + 2 && sps[1].closed,
    "the wrong contour was opened");
});

t("applyScissors on a single closed path enters path edit on the result", () => {
  /* The selection rule, stated in the source and checked here rather than
     discovered later: one resulting shape means path edit is entered on it,
     because two new open ends are the entire visible result of the gesture. */
  const E = F();
  const shape = { id: 3, type:"path", ...host(), rot: 0,
                  stroke:"#000", strokeW: 2, fill:"none",
                  subpaths: [{ closed:true, pts: quad }] };
  const st = { shapes: [shape], nextId: 50 };
  const R = rig()(st);
  const segs = E.knSegs(shape, shape.subpaths[0]);
  const at = ptAt(E, segs, 2, 0.55);
  R.applyScissors({ x: at.x, y: at.y });
  const out = R.peek();
  a(out.shapes.length === 1, `expected 1 shape, got ${out.shapes.length}`);
  a(out.shapes[0].subpaths[0].closed === false, "the ring did not open");
  a(out.sel.length === 1 && out.sel[0] === out.shapes[0].id, "the result is not selected");
  a(out.pathEditId === out.shapes[0].id, "path edit was not entered on the single result");
  a(out.toasts.length === 1, `expected exactly one toast, got ${out.toasts.length}`);
});

t("a click nowhere near a path reports back instead of cutting silently", () => {
  const E = F();
  const shape = { id: 4, type:"path", ...host(), rot: 0,
                  stroke:"#000", strokeW: 2, fill:"none",
                  subpaths: [{ closed:true, pts: quad }] };
  const st = { shapes: [shape], nextId: 50 };
  const R = rig()(st);
  R.applyScissors({ x: 5000, y: 5000 });
  const out = R.peek();
  a(out.undo === 0, "a missed click pushed an undo entry");
  a(out.shapes.length === 1 && out.shapes[0].subpaths[0].closed,
    "a missed click changed the document");
  a(out.toasts.length === 1, "a missed click said nothing (rule 44)");
});

/* ---------- 7. the sliver guard, stated rather than assumed ---------- */

t("a cut a fraction of a pixel from an open end is refused, not shipped as a sliver", () => {
  /* knSplitSubpath filters runs under 0.5px and then demands 2 runs from an
     open path. Cutting essentially at the end therefore reads as 'not cut'.
     That is the right answer and it is asserted so a future change to the
     filter has to come here and say so. The constant is read from the source,
     not restated (rule 24). */
  const E = F();
  const m = pro.match(/knRunLen\(r\) > ([\d.]+)\)/);
  a(m, "could not read the sliver bound from the source");
  const SLIVER = parseFloat(m[1]);
  a(SLIVER > 0 && SLIVER <= 2, `the sliver bound is ${SLIVER}px — outside the absolute ceiling`);
  const E2 = F();
  const h = host();
  const segs = E2.knSegs(h, { closed:false, pts:quad });
  const L = E2.knSegChord(segs[0]);
  const tiny = (SLIVER * 0.5) / L;           // half the bound along the first segment
  const runs = E2.knSplitSubpath(h, { closed:false, pts:quad }, null, [{ seg:0, t:tiny }]);
  a(runs === null, "a sub-sliver cut at an open end was accepted");
});

t("...and a cut comfortably past the sliver bound IS accepted — control", () => {
  /* Rule 59: a file whose assertions are all 'this is refused' needs one that
     makes it accept, or the refusal proves nothing. */
  const E = F();
  const h = host();
  const segs = E.knSegs(h, { closed:false, pts:quad });
  const m = parseFloat(pro.match(/knRunLen\(r\) > ([\d.]+)\)/)[1]);
  const big = (m * 20) / E.knSegChord(segs[0]);
  const runs = E.knSplitSubpath(h, { closed:false, pts:quad }, null, [{ seg:0, t:big }]);
  a(runs && runs.length === 2, `a cut well past the bound gave ${runs && runs.length} runs`);
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);

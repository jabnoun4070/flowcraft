/* Join (Ctrl+J) — Illustrator gap Tier 1, item 7.
 *
 * THE CLAIM. Joining is the knife run backwards. `knAnchors` says the two
 * anchors at the ends of a cut run "have one handle each by definition, so
 * they are corners regardless of what they were — a path end has nothing to be
 * smooth with respect to." Join has to put that sentence back: take the two
 * ends, and where they are the same point, rebuild the ONE anchor that was
 * taken apart, carrying its incoming handle from one side and its outgoing
 * handle from the other. Do that on a circle the knife opened and you get the
 * circle back, exactly — not a refit approximation of it.
 *
 * So most of what follows is measured by SAMPLING the curve rather than by
 * counting anchors. A join that dropped a handle, or reversed a run without
 * swapping `hi` and `ho`, comes back with the right anchor count, the right
 * endpoints and plausible-looking control points; it fails only on the sampled
 * comparison, and only where the curve bulges. `jnDev` below is that
 * comparison, and it has a companion that hand-builds a broken join and
 * demands the measure call it broken — otherwise every assertion in this file
 * is "this number is small" and none of them can tell a working measure from a
 * measure that returns zero (rule 59).
 *
 * WHAT IS PINNED HERE, so that changing it later means re-anchoring tests:
 *
 *   1. Join reads the SHAPE selection, not an anchor selection. It has to:
 *      `pathSel` is a single anchor (`let pathSel = null; // {sub, i}`) and
 *      there is no multi-anchor selection anywhere in this build, so
 *      Illustrator's anchor-level command has no expressible input. It is also
 *      where the knife leaves its output — one shape per piece.
 *   2. ONE open path selected closes it. TWO OR MORE bridge at the nearest
 *      free endpoints and the result stays OPEN; a second Ctrl+J closes it.
 *   3. Endpoints within JOIN_MERGE_EPS merge into ONE anchor. Endpoints APART
 *      keep both and the gap becomes a straight segment — no new anchor.
 *   4. A merged anchor is a CORNER. The geometry is identical either way —
 *      `sm` is only a promise about a future handle drag — and guessing
 *      "smooth" would silently mirror a handle the user then drags. One line
 *      to change, and this comment is where to look.
 *   5. The result keeps the BACKMOST target's id, index and appearance, and
 *      `compoundPath` is why: `ordered[0]` is already this app's answer to
 *      "which of several consumed shapes wins". Illustrator's own rule was not
 *      checked — there is no Illustrator here — so consistency with the
 *      neighbouring command is the honest reason and it is the stated one.
 *   6. `s.corners` is DROPPED. Anchor indices no longer mean what they meant.
 *      The knife drops it too — `knStyleOf`'s key list has no `corners` — and
 *      the "corners kept" in its toast means the `sm` flags.
 *
 * WHAT THIS CANNOT COVER: whether Ctrl+J is reachable from the keyboard and
 * the menu. Those are pinned by BOUNDED source matches at the bottom of the
 * file, which prove the binding EXISTS and not that it runs (rule 7). Said
 * there too, at the assertion.
 *
 * No async tests in this file, so there is no drain loop to strand.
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

/* A missing function becomes a stub that THROWS, so the lift cannot take the
   whole file down with a stack trace before any test runs (rule 19) and a
   feature that is absent fails its own assertions by name. */
const grab = n => {
  let i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) i = pro.indexOf(`\nasync function ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* Read the tolerance FROM THE SOURCE rather than restating it (rule 24). The
   whole point of a named constant is that the page and the tests cannot
   drift; a copy here would make raising it in the page invisible. */
const EPSLINE = /const JOIN_MERGE_EPS = [\d.]+;/.exec(pro);

const NAMES = ["jnW","jnRuns","jnReverse","jnNearestPair","jnConcat","jnClose","jnPlan",
               "jnTargets","joinPaths","averageAnchors",
               "knStyleOf","knSegInt","knSegs","knSegChord","knSplitSeg","knCross",
               "knSplitChain","knPieces","knAnchors","knRunLen","knRunMid","knSplitSubpath",
               "knPathShape","knifeSplitShape","strokeOnlyShape",
               "pL2W","pW2L","segCtrls","cubicAt","nonPathType","fxHasPattern",
               "makeShape","refitPathBox","pathLocalBBox","pointInPoly"];

const mkState = () => ({ nextId: 900, shapes: [], conns: [] });

/* `sel`, `selConn` and `pathEditId` are ASSIGNED by joinPaths, not mutated, so
   a plain parameter cannot be read back — the assignment lands on the local
   binding. The lift hands back accessors. `toast` is captured so a refusal can
   be asserted by the words the user actually sees. */
const lift = (state) => {
  const said = [];
  const body = [
    EPSLINE ? EPSLINE[0] : "const JOIN_MERGE_EPS = -1;",  // -1 => nothing ever merges, so its absence is loud
    "let sel = new Set(), selConn = null, pathEditId = null, hist = 0;",
    "function pushHistory(){ hist++; }",
    "function renderAll(){}",
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "function toast(m){ said.push(m); }",
    /* joinPaths only reaches toEditablePath for a NON-path shape, and it is
       not supposed to reach it at all — a stub that threw would be one more
       assertion, but this one must be exactly as strict as the real function
       about NOT inserting anything into state (rule 43). It only converts. */
    `function toEditablePath(s, cloneOnly){ if (s.type === "path") return cloneOnly ? JSON.parse(JSON.stringify(s)) : s; throw new Error("toEditablePath reached"); }`,
    ...NAMES.map(grab),
    `return { ${NAMES.join(", ")}, JOIN_MERGE_EPS, said,
       setSel: v => { sel = v; }, getSel: () => sel,
       setPathEditId: v => { pathEditId = v; },
       getSelConn: () => selConn, getPathEditId: () => pathEditId, getHist: () => hist };`,
  ].join("\n");
  return new Function("state", "said", body)(state, said);
};

/* ---------- fixtures ----------
   Boxes are OFF-ORIGIN, NON-SQUARE and awkward, so local and world differ by a
   real transform and anything that forgets one is caught rather than
   accidentally right. Rule 12: no round numbers where a round number could
   make an error invisible. */
const pathShape = (subpaths, o = {}) => ({
  id: o.id || 1, type: "path", x: o.x ?? 37, y: o.y ?? 23,
  w: o.w ?? 211, h: o.h ?? 97, rot: o.rot || 0,
  fill: o.fill ?? "none", stroke: o.stroke ?? "#3B4252", strokeW: o.strokeW ?? 2,
  dash: "solid", opacity: 1, text: "", subpaths,
  ...(o.extra || {}),
});
const P = (x, y, hi, ho, sm) => ({ x, y, hi: hi || null, ho: ho || null, sm: !!sm });

/* A world-space run, built directly, for the pure chain functions. */
const W = (x, y, hi, ho) => ({ x, y, sm: false, hi: hi || null, ho: ho || null });

/* ---------- the measure, and its companion ----------

   `jnDev` walks a world-space anchor run as cubics and reports the largest
   distance from a sample to the NEAREST point of a reference polyline. Nearest
   point on a SEGMENT, not nearest vertex: rule 66's whole worked example is a
   deviation that read 59.00 px at three different tolerances because it
   measured distance to the nearest flattened vertex, so half of every straight
   run scored as error. A vertex measure here would report a fat constant on
   the circle's long spans and would never move. */
const flat = (run, closed, N = 24) => {
  const out = [];
  const n = run.length, segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++){
    const A = run[i], B = run[(i + 1) % n];
    const c1 = A.ho ? { x: A.x + A.ho.x, y: A.y + A.ho.y } : A;
    const c2 = B.hi ? { x: B.x + B.hi.x, y: B.y + B.hi.y } : B;
    for (let k = 0; k < N; k++){
      const u = k / N, m = 1 - u;
      out.push({ x: m*m*m*A.x + 3*m*m*u*c1.x + 3*m*u*u*c2.x + u*u*u*B.x,
                 y: m*m*m*A.y + 3*m*m*u*c1.y + 3*m*u*u*c2.y + u*u*u*B.y });
    }
  }
  out.push(closed ? out[0] : run[run.length - 1]);
  return out;
};
const distToPoly = (q, poly) => {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++){
    const A = poly[i], B = poly[i + 1];
    const vx = B.x - A.x, vy = B.y - A.y, L2 = vx*vx + vy*vy;
    const u = L2 > 1e-12 ? Math.max(0, Math.min(1, ((q.x-A.x)*vx + (q.y-A.y)*vy) / L2)) : 0;
    const d = Math.hypot(q.x - (A.x + vx*u), q.y - (A.y + vy*u));
    if (d < best) best = d;
  }
  return best;
};
/** Largest distance from any sample of `run` to the reference polyline. */
const jnDev = (run, closed, ref) => {
  let worst = 0;
  for (const q of flat(run, closed)) worst = Math.max(worst, distToPoly(q, ref));
  return worst;
};

t("the measure reports a BROKEN join as broken — otherwise every number here is a zero", () => {
  /* A quarter-circle-ish arc, and the same run with one handle dropped. If
     jnDev cannot separate these two it is not measuring anything, and every
     "the deviation is small" assertion below is worthless. */
  const good = [W(0, 0, null, { x: 55.2, y: 0 }), W(80.4, 61.7, { x: 0, y: -44.3 }, null)];
  const ref  = flat(good, false);
  near(jnDev(good, false, ref), 0, 1e-9, "the run against itself must read zero");
  const broken = [W(0, 0, null, null), W(80.4, 61.7, null, null)];
  a(jnDev(broken, false, ref) > 8,
    `a straight line standing in for an arc must read FAR — got ${jnDev(broken, false, ref).toFixed(2)}`);
  const flipped = [W(0, 0, null, { x: 0, y: 44.3 }), W(80.4, 61.7, { x: -55.2, y: 0 }, null)];
  a(jnDev(flipped, false, ref) > 8,
    `handles swapped between hi and ho must read FAR — got ${jnDev(flipped, false, ref).toFixed(2)}`);
});

/* ---------- local -> world ---------- */

t("an anchor and its handles reach world space through the SAME transform", () => {
  const F = lift(mkState());
  const s = pathShape([], { x: 37, y: 23, w: 211, h: 97, rot: 31.4 });
  const p = P(0.23, 0.71, { x: -0.11, y: 0.07 }, { x: 0.19, y: -0.13 });
  const w = F.jnW(s, p);
  const A = F.pL2W(s, p.x, p.y);
  near(w.x, A.x, 1e-9, "anchor x");
  near(w.y, A.y, 1e-9, "anchor y");
  /* The handle is the DIFFERENCE of two transformed points. Deriving it from
     the anchor is what makes it impossible for a handle to be moved by a rule
     the anchor is not — a handle translated but not rotated is the classic
     version of this bug and it only shows on a rotated shape, which is why
     this fixture is rotated by an awkward angle. */
  const H = F.pL2W(s, p.x + p.ho.x, p.y + p.ho.y);
  near(w.ho.x, H.x - A.x, 1e-9, "outgoing handle x");
  near(w.ho.y, H.y - A.y, 1e-9, "outgoing handle y");
  a(w.hi && w.ho, "both handles must survive the transform");
});

t("a handle is ROTATED, not just scaled — a rotated shape is the only case that shows it", () => {
  const F = lift(mkState());
  const flatS = pathShape([], { x: 37, y: 23, w: 211, h: 97, rot: 0 });
  const spun  = pathShape([], { x: 37, y: 23, w: 211, h: 97, rot: 41.7 });
  const p = P(0.23, 0.71, null, { x: 0.19, y: -0.13 });
  const u = F.jnW(flatS, p).ho, v = F.jnW(spun, p).ho;
  near(Math.hypot(u.x, u.y), Math.hypot(v.x, v.y), 1e-6, "rotation must not change a handle's LENGTH");
  a(Math.hypot(u.x - v.x, u.y - v.y) > 1,
    "rotation must change a handle's DIRECTION — an unrotated handle would be identical here");
});

t("jnRuns separates open subpaths from closed ones and refuses a lone anchor", () => {
  const F = lift(mkState());
  const s = pathShape([
    { closed: false, pts: [P(0.1, 0.2), P(0.6, 0.8)] },
    { closed: true,  pts: [P(0.2, 0.1), P(0.9, 0.3), P(0.5, 0.9)] },
    { closed: false, pts: [P(0.4, 0.4)] },
  ]);
  const r = F.jnRuns(s);
  a(r.open.length === 1, `one open run, got ${r.open.length}`);
  a(r.closed.length === 1, `one closed run, got ${r.closed.length}`);
  a(r.open[0].length === 2, "the open run keeps both anchors");
  const w = F.pL2W(s, 0.1, 0.2);
  near(r.open[0][0].x, w.x, 1e-9, "the open run is in WORLD space");
});

/* ---------- reversing ---------- */

t("reversing a run swaps every anchor's two handles", () => {
  const F = lift(mkState());
  const run = [W(0, 0, null, { x: 31.3, y: 4.7 }),
               W(70.1, 44.9, { x: -12.9, y: -25.3 }, { x: 18.2, y: 3.1 }),
               W(140.7, 11.3, { x: -22.4, y: 17.8 }, null)];
  const rev = F.jnReverse(run);
  a(rev.length === 3, "same number of anchors");
  near(rev[0].x, run[2].x, 1e-9, "the last anchor becomes the first");
  a(!rev[0].hi, "the new first anchor has no incoming handle");
  near(rev[0].ho.x, run[2].hi.x, 1e-9, "the old INCOMING handle is the new OUTGOING one");
  near(rev[1].hi.x, run[1].ho.x, 1e-9, "the middle anchor's handles swap too");
  near(rev[1].ho.x, run[1].hi.x, 1e-9, "both of them");
});

t("a reversed run is the SAME CURVE — the assertion a handle swap cannot fake", () => {
  const F = lift(mkState());
  /* Diagonal and bulging, because a run that is straight or axis-aligned
     cannot tell a correct reversal from one that forgot the handles (rule 13):
     the sampled points would coincide either way. */
  const run = [W(0, 0, null, { x: 41.3, y: -28.7 }),
               W(97.1, 33.9, { x: -19.4, y: -31.1 }, { x: 24.6, y: 39.4 }),
               W(163.7, 121.3, { x: -37.2, y: 11.8 }, null)];
  const ref = flat(run, false);
  near(F.jnDev ? 0 : jnDev(F.jnReverse(run), false, ref), 0, 1e-6, "reversed run must lie on the original");
  a(jnDev(F.jnReverse(run), false, ref) < 1e-6,
    `a correct reversal deviates by nothing — got ${jnDev(F.jnReverse(run), false, ref)}`);
  /* And the same run reversed WITHOUT the swap, to show the measure sees it. */
  const naive = run.slice().reverse();
  a(jnDev(naive, false, ref) > 10,
    `reversing without swapping the handles must read FAR — got ${jnDev(naive, false, ref).toFixed(2)}`);
});

/* ---------- which two ends get bridged ---------- */

t("the nearest pair is chosen GLOBALLY, not by the order the chains arrive in", () => {
  const F = lift(mkState());
  /* Three chains. The closest pair is chain 1's TAIL to chain 2's HEAD, at
     3.1 apart. Chains 0 and 1 are 40.3 apart and come first in index order, so
     a "take the first pair" or "take the first CHAIN's best" implementation
     answers differently — which is exactly what this fixture has to be able to
     vary (rule 18). It also puts the answer on a TAIL/HEAD pairing rather than
     head/head, so an implementation that only ever looks at one end is wrong
     here too. */
  const c0 = [W(0, 0), W(60, 11.7)];
  const c1 = [W(100.3, 15.9), W(180.1, 62.4)];
  const c2 = [W(182.9, 64.1), W(240.7, 90.3)];
  const b = F.jnNearestPair([c0, c1, c2]);
  a(b, "a pair must be found for three chains");
  a((b.i === 1 && b.j === 2) || (b.i === 2 && b.j === 1),
    `chains 1 and 2 are nearest, got ${b.i} and ${b.j}`);
  near(b.d, Math.hypot(182.9 - 180.1, 64.1 - 62.4), 1e-9, "the reported distance");
  const ends = [b.i === 1 ? b.a : b.b, b.i === 1 ? b.b : b.a];
  a(ends[0] === 1, "chain 1 joins by its TAIL");
  a(ends[1] === 0, "chain 2 joins by its HEAD");
});

t("one chain has no pair", () => {
  const F = lift(mkState());
  a(!F.jnNearestPair([[W(0, 0), W(10, 3.7)]]), "a single chain cannot be bridged to anything");
});

/* ---------- bridging ---------- */

t("coincident ends become ONE anchor carrying a handle from each side", () => {
  const F = lift(mkState());
  a(F.JOIN_MERGE_EPS > 0, "JOIN_MERGE_EPS is not in the page — the tests are reading a placeholder");
  const A = [W(0, 0, null, { x: 20.3, y: 5.1 }), W(88.7, 41.3, { x: -14.9, y: -22.6 }, null)];
  const B = [W(88.7, 41.3, null, { x: 17.2, y: 26.4 }), W(150.1, 99.7, { x: -9.3, y: -31.8 }, null)];
  const J = F.jnConcat(A, 1, B, 0);
  a(J.length === 3, `two runs of two, merged at one end, give three anchors — got ${J.length}`);
  near(J[1].x, 88.7, 1e-9, "the merged anchor sits where both ends were");
  near(J[1].hi.x, A[1].hi.x, 1e-9, "its INCOMING handle comes from the run arriving");
  near(J[1].ho.x, B[0].ho.x, 1e-9, "its OUTGOING handle comes from the run leaving");
  a(J[1].sm === false, "a merged anchor is a CORNER — pinned, see the header");
});

t("ends APART keep both anchors and the gap is STRAIGHT — no anchor is invented", () => {
  const F = lift(mkState());
  const A = [W(0, 0, null, { x: 20.3, y: 5.1 }), W(88.7, 41.3, { x: -14.9, y: -22.6 }, null)];
  const B = [W(131.9, 77.3, null, { x: 17.2, y: 26.4 }), W(190.1, 129.7, { x: -9.3, y: -31.8 }, null)];
  const J = F.jnConcat(A, 1, B, 0);
  a(J.length === 4, `both anchors stay, so four — got ${J.length}`);
  near(J[1].x, 88.7, 1e-9, "the first run's end is untouched");
  near(J[2].x, 131.9, 1e-9, "the second run's start is untouched");
  a(!J[1].ho && !J[2].hi,
    "the bridging segment has no handles on either side, so it renders as a straight line");
});

t("bridging by two HEADS reverses one run rather than folding the curve", () => {
  const F = lift(mkState());
  const A = [W(88.7, 41.3, null, { x: -14.9, y: -22.6 }), W(0, 0, { x: 20.3, y: 5.1 }, null)];
  const B = [W(88.7, 41.3, null, { x: 17.2, y: 26.4 }), W(150.1, 99.7, { x: -9.3, y: -31.8 }, null)];
  const J = F.jnConcat(A, 0, B, 0);
  a(J.length === 3, `three anchors — got ${J.length}`);
  near(J[0].x, 0, 1e-9, "A is reversed, so its far end leads");
  near(J[2].x, 150.1, 1e-9, "B trails");
  /* The join must lie on BOTH original curves. A reversal that forgot to swap
     the handles lands the right anchors in the right order and bulges the
     wrong way — which only this sampled check sees. */
  a(jnDev([J[0], J[1]], false, flat(F.jnReverse(A), false)) < 1e-6, "the first half is still A");
  a(jnDev([J[1], J[2]], false, flat(B, false)) < 1e-6, "the second half is still B");
});

/* ---------- closing ---------- */

t("closing a run whose ends coincide rebuilds the ONE anchor they were", () => {
  const F = lift(mkState());
  const run = [W(0, 0, { x: -11.3, y: 24.7 }, { x: 20.3, y: 5.1 }),
               W(88.7, 41.3, { x: -14.9, y: -22.6 }, { x: 9.1, y: 30.2 }),
               W(41.9, 97.3, { x: 22.4, y: 8.8 }, { x: -18.7, y: -6.2 }),
               W(0, 0, { x: 13.1, y: 19.4 }, null)];
  const c = F.jnClose(run);
  a(c, "a four-anchor run with coincident ends can close");
  a(c.length === 3, `the duplicate anchor is absorbed — got ${c.length}`);
  near(c[0].hi.x, run[3].hi.x, 1e-9, "the surviving anchor's INCOMING handle is the last one's");
  near(c[0].ho.x, run[0].ho.x, 1e-9, "and its OUTGOING handle is the first one's");
});

t("closing a run whose ends are apart adds the closing segment and no anchor", () => {
  const F = lift(mkState());
  const run = [W(0, 0, null, { x: 20.3, y: 5.1 }),
               W(88.7, 41.3, { x: -14.9, y: -22.6 }, { x: 9.1, y: 30.2 }),
               W(41.9, 97.3, { x: 22.4, y: 8.8 }, null)];
  const c = F.jnClose(run);
  a(c && c.length === 3, `all three anchors stay — got ${c && c.length}`);
  a(!c[2].ho && !c[0].hi, "the closing segment is straight");
});

t("two anchors cannot be closed into a shape", () => {
  const F = lift(mkState());
  a(!F.jnClose([W(0, 0), W(51.3, 22.7)]),
    "a line closed back on itself is a stroke drawn there and back, not a contour");
  a(!F.jnClose([W(0, 0, null, { x: 9.1, y: 2.3 }), W(0, 0, { x: -9.1, y: -2.3 }, null)]),
    "and merging two coincident anchors leaves one, which is not a contour either");
});

/* ---------- knPathShape carries the flag ---------- */

t("knPathShape emits a CLOSED subpath when told to, and open by default", () => {
  const F = lift(mkState());
  const run = [W(120, 60, null, { x: 30.3, y: 5.1 }),
               W(220.7, 130.3, { x: -14.9, y: -22.6 }, { x: 9.1, y: 30.2 }),
               W(150.9, 190.1, { x: 22.4, y: 8.8 }, null)];
  const open = F.knPathShape([run], { stroke: "#111", strokeW: 2 });
  a(open && open.subpaths.length === 1, "one subpath either way");
  a(open.subpaths[0].closed === false, "the knife's callers must keep getting OPEN pieces");
  const shut = F.knPathShape([run], { stroke: "#111", strokeW: 2 }, [true]);
  a(shut && shut.subpaths[0].closed === true, "a closed flag must reach the subpath");
});

t("knPathShape takes the flags PER RUN, not one flag for the shape", () => {
  const F = lift(mkState());
  const r1 = [W(120, 60), W(220.7, 130.3), W(150.9, 190.1)];
  const r2 = [W(320, 60), W(420.7, 130.3), W(350.9, 190.1)];
  const s = F.knPathShape([r1, r2], {}, [true, false]);
  a(s && s.subpaths.length === 2, "two subpaths");
  a(s.subpaths[0].closed === true && s.subpaths[1].closed === false,
    "a compound result can hold a closed contour and an open one at once");
});

/* ---------- the round trip, through the real knife ---------- */

/** A circle as a four-anchor closed path, in a box that is neither square nor
    at the origin, so world and local genuinely differ. */
const circleShape = (o = {}) => {
  const k = 0.5522847498307936 / 2;      // circle constant, in 0..1 box units
  const pts = [
    P(0.5, 0,   { x: -k, y: 0 }, { x:  k, y: 0 }, true),
    P(1,   0.5, { x: 0, y: -k }, { x: 0,  y: k }, true),
    P(0.5, 1,   { x:  k, y: 0 }, { x: -k, y: 0 }, true),
    P(0,   0.5, { x: 0,  y: k }, { x: 0, y: -k }, true),
  ];
  return pathShape([{ closed: true, pts }], { w: 184, h: 184, x: 63, y: 41, ...o });
};

t("a circle the knife opened, joined again, IS the circle", () => {
  const st = mkState();
  const F = lift(st);
  const src = circleShape();
  const ref = flat(F.jnRuns({ ...src, subpaths: src.subpaths }).closed[0], true, 48);

  /* A cut right across, off-centre and diagonal so it crosses two different
     segments at awkward parameters. A cut through the middle of one segment
     on an axis would be the fixture that cannot see half the faults. */
  const cut = [[20, 60], [260, 190]];
  const parts = F.knifeSplitShape(src, cut, null);
  a(parts && parts.length === 2, `the cut gives two arcs — got ${parts && parts.length}`);

  st.shapes = parts.slice();
  F.setSel(new Set(parts.map(s => s.id)));
  a(F.joinPaths(parts) === true, "joining the two arcs must succeed");
  a(st.shapes.length === 1, `one shape after the join — got ${st.shapes.length}`);

  const j = st.shapes[0];
  a(j.subpaths.length === 1, "one contour");
  /* Still OPEN: two paths bridged at both nearest ends is one open path, and a
     second Ctrl+J is what closes it. Pinned; see the header. */
  a(j.subpaths[0].closed === false, "bridging two paths leaves the result OPEN");
  const run = F.jnRuns(j).open[0];
  const dev = jnDev(run, false, ref);
  a(dev < 0.05, `the rejoined arc pair must lie on the original circle — worst ${dev.toFixed(4)} px`);

  /* And now the second press closes it, absorbing the coincident seam. */
  F.setSel(new Set([j.id]));
  a(F.joinPaths([j]) === true, "a second join closes it");
  const k2 = st.shapes[0];
  a(k2.subpaths[0].closed === true, "closed on the second press");
  const dev2 = jnDev(F.jnRuns(k2).closed[0], true, ref);
  a(dev2 < 0.05, `the closed result is still the circle — worst ${dev2.toFixed(4)} px`);
});

t("the round trip holds wherever the cut lands — and the measure MOVES when it is broken", () => {
  const F = lift(mkState());
  const src = circleShape();
  const ref = flat(F.jnRuns(src).closed[0], true, 48);
  const devs = [], brokenDevs = [];
  /* Sweep the cut across the circle. The broken column is read alongside so
     that a real number is being compared against a known-far one at every
     point of the sweep, rather than a column of small numbers being trusted on
     its own (rule 59), and so that a measure which came back FLAT would be
     visible as flat (rule 66).
     THE CONTROL IS DELIBERATELY NOT "the same join with the swap removed", and
     the first version of this test was: at two of these five cuts the nearest
     pair comes out tail-to-head, jnConcat reverses NOTHING, and the control
     was therefore identical to the correct answer — it read 0.013 and the
     assertion failed for the right reason. Rule 18 on the test's own fixture.
     The control below reverses a chain against its OWN reference, so the
     handle swap is exercised at every cut regardless of how the ends pair. */
  for (const yc of [70, 95, 121, 148, 173]){
    const parts = F.knifeSplitShape(src, [[20, yc], [280, yc + 37]], null);
    a(parts && parts.length === 2, `cut at ${yc} should give two arcs`);
    const chains = parts.map(s => F.jnRuns(s).open[0]);
    const b = F.jnNearestPair(chains);
    const joined = F.jnConcat(chains[b.i], b.a, chains[b.j], b.b);
    devs.push(jnDev(joined, false, ref));
    const longer = chains[0].length >= chains[1].length ? chains[0] : chains[1];
    a(jnDev(F.jnReverse(longer), false, flat(longer, false)) < 1e-6,
      `a correct reversal of the arc at ${yc} lies on itself`);
    brokenDevs.push(jnDev(longer.slice().reverse(), false, flat(longer, false)));
  }
  a(devs.every(d => d < 0.05), `every cut rejoins onto the circle — worst ${Math.max(...devs).toFixed(4)}`);
  a(Math.min(...brokenDevs) > 1,
    `reversing without the handle swap must miss the arc at every cut — best ${Math.min(...brokenDevs).toFixed(3)}`);
  a(Math.max(...brokenDevs) - Math.min(...brokenDevs) > 1,
    `and the broken number must MOVE with the cut, or the sweep is not reaching it — spread ${(Math.max(...brokenDevs)-Math.min(...brokenDevs)).toFixed(3)}`);
});

t("a cut open path, rejoined, is the path that was cut", () => {
  const F = lift(mkState());
  /* An S: two bulges the opposite way, so a run that came back reversed or
     with a handle dropped cannot land on the reference by luck. */
  const src = pathShape([{ closed: false, pts: [
    P(0.03, 0.11, null, { x: 0.31, y: 0.44 }),
    P(0.51, 0.53, { x: -0.22, y: -0.19 }, { x: 0.24, y: 0.21 }),
    P(0.96, 0.91, { x: -0.29, y: 0.37 }, null),
  ] }], { w: 233, h: 149, x: 51, y: 67 });
  const ref = flat(F.jnRuns(src).open[0], false, 48);
  const parts = F.knifeSplitShape(src, [[120, 40], [175, 260]], null);
  a(parts && parts.length === 2, `the S is cut in two — got ${parts && parts.length}`);
  const chains = parts.map(s => F.jnRuns(s).open[0]);
  const b = F.jnNearestPair(chains);
  const joined = F.jnConcat(chains[b.i], b.a, chains[b.j], b.b);
  a(joined.length === 4, `three anchors plus the cut, merged back to one — got ${joined.length}`);
  const dev = jnDev(joined, false, ref);
  a(dev < 0.05, `the rejoined S must lie on the original — worst ${dev.toFixed(4)} px`);
});

/* ---------- the command, at its real call site ---------- */

const twoOpen = () => {
  const A = pathShape([{ closed: false, pts: [P(0.1, 0.13, null, { x: 0.3, y: 0.2 }),
                                              P(0.9, 0.77, { x: -0.2, y: -0.3 }, null)] }],
                      { id: 11, x: 40, y: 30, w: 160, h: 120, stroke: "#AA0011", strokeW: 5 });
  const B = pathShape([{ closed: false, pts: [P(0.07, 0.09, null, { x: 0.25, y: 0.31 }),
                                              P(0.93, 0.81, { x: -0.18, y: -0.22 }, null)] }],
                      { id: 12, x: 260, y: 190, w: 170, h: 130, stroke: "#0022BB", strokeW: 2 });
  return [A, B];
};

t("the result keeps the BACKMOST target's id, index and appearance", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  const spacer = pathShape([{ closed: true, pts: [P(0,0), P(1,0), P(1,1)] }], { id: 7 });
  /* A shape ABOVE the join as well as below it. Without the topper the joined
     shape is last either way — the consumed shape is filtered out from behind
     it — so a build that re-splices the result onto the END of the stack lands
     at the same index and the assertion cannot go red (rule 18). */
  const topper = pathShape([{ closed: true, pts: [P(0,0), P(1,0), P(1,1)] }], { id: 9, x: 600, y: 400 });
  st.shapes = [spacer, A, B, topper];
  F.setSel(new Set([A.id, B.id]));
  a(F.joinPaths([B, A]) === true, "order of the ARGUMENT must not matter — z-order decides");
  a(st.shapes.length === 3, `the two bystanders and one joined path — got ${st.shapes.length}`);
  const j = st.shapes[1];
  a(j.id === 11, `the backmost target's id survives so connectors stay attached — got ${j.id}`);
  a(j.stroke === "#AA0011" && j.strokeW === 5, "and its appearance, not the frontmost one's");
  a(st.shapes.indexOf(j) === 1, "and its place in the stack — below the topper, above the spacer");
  a(st.shapes[2].id === 9, "the shape that was in front is still in front");
});

t("connectors to a consumed shape are dropped, not left dangling", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  st.shapes = [A, B];
  st.conns = [
    { id: 1, from: { shapeId: 11 }, to: { shapeId: 12 } },   // both ends consumed
    { id: 2, from: { shapeId: 11 }, to: { shapeId: 11 } },   // both ends survive
  ];
  F.setSel(new Set([A.id, B.id]));
  F.joinPaths([A, B]);
  a(st.conns.length === 1, `the connector to the vanished id must go — got ${st.conns.length}`);
  a(st.conns[0].id === 2, "the one pointing only at the surviving id stays");
});

t("one open path selected is CLOSED rather than refused", () => {
  const st = mkState();
  const F = lift(st);
  const s = pathShape([{ closed: false, pts: [P(0.1, 0.14), P(0.87, 0.23), P(0.43, 0.91)] }], { id: 21 });
  st.shapes = [s];
  F.setSel(new Set([21]));
  a(F.joinPaths([s]) === true, "closing is a join");
  a(st.shapes[0].subpaths[0].closed === true, "the contour is closed");
  a(st.shapes[0].subpaths[0].pts.length === 3, "and no anchor was added to do it");
});

t("closed subpaths in the selection ride along untouched", () => {
  const st = mkState();
  const F = lift(st);
  const s = pathShape([
    { closed: true,  pts: [P(0.05, 0.05), P(0.4, 0.07), P(0.22, 0.41)] },
    { closed: false, pts: [P(0.6, 0.6, null, { x: 0.11, y: 0.09 }), P(0.95, 0.93, { x: -0.13, y: -0.07 }, null)] },
  ], { id: 31 });
  const other = pathShape([{ closed: false, pts: [P(0.1, 0.2), P(0.8, 0.7)] }], { id: 32, x: 400, y: 300 });
  const ringRef = flat(F.jnRuns(s).closed[0], true, 32);
  st.shapes = [s, other];
  F.setSel(new Set([31, 32]));
  a(F.joinPaths([s, other]) === true, "the open runs join");
  const j = st.shapes[0];
  a(j.subpaths.length === 2, `the ring plus the joined run — got ${j.subpaths.length}`);
  const stillClosed = j.subpaths.filter(sp => sp.closed);
  a(stillClosed.length === 1, "exactly one contour is still closed");
  const dev = jnDev(F.jnRuns(j).closed[0], true, ringRef);
  a(dev < 0.01, `the ring must not have moved — worst ${dev.toFixed(4)} px`);
});

t("a selection with nothing open is refused, and refusing costs no undo step", () => {
  const st = mkState();
  const F = lift(st);
  const ring = pathShape([{ closed: true, pts: [P(0.05, 0.05), P(0.9, 0.11), P(0.4, 0.87)] }], { id: 41 });
  st.shapes = [ring];
  F.setSel(new Set([41]));
  const before = F.getHist();
  a(F.joinPaths([ring]) === false, "there is nothing to join");
  a(F.getHist() === before, "a refusal must not push history — the undo would restore an identical document");
  a(F.said.length && /closed/i.test(F.said[F.said.length - 1]),
    `and it must SAY why — got ${JSON.stringify(F.said)}`);
});

t("a selection with no paths at all is refused by name", () => {
  const st = mkState();
  const F = lift(st);
  const r = { id: 51, type: "rect", x: 10, y: 10, w: 40, h: 30 };
  st.shapes = [r];
  F.setSel(new Set([51]));
  const before = F.getHist();
  a(F.joinPaths([r]) === false, "a rectangle has no open ends");
  a(F.getHist() === before, "and no undo step");
  /* The WORDING, not merely that something was said. A build that takes a rect
     as a target refuses too — it finds no subpaths and falls into the
     "already closed" branch — so only the message tells the two apart, and
     "there was a toast" is a fixture that cannot vary the thing under test. */
  a(/works on paths/i.test(F.said[F.said.length - 1]),
    `it must refuse for the right reason — got ${JSON.stringify(F.said[F.said.length - 1])}`);
});

t("a locked path is left out of the join", () => {
  const st = mkState();
  const F = lift(st);
  /* THREE anchors on the unlocked path, not two. The first version of this
     used `twoOpen()` and failed on "too short to close" — which is the right
     refusal for a two-anchor path and tells you nothing about whether the
     locked one was excluded. A fixture has to be able to reach the thing it
     names (rule 18). */
  const A = pathShape([{ closed: false, pts: [P(0.1, 0.14), P(0.87, 0.23), P(0.43, 0.91)] }],
                      { id: 11, x: 40, y: 30, w: 160, h: 120 });
  const B = twoOpen()[1];
  B.locked = true;
  st.shapes = [A, B];
  F.setSel(new Set([A.id, B.id]));
  /* Only A is eligible, so this becomes the one-path case and CLOSES A. The
     locked shape must still be standing afterwards. */
  a(F.joinPaths([A, B]) === true, "the unlocked path is still workable");
  a(st.shapes.length === 2, `the locked shape survives — got ${st.shapes.length}`);
  a(st.shapes.find(s => s.id === 12).locked === true, "and is untouched");
});

t("the join leaves exactly the joined shape selected and drops anchor editing", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  st.shapes = [A, B];
  F.setSel(new Set([A.id, B.id]));
  /* Anchor editing must be ON before the call, or clearing it is untestable:
     the harness's `pathEditId` starts null, so a build that never clears it
     looks identical to one that does. This is the `selConn` fixture that
     survived N+54's first sweep, in a different costume (rule 18). */
  F.setPathEditId(12);
  F.joinPaths([A, B]);
  a(F.getSel().size === 1 && F.getSel().has(11), "one shape selected afterwards");
  a(F.getPathEditId() === null, "anchor editing cannot survive the shape it was editing being rebuilt");
  a(F.getSelConn() === null, "and a selected connector cannot survive its endpoint being consumed");
});

t("joining pushes exactly one undo step", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  st.shapes = [A, B];
  F.setSel(new Set([A.id, B.id]));
  const before = F.getHist();
  F.joinPaths([A, B]);
  a(F.getHist() === before + 1, `one step, got ${F.getHist() - before}`);
});

t("three open paths collapse to one, bridging twice", () => {
  const st = mkState();
  const F = lift(st);
  const mk = (id, x, y) => pathShape([{ closed: false, pts: [P(0.1, 0.1), P(0.9, 0.9)] }],
                                     { id, x, y, w: 90, h: 70 });
  const list = [mk(61, 10, 10), mk(62, 120, 90), mk(63, 230, 170)];
  st.shapes = list.slice();
  F.setSel(new Set(list.map(s => s.id)));
  a(F.joinPaths(list) === true, "three join");
  a(st.shapes.length === 1, `one shape — got ${st.shapes.length}`);
  const sp = st.shapes[0].subpaths;
  a(sp.length === 1, `one contour — got ${sp.length}`);
  a(sp[0].closed === false, "still open");
  a(sp[0].pts.length === 6, `six anchors, none merged and none invented — got ${sp[0].pts.length}`);
});

/* ---------- reachable? existence only ---------- */

t("Ctrl+J and Ctrl+Alt+J are bound in the keydown chain", () => {
  /* A BOUNDED window (rule 32): the single `else if` line, not the whole file.
     This proves the branch EXISTS, not that it runs (rule 7) — there is no
     browser here and no way to dispatch a key event at this page. The
     behaviour above is what is actually run. */
  const lines = pro.split("\n").filter(l => /e\.key\.toLowerCase\(\)\s*===\s*"j"/.test(l));
  a(lines.length >= 2, `both bindings must be present — found ${lines.length}`);
  const plain = lines.find(l => /!e\.altKey/.test(l));
  a(plain && /joinPaths\(/.test(plain), `Ctrl+J must call joinPaths — got ${plain}`);
  const alt = lines.find(l => /e\.altKey/.test(l) && !/!e\.altKey/.test(l));
  a(alt && /averageAnchors\(/.test(alt), `Ctrl+Alt+J must call averageAnchors — got ${alt}`);
  for (const l of lines) a(/preventDefault/.test(l), `a bound key must not also do the browser's thing — ${l}`);
});

t("Join is on the shape context menu, and reachable without the keyboard", () => {
  /* Same bounded-window limit, and the same honesty about it. The menu's
     click handler and the markup are matched SEPARATELY, because a menu entry
     whose action nothing handles is a button that does nothing — and matching
     them together in one loose regex is what let a keyboard binding satisfy a
     menu assertion on N+54's first sweep. */
  const item = pro.split("\n").find(l => /data-cx="join"/.test(l));
  a(item, "no Join entry in the context menu markup");
  a(/Ctrl\+J/.test(item), `the entry must show its shortcut — got ${item}`);
  const act = pro.split("\n").find(l => /act === "join"/.test(l));
  a(act && /joinPaths\(/.test(act), `nothing handles the Join menu action — got ${act}`);
  const avgItem = pro.split("\n").find(l => /data-cx="avganchors"/.test(l));
  a(avgItem, "no Average entry in the context menu markup");
  const avgAct = pro.split("\n").find(l => /act === "avganchors"/.test(l));
  a(avgAct && /averageAnchors\(/.test(avgAct), `nothing handles the Average menu action — got ${avgAct}`);
});

/* ---------- Average anchors (Ctrl+Alt+J) ---------- */

t("Average moves the nearest pair of free ends to their midpoint", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  st.shapes = [A, B];
  F.setSel(new Set([A.id, B.id]));
  const endW = (s, i) => { const sp = s.subpaths[0]; return F.pL2W(s, sp.pts[i].x, sp.pts[i].y); };
  const a1 = endW(A, 1), b0 = endW(B, 0);
  const mid = { x: (a1.x + b0.x) / 2, y: (a1.y + b0.y) / 2 };
  a(Math.hypot(a1.x - b0.x, a1.y - b0.y) > 10, "the fixture's ends must start APART or this proves nothing");
  a(F.averageAnchors([A, B]) === true, "there is a pair to average");
  const A2 = st.shapes.find(s => s.id === 11), B2 = st.shapes.find(s => s.id === 12);
  const a1b = endW(A2, 1), b0b = endW(B2, 0);
  near(a1b.x, mid.x, 0.01, "A's end lands on the midpoint x");
  near(a1b.y, mid.y, 0.01, "A's end lands on the midpoint y");
  near(b0b.x, mid.x, 0.01, "B's end lands there too");
  near(b0b.y, mid.y, 0.01, "and on y");
});

t("Average then Join merges into ONE anchor where Join alone would have bridged", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  st.shapes = [A, B];
  F.setSel(new Set([A.id, B.id]));
  F.averageAnchors([A, B]);
  const A2 = st.shapes.find(s => s.id === 11), B2 = st.shapes.find(s => s.id === 12);
  F.joinPaths([A2, B2]);
  const pts = st.shapes[0].subpaths[0].pts;
  a(pts.length === 3, `averaged ends are coincident, so they merge — got ${pts.length}`);
});

t("Average leaves the anchors it did not move exactly where they were", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  st.shapes = [A, B];
  F.setSel(new Set([A.id, B.id]));
  const before = F.pL2W(A, A.subpaths[0].pts[0].x, A.subpaths[0].pts[0].y);
  F.averageAnchors([A, B]);
  const A2 = st.shapes.find(s => s.id === 11);
  const after = F.pL2W(A2, A2.subpaths[0].pts[0].x, A2.subpaths[0].pts[0].y);
  near(after.x, before.x, 0.01, "the far end must not drift when the box is refitted");
  near(after.y, before.y, 0.01, "on y too");
});

t("Average pairs exactly the ends Join would bridge — k runs give k-1 pairs", () => {
  const st = mkState();
  const F = lift(st);
  /* THREE runs, so jnPlan bridges twice and the second bridge reads a MERGED
     chain's ends. Two runs never re-read them, which is why the sweep could
     break that line and survive. The runs are spaced so the pairing order is
     unambiguous: 61-62 are nearest, then the merged chain reaches 63. */
  const mk = (id, x, y) => pathShape([{ closed: false, pts: [P(0.1, 0.1), P(0.9, 0.9)] }],
                                     { id, x, y, w: 90, h: 70 });
  const list = [mk(61, 10, 10), mk(62, 116, 84), mk(63, 400, 330)];
  st.shapes = list.slice();
  F.setSel(new Set(list.map(s => s.id)));
  const world = s => s.subpaths[0].pts.map(p => F.pL2W(s, p.x, p.y));
  const before = list.map(world);
  a(F.averageAnchors(list) === true, "three runs average");
  const after = list.map(world);
  /* Exactly four of the six anchors moved: two bridges, two ends each. The
     outer ends of the whole chain — 61's head and 63's tail — must be where
     they were, and averaging ALL the ends together was the first version of
     this command and moved them. */
  let moved = 0;
  for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++)
    if (Math.hypot(after[i][k].x - before[i][k].x, after[i][k].y - before[i][k].y) > 0.01) moved++;
  a(moved === 4, `two pairs of ends move, four anchors — got ${moved}`);
  near(after[0][0].x, before[0][0].x, 0.01, "the chain's first head stays put");
  near(after[2][1].x, before[2][1].x, 0.01, "and its last tail stays put");
});

t("Average on ONE open path closes the gap between its own two ends", () => {
  const st = mkState();
  const F = lift(st);
  /* FOUR anchors, not three. With three, averaging the ends merges them and
     leaves two — which jnClose refuses, correctly, and the test then fails on
     the close rather than on the thing it names. The fixture has to be able to
     survive the merge it is testing (rule 18). */
  const s = pathShape([{ closed: false, pts: [P(0.09, 0.12), P(0.88, 0.21), P(0.71, 0.83), P(0.24, 0.94)] }],
                      { id: 81 });
  st.shapes = [s];
  F.setSel(new Set([81]));
  a(F.averageAnchors([s]) === true, "one run has two loose ends of its own");
  const w = s.subpaths[0].pts.map(p => F.pL2W(s, p.x, p.y));
  near(w[0].x, w[3].x, 0.01, "the two ends meet on x");
  near(w[0].y, w[3].y, 0.01, "and on y");
  /* Which is the whole point: Ctrl+J now absorbs the seam instead of drawing a
     closing segment across it. */
  F.joinPaths([s]);
  const sp = st.shapes[0].subpaths[0];
  a(sp.closed === true, "and it closes");
  a(sp.pts.length === 3, `the seam is merged, not bridged — got ${sp.pts.length} anchors`);
});

t("Average refits the box around the outline it moved", () => {
  const st = mkState();
  const F = lift(st);
  const [A, B] = twoOpen();
  st.shapes = [A, B];
  F.setSel(new Set([A.id, B.id]));
  F.averageAnchors([A, B]);
  /* MEASURED, not assumed, and the first version of this assertion was wrong:
     dropping refitPathBox does NOT move the anchors — renormalising by the
     inverse of the box change is world-preserving, and every anchor stays put
     to four decimals either way. What it fixes is the FRAME. Without it this
     fixture's local bbox reads 0.1,0.13 -> 1.1747,1.1004: the artwork hanging
     17% outside its own dashed selection frame. */
  for (const s of [A, B]){
    const b = F.pathLocalBBox(s);
    near(b.x1, 0, 1e-6, `${s.id}: the outline must start at the box's left edge`);
    near(b.y1, 0, 1e-6, `${s.id}: and its top`);
    near(b.x2, 1, 1e-6, `${s.id}: and reach the right edge`);
    near(b.y2, 1, 1e-6, `${s.id}: and the bottom`);
  }
});

t("Average refuses when there is no pair, and costs no undo step", () => {
  const st = mkState();
  const F = lift(st);
  const ring = pathShape([{ closed: true, pts: [P(0.05, 0.05), P(0.9, 0.11), P(0.4, 0.87)] }], { id: 71 });
  st.shapes = [ring];
  F.setSel(new Set([71]));
  const before = F.getHist();
  a(F.averageAnchors([ring]) === false, "a closed path has no free ends");
  a(F.getHist() === before, "and no undo step");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

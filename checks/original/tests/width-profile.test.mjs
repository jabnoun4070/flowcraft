/* Variable width profiles (backlog 4.2) — the gate on 5.1 and 6.2.
 *
 * SVG has no variable-width stroke, so a tapered stroke is not a stroke: it is
 * a filled outline drawn in the stroke's colour. Everything here builds that
 * outline, and everything here is measured as GEOMETRY — widths at points
 * along the path, areas, the direction the outline sits relative to the spine.
 * Markup assertions would pass on an outline of entirely the wrong shape.
 *
 * The two things that fail quietly:
 *
 *   1. The profile is placed by ARC LENGTH. Index-based placement looks right
 *      on an evenly sampled line and drifts on anything with curves in it,
 *      because a flattened bezier bunches its points into the bends.
 *   2. The uniform case must still go through the OLD offsetter. Routing it
 *      through the new one would replace a real SVG stroke — joins, caps, dash
 *      array — with a polygon approximation, and dashes would stop working
 *      everywhere with no error.
 *
 * What this CANNOT cover: whether a tapered stroke looks like a brush stroke.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const grabConst = n => {
  const m = pro.match(new RegExp(`const ${n} = [\\s\\S]*?\\n\\};`));
  a(m, `${n} not found`);
  return m[0];
};

const F = new Function([
  grabConst("WIDTH_PROFILES"),
  grab("widthProfileStops"), grab("widthProfileOn"), grab("widthAt"),
  grab("polyArcT"), grab("offsetPolyFn"), grab("ringsToD"), grab("wpResample"),
  `return { WIDTH_PROFILES, widthProfileStops, widthProfileOn, widthAt, polyArcT, offsetPolyFn, ringsToD, wpResample };`,
].join("\n"))();

/* ---------- measurement helpers ---------- */

const line = (n, len = 100) => Array.from({ length: n }, (_, i) => [i/(n-1)*len, 0]);
/** How far the offset landed from the spine, at each vertex. */
const gaps = (P, Q) => P.map((p, i) => Math.hypot(Q[i][0]-p[0], Q[i][1]-p[1]));
const polyArea = R => {
  let A = 0;
  for (let i = 0; i < R.length; i++){
    const b = R[(i+1)%R.length];
    A += R[i][0]*b[1] - b[0]*R[i][1];
  }
  return A/2;
};

/* ---------- the profile curve itself ---------- */

t("widthAt interpolates between stops and clamps outside them", () => {
  const st = [{ t:0.25, w:0 }, { t:0.75, w:1 }];
  a(F.widthAt(st, 0.25) === 0, "the first stop isn't honoured");
  a(F.widthAt(st, 0.75) === 1, "the last stop isn't honoured");
  a(Math.abs(F.widthAt(st, 0.5) - 0.5) < 1e-9, `midpoint gave ${F.widthAt(st, 0.5)}`);
  a(F.widthAt(st, 0) === 0, "before the first stop it should hold, not extrapolate to a negative width");
  a(F.widthAt(st, 1) === 1, "after the last stop it should hold");
});

t("stops out of order still describe the same profile", () => {
  const jumbled = [{ t:1, w:0 }, { t:0, w:0 }, { t:0.5, w:1 }];
  a(Math.abs(F.widthAt(jumbled, 0.5) - 1) < 1e-9, "an unsorted stop list gives the wrong width");
  a(F.widthAt(jumbled, 0) === 0, "the ends were read from whichever stop came first in the array");
});

t("every preset is a usable profile", () => {
  for (const [name, stops] of Object.entries(F.WIDTH_PROFILES)){
    a(stops.length >= 2, `${name} has fewer than two stops`);
    for (const st of stops){
      a(st.t >= 0 && st.t <= 1, `${name} has a stop at t=${st.t}`);
      a(st.w > 0 && st.w <= 1, `${name} has width ${st.w}, which would invert or vanish the outline`);
    }
    for (let i = 0; i <= 10; i++)
      a(Number.isFinite(F.widthAt(stops, i/10)), `${name} gave a non-finite width`);
  }
});

t("oval and diamond are different shapes, not the same one twice", () => {
  /* Both are fat in the middle and thin at the ends. If oval used three stops
     it would BE diamond, because interpolation between stops is linear — so
     oval samples a semicircle instead. Quarter-way along is where they part. */
  const o = F.widthAt(F.WIDTH_PROFILES.oval, 0.25);
  const d = F.widthAt(F.WIDTH_PROFILES.diamond, 0.25);
  a(o > d + 0.15, `oval ${o.toFixed(3)} vs diamond ${d.toFixed(3)} — these are the same preset twice`);
});

t("wedge and taper run in opposite directions", () => {
  const w = F.WIDTH_PROFILES.wedge, tp = F.WIDTH_PROFILES.taper;
  a(F.widthAt(w, 0) > F.widthAt(w, 1), "wedge doesn't taper away");
  a(F.widthAt(tp, 0) < F.widthAt(tp, 1), "taper doesn't grow");
});

/* ---------- arc length, not vertex index ---------- */

t("t is arc length, so uneven sampling doesn't move the profile", () => {
  /* THE ONE THAT LOOKS FINE UNTIL THERE IS A CURVE IN THE PATH. Half the
     points crammed into the first 10% of the line: by index the midpoint would
     land at x=10, by arc length it lands at x=50. A flattened bezier is
     exactly this shape of sampling. */
  const P = [];
  for (let i = 0; i < 10; i++) P.push([i, 0]);          // 10 points over 0..9
  for (let i = 1; i <= 5; i++) P.push([9 + i*18.2, 0]); // 5 points over the rest
  const T = F.polyArcT(P, false);
  const mid = T.findIndex(v => v >= 0.5);
  a(P[mid][0] > 40, `t=0.5 landed at x=${P[mid][0]}, which is index-based, not arc-based`);
  a(Math.abs(T[0]) < 1e-9 && Math.abs(T[T.length-1] - 1) < 1e-9, "the ends aren't 0 and 1");
});

t("arc positions never go backwards", () => {
  const T = F.polyArcT(line(20), false);
  for (let i = 1; i < T.length; i++) a(T[i] >= T[i-1], `t went backwards at ${i}`);
});

t("a degenerate path of repeated points doesn't divide by zero", () => {
  const T = F.polyArcT([[5,5],[5,5],[5,5]], false);
  a(T.every(Number.isFinite), `NaN in the arc positions: ${T}`);
});

/* ---------- the offset actually varies ---------- */

t("a uniform function offsets every vertex by the same distance", () => {
  const P = line(12);
  const Q = F.offsetPolyFn(P, () => 5, false);
  for (const g of gaps(P, Q)) a(Math.abs(g - 5) < 1e-6, `a constant profile gave a gap of ${g}`);
});

t("a taper really does taper, in proportion to the profile", () => {
  const P = line(21, 100);
  const Q = F.offsetPolyFn(P, tv => 10 * F.widthAt([{t:0,w:1},{t:1,w:0.1}], tv), false);
  const g = gaps(P, Q);
  a(Math.abs(g[0] - 10) < 0.05, `starts at ${g[0].toFixed(3)}, expected 10`);
  a(Math.abs(g[g.length-1] - 1) < 0.05, `ends at ${g[g.length-1].toFixed(3)}, expected 1`);
  a(Math.abs(g[10] - 5.5) < 0.15, `halfway is ${g[10].toFixed(3)}, expected about 5.5`);
  for (let i = 1; i < g.length; i++) a(g[i] <= g[i-1] + 1e-6, `the width grew again at ${i}`);
});

t("the sign picks the side, and the two sides are mirror images", () => {
  const P = line(11);
  const L = F.offsetPolyFn(P, () => 4, false);
  const R = F.offsetPolyFn(P, () => -4, false);
  a(L[5][1] < 0 && R[5][1] > 0, `both offsets went the same way: ${L[5][1]} and ${R[5][1]}`);
  a(Math.abs(L[5][1] + R[5][1]) < 1e-9, "the two sides aren't symmetric about the spine");
});

t("a corner is mitred, not pinched", () => {
  /* An averaged normal is shorter than the true joint by cos(half-angle). Left
     uncorrected, every bend in a tapered stroke visibly nips inwards — so the
     offset at a 90° corner must be the full distance times sqrt(2), not the
     distance itself. */
  const P = [[0,0],[10,0],[10,10]];
  const Q = F.offsetPolyFn(P, () => 3, false);
  const g = Math.hypot(Q[1][0]-P[1][0], Q[1][1]-P[1][1]);
  a(Math.abs(g - 3*Math.SQRT2) < 0.05,
    `the corner offset is ${g.toFixed(3)}; ${(3*Math.SQRT2).toFixed(3)} is the mitre, 3 is the pinch`);
});

t("a needle-sharp corner bevels instead of shooting off to infinity", () => {
  const P = [[0,0],[100,0],[0,0.4]];          // almost a full reversal
  const Q = F.offsetPolyFn(P, () => 5, false, 4);
  const g = Math.hypot(Q[1][0]-P[1][0], Q[1][1]-P[1][1]);
  a(Number.isFinite(g), "the mitre produced a non-finite point");
  a(g <= 5*4 + 1e-6, `the mitre ran to ${g.toFixed(1)}, past the limit of ${5*4}`);
});

t("a closed ring keeps its first vertex mitred too", () => {
  // Index 0 has a predecessor only if the walk wraps. Without that it gets a
  // butt end in the middle of a closed shape — a visible notch at the seam.
  const P = [[0,0],[10,0],[10,10],[0,10]];
  const Q = F.offsetPolyFn(P, () => 2, true);
  const g = gaps(P, Q);
  for (let i = 0; i < 4; i++)
    a(Math.abs(g[i] - 2*Math.SQRT2) < 0.05, `corner ${i} offset ${g[i].toFixed(3)}, expected a mitre`);
});

t("the two offset sides of a ring straddle it — one grows, one shrinks", () => {
  /* Which sign is "outward" depends on the ring's winding, so pinning one is
     pinning the fixture rather than the code. What must hold is that the two
     signs go opposite ways and both stay centred on the original. */
  const P = [[0,0],[100,0],[100,100],[0,100]];
  const A0 = Math.abs(polyArea(P));
  const A1 = Math.abs(polyArea(F.offsetPolyFn(P, () =>  6, true)));
  const A2 = Math.abs(polyArea(F.offsetPolyFn(P, () => -6, true)));
  a((A1 > A0) !== (A2 > A0), `both signs went the same way: ${A0} -> ${A1} and ${A2}`);
  a(Math.abs((A1 + A2)/2 - A0) < A0*0.02,
    `the pair isn't centred on the original: ${A0} vs mean ${(A1+A2)/2}`);
});

t("a short or empty polyline comes back unchanged rather than throwing", () => {
  a(F.offsetPolyFn([], () => 4, false).length === 0, "an empty path produced points");
  const one = F.offsetPolyFn([[3,4]], () => 4, false);
  a(one.length === 1 && one[0][0] === 3, "a single point was moved by an offset with no direction");
});

/* ---------- when the outline treatment applies at all ---------- */

t("a uniform profile does NOT take the outline path", () => {
  /* If it did, every plain stroke would become a polygon approximation of
     itself and the dash array would silently stop working. */
  const s = { strokeW:4, stroke:"#000", widthProfile:{ on:true, preset:"uniform" } };
  a(F.widthProfileOn(s) === false, "a uniform profile replaces the real SVG stroke for no gain");
});

t("a varying profile does take it", () => {
  a(F.widthProfileOn({ strokeW:4, stroke:"#000", widthProfile:{ on:true, preset:"oval" } }) === true,
    "an oval profile draws nothing");
});

t("no stroke means no profile, whatever the setting says", () => {
  const on = { on:true, preset:"oval" };
  a(F.widthProfileOn({ strokeW:0, stroke:"#000", widthProfile:on }) === false, "a zero-width stroke still outlined");
  a(F.widthProfileOn({ strokeW:4, stroke:"none", widthProfile:on }) === false, "a shape with no border still outlined");
  a(F.widthProfileOn({ strokeW:4, stroke:"#000" }) === false, "a shape with no profile set was treated as profiled");
  a(F.widthProfileOn({ strokeW:4, stroke:"#000", widthProfile:{ on:false, preset:"oval" } }) === false,
    "turning it off didn't turn it off");
});

t("custom stops beat the preset name", () => {
  const s = { widthProfile:{ on:true, preset:"oval", stops:[{t:0,w:1},{t:1,w:0.5}] } };
  const st = F.widthProfileStops(s);
  a(st.length === 2 && st[1].w === 0.5, "hand-edited stops were ignored in favour of the preset");
});

t("an unknown preset falls back to uniform rather than to nothing", () => {
  const st = F.widthProfileStops({ widthProfile:{ on:true, preset:"from-a-newer-build" } });
  a(st && st.length >= 2, "a stale saved document would render no stroke at all");
});

/* ---------- wiring ---------- */

t("the outline replaces the stroke rather than drawing over it", () => {
  /* What this cares about is the GUARD — that `wpd` forces the plain stroke
     off — not what is painted when it is absent. Pinning the whole expression
     made it fail the moment borders learned to carry a gradient, which was a
     change this test has no opinion about. Both emission sites, because the
     same idea in two places needs checking in two places. */
  /* Re-anchored a SECOND time, for the same reason the comment above gives:
     N+73 hoisted the guard out of the attribute into a `paint` local so the
     outside alignment could reuse it across a split fill/border pair. The
     claim is untouched — `wpd` still has to force the plain stroke off in both
     branches — only where it is written has moved (rule 41). */
  const guards = pro.match(/const paint = \(wpd \|\| s\.stroke === "none"\) \? "none" : [^;]+;/g) || [];
  a(guards.length === 2, `expected two guarded stroke emissions, found ${guards.length}`);
  /* And the guard has to actually reach the border, not just be computed. */
  const uses = pro.match(/stroke="\$\{paint\}"/g) || [];
  a(uses.length === 2, `the guarded paint reaches ${uses.length} border(s), not both`);
  a((pro.match(/wpd \? `<path d="\$\{wpd\}" fill-rule="evenodd" fill="\$\{dcol\(s\.stroke\)\}"/g) || []).length === 2,
    "the outline isn't drawn, or only for one of the two shape families");
});

t("the outline is built in LOCAL space, or it flies off the shape", () => {
  // It is drawn inside the shape's own translate/rotate group, so building it
  // in world space would apply that transform twice.
  const body = grab("variableStrokeRings");
  a(/x:0, y:0, w:s\.w, h:s\.h, rot:0/.test(body),
    "the rings are built in world space and will be transformed a second time");
});

t("the cache does not ride along in the saved document", () => {
  a(/const wpCache = new Map\(\);/.test(pro), "there is no cache, so every repaint reflattens every curve");
  a(!/s\._wp\s*=/.test(pro), "the cache is written onto the shape and will be serialised with it");
  a(/wpCache\.delete\(sh\.id\)/.test(pro), "changing the profile leaves the old outline cached");
});

t("the picker is on both stroke panels", () => {
  /* Matches the CALL, not its argument list. The original pinned
     `${widthProfileRow(s)}` exactly and went red when 4.2a passed the row a
     second argument telling it whether one shape is selected — a change with
     no bearing on whether the picker is on both panels, which is what this
     test is for. Pinning an argument list is the source-text trap of ground
     rule 7: it fails on correct code and proves nothing extra when it passes. */
  a((pro.match(/\$\{widthProfileRow\(s[^)]*\)\}/g) || []).length === 2,
    "the profile picker is missing from the line panel or the border panel");
  a(/data-wprofile\]"\)\?\.addEventListener\("change"/.test(pro), "the picker isn't wired");
});

/* ---------- the profile must survive a path with few anchors ---------- */

/* Reported from a browser: "oval doesn't apply unless I press Shift+C and then
   click on the centre, and it is not oval but diamond".

   Both halves were one bug. offsetPolyFn evaluates the width function ONCE PER
   VERTEX and subpathRing subdivides curves but not straight runs, so a
   profile's resolution was the anchor count. On a plain two-anchor line an
   oval gave half-widths [0.4, 0.4] — a uniform hairline that reads as "nothing
   happened". Adding a mid-anchor by hand (which is what Shift+C and a click on
   the centre does) gave [0.4, 10, 0.4]: a linear ramp up and down, i.e. a
   DIAMOND, byte-identical to what the diamond preset produced.

   These measure the rendered half-width along the spine, because the failure
   emits perfectly well-formed geometry — it is the wrong shape, not broken
   output, and no count of points or commands can see it. */

/** Half-width at each sample of a profile applied to an n-anchor straight line. */
function profileWidths(name, nAnchors, hw = 10, len = 100){
  const P0 = Array.from({ length: nAnchors }, (_, i) => [i/(nAnchors-1)*len, 0]);
  const P = F.wpResample(P0, false, 2, 400);
  const stops = F.WIDTH_PROFILES[name];
  const half = t => hw * Math.max(0, F.widthAt(stops, t));
  const L = F.offsetPolyFn(P, t => half(t), false);
  const R = F.offsetPolyFn(P, t => -half(t), false);
  return L.map((p, i) => Math.abs(p[1] - R[i][1]) / 2);
}
const atFrac = (w, f) => w[Math.round((w.length - 1) * f)];

t("a profile shapes a TWO-anchor line, with no mid-anchor added by hand", () => {
  const w = profileWidths("oval", 2);
  a(w.length > 20, `only ${w.length} samples on a 100px line — the profile has nowhere to be drawn`);
  a(atFrac(w, 0.5) > 8, `the middle is ${atFrac(w, 0.5).toFixed(2)} of a possible 10 — the profile collapsed to a hairline`);
  a(atFrac(w, 0) < 1, "the ends should taper to nothing");
});

t("oval is a half-ellipse, and diamond is not", () => {
  /* The discriminating measurement is the QUARTER point. Both profiles are
     zero at the ends and full in the middle, so mid and ends cannot tell them
     apart — a half-ellipse is at sqrt(1-(2*0.25-1)^2) = 0.866 of full there,
     a linear ramp at 0.5. */
  for (const nAnchors of [2, 3, 5]){
    const oval = profileWidths("oval", nAnchors), dia = profileWidths("diamond", nAnchors);
    const oq = atFrac(oval, 0.25) / atFrac(oval, 0.5);
    const dq = atFrac(dia, 0.25) / atFrac(dia, 0.5);
    a(Math.abs(oq - 0.866) < 0.06, `oval from ${nAnchors} anchors is ${oq.toFixed(3)} at the quarter, a half-ellipse wants 0.866`);
    a(Math.abs(dq - 0.5) < 0.06, `diamond from ${nAnchors} anchors is ${dq.toFixed(3)} at the quarter, a linear ramp wants 0.5`);
    a(oq - dq > 0.2, `oval and diamond are indistinguishable from ${nAnchors} anchors (${oq.toFixed(3)} vs ${dq.toFixed(3)})`);
  }
});

t("every preset is distinguishable from every other", () => {
  // the guard against a fix that makes them all correct-looking but identical
  const names = ["oval", "wedge", "diamond", "taper"];
  const sig = {};
  for (const n of names) sig[n] = [0.25, 0.5, 0.75].map(f => atFrac(profileWidths(n, 2), f));
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++){
    const d = Math.max(...sig[names[i]].map((v, k) => Math.abs(v - sig[names[j]][k])));
    a(d > 1, `${names[i]} and ${names[j]} render the same stroke (max difference ${d.toFixed(2)})`);
  }
  // wedge falls, taper rises — a sign flip is invisible to a "they differ" test
  const wedge = profileWidths("wedge", 2), taper = profileWidths("taper", 2);
  a(atFrac(wedge, 0.1) > atFrac(wedge, 0.9), "wedge does not taper from thick to thin");
  a(atFrac(taper, 0.1) < atFrac(taper, 0.9), "taper in does not grow from thin to thick");
});

t("resampling keeps every original vertex exactly where it was", () => {
  /* Corners are the reason. A vertex moved or dropped by resampling would
     round off a join the artwork depends on, and the offsetter mitres at
     whatever vertices it is given. */
  const tri = [[0, 0], [100, 0], [50, 80]];
  const out = F.wpResample(tri, true, 2, 400);
  for (const v of tri)
    a(out.some(p => Math.hypot(p[0]-v[0], p[1]-v[1]) < 1e-9), `corner ${v} was lost or moved`);
  a(out.length > tri.length, "nothing was inserted at all");
  // and they stay in order
  const idx = tri.map(v => out.findIndex(p => Math.hypot(p[0]-v[0], p[1]-v[1]) < 1e-9));
  a(idx[0] < idx[1] && idx[1] < idx[2], `corners came back out of order: ${idx}`);
});

t("resampling is bounded on a long path and adequate on a short one", () => {
  const long = F.wpResample([[0, 0], [40000, 0]], false, 2, 400);
  a(long.length <= 420, `a 40000px path produced ${long.length} points — every repaint pays for that`);
  a(long.length > 100, `a 40000px path produced only ${long.length} points`);
  const short = F.wpResample([[0, 0], [6, 0]], false, 2, 400);
  a(short.length >= 2 && short.length <= 8, `a 6px path produced ${short.length} points`);
  a(F.wpResample([[3, 4]], false, 2, 400).length === 1, "a single point was not handled");
  a(F.wpResample([], false, 2, 400).length === 0, "an empty path was not handled");
});

t("a closed path is resampled all the way round, including the seam", () => {
  const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const open = F.wpResample(sq, false, 5, 400);
  const closed = F.wpResample(sq, true, 5, 400);
  a(closed.length > open.length, "the closing edge was not resampled");
  /* Resampling only inserts points ALONG the path, so it cannot change how
     long the path is. Perimeter is the assertion because the way this breaks
     is a jump: appending the last input point to a closed ring sends the
     outline backwards to a vertex it already passed, which no duplicate check
     and no point count can see — every point is still distinct and the total
     is still plausible. */
  const perim = (P, isClosed) => { let L = 0;
    for (let i = 0; i + (isClosed ? 0 : 1) < P.length; i++){
      const b = P[(i+1) % P.length];
      L += Math.hypot(P[i][0]-b[0], P[i][1]-b[1]);
    }
    return L; };
  a(Math.abs(perim(closed, true) - 400) < 4, `the resampled ring is ${perim(closed, true).toFixed(1)} long, the square is 400`);
  a(Math.abs(perim(open, false) - 300) < 4, `the resampled open path is ${perim(open, false).toFixed(1)} long, it should be 300`);
  for (let i = 0; i < closed.length; i++){
    const b = closed[(i+1) % closed.length];
    a(Math.hypot(closed[i][0]-b[0], closed[i][1]-b[1]) > 1e-9, `duplicate vertex at index ${i}`);
  }
});

t("a two-anchor LINE shape renders a shaped outline, end to end", () => {
  /* The one test that makes the resampling CALL SITE load-bearing. Everything
     above exercises wpResample directly, so deleting the call inside
     variableStrokeRings — which is precisely the reported bug — left them all
     green. Runs the real function on a real shape instead. */
  const F2 = new Function([
    grabConst("WIDTH_PROFILES"),
    grab("widthProfileStops"), grab("widthProfileOn"), grab("widthAt"),
    grab("polyArcT"), grab("offsetPolyFn"), grab("wpResample"),
    /* `capArc` joined variableStrokeRings in N+63: an outlined open stroke gets
       ROUND ends, because that is what the renderer draws. LIFTED, not stubbed
       — a stub returning [] would square the ends off again and leave this test
       green while the thing it measures was broken (rule 43). Its absence read
       as "capArc is not defined", which points at the harness rather than at
       the change that moved (rule 40). */
    (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0],
    grab("variableStrokeRings"), grab("ringArea"), grab("capArc"), grab("capArcSteps"),
    grab("resolveInwardOffset"), grab("ringCollapsed"), grab("offsetRebounded"),
    grab("pointInPoly"), grab("distToPolyEdge"), grab("faceInteriorPoint"),
    grab("islandInteriorPoint"), grab("polyArea"), grab("offsetPolyXY"),
    "function toEditablePath(s){ return s; }",
    "function subpathRing(host, sp){ return sp.pts.map(q => [q.x*host.w, q.y*host.h]); }",
    "return { variableStrokeRings };",
  ].join("\n"))();

  const lineShape = preset => ({
    id: 1, type: "path", x: 0, y: 0, w: 200, h: 100, rot: 0, strokeW: 20,
    widthProfile: { on: true, preset },
    subpaths: [{ closed: false, pts: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }] }],
  });

  const spread = rings => {
    // widest and narrowest vertical extent found along the outline
    const by = new Map();
    for (const r of rings) for (const p of r){
      const k = Math.round(p[0]);
      const e = by.get(k) || [Infinity, -Infinity];
      by.set(k, [Math.min(e[0], p[1]), Math.max(e[1], p[1])]);
    }
    const cols = [...by.entries()].sort((a, b) => a[0] - b[0])
      .filter(([, e]) => Number.isFinite(e[0]))
      .map(([x, e]) => [x, e[1] - e[0]]);
    return cols;
  };

  const oval = spread(F2.variableStrokeRings(lineShape("oval")));
  a(oval.length > 20, `only ${oval.length} distinct columns — the outline was not resampled`);
  const mid = oval[Math.round((oval.length - 1) * 0.5)][1];
  const end = oval[0][1];
  a(mid > 12, `the middle of an oval stroke is only ${mid.toFixed(1)}px of a possible 20 — it collapsed to a hairline`);
  a(end < 4, `the end of an oval stroke is ${end.toFixed(1)}px — it should taper away`);

  // and oval still differs from diamond through the whole real pipeline
  const dia = spread(F2.variableStrokeRings(lineShape("diamond")));
  const q = arr => arr[Math.round((arr.length - 1) * 0.25)][1] / arr[Math.round((arr.length - 1) * 0.5)][1];
  a(q(oval) - q(dia) > 0.2,
    `oval and diamond render the same stroke end to end (${q(oval).toFixed(3)} vs ${q(dia).toFixed(3)})`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

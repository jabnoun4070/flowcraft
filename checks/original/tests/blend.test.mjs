/* Blend — interpolating between two outlines.

   The interpolation is trivial; the CORRESPONDENCE is the feature. So every
   assertion here is paired with a CONTROL that runs the same measurement with
   the correspondence deliberately shifted off its chosen offset, and requires
   the measurement to FAIL. Ground rule 8, applied up front: without the
   controls most of these read as claims about the shapes rather than about the
   pairing, and pass on any implementation at all.

   Two things the controls caught while this file was being written, both of
   which would otherwise have shipped as green ticks:

   1. "circle into square doesn't fold" is VACUOUS. Both are convex and both
      traverse monotonically in angle, so their weighted average is convex for
      EVERY offset — no rotation of the pairing can make it fold. Sabotaging
      that test changed nothing. Folding needs a concave shape, so the fold
      assertions use a star and an L.

   2. The handoff's suggested check — "the mid-step's area sits between the two
      ends" — is nearly vacuous too. For circle(r=80) → square(120×120) the end
      areas are 20106 and 14400; a pairing twisted by an eighth of the ring
      gives 14735, which is still dutifully between them. What IS sharp is that
      a good pairing lands the mid-step within a fraction of a percent of the
      MEAN of the two areas (17266 vs 17251), while an eighth-turn twist misses
      by 15% and a quarter-turn by 50%. Measured, not assumed. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-blend.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const B = win.FCBlend;

/* ---------- fixtures ---------- */

const circle = (cx, cy, r, n = 200) => Array.from({ length: n }, (_, i) => {
  const th = i / n * Math.PI * 2;
  return [cx + r * Math.cos(th), cy + r * Math.sin(th)];
});
const square = (cx, cy, s) => [[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s]];
const star = (cx, cy, R, r, n = 5) => Array.from({ length: n * 2 }, (_, i) => {
  const th = -Math.PI / 2 + i * Math.PI / n, rad = i % 2 ? r : R;
  return [cx + rad * Math.cos(th), cy + rad * Math.sin(th)];
});
const LSHAPE = [[0, 0], [120, 0], [120, 40], [40, 40], [40, 120], [0, 120]];
const spin = (P, cx, cy, deg) => {
  const th = deg * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  return P.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
};
const poly = (pts, closed = true) => ({ pts, closed });

/* ---------- measurement ---------- */

/* Do two non-adjacent edges of this closed polygon cross? A folded blend step
   IS a self-intersecting outline, and nothing else about the result shows it. */
function selfIntersects(P) {
  const n = P.length;
  const seg = (p1, p2, p3, p4) => {
    const d1x = p2[0] - p1[0], d1y = p2[1] - p1[1];
    const d2x = p4[0] - p3[0], d2y = p4[1] - p3[1];
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-12) return false;
    const s = ((p3[0] - p1[0]) * d2y - (p3[1] - p1[1]) * d2x) / den;
    const u = ((p3[0] - p1[0]) * d1y - (p3[1] - p1[1]) * d1x) / den;
    return s > 1e-9 && s < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9;
  };
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;                  // adjacent across the wrap
      if (seg(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n])) return true;
    }
  return false;
}
const area = P => Math.abs(B.polyArea(P));

/* The two corresponded rings, at the chosen offset or at a deliberate shift
   away from it. `shift` is a fraction of the ring, so a control perturbs the
   ONE decision under test and nothing else — same resampling, same winding. */
const M = 160;
function midStep(A, Bp, shift = 0) {
  const ra = B.resample(A, M, true);
  let rb = B.resample(Bp, M, true);
  if (Math.sign(B.polyArea(ra)) !== Math.sign(B.polyArea(rb))) rb = rb.slice().reverse();
  const k = (B.bestOffset(ra, rb) + Math.round(M * shift)) % M;
  return { A: ra, B: rb.map((_, i) => rb[(i + k) % M]) };
}
const midPoly = (A, Bp, shift = 0) => { const s = midStep(A, Bp, shift); return B.lerpPoly(s.A, s.B, 0.5); };

/* The smallest radius any of A's spikes gets paired with: a spike meeting a
   spike scores near R, a spike meeting a valley scores near r. */
function worstSpikePartner(A, Bp, cx, cy, shift = 0) {
  const s = midStep(A, Bp, shift);
  const rA = s.A.map(q => Math.hypot(q[0], q[1]));
  const rB = s.B.map(q => Math.hypot(q[0] - cx, q[1] - cy));
  let worst = Infinity;
  for (let i = 0; i < rA.length; i++) if (rA[i] > 88) worst = Math.min(worst, rB[i]);
  return worst;
}

/* ---------- resampling ---------- */

t("a closed ring resamples evenly by arc length and doesn't repeat its start", () => {
  const r = B.resample(square(0, 0, 50), 40, true);
  a(r.length === 40, `expected 40 points, got ${r.length}`);
  const d = [];
  for (let i = 0; i < 40; i++) { const q = r[(i + 1) % 40]; d.push(Math.hypot(q[0] - r[i][0], q[1] - r[i][1])); }
  a(Math.max(...d) - Math.min(...d) < 1e-6, `spacing isn't even: ${Math.min(...d)} .. ${Math.max(...d)}`);
  a(Math.hypot(r[39][0] - r[0][0], r[39][1] - r[0][1]) > 1,
    "the last sample landed on the first — a closed ring must not repeat its start");
});

t("resampling is by arc length, not by index", () => {
  // Index spacing is what pins a whole quadrant of a 200-point circle onto one
  // corner of a 4-point square.
  const r = B.resample(square(0, 0, 50), 200, true);
  let onCorner = 0;
  for (const q of r) if (Math.abs(Math.abs(q[0]) - 50) < 1e-9 && Math.abs(Math.abs(q[1]) - 50) < 1e-9) onCorner++;
  a(onCorner === 4, `${onCorner} samples sat exactly on corners — spacing is by index, not arc length`);
});

t("an open path keeps both of its endpoints", () => {
  const r = B.resample([[0, 0], [100, 0], [100, 60]], 25, false);
  a(r.length === 25, `expected 25, got ${r.length}`);
  a(Math.hypot(r[0][0], r[0][1]) < 1e-9, "start moved");
  a(Math.hypot(r[24][0] - 100, r[24][1] - 60) < 1e-9, "end moved — an open path's ends are real features");
});

/* ---------- the start offset ---------- */

t("a spike pairs with a spike, not with a valley", () => {
  const A = star(0, 0, 90, 36), Bp = spin(star(0, 0, 90, 36), 0, 0, 15);
  const w = worstSpikePartner(A, Bp, 0, 0);
  a(w > 75, `a spike (r=90) paired with a point at r=${w.toFixed(1)} — the valleys are at r=36`);
});

t("CONTROL: shift that pairing by a tenth of the ring and spikes meet valleys", () => {
  const A = star(0, 0, 90, 36), Bp = spin(star(0, 0, 90, 36), 0, 0, 15);
  const w = worstSpikePartner(A, Bp, 0, 0, 0.1);
  a(w < 55, `the shifted pairing still put spikes at r=${w.toFixed(1)} — the assertion above proves nothing`);
});

t("the offset search ignores where the shapes sit and how big they are", () => {
  // The cost is centroid-centred and RMS-normalised on purpose: a shape 500px
  // away at double the size must correspond exactly as well as one on top.
  const A = star(0, 0, 90, 36), Bp = spin(star(500, 300, 180, 72), 500, 300, 15);
  const w = worstSpikePartner(A, Bp, 500, 300);
  a(w > 150, `spike paired with r=${w.toFixed(1)} of 180 — the search was dragged off by position or scale`);
});

t("the mid-step's area lands on the MEAN of the two ends, not merely between them", () => {
  const A = circle(0, 0, 80), Bp = square(0, 0, 60);
  const mean = (area(A) + area(Bp)) / 2, got = area(midPoly(A, Bp));
  a(Math.abs(got / mean - 1) < 0.03,
    `mid-step area ${got.toFixed(0)} vs mean ${mean.toFixed(0)} — ${((got / mean - 1) * 100).toFixed(1)}% out`);
});

t("CONTROL: an eighth-turn twist misses the mean badly — while still sitting 'between'", () => {
  const A = circle(0, 0, 80), Bp = square(0, 0, 60);
  const mean = (area(A) + area(Bp)) / 2, got = area(midPoly(A, Bp, 0.125));
  a(Math.abs(got / mean - 1) > 0.10,
    `the twisted mid-step was within ${((got / mean - 1) * 100).toFixed(1)}% of the mean — the test can't see a twist`);
  a(got > Math.min(area(A), area(Bp)) && got < Math.max(area(A), area(Bp)),
    "…and this is the point: it is still between the two end areas, which is why 'between' isn't enough");
});

/* ---------- folding ---------- */

t("a star into a square: the mid-step doesn't fold through itself", () => {
  a(!selfIntersects(midPoly(star(0, 0, 90, 36), square(0, 0, 60))),
    "the halfway shape crosses itself — the pairing is twisted");
});

t("CONTROL: a quarter-turn twist folds the same pair", () => {
  a(selfIntersects(midPoly(star(0, 0, 90, 36), square(0, 0, 60), 0.25)),
    "a quarter-turn twist produced a clean shape — the fold test can't see anything");
});

t("an L into the same L turned 90° doesn't fold", () => {
  a(!selfIntersects(midPoly(LSHAPE, spin(LSHAPE, 60, 60, 90))), "the halfway L crosses itself");
});

t("CONTROL: twist the L pair and its area caves in", () => {
  a(area(midPoly(LSHAPE, spin(LSHAPE, 60, 60, 90), 0.25)) < 0.7 * area(LSHAPE),
    "a quarter-turn twist left the L blend intact — the assertion above proves nothing");
});

/* ---------- winding ---------- */

t("opposite winding is corrected, or the blend turns inside out", () => {
  const c = B.correspond(circle(0, 0, 40), circle(0, 0, 100).slice().reverse(), { closed: true });
  for (const q of B.lerpPoly(c.A, c.B, 0.5)) {
    const r = Math.hypot(q[0], q[1]);
    a(r > 65 && r < 75, `a mid-step point sits at r=${r.toFixed(1)}, not ~70 — the winding wasn't matched`);
  }
});

t("CONTROL: skip the winding fix and the same pair caves in", () => {
  const ra = B.resample(circle(0, 0, 40), 120, true);
  const rb = B.resample(circle(0, 0, 100).slice().reverse(), 120, true);   // left reversed
  const radii = B.lerpPoly(ra, rb, 0.5).map(q => Math.hypot(q[0], q[1]));
  a(Math.min(...radii) < 65,
    "counter-wound rings blended cleanly without the fix — the winding assertion is vacuous");
});

t("an open path drawn backwards is turned round before pairing", () => {
  const c = B.correspond([[0, 0], [200, 0]], [[200, 100], [0, 100]], { closed: false });
  const mid = B.lerpPoly(c.A, c.B, 0.5);
  const xs = mid.map(q => q[0]);
  a(Math.max(...xs) - Math.min(...xs) > 150,
    `the mid-step spans only ${(Math.max(...xs) - Math.min(...xs)).toFixed(1)}px — the ends were paired start-to-end`);
  for (const q of mid) a(Math.abs(q[1] - 50) < 1e-6, `y=${q[1]}, expected the midline at 50`);
});

/* ---------- the ends, by grid sampling ---------- */

const pointInPoly = (pt, P) => {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

t("t=0 reproduces the first shape and t=1 the second, by grid sample", () => {
  // Truth is the RESAMPLED polygon, not an analytic circle: an inscribed
  // polygon's boundary sits inside its vertices, so testing against the ideal
  // circle reports hundreds of disagreements in a band that isn't a bug.
  const c = B.correspond(circle(0, 0, 80), square(200, 40, 60), { closed: true });
  const at0 = B.lerpPoly(c.A, c.B, 0), at1 = B.lerpPoly(c.A, c.B, 1);
  let bad = 0, n = 0;
  for (let x = -140; x <= 300; x += 4) for (let y = -140; y <= 160; y += 4) {
    n += 2;
    if (pointInPoly([x, y], at0) !== pointInPoly([x, y], c.A)) bad++;
    if (pointInPoly([x, y], at1) !== pointInPoly([x, y], c.B)) bad++;
  }
  a(bad === 0, `${bad} of ${n} grid samples disagree with the end shapes`);
});

t("area grows monotonically from the small circle to the big one", () => {
  const st = B.steps([poly(circle(0, 0, 40))], [poly(circle(0, 0, 100))], 5, {});
  a(st.length === 5, `expected 5 steps, got ${st.length}`);
  const areas = st.map(s => area(s.polys[0].pts));
  a(areas[0] > area(circle(0, 0, 40)), "the first step isn't bigger than the small circle");
  a(areas[4] < area(circle(0, 0, 100)), "the last step isn't smaller than the big circle");
  for (let i = 1; i < areas.length; i++) a(areas[i] > areas[i - 1], `step ${i} isn't bigger than step ${i - 1}`);
});

/* ---------- step placement ---------- */

t("n steps sit strictly between the ends — never one on top of an end", () => {
  const ts = B.steps([poly(circle(0, 0, 40))], [poly(circle(0, 0, 100))], 3, {}).map(s => s.t);
  a(Math.abs(ts[0] - 0.25) < 1e-9 && Math.abs(ts[1] - 0.5) < 1e-9 && Math.abs(ts[2] - 0.75) < 1e-9,
    `3 steps landed at ${ts.join(", ")} — expected 1/4, 2/4, 3/4`);
  a(ts.every(x => x > 0 && x < 1), "a step landed exactly on one of the two ends");
});

t("easing moves the steps without moving the ends", () => {
  const lin = B.steps([poly(circle(0, 0, 40))], [poly(circle(0, 0, 100))], 3, { ease: "linear" });
  const eas = B.steps([poly(circle(0, 0, 40))], [poly(circle(0, 0, 100))], 3, { ease: "in" });
  a(Math.abs(eas[0].eased - 0.0625) < 1e-9, `ease "in" at t=0.25 gave ${eas[0].eased}`);
  a(eas[0].eased < lin[0].eased, "ease-in didn't hold the first step back");
  a(Math.abs(B.ease(0, "in")) < 1e-12 && Math.abs(B.ease(1, "in") - 1) < 1e-12, "an ease moved an endpoint");
});


const bpairs = (A, Bs) => B.pairPolys(A, Bs);
const centroidX = p => B.polyCentroid(p.pts)[0];
/* ---------- compound shapes ---------- */
t("many outlines pair by POSITION, even when the two sides have different counts", () => {
  /* Reported: blending two lines of outlined text mangled the letterforms.
     A uniform scale keeps area RANK identical, so ranking alone survives that —
     what breaks it is the two sides having a different NUMBER of outlines,
     which is exactly what tracing gives you when a counter closes up or a dot
     merges at a smaller size. The old code paired by rank and clamped with
     `Math.min(i, len-1)`, so one missing outline shifted every pair after it
     and each letter took a piece of its neighbour. */
  const box = (x, w2) => poly([[x, 0], [x + w2, 0], [x + w2, 100], [x, 100]]);
  const widths = [40, 12, 44, 41, 43, 12, 45, 42];
  const A = widths.map((w2, i) => box(i * 60, w2));
  const Bs = widths.map((w2, i) => box(500 + i * 84, w2 * 1.4));
  Bs.splice(2, 0, poly([[500 + 2*84 + 8, 30], [500 + 2*84 + 30, 30],
                        [500 + 2*84 + 30, 70], [500 + 2*84 + 8, 70]]));   // one extra outline
  const pairs = bpairs(A, Bs);
  const rank = (p, L) => L.slice().sort((u, v) => centroidX(u) - centroidX(v)).indexOf(p);
  let worst = 0;
  for (const pr of pairs) worst = Math.max(worst, Math.abs(rank(pr.a, A) - rank(pr.b, Bs)));
  a(worst <= 1, `an outline paired ${worst} positions away along the line — letters swap parts`);
  a(pairs.length >= Bs.length, `${pairs.length} pairs for ${Bs.length} outlines — one was dropped`);
});

t("a counter still pairs with a counter, not with the letter around it", () => {
  // Position alone can't separate these: a counter and its letter share a
  // centroid. Area is the secondary term in the cost for exactly this.
  const ring = (cx, r) => poly(circle(cx, 0, r, 40));
  const A = [ring(0, 100), ring(0, 30), ring(300, 100), ring(300, 30)];
  const Bs = [ring(0, 120), ring(0, 36), ring(300, 120), ring(300, 36)];
  for (const pr of bpairs(A, Bs)){
    const ra = Math.sqrt(area(pr.a.pts) / Math.PI), rb = Math.sqrt(area(pr.b.pts) / Math.PI);
    a(Math.abs(ra - rb) < ra * 0.4,
      `an outline of radius ~${ra.toFixed(0)} paired with one of ~${rb.toFixed(0)}`);
  }
});



t("outlines pair biggest-to-biggest, so a body doesn't become a counter", () => {
  const pairs = B.pairPolys(
    [poly(circle(0, 0, 100)), poly(circle(0, 0, 30))],
    [poly(circle(0, 0, 40)), poly(circle(0, 0, 120))]);          // same ring, listed backwards
  a(pairs.length === 2, `expected 2 pairs, got ${pairs.length}`);
  a(area(pairs[0].a.pts) > area(pairs[1].a.pts), "pairs aren't ordered biggest first");
  a(area(pairs[0].b.pts) > area(pairs[1].b.pts), "the second shape's outlines weren't re-ordered to match");
});

t("an extra outline is never dropped — it pairs with the smallest on the other side", () => {
  const pairs = B.pairPolys([poly(circle(0, 0, 100))],
    [poly(circle(0, 0, 120)), poly(circle(0, 0, 40)), poly(circle(0, 0, 10))]);
  a(pairs.length === 3, `expected all 3 outlines to survive, got ${pairs.length}`);
  a(pairs.every(x => x.a && x.b), "a pair came back half-empty");
});

t("a blend between an open and a closed path comes back closed", () => {
  const st = B.steps([poly([[0, 0], [100, 0]], false)], [poly(circle(200, 0, 50))], 2, {});
  a(st.every(s => s.polys.every(x => x.closed === true)),
    "an open/closed pair produced an open step — the rule is closed unless both are open");
});

t("two open paths stay open", () => {
  const st = B.steps([poly([[0, 0], [100, 0]], false)], [poly([[0, 90], [100, 90]], false)], 2, {});
  a(st.every(s => s.polys.every(x => x.closed === false)), "an open pair got closed");
});

/* ---------- correspondence is computed once ---------- */

t("every step uses the SAME pairing, so a blend can't kink halfway", () => {
  const prep = B.prepare([poly(circle(0, 0, 80))], [poly(square(0, 0, 60))], {});
  const idx = 7;                                    // one paired point must travel in a straight line
  const pts = [0.2, 0.4, 0.6, 0.8].map(x => B.stepAt(prep, x)[0].pts[idx]);
  for (let i = 2; i < pts.length; i++) {
    const cross = (pts[1][0] - pts[0][0]) * (pts[i][1] - pts[0][1])
                - (pts[1][1] - pts[0][1]) * (pts[i][0] - pts[0][0]);
    a(Math.abs(cross) < 1e-6, `paired point ${idx} left its straight line at step ${i} — the pairing changed`);
  }
});

/* ==================================================================
   Page wiring. Geometry above is pure; everything below is lifted out
   of flowcraft-pro.html and run for real.
   ================================================================== */

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* Pro's real keydown handler in a sandbox — the same technique as
   modifier-paths.test.mjs. A regex over the source proves a branch EXISTS;
   only dispatching an event proves which branch wins. Ctrl+Shift+8 sat in this
   file for months as source text that could not execute. */
function keyHandler() {
  const head = 'window.addEventListener("keydown", ';
  const start = pro.indexOf(head + "e => {");
  a(start > 0, "couldn't find the keydown handler");
  let arrow = null;
  for (let i = pro.indexOf("\n});", start); i > 0; i = pro.indexOf("\n});", i + 1)) {
    const cand = pro.slice(start + head.length, i + 2);
    try { new Function(`return (${cand});`); arrow = cand; break; } catch { /* keep looking */ }
  }
  a(arrow, "couldn't lift the keydown handler");
  const calls = [];
  const vars = Object.create(null);
  const scope = new Proxy(vars, {
    has: () => true,
    get: (o, k) => {
      if (k === Symbol.unscopables) return undefined;
      if (k in o) return o[k];
      return (...args) => { calls.push({ name: String(k), args }); };
    },
    set: (o, k, v) => { o[k] = v; return true; },
  });
  vars.sel = new Set([7, 8]);
  vars.byId = id => ({ id, type: "rect", x: 0, y: 0, w: 10, h: 10 });
  vars.state = { shapes: [], conns: [] };
  vars.editorActive = null;
  vars.pathEditId = null;
  vars.spaceDown = false;
  vars.helpEl = { style: { display: "none" } };
  vars.undoStack = [];
  vars.$ = () => ({ classList: { contains: () => false }, style: { display: "none" } });
  const fn = new Function("scope", `with(scope){ return (${arrow}); }`)(scope);
  const fire = init => {
    let prevented = false;
    const e = {
      key: "", code: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false,
      target: { tagName: "BODY" }, ...init,
      get defaultPrevented() { return prevented; },
      preventDefault() { prevented = true; },
    };
    fn(e);
    return e;
  };
  return { fire, fired: () => calls.map(c => c.name) };
}

t("Ctrl+Alt+B runs Blend, and runs nothing else", () => {
  const k = keyHandler();
  const e = k.fire({ key: "b", code: "KeyB", ctrlKey: true, altKey: true });
  const fired = k.fired();
  a(fired.includes("blendShapes"), `Ctrl+Alt+B fired ${fired.join(", ") || "nothing"}`);
  a(!fired.includes("outlineStroke"), "it also ran Outline Stroke — two branches won");
  a(!fired.includes("duplicateSel"), "it also duplicated the selection");
  a(e.defaultPrevented, "the browser's own Ctrl+Alt+B was left to fire as well");
});

t("Ctrl+Alt+B still works when Alt has rewritten the character", () => {
  // macOS Option+B types "∫"; AZERTY moves letters about. `e.code` is the
  // physical key, which is why the branch checks it too — the Ctrl+Shift+8
  // failure was exactly a branch that no real keystroke could satisfy.
  const k = keyHandler();
  k.fire({ key: "∫", code: "KeyB", ctrlKey: true, altKey: true });
  a(k.fired().includes("blendShapes"), "the shortcut died when Alt rewrote the character");
});

t("Ctrl+B without Alt is not Blend", () => {
  const k = keyHandler();
  a(!k.fired().includes("blendShapes"), "primed wrong");
  k.fire({ key: "b", code: "KeyB", ctrlKey: true });
  a(!k.fired().includes("blendShapes"), "a bare Ctrl+B ran Blend — the Alt flag isn't being read");
});

t("adding Blend didn't break the Ctrl+Alt+O branch next to it", () => {
  const k = keyHandler();
  k.fire({ key: "o", code: "KeyO", ctrlKey: true, altKey: true });
  const fired = k.fired();
  a(fired.includes("outlineStroke"), `Ctrl+Alt+O fired ${fired.join(", ") || "nothing"}`);
  a(!fired.includes("blendShapes"), "Ctrl+Alt+O also ran Blend");
});

/* ---------- ringsToPathShape ---------- */

/* FCBool isn't in this file's sandbox, so load it the same way the module is. */
const winB = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);
const ringsToPathShape = new Function("FCBool", [
  grab("ringsToPathShape", "mergeStraddledCorners"), grab("refitPathBox"), grab("pathLocalBBox"), grab("segCtrls"), grab("cubicAt"), grab("mergeStraddledCorners"), grab("openEndHandles"), grab("rdp"),
  "let nextId = 1;",
  "function makeShape(def, x, y){ return { id:nextId++, type:def.t, x:Math.round(x-def.w/2), y:Math.round(y-def.h/2), w:def.w, h:def.h, rot:0, subpaths:[] }; }",
  "return ringsToPathShape;",
].join("\n"))(winB.FCBool);

t("a result lands exactly where its geometry says, at any fractional offset", () => {
  // THE BUG: the box origin was rounded to whole pixels but the points were
  // normalised against the UNROUNDED origin, so every result was displaced by
  // up to half a pixel — in a direction depending on the fractional part.
  // Invisible on one boolean. A blend lays down twenty shapes with twenty
  // different fractional origins, and the run shivers.
  for (const off of [0, 0.2, 0.5, 0.7, 0.99]) {
    const ring = [[100 + off, 50], [300 + off, 50], [300 + off, 200], [100 + off, 200]];
    const s = ringsToPathShape([ring], { fill: "#fff" });
    const worldX = s.x + s.subpaths[0].pts[0].x * s.w;
    a(Math.abs(worldX - (100 + off)) < 1e-6,
      `left edge at ${(100 + off).toFixed(2)} rendered at ${worldX.toFixed(3)} — drifted ${(worldX - 100 - off).toFixed(3)}px`);
  }
});

t("closedFlags defaults to closed, so every existing caller is untouched", () => {
  const s = ringsToPathShape([[[0, 0], [100, 0], [100, 100], [0, 100]]], { fill: "#fff" });
  a(s.subpaths.length === 1 && s.subpaths[0].closed === true, "a two-argument call stopped producing a closed ring");
});

t("an open poly comes back as an open subpath with no phantom end handles", () => {
  const s = ringsToPathShape([[[0, 0], [50, 40], [100, 0], [150, 40]]], { fill: "none" }, [false]);
  a(s.subpaths.length === 1, `expected one subpath, got ${s.subpaths.length}`);
  const sp = s.subpaths[0];
  a(sp.closed === false, "the open flag was ignored");
  a(sp.pts[0].hi === null, "the first anchor kept an incoming handle from a segment that doesn't exist");
  a(sp.pts[sp.pts.length - 1].ho === null, "the last anchor kept an outgoing handle");
  a(sp.pts.length >= 2, "the open path was simplified away");
});

t("a two-point open path survives — the filter mustn't demand three", () => {
  const s = ringsToPathShape([[[0, 0], [200, 0]]], { stroke: "#000" }, [false]);
  a(s.subpaths.length === 1 && s.subpaths[0].pts.length === 2,
    "a straight line was dropped: the closed-ring minimum of 3 points was applied to an open path");
});

/* ---------- blendShapes, end to end ---------- */

/* The cap is READ from the page, not restated here. Inlining `const
   BLEND_MAX_STEPS = 200` made the constant untestable: raising it in the source
   changed nothing the tests could see, and the ceiling is the whole reason the
   panel and the engine agree. */
function maxStepsSrc(){
  const m = pro.match(/const BLEND_MAX_STEPS = \d+;/);
  a(m, "BLEND_MAX_STEPS is gone from the page");
  return m[0];
}

/* Path shapes only, so toEditablePath's DOMParser is never reached. */
function proApp() {
  const src = [
    grab("blendShapes"), grab("blendStepCount"), maxStepsSrc(),
  grab("shapeWorldPolys"), grab("blendStyle"), grab("blendPaint"),
    grab("lerpHex"), grab("ringsToPathShape", "mergeStraddledCorners"), grab("refitPathBox"), grab("pathLocalBBox"), grab("segCtrls"), grab("cubicAt"), grab("mergeStraddledCorners"), grab("openEndHandles"), grab("rdp"),
    grab("subpathRing"), grab("pL2W"), grab("segCtrls"),
    'let blendOpts = { steps:5, ease:"linear", group:true };',
    "let sel = new Set(), selConn = null, history = 0, toasts = [];",
    "let state = { shapes: [], nextId: 100 };",
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "function makeShape(def, x, y){ return { id:state.nextId++, type:def.t, x:Math.round(x-def.w/2), y:Math.round(y-def.h/2), w:def.w, h:def.h, rot:0, subpaths:[] }; }",
    "function toEditablePath(){ return null; }",
    "function pushHistory(){ history++; }",
    "function renderAll(){}",
    "function toast(m){ toasts.push(m); }",
    "return { blendShapes, blendStepCount, get state(){ return state; }, get sel(){ return sel; },",
    "         get history(){ return history; }, get toasts(){ return toasts; }, blendOpts };",
  ].join("\n");
  return new Function("FCBool", "FCBlend", src)(winB.FCBool, B);
}
/* A closed square as a path shape, normalised 0..1 to its own box. */
const sqShape = (id, x, y, w, h, extra) => ({
  id, type: "path", x, y, w, h, rot: 0, fill: "#000000", stroke: "none",
  strokeW: 0, opacity: 1, dash: "solid", shadow: false,
  subpaths: [{ closed: true, pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }],
  ...extra,
});

t("blend inserts its steps between the two ends, and leaves the ends alone", () => {
  const app = proApp();
  const a1 = sqShape(1, 0, 0, 60, 60), b1 = sqShape(2, 400, 0, 120, 120);
  app.state.shapes.push(a1, b1);
  const n = app.blendShapes([a1, b1]);
  a(n === 5, `expected 5 steps, got ${n}`);
  a(app.state.shapes.length === 7, `expected 7 shapes, got ${app.state.shapes.length}`);
  a(app.state.shapes[0].id === 1 && app.state.shapes[6].id === 2,
    "the ends didn't stay at the outside of the z-order");
  a(app.state.shapes.slice(1, 6).every(s => Array.isArray(s.blendOf)), "a step isn't marked as one");
  a(app.history === 1, `blend took ${app.history} undo steps, expected 1`);
  // the steps march across the gap in order
  const xs = app.state.shapes.slice(1, 6).map(s => s.x);
  for (let i = 1; i < xs.length; i++) a(xs[i] > xs[i - 1], `step ${i} didn't advance: ${xs.join(", ")}`);
});

t("running it again REBUILDS — change 5 steps to 12 and you get 12, not 17", () => {
  // Precisely the fault the radial repeat had to be rewritten for: a second
  // run that repeats the RESULT lands new shapes on top of shapes already
  // there, announces them, and doesn't change the canvas by a pixel.
  const app = proApp();
  const a1 = sqShape(1, 0, 0, 60, 60), b1 = sqShape(2, 400, 0, 120, 120);
  app.state.shapes.push(a1, b1);
  app.blendShapes([a1, b1]);
  app.blendOpts.steps = 12;
  const n = app.blendShapes([...app.sel].map(id => app.state.shapes.find(s => s.id === id)));
  a(n === 12, `second run produced ${n} steps`);
  a(app.state.shapes.length === 14, `expected 12 steps + 2 ends = 14 shapes, got ${app.state.shapes.length}`);
});

t("a step can be selected and re-run — it resolves back to the two ends", () => {
  const app = proApp();
  const a1 = sqShape(1, 0, 0, 60, 60), b1 = sqShape(2, 400, 0, 120, 120);
  app.state.shapes.push(a1, b1);
  app.blendShapes([a1, b1]);
  const step = app.state.shapes.find(s => Array.isArray(s.blendOf));
  app.blendOpts.steps = 3;
  const n = app.blendShapes([step]);
  a(n === 3, `re-running from a step produced ${n}`);
  a(app.state.shapes.length === 5, `expected 5 shapes, got ${app.state.shapes.length}`);
  a([...app.sel].sort().join() === "1,2", `the ends should end up selected, got ${[...app.sel]}`);
});

t("three shapes blend as a chain, and re-running one pair leaves the other's steps alone", () => {
  const app = proApp();
  const a1 = sqShape(1, 0, 0, 60, 60), b1 = sqShape(2, 300, 0, 90, 90), c1 = sqShape(3, 600, 0, 120, 120);
  app.state.shapes.push(a1, b1, c1);
  app.blendOpts.steps = 4;
  a(app.blendShapes([a1, b1, c1]) === 8, "a chain of three should blend both pairs");
  // Now rebuild only A→B. `some` instead of `every` here would wipe B→C too.
  app.blendOpts.steps = 2;
  app.blendShapes([a1, b1]);
  const ab = app.state.shapes.filter(s => Array.isArray(s.blendOf) && s.blendOf[0] === 1).length;
  const bc = app.state.shapes.filter(s => Array.isArray(s.blendOf) && s.blendOf[0] === 2).length;
  a(ab === 2, `A→B should now have 2 steps, has ${ab}`);
  a(bc === 4, `B→C should be untouched at 4 steps, has ${bc}`);
});

t("a shape with no outline aborts the blend instead of leaving half of one behind", () => {
  const app = proApp();
  const a1 = sqShape(1, 0, 0, 60, 60);
  const bad = { id: 2, type: "text", x: 400, y: 0, w: 100, h: 40 };   // toEditablePath returns null
  app.state.shapes.push(a1, bad);
  const n = app.blendShapes([a1, bad]);
  a(n === 0, `expected the command to refuse, it made ${n} steps`);
  a(app.state.shapes.length === 2, "it changed the document on the way out");
  a(app.history === 0, "it pushed an undo step for work it didn't do");
  a(app.toasts.length === 1, "it refused silently");
});

t("one shape is not a blend", () => {
  const app = proApp();
  const a1 = sqShape(1, 0, 0, 60, 60);
  app.state.shapes.push(a1);
  a(app.blendShapes([a1]) === 0, "it blended a shape with itself");
  a(app.history === 0, "it pushed an undo step anyway");
});

t("a mirrored shape blends from the outline that's actually on screen", () => {
  // flipH/flipV are a render-time transform pL2W knows nothing about, so
  // without baking them in you blend from the UNMIRRORED shape.
  const app = proApp();
  const tri = pts => ({
    id: 1, type: "path", x: 0, y: 0, w: 100, h: 100, rot: 0, fill: "#000000",
    stroke: "none", strokeW: 0, opacity: 1, dash: "solid", subpaths: [{ closed: true, pts }],
  });
  const wedge = [{ x: 0, y: 0 }, { x: 0.2, y: 0 }, { x: 0.2, y: 1 }, { x: 0, y: 1 }];
  const plain = tri(wedge);                       // a bar down the LEFT edge
  const flipped = { ...tri(wedge), id: 2, x: 400, flipH: true };   // …down the RIGHT edge
  app.state.shapes.push(plain, flipped);
  app.blendOpts.steps = 1;
  app.blendShapes([plain, flipped]);
  const step = app.state.shapes.find(s => Array.isArray(s.blendOf));
  // Halfway between a left bar at x=0..20 and a right bar at x=480..500 is a
  // bar centred near x=250. If the flip were ignored the second bar would sit
  // at 400..420 and the midpoint near 210.
  const mid = step.x + step.w / 2;
  a(Math.abs(mid - 250) < 12, `the halfway bar is centred at ${mid.toFixed(1)}, expected ~250 — the flip was ignored`);
});

/* ---------- style interpolation ---------- */

const styleCtx = new Function([
  grab("blendStyle"), grab("blendPaint"), grab("lerpHex"),
  "return { blendStyle, blendPaint, lerpHex };",
].join("\n"))();

t("colours interpolate, and the ends are reproduced exactly", () => {
  const { lerpHex } = styleCtx;
  a(lerpHex("#000000", "#ffffff", 0.5) === "#808080", `got ${lerpHex("#000000", "#ffffff", 0.5)}`);
  a(lerpHex("#ff0000", "#00ff00", 0) === "#ff0000", "t=0 didn't reproduce the first colour");
  a(lerpHex("#ff0000", "#00ff00", 1) === "#00ff00", "t=1 didn't reproduce the second");
  a(lerpHex("#fff", "#000", 0.5) === "#808080", "three-digit hex wasn't expanded");
  a(lerpHex("url(#grad)", "#000", 0.5) === null, "a non-colour was parsed as one");
});

t("'none' is not a colour and is never interpolated toward", () => {
  const { blendPaint } = styleCtx;
  a(blendPaint("none", "none", 0.5) === "none", "two unfilled ends produced a fill");
  a(blendPaint("none", "#ff0000", 0.5) === "#ff0000", "an unfilled end should hand the other's colour over whole");
  a(blendPaint("#ff0000", "none", 0.5) === "#ff0000", "…in both directions");
  a(blendPaint("#000000", "#ffffff", 0.5) === "#808080", "two real colours stopped blending");
});

t("border width and opacity ramp, and the shadow is dropped", () => {
  const { blendStyle } = styleCtx;
  const A = { fill: "#000000", stroke: "#000000", strokeW: 0, opacity: 1, dash: "solid", shadow: true };
  const Bs = { fill: "#ffffff", stroke: "#ffffff", strokeW: 10, opacity: 0.5, dash: "dashed", shadow: true };
  const mid = blendStyle(A, Bs, 0.5);
  a(mid.strokeW === 5, `border width halfway was ${mid.strokeW}, expected 5`);
  a(Math.abs(mid.opacity - 0.75) < 1e-9, `opacity halfway was ${mid.opacity}`);
  a(mid.shadow === false, "the shadow filter was carried onto every step — it stacks and looks like mud");
  a(blendStyle(A, Bs, 0.2).dash === "solid" && blendStyle(A, Bs, 0.8).dash === "dashed",
    "dash is categorical and must snap, not interpolate");
});

/* ---------- the inlined copy ---------- */

t("flowcraft-pro.html's inlined FCBlend matches the module byte for byte", () => {
  const mod = readFileSync(new URL("../flowcraft-blend.js", import.meta.url), "utf8").replace(/\s+$/, "");
  const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
  a(pro.includes(mod), "flowcraft-pro.html has drifted — run: node tools/sync-inline.mjs");
});

/* ---------- how many steps a run gets ---------- */

const SC = (o, len) => proApp().blendStepCount(o, len);

t("a set number of steps ignores how long the run is", () => {
  for (const len of [10, 500, 40000])
    a(SC({ spacing:"steps", steps:7 }, len) === 7, `length ${len} changed a fixed count`);
  a(SC({ steps:7 }, 500) === 7, "spacing defaults to a fixed count");
});

t("distance spacing puts a step every `gap` px along the run", () => {
  /* n gaps between n+1 objects: the two ends are already there, so a run of
     length L wants L/gap - 1 shapes BETWEEN them. Off by one here puts a step
     exactly on top of the second end — invisible, un-clickable, and the same
     mistake FCBlend.steps was written to avoid. */
  a(SC({ spacing:"distance", gap:10 }, 100) === 9, `100px at 10px should be 9 steps, got ${SC({ spacing:"distance", gap:10 }, 100)}`);
  a(SC({ spacing:"distance", gap:25 }, 100) === 3, `100px at 25px should be 3 steps, got ${SC({ spacing:"distance", gap:25 }, 100)}`);
  // the resulting spacing really is the gap asked for
  for (const [len, gap] of [[600, 12], [300, 30], [1000, 8]]){
    const n = SC({ spacing:"distance", gap }, len);
    a(Math.abs(len/(n+1) - gap) < gap*0.12, `${len}px at ${gap}px gave ${n} steps, i.e. ${(len/(n+1)).toFixed(1)}px apart`);
  }
});

t("a longer run gets more steps, not bigger ones", () => {
  const o = { spacing:"distance", gap:20 };
  const a1 = SC(o, 200), a2 = SC(o, 400), a3 = SC(o, 800);
  a(a1 < a2 && a2 < a3, `not monotonic: ${a1}, ${a2}, ${a3}`);
  a(Math.abs(a2 - (2*a1 + 1)) <= 1, `doubling the run should roughly double the steps: ${a1} -> ${a2}`);
});

t("both rules stop at the engine's own ceiling", () => {
  /* FCBlend.steps clamps at 200 itself, so anything the panel allows above
     that would silently not be paid out — the number on screen has to be the
     number you get. */
  a(SC({ spacing:"steps", steps:99999 }, 100) === 200, "a fixed count ran past the engine's cap");
  a(SC({ spacing:"distance", gap:1 }, 1e6) === 200, "distance spacing ran past the engine's cap");
  a(/Math\.min\(200, Math\.round\(n \|\| 1\)\)/.test(readFileSync(new URL("../flowcraft-blend.js", import.meta.url), "utf8")),
    "the engine's own cap moved, so 200 here is now a guess");
});

t("degenerate runs still produce a blend rather than nothing", () => {
  for (const len of [0, -5, NaN, undefined, Infinity])
    a(SC({ spacing:"distance", gap:12 }, len) >= 1, `length ${len} produced no steps at all`);
  /* A nonsense gap must behave like no gap at all — the DEFAULT. Asserting
     only ">= 1" let a zero gap through: L/0 is Infinity, which clamps to the
     200 ceiling and is still a number greater than one. */
  const dflt = SC({ spacing:"distance" }, 600);
  a(SC({ spacing:"distance", gap:0 }, 600) === dflt, "a zero gap did not fall back to the default");
  a(SC({ spacing:"distance", gap:-4 }, 600) === dflt, "a negative gap did not fall back to the default");
  a(dflt < 200, `the default gap is producing the ceiling (${dflt}) — it is not being applied`);
  a(SC({ spacing:"steps", steps:0 }, 100) === 1, "zero steps should clamp to one, not vanish");
});

t("the distance is measured along the SPINE, not end to end", () => {
  /* The whole point. A run bent into a deep arc travels much further than the
     straight line between its ends, and spacing by the chord would spread the
     rungs of a curved ribbon far too widely. Read from the source because the
     value is computed inside blendShapes' pair loop. */
  const fn = grab("blendShapes");
  a(/travelLen = spineCur \? spineCur\.length/.test(fn),
    "a replaced spine no longer measures the path's own arc length");
  a(/spineProf\.length \/ spineProf\.chord/.test(fn),
    "a bent run measures its straight chord instead of the curve it follows");
  a(/blendStepCount\(o, travelLen\)/.test(fn), "the step count ignores the measured length");
  // and it is computed PER PAIR, so a chain of different-length runs is even
  a(fn.indexOf("const nSteps = blendStepCount") > fn.indexOf("for (const pair of"),
    "the step count is computed once for the whole chain, so a long run and a short one get the same number");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

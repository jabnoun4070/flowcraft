/* Corners that arc-length resampling straddled.
 *
 * Found while answering "why does the C tool behave differently on a blend
 * result": the blend result had 5-7 anchors where a triangle has 3, in pairs
 * and runs measured at 1.8-2.5px apart, with the actual vertex shaved off
 * between them. FCBlend resamples by arc length, so a true corner is almost
 * never a sample point; rdp at 0.35px then cannot drop either straddling
 * sample, because dropping one moves the outline by about a pixel.
 *
 * Cosmetic until a corner widget has to sit on a corner — there is no single
 * anchor there to sit on.
 *
 * The measurements are anchor COUNTS and vertex POSITIONS, plus a curve
 * control: the repair must not touch a densely sampled circle, which is the
 * way this could go wrong invisibly. */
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
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

let FN = null;
const merge = (...args) => {
  if (!FN) FN = new Function(grab("mergeStraddledCorners") + "; return mergeStraddledCorners;")();
  return FN(...args);
};
const len = (A, B) => Math.hypot(B[0] - A[0], B[1] - A[1]);
const closestPair = P => {
  let m = Infinity;
  for (let i = 0; i < P.length; i++) m = Math.min(m, len(P[i], P[(i + 1) % P.length]));
  return m;
};

/* A triangle whose corners have been straddled, exactly as resampling leaves
   them: the vertex itself is absent and two samples sit ~2px either side. */
function straddledTriangle(gap) {
  const V = [[0, 0], [400, 0], [200, 300]];
  const out = [];
  for (let i = 0; i < 3; i++) {
    const v = V[i], prev = V[(i + 2) % 3], next = V[(i + 1) % 3];
    const to = (from, d) => {
      const L = len(v, from) || 1;
      return [v[0] + (from[0] - v[0]) / L * d, v[1] + (from[1] - v[1]) / L * d];
    };
    out.push(to(prev, gap / 2), to(next, gap / 2));
  }
  return out;
}

t("a straddled triangle comes back with three anchors", () => {
  const got = merge(straddledTriangle(2), true);
  a(got.length === 3, `expected 3 anchors, got ${got.length}`);
});

t("...and they land on the real vertices, not between them", () => {
  /* The point of reconstructing rather than just deleting one of the pair:
     the corner had been rounded off, and averaging the pair would keep it
     rounded off. */
  const got = merge(straddledTriangle(2), true);
  for (const v of [[0, 0], [400, 0], [200, 300]]) {
    const near = Math.min(...got.map(g => len(g, v)));
    a(near < 0.5, `no anchor within 0.5px of vertex ${v} (closest ${near.toFixed(2)})`);
  }
});

t("a run of THREE straddling samples collapses too, not just a pair", () => {
  /* The first attempt only handled pairs and left 102-104 of a five-step blend
     untouched at 7 anchors, because one corner had three samples across it. */
  const P = straddledTriangle(2);
  P.splice(1, 0, [P[0][0] + 1, P[0][1] + 1]);       // a third sample at one corner
  const got = merge(P, true);
  a(got.length === 3, `expected 3 anchors, got ${got.length}`);
});

t("a densely sampled CIRCLE is left completely alone", () => {
  /* The control that matters. Every edge of a fine circle is short, so a naive
     "collapse short edges" would eat the whole shape or pull vertices onto
     far-off tangent intersections. Nothing here should move at all. */
  const C = Array.from({ length: 200 }, (_, i) => {
    const th = i / 200 * 2 * Math.PI;
    return [200 + 100 * Math.cos(th), 200 + 100 * Math.sin(th)];
  });
  a(closestPair(C) < 3.2, `fixture is wrong — its edges are ${closestPair(C).toFixed(2)}px, not short`);
  const got = merge(C, true);
  a(got.length === C.length, `the circle lost ${C.length - got.length} anchors`);
  for (let i = 0; i < C.length; i++)
    a(len(got[i], C[i]) < 1e-9, `anchor ${i} moved`);
});

t("a near-straight join is not collapsed to a distant intersection", () => {
  // Two almost-parallel long edges joined by a short one: the intersection is
  // far away, and moving a vertex there would visibly wreck the outline.
  const P = [[0, 0], [400, 0], [402, 0.5], [800, 1.5], [800, 400], [0, 400]];
  const got = merge(P, true);
  a(got.length === P.length, `a near-straight join was collapsed (${P.length} -> ${got.length})`);
});

t("an open path keeps its endpoints", () => {
  const P = [[0, 0], [200, 0], [202, 1], [400, 100]];
  const got = merge(P, false);
  a(len(got[0], [0, 0]) < 1e-9, "the first point moved");
  a(len(got[got.length - 1], [400, 100]) < 1e-9, "the last point moved");
});

t("a shape too small to reason about is returned untouched", () => {
  const tiny = [[0, 0], [1, 0], [1, 1]];
  a(merge(tiny, true) === tiny, "a 3-point ring was rewritten");
  a(merge([[0, 0], [1, 1]], true).length === 2, "a 2-point path was dropped");
});

t("it runs between rdp and fitHandles, on every ring", () => {
  /* Was pinned to `mergeStraddledCorners(simp0, closed)` exactly. N+68 passes
     the simplifier's tolerance through as a third argument — the threshold for
     "these samples straddle a corner" has to scale with how finely rdp ran, or
     an ordinary arc simplified at 0.05px reads as one long corner cluster. The
     assertion said the repair "isn't wired in" while it was wired in and doing
     more. Rule 40: derive the ORDER, do not pin the argument list.

     Rule 40 again in N+72, one word further left. The seam fix replaced the
     bare `rdp(` at the head of that line with `chainSimplify(`, and the
     assertion reported "the repair doesn't sit between simplification and
     handle fitting" while the repair had not moved at all — the SIMPLIFIER
     had. Anchor on `const simp0 = closed ?`, which is the landmark; what it
     calls is the thing under test, not part of the pin. */
  a(/const simp = mergeStraddledCorners\(simp0, closed[^)]*\);/.test(pro),
    "the repair isn't wired into ringsToPathShape");
  const simp0 = pro.indexOf("const simp0 = closed ?");
  const fit = pro.indexOf("FCBool.fitHandles(simp", simp0);
  const call = pro.indexOf("mergeStraddledCorners(simp0", simp0);
  a(simp0 > 0 && call > simp0 && fit > call,
    "the repair doesn't sit between simplification and handle fitting");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

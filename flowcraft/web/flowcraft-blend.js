/* ============================================================================
 * FlowCraft Blend — interpolate between two outlines.
 *
 * The interpolation itself is one line of arithmetic. THE CORRESPONDENCE IS
 * THE WHOLE JOB: two shapes almost never have the same number of anchors, and
 * pairing them badly makes the in-between steps fold through themselves. A
 * rect out of svgMarkupToSubpaths has four points; a flattened circle has two
 * hundred. Pair those by index and a whole quadrant of the circle collapses
 * onto one corner of the rect, and the mid-step is a bow tie.
 *
 * So, in order:
 *
 *   1. RESAMPLE BOTH BY ARC LENGTH to a common count. Even spacing by index is
 *      the classic mistake — index is a property of how the shape happened to
 *      be authored, arc length is a property of the outline.
 *   2. MATCH THE WINDING. If one ring runs clockwise and the other doesn't,
 *      every pair walks in opposite directions and the shape turns itself
 *      inside out halfway across. Compared by signed area.
 *   3. ROTATE THE START. Which point of B pairs with A[0] is a free choice of
 *      one integer, and it is the choice that decides whether the blend
 *      twists. Picked by minimising the TOTAL squared distance over the whole
 *      ring, on centroid-centred, RMS-normalised copies — so the decision is
 *      about shape, not about where the two shapes sit or how big they are.
 *
 * On (3): the obvious cheap heuristic is "start at the two anchors nearest
 * each other". That is a local decision made from one pair of points, and it
 * gets a square-into-a-square-turned-45° wrong — the nearest anchor pair sits
 * at a corner-to-edge-midpoint, which is exactly the half-step twist. The full
 * search is O(m²) with an early-out, runs ONCE per blend rather than once per
 * step, and at m≈200 costs a fraction of a millisecond.
 *
 * Everything here takes and returns WORLD-space point arrays ([[x,y],...]).
 * Path points in the app are stored normalised 0..1 against the shape box, so
 * interpolating them where they sit would skew any blend between two shapes of
 * different sizes — the caller converts, both ways.
 * ========================================================================== */
(function (root) {
  "use strict";

  /* ---------- measurement ---------- */

  function polyArea(P) {
    let a = 0;
    for (let i = 0, n = P.length; i < n; i++) {
      const q = P[(i + 1) % n];
      a += P[i][0] * q[1] - q[0] * P[i][1];
    }
    return a / 2;
  }

  function polyPerimeter(P, closed) {
    const n = P.length, segs = closed ? n : n - 1;
    let L = 0;
    for (let i = 0; i < segs; i++) {
      const q = P[(i + 1) % n];
      L += Math.hypot(q[0] - P[i][0], q[1] - P[i][1]);
    }
    return L;
  }

  /* ---------- resampling ---------- */

  /* m points spaced evenly along the outline BY ARC LENGTH.
     A closed ring gets m samples over [0, L) — the last one must not repeat
     the first, or the pairing gains a duplicate point that never moves.
     An open path gets m over [0, L] inclusive, because its two ends are real
     features that have to pair with the other path's ends. */
  function resample(P, m, closed) {
    const n = P.length;
    if (n < 2 || m < 2) return P.map(p => [p[0], p[1]]);
    const segs = closed ? n : n - 1;
    const cum = [0];
    for (let i = 0; i < segs; i++) {
      const q = P[(i + 1) % n];
      cum.push(cum[i] + Math.hypot(q[0] - P[i][0], q[1] - P[i][1]));
    }
    const L = cum[segs];
    if (!(L > 0)) return Array.from({ length: m }, () => [P[0][0], P[0][1]]);
    const div = closed ? m : m - 1;
    const out = [];
    let k = 0;
    for (let i = 0; i < m; i++) {
      const d = L * i / div;
      while (k < segs - 1 && cum[k + 1] < d) k++;
      const segL = cum[k + 1] - cum[k] || 1;
      const t = Math.min(1, Math.max(0, (d - cum[k]) / segL));
      const a = P[k], b = P[(k + 1) % n];
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return out;
  }

  /* Enough samples to carry the more detailed of the two outlines, scaled to
     how big it actually is on the canvas — a 20px dot and a 900px blob want
     very different counts. The result is simplified again by rdp on the way
     back into a shape, so being generous here costs nothing permanent. */
  function sampleCount(A, B, closed) {
    const L = Math.max(polyPerimeter(A, closed), polyPerimeter(B, closed));
    return Math.max(48, Math.min(400, Math.round(L / 4)));
  }

  /* ---------- correspondence ---------- */

  /* Centre on the centroid and scale to unit RMS radius. The offset search is
     already invariant to translation and to uniform scale (both drop out of
     the argmin), but doing it explicitly keeps the cost numbers comparable
     between pairs and stops a 900px shape's rounding error swamping a 20px
     one's. */
  function normalise(P) {
    const n = P.length;
    let cx = 0, cy = 0;
    for (const p of P) { cx += p[0]; cy += p[1]; }
    cx /= n; cy /= n;
    let r = 0;
    for (const p of P) r += (p[0] - cx) * (p[0] - cx) + (p[1] - cy) * (p[1] - cy);
    r = Math.sqrt(r / n) || 1;
    return P.map(p => [(p[0] - cx) / r, (p[1] - cy) / r]);
  }

  function pairCost(a, b, k) {
    const n = Math.min(a.length, b.length);
    let c = 0;
    for (let i = 0; i < n; i++) {
      const p = a[i], q = b[(i + k) % n];
      c += (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]);
    }
    return c;
  }

  /* Which index of B pairs with A[0]. Total squared distance over the whole
     ring — see the header for why the nearest-single-anchor shortcut is not
     good enough. */
  function bestOffset(A, B) {
    const n = Math.min(A.length, B.length);
    const a = normalise(A), b = normalise(B);
    let best = 0, bestCost = Infinity;
    for (let k = 0; k < n; k++) {
      let c = 0, bail = false;
      for (let i = 0; i < n; i++) {
        const p = a[i], q = b[(i + k) % n];
        c += (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]);
        if (c >= bestCost) { bail = true; break; }      // can't win — stop early
      }
      if (!bail && c < bestCost) { bestCost = c; best = k; }
    }
    return best;
  }

  function rotate(P, k) {
    const n = P.length, out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = P[(i + k) % n];
    return out;
  }
  const reverse = P => P.slice().reverse();

  /* Resample two outlines to a common count and put them in step. */
  function correspond(Ain, Bin, opts) {
    opts = opts || {};
    const closed = opts.closed !== false;
    const m = opts.samples || sampleCount(Ain, Bin, closed);
    let A = resample(Ain, m, closed);
    let B = resample(Bin, m, closed);
    if (closed) {
      const aA = polyArea(A), aB = polyArea(B);
      // Opposite winding means every pair walks the outline in a different
      // direction: the halfway shape is a bow tie, not a shape.
      if (aA !== 0 && aB !== 0 && Math.sign(aA) !== Math.sign(aB)) B = reverse(B);
      B = rotate(B, bestOffset(A, B));
    } else {
      // An open path has no winding to fix, but it may simply have been drawn
      // the other way round. Pairing start-to-end then drags every in-between
      // step through a crossing.
      const a = normalise(A);
      if (pairCost(a, normalise(reverse(B)), 0) < pairCost(a, normalise(B), 0)) B = reverse(B);
    }
    return { A, B, closed, samples: m };
  }

  /* ---------- subpath pairing ---------- */

  /* Which outline of a compound shape blends into which.
     Ordered by area, largest first, and paired off in that order — the body of
     an "O" should become the body of an "8", not one of its counters. When the
     counts differ the extras on the longer side all pair with the SMALLEST
     outline of the shorter side, so they shrink into it (or grow out of it)
     rather than being silently dropped. Nothing is ever discarded. */
  function polyCentroid(P) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < P.length; i++) {
      const q = P[(i + 1) % P.length];
      const f = P[i][0] * q[1] - q[0] * P[i][1];
      a += f; cx += (P[i][0] + q[0]) * f; cy += (P[i][1] + q[1]) * f;
    }
    if (Math.abs(a) < 1e-9) {                      // degenerate: fall back to the mean
      let mx = 0, my = 0;
      for (const p of P) { mx += p[0]; my += p[1]; }
      return [mx / P.length, my / P.length];
    }
    return [cx / (3 * a), cy / (3 * a)];
  }

  /* Which outline of a compound shape blends into which.
   *
   * Matched by WHERE each outline sits, not by how big it is. Area rank alone
   * works for a two-ring "O" and falls apart the moment a shape has many
   * outlines: blending two lines of outlined text, the counter of an 'a' has
   * roughly the same area as the dot of an 'i', so the two shapes rank them
   * differently and letters morph into each other's parts. Position is stable —
   * an 'm' is in the same place in both.
   *
   * Each side is normalised to its own bounding box first, so a difference in
   * size or position between the two shapes doesn't swamp the comparison; area
   * stays in the cost as a secondary term, which is what separates a counter
   * from the letter it sits inside (their centroids nearly coincide).
   *
   * Greedy lowest-cost matching rather than a full assignment solve: at the ring
   * counts real artwork produces the two agree, and greedy is O(n² log n) with
   * no risk of pathological runtime on a blend of two paragraphs.
   */
  function pairPolys(A, B) {
    if (!A.length || !B.length) return [];
    const prep = L => {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const p of L) for (const q of p.pts) {
        x1 = Math.min(x1, q[0]); y1 = Math.min(y1, q[1]);
        x2 = Math.max(x2, q[0]); y2 = Math.max(y2, q[1]);
      }
      const w = Math.max(1e-6, x2 - x1), h = Math.max(1e-6, y2 - y1);
      const areas = L.map(p => Math.abs(polyArea(p.pts)));
      const maxA = Math.max(1e-9, ...areas);
      return L.map((p, i) => {
        const c = polyCentroid(p.pts);
        return { p, cx: (c[0] - x1) / w, cy: (c[1] - y1) / h, a: areas[i] / maxA };
      });
    };
    const a = prep(A), b = prep(B);
    const cost = (u, v) =>
      (u.cx - v.cx) * (u.cx - v.cx) + (u.cy - v.cy) * (u.cy - v.cy) + 0.25 * (u.a - v.a) * (u.a - v.a);

    const cands = [];
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) cands.push([cost(a[i], b[j]), i, j]);
    cands.sort((p, q) => p[0] - q[0]);
    const usedA = new Set(), usedB = new Set(), out = [];
    for (const [, i, j] of cands) {
      if (usedA.has(i) || usedB.has(j)) continue;
      usedA.add(i); usedB.add(j);
      out.push({ a: a[i].p, b: b[j].p });
    }
    // Nothing is ever dropped: an unmatched outline on the longer side pairs
    // with its closest partner on the other, so it shrinks into or grows out of
    // whatever it is nearest rather than vanishing.
    const nearest = (u, L) => {
      let best = 0, bc = Infinity;
      for (let k = 0; k < L.length; k++) { const c = cost(u, L[k]); if (c < bc) { bc = c; best = k; } }
      return L[best].p;
    };
    for (let i = 0; i < a.length; i++) if (!usedA.has(i)) out.push({ a: a[i].p, b: nearest(a[i], b) });
    for (let j = 0; j < b.length; j++) if (!usedB.has(j)) out.push({ a: nearest(b[j], a), b: b[j].p });
    return out;
  }

  /* ---------- the blend ---------- */

  /* Correspondence is computed ONCE for the whole blend, not once per step.
     Two reasons, and the second is the one that bites: the offset search is
     O(m²), and — much worse — re-running it per step could pick a DIFFERENT
     offset for two adjacent steps, which shows up as a kink partway along a
     blend that should be smooth. */
  function prepare(A, B, opts) {
    return pairPolys(A, B).map(({ a, b }) => {
      // Blending an open path into a closed one has no honest answer, so pick
      // the predictable one: the result is closed unless BOTH sides are open.
      const closed = !!(a.closed || b.closed);
      const c = correspond(a.pts, b.pts, { closed, samples: opts && opts.samples });
      return { closed, A: c.A, B: c.B };
    });
  }

  function lerpPoly(A, B, t) {
    const n = Math.min(A.length, B.length), out = new Array(n);
    for (let i = 0; i < n; i++)
      out[i] = [A[i][0] + (B[i][0] - A[i][0]) * t, A[i][1] + (B[i][1] - A[i][1]) * t];
    return out;
  }

  function stepAt(prepared, t) {
    return prepared.map(p => ({ closed: p.closed, pts: lerpPoly(p.A, p.B, t) }));
  }

  const EASES = {
    linear: t => t,
    in:     t => t * t,
    out:    t => 1 - (1 - t) * (1 - t),
    inout:  t => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)),
  };
  function ease(t, mode) {
    const f = EASES[mode] || EASES.linear;
    return f(Math.max(0, Math.min(1, t)));
  }

  /* Every in-between step, in order. n steps sit STRICTLY between the two
     ends: step i is at i/(n+1), so 3 steps land on 1/4, 2/4, 3/4 and neither
     end is duplicated. Dividing by n instead would stamp a copy exactly on top
     of the second shape — invisible, un-clickable, and one more object in the
     layer list than anyone asked for. That is the same off-by-one the radial
     repeat's placements were written to avoid, in a different disguise. */
  function steps(A, B, n, opts) {
    n = Math.max(1, Math.min(200, Math.round(n || 1)));
    const prepared = prepare(A, B, opts);
    const mode = (opts && opts.ease) || "linear";
    const out = [];
    for (let i = 1; i <= n; i++) {
      const raw = i / (n + 1), eased = ease(raw, mode);
      out.push({ t: raw, eased, polys: stepAt(prepared, eased) });
    }
    return out;
  }

  /* ---------- spine (blend along a path) ----------
   *
   * Spec item 7: position the steps along the arc length C(t) of an attached
   * path instead of along the straight line, and optionally turn each step to
   * the tangent.
   *
   * The whole difficulty is that the drawn path has no reason to start or end
   * anywhere near the two shapes being blended. Three readings were available:
   *
   *   (a) Place step centroids ABSOLUTELY on the path. Simple, and correct
   *       only if the user drew the path exactly between the two shapes; drawn
   *       anywhere else the steps fly off and leave the ends behind.
   *   (b) Move the ENDS onto the path too, which is what Illustrator's Replace
   *       Spine does. Faithful, but this blend has never moved the user's own
   *       shapes and starting now is a much bigger decision than this one.
   *   (c) Take the path's DEVIATION FROM ITS OWN CHORD and apply it to the run.
   *
   * (c) is what this does. The path is read as a shape rather than as a
   * position: how far it bows away from the straight line between its own two
   * ends, at each fraction of its arc length. That bow is then mapped onto the
   * run between the two blended shapes by the similarity that carries the
   * path's chord onto the run's chord.
   *
   * It buys two properties worth the indirection. The path can be drawn
   * ANYWHERE on the canvas at ANY size and still mean the same curve. And a
   * STRAIGHT path deviates from its own chord by exactly zero at every t, so
   * turning the spine on with a straight line reproduces the old behaviour
   * exactly rather than approximately — which is what makes it safe to layer
   * over a feature people already use.
   *
   * Returned in CHORD-NORMALISED coordinates — chord along +x, lengths divided
   * by the chord — so nothing here needs to know where the run is or how long
   * it is. The caller scales by the run's length and turns by its angle.
   */
  const wrap = r => {
    const x = (r + Math.PI) % (2 * Math.PI);
    return (x < 0 ? x + 2 * Math.PI : x) - Math.PI;
  };

  /* The path sampled by ARC LENGTH, in world coordinates. Unlike
     `spineProfile` this needs no chord, so a CLOSED loop is a perfectly good
     input — which is what makes "move the ends onto the path" able to do what
     the chord model could not.

     `rot` is still relative: measured against the chord when there is one, and
     against the path's own starting tangent when there is not, so a straight
     path asks for no turn either way. */
  function spineCurve(P) {
    const n = P && P.length;
    if (!n || n < 2) return null;
    const cum = [0];
    for (let i = 1; i < n; i++)
      cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const L = cum[n - 1];
    if (!(L > 0)) return null;
    const ptAt = d => {
      let i = 1;
      while (i < n - 1 && cum[i] < d) i++;
      const seg = cum[i] - cum[i - 1];
      const f = seg > 0 ? (d - cum[i - 1]) / seg : 0;
      return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f,
              P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f];
    };
    /* The tangent is a CENTRAL DIFFERENCE over a short window of arc length,
       not the direction of whichever segment the sample lands in. A
       per-segment tangent is piecewise CONSTANT: it holds still across a
       segment and then jumps by that segment's full turn at the boundary, so
       `orientToPath` would snap the steps between a fixed set of angles
       decided by how finely the path was flattened — and the same curve
       flattened at two densities would orient differently. The window is a
       fraction of the path's own length, so it scales with the path. */
    const h = L * 0.01;
    const tangent = d => {
      const b = ptAt(Math.max(0, d - h)), f = ptAt(Math.min(L, d + h));
      return Math.atan2(f[1] - b[1], f[0] - b[0]);
    };
    const sx = P[0][0], sy = P[0][1];
    const cdx = P[n - 1][0] - sx, cdy = P[n - 1][1] - sy;
    const clen = Math.hypot(cdx, cdy);
    const ref = clen > 0 ? Math.atan2(cdy, cdx) : tangent(0);
    return {
      length: L, chord: clen, chordAngle: clen > 0 ? Math.atan2(cdy, cdx) : null,
      closedish: !(clen > 0),
      at(t) {
        const d = Math.max(0, Math.min(1, t)) * L;
        const p = ptAt(d);
        /* Wrapped into (-π, π]. `atan2` and the reference angle wrap
           independently, so the raw difference for a given curve can come out
           2π apart depending only on how the path happens to be turned on the
           canvas. It makes no visual difference — the caller feeds it to
           cos/sin — but it would make "the same curve gives the same profile"
           false, and a property only true modulo 2π is one nothing downstream
           can lean on. */
        return { x: p[0], y: p[1], rot: wrap(tangent(d) - ref) };
      },
    };
  }

  function spineProfile(P) {
    const c = spineCurve(P);
    /* A CLOSED path — or one that merely returns to where it started — has a
       chord of zero length, and every reading in this model divides by it.
       `spineCurve` above is the way through for callers that are willing to
       MOVE the two ends onto the path; this one is not, so it declines. */
    if (!c || c.closedish) return null;
    const sx = P[0][0], sy = P[0][1];
    const cdx = P[P.length - 1][0] - sx, cdy = P[P.length - 1][1] - sy;
    const clen = c.chord, ca = c.chordAngle;
    const cos = Math.cos(-ca), sin = Math.sin(-ca);
    return {
      length: c.length,
      chord: clen,
      chordAngle: ca,
      at(t) {
        const tt = Math.max(0, Math.min(1, t));
        const p = c.at(tt);
        // Where the chord would have been at the same fraction.
        const bx = p.x - (sx + cdx * tt), by = p.y - (sy + cdy * tt);
        return {
          u: (bx * cos - by * sin) / clen,      // along the chord
          v: (bx * sin + by * cos) / clen,      // across it
          rot: p.rot,
        };
      },
    };
  }
  root.FCBlend = {
    polyArea, polyPerimeter, resample, sampleCount, normalise, bestOffset,
    correspond, pairPolys, polyCentroid, prepare, stepAt, lerpPoly, ease, steps,
    spineProfile, spineCurve,
  };
})(typeof window !== "undefined" ? window : globalThis);

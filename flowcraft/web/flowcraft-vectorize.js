/* ============================================================================
 * FlowCraft Vectorize — a zero-dependency raster → vector tracer.
 *
 * Pipeline: quantize colours → per-colour binary mask → marching-squares
 * contour extraction → Ramer–Douglas–Peucker simplify → optional Bézier
 * smoothing → SVG paths (or editable subpaths in FlowCraft's 0..1 format).
 *
 * Pure functions operate on {data:Uint8ClampedArray, width, height} so they can
 * be unit-tested without a <canvas>. FCVectorize.trace() is the entry point.
 * ==========================================================================*/
(function (root) {
  "use strict";

  // ---- colour quantization (k-means over sampled pixels) -----------------
  /* Luma-weighted, because a difference in green reads far more strongly than
     the same difference in blue. Cheap enough to run on every pair of
     centroids, which Lab would not be without a conversion pass. */
  function paletteDist(a, b){
    return Math.sqrt(0.30 * (a[0]-b[0])**2 + 0.59 * (a[1]-b[1])**2 + 0.11 * (a[2]-b[2])**2);
  }
  /* Repeatedly fold the closest pair together until nothing is closer than
     `below`. Closest-pair-first rather than one sweep: a single pass merges
     whatever it meets first and the result depends on centroid order, which
     would make the palette depend on where the scan happened to start. */
  const PALETTE_MERGE_BELOW = 12;
  function mergePalette(cents, samples, below){
    below = below == null ? PALETTE_MERGE_BELOW : below;
    if (below <= 0 || cents.length < 2) return cents.map(c => c.slice());
    // population of each centroid, so a merge is weighted by what it stands for
    const pop = cents.map(() => 0);
    for (const p of samples || []){
      let bi = 0, bd = Infinity;
      for (let c = 0; c < cents.length; c++){ const d = sq(p, cents[c]); if (d < bd){ bd = d; bi = c; } }
      pop[bi]++;
    }
    let out = cents.map(c => c.slice()), w = pop.slice();
    while (out.length > 2){
      let bi = -1, bj = -1, bd = Infinity;
      for (let i = 0; i < out.length; i++)
        for (let j = i + 1; j < out.length; j++){
          const d = paletteDist(out[i], out[j]);
          if (d < bd){ bd = d; bi = i; bj = j; }
        }
      if (bd >= below) break;
      const wi = w[bi] || 1, wj = w[bj] || 1, tot = wi + wj;
      out[bi] = [0,1,2].map(n => (out[bi][n] * wi + out[bj][n] * wj) / tot);
      w[bi] = tot;
      out.splice(bj, 1); w.splice(bj, 1);
    }
    return out;
  }

  /* opts: { mergeBelow } — 0 turns merging off and restores the raw k-means
     palette, which is what the tests use to compare the two. */
  function quantize(img, k, sampleStep, opts) {
    const opts_mergeBelow = (opts && opts.mergeBelow != null) ? opts.mergeBelow : undefined;
    const { data, width, height } = img;
    k = Math.max(2, Math.min(64, k | 0));
    const step = Math.max(1, sampleStep || Math.round(Math.sqrt((width * height) / 4000)) || 1);
    // gather opaque samples
    const samples = [];
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4;
        if (data[i + 3] < 128) continue;           // skip transparent
        samples.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
    if (!samples.length) return { palette: [[0, 0, 0]], indices: new Int16Array(width * height).fill(-1) };
    // init centroids: pick spread-out samples
    const cents = [];
    cents.push(samples[0].slice());
    while (cents.length < k) {
      let best = null, bestD = -1;
      for (let s = 0; s < samples.length; s += Math.max(1, (samples.length / 512) | 0)) {
        const p = samples[s];
        let dmin = Infinity;
        for (const c of cents) { const d = sq(p, c); if (d < dmin) dmin = d; }
        if (dmin > bestD) { bestD = dmin; best = p; }
      }
      if (!best || bestD <= 0) break;
      cents.push(best.slice());
    }
    // Lloyd iterations
    for (let iter = 0; iter < 8; iter++) {
      const sum = cents.map(() => [0, 0, 0, 0]);
      for (const p of samples) {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < cents.length; c++) { const d = sq(p, cents[c]); if (d < bd) { bd = d; bi = c; } }
        const a = sum[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
      }
      let moved = false;
      for (let c = 0; c < cents.length; c++) {
        if (!sum[c][3]) continue;
        const nx = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
        if (sq(nx, cents[c]) > 1) moved = true;
        cents[c] = nx;
      }
      if (!moved) break;
    }
    /* Merge centroids the eye would call the same colour.

       Measured, not assumed: on shaded artwork the closest pair of centroids
       sits at 1.4–5.0 (luma-weighted) and on genuinely multi-coloured art at
       38.9. The two populations are nowhere near each other, so the threshold
       goes in the gap.

       This is the fix for "asking for more colours makes it uglier". Extra
       centroids on a smooth gradient do not find new colours — there are none
       to find — they slice the gradient into near-identical bands, and every
       band becomes its own layer of paths. Numerically that lowers the mean
       error, which is why it survived: the metric improves while the picture
       gets worse. Merging spends the budget only where the eye can spend it.

       Weighted by population so a merged centroid lands on the colour that
       most of those pixels actually were, not halfway between a big region and
       a stray one. */
    const merged = mergePalette(cents, samples, opts_mergeBelow);
    const palette = merged.map(c => [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])]);
    // map every pixel to nearest centroid (or -1 if transparent)
    const indices = new Int16Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (data[i + 3] < 128) { indices[y * width + x] = -1; continue; }
        const p = [data[i], data[i + 1], data[i + 2]];
        let bi = 0, bd = Infinity;
        for (let c = 0; c < palette.length; c++) { const d = sq(p, palette[c]); if (d < bd) { bd = d; bi = c; } }
        indices[y * width + x] = bi;
      }
    }
    return { palette, indices };
  }

  /* ---- Anti-aliasing fringes: measured, and NOT removable this way --------

     Reported as "orange fringing on the edges". A pass that dropped whole
     palette levels by boundary fraction lived here from N+34 and was removed
     in N+35, measured on four real sources at the size the dialog actually
     traces at (maxDim 1000). Keep the finding; do not rebuild the pass.

     The idea was that a real colour has an interior and a fringe is ALL
     boundary, so the fraction of a level's pixels touching another level
     separates them. It does not, because three things share that signature:

       - an anti-aliasing blend, which is what the rule was after;
       - a BEVEL or emboss highlight, which is real design content;
       - any thin real object — a keyline, a hairline stroke, a chair leg.

     All three are one pixel wide and therefore all boundary. Measured on the
     letterpress logo at k=8, the rule dropped 5 of 7 levels, and 4 of those
     were the highlight along the display type, not blends: the mean offset
     from those pixels to the nearest ink pixel is (-0.02,-1.15), (0.00,-0.87),
     (-0.04,-0.68) and (-0.02,-1.27) — consistently ABOVE the ink. A symmetric
     anti-alias halo gives (0,0); only one level, at (-0.01,-0.19), was one.
     A bevel scores boundary fraction 1.000 with a median run of 1, which is
     the strongest possible fringe score, from content that must be kept.

     On a beach photograph at k=24 it dropped 5 levels covering 2.04% of the
     picture — under the 6% brake, so nothing stood it down — and ate the
     wooden chair frames.

     And on the penguin the whole thing was moot: no level anywhere near the
     cutoff at any k (max boundary fraction 0.297 at k=8, 0.326 at k=12, 0.721
     at k=24). Rendering the quantised raster AND rasterising the traced paths
     showed no fringing in either. The earlier numbers claiming otherwise came
     from a screenshot of the tool's own preview — a trace of a trace — and are
     retracted; see HANDOFF N+34.

     If this is picked up again it needs a signal that distinguishes a blend
     from a thin real region, which boundary fraction and run length do not:
     a blend's colour is a MIXTURE of the two levels it lies between, and a
     bevel's is not. That is a different measurement, not a different
     threshold. */
  function sq(a, b) { const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2]; return dr * dr + dg * dg + db * db; }

  // ---- marching squares: all closed contours of a binary mask ------------
  // mask: Uint8Array of W*H (1 = inside). Returns array of loops; each loop is
  // an array of [x,y] points on the pixel grid (0..W, 0..H), closed.
  function contours(mask, W, H) {
    const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : mask[y * W + x];
    // segments per cell corner grid; vertices sit on cell edges (half-coords).
    // We collect directed edges then stitch into loops by endpoint key.
    const edges = new Map();           // key "x,y" -> list of next "x,y"
    const key = (x, y) => x + "," + y;
    const addSeg = (ax, ay, bx, by) => {
      const ka = key(ax, ay);
      if (!edges.has(ka)) edges.set(ka, []);
      edges.get(ka).push([bx, by]);
    };
    // iterate the (W+1)x(H+1) corner lattice; each cell's 4 corners are pixels
    for (let y = -1; y < H; y++) {
      for (let x = -1; x < W; x++) {
        const tl = at(x, y), tr = at(x + 1, y), bl = at(x, y + 1), br = at(x + 1, y + 1);
        const c = (tl << 3) | (tr << 2) | (br << 1) | bl;
        // edge midpoints (in grid coords, cell spans (x+0.5)..(x+1.5))
        const N = [x + 1, y + 0.5], E = [x + 1.5, y + 1], S = [x + 1, y + 1.5], Wm = [x + 0.5, y + 1];
        // directed so inside stays on the right → consistent winding
        const link = (p, q) => addSeg(p[0], p[1], q[0], q[1]);
        switch (c) {
          case 1: link(Wm, S); break;
          case 2: link(S, E); break;
          case 3: link(Wm, E); break;
          case 4: link(E, N); break;
          /* Ambiguous: the two inside corners sit diagonally opposite and
             four corner samples cannot say which pairing is meant. Both cases
             here take the same reading — cut each OUTSIDE corner off
             separately, leaving the inside joined through the middle — so they
             stay consistent with each other.

             What is not optional is the DIRECTION. Every other case above puts
             the inside on the right of the segment, and `S, E` put it on the
             left: the S-E chord cuts off the bottom-right corner, which here is
             outside, so the inside has to be on the far side of it and the
             segment has to run E to S.

             One reversed segment is not a cosmetic error. It makes this cell
             emit an edge against the winding, the directed graph stops being a
             union of cycles, and the stitcher below walks into a vertex with no
             exit and returns an OPEN polyline. Nothing downstream notices — a
             fill closes it with a straight chord from its last point to its
             first, slicing a wedge across the artwork. Measured on a traced
             logo before this was fixed: 30 open contours in one layer, the
             longest chord 199px across a 340px image, and a layer covering 60%
             of the pixels it was traced from.

             Case 10 was already right and is deliberately left alone; it is the
             same reading with the other diagonal. */
          case 5: link(Wm, N); link(E, S); break;   // ambiguous — see above
          case 6: link(S, N); break;
          case 7: link(Wm, N); break;
          case 8: link(N, Wm); break;
          case 9: link(N, S); break;
          case 10: link(N, E); link(S, Wm); break;   // ambiguous
          case 11: link(N, E); break;
          case 12: link(E, Wm); break;
          case 13: link(E, S); break;
          case 14: link(S, Wm); break;
        }
      }
    }
    // stitch directed edges into loops
    const loops = [];
    for (const [start, outs] of edges) {
      while (outs.length) {
        const loop = [];
        let cur = start, nxt = outs.pop();
        const [sx, sy] = start.split(",").map(Number);
        loop.push([sx, sy]);
        let guard = 0;
        while (nxt && guard++ < 1e6) {
          loop.push([nxt[0], nxt[1]]);
          const nk = key(nxt[0], nxt[1]);
          const list = edges.get(nk);
          if (!list || !list.length) break;
          const step = list.pop();
          if (nk === start) { break; }
          nxt = step;
        }
        if (loop.length >= 4) loops.push(loop);
      }
    }
    return loops;
  }

  // ---- Ramer–Douglas–Peucker simplification ------------------------------
  function rdp(pts, eps) {
    if (pts.length < 3) return pts.slice();
    const keep = new Array(pts.length).fill(false);
    keep[0] = keep[pts.length - 1] = true;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let dmax = 0, idx = -1;
      for (let i = a + 1; i < b; i++) {
        const d = segDist(pts[i], pts[a], pts[b]);
        if (d > dmax) { dmax = d; idx = i; }
      }
      if (dmax > eps && idx > -1) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
    }
    const out = [];
    for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
    return out;
  }
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }

  /* ==========================================================================
   * CURVE FITTING — a Schneider-style fitter, and why it exists.
   *
   * The old smooth route is `rdp` then `catmullRomToBezier`. Each step is
   * defensible and the pair is not: RDP discards every point a straight line
   * can span, and Catmull-Rom then sizes each handle from the distance
   * between the NEIGHBOURING anchors — which RDP has just made large. A 4px
   * bar 220px long gets a handle 36px long on the corner at its end, and the
   * curve bulges that far off the pixels. Measured on a bare 4px bar: 0 wrong
   * pixels at eps 0.4, 108 at eps 0.5, where RDP drops the last intermediate
   * point off the short edge.
   *
   * This fits cubics to the ORIGINAL contour points under an error bound, so
   * a node lands where the curve needs one rather than where RDP left one:
   *   - corners are located by RDP, which places a vertex EXACTLY on a
   *     polygon corner where a window average over a marching-squares
   *     staircase cannot;
   *   - a run between two corners that is straight within tolerance is
   *     emitted as a LINE, not a bowed cubic — without this the fitter loses
   *     to the old route on angular artwork, measured;
   *   - anything else is least-squares fitted with fixed end tangents,
   *     reparameterised by Newton, and split at the worst point if it is
   *     still over tolerance.
   *
   * Measured at EQUAL NODE COUNT against the old route with corner detection
   * switched on (which is the fair comparison, not against the shipping
   * default): 1.06-2.62x fewer wrong pixels on a logo, 1.04-3.22x on a smooth
   * blob, 1.08-2.12x on rectangles and a star.
   * ======================================================================== */

  /* The sharpest turn still treated as smooth when no caller states one,
     measured over FIT_CORNER_ARC below rather than between adjacent points.
     60 degrees is where the rule SEPARATES rather than where it scored best:
     a blob with no corners reads 0 and a five-pointed star reads exactly 10,
     and that holds at every arc length tried from 3 to 12 mask pixels. */
  var FIT_CORNER_COS = Math.cos(60 * Math.PI / 180);

  /* RDP again, returning the INDICES it kept rather than the points. Corner
     detection needs to map back onto the original contour, and `rdp` above is
     left exactly as it was — it is still the whole of the unsmoothed route,
     which is pixel-exact and confirmed in a browser. */
  function rdpKeepIdx(pts, eps) {
    const n = pts.length;
    if (n < 3) return pts.map((_, i) => i);
    const keep = new Array(n).fill(false);
    keep[0] = keep[n - 1] = true;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let dmax = 0, idx = -1;
      for (let i = a + 1; i < b; i++) {
        const d = segDist(pts[i], pts[a], pts[b]);
        if (d > dmax) { dmax = d; idx = i; }
      }
      if (dmax > eps && idx > -1) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
    return out;
  }

  function fitSub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
  function fitAdd(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
  function fitMul(a, s) { return [a[0] * s, a[1] * s]; }
  function fitDot(a, b) { return a[0] * b[0] + a[1] * b[1]; }
  function fitLen(a) { return Math.hypot(a[0], a[1]); }
  function fitNorm(a) { const l = fitLen(a); return l < 1e-12 ? [0, 0] : [a[0] / l, a[1] / l]; }
  function fitBez(C, t) {
    const u = 1 - t;
    return [u * u * u * C[0][0] + 3 * u * u * t * C[1][0] + 3 * u * t * t * C[2][0] + t * t * t * C[3][0],
            u * u * u * C[0][1] + 3 * u * u * t * C[1][1] + 3 * u * t * t * C[2][1] + t * t * t * C[3][1]];
  }
  function fitBezD(C, t) {
    const u = 1 - t;
    return [3 * u * u * (C[1][0] - C[0][0]) + 6 * u * t * (C[2][0] - C[1][0]) + 3 * t * t * (C[3][0] - C[2][0]),
            3 * u * u * (C[1][1] - C[0][1]) + 6 * u * t * (C[2][1] - C[1][1]) + 3 * t * t * (C[3][1] - C[2][1])];
  }
  function fitBezDD(C, t) {
    const u = 1 - t;
    return [6 * u * (C[2][0] - 2 * C[1][0] + C[0][0]) + 6 * t * (C[3][0] - 2 * C[2][0] + C[1][0]),
            6 * u * (C[2][1] - 2 * C[1][1] + C[0][1]) + 6 * t * (C[3][1] - 2 * C[2][1] + C[1][1])];
  }
  function fitChordParams(pts) {
    const u = [0];
    for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + fitLen(fitSub(pts[i], pts[i - 1])));
    const total = u[u.length - 1] || 1;
    for (let i = 0; i < u.length; i++) u[i] /= total;
    return u;
  }
  /* Least squares for the two handle LENGTHS, with both tangent directions
     held fixed. Solving for the handles as free 2-D points instead would let
     a curve satisfy the error bound while leaving the join at a corner
     tangent-discontinuous in the wrong direction. */
  function fitOneCubic(pts, u, t1, t2) {
    const n = pts.length, p0 = pts[0], p3 = pts[n - 1];
    let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    for (let i = 0; i < n; i++) {
      const t = u[i], v = 1 - t;
      const b0 = v * v * v, b1 = 3 * v * v * t, b2 = 3 * v * t * t, b3 = t * t * t;
      const a1 = fitMul(t1, b1), a2 = fitMul(t2, b2);
      c00 += fitDot(a1, a1); c01 += fitDot(a1, a2); c11 += fitDot(a2, a2);
      const tmp = fitSub(pts[i], fitAdd(fitMul(p0, b0 + b1), fitMul(p3, b2 + b3)));
      x0 += fitDot(a1, tmp); x1 += fitDot(a2, tmp);
    }
    const det = c00 * c11 - c01 * c01;
    let a = 0, b = 0;
    if (Math.abs(det) > 1e-12) { a = (x0 * c11 - x1 * c01) / det; b = (c00 * x1 - c01 * x0) / det; }
    const chord = fitLen(fitSub(p3, p0));
    /* A negative length folds the handle back through its own anchor and a
       huge one throws it off the artwork; both are the solve failing rather
       than a curve worth drawing. Chord/3 is the circle's own answer. */
    if (!(a > 1e-6) || !(b > 1e-6) || a > chord * 3 || b > chord * 3) a = b = chord / 3;
    return [p0, fitAdd(p0, fitMul(t1, a)), fitAdd(p3, fitMul(t2, b)), p3];
  }
  function fitMaxErr(pts, u, C) {
    let err = 0, at = Math.floor(pts.length / 2);
    for (let i = 1; i < pts.length - 1; i++) {
      const d = fitLen(fitSub(fitBez(C, u[i]), pts[i]));
      if (d > err) { err = d; at = i; }
    }
    return { err, at };
  }
  function fitReparam(pts, u, C) {
    const out = u.slice();
    for (let i = 1; i < pts.length - 1; i++) {
      const t = u[i], p = fitBez(C, t), d1 = fitBezD(C, t), d2 = fitBezDD(C, t);
      const diff = fitSub(p, pts[i]);
      const den = fitDot(d1, d1) + fitDot(diff, d2);
      if (Math.abs(den) < 1e-12) continue;
      const nt = t - fitDot(diff, d1) / den;
      if (nt > out[i - 1] + 1e-6 && nt < 1) out[i] = nt;
    }
    return out;
  }
  /* Is every interior point within `tol` of the chord? */
  function fitIsStraight(run, tol) {
    const a = run[0], b = run[run.length - 1];
    for (let i = 1; i < run.length - 1; i++) if (segDist(run[i], a, b) > tol) return false;
    return true;
  }
  function fitRunCubics(pts, t1, t2, tol, depth) {
    const n = pts.length;
    if (n < 2) return [];
    if (n === 2) {
      const h = fitLen(fitSub(pts[1], pts[0])) / 3;
      return [[pts[0], fitAdd(pts[0], fitMul(t1, h)), fitAdd(pts[1], fitMul(t2, h)), pts[1]]];
    }
    let u = fitChordParams(pts);
    let C = fitOneCubic(pts, u, t1, t2);
    let m = fitMaxErr(pts, u, C);
    if (m.err <= tol) return [C];
    /* Reparameterising is what buys the node count back — without it the
       fitter splits on a curve that one cubic could have held. Four passes,
       and only when the fit is already close; past that it stops moving. */
    if (m.err <= tol * 4) {
      for (let k = 0; k < 4; k++) {
        u = fitReparam(pts, u, C);
        C = fitOneCubic(pts, u, t1, t2);
        m = fitMaxErr(pts, u, C);
        if (m.err <= tol) return [C];
      }
    }
    /* The recursion is bounded by the run LENGTH, not by a fixed depth. Each
       split strictly shortens both halves and a run of two points always
       terminates, so this cannot run away — but a fixed cap CAN be reached,
       and was: when the worst point sits near a run's end every split peels
       off a single point, the recursion goes linear, and a cap of 24 returned
       a curve 59px off a 0.65px bound on the logo's arc. A fitter that
       silently abandons its own bound is worse than no fitter, because the
       bound is the only thing it offers over RDP. */
    if (depth > pts.length + 8) return [C];
    let at = m.at;
    if (at <= 0) at = 1;
    if (at >= n - 1) at = n - 2;
    const tc = fitNorm(fitSub(pts[at + 1], pts[at - 1]));
    return fitRunCubics(pts.slice(0, at + 1), t1, fitMul(tc, -1), tol, depth + 1)
      .concat(fitRunCubics(pts.slice(at), tc, t2, tol, depth + 1));
  }
  /* WHERE a corner is and WHETHER it is one are two different questions, and
     one measure cannot answer both. Measured, on a blob with no corner at all
     and a five-pointed star with ten:
       - turn measured between adjacent RDP vertices: the blob scores 39
         corners at eps 0.65 and MORE as the tolerance coarsens (7, 11, 12,
         15), because a coarsely sampled smooth curve turns hard at every
         vertex. No threshold separates it from the star. That rule was tried
         and dropped rather than tuned.
       - turn measured over a fixed ARC LENGTH of the ORIGINAL contour: the
         blob scores 0 and the star exactly 10.
     So RDP places the candidate — it puts a vertex exactly on a polygon
     corner, which a sliding window over a marching-squares staircase cannot —
     and the arc-length turn decides. The placement tolerance is floored at
     one mask pixel because that is the amplitude of the staircase itself;
     below it every step is a candidate. */
  var FIT_CORNER_ARC = 3;        // mask pixels, the baseline the turn is measured over
  var FIT_PLACE_EPS = 1;         // mask pixels, the staircase amplitude

  /* The direction change at `i`, measured between points one arc-length
     `arc` back and one forward along the contour. 1 is straight on. */
  function fitArcTurn(pts, i, arc) {
    const n = pts.length;
    const walk = dir => {
      let d = 0, j = i;
      while (d < arc) {
        const k = (j + dir + n) % n;
        d += fitLen(fitSub(pts[k], pts[j]));
        j = k;
        if (j === i) break;            // walked the whole loop: it is tiny
      }
      return pts[j];
    };
    const b = pts[i], u = fitNorm(fitSub(b, walk(-1))), v = fitNorm(fitSub(walk(1), b));
    return fitDot(u, v);
  }
  function fitCorners(pts, eps, cosLimit) {
    const idx = rdpKeepIdx(pts, Math.max(eps, FIT_PLACE_EPS));
    if (idx.length < 3) return [];
    const scored = [];
    for (const i of idx) {
      const turn = fitArcTurn(pts, i, FIT_CORNER_ARC);
      if (turn < cosLimit) scored.push({ i, turn });
    }
    if (scored.length < 2) return scored.map(s => s.i);
    /* Two RDP vertices either side of one corner both pass the turn test and
       would put two anchors on a single point. Keep the sharper. */
    const out = [];
    for (let k = 0; k < scored.length; k++) {
      const prev = scored[(k - 1 + scored.length) % scored.length];
      const gap = Math.min(Math.abs(scored[k].i - prev.i), pts.length - Math.abs(scored[k].i - prev.i));
      if (gap * 1 < FIT_CORNER_ARC && prev.turn <= scored[k].turn) continue;
      out.push(scored[k].i);
    }
    return out.length >= 2 ? out : scored.map(s => s.i);
  }
  /* One closed contour → a list of segments, each a cubic or a straight run. */
  function fitLoop(pts, tol, cosLimit) {
    const n = pts.length;
    if (n < 4) return [];
    const corners = fitCorners(pts, tol, cosLimit);
    const runs = [];
    if (corners.length >= 2) {
      for (let k = 0; k < corners.length; k++) {
        const a = corners[k], b = corners[(k + 1) % corners.length];
        const run = [];
        for (let i = a; ; i = (i + 1) % n) { run.push(pts[i]); if (i === b) break; }
        runs.push(run);
      }
    } else {
      /* No corner anywhere — a circle, a blob. Cut it in two so the closed
         loop still carries two anchors; one run from a point back to itself
         has a zero-length chord and no tangent to fit against. */
      const h = Math.floor(n / 2), r1 = [], r2 = [];
      for (let i = 0; i <= h; i++) r1.push(pts[i]);
      for (let i = h; i <= n; i++) r2.push(pts[i % n]);
      runs.push(r1, r2);
    }
    const out = [];
    for (const run of runs) {
      if (run.length < 2) continue;
      if (fitIsStraight(run, tol)) { out.push({ line: true, s: run[0], p: run[run.length - 1] }); continue; }
      /* One-sided tangents, taken from the run's own ends, so a corner stays
         a corner instead of being averaged across the join. */
      const t1 = fitNorm(fitSub(run[Math.min(2, run.length - 1)], run[0]));
      const t2 = fitNorm(fitSub(run[Math.max(0, run.length - 3)], run[run.length - 1]));
      for (const C of fitRunCubics(run, t1, t2, tol, 0)) out.push(C);
    }
    return out;
  }
  /* Fit every contour. Returns the same `{ loops, d }` shape `maskEdges`
     always returned, where `loops` is now the ANCHOR polyline of each fitted
     contour — still one entry per region, which is what callers count. */
  function fitContours(rawLoops, tol, cosLimit) {
    const loops = [], parts = [];
    for (const lp of rawLoops) {
      const segs = fitLoop(lp, tol, cosLimit);
      if (!segs.length) continue;
      /* The first run's OWN start. `lp[0]` is the contour's arbitrary start
         point, and where the first run is a line the two differ by however
         far round the loop the first corner sits — a diagonal across the
         shape. Worth 17463 wrong pixels on the logo. */
      const first = segs[0].line ? segs[0].s : segs[0][0];
      const anchors = [first];
      let d = `M${first[0].toFixed(2)},${first[1].toFixed(2)}`;
      for (const s of segs) {
        if (s.line) { d += ` L${s.p[0].toFixed(2)},${s.p[1].toFixed(2)}`; anchors.push(s.p); }
        else {
          d += ` C${s[1][0].toFixed(2)},${s[1][1].toFixed(2)} ${s[2][0].toFixed(2)},${s[2][1].toFixed(2)} ${s[3][0].toFixed(2)},${s[3][1].toFixed(2)}`;
          anchors.push(s[3]);
        }
      }
      loops.push(anchors);
      parts.push(d + " Z");
    }
    return { loops, d: parts.join(" ") };
  }

  /* Translate every coordinate in a path string. Only M/L/C/Z are ever
     emitted by this module, and all of their operands are absolute x,y pairs
     — so a pairwise walk is exact. An `A` would break this (its first five
     operands are not coordinates), and there is an assertion on that. */
  function shiftPathD(d, dx, dy) {
    if (!d || (!dx && !dy)) return d;
    if (/[AaQqSsTtHhVv]/.test(d))
      throw new Error("shiftPathD: only M/L/C/Z are supported, got " + d.slice(0, 40));
    let k = 0;
    return d.replace(/-?\d+(?:\.\d+)?/g, m => {
      const v = +m + (k++ % 2 === 0 ? dx : dy);
      return (Math.round(v * 100) / 100).toString();
    });
  }

  // ---- build an SVG path string from simplified loops --------------------
  function loopsToPathD(loops, smooth, cornerCos) {
    let d = "";
    for (const lp of loops) {
      if (lp.length < 3) continue;
      if (smooth) {
        d += " " + catmullRomToBezier(lp, cornerCos);
      } else {
        d += ` M${lp[0][0].toFixed(2)},${lp[0][1].toFixed(2)}`;
        for (let i = 1; i < lp.length; i++) d += ` L${lp[i][0].toFixed(2)},${lp[i][1].toFixed(2)}`;
        d += " Z";
      }
    }
    return d.trim();
  }
  // Catmull-Rom → cubic Bézier for a closed loop, with CORNER detection.
  //
  // `cornerCos` is the cosine of the sharpest angle still treated as smooth.
  // A vertex that turns harder than that gets zero-length handles on the side
  // facing it, so the corner stays a corner instead of being rounded off.
  // Without this, every traced logo comes back with soft blobby corners and
  // the only remedy is to stop smoothing altogether.
  function catmullRomToBezier(pts, cornerCos) {
    const n = pts.length;
    if (n < 3) return "";
    const sharp = new Array(n).fill(false);
    if (cornerCos != null) {
      for (let i = 0; i < n; i++) {
        const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
        const ul = Math.hypot(ux, uy) || 1e-9, vl = Math.hypot(vx, vy) || 1e-9;
        sharp[i] = (ux / ul) * (vx / vl) + (uy / ul) * (vy / vl) < cornerCos;
      }
    }
    let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[j], p3 = pts[(i + 2) % n];
      const k1 = sharp[i] ? 0 : 1 / 6, k2 = sharp[j] ? 0 : 1 / 6;
      const c1x = p1[0] + (p2[0] - p0[0]) * k1, c1y = p1[1] + (p2[1] - p0[1]) * k1;
      const c2x = p2[0] - (p3[0] - p1[0]) * k2, c2y = p2[1] - (p3[1] - p1[1]) * k2;
      d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
    }
    return d + " Z";
  }

  function hex(c) { return "#" + c.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join(""); }

  /* ==========================================================================
   * LEVELS — what the image is reduced to before anything is traced.
   *
   * Three modes, matching the three anyone actually reaches for:
   *   bw    a single threshold. Logos, sketches, scanned line art.
   *   gray  N tones of grey. Posterised shading.
   *   color N clustered hues, k-means as before.
   *
   * All three return the SAME shape — a palette plus a per-pixel index — so
   * the tracing stage below does not care which was used.
   * ======================================================================== */
  function levelsBW(img, threshold) {
    const { data, width, height } = img;
    const th = (threshold != null ? threshold : 0.5) * 255;
    const idx = new Int16Array(width * height);
    for (let i = 0, p = 0; i < idx.length; i++, p += 4) {
      if (data[p + 3] < 128) { idx[i] = -1; continue; }
      idx[i] = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) <= th ? 0 : 1;
    }
    return { palette: [[0, 0, 0], [255, 255, 255]], indices: idx };
  }
  function levelsGray(img, grays) {
    const { data, width, height } = img;
    const n = Math.max(2, Math.min(64, grays | 0 || 6));
    const idx = new Int16Array(width * height);
    for (let i = 0, p = 0; i < idx.length; i++, p += 4) {
      if (data[p + 3] < 128) { idx[i] = -1; continue; }
      const Y = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
      idx[i] = Math.max(0, Math.min(n - 1, Math.floor(Y * n)));
    }
    const palette = [];
    for (let k = 0; k < n; k++) { const v = Math.round((k + 0.5) / n * 255); palette.push([v, v, v]); }
    return { palette, indices: idx };
  }
  function levelsOf(img, opts) {
    const mode = opts.mode || "color";
    if (mode === "bw") return levelsBW(img, opts.threshold);
    if (mode === "gray") return levelsGray(img, opts.grays || opts.colors || 6);
    /* Forward the options. This used to pass only `colors` and `sampleStep`,
       so `mergeBelow` was settable on `quantize` and silently ignored by the
       path every caller actually uses — and a test that exercised it through
       `quantize` passed while the app got the defaults. That hole is the
       reason `merge threshold survives the trip through trace` exists.

       What this does NOT do is change what the app renders, contrary to what
       N+34 recorded. Measured in N+35: the Vectorize dialog's opts contain no
       `mergeBelow`, `quantize` turns the missing value into the default 12,
       and `mergePalette` therefore ran on every trace both before and after
       the fix. Diffing the two builds over 4 images x k in {4,8,12,16} gives
       16 cases and 0 differences. The fix is still right; it is only reachable
       by callers that set the option, which the dialog does not. */
    return quantize(img, opts.colors || 8, opts.sampleStep, opts);
  }

  const LUMA255 = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

  /* ---- main entry --------------------------------------------------------
   * opts: { mode "bw"|"gray"|"color", threshold, grays, colors,
   *         paths 0..1 (fitting accuracy: higher keeps more detail),
   *         corners 0..1 (higher = sharper corners kept),
   *         noise (px², regions smaller than this are ignored),
   *         ignoreWhite (drop near-white levels so the background is clear),
   *         smooth (bézier vs polyline), sampleStep }
   * returns { width, height, layers:[{color, d, area}] } ordered back→front.
   */
  function trace(img, opts) {
    opts = opts || {};
    /* `paths` is Illustrator's sense: HIGH means keep detail. RDP's epsilon is
       the opposite — high means throw detail away — so it is inverted here
       rather than at every call site. `smoothness` is the old name for the
       same dial and still works, with its original meaning. */
    const detail = opts.paths != null ? Math.max(0, Math.min(1, opts.paths))
                 : 1 - (opts.smoothness != null ? opts.smoothness : 0.5);
    const eps = 0.4 + (1 - detail) * 3.5;
    const cornerCos = opts.corners != null
      ? Math.cos(Math.PI * (1 - Math.max(0, Math.min(1, opts.corners)) * 0.75)) : null;
    const W = img.width, H = img.height;
    const minArea = opts.noise != null ? Math.max(0, opts.noise)
                  : (opts.minArea != null ? opts.minArea : Math.max(4, W * H * 0.0004));
    const smooth = opts.smooth !== false;
    const { palette, indices } = levelsOf(img, opts);

    /* IGNORE WHITE — Illustrator's sense: the near-white level becomes nothing
       at all rather than a white shape, so a traced logo drops onto any
       background.

       CONNECTED BY DEFAULT, and that is a bug fix, not a preference. Dropping
       near-white by COLOUR takes the near-white inside the subject with it.
       Reproduced on the user's own 2048x2048 artwork at the size the dialog
       traces (1000px): `#ffffff` was a single level covering 72.66% of the
       frame, 3.0% of what it removed was subject, and the result had a hole in
       the belly and a ring round one eye. Measured against `removeBackground`'s
       own subject mask, at the dialog's k and four others:

         k        6      8     12     16     24
         by colour   16.15% 13.48% 10.70% 10.16%  7.45%   of the subject lost
         connected    0.00%  0.00%  0.00%  0.00%  0.00%

       Nothing was tuned to get that — connectivity is a different question,
       not a better cutoff, and it leaves 2-22 background pixels out of
       ~730,000. It is the rule `removeBackground` already states in the UI:
       only the background that reaches the frame goes, so a white shirt lives.

       `ignoreWhiteEverywhere` keeps the old behaviour, because the old
       behaviour is right for the case it was written for: a logo's interior
       white counters SHOULD drop out so the mark sits on any background.

       Per PIXEL, not per level, because connectivity is a pixel property — and
       it clears to -1 rather than filtering `order`, reusing the "transparent"
       path the tracing loop already guards. */
    if (opts.ignoreWhite) {
      const near = new Uint8Array(palette.length);
      for (let i = 0; i < palette.length; i++) if (LUMA255(palette[i]) >= 246) near[i] = 1;
      const white = new Uint8Array(img.width * img.height);
      for (let i = 0; i < indices.length; i++) {
        const v = indices[i];
        if (v >= 0 && near[v]) white[i] = 1;
      }
      let drop = white;
      if (!opts.ignoreWhiteEverywhere) {
        const { labels, touchesEdge } = labelRegions(white, img.width, img.height, 1);
        drop = new Uint8Array(white.length);
        for (let i = 0; i < white.length; i++)
          if (white[i] && touchesEdge[labels[i]]) drop[i] = 1;
      }
      /* The old level-filter's `if (keep.length)` guard, kept: an all-white
         image must not trace to nothing at all. Cheaper to ask whether
         anything would survive than to undo it afterwards. */
      let kept = 0;
      for (let i = 0; i < indices.length; i++) if (indices[i] >= 0 && !drop[i]) { kept++; break; }
      if (kept) for (let i = 0; i < drop.length; i++) if (drop[i]) indices[i] = -1;
    }

    // pixels per level, and which levels are worth drawing at all
    const counts = new Array(palette.length).fill(0);
    for (let i = 0; i < indices.length; i++) if (indices[i] >= 0) counts[indices[i]]++;

    let order = palette.map((c, i) => i).filter(i => counts[i] > 0);
    /* Darkest first. Each cumulative mask below is then "everything at least
       this light" — a spatially coherent region rather than an arbitrary
       union, so RDP has a short smooth contour to simplify instead of a long
       scattered one.

       This is measured, not assumed, and the three candidate orders are not
       close: on a noisy photograph at 16 levels, mean colour error came out
       31 darkest-first, 51 lightest-first and 64 by area, all at identical
       100% coverage. Do not "tidy" this into a sort by area. */
    order.sort((a, b) => LUMA255(palette[a]) - LUMA255(palette[b]));

    /* STACKED, NOT EXCLUSIVE — this is the whole fix.
     *
     * Tracing each level's own pixels leaves every level's boundary to be
     * simplified independently, so two neighbours that shared an edge in the
     * raster no longer share one as vectors, and a hairline of nothing opens
     * along every border. More levels means more borders and thinner regions,
     * so the picture progressively vanishes: measured 60% of pixels covered at
     * 2 colours falling to 11% at 24.
     *
     * Level k's mask is instead k UNION everything painted after it. Those
     * masks are NESTED by construction, so painting front-to-back can leave no
     * gap: whatever a later level fails to cover, the one beneath it already
     * did. The first mask is every opaque pixel, so coverage is total.
     */
    const rank = new Int16Array(palette.length).fill(-1);
    order.forEach((ci, k) => { rank[ci] = k; });
    const layersOut = [];
    const mask = new Uint8Array(W * H);
    for (let k = 0; k < order.length; k++) {
      const ci = order[k];
      mask.fill(0);
      let count = 0;
      for (let i = 0; i < indices.length; i++) {
        const v = indices[i];
        // -1 is "transparent", and this test is load-bearing: without it a
        // cutout comes back with its background filled in by the backdrop
        // level. It survived a sabotage once only because rank[-1] reads back
        // undefined, which is luck rather than a guard.
        if (v < 0 || rank[v] < 0) continue;
        if (rank[v] >= k) { mask[i] = 1; count++; }  // this level, or any above it
      }
      if (!count) continue;
      let loops = contours(mask, W, H).map(lp => rdp(lp, eps)).filter(lp => lp.length >= 3);
      loops = loops.filter(lp => Math.abs(polyArea(lp)) >= minArea);
      if (!loops.length) continue;
      const d = loopsToPathD(loops, smooth, cornerCos);
      if (!d) continue;
      layersOut.push({ color: hex(palette[ci]), d, area: counts[ci] });
    }
    return { width: W, height: H, layers: layersOut };
  }
  function polyArea(pts) {
    let a = 0;
    for (let i = 0, n = pts.length; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
  }

  // Convert a traced path 'd' (absolute px, M/L/C/Z) into FlowCraft's subpath
  // format (normalised 0..1 with hi/ho handles) so it becomes an editable layer.
  function pathDToSubpaths(d, w, h) {
    const subs = [];
    let cur = null, cx = 0, cy = 0;
    const nx = v => v / w, ny = v => v / h;
    const toks = d.match(/[MLCZ][^MLCZ]*/gi) || [];
    for (const tk of toks) {
      const cmd = tk[0].toUpperCase();
      const nums = (tk.slice(1).match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
      if (cmd === "M") { if (cur) subs.push(cur); cur = { closed: true, pts: [] }; cx = nums[0]; cy = nums[1]; cur.pts.push({ x: nx(cx), y: ny(cy) }); }
      else if (cmd === "L") { for (let i = 0; i < nums.length; i += 2) { cx = nums[i]; cy = nums[i + 1]; cur.pts.push({ x: nx(cx), y: ny(cy) }); } }
      else if (cmd === "C") {
        for (let i = 0; i < nums.length; i += 6) {
          const c1x = nums[i], c1y = nums[i + 1], c2x = nums[i + 2], c2y = nums[i + 3], ex = nums[i + 4], ey = nums[i + 5];
          // outgoing handle on the previous anchor, incoming handle on the new one
          const prev = cur.pts[cur.pts.length - 1];
          prev.ho = { x: nx(c1x) - prev.x, y: ny(c1y) - prev.y };
          cur.pts.push({ x: nx(ex), y: ny(ey), hi: { x: nx(c2x) - nx(ex), y: ny(c2y) - ny(ey) } });
          cx = ex; cy = ey;
        }
      }
      // Z: nothing — subpaths are closed
    }
    if (cur) subs.push(cur);
    return subs;
  }

  /* ==========================================================================
   * MASK TRACING — image → one silhouette contour.
   *
   * This is NOT a Vectorize option, and it cannot be one: quantize() splits an
   * image into a minimum of TWO colour clusters and traces each, so it can
   * never produce a single region. A mask is a different question — "which
   * pixels are in?" — answered by a threshold, and only then does it share
   * Vectorize's contour → RDP → path pipeline. It lives in this module to reuse
   * that pipeline, not because it is the same tool.
   *
   * The threshold source is selectable because alpha alone is useless on the
   * images people actually have: a JPEG is opaque everywhere, so an alpha
   * threshold returns the whole rectangle. Brightness handles line art and
   * scans; colour key handles a subject on a flat background.
   * ======================================================================== */

  const LUMA = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const MAX_RGB_DIST = Math.sqrt(3 * 255 * 255);

  /* Does this image carry real transparency? Used to pick a sensible default
   * source — offering "alpha" first on an opaque photo means the first thing
   * the user sees is a rectangle, which reads as a broken tool. */
  function hasAlpha(img, minPixels) {
    const { data } = img;
    const need = minPixels != null ? minPixels : Math.max(16, (data.length / 4) * 0.005);
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250 && ++n >= need) return true;
    return false;
  }
  function suggestSource(img) { return hasAlpha(img) ? "alpha" : "luma"; }

  /* ==========================================================================
   * IMAGE ANALYSIS — one probe, every image tool.
   *
   * Three dialogs each guessed at ONE thing before this: the mask tracer asked
   * "is there alpha?", the background remover asked "what colour is the
   * border?", and the vectoriser asked nothing at all and opened on fixed
   * slider positions that suit flat logo art and nothing else. A photo and a
   * four-colour sticker want genuinely different settings, and the user has to
   * discover that by dragging.
   *
   * `imageStats` measures the picture once. `suggestSettings` turns those
   * measurements into a starting point for whichever tool is asking. They are
   * split because the measuring is objective and the mapping is a judgement —
   * the second can be argued with and retuned without touching the first, and
   * both can be tested on generated images with known properties.
   *
   * Everything is sampled on a stride so a 2600px photo costs the same as a
   * 300px icon. The stride is derived from area, never hard-coded, or the
   * measurements mean different things at different sizes.
   * ======================================================================== */

  const STAT_TARGET = 24000;    // samples; enough to be stable, cheap enough to be instant

  function statStride(W, H){ return Math.max(1, Math.round(Math.sqrt((W * H) / STAT_TARGET))); }

  /** Otsu's threshold on a 256-bin luma histogram, plus how strongly the image
      actually SPLITS into two groups. The separability is the useful half: a
      threshold always exists, but on a smooth gradient it means nothing, and
      that is exactly when a brightness mask disappoints. */
  function otsu(hist, total){
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, at = 128, varTotal = 0;
    const mean = total ? sum / total : 0;
    for (let i = 0; i < 256; i++) varTotal += hist[i] * (i - mean) * (i - mean);
    for (let i = 0; i < 256; i++){
      wB += hist[i]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF) / (total * total);
      if (between > best){ best = between; at = i; }
    }
    const sep = varTotal > 0 ? (best * total) / varTotal : 0;
    return { at, separability: Math.max(0, Math.min(1, sep)) };
  }

  /** Measure the picture. Pure, and every field is a ratio or a level so the
      numbers mean the same thing whatever the image size. */
  function imageStats(img){
    const { data, width: W, height: H } = img;
    const step = statStride(W, H);
    const hist = new Uint32Array(256);
    const buckets = new Map();               // 5 bits per channel
    let n = 0, alphaOut = 0, seen = 0;

    for (let y = 0; y < H; y += step){
      for (let x = 0; x < W; x += step){
        const p = (y * W + x) * 4;
        seen++;
        if (data[p + 3] < 128){ alphaOut++; continue; }
        n++;
        const r = data[p], g = data[p + 1], b = data[p + 2];
        hist[(r * 299 + g * 587 + b * 114) / 1000 | 0]++;
        const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        const e = buckets.get(k);
        if (e) e.n++; else buckets.set(k, { n: 1, r, g, b });
      }
    }
    if (!n) return { empty: true, width: W, height: H, opaque: 0, alphaFrac: 1,
                     distinct: 0, flatness: 0, edgeDensity: 0, speckle: 0,
                     luma: { mean: 0, threshold: 128, separability: 0 },
                     background: null };

    /* "Distinct" counts only buckets carrying at least a fiftieth of a percent
       of the picture. Every photo has thousands of one-pixel buckets and none
       of them is a colour anyone would name. */
    const floor = Math.max(1, n * 0.002);
    const solid = [...buckets.values()].filter(e => e.n >= floor).sort((a, b) => b.n - a.n);
    const distinct = solid.length;
    const top = solid.slice(0, 8).map(e => ({ rgb: [e.r, e.g, e.b], frac: e.n / n }));
    /* Flatness: how much of the picture the few biggest buckets account for.
       Flat art is nearly all in a handful; a photograph is spread thin. */
    const flatness = solid.slice(0, 8).reduce((t, e) => t + e.n, 0) / n;

    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    const lumaMean = sum / n;
    const th = otsu(hist, n);

    /* Edge density and speckle share one walk. An edge pixel differs from a
       neighbour; a SPECKLE differs from all four, which is what separates
       detail from noise — and noise is what the noise-reduction slider is for
       while detail is what it destroys. */
    let edges = 0, speck = 0, tested = 0;
    const L = p => (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
    for (let y = step; y < H - step; y += step){
      for (let x = step; x < W - step; x += step){
        const p = (y * W + x) * 4;
        if (data[p + 3] < 128) continue;
        tested++;
        const c = L(p);
        const d = [L(p - 4 * step), L(p + 4 * step), L(p - 4 * W * step), L(p + 4 * W * step)]
          .map(v => Math.abs(v - c));
        if (Math.max(...d) > 18) edges++;
        if (Math.min(...d) > 26) speck++;
      }
    }

    /* The border ring, which is the background unless the subject is bled off
       the edge. `uniformity` is what says whether keying a colour will work at
       all — a photograph's busy border makes the whole idea a bad bet. */
    const band = Math.max(1, Math.min(Math.floor(Math.min(W, H) / 2), Math.round(Math.min(W, H) * 0.04)));
    const edgeBuckets = new Map();
    let edgeN = 0;
    for (let y = 0; y < H; y += Math.max(1, step >> 1)){
      for (let x = 0; x < W; x += Math.max(1, step >> 1)){
        if (!(x < band || y < band || x >= W - band || y >= H - band)) continue;
        const p = (y * W + x) * 4;
        if (data[p + 3] < 128) continue;
        edgeN++;
        const k = ((data[p] >> 4) << 8) | ((data[p + 1] >> 4) << 4) | (data[p + 2] >> 4);
        const e = edgeBuckets.get(k);
        if (e){ e.n++; e.r += data[p]; e.g += data[p + 1]; e.b += data[p + 2]; }
        else edgeBuckets.set(k, { n: 1, r: data[p], g: data[p + 1], b: data[p + 2] });
      }
    }
    let bg = null;
    if (edgeN){
      let best = null;
      for (const e of edgeBuckets.values()) if (!best || e.n > best.n) best = e;
      if (best) bg = { color: [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)],
                       uniformity: best.n / edgeN };
    }

    return {
      width: W, height: H, opaque: n, samples: seen,
      alphaFrac: seen ? alphaOut / seen : 0,
      distinct, topColors: top, flatness,
      edgeDensity: tested ? edges / tested : 0,
      speckle: tested ? speck / tested : 0,
      luma: { mean: lumaMean, threshold: th.at, separability: th.separability },
      background: bg,
    };
  }

  /* A number the tools agree on: how "photographic" the picture is, 0..1.
     Flat art scores near 0, a photograph near 1. Three tools each needed this
     judgement and would otherwise each invent their own cutoff. */
  function photoScore(st){
    if (!st || st.empty) return 0;
    const spread = 1 - Math.max(0, Math.min(1, st.flatness));
    const many = Math.max(0, Math.min(1, (st.distinct - 6) / 60));
    const noisy = Math.max(0, Math.min(1, st.speckle * 6));
    return Math.max(0, Math.min(1, 0.5 * spread + 0.3 * many + 0.2 * noisy));
  }

  /** Turn measurements into a starting point.
   *  tool: "vectorize" | "mask" | "background"
   *  opts: { mode } — "color"|"gray"|"bw" for the vectoriser.
   *  Returns only keys that tool understands, plus `why`, a short sentence the
   *  dialog can show. A suggestion nobody can see the reasoning for is one
   *  nobody trusts enough to leave alone. */
  function suggestSettings(tool, st, opts){
    opts = opts || {};
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
    if (!st || st.empty) return { why: "That image is empty or fully transparent." };
    const photo = photoScore(st);

    if (tool === "vectorize"){
      const mode = opts.mode || "color";
      /* Colours: what the picture actually contains, not a fixed default.
         Flat art gets close to its real count; a photograph is capped, because
         past a dozen or so each extra colour adds layers and nodes without
         adding anything you can see. */
      const colors = mode === "bw" ? 2
        : mode === "gray" ? clamp(3 + photo * 5, 3, 8)
        : clamp(Math.min(st.distinct, 4 + photo * 10), 2, 16);
      /* Smoothness fights noise; corners fight over-smoothing on geometry.
         A noisy photograph wants more of the first, crisp flat art less. */
      const smoothness = clamp(18 + photo * 45 + st.speckle * 120, 5, 90);
      const noise = clamp(photo * 30 + st.speckle * 260, 0, 60);
      /* Only offer to drop white when there IS a plain near-white border and no
         transparency already doing that job. */
      const bgIsWhite = !!st.background && st.background.uniformity > 0.6
        && Math.min(...st.background.color) > 232;
      return {
        mode, colors, smoothness, corners: clamp((1 - photo) * 22, 0, 40), noise,
        ignoreWhite: bgIsWhite && st.alphaFrac < 0.02,
        /* Curved vs polygon is DELIBERATELY not suggested. The thing that
           decides it is whether the artwork's edges are arcs or straight runs,
           and nothing measured here can tell a circular logo from a
           rectangular one — colour counts and edge density are identical for
           both. A confident wrong answer here would ruin a round logo, so the
           user's own choice is left alone. Guessing everything is worse than
           guessing the things the measurements actually support. */
        why: mode === "bw"
          ? `Threshold set from the image's own histogram (${st.luma.threshold}).`
          : `${st.distinct} distinct colours, ${photo > 0.55 ? "photographic" : "mostly flat"} — ${colors} colours suggested.`,
      };
    }

    if (tool === "mask"){
      /* Alpha whenever there is any worth speaking of: it is exact, and no
         threshold can beat a channel that already says what is in. */
      if (st.alphaFrac > 0.02)
        return { source: "alpha", threshold: 50, grow: 0, smoothness: 45,
                 fillHoles: false, largestOnly: false,
                 why: `${Math.round(st.alphaFrac * 100)}% of this image is transparent, so Alpha is exact here.` };
      /* Then a plain background worth keying. */
      if (st.background && st.background.uniformity > 0.72)
        return { source: "color", key: st.background.color,
                 threshold: clamp(18 + photo * 22, 10, 45),
                 grow: 0, smoothness: clamp(35 + photo * 30, 20, 80),
                 fillHoles: true, largestOnly: true,
                 why: "The border is one flat colour, so keying it is the cleanest cut." };
      /* Otherwise brightness — and say so honestly when it will not go well. */
      /* 0.85, and the number was measured rather than picked. Otsu's
         separability is ~1.00 for anything that genuinely splits into two
         groups — including a LOW-CONTRAST split, which it still scores 1.00 —
         and 0.64…0.75 for things that do not: a linear ramp, a smooth blur,
         uniform noise. The two populations do not overlap, so the cutoff sits
         in the gap between them. An earlier 0.5 called a plain grey ramp a
         clean cut, which is the one case the warning exists for. */
      const splits = st.luma.separability > 0.85;
      return { source: "luma", threshold: clamp(st.luma.threshold / 255 * 100, 5, 95),
               grow: 0, smoothness: clamp(35 + photo * 30, 20, 80),
               fillHoles: true, largestOnly: splits,
               why: splits
                 ? "Light and dark separate cleanly, so Brightness should cut well."
                 : "No obvious background — Brightness is a starting point, not a good bet." };
    }

    if (tool === "background"){
      const flatBg = !!st.background && st.background.uniformity > 0.66;
      return {
        mode: flatBg ? "color" : "smart",
        key: st.background ? st.background.color : [255, 255, 255],
        tolerance: clamp(14 + photo * 26, 8, 55),
        feather: clamp(1 + photo * 3, 0, 6),
        why: flatBg
          ? "The border is one flat colour, so removing it by colour is quickest."
          : "The background is busy, so Smart mode will do better than a colour key.",
      };
    }
    return { why: "" };
  }


  /* opts: { source:"alpha"|"luma"|"color", threshold 0..1, tolerance 0..1,
   *         key:[r,g,b], invert } */
  function maskOf(img, opts) {
    opts = opts || {};
    const { data, width: W, height: H } = img;
    const src = opts.source || "alpha";
    const th = opts.threshold != null ? opts.threshold : 0.5;
    const out = new Uint8Array(W * H);
    if (src === "color") {
      const k = opts.key || [255, 255, 255];
      const tol = (opts.tolerance != null ? opts.tolerance : 0.25) * MAX_RGB_DIST;
      for (let i = 0, p = 0; i < out.length; i++, p += 4) {
        if (data[p + 3] < 128) continue;                    // already transparent is already out
        const dr = data[p] - k[0], dg = data[p + 1] - k[1], db = data[p + 2] - k[2];
        // the KEY is the background, so a pixel is IN when it does NOT match
        out[i] = Math.sqrt(dr * dr + dg * dg + db * db) > tol ? 1 : 0;
      }
    } else if (src === "luma") {
      for (let i = 0, p = 0; i < out.length; i++, p += 4) {
        if (data[p + 3] < 128) continue;
        // dark-on-light is the common case: ink, line art, a black logo
        out[i] = LUMA(data[p], data[p + 1], data[p + 2]) <= th ? 1 : 0;
      }
    } else {
      for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = data[p + 3] / 255 >= th ? 1 : 0;
    }
    if (opts.invert) for (let i = 0; i < out.length; i++) out[i] ^= 1;
    return out;
  }

  /* Chamfer distance from every pixel NOT equal to `want` outward. Two passes,
   * O(W·H). Nothing outside the image is seeded, which is deliberate: a subject
   * cropped by the frame touches the border, and seeding beyond it would eat
   * the mask inward from an edge that is not really an edge. */
  function distanceMap(mask, W, H, want) {
    const INF = 1e9, d = new Float32Array(W * H), D = 1, Q = Math.SQRT2;
    for (let i = 0; i < d.length; i++) d[i] = (mask[i] ? 1 : 0) === want ? INF : 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let v = d[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1] + D);
      if (y > 0) v = Math.min(v, d[i - W] + D);
      if (x > 0 && y > 0) v = Math.min(v, d[i - W - 1] + Q);
      if (x < W - 1 && y > 0) v = Math.min(v, d[i - W + 1] + Q);
      d[i] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x; let v = d[i];
      if (v === 0) continue;
      if (x < W - 1) v = Math.min(v, d[i + 1] + D);
      if (y < H - 1) v = Math.min(v, d[i + W] + D);
      if (x < W - 1 && y < H - 1) v = Math.min(v, d[i + W + 1] + Q);
      if (x > 0 && y < H - 1) v = Math.min(v, d[i + W - 1] + Q);
      d[i] = v;
    }
    return d;
  }

  /* Dilate (r > 0) or erode (r < 0) by a radius in pixels. */
  function growMask(mask, W, H, r) {
    if (!r) return mask;
    const out = new Uint8Array(W * H);
    if (r > 0) {
      const d = distanceMap(mask, W, H, 0);          // outside pixels → nearest inside
      for (let i = 0; i < out.length; i++) out[i] = (mask[i] || d[i] <= r) ? 1 : 0;
    } else {
      const d = distanceMap(mask, W, H, 1);          // inside pixels → nearest outside
      const rr = -r;
      for (let i = 0; i < out.length; i++) out[i] = (mask[i] && d[i] > rr) ? 1 : 0;
    }
    return out;
  }

  /* 4-connected labelling with an explicit stack — a recursive flood fill blows
   * the call stack on any region bigger than a few tens of thousands of pixels,
   * which is most of them. */
  function labelRegions(mask, W, H, want) {
    const labels = new Int32Array(W * H).fill(-1);
    const sizes = [], touchesEdge = [];
    const stack = [];
    for (let s = 0; s < labels.length; s++) {
      if (labels[s] !== -1 || (mask[s] ? 1 : 0) !== want) continue;
      const id = sizes.length;
      let n = 0, edge = false;
      labels[s] = id; stack.push(s);
      while (stack.length) {
        const i = stack.pop(); n++;
        const x = i % W, y = (i / W) | 0;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
        if (x > 0 && labels[i - 1] === -1 && (mask[i - 1] ? 1 : 0) === want) { labels[i - 1] = id; stack.push(i - 1); }
        if (x < W - 1 && labels[i + 1] === -1 && (mask[i + 1] ? 1 : 0) === want) { labels[i + 1] = id; stack.push(i + 1); }
        if (y > 0 && labels[i - W] === -1 && (mask[i - W] ? 1 : 0) === want) { labels[i - W] = id; stack.push(i - W); }
        if (y < H - 1 && labels[i + W] === -1 && (mask[i + W] ? 1 : 0) === want) { labels[i + W] = id; stack.push(i + W); }
      }
      sizes.push(n); touchesEdge.push(edge);
    }
    return { labels, sizes, touchesEdge };
  }

  /* A hole is a background region that does NOT reach the image border. The
   * border test is the whole definition — without it this floods the entire
   * background and returns a solid rectangle. */
  function fillHoles(mask, W, H) {
    const { labels, touchesEdge } = labelRegions(mask, W, H, 0);
    const out = Uint8Array.from(mask);
    for (let i = 0; i < out.length; i++) {
      const L = labels[i];
      if (L >= 0 && !touchesEdge[L]) out[i] = 1;
    }
    return out;
  }

  /* Keep only the biggest connected region — "a single-region mask", which is
   * what a mask is usually for. Holes inside that region survive, because this
   * runs on the MASK and not on the traced loops. */
  function largestRegion(mask, W, H) {
    const { labels, sizes } = labelRegions(mask, W, H, 1);
    if (sizes.length <= 1) return mask;
    let best = 0;
    for (let i = 1; i < sizes.length; i++) if (sizes[i] > sizes[best]) best = i;
    const out = new Uint8Array(W * H);
    for (let i = 0; i < out.length; i++) out[i] = labels[i] === best ? 1 : 0;
    return out;
  }

  function countMask(mask) { let n = 0; for (let i = 0; i < mask.length; i++) if (mask[i]) n++; return n; }

  /* ==========================================================================
   * THE EDGE TRACER — one function, three callers.
   *
   * Every image tool in the app builds a binary mask and then throws it away in
   * a different direction: the mask tracer turns it into artwork, the
   * background remover turns it into alpha, and Wave 7's selection turns it
   * into a boundary to draw on the canvas. The step they SHARE is mask →
   * closed loops → path data, and it was about to be written a third time.
   *
   * opts: { eps, minArea, smooth, cornerCos }
   *   eps      RDP tolerance in MASK PIXELS. See edgeSimplifyEps for how the
   *            selection picks one; the mask tracer derives it from its own
   *            smoothness slider, which means something different.
   *   minArea  loops smaller than this are dropped as specks.
   *   smooth   Béziers through the points (artwork) vs straight segments
   *            (a selection edge, which must show where the pixels actually
   *            are rather than a prettier curve near them).
   * ======================================================================== */
  function maskEdges(mask, W, H, opts) {
    opts = opts || {};
    const eps = opts.eps != null ? opts.eps : 1;
    const minArea = opts.minArea != null ? opts.minArea : 0;
    const raw = contours(mask, W, H);
    /* ONE default, here, for both smooth routes — not one each (rule 42).
       No caller has ever passed `cornerCos` to this function: not `maskTrace`,
       not `pixSelTrace`, not `setPixSel`, not `imgMaskFromMask`. Only `trace()`
       sets one, and it does not come through here. So corner detection has
       been OFF on every mask trace since the function was written, and that is
       most of the fault the fitter was commissioned for: Catmull-Rom sizes each
       handle from the distance between the NEIGHBOURING anchors, and RDP has
       just made that distance the length of the adjacent straight run. A 4px
       bar 220px long gets a 36px handle on the corner at its end. Measured on
       the logo fixture at eps 0.65: 8210 wrong pixels without, 288 with, at
       exactly the same node count.
       It is defaulted rather than fixed at the call sites so that the flag
       below switches between two routes that are BOTH doing their best —
       otherwise the comparison is against a build with a known bug in it. */
    const cornerCos = opts.cornerCos != null ? opts.cornerCos : FIT_CORNER_COS;
    /* OPT-IN, and what is left of the case for that is NOT accuracy.
       ------------------------------------------------------------------
       The fitter wins where it works — measured at equal node count against
       the old route with corner detection on, it is 1.25-12.7x more faithful
       on a smooth blob at every node count tried.
       It DOES hold its own error bound. The 59.00 px deviation recorded here
       for three sessions was the MEASURE, not the fitter: it took the
       distance to the nearest flattened VERTEX, and a straight `L`
       contributes only its two endpoints, so half the length of every
       straight run read as error. The logo's bottom edge is 119 units and
       119/2 is 59.5. Measured to the nearest SEGMENT the merged-arc contour
       is 0.65 px from the path against a 0.65 px bound. The 13132-pixel
       raster error alongside it was separate and real — `fitContours` taking
       its first anchor from lp[0] — and is fixed.
       Measured at eps 0.65 against the old route: logo 242 px / 165 nodes
       against 399 / 237, a win on both; blob 132 / 80 against 205 / 89, a win
       on both; thin bar 0 against 0, a tie. The one holdout is the angular
       fixture, 90 nodes against 77 for 125 wrong pixels against 122 — more
       nodes for no accuracy.
       The remaining question is the one no assertion here can answer:
       whether a fitted outline is pleasant to EDIT. Node count is
       measurable, "the handles feel right when you drag one" is not, so the
       smooth default stays on the old route until that is seen.
       `smooth:false` is not on either route: the selection edge — the ants,
       the stored image mask, Copy and Cut — is pixel-exact at eps 0.35,
       measured 0 wrong pixels and confirmed in a browser. There is nothing
       for a fitter to win there and a great deal to lose. */
    if (opts.smooth && opts.fitter === "schneider") {
      let keep = raw.filter(lp => lp.length >= 3);
      if (minArea > 0) keep = keep.filter(lp => Math.abs(polyArea(lp)) >= minArea);
      return fitContours(keep, eps, cornerCos);
    }
    let loops = raw.map(lp => rdp(lp, eps)).filter(lp => lp.length >= 3);
    if (minArea > 0) loops = loops.filter(lp => Math.abs(polyArea(lp)) >= minArea);
    return { loops, d: loopsToPathD(loops, !!opts.smooth, cornerCos) };
  }

  /* How hard to simplify a selection edge, in MASK PIXELS.
   *
   * The tolerance that matters is the one the eye sees, which is in the units
   * the image is DRAWN at, not the ones it is stored at. A 2600px photo placed
   * 400 units wide shows six-and-a-half mask pixels per unit, so a tolerance of
   * two mask pixels is a third of a unit — invisible, and it turns a 277KB path
   * into an 11KB one (measured on a deliberately hairy mask). The same rule on
   * a 100px icon blown up to 400 units gives a tolerance well below one mask
   * pixel, which is right for the opposite reason: there, each mask pixel is
   * four units across and its staircase is plainly visible.
   *
   * The floor keeps the edge within half a mask pixel of the truth however
   * small the placement, and the ceiling is a safety valve for an enormous mask
   * on a thumbnail — it only ever makes the result MORE faithful than the
   * target, never less. */
  function edgeSimplifyEps(maskPx, displayUnits, targetUnits) {
    if (!(maskPx > 0) || !(displayUnits > 0)) return 0.5;
    const t = targetUnits != null ? targetUnits : 0.4;
    return Math.min(4, Math.max(0.35, t * (maskPx / displayUnits)));
  }

  /* opts: everything maskOf takes, plus
   *   { grow (px, ±), fillHoles, largestOnly, smoothness 0..1, smooth, minArea }
   * returns { width, height, d, mask, loops, regions, coverage } */
  function maskTrace(img, opts) {
    opts = opts || {};
    /* W and H are LET, not const: a positive grow pads the grid so the
       expansion has somewhere to go, and everything downstream — fillHoles,
       labelRegions, the contour tracing — has to work on the padded grid.
       `padOff` carries the offset so the emitted path lands back in image
       coordinates. */
    let W = img.width, H = img.height, padOff = 0;
    let mask = maskOf(img, opts);
    // Order matters, and only in one direction: CONTRACTING can break a thin
    // wall open, and filling afterwards closes the hole that made — filling
    // first and contracting after leaves it open, which is a different picture
    // entirely (measured: 120 px vs 4581 on a thin annulus at grow -2).
    // Expanding commutes with hole filling; contracting does not.
    // Both run before the largest region is picked, so a pair of blobs that
    // grow() bridges is judged as one region rather than discarded as specks.
    if (opts.grow) {
      /* PAD before growing, and only here.
         ------------------------------------------------------------------
         `growMask` works on the W x H grid, which IS the image bounds, so an
         expansion has nowhere to go and the grown region is cut flat against
         the frame. Measured on a disc cropped by the left edge, expanded on
         the mask's own grid: 37 rows pinned flat at grow 0, 51 at 6, 65 at
         12, 81 at 20 — the flat run GROWS with the expansion, which is the
         opposite of what expanding means.
         Padding by the expand amount first fixes it completely: 0 rows pinned
         at every setting, reaching x = -6, -12, -20 in image coordinates.

         THIS IS THE TRACER, and it is the caller that WANTS the spill. A
         Filled shape or an Outline is a SHAPE, not a crop, and it should be
         free to grow past the picture it was traced from. The other caller,
         `pixSelGrow`, wants the opposite and clamps instead — see the note
         there. One change for both would be wrong. */
      const g = Math.abs(opts.grow) | 0;
      if (opts.grow > 0 && g > 0) {
        const PW = W + g*2, PH = H + g*2;
        const pad = new Uint8Array(PW * PH);
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++)
            if (mask[y*W + x]) pad[(y+g)*PW + (x+g)] = 1;
        const grown = growMask(pad, PW, PH, opts.grow);
        /* The grid handed on stays the PADDED one, and the offset travels with
           it so the contour lands in image coordinates. Cropping back to W x H
           here would undo the padding and restore the bug. */
        mask = grown; W = PW; H = PH; padOff = g;
      } else {
        mask = growMask(mask, W, H, opts.grow);
      }
    }
    if (opts.fillHoles) mask = fillHoles(mask, W, H);
    const regions = labelRegions(mask, W, H, 1).sizes.length;
    if (opts.largestOnly) mask = largestRegion(mask, W, H);
    let covered = countMask(mask);
    const eps = 0.4 + (opts.smoothness != null ? opts.smoothness : 0.5) * 3.5;
    const minArea = opts.minArea != null ? opts.minArea : Math.max(4, W * H * 0.0002);
    /* The mask comes back with the path. It is the same array this function
       already computed, handed over rather than recomputed, so a caller that
       wants a SELECTION out of a trace does not have to run the whole thing
       again — and cannot drift from the picture the dialog just previewed. */
    let { loops, d } = maskEdges(mask, W, H, { eps, minArea, smooth: opts.smooth !== false });
    /* Put everything back on the IMAGE grid before handing it over.
       The PATH keeps its spill — shifted, not cropped — because a Filled shape
       or an Outline is a shape and may extend past the picture it was traced
       from. That is the whole point of the padding.
       The MASK is cropped back, because the only thing that consumes it is a
       caller turning a trace into a pixel SELECTION, and a selection cannot
       reach outside the image: `maskBBox`, `cropToMask` and the 0..1
       normalisation of `imgMask` all assume the mask grid IS the image. So the
       two halves of the backlog decision — spill for the shape, clamp for the
       selection — are both satisfied here rather than left to the caller.
       `width`/`height` stay the image's, because every caller reads them as
       the image's and one of them would be right by accident. */
    if (padOff) {
      d = shiftPathD(d, -padOff, -padOff);
      const iw = img.width, ih = img.height;
      const crop = new Uint8Array(iw * ih);
      for (let y = 0; y < ih; y++)
        for (let x = 0; x < iw; x++)
          if (mask[(y + padOff) * W + (x + padOff)]) crop[y * iw + x] = 1;
      mask = crop; W = iw; H = ih;
      covered = countMask(mask);
    }
    return { width: W, height: H, d, mask, padOff,
             loops: loops.length, regions, coverage: covered / (W * H) };
  }

  /* ==========================================================================
   * BACKGROUND REMOVAL — backlog B3.6.
   *
   * Lives here because it is the same question the mask tracer asks, answered
   * in the other direction: which pixels are OUT. It reuses labelRegions and
   * distanceMap rather than growing a second copy of either.
   *
   * The important choice is CONNECTED vs everywhere. A plain colour key erases
   * every pixel near the key wherever it is — so keying a white backdrop also
   * punches holes through the white of an eye, a shirt, a sheet of paper. The
   * default keeps only the regions that reach the image border, which is what
   * "background" means. `everywhere` is offered for the cutout case where the
   * subject genuinely contains none of the key colour.
   * ======================================================================== */

  /** The most common colour around the border — a sensible key with no click.
      Sampled from the frame only, because a subject that fills the middle
      would otherwise outvote the thing being removed. */
  function edgeColor(img, band) {
    const { data, width: W, height: H } = img;
    const b = Math.max(1, Math.min(Math.floor(Math.min(W, H) / 2), band || 3));
    const buckets = new Map();
    const add = (x, y) => {
      const p = (y * W + x) * 4;
      if (data[p + 3] < 128) return;                  // already transparent
      // quantised to 16 levels per channel: exact-match voting on a photo's
      // noisy border returns a bucket of one
      const k = ((data[p] >> 4) << 8) | ((data[p + 1] >> 4) << 4) | (data[p + 2] >> 4);
      const e = buckets.get(k) || [0, 0, 0, 0];
      e[0] += data[p]; e[1] += data[p + 1]; e[2] += data[p + 2]; e[3]++;
      buckets.set(k, e);
    };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (x < b || y < b || x >= W - b || y >= H - b) add(x, y);
    let best = null;
    for (const e of buckets.values()) if (!best || e[3] > best[3]) best = e;
    if (!best) return [255, 255, 255];
    return [Math.round(best[0] / best[3]), Math.round(best[1] / best[3]), Math.round(best[2] / best[3])];
  }

  /* opts: { key:[r,g,b] (defaults to edgeColor), tolerance 0..1,
   *         everywhere (ignore the border-connected rule),
   *         feather (px of soft edge), shrink (px, eats a halo) }
   * Returns { data, width, height, removed } — `data` is a NEW buffer. */
  function removeBackground(img, opts) {
    opts = opts || {};
    const { data, width: W, height: H } = img;
    const key = opts.key || edgeColor(img);
    const tol = (opts.tolerance != null ? opts.tolerance : 0.18) * MAX_RGB_DIST;
    const bg = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < bg.length; i++, p += 4) {
      if (data[p + 3] < 128) { bg[i] = 1; continue; }   // already clear stays clear
      const dr = data[p] - key[0], dg = data[p + 1] - key[1], db = data[p + 2] - key[2];
      bg[i] = Math.sqrt(dr * dr + dg * dg + db * db) <= tol ? 1 : 0;
    }
    if (!opts.everywhere) {
      // Keep only the background regions that reach the frame. Without this a
      // white backdrop takes the whites INSIDE the subject with it.
      const { labels, touchesEdge } = labelRegions(bg, W, H, 1);
      for (let i = 0; i < bg.length; i++) {
        const L = labels[i];
        if (L >= 0 && !touchesEdge[L]) bg[i] = 0;
      }
    }
    // Shrinking eats the blended rim a matte leaves behind — the halo of
    // background colour that survives because those pixels are a MIX and match
    // neither side well enough.
    let cut = bg;
    if (opts.shrink > 0) cut = growMask(bg, W, H, opts.shrink);

    const out = new Uint8ClampedArray(data.length);
    out.set(data);
    const feather = Math.max(0, opts.feather || 0);
    if (feather > 0) {
      /* A hard alpha edge on a photograph reads as jagged, so alpha ramps
         across `feather` px INSIDE the subject. Measured from the cut mask, so
         the ramp follows the actual edge rather than the original key. */
      const d = distanceMap(cut, W, H, 0);
      for (let i = 0, p = 3; i < cut.length; i++, p += 4) {
        if (cut[i]) { out[p] = 0; continue; }
        const f = Math.min(1, d[i] / feather);
        out[p] = Math.round(out[p] * f);
      }
    } else {
      for (let i = 0, p = 3; i < cut.length; i++, p += 4) if (cut[i]) out[p] = 0;
    }
    let removed = 0;
    for (let i = 0; i < cut.length; i++) if (cut[i]) removed++;
    return { data: out, width: W, height: H, removed: removed / (W * H), key };
  }

  root.FCVectorize = { trace, quantize, contours, rdp, loopsToPathD, pathDToSubpaths,
                       fitContours, fitLoop, fitCorners, rdpKeepIdx, FIT_CORNER_COS,
                       FIT_PLACE_EPS, shiftPathD,
                       maskTrace, maskOf, maskEdges, edgeSimplifyEps,
                       imageStats, suggestSettings, photoScore, otsu, statStride,
                       mergePalette, paletteDist, PALETTE_MERGE_BELOW,
                       growMask, fillHoles, largestRegion, labelRegions,
                       distanceMap, hasAlpha, suggestSource, polyArea,
                       removeBackground, edgeColor };
})(typeof window !== "undefined" ? window : globalThis);

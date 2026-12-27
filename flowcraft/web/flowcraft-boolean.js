/* ============================================================================
 * FlowCraft Boolean — path clipping, curve fitting and region analysis.
 *
 * Extracted from flowcraft-pro.html so the geometry can be tested without a
 * canvas, and so the Shape Builder can be built on the same primitives rather
 * than a second, divergent copy.
 *
 * Three bugs this was written to fix:
 *
 *  1. CURVES CAME BACK AS POLYGONS. Flattening used a fixed 14 samples per
 *     cubic regardless of how big the curve was on screen, and — the real
 *     culprit — the RESULT was emitted as bare points with no bezier handles.
 *     However finely you sampled, the output was a polyline. fitHandles() now
 *     refits tangents onto the clipped outline, so a clipped circle is a circle
 *     again.
 *
 *  2. SUBTRACTING SEVERAL SHAPES BEHAVED LIKE XOR. Cutters were subtracted one
 *     at a time, and a cutter that sits entirely inside the base comes back as
 *     a reversed hole ring relying on even-odd fill. Two cutters that overlap
 *     each other each contribute a hole, even-odd flips twice over the shared
 *     area, and it stayed solid. subtractAll() unions the cutters into one
 *     region FIRST, so the overlap is a single hole.
 *
 *  3. LINES ABORTED THE WHOLE OPERATION. A 2-point open subpath has no area, so
 *     it produced no rings and the caller bailed with "one of the shapes can't
 *     be combined". usableRings() now reports which shapes have area so the
 *     caller can skip the rest and carry on.
 * ==========================================================================*/
(function (root) {
  "use strict";

  /* ---------- basics ---------- */
  function polyArea(P) {
    let a = 0;
    for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; a += P[i][0] * P[j][1] - P[j][0] * P[i][1]; }
    return a / 2;
  }
  function pointInPoly(pt, P) {
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  // even-odd across a whole set of rings — the fill rule the renderer uses
  function pointInRings(pt, rings) {
    let n = 0;
    for (const r of rings) if (pointInPoly(pt, r)) n++;
    return (n % 2) === 1;
  }

  /* ---------- adaptive curve flattening ----------
   * Subdivide until the control polygon is flat to within `tol` WORLD units,
   * instead of a fixed step count. A 20px curve gets a handful of points, a
   * 2000px one gets as many as it needs, and neither is guessed at. */
  function cubicAt(a, c1, c2, b, t) {
    const mt = 1 - t, A = mt * mt * mt, B = 3 * mt * mt * t, C = 3 * mt * t * t, D = t * t * t;
    return { x: A * a.x + B * c1.x + C * c2.x + D * b.x, y: A * a.y + B * c1.y + C * c2.y + D * b.y };
  }
  function _flat(a, c1, c2, b, tol) {
    // distance of the control points from the chord
    const dx = b.x - a.x, dy = b.y - a.y;
    const d1 = Math.abs((c1.x - b.x) * dy - (c1.y - b.y) * dx);
    const d2 = Math.abs((c2.x - b.x) * dy - (c2.y - b.y) * dx);
    const d = (d1 + d2) * (d1 + d2);
    return d < tol * (dx * dx + dy * dy);
  }
  function flattenCubic(a, c1, c2, b, tol, out, depth) {
    out = out || []; depth = depth || 0;
    tol = tol || 0.05;
    if (depth > 18 || _flat(a, c1, c2, b, tol)) { out.push([b.x, b.y]); return out; }
    const ab = { x: (a.x + c1.x) / 2, y: (a.y + c1.y) / 2 };
    const bc = { x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 };
    const cd = { x: (c2.x + b.x) / 2, y: (c2.y + b.y) / 2 };
    const abc = { x: (ab.x + bc.x) / 2, y: (ab.y + bc.y) / 2 };
    const bcd = { x: (bc.x + cd.x) / 2, y: (bc.y + cd.y) / 2 };
    const m = { x: (abc.x + bcd.x) / 2, y: (abc.y + bcd.y) / 2 };
    flattenCubic(a, ab, abc, m, tol, out, depth + 1);
    flattenCubic(m, bcd, cd, b, tol, out, depth + 1);
    return out;
  }

  /* ---------- simplification ---------- */
  function rdp(P, eps) {
    if (P.length < 5) return P;
    const d2seg = (p, a, b) => {
      const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1;
      let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2; t = Math.max(0, Math.min(1, t));
      return Math.hypot(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
    };
    const keep = new Array(P.length).fill(false);
    keep[0] = keep[P.length - 1] = true;
    const stack = [[0, P.length - 1]];
    while (stack.length) {
      const [i0, i1] = stack.pop();
      let best = -1, bd = eps;
      for (let i = i0 + 1; i < i1; i++) { const d = d2seg(P[i], P[i0], P[i1]); if (d > bd) { bd = d; best = i; } }
      if (best > 0) { keep[best] = true; stack.push([i0, best], [best, i1]); }
    }
    return P.filter((_, i) => keep[i]);
  }

  /* ---------- refit bezier handles ----------
   * A clipped outline arrives as points. Where consecutive points turn gently
   * we treat the run as a curve and give each point Catmull-Rom tangents
   * (handle length = chord/3, which reproduces a circle to about 0.03% of its
   * radius). Where the turn is sharp it is a real corner and gets no handles,
   * so a clipped rectangle keeps its right angles.
   * Returns [{x,y,hi,ho}] in the SAME coordinate space it was given. */
  function fitHandles(ring, opts) {
    opts = opts || {};
    const cornerDeg = opts.cornerDeg == null ? 32 : opts.cornerDeg;
    // `dot` below is cos(DEVIATION from straight): 1 = straight on, 0 = a right
    // angle. So a point is a corner when dot falls below cos(cornerDeg) —
    // measuring against (180 - cornerDeg) inverted the test and made every
    // corner smooth, rounding off clipped rectangles.
    const cosLimit = Math.cos(cornerDeg * Math.PI / 180);
    const n = ring.length;
    const out = ring.map(p => ({ x: p[0], y: p[1], hi: null, ho: null }));
    if (n < 3) return out;
    for (let i = 0; i < n; i++) {
      const p = ring[i], a = ring[(i - 1 + n) % n], b = ring[(i + 1) % n];
      const inx = p[0] - a[0], iny = p[1] - a[1];
      const oux = b[0] - p[0], ouy = b[1] - p[1];
      const li = Math.hypot(inx, iny), lo = Math.hypot(oux, ouy);
      if (li < 1e-9 || lo < 1e-9) continue;
      // turn angle: dot of the normalised incoming and outgoing directions
      const dot = (inx * oux + iny * ouy) / (li * lo);
      // Two measures, not one threshold. `crossing` is set by buildArrangement
      // on nodes where more than two edges meet — a vertex that only exists
      // because two inputs crossed, which is a corner however shallow the turn.
      // Everything else is still decided by the angle.
      if (p.crossing) continue;
      /* `arc` is set where the geometry KNOWS it made a curve — a stroke's
         round cap, for one. Simplification makes an arc's surviving points
         turn by more the tighter the radius: at r=48 an rdp pass at 0.35
         leaves 9.8 degrees between them, at r=7 it leaves 36.4, and the second
         one is past `cornerDeg`. So a small round end came back as a run of
         sharp corners while a big one looked fine — reported twice, from
         Outline Stroke and then from Shape Builder. The angle cannot tell a
         coarse curve from a corner. The point itself can, so it says so.
         A CROSSING still wins above: where two shapes meet is a corner at any
         angle, whatever the point sits on. */
      if (dot < cosLimit && !p.arc) continue;           // sharp corner → leave it sharp
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      out[i].hi = { x: -tx * li / 3, y: -ty * li / 3 };
      out[i].ho = { x: tx * lo / 3, y: ty * lo / 3 };
      out[i].sm = true;
    }
    return out;
  }

  /* ---------- Greiner–Hormann clipping ---------- */
  function ghClip(Pin, Qin, op) {
    const ccw = P => polyArea(P) < 0 ? P.slice().reverse() : P;
    const P = ccw(Pin), Q = ccw(Qin);
    const mk = poly => poly.map(p => ({ x: p[0], y: p[1], inter: false }));
    const A = mk(P), B = mk(Q);
    const segInt = (a1, a2, b1, b2) => {
      const d1x = a2.x - a1.x, d1y = a2.y - a1.y, d2x = b2.x - b1.x, d2y = b2.y - b1.y;
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) < 1e-12) return null;
      const t = ((b1.x - a1.x) * d2y - (b1.y - a1.y) * d2x) / den;
      const u = ((b1.x - a1.x) * d1y - (b1.y - a1.y) * d1x) / den;
      if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
      if (t < 1e-9 || t > 1 - 1e-9 || u < 1e-9 || u > 1 - 1e-9) return "degen";
      return { x: a1.x + t * d1x, y: a1.y + t * d1y, t, u };
    };
    const insA = new Map(), insB = new Map();
    let found = 0;
    for (let i = 0; i < A.length; i++) {
      for (let j = 0; j < B.length; j++) {
        const X = segInt(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length]);
        if (X === "degen") return null;
        if (X) {
          found++;
          const ia = { x: X.x, y: X.y, inter: true, alpha: X.t };
          const ib = { x: X.x, y: X.y, inter: true, alpha: X.u };
          ia.nb = ib; ib.nb = ia;
          if (!insA.has(i)) insA.set(i, []); insA.get(i).push(ia);
          if (!insB.has(j)) insB.set(j, []); insB.get(j).push(ib);
        }
      }
    }
    if (!found) {
      const inQ = pointInPoly(P[0], Q), inP = pointInPoly(Q[0], P);
      if (op === "union") return inQ ? [Q] : inP ? [P] : [P, Q];
      if (op === "intersect") return inQ ? [P] : inP ? [Q] : [];
      return inQ ? [] : inP ? [P, Q.slice().reverse()] : [P];
    }
    if (found % 2) return null;
    const link = (orig, ins) => {
      const nodes = [];
      for (let i = 0; i < orig.length; i++) {
        nodes.push(orig[i]);
        const l = ins.get(i);
        if (l) { l.sort((a, b) => a.alpha - b.alpha); nodes.push(...l); }
      }
      nodes.forEach((n, i) => { n.next = nodes[(i + 1) % nodes.length]; n.prev = nodes[(i - 1 + nodes.length) % nodes.length]; });
      return nodes;
    };
    const nodesA = link(A, insA), nodesB = link(B, insB);
    const mark = (nodes, otherPoly, invert) => {
      let status = !pointInPoly([nodes[0].x, nodes[0].y], otherPoly);
      if (invert) status = !status;
      for (const n of nodes) if (n.inter) { n.entry = status; status = !status; }
    };
    mark(nodesA, Q, op === "union" || op === "subtract");
    mark(nodesB, P, op === "union");
    const res = [];
    let guard = 0;
    for (const start of nodesA) {
      if (!start.inter || start.done) continue;
      const ring = [];
      let cur = start;
      while (true) {
        if (++guard > 200000) return null;
        cur.done = true; if (cur.nb) cur.nb.done = true;
        ring.push([cur.x, cur.y]);
        if (cur.entry) { do { cur = cur.next; if (!cur.inter) ring.push([cur.x, cur.y]); } while (!cur.inter); }
        else { do { cur = cur.prev; if (!cur.inter) ring.push([cur.x, cur.y]); } while (!cur.inter); }
        cur.done = true; if (cur.nb) cur.nb.done = true;
        cur = cur.nb;
        if (cur === start) break;
      }
      if (ring.length >= 3 && Math.abs(polyArea(ring)) > 0.5) res.push(ring);
    }
    return res;
  }
  // retry with a tiny jitter: Greiner–Hormann can't cope with an intersection
  // landing exactly on a vertex, and nudging one polygon resolves it
  function polyBool(P, Q, op, rand) {
    const rnd = rand || Math.random;
    for (let attempt = 0; attempt < 5; attempt++) {
      const jig = attempt * 0.031;
      const q = attempt === 0 ? Q : Q.map(p => [p[0] + (rnd() - .5) * jig, p[1] + (rnd() - .5) * jig]);
      const r = ghClip(P, q, op);
      if (r) return r;
    }
    return null;
  }

  /* ---------- multi-polygon operations ---------- */
  // Merge a list of polygons into as few disjoint outlines as possible.
  function unionAll(polys, rand) {
    let acc = polys.filter(p => p && p.length >= 3).map(p => p.slice());
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 64) {
      changed = false;
      outer:
      for (let i = 0; i < acc.length; i++) {
        for (let j = i + 1; j < acc.length; j++) {
          const r = polyBool(acc[i], acc[j], "union", rand);
          if (!r) continue;
          // a disjoint pair comes back as the two originals — that isn't a merge
          if (r.length === 2 && !pointInPoly(acc[j][0], acc[i]) && !pointInPoly(acc[i][0], acc[j])) continue;
          acc.splice(j, 1); acc.splice(i, 1, ...r);
          changed = true;
          break outer;
        }
      }
    }
    return acc;
  }

  /* Cut every cutter out of the base.
   *
   * The set identity that matters:   result = outer \ (existingHoles ∪ cutters)
   *
   * The old code appended the base's existing holes to the result UNCHANGED and
   * relied on even-odd fill. So if a cutter overlapped a hole the shape already
   * had — which is exactly what happens the second time you subtract from the
   * same shape — the hole ring and the new cut ring both covered that area,
   * even-odd flipped twice, and the region you had asked to remove came back
   * SOLID. That is the XOR behaviour: measured at ~35% of the intended cut-away
   * area on a donut plus one overlapping cutter.
   *
   * Unioning the holes together WITH the cutters first makes the shared area a
   * single ring, so it is removed once and stays removed. */
  function subtractAll(baseRings, cutterRings, rand) {
    const base = (baseRings || []).filter(r => r && r.length >= 3);
    if (!base.length) return [];
    // the outer boundary is the ring enclosing the most area; the rest are holes
    let oi = 0;
    for (let i = 1; i < base.length; i++) if (Math.abs(polyArea(base[i])) > Math.abs(polyArea(base[oi]))) oi = i;
    const outer = base[oi];
    const holes = base.filter((_, i) => i !== oi);
    const cutters = (cutterRings || []).filter(r => r && r.length >= 3);
    if (!cutters.length && !holes.length) return [outer];
    const removed = unionAll(holes.concat(cutters), rand);
    if (!removed.length) return [outer];
    let polys = [outer];
    for (const B of removed) {
      const next = [];
      for (const p of polys) {
        const r = polyBool(p, B, "subtract", rand);
        if (r) next.push(...r); else next.push(p);
      }
      polys = next;
    }
    return polys;
  }

  /* What lies inside EVERY shape, each judged even-odd over its own rings, so a
   * hole stays a hole and a shape made of several pieces keeps them all. It used
   * to compare only the biggest ring of each shape: a ring came back as a disc. */
  function intersectAll(ringSets) {
    const sets = (ringSets || []).map(rs => (rs || []).filter(r => r && r.length >= 3));
    if (!sets.length || sets.some(rs => !rs.length)) return [];
    const arr = buildArrangement([].concat(...sets));
    const keep = [];
    arr.faces.forEach((f, i) => {
      const at = _pointInFace(arr, f);
      if (at && sets.every(rs => pointInRings(at, rs))) keep.push(i);
    });
    if (!keep.length) return [];
    // faces that touch are merged together, the others stay pieces of their own
    const up = new Map(keep.map(i => [i, i])), root = i => { while (up.get(i) !== i) i = up.get(i); return i; };
    const owner = new Map();
    for (const i of keep) for (const [u, v] of arr.faces[i].edges) for (const n of [u, v]) {
      if (owner.has(n)) { const a = root(i), b = root(owner.get(n)); if (a !== b) up.set(a, b); } else owner.set(n, i);
    }
    const groups = new Map();
    for (const i of keep) { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
    const out = [];
    for (const g of groups.values()) for (const r of mergeFaces(arr, g)) if (r.length >= 3) out.push(r);
    return out;
  }

  /* A point of a face that is not inside one of the faces nested in it. */
  function _pointInFace(arr, f) {
    const free = q => pointInPoly(q, f.ring) && !(f.children || []).some(c => pointInPoly(q, arr.faces[c].ring));
    const c = _pointInside(f.ring);
    if (c && free(c)) return c;
    for (const d of [0.01, 0.2, 1, 0.001]) for (let i = 0; i < f.ring.length; i++) {
      const a = f.ring[i], b = f.ring[(i + 1) % f.ring.length];
      let nx = a[1] - b[1], ny = b[0] - a[0];
      const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
      for (const s of [d, -d]) { const q = [(a[0] + b[0]) / 2 + nx * s, (a[1] + b[1]) / 2 + ny * s]; if (free(q)) return q; }
    }
    return null;
  }

  /* A shape contributes to a boolean only if it encloses area. A line is two
   * points with none — it used to produce no rings and abort the whole
   * operation instead of simply being left out. */
  function usableRings(ringSets) {
    const usable = [], skipped = [];
    ringSets.forEach((rs, i) => {
      const solid = (rs || []).filter(r => r && r.length >= 3 && Math.abs(polyArea(r)) > 1e-6);
      if (solid.length) usable.push({ index: i, rings: solid }); else skipped.push(i);
    });
    return { usable, skipped };
  }

  /* ==========================================================================
   * PLANAR ARRANGEMENT — the Shape Builder's foundation.
   *
   * Given a set of flattened rings, cut every segment at every crossing, build
   * a graph of the resulting nodes and edges, then walk that graph into FACES:
   * the individual enclosed regions you can hover, click and merge.
   *
   * Merging is done on the GRAPH, not with another boolean pass: an edge shared
   * by two chosen faces is interior and drops out, and what remains chains into
   * the outline. That is exact — no tolerance, no jitter, no chance of the
   * degenerate-vertex failures that plague polygon clipping when the inputs
   * share edges exactly, which after splitting they always do.
   * ======================================================================== */

  const _key = (x, y, q) => Math.round(x / q) + "," + Math.round(y / q);

  function _segInt(a1, a2, b1, b2) {
    const d1x = a2[0] - a1[0], d1y = a2[1] - a1[1];
    const d2x = b2[0] - b1[0], d2y = b2[1] - b1[1];
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-12) return null;                  // parallel or collinear
    const t = ((b1[0] - a1[0]) * d2y - (b1[1] - a1[1]) * d2x) / den;
    const u = ((b1[0] - a1[0]) * d1y - (b1[1] - a1[1]) * d1x) / den;
    if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
    return { t, u, x: a1[0] + t * d1x, y: a1[1] + t * d1y };
  }

  function buildArrangement(rings, opts) {
    opts = opts || {};
    const quant = opts.quant || 1e-4;                        // node-merging grid
    const segs = [];
    for (const r of (rings || [])) {
      if (!r || r.length < 3) continue;
      for (let i = 0; i < r.length; i++) segs.push([r[i], r[(i + 1) % r.length]]);
    }
    /* Open polylines contribute EDGES but no region of their own — a line laid
       across a circle divides it in two, exactly as it does in Illustrator.
       They can't be passed as rings: a ring is closed implicitly, which would
       join the line's last point back to its first and fence off a sliver that
       was never drawn. The stubs that stick out past the artwork end up as
       slits in the unbounded face, which is discarded. */
    for (const r of (opts.open || [])) {
      if (!r || r.length < 2) continue;
      for (let i = 0; i < r.length - 1; i++) segs.push([r[i], r[i + 1]]);
    }
    if (!segs.length) return { nodes: [], edges: [], faces: [] };

    // 1. every crossing, plus T-junctions where a vertex lands on a segment
    const cuts = segs.map(() => []);
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const X = _segInt(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
        if (!X) continue;
        if (X.t > 1e-9 && X.t < 1 - 1e-9) cuts[i].push(X.t);
        if (X.u > 1e-9 && X.u < 1 - 1e-9) cuts[j].push(X.u);
      }
    }

    // 2. nodes
    const nodes = [], nodeIx = new Map();
    /* `src` is the INPUT point this node stands for, when there is one. Its
       marks come with it — today that means `arc`, set by whatever built the
       geometry to say "these points lie on a curve, do not judge them by the
       turn angle". Nodes were fresh [x, y] pairs before, so every such mark
       died here: traced end to end, rdp kept 61 of 61 marks and mergeFaces
       emitted the node objects untouched, but 0 of 657 nodes carried anything.
       One gap, and this was it. A node reached from several inputs keeps the
       mark if ANY of them had it — a curve meeting a straight edge is still a
       curve on the curve's side. */
    const nodeOf = (x, y, src) => {
      const k = _key(x, y, quant);
      let i = nodeIx.get(k);
      if (i === undefined) { i = nodes.length; nodes.push([x, y]); nodeIx.set(k, i); }
      if (src && src.arc) nodes[i].arc = true;
      return i;
    };

    // 3. edges, split at the cuts, deduped
    const edgeIx = new Map(), edges = [];
    const addEdge = (a, b) => {
      if (a === b) return;
      const k = a < b ? a + "_" + b : b + "_" + a;
      if (edgeIx.has(k)) return;
      edgeIx.set(k, edges.length); edges.push([a, b]);
    };
    for (let i = 0; i < segs.length; i++) {
      const [A, Bp] = segs[i];
      const ts = [0, ...cuts[i].sort((x, y) => x - y), 1];
      let prev = nodeOf(A[0], A[1], A);
      for (let k = 1; k < ts.length; k++) {
        if (ts[k] - ts[k - 1] < 1e-12) continue;
        const x = A[0] + (Bp[0] - A[0]) * ts[k], y = A[1] + (Bp[1] - A[1]) * ts[k];
        const cur = nodeOf(x, y);
        addEdge(prev, cur);
        prev = cur;
      }
    }

    // 4. adjacency, sorted by angle around each node
    const adj = nodes.map(() => []);
    for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
    const ang = (from, to) => Math.atan2(nodes[to][1] - nodes[from][1], nodes[to][0] - nodes[from][0]);
    for (let i = 0; i < adj.length; i++) adj[i].sort((p, q) => ang(i, p) - ang(i, q));

    /* A node where MORE THAN TWO edges meet did not come from any input ring:
       it exists because two of them crossed, and a crossing is a CORNER at any
       angle. fitHandles cannot tell that from the turn alone — a knife cut
       running 31.26 degrees across a rectangle's bottom edge is a 31.26-degree
       turn, under the 32-degree threshold, and came back blended into a bow
       while the 58.74-degree corner at the other end of the same cut survived.
       Reported from a browser, with screenshots.

       The threshold is NOT the thing to move: lowering it to catch 31.26
       breaks the next cut at 24, and it exists in the first place because
       clipped circles came back faceted without it. This is the second
       measure, and it is free — the arrangement already knows.

       Marked on the NODE, which mergeFaces pushes into its rings by reference,
       so the mark reaches the fitter with no parallel array to keep in step
       through mergeFaces, ringsToPieces and rdp. Nodes are always freshly
       allocated by nodeOf, so no caller's input ring is ever touched. */
    for (let i = 0; i < adj.length; i++) if (adj[i].length > 2) nodes[i].crossing = true;

    // 5. walk every directed edge into a face. At each node we take the
    //    neighbour immediately clockwise from where we came in, which traces
    //    each bounded face exactly once (plus the unbounded outer face).
    const visited = new Set();
    const faces = [];
    for (const [a0, b0] of edges) {
      for (const [s, e] of [[a0, b0], [b0, a0]]) {
        if (visited.has(s + "_" + e)) continue;
        const ring = [], eids = [];
        let u = s, v = e, guard = 0;
        while (guard++ < edges.length * 4 + 8) {
          visited.add(u + "_" + v);
          ring.push(nodes[u]);
          eids.push([u, v]);
          const ns = adj[v];
          const idx = ns.indexOf(u);
          const nxt = ns[(idx - 1 + ns.length) % ns.length];
          u = v; v = nxt;
          if (u === s && v === e) break;
        }
        if (ring.length >= 3) {
          const area = polyArea(ring);
          // the unbounded face comes out with the opposite orientation
          if (area > 0) faces.push({ ring, edges: eids, area });
        }
      }
    }
    faces.sort((x, y) => x.area - y.area);                   // small regions first: easier to hit

    /* Nesting. A shape drawn wholly inside another shares no edges with it, so
       it lands in a separate graph component and the edge walk can't see it —
       concentric circles came out as two discs rather than a disc and an
       annulus, and selecting the annulus lost its hole. Work out which face
       encloses which, so a face's true REGION is its ring minus its immediate
       children. */
    for (const f of faces) f.children = [];
    for (let i = 0; i < faces.length; i++) {
      const pt = _pointInside(faces[i].ring);
      faces[i].parent = -1;
      if (!pt) continue;
      for (let j = i + 1; j < faces.length; j++)             // sorted ascending: parents are bigger
        if (pointInPoly(pt, faces[j].ring)) { faces[i].parent = j; break; }
      if (faces[i].parent >= 0) faces[faces[i].parent].children.push(i);
    }
    return { nodes, edges, faces };
  }

  /* A point strictly inside a ring. The centroid works for convex rings and
     fails for concave ones, so fall back to nudging just off an edge. */
  function _pointInside(ring) {
    let cx = 0, cy = 0;
    for (const p of ring) { cx += p[0]; cy += p[1]; }
    cx /= ring.length; cy /= ring.length;
    if (pointInPoly([cx, cy], ring)) return [cx, cy];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      let nx = -(b[1] - a[1]), ny = b[0] - a[0];
      const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
      for (const s of [0.01, -0.01, 0.2, -0.2]) {
        const q = [mx + nx * s, my + ny * s];
        if (pointInPoly(q, ring)) return q;
      }
    }
    return null;
  }

  /* Which face contains this point? Smallest first, so a region nested inside
     another still wins. */
  function faceAt(arr, x, y) {
    for (let i = 0; i < arr.faces.length; i++)
      if (pointInPoly([x, y], arr.faces[i].ring)) return i;
    return -1;
  }

  /* Merge chosen faces into outline rings by dropping shared edges. */
  function mergeFaces(arr, indices) {
    const chosen = new Set(indices);
    const dir = new Set();
    const extraHoles = [];
    // Does this face share any node with its parent? If not it's a wholly
    // separate component (a shape drawn inside another), and edge cancellation
    // can never reconcile the two.
    const detached = (f) => {
      if (!f || f.parent < 0) return false;
      const pn = new Set();
      for (const [u, v] of arr.faces[f.parent].edges) { pn.add(u); pn.add(v); }
      return !f.edges.some(([u, v]) => pn.has(u) || pn.has(v));
    };
    for (const i of indices) {
      const f = arr.faces[i];
      if (!f) continue;
      // If a detached nested face is chosen ALONGSIDE the face containing it,
      // the boundary between them is interior to the merged region and must
      // vanish. Left in, it read as a hole and the middle punched out.
      const swallowed = detached(f) && chosen.has(f.parent);
      if (!swallowed) for (const [u, v] of f.edges) dir.add(u + "_" + v);
      // A nested face that was NOT chosen is a hole in this one. Reversed, so
      // even-odd reads it as a hole rather than a second outline.
      for (const c of (f.children || []))
        if (!chosen.has(c) && detached(arr.faces[c])) extraHoles.push(arr.faces[c].ring.slice().reverse());
    }
    // an edge with both directions present is interior to the selection
    const boundary = new Map();
    for (const k of dir) {
      const [u, v] = k.split("_").map(Number);
      if (dir.has(v + "_" + u)) continue;
      if (!boundary.has(u)) boundary.set(u, []);
      boundary.get(u).push(v);
    }
    /* Chain the boundary edges into loops. Where several boundary edges meet at
       one node — two chosen regions touching at a single corner — picking any
       of them fuses the two loops into a figure-eight. Take the edge
       immediately clockwise from the way we came in, the same rule the face
       walk uses, and the loops stay separate. */
    const nodes = arr.nodes;
    const pick = (prev, u) => {
      const outs = boundary.get(u);
      if (!outs || !outs.length) return -1;
      if (outs.length === 1 || prev == null) return 0;
      const base = Math.atan2(nodes[prev][1] - nodes[u][1], nodes[prev][0] - nodes[u][0]);
      let best = 0, bestD = Infinity;
      outs.forEach((v, i) => {
        let d = base - Math.atan2(nodes[v][1] - nodes[u][1], nodes[v][0] - nodes[u][0]);
        d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (d < 1e-9) d += 2 * Math.PI;
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    };
    const rings = [];
    while (boundary.size) {
      const start = boundary.keys().next().value;
      let u = start, prev = null, ring = [], guard = 0;
      while (guard++ < arr.edges.length * 4 + 8) {
        const outs = boundary.get(u);
        const i = pick(prev, u);
        if (i < 0) break;
        const v = outs.splice(i, 1)[0];
        if (!outs.length) boundary.delete(u);
        ring.push(nodes[u]);
        prev = u; u = v;
        if (u === start) break;
      }
      if (ring.length >= 3) rings.push(ring);
    }
    return rings.concat(extraHoles);
  }

  root.FCBool = { polyArea, pointInPoly, pointInRings, cubicAt, flattenCubic, rdp,
                  fitHandles, ghClip, polyBool, unionAll, subtractAll, intersectAll, usableRings,
                  buildArrangement, faceAt, mergeFaces };
})(typeof window !== "undefined" ? window : globalThis);

/* ============================================================================
 * FlowCraft Puppet — As-Rigid-As-Possible (ARAP) mesh deformation over a
 * Photoshop-style triangulated silhouette.
 *
 * Given a PNG cutout we build a mesh that follows the OPAQUE OUTLINE precisely:
 *
 *   1. traceContours()  marching-squares the alpha mask into closed outlines
 *                       (outer boundaries AND holes), sub-pixel accurate.
 *   2. simplifyPath()   Douglas-Peucker drops the pixel staircase but keeps
 *                       every real corner.
 *   3. resamplePath()   re-spaces the outline so no boundary edge is longer
 *                       than `spacing` — these become the mesh's boundary.
 *   4. a hex lattice of interior points is dropped inside the silhouette, kept
 *      clear of the outline so triangles come out near-equilateral.
 *   5. delaunay()       Bowyer-Watson triangulates the whole point set.
 *   6. triangles whose interior is mostly transparent are discarded, so the
 *      mesh stops AT the alpha edge instead of overshooting it, and never
 *      bridges the gap between two limbs.
 *
 * The result is the tight triangular cover Photoshop's Puppet Warp shows —
 * not a blocky grid of whole cells hanging outside the cutout.
 *
 * Deformation is edge-preserving ARAP: each iteration fits a rotation per
 * vertex neighbourhood, then does a stiff position update pulling every edge
 * back to its rest length, so a long limb rotates rigidly instead of stretching.
 *
 * Pure + canvas-free so all of it is unit-testable.
 *
 * NOTE: this file is inlined VERBATIM into flowcraft-poster.html so the editor
 * still works from file://. It keeps its own IIFE scope there — do NOT flatten
 * it, or its helpers collide with same-named helpers elsewhere on the page.
 * tests/puppet.test.mjs asserts the inlined copy matches this file byte for byte.
 * ==========================================================================*/
(function (root) {
  "use strict";

  function finish(verts, tris, extra) {
    const nbrs = verts.map(() => new Set());
    for (const [a, b, c] of tris) {
      nbrs[a].add(b); nbrs[a].add(c);
      nbrs[b].add(a); nbrs[b].add(c);
      nbrs[c].add(a); nbrs[c].add(b);
    }
    const rest = verts.map(p => ({ x: p.x, y: p.y }));
    const nbrArr = nbrs.map(s => [...s]);
    const restLen = nbrArr.map((ns, i) => ns.map(j => Math.hypot(rest[i].x - rest[j].x, rest[i].y - rest[j].y)));
    return Object.assign({ verts, rest, tris, nbrs: nbrArr, restLen }, extra);
  }

  function buildMesh(w, h, cols, rows) {
    cols = Math.max(1, cols | 0); rows = Math.max(1, rows | 0);
    const verts = [];
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c <= cols; c++) verts.push({ x: (c / cols) * w, y: (r / rows) * h });
    const idx = (c, r) => r * (cols + 1) + c;
    const tris = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const a = idx(c, r), b = idx(c + 1, r), cc = idx(c, r + 1), d = idx(c + 1, r + 1);
        tris.push([a, b, cc], [b, d, cc]);
      }
    return finish(verts, tris, { cols, rows, w, h });
  }

  /* ---------------- 1. contour tracing (marching squares) ----------------
   * Cell corners are pixel centres; contour vertices land on edge midpoints,
   * so the outline is half-pixel accurate. Segments are emitted with the
   * opaque side always on the LEFT of travel, which makes every contour a
   * closed loop we can chain deterministically. Holes come out too.        */
  const _MS = {
    1: [["B", "L"]],                    2: [["R", "B"]],
    3: [["R", "L"]],                    4: [["T", "R"]],
    5: [["T", "R"], ["B", "L"]],        6: [["T", "B"]],
    7: [["T", "L"]],                    8: [["L", "T"]],
    9: [["B", "T"]],                   10: [["L", "T"], ["R", "B"]],
    11: [["R", "T"]],                  12: [["L", "R"]],
    13: [["B", "R"]],                  14: [["L", "B"]],
  };

  // `inside(x,y)` → truthy for opaque. box limits the scan (component bbox).
  function traceContours(inside, box) {
    const x0 = box.x0, y0 = box.y0, x1 = box.x1, y1 = box.y1;
    const segs = new Map();                       // "x|y" → [endpoints]
    const key = (x, y) => x + "|" + y;
    for (let y = y0 - 1; y <= y1; y++) {
      for (let x = x0 - 1; x <= x1; x++) {
        const a = inside(x, y) ? 8 : 0, b = inside(x + 1, y) ? 4 : 0;
        const c = inside(x + 1, y + 1) ? 2 : 0, d = inside(x, y + 1) ? 1 : 0;
        const code = a + b + c + d;
        if (code === 0 || code === 15) continue;
        const P = { T: [x + 0.5, y], R: [x + 1, y + 0.5], B: [x + 0.5, y + 1], L: [x, y + 0.5] };
        for (const [from, to] of _MS[code]) {
          const f = P[from], t = P[to], k = key(f[0], f[1]);
          let arr = segs.get(k);
          if (!arr) { arr = []; segs.set(k, arr); }
          arr.push({ x: t[0], y: t[1] });
        }
      }
    }
    const loops = [];
    for (const [k, arr] of segs) {
      while (arr.length) {
        const bits = k.split("|");
        const sx = +bits[0], sy = +bits[1];
        const loop = [{ x: sx, y: sy }];
        let cur = arr.pop(), guard = 0, limit = segs.size + 8;
        while (guard++ < limit) {
          if (Math.abs(cur.x - sx) < 1e-9 && Math.abs(cur.y - sy) < 1e-9) break;   // closed
          loop.push(cur);
          const nxt = segs.get(key(cur.x, cur.y));
          if (!nxt || !nxt.length) break;                                          // open end
          cur = nxt.pop();
        }
        if (loop.length >= 3) loops.push(loop);
      }
    }
    return loops;
  }

  function polyArea(pts) {
    let s = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
      s += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
    return Math.abs(s) / 2;
  }

  /* ---------------- 2. Douglas-Peucker simplification -------------------- */
  function simplifyPath(pts, tol) {
    const n = pts.length;
    if (n < 3) return pts.slice();
    const keep = new Uint8Array(n); keep[0] = 1; keep[n - 1] = 1;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const seg = stack.pop(), i = seg[0], j = seg[1];
      if (j - i < 2) continue;
      const ax = pts[i].x, ay = pts[i].y;
      const dx = pts[j].x - ax, dy = pts[j].y - ay;
      const L = Math.hypot(dx, dy) || 1;
      let best = -1, bi = -1;
      for (let k = i + 1; k < j; k++) {
        const d = Math.abs((pts[k].x - ax) * dy - (pts[k].y - ay) * dx) / L;
        if (d > best) { best = d; bi = k; }
      }
      if (best > tol && bi > 0) { keep[bi] = 1; stack.push([i, bi], [bi, j]); }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
    return out;
  }

  /* ---------------- 3b. push the outline a hair outward ------------------
   * Simplification is allowed to deviate by up to `tol`, and it will happily
   * shave a flat edge INWARD by half a pixel — which leaves the outermost row
   * of opaque pixels outside the mesh, so the cutout loses its own edge when
   * it deforms. Nudging every outline point along its outward normal covers
   * that row. Segments run with the opaque side on the LEFT, so outward is the
   * right-hand normal (-dy, dx).                                            */
  function offsetOutward(pts, amount) {
    const n = pts.length, out = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
      let dx = b.x - a.x, dy = b.y - a.y;
      const L = Math.hypot(dx, dy) || 1;
      dx /= L; dy /= L;
      out[i] = { x: p.x - dy * amount, y: p.y + dx * amount };
    }
    return out;
  }

  /* ---------------- 3. even re-spacing along the outline ----------------- */
  function resamplePath(pts, maxLen, closed) {
    const n = pts.length, out = [];
    if (!n) return out;
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      out.push({ x: a.x, y: a.y });
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const k = Math.floor(d / maxLen);
      for (let s = 1; s <= k; s++) {
        const t = s / (k + 1);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    if (!closed) out.push({ x: pts[n - 1].x, y: pts[n - 1].y });
    return out;
  }

  /* ---------------- 4/5. Delaunay (Bowyer-Watson) ------------------------ */
  function _circum(ax, ay, bx, by, cx, cy) {
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    const dx = ax - ux, dy = ay - uy;
    return { x: ux, y: uy, r2: dx * dx + dy * dy };
  }

  function delaunay(pts) {
    const n = pts.length;
    if (n < 3) return [];
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const p of pts) {
      if (p.x < minx) minx = p.x; if (p.x > maxx) maxx = p.x;
      if (p.y < miny) miny = p.y; if (p.y > maxy) maxy = p.y;
    }
    const span = Math.max(maxx - minx, maxy - miny) || 1;
    const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, R = span * 25;
    const P = pts.slice();
    P.push({ x: cx - R, y: cy - R }, { x: cx + R, y: cy - R }, { x: cx, y: cy + R });
    const s0 = n, s1 = n + 1, s2 = n + 2;
    const mk = (a, b, c) => ({ a, b, c, cc: _circum(P[a].x, P[a].y, P[b].x, P[b].y, P[c].x, P[c].y) });
    let tris = [mk(s0, s1, s2)];
    // insert in a spatially coherent order so the "bad triangle" set stays small
    const order = pts.map((p, i) => i).sort((i, j) => {
      const bi = Math.floor(pts[i].y / span * 64), bj = Math.floor(pts[j].y / span * 64);
      if (bi !== bj) return bi - bj;
      return (bi & 1) ? pts[j].x - pts[i].x : pts[i].x - pts[j].x;
    });
    const edges = new Map();
    for (const pi of order) {
      const px = P[pi].x, py = P[pi].y;
      edges.clear();
      const kept = [];
      for (const t of tris) {
        const cc = t.cc;
        if (cc && (px - cc.x) * (px - cc.x) + (py - cc.y) * (py - cc.y) <= cc.r2 * (1 + 1e-9)) {
          const e = [[t.a, t.b], [t.b, t.c], [t.c, t.a]];
          for (const [u, v] of e) {
            const k = u < v ? u + "_" + v : v + "_" + u;
            if (edges.has(k)) edges.delete(k); else edges.set(k, [u, v]);
          }
        } else kept.push(t);
      }
      if (edges.size === 0) continue;                  // degenerate/duplicate point
      tris = kept;
      for (const [u, v] of edges.values()) tris.push(mk(u, v, pi));
    }
    const out = [];
    for (const t of tris) {
      if (t.a >= n || t.b >= n || t.c >= n) continue;  // touches the super-triangle
      out.push([t.a, t.b, t.c]);
    }
    return out;
  }

  /* ---------------- 6. silhouette mesh ----------------------------------- */
  // Shrink the mask before meshing. Tracing a 12 MP cutout pixel-by-pixel costs
  // a second and buys nothing: the outline only has to be accurate to well
  // under one mesh edge. A pixel of the reduced mask is opaque when enough of
  // the pixels it covers are, which keeps the outline centred on the true alpha
  // edge instead of dilating it outward.
  function _shrinkMask(mask, W, H, maxDim) {
    const s = Math.max(W, H) / maxDim;
    if (s <= 1.2) return { mask, W, H, sx: 1, sy: 1 };
    const sw = Math.max(1, Math.round(W / s)), sh = Math.max(1, Math.round(H / s));
    const fx = W / sw, fy = H / sh;
    const out = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      const y0 = Math.floor(y * fy), y1 = Math.min(H, Math.max(y0 + 1, Math.floor((y + 1) * fy)));
      for (let x = 0; x < sw; x++) {
        const x0 = Math.floor(x * fx), x1 = Math.min(W, Math.max(x0 + 1, Math.floor((x + 1) * fx)));
        let hit = 0, tot = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { tot++; if (mask[yy * W + xx]) hit++; }
        if (tot && hit / tot >= 0.35) out[y * sw + x] = 1;
      }
    }
    return { mask: out, W: sw, H: sh, sx: fx, sy: fy };
  }

  // mask: Uint8Array(W*H), 1 = opaque.
  function buildMeshFromMask(mask, W, H, spacing, opts) {
    opts = opts || {};
    spacing = Math.max(4, spacing | 0 || 24);
    const fullW = W, fullH = H;
    const shrunk = _shrinkMask(mask, W, H, Math.max(120, opts.traceMax || 700));
    mask = shrunk.mask; W = shrunk.W; H = shrunk.H;
    const SX = shrunk.sx, SY = shrunk.sy;
    spacing = Math.max(3, spacing / ((SX + SY) / 2));   // spacing in reduced pixels

    // ---- split into connected components so separate cutouts never bridge
    const label = new Int32Array(W * H);                // 0 = unlabelled, id+1 otherwise
    const boxes = [];
    const stack = new Int32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      if (!mask[i] || label[i]) continue;
      const id = boxes.length;
      const box = { x0: i % W, x1: i % W, y0: (i / W) | 0, y1: (i / W) | 0, n: 0 };
      let sp = 0; stack[sp++] = i; label[i] = id + 1;
      while (sp) {
        const q = stack[--sp], qx = q % W, qy = (q / W) | 0;
        box.n++;
        if (qx < box.x0) box.x0 = qx; if (qx > box.x1) box.x1 = qx;
        if (qy < box.y0) box.y0 = qy; if (qy > box.y1) box.y1 = qy;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = qx + dx, ny = qy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (mask[ni] && !label[ni]) { label[ni] = id + 1; stack[sp++] = ni; }
        }
      }
      boxes.push(box);
    }
    const minArea = Math.max(9, spacing * spacing * 0.5);
    const comps = boxes.map((b, i) => ({ id: i + 1, box: b })).filter(c => c.box.n >= minArea);
    if (!comps.length) return buildMesh(fullW, fullH, Math.max(2, Math.round(fullW / (spacing * SX))), Math.max(2, Math.round(fullH / (spacing * SY))));

    const verts = [], tris = [];
    let boundaryCount = 0;

    for (const comp of comps) {
      const id = comp.id, bx = comp.box;
      const isIn = (x, y) => (x >= 0 && y >= 0 && x < W && y < H) && label[y * W + x] === id;
      const isInF = (fx, fy) => isIn(Math.round(fx), Math.round(fy));

      // -- outline points
      const loops = traceContours(isIn, bx).filter(l => polyArea(l) >= minArea * 0.35);
      if (!loops.length) continue;
      const pts = [];
      const nBoundaryHere = [];
      for (const loop of loops) {
        // cap the tolerance near a pixel: that is all it takes to drop the
        // rasterisation staircase, and anything larger starts eating real corners
        const simp = simplifyPath(loop, Math.min(1, Math.max(0.5, spacing * 0.12)));
        const even = offsetOutward(resamplePath(simp, spacing, true), 0.75);
        for (const p of even) { pts.push(p); nBoundaryHere.push(true); }
      }
      const nBoundary = pts.length;
      boundaryCount += nBoundary;

      // -- interior points on a hex lattice, held clear of the outline so the
      //    triangles near the edge stay well-shaped
      const cell = spacing;
      const gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2;
      const buckets = new Map();
      const bkey = (x, y) => (Math.floor(y / cell) * gw + Math.floor(x / cell));
      const addBucket = (p, i) => {
        const k = bkey(p.x, p.y);
        let a = buckets.get(k); if (!a) { a = []; buckets.set(k, a); }
        a.push(i);
      };
      pts.forEach((p, i) => addBucket(p, i));
      const tooClose = (x, y, minD) => {
        const cx0 = Math.floor(x / cell), cy0 = Math.floor(y / cell), m2 = minD * minD;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const a = buckets.get((cy0 + dy) * gw + (cx0 + dx));
          if (!a) continue;
          for (const i of a) {
            const ex = pts[i].x - x, ey = pts[i].y - y;
            if (ex * ex + ey * ey < m2) return true;
          }
        }
        return false;
      };
      // clearance disc: only place an interior point where a disc of this
      // radius is fully opaque, so no interior point lands on the alpha edge
      const clr = spacing * 0.55, ring = [];
      for (let k = 0; k < 8; k++) ring.push([Math.cos(k * Math.PI / 4) * clr, Math.sin(k * Math.PI / 4) * clr]);
      const rowH = spacing * 0.866;
      for (let r = 0, y = bx.y0; y <= bx.y1; r++, y = bx.y0 + r * rowH) {
        const off = (r & 1) ? spacing * 0.5 : 0;
        for (let x = bx.x0 + off; x <= bx.x1; x += spacing) {
          if (!isInF(x, y)) continue;
          let ok = true;
          for (const [ox, oy] of ring) if (!isInF(x + ox, y + oy)) { ok = false; break; }
          if (!ok) continue;
          if (tooClose(x, y, spacing * 0.72)) continue;
          pts.push({ x, y });
          addBucket(pts[pts.length - 1], pts.length - 1);
        }
      }
      if (pts.length < 3) continue;

      // -- triangulate, then keep only what actually covers opaque pixels
      const base = verts.length;
      const raw = delaunay(pts);
      const used = new Map();
      const maxEdge = spacing * 3.2;
      for (const [i0, i1, i2] of raw) {
        const A = pts[i0], B = pts[i1], C = pts[i2];
        const area = Math.abs((B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y)) / 2;
        if (area < 0.25) continue;
        const e0 = Math.hypot(B.x - A.x, B.y - A.y), e1 = Math.hypot(C.x - B.x, C.y - B.y), e2 = Math.hypot(A.x - C.x, A.y - C.y);
        if (Math.max(e0, e1, e2) > maxEdge) continue;                 // spans a gap
        if (!isInF((A.x + B.x + C.x) / 3, (A.y + B.y + C.y) / 3)) continue;   // centroid outside
        // area coverage: a triangle lying across a concavity fails this even
        // when its centroid happens to land on a sliver of opaque pixels
        let hit = 0, tot = 0;
        for (let a = 1; a <= 4; a++) for (let b = 1; a + b <= 5 && b <= 4; b++) {
          const c = 6 - a - b; if (c < 1) continue;
          const wA = a / 6, wB = b / 6, wC = c / 6;
          tot++;
          if (isInF(A.x * wA + B.x * wB + C.x * wC, A.y * wA + B.y * wB + C.y * wC)) hit++;
        }
        if (tot && hit / tot < 0.5) continue;
        for (const i of [i0, i1, i2]) if (!used.has(i)) { used.set(i, base + used.size); verts.push({ x: pts[i].x * SX, y: pts[i].y * SY }); }
        tris.push([used.get(i0), used.get(i1), used.get(i2)]);
      }
    }

    if (tris.length < 2) {
      return buildMesh(fullW, fullH, Math.max(2, Math.round(fullW / (spacing * SX))), Math.max(2, Math.round(fullH / (spacing * SY))));
    }
    // clamp to the image box: a boundary vertex can sit half a reduced pixel out
    for (const v of verts) {
      v.x = v.x < 0 ? 0 : v.x > fullW ? fullW : v.x;
      v.y = v.y < 0 ? 0 : v.y > fullH ? fullH : v.y;
    }
    return finish(verts, tris, { W: fullW, H: fullH, spacing: spacing * ((SX + SY) / 2), boundary: boundaryCount, cellsKept: tris.length });
  }

  /* ---------------- ARAP solve ------------------------------------------- */
  function arapPass(mesh, pos, pinned) {
    const rest = mesh.rest, nbrs = mesh.nbrs, restLen = mesh.restLen;
    const next = pos.map(p => ({ x: p.x, y: p.y }));
    for (let i = 0; i < pos.length; i++) {
      if (pinned[i]) continue;
      const ns = nbrs[i];
      if (!ns.length) continue;
      let a = 0, b = 0;
      for (const j of ns) {
        const rx = rest[i].x - rest[j].x, ry = rest[i].y - rest[j].y;
        const cx = pos[i].x - pos[j].x, cy = pos[i].y - pos[j].y;
        a += rx * cx + ry * cy; b += rx * cy - ry * cx;
      }
      const nrm = Math.hypot(a, b) || 1, cos = a / nrm, sin = b / nrm;
      let sx = 0, sy = 0;
      const rl = restLen[i];
      for (let k = 0; k < ns.length; k++) {
        const j = ns[k];
        let rx = rest[i].x - rest[j].x, ry = rest[i].y - rest[j].y;
        const len = Math.hypot(rx, ry) || 1, want = rl[k] / len;
        rx *= want; ry *= want;
        const rrx = cos * rx - sin * ry, rry = sin * rx + cos * ry;
        sx += pos[j].x + rrx; sy += pos[j].y + rry;
      }
      next[i].x = sx / ns.length; next[i].y = sy / ns.length;
    }
    return next;
  }

  /* In-place Gauss-Seidel sweep with over-relaxation.
   *
   * arapPass above is Jacobi: it builds the next state entirely from the
   * previous one, so a pin's influence advances exactly ONE vertex per
   * iteration. On a figure ~40 vertices tall that means dragging the shoulder
   * barely moved the mid-back until hundreds of iterations had run — the pose
   * looked laggy and rubbery, and never actually converged in the budget.
   *
   * Sweeping in place lets a pin's influence cross the whole mesh in a single
   * pass, and alternating the sweep direction stops it biasing one end. The
   * over-relaxation factor then pushes each vertex slightly PAST its local
   * target, which roughly halves the remaining iteration count again. 1.6 is
   * comfortably inside the stable range for this energy; above ~1.9 it rings.
   */
  function arapSweep(mesh, pos, pinned, omega, reverse) {
    const rest = mesh.rest, nbrs = mesh.nbrs, restLen = mesh.restLen, n = pos.length;
    for (let s = 0; s < n; s++) {
      const i = reverse ? n - 1 - s : s;
      if (pinned[i]) continue;
      const ns = nbrs[i];
      if (!ns.length) continue;
      let a = 0, b = 0;
      for (const j of ns) {
        const rx = rest[i].x - rest[j].x, ry = rest[i].y - rest[j].y;
        const cx = pos[i].x - pos[j].x, cy = pos[i].y - pos[j].y;
        a += rx * cx + ry * cy; b += rx * cy - ry * cx;
      }
      const nrm = Math.hypot(a, b) || 1, cos = a / nrm, sin = b / nrm;
      let sx = 0, sy = 0;
      const rl = restLen[i];
      for (let k = 0; k < ns.length; k++) {
        const j = ns[k];
        let rx = rest[i].x - rest[j].x, ry = rest[i].y - rest[j].y;
        const len = Math.hypot(rx, ry) || 1, want = rl[k] / len;
        rx *= want; ry *= want;
        sx += pos[j].x + (cos * rx - sin * ry);
        sy += pos[j].y + (sin * rx + cos * ry);
      }
      pos[i].x += omega * (sx / ns.length - pos[i].x);
      pos[i].y += omega * (sy / ns.length - pos[i].y);
    }
    return pos;
  }

  /* opts.start — the previous frame's positions. Restarting from the rest pose
   * on every mousemove throws away all the convergence the drag has already
   * paid for; carrying it forward means a dozen sweeps per frame track the
   * pointer exactly, and the pose keeps converging as you drag. */
  function solve(mesh, pins, iterations, opts) {
    iterations = iterations || 120;
    opts = opts || {};
    const omega = opts.omega || 1.6;
    const start = opts.start;
    const pos = mesh.verts.map((p, i) => {
      const s = start && start[i];
      return (s && Number.isFinite(s.x) && Number.isFinite(s.y)) ? { x: s.x, y: s.y } : { x: p.x, y: p.y };
    });
    const pinned = mesh.verts.map(() => false);
    for (const pin of (pins || [])) {
      if (pin.index < 0 || pin.index >= pos.length) continue;
      pos[pin.index].x = pin.x; pos[pin.index].y = pin.y; pinned[pin.index] = true;
    }
    if (!(pins && pins.length)) return mesh.verts.map(p => ({ x: p.x, y: p.y }));   // no pins → rest
    for (let it = 0; it < iterations; it++) {
      arapSweep(mesh, pos, pinned, omega, it & 1);
      for (const pin of pins) if (pin.index >= 0 && pin.index < pos.length) { pos[pin.index].x = pin.x; pos[pin.index].y = pin.y; }
    }
    return pos;
  }

  function nearestVert(mesh, x, y, maxDist) {
    let best = -1, bd = (maxDist == null ? Infinity : maxDist * maxDist);
    for (let i = 0; i < mesh.verts.length; i++) {
      const dx = mesh.verts[i].x - x, dy = mesh.verts[i].y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function triangles(mesh) { return mesh.tris; }

  root.FCPuppet = { buildMesh, buildMeshFromMask, solve, arapPass, arapSweep, nearestVert, triangles,
                    traceContours, simplifyPath, resamplePath, delaunay, polyArea };
})(typeof window !== "undefined" ? window : globalThis);

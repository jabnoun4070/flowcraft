/* ============================================================================
 * FlowCraft Warp — mesh-warp geometry (pure, canvas-free, unit-testable).
 *
 * A control-point lattice sits over the image. The user drags points; the
 * lattice is then interpolated with a Catmull-Rom spline and tessellated into
 * a dense triangle mesh, so the warp comes out SMOOTH like Photoshop's rather
 * than showing one visible crease per control cell. Each triangle's pixels are
 * mapped from its ORIGINAL position to its DRAGGED position by the caller's
 * rasterizer; this module supplies the geometry those calls need.
 *
 *   FCWarp.buildGrid(cols, rows, w, h)   → {cols,rows,w,h, src:[{x,y}], dst:[{x,y}]}
 *   FCWarp.triangles(cols, rows)         → [[i0,i1,i2], ...] index triples
 *   FCWarp.tessellate(grid, sub)         → {src,dst,tris,cols,rows} dense smooth mesh
 *   FCWarp.sampleLattice(grid, u, v)     → {x,y} smooth point on the warped surface
 *   FCWarp.affineFromTriangles(s,d)      → {a,b,c,d,e,f} mapping src→dst
 *   FCWarp.resetDst(grid)                → dst := src (undo the warp)
 *
 * NOTE: this file is inlined VERBATIM into flowcraft-poster.html so the editor
 * still works from file://. It keeps its own IIFE scope there — do NOT flatten
 * it, or its helpers collide with same-named helpers elsewhere on the page
 * (that is exactly how `triangles` got shadowed and killed the Warp tool).
 * tests/warp.test.mjs asserts the inlined copy matches this file byte for byte.
 * ==========================================================================*/
(function (root) {
  "use strict";

  function buildGrid(cols, rows, w, h) {
    cols = Math.max(1, cols | 0); rows = Math.max(1, rows | 0);
    const src = [], dst = [];
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const x = (c / cols) * w, y = (r / rows) * h;
        src.push({ x, y }); dst.push({ x, y });
      }
    }
    return { cols, rows, w, h, src, dst };
  }

  // two triangles per cell, indexing into the (cols+1)*(rows+1) point array
  function triangles(cols, rows) {
    const tris = [];
    const idx = (c, r) => r * (cols + 1) + c;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = idx(c, r), b = idx(c + 1, r), cc = idx(c, r + 1), d = idx(c + 1, r + 1);
        tris.push([a, b, cc]);   // top-left triangle
        tris.push([b, d, cc]);   // bottom-right triangle
      }
    }
    return tris;
  }

  // ---- smooth lattice interpolation --------------------------------------
  // Uniform Catmull-Rom through the control points. The phantom points outside
  // the lattice are LINEARLY EXTRAPOLATED (2*P0 - P1) rather than clamped:
  // clamping bows the border cells, so an untouched grid would stop
  // reproducing the identity. Extrapolating keeps the identity exact.
  function _cr(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t +
                  (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                  (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }

  // control point (c,r) of a lattice, linearly extrapolated outside the edges
  function _ctrl(pts, cols, rows, c, r) {
    const cx = c < 0 ? 0 : c > cols ? cols : c;
    const ry = r < 0 ? 0 : r > rows ? rows : r;
    const p = pts[ry * (cols + 1) + cx];
    if (c === cx && r === ry) return p;
    let x = p.x, y = p.y;
    if (c < 0)         { const q = pts[ry * (cols + 1) + Math.min(1, cols)];        x += p.x - q.x; y += p.y - q.y; }
    else if (c > cols) { const q = pts[ry * (cols + 1) + Math.max(0, cols - 1)];    x += p.x - q.x; y += p.y - q.y; }
    if (r < 0)         { const q = pts[Math.min(1, rows) * (cols + 1) + cx];        x += p.x - q.x; y += p.y - q.y; }
    else if (r > rows) { const q = pts[Math.max(0, rows - 1) * (cols + 1) + cx];    x += p.x - q.x; y += p.y - q.y; }
    return { x, y };
  }

  // smooth surface point at normalised (u,v) ∈ [0,1] over grid.dst (or grid.src)
  function sampleLattice(grid, u, v, which) {
    const pts = which === "src" ? grid.src : grid.dst;
    const C = grid.cols, R = grid.rows;
    const gu = Math.min(C, Math.max(0, u * C));
    const gv = Math.min(R, Math.max(0, v * R));
    const c0 = Math.min(C - 1, Math.floor(gu)), r0 = Math.min(R - 1, Math.floor(gv));
    const tu = gu - c0, tv = gv - r0;
    const colX = [], colY = [];
    for (let k = -1; k <= 2; k++) {
      const p0 = _ctrl(pts, C, R, c0 - 1, r0 + k), p1 = _ctrl(pts, C, R, c0, r0 + k);
      const p2 = _ctrl(pts, C, R, c0 + 1, r0 + k), p3 = _ctrl(pts, C, R, c0 + 2, r0 + k);
      colX.push(_cr(p0.x, p1.x, p2.x, p3.x, tu));
      colY.push(_cr(p0.y, p1.y, p2.y, p3.y, tu));
    }
    return { x: _cr(colX[0], colX[1], colX[2], colX[3], tv),
             y: _cr(colY[0], colY[1], colY[2], colY[3], tv) };
  }

  // Dense render mesh: `sub` sub-cells per control cell along each axis.
  // src stays a perfectly uniform lattice over the region (so an untouched grid
  // rasterizes to the identity); dst is the smooth warped surface.
  function tessellate(grid, sub) {
    sub = Math.max(1, sub | 0 || 4);
    const C = grid.cols, R = grid.rows;
    const nx = C * sub, ny = R * sub;
    const ox = grid.src[0].x, oy = grid.src[0].y;      // region origin
    const src = [], dst = [];
    for (let j = 0; j <= ny; j++) {
      const v = j / ny;
      for (let i = 0; i <= nx; i++) {
        const u = i / nx;
        src.push({ x: ox + u * grid.w, y: oy + v * grid.h });
        dst.push(sampleLattice(grid, u, v));
      }
    }
    return { src, dst, tris: triangles(nx, ny), cols: nx, rows: ny };
  }

  // Solve for the affine matrix (a,b,c,d,e,f) with
  //   dstX = a*srcX + c*srcY + e
  //   dstY = b*srcX + d*srcY + f
  // from three point correspondences s[0..2] -> t[0..2].
  function affineFromTriangles(s, t) {
    const x0 = s[0].x, y0 = s[0].y, x1 = s[1].x, y1 = s[1].y, x2 = s[2].x, y2 = s[2].y;
    const det = x0 * (y1 - y2) - x1 * (y0 - y2) + x2 * (y0 - y1);
    if (Math.abs(det) < 1e-9) return null;   // degenerate source triangle
    const u0 = t[0].x, u1 = t[1].x, u2 = t[2].x, v0 = t[0].y, v1 = t[1].y, v2 = t[2].y;
    const a = (u0 * (y1 - y2) + u1 * (y2 - y0) + u2 * (y0 - y1)) / det;
    const c = (u0 * (x2 - x1) + u1 * (x0 - x2) + u2 * (x1 - x0)) / det;
    const e = (u0 * (x1 * y2 - x2 * y1) + u1 * (x2 * y0 - x0 * y2) + u2 * (x0 * y1 - x1 * y0)) / det;
    const b = (v0 * (y1 - y2) + v1 * (y2 - y0) + v2 * (y0 - y1)) / det;
    const d = (v0 * (x2 - x1) + v1 * (x0 - x2) + v2 * (x1 - x0)) / det;
    const f = (v0 * (x1 * y2 - x2 * y1) + v1 * (x2 * y0 - x0 * y2) + v2 * (x0 * y1 - x1 * y0)) / det;
    return { a, b, c, d, e, f };
  }

  // apply an affine to a point (mirrors canvas setTransform semantics)
  function applyAffine(m, p) {
    return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
  }

  function resetDst(grid) {
    for (let i = 0; i < grid.src.length; i++) { grid.dst[i].x = grid.src[i].x; grid.dst[i].y = grid.src[i].y; }
    return grid;
  }

  // index of the grid point nearest to (x,y) — for hit-testing drags
  function nearestPoint(grid, x, y, maxDist) {
    let best = -1, bd = (maxDist == null ? Infinity : maxDist * maxDist);
    for (let i = 0; i < grid.dst.length; i++) {
      const dx = grid.dst[i].x - x, dy = grid.dst[i].y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // ---- preset warp styles (Photoshop-like envelope warps) ----------------
  // Each style is a displacement of normalised (u,v)∈[0,1] given a bend b∈[-1,1].
  // P(u) is a parabola: 1 at the centre, 0 at the two ends.
  const _P = u => 1 - 4 * (u - 0.5) * (u - 0.5);
  function displace(name, u, v, b) {
    const cu = u - 0.5, cv = v - 0.5;
    const r = Math.min(1, Math.hypot(cu, cv) * 2);
    switch (name) {
      case "arc":        return [u, v - b * 0.45 * _P(u)];
      case "arcUpper":   return [u, v - b * 0.45 * _P(u) * (1 - v)];
      case "arcLower":   return [u, v - b * 0.45 * _P(u) * v];
      case "arch":       return [u, v - b * 0.45 * _P(u) * (1 - 0.55 * v)];
      case "bulge":      return [u, v + b * 0.45 * _P(u) * (2 * v - 1)];
      case "shellLower": return [0.5 + cu * (1 + b * 0.30 * v), v - b * 0.35 * _P(u) * v];
      case "shellUpper": return [0.5 + cu * (1 + b * 0.30 * (1 - v)), v - b * 0.35 * _P(u) * (1 - v)];
      case "flag":       return [u, v + b * 0.18 * Math.sin(2 * Math.PI * u)];
      case "wave":       return [u, v + b * 0.16 * Math.sin(3 * Math.PI * u)];
      case "fish":       return [u, 0.5 + cv * (1 - b * 0.55 * u) - b * 0.22 * _P(u)];
      case "rise":       return [u, v - b * 0.50 * u * u];
      case "fisheye":  { const s = 1 + b * 0.60 * (1 - r);      return [0.5 + cu * s, 0.5 + cv * s]; }
      case "inflate":  { const s = 1 + b * 0.45 * (1 - r * r);  return [0.5 + cu * s, 0.5 + cv * s]; }
      case "squeeze":    return [0.5 + cu * (1 - b * 0.50 * _P(v)), 0.5 + cv * (1 - b * 0.25 * _P(u))];
      case "twist":    { const rr = Math.hypot(cu, cv) / 0.707, a = b * 2.6 * (1 - Math.min(1, rr) * 0.75), co = Math.cos(a), si = Math.sin(a); return [0.5 + cu * co - cv * si, 0.5 + cu * si + cv * co]; }
      case "cylinder":   return [0.5 + cu * (1 + b * 0.30 * _P(v)), v];
      default:           return [u, v];   // "custom" / unknown → identity
    }
  }

  // list for the UI (value + label)
  const STYLES = [
    ["custom", "Custom"], ["arc", "Arc"], ["arcLower", "Arc Lower"], ["arcUpper", "Arc Upper"],
    ["arch", "Arch"], ["bulge", "Bulge"], ["shellLower", "Shell Lower"], ["shellUpper", "Shell Upper"],
    ["flag", "Flag"], ["wave", "Wave"], ["fish", "Fish"], ["rise", "Rise"],
    ["fisheye", "Fisheye"], ["inflate", "Inflate"], ["squeeze", "Squeeze"], ["twist", "Twist"], ["cylinder", "Cylinder"],
  ];

  // set grid.dst from a named style. orient "h" (default) or "v" (swaps axes).
  function styleGrid(grid, name, bend, orient) {
    const b = (bend || 0) / 100;
    const W = grid.w, H = grid.h;
    for (let i = 0; i < grid.src.length; i++) {
      const u = grid.src[i].x / W, v = grid.src[i].y / H;
      let uu, vv;
      if (orient === "v") { const o = displace(name, v, u, b); uu = o[1]; vv = o[0]; }
      else { const o = displace(name, u, v, b); uu = o[0]; vv = o[1]; }
      grid.dst[i].x = uu * W; grid.dst[i].y = vv * H;
    }
    return grid;
  }

  root.FCWarp = { buildGrid, triangles, tessellate, sampleLattice, affineFromTriangles, applyAffine, resetDst, nearestPoint, displace, styleGrid, STYLES };
})(typeof window !== "undefined" ? window : globalThis);

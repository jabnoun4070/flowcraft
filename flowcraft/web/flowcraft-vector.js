/* FlowCraft Vector: the geometry behind every drawing tool of Pro and Poster.
 *
 * A path is a list of contours { closed, segs }. A segment is an array of
 * numbers: 4 for a line (x0 y0 x1 y1), 8 for a cubic curve.
 *
 * How shapes are combined. The curves are turned into very fine chords on a
 * grid of whole numbers, so every "left or right?" is answered without rounding,
 * and the crossings are snapped until nothing crosses any more. The regions come
 * from that map. Each chord remembers which curve it came from and where, so
 * what is given back is made of pieces of the ORIGINAL curves, cut at the true
 * crossing. Two circles joined give eight points, not a polygon.
 *
 * No page, no canvas: it can be tested alone (checks/test_vector.mjs).
 */
(function (root) {
  "use strict";
  const { abs, min, max, sqrt, hypot, floor, ceil, round, atan2, PI, cos, sin, tan, acos } = Math;
  const K = 0.5522847498307936;

  /* ---------- one segment ---------- */
  const isLine = s => s.length === 4;
  const sx = s => s[0], sy = s => s[1];
  const ex = s => s[s.length - 2], ey = s => s[s.length - 1];
  function at(s, t) {
    if (s.length === 4) return [s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t];
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [a * s[0] + b * s[2] + c * s[4] + d * s[6], a * s[1] + b * s[3] + c * s[5] + d * s[7]];
  }
  function d1(s, t) {
    if (s.length === 4) return [s[2] - s[0], s[3] - s[1]];
    const u = 1 - t, a = 3 * u * u, b = 6 * u * t, c = 3 * t * t;
    return [a * (s[2] - s[0]) + b * (s[4] - s[2]) + c * (s[6] - s[4]), a * (s[3] - s[1]) + b * (s[5] - s[3]) + c * (s[7] - s[5])];
  }
  function d2(s, t) {
    if (s.length === 4) return [0, 0];
    const u = 1 - t;
    return [6 * u * (s[4] - 2 * s[2] + s[0]) + 6 * t * (s[6] - 2 * s[4] + s[2]), 6 * u * (s[5] - 2 * s[3] + s[1]) + 6 * t * (s[7] - 2 * s[5] + s[3])];
  }
  /* The direction at t, also where the curve starts with a handle of no length. */
  function dir(s, t) {
    let d = d1(s, t), l = hypot(d[0], d[1]);
    const size = max(abs(ex(s) - s[0]), abs(ey(s) - s[1]), s.length === 8 ? max(abs(s[2] - s[0]), abs(s[3] - s[1]), abs(s[4] - s[0]), abs(s[5] - s[1])) : 0) || 1;
    if (l < size * 1e-7) {
      const e = t < 0.5 ? 1e-3 : -1e-3, p = at(s, t), q = at(s, t + e);
      d = e > 0 ? [q[0] - p[0], q[1] - p[1]] : [p[0] - q[0], p[1] - q[1]]; l = hypot(d[0], d[1]);
    }
    return l > 0 ? [d[0] / l, d[1] / l] : [1, 0];
  }
  function sub(s, a, b) {
    if (s.length === 4) { const p = at(s, a), q = at(s, b); return [p[0], p[1], q[0], q[1]]; }
    if (a === 0 && b === 1) return s.slice();
    const o = new Array(8);
    for (let k = 0; k < 2; k++) {
      const p0 = s[k], p1 = s[k + 2], p2 = s[k + 4], p3 = s[k + 6];
      const bl = (x, y, z) => {
        const a1 = p0 + (p1 - p0) * x, a2 = p1 + (p2 - p1) * x, a3 = p2 + (p3 - p2) * x;
        const b1 = a1 + (a2 - a1) * y, b2 = a2 + (a3 - a2) * y;
        return b1 + (b2 - b1) * z;
      };
      o[k] = a === 0 ? p0 : bl(a, a, a); o[k + 2] = bl(a, a, b); o[k + 4] = bl(a, b, b); o[k + 6] = b === 1 ? p3 : bl(b, b, b);
    }
    return o;
  }
  const rev = s => s.length === 4 ? [s[2], s[3], s[0], s[1]] : [s[6], s[7], s[4], s[5], s[2], s[3], s[0], s[1]];
  function extremes(s) {                                     // where the curve turns back in x or y
    const out = [];
    if (s.length === 4) return out;
    for (let k = 0; k < 2; k++) {
      const a = s[k + 6] - 3 * s[k + 4] + 3 * s[k + 2] - s[k], b = 2 * (s[k + 4] - 2 * s[k + 2] + s[k]), c = s[k + 2] - s[k];
      if (abs(a) < 1e-12) { if (abs(b) > 1e-12) out.push(-c / b); }
      else { const D = b * b - 4 * a * c; if (D >= 0) { const q = sqrt(D); out.push((-b + q) / (2 * a), (-b - q) / (2 * a)); } }
    }
    return out.filter(t => t > 1e-9 && t < 1 - 1e-9);
  }
  function segBox(s) {
    let x1 = min(s[0], ex(s)), y1 = min(s[1], ey(s)), x2 = max(s[0], ex(s)), y2 = max(s[1], ey(s));
    for (const t of extremes(s)) { const p = at(s, t); x1 = min(x1, p[0]); x2 = max(x2, p[0]); y1 = min(y1, p[1]); y2 = max(y2, p[1]); }
    return [x1, y1, x2, y2];
  }
  function hullBox(s) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (let i = 0; i < s.length; i += 2) { x1 = min(x1, s[i]); x2 = max(x2, s[i]); y1 = min(y1, s[i + 1]); y2 = max(y2, s[i + 1]); }
    return [x1, y1, x2, y2];
  }
  const GX = [-0.9061798459386640, -0.5384693101056831, 0, 0.5384693101056831, 0.9061798459386640];
  const GW = [0.2369268850561891, 0.4786286704993665, 0.5688888888888889, 0.4786286704993665, 0.2369268850561891];
  function segLen(s, a, b) {
    if (a === undefined) { a = 0; b = 1; }
    if (s.length === 4) return hypot(s[2] - s[0], s[3] - s[1]) * (b - a);
    let L = 0; const n = 6, h = (b - a) / n;
    for (let i = 0; i < n; i++) { const m = a + h * (i + 0.5); for (let k = 0; k < 5; k++) { const d = d1(s, m + GX[k] * h / 2); L += GW[k] * hypot(d[0], d[1]) * h / 2; } }
    return L;
  }
  function tAtLen(s, len, total) {
    if (total === undefined) total = segLen(s);
    if (len <= 0) return 0; if (len >= total) return 1;
    if (s.length === 4) return len / total;
    let lo = 0, hi = 1, t = len / total;
    for (let i = 0; i < 24; i++) {
      const f = segLen(s, 0, t) - len; if (abs(f) < 1e-7 * total) break;
      if (f > 0) hi = t; else lo = t;
      const d = d1(s, t), v = hypot(d[0], d[1]), n = v > 1e-12 ? t - f / v : -1;
      t = n > lo && n < hi ? n : (lo + hi) / 2;
    }
    return t;
  }
  function nearestOnSeg(s, x, y) {
    if (s.length === 4) {
      const dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy;
      const t = L ? max(0, min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / L)) : 0, px = s[0] + dx * t, py = s[1] + dy * t;
      return { t, x: px, y: py, d: hypot(px - x, py - y) };
    }
    const N = 24, E = [], D = t => { const p = at(s, t); return (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y); };
    for (let i = 0; i <= N; i++) E.push(D(i / N));
    let T = 0, TD = Infinity; const keep = t => { const d = D(t); if (d < TD) { TD = d; T = t; } };
    for (let i = 0; i <= N; i++) {                           // every valley of the distance, not only the deepest sample
      if ((i && E[i - 1] < E[i]) || (i < N && E[i + 1] < E[i])) continue;
      keep(i / N); let lo = max(0, (i - 1) / N), hi = min(1, (i + 1) / N);
      while (hi - lo > 1e-4) { const a = lo + (hi - lo) * 0.382, b = lo + (hi - lo) * 0.618; if (D(a) < D(b)) hi = b; else lo = a; }
      let t = (lo + hi) / 2;
      for (let k = 0; k < 6; k++) {
        const p = at(s, t), a = d1(s, t), b = d2(s, t), ux = p[0] - x, uy = p[1] - y, f = ux * a[0] + uy * a[1], g = a[0] * a[0] + a[1] * a[1] + ux * b[0] + uy * b[1];
        if (abs(g) < 1e-14) break; const n = max(0, min(1, t - f / g)); if (abs(n - t) < 1e-12) { t = n; break; } t = n;
      }
      keep(t); keep((lo + hi) / 2);
    }
    const p = at(s, T); return { t: T, x: p[0], y: p[1], d: hypot(p[0] - x, p[1] - y) };
  }
  /* How many equal steps keep the chords within tol of the curve. */
  function steps(s, tol) {
    if (s.length === 4) return 1;
    const m = max(hypot(s[0] - 2 * s[2] + s[4], s[1] - 2 * s[3] + s[5]), hypot(s[2] - 2 * s[4] + s[6], s[3] - 2 * s[5] + s[7]));
    return max(1, min(400, ceil(sqrt(0.75 * m / tol))));
  }

  /* ---------- contours ---------- */
  const line = (a, b, c, d) => [a, b, c, d];
  function clean(contours) {                                 // no numbers that are not numbers, no segments without length
    const out = [];
    for (const c of contours || []) {
      const segs = [];
      for (const s of c.segs || []) {
        if (!s.every(Number.isFinite)) continue;
        if (s.length === 8) {
          const L = hypot(s[6] - s[0], s[7] - s[1]), h = max(hypot(s[2] - s[0], s[3] - s[1]), hypot(s[4] - s[6], s[5] - s[7]));
          if (L < 1e-9 && h < 1e-9) continue;
          const straight = L > 0 && [2, 4].every(k => {
            const v = (s[k] - s[0]) * (s[6] - s[0]) + (s[k + 1] - s[1]) * (s[7] - s[1]), n = (s[k] - s[0]) * (s[7] - s[1]) - (s[k + 1] - s[1]) * (s[6] - s[0]);
            return abs(n) <= 1e-9 * L * max(1, L) && v >= -1e-9 && v <= L * L * (1 + 1e-9);
          });
          segs.push(straight ? [s[0], s[1], s[6], s[7]] : s);
        } else if (hypot(s[2] - s[0], s[3] - s[1]) > 1e-9) segs.push(s);
      }
      if (segs.length) out.push({ closed: !!c.closed, segs });
    }
    return out;
  }
  /* Points with handles, as Pro and Poster keep them: { x, y, hi, ho }, the handles relative. */
  function fromPts(pts, closed, map) {
    const M = map || ((x, y) => [x, y]), n = pts.length, segs = [];
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n], p = M(a.x, a.y), q = M(b.x, b.y);
      if (!a.ho && !b.hi) segs.push([p[0], p[1], q[0], q[1]]);
      else {
        const c = a.ho ? M(a.x + a.ho.x, a.y + a.ho.y) : p, e = b.hi ? M(b.x + b.hi.x, b.y + b.hi.y) : q;
        segs.push([p[0], p[1], c[0], c[1], e[0], e[1], q[0], q[1]]);
      }
    }
    return { closed: !!closed, segs };
  }
  function toPts(c) {
    const n = c.segs.length, pts = [];
    if (!n) return pts;
    const h = (x, y) => hypot(x, y) > 1e-9 ? { x, y } : null;
    const put = (x, y, inS, outS) => {
      const p = { x, y, hi: inS && inS.length === 8 ? h(inS[4] - x, inS[5] - y) : null, ho: outS && outS.length === 8 ? h(outS[2] - x, outS[3] - y) : null };
      if (p.hi && p.ho) { const l = hypot(p.hi.x, p.hi.y) * hypot(p.ho.x, p.ho.y); if (-(p.hi.x * p.ho.x + p.hi.y * p.ho.y) / l > 0.99995) p.sm = true; }
      pts.push(p);
    };
    for (let i = 0; i < n; i++) put(c.segs[i][0], c.segs[i][1], i ? c.segs[i - 1] : c.closed ? c.segs[n - 1] : null, c.segs[i]);
    if (!c.closed) put(ex(c.segs[n - 1]), ey(c.segs[n - 1]), c.segs[n - 1], null);
    return pts;
  }
  function transform(contours, m) {                          // m = [a b c d e f], as in SVG
    return contours.map(c => ({ ...c, segs: c.segs.map(s => { const o = new Array(s.length); for (let i = 0; i < s.length; i += 2) { o[i] = m[0] * s[i] + m[2] * s[i + 1] + m[4]; o[i + 1] = m[1] * s[i] + m[3] * s[i + 1] + m[5]; } return o; }) }));
  }
  /* Any map of the plane: the curves are cut until the map is followed, then moved. */
  function deform(contours, f, tol) {
    tol = tol || 0.05;
    return contours.map(c => {
      const out = [];
      for (const s of c.segs) {
        const go = (a, b, depth) => {
          const g = t => { const p = at(s, t); return f(p[0], p[1]); };
          const h = (b - a) * 1e-3, p0 = g(a), p1 = g(b), q0 = g(a + h), q1 = g(b - h), k = (b - a) / 3 / h;
          const n = [p0[0], p0[1], p0[0] + (q0[0] - p0[0]) * k, p0[1] + (q0[1] - p0[1]) * k, p1[0] + (q1[0] - p1[0]) * k, p1[1] + (q1[1] - p1[1]) * k, p1[0], p1[1]];
          let bad = 0; for (const u of [0.25, 0.5, 0.75]) { const w = g(a + (b - a) * u), z = at(n, u); bad = max(bad, hypot(w[0] - z[0], w[1] - z[1])); }
          if (bad > tol && depth < 7) { const m = (a + b) / 2; go(a, m, depth + 1); go(m, b, depth + 1); } else out.push(n);
        };
        go(0, 1, 0);
      }
      return { closed: c.closed, segs: clean([{ segs: out }])[0]?.segs || [] };
    }).filter(c => c.segs.length);
  }
  function box(contours) {
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of contours) for (const s of c.segs) { const q = segBox(s); b = [min(b[0], q[0]), min(b[1], q[1]), max(b[2], q[2]), max(b[3], q[3])]; }
    return b[0] === Infinity ? null : { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] };
  }
  function areaOf(contours) {                                // with its sign, exact for curves
    let A = 0;
    for (const c of contours) {
      for (const s of c.segs) {
        if (s.length === 4) A += (s[0] * s[3] - s[2] * s[1]) / 2;
        else {
          const [a, b, p, q, r, t, x, y] = s;
          A += (a * (6 * q + 3 * t + y) + p * (-6 * b + 3 * t + 3 * y) + r * (-3 * b - 3 * q + 6 * y) + x * (-b - 3 * q - 6 * t)) / 20;
        }
      }
      const f = c.segs[0], l = c.segs[c.segs.length - 1];
      if (f && !c.closed) A += (ex(l) * f[1] - f[0] * ey(l)) / 2;
    }
    return A;
  }
  const length = contours => contours.reduce((L, c) => L + c.segs.reduce((a, s) => a + segLen(s), 0), 0);
  const reverse = c => ({ closed: c.closed, segs: c.segs.slice().reverse().map(rev) });
  function toD(contours, digits) {
    const p = digits == null ? 3 : digits, k = 10 ** p, F = v => { const r = round(v * k) / k; return Object.is(r, -0) ? "0" : String(r); };
    let d = "";
    for (const c of contours) {
      if (!c.segs.length) continue;
      d += (d ? " " : "") + `M${F(c.segs[0][0])} ${F(c.segs[0][1])}`;
      c.segs.forEach((s, i) => {
        if (s.length === 4) { if (c.closed && i === c.segs.length - 1) return; d += `L${F(s[2])} ${F(s[3])}`; }
        else d += `C${F(s[2])} ${F(s[3])} ${F(s[4])} ${F(s[5])} ${F(s[6])} ${F(s[7])}`;
      });
      if (c.closed) d += "Z";
    }
    return d;
  }
  function arc(x1, y1, rx, ry, phi, large, sweep, x2, y2) {
    if (x1 === x2 && y1 === y2) return [];
    rx = abs(rx); ry = abs(ry);
    if (!rx || !ry) return [[x1, y1, x2, y2]];
    const a = phi * PI / 180, C = cos(a), S = sin(a), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, u = C * dx + S * dy, v = -S * dx + C * dy;
    const l = u * u / (rx * rx) + v * v / (ry * ry); if (l > 1) { rx *= sqrt(l); ry *= sqrt(l); }
    const q = max(0, rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u), co = (large === sweep ? -1 : 1) * sqrt(q / (rx * rx * v * v + ry * ry * u * u || 1));
    const cu = co * rx * v / ry, cv = -co * ry * u / rx, cx = C * cu - S * cv + (x1 + x2) / 2, cy = S * cu + C * cv + (y1 + y2) / 2;
    const t1 = atan2((v - cv) / ry, (u - cu) / rx); let dt = atan2((-v - cv) / ry, (-u - cu) / rx) - t1;
    if (!sweep && dt > 0) dt -= 2 * PI; if (sweep && dt < 0) dt += 2 * PI;
    const n = max(1, ceil(abs(dt) / (PI / 2) - 1e-9)), out = [], k = 4 / 3 * tan(dt / n / 4);
    const P = t => [cx + rx * cos(t) * C - ry * sin(t) * S, cy + rx * cos(t) * S + ry * sin(t) * C], D = t => [-rx * sin(t) * C - ry * cos(t) * S, -rx * sin(t) * S + ry * cos(t) * C];
    for (let i = 0; i < n; i++) {
      const a0 = t1 + dt * i / n, a1 = t1 + dt * (i + 1) / n, p = i ? P(a0) : [x1, y1], r = i === n - 1 ? [x2, y2] : P(a1), da = D(a0), db = D(a1);
      out.push([p[0], p[1], p[0] + k * da[0], p[1] + k * da[1], r[0] - k * db[0], r[1] - k * db[1], r[0], r[1]]);
    }
    return out;
  }
  function parseD(d) {
    const re = /([a-df-z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/gi, tok = []; let m;
    const src = String(d || "");
    // the two flags of an arc may be written without a space after them
    let cmd0 = "", n = 0; re.lastIndex = 0;
    while ((m = re.exec(src))) {
      if (m[1]) { cmd0 = m[1].toUpperCase(); n = 0; tok.push(m[1]); continue; }
      if (cmd0 === "A" && (n % 7 === 3 || n % 7 === 4) && /^[01]./.test(m[2])) { tok.push(+m[2][0]); re.lastIndex = m.index + 1; n++; continue; }
      tok.push(+m[2]); n++;
    }
    const out = []; let i = 0, c = "", x = 0, y = 0, X = 0, Y = 0, px = null, py = null, cur = null;
    const num = () => typeof tok[i] === "number" ? tok[i++] : NaN;
    const need = () => { if (!cur) { cur = { closed: false, segs: [] }; out.push(cur); X = x; Y = y; } };
    const L = (a, b) => { need(); cur.segs.push([x, y, a, b]); x = a; y = b; };
    const C = (a, b, e, f, g, h) => { need(); cur.segs.push([x, y, a, b, e, f, g, h]); x = g; y = h; };
    while (i < tok.length) {
      if (typeof tok[i] === "string") c = tok[i++]; else if (!c || /z/i.test(c)) { i++; continue; }
      const r = c === c.toLowerCase(), U = c.toUpperCase(), ox = r ? x : 0, oy = r ? y : 0; let keep = false; const was = i;
      if (U === "M") { const a = num() + ox, b = num() + oy; if (!(a === a && b === b)) continue; x = X = a; y = Y = b; cur = null; c = r ? "l" : "L"; }
      else if (U === "L") { const a = num() + ox, b = num() + oy; if (b === b) L(a, b); }
      else if (U === "H") { const a = num() + ox; if (a === a) L(a, y); }
      else if (U === "V") { const b = num() + oy; if (b === b) L(x, b); }
      else if (U === "C") { const v = [num() + ox, num() + oy, num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { C(...v); px = v[2]; py = v[3]; keep = true; } }
      else if (U === "S") { const v = [num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { C(px == null || !/[cs]/i.test(prev) ? x : 2 * x - px, py == null || !/[cs]/i.test(prev) ? y : 2 * y - py, ...v); px = v[0]; py = v[1]; keep = true; } }
      else if (U === "Q" || U === "T") {
        let qx, qy; if (U === "Q") { qx = num() + ox; qy = num() + oy; } else { qx = px == null || !/[qt]/i.test(prev) ? x : 2 * x - px; qy = py == null || !/[qt]/i.test(prev) ? y : 2 * y - py; }
        const a = num() + ox, b = num() + oy;
        if ([qx, qy, a, b].every(Number.isFinite)) { C(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), a + 2 / 3 * (qx - a), b + 2 / 3 * (qy - b), a, b); px = qx; py = qy; keep = true; }
      }
      else if (U === "A") { const v = [num(), num(), num(), num(), num(), num() + ox, num() + oy]; if (v.every(Number.isFinite)) { need(); for (const s of arc(x, y, v[0], v[1], v[2], !!v[3], !!v[4], v[5], v[6])) cur.segs.push(s); x = v[5]; y = v[6]; } }
      else if (U === "Z") { if (cur) { if (hypot(x - X, y - Y) > 1e-6) cur.segs.push([x, y, X, Y]); else { const s = cur.segs[cur.segs.length - 1]; if (s) { s[s.length - 2] = X; s[s.length - 1] = Y; } } cur.closed = true; } x = X; y = Y; cur = null; }
      var prev = U; if (!keep) { px = py = null; }
      if (i === was && U !== "Z") i++;                       // something that is not a number: step over it
    }
    return clean(out);
  }
  const rect = (x, y, w, h) => ({ closed: true, segs: [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]] });
  const poly = (P, closed) => ({ closed: closed !== false, segs: P.map((p, i) => [p[0], p[1], P[(i + 1) % P.length][0], P[(i + 1) % P.length][1]]).slice(0, closed === false ? -1 : undefined) });
  function ellipse(cx, cy, rx, ry) {
    if (ry === undefined) ry = rx; const a = rx * K, b = ry * K;
    return { closed: true, segs: [[cx, cy - ry, cx + a, cy - ry, cx + rx, cy - b, cx + rx, cy], [cx + rx, cy, cx + rx, cy + b, cx + a, cy + ry, cx, cy + ry], [cx, cy + ry, cx - a, cy + ry, cx - rx, cy + b, cx - rx, cy], [cx - rx, cy, cx - rx, cy - b, cx - a, cy - ry, cx, cy - ry]] };
  }

  /* ---------- where two segments cross ---------- */
  /* From a guess to the true crossing. null when it runs away (they only touch or run together). */
  function polish(A, B, t, u, reach) {
    const t0 = t, u0 = u, p0 = at(A, t);
    for (let i = 0; i < 12; i++) {
      const p = at(A, t), q = at(B, u), a = d1(A, t), b = d1(B, u), D = a[0] * b[1] - a[1] * b[0], fx = q[0] - p[0], fy = q[1] - p[1];
      if (abs(D) < 1e-12 * (hypot(a[0], a[1]) * hypot(b[0], b[1]) || 1)) return null;
      const dt = (fx * b[1] - fy * b[0]) / D, du = (fx * a[1] - fy * a[0]) / D;
      t += dt; u += du;
      if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) { if (abs(t - t0) > 0.2 || abs(u - u0) > 0.2) return null; t = max(0, min(1, t)); u = max(0, min(1, u)); }
      if (abs(dt) < 1e-13 && abs(du) < 1e-13) break;
    }
    const p = at(A, t), q = at(B, u);
    if (hypot(p[0] - q[0], p[1] - q[1]) > 1e-6 * max(1, abs(p[0]), abs(p[1]))) return null;
    if (reach && hypot(p[0] - p0[0], p[1] - p0[1]) > reach) return null;
    return { t, u, x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2 };
  }
  function crossings(A, B) {
    const out = [], add = r => { if (r && !out.some(o => abs(o.t - r.t) < 1e-7 && abs(o.u - r.u) < 1e-7)) out.push(r); };
    if (A.length === 4 && B.length === 4) {
      const ax = A[2] - A[0], ay = A[3] - A[1], bx = B[2] - B[0], by = B[3] - B[1], D = ax * by - ay * bx;
      if (abs(D) < 1e-14 * (hypot(ax, ay) * hypot(bx, by) || 1)) return out;
      const t = ((B[0] - A[0]) * by - (B[1] - A[1]) * bx) / D, u = ((B[0] - A[0]) * ay - (B[1] - A[1]) * ax) / D;
      if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) add({ t: max(0, min(1, t)), u: max(0, min(1, u)), x: A[0] + ax * t, y: A[1] + ay * t });
      return out;
    }
    let work = 0;
    const flat = s => { if (s.length === 4) return true; const L = hypot(s[6] - s[0], s[7] - s[1]), n = max(abs((s[2] - s[0]) * (s[7] - s[1]) - (s[3] - s[1]) * (s[6] - s[0])), abs((s[4] - s[0]) * (s[7] - s[1]) - (s[5] - s[1]) * (s[6] - s[0]))); return n < 0.02 * L * L; };
    const go = (a, a0, a1, b, b0, b1, d) => {
      if (work++ > 6000) return;
      const p = hullBox(a), q = hullBox(b), e = 1e-9;
      if (p[0] > q[2] + e || q[0] > p[2] + e || p[1] > q[3] + e || q[1] > p[3] + e) return;
      if ((flat(a) && flat(b)) || d > 24) {
        const x = crossings([a[0], a[1], ex(a), ey(a)], [b[0], b[1], ex(b), ey(b)])[0];
        const r = polish(A, B, a0 + (a1 - a0) * (x ? x.t : 0.5), b0 + (b1 - b0) * (x ? x.u : 0.5));
        const w = 0.6 * (a1 - a0) + 1e-6, v = 0.6 * (b1 - b0) + 1e-6;
        if (r && r.t > a0 - w && r.t < a1 + w && r.u > b0 - v && r.u < b1 + v) add(r);
        return;
      }
      const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
      const as = flat(a) ? [[a, a0, a1]] : [[sub(a, 0, .5), a0, am], [sub(a, .5, 1), am, a1]], bs = flat(b) ? [[b, b0, b1]] : [[sub(b, 0, .5), b0, bm], [sub(b, .5, 1), bm, b1]];
      for (const x of as) for (const y of bs) go(...x, ...y, d + 1);
    };
    go(A, 0, 1, B, 0, 1, 0);
    return out.sort((x, y) => x.t - y.t);
  }

  /* ---------- the map of all regions ---------- */
  /* shapes: [{ paths: contours, rule: "evenodd" | "nonzero", cut: true for lines that only divide }] */
  function arrange(shapes, opts) {
    opts = opts || {};
    const pieces = [];                                       // { s, shape, cut, contour, ix }
    let X1 = Infinity, Y1 = Infinity, X2 = -Infinity, Y2 = -Infinity;
    shapes.forEach((sh, k) => {
      for (const c of clean(sh.paths)) {
        const segs = c.segs, cid = pieces.length;
        const f = segs[0], l = segs[segs.length - 1], open = hypot(ex(l) - f[0], ey(l) - f[1]) > 1e-12;
        const list = open && !sh.cut ? segs.concat([[ex(l), ey(l), f[0], f[1]]]) : segs;
        list.forEach((s, i) => {
          for (let j = 0; j < s.length; j += 2) { X1 = min(X1, s[j]); X2 = max(X2, s[j]); Y1 = min(Y1, s[j + 1]); Y2 = max(Y2, s[j + 1]); }
          pieces.push({ s, shape: k, cut: !!sh.cut, contour: cid, ix: i, src: pieces.length });
        });
      }
    });
    const empty = { faces: [{ loops: [], area: Infinity }], shapes, pieces, uses: [], fl: [], near: [[]], inside: () => false, cover: () => [], real: f => f };
    if (!pieces.length) return empty;
    const ext = max(X2 - X1, Y2 - Y1, 1e-9), tol = opts.tol || max(1e-7 * ext, min(0.01, 4e-5 * ext));
    sameCurves(pieces, ext);

    // the grid of whole numbers: 2^24 across, so that products of differences are exact
    const G = 16777216 / ext, ox = (X1 + X2) / 2, oy = (Y1 + Y2) / 2;
    const nx = [], ny = [], ids = new Map(), node = (x, y) => { const k = (x + 33554432) * 67108864 + (y + 33554432); let i = ids.get(k); if (i === undefined) { i = nx.length; nx.push(x); ny.push(y); ids.set(k, i); } return i; };
    let S = [];                                              // chords: a, b, piece, ta, tb
    pieces.forEach((p, pi) => {
      const n = steps(p.s, tol); let a = node(round((p.s[0] - ox) * G), round((p.s[1] - oy) * G)), ta = 0;
      for (let i = 1; i <= n; i++) {
        const t = i / n, q = i === n ? [ex(p.s), ey(p.s)] : at(p.s, t), b = node(round((q[0] - ox) * G), round((q[1] - oy) * G));
        if (b === a && i < n) continue;
        if (b !== a) S.push([a, b, pi, ta, t, 1]);
        a = b; ta = t;
      }
    });
    for (let pass = 0; pass < 24; pass++) {
      const cuts = findCuts(S, nx, ny, node); if (!cuts) break;
      const T = [];
      for (let i = 0; i < S.length; i++) {
        const s = S[i], c = cuts[i];
        if (!c) { s[5] = 0; T.push(s); continue; }
        const ax = nx[s[0]], ay = ny[s[0]], dx = nx[s[1]] - ax, dy = ny[s[1]] - ay, L = dx * dx + dy * dy;
        const list = [...new Set(c)].map(n => [((nx[n] - ax) * dx + (ny[n] - ay) * dy) / L, n]).sort((p, q) => p[0] - q[0]);
        let a = s[0], ta = s[3];
        for (const [f, n] of list) { if (n === a || n === s[1]) continue; const t = s[3] + (s[4] - s[3]) * max(0, min(1, f)); T.push([a, n, s[2], ta, t, 1]); a = n; ta = t; }
        if (a !== s[1]) T.push([a, s[1], s[2], ta, s[4], 1]);
      }
      S = T;
    }

    // edges: chords that lie on each other become one edge with several owners
    const eOf = new Map(), ea = [], eb = [], uses = [];
    for (const s of S) {
      const a = min(s[0], s[1]), b = max(s[0], s[1]); if (a === b) continue;
      const k = a * 67108864 + b; let e = eOf.get(k);
      if (e === undefined) { e = ea.length; ea.push(a); eb.push(b); uses.push([]); eOf.set(k, e); }
      uses[e].push(s[0] === a ? { p: s[2], t0: s[3], t1: s[4], d: 1 } : { p: s[2], t0: s[4], t1: s[3], d: -1 });
    }
    const E = ea.length, N = nx.length;
    if (!E) return empty;
    const from = h => h & 1 ? eb[h >> 1] : ea[h >> 1], to = h => h & 1 ? ea[h >> 1] : eb[h >> 1];
    const outs = new Array(N); for (let i = 0; i < N; i++) outs[i] = null;
    for (let h = 0; h < 2 * E; h++) (outs[from(h)] || (outs[from(h)] = [])).push(h);
    const half = (x, y) => y > 0 || (y === 0 && x > 0) ? 0 : 1, pos = new Int32Array(2 * E);
    for (let n = 0; n < N; n++) {
      const o = outs[n]; if (!o) continue;
      if (o.length > 1) o.sort((p, q) => {
        const px = nx[to(p)] - nx[n], py = ny[to(p)] - ny[n], qx = nx[to(q)] - nx[n], qy = ny[to(q)] - ny[n], a = half(px, py), b = half(qx, qy);
        return a !== b ? a - b : qx * py - px * qy;
      });
      for (let i = 0; i < o.length; i++) pos[o[i]] = i;
    }
    const next = h => { const o = outs[to(h)], i = pos[h ^ 1]; return o[(i - 1 + o.length) % o.length]; };

    // walk the borders
    const cyc = new Int32Array(2 * E).fill(-1), loops = [];
    for (let h = 0; h < 2 * E; h++) {
      if (cyc[h] >= 0) continue;
      const L = []; let k = h, A = 0;
      do { cyc[k] = loops.length; L.push(k); const a = from(k), b = to(k); A += (nx[a] - nx[from(h)]) * (ny[b] - ny[from(h)]) - (nx[b] - nx[from(h)]) * (ny[a] - ny[from(h)]); k = next(k); } while (k !== h);
      loops.push({ he: L, A: A / 2, face: -1 });
    }
    const faces = [{ loops: [], area: Infinity }];
    loops.forEach(l => { if (l.A > 0) { l.face = faces.length; faces.push({ loops: [l.he], area: l.A / G / G }); } });
    // groups of lines that do not touch the others: which region are they in?
    const up = new Int32Array(N); for (let i = 0; i < N; i++) up[i] = i;
    const top = i => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    for (let e = 0; e < E; e++) { const a = top(ea[e]), b = top(eb[e]); if (a !== b) up[a] = b; }
    const lead = new Map(); for (let n = 0; n < N; n++) if (outs[n]) { const r = top(n), m = lead.get(r); if (m === undefined || nx[n] < nx[m]) lead.set(r, n); }
    const outer = new Map(); loops.forEach((l, i) => { if (l.A <= 0) outer.set(top(from(l.he[0])), i); });
    const under = new Map();                                 // component -> the loop just left of it
    if (lead.size > 1) {
      let y1 = Infinity, y2 = -Infinity; for (let n = 0; n < N; n++) if (outs[n]) { y1 = min(y1, ny[n]); y2 = max(y2, ny[n]); }
      const R = max(1, min(2000, ceil(sqrt(E)))), hh = (y2 - y1 + 1) / R, rows = Array.from({ length: R }, () => []);
      for (let e = 0; e < E; e++) { const p = ny[ea[e]], q = ny[eb[e]]; if (p === q) continue; for (let r = floor((min(p, q) - y1) / hh); r <= floor((max(p, q) - y1) / hh); r++) rows[r].push(e); }
      for (const [c, n] of lead) {
        const x = nx[n], y = ny[n]; let best = -Infinity, bh = -1, bs = 0;
        for (const e of rows[floor((y - y1) / hh)]) {
          const a = ea[e], b = eb[e], lo = min(ny[a], ny[b]), hi = max(ny[a], ny[b]); if (!(lo <= y && y < hi)) continue;
          const sl = (nx[b] - nx[a]) / (ny[b] - ny[a]), xx = nx[a] + (y - ny[a]) * sl; if (xx >= x || top(a) === c) continue;
          if (xx > best || (xx === best && sl > bs)) { best = xx; bs = sl; bh = ny[b] < ny[a] ? 2 * e : 2 * e + 1; }
        }
        under.set(c, bh < 0 ? -1 : cyc[bh]);
      }
    }
    const faceOf = l => { let g = 0; while (loops[l].face < 0) { const u = under.get(top(from(loops[l].he[0]))); if (u === undefined || u < 0 || g++ > 1e5) return 0; l = u; } return loops[l].face; };
    for (const [c, i] of outer) { const f = faceOf(i); loops[i].hole = f; faces[f].loops.push(loops[i].he); if (f) faces[f].area -= abs(loops[i].A) / G / G; }
    const fl = new Int32Array(2 * E); for (let h = 0; h < 2 * E; h++) { const l = loops[cyc[h]]; fl[h] = l.face >= 0 ? l.face : l.hole || 0; }

    // which shapes cover each region: step over the borders and count
    const F = faces.length, SN = shapes.length, small = F * SN < 4e6, W = small ? new Int16Array(F * SN) : new Array(F), seen = new Uint8Array(F), q = [0]; seen[0] = 1; if (!small) W[0] = new Map();
    const near = Array.from({ length: F }, () => []); for (let h = 0; h < 2 * E; h++) near[fl[h]].push(h);
    while (q.length) {
      const f = q.pop();
      for (const h of near[f]) {                             // f lies left of h; what lies right of it is g
        const g = fl[h ^ 1]; if (seen[g]) continue; seen[g] = 1; q.push(g);
        const sg = h & 1 ? 1 : -1;
        if (small) { for (let s = 0; s < SN; s++) W[g * SN + s] = W[f * SN + s]; for (const u of uses[h >> 1]) if (!pieces[u.p].cut) W[g * SN + pieces[u.p].shape] += sg * u.d; }
        else { const m = new Map(W[f]); for (const u of uses[h >> 1]) if (!pieces[u.p].cut) { const s = pieces[u.p].shape, v = (m.get(s) || 0) + sg * u.d; if (v) m.set(s, v); else m.delete(s); } W[g] = m; }
      }
    }
    const alias = new Int32Array(F); for (let i = 0; i < F; i++) alias[i] = i;
    const real = f => { while (alias[f] !== f) f = alias[f]; return f; };
    const wind = (f, s) => { f = real(f); return small ? W[f * SN + s] : W[f].get(s) || 0; };
    const inside = (f, s) => { const w = wind(f, s); return shapes[s].rule === "nonzero" ? w !== 0 : (w & 1) !== 0; };
    const cover = f => { const o = []; if (small) { for (let s = 0; s < SN; s++) if (inside(f, s)) o.push(s); } else for (const s of W[real(f)].keys()) if (inside(f, s)) o.push(s); return o.sort((a, b) => a - b); };
    const M = { faces, nx, ny, G, ox, oy, pieces, uses, outs, pos, fl, near, from, to, next, shapes, inside, cover, real, tol, ext };
    M.toWorld = n => [nx[n] / G + ox, ny[n] / G + oy];

    /* Hair-thin regions between two curves that were meant to be the same one. They
       take the side of the neighbour they share the longest border with. */
    const thin = opts.sliver === undefined ? min(0.25, 1e-4 * ext) : opts.sliver;
    if (thin > 0) {
      const eln = h => hypot(nx[to(h)] - nx[from(h)], ny[to(h)] - ny[from(h)]) / G;
      for (let f = 1; f < F; f++) {
        let P = 0; const by = new Map(), nb = new Map();
        if (faces[f].area > thin * ext * 4) continue;
        for (const h of near[f]) { const l = eln(h); P += l; const k = pieces[uses[h >> 1][0].p].shape; by.set(k, (by.get(k) || 0) + l); const g = fl[h ^ 1]; if (g !== f) nb.set(g, (nb.get(g) || 0) + l); }
        if (!P || !nb.size || 2 * faces[f].area / P >= thin) continue;
        if (max(...by.values()) > 0.75 * P && 2 * faces[f].area / P > thin * 0.02) continue;
        let g = -1, m = 0; for (const [k, l] of nb) if (l > m && real(k) !== f) { m = l; g = k; }
        if (g >= 0) { alias[f] = g; faces[f].sliver = true; }
      }
    }
    return M;
  }

  /* Pairs of chords that cross or touch. Gives for each chord the nodes to cut it at. */
  function findCuts(S, nx, ny, node) {
    const n = S.length; let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity, any = false;
    for (const s of S) for (const k of [s[0], s[1]]) { if (nx[k] < x1) x1 = nx[k]; if (nx[k] > x2) x2 = nx[k]; if (ny[k] < y1) y1 = ny[k]; if (ny[k] > y2) y2 = ny[k]; }
    const w = x2 - x1 + 3, h = y2 - y1 + 3, R = max(1, min(1500, round(sqrt(n * h / w)))), C = max(1, min(1500, round(sqrt(n * w / h)))), cw = w / C, ch = h / R;
    const cells = new Map(), mine = new Array(n);
    for (let i = 0; i < n; i++) {
      const s = S[i], ax = nx[s[0]], ay = ny[s[0]], bx = nx[s[1]], by = ny[s[1]], lo = min(ay, by) - 1, hi = max(ay, by) + 1, list = [];
      const r0 = max(0, floor((lo - y1 + 1) / ch)), r1 = min(R - 1, floor((hi - y1 + 1) / ch));
      for (let r = r0; r <= r1; r++) {
        let p = min(ax, bx), q = max(ax, bx);
        if (r1 > r0 && ay !== by) {                          // only the part of the chord in this row
          const Y0 = max(lo, y1 - 1 + r * ch - 1), Y1 = min(hi, y1 - 1 + (r + 1) * ch + 1), k = (bx - ax) / (by - ay), u = ax + (Y0 - ay) * k, v = ax + (Y1 - ay) * k;
          p = max(p, min(u, v)); q = min(q, max(u, v)); if (p > q) { const m = (p + q) / 2; p = q = m; }
        }
        const c0 = max(0, floor((p - 1 - x1 + 1) / cw)), c1 = min(C - 1, floor((q + 1 - x1 + 1) / cw));
        for (let c = c0; c <= c1; c++) { const k = r * C + c; let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(i); list.push(l); }
      }
      mine[i] = list;
    }
    const cuts = new Array(n), stamp = new Int32Array(n).fill(-1), add = (i, k) => { (cuts[i] || (cuts[i] = [])).push(k); any = true; };
    const touch = (i, k) => {                                // does chord i pass through the square of node k?
      const s = S[i], a = s[0], b = s[1]; if (k === a || k === b) return;
      const dx = nx[b] - nx[a], dy = ny[b] - ny[a], px = nx[k] - nx[a], py = ny[k] - ny[a], t = px * dx + py * dy, L = dx * dx + dy * dy;
      if (t <= 0 || t >= L) return; const c = px * dy - py * dx; if (c * c <= 0.5 * L) add(i, k);
    };
    for (let i = 0; i < n; i++) {
      const s = S[i], a = s[0], b = s[1], ax = nx[a], ay = ny[a], bx = nx[b], by = ny[b];
      const l0 = min(ax, bx) - 1, l1 = max(ax, bx) + 1, m0 = min(ay, by) - 1, m1 = max(ay, by) + 1;
      for (const cell of mine[i]) for (const j of cell) {
        if (j <= i || stamp[j] === i) continue; stamp[j] = i;
        const t = S[j]; if (!s[5] && !t[5]) continue;
        const c = t[0], d = t[1], cx = nx[c], cy = ny[c], dx = nx[d], dy = ny[d];
        if ((cx < l0 && dx < l0) || (cx > l1 && dx > l1) || (cy < m0 && dy < m0) || (cy > m1 && dy > m1)) continue;
        touch(i, c); touch(i, d); touch(j, a); touch(j, b);
        if (a === c || a === d || b === c || b === d) continue;
        const o1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), o2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
        if (!((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0))) continue;
        const o3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), o4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
        if (!((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) continue;
        const f = o3 / (o3 - o4), k = node(round(ax + (bx - ax) * f), round(ay + (by - ay) * f));
        if (k !== a && k !== b) add(i, k); if (k !== c && k !== d) add(j, k);
      }
    }
    return any ? cuts : null;
  }

  /* Curves that run on top of each other (a copy, a piece of the same circle): the
     common part is given the very same numbers, so the two become one line. */
  function sameCurves(P, ext) {
    const eps = max(1e-9 * ext, 1e-6 * min(1, ext)), B = P.map(p => segBox(p.s)), order = P.map((_, i) => i).filter(i => P[i].s.length === 8).sort((a, b) => B[a][0] - B[b][0]);
    const cut = new Map();
    for (let u = 0; u < order.length; u++) {
      const i = order[u], a = P[i].s;
      for (let v = u + 1; v < order.length; v++) {
        const j = order[v]; if (B[j][0] > B[i][2] + eps) break;
        if (B[j][1] > B[i][3] + eps || B[i][1] > B[j][3] + eps) continue;
        const b = P[j].s, hit = [];
        const test = (s, bx, x, y, own, isA) => {
          if (x < bx[0] - eps || x > bx[2] + eps || y < bx[1] - eps || y > bx[3] + eps) return;
          const n = nearestOnSeg(s, x, y); if (n.d <= eps * 4) { const e = isA ? [own, n.t] : [n.t, own]; if (!hit.some(h => abs(h[0] - e[0]) < 1e-4 && abs(h[1] - e[1]) < 1e-4)) hit.push(e); }
        };
        test(b, B[j], a[0], a[1], 0, true); test(b, B[j], a[6], a[7], 1, true); test(a, B[i], b[0], b[1], 0, false); test(a, B[i], b[6], b[7], 1, false);
        if (hit.length < 2) continue;
        hit.sort((p, q) => p[0] - q[0]); const h0 = hit[0], h1 = hit[hit.length - 1];
        if (h1[0] - h0[0] < 1e-4 || abs(h1[1] - h0[1]) < 1e-4) continue;
        let same = true; for (const f of [0.2, 0.5, 0.8]) { const p = at(a, h0[0] + (h1[0] - h0[0]) * f); if (nearestOnSeg(b, p[0], p[1]).d > eps * 8) { same = false; break; } }
        if (!same) continue;
        (cut.get(i) || cut.set(i, []).get(i)).push(h0[0], h1[0]);
        (cut.get(j) || cut.set(j, []).get(j)).push(h0[1], h1[1]);
      }
    }
    if (!cut.size) return;
    const out = [], bits = [];
    P.forEach((p, i) => {
      const c = cut.get(i); if (!c) { out.push({ ...p, s: p.s.slice() }); return; }
      const ts = [0, ...c.map(t => t < 1e-4 ? 0 : t > 1 - 1e-4 ? 1 : t), 1].sort((a, b) => a - b).filter((t, k, A) => !k || t - A[k - 1] > 1e-5);
      if (ts[ts.length - 1] !== 1) ts[ts.length - 1] = 1;
      for (let k = 1; k < ts.length; k++) { const q = { ...p, s: sub(p.s, ts[k - 1], ts[k]) }; if (k > 1) { q.s[0] = ex(out[out.length - 1].s); q.s[1] = ey(out[out.length - 1].s); } out.push(q); bits.push(q); }
    });
    // give equal bits the same numbers
    const near = (x, y, p, q) => abs(x - p) <= eps * 8 && abs(y - q) <= eps * 8;
    bits.sort((a, b) => min(a.s[0], a.s[6]) - min(b.s[0], b.s[6]));
    for (let i = 0; i < bits.length; i++) {
      const a = bits[i].s, ax = min(a[0], a[6]);
      for (let j = i + 1; j < bits.length; j++) {
        const b = bits[j].s; if (min(b[0], b[6]) > ax + eps * 16) break; if (bits[j].same) continue;
        const f = near(a[0], a[1], b[0], b[1]) && near(a[6], a[7], b[6], b[7]), r = near(a[0], a[1], b[6], b[7]) && near(a[6], a[7], b[0], b[1]);
        if (!f && !r) continue; const m = at(a, 0.5); if (nearestOnSeg(b, m[0], m[1]).d > eps * 16) continue;
        bits[j].s = f ? a.slice() : rev(a); bits[j].same = true;
      }
    }
    // every outline must stay closed to the last digit: where a shared bit moved its end, a link is put in
    P.length = 0;
    for (let i = 0; i < out.length;) {
      let j = i; while (j < out.length && out[j].contour === out[i].contour) j++;
      const run = out.slice(i, j), f = P.length;
      for (let k = 0; k < run.length; k++) {
        const a = run[k], b = run[(k + 1) % run.length]; P.push(a);
        const x = ex(a.s), y = ey(a.s), g = hypot(b.s[0] - x, b.s[1] - y); if (!g || (k === run.length - 1 && (a.cut || g > eps * 64))) continue;
        if (!b.same && P[f] !== b) { b.s[0] = x; b.s[1] = y; } else if (!a.same) { a.s[a.s.length - 2] = b.s[0]; a.s[a.s.length - 1] = b.s[1]; } else P.push({ ...a, s: [x, y, b.s[0], b.s[1]], same: true });
      }
      i = j;
    }
  }

  /* ---------- from chosen regions back to curves ---------- */
  /* keep(face) says which regions are wanted; join(edge) whether two wanted regions that
     share this edge belong together. Gives [{ paths, faces }], one for each island. */
  function collect(M, keep, opts) {
    opts = opts || {};
    const F = M.faces.length, K0 = new Uint8Array(F); let any = false;
    for (let f = 1; f < F; f++) if (keep(M.real(f))) { K0[f] = 1; any = true; }
    if (M.real(0) !== 0 || !any) K0[0] = 0;
    if (!any) return [];
    const up = Array.from({ length: F }, (_, i) => i), top = i => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    const wall = new Uint8Array(M.uses.length);
    for (let e = 0; e < M.uses.length; e++) {
      const a = M.fl[2 * e], b = M.fl[2 * e + 1]; if (!K0[a] || !K0[b] || a === b) continue;
      if (M.real(a) !== M.real(b) && opts.apart && opts.apart(e, M.real(a), M.real(b))) { wall[e] = 1; continue; }
      const p = top(a), q = top(b); if (p !== q) up[p] = q;
    }
    const isB = h => K0[M.fl[h]] && (!K0[M.fl[h ^ 1]] || (wall[h >> 1] && top(M.fl[h]) !== top(M.fl[h ^ 1])));
    const done = new Uint8Array(2 * M.uses.length), regions = new Map();
    for (let f = 1; f < F; f++) if (K0[f]) { const r = top(f); if (!regions.has(r)) regions.set(r, { loops: [], faces: [] }); regions.get(r).faces.push(f); }
    for (let h = 0; h < done.length; h++) {
      if (done[h] || !isB(h)) continue;
      const L = []; let k = h, g = 0;
      do { done[k] = 1; L.push(k); let n = M.next(k), z = 0; while (!isB(n) && z++ < 1e5) n = M.next(n ^ 1); k = n; } while (k !== h && !done[k] && g++ < 1e7);
      regions.get(top(M.fl[h])).loops.push(L);
    }
    const out = [];
    for (const r of regions.values()) {
      const paths = [];
      for (const L of r.loops) { const c = trace(M, L, opts); if (c) paths.push(c); }
      if (paths.length) out.push({ paths, faces: r.faces });
    }
    return out;
  }
  /* A closed walk over edges, as pieces of the curves they came from. */
  function trace(M, L, opts) {
    const P = M.pieces, n = L.length, pick = new Array(n);
    const useOf = (h, want) => { const U = M.uses[h >> 1], fwd = !(h & 1); let u = null; if (want) u = U.find(x => x.p === want.p && abs((fwd ? x.t0 : x.t1) - want.t1) < 1e-9); if (!u) u = U.reduce((a, b) => P[b.p].cut && !P[a.p].cut ? a : P[a.p].cut && !P[b.p].cut ? b : b.p < a.p ? b : a); return fwd ? { p: u.p, t0: u.t0, t1: u.t1 } : { p: u.p, t0: u.t1, t1: u.t0 }; };
    for (let i = 0; i < n; i++) pick[i] = useOf(L[i], i ? pick[i - 1] : null);
    const joins = (a, b) => a.p === b.p && abs(a.t1 - b.t0) < 1e-9 && (a.t1 - a.t0) * (b.t1 - b.t0) > 0;
    let st = 0; for (let i = 0; i < n; i++) if (!joins(pick[(i - 1 + n) % n], pick[i])) { st = i; break; }
    const runs = [];
    for (let k = 0; k < n; k++) {
      const u = pick[(st + k) % n], r = runs[runs.length - 1];
      if (r && joins({ p: r.p, t0: r.t0, t1: r.t1 }, u)) r.t1 = u.t1; else runs.push({ p: u.p, t0: u.t0, t1: u.t1, at: M.from(L[(st + k) % n]) });
    }
    const R = runs.length;
    if (R === 1) {                                           // one curve that comes back over itself
      const r = runs[0], A = P[r.p].s; let a = min(r.t0, r.t1), b = max(r.t0, r.t1);
      const x = a > 0 || b < 1 ? polish(A, A, a, b, max(40 * M.tol, 1e-4 * M.ext)) : null; if (x && x.u > x.t + 1e-6) { a = x.t; b = x.u; }
      let s = sub(A, a, b); if (r.t1 < r.t0) s = rev(s);
      if (s.length === 4) return null; const mx = (s[0] + s[6]) / 2, my = (s[1] + s[7]) / 2; s[2] += mx - s[0]; s[3] += my - s[1]; s[4] += mx - s[6]; s[5] += my - s[7]; s[0] = s[6] = mx; s[1] = s[7] = my;
      return { closed: true, segs: [s] };
    }
    // the true crossing between each run and the next
    const reach = max(40 * M.tol, 1e-4 * M.ext);
    for (let i = 0; i < R; i++) {
      const a = runs[i], b = runs[(i + 1) % R], A = P[a.p].s, B = P[b.p].s, w = M.toWorld(b.at);
      const endA = a.t1 === 0 || a.t1 === 1, endB = b.t0 === 0 || b.t0 === 1;
      let x = null;
      if (endA && endB) { const p = at(A, a.t1), q = at(B, b.t0); x = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if (hypot(p[0] - q[0], p[1] - q[1]) > 4 * M.tol) x = w; }
      else {
        const r = a.p === b.p && abs(a.t1 - b.t0) < 1e-6 ? null : polish(A, B, a.t1, b.t0, reach);
        if (r && (r.t - a.t0) * (a.t1 - a.t0) > 0 && (r.u - b.t1) * (b.t0 - b.t1) > 0) { a.t1 = r.t; b.t0 = r.u; x = [r.x, r.y]; }
        else if (endA) x = at(A, a.t1); else if (endB) x = at(B, b.t0);
        else { const p = at(A, a.t1), q = at(B, b.t0); x = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if (hypot(x[0] - w[0], x[1] - w[1]) > reach) x = w; }
      }
      a.x1 = b.x0 = x;
    }
    const segs = [], tiny = 3 / M.G;
    for (const r of runs) {
      let s = r.t1 >= r.t0 ? sub(P[r.p].s, r.t0, r.t1) : rev(sub(P[r.p].s, r.t1, r.t0));
      const ax = r.x0[0] - s[0], ay = r.x0[1] - s[1], bx = r.x1[0] - ex(s), by = r.x1[1] - ey(s);
      if (s.length === 8) { s[2] += ax; s[3] += ay; s[4] += bx; s[5] += by; }
      s[0] = r.x0[0]; s[1] = r.x0[1]; s[s.length - 2] = r.x1[0]; s[s.length - 1] = r.x1[1];
      if (hypot(ex(s) - s[0], ey(s) - s[1]) <= tiny && (s.length === 4 || max(hypot(s[2] - s[0], s[3] - s[1]), hypot(s[4] - s[0], s[5] - s[1])) <= tiny * 2)) { if (segs.length) { const l = segs[segs.length - 1]; l[l.length - 2] = ex(s); l[l.length - 1] = ey(s); } else { runs.carry = [s[0], s[1]]; } continue; }
      if (runs.carry) { s[0] = runs.carry[0]; s[1] = runs.carry[1]; runs.carry = null; }
      segs.push(s);
    }
    if (!segs.length) return null;
    const f = segs[0], l = segs[segs.length - 1]; l[l.length - 2] = f[0]; l[l.length - 1] = f[1];
    const c = { closed: true, segs: opts.tidy === false ? segs : tidy(segs, true, opts.tidyTol || max(1e-4, M.tol / 10)) };
    return c.segs.length > 1 || c.segs[0].length === 8 ? c : null;
  }
  /* Two neighbours that are really one line or one curve become one again. */
  function tidy(segs, closed, tol) {
    segs = segs.slice(); let i = 0, left = segs.length + 2;
    while (left-- > 0 && segs.length > (closed ? 2 : 1)) {
      let hit = false;
      for (let k = 0; k < segs.length - (closed ? 0 : 1) && segs.length > (closed ? 2 : 1); k++) {
        const j = (k + 1) % segs.length, m = joinTwo(segs[k], segs[j], tol);
        if (!m) continue; hit = true;
        if (j > k) { segs.splice(k, 2, m); k--; } else { segs[k] = m; segs.shift(); break; }
      }
      if (!hit) break;
    }
    return segs;
  }
  function joinTwo(a, b, tol) {
    if (a.length !== b.length) return null;
    if (a.length === 4) {
      const ux = a[2] - a[0], uy = a[3] - a[1], vx = b[2] - b[0], vy = b[3] - b[1], L = hypot(b[2] - a[0], b[3] - a[1]), la = hypot(ux, uy), lb = hypot(vx, vy);
      if (ux * vx + uy * vy <= 0 || L < 1e-9) return null;
      return abs((a[2] - a[0]) * (b[3] - a[1]) - (a[3] - a[1]) * (b[2] - a[0])) / L <= min(tol * 0.1, 1e-3 * min(la, lb)) ? [a[0], a[1], b[2], b[3]] : null;
    }
    const hx = a[6] - a[4], hy = a[7] - a[5], gx = b[2] - b[0], gy = b[3] - b[1], h = hypot(hx, hy), g = hypot(gx, gy);
    if (h < 1e-9 || g < 1e-9 || (hx * gx + hy * gy) / h / g < 0.99995) return null;
    const k = h / (h + g); if (k < 0.002 || k > 0.998) return null;
    const m = [a[0], a[1], a[0] + (a[2] - a[0]) / k, a[1] + (a[3] - a[1]) / k, b[6] + (b[4] - b[6]) / (1 - k), b[7] + (b[5] - b[7]) / (1 - k), b[6], b[7]];
    if (!m.every(Number.isFinite)) return null;
    for (const t of [0.2, 0.5, 0.8, 1]) { const p = at(m, t * k), q = at(a, t); if (hypot(p[0] - q[0], p[1] - q[1]) > tol) return null; }
    for (const t of [0.2, 0.5, 0.8]) { const p = at(m, k + (1 - k) * t), q = at(b, t); if (hypot(p[0] - q[0], p[1] - q[1]) > tol) return null; }
    return m;
  }

  /* ---------- the operations ---------- */
  /* shapes in the order they are stacked, the lowest first: [{ paths, rule }] */
  function combine(shapes, op, opts) {
    const M = arrange(shapes, opts), n = shapes.length, all = shapes.map((_, i) => i);
    const T = {
      union: f => M.cover(f).length > 0,
      intersect: f => M.cover(f).length === n,
      subtract: f => { const c = M.cover(f); return c.length === 1 && c[0] === 0; },
      back: f => { const c = M.cover(f); return c.length === 1 && c[0] === n - 1; },
      exclude: f => M.cover(f).length % 2 === 1,
    }[op];
    return collect(M, T, opts).flatMap(r => r.paths);
  }
  /* Gives pieces, each with the shape whose look it takes: [{ paths, from }] */
  function pathfinder(shapes, op, opts) {
    const M = arrange(shapes, opts), top = f => { const c = M.cover(f); return c.length ? c[c.length - 1] : -1; }, n = shapes.length;
    const look = r => top(M.real(r.faces.find(f => !M.faces[f].sliver) || r.faces[0]));
    let R;
    if (op === "divide") R = collect(M, f => M.cover(f).length > 0, { ...opts, apart: () => true });
    else if (op === "trim") R = collect(M, f => M.cover(f).length > 0, { ...opts, apart: (e, a, b) => top(a) !== top(b) });
    else if (op === "merge") { const kin = opts && opts.kin || (() => ""); R = collect(M, f => M.cover(f).length > 0, { ...opts, apart: (e, a, b) => { const p = top(a), q = top(b); return p !== q && !(kin(p) && kin(p) === kin(q)); } }); }
    else if (op === "crop") R = collect(M, f => { const c = M.cover(f); return c.length > 1 && c[c.length - 1] === n - 1; }, { ...opts, apart: (e, a, b) => { const u = M.cover(a), v = M.cover(b); return u[u.length - 2] !== v[v.length - 2]; } }).map(r => { const c = M.cover(M.real(r.faces[0])); return { paths: r.paths, from: c[c.length - 2] }; });
    else throw new Error("pathfinder: " + op);
    return op === "crop" ? R : R.map(r => ({ paths: r.paths, from: look(r) }));
  }
  /* What a shape really covers, without lines that cross themselves. */
  const simplifyRule = (paths, rule, opts) => { const M = arrange([{ paths, rule }], opts); return collect(M, f => M.inside(f, 0), { ...opts }).flatMap(r => r.paths); };

  /* ---------- the regions of the Shape Builder ---------- */
  function builder(shapes, opts) {
    opts = opts || {};
    const M = arrange(opts.gap ? shapes.concat(bridges(shapes, opts.gap)) : shapes, opts), list = [];
    const many = new Map();
    for (let f = 1; f < M.faces.length; f++) { const r = M.real(f); if (r) (many.get(r) || many.set(r, []).get(r)).push(f); }
    for (const [r, fs] of many) list.push({ face: r, faces: fs, area: fs.reduce((a, f) => a + M.faces[f].area, 0), cover: M.cover(r) });
    list.sort((a, b) => a.area - b.area);
    const reg = list.filter(r => r.area > (opts.least == null ? 1e-3 : opts.least) && (opts.voids || r.cover.length));
    for (const r of reg) { const set = new Set(r.faces), c = collect(M, f => f === r.face, { tidy: false }); r.paths = c.flatMap(x => x.paths); r.d = toD(r.paths, 2); r.box = box(r.paths); r.set = set; }
    return {
      map: M, regions: reg,
      at(x, y) { for (let i = 0; i < reg.length; i++) { const b = reg[i].box; if (b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && contains(reg[i].paths, x, y)) return i; } return -1; },
      along(x1, y1, x2, y2) { const o = new Set(), n = max(1, min(400, ceil(hypot(x2 - x1, y2 - y1) / (opts.step || 1.5)))); for (let i = 0; i <= n; i++) { const r = this.at(x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n); if (r >= 0) o.add(r); } return [...o]; },
      merge(ix) { const S = new Set(ix.map(i => reg[i].face)); return collect(M, f => S.has(f), opts).map(r => ({ paths: r.paths, faces: r.faces, cover: M.cover(M.real(r.faces[0])) })); },
      /* everything else, each piece with the shape it takes its look from */
      rest(ix) { const S = new Set(ix.map(i => reg[i].face)), top = f => { const c = M.cover(f); return c.length ? c[c.length - 1] : -1; }; return { map: M, kept: (shape) => collect(M, f => !S.has(f) && M.inside(f, shape), opts).flatMap(r => r.paths), top }; },
    };
  }
  /* Short links across small gaps, so that lines that nearly meet still close a region. */
  function bridges(shapes, gap) {
    const ends = [], out = [];
    shapes.forEach((sh, k) => { for (const c of sh.paths) if (!c.closed && c.segs.length) { const a = c.segs[0], b = c.segs[c.segs.length - 1], p = dir(a, 0), q = dir(b, 1); ends.push([a[0], a[1], -p[0], -p[1], k, c], [ex(b), ey(b), q[0], q[1], k, c]); } });
    for (const e of ends) {
      let best = null;
      shapes.forEach(sh => { for (const c of sh.paths) for (const s of c.segs) {
        if (c === e[5] && c.segs.length < 3) continue;
        const b = segBox(s); if (e[0] < b[0] - gap || e[0] > b[2] + gap || e[1] < b[1] - gap || e[1] > b[3] + gap) continue;
        const n = nearestOnSeg(s, e[0], e[1]); if (n.d > gap || n.d < 1e-6 || (c === e[5] && n.d < 1e-3)) { if (n.d < 1e-6 && c !== e[5]) best = [0]; continue; }
        if (!best || n.d < best[0]) best = [n.d, n.x, n.y];
      } });
      if (best && best[0] > 0) { const k = 1 + 1e-3 / best[0]; out.push({ cut: true, paths: [{ closed: false, segs: [[e[0], e[1], e[0] + (best[1] - e[0]) * k, e[1] + (best[2] - e[1]) * k]] }] }); }
    }
    return out;
  }
  function crossCount(s, x, y) {                              // signed crossings of the ray to the right of (x, y)
    if (s.length === 4) { if ((s[1] <= y) === (s[3] <= y)) return 0; const X = s[0] + (y - s[1]) / (s[3] - s[1]) * (s[2] - s[0]); return X > x ? (s[3] > s[1] ? 1 : -1) : 0; }
    const b = hullBox(s); if (y < b[1] || y > b[3] || x > b[2]) return 0;
    const ts = [0, ...extremes(s).sort((a, c) => a - c), 1]; let n = 0;
    for (let i = 1; i < ts.length; i++) {
      let lo = ts[i - 1], hi = ts[i]; const p = at(s, lo), q = at(s, hi); if ((p[1] <= y) === (q[1] <= y)) continue;
      if (min(p[0], q[0]) > x) { n += q[1] > p[1] ? 1 : -1; continue; } if (max(p[0], q[0]) <= x) continue;
      for (let k = 0; k < 44; k++) { const m = (lo + hi) / 2; if ((at(s, m)[1] <= y) === (p[1] <= y)) lo = m; else hi = m; }
      if (at(s, (lo + hi) / 2)[0] > x) n += q[1] > p[1] ? 1 : -1;
    }
    return n;
  }
  function contains(contours, x, y, rule) {
    let w = 0;
    for (const c of contours) { for (const s of c.segs) w += crossCount(s, x, y); const f = c.segs[0], l = c.segs[c.segs.length - 1]; if (f && (ex(l) !== f[0] || ey(l) !== f[1])) w += crossCount([ex(l), ey(l), f[0], f[1]], x, y); }
    return rule === "nonzero" ? w !== 0 : (w & 1) !== 0;
  }

  /* ---------- cutting ---------- */
  /* A line drawn across shapes: each comes back in pieces. */
  function knife(shape, cutters, opts) {
    const M = arrange([shape, { cut: true, paths: cutters }], opts), P = M.pieces;
    return collect(M, f => M.inside(f, 0), { ...opts, apart: e => M.uses[e].some(u => P[u.p].cut) }).map(r => r.paths);
  }
  /* An open line cut where the cutters cross it. */
  function cutLine(c, cutters) {
    const segs = c.segs, parts = []; let cur = [];
    const all = cutters.flatMap(k => k.segs), cuts = [];
    segs.forEach((s, i) => { const ts = []; for (const q of all) for (const x of crossings(s, q)) ts.push(x.t); cuts.push([...new Set(ts)].sort((a, b) => a - b)); });
    if (!cuts.some(l => l.length)) return [c];
    segs.forEach((s, i) => { let a = 0; for (const t of cuts[i]) { if (t - a > 1e-6) cur.push(sub(s, a, t)); if (cur.length) { parts.push(cur); cur = []; } a = t; } if (1 - a > 1e-6) cur.push(sub(s, a, 1)); });
    if (cur.length) parts.push(cur);
    if (c.closed && parts.length > 1 && !(cuts[0][0] < 1e-6)) { const l = parts.pop(); parts[0] = l.concat(parts[0]); }
    return parts.map(segs => ({ closed: false, segs }));
  }
  /* The parts of a line inside (or outside) an area. */
  function clipLine(c, area, inside, rule) {
    const edge = area.flatMap(a => a.segs).map(s => ({ s })), P = cutLine(c, area);
    if (P.length === 1 && P[0] === c) { const p = at(c.segs[0], 0.5); return contains(area, p[0], p[1], rule) === inside ? [c] : []; }
    const keep = P.map(q => { let L = 0; const ls = q.segs.map(s => segLen(s)), T = ls.reduce((a, b) => a + b, 0) / 2; let i = 0; while (i < ls.length - 1 && L + ls[i] < T) L += ls[i++]; const p = at(q.segs[i], tAtLen(q.segs[i], T - L, ls[i])); return contains(area, p[0], p[1], rule) === inside; });
    const out = []; P.forEach((q, i) => { if (!keep[i]) return; const l = out[out.length - 1]; if (l && keep[i - 1]) l.segs.push(...q.segs); else out.push({ closed: false, segs: q.segs.slice() }); });
    if (c.closed && out.length > 1 && keep[0] && keep[P.length - 1]) { const l = out.pop(); out[0].segs = l.segs.concat(out[0].segs); }
    return out;
  }

  /* ---------- the width of a line ---------- */
  function disc(x, y, r) { return ellipse(x, y, r, r); }
  function sector(x, y, a, b, r) {                            // from direction a to direction b, both of length 1, the short way
    const c = a[0] * b[1] - a[1] * b[0], sw = c > 0;
    const A = [x + a[0] * r, y + a[1] * r], B = [x + b[0] * r, y + b[1] * r];
    return { closed: true, segs: [[x, y, A[0], A[1]], ...arc(A[0], A[1], r, r, 0, false, sw, B[0], B[1]), [B[0], B[1], x, y]] };
  }
  function dashes(contours, pat, offset) {
    let p = pat.map(v => max(0, +v || 0)); if (p.length % 2) p = p.concat(p); const T = p.reduce((a, b) => a + b, 0); if (!(T > 1e-6)) return contours;
    const out = [];
    for (const c of contours) {
      const lens = c.segs.map(s => segLen(s)), total = lens.reduce((a, b) => a + b, 0); if (total / T > 5000) { out.push(c); continue; }
      let pos = -(((offset || 0) % T) + T) % T, i = 0; const spans = [];
      while (pos < total) { const l = p[i % p.length]; if (i % 2 === 0 && (pos + l > 0 || (l === 0 && pos === 0))) spans.push([max(0, pos), min(total, pos + l)]); pos += l; i++; if (i > 2e5) break; }
      const first = out.length;
      for (const [a, b] of spans) { const q = between(c, lens, a, b); if (q.segs.length) out.push(q); }
      if (c.closed && spans.length > 1 && spans[0][0] === 0 && abs(spans[spans.length - 1][1] - total) < 1e-6) { const l = out.pop(); out[first].segs = l.segs.concat(out[first].segs); }
    }
    return out;
  }
  function between(c, lens, a, b) {
    const segs = []; let L = 0;
    for (let i = 0; i < c.segs.length; i++) {
      const l = lens[i], s0 = max(0, a - L), s1 = min(l, b - L);
      if (s1 > s0 + 1e-9) { const t0 = tAtLen(c.segs[i], s0, l), t1 = tAtLen(c.segs[i], s1, l); if (t1 > t0) segs.push(sub(c.segs[i], t0, t1)); }
      else if (s1 === s0 && a === b && s0 >= 0 && s0 <= l) { const p = at(c.segs[i], tAtLen(c.segs[i], s0, l)), d = dir(c.segs[i], tAtLen(c.segs[i], s0, l)); segs.push([p[0], p[1], p[0] + d[0] * 1e-6, p[1] + d[1] * 1e-6]); break; }
      L += l; if (L > b) break;
    }
    return { closed: false, segs };
  }
  /* The area a line covers. o: { width | left, right | at(u) -> [left, right], join, cap, miter, dash, dashOffset } */
  function strokeParts(contours, o) {
    const parts = [], tol = o.tol || 0.01, join = o.join || "miter", cap = o.cap || "butt", ml = o.miter == null ? 4 : max(1, o.miter);
    const W = o.width == null ? 1 : o.width, wl = o.left == null ? W / 2 : o.left, wr = o.right == null ? W / 2 : o.right, vary = o.at || null;
    let src = clean(contours); if (o.dash && o.dash.length && o.dash.some(v => v > 0)) src = dashes(src, o.dash, o.dashOffset);
    for (const c of src) {
      const lens = vary ? c.segs.map(s => segLen(s)) : null, total = vary ? lens.reduce((a, b) => a + b, 0) || 1 : 1; let L0 = 0;
      const widths = (i, t) => vary ? vary((L0 + segLen(c.segs[i], 0, t)) / total) : [wl, wr];
      const n = c.segs.length;
      for (let i = 0; i < n; i++) {
        const s = c.segs[i];
        const off = (t, side) => { const p = at(s, t), d = dir(s, t), w = widths(i, t)[side > 0 ? 0 : 1] * side; return [p[0] + d[1] * w, p[1] - d[0] * w]; };
        /* one side, as curves through the true points, cut again until they follow */
        const edge = (t0, t1, side, depth, out) => {
          const mk = () => {
            const p = off(t0, side), q = off(t1, side);
            if (s.length === 4 && !vary) return [p[0], p[1], q[0], q[1]];
            const h = (t1 - t0) * 1e-3, a = off(t0 + h, side), b = off(t1 - h, side), k = (t1 - t0) / 3 / h;
            return [p[0], p[1], p[0] + (a[0] - p[0]) * k, p[1] + (a[1] - p[1]) * k, q[0] + (b[0] - q[0]) * k, q[1] + (b[1] - q[1]) * k, q[0], q[1]];
          };
          const g = mk(); if (s.length === 4 && !vary) { out.push(g); return; }
          let bad = 0; for (const u of [0.25, 0.5, 0.75]) { const w = off(t0 + (t1 - t0) * u, side), z = at(g, u); bad = max(bad, hypot(w[0] - z[0], w[1] - z[1])); }
          if (bad > tol && depth < 6) { const m = (t0 + t1) / 2; edge(t0, m, side, depth + 1, out); edge(m, t1, side, depth + 1, out); } else out.push(g);
        };
        const cutsAt = [0], sharp = [];
        if (s.length === 8) {                                 // bands that turn little, however suddenly the curve bends
          const ang = (d, e) => abs(atan2(d[0] * e[1] - d[1] * e[0], d[0] * e[0] + d[1] * e[1])); let turn = 0;
          const go = (a, b, da, db, depth) => {
            const m = (a + b) / 2, dm = dir(s, m), w = ang(da, dm) + ang(dm, db);
            if (w > 0.7 && depth < 16) { go(a, m, da, dm, depth + 1); go(m, b, dm, db, depth + 1); return; }
            if (w > 0.7) sharp.push(at(s, m)); if (turn + w > 0.7 && a > cutsAt[cutsAt.length - 1]) { cutsAt.push(a); turn = 0; } turn += w;
          };
          for (let k = 0; k < 8; k++) go(k / 8, (k + 1) / 8, dir(s, k / 8), dir(s, (k + 1) / 8), 0);
        }
        cutsAt.push(1);
        for (let k = 1; k < cutsAt.length; k++) {
          const A = [], B = [], t0 = cutsAt[k - 1], t1 = cutsAt[k]; edge(t0, t1, 1, 0, A); edge(t0, t1, -1, 0, B);
          const a0 = A[0], a1 = A[A.length - 1], b0 = B[0], b1 = B[B.length - 1], p0 = at(s, t0), p1 = at(s, t1);
          parts.push([{ closed: true, segs: [...A, [ex(a1), ey(a1), p1[0], p1[1]], [p1[0], p1[1], ex(b1), ey(b1)], ...B.slice().reverse().map(rev), [b0[0], b0[1], p0[0], p0[1]], [p0[0], p0[1], a0[0], a0[1]]] }]);
        }
        for (const q of sharp) { const w = widths(i, nearestOnSeg(s, q[0], q[1]).t); parts.push([disc(q[0], q[1], max(w[0], w[1]))]); }
        const last = i === n - 1;
        if (!last || c.closed) {
          const j = c.segs[(i + 1) % n], a = dir(s, 1), b = dir(j, 0), p = [ex(s), ey(s)], w = widths(i, 1);
          for (const q of corner(p, a, b, w, join, ml)) parts.push(q);
        }
        if (vary) L0 += lens[i];
      }
      if (!c.closed) {
        L0 = 0; const a = c.segs[0], b = c.segs[n - 1], w0 = vary ? vary(0) : [wl, wr], w1 = vary ? vary(1) : [wl, wr], d0 = dir(a, 0), d1_ = dir(b, 1);
        if (cap === "round") { if (max(...w0) > 0) parts.push(halfDisc([a[0], a[1]], [-d0[0], -d0[1]], w0[1], w0[0])); if (max(...w1) > 0) parts.push(halfDisc([ex(b), ey(b)], d1_, w1[0], w1[1])); }
        else if (cap === "square") { parts.push(boxEnd([a[0], a[1]], [-d0[0], -d0[1]], w0[1], w0[0])); parts.push(boxEnd([ex(b), ey(b)], d1_, w1[0], w1[1])); }
      }
    }
    return parts;
  }
  const boxEnd = (p, d, l, r) => { const w = (l + r) / 2, n = [d[1], -d[0]]; return [poly([[p[0] + n[0] * l, p[1] + n[1] * l], [p[0] + n[0] * l + d[0] * w, p[1] + n[1] * l + d[1] * w], [p[0] - n[0] * r + d[0] * w, p[1] - n[1] * r + d[1] * w], [p[0] - n[0] * r, p[1] - n[1] * r]])]; };
  function halfDisc(p, d, l, r) {
    const n = [d[1], -d[0]], w = (l + r) / 2, c = [p[0] + n[0] * (l - r) / 2, p[1] + n[1] * (l - r) / 2], A = [p[0] + n[0] * l, p[1] + n[1] * l], B = [p[0] - n[0] * r, p[1] - n[1] * r], T = [c[0] + d[0] * w, c[1] + d[1] * w], k = w * K;
    return [{ closed: true, segs: [[A[0], A[1], A[0] + d[0] * k, A[1] + d[1] * k, T[0] + n[0] * k, T[1] + n[1] * k, T[0], T[1]], [T[0], T[1], T[0] - n[0] * k, T[1] - n[1] * k, B[0] + d[0] * k, B[1] + d[1] * k, B[0], B[1]], [B[0], B[1], A[0], A[1]]] }];
  }
  function corner(p, a, b, w, join, ml) {
    const cr = a[0] * b[1] - a[1] * b[0], dt = a[0] * b[0] + a[1] * b[1]; if (abs(cr) < 1e-7 && dt > 0) return [];
    // turning left (cr > 0, the page has y down) opens the side of the normal (d.y, -d.x)
    const out = [], side = cr > 0 ? 1 : -1, r = side > 0 ? w[0] : w[1]; if (!(r > 0)) return out;
    const n = [a[1] * side, -a[0] * side], m = [b[1] * side, -b[0] * side];
    if (join === "round") { if (dt < -0.9999) { out.push(halfDisc(p, a, w[0], w[1])); return out; } out.push([sector(p[0], p[1], n, m, r)]); return out; }
    const A = [p[0] + n[0] * r, p[1] + n[1] * r], B = [p[0] + m[0] * r, p[1] + m[1] * r], h = sqrt(max(0, (1 + dt) / 2));
    if (join === "miter" && h > 1e-9 && 1 / h <= ml) { const k = r / (h * h * 2), T = [p[0] + (n[0] + m[0]) * k, p[1] + (n[1] + m[1]) * k]; out.push([poly([p, A, T, B])]); }
    else out.push([poly([p, A, B])]);
    return out;
  }
  /* The outline of a line, as clean closed curves. */
  function outline(contours, o) {
    o = o || {}; const parts = strokeParts(contours, o); if (!parts.length) return [];
    const M = arrange(parts.map(paths => ({ paths, rule: "nonzero" })), { sliver: 0 });
    return neat(collect(M, f => M.cover(f).length > 0, {}).flatMap(r => r.paths), o.fit == null ? 0.02 : o.fit);
  }
  /* Bigger (d > 0) or smaller (d < 0) by the same distance all round. */
  function offset(contours, d, o) {
    o = o || {}; if (!d) return contours;
    const src = clean(contours).map(c => c.closed ? c : { closed: true, segs: hypot(ex(c.segs[c.segs.length - 1]) - c.segs[0][0], ey(c.segs[c.segs.length - 1]) - c.segs[0][1]) > 1e-9 ? c.segs.concat([[ex(c.segs[c.segs.length - 1]), ey(c.segs[c.segs.length - 1]), c.segs[0][0], c.segs[0][1]]]) : c.segs });
    const solid = o.solid === false ? src : simplifyRule(src, o.rule || "evenodd");
    const parts = strokeParts(solid, { ...o, width: 2 * abs(d), join: o.join || "miter", miter: o.miter || 4 });
    const S = [{ paths: solid, rule: o.rule || "evenodd" }, ...parts.map(paths => ({ paths, rule: "nonzero" }))], M = arrange(S, { sliver: 0 });
    const R = collect(M, d > 0 ? f => M.cover(f).length > 0 : f => { const c = M.cover(f); return c.length === 1 && c[0] === 0; }, {});
    return neat(R.flatMap(r => r.paths).filter(c => abs(areaOf([c])) > 1e-4), o.fit == null ? 0.02 : o.fit);
  }

  /* ---------- fewer points, same drawing ---------- */
  function sampler(segs) {                                    // a run of segments as one curve by length
    const lens = segs.map(s => segLen(s)), total = lens.reduce((a, b) => a + b, 0), sum = []; let L = 0; for (const l of lens) { sum.push(L); L += l; }
    const find = u => { const x = max(0, min(total, u * total)); let i = 0, j = segs.length - 1; while (i < j) { const m = (i + j + 1) >> 1; if (sum[m] <= x) i = m; else j = m - 1; } return [i, tAtLen(segs[i], x - sum[i], lens[i])]; };
    return { total, at(u) { const [i, t] = find(u); return at(segs[i], t); }, dir(u, back) { let [i, t] = find(u); if (back && t < 1e-9 && i > 0) { i--; t = 1; } return dir(segs[i], t); } };
  }
  /* One cubic through points with given end directions; the best handles by least squares. */
  function fitOne(P, a, b) {
    const n = P.length, first = P[0], last = P[n - 1], U = [0]; for (let i = 1; i < n; i++) U.push(U[i - 1] + hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const T = U[n - 1] || 1; for (let i = 0; i < n; i++) U[i] /= T;
    const chord = hypot(last[0] - first[0], last[1] - first[1]); let s = null, err = Infinity, wi = 0;
    for (let it = 0; it < 6; it++) {
      let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
      for (let i = 0; i < n; i++) {
        const t = U[i], v = 1 - t, b0 = v * v * v, b1 = 3 * t * v * v, b2 = 3 * t * t * v, b3 = t * t * t;
        const ax = a[0] * b1, ay = a[1] * b1, bx = b[0] * b2, by = b[1] * b2, qx = P[i][0] - first[0] * (b0 + b1) - last[0] * (b2 + b3), qy = P[i][1] - first[1] * (b0 + b1) - last[1] * (b2 + b3);
        c00 += ax * ax + ay * ay; c01 += ax * bx + ay * by; c11 += bx * bx + by * by; x0 += ax * qx + ay * qy; x1 += bx * qx + by * qy;
      }
      const D = c00 * c11 - c01 * c01; let l = abs(D) > 1e-14 ? (x0 * c11 - x1 * c01) / D : 0, r = abs(D) > 1e-14 ? (c00 * x1 - c01 * x0) / D : 0;
      if (!(l > 1e-6 * T) || !(r > 1e-6 * T) || l > 3 * T || r > 3 * T) l = r = (chord || T) / 3;
      s = [first[0], first[1], first[0] + a[0] * l, first[1] + a[1] * l, last[0] + b[0] * r, last[1] + b[1] * r, last[0], last[1]];
      err = 0;
      for (let i = 1; i < n - 1; i++) {
        let t = U[i]; const p = at(s, t), g = d1(s, t), h = d2(s, t), ux = p[0] - P[i][0], uy = p[1] - P[i][1], f = g[0] * g[0] + g[1] * g[1] + ux * h[0] + uy * h[1];
        const e = hypot(ux, uy); if (e > err) { err = e; wi = i; }
        if (abs(f) > 1e-12) { t = max(0, min(1, t - (ux * g[0] + uy * g[1]) / f)); if (t > U[i - 1]) U[i] = t; }
      }
    }
    // the last fit is judged with parameters that were just moved: judge it once more
    err = 0; for (let i = 1; i < n - 1; i++) { const p = at(s, U[i]), e = hypot(p[0] - P[i][0], p[1] - P[i][1]); if (e > err) { err = e; wi = i; } }
    return { s, err, wi };
  }
  function fitSpan(segs, tol, out, depth) {
    if (segs.length === 1 && !(depth === 0 && tol > 0.3)) { out.push(segs[0]); return; }
    const S = sampler(segs), n = max(8, min(60, segs.length * 6)), P = []; for (let i = 0; i <= n; i++) P.push(S.at(i / n));
    P[0] = [segs[0][0], segs[0][1]]; P[n] = [ex(segs[segs.length - 1]), ey(segs[segs.length - 1])];
    const a = S.dir(0), e = S.dir(1, true), dx = P[n][0] - P[0][0], dy = P[n][1] - P[0][1], L = hypot(dx, dy);
    if (L > 1e-9) { let m = 0; for (const p of P) m = max(m, abs((p[0] - P[0][0]) * dy - (p[1] - P[0][1]) * dx) / L); if (m <= tol * 0.5 && S.total < L * 1.02) { out.push([P[0][0], P[0][1], P[n][0], P[n][1]]); return; } }
    const f = fitOne(P, a, [-e[0], -e[1]]);
    if (f.err <= tol || depth > 12) { out.push(f.s); return; }
    if (segs.length === 1) { out.push(segs[0]); return; }
    // cut at the join of two segments nearest to the worst place
    let k = 0, L2 = 0; const goal = f.wi / n * S.total; let bd = Infinity;
    for (let i = 0; i < segs.length - 1; i++) { L2 += segLen(segs[i]); if (abs(L2 - goal) < bd) { bd = abs(L2 - goal); k = i + 1; } }
    fitSpan(segs.slice(0, k), tol, out, depth + 1); fitSpan(segs.slice(k), tol, out, depth + 1);
  }
  function neat(contours, tol, cornerDeg) {
    if (!(tol > 0)) return contours;
    const lim = cos((cornerDeg == null ? 4 : cornerDeg) * PI / 180), out = [];
    for (const c of contours) {
      let segs = c.segs; const n = segs.length; if (n < 2) { out.push(c); continue; }
      const sharp = []; for (let i = 0; i < n; i++) { const p = segs[(i - 1 + n) % n], a = dir(p, 1), b = dir(segs[i], 0); if ((!c.closed && i === 0) || a[0] * b[0] + a[1] * b[1] < lim || (p.length === 4) !== (segs[i].length === 4) && p.length + segs[i].length === 12) sharp.push(i); }
      if (c.closed && !sharp.length) {                        // a smooth ring: cut it where it turns back
        const all = []; segs.forEach(s => { const ts = [0, ...extremes(s).filter(t => t > 0.02 && t < 0.98).sort((a, b) => a - b), 1]; for (let k = 1; k < ts.length; k++) all.push(sub(s, ts[k - 1], ts[k])); });
        segs = all; for (let i = 0; i < segs.length; i++) { const d = dir(segs[i], 0); if (min(abs(d[0]), abs(d[1])) < 0.01) sharp.push(i); }
        if (!sharp.length) sharp.push(0); for (let k = 1; k < sharp.length; k++) if (sharp[k] - sharp[k - 1] === 0) sharp.splice(k--, 1);
      }
      const m = segs.length, res = [], st = c.closed ? sharp : sharp.concat([m]);
      if (c.closed) for (let k = 0; k < sharp.length; k++) { const a = sharp[k], b = k + 1 < sharp.length ? sharp[k + 1] : sharp[0] + m, run = []; for (let i = a; i < b; i++) run.push(segs[i % m]); if (run.length) fitSpan(run, tol, res, 0); }
      else for (let k = 0; k + 1 < st.length; k++) fitSpan(segs.slice(st[k], st[k + 1]), tol, res, 0);
      if (res.length < c.segs.length && (res.length > 1 || !c.closed || res[0].length === 8)) out.push({ closed: c.closed, segs: tidy(res, c.closed, min(tol, 0.01)) }); else out.push(c);
    }
    return out;
  }
  /* Points drawn by hand, as smooth curves. */
  function fitPoints(P, o) {
    o = o || {}; const tol = o.tol || 1.5, lim = cos((o.corner == null ? 60 : o.corner) * PI / 180);
    P = P.filter((p, i) => !i || hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1e-6); if (P.length < 2) return null;
    let Q = P.map(p => [p[0], p[1]]);
    for (let k = 0; k < (o.smooth || 0); k++) Q = Q.map((p, i) => i && i < Q.length - 1 ? [(Q[i - 1][0] + 2 * p[0] + Q[i + 1][0]) / 4, (Q[i - 1][1] + 2 * p[1] + Q[i + 1][1]) / 4] : p);
    const reach = o.reach || tol * 2.5, L = [0]; for (let i = 1; i < Q.length; i++) L.push(L[i - 1] + hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
    const closed = !!o.closed, look = (i, s) => { let j = i; while (j + s >= 0 && j + s < Q.length && abs(L[j + s] - L[i]) < reach) j += s; j = max(0, min(Q.length - 1, j + s)); const d = [Q[j][0] - Q[i][0], Q[j][1] - Q[i][1]], l = hypot(d[0], d[1]) || 1; return [d[0] / l, d[1] / l]; };
    const cor = [0]; let last = 0; for (let i = 1; i < Q.length - 1; i++) { if (L[i] - L[last] < reach || L[Q.length - 1] - L[i] < reach) continue; const a = look(i, -1), b = look(i, 1), c = -(a[0] * b[0] + a[1] * b[1]); if (c < lim) { let best = c, bi = i; for (let j = i + 1; j < Q.length - 1 && L[j] - L[i] < reach; j++) { const x = look(j, -1), y = look(j, 1), z = -(x[0] * y[0] + x[1] * y[1]); if (z < best) { best = z; bi = j; } } cor.push(bi); last = i = bi; } } cor.push(Q.length - 1);
    const segs = [], go = (i, j, a, b, d) => {
      if (j - i === 1) { const l = hypot(Q[j][0] - Q[i][0], Q[j][1] - Q[i][1]) / 3; segs.push([Q[i][0], Q[i][1], Q[i][0] + a[0] * l, Q[i][1] + a[1] * l, Q[j][0] + b[0] * l, Q[j][1] + b[1] * l, Q[j][0], Q[j][1]]); return; }
      const run = Q.slice(i, j + 1), dx = Q[j][0] - Q[i][0], dy = Q[j][1] - Q[i][1], l = hypot(dx, dy); let m = 0; for (const p of run) m = max(m, abs((p[0] - Q[i][0]) * dy - (p[1] - Q[i][1]) * dx) / (l || 1));
      if (d === 0 && l > 0 && m <= tol * 0.35 && L[j] - L[i] < l * 1.05) { segs.push([Q[i][0], Q[i][1], Q[j][0], Q[j][1]]); return; }
      const f = fitOne(run, a, b); if (f.err <= tol) { segs.push(f.s); return; }
      const k = max(i + 1, min(j - 1, i + f.wi)), u = look(k, 1), v = look(k, -1); let tx = u[0] - v[0], ty = u[1] - v[1]; const h = hypot(tx, ty) || 1; tx /= h; ty /= h;
      go(i, k, a, [-tx, -ty], d + 1); go(k, j, [tx, ty], b, d + 1);
    };
    let ring = null; if (closed) { const a = look(0, 1), b = look(Q.length - 1, -1); if (-(a[0] * b[0] + a[1] * b[1]) > lim) { const tx = a[0] - b[0], ty = a[1] - b[1], h = hypot(tx, ty) || 1; ring = [tx / h, ty / h]; } }
    for (let k = 1; k < cor.length; k++) if (cor[k] > cor[k - 1]) go(cor[k - 1], cor[k], k === 1 && ring ? ring : look(cor[k - 1], 1), k === cor.length - 1 && ring ? [-ring[0], -ring[1]] : look(cor[k], -1), 0);
    return { closed, segs };
  }
  /* A smooth line through every point: the curvature pen. pts: [{ x, y, corner }] */
  function through(pts, closed) {
    const n = pts.length; if (n < 2) return { closed: false, segs: [] };
    const T = pts.map((p, i) => {
      if (p.corner) return null; const a = pts[i - 1] || (closed ? pts[n - 1] : null), b = pts[i + 1] || (closed ? pts[0] : null); if (!a || !b) return null;
      const ax = p.x - a.x, ay = p.y - a.y, bx = b.x - p.x, by = b.y - p.y, la = hypot(ax, ay) || 1e-9, lb = hypot(bx, by) || 1e-9;
      // the tangent of the circle through the three points
      let tx = ax / la * lb + bx / lb * la, ty = ay / la * lb + by / lb * la; const l = hypot(tx, ty); if (l < 1e-9) return [-ay / la, ax / la]; return [tx / l, ty / l];
    });
    const segs = [];
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n], u = T[i], v = T[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, L = hypot(dx, dy);
      if (!u && !v) { segs.push([a.x, a.y, b.x, b.y]); continue; }
      const c = [dx / L, dy / L], h = (t) => { const q = t ? max(-1, min(1, t[0] * c[0] + t[1] * c[1])) : 1, w = acos(q); return w < 2.6 ? 4 / 3 * tan(w / 2) / (2 * sin(w) || 1) : 1.2; };
      const refl = (t, back) => { const d = t[0] * c[0] + t[1] * c[1]; return [2 * d * c[0] - t[0], 2 * d * c[1] - t[1]]; };
      const s = u || refl(v), e = v || refl(u), k = u ? min(1.2, max(0.33, h(u) || 0.333)) : 0.33, m = v ? min(1.2, max(0.33, h(v) || 0.333)) : 0.33;
      segs.push([a.x, a.y, a.x + (u ? s[0] * L * k : dx / 3), a.y + (u ? s[1] * L * k : dy / 3), b.x - (v ? e[0] * L * m : dx / 3), b.y - (v ? e[1] * L * m : dy / 3), b.x, b.y]);
    }
    return { closed: !!closed, segs };
  }

  /* ---------- corners ---------- */
  /* Rounds (or cuts, or bites) the sharp corners. r may be a number or a function of the corner's number. */
  function roundCorners(contours, r, kind) {
    const R = typeof r === "function" ? r : () => r; let id = 0;
    return contours.map(c => {
      const n = c.segs.length, lens = c.segs.map(s => segLen(s)), cut = [], want = [];
      for (let i = 0; i < n; i++) {                           // the corner at the start of segment i
        const p = c.segs[(i - 1 + n) % n], s = c.segs[i], num = id++;
        if ((!c.closed && i === 0) || (n < 2)) { want.push(0); continue; }
        const a = dir(p, 1), b = dir(s, 0), dt = max(-1, min(1, a[0] * b[0] + a[1] * b[1])), ang = acos(dt); const rr = +R(num) || 0;
        want.push(ang < 0.05 || ang > PI - 1e-3 || !(rr > 0) ? 0 : rr * tan(ang / 2));
      }
      const give = want.map((w, i) => { if (!w) return 0; const pi = (i - 1 + n) % n, nx_ = want[(i + 1) % n] || 0, pr = want[pi] || 0; const l1 = lens[pi], l2 = lens[i]; return min(w, l2 * (w / (w + nx_)), l1 * (w / (w + pr))) * (1 - 1e-6); });
      const out = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = give[i], b = c.closed || i < n - 1 ? give[j] : 0, s = c.segs[i], t0 = a ? tAtLen(s, a, lens[i]) : 0, t1 = b ? tAtLen(s, lens[i] - b, lens[i]) : 1;
        if (t1 > t0 + 1e-7) out.push(sub(s, t0, t1));
        if (b) {
          const e = c.segs[j], tn = tAtLen(e, b, lens[j]), p = at(s, t1), q = at(e, tn), u = dir(s, t1), v = dir(e, tn);
          if (kind === "cut") out.push([p[0], p[1], q[0], q[1]]);
          else if (kind === "bite") { const x = ex(s), y = ey(s), cr = u[0] * v[1] - u[1] * v[0]; out.push(...arc(p[0], p[1], hypot(p[0] - x, p[1] - y), hypot(p[0] - x, p[1] - y), 0, false, cr < 0, q[0], q[1])); }
          else { const w = acos(max(-1, min(1, u[0] * v[0] + u[1] * v[1]))), d = hypot(q[0] - p[0], q[1] - p[1]), h = w > 1e-4 ? d / (2 * sin(w / 2)) * 4 / 3 * tan(w / 4) : d / 3; out.push([p[0], p[1], p[0] + u[0] * h, p[1] + u[1] * h, q[0] - v[0] * h, q[1] - v[1] * h, q[0], q[1]]); }
        }
      }
      return { closed: c.closed, segs: out };
    });
  }

  /* ---------- from one shape to another ---------- */
  function resample(c, n, start) {                            // n+1 points equally far apart, with directions
    const S = sampler(c.segs), P = []; for (let i = 0; i <= n; i++) { let u = i / n + (start || 0); if (c.closed) u = ((u % 1) + 1) % 1; else u = min(1, u); P.push(S.at(u)); } return P;
  }
  function blend(A, B, t) {                                   // contours in between; t from 0 to 1
    const pair = (a, b) => {
      let x = a, y = b; const closed = a.closed && b.closed;
      if (closed && areaOf([x]) * areaOf([y]) < 0) y = reverse(y);
      const bx = box([x]), by = box([y]);
      if (closed) {                                           // start both where the shapes agree best
        const N = 48, P = resample(x, N), Q = resample(y, N), nn = (p, b) => [(p[0] - b.x) / (b.w || 1), (p[1] - b.y) / (b.h || 1)]; let best = 0, bd = Infinity; const p = P.slice(0, N).map(q => nn(q, bx)), q = Q.slice(0, N).map(q => nn(q, by));
        for (let k = 0; k < N; k++) { let d = 0; for (let i = 0; i < N; i += 1) { const u = p[i], v = q[(i + k) % N]; d += (u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2; } if (d < bd - 1e-9) { bd = d; best = k; } }
        y = rotateStart(y, best / N);
      } else { const f = (c, e) => e ? at(c.segs[c.segs.length - 1], 1) : at(c.segs[0], 0), a0 = f(x, 0), a1 = f(x, 1), b0 = f(y, 0), b1 = f(y, 1), D = (p, q) => hypot(p[0] - q[0], p[1] - q[1]); if (D(a0, b1) + D(a1, b0) < D(a0, b0) + D(a1, b1) - 1e-6) y = reverse(y); }
      const u = splitsOf(x), v = splitsOf(y), all = [...new Set([...u, ...v].map(k => round(k * 1e5) / 1e5))].sort((p, q) => p - q).filter((k, i, a) => !i || k - a[i - 1] > 0.004); all[0] = 0; all[all.length - 1] = 1;
      const s = atSplits(x, all), r = atSplits(y, all);
      return { closed, segs: s.map((m, i) => m.map((w, k) => w + (r[i][k] - w) * t)) };
    };
    const n = max(A.length, B.length), out = []; for (let i = 0; i < n; i++) { const a = A[i], b = B[i]; if (a && b) out.push(pair(a, b)); else { const c = a || b, q = box(a ? B : A), z = { closed: c.closed, segs: c.segs.map(s => s.map((_, k) => k % 2 ? q.y + q.h / 2 : q.x + q.w / 2)) }, k = a ? t : 1 - t; out.push({ closed: c.closed, segs: c.segs.map((s, j) => s.map((w, m) => w + (z.segs[j][m] - w) * k)) }); } }
    return out;
  }
  const asCubic = s => s.length === 8 ? s : [s[0], s[1], s[0] + (s[2] - s[0]) / 3, s[1] + (s[3] - s[1]) / 3, s[0] + (s[2] - s[0]) * 2 / 3, s[1] + (s[3] - s[1]) * 2 / 3, s[2], s[3]];
  function splitsOf(c) { const l = c.segs.map(s => segLen(s)), T = l.reduce((a, b) => a + b, 0) || 1; let L = 0; return [0, ...l.map(v => (L += v) / T)]; }
  function atSplits(c, U) { const l = c.segs.map(s => segLen(s)), T = l.reduce((a, b) => a + b, 0) || 1, out = []; for (let i = 1; i < U.length; i++) { const q = between(c, l, U[i - 1] * T, U[i] * T).segs; let s = q.length === 1 ? q[0] : q.length ? (() => { const b = q.reduce((a, b) => segLen(a) >= segLen(b) ? a : b).slice(); b[0] = q[0][0]; b[1] = q[0][1]; const z = q[q.length - 1]; b[b.length - 2] = ex(z); b[b.length - 1] = ey(z); return b; })() : [0, 0, 0, 0]; out.push(asCubic(s)); } return out; }
  function rotateStart(c, u) {                                // the same ring, starting elsewhere
    if (!c.closed || u <= 0 || u >= 1) return c; const l = c.segs.map(s => segLen(s)), T = l.reduce((a, b) => a + b, 0), x = u * T; let L = 0;
    for (let i = 0; i < c.segs.length; i++) { if (L + l[i] > x + 1e-9) { const t = tAtLen(c.segs[i], x - L, l[i]), r = c.segs.slice(i + 1).concat(c.segs.slice(0, i)); if (t < 1e-3) return { closed: true, segs: [c.segs[i], ...r] }; if (t > 1 - 1e-3) return { closed: true, segs: [...r, c.segs[i]] }; return { closed: true, segs: [sub(c.segs[i], t, 1), ...r, sub(c.segs[i], 0, t)] }; } L += l[i]; }
    return c;
  }

  /* ---------- places on a path ---------- */
  function walker(contours) {                                 // for text and objects along a path
    const cs = contours.filter(c => c.segs.length).map(c => ({ c, S: sampler(c.segs) })), total = cs.reduce((a, b) => a + b.S.total, 0);
    return { total, at(x) { if (!cs.length) return null; let i = 0; while (i < cs.length - 1 && x > cs[i].S.total) { x -= cs[i].S.total; i++; } const { c, S } = cs[i], T = S.total || 1; if (c.closed) x = ((x % T) + T) % T; const u = x / T, p = S.at(u), d = S.dir(u); if (!c.closed && x < 0) return { x: p[0] + d[0] * x, y: p[1] + d[1] * x, a: atan2(d[1], d[0]) }; if (!c.closed && x > T) return { x: p[0] + d[0] * (x - T), y: p[1] + d[1] * (x - T), a: atan2(d[1], d[0]) }; return { x: p[0], y: p[1], a: atan2(d[1], d[0]) }; } };
  }
  function nearest(contours, x, y) {
    let b = null; contours.forEach((c, i) => c.segs.forEach((s, j) => { const h = hullBox(s); if (b && (max(h[0] - x, x - h[2], 0) > b.d || max(h[1] - y, y - h[3], 0) > b.d)) return; const n = nearestOnSeg(s, x, y); if (!b || n.d < b.d) b = { ...n, contour: i, seg: j }; })); return b;
  }

  root.FCVector = {
    at, d1, dir, sub, rev, segBox, segLen, tAtLen, nearestOnSeg, crossings, extremes,
    clean, fromPts, toPts, transform, deform, box, area: areaOf, length, reverse, toD, parseD, arc, rect, poly, ellipse,
    arrange, collect, combine, pathfinder, simplifyRule, builder, bridges, contains, knife, cutLine, clipLine,
    outline, strokeParts, offset, dashes, neat, tidy, fitPoints, through, roundCorners, blend, resample, rotateStart, walker, nearest, sampler,
  };
})(typeof window !== "undefined" ? window : globalThis);

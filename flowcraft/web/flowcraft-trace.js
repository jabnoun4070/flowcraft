/* ============================================================
 * flowcraft-trace.js — pictures into shapes
 *
 * Two ways, because a logo and a photograph are two different questions.
 *
 *   flat()     logos, icons, drawings with few colours. It finds the real
 *              colours first (a mixed pixel on an edge is not a colour), gives
 *              every pixel to one of them, and then rebuilds each outline from
 *              what a person would draw: circles, ellipses, straight lines,
 *              corners, and curves only for the rest. Shapes are stacked: a
 *              disc with a smaller disc on it comes back as two whole discs.
 *   tones()    photographs and paintings. VTracer (visioncortex, MIT or
 *              Apache 2.0) does this in WebAssembly.
 *
 * Both answer { width, height, layers:[{ color, d }] }, back to front, in the
 * pixels of the picture. No DOM: the same file runs in Node for the tests.
 * ============================================================ */

/* ------------------------------------------------------------ colour */

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
/** OKLab, times 100: a distance of 2 is just visible, 10 is another colour. */
export function lab(r, g, b) {
  const R = LIN[r | 0], G = LIN[g | 0], B = LIN[b | 0];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
          100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
          100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const hex = c => "#" + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

/** How far p is from the straight mix of a and b, and how much of b is in it. */
function mix(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], n = dx * dx + dy * dy + dz * dz;
  if (n < 1e-9) return [Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]), 0];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / n));
  return [Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy, p[2] - a[2] - t * dz), t];
}

/** Which pixels lie in an even area: the others are edges, or the dust of JPEG around them. */
function evenness(D, W, H, most) {
  const ok = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let good = 1;
    for (let c = 0; c < 4 && good; c++) {
      let lo = 255, hi = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) {
        const q = D[(v * W + u) * 4 + c]; if (q < lo) lo = q; if (q > hi) hi = q;
      }
      if (hi - lo > most) good = 0;
    }
    ok[y * W + x] = good;
  }
  return ok;
}

/**
 * The colours the picture was made of.
 * `most` is a limit, not a wish: three colours stay three colours.
 */
export function palette(img, { most = 16, apart = 6, least = 0.0004 } = {}) {
  const { data: D, width: W, height: H } = img, N = W * H;
  const even = evenness(D, W, H, 22);
  const gather = use => {
    const bins = new Map();
    for (let i = 0; i < N; i++) {
      if (!use(i)) continue;
      const p = i * 4, k = (D[p] >> 3) << 10 | (D[p + 1] >> 3) << 5 | D[p + 2] >> 3;
      let b = bins.get(k); if (!b) bins.set(k, b = [0, 0, 0, 0]);
      b[0] += D[p]; b[1] += D[p + 1]; b[2] += D[p + 2]; b[3]++;
    }
    return [...bins.values()].map(b => ({ n: b[3], rgb: [b[0] / b[3], b[1] / b[3], b[2] / b[3]] })).map(b => ({ ...b, lab: lab(...b.rgb) })).sort((a, b) => b.n - a.n);
  };
  const out = [];
  const pick = (bins, floor, extra = () => true) => {
    const left = bins.slice();
    while (out.length < most && left.length) {
      // the densest place in the colour space, not only the fullest box: noise spreads one colour over several boxes
      let best = -1, bn = 0;
      const look = Math.min(left.length, 160);
      for (let i = 0; i < look; i++) { let n = 0; for (const o of left) if (far(left[i].lab, o.lab) < apart * 0.6) n += o.n; if (n > bn) { bn = n; best = i; } }
      if (best < 0 || bn < floor) break;
      let c = left[best].lab, rgb = left[best].rgb;
      for (let k = 0; k < 3; k++) {
        let s = [0, 0, 0], n = 0;
        for (const o of left) if (far(c, o.lab) < apart * 0.7) { for (let q = 0; q < 3; q++) s[q] += o.rgb[q] * o.n; n += o.n; }
        if (n) { rgb = s.map(v => v / n); c = lab(...rgb); }
      }
      if (extra(c) && out.every(o => far(o.lab, c) >= apart)) out.push({ rgb, lab: c, n: bn });
      for (let i = left.length - 1; i >= 0; i--) if (far(left[i].lab, c) < apart) left.splice(i, 1);
    }
  };
  pick(gather(i => even[i] && D[i * 4 + 3] > 127), Math.max(6, N * least));
  /* Thin lines have no even inside. What is far from every colour AND is not a
     mix of two of them is a colour of its own. */
  const known = out.slice(), rgb = known.map(o => o.rgb);
  if (known.length) pick(gather(i => {
    if (even[i] || D[i * 4 + 3] < 128) return false;
    const p = [D[i * 4], D[i * 4 + 1], D[i * 4 + 2]];
    for (let a = 0; a < rgb.length; a++) for (let b = a; b < rgb.length; b++) if (mix(p, rgb[a], rgb[b])[0] < 34) return false;
    return true;
  }), Math.max(10, N * least), c => known.every(o => far(o.lab, c) > apart * 1.6));
  // a thin colour that is only the mix of two others is the edge of a letter, not a colour
  for (let i = out.length - 1; i >= known.length; i--) if (out.some((a, x) => x !== i && out.some((b, y) => y > x && y !== i && mix(out[i].rgb, a.rgb, b.rgb)[0] < 30))) out.splice(i, 1);
  // near white and near black are meant to be white and black
  for (const o of out) { if (Math.min(...o.rgb) > 249) o.rgb = [255, 255, 255]; if (Math.max(...o.rgb) < 7) o.rgb = [0, 0, 0]; }
  return out.sort((a, b) => b.n - a.n);
}

/* ------------------------------------------------------------ every pixel to one colour */

const cub = t => { const a = Math.abs(t); return a <= 1 ? (1.5 * a - 2.5) * a * a + 1 : a < 2 ? ((-0.5 * a + 2.5) * a - 4) * a + 2 : 0; };
/** Larger, with the edges where they were. */
export function enlarge(img, k) {
  const { data: D, width: W, height: H } = img, w = W * k, h = H * k;
  if (k === 1) return { data: Float32Array.from(D), width: W, height: H };
  const T = new Float32Array(w * H * 4), O = new Float32Array(w * h * 4);
  const taps = n => Array.from({ length: n * k }, (_, i) => { const c = (i + 0.5) / k - 0.5, f = Math.floor(c); return [-1, 0, 1, 2].map(o => [Math.max(0, Math.min(n - 1, f + o)), cub(c - f - o)]); });
  const X = taps(W), Y = taps(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const t = X[x], o = (y * w + x) * 4; for (let c = 0; c < 4; c++) T[o + c] = D[(y * W + t[0][0]) * 4 + c] * t[0][1] + D[(y * W + t[1][0]) * 4 + c] * t[1][1] + D[(y * W + t[2][0]) * 4 + c] * t[2][1] + D[(y * W + t[3][0]) * 4 + c] * t[3][1]; }
  for (let y = 0; y < h; y++) { const t = Y[y]; for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; for (let c = 0; c < 4; c++) O[o + c] = Math.max(0, Math.min(255, T[(t[0][0] * w + x) * 4 + c] * t[0][1] + T[(t[1][0] * w + x) * 4 + c] * t[1][1] + T[(t[2][0] * w + x) * 4 + c] * t[2][1] + T[(t[3][0] * w + x) * 4 + c] * t[3][1])); } }
  return { data: O, width: w, height: h };
}

/**
 * The number of a colour for every pixel of the enlarged picture; 255 = clear.
 * A pixel on an edge may only take a colour that really stands beside it. That
 * is what keeps a grey seam from growing between black letters and white paper.
 */
export function label(img, big, k, pal) {
  const { data: D, width: W, height: H } = img, N = W * H, n = pal.length;
  const even = evenness(D, W, H, 22), rgb = pal.map(p => p.rgb), labs = pal.map(p => p.lab);
  const near = new Uint32Array(N), cache = new Map();
  const nearest = (r, g, b) => {
    const key = (r >> 1) << 14 | (g >> 1) << 7 | b >> 1; let v = cache.get(key);
    if (v === undefined) { const c = lab(r, g, b); let bd = 1e9; v = 0; for (let j = 0; j < n; j++) { const d = far(c, labs[j]); if (d < bd) { bd = d; v = j; } } cache.set(key, v); }
    return v;
  };
  let mask = new Uint32Array(N);
  for (let i = 0; i < N; i++) if (even[i] && D[i * 4 + 3] > 127) mask[i] = 1 << nearest(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]);
  for (let r = 0; r < 3; r++) {                        // who stands within three pixels
    near.set(mask);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let m = mask[i];
      if (x) m |= mask[i - 1]; if (x < W - 1) m |= mask[i + 1]; if (y) m |= mask[i - W]; if (y < H - 1) m |= mask[i + W];
      near[i] = m;
    }
    mask = near.slice();
  }
  const w = big.width, h = big.height, B = big.data, L = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { const sy = (y / k) | 0; for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (B[o + 3] < 128) { L[y * w + x] = 255; continue; }
    const p = [B[o], B[o + 1], B[o + 2]], m = near[sy * W + ((x / k) | 0)];
    let best = -1, bd = 1e9;
    for (let j = 0; j < n; j++) if (m >>> j & 1) { const c = rgb[j], d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; best = j; } }
    if (best < 0) best = nearest(p[0], p[1], p[2]);
    else if (bd > 900) {                               // unlike its neighbours: part of a thin line of another colour?
      let r = Math.sqrt(bd), bj = best;
      for (let j = 0; j < n; j++) if (!(m >>> j & 1)) for (let a = 0; a < n; a++) if (m >>> a & 1) { const [d, t] = mix(p, rgb[a], rgb[j]); if (t >= 0.5 && d < r * 0.6) { r = d; bj = j; } }
      // ...but a mix of two neighbours is only an edge
      let edge = 1e9; for (let a = 0; a < n; a++) if (m >>> a & 1) for (let b = a + 1; b < n; b++) if (m >>> b & 1) edge = Math.min(edge, mix(p, rgb[a], rgb[b])[0]);
      if (edge > 38 && edge > r * 2) best = bj;
    }
    L[y * w + x] = best;
  } }
  return L;
}

/** Connected areas. Small ones are given to the neighbour they touch most. */
export function regions(L, w, h, least, thin = 0) {
  const N = w * h, id = new Int32Array(N).fill(-1), stack = new Int32Array(N);
  for (let pass = 0; ; pass++) {
    id.fill(-1); const R = []; let small = 0;
    for (let s = 0; s < N; s++) {
      if (id[s] >= 0) continue;
      const c = L[s], me = R.length; let top = 0, n = 0, rim = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      stack[top++] = s; id[s] = me; const first = [s];
      while (top) {
        const i = stack[--top], x = i % w, y = (i / w) | 0; n++; rim += (!x || L[i - 1] !== c) + (x === w - 1 || L[i + 1] !== c) + (!y || L[i - w] !== c) + (y === h - 1 || L[i + w] !== c);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x && id[i - 1] < 0 && L[i - 1] === c) { id[i - 1] = me; stack[top++] = i - 1; }
        if (x < w - 1 && id[i + 1] < 0 && L[i + 1] === c) { id[i + 1] = me; stack[top++] = i + 1; }
        if (y && id[i - w] < 0 && L[i - w] === c) { id[i - w] = me; stack[top++] = i - w; }
        if (y < h - 1 && id[i + w] < 0 && L[i + w] === c) { id[i + w] = me; stack[top++] = i + w; }
      }
      const go = n < least || 2 * n / rim < thin; R.push({ c, n, go, at: first[0], box: [x0, y0, x1, y1] });
      if (go) small++;
    }
    if (!small || pass > 5) return { id, list: R };
    const votes = new Map();
    for (let i = 0; i < N; i++) { const r = R[id[i]]; if (!r.go) continue; const x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < N - w ? i + w : -1]) if (j >= 0 && id[j] !== id[i]) {
        const o = R[id[j]]; let v = votes.get(id[i]); if (!v) votes.set(id[i], v = {}); v[o.c] = (v[o.c] || 0) + (o.go ? 0.01 : 1); } }
    const to = new Map(); for (const [r, v] of votes) to.set(r, +Object.keys(v).reduce((a, b) => v[b] > v[a] ? b : a));
    for (let i = 0; i < N; i++) if (to.has(id[i])) L[i] = to.get(id[i]);
  }
}

/** The outer border of one area, walked with the area on the right. Middles of the pixel sides, so a slope is a slope and not a staircase. */
function outline(id, w, h, me, start) {
  const is = (x, y) => x >= 0 && y >= 0 && x < w && y < h && id[y * w + x] === me;
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  let x = start % w, y = (start / w) | 0, d = 0; const sx = x, sy = y, P = [];
  // corner (x,y) is the top left of the first pixel in reading order; walking right along its top side
  for (let g = 0; g < 8 * (w + h) * 64; g++) {
    P.push([x + DX[d] / 2, y + DY[d] / 2]);
    x += DX[d]; y += DY[d];
    // pixels ahead: left and right of the way
    const [lx, ly, rx, ry] = d === 0 ? [x, y - 1, x, y] : d === 1 ? [x, y, x - 1, y] : d === 2 ? [x - 1, y, x - 1, y - 1] : [x - 1, y - 1, x, y - 1];
    if (is(lx, ly) && is(rx, ry)) d = (d + 3) % 4; else if (!is(rx, ry)) d = (d + 1) % 4;
    if (x === sx && y === sy && d === 0) break;
  }
  return P;
}

/* ------------------------------------------------------------ what a person would have drawn */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]], mul = (a, s) => [a[0] * s, a[1] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1], len = a => Math.hypot(a[0], a[1]), unit = a => { const l = len(a); return l < 1e-9 ? [0, 0] : [a[0] / l, a[1] / l]; };

/** The distance that all but the worst points in a hundred keep. */
function most(D) { const a = Float64Array.from(D, Math.abs).sort(); return Math.max(a[Math.min(a.length - 1, Math.floor(a.length * 0.97))], a[a.length - 1] * 0.6); }
function lineOf(P, i, j) {                             // total least squares: point, direction, worst distance
  let mx = 0, my = 0; const n = j - i + 1;
  for (let k = i; k <= j; k++) { mx += P[k][0]; my += P[k][1]; } mx /= n; my /= n;
  let xx = 0, xy = 0, yy = 0; for (let k = i; k <= j; k++) { const a = P[k][0] - mx, b = P[k][1] - my; xx += a * a; xy += a * b; yy += b * b; }
  const t = 0.5 * Math.atan2(2 * xy, xx - yy); let d = [Math.cos(t), Math.sin(t)]; if (dot(d, sub(P[j], P[i])) < 0) d = mul(d, -1);
  const D = []; for (let k = i; k <= j; k++) D.push((P[k][0] - mx) * d[1] - (P[k][1] - my) * d[0]);
  // the bow: a flat arc hides from a distance, but its middle and its ends lie on different sides
  const q = Math.max(1, Math.floor(n / 4)), mean = (a, b) => { let v = 0; for (let k = a; k < b; k++) v += D[k]; return v / (b - a); };
  return { p: [mx, my], d, e: most(D), bow: n < 8 ? 0 : Math.abs(mean(q, n - q) - (mean(0, q) + mean(n - q, n)) / 2) };
}
function circleOf(P, i, j) {                           // Kåsa around the middle, then a few Gauss steps
  let mx = 0, my = 0; const n = j - i + 1; for (let k = i; k <= j; k++) { mx += P[k][0]; my += P[k][1]; } mx /= n; my /= n;
  let uu = 0, uv = 0, vv = 0, uz = 0, vz = 0, z = 0;
  for (let k = i; k <= j; k++) { const u = P[k][0] - mx, v = P[k][1] - my, q = u * u + v * v; uu += u * u; uv += u * v; vv += v * v; uz += u * q; vz += v * q; z += q; }
  const D = uu * vv - uv * uv; if (Math.abs(D) < 1e-9) return null;
  let a = (uz * vv - vz * uv) / (2 * D), b = (vz * uu - uz * uv) / (2 * D), r = Math.sqrt(a * a + b * b + z / n); a += mx; b += my;
  for (let g = 0; g < 6; g++) {
    let A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0];
    for (let k = i; k <= j; k++) { const dx = P[k][0] - a, dy = P[k][1] - b, q = Math.hypot(dx, dy) || 1e-9, J = [-dx / q, -dy / q, -1], f = q - r; for (let u = 0; u < 3; u++) { y[u] -= J[u] * f; for (let v = 0; v < 3; v++) A[u][v] += J[u] * J[v]; } }
    const s = solve(A, y); if (!s) break; a += s[0]; b += s[1]; r += s[2];
  }
  const R = []; for (let k = i; k <= j; k++) R.push(Math.hypot(P[k][0] - a, P[k][1] - b) - r);
  return r > 0 && isFinite(r) ? { c: [a, b], r, e: most(R) } : null;
}
function solve(A, y) {
  const n = y.length, M = A.map((r, i) => [...r, y[i]]);
  for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; if (Math.abs(M[p][i]) < 1e-12) return null; [M[i], M[p]] = [M[p], M[i]];
    for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let q = i; q <= n; q++) M[k][q] -= f * M[i][q]; } }
  return M.map((r, i) => r[n] / r[i]);
}
function ellipseOf(P) {                                // conic x²+Bxy+Cy²+Dx+Ey+F, scaled; then how far the points are
  let mx = 0, my = 0, s = 0; for (const p of P) { mx += p[0]; my += p[1]; } mx /= P.length; my /= P.length; for (const p of P) s = Math.max(s, Math.abs(p[0] - mx), Math.abs(p[1] - my)); if (s < 1e-6) return null;
  const A = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]), y = [0, 0, 0, 0, 0];
  for (const p of P) { const u = (p[0] - mx) / s, v = (p[1] - my) / s, r = [u * v, v * v, u, v, 1]; for (let i = 0; i < 5; i++) { y[i] -= r[i] * u * u; for (let j = 0; j < 5; j++) A[i][j] += r[i] * r[j]; } }
  const q = solve(A, y); if (!q) return null; const [B, C, D, E, F] = q, k = 4 * C - B * B; if (k <= 1e-6) return null;
  const cx = (B * E - 2 * C * D) / k, cy = (B * D - 2 * E) / k, f = -(F + (D * cx + E * cy) / 2), t = 0.5 * Math.atan2(B, 1 - C), c = Math.cos(t), n = Math.sin(t);
  const l1 = c * c + B * c * n + C * n * n, l2 = n * n - B * c * n + C * c * c; if (f / l1 <= 0 || f / l2 <= 0) return null;
  const a = Math.sqrt(f / l1) * s, b = Math.sqrt(f / l2) * s, o = [cx * s + mx, cy * s + my]; let e = 0;
  for (const p of P) { const dx = p[0] - o[0], dy = p[1] - o[1], u = dx * c + dy * n, v = -dx * n + dy * c, g = Math.hypot(u / a, v / b), gr = Math.hypot(u / (a * a), v / (b * b)); e = Math.max(e, Math.abs(g * g - 1) / (2 * gr || 1)); }
  return { c: o, a, b, t, e };
}

const bez = (C, t) => { const m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t; return [C[0][0] * a + C[1][0] * b + C[2][0] * c + C[3][0] * d, C[0][1] * a + C[1][1] * b + C[2][1] * c + C[3][1] * d]; };
function curves(P, i, j, t1, t2, tol, out, deep = 0) { // Schneider: one cubic if it fits, else cut where it is worst
  const A = P[i], B = P[j], L = len(sub(B, A));
  if (j - i < 3) { out.push([A, add(A, mul(t1, L / 3)), add(B, mul(t2, L / 3)), B]); return; }
  let u = [0]; for (let k = i + 1; k <= j; k++) u.push(u[k - i - 1] + len(sub(P[k], P[k - 1]))); const all = u[u.length - 1] || 1; u = u.map(v => v / all);
  let C, w = 0, at = 0;
  for (let g = 0; g < 5; g++) {
    let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    for (let k = i; k <= j; k++) { const t = u[k - i], m = 1 - t, b0 = m * m * m, b1 = 3 * m * m * t, b2 = 3 * m * t * t, b3 = t * t * t, a1 = mul(t1, b1), a2 = mul(t2, b2), q = sub(P[k], add(mul(A, b0 + b1), mul(B, b2 + b3))); c00 += dot(a1, a1); c01 += dot(a1, a2); c11 += dot(a2, a2); x0 += dot(a1, q); x1 += dot(a2, q); }
    const D = c00 * c11 - c01 * c01; let a = D ? (x0 * c11 - x1 * c01) / D : 0, b = D ? (c00 * x1 - c01 * x0) / D : 0;
    if (!(a > L * 0.05 && a < L * 4)) a = L / 3; if (!(b > L * 0.05 && b < L * 4)) b = L / 3;
    C = [A, add(A, mul(t1, a)), add(B, mul(t2, b)), B]; w = 0;
    for (let k = i + 1; k < j; k++) { const d = len(sub(bez(C, u[k - i]), P[k])); if (d > w) { w = d; at = k; } }
    if (w <= tol || w > tol * 12) break;
    for (let k = i + 1; k < j; k++) { const t = u[k - i], m = 1 - t, p = sub(bez(C, t), P[k]), d1 = add(add(mul(sub(C[1], C[0]), 3 * m * m), mul(sub(C[2], C[1]), 6 * m * t)), mul(sub(C[3], C[2]), 3 * t * t)), d2 = add(mul(add(sub(C[2], mul(C[1], 2)), C[0]), 6 * m), mul(add(sub(C[3], mul(C[2], 2)), C[1]), 6 * t)), q = dot(d1, d1) + dot(p, d2); if (Math.abs(q) > 1e-9) u[k - i] = Math.max(0, Math.min(1, t - dot(p, d1) / q)); }
  }
  if (w <= tol || deep > 12) { out.push(C); return; }
  at = Math.max(i + 2, Math.min(j - 2, at)); const s = Math.max(2, Math.min(at - i, j - at, 6)), T = unit(sub(P[Math.max(i, at - s)], P[Math.min(j, at + s)]));
  curves(P, i, at, t1, T, tol, out, deep + 1); curves(P, at, j, mul(T, -1), t2, tol, out, deep + 1);
}
/** An arc as cubics: exact to a few thousandths of its radius. */
function arc(c, r, a0, a1) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-6)), s = (a1 - a0) / n, k = 4 / 3 * Math.tan(s / 4) * r, out = [];
  for (let i = 0; i < n; i++) { const a = a0 + s * i, b = a + s, p = [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)], q = [c[0] + r * Math.cos(b), c[1] + r * Math.sin(b)]; out.push([p, [p[0] - k * Math.sin(a), p[1] + k * Math.cos(a)], [q[0] + k * Math.sin(b), q[1] - k * Math.cos(b)], q]); }
  return out;
}

/**
 * One closed border → segments. `u` is one pixel of the picture in the units of P.
 * Every segment is a line {l:[A,B]} or a cubic {c:[A,B,C,D]}; the ends meet.
 */
/** The pixel steps smoothed away along the border: over the ends (closed) or up to them (open). */
function soften(P, s, closed) {
  const n = P.length, w = Math.min(Math.ceil(s * 2.5), closed ? n >> 1 : n - 1); if (w < 1 || n < 4) return P;
  const g = Array.from({ length: w + 1 }, (_, i) => Math.exp(-i * i / (2 * s * s))), out = new Array(n);
  for (let i = 0; i < n; i++) {
    const m = closed ? w : Math.min(w, i, n - 1 - i); let x = P[i][0], y = P[i][1], q = 1;
    for (let k = 1; k <= m; k++) { const a = P[(i + k) % n], b = P[(i - k + n) % n]; x += (a[0] + b[0]) * g[k]; y += (a[1] + b[1]) * g[k]; q += 2 * g[k]; }
    out[i] = [x / q, y / q];
  }
  return out;
}
export function rebuild(raw, u, o = {}) {
  const sum = P => Math.abs(P.reduce((t, p, i) => { const q = P[(i + 1) % P.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, A = sum(raw), room = 0.05 * A + 1.5 * u * u + 0.12 * u * raw.length;
  // what comes out must cover what went in; if it doesn't, look closer
  for (const close of [1, 0.5, 0.3]) { const s = attempt(raw, u, { ...o, close }), P = s.flatMap(g => g.l ? [g.l[0]] : [0, 0.25, 0.5, 0.75].map(t => bez(g.c, t))); if (P.every(p => isFinite(p[0]) && isFinite(p[1])) && Math.abs(sum(P) - A) < room) return s; }
  const n = raw.length, k = Math.max(1, Math.round(u / 2)), Q = raw.filter((_, i) => i % k === 0); return Q.length > 2 ? Q.map((p, i) => ({ l: [p, Q[(i + 1) % Q.length]] })) : raw.map((p, i) => ({ l: [p, raw[(i + 1) % n]] }));
}
function attempt(raw, u, { corner = 38, tol = 0.55, snap = true, close = 1 } = {}) {
  const n = raw.length, wide = 2 * Math.abs(raw.reduce((t, p, i) => { const q = raw[(i + 1) % n]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2 / n, P = soften(raw, Math.min(0.75 * u, wide * 0.2) * close, true); if (n < 8) return raw.map((p, i) => ({ l: [p, P[(i + 1) % n]] }));
  const T = tol * u;
  // 1. one figure?
  const box = P.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]), size = Math.min(box[2] - box[0], box[3] - box[1]);
  const area = Math.abs(P.reduce((t, p, i) => { const q = P[(i + 1) % n]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, full = a => Math.abs(area / a - 1) < 0.04 + 1.2 * u * u / area; // a crescent lies on a circle too
  if (size > 5 * u) {
    const c = circleOf(P, 0, n - 1), lim = Math.max(T, Math.min(1.1 * u, size * 0.006));
    if (c && c.e < lim && full(Math.PI * c.r * c.r)) return arc(c.c, c.r, -Math.PI / 2, 1.5 * Math.PI).map(c => ({ c }));
    const e = ellipseOf(P);
    if (e && e.e < lim && size > 8 * u && full(Math.PI * e.a * e.b)) { if (snap && Math.min(Math.abs(Math.sin(e.t)), Math.abs(Math.cos(e.t))) < 0.03) e.t = Math.round(e.t / (Math.PI / 2)) * Math.PI / 2; const C = Math.cos(e.t), S = Math.sin(e.t), f = p => [e.c[0] + p[0] * e.a * C - p[1] * e.b * S, e.c[1] + p[0] * e.a * S + p[1] * e.b * C]; return arc([0, 0], 1, 0, 2 * Math.PI).map(q => ({ c: q.map(f) })); }
  }
  // 2. corners: where the way turns within a short distance
  const at = i => P[((i % n) + n) % n], W = Math.max(2, Math.min(Math.round(3.2 * u * close), Math.floor(n / 6), Math.round(wide * 0.5)));
  const turn = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = lineDir(at, i - W - 1, i - 1), b = lineDir(at, i + 1, i + W + 1); turn[i] = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b))) * 180 / Math.PI; }
  let K = []; for (let i = 0; i < n; i++) { if (turn[i] < corner) continue; let top = true; for (let k = 1; k <= W && top; k++) if (turn[(i + k) % n] > turn[i] || turn[(i - k + n) % n] >= turn[i]) top = false; if (top) K.push(i); }
  const smooth = K.length === 0;
  if (smooth) { let b = 0; for (let i = 1; i < n; i++) if (P[i][0] < P[b][0]) b = i; K = [b, (b + (n >> 1)) % n].sort((a, b) => a - b); }
  // 3. between two corners: a line, an arc, or lines and curves in turn
  const runs = [];
  for (let k = 0; k < K.length; k++) {
    const i = K[k], j = k + 1 < K.length ? K[k + 1] : K[0] + n; let Q = []; for (let m = i; m <= j; m++) Q.push(smooth ? at(m) : raw[m % n]); if (!smooth) Q = soften(Q, Math.min(0.75 * u, wide * 0.2) * close, false); const m = Q.length;
    if (m < 2) continue;
    // the pixels of a corner are cut off, so the ends do not count for the fit
    const e = Math.min(smooth ? 0 : Math.max(1, Math.round(1.7 * u * close)), Math.floor((m - 2) / 3)), a = e, b = m - 1 - e;
    const L = lineOf(Q, a, b), long = len(sub(Q[b], Q[a]));
    if (!smooth && (L.e < T && L.bow < 0.22 * u || (m < 5 * u && L.e < T * 1.5))) { runs.push({ kind: "l", L, Q, long }); continue; }
    if (!smooth && m > 7 * u) { const c = circleOf(Q, a, b); if (c && c.e < Math.max(T, Math.min(0.9 * u, c.r * 0.008)) && c.r < 40 * (long + 1)) { let s = 0; for (let g = a; g < b; g++) { const p = sub(Q[g], c.c), q = sub(Q[g + 1], c.c); s += Math.atan2(p[0] * q[1] - p[1] * q[0], dot(p, q)); } runs.push({ kind: "a", c, s, Q }); continue; } }
    runs.push({ kind: "f", Q });
  }
  if (snap) for (const r of runs) if (r.kind === "l") { const [x, y] = r.L.d, w = Math.max(0.012, Math.min(0.06, 0.45 * u / (r.long + 1))); if (Math.abs(y) < w) r.L.d = [Math.sign(x), 0]; else if (Math.abs(x) < w) r.L.d = [0, Math.sign(y)]; }
  // 4. a corner is where its two sides really meet
  const R = runs.length, meet = [];
  for (let k = 0; k < R; k++) {
    const a = runs[(k - 1 + R) % R], b = runs[k], p = b.Q[0]; let q = p;
    if (!smooth && R > 1) { const c = cross(a, b, p); if (c && len(sub(c, p)) < 3.2 * u) q = c; else { const x = a.kind === "l" ? foot(a.L, p) : a.kind === "a" ? onto(a.c, p) : p, y = b.kind === "l" ? foot(b.L, p) : b.kind === "a" ? onto(b.c, p) : p; q = a.kind === "f" ? y : b.kind === "f" ? x : mul(add(x, y), 0.5); } }
    meet.push(q);
  }
  const out = [];
  runs.forEach((r, k) => {
    const A = meet[k], B = meet[(k + 1) % R];
    if (r.kind === "l") { if (len(sub(A, B)) > 1e-6) out.push({ l: [A, B] }); return; }
    if (r.kind === "a") { const { c } = r.c; let a0 = Math.atan2(A[1] - c[1], A[0] - c[0]), a1 = Math.atan2(B[1] - c[1], B[0] - c[0]); while (r.s > 0 && a1 < a0) a1 += 2 * Math.PI; while (r.s < 0 && a1 > a0) a1 -= 2 * Math.PI; const g = arc(c, r.c.r, a0, a1); g[0][0] = A; g[g.length - 1][3] = B; g.forEach(c => out.push({ c })); return; }
    const Q = r.Q.slice(); Q[0] = A; Q[Q.length - 1] = B; free(Q, u, T, smooth ? { a: tangent(P, K[k], W), b: tangent(P, K[(k + 1) % K.length], W) } : null, out, snap);
  });
  return out;
}
function lineDir(at, i, j) { let mx = 0, my = 0; const n = j - i + 1; for (let k = i; k <= j; k++) { const p = at(k); mx += p[0]; my += p[1]; } mx /= n; my /= n; let xx = 0, xy = 0, yy = 0; for (let k = i; k <= j; k++) { const p = at(k), a = p[0] - mx, b = p[1] - my; xx += a * a; xy += a * b; yy += b * b; } const t = 0.5 * Math.atan2(2 * xy, xx - yy); let d = [Math.cos(t), Math.sin(t)]; const s = sub(at(j), at(i)); return dot(d, s) < 0 ? mul(d, -1) : d; }
function tangent(P, i, w) { const n = P.length; return lineDir(k => P[((k % n) + n) % n], i - w, i + w); }
const foot = (L, p) => add(L.p, mul(L.d, dot(sub(p, L.p), L.d))), onto = (c, p) => add(c.c, mul(unit(sub(p, c.c)), c.r));
function cross(a, b, p) {
  if (a.kind === "f" || b.kind === "f") return null;
  if (a.kind === "l" && b.kind === "l") { const [u, v] = [a.L, b.L], D = u.d[0] * v.d[1] - u.d[1] * v.d[0]; if (Math.abs(D) < 0.08) return null; const q = sub(v.p, u.p), t = (q[0] * v.d[1] - q[1] * v.d[0]) / D; return add(u.p, mul(u.d, t)); }
  let got = [];
  if (a.kind === "a" && b.kind === "a") { const c = a.c, e = b.c, d = len(sub(e.c, c.c)); if (d < 1e-6 || d > c.r + e.r || d < Math.abs(c.r - e.r)) return null; const x = (d * d + c.r * c.r - e.r * e.r) / (2 * d), h = Math.sqrt(Math.max(0, c.r * c.r - x * x)), v = unit(sub(e.c, c.c)), m = add(c.c, mul(v, x)); got = [[m[0] - v[1] * h, m[1] + v[0] * h], [m[0] + v[1] * h, m[1] - v[0] * h]]; }
  else { const L = a.kind === "l" ? a.L : b.L, c = a.kind === "a" ? a.c : b.c, m = foot(L, c.c), h2 = c.r * c.r - dot(sub(m, c.c), sub(m, c.c)); if (h2 < 0) return null; const h = Math.sqrt(h2); got = [add(m, mul(L.d, h)), add(m, mul(L.d, -h))]; }
  return got.reduce((x, y) => len(sub(x, p)) < len(sub(y, p)) ? x : y);
}
/** A run without corners that is neither a line nor an arc: straight pieces stay straight, the rest is curves that leave them smoothly. */
function free(Q, u, T, ends, out, snap) {
  const n = Q.length, S = [], need = Math.max(8, Math.round(6 * u)); let i = 0;
  while (i < n - need) {
    const fits = j => { const L = lineOf(Q, i, j); return L.e < T * 0.55 && L.bow < Math.max(0.045 * u, 0.12); };
    if (!fits(i + need)) { i += Math.max(1, Math.round(u / 2)); continue; }
    let lo = i + need, step = need; while (step >= 1) { while (lo + step < n && fits(lo + step)) lo += step; step = step >> 1; }
    const part = Math.floor((lo - i) * 0.2), L = lineOf(Q, i + part, lo - part), l = len(sub(Q[lo], Q[i]));
    // a line ends where the way starts to bend, not where the bend becomes too much
    const off = m => Math.abs((Q[m][0] - L.p[0]) * L.d[1] - (Q[m][1] - L.p[1]) * L.d[0]), most = Math.max(0.1 * u, 0.2); let i2 = i, j2 = lo; while (i2 < i + 2 * part && off(i2) > most) i2++; while (j2 > lo - 2 * part && off(j2) > most) j2--;
    if (l > 12 * u || (l > 6 * u && S.length === 0 && i === 0)) { if (snap) { const w = Math.max(0.012, Math.min(0.05, 0.4 * u / l)); if (Math.abs(L.d[1]) < w) L.d = [Math.sign(L.d[0]), 0]; else if (Math.abs(L.d[0]) < w) L.d = [0, Math.sign(L.d[1])]; } const cut = Math.round(0.8 * u); S.push({ i: i2 === 0 ? 0 : i2 + cut, j: j2 === n - 1 ? n - 1 : j2 - cut, L }); i = lo; } else i += Math.max(1, Math.round(u / 2));
  }
  let from = 0, A = Q[0], t1 = null; const w = Math.max(2, Math.round(1.6 * u));
  const curve = (i, j, A, B, ta, tb) => { if (j - i < 1) return; const R = Q.slice(i, j + 1); R[0] = A; R[R.length - 1] = B; const m = R.length - 1; const g = []; curves(R, 0, m, ta || unit(sub(R[Math.min(m, w)], R[0])), tb || unit(sub(R[Math.max(0, m - w)], R[m])), T, g); g.forEach(c => out.push({ c })); };
  for (const s of S) {
    const a = s.i === 0 ? A : foot(s.L, Q[s.i]), b = s.j === n - 1 ? Q[n - 1] : foot(s.L, Q[s.j]);
    curve(from, s.i, A, a, t1 || (ends && from === 0 ? ends.a : null), mul(s.L.d, -1));
    out.push({ l: [a, b] }); from = s.j; A = b; t1 = s.L.d;
  }
  curve(from, n - 1, A, Q[n - 1], t1 || (ends && from === 0 ? ends.a : null), ends ? mul(ends.b, -1) : null);
}
function toD(seg, k) {
  if (!seg.length) return ""; const f = v => String(+(v / k).toFixed(2)), p = q => f(q[0]) + " " + f(q[1]);
  return "M" + p((seg[0].l || seg[0].c)[0]) + seg.map(s => s.l ? "L" + p(s.l[1]) : "C" + p(s.c[1]) + " " + p(s.c[2]) + " " + p(s.c[3])).join("") + "Z";
}

/* ------------------------------------------------------------ logos and drawings */

/**
 * opts: colors (limit), detail 0..1 (how small a piece may be), clean 0..1 (how much an outline is simplified),
 *       clear: "none" | "edge" | "all" (which white becomes transparent), pal (fixed colours)
 */
export function flat(img, opts = {}) {
  const { width: W, height: H } = img, k = W * H > 1.1e6 ? 1 : W * H > 420000 ? 2 : 3;
  const pal = opts.pal || palette(img, { most: Math.max(1, Math.min(31, opts.colors || 16)) });
  if (!pal.length) return { width: W, height: H, layers: [], colors: [] };
  const big = enlarge(img, k), w = big.width, h = big.height, L = label(img, big, k, pal);
  const least = Math.max(3, W * H * 1e-5 * (1 + 30 * (1 - (opts.detail ?? 0.8)) ** 2)) * k * k;
  const { id, list } = regions(L, w, h, least, 0.42 * k), n = list.length;
  // who lies inside whom: the area left of the first pixel of a border is outside of it
  const P = list.map((r, i) => outline(id, w, h, i, r.at));
  const up = list.map(r => { const x = r.at % w; return x ? id[r.at - 1] : r.at >= w ? id[r.at - w] : -1; });
  const inside = (i, j) => { const a = list[i].box, b = list[j].box; return a[0] > b[0] && a[1] > b[1] && a[2] < b[2] && a[3] < b[3]; };
  const parent = new Int32Array(n).fill(-1), depth = new Int32Array(n);
  const order = list.map((_, i) => i).sort((a, b) => (list[b].box[2] - list[b].box[0]) * (list[b].box[3] - list[b].box[1]) - (list[a].box[2] - list[a].box[0]) * (list[a].box[3] - list[a].box[1]));
  for (const i of order) { let j = up[i], g = 0; while (j >= 0 && !inside(i, j) && g++ < n) j = parent[j] >= 0 ? parent[j] : -1; if (j >= 0 && holds(P[j], list[i].at % w + 0.5, ((list[i].at / w) | 0) + 0.5)) { parent[i] = j; depth[i] = depth[j] + 1; } }
  const edge = i => { const b = list[i].box; return b[0] === 0 || b[1] === 0 || b[2] === w - 1 || b[3] === h - 1; };
  const white = i => list[i].c !== 255 && Math.min(...pal[list[i].c].rgb) > 236 && Math.max(...pal[list[i].c].rgb) - Math.min(...pal[list[i].c].rgb) < 14;
  const clear = i => list[i].c === 255 || white(i) && (opts.clear === "all" || opts.clear === "edge" && edge(i));
  const seg = new Map(), shape = i => { let s = seg.get(i); if (!s) seg.set(i, s = toD(rebuild(P[i], k, { tol: 0.42 + 0.75 * (opts.clean ?? 0.3) ** 1.4, corner: 34 + 14 * (opts.clean ?? 0.3) }), k)); return s; };
  // a layer for each colour at each depth: what lies at one depth never overlaps
  const kids = list.map(() => []); for (let i = 0; i < n; i++) if (parent[i] >= 0) kids[parent[i]].push(i);
  const layers = new Map();
  for (const i of order) { if (clear(i)) continue; const key = depth[i] * 256 + list[i].c; let l = layers.get(key); if (!l) layers.set(key, l = { depth: depth[i], c: list[i].c, d: [], n: 0 });
    let d = shape(i); for (const j of kids[i]) if (clear(j)) d += shape(j); l.d.push(d); l.n += list[i].n; }
  const out = [...layers.values()].sort((a, b) => a.depth - b.depth || b.n - a.n).map(l => ({ color: hex(pal[l.c].rgb), d: l.d.join(""), pieces: l.d }));
  // several areas side by side leave hairs of light between them: something lies underneath
  const ground = order.filter(i => parent[i] < 0);
  if (ground.length > 1 && !ground.some(clear)) { const m = {}; for (const i of ground) m[list[i].c] = (m[list[i].c] || 0) + list[i].n; const c = +Object.keys(m).reduce((a, b) => m[b] > m[a] ? b : a); out.unshift({ color: hex(pal[c].rgb), d: `M0 0L${W} 0L${W} ${H}L0 ${H}Z`, pieces: [`M0 0L${W} 0L${W} ${H}L0 ${H}Z`] }); }
  return { width: W, height: H, layers: out, colors: pal.map(p => hex(p.rgb)) };
}
function holds(P, x, y) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }

/* ------------------------------------------------------------ one ink on paper */

/** Line art, writing, stamps. The paper may be darker on one side, so ink is what is darker than the paper around it. */
export function ink(img, opts = {}) {
  const { data: D, width: W, height: H } = img, N = W * H, G = new Float32Array(N);
  for (let i = 0; i < N; i++) { const a = D[i * 4 + 3] / 255; G[i] = (0.299 * D[i * 4] + 0.587 * D[i * 4 + 1] + 0.114 * D[i * 4 + 2]) * a + 255 * (1 - a); }
  const S = new Float64Array((W + 1) * (H + 1)); for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += G[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + r; } }
  const mean = (x, y, q) => { const a = Math.max(0, x - q), b = Math.max(0, y - q), c = Math.min(W, x + q + 1), d = Math.min(H, y + q + 1); return (S[d * (W + 1) + c] - S[b * (W + 1) + c] - S[d * (W + 1) + a] + S[b * (W + 1) + a]) / ((c - a) * (d - b)); };
  const hist = new Float64Array(256); for (const g of G) hist[g | 0]++; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i]; let wb = 0, sb = 0, top = -1, th = 127; for (let t = 0; t < 256; t++) { wb += hist[t]; if (!wb || wb === N) continue; sb += t * hist[t]; const v = wb * (N - wb) * (sb / wb - (sum - sb) / (N - wb)) ** 2; if (v > top) { top = v; th = t; } }
  const q = Math.max(8, Math.round(Math.max(W, H) / 16)), dark = opts.threshold ?? 0.5, out = new Uint8ClampedArray(N * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, local = mean(x, y, q) * 0.88, cut = (local * 0.8 + Math.min(th, local) * 0.2) * (0.6 + 0.8 * dark), v = Math.max(0, Math.min(255, 128 + (G[i] - cut) * 5)); out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
  const r = flat({ data: out, width: W, height: H }, { ...opts, pal: [{ rgb: [255, 255, 255], lab: lab(255, 255, 255) }, { rgb: [0, 0, 0], lab: lab(0, 0, 0) }], clear: opts.clear || "all" });
  return { ...r, layers: r.layers.map(l => ({ ...l, color: l.color === "#000000" ? opts.color || "#171A21" : l.color })) };
}

/* ------------------------------------------------------------ photographs */

let engine = null;
/** VTracer, loaded when it is first needed. */
export async function tones(img, { colors = 24, detail = 0.6, polygon = false } = {}) {
  engine = engine || await import("./vendor/vtracer/vtracer.js").then(m => m.ready());
  const { width: W, height: H, data } = img;
  const svg = engine.vectorize_rgba(new Uint8Array(data.buffer, data.byteOffset, W * H * 4), W, H, {
    clustering: "color-cluster", hierarchical: "stacked", mode: polygon ? "polygon" : "spline",
    filterSpeckle: Math.round(3 + 13 * (1 - detail)), colorPrecision: 7, layerDifference: Math.round(8 + 28 * (1 - detail)),
    cornerThreshold: 60, lengthThreshold: 4, maxIterations: 10, spliceThreshold: 45, pathPrecision: 1, simplify: 0.6 + 1.4 * (1 - detail), maxColors: Math.max(2, Math.min(128, colors)), optimize: 0 });
  return { width: W, height: H, layers: together(paths(svg)) };
}
function paths(svg) {
  const out = [], re = /<path\b([^>]*)>/g; let m;
  while (m = re.exec(svg)) {
    const a = n => (m[1].match(new RegExp(`\\b${n}="([^"]*)"`)) || [])[1], t = (a("transform") || "").match(/translate\(\s*([-\d.]+)[ ,]+([-\d.]+)/);
    out.push({ color: (a("fill") || "#000000").toLowerCase(), d: move(a("d") || "", t ? +t[1] : 0, t ? +t[2] : 0) });
  }
  return out;
}
const move = (d, x, y) => d.replace(/([MLC])([^MLCZz]*)/g, (_, c, r) => { const v = (r.match(/-?[\d.]+(?:e-?\d+)?/g) || []).map((n, i) => +(+n + (i % 2 ? y : x)).toFixed(1)); let s = c; for (let i = 0; i < v.length; i += 2) s += (i ? " " : "") + v[i] + " " + v[i + 1]; return s; });
/** Neighbours in the stack with one colour become one shape. */
function together(L) { const out = []; for (const l of L) { const p = out[out.length - 1]; if (p && p.color === l.color) { p.d += l.d; p.pieces.push(l.d); } else if (l.d) out.push({ ...l, pieces: [l.d] }); } return out; }

/* ------------------------------------------------------------ which one? */

/** What the picture looks like: "logo", "drawing", "photo" or "line". Asked of what stands on the background, for a photo on white paper is still a photo. */
export function kindOf(img) {
  const { data: D, width: W, height: H } = img, pal = palette(img, { most: 12 }); if (!pal.length) return "photo";
  const grey = pal.every(p => Math.max(...p.rgb) - Math.min(...p.rgb) < 22); let rest = 0, near = 0;
  if (grey && pal.length > 1 && pal.length <= 3 && Math.abs(pal[0].lab[0] - pal[1].lab[0]) > 35) return "line";
  const step = Math.max(1, Math.floor(Math.sqrt(W * H / 250000)));
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const p = (y * W + x) * 4; if (D[p + 3] < 128) continue;
    const c = lab(D[p], D[p + 1], D[p + 2]); if (far(c, pal[0].lab) < 4) continue;
    rest++; for (const o of pal) if (far(c, o.lab) < 2.5) { near++; break; }
  }
  const share = rest ? near / rest : 1;
  return share > 0.62 ? "logo" : share > 0.49 ? "drawing" : "photo";
}
export const PRESETS = {
  logo:    { name: "Logo",    note: "Few colours. Circles, lines and corners are rebuilt.", colors: 12, detail: 80, clean: 30 },
  drawing: { name: "Drawing", note: "Flat colours with more detail: icons, comics, maps.",   colors: 28, detail: 92, clean: 18 },
  photo:   { name: "Photo",   note: "Many tones, softer shapes.",                            colors: 48, detail: 70, clean: 30 },
  line:    { name: "Line art", note: "One ink on paper: writing, stamps, sketches.",         colors: 2,  detail: 80, clean: 25 },
};
/** One door for the tools. o = { preset, colors, detail 0..100, clean 0..100, clear, threshold 0..100, color } */
export async function trace(img, o = {}) {
  const p = PRESETS[o.preset] ? o.preset : kindOf(img), d = { ...PRESETS[p], ...o };
  if (p === "photo") return { ...await tones(img, { colors: d.colors, detail: d.detail / 100 }), preset: p };
  const q = { colors: d.colors, detail: d.detail / 100, clean: d.clean / 100, clear: d.clear, threshold: (d.threshold ?? 50) / 100, color: d.color };
  return { ...(p === "line" ? ink(img, q) : flat(img, q)), preset: p };
}

if (typeof window !== "undefined") window.FCTrace = { trace, flat, ink, tones, kindOf, palette, PRESETS };

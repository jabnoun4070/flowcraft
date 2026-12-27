/* ============================================================
 * flowcraft-cut.js — the arithmetic of a clean cutout
 *
 * A model says roughly where the subject is, at 1024 × 1024. What makes the
 * result look cut by hand comes after it:
 *   refine()   the edge follows the picture (guided filter, He et al.), so hair
 *              and leaves keep their thin parts
 *   colours()  the old background is taken out of the half-clear pixels (the
 *              blur-fusion estimate of Forte), so no green or white rim stays
 * No DOM, no model: typed arrays in, typed arrays out.
 * ============================================================ */

export const SIDE = 1024;

/** RGBA at SIDE × SIDE → what IS-Net expects. */
export function input(D) {
  const n = SIDE * SIDE, x = new Float32Array(n * 3); let top = 1;
  for (let i = 0; i < n * 4; i += 4) top = Math.max(top, D[i], D[i + 1], D[i + 2]);
  for (let i = 0; i < n; i++) { const p = i * 4; x[i] = D[p] / top - 0.5; x[i + n] = D[p + 1] / top - 0.5; x[i + 2 * n] = D[p + 2] / top - 0.5; }
  return x;
}
/** The answer of the model → 0..1 */
export function spread(y) {
  let lo = Infinity, hi = -Infinity; for (const v of y) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const o = new Float32Array(y.length), s = hi - lo || 1; for (let i = 0; i < y.length; i++) o[i] = (y[i] - lo) / s; return o;
}

/** Bilinear, one channel; the middle of a pixel stays the middle. */
export function resize(A, w, h, W, H) {
  const O = new Float32Array(W * H), X = new Int32Array(W), Xf = new Float32Array(W);
  for (let x = 0; x < W; x++) { const u = Math.max(0, Math.min(w - 1, (x + 0.5) * w / W - 0.5)); X[x] = Math.min(w - 2, u | 0); if (X[x] < 0) X[x] = 0; Xf[x] = u - X[x]; }
  const dx = w > 1 ? 1 : 0;
  for (let y = 0; y < H; y++) {
    const v = Math.max(0, Math.min(h - 1, (y + 0.5) * h / H - 0.5)), y0 = Math.max(0, Math.min(h - 2, v | 0)), f = v - y0, a = y0 * w, b = Math.min(h - 1, y0 + 1) * w, o = y * W;
    for (let x = 0; x < W; x++) { const i = X[x], g = Xf[x]; O[o + x] = (A[a + i] * (1 - g) + A[a + i + dx] * g) * (1 - f) + (A[b + i] * (1 - g) + A[b + i + dx] * g) * f; }
  }
  return O;
}
/** Means of blocks: a small picture without shimmer. n channels taken from a stride. */
function shrink(D, stride, c, W, H, w, h, k) {
  const O = new Float32Array(w * h), N = new Uint16Array(w * h);
  for (let y = 0; y < H; y++) { const v = Math.min(h - 1, (y * h / H) | 0) * w; for (let x = 0; x < W; x++) { const i = v + Math.min(w - 1, (x * w / W) | 0); O[i] += D[(y * W + x) * stride + c]; N[i]++; } }
  for (let i = 0; i < O.length; i++) O[i] = O[i] / (N[i] || 1) * k; return O;
}
/** Mean over a square of 2r+1, in one pass each way. */
export function blur(A, w, h, r) {
  if (r < 1) return Float32Array.from(A);
  const T = new Float32Array(w * h), O = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, n = 0; const o = y * w; for (let x = 0; x < Math.min(r, w); x++) { s += A[o + x]; n++; } for (let x = 0; x < w; x++) { if (x + r < w) { s += A[o + x + r]; n++; } if (x - r - 1 >= 0) { s -= A[o + x - r - 1]; n--; } T[o + x] = s / n; } }
  const S = new Float64Array(w); let n = 0;
  for (let y = 0; y < Math.min(r, h); y++) { for (let x = 0; x < w; x++) S[x] += T[y * w + x]; n++; }
  for (let y = 0; y < h; y++) { const a = (y + r) * w, b = (y - r - 1) * w; if (y + r < h) { for (let x = 0; x < w; x++) S[x] += T[a + x]; n++; } if (b >= 0) { for (let x = 0; x < w; x++) S[x] -= T[b + x]; n--; } const o = y * w; for (let x = 0; x < w; x++) O[o + x] = S[x] / n; }
  return O;
}
const small = (W, H, most) => { const k = Math.min(1, most / Math.max(W, H)); return [Math.max(2, Math.round(W * k)), Math.max(2, Math.round(H * k))]; };

/** The mask, led by the colours of the picture. Only the edge may change: the inside stays full, the outside stays empty. */
export function refine(img, mask, { eps = 4e-4, most = 900 } = {}) {
  const { data: D, width: W, height: H } = img, [w, h] = small(W, H, most), r = Math.max(2, Math.round(Math.max(w, h) / 110));
  const I = [0, 1, 2].map(c => shrink(D, 4, c, W, H, w, h, 1 / 255)), p = shrink(mask, 1, 0, W, H, w, h, 1), mul = (a, b) => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] * b[i]; return o; }, B = a => blur(a, w, h, r);
  const m = I.map(B), mp = B(p), c = I.map((a, k) => { const q = B(mul(a, p)); for (let i = 0; i < q.length; i++) q[i] -= m[k][i] * mp[i]; return q; });
  const cov = (a, b) => { const q = B(mul(I[a], I[b])); for (let i = 0; i < q.length; i++) q[i] -= m[a][i] * m[b][i]; return q; };
  const rr = cov(0, 0), rg = cov(0, 1), rb = cov(0, 2), gg = cov(1, 1), gb = cov(1, 2), bb = cov(2, 2), a = [0, 1, 2].map(() => new Float32Array(w * h)), b = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const A = rr[i] + eps, d = gg[i] + eps, f = bb[i] + eps, x = rg[i], y = rb[i], z = gb[i], c0 = d * f - z * z, c1 = y * z - x * f, c2 = x * z - y * d, det = A * c0 + x * c1 + y * c2 || 1e-12, u = c[0][i], v = c[1][i], t = c[2][i];
    a[0][i] = (c0 * u + c1 * v + c2 * t) / det; a[1][i] = (c1 * u + (A * f - y * y) * v + (x * y - A * z) * t) / det; a[2][i] = (c2 * u + (x * y - A * z) * v + (A * d - x * x) * t) / det;
    b[i] = mp[i] - a[0][i] * m[0][i] - a[1][i] * m[1][i] - a[2][i] * m[2][i];
  }
  const up = q => resize(B(q), w, h, W, H), a0 = up(a[0]), a1 = up(a[1]), a2 = up(a[2]), b0 = up(b);
  // how near the edge: a hair may leave the rough mask by about r, no more
  const near = resize(blur(p, w, h, r), w, h, W, H), O = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const n = near[i], q = i * 4; let v = a0[i] * D[q] / 255 + a1[i] * D[q + 1] / 255 + a2[i] * D[q + 2] / 255 + b0[i];
    v = (v - 0.08) / 0.84; v = v < 0 ? 0 : v > 1 ? 1 : v;
    const t = Math.min(1, Math.min(n, 1 - n) * 12);        // 1 on the edge, 0 where the model was sure all around
    O[i] = mask[i] * (1 - t) + v * t;
  }
  return O;
}

/** The colour the subject had before it was mixed with its background. RGB stays as it was where the mask is full. */
export function colours(img, alpha, { most = 700 } = {}) {
  const { data: D, width: W, height: H } = img, [w, h] = small(W, H, most), A = shrink(alpha, 1, 0, W, H, w, h, 1), O = new Uint8ClampedArray(W * H * 4);
  const inv = Float32Array.from(A, v => 1 - v), I = [0, 1, 2].map(c => shrink(D, 4, c, W, H, w, h, 1));
  // twice: the second time with colours that are already cleaner, looking less far
  const est = (S, r) => { const ba = blur(A, w, h, r), bn = blur(inv, w, h, r);
    return S.map((X, c) => { const f = X.slice(), b = I[c].slice(); for (let i = 0; i < f.length; i++) { f[i] *= A[i]; b[i] *= inv[i]; } const F = blur(f, w, h, r), B = blur(b, w, h, r); for (let i = 0; i < f.length; i++) { F[i] = (F[i] + 1e-3 * X[i]) / (ba[i] + 1e-3); B[i] = (B[i] + 1e-3 * I[c][i]) / (bn[i] + 1e-3); } return [F, B]; }); };
  const r = Math.max(2, Math.round(Math.max(w, h) / 130)), first = est(I, r * 3).map(([F, B], c) => F.map((f, i) => Math.max(0, Math.min(255, f + A[i] * (I[c][i] - A[i] * f - (1 - A[i]) * B[i]))))), near = est(first, r);
  for (let c = 0; c < 3; c++) { const F = resize(near[c][0], w, h, W, H), B = resize(near[c][1], w, h, W, H);
    for (let i = 0; i < W * H; i++) { const a = alpha[i], v = D[i * 4 + c]; O[i * 4 + c] = a > 0.995 ? v : F[i] + a * (v - a * F[i] - (1 - a) * B[i]); } }
  for (let i = 0; i < W * H; i++) O[i * 4 + 3] = 255;
  return O;
}

/** Grow (n > 0) or shrink (n < 0) by whole pixels, then soften. Works on a rectangle of the mask so a brush stays quick. */
export function shape(M, W, H, grow, soft, box = [0, 0, W, H]) {
  const m = Math.abs(grow) + Math.ceil(soft * 2) + 1, x0 = Math.max(0, box[0] - m), y0 = Math.max(0, box[1] - m), x1 = Math.min(W, box[2] + m), y1 = Math.min(H, box[3] + m), w = x1 - x0, h = y1 - y0;
  let A = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) A[y * w + x] = M[(y + y0) * W + x + x0];
  if (grow) { const n = Math.abs(grow), up = grow > 0, pass = (S, along) => { const O = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = S[y * w + x]; const a = along ? x : y, L = along ? w : h, s = along ? 1 : w; for (let k = Math.max(0, a - n), i = y * w + x + (k - a) * s; k <= Math.min(L - 1, a + n); k++, i += s) if (up ? S[i] > v : S[i] < v) v = S[i]; O[y * w + x] = v; } return O; }; A = pass(pass(A, true), false); }
  if (soft) A = blur(blur(A, w, h, Math.ceil(soft / 2)), w, h, Math.max(1, Math.floor(soft / 2)));
  const [bx, by, bX, bY] = [Math.max(0, box[0] - m), Math.max(0, box[1] - m), x1, y1];
  return { x: bx, y: by, w: bX - bx, h: bY - by, data: A };
}

/** One touch of the brush. `like` = only pixels whose colour is near the one under the middle. Answers the changed rectangle. */
export function dab(M, img, cx, cy, r, keep, like = false) {
  const { data: D, width: W, height: H } = img, x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r)), x1 = Math.min(W, Math.ceil(cx + r) + 1), y1 = Math.min(H, Math.ceil(cy + r) + 1); let c = null;
  if (x0 >= x1 || y0 >= y1) return null;
  if (like) { c = [0, 0, 0]; let n = 0; for (let y = Math.max(0, (cy | 0) - 2); y <= Math.min(H - 1, (cy | 0) + 2); y++) for (let x = Math.max(0, (cx | 0) - 2); x <= Math.min(W - 1, (cx | 0) + 2); x++) { const p = (y * W + x) * 4; c[0] += D[p]; c[1] += D[p + 1]; c[2] += D[p + 2]; n++; } if (!n) return null; c = c.map(v => v / n); }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d > r) continue;
    let f = Math.min(1, (r - d) / Math.max(1, r * 0.25)); const i = y * W + x;
    if (c) { const p = i * 4, e = Math.hypot(D[p] - c[0], D[p + 1] - c[1], D[p + 2] - c[2]); f *= Math.max(0, Math.min(1, (62 - e) / 24)); }
    M[i] = keep ? Math.max(M[i], M[i] + (1 - M[i]) * f) : M[i] * (1 - f);
  }
  return [x0, y0, x1, y1];
}

/** The one colour around the picture, or null when the border is not plain. */
export function plainBorder(img) {
  const { data: D, width: W, height: H } = img, P = [], add = (x, y) => { const p = (y * W + x) * 4; if (D[p + 3] > 200) P.push([D[p], D[p + 1], D[p + 2]]); };
  for (let x = 0; x < W; x += Math.max(1, W >> 8)) for (const y of [0, 1, H - 2, H - 1]) add(x, Math.max(0, y));
  for (let y = 0; y < H; y += Math.max(1, H >> 8)) for (const x of [0, 1, W - 2, W - 1]) add(Math.max(0, x), y);
  if (P.length < 40) return null;
  const c = [0, 1, 2].map(k => P.map(p => p[k]).sort((a, b) => a - b)[P.length >> 1]), near = P.filter(p => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < 16).length;
  return near / P.length > 0.93 ? c : null;
}
/**
 * A drawing on one colour. Every pixel is a mix of that colour and a colour of the drawing, so its share can be
 * calculated instead of guessed. inside = false keeps closed areas of the same colour (a white eye on white paper).
 */
export function plain(img, back, colours, { inside = true } = {}) {
  const { data: D, width: W, height: H } = img, N = W * H, mask = new Float32Array(N), rgb = new Uint8ClampedArray(N * 4), F = colours.filter(c => Math.hypot(c[0] - back[0], c[1] - back[1], c[2] - back[2]) > 24), V = F.map(c => [c[0] - back[0], c[1] - back[1], c[2] - back[2]]), L = V.map(v => v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  for (let i = 0; i < N; i++) {
    const p = i * 4, a = D[p] - back[0], b = D[p + 1] - back[1], c = D[p + 2] - back[2], d = Math.hypot(a, b, c); let t = 1;
    if (d < 9) t = 0;
    else { let e = 32, n = -1; for (let j = 0; j < V.length; j++) { const v = V[j], s = Math.max(0, Math.min(1, (a * v[0] + b * v[1] + c * v[2]) / L[j])), r = Math.hypot(a - s * v[0], b - s * v[1], c - s * v[2]) + s * 2; if (r < e) { e = r; t = s; n = j; } } t = t < 0.07 ? 0 : t > 0.93 ? 1 : t;
      // grey letters are also “half black”: a pixel amid others like it is a colour, not an edge
      if (t > 0 && t < 1) { const x = i % W; let same = 0; for (const q of [x ? p - 4 : p, x < W - 1 ? p + 4 : p, i >= W ? p - W * 4 : p, i < N - W ? p + W * 4 : p]) if (Math.hypot(D[q] - D[p], D[q + 1] - D[p + 1], D[q + 2] - D[p + 2]) < 34) same++; if (same > 2 && F.some(f => Math.hypot(D[p] - f[0], D[p + 1] - f[1], D[p + 2] - f[2]) < 34)) t = 1; } }
    mask[i] = t * D[p + 3] / 255;
  }
  if (!inside) {
    const out = new Uint8Array(N), S = []; const go = i => { if (!out[i] && mask[i] < 0.5) { out[i] = 1; S.push(i); } };
    for (let x = 0; x < W; x++) { go(x); go(N - W + x); } for (let y = 0; y < H; y++) { go(y * W); go(y * W + W - 1); }
    while (S.length) { const i = S.pop(), x = i % W; if (x) go(i - 1); if (x < W - 1) go(i + 1); if (i >= W) go(i - W); if (i < N - W) go(i + W); }
    for (let i = 0; i < N; i++) if (!out[i]) { const x = i % W; let rim = false; for (const j of [x ? i - 1 : i, x < W - 1 ? i + 1 : i, i >= W ? i - W : i, i < N - W ? i + W : i]) if (out[j]) rim = true; if (!rim) mask[i] = D[i * 4 + 3] / 255; }
  }
  for (let i = 0; i < N; i++) { const p = i * 4, t = mask[i]; for (let c = 0; c < 3; c++) rgb[p + c] = t > 0.05 && t < 1 ? (D[p + c] - (1 - t) * back[c]) / t : D[p + c]; rgb[p + 3] = 255; }
  return { mask, rgb };
}

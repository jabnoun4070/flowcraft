/* Selections: one value for each pixel, 0 (not chosen) to 255 (chosen). No page is needed. */
import { rgbHsl, lum } from "./adjust.js";
import { blurPlane, minimum } from "./filters.js";
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;

export const none = (W, H) => new Uint8Array(W * H);
export const all = (W, H) => new Uint8Array(W * H).fill(255);
export function box(M, W, H, least = 1) {                                          // [x0, y0, x1, y1] around everything chosen, or null
  let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let y = 0; y < H; y++) { const o = y * W; let a = 0; while (a < W && M[o + a] < least) a++; if (a === W) continue; let b = W - 1; while (M[o + b] < least) b--; if (a < x0) x0 = a; if (b > x1) x1 = b; if (y < y0) y0 = y; y1 = y; } return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}
/* new | add | take | both */
export function combine(A, B, how) { if (!A) return how === "new" || how === "add" ? B : new Uint8Array(B.length); if (how === "new") return B; const o = new Uint8Array(A.length); if (how === "add") for (let i = 0; i < o.length; i++) o[i] = A[i] > B[i] ? A[i] : B[i]; else if (how === "take") for (let i = 0; i < o.length; i++) o[i] = Math.min(A[i], 255 - B[i]); else for (let i = 0; i < o.length; i++) o[i] = Math.min(A[i], B[i]); return o; }
export const invert = M => Uint8Array.from(M, v => 255 - v);
const soft = (M, W, H, s) => blurPlane(Float32Array.from(M), W, H, s);
export function feather(M, W, H, r) { return r > 0 ? Uint8Array.from(soft(M, W, H, r / 2), v => v + 0.5) : M; }

/* exact distance to the nearest chosen pixel (Felzenszwalb and Huttenlocher), squared */
function reach(on, W, H) {
  const INF = 1e12, n = Math.max(W, H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), D = new Float32Array(W * H), line = m => { let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let q = 1; q < m; q++) { let s; do { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = INF; } k = 0; for (let q = 0; q < m; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; } };
  for (let i = 0; i < W * H; i++) D[i] = on(i) ? 0 : 1e10;
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = D[y * W + x]; line(H); for (let y = 0; y < H; y++) D[y * W + x] = d[y]; }
  for (let y = 0; y < H; y++) { const o = y * W; for (let x = 0; x < W; x++) f[x] = D[o + x]; line(W); for (let x = 0; x < W; x++) D[o + x] = d[x]; } return D;
}
export function grow(M, W, H, r) { if (!r) return M; if (r > 0) { const D = reach(i => M[i] > 127, W, H); return Uint8Array.from(D, (d, i) => Math.max(M[i], 255 * clamp(r + 0.5 - Math.sqrt(d)))); } const D = reach(i => M[i] < 128, W, H); return Uint8Array.from(D, (d, i) => Math.min(M[i], 255 * clamp(Math.sqrt(d) + r - 0.5 + 0.5))); }
export function border(M, W, H, w) { const a = grow(M, W, H, w / 2), b = grow(M, W, H, -w / 2); return a.map((v, i) => Math.max(0, v - b[i])); }
export function smooth(M, W, H, r) { const B = soft(M, W, H, r); return Uint8Array.from(B, v => 255 * clamp((v / 255 - 0.5) * Math.max(1, r) * 1.6 + 0.5)); }
/* holes smaller than n are filled, islands smaller than n go */
export function tidy(M, W, H, n) {
  const o = M.slice(), S = new Uint8Array(W * H), st = new Int32Array(W * H), run = []; for (let i = 0; i < S.length; i++) { if (S[i]) continue; const on = M[i] > 127; let a = 0, b = 0, edge = false; st[b++] = i; S[i] = 1; while (a < b) { const q = st[a++], x = q % W, y = q / W | 0; if (!x || !y || x === W - 1 || y === H - 1) edge = true; for (const [k, t] of [[q - 1, x > 0], [q + 1, x < W - 1], [q - W, y > 0], [q + W, y < H - 1]]) if (t && !S[k] && (M[k] > 127) === on) { S[k] = 1; st[b++] = k; } } run.push([on, edge, b]); if (b < n && (on || !edge)) for (let k = 0; k < b; k++) o[st[k]] = on ? 0 : 255; } return o;
}

/* ---- by colour ---- */
const far = (D, i, r, g, b, a) => { if (D[i + 3] < 8 || a < 8) return Math.abs(D[i + 3] - a); return Math.max(Math.abs(D[i] - r), Math.abs(D[i + 1] - g), Math.abs(D[i + 2] - b)); };
export function wand(img, x, y, tol, touching = true, soft = true) {
  const { data: D, width: W, height: H } = img, s = (y * W + x) * 4, [r, g, b, a] = D.subarray(s, s + 4), o = new Uint8Array(W * H); let ok;
  if (!touching) { for (let i = 0; i < o.length; i++) if (far(D, i * 4, r, g, b, a) <= tol) o[i] = 255; }
  else { const st = [[x, y]]; ok = i => !o[i] && far(D, i * 4, r, g, b, a) <= tol; while (st.length) { let [X, Y] = st.pop(), i = Y * W + X; if (!ok(i)) continue; while (X > 0 && ok(i - 1)) { X--; i--; } let up = false, dn = false; for (; X < W && ok(i); X++, i++) { o[i] = 255; if (Y > 0) { const k = ok(i - W); if (k && !up) st.push([X, Y - 1]); up = k; } if (Y < H - 1) { const k = ok(i + W); if (k && !dn) st.push([X, Y + 1]); dn = k; } } } }
  if (soft) { const e = o.slice(); for (let y1 = 0, i = 0; y1 < H; y1++) for (let x1 = 0; x1 < W; x1++, i++) if (!o[i] && ((x1 && o[i - 1]) || (x1 < W - 1 && o[i + 1]) || (y1 && o[i - W]) || (y1 < H - 1 && o[i + W]))) { const d = far(D, i * 4, r, g, b, a); e[i] = 255 * clamp(1 - (d - tol) / (tol + 24)) * 0.8; } return e; }
  return o;
}
/* everything near one of the colours; how = "colours" | "light" | "dark" | "middle" | "skin" */
export function range(img, { how = "colours", list = [], fuzz = 40 } = {}) {
  const { data: D, width: W, height: H } = img, o = new Uint8Array(W * H), f = Math.max(1, fuzz);
  for (let i = 0, j = 0; i < o.length; i++, j += 4) {
    if (!D[j + 3]) continue; const r = D[j], g = D[j + 1], b = D[j + 2]; let v = 0;
    if (how === "colours") { for (const c of list) { const t = Math.sqrt((r - c[0]) ** 2 * 0.3 + (g - c[1]) ** 2 * 0.59 + (b - c[2]) ** 2 * 0.31); v = Math.max(v, clamp(1.5 - t / f)); } }
    else { const l = lum(r, g, b) / 255, w = f / 100; if (how === "light") v = clamp((l - (1 - w)) / 0.18 + 0.5); else if (how === "dark") v = clamp((w - l) / 0.18 + 0.5); else if (how === "middle") v = clamp((w / 2 + 0.08 - Math.abs(l - 0.5)) / 0.14); else { const [h, s, L] = rgbHsl(r, g, b), d = Math.abs(((h - 22) + 540) % 360 - 180); v = clamp((14 + w * 22 - d) / 8) * clamp((s - 0.12) / 0.08) * clamp((L - 0.12) / 0.1) * clamp((0.97 - L) / 0.05); } }
    o[i] = v * 255;
  }
  return o;
}
export function similar(img, M, tol, touching) { const { data: D, width: W, height: H } = img, seen = new Set(), list = []; let n = 0; for (let i = 0; i < M.length; i++) if (M[i] > 200) { n++; const j = i * 4, k = (D[j] >> 4) << 8 | (D[j + 1] >> 4) << 4 | D[j + 2] >> 4; if (!seen.has(k)) { seen.add(k); list.push([D[j], D[j + 1], D[j + 2]]); } } if (!n || !list.length) return M; const near = new Uint8Array(4096); for (let k = 0; k < 4096; k++) { const r = (k >> 8) * 16 + 8, g = (k >> 4 & 15) * 16 + 8, b = (k & 15) * 16 + 8; near[k] = list.some(c => Math.max(Math.abs(c[0] - r), Math.abs(c[1] - g), Math.abs(c[2] - b)) <= tol + 8) ? 1 : 0; } const is = i => near[(D[i * 4] >> 4) << 8 | (D[i * 4 + 1] >> 4) << 4 | D[i * 4 + 2] >> 4] && D[i * 4 + 3] > 8, o = M.slice(); if (!touching) { for (let i = 0; i < o.length; i++) if (is(i)) o[i] = 255; return o; } const q = []; for (let i = 0; i < o.length; i++) if (o[i] > 127) q.push(i); while (q.length) { const i = q.pop(), x = i % W; for (const [k, t] of [[i - 1, x > 0], [i + 1, x < W - 1], [i - W, i >= W], [i + W, i < W * (H - 1)]]) if (t && o[k] < 255 && is(k)) { o[k] = 255; q.push(k); } } return o; }

/* the quick brush: grows from the stroke over pixels like those under it, and stops at edges */
export function brush(img, seeds, r, M) {
  const { data: D, width: W, height: H } = img, X = seeds.map(s => s[0]), Y = seeds.map(s => s[1]), R = Math.max(4, r), x0 = Math.max(0, Math.floor(Math.min(...X) - R * 4)), y0 = Math.max(0, Math.floor(Math.min(...Y) - R * 4)), x1 = Math.min(W, Math.ceil(Math.max(...X) + R * 4)), y1 = Math.min(H, Math.ceil(Math.max(...Y) + R * 4)), w = x1 - x0, h = y1 - y0; if (w < 1 || h < 1) return null;
  const cost = new Float32Array(w * h).fill(1e9), under = [], heap = []; for (const [cx, cy] of seeds) for (let y = Math.max(y0, Math.floor(cy - R)); y < Math.min(y1, cy + R); y++) for (let x = Math.max(x0, Math.floor(cx - R)); x < Math.min(x1, cx + R); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= R * R * 0.5) { const i = (y - y0) * w + x - x0; if (cost[i]) { cost[i] = 0; under.push(i); } }
  if (!under.length) return null; const seen = new Map(); for (const i of under) { const j = ((y0 + (i / w | 0)) * W + x0 + i % w) * 4, k = (D[j] >> 4) << 8 | (D[j + 1] >> 4) << 4 | D[j + 2] >> 4, e = seen.get(k) || [0, 0, 0, 0]; e[0]++; e[1] += D[j]; e[2] += D[j + 1]; e[3] += D[j + 2]; seen.set(k, e); } const C = [...seen.values()].sort((a, b) => b[0] - a[0]).slice(0, 14).map(e => [e[1] / e[0], e[2] / e[0], e[3] / e[0]]);
  const own = new Float32Array(w * h).fill(-1), away = i => { if (own[i] >= 0) return own[i]; const j = ((y0 + (i / w | 0)) * W + x0 + i % w) * 4; let d = 1e9; for (const c of C) { const e = (D[j] - c[0]) ** 2 + (D[j + 1] - c[1]) ** 2 + (D[j + 2] - c[2]) ** 2; if (e < d) d = e; } return own[i] = Math.sqrt(d); };
  const limit = R * 2.4, B = Array.from({ length: Math.ceil(limit) + 2 }, () => []); for (const i of under) B[0].push(i);
  for (let b = 0; b < B.length; b++) for (let k = 0; k < B[b].length; k++) { const i = B[b][k], c = cost[i]; if (Math.floor(c) !== b) continue; const x = i % w, y = i / w | 0, j = ((y0 + y) * W + x0 + x) * 4; for (const [n, t, q] of [[i - 1, x > 0, j - 4], [i + 1, x < w - 1, j + 4], [i - w, y > 0, j - W * 4], [i + w, y < h - 1, j + W * 4]]) { if (!t) continue; const e = Math.abs(D[j] - D[q]) + Math.abs(D[j + 1] - D[q + 1]) + Math.abs(D[j + 2] - D[q + 2]), v = c + 1 + Math.max(0, e - 14) * 0.5 + Math.max(0, away(n) - 14) * 0.35; if (v < cost[n] && v < limit) { cost[n] = v; B[Math.floor(v)].push(n); } } }
  const o = new Uint8Array(w * h); for (let i = 0; i < o.length; i++) if (cost[i] < limit) o[i] = 255; const t = smooth(o, w, h, 1.2); for (const i of under) t[i] = 255;
  const out = M ? M : none(W, H); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y + y0) * W + x + x0; if (t[y * w + x] > out[k]) out[k] = t[y * w + x]; } return { M: out, box: [x0, y0, x1, y1] };
}

/* the magnetic line: the way of least effort along the edges, from one point to the next */
export function edgeMap(img) { const { data: D, width: W, height: H } = img, L = new Float32Array(W * H); for (let i = 0; i < L.length; i++) L[i] = lum(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]); const S = blurPlane(L, W, H, 1), o = new Uint8Array(W * H); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, a = S[i + 1 - W] + 2 * S[i + 1] + S[i + 1 + W] - S[i - 1 - W] - 2 * S[i - 1] - S[i - 1 + W], b = S[i + W - 1] + 2 * S[i + W] + S[i + W + 1] - S[i - W - 1] - 2 * S[i - W] - S[i - W + 1]; o[i] = Math.min(255, Math.hypot(a, b) * 0.9); } return { data: o, width: W, height: H }; }
export function edgePath(E, from, to) {
  const { data: G, width: W, height: H } = E, m = 24, x0 = Math.max(0, Math.min(from[0], to[0]) - m), y0 = Math.max(0, Math.min(from[1], to[1]) - m), x1 = Math.min(W, Math.max(from[0], to[0]) + m + 1), y1 = Math.min(H, Math.max(from[1], to[1]) + m + 1), w = x1 - x0, h = y1 - y0; if (w * h > 1.2e6 || w < 2 || h < 2) return [from, to];
  const D = new Float32Array(w * h).fill(1e9), P = new Int32Array(w * h).fill(-1), s = (from[1] - y0) * w + from[0] - x0, t = (to[1] - y0) * w + to[0] - x0, B = [], put = (i, c) => { const k = c | 0; (B[k] ||= []).push(i); }; D[s] = 0; put(s, 0);
  for (let b = 0; b < B.length; b++) for (let k = 0; B[b] && k < B[b].length; k++) { const i = B[b][k], c = D[i]; if ((c | 0) !== b) continue; if (i === t) { b = 1e9; break; } const x = i % w, y = i / w | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const n = Y * w + X, g = G[(Y + y0) * W + X + x0] / 255, v = c + (1 + 26 * (1 - g) ** 3) * (dx && dy ? 1.414 : 1); if (v < D[n] - 1e-4) { D[n] = v; P[n] = i; put(n, v); } } }
  if (P[t] < 0) return [from, to]; const o = []; for (let i = t; i >= 0; i = P[i]) { o.push([x0 + i % w, y0 + (i / w | 0)]); if (i === s) break; } return o.reverse();
}

/* the outline for the moving dashes: closed lines between pixels, joined where straight */
export function outline(M, W, H, step = 1) {
  const on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && M[y * W + x] > 127, E = new Map(), key = (x, y) => y * (W + 1) + x, add = (a, b) => { const l = E.get(a); if (l) l.push(b); else E.set(a, [b]); };
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { if (M[y * W + x] <= 127) continue; if (!on(x, y - 1)) add(key(x, y), key(x + 1, y)); if (!on(x + 1, y)) add(key(x + 1, y), key(x + 1, y + 1)); if (!on(x, y + 1)) add(key(x + 1, y + 1), key(x, y + 1)); if (!on(x - 1, y)) add(key(x, y + 1), key(x, y)); }
  const out = []; for (const [a] of E) { while (E.has(a)) { const l = []; let p = a, dir = null; do { const n = E.get(p); if (!n) break; const q = n.pop(); if (!n.length) E.delete(p); const d = q - p; if (d !== dir) { l.push([p % (W + 1), p / (W + 1) | 0]); dir = d; } p = q; } while (p !== a); if (l.length > 2) out.push(l); } } return out;
}

/* a better edge for hair and soft borders: follows the picture inside a band around the edge */
export function refine(img, M, r, { hard = 0, shift = 0 } = {}) {
  const { data: D, width: W, height: H } = img, n = W * H, I = new Float32Array(n), P = new Float32Array(n), bl = p => blurPlane(p, W, H, Math.max(0.7, r / 2)); for (let i = 0; i < n; i++) { I[i] = lum(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]) / 255; P[i] = M[i] / 255; }
  const a = new Float32Array(n), b = new Float32Array(n); for (let i = 0; i < n; i++) { a[i] = I[i] * I[i]; b[i] = I[i] * P[i]; } const mI = bl(I), mP = bl(P), v = bl(a), c = bl(b); for (let i = 0; i < n; i++) { const k = (c[i] - mI[i] * mP[i]) / (Math.max(0, v[i] - mI[i] * mI[i]) + 1e-4); a[i] = k; b[i] = mP[i] - k * mI[i]; } const A = bl(a), B = bl(b), inn = blurPlane(P, W, H, r), o = new Uint8Array(n), s = 1 + hard / 25;
  for (let i = 0; i < n; i++) { const t = clamp(A[i] * I[i] + B[i]), w = clamp(1 - Math.abs(inn[i] * 2 - 1) * 1.02, 0, 1), e = w > 0.02 ? P[i] + (t - P[i]) * Math.min(1, w * 3) : P[i]; o[i] = 255 * clamp((e - 0.5 + shift / 100) * s + 0.5); } return o;
}
/* colours of what was behind leave the soft edge: they are taken from the nearest sure pixel inside */
export function cleanEdge(img, M) { const { data: D, width: W, height: H } = img, o = { data: D.slice(), width: W, height: H }, E = o.data, n = W * H, src = new Int32Array(n).fill(-1); let q = []; for (let i = 0; i < n; i++) if (M[i] >= 250) { src[i] = i; const x = i % W; if ((x && M[i - 1] < 250) || (x < W - 1 && M[i + 1] < 250) || (i >= W && M[i - W] < 250) || (i < n - W && M[i + W] < 250)) q.push(i); } for (let k = 0; k < 40 && q.length; k++) { const m = []; for (const i of q) { const x = i % W; for (const [j, t] of [[i - 1, x > 0], [i + 1, x < W - 1], [i - W, i >= W], [i + W, i < n - W]]) if (t && src[j] < 0 && M[j] > 0) { src[j] = src[i]; m.push(j); } } q = m; } for (let i = 0; i < n; i++) if (M[i] > 0 && M[i] < 250 && src[i] >= 0) for (let c = 0; c < 3; c++) E[i * 4 + c] = D[src[i] * 4 + c] + (D[i * 4 + c] - D[src[i] * 4 + c]) * (M[i] / 255) ** 2; return o; }

/* small text for saving: how long each value lasts */
export function pack(M) { const o = []; let v = M[0], n = 0; const out = () => { o.push(v); let k = n; while (k > 127) { o.push(k & 127 | 128); k >>>= 7; } o.push(k); }; for (const x of M) { if (x === v) n++; else { out(); v = x; n = 1; } } out(); return Uint8Array.from(o); }
export function unpack(P, n) { const o = new Uint8Array(n); let i = 0, at = 0; while (i < P.length) { const v = P[i++]; let k = 0, s = 0, b; do { b = P[i++]; k |= (b & 127) << s; s += 7; } while (b & 128); if (v) o.fill(v, at, at + k); at += k; } return o; }
export { minimum };

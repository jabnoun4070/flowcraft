/* Adjustments: every one looks at a single pixel only, so any part of a picture can be done by itself.
   A table (three lists of 256 values) when the channels are independent, a function when they are not.
   No page is needed: this file also runs in the worker and in the checks. */

const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const c8 = v => v < 0 ? 0 : v > 255 ? 255 : v;
export const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
export const hex = h => { h = String(h || "#000").replace("#", ""); if (h.length === 3) h = [...h].map(c => c + c).join(""); const n = parseInt(h.slice(0, 6), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const toHex = (r, g, b) => "#" + [r, g, b].map(v => Math.round(c8(v)).toString(16).padStart(2, "0")).join("");

export function rgbHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255; const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, d = M - m; if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - M - m) : d / (M + m), h = M === r ? (g - b) / d + (g < b ? 6 : 0) : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l];
}
const part = (p, q, t) => { if (t < 0) t += 1; else if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
export function hslRgb(h, s, l) { if (!s) return [l * 255, l * 255, l * 255]; h = ((h % 360) + 360) % 360 / 360; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; return [part(p, q, h + 1 / 3) * 255, part(p, q, h) * 255, part(p, q, h - 1 / 3) * 255]; }
export function rgbHsv(r, g, b) { const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; let h = 0; if (d) h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, M ? d / M : 0, M / 255]; }
export function hsvRgb(h, s, v) { h = ((h % 360) + 360) % 360 / 60; const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f)); return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6].map(x => x * 255); }

/* A smooth line through the points that never overshoots them (Fritsch and Carlson). */
export function curve(pts) {
  const P = pts.map(p => [+p[0], +p[1]]).sort((a, b) => a[0] - b[0]).filter((p, i, l) => !i || p[0] > l[i - 1][0]), n = P.length, out = new Float32Array(256);
  if (!n) return out.map((_, i) => i); if (n === 1) return out.fill(P[0][1]);
  const d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
  m[0] = d[0]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2; m[n - 1] = d[n - 2];
  for (let i = 0; i < n - 1; i++) { if (!d[i]) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } }
  let k = 0; for (let x = 0; x < 256; x++) {
    if (x <= P[0][0]) { out[x] = P[0][1]; continue; } if (x >= P[n - 1][0]) { out[x] = P[n - 1][1]; continue; }
    while (x > P[k + 1][0]) k++; const h = P[k + 1][0] - P[k][0], t = (x - P[k][0]) / h, t2 = t * t, t3 = t2 * t;
    out[x] = c8((2 * t3 - 3 * t2 + 1) * P[k][1] + (t3 - 2 * t2 + t) * h * m[k] + (3 * t2 - 2 * t3) * P[k + 1][1] + (t3 - t2) * h * m[k + 1]);
  }
  return out;
}
const table = f => [0, 1, 2].map(c => Uint8ClampedArray.from({ length: 256 }, (_, v) => f(v, c)));

const LINE = () => [[0, 0], [255, 255]];
const levels1 = (q, v) => { const t = clamp((v - q[0]) / Math.max(1, q[1] - q[0])); return q[3] + Math.pow(t, 1 / clamp(q[2], 0.1, 9.99)) * (q[4] - q[3]); };
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const RANGES = { reds: 0, yellows: 60, greens: 120, cyans: 180, blues: 240, magentas: 300 };
export const near = (h, c) => { const d = Math.abs(((h - c) % 360 + 540) % 360 - 180); return d <= 15 ? 1 : d >= 45 ? 0 : (45 - d) / 30; };
export function gradient(stops, n = 256) {                                       // stops: [[place 0–1, "#rrggbb", opacity 0–1], …]
  const S = [...stops].sort((a, b) => a[0] - b[0]).map(s => [s[0], hex(s[1]), s[2] ?? 1]), out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const t = i / (n - 1); let k = 0; while (k < S.length - 1 && t > S[k + 1][0]) k++; const a = S[k], b = S[Math.min(S.length - 1, k + 1)], u = b === a ? 0 : clamp((t - a[0]) / Math.max(1e-6, b[0] - a[0])); for (let c = 0; c < 3; c++) out[i * 4 + c] = a[1][c] + (b[1][c] - a[1][c]) * u; out[i * 4 + 3] = a[2] + (b[2] - a[2]) * u; }
  return out;
}
/* keep the light of the old colour, take the hue of the new one */
const keepLight = (r, g, b, L) => { const d = L - lum(r, g, b); r += d; g += d; b += d; const m = Math.min(r, g, b), M = Math.max(r, g, b); if (m < 0) { const k = L / Math.max(1e-3, L - m); r = L + (r - L) * k; g = L + (g - L) * k; b = L + (b - L) * k; } if (M > 255) { const k = (255 - L) / Math.max(1e-3, M - L); r = L + (r - L) * k; g = L + (g - L) * k; b = L + (b - L) * k; } return [r, g, b]; };

const S = (k, name, lo, hi, step = 1, bar) => ({ k, name, lo, hi, step, bar }), B = (k, name) => ({ k, name, tick: true }), C = (k, name) => ({ k, name, colour: true }), O = (k, name, of) => ({ k, name, of });

/* name, start values, the controls, and either lut(p) or px(p) → f(r,g,b) */
export const ADJUST = {
  levels: { name: "Levels", icon: "levels", def: { rgb: [0, 255, 1, 0, 255], r: [0, 255, 1, 0, 255], g: [0, 255, 1, 0, 255], b: [0, 255, 1, 0, 255] }, ui: "levels", lut: p => table((v, c) => levels1(p.rgb, levels1([p.r, p.g, p.b][c], v))) },
  curves: { name: "Curves", icon: "curves", def: { rgb: LINE(), r: LINE(), g: LINE(), b: LINE() }, ui: "curves", lut: p => { const A = curve(p.rgb), F = [p.r, p.g, p.b].map(curve); return table((v, c) => A[Math.round(F[c][v])]); } },
  light: { name: "Brightness and contrast", icon: "sun", def: { b: 0, c: 0 }, ui: [S("b", "Brightness", -100, 100), S("c", "Contrast", -100, 100)],
    lut: p => { const k = p.c >= 0 ? 1 + p.c / 100 * 1.6 : 1 + p.c / 100 * 0.85, g = Math.pow(2, -p.b / 75); return table(v => { let t = Math.pow(v / 255, g); t = p.c > 0 ? (() => { const s = 1 / (1 + Math.exp(-(t - 0.5) * 4 * k)), a = 1 / (1 + Math.exp(2 * k)), z = (s - a) / (1 - 2 * a); return t + (z - t) * p.c / 100; })() : 0.5 + (t - 0.5) * k; return t * 255; }); } },
  exposure: { name: "Exposure", icon: "aperture", def: { ev: 0, off: 0, gamma: 1 }, ui: [S("ev", "Exposure", -4, 4, 0.05), S("off", "Offset", -0.3, 0.3, 0.005), S("gamma", "Gamma", 0.2, 4, 0.01)],
    lut: p => table(v => { const l = Math.pow(v / 255, 2.2) * Math.pow(2, p.ev) + p.off; return Math.pow(clamp(l), 1 / 2.2 / p.gamma) * 255; }) },
  warmth: { name: "White balance", icon: "thermo", def: { t: 0, n: 0 }, ui: [S("t", "Temperature", -100, 100, 1, "linear-gradient(90deg,#4B7DE8,#ddd,#F0A63A)"), S("n", "Tint", -100, 100, 1, "linear-gradient(90deg,#3CA55C,#ddd,#C850C0)")],
    lut: p => { const t = p.t / 100, n = p.n / 100, k = [1 + 0.28 * t + 0.08 * n, 1 + 0.02 * t - 0.2 * n, 1 - 0.32 * t + 0.08 * n], L = 1 / lum(...k); return table((v, c) => 255 * Math.pow(clamp(Math.pow(v / 255, 1.6) * k[c] * L), 1 / 1.6)); } },
  hue: { name: "Hue and saturation", icon: "hue", def: { h: 0, s: 0, l: 0, paint: false, of: {} }, ui: "hue",
    px: p => {
      const of = Object.entries(p.of || {}).filter(([, v]) => v && (v[0] || v[1] || v[2])).map(([k, v]) => [RANGES[k], ...v]);
      return (r, g, b) => {
        let [h, s, l] = rgbHsl(r, g, b);
        if (p.paint) { h = p.h; s = clamp(p.s / 100 + 0.25); } else {
          let dh = p.h, ds = p.s, dl = p.l; if (s > 0) for (const [c, a, e, f] of of) { const w = near(h, c) * Math.min(1, s * 6); if (w) { dh += a * w; ds += e * w; dl += f * w; } }
          h += dh; s = ds > 0 ? s + (1 - s) * s * ds / 60 : s * (1 + ds / 100); s = clamp(s); l = dl > 0 ? l + (1 - l) * Math.min(1, dl / 100) : l * (1 + Math.max(-1, dl / 100)); return hslRgb(h, s, l);
        }
        l = p.l > 0 ? l + (1 - l) * p.l / 100 : l * (1 + p.l / 100); return hslRgb(h, s, l);
      };
    } },
  vibrance: { name: "Vibrance", icon: "drop", def: { v: 0, s: 0 }, ui: [S("v", "Vibrance", -100, 100), S("s", "Saturation", -100, 100)],
    px: p => (r, g, b) => { const M = Math.max(r, g, b), m = Math.min(r, g, b), sat = M ? (M - m) / M : 0, skin = r > g && g > b ? 1 - 0.55 * smooth(0.1, 0.35, sat) * (1 - smooth(0.5, 0.8, sat)) : 1, k = (1 + p.s / 100) * (1 + p.v / 100 * (p.v > 0 ? (1 - sat) * 1.1 * skin : 1 - 0.4 * sat)), L = lum(r, g, b); return [L + (r - L) * k, L + (g - L) * k, L + (b - L) * k]; } },
  balance: { name: "Colour balance", icon: "balance", def: { sh: [0, 0, 0], mi: [0, 0, 0], hi: [0, 0, 0], keep: true }, ui: "balance",
    px: p => (r, g, b) => { const L = lum(r, g, b), t = L / 255, a = 1 - smooth(0, 0.6, t), c = smooth(0.4, 1, t), d = 1 - Math.abs(2 * t - 1) * 0.75, f = i => (p.sh[i] * a + p.mi[i] * d + p.hi[i] * c) * 0.55, R = r + f(0), G = g + f(1), B = b + f(2); return p.keep ? keepLight(R, G, B, L) : [R, G, B]; } },
  bw: { name: "Black and white", icon: "bw", def: { reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80, tint: false, colour: "#E1C89B" },
    ui: [S("reds", "Reds", -200, 300, 1, "#D64545"), S("yellows", "Yellows", -200, 300, 1, "#D9C02E"), S("greens", "Greens", -200, 300, 1, "#46A758"), S("cyans", "Cyans", -200, 300, 1, "#36B5C9"), S("blues", "Blues", -200, 300, 1, "#3D63DD"), S("magentas", "Magentas", -200, 300, 1, "#C44BC0"), B("tint", "Tint"), C("colour", "Colour")],
    px: p => { const T = hex(p.colour); return (r, g, b) => {
      const m = Math.min(r, g, b), M = Math.max(r, g, b), mid = r + g + b - m - M, two = M === r ? (m === b ? p.yellows : p.magentas) : M === g ? (m === b ? p.yellows : p.cyans) : (m === r ? p.cyans : p.magentas), one = M === r ? p.reds : M === g ? p.greens : p.blues, L = c8(m + (mid - m) * two / 100 + (M - mid) * one / 100);
      return p.tint ? keepLight(T[0], T[1], T[2], L) : [L, L, L]; }; } },
  tintp: { name: "Photo filter", icon: "filter", def: { colour: "#EC8A00", d: 25, keep: true }, ui: [C("colour", "Colour"), S("d", "Strength", 0, 100), B("keep", "Keep the light")],
    px: p => { const c = hex(p.colour).map(v => v / 255), d = p.d / 100; return (r, g, b) => { const R = r + (r * c[0] - r) * d, G = g + (g * c[1] - g) * d, B = b + (b * c[2] - b) * d; return p.keep ? keepLight(R, G, B, lum(r, g, b)) : [R, G, B]; }; } },
  mixer: { name: "Channel mixer", icon: "mixer", def: { r: [100, 0, 0, 0], g: [0, 100, 0, 0], b: [0, 0, 100, 0], mono: false }, ui: "mixer",
    px: p => { const f = q => (r, g, b) => (q[0] * r + q[1] * g + q[2] * b) / 100 + q[3] * 2.55, a = f(p.r), c = f(p.g), d = f(p.b); return p.mono ? (r, g, b) => { const v = a(r, g, b); return [v, v, v]; } : (r, g, b) => [a(r, g, b), c(r, g, b), d(r, g, b)]; } },
  selective: { name: "Selective colour", icon: "target", def: { of: {} }, ui: "selective",
    px: p => { const of = Object.entries(p.of || {}).filter(([, v]) => v && v.some(Boolean)); return (r, g, b) => {
      const M = Math.max(r, g, b), m = Math.min(r, g, b), mid = r + g + b - M - m; let R = r, G = g, B = b;
      for (const [k, v] of of) {
        const w = k === "whites" ? Math.max(0, m - 128) * 2 : k === "blacks" ? Math.max(0, 127 - M) * 2 : k === "neutrals" ? 255 - (Math.abs(M - 127.5) + Math.abs(m - 127.5)) : k === "reds" ? (M === r ? M - mid : 0) : k === "greens" ? (M === g ? M - mid : 0) : k === "blues" ? (M === b ? M - mid : 0) : k === "cyans" ? (m === r ? mid - m : 0) : k === "magentas" ? (m === g ? mid - m : 0) : (m === b ? mid - m : 0);
        if (w <= 0) continue; const u = w / 255; R -= (v[0] + v[3]) / 100 * u * 255 * (v[0] + v[3] > 0 ? R / 255 : 1 - R / 255) ; G -= (v[1] + v[3]) / 100 * u * 255 * (v[1] + v[3] > 0 ? G / 255 : 1 - G / 255); B -= (v[2] + v[3]) / 100 * u * 255 * (v[2] + v[3] > 0 ? B / 255 : 1 - B / 255);
      }
      return [R, G, B]; }; } },
  gradmap: { name: "Gradient map", icon: "gradient", def: { stops: [[0, "#1B1340"], [0.5, "#C2445C"], [1, "#FFE9B8"]], back: false }, ui: "gradmap",
    px: p => { const G = gradient(p.stops); return (r, g, b) => { let i = Math.round(lum(r, g, b)); if (p.back) i = 255 - i; i *= 4; return [G[i], G[i + 1], G[i + 2]]; }; } },
  invert: { name: "Invert", icon: "invert", def: {}, ui: [], lut: () => table(v => 255 - v) },
  posterize: { name: "Posterize", icon: "steps", def: { n: 5 }, ui: [S("n", "Steps", 2, 32)], lut: p => table(v => Math.round(Math.floor(v / 256 * p.n) / (p.n - 1) * 255)) },
  threshold: { name: "Threshold", icon: "threshold", def: { t: 128 }, ui: [S("t", "Limit", 1, 255)], px: p => (r, g, b) => { const v = lum(r, g, b) >= p.t ? 255 : 0; return [v, v, v]; } },
  lookup: { name: "Colour table (.cube)", icon: "cube", def: { n: 0, d: "", file: "", k: 100 }, ui: "lookup",
    px: p => { const n = p.n, D = p.n ? cubeData(p) : null, k = p.k / 100; if (!D) return (r, g, b) => [r, g, b]; return (r, g, b) => {
      const X = r / 255 * (n - 1), Y = g / 255 * (n - 1), Z = b / 255 * (n - 1), x = Math.min(n - 2, X | 0), y = Math.min(n - 2, Y | 0), z = Math.min(n - 2, Z | 0), u = X - x, v = Y - y, w = Z - z, o = [r, g, b];
      for (let c = 0; c < 3; c++) { const q = (i, j, l) => D[((z + l) * n * n + (y + j) * n + x + i) * 3 + c], a = q(0, 0, 0) * (1 - u) + q(1, 0, 0) * u, e = q(0, 1, 0) * (1 - u) + q(1, 1, 0) * u, f = q(0, 0, 1) * (1 - u) + q(1, 0, 1) * u, h = q(0, 1, 1) * (1 - u) + q(1, 1, 1) * u, t = (a * (1 - v) + e * v) * (1 - w) + (f * (1 - v) + h * v) * w; o[c] += (t - o[c]) * k; }
      return o; }; } },
};

/* .cube files, as other photo programs write them */
export function readCube(text) {
  let n = 0; const v = [], lo = [0, 0, 0], hi = [1, 1, 1];
  for (const l of String(text).split(/\r?\n/)) { const t = l.trim(); if (!t || t[0] === "#") continue; const w = t.split(/\s+/); if (w[0] === "LUT_3D_SIZE") n = +w[1]; else if (w[0] === "DOMAIN_MIN") w.slice(1, 4).forEach((x, i) => lo[i] = +x); else if (w[0] === "DOMAIN_MAX") w.slice(1, 4).forEach((x, i) => hi[i] = +x); else if (/^[-+.\d]/.test(w[0]) && w.length >= 3) v.push(+w[0], +w[1], +w[2]); }
  if (!(n >= 2 && n <= 65) || v.length !== n * n * n * 3 || v.some(x => !Number.isFinite(x))) throw new Error("This file is not a 3D colour table (.cube).");
  let s = ""; const b = Uint8Array.from(v, (x, i) => c8((x - lo[i % 3]) / (hi[i % 3] - lo[i % 3]) * 255 + 0.5)); for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return { n, d: btoa(s) };
}
let last = null; const cubeData = p => { if (last && last.d === p.d) return last.b; const s = atob(p.d), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); last = { d: p.d, b }; return b; };

export const start = kind => structuredClone(ADJUST[kind].def);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const idle = (kind, p) => same({ ...start(kind), ...p }, start(kind)) && !["bw", "invert", "posterize", "threshold", "gradmap", "tintp"].includes(kind);

/* Changes D (r,g,b,a,…) in place. amount: 0–1, or one value (0–255) for each pixel. */
export function adjust(D, kind, params, amount = 1) {
  const A = ADJUST[kind]; if (!A) return D; const p = { ...start(kind), ...params }, each = typeof amount !== "number", n = D.length; if (!each && amount <= 0) return D;
  if (A.lut) {
    const [R, G, B] = A.lut(p);
    if (!each && amount >= 1) for (let i = 0; i < n; i += 4) { D[i] = R[D[i]]; D[i + 1] = G[D[i + 1]]; D[i + 2] = B[D[i + 2]]; }
    else for (let i = 0; i < n; i += 4) { const a = each ? amount[i >> 2] / 255 : amount; if (a) { D[i] += (R[D[i]] - D[i]) * a; D[i + 1] += (G[D[i + 1]] - D[i + 1]) * a; D[i + 2] += (B[D[i + 2]] - D[i + 2]) * a; } }
    return D;
  }
  const f = A.px(p); let r0 = -1, g0 = -1, b0 = -1, o = null;
  for (let i = 0; i < n; i += 4) {
    if (!D[i + 3]) continue; const a = each ? amount[i >> 2] / 255 : amount; if (!a) continue; const r = D[i], g = D[i + 1], b = D[i + 2];
    if (r !== r0 || g !== g0 || b !== b0) { o = f(r, g, b); o[0] = c8(o[0]); o[1] = c8(o[1]); o[2] = c8(o[2]); r0 = r; g0 = g; b0 = b; }                  // neighbours are often alike
    if (a === 1) { D[i] = o[0]; D[i + 1] = o[1]; D[i + 2] = o[2]; } else { D[i] = r + (o[0] - r) * a; D[i + 1] = g + (o[1] - g) * a; D[i + 2] = b + (o[2] - b) * a; }
  }
  return D;
}

export function histogram(D, step = 1) {                                          // [red, green, blue, light]
  const H = [0, 1, 2, 3].map(() => new Uint32Array(256)); for (let i = 0; i < D.length; i += 4 * step) { if (D[i + 3] < 8) continue; H[0][D[i]]++; H[1][D[i + 1]]++; H[2][D[i + 2]]++; H[3][Math.round(lum(D[i], D[i + 1], D[i + 2]))]++; } return H;
}
const ends = (h, cut) => { let n = 0; for (const v of h) n += v; if (!n) return [0, 255]; let a = 0, b = 255, s = 0; while (a < 254 && (s += h[a]) < n * cut) a++; s = 0; while (b > a + 1 && (s += h[b]) < n * cut) b--; return [a, b]; };
/* what one click on “Auto” sets: tone (each channel), contrast (all together) or colour (each channel, and the middle grey) */
export function auto(H, how = "colour", cut = 0.002) {
  const p = start("levels"); if (how === "contrast") { const [a, b] = ends(H[3], cut); p.rgb = [a, b, 1, 0, 255]; return p; }
  ["r", "g", "b"].forEach((c, i) => { const [a, b] = ends(H[i], cut); p[c] = [a, b, 1, 0, 255]; });
  if (how === "colour") { const mean = i => { const [a, b] = [p["rgb"[i]][0], p["rgb"[i]][1]]; let s = 0, n = 0; H[i].forEach((v, x) => { s += clamp((x - a) / (b - a)) * v; n += v; }); return clamp(s / Math.max(1, n), 0.05, 0.95); }, m = [0, 1, 2].map(mean), t = (m[0] + m[1] + m[2]) / 3; ["r", "g", "b"].forEach((c, i) => { p[c][2] = +clamp(1 + (Math.log(m[i]) / Math.log(t) - 1) * 0.7, 0.6, 1.6).toFixed(2); }); }
  return p;
}

/* Looks: a few adjustments together, put on the picture as a group that stays open to change */
const cur = (...p) => ({ ...start("curves"), rgb: p }), L = (name, ...list) => ({ name, list });
export const LOOKS = [
  L("Clear", ["curves", cur([0, 0], [62, 54], [190, 202], [255, 255])], ["vibrance", { v: 28, s: 0 }]),
  L("Warm evening", ["warmth", { t: 38, n: 4 }], ["curves", cur([0, 8], [70, 62], [180, 192], [255, 250])], ["vibrance", { v: 18, s: 0 }]),
  L("Cold morning", ["warmth", { t: -34, n: 3 }], ["curves", cur([0, 6], [128, 126], [255, 252])], ["vibrance", { v: -8, s: -4 }]),
  L("Cinema", ["balance", { sh: [-28, 0, 26], mi: [4, 0, -4], hi: [26, 6, -26], keep: true }], ["curves", cur([0, 4], [64, 50], [190, 200], [255, 250])]),
  L("Faded film", ["curves", { rgb: [[0, 34], [70, 76], [190, 188], [255, 236]], r: [[0, 0], [255, 255]], g: [[0, 0], [128, 132], [255, 255]], b: [[0, 14], [255, 238]] }], ["vibrance", { v: -14, s: -10 }]),
  L("Old photo", ["bw", { ...start("bw"), tint: true, colour: "#C9A26B" }], ["curves", cur([0, 24], [128, 134], [255, 240])]),
  L("Black and white", ["bw", start("bw")], ["curves", cur([0, 0], [64, 50], [192, 206], [255, 255])]),
  L("Strong black and white", ["bw", { ...start("bw"), reds: 60, yellows: 90, greens: 30, cyans: 0, blues: -20, magentas: 60 }], ["light", { b: -4, c: 55 }]),
  L("Soft pastel", ["curves", cur([0, 26], [100, 128], [255, 255])], ["vibrance", { v: -20, s: -12 }], ["tintp", { colour: "#FFC9D6", d: 18, keep: true }]),
  L("Vivid", ["vibrance", { v: 55, s: 12 }], ["curves", cur([0, 0], [58, 46], [196, 210], [255, 255])]),
  L("Teal and orange", ["selective", { of: { reds: [-30, 6, 26, 0], yellows: [-14, 10, 20, 0], cyans: [36, 0, -20, 0], blues: [40, -10, -26, 0], neutrals: [6, 0, -4, 0] } }], ["vibrance", { v: 20, s: 0 }]),
  L("Two inks", ["gradmap", { stops: [[0, "#1D2A6B"], [1, "#FFD9C2"]], back: false }]),
  L("For a paper (grey print)", ["bw", start("bw")], ["light", { b: 6, c: 18 }]),
];

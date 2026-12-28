/* The document of the studio: bitmaps, layers, and how they are put together.
   A layer never loses anything by being shown: filters, styles, masks, text and shapes stay open to change. */
import { adjust, gradient, hex, lum } from "./adjust.js";
import { chain, take, blurPlane } from "./filters.js";
import { grow } from "./select.js";

export const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const cx = c => c.getContext("2d", { willReadFrequently: true });
export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
let n = 0; export const uid = () => Date.now().toString(36).slice(-5) + (++n).toString(36) + Math.random().toString(36).slice(2, 5);
/* a drawer of canvases for in-between results, so that a drag does not make hundreds */
const free = []; const lend = (w, h) => { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); let c = free.pop() || canvas(1, 1); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = cx(c); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.filter = "none"; x.imageSmoothingEnabled = true; x.clearRect(0, 0, w, h); return c; }, back = c => { if (free.length < 8) free.push(c); };

/* ---------------------------------------------------------------- pixels */
export class Bitmap {
  constructor(w, h, c) { this.id = uid(); this.c = c || canvas(w, h); this.rev = 0; this.small = []; this.blob = null; }
  get w() { return this.c.width; } get h() { return this.c.height; }
  get x() { return cx(this.c); }
  data(x = 0, y = 0, w = this.w, h = this.h) { return this.x.getImageData(x, y, w, h); }
  copy() { const b = new Bitmap(this.w, this.h); b.x.drawImage(this.c, 0, 0); return b; }
  /* halves, quarters …: a large picture on a small screen is drawn from these */
  mip(l) { if (l <= 0) return this.c; if (!this.small[l]) { const p = this.mip(l - 1), c = canvas(Math.ceil(p.width / 2), Math.ceil(p.height / 2)), x = cx(c); x.imageSmoothingQuality = "medium"; x.drawImage(p, 0, 0, p.width / 2, p.height / 2); this.small[l] = c; } return this.small[l]; }
  touch(r) {
    this.rev++; this.blob = null; if (!r) { this.small = []; return this; } let [a, b, c, d] = r, p = this.c;
    for (let l = 1; l < this.small.length; l++) { const s = this.small[l]; if (!s) { this.small.length = l; break; } a = Math.max(0, Math.floor(a / 2) - 1); b = Math.max(0, Math.floor(b / 2) - 1); c = Math.min(s.width, Math.ceil(c / 2) + 1); d = Math.min(s.height, Math.ceil(d / 2) + 1); const x = cx(s); x.clearRect(a, b, c - a, d - b); x.imageSmoothingQuality = "medium"; x.save(); x.beginPath(); x.rect(a, b, c - a, d - b); x.clip(); x.drawImage(p, a * 2, b * 2, (c - a) * 2, (d - b) * 2, a, b, c - a, d - b); x.restore(); p = s; } return this;
  }
}
export const fromData = img => { const b = new Bitmap(img.width, img.height); b.x.putImageData(img instanceof ImageData ? img : new ImageData(img.data, img.width, img.height), 0, 0); return b; };
/* a mask is a bitmap whose opacity is the value; black everywhere else */
export const maskBitmap = (M, W, H) => { const b = new Bitmap(W, H), d = b.x.createImageData(W, H); for (let i = 0, j = 3; i < M.length; i++, j += 4) d.data[j] = M[i]; b.x.putImageData(d, 0, 0); return b; };
export const maskValues = (bmp, x, y, W, H, out = 0) => { const c = lend(W, H), k = cx(c); if (out) { k.fillStyle = "#000"; k.fillRect(0, 0, W, H); k.clearRect(x, y, bmp.w, bmp.h); } k.drawImage(bmp.c, x, y); const d = k.getImageData(0, 0, W, H).data, o = new Uint8Array(W * H); for (let i = 0, j = 3; i < o.length; i++, j += 4) o[i] = d[j]; back(c); return o; };

/* ---------------------------------------------------------------- geometry: 3×3, row by row */
export const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const mul = (a, b) => { const o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return o; };
export const inv = m => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C || 1e-12; return [A / D, (c * h - b * i) / D, (b * f - c * e) / D, B / D, (a * i - c * g) / D, (c * d - a * f) / D, C / D, (b * g - a * h) / D, (a * e - b * d) / D]; };
export const at = (m, x, y) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };
export const move = (x, y) => [1, 0, x, 0, 1, y, 0, 0, 1], scale = (x, y = x) => [x, 0, 0, 0, y, 0, 0, 0, 1], turn = a => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
export const flat = m => Math.abs(m[6]) < 1e-9 && Math.abs(m[7]) < 1e-9;
/* the matrix that lays the box w×h on four corners */
export function onto(w, h, q) { const [x0, y0, x1, y1, x2, y2, x3, y3] = q, a = x1 - x2, b = x3 - x2, c = x0 - x1 + x2 - x3, d = y1 - y2, e = y3 - y2, f = y0 - y1 + y2 - y3, D = a * e - b * d; let g = 0, k = 0; if (Math.abs(c) > 1e-9 || Math.abs(f) > 1e-9) { g = (c * e - b * f) / D; k = (a * f - c * d) / D; } return mul([x1 - x0 + g * x1, x3 - x0 + k * x3, x0, y1 - y0 + g * y1, y3 - y0 + k * y3, y0, g, k, 1], scale(1 / w, 1 / h)); }
export const corners = (m, w, h) => [...at(m, 0, 0), ...at(m, w, 0), ...at(m, w, h), ...at(m, 0, h)];
export const around = q => { const X = q.filter((_, i) => !(i % 2)), Y = q.filter((_, i) => i % 2); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; };
const css = (m, k = 1, x = 0, y = 0) => [m[0] * k / m[8], m[3] * k / m[8], m[1] * k / m[8], m[4] * k / m[8], (m[2] / m[8] - x) * k, (m[5] / m[8] - y) * k];
const size = m => Math.sqrt(Math.abs(m[0] * m[4] - m[1] * m[3])) / Math.abs(m[8]);

/* ---- triangles: the picture laid on a net of points (perspective, warp) ---- */
export function net(img, P, nx, ny, W, H) {                                          // P[(ny+1)*(nx+1)] = [x, y] in the result
  const out = new ImageData(W, H), { data: D, width: w, height: h } = img, E = out.data;
  const tri = (a, b, c) => { const [ax, ay, au, av] = a, [bx, by, bu, bv] = b, [qx, qy, cu, cv] = c, d = (bx - ax) * (qy - ay) - (qx - ax) * (by - ay); if (Math.abs(d) < 1e-9) return; const y0 = Math.max(0, Math.ceil(Math.min(ay, by, qy) - 0.5)), y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, qy) + 0.5)), x0 = Math.max(0, Math.ceil(Math.min(ax, bx, qx) - 0.5)), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, qx) + 0.5)); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const X = x + 0.5 - ax, Y = y + 0.5 - ay, s = (X * (qy - ay) - (qx - ax) * Y) / d, t = ((bx - ax) * Y - X * (by - ay)) / d; if (s < -1e-3 || t < -1e-3 || s + t > 1.001) continue; take(D, w, h, au + (bu - au) * s + (cu - au) * t - 0.5, av + (bv - av) * s + (cv - av) * t - 0.5, E, (y * W + x) * 4); } };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = (a, b) => { const p = P[b * (nx + 1) + a]; return [p[0], p[1], a / nx * w, b / ny * h]; }, a = v(i, j), b = v(i + 1, j), c = v(i + 1, j + 1), d = v(i, j + 1); tri(a, b, c); tri(a, c, d); } return out;
}
const edged = c => { const o = canvas(c.width + 2, c.height + 2); cx(o).drawImage(c, 1, 1); return cx(o).getImageData(0, 0, o.width, o.height); };
/* perspective, pixel by pixel */
export function lay(c, m, x0, y0, W, H, k) { const w = c.width, h = c.height, S = edged(c), out = new ImageData(W, H), i = inv(m), E = out.data; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = (x + 0.5) / k + x0, Y = (y + 0.5) / k + y0, q = i[6] * X + i[7] * Y + i[8], u = (i[0] * X + i[1] * Y + i[2]) / q, v = (i[3] * X + i[4] * Y + i[5]) / q; if (u < -1 || v < -1 || u > w + 1 || v > h + 1) continue; take(S.data, S.width, S.height, u + 0.5, v + 0.5, E, (y * W + x) * 4); } return out; }

/* ---- warp: shapes for text and pictures ---- */
export const WARPS = { arc: "Arc", arch: "Arch", rise: "Rise", flag: "Flag", wave: "Wave", bulge: "Bulge", squeeze: "Squeeze", fish: "Fish", shellLow: "Shell, below", shellUp: "Shell, above", circle: "Circle" };
export function warpAt(kind, b, w, h) {
  const S = Math.sin, P = Math.PI; return (u, v) => { const x = (u - 0.5) * w, y = (v - 0.5) * h; switch (kind) {
    case "arc": case "circle": { const a = (kind === "circle" ? 1.96 * P : P) * b; if (Math.abs(a) < 0.01) return [x, y]; const R = w / a, t = (u - 0.5) * a, r = R - y; return [r * S(t), R - r * Math.cos(t)]; }
    case "arch": return [x, y - S(P * u) * b * w * 0.35 * 0.8]; case "rise": return [x, y - (u - 0.5 + S(2 * P * (u - 0.5)) / 9) * b * w * 0.5];
    case "flag": return [x, y + S(2 * P * u) * b * h * 0.6]; case "wave": return [x + S(2 * P * v) * b * h * 0.25, y + S(2 * P * u + v * 2) * b * h * 0.45];
    case "bulge": return [x, y * (1 + S(P * u) * b)]; case "squeeze": return [x, y * (1 - S(P * u) * b * 0.8)]; case "fish": return [x, y * (1 + S(2 * P * u) * b * 0.8)];
    case "shellLow": return [x * (1 + v * b * 0.6), y + v * S(P * u) * b * h * 0.6]; case "shellUp": return [x * (1 + (1 - v) * b * 0.6), y - (1 - v) * S(P * u) * b * h * 0.6]; } return [x, y]; };
}
const B3 = t => [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
export const mesh0 = (w, h) => { const o = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) o.push([i / 3 * w, j / 3 * h]); return o; };
export const meshAt = (M, u, v) => { const a = B3(u), b = B3(v), o = [0, 0]; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const w = a[i] * b[j]; o[0] += M[j * 4 + i][0] * w; o[1] += M[j * 4 + i][1] * w; } return o; };

/* ---------------------------------------------------------------- text */
export const GENERIC = '"Segoe UI",Arial,"Noto Sans Arabic",sans-serif';
export const fontOf = (l, z = l.size) => `${l.italic ? "italic " : ""}${l.weight || 400} ${z}px "${String(l.font).replace(/"/g, "")}",${GENERIC}`;
const pen = cx(canvas(1, 1));
export function setText(l) {                                                           // lines with their places, in the text's own space
  const x = pen; x.font = fontOf(l); const rtl = /[\u0590-\u08FF\uFB1D-\uFEFC]/.test(l.text), track = rtl ? 0 : (l.track || 0) / 1000 * l.size; x.letterSpacing = track + "px"; const T = l.caps ? l.text.toLocaleUpperCase() : l.text, W = t => x.measureText(t).width, rows = [];
  for (const p of T.split("\n")) { if (!l.boxw) { rows.push([p, true]); continue; } let r = ""; for (const w of p.split(/(?<=\s)/)) { if (r && W((r + w).trimEnd()) > l.boxw) { rows.push([r.trimEnd(), false]); r = ""; } r += w; while (W(r.trimEnd()) > l.boxw && [...r].length > 1) { let a = [...r], k = a.length - 1; while (k > 1 && W(a.slice(0, k).join("")) > l.boxw) k--; rows.push([a.slice(0, k).join(""), false]); r = a.slice(k).join(""); } } rows.push([r.trimEnd(), true]); }
  const m = x.measureText("Hg"), up = m.fontBoundingBoxAscent || l.size * 0.9, dn = m.fontBoundingBoxDescent || l.size * 0.25, step = l.size * (l.lead || 1.2), w = l.boxw || Math.max(1, ...rows.map(r => W(r[0]) - track)), h = up + dn + step * (rows.length - 1);
  return { rows: rows.map(([t, end], i) => { const q = W(t) - (t ? track : 0), a = l.align || (rtl ? "right" : "left"); return { t, w: q, end, x: a === "center" ? (w - q) / 2 : a === "right" ? w - q : 0, y: up + i * step }; }), w, h, up, dn, step, rtl, track };
}
export function drawText(x, l, S = setText(l)) {
  x.font = fontOf(l); x.letterSpacing = S.track + "px"; x.textBaseline = "alphabetic"; x.textAlign = "left"; x.direction = S.rtl ? "rtl" : "ltr"; x.fillStyle = inkOf(x, l.fill, S.w, S.h); x.lineJoin = "round"; const st = l.stroke;
  for (const r of S.rows) { const just = l.align === "justify" && !r.end && r.t.includes(" "), px = S.rtl ? r.x : r.x; const put = f => { if (just) { x.wordSpacing = (S.w - r.w) / (r.t.split(" ").length - 1) + "px"; f(r.t, 0, r.y); x.wordSpacing = "0px"; } else if (S.rtl) { x.textAlign = "right"; f(r.t, px + r.w, r.y); x.textAlign = "left"; } else f(r.t, px, r.y); }; if (st && st.w > 0) { x.strokeStyle = st.c; x.lineWidth = st.w * 2; put((...a) => x.strokeText(...a)); } if (l.fill && l.fill.t !== "none") put((...a) => x.fillText(...a)); const th = Math.max(1, l.size / 16); if (l.under) x.fillRect(px, r.y + th * 1.6, just ? S.w : r.w, th); if (l.strike) x.fillRect(px, r.y - l.size * 0.28, just ? S.w : r.w, th); }
  x.letterSpacing = "0px"; x.direction = "ltr";
}
/* a colour or a gradient over a box */
export function inkOf(x, f, w, h, ox = 0, oy = 0) {
  if (!f || f.t === "none") return "transparent"; if (f.t === "solid" || !f.stops) return f.c || "#000"; const a = (f.a || 0) * Math.PI / 180, mx = ox + w / 2 + (f.dx || 0) * w, my = oy + h / 2 + (f.dy || 0) * h, z = (f.z || 100) / 100, L = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2 * z; let g;
  if (f.p) { const [x0, y0, x1, y1] = [ox + f.p[0] * w, oy + f.p[1] * h, ox + f.p[2] * w, oy + f.p[3] * h]; g = f.kind === "radial" ? x.createRadialGradient(x0, y0, 0, x0, y0, Math.max(0.5, Math.hypot(x1 - x0, y1 - y0))) : f.kind === "cone" ? x.createConicGradient(Math.atan2(y1 - y0, x1 - x0), x0, y0) : f.kind === "mirror" ? x.createLinearGradient(2 * x0 - x1, 2 * y0 - y1, x1, y1) : x.createLinearGradient(x0, y0, x1, y1); }
  else g = f.kind === "radial" ? x.createRadialGradient(mx, my, 0, mx, my, Math.max(0.5, Math.hypot(w, h) / 2 * z)) : f.kind === "cone" ? x.createConicGradient(a, mx, my) : x.createLinearGradient(mx - Math.cos(a) * L, my + Math.sin(a) * L, mx + Math.cos(a) * L, my - Math.sin(a) * L);
  const S = [...f.stops].sort((p, q) => p[0] - q[0]).map(s => f.back ? [1 - s[0], s[1], s[2]] : s), put = (t, s) => { const [r, q, b] = hex(s[1]); g.addColorStop(clamp(t), `rgba(${r},${q},${b},${s[2] ?? 1})`); };
  if (f.kind === "mirror") for (const s of S) { put(0.5 + s[0] / 2, s); put(0.5 - s[0] / 2, s); } else for (const s of S) put(s[0], s); return g;
}

/* ---------------------------------------------------------------- shapes */
export const SHAPES = { rect: "Rectangle", ellipse: "Ellipse", poly: "Polygon", star: "Star", line: "Line", arrow: "Arrow", heart: "Heart", bubble: "Speech bubble", path: "Path" };
export function pathOf(l) {                                                            // in the shape's own box 0…w, 0…h
  const p = new Path2D(), w = l.w, h = l.h, m = Math.min(Math.abs(w), Math.abs(h));
  if (l.kind === "rect") { const r = clamp(l.r || 0, 0, m / 2); if (r) p.roundRect(0, 0, w, h, r); else p.rect(0, 0, w, h); }
  else if (l.kind === "ellipse") p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (l.kind === "poly" || l.kind === "star") { const c = Math.max(3, l.n || 5), star = l.kind === "star", N = star ? c * 2 : c; for (let i = 0; i < N; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / N, r = star && i % 2 ? (l.in ?? 50) / 100 : 1, x = w / 2 + Math.cos(a) * r * w / 2, y = h / 2 + Math.sin(a) * r * h / 2; i ? p.lineTo(x, y) : p.moveTo(x, y); } p.closePath(); }
  else if (l.kind === "line") { p.moveTo(0, h / 2); p.lineTo(w, h / 2); }
  else if (l.kind === "arrow") { const t = h * 0.3, k = Math.min(w * 0.6, h * 0.9); p.moveTo(0, h / 2 - t / 2); p.lineTo(w - k, h / 2 - t / 2); p.lineTo(w - k, 0); p.lineTo(w, h / 2); p.lineTo(w - k, h); p.lineTo(w - k, h / 2 + t / 2); p.lineTo(0, h / 2 + t / 2); p.closePath(); }
  else if (l.kind === "heart") { p.moveTo(w / 2, h); p.bezierCurveTo(-w * 0.35, h * 0.5, w * 0.12, -h * 0.28, w / 2, h * 0.24); p.bezierCurveTo(w * 0.88, -h * 0.28, w * 1.35, h * 0.5, w / 2, h); p.closePath(); }
  else if (l.kind === "bubble") { const b = h * 0.78, r = Math.min(w, b) * 0.22; p.moveTo(r, 0); p.lineTo(w - r, 0); p.arcTo(w, 0, w, r, r); p.lineTo(w, b - r); p.arcTo(w, b, w - r, b, r); p.lineTo(w * 0.42, b); p.lineTo(w * 0.2, h); p.lineTo(w * 0.24, b); p.lineTo(r, b); p.arcTo(0, b, 0, b - r, r); p.lineTo(0, r); p.arcTo(0, 0, r, 0, r); p.closePath(); }
  else for (const s of l.path || []) { const P = s.pts; if (!P.length) continue; p.moveTo(P[0].x, P[0].y); for (let i = 1; i <= P.length - (s.closed ? 0 : 1); i++) { const a = P[i - 1], b = P[i % P.length]; if (a.ox === undefined && b.ix === undefined) p.lineTo(b.x, b.y); else p.bezierCurveTo(a.ox ?? a.x, a.oy ?? a.y, b.ix ?? b.x, b.iy ?? b.y, b.x, b.y); } if (s.closed) p.closePath(); }
  return p;
}
export const pathD = l => { const f = v => +v.toFixed(2); return (l.path || []).map(s => { const P = s.pts; if (!P.length) return ""; let d = `M${f(P[0].x)} ${f(P[0].y)}`; for (let i = 1; i <= P.length - (s.closed ? 0 : 1); i++) { const a = P[i - 1], b = P[i % P.length]; d += a.ox === undefined && b.ix === undefined ? `L${f(b.x)} ${f(b.y)}` : `C${f(a.ox ?? a.x)} ${f(a.oy ?? a.y)} ${f(b.ix ?? b.x)} ${f(b.iy ?? b.y)} ${f(b.x)} ${f(b.y)}`; } return d + (s.closed ? "Z" : ""); }).join(""); };
const DASH = { line: [], dash: [3, 2], dot: [0.01, 2] };
export function drawShape(x, l) { const p = pathOf(l), st = l.stroke; if (l.fill && l.fill.t !== "none" && l.kind !== "line") { x.fillStyle = inkOf(x, l.fill, l.w, l.h); x.fill(p, l.rule || "nonzero"); } if (st && st.w > 0 && st.c) { x.strokeStyle = st.c; x.lineWidth = st.w; x.lineCap = st.dash === "dot" ? "round" : st.cap || "butt"; x.lineJoin = st.join || "miter"; x.setLineDash((DASH[st.dash] || []).map(v => v * st.w)); x.stroke(p); x.setLineDash([]); } }

/* ---------------------------------------------------------------- blend modes */
export const BLEND = [["normal", "Normal"], ["dissolve", "Dissolve"], 0, ["darken", "Darken"], ["multiply", "Multiply"], ["color-burn", "Colour burn"], ["linear-burn", "Linear burn"], ["darker", "Darker colour"], 0, ["lighten", "Lighten"], ["screen", "Screen"], ["color-dodge", "Colour dodge"], ["linear-dodge", "Linear dodge (add)"], ["lighter-colour", "Lighter colour"], 0, ["overlay", "Overlay"], ["soft-light", "Soft light"], ["hard-light", "Hard light"], ["vivid-light", "Vivid light"], ["linear-light", "Linear light"], ["pin-light", "Pin light"], ["hard-mix", "Hard mix"], 0, ["difference", "Difference"], ["exclusion", "Exclusion"], ["subtract", "Subtract"], ["divide", "Divide"], 0, ["hue", "Hue"], ["saturation", "Saturation"], ["color", "Colour"], ["luminosity", "Light"]];
const burn = (b, s) => b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s), dodge = (b, s) => b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s));
const OWN = { "linear-burn": (b, s) => Math.max(0, b + s - 1), "linear-dodge": (b, s) => Math.min(1, b + s), "vivid-light": (b, s) => s <= 0.5 ? burn(b, 2 * s) : dodge(b, 2 * s - 1), "linear-light": (b, s) => clamp(b + 2 * s - 1), "pin-light": (b, s) => s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1), "hard-mix": (b, s) => b + s >= 1 ? 1 : 0, subtract: (b, s) => Math.max(0, b - s), divide: (b, s) => s <= 0 ? 1 : Math.min(1, b / s) };
/* what the browser cannot do itself, done by hand (the standard formula for see-through colours) */
export function mix(D, S, mode, op = 1) {
  const f = OWN[mode]; for (let i = 0; i < D.length; i += 4) { let sa = S[i + 3] / 255 * op; if (!sa) continue; if (mode === "dissolve") { const p = i >> 2, h = Math.imul(p ^ p >>> 15, 0x2C1B3C6D) >>> 0; if ((Math.imul(h ^ h >>> 12, 0x297A2D39) >>> 0) / 4294967296 >= sa) continue; sa = 1; } const ba = D[i + 3] / 255, a = sa + ba * (1 - sa); let swap = 1; if (mode === "darker" || mode === "lighter-colour") { const ls = lum(S[i], S[i + 1], S[i + 2]), lb = lum(D[i], D[i + 1], D[i + 2]); swap = (mode === "darker" ? ls < lb : ls > lb) ? 1 : 0; }
    for (let c = 0; c < 3; c++) { const b = D[i + c] / 255, s = S[i + c] / 255, m = f ? f(b, s) : swap ? s : b, v = (1 - ba) * s + ba * m; D[i + c] = 255 * (sa * v + (1 - sa) * ba * b) / a; } D[i + 3] = a * 255; } return D;
}
const native = m => !OWN[m] && !["dissolve", "darker", "lighter-colour"].includes(m);
function stamp(x, c, mode, op) {                                                        // the canvas c, as large as x, laid on x
  if (native(mode)) { x.globalAlpha = op; x.globalCompositeOperation = mode === "normal" ? "source-over" : mode; x.drawImage(c, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; return; }
  const W = x.canvas.width, H = x.canvas.height, d = x.getImageData(0, 0, W, H); mix(d.data, cx(c).getImageData(0, 0, W, H).data, mode, op); x.putImageData(d, 0, 0);
}

/* ---------------------------------------------------------------- layer styles */
export const STYLE = {
  shadow: { name: "Drop shadow", def: { c: "#000000", op: 45, a: 120, d: 8, r: 12, s: 0, blend: "multiply" } }, glow: { name: "Outer glow", def: { c: "#FFE79A", op: 75, r: 18, s: 10, blend: "screen" } },
  inner: { name: "Inner shadow", def: { c: "#000000", op: 50, a: 120, d: 5, r: 8, blend: "multiply" } }, shine: { name: "Inner glow", def: { c: "#FFFFFF", op: 60, r: 12, blend: "screen" } },
  bevel: { name: "Bevel", def: { r: 7, k: 100, soft: 2, a: 120, hi: "#FFFFFF", ho: 70, lo: "#000000", lp: 55, down: false } }, colour: { name: "Colour over it", def: { c: "#3D6BFF", op: 100, blend: "normal" } },
  grad: { name: "Gradient over it", def: { f: { t: "grad", kind: "linear", a: 90, stops: [[0, "#2F5BD8"], [1, "#9B5DE5"]] }, op: 100, blend: "normal" } }, line: { name: "Stroke", def: { c: "#FFFFFF", w: 6, where: "out", op: 100, f: null } },
};
const shift = (s, k) => [Math.cos(s.a * Math.PI / 180) * -s.d * k, Math.sin(s.a * Math.PI / 180) * s.d * k];
const tinted = (c, col) => { const x = cx(c); x.globalCompositeOperation = "source-in"; x.fillStyle = col; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = "source-over"; return c; };
const spread = c => { const m = c.width * c.height, x = cx(c), d = x.getImageData(0, 0, c.width, c.height); return (f) => { for (let i = 3; i < m * 4; i += 4) d.data[i] = f(d.data[i]); x.putImageData(d, 0, 0); return c; }; };
export const styleRoom = (fx, k = 1) => { let r = 0; for (const [n, s] of Object.entries(fx || {})) if (s && s.on !== false) r = Math.max(r, n === "shadow" ? s.d + s.r * 2 : n === "glow" ? s.r * 2 : n === "line" ? (s.where === "in" ? 0 : s.w) + 1 : 0); return Math.ceil(r * k) + (r ? 2 : 0); };
/* c: the finished layer (already masked). Gives the pieces to lay down, from below. */
export function dress(c, fx, fillop, k, split = false) {                                 // split: what lies over the layer comes by itself, so that clipped layers fit in between
  const R = styleRoom(fx, k), W = c.width + 2 * R, H = c.height + 2 * R, on = n => fx[n] && fx[n].on !== false ? fx[n] : null, A = canvas(W, H); cx(A).drawImage(c, R, R); const out = [], sh = on("shadow"), gl = on("glow"), blurred = (r, dx, dy, s = 0) => { const b = canvas(W, H), x = cx(b); x.filter = r * k > 0.3 ? `blur(${r * k / 2}px)` : "none"; x.drawImage(A, dx, dy); x.filter = "none"; return s ? spread(b)(v => Math.min(255, v * (1 + s / 8))) : b; };
  const hole = b => { if (fillop < 100) { const x = cx(b); x.globalCompositeOperation = "destination-out"; x.drawImage(A, 0, 0); x.globalCompositeOperation = "source-over"; } return b; };
  if (sh) out.push({ c: hole(tinted(blurred(sh.r, ...shift(sh, k), sh.s), sh.c)), blend: sh.blend, op: sh.op / 100 }); if (gl) out.push({ c: hole(tinted(blurred(gl.r, 0, 0, gl.s), gl.c)), blend: gl.blend, op: gl.op / 100 });
  const body = canvas(W, H), main = split ? canvas(W, H) : body; { const y = cx(body); y.globalAlpha = fillop / 100; y.drawImage(A, 0, 0); y.globalAlpha = 1; } const x = cx(main);
  const inside = (t, blend, op) => { const y = cx(t); y.globalCompositeOperation = "destination-in"; y.drawImage(A, 0, 0); y.globalCompositeOperation = "source-over"; stamp(x, t, blend || "normal", op / 100); };
  const g = on("grad"), co = on("colour"); if (g) { const t = canvas(W, H), y = cx(t); y.fillStyle = inkOf(y, g.f, c.width, c.height, R, R); y.fillRect(R, R, c.width, c.height); inside(t, g.blend, g.op); } if (co) { const t = canvas(W, H), y = cx(t); y.fillStyle = co.c; y.fillRect(0, 0, W, H); inside(t, co.blend, co.op); }
  const hollow = (r, dx, dy) => { const t = canvas(W, H), y = cx(t); y.fillStyle = "#000"; y.fillRect(0, 0, W, H); y.globalCompositeOperation = "destination-out"; y.drawImage(blurred(r, dx, dy), 0, 0); y.globalCompositeOperation = "source-over"; return t; };
  const si = on("shine"), ins = on("inner"); if (si) inside(tinted(hollow(si.r, 0, 0), si.c), si.blend, si.op); if (ins) inside(tinted(hollow(ins.r, ...shift(ins, k)), ins.c), ins.blend, ins.op);
  const alpha = () => { const d = cx(A).getImageData(0, 0, W, H).data, m = new Uint8Array(W * H); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3]; return m; };
  const be = on("bevel"); if (be) {
    const m = alpha(), r = Math.max(1, be.r * k); let h = new Float32Array(W * H); for (let i = 0; i < h.length; i++) h[i] = m[i] / 255; h = blurPlane(h, W, H, r / 2.2); if (be.soft) h = blurPlane(h, W, H, Math.max(0.3, be.soft * k / 1.5)); const t = canvas(W, H), y = cx(t), d = y.createImageData(W, H), a = be.a * Math.PI / 180, lx = Math.cos(a), ly = -Math.sin(a), s = (be.down ? -1 : 1) * be.k / 100 * r * 1.5, hi = hex(be.hi), lo = hex(be.lo);
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (!m[q]) continue; const gx = (h[q + 1] - h[q - 1]) / 2, gy = (h[q + W] - h[q - W]) / 2, v = clamp(-(gx * lx + gy * ly) * s * 1.4, -1, 1), z = v > 0 ? hi : lo; d.data[q * 4] = z[0]; d.data[q * 4 + 1] = z[1]; d.data[q * 4 + 2] = z[2]; d.data[q * 4 + 3] = Math.abs(v) * 255 * (v > 0 ? be.ho : be.lp) / 100; } y.putImageData(d, 0, 0); inside(t, "normal", 100);
  }
  const ln = on("line"); if (ln && ln.w > 0) {
    const m = alpha(), w = ln.w * k, a = ln.where === "in" ? m : grow(m, W, H, ln.where === "mid" ? w / 2 : w), b = ln.where === "out" ? m : grow(m, W, H, ln.where === "mid" ? -w / 2 : -w), t = canvas(W, H), y = cx(t), d = y.createImageData(W, H); for (let i = 0; i < a.length; i++) d.data[i * 4 + 3] = Math.max(0, a[i] - b[i]); y.putImageData(d, 0, 0);
    y.globalCompositeOperation = "source-in"; y.fillStyle = ln.f ? inkOf(y, ln.f, W, H) : ln.c; y.fillRect(0, 0, W, H); y.globalCompositeOperation = "source-over"; x.globalCompositeOperation = ln.where === "out" ? "destination-over" : "source-over"; x.globalAlpha = ln.op / 100; x.drawImage(t, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over";
  }
  out.push({ c: body, main: true }); if (split) out.push({ c: main, over: true }); return { list: out, room: R };
}

/* ---------------------------------------------------------------- layers */
export const TYPES = { pixel: "Pixels", smart: "Placed picture", text: "Text", shape: "Shape", fill: "Fill", adjust: "Adjustment", group: "Group" };
export const layer = (type, name, more = {}) => ({ id: uid(), type, name, on: true, op: 100, fillop: 100, blend: "normal", clip: false, lock: {}, mask: null, fx: {}, filters: [], ...more });
export const walk = function* (L, up = null) { for (const l of L) { yield [l, L, up]; if (l.kids) yield* walk(l.kids, l); } };
export const copyTree = v => v instanceof Bitmap ? v : Array.isArray(v) ? v.map(copyTree) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copyTree(x)])) : v;
export const fxOn = l => Object.values(l.fx || {}).some(s => s && s.on !== false);
export const live = l => (l.filters || []).filter(f => f.on !== false);
/* natural size of what can be turned and stretched */
export const natural = l => { if (l.type === "smart") return [l.src.w, l.src.h]; if (l.type === "shape") return [l.w, l.h]; if (l.type === "text") { const S = setText(l); return [S.w, S.h]; } return null; };
export function boundsOf(l, doc) {                                                     // where the layer is, without styles
  if (l.type === "pixel") return [l.x, l.y, l.x + l.bmp.w, l.y + l.bmp.h]; if (l.type === "group") { let b = null; for (const k of l.kids) if (k.on && k.type !== "adjust" && k.type !== "fill") { const q = boundsOf(k, doc); if (q) b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q; } return b; } const s = natural(l); if (!s) return [0, 0, doc.w, doc.h];
  let e = l.type === "shape" ? (l.stroke?.w || 0) / 2 * (l.kind === "line" ? 1 : 1.5) + (l.kind === "path" ? 0 : 0) : l.type === "text" ? l.size * 0.35 + (l.stroke?.w || 0) : 0, box = [-e, -e, s[0] + e, s[1] + e];
  if (l.kind === "path") { let X = [], Y = []; for (const p of l.path) for (const q of p.pts) { X.push(q.x, q.ix ?? q.x, q.ox ?? q.x); Y.push(q.y, q.iy ?? q.y, q.oy ?? q.y); } box = [Math.min(0, ...X) - e, Math.min(0, ...Y) - e, Math.max(s[0], ...X) + e, Math.max(s[1], ...Y) + e]; }
  const pts = []; if (l.warp?.kind) { const f = warpAt(l.warp.kind, l.warp.b / 100, box[2] - box[0], box[3] - box[1]), mx = (box[0] + box[2]) / 2, my = (box[1] + box[3]) / 2; for (let j = 0; j <= 12; j++) for (let i = 0; i <= 12; i++) { const p = f(i / 12, j / 12); pts.push(...at(l.m, p[0] + mx, p[1] + my)); } } else if (l.mesh) for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) pts.push(...at(l.m, ...meshAt(l.mesh, i / 8, j / 8))); else pts.push(...at(l.m, box[0], box[1]), ...at(l.m, box[2], box[1]), ...at(l.m, box[2], box[3]), ...at(l.m, box[0], box[3])); return around(pts);
}

/* ---------------------------------------------------------------- the picture of one layer, kept until it changes */
const kept = new Map(); let ask = null, told = () => {}; export const wire = (run, done) => { ask = run; told = done; };
export const forget = id => { if (id) kept.delete(id); else kept.clear(); };
const slot = (l, k) => { let s = kept.get(l.id); if (!s) kept.set(l.id, s = new Map()); let e = s.get(k); if (!e) s.set(k, e = {}); return e; };
const sigOf = l => l.type === "pixel" ? l.bmp.id + ":" + l.bmp.rev : JSON.stringify([l.type, l.src?.id, l.src?.rev, l.m && l.m.map((v, i) => i === 2 || i === 5 ? 0 : v), l.warp, l.mesh, l.text, l.font, l.size, l.weight, l.italic, l.fill, l.stroke, l.align, l.lead, l.track, l.under, l.strike, l.caps, l.boxw, l.kind, l.w, l.h, l.r, l.n, l.in, l.path, l.rule, l.f, fontsRev]);
let fontsRev = 0; export const fontsChanged = () => { fontsRev++; kept.clear(); };

/* c drawn at x, y (document pixels), k canvas pixels for each of them */
function plain(l, k, doc) {
  if (l.type === "pixel") { const v = Math.round(-Math.log2(k)); return { c: l.bmp.mip(v), x: l.x, y: l.y, k: l.bmp.w ? 1 / 2 ** v : 1, w: l.bmp.w, h: l.bmp.h }; }
  if (l.type === "fill") { const c = canvas(doc.w * k, doc.h * k), x = cx(c); x.fillStyle = inkOf(x, l.f, c.width, c.height); x.fillRect(0, 0, c.width, c.height); return { c, x: 0, y: 0, k, w: doc.w, h: doc.h }; }
  let b = boundsOf(l, doc); b = [Math.floor(b[0] - 1), Math.floor(b[1] - 1), Math.ceil(b[2] + 1), Math.ceil(b[3] + 1)]; const W = Math.max(1, Math.min(16000, Math.ceil((b[2] - b[0]) * k))), H = Math.max(1, Math.min(16000, Math.ceil((b[3] - b[1]) * k))), o = { x: b[0], y: b[1], k, w: W / k, h: H / k }, own = (z, e) => { const [w, h] = natural(l), c = canvas((w + 2 * e) * z, (h + 2 * e) * z), x = cx(c); x.setTransform(z, 0, 0, z, e * z, e * z); if (l.type === "text") drawText(x, l); else if (l.type === "shape") drawShape(x, l); else { x.imageSmoothingQuality = "high"; x.drawImage(l.src.mip(clamp(Math.floor(-Math.log2(z)), 0, 8)), 0, 0, w, h); } return c; };
  const bent = l.warp?.kind || l.mesh;
  if (flat(l.m) && !bent) { const c = canvas(W, H), x = cx(c); x.setTransform(...css(l.m, k, b[0], b[1])); if (l.type === "smart") { const z = size(l.m) * k, v = clamp(Math.floor(-Math.log2(z) + 0.05), 0, 10); x.imageSmoothingQuality = "high"; x.drawImage(l.src.mip(v), 0, 0, l.src.w, l.src.h); } else if (l.type === "text") drawText(x, l); else drawShape(x, l); return { ...o, c }; }
  const [w, h] = natural(l), q = corners(l.m, w, h), far = Math.max(Math.hypot(q[2] - q[0], q[3] - q[1]) / w, Math.hypot(q[4] - q[6], q[5] - q[7]) / w, Math.hypot(q[6] - q[0], q[7] - q[1]) / h), z = clamp(far * k, 0.02, l.type === "smart" ? 1 : 4), e = l.type === "smart" ? 0 : l.type === "text" ? l.size * 0.35 + (l.stroke?.w || 0) : (l.stroke?.w || 0) * 0.75, s = own(z, e), c = canvas(W, H);
  if (!bent) { cx(c).putImageData(lay(s, mul(l.m, [1 / z, 0, -e, 0, 1 / z, -e, 0, 0, 1]), b[0], b[1], W, H, k), 0, 0); return { ...o, c }; }
  const N = 28, P = [], f = l.warp?.kind ? warpAt(l.warp.kind, l.warp.b / 100, w + 2 * e, h + 2 * e) : null; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { let p; if (f) { p = f(i / N, j / N); p = [p[0] + w / 2, p[1] + h / 2]; } else p = meshAt(l.mesh, i / N, j / N); p = at(l.m, p[0], p[1]); P.push([(p[0] - b[0]) * k, (p[1] - b[1]) * k]); } cx(c).putImageData(net(cx(s).getImageData(0, 0, s.width, s.height), P, N, N, W, H), 0, 0); return { ...o, c };
}
/* the layer fills the whole paper: then a blur must not make its border see-through */
export const covers = (l, doc) => l.type === "fill" || (l.type === "pixel" && l.x <= 0 && l.y <= 0 && l.x + l.bmp.w >= doc.w && l.y + l.bmp.h >= doc.h && [[0, 0], [doc.w - 1, 0], [0, doc.h - 1], [doc.w - 1, doc.h - 1]].every(([x, y]) => l.bmp.x.getImageData(x - l.x, y - l.y, 1, 1).data[3] > 250));
export function raster(l, k, doc, wait) {
  const e = slot(l, k), sig = sigOf(l) + (l.type === "fill" ? doc.w + "x" + doc.h : ""); let r;
  if (l.type === "pixel") r = plain(l, k, doc); else { if (e.sig !== sig) { e.sig = sig; e.r = plain(l, k, doc); e.mx = l.m?.[2] || 0; e.my = l.m?.[5] || 0; } const dx = (l.m?.[2] || 0) - (e.mx || 0), dy = (l.m?.[5] || 0) - (e.my || 0); r = dx || dy ? { ...e.r, x: e.r.x + dx, y: e.r.y + dy } : e.r; }
  const F = live(l); if (!F.length || !ask) return r;
  const fm = l.fmask && l.fmask.on !== false ? l.fmask : null, fs = sig + JSON.stringify(F) + k + (fm ? [fm.bmp.id, fm.bmp.rev, fm.x - (l.x || 0), fm.y - (l.y || 0)].join() : ""); if (e.fsig === fs && e.fr) return { ...e.fr, x: r.x - e.fr.pad / r.k, y: r.y - e.fr.pad / r.k };
  if (!e.busy) { e.busy = true; const d = cx(r.c).getImageData(0, 0, r.c.width, r.c.height), p = ask({ img: { data: d.data, width: d.width, height: d.height }, list: F.map(f => ({ kind: f.kind, p: f.p, op: f.op })), k: r.k, room: !covers(l, doc) }).then(o => { const c = canvas(o.img.width, o.img.height); cx(c).putImageData(new ImageData(o.img.data, o.img.width, o.img.height), 0, 0); if (fm) { const z = r.k, y = cx(c), m = maskArea(fm, { x: r.x - o.pad / z, y: r.y - o.pad / z, w: c.width / z, h: c.height / z }, z); y.globalCompositeOperation = "destination-in"; y.drawImage(m, 0, 0); back(m); const u = canvas(c.width, c.height), q = cx(u), n = maskArea({ ...fm, out: fm.out }, { x: r.x - o.pad / z, y: r.y - o.pad / z, w: c.width / z, h: c.height / z }, z); q.drawImage(r.c, o.pad, o.pad); q.globalCompositeOperation = "destination-out"; q.drawImage(n, 0, 0); back(n); y.globalCompositeOperation = "lighter"; y.drawImage(u, 0, 0); y.globalCompositeOperation = "source-over"; } e.fsig = fs; e.fr = { c, k: r.k, w: c.width / r.k, h: c.height / r.k, pad: o.pad }; }).catch(err => { e.fsig = fs; e.fr = { ...r, pad: 0 }; console.warn("filter:", err.message); }).finally(() => { e.busy = false; told(l); }); e.wait = p; } if (wait) wait.push(e.wait); return e.fr ? { ...e.fr, x: r.x - e.fr.pad / r.k, y: r.y - e.fr.pad / r.k } : r;
}

/* ---------------------------------------------------------------- putting all together */
const step = s => { let k = 1; while (k / 2 >= s * 0.999 && k > 1 / 256) k /= 2; return k; };
function maskArea(m, R, s) {                                                            // the mask of a layer for the area R
  const c = lend(R.w * s, R.h * s), x = cx(c), k = step(s), f = 1 - (m.density ?? 100) / 100; x.imageSmoothingQuality = "medium"; const X = (m.x - R.x) * s, Y = (m.y - R.y) * s; if (m.out ?? 0) { x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.clearRect(X, Y, m.bmp.w * s, m.bmp.h * s); } if (m.feather) x.filter = `blur(${m.feather * s / 2}px)`; x.drawImage(m.bmp.mip(Math.round(-Math.log2(k))), X, Y, m.bmp.w * s, m.bmp.h * s); x.filter = "none"; if (f > 0) { const d = x.getImageData(0, 0, c.width, c.height), D = d.data; for (let i = 3; i < D.length; i += 4) D[i] = 255 * f + D[i] * (1 - f); x.putImageData(d, 0, 0); } return c;
}
const put = (x, r, R, s) => { const X = (r.x - R.x) * s, Y = (r.y - R.y) * s, W = r.c.width / r.k * s, H = r.c.height / r.k * s; if (X >= x.canvas.width || Y >= x.canvas.height || X + W <= 0 || Y + H <= 0) return; x.imageSmoothingEnabled = s !== r.k; x.imageSmoothingQuality = "medium"; x.drawImage(r.c, X, Y, W, H); };
function alone(l, R, s, o, split = false) {                                             // the layer by itself on a clear canvas, with its mask; and what lies under it
  const c = lend(R.w * s, R.h * s), x = cx(c), under = []; let over = null;
  if (l.type === "group") { stack(x, l.kids, R, s, o); if (l.mask?.on !== false && l.mask) { const m = maskArea(l.mask, R, s); x.globalCompositeOperation = "destination-in"; x.drawImage(m, 0, 0); x.globalCompositeOperation = "source-over"; back(m); } }
  if (l.type !== "group" || fxOn(l)) {
    const k = step(s), r = l.type === "group" ? null : raster(l, k, o.doc, o.wait);
    if (fxOn(l)) {
      let e, z; const m = l.mask && l.mask.on !== false ? l.mask : null, room = styleRoom(l.fx);
      if (l.type === "group") { const b = boundsOf(l, o.doc) || [0, 0, 1, 1], G = { x: Math.floor(Math.max(b[0], -room)), y: Math.floor(Math.max(b[1], -room)), w: 0, h: 0 }; G.w = Math.max(1, Math.ceil(Math.min(b[2], o.doc.w + room)) - G.x); G.h = Math.max(1, Math.ceil(Math.min(b[3], o.doc.h + room)) - G.y); const t = alone({ ...l, fx: {}, on: true }, G, k, o); z = { c: t.c, x: G.x, y: G.y, k }; e = { d: dress(t.c, l.fx, l.fillop, k, split) }; x.clearRect(0, 0, c.width, c.height); }
      else { e = slot(l, k); const sg = [sigOf(l), JSON.stringify(live(l)), e.fsig, m ? [m.bmp.id, m.bmp.rev, m.x - l.x, m.y - l.y, r.x - m.x, r.y - m.y, m.feather, m.density, m.out].join() : "", JSON.stringify(l.fx), l.fillop, r.c.width, r.c.height, split].join("|"); z = r; if (e.dsig !== sg) { let q = r.c; if (m) { const M = maskArea(m, { x: r.x, y: r.y, w: r.c.width / r.k, h: r.c.height / r.k }, r.k), t = canvas(r.c.width, r.c.height), y = cx(t); y.drawImage(r.c, 0, 0); y.globalCompositeOperation = "destination-in"; y.drawImage(M, 0, 0); back(M); q = t; } e.d = dress(q, l.fx, l.fillop, r.k, split); e.dsig = sg; } }
      for (const p of e.d.list) { const q = { c: p.c, x: z.x - e.d.room / z.k, y: z.y - e.d.room / z.k, k: z.k }; if (p.main) put(x, q, R, s); else if (p.over) { over = lend(R.w * s, R.h * s); put(cx(over), q, R, s); } else { const t = lend(R.w * s, R.h * s); put(cx(t), q, R, s); under.push({ c: t, blend: p.blend, op: p.op }); } } if (l.type === "group") back(z.c); return { c, under, over };
    }
    if (r) put(x, r, R, s); if (l.fillop < 100) { x.globalCompositeOperation = "destination-in"; x.globalAlpha = l.fillop / 100; x.fillRect(0, 0, c.width, c.height); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; }
    if (l.mask && l.mask.on !== false && l.type !== "group") { const m = maskArea(l.mask, R, s); x.globalCompositeOperation = "destination-in"; x.drawImage(m, 0, 0); x.globalCompositeOperation = "source-over"; back(m); }
  }
  return { c, under };
}
function change(x, l, R, s) {                                                           // an adjustment changes what is already there
  const W = x.canvas.width, H = x.canvas.height, d = x.getImageData(0, 0, W, H), op = l.op / 100 * l.fillop / 100; let a = op; if (l.mask && l.mask.on !== false) { const m = maskArea(l.mask, R, s), q = cx(m).getImageData(0, 0, W, H).data; back(m); a = new Uint8ClampedArray(W * H); for (let i = 0; i < a.length; i++) a[i] = q[i * 4 + 3] * op; }
  if (l.blend === "normal") { adjust(d.data, l.adj.kind, l.adj.p, a); x.putImageData(d, 0, 0); return; }
  const t = lend(W, H), y = cx(t); adjust(d.data, l.adj.kind, l.adj.p, 1); if (typeof a !== "number") for (let i = 0; i < a.length; i++) d.data[i * 4 + 3] = d.data[i * 4 + 3] * a[i] / 255; y.putImageData(d, 0, 0); stamp(x, t, l.blend, typeof a === "number" ? a : 1); back(t);
}
/* L is written from the top layer down, as in the panel */
export function stack(x, L, R, s, o) {
  for (let i = L.length - 1; i >= 0; i--) {
    const l = L[i], up = []; while (i > 0 && L[i - 1].clip) up.push(L[--i]); if (!l.on || (o.skip && o.skip.has(l.id))) continue; if (o.only && !o.only(l)) continue; const seen = up.filter(u => u.on && !(o.skip && o.skip.has(u.id)));
    if (l.type === "adjust" && l.op) { change(x, l, R, s); continue; }
    if (l.type === "group" && !seen.length && l.blend === "normal" && l.op === 100 && !l.mask && !fxOn(l) && l.fillop === 100) { stack(x, l.kids, R, s, o); continue; }
    if (o.paint && o.paint.id === l.id) { const p = o.paint.draw(R, s); if (p) { lay2(x, p, l, seen, [], R, s, o); continue; } }
    /* the short way: nothing special about this layer */
    if (!seen.length && l.type !== "group" && !l.mask && !fxOn(l) && l.fillop === 100 && native(l.blend)) { x.globalAlpha = l.op / 100; x.globalCompositeOperation = l.blend === "normal" ? "source-over" : l.blend; put(x, raster(l, step(s), o.doc, o.wait), R, s); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; continue; }
    const q = alone(l, R, s, o, seen.length > 0); lay2(x, q.c, l, seen, q.under, R, s, o, q.over);
  }
}
function lay2(x, c, l, clipped, under, R, s, o, over) {
  if (clipped.length) { const own = lend(c.width, c.height); cx(own).drawImage(c, 0, 0); const y = cx(c); for (const u of clipped) { if (u.type === "adjust") { change(y, u, R, s); continue; } const q = alone(u, R, s, o); for (const p of [...q.under, { c: q.c, blend: u.blend, op: 1 }]) { const z = cx(p.c); z.globalCompositeOperation = "destination-in"; z.drawImage(own, 0, 0); z.globalCompositeOperation = "source-over"; stamp(y, p.c, p.blend, p.op * u.op / 100); back(p.c); } } y.globalCompositeOperation = "destination-in"; y.drawImage(own, 0, 0); y.globalCompositeOperation = "source-over"; back(own); }
  if (over) { cx(c).drawImage(over, 0, 0); back(over); }
  for (const u of under) { stamp(x, u.c, u.blend, u.op * l.op / 100); back(u.c); } stamp(x, c, l.blend, l.op / 100); back(c);
}
/* the area R of the document as a canvas; s: screen pixels for each document pixel */
export function compose(doc, R, s = 1, o = {}) { const c = o.into || canvas(R.w * s, R.h * s), x = cx(c); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); stack(x, o.layers || doc.layers, R, s, { doc, ...o }); return c; }
/* everything finished, filters too: for files */
export async function finish(doc, R = { x: 0, y: 0, w: doc.w, h: doc.h }, s = 1, o = {}) { for (let i = 0; i < 40; i++) { const wait = [], c = compose(doc, R, s, { ...o, wait }); if (!wait.length) return c; await Promise.all(wait); } return compose(doc, R, s, o); }

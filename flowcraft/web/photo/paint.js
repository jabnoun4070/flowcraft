/* Brushes. A stroke is first drawn by itself, then laid on the picture as it was before: so its opacity never adds up. */
import { Bitmap, canvas, cx, clamp, maskBitmap, compose } from "./core.js";
import { rng, blurPlane } from "./filters.js";
import { hex, rgbHsv, hsvRgb, lum } from "./adjust.js";
import { tone, heal } from "./retouch.js";

/* ---- tips, all made here ---- */
export const TIPS = [["round", "Round"], ["pencil", "Pencil (hard pixels)"], ["flat", "Flat"], ["chalk", "Chalk"], ["dry", "Dry brush"], ["sponge", "Sponge"], ["spray", "Spray"], ["drops", "Splatter"], ["grass", "Grass"], ["leaf", "Leaves"], ["star", "Stars"], ["bubble", "Bubbles"], ["cloud", "Smoke"], ["square", "Square"]];
export const PRESETS = [
  { name: "Soft", tip: "round", hard: 0, space: 8 }, { name: "Hard", tip: "round", hard: 100, space: 8 }, { name: "Medium", tip: "round", hard: 60, space: 8 }, { name: "Pencil", tip: "pencil", hard: 100, space: 12, size: 2 }, { name: "Ink pen", tip: "round", hard: 95, space: 5, press: true, size: 8 }, { name: "Calligraphy", tip: "round", hard: 95, space: 4, round: 22, angle: 40, size: 22 }, { name: "Marker", tip: "flat", hard: 100, space: 4, op: 55, size: 34 },
  { name: "Chalk", tip: "chalk", space: 10, jAngle: 100, size: 40 }, { name: "Dry brush", tip: "dry", space: 3, follow: true, size: 60 }, { name: "Watercolour", tip: "sponge", space: 12, flow: 14, jAngle: 100, size: 90 }, { name: "Spray", tip: "spray", space: 18, jAngle: 100, flow: 60, size: 80 }, { name: "Splatter", tip: "drops", space: 45, jAngle: 100, jSize: 60, scatter: 60, size: 70 }, { name: "Smoke", tip: "cloud", space: 14, flow: 8, jAngle: 100, jSize: 40, size: 160 },
  { name: "Grass", tip: "grass", space: 26, jSize: 45, jAngle: 6, jHue: 5, size: 70 }, { name: "Leaves", tip: "leaf", space: 60, jSize: 55, jAngle: 100, scatter: 130, jHue: 8, size: 42 }, { name: "Stars", tip: "star", space: 90, jSize: 80, jAngle: 100, scatter: 180, size: 26 }, { name: "Bubbles", tip: "bubble", space: 80, jSize: 80, scatter: 160, size: 40 },
];
export const BRUSH = { tip: "round", size: 40, hard: 70, op: 100, flow: 100, space: 10, round: 100, angle: 0, jSize: 0, jAngle: 0, jHue: 0, scatter: 0, press: true, follow: false, blend: "normal", steady: 0, mirror: "none" };
const made = new Map();
function tip(b, d) {                                                                     // a white-on-clear stamp of d pixels
  d = Math.max(1, d); const key = [b.tip, Math.round(d * 2), b.hard, b.round].join(); let t = made.get(key); if (t) return t; const n = Math.ceil(d) + 2, c = canvas(n, n), x = cx(c), R = d / 2, m = n / 2, r = rng(11); x.translate(m, m); if (b.tip !== "pencil") x.scale(1, clamp(b.round / 100, 0.03, 1)); x.fillStyle = "#000";
  const disc = (X, Y, q) => { x.beginPath(); x.arc(X, Y, Math.max(0.3, q), 0, 7); x.fill(); }, S = R / 50; switch (b.tip) {
    case "pencil": { x.setTransform(1, 0, 0, 1, 0, 0); const q = Math.max(1, Math.round(d)), i = x.createImageData(q, q); for (let y = 0; y < q; y++) for (let a = 0; a < q; a++) if (q < 3 || (a - (q - 1) / 2) ** 2 + (y - (q - 1) / 2) ** 2 <= (q / 2) ** 2) i.data[(y * q + a) * 4 + 3] = 255; c.width = c.height = q; x.putImageData(i, 0, 0); break; }
    case "round": { const h = clamp(b.hard / 100); if (d < 1.5) { x.globalAlpha = d / 1.5; disc(0, 0, 0.75); break; } if (h >= 0.99) disc(0, 0, R); else { const g = x.createRadialGradient(0, 0, 0, 0, 0, R); for (let i = 0; i <= 12; i++) { const t = i / 12, v = t <= h ? 1 : (1 + Math.cos(Math.PI * (t - h) / (1 - h))) / 2; g.addColorStop(t, `rgba(0,0,0,${v})`); } x.fillStyle = g; disc(0, 0, R); } break; }
    case "flat": x.fillRect(-R, -R * 0.35, 2 * R, R * 0.7); break; case "square": x.fillRect(-R * 0.86, -R * 0.86, R * 1.72, R * 1.72); break;
    case "chalk": for (let i = 0; i < 900; i++) { const a = r() * 6.3, q = Math.sqrt(r()) * R; x.globalAlpha = 0.3 + r() * 0.7; disc(Math.cos(a) * q, Math.sin(a) * q, (0.5 + r() * 2.2) * S); } break;
    case "dry": for (let i = 0; i < 46; i++) { x.globalAlpha = 0.25 + r() * 0.75; disc((r() * 2 - 1) * R * 0.25, (r() * 2 - 1) * R * 0.95, (0.8 + r() * 2.6) * S); } break;
    case "sponge": for (let i = 0; i < 170; i++) { const a = r() * 6.3, q = Math.sqrt(r()) * R * 0.86; x.globalAlpha = 0.15 + r() * 0.35; disc(Math.cos(a) * q, Math.sin(a) * q, (2 + r() * 8) * S); } break;
    case "spray": for (let i = 0; i < 420; i++) { const a = r() * 6.3, q = r() * R; x.globalAlpha = 0.4 + r() * 0.6; disc(Math.cos(a) * q, Math.sin(a) * q, (0.4 + r() * 0.8) * S); } break;
    case "drops": for (let i = 0; i < 26; i++) { const a = r() * 6.3, q = r() * r() * R * 0.92; disc(Math.cos(a) * q, Math.sin(a) * q, (1 + r() * r() * 13) * S * (1 - q / R * 0.6)); } break;
    case "grass": x.lineCap = "round"; for (let i = 0; i < 9; i++) { const a = (i - 4) * 9 * S + r() * 5 * S, l = (0.6 + r() * 0.4) * R * 1.7, k = (i - 4) * 5 * S + (r() - 0.5) * 22 * S; x.beginPath(); x.moveTo(a - 2.2 * S, R); x.quadraticCurveTo(a, R - l * 0.6, a + k, R - l); x.quadraticCurveTo(a + 3 * S, R - l * 0.6, a + 2.6 * S, R); x.fill(); } break;
    case "leaf": x.beginPath(); x.moveTo(0, -R); x.bezierCurveTo(R * 0.8, -R * 0.35, R * 0.55, R * 0.45, 0, R * 0.7); x.bezierCurveTo(-R * 0.55, R * 0.45, -R * 0.8, -R * 0.35, 0, -R); x.fill(); x.fillRect(-S * 1.4, R * 0.6, S * 2.8, R * 0.38); x.globalCompositeOperation = "destination-out"; x.globalAlpha = 0.6; x.fillRect(-S * 0.8, -R * 0.75, S * 1.6, R * 1.35); break;
    case "star": x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? R * 0.42 : R; x.lineTo(Math.cos(a) * q, Math.sin(a) * q); } x.fill(); break;
    case "bubble": x.lineWidth = 5 * S; x.globalAlpha = 0.9; x.beginPath(); x.arc(0, 0, R * 0.88, 0, 7); x.stroke(); x.globalAlpha = 0.18; disc(0, 0, R * 0.85); x.globalAlpha = 0.9; x.beginPath(); x.arc(0, 0, R * 0.62, 3.5, 4.4); x.stroke(); break;
    case "cloud": for (let i = 0; i < 34; i++) { const a = r() * 6.3, q = Math.sqrt(r()) * R * 0.5, z = (18 + r() * 24) * S, X = Math.cos(a) * q, Y = Math.sin(a) * q, g = x.createRadialGradient(X, Y, 0, X, Y, z); g.addColorStop(0, "rgba(0,0,0,.35)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; disc(X, Y, z); } break;
  } if (made.size > 60) made.clear(); made.set(key, c); return c;
}
export const tipOf = tip;

/* the selection as a bitmap, to keep a stroke inside it */
export const selMap = d => { if (!d.sel) return null; if (!d.sel.map) d.sel.map = maskBitmap(d.sel.M, d.w, d.h); return d.sel.map; };
/* a layer of pixels may be smaller than the picture: it grows before it is painted on */
export function widen(l, d) { const x0 = Math.min(0, l.x), y0 = Math.min(0, l.y), x1 = Math.max(d.w, l.x + l.bmp.w), y1 = Math.max(d.h, l.y + l.bmp.h); if (x0 === l.x && y0 === l.y && x1 === l.x + l.bmp.w && y1 === l.y + l.bmp.h) return false; const b = new Bitmap(x1 - x0, y1 - y0); b.x.drawImage(l.bmp.c, l.x - x0, l.y - y0); l.bmp = b; l.x = x0; l.y = y0; return true; }

export class Stroke {
  /* how: paint | erase | clone | heal | spot | dodge | burn | sponge | blur | sharpen | smudge | seeds */
  constructor(doc, l, how, b, o) {
    Object.assign(this, { doc, l, how, b: { ...b }, o, mask: o.mask }); this.new = false; if (this.mask) { this.t = l.mask.bmp; this.tx = l.mask.x; this.ty = l.mask.y; if (this.t.w < doc.w || this.t.h < doc.h || this.tx > 0 || this.ty > 0) { const f = { bmp: this.t, x: Math.round(this.tx), y: Math.round(this.ty) }, x0 = Math.min(0, f.x), y0 = Math.min(0, f.y), n = new Bitmap(Math.max(doc.w, f.x + f.bmp.w) - x0, Math.max(doc.h, f.y + f.bmp.h) - y0); if (l.mask.out) { n.x.fillRect(0, 0, n.w, n.h); n.x.clearRect(f.x - x0, f.y - y0, f.bmp.w, f.bmp.h); } n.x.drawImage(f.bmp.c, f.x - x0, f.y - y0); this.t = l.mask.bmp = n; this.tx = l.mask.x = x0; this.ty = l.mask.y = y0; this.new = true; } }
    else { this.new = widen(l, doc); this.t = l.bmp; this.tx = l.x; this.ty = l.y; }
    this.was = canvas(this.t.w, this.t.h); cx(this.was).drawImage(this.t.c, 0, 0); this.ink = canvas(this.t.w, this.t.h); this.ix = cx(this.ink); this.box = null; this.left = 0; this.last = null; this.rnd = rng((Math.random() * 1e9) | 0); this.sel = selMap(doc); this.colour = hex(o.colour || "#000"); this.lazy = null; this.path = [];
    if (how === "clone" || how === "heal") this.src = o.all ? compose(doc, { x: this.tx, y: this.ty, w: this.t.w, h: this.t.h }, 1, {}) : this.was; if (how === "smudge") this.carry = null;
  }
  get dyn() { return this.b; }
  begin(x, y, p = 0.5) { this.lazy = [x, y]; this.dab(x, y, p); this.last = [x, y, p]; this.path.push([x, y]); return this.flush(); }
  move(x, y, p = 0.5) {
    const s = this.b.steady; if (s > 0) { const d = Math.hypot(x - this.lazy[0], y - this.lazy[1]), r = s * 1.2 / (this.o.zoom || 1); if (d <= r) return null; const k = (d - r) / d; x = this.lazy[0] + (x - this.lazy[0]) * k; y = this.lazy[1] + (y - this.lazy[1]) * k; this.lazy = [x, y]; }
    const [a, b, q] = this.last, L = Math.hypot(x - a, y - b), gap = Math.max(0.5, this.b.size * (this.how === "smudge" ? 0.04 : this.b.space / 100) * (this.b.press && !this.o.mouse ? Math.max(0.2, p) : 1)); let t = gap - this.left; while (t <= L) { const u = t / L; this.dab(a + (x - a) * u, b + (y - b) * u, q + (p - q) * u, Math.atan2(y - b, x - a)); t += gap; } this.left = L - (t - gap); this.last = [x, y, p]; this.path.push([x, y]); return this.flush();
  }
  end() { if (this.b.steady && this.o.end) this.move(...this.o.end); return this.flush(); }
  dab(x, y, p, way = 0) {
    const m = this.b.mirror, W = this.doc.w, H = this.doc.h, P = [[x, y, 1, 0]]; if (m === "x" || m === "xy") P.push([W - x, y, -1, 0]); if (m === "y" || m === "xy") P.push([x, H - y, 1, 1]); if (m === "xy") P.push([W - x, H - y, -1, 1]); if (/^\d+$/.test(m)) for (let i = 1; i < +m; i++) { const a = i * 2 * Math.PI / +m, X = x - W / 2, Y = y - H / 2; P.push([W / 2 + X * Math.cos(a) - Y * Math.sin(a), H / 2 + X * Math.sin(a) + Y * Math.cos(a), 1, 0, a]); } for (const q of P) this.one(q, p, way);
  }
  one([x, y, fx, fy, spin = 0], p, way) {
    const b = this.b, r = this.rnd, press = b.press && !this.o.mouse ? clamp(p * 1.3, 0.05, 1.2) : 1, d = Math.max(0.6, b.size * press * (1 - r() * b.jSize / 100)); if (b.scatter) { const a = r() * 6.3, q = r() * b.scatter / 100 * b.size; x += Math.cos(a) * q; y += Math.sin(a) * q; } x -= this.tx; y -= this.ty;
    if (this.how === "smudge") return this.rub(x, y, d); const t = tip(b, d), k = this.ix, A = b.angle * Math.PI / 180 + (b.follow ? way : 0) + (r() * 2 - 1) * Math.PI * b.jAngle / 100 + spin; k.globalAlpha = clamp(b.flow / 100);
    if (b.tip === "pencil") k.drawImage(t, Math.round(x - t.width / 2), Math.round(y - t.height / 2)); else { k.setTransform(fx, 0, 0, fy ? -1 : 1, x, y); if (A) k.rotate(-A); k.drawImage(t, -t.width / 2, -t.height / 2); k.setTransform(1, 0, 0, 1, 0, 0); }
    if (b.jHue && this.how === "paint") { const [h, s, v] = rgbHsv(...this.colour), c = hsvRgb(h + (r() * 2 - 1) * b.jHue * 1.8, clamp(s * (1 + (r() * 2 - 1) * b.jHue / 80)), clamp(v * (1 + (r() * 2 - 1) * b.jHue / 60))); const R = t.width * 0.75; k.globalAlpha = 1; k.globalCompositeOperation = "source-atop"; const u = canvas(t.width, t.height), z = cx(u); z.drawImage(t, 0, 0); z.globalCompositeOperation = "source-in"; z.fillStyle = `rgb(${c.map(Math.round)})`; z.fillRect(0, 0, u.width, u.height); k.setTransform(fx, 0, 0, fy ? -1 : 1, x, y); if (A) k.rotate(-A); k.drawImage(u, -t.width / 2, -t.height / 2); k.setTransform(1, 0, 0, 1, 0, 0); k.globalCompositeOperation = "source-over"; void R; }
    k.globalAlpha = 1; const e = Math.max(t.width, t.height) * 0.72 + 2; this.grow([x - e, y - e, x + e, y + e]);
  }
  grow(r) { const q = [Math.max(0, Math.floor(r[0])), Math.max(0, Math.floor(r[1])), Math.min(this.t.w, Math.ceil(r[2])), Math.min(this.t.h, Math.ceil(r[3]))]; if (q[2] <= q[0] || q[3] <= q[1]) return; const u = (a, b) => a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b; this.now = u(this.now, q); this.box = u(this.box, q); }
  /* the changed rectangle: as it was, then the whole stroke on it */
  flush() {
    const q = this.now; this.now = null; if (!q) return null; const [x, y, x1, y1] = q, w = x1 - x, h = y1 - y, T = this.t.x, b = this.b, op = clamp(b.op / 100), out = [x + this.tx, y + this.ty, x1 + this.tx, y1 + this.ty]; if (this.how === "smudge") { this.t.touch(q); return out; } if (["seeds", "spot"].includes(this.how)) return out;
    const s = canvas(w, h), k = cx(s); k.drawImage(this.ink, x, y, w, h, 0, 0, w, h); if (this.sel) { k.globalCompositeOperation = "destination-in"; k.drawImage(this.sel.c, x + this.tx, y + this.ty, w, h, 0, 0, w, h); k.globalCompositeOperation = "source-over"; }
    T.clearRect(x, y, w, h); T.drawImage(this.was, x, y, w, h, x, y, w, h); const alpha = this.l.lock?.px && !this.mask, tint = c => { k.globalCompositeOperation = "source-in"; k.fillStyle = c; k.fillRect(0, 0, w, h); k.globalCompositeOperation = "source-over"; };
    if (this.mask) { const v = this.how === "erase" ? 0 : lum(...this.colour) / 255; T.globalAlpha = op; T.globalCompositeOperation = "destination-out"; T.drawImage(s, x, y); if (v > 0) { tint("#000"); T.globalCompositeOperation = "lighter"; T.globalAlpha = op * v; T.drawImage(s, x, y); } }
    else if (this.how === "paint") { if (!b.jHue) tint(this.o.colour); T.globalAlpha = op; T.globalCompositeOperation = b.blend !== "normal" ? b.blend : alpha ? "source-atop" : "source-over"; T.drawImage(s, x, y); if (b.blend !== "normal" && alpha) { T.globalAlpha = 1; T.globalCompositeOperation = "destination-in"; T.save(); T.beginPath(); T.rect(x, y, w, h); T.clip(); T.drawImage(this.was, 0, 0); T.restore(); } }
    else if (this.how === "erase") { T.globalAlpha = op; T.globalCompositeOperation = "destination-out"; T.drawImage(s, x, y); }
    else if (this.how === "clone" || this.how === "heal") { const [dx, dy] = this.o.from; k.globalCompositeOperation = "source-in"; k.drawImage(this.src, x + dx, y + dy, w, h, 0, 0, w, h); T.globalAlpha = op; T.globalCompositeOperation = b.blend !== "normal" ? b.blend : "source-over"; T.drawImage(s, x, y); }
    else { const A = k.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = A[i * 4 + 3]; const d = T.getImageData(x, y, w, h); if (["dodge", "burn", "sponge"].includes(this.how)) tone(d.data, m, this.how, { range: this.o.range, k: op, more: this.o.more }); else this.sharp(d, m, x, y, w, h, op); T.putImageData(d, x, y); }
    T.globalAlpha = 1; T.globalCompositeOperation = "source-over"; this.t.touch(q); return out;
  }
  sharp(d, m, x, y, w, h, op) {                                                          // blur or sharpen: the surroundings are needed too
    const r = Math.max(0.6, this.o.strength / 100 * 8), e = Math.ceil(r * 2.5), X = Math.max(0, x - e), Y = Math.max(0, y - e), X1 = Math.min(this.t.w, x + w + e), Y1 = Math.min(this.t.h, y + h + e), S = cx(this.was).getImageData(X, Y, X1 - X, Y1 - Y), W = S.width, H = S.height, D = S.data; for (let c = 0; c < 3; c++) { const p = new Float32Array(W * H); for (let i = 0; i < p.length; i++) p[i] = D[i * 4 + c]; const b = blurPlane(p, W, H, this.how === "blur" ? r : 1.2); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = j * w + i; if (!m[q]) continue; const a = m[q] / 255 * op, v = d.data[q * 4 + c], z = b[(j + y - Y) * W + i + x - X]; d.data[q * 4 + c] = this.how === "blur" ? v + (z - v) * a : v + (v - z) * a * this.o.strength / 40; } }
  }
  rub(x, y, d) {                                                                         // the finger: colour is taken along
    const n = Math.max(3, Math.ceil(d)), X = Math.round(x - n / 2), Y = Math.round(y - n / 2), T = this.t.x, i = T.getImageData(X, Y, n, n), D = i.data, k = clamp(this.o.strength / 100, 0.02, 0.98); if (!this.carry || this.carry.length !== D.length) { this.carry = Float32Array.from(D); return; } const C = this.carry, t = tip(this.b, d), a = cx(t).getImageData(Math.round((t.width - n) / 2), Math.round((t.height - n) / 2), n, n).data, sel = this.sel && this.sel.x.getImageData(X + this.tx, Y + this.ty, n, n).data;
    for (let q = 0; q < D.length; q += 4) { let w = a[q + 3] / 255 * k; if (sel) w *= sel[q + 3] / 255; const A = D[q + 3], B = C[q + 3], z = A * (1 - w) + B * w; for (let c = 0; c < 3; c++) { const v = z ? (D[q + c] * A * (1 - w) + C[q + c] * B * w) / z : 0; D[q + c] = v; C[q + c] = v; } D[q + 3] = z; C[q + 3] = z; } T.putImageData(i, X, Y); this.grow([X, Y, X + n, Y + n]);
  }
  /* the stroke as values, for tools that only need the area: [M, x, y, w, h] in the pixels of the document */
  area(room = 0) { if (!this.box) return null; const [a, b, c, d] = this.box, x = Math.max(0, a - room), y = Math.max(0, b - room), x1 = Math.min(this.t.w, c + room), y1 = Math.min(this.t.h, d + room), w = x1 - x, h = y1 - y, D = this.ix.getImageData(x, y, w, h).data, S = this.sel && this.sel.x.getImageData(x + this.tx, y + this.ty, w, h).data, M = new Uint8Array(w * h); for (let i = 0; i < M.length; i++) M[i] = S ? D[i * 4 + 3] * S[i * 4 + 3] / 255 : D[i * 4 + 3]; return { M, x, y, w, h }; }
  /* the healing brush: at the end the texture takes the light of its new place */
  settle() { const a = this.area(8); if (!a) return; const { M, x, y, w, h } = a, [dx, dy] = this.o.from, D = cx(this.was).getImageData(x, y, w, h), S = cx(this.src).getImageData(x + dx, y + dy, w, h); heal(D.data, S.data, M, w, h); this.t.x.putImageData(D, x, y); this.t.touch([x, y, x + w, y + h]); this.box = [x, y, x + w, y + h]; }
  /* what “undo” needs */
  patch() { if (!this.box || this.new) return []; const [x, y, x1, y1] = this.box; return [{ bmp: this.t, x, y, was: cx(this.was).getImageData(x, y, x1 - x, y1 - y), now: this.t.x.getImageData(x, y, x1 - x, y1 - y) }]; }
}

/* The tracer, the cutout and Intersect, on drawings whose answer is known: node checks/test_pictures.mjs */
import fs from "node:fs";
import * as T from "../flowcraft/web/flowcraft-trace.js";
import * as C from "../flowcraft/web/flowcraft-cut.js";
import { ready } from "../flowcraft/web/vendor/vtracer/vtracer.js";
import "../flowcraft/web/flowcraft-boolean.js";
let good = 0, bad = 0; const ok = (n, x, more = "") => { x ? good++ : bad++; console.log(x ? "ok  " : "FAIL", n, x ? "" : more); };

/** A picture drawn with 4 × 4 samples per pixel, like a real one. */
function draw(W, H, f, noise = 0) {
  const D = new Uint8ClampedArray(W * H * 4); let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647 - 0.5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = [0, 0, 0, 0]; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const p = f(x + (i + 0.5) / 4, y + (j + 0.5) / 4); for (let k = 0; k < 4; k++) c[k] += (p[k] ?? 255) / 16; } for (let k = 0; k < 4; k++) D[(y * W + x) * 4 + k] = k < 3 ? c[k] + rnd() * noise : c[k]; }
  return { data: D, width: W, height: H };
}
const inTri = (x, y) => y > 60 && y < 180 && Math.abs(x - 130) < (y - 60) * 0.5;
const logo = (x, y) => { const d = Math.hypot(x - 130, y - 130); if (inTri(x, y)) return [200, 40, 50]; if (d < 70) return [250, 190, 60]; if (d < 105) return [20, 110, 120]; if (y > 220 && y < 223 && x > 260 && x < 470) return [200, 40, 50]; if (x > 280 && x < 400 && y > 60 && y < 140) return [30, 30, 40]; return [255, 255, 255]; };
for (const [name, noise] of [["clean", 0], ["noisy", 9]]) {
  const r = T.flat(draw(500, 260, logo, noise), { colors: 12 }), col = r.colors.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))), has = c => col.some(q => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < 9), pts = r.layers.reduce((n, l) => n + (l.d.match(/[MLC]/g) || []).length, 0);
  ok(`${name} logo: every colour, no other`, r.colors.length === 5 && [[200, 40, 50], [250, 190, 60], [20, 110, 120], [30, 30, 40], [255, 255, 255]].every(has), r.colors.join(" "));
  const disc = r.layers.find(l => Math.hypot(...[1, 3, 5].map((i, k) => parseInt(l.color.slice(i, i + 2), 16) - [20, 110, 120][k])) < 9), P = disc.d.match(/-?[\d.]+/g).map(Number), n = P.length / 2;
  ok(`${name} logo: the disc is a true circle of four curves`, (disc.d.match(/C/g) || []).length === 4 && [0, 3, 6, 9].every(i => Math.abs(Math.hypot(P[i * 2] - 130, P[i * 2 + 1] - 130) - 105) < 0.6), disc.d);
  const red = r.layers.filter(l => parseInt(l.color.slice(1, 3), 16) > 180 && parseInt(l.color.slice(3, 5), 16) < 60).flatMap(l => l.pieces);
  ok(`${name} logo: triangle with three corners, thin line kept`, red.length === 2 && red.some(d => (d.match(/L/g) || []).length === 3 && !/C/.test(d)) && red.some(d => /470|469/.test(d)), red.join(" | "));
  ok(`${name} logo: few points`, pts < 40, String(pts));
}
{ const r = T.flat(draw(300, 200, (x, y) => { const X = Math.max(0, Math.abs(x - 150) - 70), Y = Math.max(0, Math.abs(y - 100) - 40); return Math.hypot(X, Y) < 30 ? [90, 60, 220] : [0, 0, 0, 0]; }), {}); ok("transparent stays clear; a rounded box has straight sides and round corners", r.layers.length === 1 && (r.layers[0].d.match(/L/g) || []).length >= 3 && (r.layers[0].d.match(/[MLC]/g) || []).length <= 14, r.layers[0]?.d); }
{ const im = draw(300, 200, (x, y) => { const s = 255 - x * 0.35; return Math.abs(Math.hypot(x - 150, y - 100) - 60) < 2.5 ? [s * 0.25, s * 0.25, s * 0.3] : [s, s, s]; }), r = T.ink(im, {}); ok("ink on unevenly lit paper: one ring, clean paper", r.layers.length === 1 && r.layers[0].pieces.length === 1 && (r.layers[0].d.match(/M/g) || []).length === 2, r.layers.map(l => l.pieces.length).join()); }
{ await ready(fs.readFileSync(new URL("../flowcraft/web/vendor/vtracer/vtracer_wasm_bg.wasm", import.meta.url))); const im = draw(240, 160, (x, y) => [x, y * 1.5, 128 + 60 * Math.sin(x / 20)]), r = await T.trace(im, { preset: "photo" }); ok("a photo becomes many tones", r.layers.length > 10 && r.layers.every(l => /^#[0-9a-f]{6}$/.test(l.color) && l.d.startsWith("M") && l.pieces.length)); ok("a photo is recognised", T.kindOf(im) === "photo"); ok("a logo is recognised", T.kindOf(draw(500, 260, logo, 6)) === "logo"); }
{ // plain background: the share of each edge pixel is calculated
  const f = (x, y) => { const d = Math.hypot(x - 100, y - 100); return d < 70 && d > 30 ? [200, 30, 40] : [255, 255, 255]; }, im = draw(200, 200, f), back = C.plainBorder(im), pal = T.palette(im).map(p => p.rgb), a = C.plain(im, back, pal), b = C.plain(im, back, pal, { inside: false }); let e = 0;
  for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) { let t = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) t += f(x + (i + 0.5) / 4, y + (j + 0.5) / 4)[1] < 100 ? 1 / 16 : 0; e = Math.max(e, Math.abs(a.mask[y * 200 + x] - t)); }
  ok("plain background: edges exact", e < 0.09, String(e)); ok("the hole goes, or stays when asked", a.mask[100 * 200 + 100] === 0 && b.mask[100 * 200 + 100] === 1 && b.mask[0] === 0);
  ok("a busy border is not plain", C.plainBorder(draw(200, 200, (x, y) => [x, y, 90])) === null);
}
{ // the soft edge of a rough mask follows the picture, and the old background leaves it
  const W = 400, H = 300, S = (d, w) => Math.max(0, Math.min(1, 0.5 - d / w)), D = new Uint8ClampedArray(W * H * 4), t = new Float32Array(W * H), rough = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, d = Math.hypot(x - 200, y - 150) - 90; t[i] = S(d, 4); rough[i] = S(d - 3 * Math.sin(x / 9), 14); [220, 40, 40].forEach((v, c) => D[i * 4 + c] = v * t[i] + [30, 200, 60][c] * (1 - t[i])); D[i * 4 + 3] = 255; }
  const im = { data: D, width: W, height: H }, m = C.refine(im, rough), err = a => a.reduce((s, v, i) => s + Math.abs(v - t[i]), 0), rgb = C.colours(im, t); let g = 0; for (let i = 0; i < W * H; i++) g = Math.max(g, t[i] * Math.abs(rgb[i * 4 + 1] - 40));
  ok("the mask gets better, not worse", err(m) < err(rough) && m[150 * W + 200] === 1 && m[0] === 0, `${err(rough)} → ${err(m)}`); ok("what is left of the green rim cannot be seen", g < 14, String(g));
  const M = new Float32Array(W * H).fill(1), b = C.dab(M, im, 200, 150, 20, false); ok("the brush erases inside its circle only", M[150 * W + 200] === 0 && M[150 * W + 225] === 1 && b[0] === 180); const M2 = new Float32Array(W * H).fill(1); C.dab(M2, im, 200, 50, 30, false, true); ok("“follow colours” spares the other colour", M2[45 * W + 200] < 0.1 && M2[68 * W + 200] === 1, M2[45 * W + 200] + " " + M2[68 * W + 200]);
}
{ const B = globalThis.FCBool, circle = (x, y, r, n = 160) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(2 * Math.PI * i / n), y + r * Math.sin(2 * Math.PI * i / n)]), box = [[-50, -50], [50, -50], [50, 50], [-50, 50]].map(p => [p[0] * 3, p[1] * 3]), area = R => Math.abs(R.reduce((s, r) => s + B.polyArea(r), 0));
  const ring = [circle(0, 0, 60), circle(0, 0, 30).reverse()], out = B.intersectAll([ring, [box]]); const flat = out.flat(1); const n = Array.isArray(out[0]?.[0]?.[0]) ? flat : out; ok("Intersect keeps the hole of a ring", n.length === 2, JSON.stringify(n.map(r => r.length))); }
console.log(`\n${good} passed, ${bad} failed`); process.exit(bad ? 1 : 0);

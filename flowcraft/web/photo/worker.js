/* The heavy half of the studio, away from the page so that nothing freezes. */
import { chain } from "./filters.js";
import * as Select from "./select.js";
import * as Retouch from "./retouch.js";

let ort = null; const open = {};
const say = (id, text, part) => postMessage({ id, say: text, part });
async function model(name, url, id) {
  if (open[name]) return open[name]; if (id) say(id, "Opening the model…"); ort = ort || await import("../vendor/onnx/ort.wasm.min.mjs");
  const at = new URL("../vendor/onnx/", import.meta.url).href; ort.env.wasm.wasmPaths = { mjs: at + "ort-wasm-simd-threaded.mjs", wasm: at + "ort-wasm-simd-threaded.wasm" };
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - (navigator.hardwareConcurrency > 2 ? 1 : 0))) : 1; ort.env.logLevel = "error";
  const r = await fetch(url); if (!r.ok) throw new Error("NO_MODEL"); return open[name] = await ort.InferenceSession.create(await r.arrayBuffer(), { executionProviders: ["wasm"], graphOptimizationLevel: "all", enableCpuMemArena: false, logSeverityLevel: 3 });
}
const here = f => new URL("./models/" + f, import.meta.url).href, T = (d, s) => new ort.Tensor("float32", d, s);
const scaled = (img, w, h) => { const a = new OffscreenCanvas(img.width, img.height), b = new OffscreenCanvas(w, h), x = b.getContext("2d", { willReadFrequently: true }); a.getContext("2d").putImageData(new ImageData(img.data, img.width, img.height), 0, 0); x.fillStyle = "#808080"; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = "high"; x.drawImage(a, 0, 0, w, h); return x.getImageData(0, 0, w, h); };

/* ---- click on an object (MobileSAM). The picture is looked at once; every click after that is quick. ---- */
let seen = null;
async function prepare(id, key, img, full) {
  const s = await model("eye", here("click-prepare.onnx"), id); say(id, "Looking at the picture…"); const k = 1024 / Math.max(img.width, img.height), w = Math.round(img.width * k), h = Math.round(img.height * k), d = scaled(img, w, h).data, x = new Float32Array(3 * 1024 * 1024), n = 1024 * 1024, m = [123.675, 116.28, 103.53], q = [58.395, 57.12, 57.375];
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) x[c * n + y * 1024 + i] = (d[(y * w + i) * 4 + c] - m[c]) / q[c]; const o = await s.run({ image: T(x, [1, 3, 1024, 1024]) }); seen = { key, emb: o.emb, w, h, k: Math.max(w / full[0], h / full[1]), full }; await model("finger", here("click-select.onnx")); return true;
}
/* points: [[x, y, 1 (this) or 0 (not this)], …]; box: [x0, y0, x1, y1]. Gives three sizes: a part, the object, all of it. */
async function click({ points = [], box = null, small = 0 }) {
  const s = await model("finger", here("click-select.onnx")), k = seen.k, P = [], L = []; for (const [x, y, on] of points) { P.push(x * k, y * k); L.push(on); } if (box) { P.push(box[0] * k, box[1] * k, box[2] * k, box[3] * k); L.push(2, 3); } else { P.push(0, 0); L.push(-1); }
  const o = await s.run({ emb: seen.emb, pts: T(Float32Array.from(P), [1, L.length, 2]), lab: T(Float32Array.from(L), [1, L.length]), prev: T(new Float32Array(65536), [1, 1, 256, 256]), has: T(new Float32Array(1), [1]) }), low = o.low.data, sc = [...o.score.data], one = points.length > 1 || box, W = small ? Math.round(seen.full[0] * small) : seen.full[0], H = small ? Math.round(seen.full[1] * small) : seen.full[1], z = small ? k / small : k, list = [];
  for (const i of one ? [0, 1, 2, 3] : [1, 2, 3]) { const M = up(low.subarray(i * 65536, (i + 1) * 65536), W, H, z); let n = 0; for (let j = 0; j < M.length; j += 7) if (M[j] > 127) n++; list.push({ M, size: n * 7, score: sc[i] }); }
  if (one) { const b = list.reduce((a, c) => c.score > a.score ? c : a); return { list: [b], best: 0, w: W, h: H }; } list.sort((a, b) => a.size - b.size); let best = 0; list.forEach((l, i) => { if (l.score > list[best].score) best = i; }); return { list, best, w: W, h: H };
}
/* the answer is 256 wide; it is made as large as the picture, with a sharp but soft-stepped edge */
function up(L, W, H, k) { const o = new Uint8Array(W * H), f = k / 4, sharp = Math.max(0.35, Math.min(1.4, 1 / (4 / k) * 4)); for (let y = 0; y < H; y++) { const Y = Math.max(0, Math.min(254.999, (y + 0.5) * f - 0.5)), b = Y | 0, v = Y - b; for (let x = 0; x < W; x++) { const X = Math.max(0, Math.min(254.999, (x + 0.5) * f - 0.5)), a = X | 0, u = X - a, i = b * 256 + a, z = (L[i] * (1 - u) + L[i + 1] * u) * (1 - v) + (L[i + 256] * (1 - u) + L[i + 257] * u) * v; o[y * W + x] = Math.max(0, Math.min(255, (z * sharp * 0.6 + 0.5) * 255)); } } return o; }

/* ---- enlarge (Real-ESRGAN, small): four times as large, in tiles ---- */
async function enlarge(id, img, k) {
  const s = await model("glass", here("enlarge.onnx"), id), { data: D, width: W, height: H } = img, t = 160, e = 12, out = new OffscreenCanvas(Math.round(W * k), Math.round(H * k)), x = out.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; const nx = Math.ceil(W / t), ny = Math.ceil(H / t), t0 = performance.now(); let n = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x0 = i * t, y0 = j * t, w = Math.min(t, W - x0), h = Math.min(t, H - y0), w1 = w + 2 * e, h1 = h + 2 * e, a = new Float32Array(3 * w1 * h1); for (let y = 0; y < h1; y++) for (let q = 0; q < w1; q++) { const p = (Math.max(0, Math.min(H - 1, y0 - e + y)) * W + Math.max(0, Math.min(W - 1, x0 - e + q))) * 4; for (let c = 0; c < 3; c++) a[(c * h1 + y) * w1 + q] = D[p + c] / 255; }
    const r = (await s.run({ x: T(a, [1, 3, h1, w1]) })).y.data, W4 = w1 * 4, H4 = h1 * 4, I = new ImageData(w * 4, h * 4); for (let y = 0; y < h * 4; y++) for (let q = 0; q < w * 4; q++) { const m = (y * w * 4 + q) * 4, p = (y + e * 4) * W4 + q + e * 4; for (let c = 0; c < 3; c++) I.data[m + c] = r[c * W4 * H4 + p] * 255; I.data[m + 3] = 255; }
    const c = new OffscreenCanvas(w * 4, h * 4); c.getContext("2d").putImageData(I, 0, 0); const X = Math.round(x0 * k), Y = Math.round(y0 * k); x.drawImage(c, X, Y, Math.round((x0 + w) * k) - X, Math.round((y0 + h) * k) - Y); n++; const left = (performance.now() - t0) / n * (nx * ny - n) / 1000; say(id, `Drawing the detail… ${left > 1.5 ? "about " + (left > 90 ? Math.round(left / 60) + " min" : Math.round(left) + " s") + " left" : ""}`, n / nx / ny);
  }
  const o = x.getImageData(0, 0, out.width, out.height); let clear = false; for (let i = 3; i < D.length; i += 4) if (D[i] < 255) { clear = true; break; }
  if (clear) { const A = new ImageData(W, H); for (let i = 0; i < D.length; i += 4) A.data[i + 3] = D[i + 3]; const a = new OffscreenCanvas(W, H), b = new OffscreenCanvas(out.width, out.height), y = b.getContext("2d"); a.getContext("2d").putImageData(A, 0, 0); y.imageSmoothingQuality = "high"; y.drawImage(a, 0, 0, b.width, b.height); const z = y.getImageData(0, 0, b.width, b.height).data; for (let i = 3; i < z.length; i += 4) o.data[i] = z[i]; } return o;
}

/* ---- erase an object (LaMa): the model works on 512 × 512 around the hole ---- */
async function erase(id, img, M) {
  const s = await model("eraser", "/models/lama.onnx", id); say(id, "Drawing what could be behind it…"); const { data: D, width: W, height: H } = img, S = 512, d = scaled(img, S, S).data, m = new ImageData(W, H); for (let i = 0; i < M.length; i++) { const v = M[i] > 0 ? 255 : 0; m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = v; m.data[i * 4 + 3] = 255; }
  const q = scaled({ data: m.data, width: W, height: H }, S, S).data, a = new Float32Array(3 * S * S), b = new Float32Array(S * S); for (let i = 0; i < S * S; i++) { for (let c = 0; c < 3; c++) a[c * S * S + i] = d[i * 4 + c] / 255; b[i] = q[i * 4] > 8 ? 1 : 0; }
  const r = (await s.run({ image: T(a, [1, 3, S, S]), mask: T(b, [1, 1, S, S]) }))["output"].data, I = new ImageData(S, S); let top = 0; for (let i = 0; i < 4000; i++) top = Math.max(top, r[i * 131 % r.length]); const g = top <= 2 ? 255 : 1; for (let i = 0; i < S * S; i++) { for (let c = 0; c < 3; c++) I.data[i * 4 + c] = r[c * S * S + i] * g; I.data[i * 4 + 3] = 255; }
  const o = scaled({ data: I.data, width: S, height: S }, W, H).data, e = D.slice(); for (let i = 0; i < M.length; i++) if (M[i]) { for (let c = 0; c < 3; c++) e[i * 4 + c] = o[i * 4 + c]; e[i * 4 + 3] = 255; } return e;
}

let line = Promise.resolve();
onmessage = e => { line = line.then(() => work(e.data)); };
async function work(m) {
  const { id, job } = m; try {
    let r, t = []; switch (job) {
      case "chain": r = chain(m.img, m.list, m.k, m.room); t = [r.img.data.buffer]; break;
      case "fill": r = Retouch.fill(m.img, m.M, { ...m.opts, say: p => say(id, "Filling…", p) }); t = [r.buffer]; break;
      case "heal": r = Retouch.heal(m.D, m.S, m.M, m.W, m.H); t = [r.buffer]; break;
      case "erase": { r = await erase(id, m.img, m.M); t = [r.buffer]; break; }
      case "select": r = Select[m.what](...m.args); break;
      case "edges": r = Select.edgeMap(m.img); t = [r.data.buffer]; break;
      case "prepare": r = await prepare(id, m.key, m.img, m.full); break;
      case "click": if (!seen || seen.key !== m.key) throw new Error("NOT_READY"); r = await click(m); t = r.list.map(l => l.M.buffer); break;
      case "enlarge": { const o = await enlarge(id, m.img, m.k); r = { data: o.data, width: o.width, height: o.height }; t = [o.data.buffer]; break; }
      case "pour": { const o = { data: new Uint8ClampedArray(m.img.data.length), width: m.img.width, height: m.img.height }; Retouch.pour(m.img, m.G, m.scale, o); r = o; t = [o.data.buffer]; break; }
      default: throw new Error("Unknown job");
    } postMessage({ id, ok: r }, t);
  } catch (err) { postMessage({ id, error: String(err && err.message || err) }); }
}

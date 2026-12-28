/* The heavy half of the picture tools, away from the page so nothing freezes. */
import * as Trace from "./flowcraft-trace.js";
import * as Cut from "./flowcraft-cut.js";

let session = null, ort = null;
const say = (id, text) => postMessage({ id, say: text });

async function model(id) {
  if (session) return session;
  say(id, "Opening the model…");
  ort = ort || await import("./vendor/onnx/ort.wasm.min.mjs");
  const at = new URL("./vendor/onnx/", import.meta.url).href;
  ort.env.wasm.wasmPaths = { mjs: at + "ort-wasm-simd-threaded.mjs", wasm: at + "ort-wasm-simd-threaded.wasm" };
  // one core stays free for the rest of the computer
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - (navigator.hardwareConcurrency > 2 ? 1 : 0))) : 1;
  ort.env.logLevel = "error";
  const r = await fetch("/models/isnet.onnx"); if (!r.ok) throw new Error("NO_MODEL");
  return session = await ort.InferenceSession.create(await r.arrayBuffer(), { executionProviders: ["wasm"], graphOptimizationLevel: "all", enableCpuMemArena: false, logSeverityLevel: 3 });
}

async function cut({ id, img }) {
  const s = await model(id); say(id, "Looking for the subject…");
  const { data, width: W, height: H } = img, a = new OffscreenCanvas(W, H), b = new OffscreenCanvas(Cut.SIDE, Cut.SIDE), x = b.getContext("2d", { willReadFrequently: true });
  a.getContext("2d").putImageData(new ImageData(data, W, H), 0, 0);
  x.fillStyle = "#fff"; x.fillRect(0, 0, Cut.SIDE, Cut.SIDE); x.imageSmoothingQuality = "high"; x.drawImage(a, 0, 0, Cut.SIDE, Cut.SIDE);
  const t = performance.now(), feed = new ort.Tensor("float32", Cut.input(x.getImageData(0, 0, Cut.SIDE, Cut.SIDE).data), [1, 3, Cut.SIDE, Cut.SIDE]), out = await s.run({ [s.inputNames[0]]: feed }), y = out[s.outputNames[0]];
  const ms = performance.now() - t; say(id, "Following the edges…");
  const sure = Cut.spread(y.data).map(v => Math.max(0, Math.min(1, (v - 0.12) / 0.58)));      // “rather yes” becomes yes: blurred ears and shoulders belong to the cat
  const rough = Cut.resize(sure, Cut.SIDE, Cut.SIDE, W, H), mask = Cut.refine(img, rough);
  for (let i = 0; i < mask.length; i++) mask[i] = Math.min(mask[i], data[i * 4 + 3] / 255);       // what was clear stays clear
  const rgb = Cut.colours(img, mask);
  return { reply: { mask, rgb, ms, threads: ort.env.wasm.numThreads }, move: [mask.buffer, rgb.buffer] };
}

onmessage = async e => {
  const { id, job } = e.data;
  try {
    if (job === "kind") return postMessage({ id, ok: Trace.kindOf(e.data.img) });
    if (job === "trace") return postMessage({ id, ok: await Trace.trace(e.data.img, e.data.opts) });
    if (job === "look") { const b = Cut.plainBorder(e.data.img), k = b && Trace.kindOf(e.data.img); return postMessage({ id, ok: { plain: !!b && k !== "photo" } }); }
    if (job === "plain") {
      const { img, inside } = e.data, back = Cut.plainBorder(img) || [255, 255, 255], t = performance.now(), r = Cut.plain(img, back, Trace.palette(img, { most: 24 }).map(p => p.rgb), { inside });
      return postMessage({ id, ok: { ...r, ms: performance.now() - t } }, [r.mask.buffer, r.rgb.buffer]);
    }
    if (job === "cut") { const r = await cut(e.data); return postMessage({ id, ok: r.reply }, r.move); }
    throw new Error("Unknown job");
  } catch (err) { postMessage({ id, error: String(err && err.message || err) }); }
};

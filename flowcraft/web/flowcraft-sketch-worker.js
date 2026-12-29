/* A photographed drawing, or a diagram that a program drew, read away from the page so nothing freezes. */
import { ink, shapes, figure } from "./flowcraft-sketch-read.js";
import { find, read } from "./flowcraft-ocr.js";
import { diagram } from "./flowcraft-diagram-read.js";
let ort = null, det = null, rec = null, letters = null;
async function open(say) {
  if (rec) return; say("Opening the reader of words…"); ort ||= await import("./vendor/onnx/ort.wasm.min.mjs"); const at = new URL("./vendor/onnx/", import.meta.url).href; ort.env.wasm.wasmPaths = { mjs: at + "ort-wasm-simd-threaded.mjs", wasm: at + "ort-wasm-simd-threaded.wasm" }; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - (navigator.hardwareConcurrency > 2 ? 1 : 0))) : 1; ort.env.logLevel = "error";
  const get = async n => { const r = await fetch(`/models/words-${n}.onnx`); if (!r.ok) throw new Error("NO_MODEL"); return ort.InferenceSession.create(await r.arrayBuffer(), { executionProviders: ["wasm"], graphOptimizationLevel: "all", logSeverityLevel: 3 }); }; det = await get("find"); const q = await get("read"); letters = (await (await fetch(at + "letters-v6.txt")).text()).split("\n"); rec = q;
}
onmessage = async e => {
  const { id, img, words, drawn } = e.data, say = t => postMessage({ id, say: t }); try {
    const { data, width: w, height: h } = img, t0 = performance.now(); let T = []; if (words) { await open(say); say("Looking for words…"); T = await read(ort, rec, letters, data, w, h, await find(ort, det, data, w, h), p => say(`Reading the words… ${Math.round(p * 100)} %`)); }
    say("Following the lines…"); if (drawn) { const R = diagram(data, w, h, T); const own = R.nodes.filter(n => n.lines.length).length, free = R.words.length; let pen = 0; if (own < 2 || free > own) { const q = shapes(ink(data, w, h, T), T); pen = figure(q).nodes.filter(n => n.shape !== "text").length; } /* drawn by hand on a tablet: its boxes are not straight, and the other reader finds more of them */ if (R.nodes.length > 1 && own >= pen) return postMessage({ id, ok: { exact: R, texts: T.length, ms: performance.now() - t0 } }); }
    const F = shapes(ink(data, w, h, T), T); delete F.ink; delete F.all; delete F.left; postMessage({ id, ok: { figure: figure(F), links: F.links.map(l => ({ path: l.path.filter((p, i, A) => i % 3 === 0 || i === A.length - 1), a: l.a, b: l.b })), texts: T.length, sure: T.length ? T.reduce((s, t) => s + t.sure, 0) / T.length : 0, ms: performance.now() - t0 } });
  } catch (x) { postMessage({ id, bad: String(x && x.message || x) }); }
};

/* GrabCut (smart selection).
 *
 * Two layers, tested separately on purpose.
 *
 * The MAX-FLOW is checked against networks whose answer can be worked out by
 * hand, because a subtly wrong max-flow does not throw — it returns a
 * plausible cut in the wrong place, which is indistinguishable from a badly
 * tuned colour model. If the flow is right, a bad segmentation is a modelling
 * problem; if it is wrong, everything above it is guesswork.
 *
 * The SEGMENTATION is scored as intersection-over-union against a mask the
 * fixture knows exactly. Counting pixels, checking the output is non-empty, or
 * asserting "some pixels are foreground" would all pass on a build that labels
 * the whole rectangle.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const win = {};
new Function("window", readFileSync(new URL(process.env.FC_GC || "../flowcraft-grabcut.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const G = win.FCGrabCut;
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* ---------------- max-flow ---------------- */

t("max flow on the textbook network", () => {
  // CLRS figure 26.1: the answer is 23, and it is 23 for a specific reason —
  // the cut {s,1,2,4}|{3,t} has capacity 12 + 7 + 4 = 23
  const g = G.MaxFlow(6);
  for (const [u, v, c] of [[0,1,16],[0,2,13],[1,2,10],[2,1,4],[1,3,12],
                           [3,2,9],[2,4,14],[4,3,7],[3,5,20],[4,5,4]])
    g.addEdge(u, v, c, 0);
  a(g.run(0, 5) === 23, `expected 23, got ${g.run(0, 5)}`);
});

t("max flow is limited by the bottleneck, not the widest edge", () => {
  const g = G.MaxFlow(4);
  g.addEdge(0, 1, 100, 0); g.addEdge(1, 3, 3, 0);      // wide then narrow
  g.addEdge(0, 2, 2, 0);   g.addEdge(2, 3, 100, 0);    // narrow then wide
  a(g.run(0, 3) === 5, `expected 3 + 2 = 5, got ${g.run(0, 3)}`);
});

t("an unreachable sink carries no flow", () => {
  const g = G.MaxFlow(3);
  g.addEdge(0, 1, 7, 0);
  a(g.run(0, 2) === 0, "flow appeared with no path to the sink");
});

t("an undirected edge carries flow either way, but only its capacity", () => {
  const g = G.MaxFlow(4);
  g.addEdge(0, 1, 10, 10); g.addEdge(1, 2, 10, 10); g.addEdge(2, 3, 10, 10);
  a(g.run(0, 3) === 10, `a chain of 10-capacity links should carry 10, got ${g.run(0, 3)}`);
});

t("the min cut names the side each node is on", () => {
  /* Saturate a single link and the far side must fall out of the source set.
     The flow VALUE being right does not imply the cut is read off correctly,
     and it is the cut, not the value, that becomes the mask. */
  const g = G.MaxFlow(4);
  g.addEdge(0, 1, 5, 0); g.addEdge(1, 2, 1, 0); g.addEdge(2, 3, 5, 0);
  a(g.run(0, 3) === 1, "wrong flow through the bottleneck");
  const side = g.mincut(0);
  a(side[0] === 1 && side[1] === 1, "the source side is wrong");
  a(!side[2] && !side[3], "nodes past the saturated link are still on the source side");
});

t("a long chain does not blow the stack", () => {
  // grid graphs push augmenting paths tens of thousands of nodes deep
  const N = 20000;
  const g = G.MaxFlow(N);
  for (let i = 0; i + 1 < N; i++) g.addEdge(i, i + 1, 3, 0);
  a(g.run(0, N - 1) === 3, "a 20000-node chain did not carry its capacity");
});

/* ---------------- fixtures ---------------- */

const mk = (W, H, fn) => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const i = (y * W + x) * 4, c = fn(x, y);
    d[i] = c[0]; d[i+1] = c[1]; d[i+2] = c[2]; d[i+3] = c[3] == null ? 255 : c[3];
  }
  return { data: d, width: W, height: H };
};
/* Deterministic per-pixel noise, on BOTH sides. A fixture of two flat colours
   is separable by a threshold, so it cannot tell a graph cut from a colour
   key — which is the entire question this file exists to answer. */
const noise = (x, y, amp) => {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * amp * 2 - amp;
};
const W = 240, H = 200, CX = 110, CY = 96, R = 62;   // off-centre on purpose
const disc = (x, y) => Math.hypot(x - CX, y - CY) < R;
const redOnBlue = mk(W, H, (x, y) => { const n = noise(x, y, 13);
  return disc(x, y) ? [190+n, 55+n, 50+n] : [45+n, 80+n, 175+n]; });
const RECT = { x: 22, y: 16, w: W - 44, h: H - 32 };

function iou(mask, truth, w = W, h = H){
  let tp = 0, fp = 0, fn = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){
    const t2 = truth(x, y) ? 1 : 0, g = mask[y * w + x];
    if (t2 && g) tp++; else if (!t2 && g) fp++; else if (t2 && !g) fn++;
  }
  return tp / Math.max(1, tp + fp + fn);
}

/* ---------------- segmentation ---------------- */

t("a noisy blob is found from a rough box", () => {
  const res = G.grabCut(redOnBlue, { rect: RECT, iters: 4 });
  const score = iou(res.mask, disc);
  a(score > 0.9, `IoU ${(score*100).toFixed(1)}% — the cut is not following the blob`);
  a(res.mask[CY * W + CX] === 1, "the middle of the subject was called background");
  a(res.mask[3 * W + 3] === 0, "a corner outside the box was called foreground");
});

t("the box is a HINT, not the answer", () => {
  /* The whole point of a graph cut over a marquee: background inside the
     rectangle must still be removed. A build that simply returned the box
     would score around 60% here and look plausible in a screenshot. */
  const res = G.grabCut(redOnBlue, { rect: RECT, iters: 4 });
  a(res.mask[24 * W + 26] === 0, "a pixel just inside the box corner was kept — the box was returned as-is");
  const boxScore = iou(new Uint8Array(W*H).map((_, i) => {
    const x = i % W, y = (i / W) | 0;
    return (x >= RECT.x && y >= RECT.y && x < RECT.x+RECT.w && y < RECT.y+RECT.h) ? 1 : 0;
  }), disc);
  a(iou(res.mask, disc) > boxScore + 0.25,
    `the result is barely better than returning the box itself (${(iou(res.mask,disc)*100).toFixed(0)}% vs ${(boxScore*100).toFixed(0)}%)`);
});

t("outside the box is never foreground, whatever its colour", () => {
  /* Definite background is the only thing anchoring the problem. Let it float
     and "label everything the same" becomes optimal — a perfect cut of zero
     cost, and a useless answer. */
  const trap = mk(W, H, (x, y) => { const n = noise(x, y, 13);
    // a patch of subject-coloured pixels OUTSIDE the box
    if (x < 16 && y < 16) return [190+n, 55+n, 50+n];
    return disc(x, y) ? [190+n, 55+n, 50+n] : [45+n, 80+n, 175+n]; });
  const res = G.grabCut(trap, { rect: RECT, iters: 4 });
  a(res.mask[6 * W + 6] === 0, "a subject-coloured patch outside the box was taken as foreground");
});

t("a concave subject keeps its hollow", () => {
  // a C-shape: its bounding box is mostly background, so a box-shaped answer
  // scores badly and a cut that follows edges scores well
  const cx = 120, cy = 100;
  const cShape = (x, y) => { const d = Math.hypot(x - cx, y - cy);
    return d < 70 && d > 34 && !(x > cx && Math.abs(y - cy) < 26); };
  const img = mk(W, H, (x, y) => { const n = noise(x, y, 10);
    return cShape(x, y) ? [200+n, 60+n, 55+n] : [240+n, 240+n, 240+n]; });
  const res = G.grabCut(img, { rect: { x: 44, y: 24, w: 152, h: 152 }, iters: 4 });
  a(iou(res.mask, cShape) > 0.85, `IoU ${(iou(res.mask, cShape)*100).toFixed(1)}% on a concave shape`);
  a(res.mask[cy * W + cx] === 0, "the hollow middle was filled in");
});

t("a foreground seed rescues a region the colour model gets wrong", () => {
  /* A patch inside the subject that is the SAME colour as the background is
     labelled background, correctly, by any colour model — and that is exactly
     what the brush is for. This is the designed remedy, so it has to work. */
  const PX = CX - 26, PY = CY - 22;
  const img = mk(W, H, (x, y) => { const n = noise(x, y, 10);
    if (!disc(x, y)) return [235+n, 235+n, 235+n];
    if (Math.hypot(x - PX, y - PY) < 18) return [238+n, 238+n, 238+n];
    return x < CX ? [190+n, 55+n, 50+n] : [40+n, 120+n, 60+n];
  });
  const bare = G.grabCut(img, { rect: RECT, iters: 4 });
  a(bare.mask[PY * W + PX] === 0, "the fixture's patch is not actually hard — it survived without a seed");
  const seeds = new Uint8Array(W * H);
  for (let y = PY - 4; y <= PY + 4; y++) for (let x = PX - 8; x <= PX + 8; x++) seeds[y * W + x] = 2;
  const helped = G.grabCut(img, { rect: RECT, iters: 4, seeds });
  a(helped.mask[PY * W + PX] === 1, "a foreground seed did not rescue the patch");
  a(iou(helped.mask, disc) >= iou(bare.mask, disc), "the seed made the result worse overall");
});

t("a background seed carves out a region the model wants to keep", () => {
  const seeds = new Uint8Array(W * H);
  for (let y = 80; y < 100; y++) for (let x = 96; x < 126; x++) seeds[y * W + x] = 3;
  const res = G.grabCut(redOnBlue, { rect: RECT, iters: 3, seeds });
  a(res.mask[90 * W + 110] === 0, "a background seed inside the subject was ignored");
  a(res.mask[(CY + 45) * W + CX] === 1, "the background seed took the whole subject with it");
});

t("the same image and box give the same answer every time", () => {
  /* No randomness anywhere: no random seeding, no shuffling. A tool whose
     output changes between two identical clicks cannot be reasoned about. */
  const one = G.grabCut(redOnBlue, { rect: RECT, iters: 3 }).mask;
  const two = G.grabCut(redOnBlue, { rect: RECT, iters: 3 }).mask;
  a(one.every((v, i) => v === two[i]), "two identical runs disagreed");
});

t("it stops early once the labelling settles", () => {
  const res = G.grabCut(redOnBlue, { rect: RECT, iters: 10 });
  a(res.iters < 10, `ran all 10 iterations (${res.iters}) — the settle check never fires`);
  a(res.iters >= 1, "no iterations ran at all");
});

t("a large image is worked at reduced size, and the mask comes back full size", () => {
  const BW = 1200, BH = 900;
  const big = mk(BW, BH, (x, y) => { const n = noise(x, y, 12);
    return Math.hypot(x - 600, y - 450) < 280 ? [190+n, 55+n, 50+n] : [45+n, 80+n, 175+n]; });
  const t0 = Date.now();
  const res = G.grabCut(big, { rect: { x: 150, y: 90, w: 900, h: 720 }, iters: 3 });
  const ms = Date.now() - t0;
  a(res.mask.length === BW * BH, `the mask came back at ${res.mask.length} for a ${BW*BH}px image`);
  a(res.scale < 1, "a 1200px image was cut at full size — the graph is far too big");
  a(ms < 8000, `took ${ms}ms, which is past the point anyone waits`);
  a(iou(res.mask, (x, y) => Math.hypot(x - 600, y - 450) < 280, BW, BH) > 0.9,
    "downscaling lost the subject");
});

t("fully transparent pixels are never foreground", () => {
  const cut = mk(W, H, (x, y) => disc(x, y) ? [190, 55, 50, 255] : [190, 55, 50, 0]);
  const res = G.grabCut(cut, { rect: RECT, iters: 3 });
  a(res.mask[3 * W + 3] === 0, "a transparent corner was taken as foreground");
  a(res.mask[CY * W + CX] === 1, "the opaque subject was dropped");
});

t("a degenerate box does not throw or return nonsense", () => {
  for (const rect of [{ x:0, y:0, w:0, h:0 }, { x:0, y:0, w:W, h:H },
                      { x:-50, y:-50, w:W+100, h:H+100 }, { x:W-2, y:H-2, w:4, h:4 }]){
    const res = G.grabCut(redOnBlue, { rect, iters: 2 });
    a(res.mask.length === W * H, `mask wrong size for ${JSON.stringify(rect)}`);
    a(res.mask.every(v => v === 0 || v === 1), `mask holds values other than 0/1 for ${JSON.stringify(rect)}`);
  }
});

/* ---------------- the colour model ---------------- */

t("the colour model separates two clusters and floors its variance", () => {
  /* A flat colour has zero measured variance, and a Gaussian with zero
     variance is a division by zero — which on a logo or a poster is the common
     case, not a rare one. */
  const d = new Uint8ClampedArray(400 * 4);
  const idx = new Int32Array(400);
  for (let i = 0; i < 400; i++){
    const p = i * 4, dark = i < 200;
    d[p] = dark ? 20 : 230; d[p+1] = dark ? 20 : 230; d[p+2] = dark ? 20 : 230; d[p+3] = 255;
    idx[i] = i;
  }
  const gmm = G.fitGMM(d, idx, 400, 5);
  a(gmm && gmm.length >= 2, `expected at least two components, got ${gmm && gmm.length}`);
  a(gmm.every(c => c.var.every(v => v > 0)), "a flat cluster produced zero variance");
  a(gmm.every(c => Number.isFinite(c.norm)), "a component's normaliser is not finite");
  // and the model must prefer the colour it was fitted to
  a(G.nll(gmm, 20, 20, 20) < G.nll(gmm, 128, 0, 200), "the model does not prefer its own colours");
});

t("the smoothness scale adapts to the image", () => {
  /* beta is 1/(2 * mean squared neighbour difference). Fixed instead of
     measured, the same setting is far too strong on a flat graphic and far too
     weak on a photograph. */
  const flat = mk(60, 60, () => [128, 128, 128]);
  const busy = mk(60, 60, (x, y) => { const n = noise(x, y, 60); return [128+n, 128+n, 128+n]; });
  a(G.betaOf(busy.data, 60, 60) < G.betaOf(flat.data, 60, 60),
    "a noisy image did not get a smaller beta than a flat one");
  a(G.betaOf(flat.data, 60, 60) > 0, "a perfectly flat image produced a non-positive beta");
});

t("downscaling AVERAGES rather than samples", () => {
  // sampling keeps the noise and loses the edge, which is backwards for this
  const checker = mk(64, 64, (x, y) => ((x + y) & 1) ? [255, 255, 255] : [0, 0, 0]);
  const small = G.shrink(checker, 16);
  a(small.width === 16, `expected 16px, got ${small.width}`);
  let mid = 0;
  for (let i = 0; i < small.width * small.height; i++){
    const v = small.data[i * 4];
    if (v > 40 && v < 215) mid++;
  }
  a(mid > small.width * small.height * 0.8,
    `only ${mid} of ${small.width*small.height} pixels are a blend — the downscale is sampling, not averaging`);
});

/* ---------------- page wiring ---------------- */

t("the engine is inlined, so Smart mode works from file://", () => {
  a(/===== FCGrabCut — inlined VERBATIM from flowcraft-grabcut\.js/.test(pro),
    "FCGrabCut isn't inlined into Pro — Smart mode throws on a file:// build");
  a(/const FCGrabCut = window\.FCGrabCut;/.test(pro), "the inlined engine is never bound");
  const sync = readFileSync(new URL("../tools/sync-inline.mjs", import.meta.url), "utf8");
  const block = sync.slice(sync.indexOf('"flowcraft-pro.html"'), sync.indexOf("];", sync.indexOf('"flowcraft-pro.html"')));
  a(/FCGrabCut/.test(block), "sync-inline doesn't know about Pro's copy — it would silently go stale");
});

t("Smart mode is wired to the remover, and removes the COMPLEMENT", () => {
  a(/data-bgrmode="smart"/.test(pro), "no Smart button");
  const fn = pro.slice(pro.indexOf("function runBgRemove()"), pro.indexOf("function bgrApply()"));
  a(/FCGrabCut\.grabCut\(img/.test(fn), "Smart mode doesn't call the engine");
  a(/cut\[i\] = g\.mask\[i\] \? 0 : 1/.test(fn),
    "the mask is used directly — GrabCut returns the SUBJECT, and this tool removes the background");
  a(/bgrState\.seeds/.test(fn), "the brush marks never reach the engine");
});

t("the overlay is anchored to the image, not the panel", () => {
  /* The mask tracer shipped with exactly this bug: an overlay pinned to a
     full-width panel while the image inside shrink-wraps, so every box the
     user drags lands somewhere else. */
  a(/\.bgrwrap\{[^}]*display:inline-block/.test(pro), "the overlay wrapper doesn't shrink-wrap");
  const rule = pro.match(/#bgrPreview \.bgrwrap canvas\.bgrov\{([^}]*)\}/);
  a(rule, "the overlay canvas is not scoped to the wrapper");
  a(/position:absolute/.test(rule[1]), "the overlay is not positioned over the image");
  a(/max-width:none/.test(rule[1]), "the shared preview caps still apply to the overlay");
});

t("max flow agrees with an independent solver on generated graphs", () => {
  /* A single hand-built network cannot pin a max-flow implementation. The
     obvious residual-dependent example is trivial under Dinic — the layering
     never traverses the edge that would need undoing — so it passed with the
     reverse-edge update deleted.

     This cross-checks against a plain Edmonds-Karp written here, on
     deterministically generated graphs. Two independent implementations
     agreeing on twenty random graphs is far stronger evidence than any one
     fixture, and it catches every class of flow bug rather than the one that
     was thought of. */
  function edmondsKarp(n, edges, s, t){
    const cap = Array.from({ length: n }, () => new Float64Array(n));
    for (const [u, v, c] of edges) cap[u][v] += c;
    let flow = 0;
    for (;;){
      const prev = new Int32Array(n).fill(-1);
      prev[s] = s;
      const q = [s];
      while (q.length){
        const u = q.shift();
        for (let v = 0; v < n; v++) if (prev[v] < 0 && cap[u][v] > 1e-9){ prev[v] = u; q.push(v); }
      }
      if (prev[t] < 0) return flow;
      let push = Infinity;
      for (let v = t; v !== s; v = prev[v]) push = Math.min(push, cap[prev[v]][v]);
      for (let v = t; v !== s; v = prev[v]){ cap[prev[v]][v] -= push; cap[v][prev[v]] += push; }
      flow += push;
    }
  }
  // deterministic pseudo-random, so a failure is reproducible
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  /* 400 graphs, not a handful. Measured: deleting the reverse-edge update
     changes the answer on roughly one directed graph in four hundred, and on
     no undirected graph at all — Dinic's layering usually routes around the
     edge that would need undoing. A sample of twenty finds nothing and reads
     as proof. */
  for (let g = 0; g < 400; g++){
    const n = 6 + ((rnd() * 8) | 0);
    const edges = [];
    for (let u = 0; u < n; u++) for (let v = 0; v < n; v++){
      if (u === v || rnd() > 0.45) continue;
      edges.push([u, v, 1 + ((rnd() * 20) | 0)]);
    }
    if (!edges.length) continue;
    const mf = G.MaxFlow(n);
    for (const [u, v, c] of edges) mf.addEdge(u, v, c, 0);
    const got = mf.run(0, n - 1), want = edmondsKarp(n, edges, 0, n - 1);
    a(Math.abs(got - want) < 1e-6, `graph ${g} (${n} nodes): got ${got}, Edmonds-Karp says ${want}`);
  }
});

t("the cut it reports is consistent with the flow it found", () => {
  /* Max-flow min-cut: the capacity of the reported cut must equal the flow.
     A solver that stops early returns a cut whose capacity EXCEEDS its flow,
     and the mask is read off the cut, not the number. */
  let seed = 999;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let g = 0; g < 10; g++){
    const n = 8;
    const edges = [];
    for (let u = 0; u < n; u++) for (let v = 0; v < n; v++){
      if (u === v || rnd() > 0.5) continue;
      edges.push([u, v, 1 + ((rnd() * 15) | 0)]);
    }
    const mf = G.MaxFlow(n);
    for (const [u, v, c] of edges) mf.addEdge(u, v, c, 0);
    const flow = mf.run(0, n - 1);
    const side = mf.mincut(0);
    let cut = 0;
    for (const [u, v, c] of edges) if (side[u] && !side[v]) cut += c;
    a(Math.abs(cut - flow) < 1e-6, `graph ${g}: flow ${flow} but the reported cut costs ${cut}`);
  }
});

t("a THIN brush stroke is not overruled by its surroundings", () => {
  /* Hard seeds are wired at a capacity larger than any cut that could use
     them. Wire them at an ordinary weight instead and a BLOCK of seed still
     survives — its interior is protected by its own edges — while a thin
     stroke, which is what a brush actually paints, gets flipped by the
     neighbours pulling the other way. */
  /* Seeds are enforced TWICE, on purpose: an effectively infinite capacity in
     the graph, and a clamp on the final labelling. Either alone is sufficient,
     which is why removing just one cannot be caught here — belt and braces,
     stated so nobody removes the second one believing the tests cover it. */
  const seeds = new Uint8Array(W * H);
  const sy = 32;
  for (let x = 34; x < 78; x++){ seeds[sy * W + x] = 2; seeds[(sy+1) * W + x] = 2; }
  const res = G.grabCut(redOnBlue, { rect: RECT, iters: 3, seeds });
  let kept = 0;
  for (let x = 34; x < 78; x++) if (res.mask[sy * W + x] || res.mask[(sy+1) * W + x]) kept++;
  a(kept === 44, `${kept} of 44 seeded pixels survived — a hard seed is being overruled`);
});

t("the boundary term carries the result when the colours nearly match", () => {
  /* On a high-contrast fixture the colour model decides everything and the
     smoothness term is decoration — measured: making half the neighbour
     weights constant changed the IoU by less than a point, and a thin limb
     survived either way. So none of the fixtures above can tell whether the
     boundary term does anything at all.

     Here the two sides differ by about 20 levels under noise of 26, so the
     colour model is close to useless and the cut has to lean on the graph.
     With gamma at zero this scores 40%; with it, 98%. */
  const LW = 200, LH = 170, lx = 96, ly = 84, lr = 52;
  const near = (x, y) => Math.hypot(x - lx, y - ly) < lr;
  const img = mk(LW, LH, (x, y) => { const n = noise(x, y, 26);
    return near(x, y) ? [142+n, 138+n, 140+n] : [122+n, 126+n, 124+n]; });
  const res = G.grabCut(img, { rect: { x: 18, y: 14, w: LW - 36, h: LH - 28 }, iters: 4 });
  a(iou(res.mask, near, LW, LH) > 0.85,
    `IoU ${(iou(res.mask, near, LW, LH)*100).toFixed(1)}% on a low-contrast subject — the boundary term is not doing its work`);
});

t("the level graph is doing its job — a plain DFS is far too slow", () => {
  /* Dinic's layering is not an optimisation detail here. Drop it and the
     solver degenerates to Ford-Fulkerson with a DFS, which is still CORRECT —
     every accuracy assertion in this file passes — and slow enough to hang the
     tab. That makes a time bound the only thing that can see it. Generous by
     an order of magnitude, so this fails on a real regression and not on a
     loaded machine. */
  const BW = 420, BH = 340;
  const big = mk(BW, BH, (x, y) => { const n = noise(x, y, 14);
    return Math.hypot(x - 210, y - 170) < 110 ? [190+n, 55+n, 50+n] : [45+n, 80+n, 175+n]; });
  const t0 = Date.now();
  G.grabCut(big, { rect: { x: 40, y: 30, w: 340, h: 280 }, iters: 3, maxDim: 260 });
  const ms = Date.now() - t0;
  a(ms < 6000, `${ms}ms for a 260px graph — the layering has stopped working`);
});

t("a mask row lines up with the image row it came from", () => {
  /* The two resolutions used to be converted by two different formulas that
     LOOKED symmetric — blocks of [floor(y*fy), floor((y+1)*fy)) one way,
     floor(y/fy) the other. Because the small dimensions are rounded, they
     disagreed by up to a whole row, so the returned mask sat one row off the
     image. On a soft-edged photograph that is invisible; on a hard edge it is
     a permanent one-pixel fringe, and it cost 2 points of IoU on every
     fixture in this file.

     A one-pixel seed line is the sharpest probe available: it must come back
     on the row it was painted on, not the one below. Note that shifting the
     SHARED mapping cannot be seen here and should not be — both directions go
     through it, so a uniform shift cancels. That is the property being bought.
     What this catches is the two directions drifting APART again. */
  const seeds = new Uint8Array(W * H);
  const row = 32;
  for (let x = 34; x < 78; x++) seeds[row * W + x] = 2;
  const res = G.grabCut(redOnBlue, { rect: RECT, iters: 3, seeds });
  let onRow = 0, above = 0, below = 0;
  for (let x = 34; x < 78; x++){
    if (res.mask[row * W + x]) onRow++;
    if (res.mask[(row - 1) * W + x]) above++;
    if (res.mask[(row + 1) * W + x]) below++;
  }
  a(onRow === 44, `the seeded row came back with ${onRow} of 44 pixels set`);
  a(above === 0, `${above} pixels leaked onto the row ABOVE the stroke`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

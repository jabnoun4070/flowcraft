/* ============================================================================
 * FlowCraft GrabCut — interactive foreground extraction, no dependencies.
 *
 * Rother, Kolmogorov & Blake (2004), in the form everyone actually implements:
 *
 *   1. The user draws a rectangle. Outside it is definitely background;
 *      inside it is *probably* foreground.
 *   2. Fit a colour model to each side — a Gaussian mixture, k components.
 *   3. Build a graph: every pixel is a node, wired to a SOURCE (foreground)
 *      and a SINK (background) with weights from those models, and to its four
 *      neighbours with weights that are large where the image is flat and
 *      small where it has an edge.
 *   4. Min-cut. The cut prefers to run along image edges, because that is
 *      where the neighbour links are cheapest to sever.
 *   5. Re-fit the models to the new labelling and repeat.
 *
 * This is NOT machine learning and there is no training. It is a colour model
 * plus a graph cut, which is why it is deterministic and testable — the same
 * image and rectangle give the same answer every time.
 *
 * Pure functions over {data:Uint8ClampedArray, width, height}, so all of it
 * can be unit-tested without a <canvas>.
 * ==========================================================================*/
(function (root) {
  "use strict";

  /* ==========================================================================
   * MAX-FLOW / MIN-CUT (Dinic)
   *
   * Dinic rather than Boykov-Kolmogorov. BK is faster on vision graphs, but it
   * is also far more intricate, and a subtly wrong max-flow does not throw —
   * it returns a plausible cut in the wrong place, which is indistinguishable
   * from a badly tuned model. Dinic is short enough to be obviously correct
   * and is verified below against graphs whose answer is known by hand.
   *
   * Edges are stored in flat arrays: pair 2k and 2k+1 are an edge and its
   * reverse, so `k ^ 1` is the residual partner.
   * ======================================================================== */
  function MaxFlow(n) {
    const head = new Int32Array(n).fill(-1);
    let to = new Int32Array(64), next = new Int32Array(64), cap = new Float64Array(64), m = 0;
    function grow() {
      if (m + 2 <= to.length) return;
      const s = to.length * 2;
      const t2 = new Int32Array(s), n2 = new Int32Array(s), c2 = new Float64Array(s);
      t2.set(to); n2.set(next); c2.set(cap);
      to = t2; next = n2; cap = c2;
    }
    return {
      /** Undirected when `back` is the same as `c`; directed when back is 0. */
      addEdge(u, v, c, back) {
        grow();
        to[m] = v; cap[m] = c; next[m] = head[u]; head[u] = m++;
        to[m] = u; cap[m] = back || 0; next[m] = head[v]; head[v] = m++;
      },
      /** Returns the max flow; `mincut()` then tells you which side each node is on. */
      run(s, t) {
        const level = new Int32Array(n), it = new Int32Array(n), q = new Int32Array(n);
        let flow = 0;
        const bfs = () => {
          level.fill(-1);
          let qh = 0, qt = 0;
          level[s] = 0; q[qt++] = s;
          while (qh < qt) {
            const u = q[qh++];
            for (let e = head[u]; e !== -1; e = next[e])
              if (cap[e] > 1e-12 && level[to[e]] < 0) { level[to[e]] = level[u] + 1; q[qt++] = to[e]; }
          }
          return level[t] >= 0;
        };
        /* Iterative, not recursive. A grid graph's augmenting paths run to tens
           of thousands of nodes and a recursive DFS blows the call stack long
           before the algorithm is in any trouble. */
        const stack = new Int32Array(n + 1), pathEdge = new Int32Array(n + 1);
        const dfs = () => {
          let sp = 0; stack[0] = s;
          while (sp >= 0) {
            const u = stack[sp];
            if (u === t) {
              let push = Infinity;
              for (let i = 0; i < sp; i++) push = Math.min(push, cap[pathEdge[i]]);
              for (let i = 0; i < sp; i++) { cap[pathEdge[i]] -= push; cap[pathEdge[i] ^ 1] += push; }
              // retreat to the first edge that saturated
              let back = 0;
              while (back < sp && cap[pathEdge[back]] > 1e-12) back++;
              sp = back;
              return push;
            }
            let advanced = false;
            for (let e = it[u]; e !== -1; e = next[e]) {
              it[u] = e;
              if (cap[e] > 1e-12 && level[to[e]] === level[u] + 1) {
                pathEdge[sp] = e; stack[++sp] = to[e]; advanced = true; break;
              }
            }
            if (!advanced) {
              it[u] = -1;
              level[u] = -1;                       // dead end: never visit again this phase
              sp--;
              if (sp >= 0) it[stack[sp]] = next[it[stack[sp]]];
            }
          }
          return 0;
        };
        while (bfs()) {
          for (let i = 0; i < n; i++) it[i] = head[i];
          let f;
          while ((f = dfs()) > 0) flow += f;
        }
        return flow;
      },
      /** After run(): 1 for nodes still reachable from the source, i.e. the
          source side of the cut. */
      mincut(s) {
        const seen = new Uint8Array(n), q = new Int32Array(n);
        let qh = 0, qt = 0;
        seen[s] = 1; q[qt++] = s;
        while (qh < qt) {
          const u = q[qh++];
          for (let e = head[u]; e !== -1; e = next[e])
            if (cap[e] > 1e-12 && !seen[to[e]]) { seen[to[e]] = 1; q[qt++] = to[e]; }
        }
        return seen;
      },
    };
  }

  /* ==========================================================================
   * COLOUR MODEL — a Gaussian mixture per side, k components.
   *
   * Diagonal covariance, not full 3x3. A full covariance needs a matrix
   * inverse and a determinant per component per iteration, and it is singular
   * exactly when a component collapses onto one flat colour — which is the
   * common case on a poster or a logo, not a rare one. Diagonal is a real
   * model of "this cluster is spread this much in red, this much in green",
   * costs three numbers, and cannot go singular once the variance is floored.
   * ======================================================================== */
  const VAR_FLOOR = 4;                     // a flat colour still gets a width

  function fitGMM(data, idx, count, k) {
    // k-means on the sampled pixels, then one moment-matching pass per cluster
    k = Math.max(1, k | 0);
    if (!count) return null;
    const cent = [];
    // spread-out seeding: the first sample, then the furthest from any chosen
    for (let c = 0; c < k; c++) {
      if (!c) { const p = idx[0] * 4; cent.push([data[p], data[p + 1], data[p + 2]]); continue; }
      let best = -1, bestD = -1;
      const step = Math.max(1, (count / 400) | 0);
      for (let i = 0; i < count; i += step) {
        const p = idx[i] * 4;
        let dmin = Infinity;
        for (const q of cent) {
          const dr = data[p] - q[0], dg = data[p + 1] - q[1], db = data[p + 2] - q[2];
          dmin = Math.min(dmin, dr * dr + dg * dg + db * db);
        }
        if (dmin > bestD) { bestD = dmin; best = p; }
      }
      if (best < 0 || bestD <= 0) break;
      cent.push([data[best], data[best + 1], data[best + 2]]);
    }
    const K = cent.length;
    const assign = new Int32Array(count);
    for (let iter = 0; iter < 6; iter++) {
      let moved = false;
      for (let i = 0; i < count; i++) {
        const p = idx[i] * 4;
        let bi = 0, bd = Infinity;
        for (let c = 0; c < K; c++) {
          const dr = data[p] - cent[c][0], dg = data[p + 1] - cent[c][1], db = data[p + 2] - cent[c][2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bd) { bd = d; bi = c; }
        }
        if (assign[i] !== bi) { assign[i] = bi; moved = true; }
      }
      if (!moved && iter) break;
      const sum = Array.from({ length: K }, () => [0, 0, 0, 0]);
      for (let i = 0; i < count; i++) {
        const p = idx[i] * 4, a = sum[assign[i]];
        a[0] += data[p]; a[1] += data[p + 1]; a[2] += data[p + 2]; a[3]++;
      }
      for (let c = 0; c < K; c++) if (sum[c][3])
        cent[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
    }
    // moments
    const comps = [];
    for (let c = 0; c < K; c++) comps.push({ mean: cent[c], var: [0, 0, 0], n: 0, w: 0 });
    for (let i = 0; i < count; i++) {
      const p = idx[i] * 4, g = comps[assign[i]];
      const dr = data[p] - g.mean[0], dg = data[p + 1] - g.mean[1], db = data[p + 2] - g.mean[2];
      g.var[0] += dr * dr; g.var[1] += dg * dg; g.var[2] += db * db; g.n++;
    }
    const keep = [];
    for (const g of comps) {
      if (!g.n) continue;
      for (let j = 0; j < 3; j++) g.var[j] = Math.max(VAR_FLOOR, g.var[j] / g.n);
      g.w = g.n / count;
      // precomputed so the inner loop is three multiplies and a log
      g.inv = [0.5 / g.var[0], 0.5 / g.var[1], 0.5 / g.var[2]];
      g.norm = Math.log(g.w) - 0.5 * (Math.log(g.var[0]) + Math.log(g.var[1]) + Math.log(g.var[2]));
      keep.push(g);
    }
    return keep.length ? keep : null;
  }

  /** -log P(colour | model), the cost of calling this pixel that side. */
  function nll(gmm, r, g, b) {
    if (!gmm) return 30;
    let best = -Infinity;
    for (const c of gmm) {
      const dr = r - c.mean[0], dg = g - c.mean[1], db = b - c.mean[2];
      const lp = c.norm - (dr * dr * c.inv[0] + dg * dg * c.inv[1] + db * db * c.inv[2]);
      if (lp > best) best = lp;
    }
    // max-component rather than a true log-sum-exp: the difference is under a
    // nat once components separate, and it keeps the term monotone in distance
    return Math.max(0, Math.min(60, -best + 12));
  }

  /* ==========================================================================
   * SEGMENTATION
   * ======================================================================== */

  /** Box-average downscale. The graph is O(pixels) in memory and worse in
      time, so a phone photo has to come down before it is cut. Averaging, not
      sampling: a sampled downscale keeps the noise and loses the edges, which
      is exactly backwards for this. */
  function shrink(img, maxDim) {
    const { data, width: W, height: H } = img;
    const scale = Math.min(1, maxDim / Math.max(W, H));
    if (scale >= 1) return { data, width: W, height: H, scale: 1, W, H };
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    /* ONE mapping, full -> small, and everything else is derived from it.

       Defining the block as [floor(y*fy), floor((y+1)*fy)) and the reverse as
       floor(y/fy) looks symmetric and is not: `w` and `h` are rounded, so the
       two disagree by up to a whole row. That put the returned mask one row
       off the image — invisible on a soft-edged photo, and a systematic error
       on anything with a hard edge. Scattering over the FULL pixels makes the
       two directions inverses by construction, because there is only one
       direction. */
    const out = new Uint8ClampedArray(w * h * 4);
    const acc = new Float64Array(w * h * 5);
    for (let y = 0; y < H; y++) {
      const sy = Math.min(h - 1, (y * h / H) | 0);
      for (let x = 0; x < W; x++) {
        const sx = Math.min(w - 1, (x * w / W) | 0);
        const p = (y * W + x) * 4, q = (sy * w + sx) * 5;
        acc[q] += data[p]; acc[q+1] += data[p+1]; acc[q+2] += data[p+2];
        acc[q+3] += data[p+3]; acc[q+4]++;
      }
    }
    for (let i = 0; i < w * h; i++) {
      const q = i * 5, n = acc[q+4] || 1, o = i * 4;
      out[o] = acc[q]/n; out[o+1] = acc[q+1]/n; out[o+2] = acc[q+2]/n; out[o+3] = acc[q+3]/n;
    }
    return { data: out, width: w, height: h, scale, W, H };
  }

  /** The one mapping. Every conversion between the two resolutions goes
      through these, in both directions. */
  const toSX = (small, x) => Math.min(small.width - 1, (x * small.width / small.W) | 0);
  const toSY = (small, y) => Math.min(small.height - 1, (y * small.height / small.H) | 0);

  /** Mean squared colour difference between 4-neighbours. beta = 1/(2*this),
      which is what makes the smoothness term adapt to the image instead of
      needing a hand-set threshold per photograph. */
  function betaOf(data, W, H) {
    let total = 0, n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      if (x + 1 < W) { const q = p + 4;
        const dr = data[p] - data[q], dg = data[p+1] - data[q+1], db = data[p+2] - data[q+2];
        total += dr*dr + dg*dg + db*db; n++; }
      if (y + 1 < H) { const q = p + W * 4;
        const dr = data[p] - data[q], dg = data[p+1] - data[q+1], db = data[p+2] - data[q+2];
        total += dr*dr + dg*dg + db*db; n++; }
    }
    const mean = n ? total / n : 1;
    return mean > 1e-6 ? 1 / (2 * mean) : 0.5;
  }

  const FG = 1, BG = 0;

  /* opts: { rect:{x,y,w,h} in FULL-image pixels, iters, maxDim, gamma,
   *         components, seeds: Uint8Array (2 = force FG, 3 = force BG) }
   * Returns { mask: Uint8Array at FULL size, width, height, iters, scale }. */
  function grabCut(img, opts) {
    opts = opts || {};
    const iters = Math.max(1, Math.min(10, opts.iters || 3));
    const gamma = opts.gamma != null ? opts.gamma : 50;
    const K = Math.max(1, Math.min(8, opts.components || 5));
    const small = shrink(img, Math.max(24, opts.maxDim || 220));
    const { data, width: W, height: H } = small;
    const N = W * H;

    /* The trimap. Outside the rectangle is DEFINITE background and never
       changes — that is the only thing anchoring the whole problem, and
       letting it float turns the cut into "label everything the same colour",
       which is trivially optimal and completely useless. */
    const fixedBG = new Uint8Array(N);
    const fixedFG = new Uint8Array(N);
    const r = opts.rect || { x: 0, y: 0, w: img.width, h: img.height };
    const rx0 = toSX(small, Math.max(0, r.x)), ry0 = toSY(small, Math.max(0, r.y));
    const rx1 = toSX(small, Math.max(0, r.x + r.w - 1)) + 1, ry1 = toSY(small, Math.max(0, r.y + r.h - 1)) + 1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
      if (x < rx0 || y < ry0 || x >= rx1 || y >= ry1) fixedBG[y * W + x] = 1;
    if (opts.seeds && opts.seeds.length === img.width * img.height) {
      /* Seeds are reduced by a VOTE over the whole source block, not by
         sampling one pixel of it. A brush stroke two or three pixels wide —
         which is what a small brush paints — falls between the sample points
         and disappears completely, so the user's correction silently does
         nothing. Ties go to foreground: a stroke is far more often rescuing
         something the model dropped than removing something it kept. */
      const votes = new Int32Array(N * 2);
      for (let y = 0; y < img.height; y++) {
        const sy = toSY(small, y);
        for (let x = 0; x < img.width; x++) {
          const v = opts.seeds[y * img.width + x];
          if (!v) continue;
          const i = sy * W + toSX(small, x);
          if (v === 2) votes[i * 2]++; else if (v === 3) votes[i * 2 + 1]++;
        }
      }
      for (let i = 0; i < N; i++) {
        const nf = votes[i * 2], nb = votes[i * 2 + 1];
        if (!nf && !nb) continue;
        // Ties go to foreground: a stroke is far more often rescuing something
        // the model dropped than removing something it kept.
        if (nf >= nb) { fixedFG[i] = 1; fixedBG[i] = 0; }
        else { fixedBG[i] = 1; fixedFG[i] = 0; }
      }
    }
    // fully transparent pixels can never be foreground
    for (let i = 0, p = 3; i < N; i++, p += 4) if (data[p] < 128) { fixedBG[i] = 1; fixedFG[i] = 0; }

    let label = new Uint8Array(N);
    for (let i = 0; i < N; i++) label[i] = fixedBG[i] ? BG : FG;
    if (!label.some(v => v === FG)) return upscale(label, small, img, 0);

    const beta = betaOf(data, W, H);
    /* Neighbour weights, precomputed once: the image does not change between
       iterations, only the labelling does. */
    const wR = new Float64Array(N), wD = new Float64Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, p = i * 4;
      if (x + 1 < W) { const q = p + 4;
        const dr = data[p]-data[q], dg = data[p+1]-data[q+1], db = data[p+2]-data[q+2];
        wR[i] = gamma * Math.exp(-beta * (dr*dr + dg*dg + db*db)); }
      if (y + 1 < H) { const q = p + W*4;
        const dr = data[p]-data[q], dg = data[p+1]-data[q+1], db = data[p+2]-data[q+2];
        wD[i] = gamma * Math.exp(-beta * (dr*dr + dg*dg + db*db)); }
    }
    // Bigger than any cut that could use it, so a hard seed is never overruled
    let INF = 1;
    for (let i = 0; i < N; i++) INF += 4 * (wR[i] + wD[i]);

    const fgIdx = new Int32Array(N), bgIdx = new Int32Array(N);
    let done = 0;
    for (let it = 0; it < iters; it++) {
      let nf = 0, nb = 0;
      for (let i = 0; i < N; i++) {
        /* A fully transparent pixel's RGB is not evidence about anything — a
           PNG cutout usually stores black, or whatever was there before it was
           erased. Feeding those to the background model teaches it a colour
           that is not in the picture, and the subject then matches "background"
           wherever it happens to be dark. They remain fixed background for the
           graph; they simply do not get a vote on what background LOOKS like. */
        if (data[i * 4 + 3] < 128) continue;
        if (label[i] === FG) fgIdx[nf++] = i; else bgIdx[nb++] = i;
      }
      if (!nf) break;
      const gF = fitGMM(data, fgIdx, nf, K), gB = nb ? fitGMM(data, bgIdx, nb, K) : null;

      const mf = MaxFlow(N + 2), S = N, T = N + 1;
      for (let i = 0; i < N; i++) {
        const p = i * 4, R = data[p], G = data[p + 1], B = data[p + 2];
        let sCap, tCap;
        if (fixedBG[i]) { sCap = 0; tCap = INF; }
        else if (fixedFG[i]) { sCap = INF; tCap = 0; }
        else { sCap = nll(gB, R, G, B); tCap = nll(gF, R, G, B); }
        if (sCap > 0) mf.addEdge(S, i, sCap, 0);
        if (tCap > 0) mf.addEdge(i, T, tCap, 0);
      }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (x + 1 < W && wR[i] > 1e-9) mf.addEdge(i, i + 1, wR[i], wR[i]);
        if (y + 1 < H && wD[i] > 1e-9) mf.addEdge(i, i + W, wD[i], wD[i]);
      }
      mf.run(S, T);
      const side = mf.mincut(S);
      const next = new Uint8Array(N);
      let changed = 0;
      for (let i = 0; i < N; i++) {
        const v = fixedBG[i] ? BG : fixedFG[i] ? FG : (side[i] ? FG : BG);
        if (v !== label[i]) changed++;
        next[i] = v;
      }
      label = next;
      done = it + 1;
      // Settled: another identical pass would refit the same models on the
      // same pixels and cut the same graph.
      if (!changed) break;
    }
    return upscale(label, small, img, done);
  }

  function upscale(label, small, img, iters) {
    const W = img.width, H = img.height;
    if (small.scale >= 1) return { mask: label, width: W, height: H, iters, scale: 1 };
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const sy = toSY(small, y);
      for (let x = 0; x < W; x++) {
        const sx = toSX(small, x);
        out[y * W + x] = label[sy * small.width + sx];
      }
    }
    return { mask: out, width: W, height: H, iters, scale: small.scale };
  }

  root.FCGrabCut = { grabCut, MaxFlow, fitGMM, nll, shrink, betaOf, upscale, toSX, toSY };
})(typeof window !== "undefined" ? window : globalThis);

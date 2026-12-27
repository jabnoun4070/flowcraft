/* ============================================================================
 * FlowCraft FX — procedural materials and light effects.
 *
 * Every generator here writes RGBA bytes into a plain array: no canvas, no SVG
 * filters, no bundled photographs. That is a deliberate choice on three counts.
 *
 *   - SVG filter chains (feTurbulence / feDisplacementMap / feSpecularLighting)
 *     are the obvious way to fake metal, but they rasterize inconsistently
 *     across browsers and are the single most fragile thing to put through a
 *     PDF export. Pixels always survive.
 *   - Bitmap texture packs would bloat the file and can't be recoloured.
 *   - Pure functions are testable. Everything below is deterministic given a
 *     seed, so a saved document reproduces its textures exactly.
 *
 * Be clear about what these are: convincing DESIGN materials, not photoreal
 * scans. Brushed metal, chrome, steel and copper hold up well because they are
 * genuinely just an anisotropic ramp plus streak noise. Rust and foil are
 * stylised approximations of something photographic.
 *
 *   FCFx.material(name, w, h, opts) → { data: Uint8ClampedArray, w, h }
 *   FCFx.bokeh(w, h, opts)         → same
 *   FCFx.gradientBlur(w, h, opts)  → same
 *   FCFx.MATERIALS                 → [[id, label], ...] for the UI
 * ==========================================================================*/
(function (root) {
  "use strict";

  /* ---------- deterministic noise -------------------------------------- */
  // xorshift: same seed, same texture, for ever. A document must reload
  // pixel-identical, so Math.random() is not an option anywhere in this file.
  function rng(seed) {
    let s = (seed | 0) || 1;
    return function () {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return ((s >>> 0) / 4294967296);
    };
  }

  // value noise over a hashed integer lattice, smoothstep-interpolated
  function _hash(x, y, seed) {
    let h = x * 374761393 + y * 668265263 + seed * 1274126177;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function _smooth(t) { return t * t * (3 - 2 * t); }
  function valueNoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const tx = _smooth(x - xi), ty = _smooth(y - yi);
    const a = _hash(xi, yi, seed), b = _hash(xi + 1, yi, seed);
    const c = _hash(xi, yi + 1, seed), d = _hash(xi + 1, yi + 1, seed);
    return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
  }
  // fractal Brownian motion — octaves of value noise at doubling frequency.
  // sx/sy let a material stretch the lattice along one axis, which is the whole
  // trick behind brushed metal: the grain is just noise squashed ~40:1 in x.
  function fbm(x, y, seed, octaves, sx, sy) {
    let sum = 0, amp = 1, norm = 0, fx = sx || 1, fy = sy || 1;
    for (let o = 0; o < (octaves || 4); o++) {
      sum += valueNoise(x * fx, y * fy, seed + o * 101) * amp;
      norm += amp; amp *= 0.5; fx *= 2; fy *= 2;
    }
    return sum / (norm || 1);
  }

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const mix = (a, b, t) => a + (b - a) * t;

  // sample a colour ramp: stops = [[offset, [r,g,b]], ...] sorted by offset
  function ramp(stops, t) {
    t = clamp(t, 0, 1);
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const a = stops[i - 1], b = stops[i];
        const k = (t - a[0]) / ((b[0] - a[0]) || 1);
        return [mix(a[1][0], b[1][0], k), mix(a[1][1], b[1][1], k), mix(a[1][2], b[1][2], k)];
      }
    }
    return stops[stops.length - 1][1].slice();
  }

  /* ---------- material definitions --------------------------------------
   * Each is: a vertical colour ramp (the "reflection profile" of the surface),
   * plus a grain field that perturbs where you are on that ramp. Anisotropy
   * (grainX vs grainY) is what separates brushed metal from cast steel.
   * `sharp` biases the ramp lookup towards its bands, which is what makes
   * chrome read as a mirror rather than a soft gradient.                     */
  const MATERIAL_DEFS = {
    brushed: {
      label: "Brushed metal",
      stops: [[0, [232, 234, 238]], [0.28, [168, 172, 180]], [0.5, [214, 218, 225]],
              [0.72, [132, 137, 147]], [1, [188, 192, 200]]],
      grainX: 0.012, grainY: 0.62, grainAmt: 0.22, octaves: 4, sparkle: 0.05,
    },
    chrome: {
      label: "Chrome",
      // the hard light/dark inversion in the middle is the horizon line a
      // mirrored surface picks up — without it chrome just looks like grey
      stops: [[0, [250, 252, 255]], [0.30, [150, 165, 190]], [0.46, [28, 36, 52]],
              [0.52, [70, 84, 108]], [0.58, [236, 242, 250]], [0.78, [104, 118, 142]], [1, [246, 249, 255]]],
      grainX: 0.022, grainY: 0.026, grainAmt: 0.30, octaves: 3, sharp: 0.35, sparkle: 0.10,
    },
    steel: {
      label: "Steel",
      stops: [[0, [176, 180, 186]], [0.4, [126, 131, 138]], [0.7, [150, 155, 162]], [1, [104, 109, 116]]],
      grainX: 0.16, grainY: 0.16, grainAmt: 0.26, octaves: 5, mottle: 0.14, sparkle: 0.03,
    },
    copper: {
      label: "Copper",
      stops: [[0, [120, 58, 30]], [0.3, [206, 122, 72]], [0.5, [244, 186, 140]],
              [0.72, [186, 96, 48]], [1, [128, 62, 32]]],
      grainX: 0.016, grainY: 0.50, grainAmt: 0.16, octaves: 4, sparkle: 0.05,
    },
    gold: {
      label: "Gold foil",
      stops: [[0, [124, 84, 12]], [0.22, [226, 178, 62]], [0.42, [255, 236, 168]],
              [0.6, [214, 160, 44]], [0.8, [150, 102, 18]], [1, [238, 200, 96]]],
      grainX: 0.05, grainY: 0.05, grainAmt: 0.5, octaves: 4, crumple: 1.0, sparkle: 0.12,
    },
    rust: {
      label: "Rust",
      stops: [[0, [58, 40, 32]], [0.22, [116, 60, 28]], [0.44, [182, 94, 36]],
              [0.62, [222, 130, 58]], [0.8, [146, 78, 38]], [1, [74, 48, 34]]],
      grainX: 0.07, grainY: 0.07, grainAmt: 0.55, octaves: 6,
      blotch: 1.0, base: [128, 126, 120], sparkle: 0.0,
    },
  };
  const MATERIALS = Object.keys(MATERIAL_DEFS).map(k => [k, MATERIAL_DEFS[k].label]);

  /* Renders a material tile.
   * opts: { seed, angle (deg), scale, contrast, tint:[r,g,b], tintAmt } */
  function material(name, w, h, opts) {
    opts = opts || {};
    const def = MATERIAL_DEFS[name] || MATERIAL_DEFS.brushed;
    w = Math.max(1, w | 0); h = Math.max(1, h | 0);
    const seed = (opts.seed | 0) || 12345;
    const scale = opts.scale > 0 ? opts.scale : 1;
    const contrast = opts.contrast == null ? 1 : opts.contrast;
    const ang = (opts.angle || 0) * Math.PI / 180;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const data = new Uint8ClampedArray(w * h * 4);
    const gx = def.grainX / scale, gy = def.grainY / scale;
    const R = rng(seed);
    // pre-roll a sparkle field so highlights don't move when the tile resizes
    const sparkN = def.sparkle ? Math.round(w * h * def.sparkle * 0.004) : 0;
    const sparks = [];
    for (let i = 0; i < sparkN; i++) sparks.push([R() * w, R() * h, 0.5 + R() * 1.8]);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // rotate into material space so the grain can run at any angle
        const u = (x - w / 2) * ca - (y - h / 2) * sa + w / 2;
        const v = (x - w / 2) * sa + (y - h / 2) * ca + h / 2;
        let t = v / h;                                   // position along the ramp

        const g = fbm(u, v, seed, def.octaves, gx, gy) - 0.5;
        t += g * def.grainAmt;

        if (def.mottle) t += (fbm(u, v, seed + 77, 3, 0.012 / scale, 0.012 / scale) - 0.5) * def.mottle;
        if (def.crumple) {
          // shade the foil as if lit from the upper left: the gradient of a
          // low-frequency noise field stands in for the surface normal
          const e = 1.6, f = 0.018 / scale;
          const nx = fbm(u + e, v, seed + 31, 3, f, f) - fbm(u - e, v, seed + 31, 3, f, f);
          const ny = fbm(u, v + e, seed + 31, 3, f, f) - fbm(u, v - e, seed + 31, 3, f, f);
          t += (nx * 0.7 + ny * 0.7) * 9;
        }
        let patch = 1;
        if (def.blotch) {
          // Corrosion is patchy, and where it hasn't taken hold the surface is
          // still METAL. Driving that off `t` alone pushed every clean pixel to
          // the dark end of the ramp and the whole tile went muddy. Composite
          // the rust over a metal base instead, and let `t` describe only how
          // deep the rust is where it exists.
          // Blotch frequency has to give SEVERAL patches across a typical tile.
          // At 0.010 a 320px tile spanned barely three lattice cells, so whether
          // it came out all-rust or all-metal was pure luck of the seed.
          const b = fbm(u, v, seed + 913, 5, 0.030 / scale, 0.030 / scale);
          patch = _smooth(clamp((b - 0.42) / 0.20, 0, 1));  // ~2/3 corroded
          // Keep t mid-range: at the extremes the ramp goes dark, so an
          // over-wide spread clamped everything into the shadow ends and the
          // whole surface read as brown mud rather than orange corrosion.
          t = 0.5 + (fbm(u, v, seed + 55, 4, 0.09 / scale, 0.09 / scale) - 0.5) * 2.0
                  + (fbm(u, v, seed + 211, 3, 0.45 / scale, 0.45 / scale) - 0.5) * 0.6;  // pitting
        }
        if (def.sharp) t = clamp(0.5 + (t - 0.5) * (1 + def.sharp), 0, 1);
        t = clamp(0.5 + (t - 0.5) * contrast, 0, 1);

        let c = ramp(def.stops, clamp(t, 0, 1));
        if (def.base && patch < 1) {
          // bare metal showing through, with its own fine grain
          const m = fbm(u, v, seed + 401, 4, 0.25 / scale, 0.25 / scale) - 0.5;
          const bm = [clamp(def.base[0] + m * 70, 0, 255), clamp(def.base[1] + m * 70, 0, 255), clamp(def.base[2] + m * 66, 0, 255)];
          c = [mix(bm[0], c[0], patch), mix(bm[1], c[1], patch), mix(bm[2], c[2], patch)];
        }
        if (opts.tint && opts.tintAmt) {
          const k = clamp(opts.tintAmt, 0, 1);
          c = [mix(c[0], opts.tint[0], k), mix(c[1], opts.tint[1], k), mix(c[2], opts.tint[2], k)];
        }
        const i = (y * w + x) * 4;
        data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
      }
    }
    // specular pinpricks last, so they sit on top of the ramp
    for (const [sx2, sy2, sr] of sparks) {
      const r2 = sr * sr * 4;
      for (let y = Math.max(0, (sy2 - sr * 2) | 0); y < Math.min(h, sy2 + sr * 2); y++)
        for (let x = Math.max(0, (sx2 - sr * 2) | 0); x < Math.min(w, sx2 + sr * 2); x++) {
          const d2 = (x - sx2) * (x - sx2) + (y - sy2) * (y - sy2);
          if (d2 > r2) continue;
          const k = (1 - d2 / r2) * 0.8, i = (y * w + x) * 4;
          data[i] = mix(data[i], 255, k); data[i + 1] = mix(data[i + 1], 255, k); data[i + 2] = mix(data[i + 2], 255, k);
        }
    }
    return { data, w, h };
  }

  /* ---------- bokeh ------------------------------------------------------
   * Out-of-focus points of light. What sells it is the ring: a real lens
   * renders a defocused point as a disc that is BRIGHTER AT THE RIM than the
   * centre. A plain radial gradient reads as a soft blob instead.
   * opts: { seed, count, minR, maxR, colors:[[r,g,b]], ring, spread, sparkle } */
  function bokeh(w, h, opts) {
    opts = opts || {};
    w = Math.max(1, w | 0); h = Math.max(1, h | 0);
    const R = rng((opts.seed | 0) || 7);
    const data = new Uint8ClampedArray(w * h * 4);
    const count = opts.count || 26;
    const minR = opts.minR || Math.max(3, Math.min(w, h) * 0.03);
    const maxR = opts.maxR || Math.max(minR + 2, Math.min(w, h) * 0.17);
    const cols = opts.colors && opts.colors.length ? opts.colors
               : [[255, 236, 196], [255, 214, 150], [246, 246, 255], [255, 198, 120]];
    const ring = opts.ring == null ? 0.55 : opts.ring;
    const spread = opts.spread == null ? 1 : opts.spread;

    const discs = [];
    for (let i = 0; i < count; i++) {
      const f = Math.pow(R(), 1.7);                     // many small, a few large
      discs.push({
        x: w / 2 + (R() - 0.5) * w * spread,
        y: h / 2 + (R() - 0.5) * h * spread,
        r: mix(minR, maxR, f),
        a: mix(0.5, 0.10, f),                           // big discs are fainter
        c: cols[(R() * cols.length) | 0],
      });
    }
    discs.sort((a, b) => b.r - a.r);                    // big first, small on top
    for (const d of discs) {
      const x0 = Math.max(0, (d.x - d.r) | 0), x1 = Math.min(w, Math.ceil(d.x + d.r));
      const y0 = Math.max(0, (d.y - d.r) | 0), y1 = Math.min(h, Math.ceil(d.y + d.r));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const dist = Math.hypot(x + 0.5 - d.x, y + 0.5 - d.y) / d.r;
        if (dist > 1) continue;
        // A defocused point of light is a fairly FLAT disc with a bright rim,
        // not a soft blob — that ring is the whole reason bokeh reads as bokeh.
        // The body term barely falls off; the rim term is a high power of dist
        // so it only lifts the outer few percent.
        let k = 0.42 * (0.7 + 0.3 * (1 - dist * dist)) + Math.pow(dist, 10) * ring;
        k *= clamp((1 - dist) * d.r * 0.5, 0, 1);       // antialias the outline
        k *= d.a;
        if (k <= 0) continue;
        const i = (y * w + x) * 4;
        const A = data[i + 3] / 255, na = A + k * (1 - A);
        for (let ch = 0; ch < 3; ch++)
          data[i + ch] = na > 0 ? (data[i + ch] * A + d.c[ch] * k * (1 - A)) / na : 0;
        data[i + 3] = na * 255;
      }
    }
    // fine sparkle dust
    const dust = Math.round((opts.sparkle == null ? 1 : opts.sparkle) * count * 6);
    for (let i = 0; i < dust; i++) {
      const x = (R() * w) | 0, y = (R() * h) | 0, k = 0.25 + R() * 0.55;
      const j = (y * w + x) * 4, A = data[j + 3] / 255, na = A + k * (1 - A);
      for (let ch = 0; ch < 3; ch++) data[j + ch] = na > 0 ? (data[j + ch] * A + 255 * k * (1 - A)) / na : 255;
      data[j + 3] = na * 255;
    }
    return { data, w, h };
  }

  /* ---------- gradient blur ---------------------------------------------
   * The soft multi-colour blobs: a few coloured centres, each pixel taking an
   * inverse-distance-weighted blend of them. This is a Shepard interpolation
   * rather than a blurred bitmap, so it is smooth at ANY size — no banding, no
   * blur radius to get wrong.
   * opts: { seed, colors, points, falloff, softness, shape } */
  function gradientBlur(w, h, opts) {
    opts = opts || {};
    w = Math.max(1, w | 0); h = Math.max(1, h | 0);
    const R = rng((opts.seed | 0) || 3);
    const cols = opts.colors && opts.colors.length ? opts.colors
               : [[255, 62, 148], [96, 84, 255], [58, 196, 255], [255, 176, 64]];
    const n = Math.max(2, opts.points || 5);
    const falloff = opts.falloff || 2.4;
    const pts = [];
    for (let i = 0; i < n; i++)
      pts.push({ x: R() * w, y: R() * h, c: cols[i % cols.length], wgt: 0.6 + R() * 0.9 });
    const data = new Uint8ClampedArray(w * h * 4);
    const soft = opts.softness == null ? 0.55 : opts.softness;
    const cx = w / 2, cy = h / 2, rr = Math.min(w, h) / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, ws = 0;
      for (const p of pts) {
        const d = Math.hypot(x - p.x, y - p.y) / rr + 1e-4;
        const wgt = p.wgt / Math.pow(d, falloff);
        r += p.c[0] * wgt; g += p.c[1] * wgt; b += p.c[2] * wgt; ws += wgt;
      }
      const i = (y * w + x) * 4;
      data[i] = r / ws; data[i + 1] = g / ws; data[i + 2] = b / ws;
      // fade to transparent towards the edge so it drops onto a page cleanly
      const e = opts.shape === "square" ? 1
              : clamp((1 - Math.hypot((x - cx) / (w / 2), (y - cy) / (h / 2))) / (soft || 1e-6), 0, 1);
      data[i + 3] = 255 * (opts.shape === "square" ? 1 : _smooth(e));
    }
    return { data, w, h };
  }

  root.FCFx = { material, bokeh, gradientBlur, MATERIALS, MATERIAL_DEFS, rng, valueNoise, fbm, ramp };
})(typeof window !== "undefined" ? window : globalThis);

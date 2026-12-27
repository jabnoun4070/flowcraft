/* ============================================================================
 * FlowCraft Adjust — pure-function image adjustment engine.
 *
 * Every function takes/returns a plain {data:Uint8ClampedArray, width, height}
 * (canvas ImageData shape) so it can be unit-tested without a <canvas>.
 * Adjustments operate on RGB, leave alpha untouched, and clamp to 0..255.
 *
 *   FCAdjust.apply(img, params)   → applies a full adjustment stack in one pass
 *   FCAdjust.preset(name)         → returns a params object for a named look
 *   FCAdjust.histogram(img)       → {r,g,b,l} 256-bucket arrays
 *   plus stand-alone effects: blur, sharpen (unsharp), vignette, grain.
 * ==========================================================================*/
(function (root) {
  "use strict";

  const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;

  // ---- build a 256-entry lookup table from the tone params (fast: one LUT
  //      per channel covers brightness/contrast/exposure/gamma/levels/curves) --
  function toneLUT(p) {
    const bright = (p.brightness || 0);                 // -100..100  → ±255*0..1
    const contrast = (p.contrast || 0) / 100;           // -1..1
    const exposure = Math.pow(2, (p.exposure || 0) / 100); // stops-ish
    const gamma = p.gamma && p.gamma > 0 ? p.gamma : 1;
    const black = p.black || 0, white = p.white != null ? p.white : 255;
    const cf = (259 * (contrast * 255 + 255)) / (255 * (259 - contrast * 255)); // contrast factor
    const span = Math.max(1, white - black);
    const curve = p.curve && p.curve.length === 256 ? p.curve : null;
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      let v = i;
      v = v * exposure;                       // exposure (multiplicative)
      v = (v - black) * 255 / span;           // levels black/white point
      v = cf * (v - 128) + 128;               // contrast around mid
      v = v + bright * 255 / 100;             // brightness (additive)
      v = 255 * Math.pow(clamp(v) / 255, 1 / gamma); // gamma
      if (curve) v = curve[clamp(v) | 0];     // tone curve LUT
      lut[i] = clamp(v);
    }
    return lut;
  }

  // rgb<->hsl helpers (0..255 in, 0..1 hsl)
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0; const l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hue2rgb(p, q, t) {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }
  function hsl2rgb(h, s, l) {
    let r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3); g = hue2rgb(p, q, h); b = hue2rgb(p, q, h - 1 / 3);
    }
    return [r * 255, g * 255, b * 255];
  }

  // ---- the full stack in a single pass -----------------------------------
  // ---- monotone-cubic spline → 256-entry LUT (for the Curves editor) -----
  // points: [{x,y}] in 0..255 (both axes). Monotone Hermite avoids overshoot.
  function splineLUT(points) {
    const lut = new Uint8ClampedArray(256);
    let pts = (points || []).slice().sort((a, b) => a.x - b.x);
    if (!pts.length) { for (let i = 0; i < 256; i++) lut[i] = i; return lut; }
    if (pts.length === 1) { const y = clamp(pts[0].y); for (let i = 0; i < 256; i++) lut[i] = y; return lut; }
    const n = pts.length, xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const dx = [], slope = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = xs[i + 1] - xs[i] || 1e-9; slope[i] = (ys[i + 1] - ys[i]) / dx[i]; }
    const m = new Array(n); m[0] = slope[0]; m[n - 1] = slope[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = (slope[i - 1] * slope[i] <= 0) ? 0 : (slope[i - 1] + slope[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (slope[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / slope[i], b = m[i + 1] / slope[i], hh = Math.hypot(a, b);
      if (hh > 3) { const tt = 3 / hh; m[i] = tt * a * slope[i]; m[i + 1] = tt * b * slope[i]; }
    }
    for (let i = 0; i < 256; i++) {
      if (i <= xs[0]) { lut[i] = clamp(ys[0]); continue; }
      if (i >= xs[n - 1]) { lut[i] = clamp(ys[n - 1]); continue; }
      let seg = 0; while (seg < n - 2 && i > xs[seg + 1]) seg++;
      const h = dx[seg], t = (i - xs[seg]) / h;
      const h00 = (1 + 2 * t) * (1 - t) * (1 - t), h10 = t * (1 - t) * (1 - t), h01 = t * t * (3 - 2 * t), h11 = t * t * (t - 1);
      lut[i] = clamp(h00 * ys[seg] + h10 * h * m[seg] + h01 * ys[seg + 1] + h11 * h * m[seg + 1]);
    }
    return lut;
  }

  // ---- gradient-map LUT: luminance 0..255 → colour (duotone / grade) ------
  // stops: [{pos:0..1, color:[r,g,b]}]. Returns {r,g,b} 256-entry arrays.
  function gradientMapLUT(stops) {
    let s = (stops || []).slice().sort((a, b) => a.pos - b.pos);
    if (!s.length) s = [{ pos: 0, color: [0, 0, 0] }, { pos: 1, color: [255, 255, 255] }];
    if (s[0].pos > 0) s.unshift({ pos: 0, color: s[0].color });
    if (s[s.length - 1].pos < 1) s.push({ pos: 1, color: s[s.length - 1].color });
    const r = new Uint8ClampedArray(256), g = new Uint8ClampedArray(256), b = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let k = 0; while (k < s.length - 2 && t > s[k + 1].pos) k++;
      const a = s[k], c = s[k + 1], span = (c.pos - a.pos) || 1e-9, f = Math.max(0, Math.min(1, (t - a.pos) / span));
      r[i] = a.color[0] + (c.color[0] - a.color[0]) * f;
      g[i] = a.color[1] + (c.color[1] - a.color[1]) * f;
      b[i] = a.color[2] + (c.color[2] - a.color[2]) * f;
    }
    return { r, g, b };
  }

  function apply(img, p) {
    p = p || {};
    const out = new Uint8ClampedArray(img.data);       // copy; keep source intact
    const lut = toneLUT(p);
    const sat = (p.saturation || 0) / 100;             // -1..1
    const vib = (p.vibrance || 0) / 100;               // -1..1
    const hueShift = ((p.hue || 0) / 360) % 1;
    const temp = (p.temperature || 0);                 // -100..100 (warm+)
    const tint = (p.tint || 0);                        // -100..100 (green/magenta)
    const invert = !!p.invert;
    const gray = !!p.grayscale;
    const sepiaAmt = p.sepia ? (p.sepia / 100) : 0;
    const posterN = p.posterize && p.posterize > 1 ? p.posterize | 0 : 0;
    const threshold = p.threshold != null ? p.threshold : -1;
    const tempR = temp * 0.6, tempB = -temp * 0.6, tintG = tint * 0.6;
    // per-channel curve LUTs (from the Curves editor)
    const cR = p.curveR && p.curveR.length === 256 ? p.curveR : null;
    const cG = p.curveG && p.curveG.length === 256 ? p.curveG : null;
    const cB = p.curveB && p.curveB.length === 256 ? p.curveB : null;
    // gradient map
    const gm = p.gradientMap && p.gradientMap.lut ? p.gradientMap.lut : null;
    const gmAmt = gm ? (p.gradientMap.amount != null ? p.gradientMap.amount / 100 : 1) : 0;

    for (let i = 0; i < out.length; i += 4) {
      let r = out[i], g = out[i + 1], b = out[i + 2];
      // white balance (temperature/tint) first
      if (temp) { r = clamp(r + tempR); b = clamp(b + tempB); }
      if (tint) { g = clamp(g + tintG); }
      // tone LUT (brightness/contrast/exposure/gamma/levels/master curve).
      // temperature/tint above can make r/g/b fractional, and a typed-array
      // lookup with a fractional index returns undefined (→ black), so floor.
      r = lut[r | 0]; g = lut[g | 0]; b = lut[b | 0];
      // per-channel curves
      if (cR) r = cR[r | 0]; if (cG) g = cG[g | 0]; if (cB) b = cB[b | 0];
      // hue / saturation / vibrance in HSL
      if (hueShift || sat || vib) {
        let [h, s, l] = rgb2hsl(r, g, b);
        if (hueShift) h = (h + hueShift + 1) % 1;
        if (sat) s = Math.max(0, Math.min(1, s + s * sat));
        if (vib) s = Math.max(0, Math.min(1, s + (1 - s) * vib * 0.9)); // lifts muted colours more
        [r, g, b] = hsl2rgb(h, s, l);
      }
      if (gray) { const y = 0.299 * r + 0.587 * g + 0.114 * b; r = g = b = y; }
      if (sepiaAmt) {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r = r + (sr - r) * sepiaAmt; g = g + (sg - g) * sepiaAmt; b = b + (sb - b) * sepiaAmt;
      }
      // gradient map: replace colour by luminance→gradient (blended by amount)
      if (gm) {
        const y = clamp(0.299 * r + 0.587 * g + 0.114 * b) | 0;
        r = r + (gm.r[y] - r) * gmAmt; g = g + (gm.g[y] - g) * gmAmt; b = b + (gm.b[y] - b) * gmAmt;
      }
      if (posterN) { const step = 255 / (posterN - 1); r = Math.round(Math.round(r / step) * step); g = Math.round(Math.round(g / step) * step); b = Math.round(Math.round(b / step) * step); }
      if (threshold >= 0) { const y = 0.299 * r + 0.587 * g + 0.114 * b; r = g = b = y >= threshold ? 255 : 0; }
      if (invert) { r = 255 - r; g = 255 - g; b = 255 - b; }
      out[i] = clamp(r); out[i + 1] = clamp(g); out[i + 2] = clamp(b);
    }
    return { data: out, width: img.width, height: img.height };
  }

  // ---- histogram ---------------------------------------------------------
  function histogram(img) {
    const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue;
      r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++;
      l[(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0]++;
    }
    return { r, g, b, l };
  }

  // ---- auto-enhance: stretch levels to the 0.5%..99.5% luminance range ----
  function autoLevels(img) {
    const h = histogram(img).l;
    let total = 0; for (let i = 0; i < 256; i++) total += h[i];
    const lo = total * 0.005, hi = total * 0.005;
    let acc = 0, black = 0, white = 255;
    for (let i = 0; i < 256; i++) { acc += h[i]; if (acc >= lo) { black = i; break; } }
    acc = 0; for (let i = 255; i >= 0; i--) { acc += h[i]; if (acc >= hi) { white = i; break; } }
    if (white <= black) { black = 0; white = 255; }
    return { black, white };
  }

  // ---- separable Gaussian-ish blur (box blur x N passes) -----------------
  function blur(img, radius, passes) {
    radius = Math.max(0, radius | 0); passes = passes || 3;
    if (!radius) return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
    let src = new Uint8ClampedArray(img.data);
    const W = img.width, H = img.height;
    const tmp = new Uint8ClampedArray(src.length);
    const boxH = (s, d) => {
      for (let y = 0; y < H; y++) {
        const row = y * W * 4;
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let x = -radius; x <= radius; x++) sum += s[row + Math.min(W - 1, Math.max(0, x)) * 4 + c];
          const n = radius * 2 + 1;
          for (let x = 0; x < W; x++) {
            d[row + x * 4 + c] = sum / n;
            const add = row + Math.min(W - 1, x + radius + 1) * 4 + c;
            const sub = row + Math.max(0, x - radius) * 4 + c;
            sum += s[add] - s[sub];
          }
        }
        for (let x = 0; x < W; x++) d[row + x * 4 + 3] = s[row + x * 4 + 3];
      }
    };
    const boxV = (s, d) => {
      for (let x = 0; x < W; x++) {
        const col = x * 4;
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let y = -radius; y <= radius; y++) sum += s[Math.min(H - 1, Math.max(0, y)) * W * 4 + col + c];
          const n = radius * 2 + 1;
          for (let y = 0; y < H; y++) {
            d[y * W * 4 + col + c] = sum / n;
            const add = Math.min(H - 1, y + radius + 1) * W * 4 + col + c;
            const sub = Math.max(0, y - radius) * W * 4 + col + c;
            sum += s[add] - s[sub];
          }
        }
        for (let y = 0; y < H; y++) d[y * W * 4 + col + 3] = s[y * W * 4 + col + 3];
      }
    };
    for (let p = 0; p < passes; p++) { boxH(src, tmp); boxV(tmp, src); }
    return { data: src, width: W, height: H };
  }

  // ---- unsharp mask sharpen ----------------------------------------------
  function sharpen(img, amount, radius) {
    amount = (amount == null ? 60 : amount) / 100;
    const blurred = blur(img, radius || 1, 2).data;
    const out = new Uint8ClampedArray(img.data);
    for (let i = 0; i < out.length; i += 4) {
      for (let c = 0; c < 3; c++) out[i + c] = clamp(img.data[i + c] + (img.data[i + c] - blurred[i + c]) * amount);
    }
    return { data: out, width: img.width, height: img.height };
  }

  // ---- vignette ----------------------------------------------------------
  function vignette(img, amount, softness) {
    amount = (amount == null ? 45 : amount) / 100;   // 0..1 darkening at corners
    softness = (softness == null ? 55 : softness) / 100;
    const W = img.width, H = img.height, out = new Uint8ClampedArray(img.data);
    const cx = W / 2, cy = H / 2, maxD = Math.hypot(cx, cy);
    const inner = (1 - softness) * 0.9;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - cx, y - cy) / maxD;
      let f = 1;
      if (d > inner) { const t = (d - inner) / (1 - inner); f = 1 - amount * t * t; }
      const i = (y * W + x) * 4;
      out[i] = clamp(out[i] * f); out[i + 1] = clamp(out[i + 1] * f); out[i + 2] = clamp(out[i + 2] * f);
    }
    return { data: out, width: W, height: H };
  }

  // ---- film grain --------------------------------------------------------
  function grain(img, amount, seed) {
    amount = (amount == null ? 20 : amount);         // 0..100 → noise magnitude
    const out = new Uint8ClampedArray(img.data), mag = amount * 1.2;
    let s = (seed || 1) >>> 0;
    const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) - 0.5; };
    for (let i = 0; i < out.length; i += 4) {
      const n = rnd() * mag;
      out[i] = clamp(out[i] + n); out[i + 1] = clamp(out[i + 1] + n); out[i + 2] = clamp(out[i + 2] + n);
    }
    return { data: out, width: img.width, height: img.height };
  }

  // ---- named presets (params for apply()) --------------------------------
  const PRESETS = {
    none: {},
    auto: { _auto: true },
    bw: { grayscale: true, contrast: 8 },
    noir: { grayscale: true, contrast: 32, brightness: -6 },
    sepia: { sepia: 100, contrast: 6, brightness: 4 },
    vintage: { sepia: 45, saturation: -18, contrast: -8, temperature: 18, vignette: true },
    warm: { temperature: 28, saturation: 8, brightness: 3 },
    cool: { temperature: -28, saturation: 6 },
    cinematic: { contrast: 18, saturation: -8, temperature: -10, tint: 6, black: 12 },
    vivid: { saturation: 30, vibrance: 25, contrast: 10 },
    fade: { contrast: -16, black: 22, brightness: 8, saturation: -12 },
    invert: { invert: true },
    poster: { posterize: 6, saturation: 18 },
    threshold: { threshold: 128 },
  };
  function preset(name) { return Object.assign({}, PRESETS[name] || {}); }

  // named gradient-map presets (duotones / grades)
  const GRADIENTS = {
    bwmap: [{ pos: 0, color: [0, 0, 0] }, { pos: 1, color: [255, 255, 255] }],
    sepiamap: [{ pos: 0, color: [30, 18, 8] }, { pos: 0.5, color: [150, 110, 70] }, { pos: 1, color: [255, 240, 210] }],
    cyanorange: [{ pos: 0, color: [12, 40, 60] }, { pos: 0.5, color: [70, 110, 120] }, { pos: 1, color: [255, 190, 120] }],
    purplegold: [{ pos: 0, color: [30, 12, 50] }, { pos: 0.5, color: [130, 70, 110] }, { pos: 1, color: [250, 220, 130] }],
    bluepink: [{ pos: 0, color: [15, 25, 70] }, { pos: 0.5, color: [140, 70, 130] }, { pos: 1, color: [255, 200, 180] }],
    forest: [{ pos: 0, color: [8, 22, 14] }, { pos: 0.5, color: [60, 110, 70] }, { pos: 1, color: [220, 240, 180] }],
    fire: [{ pos: 0, color: [10, 4, 4] }, { pos: 0.4, color: [140, 30, 10] }, { pos: 0.75, color: [240, 140, 20] }, { pos: 1, color: [255, 245, 200] }],
  };

  root.FCAdjust = {
    apply, histogram, autoLevels, blur, sharpen, vignette, grain, toneLUT,
    preset, PRESETS, rgb2hsl, hsl2rgb, splineLUT, gradientMapLUT, GRADIENTS,
  };
})(typeof window !== "undefined" ? window : globalThis);

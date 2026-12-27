/* ============================================================================
 * FlowCraft Letterpress — a live raster lettering effect for text shapes.
 *
 * Ported from reference/letterpress-studio.html. The studio's LOOK is pixels:
 * every preset is a stack of silhouette layers — dilate for outlines, accum for
 * extrusion, edge+blur for bevels, erode with noise for grit — composited with
 * source-in / destination-in masking. There is no path data in it anywhere, so
 * there is no vector version of this to port to. Route A was chosen knowingly:
 * the text stays editable and retypable, the RESULT is a bitmap, and booleans,
 * blends and node editing do not apply to it.
 *
 * Four things are deliberately different from the studio.
 *
 * 1. THE CANVAS FACTORY IS INJECTED. Every intermediate surface comes from
 *    `opts.makeCanvas`, defaulting to document.createElement. That is what lets
 *    this file be exercised from node — the recipes (which pass runs, in what
 *    order, at what offsets) are the whole port, and asserting them needs a
 *    recording surface, not a real one. It is also how export renders at scale
 *    into an offscreen canvas without touching the screen one.
 *
 * 2. THERE IS NO BACKDROP. The studio paints a radial-gradient stage behind the
 *    letters because it IS a stage. A FlowCraft shape sits on a document that
 *    already has a background, so `paintBG` is dropped entirely and the output
 *    is always transparent outside the letterforms. Anyone wanting the studio's
 *    scene puts a rect behind the text, which is the tool's normal idiom.
 *
 * 3. THE SHAPE BOX IS THE STAGE. The studio fits text into a fixed viewport;
 *    here W and H come from the shape, so resizing the shape re-fits the text.
 *    The letters occupy ~74% x 56% of the box (70% x 40% with a swash) and that
 *    margin is NOT slack — the glow, extrusion and outline all bleed outside the
 *    letterforms, and a box drawn tight to the glyphs clips them.
 *
 * 4. SCALE MULTIPLIES W AND H, it does not upscale a bitmap. Every measurement
 *    in every renderer is a multiple of `fs`, and `fs` is derived from W and H —
 *    so rendering at scale 3 re-runs the identical recipe three times larger and
 *    comes out sharp. Upscaling the screen bitmap instead is exactly the soft
 *    PNG the handoff warned about. tests/letterpress.test.mjs pins this by
 *    rendering the same settings at two scales and comparing every recorded
 *    coordinate.
 *
 * ---------------------------------------------------------------------------
 * ON FONTS. The presets are typefaces as much as they are pixel stacks. Nine
 * presets use seven families (not the studio's 31 — the other 24 are only in its
 * dropdown), and three of the nine ARE the letterform: Ink script in a UI sans
 * is not ink script. Pro loads no webfonts by default, deliberately, so it works
 * from file:// where external scripts are blocked.
 *
 * So availability is a runtime question, and the answer has to be LOUD. A silent
 * fallback renders a technically-correct effect in the wrong typeface and reads
 * as a broken preset. `resolveFont()` returns what was asked for AND what was
 * actually used, and the caller is expected to show it.
 *
 * `document.fonts.check()` is NOT used for that test. Per spec it reports
 * whether the matching faces are loaded, and a family with NO matching faces has
 * nothing to load — so it answers `true` for a font that does not exist, which
 * is the exact opposite of what is wanted here. Availability is measured
 * instead: the width of a probe string in `"Family", fallback` against the same
 * string in `fallback` alone. Two different fallbacks are used because a real
 * family whose metrics happen to match one of them would otherwise read as
 * missing; disagreeing with BOTH monospace and serif is decisive.
 * ==========================================================================*/
(function (root) {
  "use strict";

  /* ---------- colour algebra (pure; no canvas) ---------- */

  function rgbOf(h) {
    h = String(h).replace("#", "");
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }
  const clamp255 = v => Math.max(0, Math.min(255, Math.round(v)));
  const hexOf = (r, g, b) => "#" + [r, g, b].map(v => clamp255(v).toString(16).padStart(2, "0")).join("");
  function mix(a, b, t) {
    const A = rgbOf(a), B = rgbOf(b);
    return hexOf(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
  }
  const dk = (c, t) => mix(c, "#000000", t);
  const lt = (c, t) => mix(c, "#ffffff", t);
  const rgba = (c, a) => { const A = rgbOf(c); return "rgba(" + A[0] + "," + A[1] + "," + A[2] + "," + a + ")"; };

  /* ---------- rng (pure) ---------- */

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* ---------- glyph scanning (pure; takes pixel data, not a canvas) ----------
     Split out of the canvas kit on purpose. These two are the only places the
     pipeline READS pixels back, and they are the only geometry here that can be
     checked against a fabricated buffer in node. */

  function scanAlpha(data, w, h) {          // per-column top/bottom of a silhouette
    const top = new Int32Array(w).fill(-1), bot = new Int32Array(w).fill(-1);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (data[(row + x) * 4 + 3] > 120) { if (top[x] < 0) top[x] = y; bot[x] = y; }
      }
    }
    return { top, bot };
  }

  /* Column runs separated by more than `gap` blank columns. `gap` is derived
     from the font size by the caller, not fixed: at 400px a two-pixel gap is
     inside a single glyph's counter, and boxing every counter separately is how
     the stencil preset ends up with a card per hole instead of a card per
     letter. */
  function boxesFromScan(s, w, gap) {
    const boxes = [];
    let cur = null, blank = 0;
    for (let x = 0; x < w; x++) {
      if (s.bot[x] >= 0) {
        if (!cur) cur = { x0: x, x1: x, y0: s.top[x], y1: s.bot[x] };
        else { cur.x1 = x; cur.y0 = Math.min(cur.y0, s.top[x]); cur.y1 = Math.max(cur.y1, s.bot[x]); }
        blank = 0;
      } else if (cur && ++blank > gap) { boxes.push(cur); cur = null; }
    }
    if (cur) boxes.push(cur);
    return boxes;
  }

  /* ---------- the canvas kit ----------
     Built once per render around an injected factory, so every helper closes
     over the same surface maker. Rebuilding it per call is a few closures and
     saves threading a context object through 20 functions. */

  function makeKit(mk) {
    const C = (w, h) => mk(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
    const X = c => c.getContext("2d");

    function tint(src, color) {                     // silhouette -> flat colour
      const o = C(src.width, src.height), x = X(o);
      x.drawImage(src, 0, 0);
      x.globalCompositeOperation = "source-in";
      x.fillStyle = color; x.fillRect(0, 0, o.width, o.height);
      return o;
    }
    function tintG(src, factory) {                  // silhouette -> gradient
      const o = C(src.width, src.height), x = X(o);
      x.drawImage(src, 0, 0);
      x.globalCompositeOperation = "source-in";
      x.fillStyle = factory(x); x.fillRect(0, 0, o.width, o.height);
      return o;
    }
    function blur(src, r) {
      if (!(r > 0.4)) return src;
      const o = C(src.width, src.height), x = X(o);
      x.filter = "blur(" + r + "px)";
      x.drawImage(src, 0, 0);
      x.filter = "none";
      return o;
    }
    function dilate(src, r) {                       // grow silhouette -> outlines
      if (!(r > 0.3)) return src;
      const o = C(src.width, src.height), x = X(o), N = 20;
      for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
        x.drawImage(src, cs * r, sn * r);
        x.drawImage(src, cs * r * 0.55, sn * r * 0.55);
      }
      x.drawImage(src, 0, 0);
      return o;
    }
    function edge(src, dx, dy) {                    // src minus shifted src -> bevel slivers
      const o = C(src.width, src.height), x = X(o);
      x.drawImage(src, 0, 0);
      x.globalCompositeOperation = "destination-out";
      x.drawImage(src, dx, dy);
      return o;
    }
    function accum(src, dx, dy, steps) {            // swept copies -> solid extrusion
      const o = C(src.width, src.height), x = X(o);
      for (let i = steps; i >= 1; i--) { const t = i / steps; x.drawImage(src, dx * t, dy * t); }
      return o;
    }
    function maskTo(layer, m) {
      const x = X(layer);
      x.globalCompositeOperation = "destination-in";
      x.drawImage(m, 0, 0);
      x.globalCompositeOperation = "source-over";
      return layer;
    }
    function erode(src, holes) {                    // punch noise holes -> grit
      const o = C(src.width, src.height), x = X(o);
      x.drawImage(src, 0, 0);
      x.globalCompositeOperation = "destination-out";
      x.drawImage(holes, 0, 0);
      return o;
    }

    function holeNoise(W, H, cell, removeProb, rnd) {   // black-alpha, for destination-out
      cell = Math.max(1, cell);
      const nw = Math.ceil(W / cell), nh = Math.ceil(H / cell);
      const t = C(nw, nh), x = X(t), id = x.createImageData(nw, nh);
      for (let i = 0; i < nw * nh; i++) {
        const v = rnd();
        id.data[i * 4 + 3] = v < removeProb ? 150 + Math.floor(rnd() * 105) : 0;
      }
      x.putImageData(id, 0, 0);
      const o = C(W, H), ox = X(o);
      ox.imageSmoothingEnabled = cell > 3;
      ox.drawImage(t, 0, 0, nw, nh, 0, 0, nw * cell, nh * cell);
      return o;
    }
    function grain(W, H, cell, rnd) {                  // grey noise, for overlay
      cell = Math.max(1, cell);
      const nw = Math.ceil(W / cell), nh = Math.ceil(H / cell);
      const t = C(nw, nh), x = X(t), id = x.createImageData(nw, nh);
      for (let i = 0; i < nw * nh; i++) {
        const v = 108 + Math.floor(rnd() * 78);
        id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v;
        id.data[i * 4 + 3] = 255;
      }
      x.putImageData(id, 0, 0);
      const o = C(W, H), ox = X(o);
      ox.imageSmoothingEnabled = false;
      ox.drawImage(t, 0, 0, nw, nh, 0, 0, nw * cell, nh * cell);
      return o;
    }

    function vGrad(x, b, stops, pad) {
      pad = pad || 0;
      const g = x.createLinearGradient(0, b.y - pad * 0.2, 0, b.y + b.h + pad);
      stops.forEach(s => g.addColorStop(Math.max(0, Math.min(1, s[0])), s[1]));
      return g;
    }
    function roundRect(x, rx, ry, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      x.beginPath();
      x.moveTo(rx + r, ry);
      x.arcTo(rx + w, ry, rx + w, ry + h, r);
      x.arcTo(rx + w, ry + h, rx, ry + h, r);
      x.arcTo(rx, ry + h, rx, ry, r);
      x.arcTo(rx, ry, rx + w, ry, r);
      x.closePath();
    }
    function warpWave(src, amp, freq, arc) {
      const W = src.width, H = src.height, o = C(W, H), x = X(o), step = 2;
      for (let i = 0; i < W; i += step) {
        const t = i / W;
        const dy = Math.sin(t * Math.PI * 2 * freq) * amp - Math.sin(t * Math.PI) * (arc || 0);
        x.drawImage(src, i, 0, step, H, i, dy, step, H);
      }
      return o;
    }

    /* Pixel readback. Wrapped here so the two pure scanners above stay free of
       any canvas assumption. */
    const alphaScan = cv => scanAlpha(X(cv).getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
    const glyphBoxes = (cv, gap) => boxesFromScan(alphaScan(cv), cv.width, gap);

    function bez(p0, p1, p2, p3, n) {
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, mt = 1 - t;
        const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
        pts.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
                  a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
      }
      return pts;
    }
    function taperStroke(x, pts, wfn) {
      const n = pts.length, L = [], R = [];
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[Math.min(i + 1, n - 1)], o = pts[Math.max(i - 1, 0)];
        let tx = q[0] - o[0], ty = q[1] - o[1];
        const len = Math.hypot(tx, ty) || 1;
        tx /= len; ty /= len;
        const w = wfn(i / (n - 1)) / 2;
        L.push([p[0] - ty * w, p[1] + tx * w]);
        R.push([p[0] + ty * w, p[1] - tx * w]);
      }
      x.beginPath();
      x.moveTo(L[0][0], L[0][1]);
      for (let i = 1; i < n; i++) x.lineTo(L[i][0], L[i][1]);
      for (let i = n - 1; i >= 0; i--) x.lineTo(R[i][0], R[i][1]);
      x.closePath();
      x.fill();
      x.beginPath();                                  // round the thick end
      x.arc(pts[0][0], pts[0][1], wfn(0) / 2, 0, Math.PI * 2);
      x.fill();
    }

    /* Calligraphic swash. Added to the silhouette BEFORE any outlining, so it
       inherits the outline, extrusion and keyline exactly as the letterforms
       do — a swash drawn afterwards sits on top of the effect instead of
       inside it. */
    function addFlourish(mask, fs, b, mode) {
      const o = C(mask.width, mask.height), x = X(o);
      x.drawImage(mask, 0, 0);
      x.fillStyle = "#fff";
      const U = (u, v) => [b.x + b.w * u, b.y + b.h * v];

      const tail = bez(U(0.04, 0.74), U(0.10, 1.26), U(0.44, 1.35), U(0.70, 1.15), 44)
        .concat(bez(U(0.70, 1.15), U(0.89, 1.01), U(1.03, 0.90), U(1.02, 0.48), 34));
      taperStroke(x, tail, t => fs * (0.028 + 0.155 * Math.pow(1 - t, 1.15)));

      if (mode === "wrap") {
        const lead = bez(U(0.06, 0.72), U(-0.13, 0.48), U(-0.07, -0.03), U(0.18, -0.12), 46);
        taperStroke(x, lead, t => fs * (0.02 + 0.13 * Math.pow(1 - t, 1.35)));
      }
      return o;
    }

    return { C, X, tint, tintG, blur, dilate, edge, accum, maskTo, erode,
             holeNoise, grain, vGrad, roundRect, warpWave, alphaScan, glyphBoxes,
             bez, taperStroke, addFlourish };
  }

  /* ============================================================
   * FONTS
   * Only the families the presets actually use. `src` is null for every one of
   * them today: option C (embedded base64 woff2) drops in here without touching
   * anything else, and `installable` stays the flag that says a family can be
   * fetched through FCFonts instead.
   * ============================================================ */
  const FONT_META = {
    "Bungee":            { weight: 400, src: null, installable: true },
    "Saira Stencil One": { weight: 400, src: null, installable: true },
    "Pacifico":          { weight: 400, src: null, installable: true },
    "Big Shot One":      { weight: 400, src: null, installable: true },
    "Baloo 2":           { weight: 800, src: null, installable: true },
    "Archivo Black":     { weight: 400, src: null, installable: true },
    "Mr Dafoe":          { weight: 400, src: null, installable: true },
  };

  /* The probe has to contain wide, narrow and round glyphs: a string of only
     "iii" measures nearly the same in most faces and reports every font as
     missing. */
  const PROBE = "mmmwwwiiilllWWMMOO08";

  /* Is `family` actually resolving, or is the browser silently substituting?
     Measured, for the reason in the file header — document.fonts.check() says
     `true` for a family that does not exist. */
  function fontAvailable(family, mk, weight) {
    if (!family) return false;
    const w = weight || (FONT_META[family] || {}).weight || 400;
    let x;
    try { x = mk(80, 40).getContext("2d"); } catch (e) { return false; }
    if (!x || typeof x.measureText !== "function") return false;
    const at = stack => { x.font = w + " 100px " + stack; const m = x.measureText(PROBE); return m ? m.width : 0; };
    for (const fb of ["monospace", "serif"]) {
      const base = at(fb);
      const with_ = at('"' + family + '", ' + fb);
      // Disagreeing with EITHER fallback is not enough on its own — but the
      // family only has to differ from one of them to prove it resolved, since
      // it cannot be identical to two fallbacks that differ from each other.
      if (base > 0 && Math.abs(with_ - base) > 0.5) return true;
    }
    return false;
  }

  /* What the caller should show in the panel. `substituted` true means the
     preset is rendering in the wrong typeface and the user needs to be told —
     silently degrading is how a working effect reads as a broken one. */
  function resolveFont(requested, opts) {
    opts = opts || {};
    const mk = opts.makeCanvas || defaultMake;
    const fallback = opts.fallback || "Inter, system-ui, sans-serif";
    const meta = FONT_META[requested] || { weight: 400 };
    if (requested && fontAvailable(requested, mk, meta.weight)) {
      return { requested, actual: requested, weight: meta.weight, substituted: false,
               stack: '"' + requested + '", ' + fallback, installable: !!meta.installable };
    }
    return { requested: requested || null, actual: fallback, weight: meta.weight, substituted: !!requested,
             stack: fallback, installable: !!(meta.installable && requested) };
  }

  /* Ask the browser to actually fetch and decode a face before measuring with
     it. A family declared through an injected <link> is not usable the instant
     the link is added, and measuring during that window lays the mask out in
     the fallback and bakes it into the bitmap. Resolves either way; the caller
     re-checks with resolveFont(). */
  function ensureFont(family, text, doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    if (!family || !d || !d.fonts || typeof d.fonts.load !== "function") return Promise.resolve(false);
    const w = (FONT_META[family] || { weight: 400 }).weight;
    const sample = String(text || "").slice(0, 200).replace(/\s+/g, "") || "Ag";
    return Promise.resolve(d.fonts.load(w + ' 200px "' + family + '"', sample))
      .then(() => true).catch(() => false);
  }

  /* Every family a given set of presets needs — what the "install the lettering
     fonts" action feeds to FCFonts.addGoogle, one call per family. */
  function fontsFor(styles) {
    const want = styles && styles.length ? styles : Object.keys(PRESETS);
    const out = [];
    for (const k of want) {
      const p = PRESETS[k];
      if (p && p.font && out.indexOf(p.font) < 0) out.push(p.font);
    }
    return out;
  }

  /* ============================================================
   * PRESETS — the layer recipes. These, not the pixel helpers, are the thing
   * worth porting; the order and the offsets of the stacked passes are what
   * each look IS.
   * ============================================================ */
  /* `seeded` says whether the SEED changes this preset's picture — i.e. whether
     the Shuffle button has anything to reroll. Six of the nine have no random
     component at all, so Shuffle was a button that did nothing two times out of
     three while its tooltip promised drips, jitter and grain. The host reads
     this to disable it rather than lie.

     The flag is DECLARED here but VERIFIED by measurement:
     letterpress-seed.test.mjs renders every preset at two seeds through the
     recording canvas and requires the output to differ if and only if this says
     it should. So it cannot rot when a preset gains or loses randomness.

     Getting that measurement right needed a second attempt, which is the part
     worth writing down. Comparing op-log NAMES AND ARGUMENTS reported `clay` as
     seed-independent — wrongly. Clay's only random input is grain(), which
     consumes rnd to fill an ImageData and hands it to putImageData; the
     recorder logged that call with no arguments, so a completely different
     noise field was invisible to the instrument. The same blind spot covers
     stencil's holeNoise. The log must therefore carry a CHECKSUM of pixel
     content, or a preset whose randomness is entirely in pixels reads as having
     none. */
  const PRESETS = {
    graffiti: {
      name: "Joyful graffiti", font: "Bungee",
      cols: ["#ffe11a", "#ff1f8f", "#00d9ff", "#170a20"],
      rot: -1.6, ls: 0.015, warp: 0, seeded: true,
      accents: { drips: 4, dots: 6 }, render: renderGraffiti
    },
    stencil: {
      name: "Spray stencil", font: "Saira Stencil One",
      cols: ["#141414", "#2b2b2b", "#000000", "#101010"],
      rot: 0, ls: 0.07, warp: 0, seeded: true, render: renderStencil
    },
    breeze: {
      /* No `accents` here, deliberately. It used to carry
         `accents: { swoosh: true }`, but addAccents implements only `drips` and
         `dots` — there has never been a swoosh branch in it. The brush swoosh
         you can see in this style is drawn inline by renderBreeze itself.

         Removing it costs nothing and changes nothing: the call site already
         guards on `accents.drips || accents.dots`, so addAccents was never
         reached for breeze. I first wrote this comment claiming the flag bought
         a wasted canvas per render, and the test measuring that failed on
         "19 canvases vs 19" — see letterpress-seed.test.mjs. It is removed
         because a config key naming an unimplemented feature is how the next
         person concludes breeze has random accents and marks it `seeded`. */
      name: "Flowing breeze", font: "Pacifico",
      cols: ["#ffffff", "#ff86a8", "#a90f3c", "#1a1015"],
      rot: -2.4, ls: 0, warp: 0, seeded: false, render: renderBreeze
    },
    groovy: {
      name: "Psychedelic 70s", font: "Big Shot One",
      cols: ["#3a2318", "#6b3a1d", "#e2653c", "#f7f1e0"],
      rot: 0, ls: 0.03, warp: 0.4, seeded: false, render: renderGroovy
    },
    clay: {
      name: "Clay balloon", font: "Baloo 2",
      cols: ["#ff85bd", "#f0359a", "#a80f63", "#28001a"],
      rot: 0, ls: 0.02, warp: 0, seeded: true, render: renderClay
    },
    chrome: {
      name: "Liquid chrome", font: "Archivo Black",
      cols: ["#ffffff", "#b9dcff", "#274c78", "#0c1826"],
      rot: 0, skew: -5, ls: 0.01, warp: 0, seeded: false, render: renderChrome
    },
    inkscript: {
      name: "Ink script", font: "Mr Dafoe",
      cols: ["#ffffff", "#18181b", "#dcdcde", "#18181b"],
      rot: -2.2, ls: 0, warp: 0, swash: "wrap", seeded: false, render: renderInkScript
    },
    gold: {
      name: "Glossy gold", font: "Archivo Black",
      cols: ["#ffe483", "#e5a020", "#6d3c00", "#0e5216"],
      rot: 0, skew: -3, ls: 0.01, warp: 0, seeded: false, render: renderChrome
    },
    inked: {
      name: "Inked script", font: "Pacifico",
      cols: ["#ffffff", "#ececed", "#d2d2d6", "#17171a"],
      rot: -2, ls: 0, warp: 0, seeded: false, render: renderInked
    },
  };

  /* ============================================================
   * STAGE BUILD — text to silhouette mask
   * ============================================================ */
  function buildMask(K, W, H, o, p, font) {
    const weight = font.weight || 400;
    const text = (o.text || " ").trim() || " ";
    const c = K.C(W, H), x = K.X(c);
    const setFont = fs => {
      x.font = weight + " " + fs + "px " + font.stack;
      if ("letterSpacing" in x) x.letterSpacing = ((p.ls || 0) * fs).toFixed(2) + "px";
    };

    const probe = 200;
    setFont(probe);
    let m = x.measureText(text);
    const wR = Math.max(0.05, m.width / probe);
    const aR = (m.actualBoundingBoxAscent || probe * 0.75) / probe;
    const dR = (m.actualBoundingBoxDescent || probe * 0.22) / probe;

    const swash = o.swash && o.swash !== "off";
    const availW = W * (swash ? 0.7 : 0.74), availH = H * (swash ? 0.4 : 0.56);
    let fs = Math.min(availW / wR, availH / (aR + dR)) * (o.size || 1);
    fs = Math.max(12, fs);

    setFont(fs);
    m = x.measureText(text);
    const asc = m.actualBoundingBoxAscent || fs * 0.75;
    const desc = m.actualBoundingBoxDescent || fs * 0.22;
    const tw = m.width;

    x.textAlign = "center";
    x.textBaseline = "alphabetic";
    x.fillStyle = "#fff";
    const lift = swash ? -(asc + desc) * 0.16 : 0;
    x.save();
    x.translate(W / 2, H / 2 + lift);
    if (p.rot) x.rotate(p.rot * Math.PI / 180);
    if (p.skew) x.transform(1, 0, Math.tan(-p.skew * Math.PI / 180), 1, 0, 0);
    x.fillText(text, 0, (asc - desc) / 2);
    x.restore();

    const bbox = { x: W / 2 - tw / 2, y: H / 2 + lift - (asc + desc) / 2, w: tw, h: asc + desc };
    return { mask: c, fs, bbox };
  }

  function addAccents(K, mask, fs, rnd, acc, bbox) {
    const o = K.C(mask.width, mask.height), x = K.X(o);
    x.drawImage(mask, 0, 0);
    x.fillStyle = "#fff";

    /* Drips hang off the bottom edge of the silhouette, so where they can go is
       read back from a pixel scan. That makes their placement the one part of
       the pipeline that is not automatically resolution-independent, and the
       studio's version is not: it draws a fresh random number INSIDE an
       accept/reject loop, so a rejected candidate consumes one more value from
       the stream. Change the canvas size and the column list changes length,
       different candidates get rejected, and the stream desynchronises — every
       drip after the first divergence lands somewhere else and comes out a
       different size.

       That is invisible in the studio, which only ever renders at one size. It
       is not invisible here: the whole point of re-rendering at export scale is
       that the 3x PNG is the 1x preview, sharper. Measured before fixing —
       the four drips at 3x came out at 2.96x, 3.00x, 3.01x and 0.91x of their
       1x positions, the last one having jumped to a different letter.

       So every random value is drawn UP FRONT, a fixed count of them, and the
       accept/reject pass consumes none. The candidates are then identical at
       every scale and the only remaining difference is which integer column a
       proportional index rounds to — sub-pixel, and stable. */
    if (acc.drips) {
      const s = K.alphaScan(mask), cols = [];
      for (let i = 0; i < s.bot.length; i++) if (s.bot[i] >= 0) cols.push(i);
      if (cols.length) {
        const cand = [];
        for (let i = 0; i < acc.drips * 6; i++) cand.push([rnd(), rnd(), rnd()]);
        const picked = [];
        for (const [u, wr, lr] of cand) {
          if (picked.length >= acc.drips) break;
          const cx = cols[Math.min(cols.length - 1, Math.floor(u * cols.length))];
          if (picked.some(q => Math.abs(q[0] - cx) < fs * 0.55)) continue;
          picked.push([cx, wr, lr]);
        }
        picked.forEach(([cx, wr, lr]) => {
          const wd = fs * (0.055 + wr * 0.05), r = wd / 2;
          const len = fs * (0.16 + lr * 0.46);
          const y0 = s.bot[cx] - fs * 0.06;
          x.beginPath(); x.rect(cx - r, y0, wd, Math.max(1, len - r)); x.fill();
          x.beginPath(); x.arc(cx, y0 + len - r, r * 1.18, 0, Math.PI * 2); x.fill();
        });
      }
    }
    if (acc.dots) {
      for (let i = 0; i < acc.dots; i++) {
        const side = rnd() < 0.5 ? -1 : 1;
        const px = bbox.x + bbox.w * (rnd() * 1.16 - 0.08);
        const py = bbox.y + (side < 0 ? -fs * (0.1 + rnd() * 0.3) : bbox.h + fs * (0.08 + rnd() * 0.26));
        x.beginPath(); x.arc(px, py, fs * (0.012 + rnd() * 0.035), 0, Math.PI * 2); x.fill();
      }
    }
    return o;
  }

  function makeStage(K, W, H, o, p, font) {
    const base = buildMask(K, W, H, o, p, font);
    let mask = base.mask;
    const fs = base.fs;
    const rnd = mulberry32(hash((o.text || "") + o.style + Math.round(o.seed || 0)));
    if (o.swash && o.swash !== "off") mask = K.addFlourish(mask, fs, base.bbox, o.swash);
    if (o.warp > 0.01) mask = K.warpWave(mask, fs * 0.14 * o.warp, 1.7, fs * 0.05 * o.warp);
    const st = { W, H, fs, mask, bbox: base.bbox, rnd, cols: o.cols, depth: o.depth };
    st.shape = p.accents && (p.accents.drips || p.accents.dots)
      ? addAccents(K, mask, fs, rnd, p.accents, st.bbox) : mask;
    return st;
  }

  /* ============================================================
   * PRESET RENDERERS
   * ============================================================ */
  function renderGraffiti(out, st, K) {
    const mask = st.mask, shape = st.shape, fs = st.fs, b = st.bbox, c = st.cols;
    const sil = K.dilate(shape, fs * 0.055);
    const dep = fs * 0.13 * st.depth, dx = dep * 0.72, dy = dep;

    // neon halo
    out.globalAlpha = 0.85;
    out.drawImage(K.tint(K.blur(K.dilate(sil, fs * 0.02), fs * 0.09), c[1]), 0, 0);
    out.globalAlpha = 0.55;
    out.drawImage(K.tint(K.blur(sil, fs * 0.2), c[2]), 0, 0);
    out.globalAlpha = 1;

    // extrusion
    if (dep > 0.6) {
      const ext = K.accum(sil, dx, dy, Math.max(10, Math.ceil(dep)));
      out.drawImage(K.tintG(ext, x => K.vGrad(x, b, [[0, dk(c[1], 0.55)], [0.6, dk(c[3], 0.1)], [1, dk(c[3], 0.45)]], dep)), 0, 0);
      out.drawImage(K.tint(K.blur(K.edge(K.accum(sil, dx, dy, 12), 0, -fs * 0.02), fs * 0.01), "rgba(255,255,255,.10)"), 0, 0);
    }

    // hard outline + face
    out.drawImage(K.tint(sil, dk(c[3], 0.25)), 0, 0);
    out.drawImage(K.tintG(shape, x => K.vGrad(x, b, [[0, lt(c[0], 0.25)], [0.3, c[0]], [0.56, c[1]], [0.82, c[2]], [1, lt(c[2], 0.35)]])), 0, 0);

    // top gloss + bottom rim
    const gl = K.C(st.W, st.H), gx = K.X(gl);
    const g = gx.createLinearGradient(0, b.y - fs * 0.05, 0, b.y + b.h * 0.5);
    g.addColorStop(0, "rgba(255,255,255,.9)"); g.addColorStop(1, "rgba(255,255,255,0)");
    gx.fillStyle = g; gx.fillRect(0, 0, st.W, st.H);
    out.drawImage(K.maskTo(gl, shape), 0, 0);
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(shape, 0, -fs * 0.05), fs * 0.02), "rgba(20,0,25,.4)"), shape), 0, 0);
  }

  function renderStencil(out, st, K) {
    const mask = st.mask, fs = st.fs, c = st.cols, ink = c[0];
    const boxes = K.glyphBoxes(mask, Math.round(Math.max(2, fs * 0.05)));
    const cards = K.C(st.W, st.H), cx = K.X(cards);
    const lets = K.C(st.W, st.H), lx = K.X(lets);

    boxes.forEach(bx => {
      const pad = fs * 0.15;
      const sx = bx.x0 - pad, sy = bx.y0 - pad;
      const sw = (bx.x1 - bx.x0) + pad * 2, sh = (bx.y1 - bx.y0) + pad * 2;
      const mx = sx + sw / 2, my = sy + sh / 2;
      const ang = (st.rnd() - 0.5) * 0.13, jx = (st.rnd() - 0.5) * fs * 0.04, jy = (st.rnd() - 0.5) * fs * 0.05;

      cx.save();
      cx.translate(mx + jx, my + jy); cx.rotate(ang);
      cx.shadowColor = "rgba(30,24,14,.4)"; cx.shadowBlur = fs * 0.06; cx.shadowOffsetY = fs * 0.022;
      K.roundRect(cx, -sw / 2, -sh / 2, sw, sh, fs * 0.014);
      cx.fillStyle = "#fbf9f3"; cx.fill();
      cx.shadowColor = "transparent";
      cx.globalAlpha = 0.5; cx.strokeStyle = "rgba(120,112,96,.5)"; cx.lineWidth = Math.max(1, fs * 0.004); cx.stroke(); cx.globalAlpha = 1;
      cx.restore();

      lx.save();
      lx.translate(mx + jx, my + jy); lx.rotate(ang);
      lx.drawImage(mask, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
      lx.restore();
    });

    out.drawImage(cards, 0, 0);

    // overspray dust
    out.globalAlpha = 0.5;
    out.drawImage(K.erode(K.tint(K.blur(lets, fs * 0.1), ink), K.holeNoise(st.W, st.H, Math.max(1, fs * 0.013), 0.87, st.rnd)), 0, 0);
    out.globalAlpha = 0.42;
    out.drawImage(K.tint(K.blur(lets, fs * 0.03), ink), 0, 0);
    out.globalAlpha = 1;

    // gritty core
    out.drawImage(K.erode(K.tint(lets, ink), K.holeNoise(st.W, st.H, Math.max(1, fs * 0.006), 0.24, st.rnd)), 0, 0);
    // thin worn patches where the spray skipped the paper
    out.globalAlpha = 0.4;
    out.drawImage(K.maskTo(K.erode(K.tint(lets, lt(ink, 0.62)), K.holeNoise(st.W, st.H, Math.max(1, fs * 0.012), 0.62, st.rnd)), lets), 0, 0);
    out.globalAlpha = 1;
  }

  function renderBreeze(out, st, K) {
    const mask = st.mask, fs = st.fs, b = st.bbox, c = st.cols;
    const ow = fs * 0.024;
    const ink = K.dilate(mask, ow);
    const ring = K.dilate(mask, ow * 2.7);
    const d = fs * 0.04 * (0.45 + st.depth * 0.55);

    out.globalAlpha = 0.3;
    out.drawImage(K.tint(K.blur(ring, fs * 0.05), "#000"), d * 1.5, d * 2.4);
    out.globalAlpha = 1;

    // brush swoosh
    const y = b.y + b.h * 1.02;
    out.save();
    out.beginPath();
    out.moveTo(b.x - fs * 0.12, y);
    out.quadraticCurveTo(b.x + b.w * 0.5, y + fs * 0.2, b.x + b.w + fs * 0.14, y - fs * 0.03);
    out.lineTo(b.x + b.w + fs * 0.18, y + fs * 0.04);
    out.quadraticCurveTo(b.x + b.w * 0.5, y + fs * 0.29, b.x - fs * 0.14, y + fs * 0.06);
    out.closePath();
    out.fillStyle = c[3]; out.fill();
    out.restore();

    out.drawImage(K.tint(ring, c[2]), d * 0.9, d * 1.35);
    out.drawImage(K.tint(ink, c[3]), 0, 0);
    out.drawImage(K.tint(K.dilate(mask, fs * 0.008), "#fffdfd"), 0, 0);
    out.drawImage(K.tintG(mask, x => K.vGrad(x, b, [[0, "#ffffff"], [0.28, lt(c[1], 0.5)], [0.55, c[1]], [0.86, c[2]], [1, dk(c[2], 0.3)]])), 0, 0);

    // glossy streak
    const gl = K.C(st.W, st.H), gx = K.X(gl);
    gx.save();
    gx.translate(b.x + b.w / 2, b.y + b.h * 0.33); gx.rotate(-0.05);
    const g = gx.createLinearGradient(0, -b.h * 0.16, 0, b.h * 0.16);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.45, "rgba(255,255,255,.85)");
    g.addColorStop(0.6, "rgba(255,255,255,.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    gx.fillStyle = g; gx.fillRect(-b.w, -b.h * 0.16, b.w * 2, b.h * 0.32);
    gx.restore();
    out.drawImage(K.maskTo(gl, mask), 0, 0);

    // specular edge
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, fs * 0.012, fs * 0.012), fs * 0.005), "rgba(255,255,255,.95)"), mask), 0, 0);
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, -fs * 0.014, -fs * 0.014), fs * 0.008), rgba(dk(c[2], 0.4), 0.5)), mask), 0, 0);
  }

  /* Sticker-cut lettering: white face, heavy ink outline, hard solid extrusion
     ringed by a white keyline, and a grey offset copy sitting behind it. */
  function renderInked(out, st, K) {
    const mask = st.mask, fs = st.fs, b = st.bbox, c = st.cols;
    const ow = fs * 0.05;            // ink outline weight
    const gap = ow * 0.75;           // white keyline riding the extrusion
    const ink = K.dilate(mask, ow);
    const shell = K.dilate(mask, ow + gap);
    const dep = Math.max(0.001, fs * 0.15 * st.depth);
    const dx = dep * 0.62, dy = dep;
    const steps = Math.max(12, Math.ceil(dep));

    // grey offset copy, swept so it stays attached to the letters
    out.globalAlpha = 0.5;
    out.drawImage(K.tint(K.blur(shell, fs * 0.035), c[2]), dx * 2.4, dy * 2.5);
    out.globalAlpha = 1;
    out.drawImage(K.tint(K.accum(shell, dx * 1.75, dy * 1.75, steps), c[2]), 0, 0);

    // white keyline sweep, then the solid ink extrusion on top of it
    out.drawImage(K.tint(K.accum(shell, dx, dy, steps), lt(c[0], 0.65)), 0, 0);
    out.drawImage(K.tint(K.accum(ink, dx, dy, steps), c[3]), 0, 0);

    // front outline + face
    out.drawImage(K.tint(ink, c[3]), 0, 0);
    out.drawImage(K.tintG(mask, x => K.vGrad(x, b, [[0, c[0]], [0.62, c[0]], [1, c[1]]])), 0, 0);

    // faint modelling so the monoline strokes read as ribbon, not flat fill
    const d = fs * 0.02;
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, -d, -d), d * 0.9), rgba(c[2], 0.55)), mask), 0, 0);
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, d * 0.8, d * 0.8), d * 0.7), "rgba(255,255,255,.75)"), mask), 0, 0);
  }

  function renderGroovy(out, st, K) {
    const mask = st.mask, fs = st.fs, b = st.bbox, c = st.cols;
    const r1 = K.dilate(mask, fs * 0.048);
    const r2 = K.dilate(mask, fs * 0.1);
    const r3 = K.dilate(mask, fs * 0.155);
    const d = fs * 0.05 * (0.35 + st.depth * 0.65);

    out.globalAlpha = 0.26;
    out.drawImage(K.tint(K.blur(r3, fs * 0.05), "#000"), d * 0.9, d * 1.8);
    out.globalAlpha = 1;

    out.drawImage(K.tint(r3, c[2]), d * 0.55, d * 1.0);
    out.drawImage(K.tint(r2, dk(c[2], 0.55)), 0, 0);
    out.drawImage(K.tint(r1, c[3]), 0, 0);
    out.drawImage(K.tintG(mask, x => K.vGrad(x, b, [[0, lt(c[0], 0.28)], [0.45, c[0]], [1, c[1]]])), 0, 0);

    // sticker sheen
    const gl = K.C(st.W, st.H), gx = K.X(gl);
    const g = gx.createLinearGradient(0, b.y, 0, b.y + b.h * 0.42);
    g.addColorStop(0, "rgba(255,255,255,.3)"); g.addColorStop(1, "rgba(255,255,255,0)");
    gx.fillStyle = g; gx.fillRect(0, 0, st.W, st.H);
    out.drawImage(K.maskTo(gl, mask), 0, 0);
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, 0, -fs * 0.03), fs * 0.015), "rgba(0,0,0,.3)"), mask), 0, 0);
  }

  function renderClay(out, st, K) {
    const fs = st.fs, b = st.bbox, c = st.cols;
    const puff = K.dilate(st.mask, fs * 0.032);
    const d = fs * 0.055 * (0.55 + st.depth * 0.45);

    // contact shadow
    out.globalAlpha = 0.55;
    out.drawImage(K.tint(K.blur(puff, fs * 0.09), "#000"), d * 0.4, d * 1.9);
    out.globalAlpha = 1;

    out.drawImage(K.tintG(puff, x => K.vGrad(x, b, [[0, lt(c[0], 0.18)], [0.5, c[1]], [1, dk(c[2], 0.1)]])), 0, 0);

    // occlusion inside bottom-right
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(puff, -d, -d), d * 0.95), rgba(dk(c[2], 0.6), 0.9)), puff), 0, 0);
    // light wrap top-left
    out.globalCompositeOperation = "screen";
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(puff, d * 0.85, d * 0.85), d * 0.9), rgba(lt(c[0], 0.65), 0.5)), puff), 0, 0);
    out.globalCompositeOperation = "source-over";

    // soft key highlight
    const hl = K.C(st.W, st.H), hx = K.X(hl);
    const cxp = b.x + b.w * 0.3, cyp = b.y + b.h * 0.16;
    const rg = hx.createRadialGradient(cxp, cyp, 0, cxp, cyp, Math.max(b.w, b.h) * 0.62);
    rg.addColorStop(0, "rgba(255,255,255,.42)");
    rg.addColorStop(0.55, "rgba(255,255,255,.1)");
    rg.addColorStop(1, "rgba(255,255,255,0)");
    hx.fillStyle = rg; hx.fillRect(0, 0, st.W, st.H);
    out.drawImage(K.maskTo(hl, puff), 0, 0);

    // bounce light along the bottom
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(puff, 0, d * 1.3), d * 0.8), rgba(lt(c[0], 0.8), 0.35)), puff), 0, 0);

    // foam grain
    out.globalCompositeOperation = "overlay";
    out.globalAlpha = 0.2;
    out.drawImage(K.maskTo(K.grain(st.W, st.H, Math.max(1, fs * 0.007), st.rnd), puff), 0, 0);
    out.globalAlpha = 1;
    out.globalCompositeOperation = "source-over";
  }

  function renderChrome(out, st, K) {
    const mask = st.mask, fs = st.fs, b = st.bbox, c = st.cols;
    const key = K.dilate(mask, fs * 0.042);
    const dep = fs * 0.14 * st.depth, dx = dep * 0.78, dy = dep;

    out.globalAlpha = 0.5;
    out.drawImage(K.tint(K.blur(key, fs * 0.07), "#000"), dx * 1.1, dy * 1.4);
    out.globalAlpha = 1;

    if (dep > 0.6) {
      const ext = K.accum(key, dx, dy, Math.max(10, Math.ceil(dep)));
      out.drawImage(K.tintG(ext, x => K.vGrad(x, b, [[0, lt(c[3], 0.3)], [0.5, c[3]], [1, dk(c[3], 0.5)]], dep)), 0, 0);
      out.drawImage(K.maskTo(K.tint(K.blur(K.edge(ext, -dx * 0.15, -dy * 0.15), fs * 0.01), "rgba(255,255,255,.16)"), ext), 0, 0);
    }

    // white keyline, dark seam, metal face
    out.drawImage(K.tintG(key, x => K.vGrad(x, b, [[0, "#ffffff"], [0.55, "#f4f4f2"], [1, lt(c[3], 0.5)]])), 0, 0);
    out.drawImage(K.tint(K.dilate(mask, fs * 0.016), dk(c[2], 0.45)), 0, 0);
    out.drawImage(K.tintG(mask, x => K.vGrad(x, b, [
      [0, lt(c[0], 0.35)], [0.16, c[0]], [0.4, c[1]], [0.49, dk(c[2], 0.25)],
      [0.55, c[1]], [0.78, lt(c[0], 0.1)], [1, dk(c[1], 0.3)]
    ])), 0, 0);

    // bevel
    const d = fs * 0.015;
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, d, d), d * 0.55), "rgba(255,255,255,.92)"), mask), 0, 0);
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, -d, -d), d * 0.6), "rgba(0,0,0,.5)"), mask), 0, 0);

    // horizon glare
    const gl = K.C(st.W, st.H), gx = K.X(gl);
    gx.save();
    gx.translate(b.x + b.w / 2, b.y + b.h * 0.3); gx.rotate(-0.1);
    const g = gx.createLinearGradient(0, -b.h * 0.13, 0, b.h * 0.13);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,.6)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    gx.fillStyle = g; gx.fillRect(-b.w, -b.h * 0.13, b.w * 2, b.h * 0.26);
    gx.restore();
    out.drawImage(K.maskTo(gl, mask), 0, 0);
  }

  function renderInkScript(out, st, K) {
    const mask = st.mask, fs = st.fs, b = st.bbox, c = st.cols;
    const ow = fs * 0.05;                                  // outline weight
    const sil = K.dilate(mask, ow);
    const dep = fs * 0.11 * st.depth, dx = dep * 0.85, dy = dep * 0.8;

    // the whole extruded mass, so the keyline and paper shadow follow the sweep
    const body = dep > 0.5 ? K.accum(sil, dx, dy, Math.max(10, Math.ceil(dep))) : sil;
    const keyline = K.dilate(body, ow * 0.6);

    // flat paper shadow, cast further out
    out.drawImage(K.tint(keyline, c[2]), dx * 0.55 + fs * 0.02, dy * 0.6 + fs * 0.03);
    // white separating keyline
    out.drawImage(K.tint(keyline, lt(c[0], 0.85)), 0, 0);
    // solid ink extrusion + front outline
    out.drawImage(K.tintG(body, x => K.vGrad(x, b, [[0, lt(c[3], 0.08)], [1, dk(c[3], 0.25)]], dep)), 0, 0);
    out.drawImage(K.tint(sil, c[1]), 0, 0);
    // face
    out.drawImage(K.tintG(mask, x => K.vGrad(x, b, [[0, lt(c[0], 0.6)], [0.6, c[0]], [1, dk(c[0], 0.05)]])), 0, 0);
    // faint contact shading inside the strokes, bottom-right
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, -fs * 0.022, -fs * 0.022), fs * 0.014), rgba(c[1], 0.16)), mask), 0, 0);
    // crisp highlight along the top-left of each stroke
    out.drawImage(K.maskTo(K.tint(K.blur(K.edge(mask, fs * 0.012, fs * 0.012), fs * 0.004), "rgba(255,255,255,.75)"), mask), 0, 0);
  }

  /* ============================================================
   * ENTRY POINTS
   * ============================================================ */

  const defaultMake = (w, h) => {
    if (typeof document === "undefined") throw new Error("FCLetter: no document — pass opts.makeCanvas");
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    return c;
  };

  /* Fill in every default a render needs, from the preset then from the
     supplied settings. Split out of render() because the CACHE KEY has to be
     built from the same resolved values — keying on the raw settings object
     would miss a change that only moves a preset default, and keying on a
     stringified partial would re-render on every mouse move. */
  function settings(opts) {
    opts = opts || {};
    const style = PRESETS[opts.style] ? opts.style : "graffiti";
    const p = PRESETS[style];
    const cols = (Array.isArray(opts.cols) && opts.cols.length === 4) ? opts.cols.slice() : p.cols.slice();
    return {
      style,
      text: String(opts.text == null ? "" : opts.text),
      font: opts.font || p.font,
      size: num(opts.size, 1, 0.2, 3),
      depth: num(opts.depth, 1, 0, 2),
      warp: num(opts.warp, p.warp || 0, 0, 1),
      swash: opts.swash || p.swash || "off",
      seed: Math.round(num(opts.seed, 1, 0, 1e9)),
      cols,
    };
  }
  function num(v, d, lo, hi) {
    const n = typeof v === "number" && isFinite(v) ? v : d;
    return Math.max(lo, Math.min(hi, n));
  }

  /* A stable identity for a rendered bitmap. Everything that changes a pixel is
     in here and nothing else is — the shape's id and position are deliberately
     absent, so moving a shape reuses its bitmap instead of re-running 100
     canvas passes inside the drag. */
  function cacheKey(opts) {
    const s = settings(opts);
    return [s.style, s.font, s.text, s.size, s.depth, s.warp, s.swash, s.seed,
            s.cols.join(","), Math.round(opts.w || 0), Math.round(opts.h || 0),
            +(opts.scale || 1)].join("|");
  }

  /* Render one text shape's effect.
     Returns { canvas, font, fs, bbox, w, h } — not the bare canvas the handoff
     sketched, because the caller has to be able to SAY which typeface actually
     came out. See the font note in the file header. */
  function render(opts) {
    opts = opts || {};
    const mk = opts.makeCanvas || defaultMake;
    const o = settings(opts);
    const scale = Math.max(0.05, Math.min(12, +opts.scale || 1));
    const W = Math.max(8, Math.round((opts.w || 320) * scale));
    const H = Math.max(8, Math.round((opts.h || 160) * scale));

    const font = resolveFont(o.font, { makeCanvas: mk, fallback: opts.fallback });
    const K = makeKit(mk);
    const p = PRESETS[o.style];

    const cv = K.C(W, H);
    const out = K.X(cv);
    out.clearRect(0, 0, W, H);
    const st = makeStage(K, W, H, o, p, font);
    p.render(out, st, K);
    out.globalCompositeOperation = "source-over";
    out.globalAlpha = 1;

    return { canvas: cv, font, fs: st.fs, bbox: st.bbox, w: W, h: H, style: o.style, settings: o };
  }

  /* Does Shuffle have anything to do for this style? Read from the preset's
     own `seeded` flag rather than kept as a second list here, so there is one
     place to be wrong and a test sitting on it. An unknown style answers false:
     a Shuffle that is greyed out when it should not be is a smaller failure
     than one that promises a reroll and delivers nothing, which is the bug
     this exists to close. */
  function isSeeded(style) {
    const p = PRESETS[style];
    return !!(p && p.seeded);
  }

  root.FCLetter = {
    PRESETS, FONT_META, PROBE,
    render, settings, cacheKey, isSeeded,
    resolveFont, ensureFont, fontAvailable, fontsFor,
    makeKit, makeStage, buildMask,
    scanAlpha, boxesFromScan,
    mix, dk, lt, rgba, rgbOf, hexOf, mulberry32, hash,
  };
})(typeof window !== "undefined" ? window : globalThis);

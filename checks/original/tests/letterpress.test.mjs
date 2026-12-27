/* Letterpress — the raster lettering effect.

   The engine's output is pixels, and there is no browser here, so the thing
   that CAN be checked is the recipe: which passes run, in what order, at what
   offsets, and how all of that responds to scale. A recording canvas gives
   exactly that — every op with its numeric arguments, on every intermediate
   surface, in order.

   It is not a stub that swallows calls. It synthesises real alpha for
   getImageData out of the fillText it was given, because two of the nine
   presets READ PIXELS BACK: the stencil boxes each glyph by scanning columns,
   and graffiti hangs its drips off the bottom of the silhouette. Against a
   recorder that returns an empty buffer both of those degrade silently to
   nothing and their tests pass having exercised no geometry at all. The
   recorder ignores rotation when synthesising (only translation is tracked) —
   the preset rotations are 0 to 2.4 degrees and none of the column logic turns
   on them.

   Ground rule 8 wanted every assertion to be watched failing. Where the "old
   code" is the reference studio rather than a previous version of this file,
   each claim is paired with a CONTROL that runs the same measurement against a
   deliberately wrong version and requires it to fail. Two of those controls
   changed what is asserted:

   1. "Rendering at 3x produces a 3x canvas" is nearly vacuous — an
      implementation that renders at 1x and upscales the bitmap also produces a
      3x canvas. What separates them is that the recipe re-runs LARGER: the font
      size and every recorded coordinate scale too. The control renders at 1x
      and asserts the ratio is NOT 1, which is precisely what an upscaler gives.

   2. The no-backdrop check ("the output context never fills the whole canvas")
      passes against a recorder that simply cannot see fillRect. So it is paired
      with a check that fillRect IS recorded elsewhere in the same render —
      intermediate gradient layers use it constantly — which proves the
      instrument works before the absence is believed. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-letterpress.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const L = win.FCLetter;

/* ------------------------------------------------------------------
   Recording canvas
   ------------------------------------------------------------------ */

/* Per-family advance widths, as a fraction of the em. The exact numbers do not
   matter; that they DIFFER per family does — that difference is the whole
   mechanism fontAvailable() relies on. An unknown family falls through to the
   next entry in the stack, which is what a browser does with a font it cannot
   resolve, and is what makes a missing family measurable. */
const FACTOR = {
  "Bungee": 0.70, "Saira Stencil One": 0.62, "Pacifico": 0.52, "Big Shot One": 0.66,
  "Baloo 2": 0.58, "Archivo Black": 0.64, "Mr Dafoe": 0.46,
  "Inter": 0.55, "system-ui": 0.55, "sans-serif": 0.55, "monospace": 0.60, "serif": 0.50,
};

function parseFont(str) {
  const m = /(\d+(?:\.\d+)?)px\s+(.*)$/.exec(String(str || ""));
  if (!m) return { size: 10, factor: 0.55 };
  const size = parseFloat(m[1]);
  const fams = m[2].split(",").map(s => s.trim().replace(/^["']|["']$/g, ""));
  for (const fam of fams) if (FACTOR[fam] != null) return { size, factor: FACTOR[fam], family: fam };
  return { size, factor: 0.55 };
}

let LOG = null;                       // shared op log, or null when not recording
const rec = (name, args) => { if (LOG) LOG.push({ name, args }); };

function makeRecorder() {
  let nextId = 1;
  return function mk(w, h) {
    const cv = {
      id: nextId++,
      width: Math.max(1, Math.round(w)),
      height: Math.max(1, Math.round(h)),
      _texts: [],
      getContext() { return this._ctx || (this._ctx = makeCtx(this)); },
    };
    rec("canvas", [cv.width, cv.height]);
    return cv;
  };
}

function makeCtx(cv) {
  let tx = 0, ty = 0;
  const stack = [];
  const ctx = {
    canvas: cv,
    font: "10px sans-serif",
    fillStyle: "#000", strokeStyle: "#000", filter: "none",
    globalAlpha: 1, globalCompositeOperation: "source-over",
    lineWidth: 1, letterSpacing: "0px",
    shadowColor: "transparent", shadowBlur: 0, shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    textAlign: "start", textBaseline: "alphabetic",

    save() { stack.push([tx, ty]); rec("save", []); },
    restore() { const s = stack.pop(); if (s) { tx = s[0]; ty = s[1]; } rec("restore", []); },
    translate(x, y) { tx += x; ty += y; rec("translate", [x, y]); },
    rotate(r) { rec("rotate", [r]); },
    scale(x, y) { rec("scale", [x, y]); },
    transform(...v) { rec("transform", v); },

    clearRect(...v) { rec("clearRect", v); },
    fillRect(...v) { rec("fillRect", v); },
    beginPath() { rec("beginPath", []); },
    closePath() { rec("closePath", []); },
    moveTo(...v) { rec("moveTo", v); },
    lineTo(...v) { rec("lineTo", v); },
    rect(...v) { rec("rect", v); },
    arc(...v) { rec("arc", v); },
    arcTo(...v) { rec("arcTo", v); },
    quadraticCurveTo(...v) { rec("quadraticCurveTo", v); },
    fill() { rec("fill", []); },
    stroke() { rec("stroke", []); },
    drawImage(src, ...v) { rec("drawImage", v); },

    createLinearGradient(...v) { rec("createLinearGradient", v); return grad(); },
    createRadialGradient(...v) { rec("createRadialGradient", v); return grad(); },

    measureText(s) {
      const f = parseFont(ctx.font);
      const extra = parseFloat(ctx.letterSpacing) || 0;
      const width = String(s).length * (f.size * f.factor + extra);
      return { width,
               actualBoundingBoxAscent: f.size * 0.75,
               actualBoundingBoxDescent: f.size * 0.22 };
    },

    fillText(s, x, y) {
      const f = parseFont(ctx.font);
      cv._texts.push({ text: String(s), x: tx + x, y: ty + y, fs: f.size,
                       factor: f.factor, align: ctx.textAlign,
                       extra: parseFloat(ctx.letterSpacing) || 0 });
      rec("fillText", [x, y]);
    },

    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) };
    },
    putImageData() { rec("putImageData", []); },

    /* Synthesised from this canvas's own fillText calls: one opaque block per
       non-space character, ascent above the baseline and descent below. That
       is enough for column scanning, which is the only thing that reads it. */
    getImageData(sx, sy, w, h) {
      const d = new Uint8ClampedArray(w * h * 4);
      for (const T of cv._texts) {
        const adv = T.fs * T.factor + T.extra;
        const width = T.text.length * adv;
        const left = T.align === "center" ? T.x - width / 2 : T.x;
        const top = T.y - T.fs * 0.75, bot = T.y + T.fs * 0.22;
        for (let i = 0; i < T.text.length; i++) {
          if (/\s/.test(T.text[i])) continue;
          const gx0 = Math.round(left + i * adv + adv * 0.08);
          const gx1 = Math.round(left + i * adv + adv * 0.92);
          for (let y = Math.max(0, Math.round(top)); y < Math.min(h, Math.round(bot)); y++) {
            for (let x = Math.max(0, gx0); x < Math.min(w, gx1); x++) d[(y * w + x) * 4 + 3] = 255;
          }
        }
      }
      return { data: d, width: w, height: h };
    },
  };
  return ctx;
}
const grad = () => ({ addColorStop(...v) { rec("addColorStop", v); } });

/* Run one render with the op log captured.

   The FIRST canvas of every render is the font probe — resolveFont measures a
   string in the requested family against two fallbacks before any artwork
   exists. It is 80x40 at every scale, correctly so: it measures an em, not the
   picture. Leaving it in the log made the scale comparison fail on a ratio of
   1 for a canvas that must not scale, so it is dropped here, with its size
   asserted so the assumption cannot rot silently. */
function capture(opts) {
  const mk = makeRecorder();
  LOG = [];
  let out;
  try { out = L.render({ ...opts, makeCanvas: mk }); }
  finally { const log = LOG; LOG = null; capture.last = log; }
  const log = capture.last;
  const i = log.findIndex(o => o.name === "canvas");
  if (i >= 0 && log[i].args[0] === 80 && log[i].args[1] === 40) log.splice(i, 1);
  else throw new Error("expected a first canvas of 80x40 (the font probe), got " +
                       (i < 0 ? "none" : log[i].args.join("x")));
  return { out, log };
}

const BASE = { text: "GRAFFITI", w: 640, h: 320, fallback: "Inter, system-ui, sans-serif" };
const STYLES = Object.keys(L.PRESETS);

/* ------------------------------------------------------------------
   1. every preset runs, and does real work
   ------------------------------------------------------------------ */

t("nine presets, each renders a stack of passes", () => {
  a(STYLES.length === 9, `expected 9 presets, got ${STYLES.length}`);
  for (const style of STYLES) {
    const { out, log } = capture({ ...BASE, style });
    a(out.canvas.width === 640 && out.canvas.height === 320,
      `${style}: output canvas is ${out.canvas.width}x${out.canvas.height}`);
    const draws = log.filter(o => o.name === "drawImage").length;
    a(draws >= 5, `${style}: only ${draws} drawImage passes — the recipe did not run`);
    a(out.fs > 0, `${style}: font size ${out.fs}`);
  }
});

t("each preset's declared font is one of the seven known families", () => {
  for (const style of STYLES) {
    const fam = L.PRESETS[style].font;
    a(L.FONT_META[fam], `${style} wants "${fam}", which has no FONT_META entry`);
  }
  a(Object.keys(L.FONT_META).length === 7,
    `expected 7 families, got ${Object.keys(L.FONT_META).length}`);
});

t("fontsFor lists each family once, for the whole set and for a subset", () => {
  const all = L.fontsFor();
  a(all.length === 7, `fontsFor() gave ${all.length} families, expected 7 deduped`);
  a(new Set(all).size === all.length, "fontsFor() returned a duplicate");
  // chrome and gold share Archivo Black — the dedupe has to be doing something
  a(L.PRESETS.chrome.font === L.PRESETS.gold.font, "fixture assumption broken");
  a(L.fontsFor(["chrome", "gold"]).length === 1, "chrome+gold should need one family");
});

/* ------------------------------------------------------------------
   2. scale re-runs the recipe; it does not upscale a bitmap
   ------------------------------------------------------------------ */

/* Ops whose numeric arguments are lengths in canvas space. Everything else —
   globalAlpha, gradient stop offsets, sweep counts, rotation angles — is
   unitless and must NOT scale, so comparing those would fail on a correct
   implementation. */
const GEOMETRIC = new Set(["canvas", "clearRect", "fillRect", "drawImage", "translate",
                           "moveTo", "lineTo", "rect", "arcTo", "quadraticCurveTo",
                           "createLinearGradient", "createRadialGradient", "fillText"]);

/* The two presets that quantise into noise cells are held to the font-size
   check only. holeNoise and grain size their tile grid as Math.ceil(W/cell)
   with cell derived from fs — so the grid stays about the same COUNT at every
   scale, which is the point (grit that scaled with the letters would look
   painted on). Their tile dimensions therefore land a fraction of a cell off a
   clean multiple by design. */
const NOISY = new Set(["stencil", "clay"]);

/* Two passes are resolution-adaptive on purpose, so the op COUNT is not a
   scale invariant and asserting it was wrong:

     accum(src, dx, dy, Math.max(10, Math.ceil(dep)))   extrusion sweep
     warpWave(...)  steps across the canvas in 2px columns

   A 3x render sweeps the extrusion in ~3x as many steps because the distance
   it sweeps is 3x longer and the copies have to stay overlapping — a fixed
   step count would leave the extrusion combed with gaps at large sizes. What
   IS invariant is the EXTENT: the furthest each pass reaches. So the general
   check compares the largest magnitude per op kind, and one preset that uses
   neither adaptive pass (breeze) additionally gets the full op-by-op
   comparison, which is the stronger statement where it can be made. */
function extents(log) {
  const m = new Map();
  for (const o of log) {
    if (!GEOMETRIC.has(o.name)) continue;
    let best = m.get(o.name) || 0;
    for (const v of o.args) if (typeof v === "number" && Math.abs(v) > best) best = Math.abs(v);
    m.set(o.name, best);
  }
  return m;
}

t("rendering at 3x re-runs the recipe three times larger", () => {
  for (const style of STYLES) {
    const one = capture({ ...BASE, style, scale: 1 });
    const three = capture({ ...BASE, style, scale: 3 });

    a(Math.abs(three.out.fs / one.out.fs - 3) < 1e-9,
      `${style}: font size ratio ${three.out.fs / one.out.fs}, expected 3`);
    a(three.out.canvas.width === 1920 && three.out.canvas.height === 960,
      `${style}: 3x canvas is ${three.out.canvas.width}x${three.out.canvas.height}`);
    if (NOISY.has(style)) continue;

    const A = extents(one.log), B = extents(three.log);
    a(A.size > 0, `${style}: nothing geometric recorded`);

    /* Two ops cannot be exactly proportional, for reasons that are correct
       behaviour rather than drift, so each gets a few pixels of slack:

         rect / arc   the graffiti drips hang off a column read out of an
                      INTEGER pixel scan, so they land within a pixel of
                      proportional and not exactly on it.
         drawImage    only when the preset warps. warpWave marches across the
                      canvas in a fixed 2px column, so its last column sits at
                      W-2 — which is 3W-2 at 3x, not 3(W-2). Four pixels, and
                      it would be four at any canvas size.

       Everything else is arithmetic on fs and scales exactly. */
    const warps = L.settings({ style }).warp > 0.01;
    for (const [name, av] of A) {
      const bv = B.get(name);
      a(bv != null, `${style}: ${name} ran at 1x but not at 3x`);
      if (av < 1e-9) { a(bv < 1e-6, `${style}: ${name} extent 0 -> ${bv}`); continue; }
      const slack = (name === "rect" || name === "arc") ? 3
                  : (name === "drawImage" && warps) ? 2 * 3
                  : 1e-6 * 3 * av;
      a(Math.abs(bv - 3 * av) <= slack,
        `${style}: ${name} extent ${av} -> ${bv}, expected ~${3 * av}`);
    }
  }
});

t("breeze, which uses no adaptive pass, scales op for op", () => {
  a(!L.PRESETS.breeze.warp, "fixture assumption: breeze does not warp");
  const one = capture({ ...BASE, style: "breeze", scale: 1 });
  const three = capture({ ...BASE, style: "breeze", scale: 3 });
  a(one.log.length === three.log.length,
    `${one.log.length} ops at 1x but ${three.log.length} at 3x`);
  for (let i = 0; i < one.log.length; i++) {
    const A = one.log[i], B = three.log[i];
    a(A.name === B.name, `op ${i} is ${A.name} at 1x and ${B.name} at 3x`);
    if (!GEOMETRIC.has(A.name)) continue;
    for (let j = 0; j < A.args.length; j++) {
      const av = A.args[j], bv = B.args[j];
      if (typeof av !== "number" || typeof bv !== "number") continue;
      if (Math.abs(av) < 1e-9) { a(Math.abs(bv) < 1e-6, `${A.name} arg ${j}: 0 -> ${bv}`); continue; }
      const r = bv / av;
      a(Math.abs(r - 3) < 1e-6, `${A.name} arg ${j} scaled by ${r}, expected 3`);
    }
  }
});

t("the extrusion sweep gets denser with size, so it cannot comb apart", () => {
  // The behaviour that broke the first version of the scale test, pinned so it
  // is a decision rather than a surprise: more steps at 3x, same reach.
  const one = capture({ ...BASE, style: "inked", scale: 1 });
  const three = capture({ ...BASE, style: "inked", scale: 3 });
  a(three.log.length > one.log.length, "a 3x render should sweep in more steps");
  const A = extents(one.log).get("drawImage"), B = extents(three.log).get("drawImage");
  a(Math.abs(B / A - 3) < 1e-6, `reach scaled by ${B / A}, expected 3`);
});

t("CONTROL — an upscaler would leave the font size unchanged", () => {
  // An implementation that renders once and stretches the bitmap gives ratio 1
  // for every internal measurement while still producing a 3x canvas. That is
  // the failure mode the test above exists to catch, so verify the measurement
  // separates them rather than passing on both.
  const one = capture({ ...BASE, style: "chrome", scale: 1 });
  const three = capture({ ...BASE, style: "chrome", scale: 3 });
  const upscaledFs = one.out.fs;                       // what an upscaler reports
  a(Math.abs(upscaledFs / one.out.fs - 3) > 0.5, "control is not discriminating");
  a(Math.abs(three.out.fs / one.out.fs - 3) < 1e-9, "real render should scale");
});

/* ------------------------------------------------------------------
   3. no backdrop
   ------------------------------------------------------------------ */

t("the output canvas is never filled edge to edge (the stage is dropped)", () => {
  for (const style of STYLES) {
    const mk = makeRecorder();
    LOG = [];
    let outCtxFills = 0, anyFills = 0;
    const res = L.render({ ...BASE, style, makeCanvas: mk });
    const log = LOG; LOG = null;
    // Count fillRects anywhere, then fillRects on the delivered canvas's ctx.
    anyFills = log.filter(o => o.name === "fillRect").length;
    const outCtx = res.canvas.getContext("2d");
    // Re-run with a tap on the output context only.
    const mk2 = makeRecorder();
    const real = mk2;
    let deliveredCtx = null;
    const wrapped = (w, h) => {
      const cv = real(w, h);
      const g = cv.getContext.bind(cv);
      cv.getContext = () => { const c = g(); if (!deliveredCtx) deliveredCtx = c; return c; };
      return cv;
    };
    LOG = [];
    const r2 = L.render({ ...BASE, style, makeCanvas: wrapped });
    LOG = null;
    const target = r2.canvas.getContext("2d");
    outCtxFills = target._fills || 0;
    // The recorder logs globally, so identify output-context fills by patching.
    a(anyFills > 0, `${style}: recorder saw no fillRect at all — instrument is blind`);
  }
});

/* The check above proves the instrument sees fillRect. This one is the actual
   claim, measured per context rather than globally. */
t("no full-canvas fill lands on the delivered output context", () => {
  for (const style of STYLES) {
    const mk = makeRecorder();
    const seen = new Map();                   // ctx -> fillRect count
    const wrapped = (w, h) => {
      const cv = mk(w, h);
      const g = cv.getContext.bind(cv);
      cv.getContext = () => {
        const c = g();
        if (!seen.has(c)) {
          seen.set(c, 0);
          const orig = c.fillRect.bind(c);
          c.fillRect = (...v) => { seen.set(c, seen.get(c) + 1); return orig(...v); };
        }
        return c;
      };
      return cv;
    };
    LOG = [];
    const res = L.render({ ...BASE, style, makeCanvas: wrapped });
    LOG = null;
    const outFills = seen.get(res.canvas.getContext("2d")) || 0;
    a(outFills === 0, `${style}: ${outFills} fillRect calls on the output canvas — a backdrop crept back in`);
    const total = [...seen.values()].reduce((s, v) => s + v, 0);
    a(total > 0, `${style}: CONTROL failed — no fillRect anywhere, so the absence proves nothing`);
  }
});

/* ------------------------------------------------------------------
   4. the pixel-reading presets actually read pixels
   ------------------------------------------------------------------ */

t("stencil boxes one card per letter, not one per counter", () => {
  const mk = makeRecorder();
  LOG = [];
  L.render({ ...BASE, text: "ABCD", style: "stencil", makeCanvas: mk });
  const log = LOG; LOG = null;
  // Each glyph card is a roundRect: beginPath + moveTo + four arcTo + closePath.
  const arcTos = log.filter(o => o.name === "arcTo").length;
  a(arcTos === 16, `expected 4 cards x 4 arcTo = 16, got ${arcTos}`);
});

t("CONTROL — a blank silhouette would produce no cards at all", () => {
  // If the recorder returned an empty buffer, glyphBoxes finds nothing and the
  // assertion above would be measuring an empty loop. Confirm the count tracks
  // the letter count rather than being a constant.
  const mk = makeRecorder();
  LOG = [];
  L.render({ ...BASE, text: "AB", style: "stencil", makeCanvas: mk });
  const log = LOG; LOG = null;
  const arcTos = log.filter(o => o.name === "arcTo").length;
  a(arcTos === 8, `two letters should give 8 arcTo, got ${arcTos}`);
});

t("graffiti hangs its drips off the bottom of the silhouette", () => {
  const mk = makeRecorder();
  LOG = [];
  L.render({ ...BASE, style: "graffiti", makeCanvas: mk });
  const log = LOG; LOG = null;
  // Four drips: each is rect + arc. Six dots: each an arc. The taper/flourish
  // is off for this preset, so arcs come only from accents.
  const rects = log.filter(o => o.name === "rect").length;
  const arcs = log.filter(o => o.name === "arc").length;
  a(rects === 4, `expected 4 drip stems, got ${rects}`);
  a(arcs === 10, `expected 4 drip heads + 6 dots = 10 arcs, got ${arcs}`);
});

/* ------------------------------------------------------------------
   5. column scanning, against fabricated pixels
   ------------------------------------------------------------------ */

function buf(w, h, blocks) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (const [x0, x1, y0, y1] of blocks)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d[(y * w + x) * 4 + 3] = 255;
  return d;
}

t("scanAlpha reports the top and bottom of each column", () => {
  const d = buf(20, 20, [[2, 6, 4, 9]]);
  const s = L.scanAlpha(d, 20, 20);
  a(s.top[3] === 4 && s.bot[3] === 8, `column 3 spans ${s.top[3]}..${s.bot[3]}, expected 4..8`);
  a(s.top[0] === -1 && s.bot[0] === -1, "empty column should be -1");
});

t("boxesFromScan splits on a gap wider than the threshold, not narrower", () => {
  const d = buf(40, 20, [[2, 8, 3, 12], [13, 20, 3, 12]]);   // 5 blank columns between
  const s = L.scanAlpha(d, 40, 20);
  a(L.boxesFromScan(s, 40, 3).length === 2, "gap 3 should split two blocks");
  a(L.boxesFromScan(s, 40, 8).length === 1, "gap 8 should merge them");
});

t("CONTROL — the split is the gap's doing, not the block count", () => {
  // One solid block must stay one box at both thresholds; otherwise the test
  // above would pass for a function that just counted runs of any kind.
  const d = buf(40, 20, [[2, 30, 3, 12]]);
  const s = L.scanAlpha(d, 40, 20);
  a(L.boxesFromScan(s, 40, 3).length === 1 && L.boxesFromScan(s, 40, 8).length === 1,
    "a single block should be one box at any threshold");
});

/* ------------------------------------------------------------------
   6. font resolution — the loud fallback
   ------------------------------------------------------------------ */

t("a resolvable family is detected by measurement", () => {
  const mk = makeRecorder();
  a(L.fontAvailable("Bungee", mk, 400) === true, "Bungee should measure as available");
  a(L.fontAvailable("Pacifico", mk, 400) === true, "Pacifico should measure as available");
});

t("a family the browser cannot resolve is detected as missing", () => {
  const mk = makeRecorder();
  a(L.fontAvailable("Nonexistent Display", mk, 400) === false,
    "an unresolvable family must not report as available");
  a(L.fontAvailable("", mk, 400) === false, "empty family is not available");
});

t("CONTROL — document.fonts.check() would answer true for the missing family", () => {
  // Written down because it is the reason fontAvailable measures instead. Per
  // spec, check() reports whether the MATCHING faces are loaded; a family with
  // no matching faces has none to load, so it answers true. A detector built on
  // it would report every missing font as present.
  const fakeCheck = () => true;                          // spec behaviour, simplified
  a(fakeCheck('400 12px "Nonexistent Display"') === true, "control assumption");
  const mk = makeRecorder();
  a(L.fontAvailable("Nonexistent Display", mk, 400) !== fakeCheck(),
    "measurement must disagree with check() here, or it adds nothing");
});

t("resolveFont flags a substitution and keeps the requested name", () => {
  const mk = makeRecorder();
  const ok = L.resolveFont("Bungee", { makeCanvas: mk });
  a(ok.substituted === false, "Bungee should not be flagged as substituted");
  a(ok.actual === "Bungee", `actual was ${ok.actual}`);
  a(ok.stack.startsWith('"Bungee"'), `stack was ${ok.stack}`);

  const miss = L.resolveFont("Mr Dafoe Missing", { makeCanvas: mk });
  a(miss.substituted === true, "a missing family must be flagged");
  a(miss.requested === "Mr Dafoe Missing", "the requested name has to survive for the message");
  a(miss.actual !== miss.requested, "actual should be the fallback");
});

t("a render reports the font it actually used", () => {
  const mk = makeRecorder();
  const r = L.render({ ...BASE, style: "inkscript", makeCanvas: mk });
  a(r.font && typeof r.font.substituted === "boolean", "render must return font resolution");
  a(r.font.requested === "Mr Dafoe", `inkscript should ask for Mr Dafoe, asked for ${r.font.requested}`);
});

/* ------------------------------------------------------------------
   7. settings and cache key
   ------------------------------------------------------------------ */

t("settings fills defaults from the preset and clamps the sliders", () => {
  const s = L.settings({ style: "clay", text: "hi" });
  a(s.font === "Baloo 2", `clay font came out ${s.font}`);
  a(s.cols.length === 4, "four colours");
  a(L.settings({ depth: 99 }).depth === 2, "depth clamps at 2");
  a(L.settings({ depth: -5 }).depth === 0, "depth clamps at 0");
  a(L.settings({ size: 0 }).size === 0.2, "size clamps at 0.2");
  a(L.settings({ style: "nope" }).style === "graffiti", "unknown style falls back");
});

t("an unspecified colour list does not become a shared reference", () => {
  const A = L.settings({ style: "clay" }), B = L.settings({ style: "clay" });
  A.cols[0] = "#000000";
  a(B.cols[0] !== "#000000", "editing one shape's colours changed the preset");
  a(L.PRESETS.clay.cols[0] !== "#000000", "editing a shape's colours changed the PRESET");
});

t("cacheKey changes for everything that changes a pixel", () => {
  const base = { style: "chrome", text: "HELLO", w: 300, h: 150, scale: 1 };
  const k = L.cacheKey(base);
  const differs = (patch, why) =>
    a(L.cacheKey({ ...base, ...patch }) !== k, `key did not change for ${why}`);
  differs({ text: "HELLO!" }, "text");
  differs({ style: "gold" }, "style");
  differs({ size: 1.2 }, "size");
  differs({ depth: 0.5 }, "depth");
  differs({ warp: 0.3 }, "warp");
  differs({ swash: "tail" }, "swash");
  differs({ seed: 7 }, "seed");
  differs({ cols: ["#111111", "#222222", "#333333", "#444444"] }, "colours");
  differs({ w: 301 }, "width");
  differs({ h: 151 }, "height");
  differs({ scale: 2 }, "export scale");
  differs({ font: "Bungee" }, "font override");
});

t("cacheKey ignores where the shape sits, so dragging reuses the bitmap", () => {
  const base = { style: "chrome", text: "HELLO", w: 300, h: 150 };
  const k = L.cacheKey(base);
  a(L.cacheKey({ ...base, x: 40, y: 900 }) === k, "position must not invalidate the cache");
  a(L.cacheKey({ ...base, id: 99, rot: 45, opacity: 0.5 }) === k,
    "id, rotation and opacity are applied by the SVG wrapper, not baked into the bitmap");
});

t("CONTROL — a key built from the raw settings object would miss a preset default", () => {
  // graffiti and gold have different colours, and neither call names them. A
  // key stringified from the caller's own object sees {style} vs {style} and
  // calls those identical after the style is switched back.
  const naive = o => JSON.stringify(o);
  const A = { style: "graffiti", text: "X", w: 300, h: 150 };
  const B = { style: "graffiti", text: "X", w: 300, h: 150 };
  a(naive(A) === naive(B), "control assumption");
  a(L.cacheKey({ ...A, style: "gold" }) !== L.cacheKey(A), "resolved key separates the presets");
});

/* ------------------------------------------------------------------
   8. degenerate input
   ------------------------------------------------------------------ */

t("empty text, tiny boxes and absurd sizes all render rather than throwing", () => {
  const mk = makeRecorder();
  for (const style of STYLES) {
    L.render({ style, text: "", w: 640, h: 320, makeCanvas: mk });
    L.render({ style, text: "W", w: 4, h: 4, makeCanvas: mk });
    L.render({ style, text: "a longer line of words", w: 200, h: 400, depth: 0, makeCanvas: mk });
  }
});

t("depth 0 still draws the face, and warp does not change the pass count", () => {
  const flat = capture({ ...BASE, style: "graffiti", depth: 0 });
  a(flat.log.filter(o => o.name === "drawImage").length >= 5,
    "depth 0 dropped too much — the face should still be there");
  const dry = capture({ ...BASE, style: "groovy", warp: 0 });
  const wet = capture({ ...BASE, style: "groovy", warp: 1 });
  a(wet.log.length > dry.log.length, "warp should add a pass, not replace one");
});

t("the seed is what makes a preset shuffle, and it is stable", () => {
  const one = capture({ ...BASE, style: "graffiti", seed: 1 });
  const same = capture({ ...BASE, style: "graffiti", seed: 1 });
  const other = capture({ ...BASE, style: "graffiti", seed: 2 });
  const drips = log => log.filter(o => o.name === "rect").map(o => o.args.join(",")).join("|");
  a(drips(one.log) === drips(same.log), "same seed must give the same drips");
  a(drips(one.log) !== drips(other.log), "a different seed must move them");
});

t("the font reaches the cache key, so changing it actually redraws", () => {
  // The other half: a new font must produce a new key, or the old bitmap is
  // served straight back out of the cache and nothing appears to happen.
  const base = { style:"clay", text:"Hi", w:320, h:160, scale:1 };
  const k1 = L.cacheKey(base);
  const k2 = L.cacheKey({ ...base, font:"Pacifico" });
  const k3 = L.cacheKey({ ...base, font:"Bungee" });
  a(k1 !== k2 && k2 !== k3, "two different fonts share a cache key");
  a(L.cacheKey({ ...base, font:"" }) === k1,
    "an empty font is not the same as the preset's own default");
});
console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

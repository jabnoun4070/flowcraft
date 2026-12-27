/* Does Shuffle actually do anything? — the `seeded` flag, verified.

   Reported as "in lettering effect shuffle doesn't work". The seed plumbing is
   correct and always was: `seed` is part of FCLetter.cacheKey, so rerolling it
   misses the bitmap cache and forces a genuine re-render. The problem is that
   six of the nine presets contain no randomness at all, so that re-render
   produces an identical picture — a button that did nothing two times out of
   three while its tooltip promised drips, jitter and grain.

   Each preset now DECLARES `seeded`, and the host greys the button out when it
   is false. A declared flag is a hand-maintained list, and this repo has been
   bitten by those repeatedly, so this file measures the truth and requires the
   flag to match: render every preset at two different seeds and assert the
   output differs if and only if `seeded` says it should.

   THE INSTRUMENT NEEDED A SECOND ATTEMPT, and that is the part worth keeping.
   Comparing the op log by NAME AND NUMERIC ARGUMENTS — which is what
   letterpress.test.mjs does, correctly, for scale invariance — reported `clay`
   as seed-independent. It is not. Clay's only random input is grain(), which
   consumes rnd to fill an ImageData and hands the result to putImageData; the
   recorder logs that call with no arguments, so an entirely different noise
   field was invisible. stencil's holeNoise has the same shape and was only
   caught because stencil ALSO jitters each glyph, which does move numeric
   arguments. So the digest below includes a checksum of pixel CONTENT. Without
   it, a preset whose randomness lives entirely in pixels reads as having none,
   and the flag would have been set wrong from a green test.

   The controls at the bottom are what make the two directions believable: one
   forces a preset's declared flag the wrong way round and requires a failure. */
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
   Recording canvas, digesting rather than logging.

   Per-family advance widths as a fraction of the em. That they DIFFER per
   family is the mechanism fontAvailable() relies on; an unknown family falls
   through to the next entry in the stack, as a browser does.
   ------------------------------------------------------------------ */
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

let H = 0;                                  // running digest
const mix = v => { H = (Math.imul(H, 16777619) ^ v) | 0; };
const rec = (name, args) => {
  for (let i = 0; i < name.length; i++) mix(name.charCodeAt(i));
  for (const v of args) {
    if (typeof v === "number") mix(Math.round(v * 64));
    else { const s = String(v); for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i)); }
  }
};

function makeRecorder() {
  return function mk(w, h) {
    const cv = { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)),
                 _texts: [], getContext() { return this._ctx || (this._ctx = makeCtx(this)); } };
    rec("canvas", [cv.width, cv.height]);
    return cv;
  };
}
const grad = () => ({ addColorStop(...v) { rec("addColorStop", v); } });

function makeCtx(cv) {
  let tx = 0, ty = 0;
  const stack = [];
  const ctx = {
    canvas: cv, font: "10px sans-serif", fillStyle: "#000", strokeStyle: "#000",
    filter: "none", globalAlpha: 1, globalCompositeOperation: "source-over",
    lineWidth: 1, letterSpacing: "0px", shadowColor: "transparent", shadowBlur: 0,
    shadowOffsetY: 0, imageSmoothingEnabled: true, textAlign: "start", textBaseline: "alphabetic",

    save() { stack.push([tx, ty]); rec("save", []); },
    restore() { const s = stack.pop(); if (s) { tx = s[0]; ty = s[1]; } rec("restore", []); },
    translate(x, y) { tx += x; ty += y; rec("translate", [x, y]); },
    rotate(r) { rec("rotate", [r]); },
    scale(...v) { rec("scale", v); },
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
      const ft = parseFont(ctx.font);
      const extra = parseFloat(ctx.letterSpacing) || 0;
      return { width: String(s).length * (ft.size * ft.factor + extra),
               actualBoundingBoxAscent: ft.size * 0.75,
               actualBoundingBoxDescent: ft.size * 0.22 };
    },
    fillText(s, x, y) {
      const ft = parseFont(ctx.font);
      cv._texts.push({ text: String(s), x: tx + x, y: ty + y, fs: ft.size,
                       factor: ft.factor, align: ctx.textAlign,
                       extra: parseFloat(ctx.letterSpacing) || 0 });
      rec("fillText", [x, y]);
    },
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) };
    },
    /* The line the whole file turns on: the CONTENT goes into the digest. A
       noise field written here is the entire visible difference between two
       seeds for clay, and half of it for stencil. */
    putImageData(d) {
      let h = 0;
      if (d && d.data) for (let i = 0; i < d.data.length; i += 7) h = (Math.imul(h, 31) + d.data[i]) | 0;
      rec("putImageData", [h]);
    },
    /* Real alpha synthesised from this canvas's own fillText calls: one opaque
       block per non-space character. Two presets READ PIXELS BACK — stencil
       boxes each glyph by scanning columns, graffiti hangs its drips off the
       bottom of the silhouette — and against an empty buffer both degrade
       silently to nothing, which would make graffiti look seed-independent. */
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
          for (let y = Math.max(0, Math.round(top)); y < Math.min(h, Math.round(bot)); y++)
            for (let x = Math.max(0, gx0); x < Math.min(w, gx1); x++) d[(y * w + x) * 4 + 3] = 255;
        }
      }
      return { data: d, width: w, height: h };
    },
  };
  return ctx;
}

const BASE = { text: "GRAFFITI", w: 640, h: 320, fallback: "Inter, system-ui, sans-serif" };
/** One render, reduced to a single number covering ops, arguments and pixels. */
function digest(opts) {
  H = 0;
  L.render({ ...opts, makeCanvas: makeRecorder() });
  return H;
}
const STYLES = Object.keys(L.PRESETS);

/* ---------- the instrument, before anything is believed of it ---------- */

t("the digest can tell two different pictures apart", () => {
  // Without this, every "differs" assertion below could be passing on noise and
  // every "identical" one on an instrument that sees nothing at all.
  a(digest({ ...BASE, style: "graffiti" }) !== digest({ ...BASE, style: "chrome" }),
    "two different presets digested the same — the instrument is blind");
  a(digest({ ...BASE, style: "chrome" }) === digest({ ...BASE, style: "chrome" }),
    "the same render digested differently twice — the instrument is unstable");
});

t("pixel CONTENT reaches the digest, not just the call", () => {
  // The specific blind spot that got clay wrong on the first attempt. Two
  // putImageData calls with different buffers must not digest alike.
  H = 0; const ctx = makeCtx({ width: 4, height: 4, _texts: [] });
  const d1 = ctx.createImageData(4, 4), d2 = ctx.createImageData(4, 4);
  d2.data[0] = 200;
  H = 0; ctx.putImageData(d1, 0, 0); const h1 = H;
  H = 0; ctx.putImageData(d2, 0, 0); const h2 = H;
  a(h1 !== h2, "putImageData ignored its buffer — this is what mis-declared clay");
});

/* ---------- the flag itself ---------- */

t("every preset declares `seeded` explicitly", () => {
  // An absent flag reads as false, which would silently grey out a working
  // Shuffle. Requiring the key to be present makes a new preset choose.
  const missing = STYLES.filter(s => typeof L.PRESETS[s].seeded !== "boolean");
  a(!missing.length, `no seeded flag on: ${missing.join(", ")}`);
});

t("`seeded` matches what changing the seed actually does, for all nine", () => {
  const wrong = [];
  for (const style of STYLES) {
    const differs = digest({ ...BASE, style, seed: 1 }) !== digest({ ...BASE, style, seed: 987654321 });
    if (differs !== L.PRESETS[style].seeded)
      wrong.push(`${style}: declared ${L.PRESETS[style].seeded}, measured ${differs}`);
  }
  a(!wrong.length, wrong.join(" · "));
});

t("the three seeded presets are the ones with random parts", () => {
  // Pinned by name as well as by measurement, so a change that makes six
  // presets suddenly agree with a wholesale flag flip still fails here.
  const live = STYLES.filter(s => L.PRESETS[s].seeded).sort();
  a(live.join(",") === "clay,graffiti,stencil", `seeded presets are now: ${live.join(",")}`);
});

t("isSeeded reads the flag, and an unknown style is false not undefined", () => {
  a(L.isSeeded("graffiti") === true, "graffiti should shuffle");
  a(L.isSeeded("chrome") === false, "chrome has nothing random in it");
  a(L.isSeeded("no such style") === false, "an unknown style must answer false");
  a(L.isSeeded(undefined) === false, "undefined must answer false, not throw");
});

/* CONTROL. Both directions of the flag have to be able to fail, or the test
   above is satisfied by any pair of lists that happen to agree. */
t("CONTROL: mis-declaring a preset either way is caught", () => {
  const check = style => digest({ ...BASE, style, seed: 1 }) !== digest({ ...BASE, style, seed: 987654321 });
  const seededOne = STYLES.find(s => L.PRESETS[s].seeded);
  const staticOne = STYLES.find(s => !L.PRESETS[s].seeded);
  a(seededOne && staticOne, "need one of each to run this control");
  // Claiming a static preset shuffles: the measurement must contradict it.
  a(check(staticOne) === false, `${staticOne} was measured as random after all`);
  // Claiming a random preset doesn't: likewise.
  a(check(seededOne) === true, `${seededOne} was measured as static after all`);
});

/* ---------- the seed has to survive the cache, or none of this shows ---------- */

t("the seed is part of the cache key — a reroll cannot be served from cache", () => {
  // The reported symptom would also be produced by a cacheKey that ignored the
  // seed, and that failure mode is invisible to the digest tests above because
  // they call render() directly rather than going through the page's cache.
  const k1 = L.cacheKey({ style: "graffiti", text: "GRAFFITI", w: 640, h: 320, seed: 1 });
  const k2 = L.cacheKey({ style: "graffiti", text: "GRAFFITI", w: 640, h: 320, seed: 2 });
  a(k1 !== k2, "two seeds share a cache key, so Shuffle would redraw the cached bitmap");
});

t("moving a shape still reuses its bitmap", () => {
  // The other side of that: x and y are deliberately absent from the key, so a
  // drag costs no canvas work. Pinned here because the fix above is one field
  // away from over-keying it.
  const base = { style: "graffiti", text: "GRAFFITI", w: 640, h: 320, seed: 5 };
  a(L.cacheKey({ ...base, x: 0, y: 0 }) === L.cacheKey({ ...base, x: 900, y: 400 }),
    "position leaked into the cache key — every drag would re-render");
});

/* ---------- the dead swoosh ---------- */

t("breeze no longer declares an accent nothing implements", () => {
  // `accents: { swoosh: true }` was set on breeze, but addAccents only ever
  // implemented `drips` and `dots` — there is no swoosh branch in it. The brush
  // swoosh in that style is drawn inline by renderBreeze. So the flag bought a
  // full-canvas allocation and a drawImage per render for no pixels at all.
  a(!L.PRESETS.breeze.accents, "breeze still carries a dead accents flag");
  const declared = STYLES.filter(s => L.PRESETS[s].accents);
  a(declared.join(",") === "graffiti", `accents are declared on: ${declared.join(",")}`);
});

t("dropping it cost nothing, because it was already doing nothing", () => {
  /* Measured, and it corrected me. I removed the flag believing it bought a
     wasted canvas allocation and a drawImage on every breeze render. It did
     not: the call site guards on `p.accents && (p.accents.drips ||
     p.accents.dots)`, so a `{swoosh:true}` accents object was short-circuited
     before addAccents was ever reached. The flag was dead DATA, not dead WORK,
     and this test failed on "19 canvases vs 19" until that was believed.

     Removing it is still right — a config key naming a feature that has no
     implementation is how the next person concludes breeze has random accents
     and marks it seeded. But the honest claim is "changes nothing at all",
     which is what is asserted here. */
  const run = () => { let n = 0; H = 0;
    const mk = makeRecorder();
    L.render({ ...BASE, style: "breeze", makeCanvas: (w, h) => { n++; return mk(w, h); } });
    return [H, n];
  };
  const [dOff, nOff] = run();
  L.PRESETS.breeze.accents = { swoosh: true };          // the flag as it was
  const [dOn, nOn] = run();
  delete L.PRESETS.breeze.accents;                      // leave it as shipped

  a(nOn === nOff && dOn === dOff,
    `the swoosh flag was not inert after all: ${nOn} vs ${nOff} canvases, digest ${dOn} vs ${dOff}`);

  /* CONTROL: the instrument CAN see an accent that the guard lets through, so
     the equality above is a fact about the swoosh flag and not about a probe
     that never notices accents at all. */
  L.PRESETS.breeze.accents = { drips: 3 };
  const [dDrip, nDrip] = run();
  delete L.PRESETS.breeze.accents;
  a(nDrip > nOff && dDrip !== dOff,
    "a real accent was invisible to this measurement, so the inertness above proves nothing");
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);

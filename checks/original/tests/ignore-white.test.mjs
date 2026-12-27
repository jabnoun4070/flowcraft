/* "Ignore white" removing parts of the SUBJECT — reproduced N+40c from the
 * user's original 2048x2048 file, the sliders from the dialog, and the result.
 *
 * The engine dropped near-white LEVELS by colour, everywhere. On a white-
 * bellied subject the #ffffff level covered 72.66% of the frame and 3.0% of
 * what it removed was subject — 7.45% of the penguin at k=24, as a hole in the
 * belly and a ring round one eye.
 *
 * The fix is the rule `removeBackground` already states: only the near-white
 * that REACHES THE FRAME goes. The old behaviour is kept behind a checkbox,
 * because it is not wrong — a logo's interior white counters SHOULD drop out
 * so the mark sits on any background. Same fork B3.6 hit, same answer.
 *
 * The measurement that mattered is repeated here as a test rather than
 * summarised: a synthetic white-bellied subject on a white ground, asserting
 * the interior survives and the ground goes. A prose claim in HANDOFF cannot
 * fail when someone edits the filter.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const win = {};
new Function("window", readFileSync(new URL(process.env.FC_VEC || "../flowcraft-vectorize.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const V = win.FCVectorize;

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* A white-bellied subject on a white ground — the shape of the reported fault,
   small enough to reason about. The belly is pure white and DOES NOT touch the
   frame; the ground is pure white and does. A mid-grey body separates them. */
const W = 60, H = 60;
function penguinish(){
  const d = new Uint8ClampedArray(W * H * 4);
  const body = (x, y) => Math.hypot(x - 30, y - 32) <= 20;
  const belly = (x, y) => Math.hypot(x - 30, y - 36) <= 11;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const q = (y * W + x) * 4;
    const c = belly(x, y) ? [255, 255, 255]
            : body(x, y)  ? [70, 72, 78]
            :               [255, 255, 255];
    d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; d[q + 3] = 255;
  }
  return { data: d, width: W, height: H, belly, body };
}
const IMG = penguinish();
const img = { data: IMG.data, width: W, height: H };

/* Which pixels a trace actually covers, by rasterising nothing: the layers are
   nested and the FIRST layer is every opaque pixel, so "was this pixel kept"
   is answerable from whether any layer's mask would include it. Cheaper and
   more direct: re-run the engine's own level assignment and ask which pixels
   ended up transparent. That is what `-1` means. */
const opts = (extra) => Object.assign({
  mode: "color", colors: 8, smoothness: 0.5, corners: 0.17,
  noise: 2, smooth: true, ignoreWhite: true }, extra);

/* Coverage measured through the PUBLIC entry point, `trace`, so the test
   cannot pass on an internal that the dialog never reaches — the exact hole
   N+35 found when every merge test called `quantize` directly. */
function coverage(o){
  const res = V.trace(img, o);
  /* The first layer is "every level at or above the darkest kept" and the
     masks are nested, so the union of all layers is layer 0's mask. Rasterise
     layer 0 only, by point-in-polygon over its subpaths. */
  return res;
}

t("FIXTURE — the belly is white, enclosed, and the ground is white and open", () => {
  /* Rule 18. If the belly touched the frame, or were not white, this whole
     suite would be measuring something other than the reported fault. */
  let bellyPx = 0, groundPx = 0, bellyOnEdge = 0, groundOnEdge = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    if (IMG.belly(x, y)){ bellyPx++; if (edge) bellyOnEdge++; }
    else if (!IMG.body(x, y)){ groundPx++; if (edge) groundOnEdge++; }
  }
  a(bellyPx > 200, `belly is only ${bellyPx}px — too small to see a hole in`);
  a(bellyOnEdge === 0, `the belly touches the frame at ${bellyOnEdge}px, so connectivity cannot separate it from the ground`);
  a(groundOnEdge > 0, "the ground never reaches the frame, so there is nothing for the connected rule to remove");
  const at = (x, y) => { const q = (y * W + x) * 4; return [IMG.data[q], IMG.data[q+1], IMG.data[q+2]]; };
  a(at(30, 36).every(v => v === 255), "the belly is not white");
  a(at(1, 1).every(v => v === 255), "the ground is not white");
});

t("Ignore white keeps an enclosed white belly", () => {
  /* The reported fault, stated as the thing that must not happen. */
  const res = V.trace(img, opts({}));
  a(res.layers.length > 0, "the trace produced no layers at all");
  const white = res.layers.filter(L => L.color.toLowerCase() === "#ffffff");
  a(white.length === 1, `${white.length} white layers came back, wanted the belly's one`);
});

t("Ignore white still clears the white that reaches the frame", () => {
  /* The other half. A fix that keeps the belly by keeping ALL the white has
     broken the feature rather than fixed it. */
  const res = V.trace(img, opts({}));
  const white = res.layers.find(L => L.color.toLowerCase() === "#ffffff");
  a(white, "no white layer at all — the belly went with the ground");
  /* The ground is ~2100px, the belly ~380. A white layer carrying the ground
     would be several times the belly's area. */
  let bellyPx = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (IMG.belly(x, y)) bellyPx++;
  a(white.area < bellyPx * 1.6,
    `the white layer covers ${white.area}px against a belly of ${bellyPx}px — the background was kept too`);
});

t("the everywhere option drops the enclosed white as well", () => {
  /* The escape hatch, and the reason this is a checkbox rather than a change:
     a logo's interior counters should still be able to drop out. */
  const res = V.trace(img, opts({ ignoreWhiteEverywhere: true }));
  const white = res.layers.filter(L => L.color.toLowerCase() === "#ffffff");
  a(white.length === 0, `${white.length} white layers survived the everywhere option`);
  a(res.layers.length > 0, "the everywhere option emptied the trace entirely");
});

t("Ignore white off keeps every white pixel", () => {
  /* EXISTENCE for the two above: if the fixture produced no white layer even
     with the feature off, "the belly survived" would be unprovable. */
  const res = V.trace(img, opts({ ignoreWhite: false }));
  const white = res.layers.filter(L => L.color.toLowerCase() === "#ffffff");
  a(white.length >= 1, "the fixture yields no white layer even with Ignore white off");
});

t("an all-white image is not erased to nothing", () => {
  /* The guard the old level-filter had (`if (keep.length)`) and which the
     per-pixel form could silently lose: dropping everything leaves an empty
     trace and a blank canvas. */
  const d = new Uint8ClampedArray(20 * 20 * 4).fill(255);
  const flat = { data: d, width: 20, height: 20 };
  for (const extra of [{}, { ignoreWhiteEverywhere: true }]){
    const res = V.trace(flat, opts(extra));
    a(res.layers.length > 0,
      `an all-white image traced to nothing with ${JSON.stringify(extra)}`);
  }
});

/* ---------------- the dialog ---------------- */

t("the dialog offers the everywhere option and leaves it off", () => {
  const box = /<input[^>]*id="vecWhiteEverywhere"[^>]*>/.exec(pro);
  a(box, "no #vecWhiteEverywhere checkbox in the page");
  a(!/\bchecked\b/.test(box[0]),
    "the everywhere option is ticked by default, which is the behaviour that ate the subject");
});

t("the dialog forwards the everywhere option to the engine", () => {
  /* N+35's lesson stated as a test: an option the dialog never sends is an
     option the app does not have, however well the engine implements it. */
  const vecTraceOpts = new Function(grab("vecTraceOpts") + "\nreturn vecTraceOpts;")();
  const on  = vecTraceOpts(8, 50, 11, "curved", 1e4, { ignoreWhite: true, whiteEverywhere: true });
  const off = vecTraceOpts(8, 50, 11, "curved", 1e4, { ignoreWhite: true, whiteEverywhere: false });
  a(on.ignoreWhiteEverywhere === true,
    `vecTraceOpts sent ignoreWhiteEverywhere=${JSON.stringify(on.ignoreWhiteEverywhere)} when the box was ticked`);
  a(off.ignoreWhiteEverywhere === false,
    `vecTraceOpts sent ignoreWhiteEverywhere=${JSON.stringify(off.ignoreWhiteEverywhere)} when the box was clear`);
});

t("vecOpts reads the checkbox rather than a constant", () => {
  /* Bounded to vecOpts' own body — an unbounded search would match the
     markup and pass on a build that never reads it (rule 32). */
  const body = grab("vecOpts");
  a(body.length > 40, "vecOpts is not in this build");
  a(/vecWhiteEverywhere/.test(body) && /\.checked/.test(body),
    "vecOpts does not read #vecWhiteEverywhere's checked state");
});

t("Ignore white leaves a mid-grey background alone", () => {
  /* Pins the near-white cutoff, which the connectivity fixture above cannot
     see: its body is luma 71, so a cutoff dropped from 246 to 120 changes
     nothing about it and that sabotage survived. Measured on the user's real
     artwork before adding this — the lower cutoff costs 174k-195k pixels
     across k=8/16/24, roughly two thirds of the subject — so it is a missing
     test, not a harmless one. */
  const W2 = 40, H2 = 40;
  const d = new Uint8ClampedArray(W2 * H2 * 4);
  const body = (x, y) => Math.hypot(x - 20, y - 20) <= 10;
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++){
    const q = (y * W2 + x) * 4;
    const c = body(x, y) ? [20, 20, 22] : [150, 150, 150];
    d[q] = c[0]; d[q+1] = c[1]; d[q+2] = c[2]; d[q+3] = 255;
  }
  const grey = { data: d, width: W2, height: H2 };
  const LUMA = c => { const m = /^#(..)(..)(..)$/.exec(c).slice(1).map(v => parseInt(v, 16));
                      return 0.2126*m[0] + 0.7152*m[1] + 0.0722*m[2]; };

  /* FIXTURE EXISTENCE: the ground has to sit BELOW the near-white cutoff and
     above the body, or it cannot tell a correct cutoff from a low one. */
  a(150 > 120 && 150 < 246, "the ground is not between the sabotaged cutoff and the real one");

  const res = V.trace(grey, opts({ colors: 4, noise: 2 }));
  const kept = res.layers.filter(L => Math.abs(LUMA(L.color) - 150) < 25);
  a(kept.length >= 1,
    `the mid-grey ground was treated as white and dropped; layers came back as [${res.layers.map(L => L.color).join(", ")}]`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

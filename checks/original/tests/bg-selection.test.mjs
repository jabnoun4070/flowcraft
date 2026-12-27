/* Wave 7, slice 2 — the background remover produces a SELECTION.
 *
 * Decided in NEXT-SESSION.md, not paraphrased here: "the background remover
 * produces a SELECTION. Its result already carries the answer as alpha;
 * maskOf(result, {source:'alpha'}) turns it into a mask and the tracer is
 * already shared. This is where non-destructive by default actually lands,
 * because it changes what Apply MEANS — today it replaces pixels."
 *
 * Three things are under test and they fail differently:
 *
 *   1. WHICH PIXELS. `bgrSubjectMask` reads the result's alpha, so the
 *      selection is the SUBJECT. Getting this backwards is not a cosmetic
 *      fault — every slice-3 verb reads the mask, so an inverted mask makes
 *      Copy copy the backdrop and Remove delete the subject.
 *   2. WHAT APPLY DOES. Checked by RUNNING the real `bgrApply` in a sandbox
 *      with recording stubs, not by matching its source text. A source-text
 *      assertion here would pass on a build where the branch exists and is
 *      unreachable — which is exactly the fault N+38 spent a session on.
 *   3. THE DEFAULT. Non-destructive *by default* is the whole claim of the
 *      slice; if the checked radio were the destructive one, nothing changed.
 *
 * What this CANNOT cover, and the browser must: whether the ants land on the
 * subject the eye sees, whether the new radio group fits the dialog's tools
 * column, and whether the toast reads sensibly at a real region count. Those
 * are rendering and wording, the class this project's tests have never caught.
 *
 * Run against a different build with:  FC_PRO=… FC_VEC=… node …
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

/* Lifted LAZILY, and a missing name becomes a THROWING STUB rather than a
   top-level crash: a crash prints a stack trace and no summary line, which the
   sabotage runner reads as zero failures (rule 19, rule 26). */
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* ---------------- which pixels ---------------- */

/* RGBA with a caller-supplied alpha field. RGB is held CONSTANT unless a test
   says otherwise, so that a mask which is secretly reading colour cannot
   accidentally agree with one reading alpha. */
function rgba(W, H, alphaAt, rgbAt){
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++){
    const p = (y * W + x) * 4;
    const c = rgbAt ? rgbAt(x, y) : [128, 128, 128];
    d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = alphaAt(x, y);
  }
  return d;
}
const subjectMask = new Function("FCVectorize",
  grab("bgrSubjectMask") + "\nreturn bgrSubjectMask;")(V);

t("the selection is the SUBJECT the remover kept, not the background it cut", () => {
  /* Off-centre and not square, so a transposed or mirrored read cannot land on
     the right answer by symmetry. */
  const W = 37, H = 23;
  const inside = (x, y) => x >= 8 && x < 21 && y >= 5 && y < 14;
  const data = rgba(W, H, (x, y) => inside(x, y) ? 255 : 0);

  /* FIXTURE EXISTENCE (rule 18). If the fixture were all-opaque or all-clear
     it could not tell the subject from the background, and the assertion below
     would pass while measuring nothing. */
  let opaque = 0, clear = 0;
  for (let i = 3; i < data.length; i += 4) (data[i] >= 128 ? opaque++ : clear++);
  a(opaque > 0 && clear > 0, `fixture cannot distinguish subject from background: ${opaque} opaque, ${clear} clear`);

  const m = subjectMask(data, W, H);
  a(m.length === W * H, `mask is ${m.length} long, wanted ${W * H}`);
  let wrong = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (m[y * W + x] !== (inside(x, y) ? 1 : 0)) wrong++;
  a(wrong === 0, `${wrong} of ${W * H} pixels took the wrong side — an inverted mask makes every slice-3 verb backwards`);
});

t("the selection edge sits at HALF alpha, so a feathered rim is cut at its midpoint", () => {
  /* A feather ramps alpha across the rim. Where the mask's edge lands in that
     ramp is a decision: at 0 the whole feathered halo is selected, at 255 none
     of it is. Half is the only choice that puts the edge where the eye reads
     the boundary. */
  const W = 256, H = 3;
  const data = rgba(W, H, x => x);

  /* FIXTURE EXISTENCE. A ramp that never crosses the threshold pins nothing. */
  let lo = 255, hi = 0;
  for (let i = 3; i < data.length; i += 4){ if (data[i] < lo) lo = data[i]; if (data[i] > hi) hi = data[i]; }
  a(lo < 128 && hi >= 128, `ramp does not straddle half alpha: ${lo}..${hi}`);

  const m = subjectMask(data, W, H);
  let wrong = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (m[y * W + x] !== (x >= 128 ? 1 : 0)) wrong++;
  a(wrong === 0, `${wrong} pixels of the ramp fell on the wrong side of half alpha`);
});

t("the selection reads ALPHA, so a dark subject on a light one is all selected", () => {
  /* The result of a background removal is fully opaque wherever it was kept,
     whatever colour it is. A mask reading luma instead would cut this fixture
     down the middle and call the light half background. */
  const W = 30, H = 12;
  const data = rgba(W, H, () => 255, x => x < 15 ? [8, 8, 10] : [244, 246, 240]);

  /* FIXTURE EXISTENCE. Alpha must be constant (or this is not a pure
     alpha-vs-luma question) and luma must genuinely differ across the halves
     (or a luma read would agree with an alpha read and prove nothing). */
  let alphaMin = 255, alphaMax = 0, dark = 0, light = 0;
  for (let i = 0; i < W * H; i++){
    const p = i * 4, A = data[p + 3];
    if (A < alphaMin) alphaMin = A; if (A > alphaMax) alphaMax = A;
    const L = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
    (L <= 0.5 ? dark++ : light++);
  }
  a(alphaMin === alphaMax && alphaMin === 255, `fixture alpha is not constant: ${alphaMin}..${alphaMax}`);
  a(dark > 0 && light > 0, `fixture cannot separate luma from alpha: ${dark} dark, ${light} light`);

  const m = subjectMask(data, W, H);
  let off = 0;
  for (let i = 0; i < m.length; i++) if (m[i] !== 1) off++;
  a(off === 0, `${off} of ${W * H} opaque pixels were dropped — the mask is reading colour, not alpha`);
});

/* ---------------- what Apply does ---------------- */

/* The REAL `bgrApply`, run with recording stubs.
 *
 * Rule 23: a suite that only lifts helpers does not protect the call site. The
 * reported shape of this slice is entirely about which branch Apply takes, so
 * Apply is what runs. Every free name it reaches is supplied as a parameter,
 * including `bgrOut` — a build without that function simply never calls it,
 * which is the pre-fix behaviour and is what makes these go red honestly
 * rather than on a missing anchor. */
function applyWith(o){
  const calls = [];
  const rec = name => (...args) => { calls.push({ name, args }); };
  const shape = { id: 4, href: "ORIGINAL-PIXELS", w: 200, h: 100 };
  const state = { shapes: o.detached ? [] : [shape] };
  /* `bgrState.result` and what `bgrCached` HANDS BACK are two different things
     and the rig must not conflate them — that is the whole subject of the
     staleness test. A result whose signature has moved still sits in
     `bgrState.result`; `bgrCached` is what refuses it. A rig that fed both
     from one field could not tell a build that consults the cache from one
     that reads the field raw, and a sabotage doing exactly that survived until
     this was split (rule 30). */
  const bgrState = { shape, result: ("stale" in o ? o.stale : o.cached) || null,
                     resultSig: "OLD" };
  const fn = new Function(
    "bgrState", "state", "bgrCached", "bgrResultSig", "bgrValues", "runBgRemove",
    "toast", "pushHistory", "closeBgRemove", "renderAll", "renderFormat",
    "scheduleAutosave", "setPixSel", "bgrOut",
    grab("bgrApply") + "\nreturn bgrApply;"
  )(
    bgrState, state,
    () => o.cached || null,
    () => "SIG",
    () => ({}),
    () => { calls.push({ name: "runBgRemove", args: [] }); return o.fresh || null; },
    rec("toast"), rec("pushHistory"), rec("closeBgRemove"), rec("renderAll"),
    rec("renderFormat"), rec("scheduleAutosave"),
    (...args) => { calls.push({ name: "setPixSel", args }); return { loops: 3 }; },
    () => o.out
  );
  fn();
  return { calls, shape, of: n => calls.filter(c => c.name === n) };
}

/* Two results that a test can tell apart. The masks are DIFFERENT objects with
   different contents, so "which one was selected" is answerable. */
const mkRes = (tag, fill) => ({ removed: 0.4, href: "PNG-" + tag,
                                mask: Uint8Array.from({ length: 12 }, () => fill),
                                width: 4, height: 3 });

t("Apply with Result = selection hands setPixSel the mask the preview produced", () => {
  const cached = mkRes("cached", 1);
  a(cached.mask && cached.mask.length === 12, "fixture result carries no mask to hand over");
  const r = applyWith({ out: "select", cached });
  const c = r.of("setPixSel");
  a(c.length === 1, `setPixSel was called ${c.length} times, wanted once`);
  a(c[0].args[1] === cached.mask, "setPixSel got a different mask object than the preview produced — the ants can drift from the picture that was judged");
  a(c[0].args[2] === 4 && c[0].args[3] === 3,
    `mask grid handed over as ${c[0].args[2]}×${c[0].args[3]}, wanted 4×3`);
});

t("Apply with Result = selection leaves the image's own pixels alone", () => {
  const cached = mkRes("cached", 1);
  const r = applyWith({ out: "select", cached });
  /* EXISTENCE: "href is unchanged" is also true of a function that never ran.
     Apply having closed the dialog is what says it got to the end. */
  a(r.of("closeBgRemove").length === 1, "bgrApply did not run to completion, so an unchanged href proves nothing");
  a(r.shape.href === "ORIGINAL-PIXELS",
    `the source pixels were replaced with ${r.shape.href} — a selection is not supposed to commit anything`);
});

t("Apply with Result = selection is not an undo step", () => {
  const cached = mkRes("cached", 1);
  const r = applyWith({ out: "select", cached });
  a(r.of("closeBgRemove").length === 1, "bgrApply did not run to completion, so an absent pushHistory proves nothing");
  a(r.of("pushHistory").length === 0,
    "making a selection pushed history, so the next Ctrl+Z appears to do nothing");
});

t("Apply selects from a RECOMPUTED result when the settings moved after Preview", () => {
  /* The cache is keyed on a signature; a moved slider invalidates it. Before
     this slice that only decided which pixels were committed. Now it decides
     which pixels are SELECTED, and a stale mask would draw ants around an
     answer the sliders no longer describe. */
  const stale = mkRes("stale", 1), fresh = mkRes("fresh", 0);
  /* FIXTURE EXISTENCE: the two must be distinguishable, or "it used the fresh
     one" is unanswerable. And the stale one has to actually BE somewhere —
     with `bgrState.result` empty, a build that skipped the cache check
     entirely would recompute for the wrong reason and still look right. */
  a(stale.mask !== fresh.mask && stale.mask[0] !== fresh.mask[0],
    "the stale and fresh fixtures carry the same mask, so this test cannot tell them apart");
  const r = applyWith({ out: "select", cached: null, stale, fresh });
  a(r.of("runBgRemove").length === 1, "Apply did not recompute after the signature changed");
  const c = r.of("setPixSel");
  a(c.length === 1, `setPixSel was called ${c.length} times, wanted once`);
  a(c[0].args[1] === fresh.mask, "Apply selected the stale mask rather than the recomputed one");
});

t("Apply with Result = replace still commits the pixels and stays undoable", () => {
  /* The destructive path is not deleted, only demoted. Flatten-by-another-name
     is a decision the user is entitled to make deliberately. */
  const cached = mkRes("cached", 1);
  const r = applyWith({ out: "replace", cached });
  a(r.shape.href === "PNG-cached", `replace left href as ${r.shape.href}`);
  a(r.of("pushHistory").length === 1, "replacing the pixels was not pushed to history");
  a(r.of("setPixSel").length === 0, "the replace branch also drew a selection");
});

t("Apply changes nothing when the Result option cannot be read", () => {
  /* Mirrors the rule mskApply already states: defaulting to the branch that
     WRITES TO THE DOCUMENT quietly overrides what was picked. */
  const cached = mkRes("cached", 1);
  const r = applyWith({ out: null, cached });
  a(r.of("toast").length >= 1, "nothing was said about the option being unreadable");
  a(r.shape.href === "ORIGINAL-PIXELS", `the pixels were replaced anyway (${r.shape.href})`);
  a(r.of("pushHistory").length === 0, "history was pushed for a change that did not happen");
  a(r.of("setPixSel").length === 0, "a selection was made from an unreadable option");
});

/* ---------------- the default ---------------- */

/* Read out of the page, never restated — rule 24. The button label lives in
   `BGR_OUT_UI`, and a harness holding its own copy could not see the markup
   and the constant drift apart, which is exactly what the next test is for. */
const BGR_LABEL = (() => {
  const m = /const BGR_OUT_UI = \{[\s\S]*?\n\};/.exec(pro);
  if (!m) return {};
  const o = new Function(m[0] + "\nreturn BGR_OUT_UI;")();
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v[0]]));
})();

t("the Apply button's own markup agrees with the checked radio", () => {
  /* `bgrOutUI()` rewrites this label when the dialog opens, so a mismatch here
     is invisible in a working build — and loudly wrong in a broken one. It
     cost a browser pass: a screenshot showed the button reading "Replace the
     image" and the radios missing entirely, and the label being the DESTRUCTIVE
     one made "is this the old file or a dead bgrOutUI?" an open question when
     it should have been obvious. The markup should never promise the opposite
     of what the default does. */
  const btn = /<button[^>]*id="bgrApply"[^>]*>([^<]*)</.exec(pro);
  a(btn, "no #bgrApply button in the page");
  const radios = [...pro.matchAll(/<input[^>]*name="bgrOut"[^>]*>/g)].map(m => m[0]);
  const checked = radios.filter(r => /\bchecked\b/.test(r));
  a(checked.length === 1, `${checked.length} bgrOut radios are checked, wanted exactly one`);
  const want = (/value="([^"]*)"/.exec(checked[0]) || [])[1];
  a(BGR_LABEL.select && BGR_LABEL.replace, "BGR_OUT_UI is not in this build, so there are no labels to agree with");
  /* EXISTENCE: the two labels have to be different strings, or "it matches"
     is true whichever radio is checked. */
  a(BGR_LABEL.select !== BGR_LABEL.replace, "the two Result labels are identical, so this test cannot fail");
  a(btn[1].trim() === BGR_LABEL[want],
    `the button reads "${btn[1].trim()}" while the dialog opens on "${want}"`);
});

t("the Result option offered first is the non-destructive one", () => {
  /* "Non-destructive BY DEFAULT" is the claim of the slice. A build where the
     destructive radio is the checked one has changed nothing for anyone who
     does not read the dialog. */
  const radios = [...pro.matchAll(/<input[^>]*name="bgrOut"[^>]*>/g)].map(m => m[0]);
  /* EXISTENCE: with a single radio "the checked one is select" is trivial. */
  const values = radios.map(r => (/value="([^"]*)"/.exec(r) || [])[1]);
  a(values.includes("select") && values.includes("replace"),
    `the dialog does not offer both outcomes: found [${values.join(", ")}]`);
  const checked = radios.filter(r => /\bchecked\b/.test(r));
  a(checked.length === 1, `${checked.length} bgrOut radios are checked, wanted exactly one`);
  a(/value="select"/.test(checked[0]), `the dialog opens on ${(/value="([^"]*)"/.exec(checked[0]) || [])[1]}, not the selection`);
});

/* ---------------- Preview, run for real ---------------- */

/* Rule 23: a suite that only lifts helpers does not protect the call site.
   Everything above stubs `runBgRemove`, so nothing above would notice if
   Preview stopped keeping a mask at all — Apply would hand `undefined` to
   `setPixSel` and the ants would simply never appear.
   `runBgRemove` in Colour mode touches no DOM beyond a canvas, so the whole
   pipeline runs here with a fake one: real pixels in, real removal, real
   mask out. */
function fakeCanvas(W, H, data){
  return { width: W, height: H,
           getContext: () => ({ getImageData: () => ({ data }),
                                putImageData: () => {} }),
           toDataURL: () => "data:image/png;base64,PNG" };
}
const previewRig = (W, H, data, vals) => {
  const bgrState = { srcCanvas: fakeCanvas(W, H, data), mode: "color", result: null };
  const fn = new Function(
    "bgrState", "FCVectorize", "bgrValues", "document", "ImageData", "FCGrabCut",
    grab("bgrSubjectMask") + "\n" + grab("runBgRemove") + "\nreturn runBgRemove;"
  )(bgrState, V, () => vals,
    { createElement: () => fakeCanvas(W, H, data) },
    function ImageData(){}, null);
  return fn();
};

t("Preview keeps a mask of the cutout it just composed", () => {
  const W = 64, H = 48;
  /* A subject well inside the frame, on a near-white backdrop the remover can
     key. Off-centre so a transposed read cannot land right by symmetry. */
  const inside = (x, y) => Math.hypot(x - 30.5, y - 22.5) <= 20;
  const data = rgba(W, H, () => 255, (x, y) => inside(x, y) ? [30, 90, 180] : [250, 249, 247]);
  const vals = { tolerance: 0.12, feather: 0, shrink: 0, everywhere: false, key: [250, 249, 247] };

  /* FIXTURE EXISTENCE. The remover has to actually remove something and leave
     something, or "the mask matches the cutout" is true of any mask at all. */
  const truth = V.removeBackground({ data, width: W, height: H }, vals);
  a(truth.removed > 0.2 && truth.removed < 0.8,
    `fixture removes ${(truth.removed * 100).toFixed(1)}% — too near all-or-nothing to tell a mask from a constant`);

  const res = previewRig(W, H, data, vals);
  a(res && res.mask, "Preview kept no mask, so Apply would hand setPixSel nothing");
  a(res.width === W && res.height === H,
    `Preview reported the mask grid as ${res.width}×${res.height}, wanted ${W}×${H}`);
  a(res.mask.length === W * H, `mask is ${res.mask.length} long, wanted ${W * H}`);

  let wrong = 0;
  for (let i = 0; i < res.mask.length; i++)
    if (res.mask[i] !== (truth.data[i * 4 + 3] >= 128 ? 1 : 0)) wrong++;
  a(wrong === 0, `${wrong} of ${W * H} pixels disagree with the cutout that was composed — the ants would sit on a different answer than the preview showed`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

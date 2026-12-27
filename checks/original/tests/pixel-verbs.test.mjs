/* Wave 7 slice 3, the rest of it — Grow, Contract, Feather, Copy and Cut.
 *
 * Remove and Invert shipped earlier in N+41; these are the four verbs that
 * were owed, plus Contract which is Grow with a sign.
 *
 * Four things are under test and they fail differently:
 *
 *   1. GROW AND CONTRACT edit the HELD selection, not the document. They go
 *      through `growMask`, which is already in the module and already used by
 *      the mask tracer — so this is wiring, and the way wiring fails is by
 *      passing the wrong sign, the wrong grid, or the wrong mask.
 *   2. FEATHER must not MOVE the selection. Measured before it was built: the
 *      app's existing feather, in `removeBackground`, is a one-sided linear
 *      ramp that puts the 50% point feather/2 INSIDE the true edge. A
 *      Gaussian holds 50% exactly on the edge at every sigma. Softening a
 *      selection that also shifts it is a different operation from the one
 *      Photoshop and Illustrator call feather.
 *   3. COPY places a new shape over the pixels it copied, and the arithmetic
 *      that is easy to get wrong is the ROTATED case — a sub-rectangle of a
 *      rotated image is not at the offset its unrotated coordinates suggest.
 *   4. CUT is Copy then Remove, and the failure mode is doing one of the two.
 *
 * What this CANNOT cover, and a browser would: the pixels Copy actually
 * composites, and whether a feathered edge reads as soft on real artwork.
 * Canvas, Path2D and toDataURL do not exist here.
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

const grab = n => {
  let i = pro.indexOf(`\nasync function ${n}(`);
  if (i < 0) i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const lift = (names, free = {}) => {
  const keys = Object.keys(free);
  return new Function(...keys, names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")(...keys.map(k => free[k]));
};
const EPS = (() => { const m = /const IMG_MASK_EPS = ([\d.]+);/.exec(pro); return m ? +m[1] : null; })();
const FEATHER_K = (() => { const m = /const FEATHER_SIGMA_PER_PX = ([\d.]+);/.exec(pro); return m ? +m[1] : null; })();

const MW = 61, MH = 43;
const mkMask = fn => { const m = new Uint8Array(MW * MH);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) m[y * MW + x] = fn(x, y) ? 1 : 0;
  return m; };
const count = m => { let n = 0; for (const v of m) if (v) n++; return n; };
/* Off-centre and not square, so a transposed or mirrored read cannot land on
   the right answer by symmetry (rule 13). */
const SEL = mkMask((x, y) => x >= 12 && x < 34 && y >= 8 && y < 27);

/* ---------------- the rig ---------------- */

function verbWith(o){
  const calls = [];
  const rec = name => (...args) => { calls.push({ name, args }); };
  const shape = { id: 4, type: "image", href: "SRC", x: 100, y: 50, w: 244, h: 172,
                  rot: o.rot || 0, opacity: 1, imgMask: o.imgMask || undefined };
  const state = { shapes: [shape], nextId: 9 };
  /* `pixSel` and what `byId` hands back must not come from one field (rule 30):
     a build writing to the selection's own copy of the shape instead of to the
     document's would otherwise be indistinguishable from one that did it
     right. */
  const pixSel = o.pixSel === null ? null
    : { shapeId: 4, page: 0, mw: MW, mh: MH, mask: o.mask || SEL,
        d: "M0,0 L1,0 L1,1 L0,1 Z", loops: 1, label: "Selection",
        feather: o.feather || 0 };
  const helpers = lift(["imgMaskFromMask", "imgMaskRaster", "imgMaskCombine", "maskBBox", "subRectPlacement"],
                       { FCVectorize: V, IMG_MASK_EPS: EPS, FEATHER_SIGMA_PER_PX: FEATHER_K });
  const made = [];
  const run = new Function(
    "pixSel", "doc", "state", "byId", "toast", "pushHistory", "renderAll", "renderFormat",
    "scheduleAutosave", "setPixSel", "clearPixSel", "FCVectorize", "makeShape", "sel",
    "imgMaskCombine", "imgMaskFromMask", "imgMaskRaster", "maskBBox", "subRectPlacement",
    "cropToMask", "vecInsertAt", "selConn", "which", "arg",
    grab("pixSelGrow") + "\n" + grab("pixSelFeather") + "\n" + grab("pixSelCopy") + "\n" +
    grab("pixSelCut") + "\n" + grab("pixSelExtract") +
    "\nreturn which === 'grow' ? pixSelGrow(arg) : which === 'feather' ? pixSelFeather(arg)" +
    "     : which === 'copy' ? pixSelCopy() : pixSelCut();"
  )(
    pixSel, { cur: 0 }, state,
    id => (id === 4 ? shape : null),
    rec("toast"), rec("pushHistory"), rec("renderAll"), rec("renderFormat"),
    rec("scheduleAutosave"),
    (...args) => { calls.push({ name: "setPixSel", args }); return { loops: 1 }; },
    () => { calls.push({ name: "clearPixSel", args: [] }); },
    V,
    /* The real `makeShape` BUILDS a shape and returns it. It does NOT insert
       it — `mskApply` splices its result into `state.shapes` itself, and so
       must every other caller. The first version of this stub pushed, which
       made it more generous than the function it stood in for, and a verb that
       never inserted its new shape passed every test here while doing nothing
       at all on screen. A fixture that cannot fail the way the real thing
       fails is not a fixture (rule 18). */
    (def, x, y) => { const s = { id: state.nextId++, type: def.t, href: def.href,
                                 w: def.w, h: def.h, x: Math.round(x - def.w/2), y: Math.round(y - def.h/2), rot: 0 };
                     made.push(s); return s; },
    new Set(),
    helpers.imgMaskCombine, helpers.imgMaskFromMask, helpers.imgMaskRaster,
    helpers.maskBBox, helpers.subRectPlacement,
    /* Matches the real contract: `{ href }` or `{ error }`, never a bare
       string. A stub returning the old shape would let a caller that still
       reads the return value as an href pass while shipping "undefined" into
       the document. */
    async (...args) => { calls.push({ name: "cropToMask", args });
                         return o.cropFails ? { error: "That image could not be decoded" } : { href: "CROPPED-PNG" }; },
    /* The real one stacks just above the source. Returning the source's own
       index would put the copy UNDER it, so the rig returns what the real
       function returns and the placement stays testable. */
    (shapes, src) => shapes.indexOf(src) + 1,
    null, o.which, o.arg
  );
  return { calls, shape, state, made, run, of: n => calls.filter(c => c.name === n) };
}

/* ---------------- Grow and Contract ---------------- */

t("Grow expands the held selection and Contract shrinks it", () => {
  a(count(SEL) > 0 && count(SEL) < MW * MH, "fixture is all-or-nothing");
  const grown = verbWith({ which: "grow", arg: 3 }).of("setPixSel")[0];
  const shrunk = verbWith({ which: "grow", arg: -3 }).of("setPixSel")[0];
  a(grown && shrunk, "Grow did not hand a mask to setPixSel");
  const g = count(grown.args[1]), s = count(shrunk.args[1]), base = count(SEL);
  a(g > base, `growing by 3 gave ${g} pixels, no more than the ${base} it started with`);
  a(s < base, `contracting by 3 gave ${s} pixels, no fewer than the ${base} it started with`);
  /* EXISTENCE: the two must differ by roughly the perimeter, or a build that
     returned the input for both would satisfy "more" and "fewer" by accident
     if the comparisons were the other way round. */
  a(g - base > 100 && base - s > 100, `the change is implausibly small: +${g - base}, -${base - s}`);
});

t("Grow only ever ADDS to the selection, and Contract only takes away", () => {
  /* Counting pixels is not enough: a grow that reads the grid transposed still
     produces MORE pixels, just in the wrong places. The containment is the
     property that says the shape is the one it started from. */
  const grown = verbWith({ which: "grow", arg: 3 }).of("setPixSel")[0].args[1];
  const shrunk = verbWith({ which: "grow", arg: -3 }).of("setPixSel")[0].args[1];
  let lost = 0, gained = 0;
  for (let i = 0; i < SEL.length; i++){
    if (SEL[i] && !grown[i]) lost++;
    if (!SEL[i] && shrunk[i]) gained++;
  }
  a(lost === 0, `growing DROPPED ${lost} pixels that were selected — the grow is not on the same grid`);
  a(gained === 0, `contracting ADDED ${gained} pixels that were not selected`);
  /* And it has to stay a solid block: a transposed grow smears the region
     across the frame even when it contains the original. */
  const bb = lift(["maskBBox"]).maskBBox(grown, MW, MH);
  a(bb.x0 >= 12 - 4 && bb.x1 <= 34 + 4 && bb.y0 >= 8 - 4 && bb.y1 <= 27 + 4,
    `the grown selection spans ${bb.x0}..${bb.x1} x ${bb.y0}..${bb.y1}, which is not the fixture grown by 3`);
});

t("Grow keeps the mask on the same grid it came from", () => {
  /* The grid is handed on to setPixSel and everything downstream reads it.
     Transposing it puts the ants at right angles to the picture. */
  const c = verbWith({ which: "grow", arg: 2 }).of("setPixSel")[0];
  a(c.args[2] === MW && c.args[3] === MH, `handed over as ${c.args[2]}x${c.args[3]}, wanted ${MW}x${MH}`);
  a(c.args[1].length === MW * MH, `the mask is ${c.args[1].length} long, wanted ${MW * MH}`);
});

t("Grow is not an undo step and does not touch the document", () => {
  const r = verbWith({ which: "grow", arg: 3 });
  a(r.of("setPixSel").length === 1, "Grow did not run to completion, so an absent pushHistory proves nothing");
  a(r.of("pushHistory").length === 0, "growing a selection pushed history");
  a(r.shape.imgMask === undefined, "Grow wrote to the document mask");
});

t("Grow by zero is not an edit at all", () => {
  /* `growMask` returns its input for r=0, so the MASK is safe either way and
     counting pixels cannot see this. What differs is that the selection gets
     re-traced and relabelled — the panel would read "Grown 0px" for a thing
     that did nothing. */
  const c = verbWith({ which: "grow", arg: 0 }).of("setPixSel");
  a(c.length === 0, `a zero-pixel grow re-labelled the selection as "${c.length && c[0].args[4]}"`);
});

t("Grow carries the feather it was holding", () => {
  /* Feather is a property of the selection; growing it is not a reason to
     forget how soft its edge is. */
  const c = verbWith({ which: "grow", arg: 2, feather: 5 }).of("setPixSel")[0];
  a(c.args[5] === 5, `the feather arrived as ${c.args[5]}, wanted 5`);
});

/* ---------------- Feather ---------------- */

t("Feather does not move the selection", () => {
  /* The measurement this was chosen on: `removeBackground`'s feather is a
     one-sided linear ramp and puts the 50% point feather/2 INSIDE the true
     edge. A selection feather that also shifts the selection is a different
     operation. So the MASK is untouched and only the softness is recorded. */
  const r = verbWith({ which: "feather", arg: 6 });
  const c = r.of("setPixSel");
  a(c.length === 1, `setPixSel was called ${c.length} times, wanted once`);
  let wrong = 0;
  for (let i = 0; i < SEL.length; i++) if (c[0].args[1][i] !== SEL[i]) wrong++;
  a(wrong === 0, `${wrong} pixels changed side — feather moved the selection instead of softening it`);
  a(c[0].args[5] === 6, `the feather was recorded as ${c[0].args[5]}, wanted 6`);
});

t("the feather is clamped where the selection is built, not at each caller", () => {
  /* Clamped in ONE place on purpose. Two clamps with the same bound means a
     sabotage on either survives, because the other still catches it — which is
     what this sweep reported before the second one was removed. So the test
     goes at `setPixSel`, which constructs every selection there is. */
  const S = lift(["setPixSel"], {
    FCVectorize: V, toast: () => {}, clearPixSel: () => {}, doc: { cur: 0 },
    renderOverlay: () => {}, renderFormat: () => {}, renderPixSel: () => {},
    pixSelPainted: null, pixSel: null,
  });
  const shape = { id: 1, w: 200, h: 100 };
  for (const [give, want, why] of [[-4, 0, "a negative feather"], [1e6, Math.max(MW, MH), "an absurd feather"],
                                   [NaN, 0, "a feather that is not a number"], [6, 6, "an ordinary feather"]]){
    /* No escape hatch. `setPixSel` returns the selection it built, so a build
       where it does not is a build this test cannot check — and skipping
       quietly would leave the assertion measuring nothing (rule 18). */
    const got = S.setPixSel(shape, SEL, MW, MH, "x", give);
    a(got && typeof got === "object", `setPixSel returned ${got} instead of the selection it built`);
    a(got.feather === want, `${why} was stored as ${got.feather}, wanted ${want}`);
  }
});

t("a feathered mask blurs symmetrically, so the edge stays where it was", () => {
  /* The property, not the constant. Blur the mask at the sigma the build
     derives and check the 50% point has not moved and the 10-90 transition is
     the feather that was asked for. */
  a(FEATHER_K != null, "FEATHER_SIGMA_PER_PX is not in this build");
  const W = 160, H = 5, edge = 80;
  const m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[y * W + x] = x < edge ? 1 : 0;
  const feather = 8, sigma = feather * FEATHER_K;
  a(sigma > 0, `sigma came out as ${sigma}`);
  const r = Math.ceil(sigma * 4), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++){ const v = Math.exp(-i * i / (2 * sigma * sigma)); k.push(v); sum += v; }
  const row = new Float64Array(W);
  for (let x = 0; x < W; x++){
    let v = 0;
    for (let i = -r; i <= r; i++) v += (Math.min(W - 1, Math.max(0, x + i)) < edge ? 1 : 0) * k[i + r];
    row[x] = v / sum;
  }
  const cross = lvl => { for (let x = 0; x < W - 1; x++){ const A = row[x], B = row[x + 1];
    if (A >= lvl && B < lvl) return x + (A - lvl) / (A - B); } return NaN; };
  const x50 = cross(0.5), width = cross(0.1) - cross(0.9);
  a(Math.abs(x50 - (edge - 0.5)) < 0.05,
    `the 50% point sits at ${x50.toFixed(2)} but the edge is at ${edge - 0.5} — the feather moved the selection`);
  a(Math.abs(width - feather) < 0.2,
    `the 10-90 transition is ${width.toFixed(2)} wide for a feather of ${feather}`);
});

t("the feather reaches the document mask as a blur, in the box's own units", () => {
  /* The stored path is normalised 0..1, so a sigma in mask pixels would be
     meaningless on a shape of any other size. It has to be stored normalised
     too and multiplied back out at render time — per axis, because a mask is
     rarely the same aspect as the box it lands in. */
  const M = lift(["imgMaskCombine", "imgMaskFromMask", "imgMaskRaster"], { FCVectorize: V, IMG_MASK_EPS: EPS, FEATHER_SIGMA_PER_PX: FEATHER_K });
  const keep = M.imgMaskCombine(null, SEL, MW, MH, 6);
  a(keep && keep.blur, "a feathered Remove stored no blur at all");
  a(keep.blur.x > 0 && keep.blur.y > 0, `blur stored as ${JSON.stringify(keep.blur)}`);
  a(keep.blur.x < 1 && keep.blur.y < 1, "the blur looks like mask pixels rather than a fraction of the box");
  /* Computed here rather than read back off the object under test — reading it
     back makes any pair self-consistent, including a swapped one. The mask is
     61x43, so the two axes are genuinely different numbers (rule 13). */
  const sigma = 6 * FEATHER_K;
  a(Math.abs(keep.blur.x - sigma / MW) < 1e-9,
    `blur.x is ${keep.blur.x}, wanted ${sigma / MW} — sigma over the mask WIDTH`);
  a(Math.abs(keep.blur.y - sigma / MH) < 1e-9,
    `blur.y is ${keep.blur.y}, wanted ${sigma / MH} — sigma over the mask HEIGHT`);
  /* EXISTENCE: an unfeathered Remove must NOT carry one, or "it stored a blur"
     is true of every build. */
  const hard = M.imgMaskCombine(null, SEL, MW, MH, 0);
  a(!hard.blur, "an unfeathered Remove stored a blur anyway");
});

t("a feathered mask renders through a blur filter that something references", () => {
  const M = lift(["imgMaskCombine", "imgMaskFromMask", "imgMaskRaster"], { FCVectorize: V, IMG_MASK_EPS: EPS, FEATHER_SIGMA_PER_PX: FEATHER_K });
  const keep = M.imgMaskCombine(null, SEL, MW, MH, 6);
  const mk = lift(["imgMaskMarkup"], { FEATHER_SIGMA_PER_PX: FEATHER_K })
    .imgMaskMarkup({ id: 5, type: "image", w: 200, h: 100, imgMask: keep });
  a(/<filter id="([^"]+)"/.test(mk.def), `no filter in the mask markup: ${mk.def.slice(0, 200)}`);
  const id = /<filter id="([^"]+)"/.exec(mk.def)[1];
  a(mk.def.includes(`url(#${id})`), "the blur filter is defined but nothing references it");
  a(/feGaussianBlur/.test(mk.def), "the filter is not a blur");
  const sd = /stdDeviation="([\d.]+)[\s,]+([\d.]+)"/.exec(mk.def);
  a(sd, `stdDeviation is not a per-axis pair: ${mk.def.slice(0, 260)}`);
  a(+sd[1] === keep.blur.x * 200 && +sd[2] === keep.blur.y * 100,
    `stdDeviation ${sd[1]},${sd[2]} does not match the box scale`);
});

t("an empty selection has no bounding box", () => {
  /* Without this, Copy takes a box of negative size and makes a shape out of
     nothing. The verb has its own guard, and this is the helper the guard
     trusts. */
  const B = lift(["maskBBox"]);
  a(B.maskBBox(new Uint8Array(MW * MH), MW, MH) === null,
    "an all-empty mask reported a bounding box");
  /* EXISTENCE: it must find a real one, or "returns null" is trivially true. */
  const bb = B.maskBBox(SEL, MW, MH);
  a(bb && bb.x0 === 12 && bb.x1 === 34 && bb.y0 === 8 && bb.y1 === 27,
    `the bounding box came back as ${JSON.stringify(bb)}, wanted 12..34 x 8..27`);
});

t("Remove and Invert both carry the feather through to the mask", () => {
  /* Feather is set on the selection and CONSUMED elsewhere, so every verb
     between the two has to hand it on. Remove dropping it renders a hard edge
     for a soft selection; Invert dropping it loses the setting silently on the
     way to Remove, which is the exact route "remove the background softly"
     takes. */
  const rig = lift(["pixSelRemove", "pixSelInvert", "imgMaskCombine", "imgMaskFromMask", "imgMaskRaster"],
                   { FCVectorize: V, IMG_MASK_EPS: EPS, FEATHER_SIGMA_PER_PX: FEATHER_K });
  const shape = { id: 4, type: "image", href: "SRC", w: 200, h: 100 };
  const seen = [];
  const run = (which, feather) => new Function(
    "pixSel", "doc", "byId", "toast", "pushHistory", "renderAll", "renderFormat",
    "scheduleAutosave", "setPixSel", "clearPixSel", "imgMaskCombine", "which",
    grab("pixSelRemove") + "\n" + grab("pixSelInvert") +
    "\nreturn which === 'remove' ? pixSelRemove() : pixSelInvert();"
  )(
    { shapeId: 4, page: 0, mw: MW, mh: MH, mask: SEL, d: "M0,0 L1,0 L1,1 L0,1 Z", loops: 1, feather },
    { cur: 0 }, () => shape, () => {}, () => {}, () => {}, () => {}, () => {},
    (...args) => { seen.push(args[5]); return { loops: 1 }; }, () => {},
    rig.imgMaskCombine, which
  );
  run("remove", 6);
  a(shape.imgMask && shape.imgMask.blur, "Remove dropped the feather — the mask came out hard-edged");
  run("invert", 6);
  a(seen.length === 1 && seen[0] === 6, `Invert handed the feather on as ${seen[0]}, wanted 6`);
});

/* ---------------- Copy ---------------- */

/* Copy and Cut are async because the decode is — there is no decoded-image
   cache in this app, checked rather than assumed. `verbWith` hands back the
   promise so these can await the document change rather than racing it. */
const asyncTests = [];
const ta = (n, fn) => asyncTests.push([n, fn]);
const runVerb = async o => { const r = verbWith(o); await r.run; return r; };

ta("the copy actually lands in the document", async () => {
  /* Reported from a browser: Copy and Cut "did nothing". They built the shape
     and dropped it, because `makeShape` returns a shape rather than inserting
     one. Nothing threw, the toast still said it had worked, and the suite was
     green — the stub was doing the insert the code never did. */
  const r = await runVerb({ which: "copy" });
  a(r.made.length === 1, `Copy built ${r.made.length} shapes, wanted one`);
  a(r.state.shapes.length === 2,
    `the document holds ${r.state.shapes.length} shapes — the copy was built and thrown away`);
  a(r.state.shapes.includes(r.made[0]), "the shape in the document is not the one Copy built");
  /* Above the source, not below it. Inserted underneath, the copy is hidden by
     the very image it was taken from and the command looks like it did
     nothing — the same symptom as not inserting at all, for a different
     reason. `vecInsertAt` is the mask tracer's own answer to this. */
  a(r.state.shapes.indexOf(r.made[0]) > r.state.shapes.indexOf(r.shape),
    "the copy was stacked UNDER the image it came from, where it cannot be seen");
});

ta("the copy is placed over the pixels it came from", async () => {
  const r = await runVerb({ which: "copy" });
  a(r.made.length === 1, `Copy made ${r.made.length} shapes, wanted one`);
  const n = r.made[0];
  /* SEL runs x 12..33 of 61 and y 8..26 of 43, on a 244x172 box at (100,50). */
  const wantW = (34 - 12) / MW * 244, wantH = (27 - 8) / MH * 172;
  a(Math.abs(n.w - wantW) < 1.5, `the copy is ${n.w} wide, wanted about ${wantW.toFixed(1)}`);
  a(Math.abs(n.h - wantH) < 1.5, `the copy is ${n.h} tall, wanted about ${wantH.toFixed(1)}`);
  a(Math.abs(n.x - (100 + 12 / MW * 244)) < 1.5, `the copy sits at x=${n.x}`);
  a(Math.abs(n.y - (50 + 8 / MH * 172)) < 1.5, `the copy sits at y=${n.y}`);
});

ta("a copy from a ROTATED image lands on the pixels it came from", async () => {
  /* The arithmetic that is easy to get wrong. A sub-rectangle of a rotated
     image is not at the offset its unrotated coordinates suggest: it has to be
     rotated about the SOURCE's centre, while the copy itself rotates about its
     own. An unrotated fixture cannot see the difference at all (rule 13). */
  const rot = 37;
  const r = await runVerb({ which: "copy", rot });
  a(r.made.length === 1, "Copy made no shape");
  const n = r.made[0];
  a(n.rot === rot, `the copy came out at ${n.rot} degrees, not the source's ${rot}`);
  /* Where the sub-rectangle's centre really is, computed independently. */
  const s = r.shape;
  const lcx = (12 + 34) / 2 / MW * s.w, lcy = (8 + 27) / 2 / MH * s.h;
  const cx = s.w / 2, cy = s.h / 2, A = rot * Math.PI / 180;
  const dx = lcx - cx, dy = lcy - cy;
  const wx = s.x + cx + dx * Math.cos(A) - dy * Math.sin(A);
  const wy = s.y + cy + dx * Math.sin(A) + dy * Math.cos(A);
  const gotX = n.x + n.w / 2, gotY = n.y + n.h / 2;
  a(Math.hypot(gotX - wx, gotY - wy) < 1.5,
    `the copy's centre is at ${gotX.toFixed(1)},${gotY.toFixed(1)} but the pixels it came from are at ${wx.toFixed(1)},${wy.toFixed(1)}`);
  /* EXISTENCE: the rotated answer must differ from the unrotated one, or this
     test passes on a build that ignores rotation entirely. */
  const flat = (await runVerb({ which: "copy" })).made[0];
  a(Math.hypot(gotX - (flat.x + flat.w / 2), gotY - (flat.y + flat.h / 2)) > 5,
    "the rotated and unrotated placements agree, so this fixture cannot see the rotation");
});

ta("Copy is an undo step, leaves the source alone and keeps the selection", async () => {
  const r = await runVerb({ which: "copy" });
  a(r.of("pushHistory").length === 1, "adding a shape was not pushed to history");
  a(r.shape.href === "SRC", `Copy changed the source's pixels to ${r.shape.href}`);
  a(r.shape.imgMask === undefined, "Copy masked the source");
  a(r.of("clearPixSel").length === 0, "Copy dropped the selection — copying is not supposed to consume it");
});

ta("Copy with nothing selected adds nothing", async () => {
  /* The helper returning null is only half of it (rule 23): the VERB has to
     act on that, and a build that skipped the check would make a shape of
     negative size out of an empty box. */
  const r = await runVerb({ which: "copy", mask: new Uint8Array(MW * MH) });
  a(r.made.length === 0, `a shape was made from an empty selection: ${JSON.stringify(r.made[0])}`);
  a(r.of("pushHistory").length === 0, "history was pushed for a copy of nothing");
  a(r.of("cropToMask").length === 0, "the pixels were read for a selection with no pixels in it");
});

ta("Cut keeps the selection so one Ctrl+Z puts you back where you were", async () => {
  /* Overruled from a browser, and rightly. Consuming the selection meant that
     undoing a Remove or a Cut left nothing selected, so getting back to the
     state before the verb meant running the whole background remove again.
     Photoshop keeps the selection after a delete for exactly this reason: the
     selection is what you are HOLDING, and undo restores the document, not
     your hands. */
  const r = await runVerb({ which: "cut" });
  a(r.of("clearPixSel").length === 0,
    "Cut dropped the selection, so undoing it leaves you with nothing to act on");
});

ta("Copy that cannot read the pixels adds nothing", async () => {
  const r = await runVerb({ which: "copy", cropFails: true });
  a(r.made.length === 0, "a shape was added from a failed crop");
  a(r.of("pushHistory").length === 0, "history was pushed for a copy that did not happen");
  a(r.of("toast").length >= 1, "nothing was said about the copy failing");
  /* And it must say WHICH step, not a single message covering three faults. */
  a(/decoded/.test(String(r.of("toast")[0].args[0])),
    `the failure was reported as "${r.of("toast")[0].args[0]}", which does not name the step`);
});

/* ---------------- Cut ---------------- */

ta("Cut both copies and removes", async () => {
  /* The failure mode is doing one of the two, and each half looks like a
     working command on its own. */
  const r = await runVerb({ which: "cut" });
  a(r.made.length === 1, `Cut made ${r.made.length} shapes, wanted one`);
  a(r.state.shapes.includes(r.made[0]), "Cut removed the pixels but never added the piece it cut");
  a(r.shape.imgMask && r.shape.imgMask.d, "Cut copied the pixels but never removed them");
  a(r.shape.href === "SRC", "Cut committed the source's pixels instead of masking them");
});

ta("Cut is a single undo step", async () => {
  /* Two pushes means Ctrl+Z leaves the copy sitting over a hole, which is the
     worst of both. */
  const r = await runVerb({ which: "cut" });
  a(r.of("pushHistory").length === 1,
    `Cut pushed history ${r.of("pushHistory").length} times — one Ctrl+Z must undo the whole thing`);
});

ta("Cut that cannot copy does not remove either", async () => {
  const r = await runVerb({ which: "cut", cropFails: true });
  a(r.made.length === 0, "a shape was added from a failed crop");
  a(!r.shape.imgMask, "Cut removed the pixels after failing to copy them — they are gone with nothing to show for it");
  a(r.of("pushHistory").length === 0, "history was pushed for a cut that did not happen");
});

/* ---------------- Trace to vector (slice 4) ---------------- */

function traceWith(o){
  const calls = [], made = [];
  const shape = { id: 4, type: "image", href: "SRC", x: 100, y: 50, w: 244, h: 172, rot: 0 };
  const shapes = [shape];
  const pixSel = o.pixSel === null ? null
    : { shapeId: 4, page: 0, mw: MW, mh: MH, mask: o.mask || SEL, d: "M0,0 Z", loops: 1, feather: 0 };
  new Function(
    "pixSel", "doc", "state", "byId", "toast", "pushHistory", "renderAll", "renderFormat",
    "scheduleAutosave", "FCVectorize", "vecPlacement", "vecInsertAt", "makeShape", "sel", "selConn",
    grab("pixSelTrace") + "\nreturn pixSelTrace();"
  )(
    pixSel, { cur: 0 }, { shapes },
    id => (id === 4 ? shape : null),
    (...args) => calls.push({ name: "toast", args }),
    (...args) => calls.push({ name: "pushHistory", args }),
    () => {}, () => {}, () => {},
    V,
    (src) => ({ x: src.x, y: src.y, w: src.w, h: src.h }),
    () => 0,
    (def, x, y) => { const n = { id: 77, type: def.t, subpaths: def.subpaths, name: def.name,
                                 w: def.w, h: def.h, x, y }; made.push(n); return n; },
    new Set(), null
  );
  return { calls, shape, shapes, made, of: n => calls.filter(c => c.name === n) };
}

t("Trace to vector adds a path over the image and leaves the image alone", () => {
  const r = traceWith({});
  a(r.made.length === 1, `Trace made ${r.made.length} shapes, wanted one`);
  const n = r.made[0];
  a(n.type === "path", `Trace made a ${n.type}, not a path`);
  a(n.subpaths && n.subpaths.length > 0, "the traced path has no subpaths");
  a(n.x === 100 && n.y === 50 && n.w === 244 && n.h === 172,
    `the traced path is at ${n.x},${n.y} ${n.w}x${n.h}, not over the image it came from`);
  a(r.shape.href === "SRC" && !r.shape.imgMask, "Trace changed the image");
  a(r.shapes.includes(n) || r.shapes.length === 2, "the traced path was never put into the document");
});

t("Trace to vector is an undo step that does not consume the selection", () => {
  /* Unlike Remove and Cut. Wanting the outline AND then the cut is ordinary. */
  const r = traceWith({});
  a(r.of("pushHistory").length === 1, "adding a shape was not pushed to history");
  a(r.calls.every(c => c.name !== "clearPixSel"), "Trace dropped the selection");
});

t("Trace to vector uses a smoothed edge, not the ants' own", () => {
  /* The ants are judged against the pixels under them and must stay literal; a
     path you are about to node-edit wants curves. Measured, so the assertion
     is on the thing that actually separates the two: an unsmoothed trace gives
     0 of 25 points a bezier handle, a smoothed one gives all 26. */
  const pts = traceWith({}).made[0].subpaths[0].pts;
  const handled = pts.filter(pt => pt.hi || pt.ho).length;
  a(pts.length > 4, `the traced subpath has only ${pts.length} points`);
  a(handled > pts.length / 2,
    `only ${handled} of ${pts.length} points carry a bezier handle — this is the ants' literal outline`);
});

t("Trace to vector reads the mask on its own grid", () => {
  /* `pathDToSubpaths` normalises by the grid it is handed, so transposing it
     silently squashes the path along one axis and stretches it along the
     other. The fixture is 61x43 and the region is off-centre, so a transposed
     read cannot land on the right answer by symmetry (rule 13). */
  const pts = traceWith({}).made[0].subpaths[0].pts;
  const xs = pts.map(pt => pt.x), ys = pts.map(pt => pt.y);
  /* SEL runs x 12..34 of 61 and y 8..27 of 43. */
  a(Math.abs(Math.min(...xs) - 12 / MW) < 0.03 && Math.abs(Math.max(...xs) - 34 / MW) < 0.03,
    `the path spans x ${Math.min(...xs).toFixed(3)}..${Math.max(...xs).toFixed(3)}, wanted ${(12/MW).toFixed(3)}..${(34/MW).toFixed(3)}`);
  a(Math.abs(Math.min(...ys) - 8 / MH) < 0.03 && Math.abs(Math.max(...ys) - 27 / MH) < 0.03,
    `the path spans y ${Math.min(...ys).toFixed(3)}..${Math.max(...ys).toFixed(3)}, wanted ${(8/MH).toFixed(3)}..${(27/MH).toFixed(3)}`);
});

t("Trace to vector with nothing selected adds nothing", () => {
  const r = traceWith({ mask: new Uint8Array(MW * MH) });
  a(r.made.length === 0, "a path was traced from an empty selection");
  a(r.of("pushHistory").length === 0, "history was pushed for a trace that did not happen");
});

/* ---------------- the menu ---------------- */

const CTX = (() => {
  const i = pro.indexOf('ctxMenu.innerHTML = html;');
  const j = pro.lastIndexOf('ctxAt = toWorld(e);', i);
  return (i < 0 || j < 0) ? "" : pro.slice(j, i).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
})();

t("every new verb is offered and wired", () => {
  a(CTX.length > 400, `the context-menu builder was not found (${CTX.length} chars)`);
  const disp = pro.slice(pro.indexOf('ctxMenu.addEventListener("click"'));
  for (const act of ["pxgrow", "pxshrink", "pxfeather", "pxcopy", "pxcut", "pxtrace"]){
    a(new RegExp(`data-cx="${act}"`).test(CTX), `the menu does not offer ${act}`);
    a(new RegExp(`act === "${act}"`).test(disp), `${act} is offered but wired to nothing`);
  }
  /* Wired is not enough: Contract has to pass a NEGATIVE, and a menu where
     both buttons grow looks like one of them doing nothing. */
  const grow = /act === "pxgrow"\)\{ pixSelGrow\((-?[\d.]+)\)/.exec(disp);
  const shrink = /act === "pxshrink"\)\{ pixSelGrow\((-?[\d.]+)\)/.exec(disp);
  a(grow && shrink, "Grow and Contract are not both wired to pixSelGrow with a distance");
  a(+grow[1] > 0, `Grow passes ${grow[1]}`);
  a(+shrink[1] < 0, `Contract passes ${shrink[1]}, which grows the selection`);
});


t("a menu longer than the window can still be scrolled to the bottom", () => {
  /* Reported from a browser as "there is no feather". It was there — four
     entries below the bottom of the screen. `placeCtx` clamps the top with
     `Math.max(8, Math.min(innerHeight - height - 8, y))`, which cannot help
     when the menu is TALLER than the window: the inner term goes negative, the
     top pins to 8, and everything past the bottom edge is unreachable with no
     scrollbar to say so. The image menu is well past thirty entries. */
  const css = /\.menu\{([^}]*)\}/.exec(pro);
  a(css, ".menu has no style rule at all");
  a(/max-height/.test(css[1]), "the menu has no maximum height, so a long one runs off the screen");
  a(/overflow-y\s*:\s*(auto|scroll)/.test(css[1]),
    "the menu is capped but cannot be scrolled, which hides the overflow instead of reaching it");
  /* EXISTENCE: the image menu really is long enough for this to matter, or the
     rule above is guarding nothing. */
  const i = pro.indexOf('ctxMenu.innerHTML = html;'), j = pro.lastIndexOf('ctxAt = toWorld(e);', i);
  const n = (pro.slice(j, i).match(/class="mi"/g) || []).length;
  a(n > 25, `the image context menu has only ${n} entries, so overflow is not a real risk here`);
});

t("an async verb cannot fail silently", () => {
  /* Reported twice from a browser as "copy and cut do nothing". The first
     cause was a missing insert. The second could not be diagnosed AT ALL,
     because `pixSelCopy()` is called from the dispatcher with no `.catch()` —
     so anything that throws inside an async verb becomes an unhandled
     rejection and disappears: no toast, no console, no shape, nothing to
     report. A command that can fail invisibly cannot be debugged from a
     browser pass, which is the only place these faults appear. */
  /* Bounded by the END OF THE LISTENER, not by a character count. It was
     `slice(0, 4000)`, and N+56 pushed `pxcut` past the 4000th character by
     adding menu entries in front of it — so the window cut the line in half,
     `[^\n]*` matched up to the truncation, and the test failed with "pxcut
     runs an async verb with no failure path" while the `.catch` sat there
     untouched. Rule 40: the failure message actively misled, because the
     obvious reading is that the guard was removed. A magic length is not a
     bound (rule 32) — it is a bet that nothing above will ever grow. */
  const disp = pro.slice(pro.indexOf('ctxMenu.addEventListener("click"'));
  const end = disp.indexOf("\n});");
  a(end > 0, "the context-menu dispatcher has no recognisable end");
  const win = disp.slice(0, end);
  for (const act of ["pxcopy", "pxcut", "maskflatten"]){
    const m = new RegExp(`act === "${act}"\\)\\{([^\\n]*)`).exec(win);
    a(m, `${act} is not wired in the dispatcher`);
    a(/catch|verbFailed|runVerb/.test(m[1]),
      `${act} runs an async verb with no failure path: ${m[1].trim()}`);
  }
});

/* Runs the real `cropToMask` against a canvas fake that is STRICT — unknown
   property writes throw, non-finite transforms throw, toDataURL refuses a
   zero-sized canvas. Reading the source cannot tell whether a fallback is
   REACHABLE; an unreachable one sits there looking correct, which is how the
   first version of this test passed its own sabotage. */
function cropWith(o){
  const ops = [];
  const ctx = new Proxy({
    globalCompositeOperation: "source-over", fillStyle: "", filter: "none",
    drawImage: (...args) => ops.push(["drawImage", args.length]),
    save: () => {}, restore: () => {},
    translate: (x, y) => { if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`translate(${x},${y})`); },
    scale: (x, y) => { if (!Number.isFinite(x) || !Number.isFinite(y) || !x || !y) throw new Error(`scale(${x},${y})`); },
    fill: pth => { if (!pth || !pth.d) throw new Error("fill() with no path"); ops.push(["fill"]); },
  }, { set(t, k, v){ if (!(k in t)) throw new Error("unknown ctx property: " + String(k)); t[k] = v; return true; } });
  const cv = { width: 0, height: 0, getContext: () => ctx,
    toDataURL(){ if (o.taint) { const e = new Error("tainted"); e.name = "SecurityError"; throw e; }
                 if (!(this.width > 0 && this.height > 0)) throw new Error(`toDataURL on ${this.width}x${this.height}`);
                 return "data:image/png;base64,AAAA"; } };
  const fn = new Function("Image", "document", "Path2D", "FCVectorize", "IMG_MASK_EPS",
    "FEATHER_SIGMA_PER_PX", "imgMaskFromMask",
    grab("cropToMask") + "\nreturn cropToMask;")(
    function(){ const im = { naturalWidth: o.iw, naturalHeight: o.ih };
      Object.defineProperty(im, "src", { set(){ setTimeout(() => o.broken ? im.onerror() : im.onload(), 0); } });
      return im; },
    { createElement: () => cv }, function(d){ this.d = d; },
    V, EPS, FEATHER_K,
    lift(["imgMaskFromMask"], { FCVectorize: V, IMG_MASK_EPS: EPS }).imgMaskFromMask);
  const bb = lift(["maskBBox"]).maskBBox(SEL, MW, MH);
  return fn({ href: o.href || "data:image/png;base64,AAAA", w: o.w, h: o.h }, SEL, MW, MH, bb, o.feather || 0);
}

ta("a sizeless image falls back to its box rather than refusing", async () => {
  /* An SVG data URL with no width or height attribute decodes fine and reports
     a natural size of ZERO. Refusing there is a dead end for a perfectly good
     picture; the shape's box is the size it is drawn at anyway. RUN, not read
     — a fallback with a `return` in front of it reads exactly the same. */
  const ok = await cropWith({ iw: 2600, ih: 1950, w: 300, h: 200 });
  a(ok && ok.href, `an ordinary image failed: ${JSON.stringify(ok)}`);
  const sizeless = await cropWith({ iw: 0, ih: 0, w: 300, h: 200 });
  a(sizeless && sizeless.href,
    `an image reporting no natural size was refused instead of using its box: ${JSON.stringify(sizeless)}`);
});

ta("every failure of the crop names itself, and none is blank", async () => {
  /* Counting distinct messages is not enough — blanking one still leaves
     three, which is why the first version passed its own sabotage. Every
     failure path must produce a message a person could act on. */
  const cases = [["decode", { iw: 2600, ih: 1950, w: 300, h: 200, broken: true }],
                 ["no size at all", { iw: 0, ih: 0, w: 0, h: 0 }],
                 ["tainted canvas", { iw: 2600, ih: 1950, w: 300, h: 200, taint: true }]];
  const seen = new Set();
  for (const [why, o] of cases){
    const r = await cropWith(o);
    a(r && r.error, `${why}: the crop returned ${JSON.stringify(r)} instead of naming the fault`);
    a(r.error.trim().length > 8, `${why}: reported as "${r.error}", which tells nobody anything`);
    seen.add(r.error);
  }
  a(seen.size === cases.length,
    `three different faults share ${seen.size} message(s): ${[...seen].join(" | ")}`);
});

t("the pixel crop says WHICH step failed", () => {
  /* "Could not read those pixels" covers a decode failure, an image with no
     intrinsic size, and a tainted canvas — three different faults with three
     different fixes, and the message distinguishes none of them. A browser
     pass can only report what the app says. */
  const src = grab("cropToMask");
  a(!/is not in this build/.test(src), "cropToMask is not in this build");
  const reasons = (src.match(/error:\s*"/g) || []).length;
  a(reasons >= 3, `the crop reports ${reasons} distinct reasons; a decode failure, a sizeless image and a tainted canvas are three`);
  a(/try\s*\{[\s\S]*toDataURL/.test(src),
    "toDataURL is not guarded — a cross-origin image taints the canvas and throws, and the throw is the whole failure");
});

/* Drained HERE and nowhere earlier. This loop sat in the middle of the file
   for a while, and two `ta(...)` tests registered below it were pushed onto a
   list that had already been emptied: registered, never run, and the suite
   reported green with them in it. An async test that is never awaited is worse
   than no test, because it looks like coverage. The count assertion in the
   sweep is what would eventually have caught it. */
for (const [n, fn] of asyncTests){
  try { await fn(); console.log("PASS", n); p++; }
  catch (e){ console.log("FAIL", n, "->", e.message); f++; }
}

a(asyncTests.length > 0, "no async tests were registered at all");

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Background remover — the preview cache and the Before/After view.
 *
 * Reported from a browser: "once I hit preview I can't reverse unless I cancel
 * or apply". Two faults sat behind that one sentence, and only one of them is
 * visible on screen:
 *
 *   1. no way back to the source image once Preview had replaced it;
 *   2. `bgrState.result` was DECLARED AND NEVER ASSIGNED, so `bgrApply` fell
 *      through to `runBgRemove()` a second time — in Smart mode a whole extra
 *      GrabCut pass, recomputing an answer already on screen.
 *
 * Both are fixed by a signature over everything that changes the ANSWER. So the
 * assertions here are mostly about what that signature does and does NOT
 * contain, because both directions are bugs:
 *
 *   - missing an input  -> a stale cutout applied SILENTLY, the worse fault;
 *   - including a view flag -> flipping to Original and back throws away a
 *     perfectly good result, which is the reported bug reappearing elsewhere.
 *
 * What this cannot cover: whether the toggle is visible, whether the swapped
 * image lands in the right box, or whether the brush marks sit under the
 * pointer. Those are the browser's job.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

/* Search for a NEWLINE plus the declaration. `grabTop` in knife-paths and
   eraser exists because several of these names have a second definition inside
   an inlined engine block, and that one comes first in the file. */
/* A missing name returns a THROWING STUB rather than blowing up at module top
   level. A top-level throw prints a stack trace and no summary line, which the
   sabotage runner reads as zero failures — that is rule 19, and it has already
   cost this project one sabotage that looked survived when it was not. */
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const F = new Function([
  grab("bgrSeedSum"), grab("bgrResultSig"), grab("bgrCached"), grab("bgrViewHref"),
  "return { bgrSeedSum, bgrResultSig, bgrCached, bgrViewHref };",
].join("\n"))();

/* ---------------- fixtures ---------------- */

const W = 40, H = 30;
const seeds = () => new Uint8Array(W * H);
/* Off-centre and off-axis, so that a fault which is itself symmetric about the
   middle still moves the number. */
const mark = (s, x, y, v) => { s[y * W + x] = v; return s; };

const vals = (o = {}) => ({ tolerance: 0.3, feather: 2, shrink: 0,
                            everywhere: false, key: [250, 250, 250], ...o });
const st = (o = {}) => ({ mode: "smart", tool: "rect", picking: false, showing: "before",
                          rect: { x: 4, y: 5, w: 20, h: 16 }, seeds: seeds(),
                          result: null, resultSig: null, shape: { href: "SOURCE" }, ...o });

/* ---------------- the seed checksum ---------------- */

t("two identical seed arrays check the same, and one extra mark does not", () => {
  a(F.bgrSeedSum(seeds()) === F.bgrSeedSum(seeds()), "an empty array is not stable");
  const one = mark(seeds(), 7, 11, 2);
  a(F.bgrSeedSum(one) !== F.bgrSeedSum(seeds()), "painting a Keep mark left the checksum alone");
});

t("MOVING a mark changes the checksum", () => {
  /* The reason it is position-weighted. A plain sum over the values cannot see
     a mark that moved, and a mark that moved is a different segmentation —
     which would be applied from the cache without recomputing. */
  const at = (x, y) => F.bgrSeedSum(mark(seeds(), x, y, 3));
  a(at(7, 11) !== at(11, 7), "a Drop mark moved across the image checked the same");
  a(at(7, 11) !== at(8, 11), "a Drop mark moved one pixel checked the same");
});

t("Keep and Drop are told apart", () => {
  a(F.bgrSeedSum(mark(seeds(), 7, 11, 2)) !== F.bgrSeedSum(mark(seeds(), 7, 11, 3)),
    "a Keep mark and a Drop mark in the same place checked the same");
});

t("a large array does not collapse the checksum", () => {
  // 32-bit overflow is fine; silently returning 0 or NaN is not
  const big = new Uint8Array(1200 * 1200);
  for (let i = 0; i < big.length; i += 97) big[i] = 2;
  const h = F.bgrSeedSum(big);
  a(Number.isFinite(h) && h !== 0, `checksum collapsed on a big array: ${h}`);
});

/* ---------------- what the signature contains ---------------- */

const sig = (v, s) => F.bgrResultSig(vals(v), st(s));

t("every input that changes the cutout changes the signature", () => {
  const base = sig();
  const moved = {
    tolerance:  sig({ tolerance: 0.31 }),
    feather:    sig({ feather: 3 }),
    shrink:     sig({ shrink: 1 }),
    everywhere: sig({ everywhere: true }),
    key:        sig({ key: [250, 250, 251] }),
    mode:       sig({}, { mode: "color" }),
    rect:       sig({}, { rect: { x: 4, y: 5, w: 20, h: 17 } }),
    seeds:      sig({}, { seeds: mark(seeds(), 7, 11, 2) }),
  };
  for (const [what, s] of Object.entries(moved))
    a(s !== base, `changing ${what} left the signature identical — a stale result would be applied`);
});

t("a rect that moves without changing size still changes the signature", () => {
  /* w/h alone is not the box. A signature built from the size only would reuse
     the cutout after the box had been dragged somewhere else entirely. */
  a(sig({}, { rect: { x: 4, y: 5, w: 20, h: 16 } }) !== sig({}, { rect: { x: 9, y: 5, w: 20, h: 16 } }),
    "the box was moved and the signature did not notice");
});

t("nothing that only affects the SCREEN changes the signature", () => {
  /* This is the reported bug, in the place it would come back. If the view flag
     were in here, pressing Original and then Preview would recompute a result
     that was never invalidated — which is exactly the dead second it took
     before, moved to a new button. */
  const base = sig();
  for (const [what, s] of Object.entries({
    showing: sig({}, { showing: "after" }),
    tool:    sig({}, { tool: "keep" }),
    picking: sig({}, { picking: true }),
  })) a(s === base, `${what} is in the signature, so a view change throws the cached result away`);
});

t("brush marks are not an input in colour mode", () => {
  /* Colour mode never reads the seeds. Including them would recompute a full
     pass because of marks painted in a mode that ignores them. */
  a(F.bgrResultSig(vals(), st({ mode: "color" }))
    === F.bgrResultSig(vals(), st({ mode: "color", seeds: mark(seeds(), 7, 11, 2) })),
    "painting in Smart mode invalidates the colour-mode result");
});

/* ---------------- the cache itself ---------------- */

t("a result is reused only against the settings that made it", () => {
  const s = st({ result: { href: "CUT" } });
  s.resultSig = F.bgrResultSig(vals(), s);
  a(F.bgrCached(s, s.resultSig) !== null, "a result made by these very settings was not reused");
  const after = F.bgrResultSig(vals({ tolerance: 0.9 }), s);
  a(F.bgrCached(s, after) === null, "a result was reused after the tolerance moved");
});

t("no result means no cache, whatever the signature says", () => {
  const s = st();
  a(F.bgrCached(s, F.bgrResultSig(vals(), s)) === null, "cached something out of nothing");
});

/* ---------------- which image is on screen ---------------- */

t("the view falls back to the source rather than to nothing", () => {
  a(F.bgrViewHref(st({ showing: "after" })) === "SOURCE",
    "asked for the preview with no result and got a blank pane");
  a(F.bgrViewHref(st({ showing: "after", result: { href: "CUT" } })) === "CUT",
    "the preview does not show the result");
  a(F.bgrViewHref(st({ showing: "before", result: { href: "CUT" } })) === "SOURCE",
    "there is still no way back to the picture — the reported bug");
});

/* ---------------- Apply, lifted and run ---------------- */

/* The second fault is only visible by COUNTING: both the broken and the fixed
   build commit the same pixels. What differs is whether a second full
   segmentation runs to produce them. */
function applyRig({ tolerance = 0.3, result = null, resultSig = null } = {}){
  const log = { ran: 0, pushed: 0, closed: 0 };
  const shape = { id: "s1", href: "SOURCE" };
  const state = { shapes: [shape] };
  const s = st({ result, resultSig, shape });
  /* `bgrOut` pinned to "replace" since Wave 7 slice 2. Every assertion in this
     suite is about the COMMIT path — how many times the removal runs before
     pixels are written — and committing is what the replace option does. The
     default having moved to "select" is a different claim and belongs to
     bg-selection.test.mjs, which owns it.

     `setPixSel` is supplied but unasserted here, deliberately: without it a
     build that routed the commit path into the selection branch would die on
     an undefined name, and a throw reads as a broken harness. With it, the
     same fault shows up as `pushed === 0` and an unchanged href, which is the
     behaviour these tests are actually named for. */
  const fn = new Function(
    "bgrCached", "bgrResultSig", "bgrValues", "bgrState", "runBgRemove", "toast",
    "state", "pushHistory", "closeBgRemove", "renderAll", "renderFormat", "scheduleAutosave",
    "bgrOut", "setPixSel",
    grab("bgrApply") + "\nreturn bgrApply;")(
      F.bgrCached, F.bgrResultSig, () => vals({ tolerance }), s,
      () => { log.ran++; return { href: "FRESH" }; },
      () => {}, state, () => log.pushed++, () => log.closed++, () => {}, () => {}, () => {},
      () => "replace", () => null);
  fn();
  return { log, shape, s };
}

t("Apply after a Preview does not segment the image a second time", () => {
  const s0 = st();
  const r = applyRig({ result: { href: "CUT" }, resultSig: F.bgrResultSig(vals(), s0) });
  a(r.log.ran === 0, `Apply re-ran the whole removal ${r.log.ran} time(s) on a result it already had`);
  a(r.shape.href === "CUT", `applied ${r.shape.href} instead of the previewed result`);
});

t("Apply after a slider moved commits the sliders, not the picture on screen", () => {
  /* The dangerous direction. Reusing here would apply a cutout the user can
     see is not the one the settings describe. */
  const s0 = st();
  const r = applyRig({ tolerance: 0.9, result: { href: "CUT" }, resultSig: F.bgrResultSig(vals(), s0) });
  a(r.log.ran === 1, "Apply committed a stale preview after the tolerance changed");
  a(r.shape.href === "FRESH", `applied ${r.shape.href}, not the recomputed result`);
});

t("Apply with no preview at all still works, and still records history", () => {
  const r = applyRig();
  a(r.log.ran === 1, "Apply did nothing when there was no preview to reuse");
  a(r.log.pushed === 1, "Apply did not push an undo step");
  a(r.log.closed === 1, "Apply left the dialog open");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

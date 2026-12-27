/* Pro editing tools: proportional resize, the live-corner widget, and the knife. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const lift = (re, name) => { const m = pro.match(re); if (!m) throw new Error(`couldn't lift ${name}`); return m[0]; };
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* ---------- proportional resize ---------- */

t("there is a proportion lock next to W and H", () => {
  a(/id="lockWH"/.test(pro), "no lock control");
  a(/aria-pressed="\$\{!!state\.lockWH\}"/.test(pro), "the lock doesn't report its state");
  a(/state\.lockWH = !state\.lockWH;/.test(pro), "the lock doesn't toggle");
});

t("locked resize scales the other dimension by the same factor", () => {
  a(/if \(state\.lockWH && \(k === "w" \|\| k === "h"\) && val > 0\)\{/.test(pro), "the lock isn't applied on input");
  a(/applyLockedWH\(shapes, k, val, aspectSnap\)/.test(pro), "the other axis isn't scaled proportionally");
  a(/const oi = fmt\.querySelector\(`\[data-p="\$\{other\}"\]`\)/.test(pro), "the other field isn't updated on screen");
});

t("a multi-selection keeps each shape's own aspect", () => {
  // scaling by the RATIO per shape, not assigning one computed value to all
  a(/const base = \(snap && snap\[sh\.id\]\) \|\| \{ w: sh\.w, h: sh\.h \};/.test(pro),
    "the factor isn't measured per shape");
});

/* The ratio must come from the aspect captured when editing STARTED. Measuring
   it against the live value re-applied the ratio on every keystroke, because
   the input event fires per digit: typing "200" into a 100x100 fired at "2",
   "20" and "200" and left the shape 200x10000. */
const applyLockedWH = new Function(grab("applyLockedWH") + "\nreturn applyLockedWH;")();
const typeInto = (sh, k, text, clearFirst) => {
  const snap = { [sh.id]: { w: sh.w, h: sh.h } };        // captured on focus
  const seq = clearFirst ? [""] : [];
  for (let i = 1; i <= text.length; i++) seq.push(text.slice(0, i));
  for (const raw of seq){ const v = +raw; if (v > 0) applyLockedWH([sh], k, v, snap); }
  return sh;
};

t("typing a locked dimension gives the same result whatever the keystrokes", () => {
  const one = typeInto({ id:1, w:100, h:100 }, "w", "200", true);
  a(one.w === 200 && one.h === 200, `clear-and-type gave ${one.w}x${one.h}, expected 200x200`);
  const two = typeInto({ id:1, w:100, h:100 }, "w", "1005", false);
  a(two.w === 1005 && two.h === 1005, `appending gave ${two.w}x${two.h}, expected 1005x1005`);
});

t("a non-square aspect is preserved, not squared off", () => {
  const s3 = typeInto({ id:1, w:300, h:100 }, "w", "60", true);
  a(s3.w === 60 && s3.h === 20, `3:1 shape gave ${s3.w}x${s3.h}, expected 60x20`);
  const s4 = typeInto({ id:1, w:100, h:400 }, "h", "100", true);
  a(s4.w === 25 && s4.h === 100, `1:4 shape gave ${s4.w}x${s4.h}, expected 25x100`);
});

t("each shape in a mixed selection keeps its own aspect", () => {
  const a1 = { id:1, w:100, h:100 }, b1 = { id:2, w:300, h:100 };
  applyLockedWH([a1, b1], "w", 200, { 1:{ w:100, h:100 }, 2:{ w:300, h:100 } });
  a(a1.h === 200, `square became ${a1.w}x${a1.h}`);
  a(b1.h === 67, `3:1 shape became ${b1.w}x${b1.h}, expected 200x67`);
});

t("clearing the field doesn't collapse the shape to zero", () => {
  // val is 0 while the input is empty mid-retype. Writing it through set w to 0,
  // and the next keystroke then had no ratio left to scale from.
  a(/if \(\(k === "w" \|\| k === "h"\) && !\(val > 0\)\) return;/.test(pro),
    "an empty W/H field is still written through as 0");
});

t("the lock governs DRAGGING a handle, not just the number fields", () => {
  // THE BUG behind "the lock is useless": it was wired only into the panel
  // inputs, so the way people actually resize — dragging — ignored it entirely.
  a(/\(!!state\.lockWH !== !!e\.shiftKey\) && ow && oh/.test(pro),
    "the resize drag ignores the lock");
});

t("Shift still constrains when unlocked, and frees a locked drag", () => {
  const m = pro.match(/\(!!state\.lockWH !== !!e\.shiftKey\)/);
  a(m, "the lock and Shift aren't combined");
  // XOR: unlocked + Shift = constrain (unchanged), locked + Shift = free
  const xor = (lock, shift) => (!!lock !== !!shift);
  a(xor(false, true) === true, "Shift should still constrain when unlocked");
  a(xor(false, false) === false, "a plain drag should stay free when unlocked");
  a(xor(true, false) === true, "a plain drag should constrain when locked");
  a(xor(true, true) === false, "Shift should free a drag when locked");
});

/* ---------- live corner widget ---------- */

t("the corner diamond stays clear of the resize handle at radius 0", () => {
  // THE BUG: the diamond sat 1px in from the corner, directly under the square
  // resize handle — drag a corner fully sharp and you could never grab it again.
  a(/function cornerWidgetPos\(pts, i, r, minD\)\{/.test(pro), "no minimum inset parameter");
  a(/const d = Math\.max\(r, minD \|\| 1\);/.test(pro), "the inset isn't honoured");
  a(/cornerWidgetPos\(pts, i, st\.r, 15\*hz\)/.test(pro), "the widget doesn't ask for an inset");
});

t("the inset is in SCREEN units, so it holds at any zoom", () => {
  // hz is the handle scale; a world-space constant would collide again zoomed out
  a(/15\*hz/.test(pro), "the inset isn't scaled with the view");
});

t("dragging a corner is 1:1 from wherever you grabbed it", () => {
  const body = lift(/if \(d\.kind === "corner"\)\{[\s\S]*?\n  \}/, "corner drag");
  a(/- \(d\.grab - d\.startR\)/.test(body), "the grab offset is ignored, so the radius jumps on grab");
  /* N+51: the clamp and the drag-to-sharp moved into `cornerApplyRadius`, which
     the branch now hands the whole handle group. Same two behaviours, one
     level down — re-anchored rather than dropped. */
  const apply = grab("cornerApplyRadius");
  a(/r = Math\.max\(0, Math\.round\(r\)\)/.test(apply), "the radius isn't clamped at 0");
  a(/if \(r === 0\) c\.s = "none";/.test(apply), "a corner dragged to 0 doesn't go sharp");
});

t("the grab offset was previously computed but never used", () => {
  a(/grab: Math\.hypot\(lx - pts\[i\]\[0\], ly - pts\[i\]\[1\]\)/.test(pro), "grab isn't recorded at drag start");
});

/* ---------- knife ---------- */

t("Shift gives a straight cut while dragging", () => {
  /* RE-ANCHORED, not dropped (N+57). This pinned the literal old assignment
     `knifeStroke = [d.downAt.slice(), [w.x, w.y]]`, which the knife constraint
     replaced with a call to knConstrainCut. The BEHAVIOUR it stands for —
     Shift gives a straight two-point cut — is unchanged and is now measured
     properly in knife-constrain.test.mjs, which runs the function rather than
     reading it. What is left here is the wiring: Shift must still reach the
     straight branch, and that branch must still produce the stroke. */
  a(/if \(e\.shiftKey \|\| snappedEnd\)\{[\s\S]{0,160}knifeStroke = knConstrainCut\(/.test(pro),
    "Shift doesn't constrain the stroke to a line");
  a(/dragCtx = \{ kind:"knife", downAt:\[w\.x, w\.y\] \}/.test(pro), "the start point isn't recorded");
});

t("two clicks make a straight cut between the points", () => {
  a(/let knifeAnchor = null;/.test(pro), "no anchor state");
  a(/if \(knifeAnchor\)\{[\s\S]{0,200}applyKnife\(cut\);/.test(pro), "the second click doesn't cut");
  // Asserting the CALL is not asserting the cut. applyKnife used to bail at
  // `strokePts.length < 3` and both straight-cut modes hand it exactly two
  // points, so this call site was wired correctly to a function that returned
  // immediately — before even the failure toast.
  a(/if \(strokePts\.length < 2\) return;/.test(pro),
    "applyKnife rejects the 2-point stroke that every straight cut produces");
  a(/knifeAnchor = stroke\[0\] \|\| d\.downAt;/.test(pro), "a click without a drag doesn't arm the cut");
});

t("a click is distinguished from a drag by distance, not by timing", () => {
  a(/> 3\/view\.z/.test(pro), "the click/drag threshold isn't in view-independent units");
  a(/const moved = stroke\.length > 1 &&/.test(pro), "no click/drag test at all");
});

t("the pending cut previews live and can be cancelled", () => {
  a(/let knifeHover  = null;/.test(pro), "no hover state for the preview");
  a(/if \(knifeAnchor\)\{ knifeHover = \[w\.x, w\.y\]; renderOverlay\(\); \}/.test(pro), "the preview doesn't follow the pointer");
  a(/if \(knifeAnchor\)\{ knifeAnchor = null; knifeHover = null; renderOverlay\(\); return; \}/.test(pro),
    "Escape doesn't drop a pending cut before leaving the tool");
});

t("leaving the knife clears every bit of its state", () => {
  a(/if \(!on\)\{ knifeStroke = null; knifeAnchor = null; knifeHover = null; \}/.test(pro),
    "stale knife state would survive switching tools");
});

t("the knife tooltip tells you about both modes", () => {
  a(/hold Shift for a straight cut · click twice for a straight cut between two points/.test(pro),
    "the new modes aren't discoverable");
});

/* ---------- compound path ---------- */

/* Straight cuts go through the same buffer/clip pipeline as freehand ones, so
   run it and check the shape actually comes apart, rather than trusting that
   the call site exists. */
t("a 2-point straight cut really splits a shape in two", () => {
  const win = {};
  new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
    .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
  const ctx = new Function("ghClip", [
    grab("strokeBufferPoly"), grab("polyArea"),
    pro.slice(pro.indexOf("function polyBool(P, Q, op){"), pro.indexOf("/* ---------- rings -> new path shape ---------- */")),
    "return { strokeBufferPoly, polyArea, polyBool };"
  ].join("\n"))(win.FCBool.ghClip);

  const square = [[0,0],[100,0],[100,100],[0,100]];
  const cut = stroke => {
    const buf = ctx.strokeBufferPoly(stroke, 0.45);
    a(buf, `no buffer for a ${stroke.length}-point stroke`);
    const pieces = ctx.polyBool(square, buf, "subtract") || [];
    return pieces.filter(p => Math.abs(ctx.polyArea(p)) > 2);
  };
  const horiz = cut([[-10,50],[110,50]]);          // click-click
  a(horiz.length === 2, `click-click cut gave ${horiz.length} pieces, expected 2`);
  const vert = cut([[50,-10],[50,110]]);           // Shift+drag
  a(vert.length === 2, `shift-drag cut gave ${vert.length} pieces, expected 2`);
  // halves, minus the 0.9-wide kerf the buffer removes
  const areas = horiz.map(p => Math.abs(ctx.polyArea(p)));
  a(areas.every(v => v > 4800 && v < 5000), `halves came out ${areas.map(Math.round).join(", ")}`);
});

t("both straight-cut modes hand applyKnife exactly two points", () => {
  // click-click builds [anchor, here]; Shift+drag rebuilds [downAt, here].
  a(/const cut = \[knifeAnchor\.slice\(\), \[w\.x, w\.y\]\];/.test(pro), "click-click doesn't build a 2-point cut");
  /* RE-ANCHORED (N+57): Shift+drag now goes through knConstrainCut, which
     RETURNS a two-element array — asserted by running it, in
     knife-constrain.test.mjs, rather than by matching an assignment here. */
  a(/knifeStroke = knConstrainCut\(d\.downAt\.slice\(\), here\.slice\(\)/.test(pro),
    "Shift+drag doesn't build a 2-point cut");
});

t("compound path is NOT a boolean — it keeps every curve exactly", () => {
  // Illustrator's compound path just gathers the outlines into one object and
  // lets even-odd punch the holes. Routing it through the clipper would flatten
  // and refit every curve for no reason.
  const body = lift(/function compoundPath\(shapes\)\{[\s\S]*?\n\}/, "compoundPath");
  a(!/polyBool|shapeRings|flattenCubic|rdp\(/.test(body), "compound path is going through the clipper");
  a(/subpaths\.push\(\{ closed: sp\.closed !== false, pts: sp\.pts\.map/.test(body), "subpaths aren't gathered directly");
  a(/fill-rule="evenodd"/.test(pro), "the renderer doesn't use even-odd, so holes wouldn't appear");
});

t("bezier handles are rotated and scaled, not just moved", () => {
  // a handle is a vector in the shape's own normalised space; translating the
  // anchor without transforming the handle would flatten every curve
  const body = lift(/function compoundPath\(shapes\)\{[\s\S]*?\n\}/, "compoundPath");
  a(/const hv = \(s, h\) =>/.test(body), "no handle transform");
  a(/let vx = h\.x \* s\.w, vy = h\.y \* s\.h;/.test(body), "handles aren't scaled out of normalised space");
  a(/if \(s\.rot\)\{/.test(body), "handles aren't rotated with their shape");
  a(/return \{ x: vx\/W, y: vy\/H \};/.test(body), "handles aren't rescaled into the new box");
});

t("compound path keeps the base id so connectors stay attached", () => {
  const body = lift(/function compoundPath\(shapes\)\{[\s\S]*?\n\}/, "compoundPath");
  a(/ns\.id = base\.id;/.test(body), "the id is dropped, so connectors would detach");
  a(/state\.conns = state\.conns\.filter/.test(body), "connectors to consumed shapes aren't cleaned up");
});

t("compound path needs two shapes and says so", () => {
  a(/if \(paths\.length < 2\)\{ toast\("Select at least two shapes with outlines"\); return; \}/.test(pro),
    "no guard for a single selection");
});

t("a compound path can be released again", () => {
  const body = lift(/function releaseCompound\(shapes\)\{[\s\S]*?\n\}/, "releaseCompound");
  a(/s\.type === "path" && \(s\.subpaths\|\|\[\]\)\.length > 1/.test(body), "release doesn't find compound paths");
  // "One shape per outline" was asserted here, and that WAS the bug: a hole is
  // an outline, so an annulus released into a disc with a disc on top of it.
  // Parts are islands now — see release-compound.test.mjs, which samples the
  // result instead of reading the split.
  a(/compoundIslands\(s\)\.map\(g =>/.test(body), "release doesn't group holes with their outline");
  a(/state\.shapes\.splice\(idx, 1, \.\.\.parts\)/.test(body), "released parts don't keep their stacking position");
});

/* ---------- swap fill & stroke ---------- */

t("swap exchanges fill and stroke, keeping 'none' meaningful", () => {
  const body = lift(/function swapFillStroke\(shapes\)\{[\s\S]*?\n\}/, "swapFillStroke");
  a(/s\.fill = \(st === undefined \|\| st === "none"\) \? "none" : st;/.test(body), "no-stroke doesn't become no-fill");
  a(/s\.stroke = \(f === undefined \|\| f === "none"\) \? "none" : f;/.test(body), "no-fill doesn't become no-stroke");
  a(/if \(s\.stroke !== "none" && !\(s\.strokeW > 0\)\) s\.strokeW = 2;/.test(body),
    "a shape given a stroke colour with zero width would look unchanged");
  /* CHANGED DELIBERATELY (N+24). This used to require the swap to FLATTEN a
     gradient to solid, which was right when only fills could carry one: there
     was nowhere for it to go. Borders carry gradients now, so flattening would
     make Shift+X destructive on any shape with one — and the loss would only
     surface after the undo stack had moved on. The two exchange instead.
     A pattern still flattens: there is no border pattern to swap it into. */
  a(/s\.grad = s\.strokeGrad;/.test(body) && /s\.strokeGrad = gf;/.test(body),
    "the two gradients are not exchanged");
  a(/s\.fillType = \(s\.strokeType === "gradient"\)/.test(body),
    "the fill type does not follow the border's");
  a(/if \(s\.pattern && s\.pattern\.on\) s\.pattern\.on = false;/.test(body),
    "a pattern survives a swap into a border, where it cannot be painted");
  a(/s\.locked/.test(body), "locked shapes aren't skipped");
});

/* ---------- shortcuts and buttons ---------- */

t("the Illustrator shortcuts are bound", () => {
  // Compound/release are matched on the CHARACTER. `meta && e.shiftKey &&
  // e.key === "8"` was asserted here and passed for a year while being
  // unsatisfiable: a US keyboard sends "*" for Shift+8, so the release branch
  // could never run. modifier-paths.test.mjs dispatches the real keys.
  a(/meta && \(e\.key === "8" \|\| e\.key === "\*"\)/.test(pro), "Ctrl+8 / Ctrl+* not bound");
  a(/if \(e\.key === "\*"\) releaseCompound\(ss\); else compoundPath\(ss\);/.test(pro),
    "the two commands aren't split on the character");
  a(!/meta && e\.shiftKey && e\.key === "8"/.test(pro),
    "the unsatisfiable Shift+8 branch is back");
  a(/!meta && e\.shiftKey && e\.key\.toLowerCase\(\)==="x"/.test(pro), "Shift+X not bound");
  a(/!meta && e\.shiftKey && e\.key\.toLowerCase\(\)==="c"/.test(pro), "Shift+C not bound");
});

t("Shift+C goes through the one anchor-edit entry point", () => {
  /* This assertion USED to pin the literal
     `toggleAnchorEdit(sel.size === 1 ? byId([...sel][0]) : null)`, and that
     expression turned out to be the bug: Outline Stroke leaves body and ring
     grouped and selects BOTH, so sel.size is 2 and the ternary handed in null —
     which toggleAnchorEdit answered with a silent `return false`. Reported as
     "C doesn't work on shapes after applying Outline Stroke".

     So this is the sixth time a test here has pinned buggy code as the
     specification (ground rule 7). The stated INTENT of the test — one entry
     point, and not the old version that threw the conversion away — is still
     worth keeping, so it is rewritten to that intent rather than deleted, and
     the selection logic now lives in soleEditTarget() where wave0-fixes.test.mjs
     exercises it by running it instead of by matching it. */
  a(/toggleAnchorEdit\(soleEditTarget\(\)\)/.test(pro),
    "Shift+C isn't wired to toggleAnchorEdit");
  a(!/toggleAnchorEdit\(sel\.size === 1 \? byId\(\[\.\.\.sel\]\[0\]\) : null\)/.test(pro),
    "the ternary that gave up on a grouped selection is back");
  a(!/pathEditId = pathEditId === one\.id \? null : \(toEditablePath\(one\) \? one\.id : null\)/.test(pro),
    "the old version that threw the conversion away is back");
});

t("the commands are reachable without the keyboard", () => {
  for (const cmd of ["compound", "release", "swap"])
    a(new RegExp(`data-pathcmd="${cmd}"`).test(pro), `no button for ${cmd}`);
  a(/fmt\.querySelectorAll\("\[data-pathcmd\]"\)/.test(pro), "the buttons aren't wired");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

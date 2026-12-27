/* Regression tests for the 25 July poster feature batch:
   resize snapping, keyboard resize, rotation-aware align, fit-to-box text,
   shadow/glow presets, glow + chromatic effects, and history labels. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const grab = re => (poster.match(re) || [])[0];

/* ---------- resize snapping ---------- */

t("resize snaps the moving corner to nearby edges", () => {
  a(/function snapResizeCorner/.test(poster), "no snapResizeCorner helper");
  const i = poster.indexOf('if (drag.kind==="resize")');
  const body = poster.slice(i, i + 1500);
  a(/snapResizeCorner\(l, mx, my/.test(body), "resize does not call the snap helper");
  a(/e\.ctrlKey \|\| e\.metaKey/.test(body), "no Ctrl bypass for snapping");
});

// Execute the snap helper against a stub scene.
const snapSrc = grab(/function snapResizeCorner\(l, mx, my, exclude\)\{[\s\S]*?\n\}/);
function snapHelper(scene){
  const view = { z:1 };
  const doc = { canvas:{ w:1000, h:1000 }, layers:scene };
  return new Function("view","doc","l","mx","my","exclude",
    snapSrc + "; return snapResizeCorner(l, mx, my, exclude);");
}
t("a corner within tolerance snaps to another layer's edge", () => {
  const target = { id:"T", x:300, y:0, w:100, h:100 };
  const me = { id:"M", x:0, y:0, w:100, h:100 };
  const run = snapHelper([target, me]);
  const r = run({ z:1 }, { canvas:{w:1000,h:1000}, layers:[target,me] }, me, 303, 50, new Set(["M"]));
  a(r.gx === 300, "did not snap to the target left edge at 300: " + r.gx);
  a(r.guides.length >= 1, "no guide produced");
});
t("a corner far from any edge does not snap", () => {
  const run = snapHelper([{ id:"T", x:300, y:0, w:100, h:100 }]);
  const me = { id:"M", x:0, y:0, w:100, h:100 };
  // 180,177 is away from the target's edges (300/400) and from canvas guides
  // (0/500/1000 on each axis), so nothing should be within tolerance.
  const r = run({ z:1 }, { canvas:{w:1000,h:1000}, layers:[{id:"T",x:300,y:0,w:100,h:100},me] }, me, 180, 177, new Set(["M"]));
  a(r.gx == null && r.gy == null, "snapped when it shouldn't have: " + JSON.stringify(r));
});

/* ---------- keyboard resize ---------- */

t("Alt+arrow resizes the selection", () => {
  const i = poster.indexOf('e.key.startsWith("Arrow")');
  const body = poster.slice(i, i + 400);
  a(/e\.altKey/.test(body) && /resizeSelBy/.test(body), "Alt+arrow resize not wired");
  a(/function resizeSelBy/.test(poster), "no resizeSelBy function");
});

/* ---------- rotation-aware align ---------- */

t("align uses rotation-aware visual bounds", () => {
  a(/function visualBounds/.test(poster), "no visualBounds helper");
  const i = poster.indexOf("function alignSel");
  const body = poster.slice(i, i + 700);
  a(/visualBounds\(l\)/.test(body), "alignSel ignores rotation");
});

const vb = new Function("view", grab(/function visualBounds\(l\)\{[\s\S]*?\n\}/) + "; return visualBounds;")({ z:1 });
t("visualBounds swaps extents for a 90° rotation", () => {
  const b = vb({ x:0, y:0, w:100, h:50, rot:90 });
  a(Math.round(b.w)===50 && Math.round(b.h)===100, `${b.w}x${b.h}`);
});
t("visualBounds grows a 45° square to its diagonal AABB", () => {
  const b = vb({ x:0, y:0, w:100, h:100, rot:45 });
  a(Math.abs(b.w - 141.4) < 2, "45° AABB wrong: " + b.w);
});

/* ---------- fit text to box ---------- */

t("a Fit-to-box toggle exists and a fit pass runs after layout", () => {
  a(/data-p="autoFit"/.test(poster), "no fit-to-box toggle");
  a(/function fitAutoText/.test(poster), "no fit pass");
  a(/fitAutoText\(\);/.test(poster), "fit pass not called from renderCanvas");
});

/* ---------- shadow / glow presets ---------- */

t("shadow preset buttons exist and are wired", () => {
  for (const p of ["soft","hard","long","glow"])
    a(new RegExp(`data-shpre="${p}"`).test(poster), `missing ${p} preset`);
  a(/\[data-shpre\]/.test(poster), "presets not wired");
});

/* ---------- new effects ---------- */

t("glow and chromatic effects are registered", () => {
  a(/glow:\s*\{ name:"Glow/.test(poster), "glow not in FX_DEFS");
  a(/chroma:\s*\{ name:"Chromatic/.test(poster), "chroma not in FX_DEFS");
});
t("glow and chroma have filter primitives and widen the region", () => {
  a(/glow\.amt>0/.test(poster) && /feMerge result=/.test(poster), "glow primitive missing");
  a(/chroma\.amt>0/.test(poster) && /feBlend in="cx1"/.test(poster), "chroma primitive missing");
  a(/x="-50%" y="-50%" width="200%" height="200%"/.test(poster), "filter region not widened for spill");
});

/* ---------- history labels ---------- */

t("history snapshots carry a label kept in sync with undo/redo", () => {
  a(/function pushHistory\(label\)/.test(poster), "pushHistory takes no label");
  a(/_histLabels\.push/.test(poster) && /_redoLabels\.push/.test(poster), "labels not tracked across undo/redo");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

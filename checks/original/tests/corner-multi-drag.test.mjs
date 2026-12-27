/* Drag several corners at once — the last of the two corner requests, asked
 * for four times.
 *
 * THE STATE OF IT BEFORE. The corner tool was single-anchor from the hit-test
 * through to the drag handler: `dragCtx` held one `i`, and after N+50 one
 * `spi` as well. Nothing anywhere could name a SET of handles.
 *
 * THE RULE, and it is a choice worth stating. Several selected corners take
 * the SAME RADIUS as the one being dragged, each clamped by its own adjacent
 * edges — not a shared delta. A delta would stall the corners that had already
 * hit their half-edge cap while the others kept growing, so the group would
 * drift apart as you dragged; and it would make "make these four match"
 * impossible, which is the thing the request is for.
 *
 * WHAT THIS CANNOT COVER: whether shift-clicking a diamond FEELS like
 * selecting it, and whether the selected diamonds are distinguishable on
 * screen. Both are clicks.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const has = n => pro.indexOf(`function ${n}(`) > 0;
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found — the build does not have it yet`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
/* The selection is module state, not a function, and rule 24 says read it from
   the source rather than restating it here — a harness that declared its own
   `cornerSel` would go blind to the page dropping the declaration. */
const grabLine = start => {
  const i = pro.indexOf(start);
  a(i > 0, `${start} not found — the build does not have it yet`);
  return pro.slice(i, pro.indexOf("\n", i));
};
const NEW = ["cornerSelKey", "cornerSelClear", "cornerSelHas", "cornerSelToggle",
             "cornerDragTargets", "cornerApplyRadius"];
const grabOpt = n => (has(n) ? grab(n) : "");

const cornerable = () => {
  const m = pro.match(/const CORNERABLE_TYPES = \[([\s\S]*?)\];/);
  a(m, "CORNERABLE_TYPES moved");
  return m[1].split(",").map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
};

let M = null;
const mod = () => M || (M = new Function("CORNERABLE_TYPES", [
  `function shapePath(){ throw new Error("shapePath reached — a fixture stopped being a path"); }`,
  has("cornerSelHas") ? grabLine("let cornerSel =") : "",
  grab("pathCornerSub"), grab("cornerTangents"), grab("pathCornerOK"),
  grab("cornersAt"), grab("cornersEnsure"), grab("cornerSubs"),
  grab("cornerFocusSub"), grab("cornerFocusList"),
  grab("cornerPointsOf"), grab("shapeHasCorners"), grab("cornerStateOf"),
  grab("cornerWidgetPos"), grab("cornerWidgetSlots"), grab("cornerWidgetMarkup"), grab("cycleCornerStyle"),
  ...NEW.map(grabOpt),
  `return { cornerPointsOf, cornersAt, cornersEnsure, cornerWidgetMarkup, cycleCornerStyle,`,
  `  pathCornerSub, shapeHasCorners,`,
  ...NEW.map(n => `  ${n}: typeof ${n} === "function" ? ${n} : null,`),
  `};`,
].join("\n"))(cornerable()));
const api = new Proxy({}, { get: (_, k) => {
  const v = mod()[k];
  if (typeof v !== "function") throw new Error(`${String(k)} is not in the build yet`);
  return (...args) => v(...args);
} });

/* ---------------- fixture ---------------- */

const W = 400, H = 200;
const N = (x, y) => ({ x: x / W, y: y / H });
/* Two diamonds of DIFFERENT size, so the two contours have different edge
   lengths and therefore different caps — which is what tells a shared radius
   from a shared delta, and a per-corner clamp from a single global one. */
const diamond = (cx, hw, hh) => ({ closed: true, pts: [
  N(cx, 100 - hh), N(cx + hw, 100), N(cx, 100 + hh), N(cx - hw, 100),
] });
const big = diamond(110, 90, 70), small = diamond(330, 26, 21);
const twoDiamonds = corners => ({
  id: 7, type: "path", x: 0, y: 0, w: W, h: H, rot: 0,
  subpaths: [big, small], corners: corners || null,
});
const edge = (sp, j) => {
  const p = sp.pts, n = p.length, A = p[j], B = p[(j+1)%n];
  return Math.hypot((B.x-A.x)*W, (B.y-A.y)*H);
};

t("FIXTURE: the two contours cap at different radii", () => {
  const s = twoDiamonds();
  a(s.subpaths.length === 2, "not a compound path");
  const capBig = Math.min(edge(big, 3), edge(big, 0)) / 2;
  const capSmall = Math.min(edge(small, 3), edge(small, 0)) / 2;
  a(capBig > 50 && capBig < 60, `the big diamond's cap is ${capBig.toFixed(2)}, not the ~57 this file assumes`);
  a(capSmall > 15 && capSmall < 18, `the small diamond's cap is ${capSmall.toFixed(2)}, not the ~17 this file assumes`);
  a(capBig > capSmall * 3, "the two caps are too close to tell a per-corner clamp from a global one");
  a(api.pathCornerSub(s) === 0, "the big diamond is not the ranked contour");
});

/* ---------------- selection ---------------- */

t("a corner selection holds handles from more than one contour", () => {
  for (const n of NEW) a(has(n), `${n} is not in the build`);
  const s = twoDiamonds();
  api.cornerSelClear();
  a(api.cornerSelHas(s, 0, 0) === false, "a cleared selection still holds a handle");
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  a(api.cornerSelHas(s, 0, 0) === true, "the first handle was not selected");
  a(api.cornerSelHas(s, 1, 2) === true, "a handle on the SECOND contour was not selected");
  a(api.cornerSelHas(s, 1, 0) === false, "an unselected handle on the same contour reads as selected");
  a(api.cornerSelHas(s, 0, 2) === false, "the anchor index is being ignored");
});

t("the same handle twice deselects it", () => {
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 1, 2);
  a(api.cornerSelToggle(s, 1, 2) === 0, "toggling twice did not empty the selection");
  a(api.cornerSelHas(s, 1, 2) === false, "the handle is still selected");
});

t("the selection does not follow to another shape", () => {
  /* Keyed by shape id, so a stale set is inert. Both halves matter: the old
     shape must stop answering, AND the new shape must not inherit a set of
     anchor indices that were never picked on it. Only asserting the first
     let a build through that merely relabelled the old set with the new id. */
  const s = twoDiamonds();
  const other = { ...twoDiamonds(), id: 8 };
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  a(api.cornerSelHas(other, 0, 0) === false, "another shape inherited the corner selection");
  api.cornerSelToggle(other, 1, 1);
  a(api.cornerSelHas(s, 0, 0) === false, "selecting on a new shape kept the old shape's handles");
  a(api.cornerSelHas(other, 0, 0) === false,
    "the old shape's handle was carried into the new shape's set");
  a(api.cornerSelHas(other, 1, 1) === true, "the handle picked on the new shape was lost");
});

/* ---------------- what a drag moves ---------------- */

t("dragging an UNSELECTED handle moves only that one", () => {
  // The single-corner behaviour every earlier build had, unchanged.
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  const targets = api.cornerDragTargets(s, 0, 1);
  a(targets.length === 1, `${targets.length} handles moved when an unselected one was grabbed`);
  a(targets[0].spi === 0 && targets[0].i === 1, "the grabbed handle is not the one that moves");
});

t("dragging a SELECTED handle moves the whole selection", () => {
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  const targets = api.cornerDragTargets(s, 0, 0);
  a(targets.length === 2, `${targets.length} handles moved, expected 2`);
  const keys = targets.map(x => `${x.spi}:${x.i}`).sort();
  a(keys.join(" ") === "0:0 1:2", `the wrong handles moved: ${keys.join(" ")}`);
  for (const x of targets)
    a(Array.isArray(x.pts) && x.pts.length === 4,
      `a target carries no points of its own — it cannot be clamped against its own edges`);
});

t("each target carries its OWN contour's points", () => {
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  const byKey = Object.fromEntries(api.cornerDragTargets(s, 0, 0).map(x => [`${x.spi}:${x.i}`, x]));
  const spanOf = pts => Math.max(...pts.map(q => q[0])) - Math.min(...pts.map(q => q[0]));
  a(Math.abs(spanOf(byKey["0:0"].pts) - 180) < 0.5, "the big diamond's target does not hold the big diamond");
  a(Math.abs(spanOf(byKey["1:2"].pts) - 52) < 0.5, "the small diamond's target holds the wrong contour's points");
});

/* ---------------- applying the radius ---------------- */

t("one radius, clamped per corner — not a shared delta", () => {
  /* 40 fits the big diamond and is well past the small one's cap of ~17.
     A build that applied one clamp for the whole group would either cap the
     big corner at 17 or let the small one through at 40. */
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  api.cornerApplyRadius(s, api.cornerDragTargets(s, 0, 0), 40);
  const rBig = api.cornersAt(s, 0)[0].r, rSmall = api.cornersAt(s, 1)[2].r;
  a(rBig === 40, `the big corner took ${rBig}, not the 40 it has room for`);
  a(rSmall > 15 && rSmall < 18, `the small corner took ${rSmall} — its own half-edge cap is about 17`);
});

t("a radius that fits both lands on both unchanged", () => {
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  api.cornerApplyRadius(s, api.cornerDragTargets(s, 0, 0), 11);
  a(api.cornersAt(s, 0)[0].r === 11 && api.cornersAt(s, 1)[2].r === 11,
    "a radius inside both caps did not land on both");
  a(api.cornersAt(s, 0)[0].s === "round" && api.cornersAt(s, 1)[2].s === "round",
    "dragging out from sharp did not imply round on both");
});

t("dragging the group back to zero returns every corner to sharp", () => {
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  api.cornerApplyRadius(s, api.cornerDragTargets(s, 0, 0), 20);
  api.cornerApplyRadius(s, api.cornerDragTargets(s, 0, 0), 0);
  a(api.cornersAt(s, 0)[0].s === "none" && api.cornersAt(s, 1)[2].s === "none",
    "a corner dragged back to zero kept its style");
  a(api.cornersAt(s, 0)[0].r === 0 && api.cornersAt(s, 1)[2].r === 0, "a radius survived the drag to zero");
});

t("applying to a group does not touch the corners beside it", () => {
  /* Measured as STYLE, not as radius. `cornersEnsure` seeds a new list at
     `r: 12, s: "none"`, which is what the tool has always done and what
     `cycleCornerStyle` expects to find — and a style of none draws nothing
     whatever the radius says. Asserting `!c.r` here would have been pinning
     the seed, not the behaviour. */
  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  api.cornerApplyRadius(s, api.cornerDragTargets(s, 0, 0), 12);
  const c0 = api.cornersAt(s, 0), c1 = api.cornersAt(s, 1);
  a(c0.slice(1).every(c => c.s === "none"), "the big diamond's other corners were rounded");
  a([0,1,3].every(i => c1[i].s === "none"), "the small diamond's other corners were rounded");
});

/* ---------------- the real call site ---------------- */

t("the REAL drag branch moves every selected handle", () => {
  /* Rule 23. `cornerApplyRadius` being right proves nothing about the drag
     calling it with the whole group. */
  const key = `if (d.kind === "corner"){`;
  const i = pro.indexOf(key);
  a(i > 0, "the corner drag branch moved");
  let depth = 0, j = i + key.length - 1;
  while (true) { if (pro[j] === "{") depth++; else if (pro[j] === "}") { depth--; if (!depth) break; } j++; }
  let rendered = 0;
  const run = new Function("toLocalPoint", "cornerApplyRadius", "scheduleRender", "d", "w",
    pro.slice(i, j + 1))
    .bind(null, (sh, wx, wy) => [wx - sh.x, wy - sh.y], mod().cornerApplyRadius, () => rendered++);

  const s = twoDiamonds();
  api.cornerSelClear();
  api.cornerSelToggle(s, 0, 0);
  api.cornerSelToggle(s, 1, 2);
  const targets = api.cornerDragTargets(s, 0, 0);
  const grabbed = targets.find(x => x.spi === 0 && x.i === 0);
  const corner = grabbed.pts[0];
  const d = { kind: "corner", s, i: 0, spi: 0, targets, pts: grabbed.pts,
              startR: 0, corner, grab: 0 };
  run(d, { x: corner[0], y: corner[1] + 13 });
  a(rendered === 1, `the drag branch did not schedule a render (${rendered})`);
  a(api.cornersAt(s, 0)[0].r === 13, `the grabbed corner took ${api.cornersAt(s, 0)[0].r}, expected 13`);
  a(api.cornersAt(s, 1)[2].r === 13,
    `the other selected corner took ${api.cornersAt(s, 1)[2].r} — the drag is still single-handle`);
});

/* ---------------- wiring that has no other home ---------------- */

t("shift-clicking a diamond selects it instead of dragging it", () => {
  const i = pro.indexOf("if (t.dataset.cw !== undefined){");
  a(i > 0, "the corner hit-test moved");
  const body = pro.slice(i, i + 1400);
  a(/e\.shiftKey/.test(body), "shift does nothing on a corner handle");
  a(/cornerSelToggle\(/.test(body), "shift+click does not toggle the handle into the selection");
  a(/cornerDragTargets\(/.test(body), "the drag context is still built for one handle");
});

t("a selected handle is drawn differently from an unselected one", () => {
  /* Measured on the ONE attribute that carries the mark. Two attributes
     varying together meant either could be removed with the other still
     making the markup differ, so a "the strings differ" assertion could not
     tell them apart — one mark, one guard. */
  const s = twoDiamonds();
  api.cornerSelClear();
  const strokes = m => (m.match(/stroke="(#[0-9A-Fa-f]{6})"/g) || []);
  const plain = api.cornerWidgetMarkup(s, 1);
  api.cornerSelToggle(s, 1, 2);
  const withSel = api.cornerWidgetMarkup(s, 1);
  a(new Set(strokes(plain)).size === 1, "unpicked handles are not all drawn the same");
  a(new Set(strokes(withSel)).size === 2,
    "a picked handle is stroked like the rest — nothing on screen says a drag would move it");
  a((withSel.match(/data-cw=/g) || []).length === (plain.match(/data-cw=/g) || []).length,
    "selecting a handle added or removed handles");
});

t("turning the corner tool off drops the selection", () => {
  const i = pro.indexOf("cornerToolOn = !cornerToolOn;");
  a(i > 0, "the corner tool toggle moved");
  a(/cornerSelClear\(\)/.test(pro.slice(i - 300, i + 300)),
    "the handle selection outlives the tool that made it");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

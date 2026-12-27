/* Wave 4.2a — custom width points.
 *
 * The spec's item 3: "Support uniform width, presets (oval/width profile 1,
 * wedge, diamond), and custom width points [{t: 0..1, scale: number}]".
 *
 * 4.2 built the renderer half — `widthProfileStops` has preferred hand-set
 * stops over a preset name since then, so a shape carrying `widthProfile.stops`
 * has rendered correctly all along. Nothing could create one, and the preset
 * dropdown would have destroyed one if it had. This covers the authoring half
 * and that hazard.
 *
 * Widths are asserted as MEASURED WIDTHS through `widthAt`, not as array
 * contents, because the array is only interesting insofar as it decides the
 * outline. A test that compared arrays would pass on stops that interpolate to
 * an entirely different profile.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps = 1e-9) => Math.abs(x - y) <= eps;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

function grab(name){
  const i = pro.indexOf("function " + name + "(");
  if (i < 0) throw new Error("function not found in page: " + name);
  for (let j = i; j < pro.length; j++){
    if (pro[j] !== "}") continue;
    const src = pro.slice(i, j + 1);
    try { new Function(src + "; return " + name + ";"); return src; } catch (e){}
  }
  throw new Error("could not close function: " + name);
}
const grabConst = re => { const m = pro.match(re); if (!m) throw new Error("not found: " + re); return m[0]; };

const API = new Function([
  grabConst(/const WIDTH_PROFILES = \{[\s\S]*?\n\};/),
  grabConst(/const WP_MIN_W = [^\n]*\n/),
  grab("widthAt"), grab("wpClampStop"), grab("wpStopsFromPreset"),
  grab("wpAddStop"), grab("wpRemoveStop"), grab("wpSetStop"),
  grab("applyWidthProfileChoice"), grab("widthProfileChoice"),
  grab("widthProfileStops"), grab("widthProfileOn"),
  "return { WIDTH_PROFILES, WP_MIN_W, WP_MAX_W, widthAt, wpClampStop, wpStopsFromPreset,",
  "         wpAddStop, wpRemoveStop, wpSetStop, applyWidthProfileChoice,",
  "         widthProfileChoice, widthProfileStops, widthProfileOn };",
].join("\n"))();

/* Sample the profile densely; this is the only comparison that matters. */
const curve = stops => Array.from({ length: 101 }, (_, i) => API.widthAt(stops, i/100));
const sameCurve = (x, y, eps = 1e-9) => {
  const A = curve(x), B = curve(y);
  for (let i = 0; i < A.length; i++) if (!near(A[i], B[i], eps)) return `t=${i/100}: ${A[i]} vs ${B[i]}`;
  return null;
};

/* ---------------------------------------------------------------------------
   1. Adding a point must not change the drawing.
--------------------------------------------------------------------------- */

t("adding a point leaves the profile exactly as it was", () => {
  const before = [{ t:0, w:0.2 }, { t:1, w:1 }];
  const after = API.wpAddStop(before);
  a(after.length === 3, `expected 3 stops, got ${after.length}`);
  const d = sameCurve(before, after);
  a(!d, "the outline moved when a point was added — " + d);
});

t("adding a point to a nine-stop oval still leaves it unchanged", () => {
  const before = API.wpStopsFromPreset("oval");
  const d = sameCurve(before, API.wpAddStop(before));
  a(!d, "the oval changed shape — " + d);
});

t("the new point lands in the WIDEST gap", () => {
  const stops = [{ t:0, w:1 }, { t:0.1, w:1 }, { t:1, w:1 }];
  const added = API.wpAddStop(stops).find(p => ![0, 0.1, 1].includes(p.t));
  a(near(added.t, 0.55), `landed at ${added.t}, expected the middle of 0.1..1`);
});

t("adding to an empty list gives a usable pair rather than nothing", () => {
  const out = API.wpAddStop([]);
  a(out.length === 2, `got ${out.length} stops`);
});

/* ---------------------------------------------------------------------------
   2. Removing, and the floor at two.
--------------------------------------------------------------------------- */

t("a point can be removed", () => {
  const stops = [{ t:0, w:1 }, { t:0.5, w:0.3 }, { t:1, w:1 }];
  const out = API.wpRemoveStop(stops, 1);
  a(out.length === 2, `got ${out.length}`);
  a(near(API.widthAt(out, 0.5), 1), "the removed point still bends the profile");
});

t("removing below two points is REFUSED, by returning the same array", () => {
  /* Identity, not equality: the caller uses `next === cur` to know it was
     refused, so a defensive copy here would read as a successful edit and
     push a pointless undo step. */
  const stops = [{ t:0, w:1 }, { t:1, w:0.2 }];
  a(API.wpRemoveStop(stops, 0) === stops, "the last two points were removable");
});

t("why two is the floor: one point reads as uniform and drops the outline", () => {
  const one = { strokeW: 4, stroke: "#000", widthProfile: { on:true, stops:[{ t:0, w:0.2 }] } };
  a(API.widthProfileOn(one) === false,
    "a single point still requests an outline — the stroke would vanish into a flat polygon");
});

t("an out-of-range index removes nothing", () => {
  const stops = [{ t:0, w:1 }, { t:0.5, w:0.3 }, { t:1, w:1 }];
  a(API.wpRemoveStop(stops, 9) === stops, "an index past the end changed the array");
  a(API.wpRemoveStop(stops, -1) === stops, "a negative index changed the array");
});

/* ---------------------------------------------------------------------------
   3. Editing a point, and the clamps.
--------------------------------------------------------------------------- */

t("setting a point's width changes the profile there", () => {
  const out = API.wpSetStop([{ t:0, w:1 }, { t:1, w:1 }], 1, { w: 0.25 });
  a(near(API.widthAt(out, 1), 0.25), "the end width did not take");
  a(near(API.widthAt(out, 0.5), 0.625), "the interpolation is wrong: " + API.widthAt(out, 0.5));
});

t("t is clamped into 0..1", () => {
  a(near(API.wpSetStop([{ t:0, w:1 }, { t:1, w:1 }], 0, { t: 4 })[0].t, 1), "t above 1 was kept");
  a(near(API.wpSetStop([{ t:0, w:1 }, { t:1, w:1 }], 0, { t: -3 })[0].t, 0), "t below 0 was kept");
});

t("width is clamped away from zero — a zero-width point is a degenerate outline", () => {
  const out = API.wpSetStop([{ t:0, w:1 }, { t:1, w:1 }], 0, { w: 0 });
  a(out[0].w >= API.WP_MIN_W, `width clamped to ${out[0].w}, below the floor`);
});

t("a typed-in blank does not become NaN", () => {
  const out = API.wpSetStop([{ t:0, w:1 }, { t:1, w:1 }], 0, { t: NaN, w: NaN });
  a(Number.isFinite(out[0].t) && Number.isFinite(out[0].w), "NaN reached the stops: " + JSON.stringify(out[0]));
});

t("editing one point leaves the others alone", () => {
  const stops = [{ t:0, w:1 }, { t:0.5, w:0.4 }, { t:1, w:1 }];
  const out = API.wpSetStop(stops, 1, { w: 0.9 });
  a(near(out[0].w, 1) && near(out[2].w, 1), "a neighbour moved");
});

/* ---------------------------------------------------------------------------
   4. Order does not matter — which is what lets the editor leave rows alone.
--------------------------------------------------------------------------- */

t("stops render identically whatever order they are stored in", () => {
  const ordered  = [{ t:0, w:0.2 }, { t:0.3, w:1 }, { t:1, w:0.5 }];
  const shuffled = [{ t:1, w:0.5 }, { t:0, w:0.2 }, { t:0.3, w:1 }];
  const d = sameCurve(ordered, shuffled);
  a(!d, "array order changed the outline, so the editor WOULD have to re-sort mid-edit — " + d);
});

t("dragging a point past its neighbour does not need a re-sort", () => {
  const stops = [{ t:0, w:1 }, { t:0.2, w:0.2 }, { t:1, w:1 }];
  const out = API.wpSetStop(stops, 1, { t: 0.9 });     // now out of order
  a(near(API.widthAt(out, 0.9), 0.2), "the moved point is not honoured at its new position");
});

/* ---------------------------------------------------------------------------
   5. Presets seed custom points, and by VALUE.
--------------------------------------------------------------------------- */

t("a preset's stops are copied, never handed out by reference", () => {
  /* WIDTH_PROFILES.oval is one shared array of shared objects. Handing it to a
     shape would make editing one stop reshape every oval in the document and
     every one drawn afterwards, with nothing on screen connecting the two. */
  const mine = API.wpStopsFromPreset("oval");
  mine[0].w = 0.99;
  a(!near(API.WIDTH_PROFILES.oval[0].w, 0.99), "editing a shape's stops mutated the global preset table");
  a(mine[0] !== API.WIDTH_PROFILES.oval[0], "the stop objects are shared");
});

t("an unknown preset falls back to uniform rather than exploding", () => {
  a(API.wpStopsFromPreset("nonsense").length >= 2, "no usable fallback");
});

t("switching to Custom seeds the points from what is on screen", () => {
  const sh = { widthProfile: { on:true, preset:"wedge" } };
  API.applyWidthProfileChoice(sh, "custom");
  const d = sameCurve(sh.widthProfile.stops, API.WIDTH_PROFILES.wedge);
  a(!d, "the stroke changed shape the moment Custom was chosen — " + d);
});

/* ---------------------------------------------------------------------------
   6. The hazard: a preset must not silently eat hand-set points.
--------------------------------------------------------------------------- */

t("picking a preset clears custom points AND reports it", () => {
  const sh = { widthProfile: { on:true, preset:"oval", stops:[{ t:0, w:0.2 }, { t:1, w:1 }] } };
  const lost = API.applyWidthProfileChoice(sh, "wedge");
  a(lost === true, "the loss was not reported, so nothing could tell the user");
  a(!sh.widthProfile.stops, "the points survived, which would make the dropdown a dead control");
  a(sh.widthProfile.preset === "wedge", "the preset did not take");
});

t("the choice MUTATES widthProfile rather than replacing it", () => {
  /* The old handler did `sh.widthProfile = { on:true, preset:v }`, which is
     harmless while presets are the only thing in the object and destructive
     the moment anything else lives there. */
  const wp = { on:true, preset:"oval" };
  const sh = { widthProfile: wp };
  API.applyWidthProfileChoice(sh, "wedge");
  a(sh.widthProfile === wp, "the profile object was replaced wholesale");
});

t("choosing None keeps the points, so switching back restores them", () => {
  const sh = { widthProfile: { on:true, stops:[{ t:0, w:0.2 }, { t:1, w:1 }] } };
  const lost = API.applyWidthProfileChoice(sh, "none");
  a(lost === false, "turning the profile off was reported as destroying points");
  a(sh.widthProfile.on === false, "the profile is still on");
  API.applyWidthProfileChoice(sh, "custom");
  a(near(API.widthAt(sh.widthProfile.stops, 0), 0.2), "the points did not come back");
});

t("re-choosing Custom does not re-seed over the points already there", () => {
  const sh = { widthProfile: { on:true, preset:"oval", stops:[{ t:0, w:0.2 }, { t:1, w:1 }] } };
  API.applyWidthProfileChoice(sh, "custom");
  a(near(API.widthAt(sh.widthProfile.stops, 0), 0.2), "the hand-set points were overwritten by the preset");
});

t("a shape with no profile at all can be given one", () => {
  const sh = {};
  API.applyWidthProfileChoice(sh, "custom");
  a(sh.widthProfile && sh.widthProfile.stops.length >= 2, "no points were seeded");
});

/* ---------------------------------------------------------------------------
   7. Custom points win over the preset name, and the dropdown says so.
--------------------------------------------------------------------------- */

t("the renderer prefers hand-set points over the preset name", () => {
  const sh = { widthProfile: { on:true, preset:"oval", stops:[{ t:0, w:0.2 }, { t:1, w:1 }] } };
  a(near(API.widthProfileStops(sh)[0].w, 0.2), "the preset won");
});

t("the dropdown shows Custom when points exist, not the stale preset name", () => {
  a(API.widthProfileChoice({ widthProfile:{ on:true, preset:"oval",
      stops:[{ t:0, w:0.2 }, { t:1, w:1 }] } }) === "custom", "showed the preset");
  a(API.widthProfileChoice({ widthProfile:{ on:true, preset:"oval" } }) === "oval", "showed the wrong preset");
  a(API.widthProfileChoice({ widthProfile:{ on:false } }) === "none", "an off profile is not none");
  a(API.widthProfileChoice({}) === "none", "a shape with no profile is not none");
});

t("a one-element stops array is not treated as custom", () => {
  a(API.widthProfileChoice({ widthProfile:{ on:true, preset:"oval", stops:[{ t:0, w:1 }] } }) === "oval",
    "an unusable stops array shadowed the preset");
});

/* ---------------------------------------------------------------------------
   8. The panel.
--------------------------------------------------------------------------- */

t("the profile dropdown offers Custom", () => {
  a(/\["custom","Custom points…"\]/.test(pro), "no Custom entry in the picker");
});

t("the editor is gated on a single selection", () => {
  a(/widthProfileRow\(s, shapes\.length === 1\)/.test(pro),
    "the row is not told whether one shape is selected");
  a(/single && cur === "custom" && stops/.test(pro), "the editor is not gated on it");
});

t("the number fields do not re-render the panel mid-edit", () => {
  const i = pro.indexOf('fmt.querySelectorAll("[data-wpstop-t]")');
  a(i > 0, "the At field handler was not found");
  const block = pro.slice(i, pro.indexOf('fmt.querySelectorAll("[data-wpstop-w]")', i) + 400);
  a(!/renderFormat\(\)/.test(block),
    "editing a number rebuilds the panel, which would throw the caret on every keystroke");
});

t("add and remove DO re-render the panel — a row appeared or went", () => {
  const i = pro.indexOf('fmt.querySelector("[data-wpstop-add]")');
  a(i > 0, "the add handler was not found");
  const block = pro.slice(i, i + 600);
  a(/renderFormat\(\)/.test(block), "adding a point leaves the panel without a row for it");
});

t("editing a point is one undo step, not one per keystroke", () => {
  const i = pro.indexOf('fmt.querySelectorAll("[data-wpstop-w]")');
  a(i > 0, "the Width field handler was not found");
  const block = pro.slice(i, i + 400);
  a(/commitPanel\(\)/.test(block), "the edit is not undoable");
  a(!/pushHistory\(\)/.test(block), "the edit pushes history per keystroke");
});

t("every stop edit drops the cached outline", () => {
  const i = pro.indexOf("const wpEditStops = fn =>");
  a(i > 0, "the stop editor helper was not found");
  const block = pro.slice(i, i + 700);
  a(/wpCache\.delete/.test(block),
    "the cached outline survives an edit, so the stroke would not change on screen");
});

t("replacing points with a preset tells the user, and how to undo it", () => {
  const i = pro.indexOf('fmt.querySelector("[data-wprofile]")');
  a(i > 0, "the profile handler was not found");
  const block = pro.slice(i, i + 900);
  a(/applyWidthProfileChoice\(sh, v\)/.test(block), "the handler does not go through the shared rule");
  a(/toast\(/.test(block) && /Ctrl\+Z/.test(block), "the points vanish without a word");
});

t("the editor says why an all-equal profile draws nothing", () => {
  a(/Every point is the same width/.test(pro),
    "seeding points from None lands on a flat profile that renders as a plain stroke, unexplained");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

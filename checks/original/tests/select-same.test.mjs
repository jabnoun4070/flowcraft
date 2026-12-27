/* Select Same.
 *
 * Asked for directly — it is in neither `ORIGINAL-SPEC.md` nor `BACKLOG.md` —
 * so these assertions ARE the specification, and each one is written against
 * the wrong answer it exists to rule out.
 *
 * The four rules under test, and why each has a wrong twin:
 *
 *   1. `none` is a VALUE. "Same fill: none" collecting every unfilled outline
 *      is the point; treating an absent fill as "skip this shape" drops the
 *      shapes being asked for.
 *   2. An attribute a shape does not DRAW is not one it has. Every shape
 *      carries fill/stroke fields including images, which default to #FFFFFF
 *      and never show it.
 *   3. A null key DISABLES the menu entry rather than matching other nulls,
 *      or "same effect" on a plain shape selects the whole page.
 *   4. The reference is the topmost of the selection, not an arbitrary member.
 *
 * What this cannot cover: whether the drill-in submenu opens where the pointer
 * is, whether "‹ Back" restores the right menu on screen, or whether a greyed
 * entry looks greyed. Those are the browser's job.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

/* A missing name becomes a throwing stub rather than a top-level throw: a
   stack trace with no summary line is read as zero failures by the sabotage
   runner. That is rule 19 and it has cost this project a sabotage already. */
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const codeOnly = t => t.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
const grabConst = n => {
  const i = pro.indexOf(`\nconst ${n} = `);
  if (i < 0) return `const ${n} = [];`;
  const e = pro.indexOf(";", pro.indexOf("]", i));
  return pro.slice(i, e + 1);
};

const F = new Function("hasBrush", [
  grabConst("SAME_KINDS"), grabConst("NO_PAINT"),
  grab("sameColorKey"), grab("sameFxKey"), grab("sameKey"),
  grab("sameMenuItems"), grab("sameMatches"),
  "return { SAME_KINDS, NO_PAINT, sameColorKey, sameFxKey, sameKey, sameMenuItems, sameMatches };",
].join("\n"))(s => !!(s && s.brush && s.brush.on));

/* ---------------- fixtures ---------------- */

let nid = 0;
const sh = (o = {}) => ({ id: ++nid, type: "rect", fill: "#FFFFFF", stroke: "#3B4252",
                          strokeW: 1.6, opacity: 1, text: "", font: "Inter", ...o });

/* ---------------- colours ---------------- */

t("the same colour written three ways is one colour", () => {
  /* A picker writes #ffffff, a preset writes #FFF, a saved file writes
     #FFFFFF. Comparing the raw strings splits one fill into three. */
  const k = F.sameColorKey;
  a(k("#FFF") === k("#ffffff"), "#FFF and #ffffff are different colours");
  a(k("#FFFFFF") === k("#ffffff"), "case alone split the colour");
});

t("two genuinely different colours stay different", () => {
  a(F.sameColorKey("#FFFFFF") !== F.sameColorKey("#FFFFFE"), "one bit of blue was rounded away");
});

t("no fill is a value, not an absence — rule 1", () => {
  a(F.sameColorKey("none") != null, "an unfilled shape has no fill key at all");
  a(F.sameKey(sh({ fill: "none" }), "fill") === F.sameKey(sh({ fill: "none" }), "fill"),
    "two unfilled shapes do not match each other");
  a(F.sameKey(sh({ fill: "none" }), "fill") !== F.sameKey(sh({ fill: "#FFFFFF" }), "fill"),
    "unfilled and white-filled came out the same");
});

/* ---------------- attributes a shape does not draw — rule 2 ---------------- */

t("an image does not answer for its fill or its stroke", () => {
  /* The fixture that matters: an image carries the default #FFFFFF and never
     paints it. Without this, "same fill" on a white box collects every
     photograph on the page. */
  const img = sh({ type: "image", href: "x" });
  a(F.sameKey(img, "fill") == null, "an image reported a fill colour");
  a(F.sameKey(img, "stroke") == null, "an image reported a stroke colour");
  a(F.sameKey(img, "both") == null, "an image reported fill & stroke");
  // and it still answers for the things it DOES have
  a(F.sameKey(img, "type") === "image", "an image lost its type");
  a(F.sameKey(img, "opacity") != null, "an image lost its opacity");
});

t("an invisible stroke weight is not an attribute", () => {
  a(F.sameKey(sh({ stroke: "none", strokeW: 4 }), "strokeW") == null,
    "a shape with no border reported a border weight");
  a(F.sameKey(sh({ stroke: "#000000", strokeW: 4 }), "strokeW") === "4",
    "a real border weight went missing");
});

t("a font belongs to a shape with text in it", () => {
  a(F.sameKey(sh({ text: "" }), "font") == null, "an empty rectangle reported a font");
  a(F.sameKey(sh({ text: "  " }), "font") == null, "whitespace counted as text");
  a(F.sameKey(sh({ text: "hi", font: "Inter" }), "font") === "Inter", "a captioned shape lost its font");
  a(F.sameKey(sh({ type: "text", text: "", font: "Inter" }), "font") === "Inter",
    "an empty TEXT shape lost its font — it is still a text shape");
});

/* ---------------- effects ---------------- */

t("every effect is told apart from every other", () => {
  const keys = [
    F.sameKey(sh({ shadow: true }), "fx"),
    F.sameKey(sh({ fx: { glow: { on: true } } }), "fx"),
    F.sameKey(sh({ fx: { bevel: { on: true } } }), "fx"),
    F.sameKey(sh({ pattern: { on: true, kind: "dots" } }), "fx"),
    F.sameKey(sh({ type: "text", letterFx: { style: "graffiti" } }), "fx"),
  ];
  a(keys.every(k => k != null), `an effect reported nothing: ${JSON.stringify(keys)}`);
  a(new Set(keys).size === keys.length, `two different effects share a key: ${JSON.stringify(keys)}`);
});

t("an effect that is switched OFF is not an effect", () => {
  /* The panel leaves `fx.glow` in place with `on:false`. Reading the presence
     of the object rather than the flag makes every shape ever touched by the
     effects panel match every other. */
  a(F.sameKey(sh({ fx: { glow: { on: false }, bevel: { on: false } } }), "fx") == null,
    "a switched-off glow counted as an effect");
  a(F.sameKey(sh({ pattern: { on: false, kind: "dots" } }), "fx") == null,
    "a switched-off pattern counted as an effect");
});

t("two shapes carrying the same stack of effects match", () => {
  const stack = { shadow: true, fx: { glow: { on: true } } };
  a(F.sameKey(sh(stack), "fx") === F.sameKey(sh(stack), "fx"), "an identical effect stack did not match");
  a(F.sameKey(sh(stack), "fx") !== F.sameKey(sh({ shadow: true }), "fx"),
    "shadow alone matched shadow plus glow");
});

/* ---------------- the menu — rule 3 ---------------- */

t("an attribute the shape has no value for is offered but dead", () => {
  const items = F.sameMenuItems(sh({ text: "", stroke: "none" }));
  const by = k => items.find(i => i.k === k);
  a(items.length === F.SAME_KINDS.length, "the submenu dropped an entry entirely");
  a(by("fx").enabled === false, "Effect was live on a shape with no effect");
  a(by("font").enabled === false, "Font was live on a shape with no text");
  a(by("strokeW").enabled === false, "Stroke weight was live on a shape with no border");
  a(by("brush").enabled === false, "Border brush was live on a shape with no brush");
});

t("no fill keeps its entry LIVE — where rules 1 and 3 meet", () => {
  /* The distinction the whole design turns on: `none` is a value and stays
     clickable, an absent effect is not and greys out. A build that collapses
     the two gets one of them wrong whichever way it collapses them. */
  const it = F.sameMenuItems(sh({ fill: "none" })).find(i => i.k === "fill");
  a(it.enabled === true, "Same fill: none was greyed out — the unfilled outlines cannot be selected");
  a(it.value === "none", `the entry shows "${it.value}" rather than none`);
});

t("a live entry shows the value it will match on", () => {
  const it = F.sameMenuItems(sh({ fill: "#FF0000" })).find(i => i.k === "fill");
  a(it.enabled && it.value === "#ff0000", `entry showed ${JSON.stringify(it.value)}`);
});

/* ---------------- matching ---------------- */

const page = () => {
  const red = sh({ id: 1, fill: "#FF0000" });
  return {
    red,
    shapes: [
      red,
      sh({ id: 2, fill: "#ff0000" }),                 // same colour, written differently
      sh({ id: 3, fill: "#0000FF" }),
      sh({ id: 4, fill: "#FF0000", locked: true }),   // matches, but locked
      sh({ id: 5, type: "image", fill: "#FF0000" }),  // carries the field, never draws it
    ],
  };
};

t("matching reaches every shape with the value and nothing else", () => {
  const { shapes, red } = page();
  const ids = F.sameMatches(shapes, red, "fill").map(s => s.id).sort();
  a(ids.join(",") === "1,2", `matched ${ids.join(",")} — expected the two red shapes`);
});

t("a locked shape is not collected", () => {
  const { shapes, red } = page();
  a(!F.sameMatches(shapes, red, "fill").some(s => s.locked),
    "a locked shape was selected — moving the selection would leave it behind");
});

t("but a locked REFERENCE is still kept", () => {
  /* Otherwise right-clicking a locked shape and choosing Select same empties
     the selection, which reads as the command doing nothing. */
  const { shapes } = page();
  const ref = shapes.find(s => s.locked);
  const hits = F.sameMatches(shapes, ref, "fill");
  a(hits.includes(ref), "the shape the command was invoked on was dropped from its own result");
});

t("an attribute with no value matches nothing at all", () => {
  const { shapes } = page();
  a(F.sameMatches(shapes, sh({ text: "" }), "fx").length === 0,
    "same-effect on a shape with no effect selected shapes");
});

t("fill & stroke together is stricter than either alone", () => {
  const ref = sh({ fill: "#FF0000", stroke: "#000000" });
  const shapes = [ref, sh({ fill: "#FF0000", stroke: "#111111" }), sh({ fill: "#FF0000", stroke: "#000000" })];
  a(F.sameMatches(shapes, ref, "fill").length === 3, "same fill did not reach all three");
  a(F.sameMatches(shapes, ref, "both").length === 2, "fill & stroke matched a different border");
});

t("opacity is compared as a number, not as a float string", () => {
  a(F.sameKey(sh({ opacity: 0.5 }), "opacity") === F.sameKey(sh({ opacity: 0.500000001 }), "opacity"),
    "float noise split one opacity into two");
  a(F.sameKey(sh({ opacity: 0.6 }), "opacity") !== F.sameKey(sh({ opacity: 0.5 }), "opacity"),
    "two visibly different opacities matched");
});

t("a shape that never had an opacity set is fully opaque", () => {
  /* The fixture has to DELETE the field, not leave it at the default. Written
     as `sh({})` this passed against a build reading `s.opacity || 0`, because
     the fixture was supplying the very value the code was failing to default —
     the assertion was testing the fixture. Shapes loaded from an older .json
     genuinely arrive without the key. */
  const bare = sh({}); delete bare.opacity;
  a(!("opacity" in bare), "the fixture still carries an opacity field");
  a(F.sameKey(bare, "opacity") === F.sameKey(sh({ opacity: 1 }), "opacity"),
    "a shape with no opacity field did not match a fully opaque one");
  const clear = sh({ opacity: 0 });
  a(F.sameKey(bare, "opacity") !== F.sameKey(clear, "opacity"),
    "an unset opacity matched a fully transparent shape");
});


/* ---------------- scope (N+27) ---------------- */

const SCOPE = new Function([
  grab("sameColorKey"), grab("sameFxKey"), grab("hasBrush"), grab("sameKey"),
  grab("sameMatches"), grab("sameScopeShapes"), grab("sameScopeLabel"),
  grab("groupParents"), grab("groupParentOf"), grab("groupChain"), grab("groupRootOf"),
  grab("groupDescendants"), grab("groupMemberShapes"), grab("shapeRootGroup"),
  "const GROUP_MAX_DEPTH = 32;",
  grabConst("NO_PAINT"), grabConst("SAME_KINDS"), grabConst("SAME_SCOPES"),
  "let sameScope = 'page';",
  "let state = { shapes: [], groupParent: {} }; let sel = new Set();",
  `return { setScope(v){ sameScope = v; }, get scope(){ return sameScope; },
            load(shapes, parents, picked){ state.shapes = shapes; state.groupParent = parents || {};
              sel = new Set(picked || []); },
            sameScopeShapes, sameScopeLabel, sameMatches, SAME_SCOPES };`,
].join("\n"))();

/* Two groups of same-filled shapes plus a loose one, so "page", "group" and
   "selection" all give DIFFERENT answers — a fixture where two of them agree
   cannot tell them apart. */
const RED = "#E5484D";
function scopeWorld(){
  const mk = (id, grp) => ({ id, type:"rect", fill:RED, stroke:"none", strokeW:0, opacity:1, grp });
  return [ mk(1,"gA"), mk(2,"gA"), mk(3,"gB"), mk(4,"gB"), mk(5, undefined) ];
}

t("page scope searches everything, as it always did", () => {
  SCOPE.setScope("page");
  /* ONE instance. Loading one array and taking the reference from a second
     copy makes the reference a shape that is not in the world being searched,
     so `sameMatches` appends it and the count is one too high — a fixture bug
     that looks exactly like a scope bug. */
  const world = scopeWorld();
  SCOPE.load(world, {}, [1]);
  const ref = world[0];
  a(SCOPE.sameScopeShapes(ref).length === 5, "page scope stopped seeing the whole page");
  a(SCOPE.sameMatches(SCOPE.sameScopeShapes(ref), ref, "fill").length === 5,
    "page scope no longer matches every same-filled shape");
});

t("group scope searches only the reference's own group", () => {
  SCOPE.setScope("group");
  const world = scopeWorld();
  SCOPE.load(world, {}, [1]);
  const got = SCOPE.sameScopeShapes(world[0]).map(s => s.id).sort();
  a(got.join() === "1,2", `group scope returned ${got}`);
  // and it must differ from page, or the fixture proves nothing
  SCOPE.setScope("page");
  a(SCOPE.sameScopeShapes(world[0]).length === 5, "the fixture cannot tell group from page");
});

t("group scope follows NESTED groups to the outermost one", () => {
  // gA and gB both inside gOuter: the search should cover all four.
  SCOPE.setScope("group");
  const world = scopeWorld();
  SCOPE.load(world, { gA:"gOuter", gB:"gOuter" }, [1]);
  const got = SCOPE.sameScopeShapes(world[0]).map(s => s.id).sort();
  a(got.join() === "1,2,3,4", `nested group scope returned ${got}`);
  a(!got.includes(5), "the loose shape was pulled into a group search");
});

t("selection scope NARROWS instead of widening", () => {
  /* The one scope that changes the verb: every other one grows the selection,
     this filters it. */
  SCOPE.setScope("selection");
  const world = scopeWorld();
  world[2].fill = "#3D6BFF";                    // make one of the picked shapes differ
  SCOPE.load(world, {}, [1, 3, 5]);
  const cand = SCOPE.sameScopeShapes(world[0]).map(s => s.id).sort();
  a(cand.join() === "1,3,5", `selection scope looked at ${cand}`);
  const hits = SCOPE.sameMatches(SCOPE.sameScopeShapes(world[0]), world[0], "fill").map(s => s.id).sort();
  a(hits.join() === "1,5", `narrowing gave ${hits} — it should drop the odd one out`);
});

t("a scope that cannot apply falls back to the page and SAYS so", () => {
  /* A shape in no group, searched by "group", would otherwise find only
     itself — which reads as the feature being broken rather than as the scope
     being inapplicable. */
  SCOPE.setScope("group");
  const world = scopeWorld();
  SCOPE.load(world, {}, [5]);
  a(SCOPE.sameScopeShapes(world[4]).length === 5, "an ungrouped shape searched by group found nothing");
  a(/no group/.test(SCOPE.sameScopeLabel(world[4])), `the fallback is silent: "${SCOPE.sameScopeLabel(world[4])}"`);
  a(!/no group/.test(SCOPE.sameScopeLabel(world[0])), "a real group search claims to have fallen back");

  /* The other way a group scope can be useless: the shape IS in a group, but
     that group holds only it. `root != null` is satisfied, so the ungrouped
     fixture above cannot reach the members-count guard at all — a sabotage
     that removed it survived on exactly this. */
  const lone = scopeWorld();
  lone[4].grp = "gSolo";
  SCOPE.load(lone, {}, [5]);
  a(SCOPE.sameScopeShapes(lone[4]).length === 5,
    "a group of one searched by group scope found only itself");
  a(/no group/.test(SCOPE.sameScopeLabel(lone[4])), "the group-of-one fallback is silent");
});

t("selectSame actually uses the scope, not just the helper", () => {
  /* Rule 23 from the other end: every scope test above calls
     `sameMatches(sameScopeShapes(ref), …)` by hand, so all of them stay green
     with the command itself still searching the whole page. */
  const body = codeOnly(grab("selectSame"));
  a(/sameMatches\(sameScopeShapes\(ref\), ref, kind\)/.test(body),
    "selectSame searches the whole page regardless of the chosen scope");
  a(/sameScopeLabel\(ref\)/.test(body), "the toast never says where it looked");
});

t("selection scope with one shape picked is not a narrowing", () => {
  // Narrowing a selection of one to itself is not a command, it is a no-op
  // wearing a command's name — so it falls back to the page.
  SCOPE.setScope("selection");
  const world = scopeWorld();
  SCOPE.load(world, {}, [1]);
  a(SCOPE.sameScopeShapes(world[0]).length === 5, "a single-shape selection scope found only itself");
});

t("the menu offers the scopes and keeps itself open on one", () => {
  a(/data-cx="samescope:\$\{sc\.k\}"/.test(pro), "the scope row is not in the menu");
  const h = pro.slice(pro.indexOf('act.startsWith("samescope:")'));
  const line = h.slice(0, h.indexOf("\n"));
  a(/ctxSameMenu\(\); return;/.test(line), "choosing a scope closes the menu instead of re-drawing it");
  a(!/ctxMenu.classList.remove/.test(line), "choosing a scope hides the menu");
  for (const k of ["page", "group", "selection"])
    a(new RegExp(`k: "${k}"`).test(pro), `the ${k} scope is gone`);
});

t("a shape with nothing matchable is explained, not just greyed", () => {
  /* An image genuinely has no fill, border, font or brush. A column of dashes
     reads as a broken feature; naming what it DOES have is an answer. */
  a(/A dash means this shape has none of that/.test(pro), "the dash explainer is gone");
  a(/live\.map\(x => x\.label\.toLowerCase\(\)\)/.test(pro),
    "the note does not name the attributes that DO work");
  const img = { id:9, type:"image", opacity:1 };
  const F2 = new Function([grab("sameColorKey"), grab("sameFxKey"), grab("hasBrush"), grab("sameKey"),
    grabConst("NO_PAINT"), "return sameKey;"].join("\n"))();
  a(F2(img, "fill") === null && F2(img, "stroke") === null, "an image claims a fill or border");
  a(F2(img, "type") === "image", "an image cannot be matched by shape type");
  a(F2(img, "opacity") === "100", "an image cannot be matched by opacity");
});


/* ---------------- selecting by colour, with tolerance (N+29) ---------------- */

const PAL = new Function([
  grab("sameColorKey"), grab("sameRgb"), grab("colorWithin"),
  grab("colorPalette"), grab("colorMatches"),
  grabConst("NO_PAINT"), "const MAX_RGB = Math.sqrt(3 * 255 * 255);",
  "return { sameRgb, colorWithin, colorPalette, colorMatches, MAX_RGB };",
].join("\n"))();

/* A traced-image palette: one flat area that came back as three near-identical
   creams, plus two colours that are genuinely different. A fixture whose
   colours are all far apart cannot tell a tolerance of 2 from a tolerance of
   40 — every value would give the same answer. */
const CREAMS = ["#f8ecdf", "#f6ead d".replace(" ", ""), "#faeee1"];
function palWorld(){
  const mk = (id, fill, stroke) => ({ id, type:"path", fill, stroke: stroke || "none", locked:false });
  return [
    mk(1, "#f8ecdf"), mk(2, "#f6eadd"), mk(3, "#faeee1"),   // one flat area, three shades
    mk(4, "#2b2b33"), mk(5, "#2b2b33"),                      // a genuinely different colour
    mk(6, "none", "#e08a2c"),                                // border only
    /* An image that DOES carry a fill value. Shapes get one from `makeShape`
       whether or not it is ever painted, so a fixture whose image has no fill
       at all cannot tell "images are excluded" from "this image happened to
       have nothing to read". */
    { id:7, type:"image", fill:"#2b2b33", stroke:"none" },
  ];
}

t("a colour is read as numbers, and 'none' is not one", () => {
  a(PAL.sameRgb("#f8ecdf").join() === "248,236,223", `parsed ${PAL.sameRgb("#f8ecdf")}`);
  a(PAL.sameRgb("#fff").join() === "255,255,255", "a three-digit hex is not expanded");
  a(PAL.sameRgb("none") === null, "'none' parsed as a colour");
  a(PAL.sameRgb(null) === null && PAL.sameRgb("") === null, "an absent colour parsed as one");
  /* Malformed values must come back null rather than as NaN channels. A NaN
     reaches `colorWithin`, every comparison against it is false, and the
     result is a swatch that silently matches nothing. */
  for (const bad of ["#12345", "#xyzxyz", "rgb(1,2,3)", "red", "#", "#1234567"])
    a(PAL.sameRgb(bad) === null, `"${bad}" parsed as ${PAL.sameRgb(bad)}`);
});

t("tolerance is a distance, and its ends mean what they say", () => {
  const black = [0,0,0], white = [255,255,255];
  a(PAL.colorWithin(black, black, 0), "a colour does not match itself at zero tolerance");
  a(!PAL.colorWithin(black, white, 99), "black matched white below full tolerance");
  a(PAL.colorWithin(black, white, 100), "100 does not match everything");
  // and the scale is not secretly per-channel
  a(!PAL.colorWithin([0,0,0], [40,40,40], 5), "the scale is far looser than it reads");
});

t("the palette is the colours actually used, biggest group first", () => {
  const pal = PAL.colorPalette(palWorld(), "fill");
  a(pal[0].key === "#2b2b33", `the most-used colour is ${pal[0].key} with ${pal[0].count}`);
  a(pal[0].count === 2, "counts are wrong");
  a(pal.length === 4, `expected 4 distinct fills, got ${pal.length}: ${pal.map(e=>e.key)}`);
  a(!pal.some(e => e.key === "none"), "'none' is offered as a colour to select");
});

t("the palette is built EXACTLY, and tolerance applied when a swatch is chosen", () => {
  /* Merging the list at tolerance would fold the three creams into one entry
     and leave no way to pick the one that got folded away. */
  const pal = PAL.colorPalette(palWorld(), "fill");
  const creams = pal.filter(e => e.key.startsWith("#f"));
  a(creams.length === 3, `the three near-identical creams collapsed to ${creams.length} entries`);
});

t("tolerance gathers a traced flat area that exact matching splits", () => {
  // The reported case: one flat area comes back as a dozen near-identical
  // shades and "the cream one" is a cluster, not a value.
  const w = palWorld(), cream = PAL.sameRgb("#f8ecdf");
  const exact = PAL.colorMatches(w, "fill", cream, 0).map(s => s.id);
  const loose = PAL.colorMatches(w, "fill", cream, 3).map(s => s.id);
  a(exact.join() === "1", `exact matching picked up ${exact}`);
  a(loose.join() === "1,2,3", `a small tolerance gathered ${loose}`);
  a(!loose.includes(4), "a small tolerance reached a genuinely different colour");
});

t("the border palette is a different list from the fill one", () => {
  const fills = PAL.colorPalette(palWorld(), "fill").map(e => e.key);
  const strokes = PAL.colorPalette(palWorld(), "stroke").map(e => e.key);
  a(strokes.join() === "#e08a2c", `the border palette is ${strokes}`);
  a(!fills.includes("#e08a2c"), "a border colour turned up in the fill palette");
});

t("shapes that cannot be painted are left out entirely", () => {
  const pal = PAL.colorPalette(palWorld(), "fill");
  const dark = pal.find(e => e.key === "#2b2b33");
  /* The image carries the SAME fill as two real shapes, so if images were
     counted this entry would read 3. That is the only way to tell exclusion
     from an empty field. */
  a(dark && dark.count === 2, `the dark entry counts ${dark && dark.count} — the image is being counted`);
  const hits = PAL.colorMatches(palWorld(), "fill", [0,0,0], 100);
  a(!hits.some(s => s.type === "image"), "a full-tolerance match swept up an image");
  a(!hits.some(s => s.id === 6), "a shape with no fill matched a fill search");
});

t("locked shapes are never selected by colour", () => {
  const w = palWorld(); w[1].locked = true;
  const hits = PAL.colorMatches(w, "fill", PAL.sameRgb("#f8ecdf"), 5).map(s => s.id);
  a(!hits.includes(2), "a locked shape was selected");
  a(hits.includes(1) && hits.includes(3), "locking one shape dropped the others");
});

t("the picker is reachable, live, and acts through the scope", () => {
  a(/data-cx="samepal"/.test(pro), "there is no way into the palette");
  a(/data-cx="pal:\$\{e\.key\}"/.test(pro), "swatches are not clickable");
  a(/data-cx="palkind:fill"/.test(pro) && /data-cx="palkind:stroke"/.test(pro),
    "fill and border cannot be swapped");
  const src = codeOnly(grab("ctxPaletteMenu"));
  a(/colorMatches\(shapes, sameColorKind, e\.rgb, sameTol\)/.test(src),
    "the rows do not show a live count at the current tolerance");
  a(/ctxPaletteMenu\(\);/.test(src), "dragging the tolerance slider does not re-count");
  const sel = codeOnly(grab("selectByColor"));
  a(/sameScopeShapes\(ref\)/.test(sel), "selecting by colour ignores the chosen scope");
  a(/colorMatches\(shapes, sameColorKind, rgb, sameTol\)/.test(sel), "the tolerance is not applied");
});

t("zero tolerance keeps the old exact behaviour", () => {
  // Nothing changes for anyone who never touches the slider.
  a(/let sameTol = 0;/.test(pro), "tolerance no longer defaults to exact");
  const w = palWorld();
  const hits = PAL.colorMatches(w, "fill", PAL.sameRgb("#2b2b33"), 0).map(s => s.id);
  a(hits.join() === "4,5", `exact matching gave ${hits}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

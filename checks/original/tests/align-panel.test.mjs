/* Align & distribute, and the fill/border swatch pair.
 *
 * The align geometry had NO test coverage at all before this file: it lived
 * inline in a click listener, so there was nothing to lift and nothing to
 * measure. It is a pure function of boxes now, and this measures the boxes.
 *
 * Every fixture is deliberately awkward: three shapes of DIFFERENT sizes (a
 * distribute that spaces edges and one that spaces gaps agree on equal-sized
 * shapes and disagree on these), positions that are not multiples of anything,
 * and one rotated member — because aligning by the unrotated box is the fault
 * this rewrite exists to fix and a square-on fixture cannot see it.
 *
 * What this CANNOT cover, and the browser must: whether the icons read as what
 * they do, whether the menu fits, and whether the swatch pair looks like the
 * control it is imitating.
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const grabConst = n => {
  const i = pro.indexOf(`\nconst ${n} = `);
  if (i < 0) return `const ${n} = undefined;`;
  const end = pro.indexOf("\n});", i);
  return pro.slice(i, end + 4);
};
/* An assertion about control flow must read code, not prose: a comment naming
   the thing being asserted satisfies a presence check and defeats an absence
   one. Learned twice in the pixel-selection suite. */
const codeOnly = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const F = new Function([
  grabConst("ALIGN_EDGE"), grabConst("ALIGN_OPS"),
  grab("alignTarget"), grab("alignPlan"),
  "return { ALIGN_EDGE, ALIGN_OPS, alignTarget, alignPlan };",
].join("\n"))();

/* ---------------- fixtures ---------------- */

/* Three different sizes, none of them round, none of them evenly spaced.
   Equal-sized shapes make "distribute edges" and "distribute gaps" agree, and
   that agreement is exactly what would hide a swapped implementation. */
const A = { id: 1, x: 10,    y: 7,    w: 40, h: 30 };
const B = { id: 2, x: 83.5,  y: 51.25, w: 18, h: 62 };
const C = { id: 3, x: 140,   y: 22,   w: 66, h: 14 };
const SET = () => [ {...A}, {...B}, {...C} ];

const plan = (boxes, op, opts) => F.alignPlan(boxes, op, opts);
/** Apply a plan and return the boxes, so results are read as POSITIONS. */
function moved(boxes, op, opts){
  const out = boxes.map(b => ({ ...b }));
  for (const m of plan(boxes, op, opts)){
    const b = out.find(x => x.id === m.id);
    b.x += m.dx; b.y += m.dy;
  }
  return out;
}
const byId = (bs, id) => bs.find(b => b.id === id);

/* ---------------- 1. align ---------------- */

t("aligning left puts every left edge on the leftmost one", () => {
  const r = moved(SET(), "left");
  for (const b of r) near(b.x, 10, 1e-9, `left edge of ${b.id}`);
  // and nothing moved vertically
  for (const b of r) near(b.y, byId(SET(), b.id).y, 1e-9, `y of ${b.id}`);
});

t("aligning bottom uses the bottom EDGE, not the origin", () => {
  /* Rule 15 — sabotage each branch separately. The right-edge test below
     passed while `bottom` was reading the origin, because nothing exercised
     the vertical half of the same idea. */
  const r = moved(SET(), "bottom");
  const want = Math.max(A.y + A.h, B.y + B.h, C.y + C.h);
  a(new Set([A.h, B.h, C.h]).size === 3, "the fixture cannot tell an edge from an origin");
  for (const b of r) near(b.y + b.h, want, 1e-9, `bottom edge of ${b.id}`);
  const tp = moved(SET(), "top");
  for (const b of tp) near(b.y, Math.min(A.y, B.y, C.y), 1e-9, `top edge of ${b.id}`);
});

t("aligning right uses the right EDGE, not the origin", () => {
  // The fault a same-width fixture cannot see: with equal widths, aligning
  // origins and aligning right edges give the same answer.
  const r = moved(SET(), "right");
  const want = Math.max(A.x + A.w, B.x + B.w, C.x + C.w);
  a(new Set([A.w, B.w, C.w]).size === 3, "the fixture cannot tell an edge from an origin");
  for (const b of r) near(b.x + b.w, want, 1e-9, `right edge of ${b.id}`);
});

t("centring puts every centre on the selection's centre", () => {
  const t0 = F.alignTarget(SET());
  const cx = t0.x + t0.w/2, cy = t0.y + t0.h/2;
  for (const b of moved(SET(), "hcenter")) near(b.x + b.w/2, cx, 1e-9, `centre x of ${b.id}`);
  for (const b of moved(SET(), "vcenter")) near(b.y + b.h/2, cy, 1e-9, `centre y of ${b.id}`);
});

t("the vertical ops move only y, and the horizontal ones only x", () => {
  for (const op of ["top", "vcenter", "bottom"])
    for (const m of plan(SET(), op)) a(m.dx === 0, `${op} moved a shape sideways`);
  for (const op of ["left", "hcenter", "right"])
    for (const m of plan(SET(), op)) a(m.dy === 0, `${op} moved a shape vertically`);
});

t("a plan lists only the shapes that actually move", () => {
  // Otherwise "already arranged that way" cannot be detected, and every click
  // writes an undo step that changes nothing.
  const already = [{ id:1, x:5, y:0, w:10, h:10 }, { id:2, x:5, y:40, w:20, h:10 }];
  a(plan(already, "left").length === 0, "aligning an already-aligned pair still returns moves");
  a(plan(SET(), "left").length === 2, `expected 2 movers, got ${plan(SET(), "left").length}`);
});

t("fewer than two shapes is never a plan", () => {
  a(plan([{ id:1, x:0, y:0, w:1, h:1 }], "left").length === 0, "one shape produced a move");
  a(plan([], "left").length === 0, "an empty selection produced a move");
});

/* ---------------- 2. the key object ---------------- */

t("aligning to a key object holds it still and moves the rest to it", () => {
  const r = moved(SET(), "left", { keyId: 3 });
  near(byId(r, 3).x, C.x, 1e-9, "the key object moved");
  for (const b of r) near(b.x, C.x, 1e-9, `left edge of ${b.id}`);
  a(C.x !== Math.min(A.x, B.x, C.x), "the fixture's key is the leftmost, so this proves nothing");
});

t("the key changes the answer, and an unknown key falls back to the selection", () => {
  const k1 = moved(SET(), "vcenter", { keyId: 1 });
  const k2 = moved(SET(), "vcenter", { keyId: 2 });
  a(Math.abs(byId(k1, 3).y - byId(k2, 3).y) > 1,
    "choosing a different key object gives the same result — the key is being ignored");
  const ghost = moved(SET(), "left", { keyId: 999 });
  const sel = moved(SET(), "left");
  for (const b of ghost) near(b.x, byId(sel, b.id).x, 1e-9, "an unknown key did not fall back to the selection");
});

/* ---------------- 3. distribute objects ---------------- */

t("distributing centres evenly spaces the CENTRES", () => {
  const r = moved(SET(), "dist-hcenter");
  const cs = r.map(b => b.x + b.w/2).sort((x, y) => x - y);
  near(cs[1] - cs[0], cs[2] - cs[1], 1e-9, "the gaps between centres");
});

t("distributing edges and distributing gaps are different commands", () => {
  /* They agree on equal-sized shapes, which is why the old single
     "distribute" could stand in for both without looking wrong. On shapes of
     three different widths they must disagree. */
  const edges = moved(SET(), "dist-left").map(b => b.x);
  const gaps = moved(SET(), "space-h").map(b => b.x);
  a(edges.some((x, i) => Math.abs(x - gaps[i]) > 0.5),
    "distribute-objects and distribute-spacing produced the same positions");
});

t("the outermost two stay put when distributing, on every edge", () => {
  /* Moving them would make the command depend on which shape happened to be
     furthest out, and repeated clicks would creep.

     Checked on all six ops, not just `dist-left`: a build that spaced the
     chosen edge between the wrong two extremes still produced EVENLY spaced
     centres, so the evenness test could not see it. What it broke was which
     shapes stayed still. */
  for (const [op, edge] of [["dist-left", b => b.x], ["dist-hcenter", b => b.x + b.w/2],
                            ["dist-right", b => b.x + b.w], ["dist-top", b => b.y],
                            ["dist-vcenter", b => b.y + b.h/2], ["dist-bottom", b => b.y + b.h]]){
    const before = SET(), r = moved(before, op);
    const sorted = [...before].sort((x, y) => edge(x) - edge(y));
    const lo = sorted[0].id, hi = sorted[sorted.length-1].id;
    near(edge(byId(r, lo)), edge(byId(before, lo)), 1e-9, `${op} moved the first shape`);
    near(edge(byId(r, hi)), edge(byId(before, hi)), 1e-9, `${op} moved the last shape`);
    const gaps = r.map(edge).sort((x, y) => x - y);
    near(gaps[1] - gaps[0], gaps[2] - gaps[1], 1e-9, `${op} did not space its edge evenly`);
    const again = moved(r, op);
    for (const b of again) near(edge(b), edge(byId(r, b.id)), 1e-9, `${op} keeps moving things on a second click`);
  }
});

t("distributing needs three shapes to mean anything", () => {
  const two = [{ id:1, x:0, y:0, w:10, h:10 }, { id:2, x:100, y:0, w:10, h:10 }];
  a(plan(two, "dist-left").length === 0, "distributing two shapes moved something");
});

/* ---------------- 4. distribute spacing ---------------- */

t("a blank gap evens out the gaps that are already there", () => {
  const r = moved(SET(), "space-h", { spacing: null }).sort((x, y) => x.x - y.x);
  const g1 = r[1].x - (r[0].x + r[0].w), g2 = r[2].x - (r[1].x + r[1].w);
  near(g1, g2, 1e-9, "the two gaps");
  // and the row still occupies the same extent it did
  const ext = (r[2].x + r[2].w) - r[0].x;
  const was = Math.max(A.x+A.w, B.x+B.w, C.x+C.w) - Math.min(A.x, B.x, C.x);
  near(ext, was, 1e-9, "the row's extent changed when only the gaps should have");
});

t("a typed gap sets every gap to it", () => {
  for (const g of [0, 12.5, 40]){
    const r = moved(SET(), "space-h", { spacing: g }).sort((x, y) => x.x - y.x);
    near(r[1].x - (r[0].x + r[0].w), g, 1e-9, `first gap at spacing ${g}`);
    near(r[2].x - (r[1].x + r[1].h * 0 + r[1].w), g, 1e-9, `second gap at spacing ${g}`);
    near(r[0].x, Math.min(A.x, B.x, C.x), 1e-9, "the first shape moved");
  }
});

t("a negative gap overlaps rather than being ignored", () => {
  const r = moved(SET(), "space-v", { spacing: -6 }).sort((x, y) => x.y - y.y);
  near(r[1].y - (r[0].y + r[0].h), -6, 1e-9, "the overlap");
});

t("spacing zero is a real value, not a missing one", () => {
  /* The trap: `opts.spacing || auto` treats 0 as absent, so "flush" silently
     becomes "leave the gaps as they are" — the one value most likely to be
     typed and the one most likely to be swallowed. */
  const flush = moved(SET(), "space-h", { spacing: 0 }).sort((x, y) => x.x - y.x);
  near(flush[1].x, flush[0].x + flush[0].w, 1e-9, "a gap of 0 did not butt the shapes together");
  const auto = moved(SET(), "space-h", { spacing: null }).sort((x, y) => x.x - y.x);
  a(Math.abs(flush[1].x - auto[1].x) > 1, "spacing 0 was treated as 'auto'");
});

/* ---------------- 5. rotation ---------------- */

t("the page measures ROTATED bounds, not the raw box", () => {
  /* A turned shape's x/y/w/h is a box it does not occupy, so aligning by it
     leaves the visible edge somewhere else. shapesBBox walks the rotated
     corners; alignBoxes has to be the thing that calls it. */
  const src = codeOnly(grab("alignBoxes"));
  a(/shapesBBox\(\[s\]\)/.test(src), "alignBoxes does not use the rotated bounds");
  const apply = codeOnly(grab("applyAlign"));
  a(/alignPlan\(alignBoxes\(items\)/.test(apply), "applyAlign does not feed the plan its visual bounds");
});

t("a rotated shape's visual box is the one that gets aligned", () => {
  // Measured rather than asserted structurally: a 45° square is √2 wider than
  // its own box, so aligning it left must move it by that difference.
  const raw = { id: 1, x: 0, y: 0, w: 100, h: 100 };
  const rotVisual = { id: 1, x: -20.71, y: -20.71, w: 141.42, h: 141.42 };
  const other = { id: 2, x: -50, y: 200, w: 30, h: 30 };
  const r = moved([rotVisual, other], "left");
  near(byId(r, 1).x, -50, 1e-9, "the rotated shape's visual left edge");
  a(Math.abs(rotVisual.x - raw.x) > 20, "the fixture's rotation is too small to tell the boxes apart");
});

/* ---------------- 6. wiring ---------------- */

t("the menu carries every operation the engine understands", () => {
  for (const op of ["left","hcenter","right","top","vcenter","bottom",
                    "dist-left","dist-hcenter","dist-right","dist-top","dist-vcenter","dist-bottom",
                    "space-h","space-v"])
    a(pro.includes(`data-al="${op}"`), `no button for ${op}`);
  a(pro.includes('id="alSpacing"'), "there is no gap field");
  a(pro.includes('data-al="keysel"') && pro.includes('data-al="keykey"'), "there is no Align-to control");
});

t("the settings do not close the menu, and the commands do", () => {
  /* A setting for the NEXT command that closes the menu means re-opening it to
     use what you just chose. */
  const h = codeOnly(pro.slice(pro.indexOf('$("#alignMenu").addEventListener')));
  const close = h.indexOf('$("#alignMenu").classList.remove("open")');
  const keys = h.indexOf('al === "keysel"');
  a(keys > 0 && close > 0 && keys < close, "choosing an Align-to target closes the menu");
});

t("a blank gap field means auto, and a typed 0 means zero", () => {
  const src = codeOnly(grab("alignSpacingValue"));
  a(/el\.value !== ""/.test(src), "an empty field is not distinguished from a typed value");
  a(!/\|\| null/.test(src) && !/\+el\.value \|\|/.test(src),
    "a truthiness test would turn a typed 0 into 'auto'");
  const fn = new Function("$", grab("alignSpacingValue") + "\nreturn alignSpacingValue;");
  const run = v => fn(() => ({ value: v }))();
  a(run("") === null, "a blank field is not auto");
  a(run("0") === 0, `a typed zero came back as ${run("0")}`);
  a(run("12.5") === 12.5, "a typed number is not read");
  a(run("abc") === null, "junk in the field is not treated as auto");
});

t("the key object is the last shape added to the selection", () => {
  // Set insertion order IS click order, which is what makes this the same
  // gesture Illustrator uses without a second selection mode to explain.
  const src = codeOnly(grab("alignKeyId"));
  a(/ids\[ids\.length - 1\]/.test(src), "the key is not the last-added shape");
  a(/if \(!alignToKey/.test(src), "the key is used even when Align-to is set to the selection");
});

/* ---------------- 7. fill / border swatch ---------------- */

t("the swatch pair shows none as a value, not an empty box", () => {
  const fn = new Function("FS_DEFAULT_TITLE", grab("fillStrokeSwatch") + "\nreturn fillStrokeSwatch;")("x");
  const none = fn({ fill: "none", stroke: "#123456" });
  const solid = fn({ fill: "#FFFFFF", stroke: "none" });
  a(/fsfill isnone/.test(none), "an unfilled shape's swatch looks like a filled one");
  a(/fsstroke isnone/.test(solid), "a borderless shape's swatch looks like it has a border");
  a(!/fsfill isnone/.test(solid), "a white fill is being shown as no fill");
  a(/--c:#123456/.test(none), "the border colour is not shown");
});

t("the border square is drawn as a ring, not a solid", () => {
  // A solid square would say "fill". The border is an outline and has to look
  // like one, or the pair stops teaching which is which.
  a(/\.fsswap \.fsstroke\{[^}]*background:transparent/.test(pro), "the border swatch is a solid block");
  a(/\.fsswap \.fsstroke\{[^}]*border-color:var\(--c\)/.test(pro), "the border swatch ignores its colour");
  a(/\.fsswap \.fsfill\{[^}]*z-index:2/.test(pro), "the fill square is not in front");
});

t("swap and reset are wired, and reset is the app's own default", () => {
  /* Scoped to the listener line. The first version of this used
     `/data-fsswap.*?swapFillStroke/s`, which spans the whole file — and
     `data-fsswap` appears in the markup builder that sits directly above
     `swapFillStroke`'s own declaration, so it matched with the wiring deleted.
     Both sabotages survived on it. */
  const wired = (attr, fn) =>
    new RegExp(`fmt\\.querySelector\\("\\[${attr}\\]"\\)\\?\\.addEventListener\\("click",[^;]{0,80}${fn}\\(`)
      .test(codeOnly(pro));
  a(wired("data-fsswap", "swapFillStroke"), "the swap button is not wired");
  a(wired("data-fsdefault", "defaultFillStroke"), "the reset button is not wired");
  a(/fmt\.querySelectorAll\("\[data-fspick\]"\)/.test(codeOnly(pro)),
    "the two squares look clickable and are not");
  const d = grabConst("FS_DEFAULT");
  a(/fill: "#FFFFFF"/.test(d) && /stroke: "none"/.test(d),
    "reset does not match what a new shape arrives with");
});

t("D resets and does not collide with Duplicate", () => {
  const i = pro.indexOf('e.key.toLowerCase()==="d"');
  a(i > 0, "there is no D binding");
  const dupe = pro.indexOf('meta && !e.shiftKey && !e.altKey && e.key.toLowerCase()==="d"');
  const reset = pro.indexOf('!meta && !e.shiftKey && !e.altKey && e.key.toLowerCase()==="d"');
  a(dupe > 0 && reset > 0, "the two D bindings are not both present");
  a(dupe !== reset, "Duplicate and Reset are the same binding");
  a(/!meta && !e\.shiftKey && !e\.altKey && e\.key\.toLowerCase\(\)==="d"\)\{ defaultFillStroke/.test(pro),
    "plain D does not reset the fill and border");
});

t("reset and swap both skip locked shapes and push one undo step", () => {
  for (const n of ["defaultFillStroke", "swapFillStroke"]){
    const src = codeOnly(grab(n));
    a(/filter\(s => !s\.locked\)/.test(src), `${n} edits locked shapes`);
    a((src.match(/pushHistory\(\)/g) || []).length === 1, `${n} does not push exactly one undo step`);
    a(/if \(!targets\.length\) return;/.test(src), `${n} pushes history with nothing to change`);
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

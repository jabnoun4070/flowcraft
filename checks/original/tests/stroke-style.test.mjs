/* Stroke cap, join and custom dash patterns — the first Tier-1 gaps against
 * Illustrator (N+41).
 *
 * Measured before it was built: `stroke-linejoin="round"` is a LITERAL in the
 * shape markup and there is no shape-level `stroke-linecap` at all, so every
 * path in every document has had round joins and no cap control since the app
 * was written. `dashArr` offered exactly three states, all derived from the
 * stroke width.
 *
 * Four things are under test and they fail differently:
 *
 *   1. THE PARSER. A custom dash comes from a text field, so it is the one
 *      place a user can put arbitrary text into an SVG attribute. Garbage must
 *      not reach the DOM, and it must not reach it as NaN either — NaN
 *      geometry does not throw and renders as nothing (rule 9).
 *   2. THE RENDERING, by RUNNING shapeMarkup rather than matching its source.
 *   3. BACKWARD COMPATIBILITY. Every document ever saved has no `cap` or
 *      `join` key. Those documents must render byte-identically, or this
 *      change silently restyles everyone's existing work.
 *   4. THE CARRYING LISTS. Four separate places copy appearance keys between
 *      shapes — the blend, the boolean rebuild, the knife and the format
 *      painter. A new appearance property that is not in all four is a
 *      property that vanishes when you blend, cut or paint with it, and each
 *      one fails somewhere different.
 *
 * What this CANNOT cover, and the browser must: whether butt-capped dotted
 * strokes read as square dots, and whether the miter limit behaves at sharp
 * angles.
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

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

/* ---------------- the parser ---------------- */

const D = () => lift(["dashCustom", "dashArr"]);

t("a custom dash pattern is taken literally, not scaled by the stroke width", () => {
  /* The three presets are width-relative on purpose. A custom pattern is the
     Illustrator behaviour and is absolute — otherwise "6 3" means something
     different on every shape you apply it to, which is the whole reason for
     typing a number rather than picking a preset. */
  const d = D();
  const thin = d.dashArr("custom", 1, "6 3"), thick = d.dashArr("custom", 40, "6 3");
  a(thin === thick, `the custom pattern changed with the stroke width: ${thin} vs ${thick}`);
  a(/6/.test(thin) && /3/.test(thin), `the pattern "6 3" did not survive: ${thin}`);
  /* EXISTENCE: a preset must genuinely vary with width, or "custom does not"
     is a claim about nothing. */
  a(d.dashArr("dashed", 1) !== d.dashArr("dashed", 40),
    "the dashed preset does not scale with width either, so this test proves nothing");
});

t("a custom pattern accepts the separators a person actually types", () => {
  const d = D();
  const want = D().dashCustom("6 3");
  a(want && want !== "none", "the plain form '6 3' was rejected");
  for (const form of ["6 3", "6,3", "6, 3", " 6   3 ", "6\t3"])
    a(d.dashCustom(form) === want, `"${form}" parsed as ${d.dashCustom(form)}, wanted ${want}`);
});

t("garbage in a dash field never reaches the attribute, and never as NaN", () => {
  /* The one place a user can put free text into an SVG attribute. NaN geometry
     does not throw and does not render — it just silently disappears (rule 9),
     which would read as "my shape's border vanished". */
  const d = D();
  for (const bad of ["", "   ", "abc", "-4", "0", "0 0", "6 abc", "NaN", "1e999", ";</style>", "6 -3"]){
    const out = d.dashCustom(bad);
    a(out === "none", `"${bad}" produced ${JSON.stringify(out)} instead of falling back to none`);
  }
  /* EXISTENCE: the parser must accept SOMETHING, or "it rejects garbage" is
     satisfied by a function that rejects everything. */
  a(d.dashCustom("6 3") !== "none", "the parser rejects valid input too, so the rejections above prove nothing");
});

t("a custom pattern emits only finite positive numbers", () => {
  const d = D();
  for (const src of ["6 3", "10 2 1 2", "0.5 0.5", "6 3 6 3 6 3 6 3 6 3 6 3 6 3 6 3"]){
    const out = d.dashCustom(src);
    if (out === "none") continue;
    const nums = out.split(/[\s,]+/).filter(Boolean).map(Number);
    a(nums.length > 0, `"${src}" produced an empty pattern`);
    for (const n of nums) a(Number.isFinite(n) && n > 0, `"${src}" produced ${n}`);
  }
});

t("a pattern must read as the numbers it draws", () => {
  /* Measured before this was pinned: the finite/positive/<=1000 clamp is what
     does the SAFETY work, and dropping the digit whitelist still lets nothing
     unsafe reach the attribute. What the whitelist does is narrower and worth
     stating — it rejects the forms where the text in the field and the length
     on screen are different things. Without it "0x10" silently draws a 16-unit
     dash and "1e2" a 100-unit one.
     The collateral is real and accepted: "6." and "+6" are rejected too. The
     field carries a "6 3" placeholder, so the cost is a retype. */
  const d = D();
  for (const surprising of ["0x10", "1e2", "6e0 3"])
    a(d.dashCustom(surprising) === "none",
      `"${surprising}" was accepted and drew ${d.dashCustom(surprising)}, which is not what the field says`);
  /* EXISTENCE: plain decimals must still pass, or this is just the
     reject-everything parser again. */
  a(d.dashCustom(".5 .5") === "0.5 0.5", "a plain decimal pattern was rejected too");
});

/* ---------------- the rendering ---------------- */

/* READ from the page, never restated (rule 24) — these are the same lists the
   panel builds its dropdowns from, and a harness holding its own copy could
   not see the two drift apart. */
const constList = name => {
  const m = new RegExp(`const ${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(pro);
  return m ? m[1].split(",").map(x => x.trim().replace(/["']/g, "")).filter(Boolean) : [];
};
const CAPS = constList("STROKE_CAPS"), JOINS = constList("STROKE_JOINS");
/* `strokeAlignOf` reads STROKE_ALIGNS as of N+73, so every harness that lifts
   it has to supply the list — read from the source like the other two, never
   restated here (rule 24). */
const ALIGNS = constList("STROKE_ALIGNS");

const RENDER_FREE = {
  STROKE_CAPS: CAPS, STROKE_JOINS: JOINS, STROKE_ALIGNS: ALIGNS,
  hasBrush: () => false, brushMarkup: () => "",
  eqBody: () => "", tableMarkup: () => "", chartMarkup: () => "", mlMarkup: () => "",
  letterFxBody: () => "", cleanGroupMarkup: s => s, widthProfileD: () => "",
  pathD: () => "M0,0 L10,10", fxFill: () => "#123456", fxStroke: () => "#654321",
  shapePath: () => "<rect/>", fxFilterAttr: () => "", textMarkup: () => "",
  dcol: c => c, escXml: s => s, truncToWidth: s => s, fontFam: () => "sans", ICONS: {},
  svgFromDataUrl: () => null, imageMarkup: () => "<image/>", imgMaskMarkup: () => ({ attr: "", def: "" }),
};
/* `strokeAlignOf` and `closedOutlineShape` joined shapeMarkup in N+60 (stroke
   alignment). LIFTED rather than stubbed: a stub that always answered "center"
   would keep these tests green on a build where alignment had eaten the cap and
   join attributes, which is precisely what they exist to notice. Their absence
   here first showed up as seven failures reading "strokeAlignOf is not
   defined" — rule 40, where the message points at the wrong thing. */
const R0 = () => lift(["shapeMarkup", "shapeTransform", "dashArr", "dashCustom", "strokeStyleAttrs",
                      "strokeAlignOf", "closedOutlineShape"], RENDER_FREE);
/* The hit area is emitted FIRST inside the group, and it now carries its own
   stroke-width, linejoin and linecap. Every matcher in this file is about the
   BODY, and an unbounded match over the whole markup reads the hit area's
   attributes instead — rule 32 applied to markup, and rule 41: a new element
   made existing anchors ambiguous. Strip it here rather than bounding each
   matcher separately. `path-hit-area.test.mjs` owns the hit area itself, so
   nothing is left unwatched by removing it here. */
const stripHit = out => out.replace(/<(?:rect|path)\b[^>]*fill="transparent"[^>]*\/>/, "");
const R = () => { const m = R0(); return { ...m, shapeMarkup: (s, e) => stripHit(m.shapeMarkup(s, e)) }; };
const mkShape = extra => ({ id: 3, type: "path", x: 0, y: 0, w: 100, h: 60, rot: 0,
                            opacity: 1, fill: "#fff", stroke: "#000", strokeW: 4,
                            dash: "solid", ...extra });

t("a shape renders the cap and join it was given", () => {
  const out = R().shapeMarkup(mkShape({ cap: "square", join: "bevel" }));
  a(/stroke-linecap="square"/.test(out), `the cap was not rendered: ${out.slice(0, 200)}`);
  a(/stroke-linejoin="bevel"/.test(out), `the join was not rendered: ${out.slice(0, 200)}`);
  a(!/stroke-linejoin="round"/.test(out), "a hard-coded round join is still being emitted alongside it");
});

t("a shape saved before this existed still renders round", () => {
  /* Every document ever saved has no `cap` and no `join`. If absent did not
     mean round, this change would silently restyle all of them — and nothing
     on screen would say why. */
  const out = R().shapeMarkup(mkShape({}));
  a(/stroke-linecap="round"/.test(out), "an old shape lost its round cap");
  a(/stroke-linejoin="round"/.test(out), "an old shape lost its round join");
  /* EXISTENCE: this is only meaningful if the fixture really has no keys. */
  const s = mkShape({});
  a(s.cap === undefined && s.join === undefined, "the fixture carries the keys it is supposed to be missing");
});

t("an unknown cap or join falls back rather than reaching the attribute", () => {
  /* These land in the document from a save file, which a person can edit. */
  const out = R().shapeMarkup(mkShape({ cap: "'>|<script>", join: "wobbly" }));
  a(!/script/.test(out), `an unvetted cap value reached the markup: ${out.slice(0, 200)}`);
  a(/stroke-linecap="(butt|round|square)"/.test(out), "the cap did not fall back to a legal value");
  a(/stroke-linejoin="(miter|round|bevel)"/.test(out), "the join did not fall back to a legal value");
});

t("the miter limit is emitted only when the join is a miter", () => {
  /* SVG ignores stroke-miterlimit on any other join, so emitting it always is
     harmless noise on every shape in every export. */
  const withMiter = R().shapeMarkup(mkShape({ join: "miter", miter: 7 }));
  a(/stroke-miterlimit="7"/.test(withMiter), "the miter limit was not emitted for a mitered join");
  const without = R().shapeMarkup(mkShape({ join: "round", miter: 7 }));
  a(!/stroke-miterlimit/.test(without), "the miter limit was emitted for a round join");
});

t("a primitive shape gets the same cap and join as a path", () => {
  /* Two branches of shapeMarkup draw user strokes — `path` and everything
     else — and a suite that only exercises one is blind to the other
     (rule 15). A rectangle is the commonest shape in the app. */
  const out = R().shapeMarkup(mkShape({ type: "rect", cap: "butt", join: "miter", miter: 3 }));
  a(!/<path d="M0,0 L10,10"/.test(out), "the fixture went down the path branch, so this tests the same thing twice");
  a(/stroke-linecap="butt"/.test(out), `a primitive lost its cap: ${out.slice(0, 220)}`);
  a(/stroke-linejoin="miter"/.test(out), "a primitive lost its join");
  a(/stroke-miterlimit="3"/.test(out), "a primitive lost its miter limit");
});

t("a custom dash reaches the rendered shape", () => {
  /* Rule 23: the parser being right does not mean the call site passes it the
     pattern. A build that called dashArr without the third argument would pass
     every parser test above and render a solid line. */
  const out = R().shapeMarkup(mkShape({ dash: "custom", dashArr: "9 4" }));
  a(/stroke-dasharray="9 4"/.test(out), `the custom pattern did not reach the shape: ${out.slice(0, 260)}`);
});

t("a shape whose custom pattern is unusable draws a solid line, not an invisible one", () => {
  const out = R().shapeMarkup(mkShape({ dash: "custom", dashArr: "nonsense" }));
  a(/stroke-dasharray="none"/.test(out), `an unusable pattern rendered as ${/stroke-dasharray="[^"]*"/.exec(out)}`);
  a(!/NaN/.test(out), "NaN reached the markup, which renders as nothing at all");
});

/* ---------------- the carrying lists ---------------- */

/* DERIVED from the source, not restated (rule 24). Four places copy appearance
   keys between shapes and each drops them somewhere different. */
/* Anchored on what each list is FOR — the line that consumes it, or the
   function that owns it — never on the list's own contents. Anchoring on the
   contents is what made these break the moment a key was added to them, which
   is the one edit this test exists to police. */
const listOf = (marker, dir) => {
  const i = pro.indexOf(marker);
  if (i < 0) return null;
  const from = dir === "before" ? pro.lastIndexOf("[", i) : pro.indexOf("[", i);
  if (from < 0) return null;
  const j = pro.indexOf("]", from);
  if (j < 0) return null;
  return pro.slice(from + 1, j).split(",").map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
};

t("every place that copies a shape's appearance carries the new stroke keys", () => {
  /* Missing from the blend: a blended run loses the dash. Missing from
     knStyleOf: cutting a shape resets its cap. Missing from the format
     painter: painting a style silently drops it. Four different bugs, one
     omission, and none of them throws. */
  const NEW = ["cap", "join", "dashArr"];
  const lists = {
    "the blend's style copy": listOf("if (style[k] !== undefined) s[k] = style[k];", "before"),
    "the boolean rebuild": listOf("if (base[k] !== undefined) ns[k] = base[k];", "before"),
    "knStyleOf (knife and eraser)": listOf("function knStyleOf(s){", "after"),
    "the format painter": listOf("painter = {}; for (const k of keys)", "before"),
  };
  for (const [name, list] of Object.entries(lists)){
    a(list, `${name}: could not be found in this build`);
    /* EXISTENCE: the list has to be the real one, or "it contains cap" is a
       claim about whatever text happened to match. */
    a(list.includes("dash") && list.includes("strokeW"), `${name}: lifted ${list.length} keys and they are not appearance keys — [${list.slice(0, 6).join(", ")}]`);
    for (const k of NEW) a(list.includes(k), `${name} does not carry "${k}"`);
  }
});

/* ---------------- the panel ---------------- */

t("the border section offers cap, join and a custom pattern", () => {
  a(/data-p="cap"/.test(pro), "no cap control in the format panel");
  a(/data-p="join"/.test(pro), "no join control in the format panel");
  a(/data-p="dashArr"/.test(pro), "no field for a custom dash pattern");
  /* The Style dropdown has to offer the option that REVEALS the field, or the
     field is unreachable however well the parser behind it works. Read out of
     the dropdown's own option list — a bare `pro.includes('"custom"')` is true
     of a file that says "custom" anywhere at all, and it survived its own
     sabotage on exactly that. */
  const sel = [...pro.matchAll(/data-p="dash">\$\{\[([^\]]*)\]/g)];
  a(sel.length > 0, "the Style dropdown could not be found");
  for (const m of sel){
    const opts = m[1].split(",").map(x => x.trim().replace(/["']/g, ""));
    a(opts.includes("solid") && opts.includes("dashed"),
      `lifted something that is not the Style options: [${opts.join(", ")}]`);
    a(opts.includes("custom"), `a Style dropdown offers [${opts.join(", ")}] and cannot reach the Pattern field`);
  }
});

t("the cap and join options offered are exactly the ones SVG accepts", () => {
  /* Derived from the same constants the renderer validates against, so the
     panel and the fallback cannot drift apart. */
  const caps = /const STROKE_CAPS\s*=\s*\[([^\]]*)\]/.exec(pro);
  const joins = /const STROKE_JOINS\s*=\s*\[([^\]]*)\]/.exec(pro);
  a(caps && joins, "STROKE_CAPS / STROKE_JOINS are not in this build");
  const c = caps[1].split(",").map(x => x.trim().replace(/["']/g, "")).filter(Boolean);
  const j = joins[1].split(",").map(x => x.trim().replace(/["']/g, "")).filter(Boolean);
  a(c.length === 3 && c.every(v => ["butt", "round", "square"].includes(v)), `caps are [${c.join(", ")}]`);
  a(j.length === 3 && j.every(v => ["miter", "round", "bevel"].includes(v)), `joins are [${j.join(", ")}]`);
});

t("choosing custom or miter rebuilds the panel that reveals their fields", () => {
  /* The Pattern field only exists while `s.dash === "custom"`, and the miter
     limit only while `s.join === "miter"`. Without a rebuild on those two
     keys the control you just asked for does not appear until something else
     happens to redraw the panel — which reads as the option doing nothing.
     `corner` already had this and is the model. */
  const i = pro.indexOf('const num = ["strokeW","radius"');
  a(i > 0, "the data-p input handler could not be found");
  const body = pro.slice(i, i + 2600).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
  const m = /if \(k === "dash" \|\| k === "join"\)\{([^}]*)\}/.exec(body);
  a(m, "nothing rebuilds the panel when the dash style or the join changes");
  a(/renderFormat\(\)/.test(m[1]), `the branch does not rebuild the panel: ${m[1].trim()}`);
  /* EXISTENCE: `corner` must still do it too, or the anchor above has drifted
     onto something that is not the input handler. */
  a(/if \(k === "corner"\)\{/.test(body), "the corner rebuild is missing, so this window is not the input handler");
});

t("the miter limit is written as a number, not as the field's text", () => {
  const i = pro.indexOf('const num = ["strokeW","radius"');
  const line = pro.slice(i, pro.indexOf("\n", i));
  a(/"miter"/.test(line), `miter is not in the numeric coercion list: ${line.trim()}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

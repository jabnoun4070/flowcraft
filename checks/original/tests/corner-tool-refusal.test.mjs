/* "Drag the diamonds" on a shape that has none — N+65.
 *
 * REPORTED FROM A BROWSER: the corner tool says "drag the diamonds" and there
 * are no diamonds.
 *
 * MEASURED FIRST, and the diagnosis in the report was one step short. The
 * guard reads `one.type === "path" && !shapeHasCorners(one)`, so it only ever
 * looks at PATHS. A `line` is type "line", so it never enters that branch at
 * all: it clears `if (!one)`, flips the flag and announces diamonds, while
 * `cornerWidgetMarkup` returns "" on its first line. Ran the real markup
 * builder over a table of shapes on the build as shipped:
 *
 *      line ................ widgets 0
 *      ellipse ............. widgets 0
 *      text / image ........ widgets 0
 *      path, 2 anchors ..... widgets 0
 *      path, all curves .... widgets 0
 *      rect ................ widgets 4
 *      star ................ widgets 10
 *      path, 3 straight .... widgets 3
 *
 * So it is not one case short of the fix — it is every primitive outside
 * CORNERABLE_TYPES, plus every shape a path-shaped guard cannot see.
 *
 * THE INVARIANT THIS FILE PINS: the toast and the markup cannot disagree. The
 * promise of diamonds is made if and only if the builder emits at least one.
 * Both sides are the REAL functions here — the markup is not stubbed, because
 * a stub is exactly what would let the two drift apart again (rule 8).
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   behaviour ...... the agreement sweep, the line, the ellipse, the picture,
 *                    the two-anchor path, and the wording of the refusal
 *   does not exist .. cornerWidgetSlots and cornerRefusal
 *   green guards ... shapes that DO have corners still turn the tool on, the
 *                    multi-selection refusal still names the way in, and an
 *                    already-rounded path is still recovered by unbaking
 *
 * No async tests, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
/* The rounded-path guard at the bottom needs a fixture built by Pro's OWN
   pipeline — rdp, then fitHandles — because a hand-written ring with null
   handles keeps every anchor straight-straight and never reaches the branch
   being guarded. That is measured, not assumed: the first attempt had 44
   widgets. */
const winB = {};
new Function("window", readFileSync(new URL(process.env.FC_BOOL || "../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);
const FCBool = winB.FCBool;

/* Brace-matched lift — the STRUCTURAL landmark, never a character count. */
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const grabAssigned = head => {
  const i = pro.indexOf(head);
  if (i < 0) throw new Error(`${head} not found`);
  const s = pro.indexOf("{", i);
  let d = 0, j = s;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(s, j + 1);
};
const constOf = name => {
  const m = pro.match(new RegExp(`const ${name} = ([^;]+);`));
  if (!m) throw new Error(`${name} not found`);
  return `const ${name} = ${m[1]};`;
};
const cornerableTypes = () => {
  const m = pro.match(/const CORNERABLE_TYPES = \[([\s\S]*?)\];/);
  if (!m) throw new Error("CORNERABLE_TYPES not found");
  return m[1].split(",").map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
};

const DEPS = ["soleEditTarget", "shapeHasCorners", "cornerSubs", "pathCornerSub", "pathCornerOK",
  "cornerTangents", "cornersAt", "cornersEnsure", "cornerFocusSub", "cornerFocusList",
  "cornerPointsOf", "cornerStateOf", "cornerWidgetPos", "cornerSelHas", "cornerSelKey",
  "cornerWidgetMarkup", "shapePath", "nonPathType",
  "unbakeCornerRuns", "pathCornerRuns", "cornerRunApex", "cornerRunFrame", "mergeStraddledCorners",
  /* New in N+65. Absent from the previous build, so the two tests that call
     them directly fail as "does not exist yet" rather than as behaviour. */
  "cornerWidgetSlots", "cornerRefusal"];

/* A page just real enough to run the toggle. Nothing the assertions measure is
   stubbed: `cornerWidgetMarkup` and everything under it is the page's own. */
function page(shapes, selIds){
  const log = { toasts: [], rendered: 0, history: 0 };
  const sc = {};
  Object.assign(sc, {
    state: { shapes: shapes.slice(), conns: [], nextId: 100 },
    sel: new Set(selIds),
    pathEditId: null, cornerToolOn: false,
    cornerSel: { id: null, keys: new Set() },
    byId: id => sc.state.shapes.find(s => s.id === id),
    toast: m => log.toasts.push(String(m)),
    renderAll(){ log.rendered++; },
    renderOverlay(){ log.rendered++; },
    pushHistory(){ log.history++; },
    cornerSelClear(){ sc.cornerSel = { id: null, keys: new Set() }; },
    document: { getElementById: () => ({ classList: { add(){}, remove(){}, toggle(){} } }) },
    window: {},
  });
  sc.window.toast = sc.toast;
  const src = `${DEPS.map(grab).join("\n")}
    ${constOf("CORNER_RUN_MIN_SEG")} ${constOf("CORNER_RUN_MIN_TURN")}
    const CORNERABLE_TYPES = ${JSON.stringify(cornerableTypes())};
    const cornerToolToggle = () => ${grabAssigned("window.cornerToolToggle = () =>")};`;
  const api = new Function("sc", `with(sc){ ${src}
    return { cornerToolToggle, cornerWidgetMarkup, shapeHasCorners, cornerWidgetSlots, cornerRefusal,
             mergeStraddledCorners }; }`)(sc);
  return { api, sc, log };
}

const widgetCount = (api, sh) => (api.cornerWidgetMarkup(sh, 1).match(/class="corner-widget"/g) || []).length;

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
const C = (x, y, hi, ho) => ({ x, y, hi, ho, sm: true });
const base = (t, extra) => Object.assign(
  { id: 1, type: t, x: 0, y: 0, w: 120, h: 80, rot: 0, fill: "#fff", stroke: "#000", strokeW: 2 },
  extra || {});

/* The fixture VARIES the thing under test: the table spans a primitive with
   corners, a primitive without, an object with no outline at all, and paths at
   every anchor count and curvature the guard can meet. A single rect — the
   shape everything is tested on — is exactly the fixture that cannot see this
   fault (rule 18). */
const TABLE = [
  ["line",                base("line")],
  ["ellipse",             base("ellipse")],
  ["text",                base("text", { text: "hi" })],
  ["image",               base("image", { src: "x" })],
  ["path, 2 anchors",     base("path", { subpaths: [{ closed: false, pts: [P(0,0), P(1,1)] }] })],
  ["path, all curves",    base("path", { subpaths: [{ closed: true, pts: [
      C(0,.5,{x:0,y:-.2},{x:0,y:.2}), C(.5,0,{x:-.2,y:0},{x:.2,y:0}),
      C(1,.5,{x:0,y:-.2},{x:0,y:.2}), C(.5,1,{x:.2,y:0},{x:-.2,y:0}) ] }] })],
  /* Two contours, neither roundable, and DIFFERENT anchor counts — the fixture
     that separates "largest contour" from "smallest" when the refusal is
     worded. A single-subpath table cannot tell those apart. */
  ["path, 2 contours, none roundable", base("path", { subpaths: [
      { closed: false, pts: [P(0,0), P(.4,.4)] },
      { closed: true, pts: [
        C(.5,.6,{x:0,y:-.1},{x:0,y:.1}), C(.75,.5,{x:-.1,y:0},{x:.1,y:0}),
        C(1,.6,{x:0,y:-.1},{x:0,y:.1}), C(.75,.7,{x:.1,y:0},{x:-.1,y:0}) ] }] })],
  ["rect",                base("rect")],
  ["star",                base("star")],
  ["path, 3 straight",    base("path", { subpaths: [{ closed: true, pts: [P(0,0), P(1,0), P(.5,1)] }] })],
  /* MIXED — three sharp anchors and two smooth ones on ONE contour. Without
     this the per-anchor `pathCornerOK` filter cannot be seen at all: on an
     all-sharp or all-smooth contour `cornerSubs` has already decided, so
     deleting the inner filter changes nothing and its sabotage survives. */
  ["path, mixed anchors",  base("path", { subpaths: [{ closed: true, pts: [
      P(0,0), P(1,0),
      C(1,.5,{x:0,y:-.2},{x:0,y:.2}),
      P(1,1), P(0,1),
      C(0,.5,{x:0,y:.2},{x:0,y:-.2}) ] }] })],
  /* TWO contours that are BOTH roundable — without it, a slot list that stops
     after the first contour draws the same number as one that does not. */
  ["path, 2 contours",    base("path", { subpaths: [
      { closed: true, pts: [P(0,0), P(.4,0), P(.2,.4)] },
      { closed: true, pts: [P(.6,.6), P(1,.6), P(.8,1)] }] })],
];

const PROMISE = /drag the diamonds/i;

/* ---- CONTROL: the table really does split, or the sweep below measures
        nothing. Its polarity is stated: the first six have NO widgets and the
        last three have some. Run against the build as shipped this is the
        measurement quoted at the top of the file. */
t("CONTROL: the fixture table has shapes on both sides of the line", () => {
  const { api } = page([], []);
  const got = TABLE.map(([n, s]) => [n, widgetCount(api, s)]);
  const none = got.filter(([, c]) => c === 0).map(([n]) => n);
  const some = got.filter(([, c]) => c > 0).map(([n]) => n);
  a(none.length >= 6 && some.length >= 3,
    `the table does not separate: ${got.map(([n, c]) => n + "=" + c).join(", ")}`);
  a(some.join("|") === "rect|star|path, 3 straight|path, mixed anchors|path, 2 contours",
    `the shapes WITH widgets are not the ones expected: ${some.join(", ")}`);
  /* Named counts, not just "more than nothing": these are what the per-anchor
     filter and the per-contour loop each change when they are broken. */
  const by = Object.fromEntries(got);
  a(by["path, mixed anchors"] === 4,
    `the mixed contour should offer its four sharp anchors, got ${by["path, mixed anchors"]}`);
  a(by["path, 2 contours"] === 6,
    `two roundable triangles should offer six diamonds, got ${by["path, 2 contours"]}`);
});

/* ---- RED, behaviour: the promise and the markup must agree --------------- */
t("the tool never promises diamonds it will not draw, on any shape in the table", () => {
  const wrong = [];
  for (const [name, sh] of TABLE){
    const { api, sc, log } = page([sh], [sh.id]);
    const n = widgetCount(api, sh);
    api.cornerToolToggle();
    const said = log.toasts.join(" ");
    if (PROMISE.test(said) !== (n > 0))
      wrong.push(`${name}: ${n} widgets but said "${said}"`);
    if (n === 0 && sc.cornerToolOn)
      wrong.push(`${name}: the tool turned itself on with nothing to drag`);
  }
  a(!wrong.length, wrong.join("; "));
});

t("a LINE — the reported shape — is refused instead of promised diamonds", () => {
  const sh = base("line");
  const { api, sc, log } = page([sh], [1]);
  a(widgetCount(api, sh) === 0, "the fixture grew widgets, so this measures nothing");
  api.cornerToolToggle();
  a(sc.cornerToolOn === false, "the corner tool turned on for a line");
  a(log.toasts.length === 1, `expected one explanation, got ${log.toasts.length}`);
  a(!PROMISE.test(log.toasts[0]), `it promised diamonds: "${log.toasts[0]}"`);
});

t("an ELLIPSE and a PICTURE are refused too — the fault was never about paths", () => {
  for (const type of ["ellipse", "image", "text"]){
    const sh = base(type, { text: "hi", src: "x" });
    const { api, sc, log } = page([sh], [1]);
    a(widgetCount(api, sh) === 0, `${type} grew widgets`);
    api.cornerToolToggle();
    a(sc.cornerToolOn === false, `the corner tool turned on for a ${type}`);
    a(!PROMISE.test(log.toasts.join(" ")), `${type} was promised diamonds: "${log.toasts.join(" ")}"`);
  }
});

t("a two-anchor PATH is refused — it has no interior anchor to round", () => {
  const sh = base("path", { subpaths: [{ closed: false, pts: [P(0,0), P(1,1)] }] });
  const { api, sc, log } = page([sh], [1]);
  api.cornerToolToggle();
  a(sc.cornerToolOn === false, "the corner tool turned on for a two-point path");
  a(!PROMISE.test(log.toasts.join(" ")), `it promised diamonds: "${log.toasts.join(" ")}"`);
});

/* ---- RED, behaviour: the refusal has to say what the shape NEEDS --------- */
t("the refusal names what a corner needs, and does not just say no", () => {
  const bad = [];
  for (const [name, sh] of TABLE){
    const { api, log } = page([sh], [sh.id]);
    if (widgetCount(api, sh) > 0) continue;
    api.cornerToolToggle();
    const said = log.toasts.join(" ");
    /* Every refusal has to name the requirement — two straight edges meeting —
       or point at the tool that does work on this shape. "Nothing to round"
       alone is the accurate refusal rule 62 says is worth nothing. */
    if (!/straight/i.test(said) && !/outline to round|no outline/i.test(said))
      bad.push(`${name}: "${said}"`);
  }
  a(!bad.length, `refusals that name nothing: ${bad.join("; ")}`);
});

t("a line is told it needs another point; a curve is told it curves", () => {
  const say = sh => { const { api, log } = page([sh], [sh.id]); api.cornerToolToggle(); return log.toasts.join(" "); };
  const lineSaid = say(base("line"));
  const curveSaid = say(TABLE.find(([n]) => n === "path, all curves")[1]);
  a(/third point|another point|two points/i.test(lineSaid),
    `a line was not told what it is missing: "${lineSaid}"`);
  a(/curve/i.test(curveSaid), `an all-curve outline was not told why: "${curveSaid}"`);
  a(lineSaid !== curveSaid, "both refusals are the same sentence, so neither names its own cause");

  /* A path whose LARGEST contour has four anchors is a curvature case, even
     though it also carries a two-point stub. Reading the smallest instead
     tells the user to add a point they already have. */
  const twoSaid = say(TABLE.find(([n]) => n === "path, 2 contours, none roundable")[1]);
  a(/curve/i.test(twoSaid) && !/third point/i.test(twoSaid),
    `a 4-anchor contour was told to add a point: "${twoSaid}"`);
});

t("an object with no outline is not told its outline curves", () => {
  /* text, images and the rest have no outline at all, so every sentence about
     curvature or about adding a point is false of them. This is the assertion
     the first version of this file was missing: "names a requirement" was
     satisfied by the curvature sentence, so removing the no-outline branch
     survived its own sabotage. */
  for (const type of ["text", "image"]){
    const sh = base(type, { text: "hi", src: "x" });
    const { api, log } = page([sh], [1]);
    api.cornerToolToggle();
    const said = log.toasts.join(" ");
    a(!/curve/i.test(said) && !/third point/i.test(said),
      `a ${type} was told about its outline: "${said}"`);
    a(/no outline|needs a shape or a path/i.test(said), `a ${type} was told: "${said}"`);
  }
});

/* ---- RED, "does not exist yet" ------------------------------------------ */
t("the promise and the markup are decided by ONE list, not two copies of the rule", () => {
  /* Rule 61 — a second implementation of the same rule diverges, and that is
     precisely how the reported bug happened: the toggle held a path-shaped
     copy of "has corners" while the markup held the real one. */
  const { api } = page([], []);
  for (const [name, sh] of TABLE)
    a(api.cornerWidgetSlots(sh).length === widgetCount(api, sh),
      `${name}: the slot list says ${api.cornerWidgetSlots(sh).length} and the markup drew ${widgetCount(api, sh)}`);
});

t("cornerRefusal answers for every shape that has no widgets, and for nothing else", () => {
  const { api } = page([], []);
  for (const [name, sh] of TABLE){
    if (api.cornerWidgetSlots(sh).length) continue;
    const msg = api.cornerRefusal(sh);
    a(typeof msg === "string" && msg.length > 20, `${name}: got "${msg}"`);
    a(!PROMISE.test(msg), `${name}: the refusal promises diamonds`);
  }
});

/* ---- GREEN guards: pass before and after -------------------------------- */
t("GUARD: a shape that DOES have corners still turns the tool on and says so", () => {
  for (const name of ["rect", "star", "path, 3 straight", "path, mixed anchors", "path, 2 contours"]){
    const sh = TABLE.find(([n]) => n === name)[1];
    const { api, sc, log } = page([sh], [sh.id]);
    a(widgetCount(api, sh) > 0, `${name} has no widgets, so this guard measures nothing`);
    api.cornerToolToggle();
    a(sc.cornerToolOn === true, `${name} did not turn the corner tool on`);
    a(PROMISE.test(log.toasts.join(" ")), `${name} did not say what to drag: "${log.toasts.join(" ")}"`);
  }
});

t("GUARD: a second press still turns it off", () => {
  const sh = TABLE.find(([n]) => n === "rect")[1];
  const { api, sc } = page([sh], [1]);
  api.cornerToolToggle();
  a(sc.cornerToolOn === true, "first press did not turn it on");
  api.cornerToolToggle();
  a(sc.cornerToolOn === false, "second press did not turn it off");
});

t("GUARD: a multi-selection still names the way in, and still does not turn on", () => {
  const s1 = base("rect"), s2 = { ...base("rect"), id: 2 };
  const { api, sc, log } = page([s1, s2], [1, 2]);
  api.cornerToolToggle();
  a(sc.cornerToolOn === false, "the corner tool turned on for a 2-shape selection");
  const said = log.toasts.join(" ");
  a(!PROMISE.test(said), `it promised diamonds: "${said}"`);
  a(/Ctrl|⌘/.test(said), `it should name the way in; said: "${said}"`);
});

t("GUARD: an empty selection still says to select something", () => {
  const { api, sc, log } = page([], []);
  api.cornerToolToggle();
  a(sc.cornerToolOn === false, "the corner tool turned on with nothing selected");
  a(log.toasts.length === 1 && /select/i.test(log.toasts[0]), `said: "${log.toasts.join(" ")}"`);
});

t("GUARD: an already-ROUNDED path is still recovered by unbaking, not refused", () => {
  /* A path whose corners have been baked into arcs has no straight-straight
     anchor either, so it reaches the same branch as a line — and must NOT be
     refused. This is the N+50 behaviour, guarded here because the fix widens
     exactly the guard that protects it.

     FIRST FIXTURE WAS WRONG and said so: a hand-built rounded rectangle with
     three points per corner kept its straight-straight anchors, so it already
     had 12 widgets and never entered the branch at all — the guard reported
     "it announced corners but the markup still draws 12", which is the fixture
     failing to vary the thing under test (rule 18). This is the arc sampling
     `path-corner-unbake.test.mjs` uses, which is measured there to look
     cornerless. */
  const W = 400, H = 260, r = 24, per = 10;
  const raw = [];
  const arc = (cx, cy, a0, a1) => {
    for (let i = 0; i <= per; i++){
      const ang = a0 + (a1 - a0) * (i / per);
      raw.push([cx + r*Math.cos(ang), cy + r*Math.sin(ang)]);
    }
  };
  arc(W-r, r, -Math.PI/2, 0); arc(W-r, H-r, 0, Math.PI/2);
  arc(r, H-r, Math.PI/2, Math.PI); arc(r, r, Math.PI, Math.PI*1.5);
  const boot = page([], []);
  const simp = boot.api.mergeStraddledCorners(FCBool.rdp(raw.concat([raw[0]]), 0.35).slice(0, -1), true);
  const fitted = FCBool.fitHandles(simp, { cornerDeg: 32 });
  const round = base("path", { w: W, h: H, subpaths: [{ closed: true, pts: fitted.map(q => ({
    x: q.x/W, y: q.y/H, sm: q.sm || false,
    hi: q.hi ? { x:q.hi.x/W, y:q.hi.y/H } : null,
    ho: q.ho ? { x:q.ho.x/W, y:q.ho.y/H } : null })) }] });

  const { api, sc, log } = page([round], [1]);
  a(widgetCount(api, round) === 0,
    "the fixture already has widgets, so it never reaches the branch this guards");
  api.cornerToolToggle();
  const said = log.toasts.join(" ");
  const after = widgetCount(api, sc.state.shapes[0]);
  a(after > 0, `an already-rounded path was refused instead of unbaked: "${said}"`);
  a(/editable now/i.test(said) || PROMISE.test(said), `it went quiet or refused: "${said}"`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

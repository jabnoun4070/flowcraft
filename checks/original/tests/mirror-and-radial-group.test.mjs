/* Two reports from the browser session:

   1. "I selected a shape and pressed Shift+H and nothing happened."
      Two separate causes, and only one of them is a bug.

      The bug: the mirror branch is guarded by `sel.size`, and the bare-letter
      tool shortcuts below it were guarded only by `!meta`. So with nothing
      selected, Shift+H fell past the mirror and switched on the HAND TOOL —
      which looks exactly like nothing happening. Shift+V did the same against
      the select tool, Shift+K against the knife. A shifted key must never mean
      the unshifted shortcut.

      The non-bug: mirroring is a transform, so on a shape already symmetric
      about that axis the result is pixel-identical. That isn't fixable, but it
      is sayable, so the toast now says it.

   2. Radial repeat grouped its ring unconditionally. It's an option now, like
      Blend's.

   Both are branch/flag behaviour, which is the category this repo has been
   burned by, so these run the real handler and the real function rather than
   asserting on source text. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* ---------- the keydown chain ---------- */

function keyHandler(opts) {
  const o = opts || {};
  const head = 'window.addEventListener("keydown", ';
  const start = pro.indexOf(head + "e => {");
  a(start > 0, "couldn't find the keydown handler");
  let arrow = null;
  for (let i = pro.indexOf("\n});", start); i > 0; i = pro.indexOf("\n});", i + 1)) {
    const cand = pro.slice(start + head.length, i + 2);
    try { new Function(`return (${cand});`); arrow = cand; break; } catch { /* keep looking */ }
  }
  a(arrow, "couldn't lift the keydown handler");
  const calls = [];
  const vars = Object.create(null);
  Object.assign(vars, { Math, Object, Array, JSON, Number, String, Boolean, Set, Map, Date, isNaN });
  const scope = new Proxy(vars, {
    has: () => true,
    get: (obj, k) => {
      if (k === Symbol.unscopables) return undefined;
      if (k in obj) return obj[k];
      return (...args) => { calls.push({ name: String(k), args }); };
    },
    set: (obj, k, v) => { obj[k] = v; return true; },
  });
  const shapes = o.shapes || [{ id: 7, type: "rect", x: 0, y: 0, w: 10, h: 10 }];
  vars.sel = new Set(o.sel === undefined ? [7] : o.sel);
  vars.byId = id => shapes.find(s => s.id === id) || null;
  vars.state = { shapes, conns: [] };
  vars.editorActive = null; vars.pathEditId = null; vars.spaceDown = false;
  vars.sbMode = false; vars.knifeMode = false; vars.handMode = false;
  vars.helpEl = { style: { display: "none" } };
  vars.undoStack = [];
  vars.$ = () => ({ classList: { contains: () => false }, style: { display: "none" } });
  vars.svg = { style: {} };
  // The real mirror, so the geometry — including the rot negation — is exercised
  // rather than stubbed away by the Proxy.
  vars.flipSelection = new Function(grab("flipSelection") + "; return flipSelection;")();
  // The real symmetry test, so the toast wording is exercised for real.
  vars.flipIsInvisible = new Function("toEditablePath", grab("flipIsInvisible") + "; return flipIsInvisible;")(
    s => (s.type === "rect"
      ? { subpaths: [{ pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }] }
      : s.type === "triangle"
        ? { subpaths: [{ pts: [{ x: 0.5, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }] }
        : s.type === "arrowRight"
          ? { subpaths: [{ pts: [{ x: 0, y: 0.3 }, { x: 0.6, y: 0.3 }, { x: 0.6, y: 0 }, { x: 1, y: 0.5 }, { x: 0.6, y: 1 }, { x: 0.6, y: 0.7 }, { x: 0, y: 0.7 }] }] }
          : null));
  const fn = new Function("scope", `with(scope){ return (${arrow}); }`)(scope);
  const fire = init => {
    const e = {
      key: "", code: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false,
      target: { tagName: "BODY", closest: () => null }, preventDefault() {}, ...init,
    };
    fn(e);
    return e;
  };
  return { fire, calls, shapes, vars, fired: () => calls.map(c => c.name),
           toasts: () => calls.filter(c => c.name === "toast").map(c => String(c.args[0])) };
}

t("Shift+H mirrors the selected shape", () => {
  const k = keyHandler();
  k.fire({ key: "H", code: "KeyH", shiftKey: true });
  a(k.shapes[0].flipH === true, "the shape wasn't mirrored");
  a(!k.fired().includes("setHandMode"), "it switched on the hand tool as well");
});

t("Shift+H with NOTHING selected no longer switches on the hand tool", () => {
  // THE BUG. The mirror branch needs a selection; the hand-tool branch below it
  // was guarded only by !meta, so this is where Shift+H used to land.
  const k = keyHandler({ sel: [] });
  k.fire({ key: "H", code: "KeyH", shiftKey: true });
  a(!k.fired().includes("setHandMode"),
    "Shift+H with an empty selection still toggles the hand tool — that IS the 'nothing happened'");
});

t("Shift+V doesn't fall through to the select tool, and Shift+K not to the knife", () => {
  const kv = keyHandler({ sel: [] });
  kv.fire({ key: "V", code: "KeyV", shiftKey: true });
  a(!kv.fired().includes("setKnifeMode") && !kv.fired().includes("setHandMode"),
    "Shift+V still reaches the select-tool branch");
  const kk = keyHandler({ sel: [] });
  kk.fire({ key: "K", code: "KeyK", shiftKey: true });
  a(!kk.fired().includes("setKnifeMode"), "Shift+K still toggles the knife");
});

t("plain h, k and v still work — the guard mustn't kill the tool shortcuts", () => {
  const h = keyHandler(); h.fire({ key: "h", code: "KeyH" });
  a(h.fired().includes("setHandMode"), "plain h stopped toggling the hand tool");
  const kk = keyHandler(); kk.fire({ key: "k", code: "KeyK" });
  a(kk.fired().includes("setKnifeMode"), "plain k stopped toggling the knife");
  const v = keyHandler(); v.fire({ key: "v", code: "KeyV" });
  a(v.fired().includes("setHandMode"), "plain v stopped resetting to the select tool");
});

t("mirroring twice puts the shape back", () => {
  const k = keyHandler();
  k.fire({ key: "H", code: "KeyH", shiftKey: true });
  k.fire({ key: "H", code: "KeyH", shiftKey: true });
  a(k.shapes[0].flipH === false, "the mirror doesn't toggle");
});

t("Shift+V sets flipV, not flipH", () => {
  const k = keyHandler();
  k.fire({ key: "V", code: "KeyV", shiftKey: true });
  a(k.shapes[0].flipV === true && !k.shapes[0].flipH, "the vertical mirror touched the wrong axis");
});

/* ---------- the toast says when the mirror can't be seen ---------- */

t("mirroring a symmetric shape says so instead of looking broken", () => {
  const k = keyHandler({ shapes: [{ id: 7, type: "rect", x: 0, y: 0, w: 10, h: 10 }] });
  k.fire({ key: "H", code: "KeyH", shiftKey: true });
  const msg = k.toasts().join(" ");
  a(/symmetric/i.test(msg), `a rect's mirror reported "${msg}" — it is pixel-identical and should say so`);
});

t("mirroring an asymmetric shape just reports the mirror", () => {
  const k = keyHandler({ shapes: [{ id: 7, type: "arrowRight", x: 0, y: 0, w: 10, h: 10 }] });
  k.fire({ key: "H", code: "KeyH", shiftKey: true });
  const msg = k.toasts().join(" ");
  a(/mirrored/i.test(msg) && !/symmetric/i.test(msg),
    `an arrow's mirror reported "${msg}" — that one really does move`);
});

t("a label makes the mirror visible even on a symmetric shape", () => {
  // The flip transform wraps the label too, so a rect with text mirrors into
  // backwards text — very visible.
  const k = keyHandler({ shapes: [{ id: 7, type: "rect", x: 0, y: 0, w: 10, h: 10, text: "Start" }] });
  k.fire({ key: "H", code: "KeyH", shiftKey: true });
  a(!/symmetric/i.test(k.toasts().join(" ")), "a labelled rect was called symmetric — its text mirrors");
});

t("symmetry is judged per axis, not per shape", () => {
  const fn = new Function("toEditablePath", grab("flipIsInvisible") + "; return flipIsInvisible;")(
    () => ({ subpaths: [{ pts: [{ x: 0.5, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }] }));
  const tri = { id: 1, type: "triangle" };
  a(fn(tri, true) === true, "a triangle IS symmetric about the vertical axis");
  a(fn(tri, false) === false, "a triangle is NOT symmetric about the horizontal axis");
});

t("a rotated shape is never called symmetric", () => {
  const fn = new Function("toEditablePath", grab("flipIsInvisible") + "; return flipIsInvisible;")(
    () => ({ subpaths: [{ pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }] }));
  a(fn({ id: 1, type: "rect", rot: 30 }, true) === false, "a rotated shape got the symmetric wording");
});

/* ---------- radial repeat grouping ---------- */

function radialApp() {
  const src = [
    grab("radialRepeat"), grab("radialPlacements"),
    // The pivot is now one of nine points on the selection box rather than
    // always its centre, so the sandbox needs the anchor helpers and the
    // rotation-aware bbox the real function calls.
    grab("shapeCorners"), grab("shapesBBox"), grab("radialAnchorPoint"), grab("radialPivot"), grab("pL2W"),
    `const RADIAL_ANCHORS = { nw:[0,0], n:[0.5,0], ne:[1,0], w:[0,0.5],
                              center:[0.5,0.5], e:[1,0.5], sw:[0,1], s:[0.5,1], se:[1,1] };`,
    "let radialOpts = { count:4, sweep:360, px:0, py:0, spin:true, scale:1, fade:1, group:true, anchor:'center' };",
    "let sel = new Set(), selConn = null, history = 0;",
    grab("groupNames"),
    /* NOT seeded with `groupNames:{}`. That seed is what hid a real defect for a
       whole wave: four harnesses supplied the map the app never creates, so two
       generators guarding on its existence silently named nothing while every
       test passed. This is the state shape the page really starts with. */
    "let state = { shapes: [], conns: [], nextId: 100 };",
    "function byId(id){ return state.shapes.find(s => s.id === id); }",
    "function pushHistory(){ history++; }",
    "function renderAll(){}",
    "function toast(){}",
    "return { radialRepeat, radialAnchorPoint, radialPivot, shapesBBox,",
    "         get state(){ return state; }, get sel(){ return sel; },",
    "         get history(){ return history; }, radialOpts };",
  ].join("\n");
  return new Function(src)();
}
const mkShape = id => ({ id, type: "rect", x: 100, y: 100, w: 40, h: 40, rot: 0, opacity: 1 });

t("grouped is still the default — the ring behaves as one object", () => {
  const app = radialApp();
  const s = mkShape(1); app.state.shapes.push(s);
  // `count` is the TOTAL number of shapes in the ring, source included, so
  // count:4 adds 3 copies. radialPlacements loops i=1..n-1 for that reason.
  a(app.radialRepeat([s]) === 3, "count:4 should add 3 copies to the source");
  const grps = new Set(app.state.shapes.map(x => x.grp));
  a(grps.size === 1 && [...grps][0] != null, `copies landed in ${grps.size} groups, expected 1`);
  a(s.grp != null, "the source wasn't taken into the group");
});

t("ungrouped gives every copy its own layer", () => {
  const app = radialApp();
  const s = mkShape(1); app.state.shapes.push(s);
  app.radialRepeat([s], { group: false });
  a(app.state.shapes.length === 4, `expected 4 shapes, got ${app.state.shapes.length}`);
  a(app.state.shapes.every(x => !("grp" in x)),
    "a copy is still carrying a group — ungrouped has to mean ungrouped");
});

t("ungrouped copies don't inherit the source's old group", () => {
  // The copy is a deep clone, so it arrives carrying the source's group. The
  // key must be REMOVED, not set to null: at up to 72 copies a dead
  // "grp": null on each one is document weight for nothing.
  const app = radialApp();
  const s = mkShape(1); s.grp = "preexisting"; app.state.shapes.push(s);
  app.radialRepeat([s], { group: false });
  const copies = app.state.shapes.filter(x => x.radialOf != null);
  a(copies.length === 3, `expected 3 copies, got ${copies.length}`);
  a(copies.every(x => !("grp" in x)),
    "an ungrouped copy still carries a grp key — removed, not nulled");
  a(s.grp === "preexisting", "the user's own group on the source was destroyed");
});

t("toggling grouping off on a REBUILD cleans up the group it made", () => {
  const app = radialApp();
  const s = mkShape(1); app.state.shapes.push(s);
  app.radialRepeat([s]);                                    // grouped
  const madeGid = s.grp;
  a(madeGid != null, "primed wrong");
  app.radialRepeat([s], { group: false });                  // and off again
  a(s.grp == null, `the source kept the stale group ${s.grp} from the grouped run`);
  a(app.state.shapes.every(x => x.grp == null), "a copy kept the old group");
});

t("a rebuild still rebuilds, grouped or not", () => {
  const app = radialApp();
  const s = mkShape(1); app.state.shapes.push(s);
  app.radialRepeat([s], { count: 4, group: false });
  app.radialRepeat([s], { count: 8, group: false });
  a(app.state.shapes.length === 8, `count:8 should leave 8 shapes in all, got ${app.state.shapes.length}`);
});

t("the panel offers the choice, wired to the same generic handler as the rest", () => {
  a(/<input type="checkbox" data-rad="group"/.test(pro), "no grouping checkbox in the radial panel");
  a(/group:true/.test(pro.slice(pro.indexOf("RADIAL_DEFAULTS"), pro.indexOf("RADIAL_DEFAULTS") + 200)),
    "RADIAL_DEFAULTS doesn't carry a group default, so Reset wouldn't restore it");
});


/* ---------- the mirror is a WORLD mirror, at any rotation ---------- */

const flipSelection = new Function(grab("flipSelection") + "; return flipSelection;")();

/* Replay shapeMarkup's transform string on a point:
   translate(x,y) rotate(rot, w/2, h/2) [translate(w|0, h|0) scale(-1|1, -1|1)]
   The flip sits AFTER the rotate, which is the whole reason the bug existed. */
function place(pt, s){
  let x = pt[0], y = pt[1];
  if (s.flipH) x = s.w - x;
  if (s.flipV) y = s.h - y;
  const cx = s.w/2, cy = s.h/2, a = (s.rot || 0) * Math.PI / 180;
  const dx = x - cx, dy = y - cy;
  return [ s.x + cx + dx*Math.cos(a) - dy*Math.sin(a),
           s.y + cy + dx*Math.sin(a) + dy*Math.cos(a) ];
}
/* What a mirror MEANS: place the unflipped shape, then reflect it in world
   space about the vertical (or horizontal) line through its centre. */
function trueMirror(pt, s, horiz){
  const q = place(pt, { ...s, flipH:false, flipV:false });
  const wcx = s.x + s.w/2, wcy = s.y + s.h/2;
  return horiz ? [2*wcx - q[0], q[1]] : [q[0], 2*wcy - q[1]];
}
// An asymmetric set of marks, so a wrong mirror can't hide behind symmetry.
const MARKS = [[0,0],[1,0],[1,1],[0,1],[0.2,0.15],[0.85,0.4],[0.35,0.9]];

t("mirroring a ROTATED shape reflects it about the screen axis, not its own", () => {
  /* THE BUG. The flip is applied after the rotate in the transform string, so it
     reflected in the shape's own pre-rotation frame — on a 30° shape that is a
     30°-tilted mirror axis, which moved an asymmetric shape up to 278px away
     from where a mirror should leave it on a 240x140 box.
     A reflection and a rotation about the same centre satisfy
     mirror . rotate(t) = rotate(-t) . mirror, so negating rot converts the
     local flip into an exact world mirror. */
  for (const rot of [0, 15, 30, 45, 90, 137, 180, 250, 359]){
    for (const axis of ["h", "v"]){
      const before = { x:100, y:60, w:240, h:140, rot };
      const s = { ...before };
      flipSelection([s], axis);
      let worst = 0;
      for (const m of MARKS){
        const pt = [m[0]*before.w, m[1]*before.h];
        const got = place(pt, s), want = trueMirror(pt, before, axis === "h");
        worst = Math.max(worst, Math.hypot(got[0]-want[0], got[1]-want[1]));
      }
      a(worst < 1e-9, `rot=${rot} ${axis}: off by ${worst.toFixed(1)}px from a true mirror`);
    }
  }
});

t("CONTROL: leave rot alone and a rotated shape misses the mirror badly", () => {
  // Without this the test above is a claim about unrotated shapes.
  let worst = 0;
  const before = { x:100, y:60, w:240, h:140, rot:30 };
  const s = { ...before, flipH:true };          // flag toggled, rot untouched
  for (const m of MARKS){
    const pt = [m[0]*before.w, m[1]*before.h];
    const got = place(pt, s), want = trueMirror(pt, before, true);
    worst = Math.max(worst, Math.hypot(got[0]-want[0], got[1]-want[1]));
  }
  a(worst > 100, `the un-negated flip was only ${worst.toFixed(1)}px out — the test can't see the bug`);
});

t("mirroring twice restores the rotation exactly", () => {
  for (const rot of [0, 30, 137, 250]){
    const s = { x:10, y:20, w:100, h:60, rot };
    flipSelection([s], "h"); flipSelection([s], "h");
    a(s.rot === rot, `rot came back as ${s.rot}, expected ${rot}`);
    a(!s.flipH, "the flag didn't toggle back");
  }
});

t("an unrotated shape doesn't move, and a rotated one doesn't either", () => {
  for (const rot of [0, 45, 200]){
    const s = { x:50, y:50, w:100, h:50, rot };
    flipSelection([s], "h");
    a(s.x === 50 && s.y === 50, `a single shape moved to ${s.x},${s.y} — a mirror is in place`);
  }
});

t("a multi-selection mirrors positions across the selection centre", () => {
  // Matches Poster's flipSel, which already did this. Mirroring each shape about
  // its own centre leaves them on the same side, which isn't a mirror.
  const A = { id:1, x:0, y:0, w:100, h:50 }, Bs = { id:2, x:200, y:0, w:100, h:50 };
  flipSelection([A, Bs], "h");
  a(A.x === 200 && Bs.x === 0, `positions not swapped: ${A.x}, ${Bs.x}`);
  a(A.flipH && Bs.flipH, "the shapes themselves weren't mirrored too");
});

t("a multi-selection mirror is its own inverse", () => {
  const A = { id:1, x:0, y:0, w:100, h:50, rot:30 }, Bs = { id:2, x:200, y:40, w:80, h:60, rot:-70 };
  flipSelection([A, Bs], "v"); flipSelection([A, Bs], "v");
  a(A.x === 0 && A.y === 0 && A.rot === 30, `A came back as ${A.x},${A.y} rot ${A.rot}`);
  a(Bs.x === 200 && Bs.y === 40 && Bs.rot === -70, `B came back as ${Bs.x},${Bs.y} rot ${Bs.rot}`);
});

t("a locked shape is left out", () => {
  const A = { id:1, x:0, y:0, w:100, h:50 }, L = { id:2, x:200, y:0, w:100, h:50, locked:true };
  flipSelection([A, L], "h");
  a(!L.flipH && L.x === 200, "a locked shape was mirrored");
});

t("all three entry points go through the one function", () => {
  // Shift+H, the panel buttons and window.fcFlipSel used to each mutate the
  // flags inline, which is how one of them could be fixed and the others not.
  const kb = pro.slice(pro.indexOf('"hv".includes(e.key.toLowerCase())'));
  a(/flipSelection\(shapes, horiz \? "h" : "v"\)/.test(kb.slice(0, 600)), "the keyboard path doesn't use it");
  a(/flipSelection\(shapes, b\.dataset\.flip\)/.test(pro), "the panel buttons don't use it");
  a(/flipSelection\(\[\.\.\.sel\]\.map\(byId\), axis\)/.test(pro), "window.fcFlipSel doesn't use it");
  a(!/sh\[ax\] = !sh\[ax\]/.test(pro), "a call site is still toggling the flag inline");
});

t("Poster's single-layer path negates rot too", () => {
  // It already did this for multi-layer selections and skipped it for one, so a
  // single rotated layer mirrored about its own tilted axis.
  const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
  const i = poster.indexOf("function flipSel(");
  const single = poster.slice(i, poster.indexOf("const b = selBounds", i));
  a(/l\.rot = -l\.rot/.test(single), "Poster's one-layer flip still leaves rot alone");
});


/* ---------- the help table must describe things that exist ---------- */

t("every shortcut in the help table has a keydown branch that can fire", () => {
  /* This repo has shipped a shortcut that existed only as source text
     (Ctrl+Shift+8, which no real keystroke could satisfy) and a help row for a
     feature that was never built (Ctrl+D "repeat the last move", Shift+D "step
     and repeat" — there is no transform-again function in the file at all, and
     Ctrl+Shift+D was swallowed by preventDefault while doing nothing). A table
     that lies is worse than no table. */
  // Scoped to the TABLE, not the whole file — the code comment explaining this
  // fix mentions the phrases too, and matching those would be self-defeating.
  const from = pro.indexOf("<tr><td>Ctrl/\u2318 Alt O</td>");
  a(from > 0, "couldn't find the help table");
  const table = pro.slice(pro.lastIndexOf("<table", from), pro.indexOf("</table>", from));
  a(!/repeat the last move/i.test(table), "the help still claims a transform-again that doesn't exist");
  a(!/step and repeat/i.test(table), "the help still claims step-and-repeat");
  a(!/transformAgain|stepRepeat|lastXform/.test(pro),
    "a transform-again function appeared — if it's real, put its row back");
});

t("Ctrl+D duplicates, and Ctrl+Shift+D isn't swallowed", () => {
  const dup = keyHandler();
  dup.fire({ key: "d", code: "KeyD", ctrlKey: true });
  a(dup.fired().includes("duplicateSel"), `Ctrl+D fired ${dup.fired().join(", ") || "nothing"}`);

  const shifted = keyHandler();
  const e = shifted.fire({ key: "D", code: "KeyD", ctrlKey: true, shiftKey: true });
  a(!shifted.fired().includes("duplicateSel"), "Ctrl+Shift+D duplicated, which isn't what it claims to do");
  a(!e.defaultPrevented,
    "Ctrl+Shift+D is still swallowed while doing nothing — that reads as broken rather than absent");
});

/* ---------- radial pivot anchor ---------- */

t("the pivot defaults to the centre, as it always did", () => {
  const app = radialApp();
  const p0 = app.radialAnchorPoint({ x:100, y:100, w:40, h:40 }, "center");
  a(p0.x === 120 && p0.y === 120, `centre came out ${p0.x},${p0.y}`);
  a(app.radialAnchorPoint({ x:100, y:100, w:40, h:40 }, undefined).x === 120,
    "an unset anchor should behave exactly as before");
  a(app.radialAnchorPoint({ x:100, y:100, w:40, h:40 }, "nonsense").x === 120,
    "an unknown anchor should fall back to the centre, not NaN");
});

t("THE REQUEST: a flat-sided shape can pivot on an edge", () => {
  const app = radialApp();
  const box = { x:0, y:0, w:200, h:10 };          // a line-like shape
  const w = app.radialAnchorPoint(box, "w");
  a(w.x === 0 && w.y === 5, `left edge came out ${w.x},${w.y}`);
  const e = app.radialAnchorPoint(box, "e");
  a(e.x === 200 && e.y === 5, `right edge came out ${e.x},${e.y}`);
  const s2 = app.radialAnchorPoint(box, "s");
  a(s2.x === 100 && s2.y === 10, `bottom edge came out ${s2.x},${s2.y}`);
});

t("all nine anchors are distinct points on the box", () => {
  const app = radialApp();
  const box = { x:0, y:0, w:100, h:60 };
  const seen = new Set();
  for (const k of ["nw","n","ne","w","center","e","sw","s","se"]){
    const p2 = app.radialAnchorPoint(box, k);
    a(p2.x >= 0 && p2.x <= 100 && p2.y >= 0 && p2.y <= 60, `${k} fell outside the box`);
    seen.add(`${p2.x},${p2.y}`);
  }
  a(seen.size === 9, `expected 9 distinct points, got ${seen.size}`);
});

t("an edge pivot actually moves the ring", () => {
  // The helper could be right and unused. Lay out four copies about the centre
  // and about the left edge, and require the results to differ.
  const centre = radialApp(), edge = radialApp();
  const A = mkShape(1), B = mkShape(1);
  centre.state.shapes.push(A); edge.state.shapes.push(B);
  centre.radialRepeat([A], { anchor: "center" });
  edge.radialRepeat([B], { anchor: "w" });
  const pos = app => app.state.shapes.map(s => `${Math.round(s.x)},${Math.round(s.y)}`).sort().join("|");
  a(pos(centre) !== pos(edge), "the anchor made no difference to where the copies landed");
});

t("the nudge still composes with the anchor", () => {
  /* Was pinned to `ap.x + (o.px||0)` inside radialRepeat. N+66 moved the pivot
     arithmetic into `radialPivot` — shared with the preview ghosts, so the two
     cannot drift — and this went red saying the nudge was "no longer applied"
     while it was applied exactly as before. Rule 40: derive the property, do
     not pin the text that happened to express it. MEASURED here rather than
     matched, which is what the old version could not do. */
  const app = radialApp();
  const s = { id: 1, type: "line", x: 100, y: 200, w: 300, h: 40, rot: 0,
              fill: "none", stroke: "#333", strokeW: 2 };
  const at = (px, py) => app.radialPivot([s], { anchor: "w", px, py });
  const base = at(0, 0), moved = at(17, -9);
  a(Math.abs(moved.x - base.x - 17) < 1e-9, "the X nudge is no longer applied to the anchor");
  a(Math.abs(moved.y - base.y + 9) < 1e-9, "the Y nudge is no longer applied to the anchor");
  a(Math.abs(at(0, 0).x - base.x) < 1e-9, "the pivot is not stable between calls");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);


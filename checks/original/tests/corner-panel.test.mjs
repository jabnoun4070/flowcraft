/* The per-corner rows in the format panel.
 *
 * Reported from a browser: clicking the up/down arrows on a corner's radius
 * field scrolls the whole panel back to the top on every click. The cause is
 * not the scroll container — it is that the handler calls `renderAll()`, which
 * rebuilds `fmt.innerHTML` from scratch, so the input you are clicking is
 * DESTROYED and replaced between clicks. Scroll position goes with it, and so
 * does focus and the spinner's click-repeat.
 *
 * Every other numeric control in the panel already avoids this: the `data-p`
 * handler repaints the canvas (paintShapes + connectors + overlay) and rebuilds
 * the panel ONLY when the change alters the panel's own structure, which a
 * radius value does not. The two per-corner handlers were the exception.
 *
 * So the thing to assert is not "does the radius change" — it did throughout,
 * which is why this shipped. It is HOW MUCH gets rebuilt per event. These tests
 * lift Pro's real listener registrations and count the calls.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* Lift the whole per-corner wiring block — the shared repaint helper AND both
   listener registrations — by walking candidate end points and taking the
   first that parses. Brace counting does not survive this file's template
   literals, and a fixed-size slice is not a scope: adding a comment above the
   code moved a previous assertion off its target and it could not tell (N+33,
   drag-render).

   The lift is anchored on the `[data-corner-s]` registration, which exists in
   the build BEFORE this fix as well. Anchored on the repaint helper instead,
   this suite failed against the old build with "couldn't find the block"
   rather than a behaviour message — caught, and caught for the wrong reason,
   which is exactly the lift lesson from N+33. */
function liftWiring() {
  const start = pro.indexOf('  fmt.querySelectorAll("[data-corner-s]")');
  a(start > 0, "couldn't find the per-corner wiring block");
  const last = pro.indexOf('fmt.querySelectorAll("[data-corner-r]")', start);
  a(last > start, "the radius wiring is not inside the block that was lifted");
  for (let i = pro.indexOf("\n", last); i > 0 && i < last + 4000; i = pro.indexOf("\n", i + 1)) {
    const cand = pro.slice(start, i);
    try { new Function("fmt", "shapes", "renderAll", "renderFormat", "paintShapes",
                       "connLayer", "renderOverlay", "commitPanel", "pushHistory",
                       "state", "connMarkup", "cornerFocusList", "layConns", cand); return cand; } catch { /* keep looking */ }
  }
  throw new Error("couldn't lift the per-corner wiring block");
}

/* The handlers now reach the shape through `cornerFocusList`, because a path's
   corner list is per contour. It is lifted from the page rather than stubbed:
   a stub returning `sh.corners` would be kinder than the real one and would
   hide a handler writing to the wrong contour (rule 43). */
const grabFn = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
/* Rule 19: lift LAZILY. Built at the top level, a helper that is not in the
   build throws before any test runs and kills the file with a stack trace —
   which is how this suite behaved against the pre-migration build, reporting
   nothing instead of failing the assertions that should have gone red. */
let _cfl = null;
const cornerFocusList = (...args) => {
  if (!_cfl) _cfl = new Function(
    [grabFn("pathCornerSub"), grabFn("cornersAt"), grabFn("cornerFocusSub"),
     grabFn("cornerFocusList"), "return cornerFocusList;"].join("\n"))();
  return _cfl(...args);
};

/* A fake panel holding one row, plus counters for every kind of work the
   handlers could do. `renderAll` counts as a rebuild because it calls
   renderFormat, which is what replaces innerHTML. */
function harness(shape) {
  const calls = { renderAll: 0, renderFormat: 0, paintShapes: 0, renderOverlay: 0,
                  commitPanel: 0, pushHistory: 0, conns: 0 };
  const listeners = {};
  const mk = (key, val, type) => ({
    dataset: { [key]: "1" }, value: val, type,
    addEventListener: (ev, fn) => { listeners[ev] = fn; },
  });
  const rInput = mk("cornerR", "30", "number");
  const sSelect = mk("cornerS", "chamfer", "select");
  const fmt = { querySelectorAll: sel =>
    sel === "[data-corner-r]" ? [rInput] : sel === "[data-corner-s]" ? [sSelect] : [] };
  const shapes = [shape || { id: 1, type: "path", corners: [{ s: "none", r: 0 }, { s: "round", r: 12 }] }];
  const connLayer = { set innerHTML(_v) { calls.conns++; }, get innerHTML() { return ""; } };
  new Function("fmt", "shapes", "renderAll", "renderFormat", "paintShapes",
               "connLayer", "renderOverlay", "commitPanel", "pushHistory",
               "state", "connMarkup", "cornerFocusList", "layConns", liftWiring())(
    fmt, shapes, () => calls.renderAll++, () => calls.renderFormat++,
    () => calls.paintShapes++, connLayer, () => calls.renderOverlay++,
    () => calls.commitPanel++, () => calls.pushHistory++, { conns: [] }, () => "",
    cornerFocusList, l => l.join(""));
  return { calls, listeners, shapes };
}

t("the radius field still writes the value it is given", () => {
  // The control question. If this ever fails the rest of the file is measuring
  // a handler that does nothing.
  const h = harness();
  a(typeof h.listeners.input === "function", "the radius field has no input handler");
  h.listeners.input();
  a(h.shapes[0].corners[1].r === 30,
    `the radius did not reach the shape: ${JSON.stringify(h.shapes[0].corners[1])}`);
  a(h.shapes[0].corners[0].r === 0, "the wrong corner was written");
});

t("nudging a corner radius does not rebuild the panel", () => {
  /* The reported bug, directly. A rebuild replaces the input mid-click, which
     is what throws the scroll position away — so what is pinned is that no
     rebuild happens, not that the scroll was restored afterwards. */
  const h = harness();
  h.listeners.input();
  a(h.calls.renderAll === 0,
    `a radius nudge called renderAll ${h.calls.renderAll}x — the panel is rebuilt and the scroll resets`);
  a(h.calls.renderFormat === 0,
    `a radius nudge called renderFormat ${h.calls.renderFormat}x — the panel is rebuilt`);
});

t("nudging a corner radius still repaints the canvas", () => {
  // The other half: not rebuilding must not mean not drawing.
  const h = harness();
  h.listeners.input();
  a(h.calls.paintShapes === 1, `paintShapes ran ${h.calls.paintShapes}x, expected once`);
  a(h.calls.renderOverlay === 1, `renderOverlay ran ${h.calls.renderOverlay}x, expected once`);
});

t("a corner radius edit is one undo step, taken through the panel's own snapshot", () => {
  /* It took none at all before: the handler called neither `commitPanel` nor
     `pushHistory`, so the snapshot armed by pointerdown on the panel was left
     pending — un-undoable now, and liable to be committed later by an
     unrelated edit, which would undo two things at once. */
  const h = harness();
  h.listeners.input();
  a(h.calls.commitPanel === 1, `commitPanel ran ${h.calls.commitPanel}x, expected once`);
});

t("changing a corner's style does not rebuild the panel either", () => {
  /* Same fault, same row. The per-corner rows are already on screen in this
     mode, so switching Rounded to Chamfer changes no structure — only
     geometry. */
  const h = harness();
  a(typeof h.listeners.change === "function", "the style select has no change handler");
  h.listeners.change();
  a(h.shapes[0].corners[1].s === "chamfer",
    `the style did not reach the shape: ${JSON.stringify(h.shapes[0].corners[1])}`);
  a(h.calls.renderAll === 0 && h.calls.renderFormat === 0,
    `a style change rebuilt the panel (renderAll ${h.calls.renderAll}, renderFormat ${h.calls.renderFormat})`);
  a(h.calls.paintShapes === 1, `paintShapes ran ${h.calls.paintShapes}x, expected once`);
  a(h.calls.commitPanel === 1, `commitPanel ran ${h.calls.commitPanel}x, expected once`);
});

t("on a compound path the panel edits the FOCUS contour", () => {
  /* N+50. `sh.corners[1]` on a migrated path is a whole contour's LIST, so a
     handler that indexed it would have written `.r` onto an array and the row
     would have done nothing visible. */
  const sq = c => ({ closed: true, pts: [{x:c,y:.1},{x:c+.2,y:.5},{x:c,y:.9},{x:c-.2,y:.5}] });
  const sh = { id: 2, type: "path", w: 400, h: 200,
               subpaths: [sq(0.25), sq(0.75)],
               corners: { 0: [{ s:"none", r:0 }, { s:"round", r:12 }, { s:"none", r:0 }, { s:"none", r:0 }],
                          1: [{ s:"none", r:0 }, { s:"none",  r:0 },  { s:"none", r:0 }, { s:"none", r:0 }] } };
  // fixture assertion: the two contours are distinguishable and 0 is the focus
  a(sh.subpaths.length === 2 && sh.corners[0].length === 4 && sh.corners[1].length === 4,
    "the fixture is not a two-contour path with two lists");
  const h = harness(sh);
  h.listeners.input();
  a(sh.corners[0][1].r === 30, `the focus contour's radius was not written: ${JSON.stringify(sh.corners[0][1])}`);
  a(sh.corners[1].every(c => c.r === 0), "the panel wrote to the other contour as well");
  a(Array.isArray(sh.corners[1]), "the other contour's list was overwritten with a corner");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

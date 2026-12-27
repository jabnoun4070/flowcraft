/* Drag rendering cost.

   The resize was correct after the last session's rewrite and still felt like
   it lagged behind the pointer. The reason wasn't the geometry: every drag
   branch called renderAll() straight out of pointermove, and renderAll rebuilds
   the format panel — 635 lines of template, up to 25 sections, ~80 DOM queries
   and ~57 listener attachments — plus the minimap and an autosave. pointermove
   fires faster than the screen refreshes, so on a 120Hz trackpad against a
   60Hz display all of that ran two or more times per PAINTED frame and half the
   work was discarded.

   So the thing to assert is not "does the shape end up the right size" —
   resize-and-fixes.test.mjs already pins that, and it passed while the drag
   stuttered. It's HOW MUCH WORK RUNS PER MOVE EVENT. These tests lift Pro's
   real pointermove and pointerup handlers and count calls. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* Lift a `window.addEventListener("<ev>", e => {...})` arrow by walking the
   candidate end points and taking the first that parses — brace counting
   doesn't survive the template literals and regexes in this file. */
function liftHandler(ev, after) {
  const head = `window.addEventListener("${ev}", `;
  const start = pro.indexOf(head + "e => {", after || 0);
  a(start > 0, `couldn't find the ${ev} handler`);
  for (let i = pro.indexOf("\n});", start); i > 0; i = pro.indexOf("\n});", i + 1)) {
    const cand = pro.slice(start + head.length, i + 2);
    try { new Function(`return (${cand});`); return { src: cand, start }; } catch { /* keep looking */ }
  }
  throw new Error(`couldn't lift the ${ev} handler`);
}

const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* A sandbox holding Pro's real scheduler and its real pointer handlers, with
   the expensive leaves counted instead of executed. */
function harness() {
  // The scheduler is the code under test, so it's the real thing.
  const scheduler = [
    grab("flushRender"), grab("scheduleRender"), grab("scheduleFullRender"),
    grab("syncFormatGeometry"),
    "let renderRAF = 0, renderFullPending = false, panelsStale = false;",
    'const LIVE_GEO_KEYS = ["x","y","w","h","rot"];',
  ].join("\n");

  const counts = {};
  const bump = n => { counts[n] = (counts[n] || 0) + 1; };
  const vars = Object.create(null);
  /* `with` over a has:()=>true Proxy captures EVERY identifier, including the
     real globals the handler does arithmetic with. Hand those back untouched. */
  Object.assign(vars, {
    Math, Object, Array, JSON, Number, String, Boolean, Set, Map, Date,
    Infinity, NaN, isNaN, parseFloat, parseInt, console,
  });
  const scope = new Proxy(vars, {
    has: () => true,
    get: (o, k) => {
      if (k === Symbol.unscopables) return undefined;
      if (k in o) return o[k];
      return (...args) => { bump(String(k)); return undefined; };
    },
    set: (o, k, v) => { o[k] = v; return true; },
  });

  // rAF is queued, not immediate — that's the whole mechanism.
  const frames = [];
  vars.requestAnimationFrame = fn => { frames.push(fn); return frames.length; };
  vars.cancelAnimationFrame = () => {};
  // Faithful to the real renderAll: it does ALL of this, which is the point.
  vars.renderAll = () => {
    bump("renderAll"); bump("paintShapes"); bump("connLayer"); bump("renderOverlay");
    bump("renderFormat"); bump("scheduleAutosave"); bump("renderMinimap");
  };
  vars.paintShapes = () => bump("paintShapes");
  vars.renderOverlay = () => bump("renderOverlay");
  vars.renderFormat = () => bump("renderFormat");
  vars.renderMinimap = () => bump("renderMinimap");
  vars.scheduleAutosave = () => bump("scheduleAutosave");
  vars.connMarkup = () => "";
  vars.connLayer = { set innerHTML(_v) { bump("connLayer"); }, get innerHTML() { return ""; } };
  vars.fmt = null;                 // syncFormatGeometry bails; covered separately below
  vars.sel = new Set([1]);
  vars.document = { activeElement: null };

  const shape = { id: 1, type: "rect", x: 100, y: 100, w: 200, h: 150, rot: 0 };
  vars.state = { shapes: [shape], conns: [], nextId: 9, lockWH: false };
  vars.byId = id => (id === 1 ? shape : null);
  vars.view = { x: 0, y: 0, z: 1 };
  vars.snap = v => Math.round(v);
  // The real world-point conversion, so the resize branch runs its real arithmetic.
  vars.toWorld = e => ({ x: (e.clientX - vars.view.x) / vars.view.z, y: (e.clientY - vars.view.y) / vars.view.z });
  vars.knifeAnchor = null; vars.knifeHover = null; vars.sbMode = false; vars.sbArr = null;
  vars.sbHover = -1; vars.hoverShapeId = null; vars.edgeDot = null;
  vars.touchPts = new Map(); vars.pinch = null;
  vars.dragCtx = null;
  vars.linkPreview = ""; vars.marqueeRect = null; vars.alignGuides = [];
  vars.pathEditId = null; vars.pathSel = null; vars.editorActive = null;
  vars.handMode = false; vars.spaceDown = false; vars.knifeMode = false;
  vars.svg = { style: {} };
  vars.undoStack = []; vars.redoStack = [];
  vars.window = { FCCollab: null, FCTransform: null };

  const move = liftHandler("pointermove", pro.indexOf("function flushRender"));
  const up = liftHandler("pointerup", move.start);
  const built = new Function("scope", `with(scope){
    ${scheduler}
    return {
      move: (${move.src}),
      up: (${up.src}),
      frames: __frames,
      state: () => ({ renderRAF, renderFullPending, panelsStale }),
    };
  }`);
  vars.__frames = frames;
  const api = built(scope);

  const ev = init => ({
    clientX: 0, clientY: 0, shiftKey: false, altKey: false, ctrlKey: false,
    metaKey: false, pointerType: "mouse", target: { closest: () => null, tagName: "BODY" },
    preventDefault() {}, stopImmediatePropagation() {}, ...init,
  });
  return {
    counts, frames, shape, vars, api, ev,
    runFrames() { const q = frames.splice(0); for (const fn of q) fn(); return q.length; },
    startResize() {
      vars.dragCtx = {
        kind: "resize", dir: "e", s: shape, ox: 100, oy: 100, ow: 200, oh: 150,
        wx: 300, wy: 175, moved: false,
      };
    },
  };
}

/* Pro converts client coords to world with a helper the sandbox stubs out, so
   drive the handler through whatever it actually calls and just check the
   bookkeeping. If the world-point helper is stubbed the geometry is nonsense,
   which is fine — resize-and-fixes.test.mjs owns the geometry. */

t("ten pointermoves schedule one frame, not ten renders", () => {
  const h = harness();
  h.startResize();
  for (let i = 0; i < 10; i++) h.api.move(h.ev({ clientX: 300 + i * 4, clientY: 175 }));
  a(h.counts.renderAll === undefined,
    `renderAll ran ${h.counts.renderAll} times during the drag — it rebuilds the whole format panel`);
  a(h.counts.renderFormat === undefined,
    `renderFormat ran ${h.counts.renderFormat} times during the drag`);
  a(h.frames.length === 1,
    `10 moves queued ${h.frames.length} animation frames — renders aren't being coalesced`);
});

t("the frame that runs redraws the canvas and skips the panel, minimap and autosave", () => {
  const h = harness();
  h.startResize();
  for (let i = 0; i < 6; i++) h.api.move(h.ev({ clientX: 300 + i * 4, clientY: 175 }));
  h.runFrames();
  a(h.counts.paintShapes === 1, `paintShapes ran ${h.counts.paintShapes} times, expected once`);
  a(h.counts.renderOverlay === 1, `renderOverlay ran ${h.counts.renderOverlay} times, expected once`);
  a(!h.counts.renderFormat, "the format panel was rebuilt mid-drag — that's the 635-line one");
  a(!h.counts.renderMinimap, "the minimap was redrawn mid-drag");
  a(!h.counts.scheduleAutosave, "an autosave was queued mid-drag");
});

t("a second burst of moves schedules a second frame, so the drag keeps up", () => {
  // Coalescing must not mean "render once and stop": the pending flag has to
  // clear when the frame runs, or the canvas freezes after the first frame.
  const h = harness();
  h.startResize();
  h.api.move(h.ev({ clientX: 304, clientY: 175 }));
  h.runFrames();
  a(h.counts.paintShapes === 1, "first frame didn't draw");
  h.api.move(h.ev({ clientX: 340, clientY: 175 }));
  a(h.frames.length === 1, "a later move didn't schedule a new frame — the canvas would freeze mid-drag");
  h.runFrames();
  a(h.counts.paintShapes === 2, `expected 2 draws, got ${h.counts.paintShapes}`);
});

t("letting go puts the panel, minimap and autosave back exactly once", () => {
  const h = harness();
  h.startResize();
  for (let i = 0; i < 8; i++) h.api.move(h.ev({ clientX: 300 + i * 4, clientY: 175 }));
  h.runFrames();
  a(!h.counts.renderFormat, "primed wrong");
  h.api.up(h.ev({ clientX: 332, clientY: 175 }));
  h.runFrames();
  a(h.counts.renderFormat === 1,
    `the panel was rebuilt ${h.counts.renderFormat || 0} times after the drag, expected exactly 1`);
  a(h.counts.renderMinimap === 1, `the minimap was redrawn ${h.counts.renderMinimap || 0} times, expected 1`);
});

t("a drag cancelled by the browser still puts the panel back", () => {
  const h = harness();
  h.startResize();
  h.api.move(h.ev({ clientX: 320, clientY: 175 }));
  h.runFrames();
  a(h.api.state().panelsStale === true, "the drag didn't mark the panel stale");
  // The pointercancel listener is one line; assert it exists and does the flush.
  a(/addEventListener\("pointercancel", \(\) => \{ if \(panelsStale\) scheduleFullRender\(\); \}\)/.test(pro),
    "nothing flushes the panel when a gesture is cancelled instead of released");
});

/* ---------- the in-place panel sync ---------- */

t("X/Y/W/H count up live during a drag without the panel being rebuilt", () => {
  const src = [grab("syncFormatGeometry"), 'const LIVE_GEO_KEYS = ["x","y","w","h","rot"];',
    "return syncFormatGeometry;"].join("\n");
  const shape = { id: 1, x: 137.4, y: 88.6, w: 412, h: 299, rot: 22.7 };
  const mk = (attr, key) => ({
    dataset: { [attr]: key }, value: "0", className: "fnum", type: "number",
  });
  const inputs = [
    mk("m", "x"), mk("m", "y"), mk("m", "w"), mk("m", "h"), mk("m", "rot"),
    mk("m", "text"),                       // not geometry — must be left alone
  ];
  const fmt = { querySelectorAll: () => inputs };
  const fn = new Function("fmt", "sel", "byId", "document", src)(
    fmt, new Set([1]), () => shape, { activeElement: null });
  fn();
  a(inputs[0].value === "137", `X shows ${inputs[0].value}, expected 137`);
  a(inputs[2].value === "412", `W shows ${inputs[2].value}, expected 412`);
  a(inputs[4].value === "23", `Rotation shows ${inputs[4].value}, expected 23`);
  a(inputs[5].value === "0", "a non-geometry field was overwritten");
});

t("it matches on the data VALUE, so every shape type's panel updates", () => {
  // The fields are named data-m, data-t, data-p and data-c2 depending on the
  // shape type. Matching on attribute NAME would leave three of the four
  // frozen during a drag.
  const src = [grab("syncFormatGeometry"), 'const LIVE_GEO_KEYS = ["x","y","w","h","rot"];',
    "return syncFormatGeometry;"].join("\n");
  const shape = { id: 1, x: 50, y: 60, w: 70, h: 80 };
  const inputs = ["m", "t", "p", "c2"].map(at => ({
    dataset: { [at]: "w" }, value: "0", className: "fnum", type: "number",
  }));
  const fn = new Function("fmt", "sel", "byId", "document", src)(
    { querySelectorAll: () => inputs }, new Set([1]), () => shape, { activeElement: null });
  fn();
  for (const inp of inputs)
    a(inp.value === "70", `data-${Object.keys(inp.dataset)[0]}="w" wasn't updated (shows ${inp.value})`);
});

t("a field being typed into is not overwritten mid-keystroke", () => {
  const src = [grab("syncFormatGeometry"), 'const LIVE_GEO_KEYS = ["x","y","w","h","rot"];',
    "return syncFormatGeometry;"].join("\n");
  const shape = { id: 1, x: 50, y: 60, w: 70, h: 80 };
  const focused = { dataset: { m: "w" }, value: "12", className: "fnum", type: "number" };
  const fn = new Function("fmt", "sel", "byId", "document", src)(
    { querySelectorAll: () => [focused] }, new Set([1]), () => shape, { activeElement: focused });
  fn();
  a(focused.value === "12", "the field the user was typing into got clobbered");
});

t("nothing is synced when the selection isn't a single shape", () => {
  const src = [grab("syncFormatGeometry"), 'const LIVE_GEO_KEYS = ["x","y","w","h","rot"];',
    "return syncFormatGeometry;"].join("\n");
  const inp = { dataset: { m: "w" }, value: "0", className: "fnum", type: "number" };
  let queried = false;
  const fmt = { querySelectorAll: () => { queried = true; return [inp]; } };
  const fn = new Function("fmt", "sel", "byId", "document", src)(
    fmt, new Set([1, 2]), () => ({ id: 1, w: 70 }), { activeElement: null });
  fn();
  a(!queried, "it walked the panel for a multi-selection, where the fields aren't a single shape's");
});


/* ---------- grid snap must not pull a selection apart ---------- */

/* The move branch's position update, lifted and run for real. */
function moveStep(items, rdx, rdy, GRID, snapOn) {
  const src = pro.slice(pro.indexOf('if (d.kind === "move")'));
  const from = src.indexOf("const ox0 = Math.min");
  const to = src.indexOf("if (d.connItems");
  a(from > 0 && to > from, "couldn't lift the move branch's position update");
  const body = src.slice(from, to);
  const fn = new Function("d", "fdx", "fdy", "bestX", "bestY", "snap", "Math",
    body + "\nreturn d.items.map(it => [it.s.x, it.s.y]);");
  const snap = v => (snapOn ? Math.round(v / GRID) * GRID : Math.round(v));
  return fn({ items }, rdx, rdy, null, null, snap, Math);
}
const mkItems = (...xs) => xs.map(([x, y]) => ({ x, y, s: { x, y, w: 40, h: 40 } }));

t("grid snap moves a multi-shape selection as one piece", () => {
  /* THE BUG behind the fill and border drifting apart on a fast drag. Each
     shape used to be snapped to the grid on its own, so two shapes 12px apart
     on an 8px grid landed 8 or 16 apart depending on where the drag happened to
     be — they visibly separated while moving and stayed wrong on release.
     Outline Stroke makes this trivial to hit: the ring sits half a stroke-width
     off the body, which is almost never a whole grid step. */
  const GRID = 8;
  for (let i = 0; i < 40; i++) {
    const rdx = i * 1.37, rdy = i * 0.61;
    const out = moveStep(mkItems([100, 60], [88, 48], [131, 97]), rdx, rdy, GRID, true);
    a(Math.round(out[1][0] - out[0][0]) === -12, `x gap became ${out[1][0]-out[0][0]} at rdx=${rdx.toFixed(2)}, was -12`);
    a(Math.round(out[1][1] - out[0][1]) === -12, `y gap became ${out[1][1]-out[0][1]}, was -12`);
    a(Math.round(out[2][0] - out[0][0]) === 31, `x gap to the third shape became ${out[2][0]-out[0][0]}, was 31`);
  }
});

t("CONTROL: snapping each shape on its own does pull them apart", () => {
  // Without this the test above is a claim about arithmetic, not about the fix.
  const GRID = 8, snap = v => Math.round(v / GRID) * GRID;
  let worst = 0;
  for (let i = 0; i < 40; i++) {
    const rdx = i * 1.37;
    const a0 = snap(100 + rdx), b0 = snap(88 + rdx);
    worst = Math.max(worst, Math.abs((b0 - a0) - -12));
  }
  a(worst >= 4, `per-shape snapping only drifted by ${worst}px — the fixture can't show the bug`);
});

t("the selection still lands ON the grid, it just does so as a unit", () => {
  const GRID = 8;
  const out = moveStep(mkItems([100, 60], [88, 48]), 3.4, 3.4, GRID, true);
  a(out[0][0] % GRID === 0 || out[1][0] % GRID === 0,
    `neither shape landed on the grid: ${JSON.stringify(out)}`);
});

t("a single shape snaps exactly as it always did", () => {
  const GRID = 8;
  for (const rdx of [0, 1.2, 3.9, 7.7, 12.4]) {
    const out = moveStep(mkItems([100, 60]), rdx, 0, GRID, true);
    a(out[0][0] === Math.round((100 + rdx) / GRID) * GRID,
      `single shape landed at ${out[0][0]} for rdx=${rdx}`);
  }
});

t("with snapping off, relative offsets are still exact", () => {
  const out = moveStep(mkItems([100, 60], [88, 48]), 5.5, 2.5, 8, false);
  a(out[1][0] - out[0][0] === -12 && out[1][1] - out[0][1] === -12,
    `offsets drifted with snapping off: ${JSON.stringify(out)}`);
});

/* ---------- reaching inside a group ---------- */

t("Ctrl/Cmd+click selects the one shape you clicked, inside a group", () => {
  /* Without this a group is a black box. Outline Stroke leaves the body and the
     ring grouped, so clicking either selected both — then Fill recoloured the
     ring as well (its fill IS the border colour), resize offered only a uniform
     group scale, and node editing refused because it needs exactly one shape.
     All three reports came from the same missing modifier. */
  /* The window is measured to the statement it needs rather than a round
     number of characters. At a fixed 1400 this went red when a COMMENT was
     added above `const members` — the code was identical and the assertion
     could not tell. Behaviour for this now lives in
     hidden-and-selection.test.mjs, which runs the expression instead of
     reading it; this pair stays as a cheap guard on the modifier existing. */
  const from = pro.indexOf("const sliceSolo");
  const src = pro.slice(from, pro.indexOf("selConn = null;", from));
  a(/const deep = e\.ctrlKey \|\| e\.metaKey;/.test(src), "no deep-select modifier");
  a(/\(sliceSolo \|\| deep\) \? \[id\]/.test(src), "deep select doesn't narrow to the clicked shape");
  a(/if \(deep && !e\.shiftKey\)\{ sel\.clear\(\); sel\.add\(id\); \}/.test(src),
    "a deep click doesn't replace the selection, so the group would stay selected too");
  a(!/const deep = e\.altKey/.test(src), "Alt is already 'drag a duplicate' and can't be the modifier");
});

t("the help table tells you about it", () => {
  a(/Ctrl\/⌘ \+ click a shape/.test(pro), "deep select isn't documented, so nobody will find it");
});


t("Ctrl+click doesn't get buried under the context menu on macOS", () => {
  /* macOS reports Ctrl+click as a right-click, so the deep select would land
     and then be covered instantly. A genuine right-click has ctrlKey false, so
     suppressing only the modifier combination leaves it alone. */
  const h = pro.slice(pro.indexOf('svg.addEventListener("contextmenu"'));
  a(/if \(e\.ctrlKey\) return;/.test(h.slice(0, 800)),
    "Ctrl+click still opens the context menu, which hides the shape it just selected");
  a(/e\.preventDefault\(\);/.test(h.slice(0, 200)),
    "the browser's own menu is no longer suppressed");
});

t("Outline Stroke says where the border went", () => {
  // It becomes a separate shape grouped with the body, so a plain click selects
  // both and Fill recolours the border too. That caught someone twice.
  const body = pro.slice(pro.indexOf("function outlineStroke("), pro.indexOf("window.outlineStroke"));
  a(/Ctrl\/⌘\+click to select just it/.test(body),
    "the toast doesn't mention how to select the border on its own");
  a(/const grouped = targets\.some/.test(body),
    "the hint is shown even when there's no body to be grouped with");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Modifier-gated paths in Pro: Ctrl+8 / Ctrl+*, Ctrl+D against Transform
   Again, Shift+C, Shift+marquee, Shift-constrained anchor drags, and the
   Alt+drag copy that could never snap.

   Every one of these is a branch that reads a modifier flag, and every one of
   them was wrong. Three had passing tests over them that asserted the source
   text of the branch — which is exactly what let a branch that CANNOT EXECUTE
   sit in the file and look tested. So where a bug would be visible, these run
   the real thing: the keydown handler is lifted out of the page and dispatched
   real events, and the geometry helpers are called with real numbers. */
import { readFileSync } from "node:fs";
import { FCTransform } from "../flowcraft-transform.js";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* ------------------------------------------------------------------
   Run Pro's real keydown handler in a sandbox.

   The handler is a hundred lines of branches over globals we don't have. A
   `with` block against a Proxy gives every one of them a recording stub, so
   the branch that fires is observable without a DOM. This is the only honest
   way to test a shortcut chain: the bug we are chasing is precisely that the
   WRONG branch (or two branches) win, and no regex over the source can see
   that.
   ------------------------------------------------------------------ */
function keyHandler(){
  // Brace-counting doesn't survive the template literals and regexes in this
  // file, so walk the candidate end points and take the first one that is a
  // syntactically complete arrow function.
  const head = 'window.addEventListener("keydown", ';
  const start = pro.indexOf(head + "e => {");
  a(start > 0, "couldn't find the keydown handler");
  let arrow = null;
  for (let i = pro.indexOf("\n});", start); i > 0; i = pro.indexOf("\n});", i + 1)){
    const cand = pro.slice(start + head.length, i + 2);   // +2 keeps the arrow's own "}"
    try { new Function(`return (${cand});`); arrow = cand; break; } catch { /* keep looking */ }
  }
  a(arrow, "couldn't lift the keydown handler");
  const calls = [];
  const vars = Object.create(null);
  const stub = name => (...args) => { calls.push({ name, args }); };
  const scope = new Proxy(vars, {
    has: () => true,
    get: (o, k) => {
      if (k === Symbol.unscopables) return undefined;
      if (k in o) return o[k];
      return stub(String(k));            // unknown global → recording no-op
    },
    set: (o, k, v) => { o[k] = v; return true; },
  });
  // Real values for the things the branches actually read.
  vars.sel = new Set([7]);
  vars.byId = id => ({ id, type:"rect", x:0, y:0, w:10, h:10 });
  vars.state = { shapes: [], conns: [] };
  vars.editorActive = null;
  vars.pathEditId = null;
  vars.spaceDown = false;
  vars.helpEl = { style:{ display:"none" } };
  vars.undoStack = [];
  vars.$ = () => ({ classList:{ contains:()=>false }, style:{ display:"none" } });
  const fn = new Function("scope", `with(scope){ return (${arrow}); }`)(scope);
  const fire = (init) => {
    let prevented = !!init.defaultPrevented;
    const e = {
      key:"", code:"", ctrlKey:false, metaKey:false, shiftKey:false, altKey:false,
      target:{ tagName:"BODY" }, ...init,
      get defaultPrevented(){ return prevented; },
      preventDefault(){ prevented = true; },
    };
    fn(e);
    return e;
  };
  return { fire, calls, vars, fired: () => calls.map(c => c.name) };
}

/* ---------- Ctrl+8 / Ctrl+Shift+8 ---------- */

t("Ctrl+Shift+8 on a US keyboard releases a compound path", () => {
  // THE BUG: the chain tested `meta && e.key === "8"` first and
  // `meta && e.shiftKey && e.key === "8"` second. A US keyboard sends
  // key "*" for Shift+8, so the second condition is UNSATISFIABLE — the
  // release branch could never run, on any input, ever. pro-tools asserted
  // that exact source text and passed.
  const h = keyHandler();
  h.fire({ key:"*", code:"Digit8", ctrlKey:true, shiftKey:true });
  a(h.fired().includes("releaseCompound"), `released nothing; ran: ${h.fired().join(", ") || "nothing"}`);
  a(!h.fired().includes("compoundPath"), "it made a compound path instead of releasing one");
});

t("Ctrl+8 still makes a compound path", () => {
  const h = keyHandler();
  h.fire({ key:"8", code:"Digit8", ctrlKey:true });
  a(h.fired().includes("compoundPath"), `ran: ${h.fired().join(", ") || "nothing"}`);
  a(!h.fired().includes("releaseCompound"), "a plain Ctrl+8 released instead of combining");
});

t("a French AZERTY Ctrl+8 combines rather than releasing", () => {
  // "8" needs Shift on AZERTY, so the shiftKey flag says nothing about intent.
  // Matching the CHARACTER is what makes both layouts agree.
  const h = keyHandler();
  h.fire({ key:"8", code:"Digit8", ctrlKey:true, shiftKey:true });
  a(h.fired().includes("compoundPath"), `ran: ${h.fired().join(", ") || "nothing"}`);
  a(!h.fired().includes("releaseCompound"), "Shift-to-type-a-digit was read as a command modifier");
});

/* ---------- Ctrl+D vs Transform Again ---------- */

t("Ctrl+D duplicates — always, whatever was dragged last", () => {
  // THE BUG, as reported: "Ctrl+D doesn't duplicate, it just moves an object".
  // FCTransform took plain Ctrl+D for Transform Again, and `_last` records a
  // plain MOVE as well as an Alt-drag copy. So after moving anything once,
  // Ctrl+D repeated that move on the existing selection — no copy — and
  // stopPropagation()'d, so this branch never ran again all session.
  //
  // Transform Again now lives on Ctrl+Alt+D. This asserts the plain key.
  const h = keyHandler();
  h.fire({ key:"d", ctrlKey:true });
  a(h.fired().includes("duplicateSel"), `ran: ${h.fired().join(", ") || "nothing"}`);
});

t("Ctrl+Alt+D is NOT Duplicate — it is left for Transform Again", () => {
  const h = keyHandler();
  h.fire({ key:"d", ctrlKey:true, altKey:true });
  a(!h.fired().includes("duplicateSel"), "Ctrl+Alt+D duplicated as well as repeating");
});

t("Ctrl+Shift+D opens step-and-repeat without also duplicating", () => {
  const h = keyHandler();
  h.fire({ key:"D", ctrlKey:true, shiftKey:true, defaultPrevented:true });
  a(!h.fired().includes("duplicateSel"), "the dialog opened with a stray copy behind it");
});

t("FCTransform leaves plain Ctrl+D alone and answers Ctrl+Alt+D", () => {
  // The module half of the same report, exercised through a real capture/bubble
  // dispatch. The previous version of this test asserted that a RECORDED PLAIN
  // MOVE was repeated by Ctrl+D and that the host's Duplicate did not run —
  // i.e. it pinned the bug as the specification. That is the fifth time a test
  // in this repo has done that (ground rule 7), and it is why the behaviour
  // survived a fix that was aimed at it.
  //
  // The contract now: Ctrl+D belongs to the host, unconditionally; Ctrl+Alt+D
  // is Transform Again.
  const listeners = { capture: [], bubble: [] };
  const fakeWindow = {
    addEventListener: (type, fn, opts) =>
      listeners[(opts === true || opts?.capture) ? "capture" : "bubble"].push(fn),
  };
  const prevWindow = globalThis.window;
  globalThis.window = fakeWindow;
  try {
    FCTransform._bound = false;                 // re-bind onto the fake window
    const moved = [];
    FCTransform.init({
      hasSelection: () => true, selection: () => [1], select: () => {},
      duplicate: () => [2], move: (ids, dx, dy) => moved.push(`${dx},${dy}`),
      commit: () => {}, pushHistory: () => {}, toast: () => {},
    });
    let hostRan = 0;
    listeners.bubble.push(() => hostRan++);      // stands in for Pro's handler
    const dispatch = (alt) => {
      const e = { key:"d", ctrlKey:true, shiftKey:false, altKey:!!alt,
                  target:{ tagName:"BODY" }, preventDefault(){}, stopPropagation(){ e._stopped = true; } };
      for (const fn of listeners.capture) fn(e);
      if (!e._stopped) for (const fn of listeners.bubble) fn(e);
      return e;
    };

    // 1. Nothing recorded: plain Ctrl+D reaches the host.
    FCTransform.clear();
    dispatch(false);
    a(hostRan === 1, "the host's Duplicate should run");
    a(moved.length === 0, "it repeated a move it never recorded");

    // 2. THE REGRESSION THAT WAS REPORTED: a plain move is recorded, and
    //    Ctrl+D must STILL reach the host rather than repeating that move.
    FCTransform.record(40, 0, false);
    dispatch(false);
    a(hostRan === 2, "a recorded move swallowed Ctrl+D — this is the reported bug");
    a(moved.length === 0, `Ctrl+D repeated a move instead of duplicating: ${moved.join(" ")}`);

    // 3. Ctrl+Alt+D repeats it, and does not leak to the host.
    dispatch(true);
    a(moved.length === 1, `Ctrl+Alt+D did not repeat the move: ${moved.join(" ")}`);
    a(hostRan === 2, "Ctrl+Alt+D also duplicated — two actions from one key");
  } finally {
    FCTransform._bound = false;
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
  }
});

/* ---------- Shift+C: anchor editing ---------- */

t("Shift+C converts a plain shape and KEEPS the conversion", () => {
  // THE BUG: `pathEditId = toEditablePath(one) ? one.id : null` — the branch
  // did the whole conversion for its truthiness and threw the result away.
  // The shape stayed a rect, so pathEditOverlay's `if (s.type !== "path")`
  // turned the mode straight back off. Nothing happened and nothing said why.
  const rect = { id:7, type:"rect", x:0, y:0, w:10, h:10 };
  const converted = { id:7, type:"path", x:0, y:0, w:10, h:10, subpaths:[{ closed:true, pts:[] }] };
  const scope = {
    pathEditId: null, pathSel: null, cornerToolOn: true,
    state: { shapes: [rect] },
    toEditablePath: () => converted,
    pushHistory(){ this._history = (this._history||0)+1; },
    renderAll(){}, toast(){}, window: { toast(){} },
    document: { getElementById: () => ({ classList: { add(){}, remove(){} } }) },
  };
  const run = new Function("scope", `with(scope){ ${grab("toggleAnchorEdit")}\n return toggleAnchorEdit; }`)(scope);
  const ok = run(rect);
  a(ok === true, "it refused to enter anchor editing");
  a(scope.state.shapes[0] === converted, "the converted path was discarded — the shape is still a rect");
  a(scope.state.shapes[0].type === "path", "state still holds a non-path under an anchor-edit id");
  a(scope.pathEditId === 7, `pathEditId is ${scope.pathEditId}`);
  a(scope._history === 1, "a destructive conversion went onto the canvas with no undo step");
  a(scope.cornerToolOn === false, "the corner tool stayed on over the anchor overlay");
});

t("Shift+C toggles back off, and says so on a shape it can't convert", () => {
  const img = { id:7, type:"image" };
  const said = [];
  const base = {
    pathEditId: null, pathSel: null, cornerToolOn: false,
    state: { shapes: [img] }, toEditablePath: () => null,
    pushHistory(){ this._history = (this._history||0)+1; },
    renderAll(){}, toast: m => said.push(m), window: { toast: m => said.push(m) },
    document: { getElementById: () => ({ classList: { add(){}, remove(){} } }) },
  };
  const run = s => new Function("scope", `with(scope){ ${grab("toggleAnchorEdit")}\n return toggleAnchorEdit; }`)(s);
  a(run(base)(img) === false, "an image can't be anchor-edited");
  a(base.pathEditId === null, "it latched onto a shape with no outline");
  a(!base._history, "a no-op pushed an undo step");
  a(said.length === 1, "the refusal was silent");

  const on = { ...base, pathEditId: 7, state:{ shapes:[img] } };
  run(on)(img);
  a(on.pathEditId === null, "a second Shift+C doesn't leave anchor editing");
});

/* ---------- Shift+marquee ---------- */

t("Shift+marquee extends the selection instead of replacing it", () => {
  // THE BUG: pointerdown ran `sel.clear()` unconditionally, so a Shift+drag on
  // empty canvas threw away everything picked so far and behaved exactly like
  // a plain marquee. Shift-CLICKING a shape has always been additive.
  // Run BOTH halves of the gesture. Testing only the pointerup commit would
  // pass on the broken code, because the damage is done at pointerdown: it
  // cleared the selection there and the commit then dutifully added the hits
  // to an empty set. A test that seeds the selection it is meant to be
  // protecting proves nothing.
  const start = pro.match(/\/\/ empty canvas → marquee[\s\S]*?renderAll\(\);/);
  a(start, "couldn't lift the marquee start");
  const commits = [...pro.matchAll(/if \(d\.kind === "marquee"\)\{[\s\S]*?\n  \}/g)]
    .map(m => m[0]).filter(s => s.includes("sel.add"));   // not the pointermove preview
  a(commits.length === 1, `expected one marquee commit, found ${commits.length}`);

  const shapes = [{ id:1, x:0, y:0, w:10, h:10 }, { id:2, x:100, y:0, w:10, h:10 }];
  const sweep = (shiftKey, alreadyPicked) => {
    const scope = {
      sel: new Set(alreadyPicked), state: { shapes }, byId: id => shapes.find(s => s.id === id),
      pathEditId: null, pathSel: null, selConn: null, dragCtx: null,
      /* Nesting (N+25): the marquee commit resolves each hit to its ROOT
         group so brushing one member of a nested group pulls in the whole
         tree. These fixtures carry no groups, so the walk is a no-op — but the
         names still have to exist in the scope or the lifted block throws. */
      shapeRootGroup: sh => (sh && sh.grp != null ? sh.grp : null),
      e: { shiftKey }, w: { x:95, y:-5 },
      marqueeRect: { x:95, y:-5, w:30, h:30 },      // dragged over shape 2 only
      renderAll(){},
    };
    new Function("scope", `with(scope){ ${start[0]} }`)(scope);
    scope.d = scope.dragCtx;
    new Function("scope", `with(scope){ ${commits[0].replace(/return;(\s*\})$/, "$1")} }`)(scope);
    return [...scope.sel].sort().join(",");
  };
  a(sweep(true, [1]) === "1,2", `Shift+marquee over shape 2 with 1 selected gave "${sweep(true, [1])}", expected "1,2"`);
  a(sweep(false, [1]) === "2", "a plain marquee should replace the selection with what it covers");
  a(sweep(true, []) === "2", "Shift with nothing selected is just a marquee");
});

t("the marquee carries its base set from pointerdown", () => {
  a(/const base = e\.shiftKey \? new Set\(sel\) : new Set\(\);/.test(pro),
    "Shift isn't read when the marquee starts");
  a(/dragCtx = \{ kind:"marquee", x0:w\.x, y0:w\.y, base \}/.test(pro), "the base set isn't carried");
});

/* ---------- Shift-constrained anchor drags ---------- */

t("Shift snaps an anchor drag to 0 / 45 / 90 degrees", () => {
  const constrain = new Function(grab("constrainToAxis") + "\nreturn constrainToAxis;")();
  const near = (v, want, m) => a(Math.abs(v - want) < 1e-9, `${m}: got ${v}, expected ${want}`);
  // a shallow drag flattens to horizontal, and tracks the pointer along it
  let c = constrain(0, 0, 100, 12);
  near(c.y, 0, "shallow drag should flatten"); near(c.x, 100 + 0, "x should follow the pointer");
  c = constrain(0, 0, 9, 80);   near(c.x, 0, "steep drag should go vertical");
  c = constrain(0, 0, 60, 55);  near(c.x, c.y, "a diagonal drag should land on 45°");
  c = constrain(10, 10, -70, -66); near(c.x - 10, c.y - 10, "45° should work in every quadrant");
  // projection, not truncation: the 45° point sits at the average distance
  c = constrain(0, 0, 100, 0);  near(c.x, 100, "a pure horizontal drag must not be shortened");
});

t("the constraint is applied in world space, not to normalised path points", () => {
  // Ground rule 4, paid for once already: path points are stored 0..1 against
  // the shape box, so 45° there is 45° on screen only when the box is square.
  const drag = pro.match(/if \(d\.kind === "pathPt"\)\{[\s\S]*?\n    const loc = pW2L\(s, wx, wy\);/);
  a(drag, "the pathPt drag no longer constrains before converting to local space");
  a(/constrainToAxis\(o\.x, o\.y, wx, wy\)/.test(drag[0]), "the constraint isn't applied to world coordinates");
  a(/const o = d\.which === "a" \? d\.w0 : pL2W\(s, p\.x, p\.y\)/.test(drag[0]),
    "a handle drag should be constrained about its anchor, an anchor about where it started");
  a(/w0: p0 \? pL2W\(s, p0\.x, p0\.y\) : null/.test(pro), "the drag start isn't recorded in world space");
});

/* ---------- Alt+drag copy and the smart guides ---------- */

t("an Alt+drag duplicate can still snap to the guides", () => {
  // Alt means "duplicate" at pointerdown and "suppress snapping" during the
  // move, and the same held key drove both — so no copy made this way could
  // ever be aligned to anything.
  a(/if \(!e\.altKey \|\| d\.altCopy\)\{/.test(pro), "an alt-copy drag still has its guides switched off");
  a(/dragCtx = \{ kind:"move", items: clones, connItems: cloneConns, wx:w\.x, wy:w\.y, moved:true, altCopy:true \}/.test(pro),
    "the copy drag no longer flags itself");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

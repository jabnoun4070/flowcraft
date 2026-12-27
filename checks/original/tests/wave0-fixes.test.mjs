/* Wave 0 browser reports: the corner/anchor tools dying after Outline Stroke,
   and Ctrl+D.

   Both are dispatch problems rather than geometry problems, so both are tested
   by RUNNING the real code out of the page rather than by matching its source.
   Ground rule 7 exists because four assertions in this repo have pinned a
   branch that could not execute; a regex over `soleEditTarget` would prove the
   function is written, not that Shift+C reaches it.

   Every assertion here was watched failing against the original file. */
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

/* Read the real list out of the page rather than restating it, so a type added
   to CORNERABLE_TYPES can never silently diverge from what this file tests. */
const cornerableTypes = () => {
  const m = pro.match(/const CORNERABLE_TYPES = \[([\s\S]*?)\];/);
  if (!m) throw new Error("CORNERABLE_TYPES not found");
  return m[1].split(",").map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
};

/** Lift an assignment-style function, e.g. `window.cornerToolToggle = () => {…}`. */
const grabAssigned = head => {
  const i = pro.indexOf(head);
  a(i > 0, `${head} not found`);
  const s = pro.indexOf("{", i);
  let d = 0, j = s;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(s, j + 1);
};

/* ------------------------------------------------------------------
   A page just real enough to run the selection resolvers.
   ------------------------------------------------------------------ */
function page(shapes, selIds) {
  const log = { toasts: [], rendered: 0, history: 0 };
  const sc = {};
  Object.assign(sc, {
    state: { shapes: shapes.slice(), conns: [], nextId: 100 },
    sel: new Set(selIds),
    pathEditId: null, pathSel: null, cornerToolOn: false,
    // An arrow, not a method: soleEditTarget does `[...sel].map(byId)`, which
    // calls it with no receiver. A method here would throw on `this.state` and
    // the failure would look like a bug in the code under test.
    byId: id => sc.state.shapes.find(s => s.id === id),
    toast: m => log.toasts.push(String(m)),
    renderAll() { log.rendered++; },
    renderOverlay() { log.rendered++; },
    pushHistory() { log.history++; },
    toEditablePath: s => ({ ...s, type: "path", subpaths: [] }),
    document: { getElementById: () => ({ classList: { add(){}, remove(){}, toggle(){} } }) },
    window: {},
  });
  sc.window.toast = sc.toast;
  const src = `${grab("soleEditTarget")}
               ${grab("toggleAnchorEdit")}
               ${grab("cornersAt")} ${grab("cornersEnsure")} ${grab("cornerSubs")}
               ${grab("cornerFocusSub")} ${grab("cornerFocusList")}
               ${grab("shapeHasCorners")} ${grab("pathCornerSub")} ${grab("pathCornerOK")}
               /* N+65 — the toggle now asks the widget LIST whether there are
                  any diamonds, instead of keeping its own path-shaped copy of
                  the question. Same check as the unbake lift below: this
                  harness went red with "cornerWidgetSlots is not defined" the
                  moment that call was added. */
               ${grab("cornerWidgetSlots")} ${grab("cornerPointsOf")}
               ${grab("cornerRefusal")} ${grab("nonPathType")}
               ${grab("cornerTangents")}
               /* cornerToolToggle calls unbakeCornerRuns before it refuses, so
                  the harness has to lift it and everything it reaches. Adding a
                  call to a lifted function means updating every harness that
                  lifts it — this one went red with "unbakeCornerRuns is not
                  defined" the moment that call was added, which is the check
                  working. */
               ${grab("unbakeCornerRuns")} ${grab("pathCornerRuns")}
               ${grab("cornerRunApex")} ${grab("cornerRunFrame")}
               ${constOfW0("CORNER_RUN_MIN_SEG")} ${constOfW0("CORNER_RUN_MIN_TURN")}
               const CORNERABLE_TYPES = ${JSON.stringify(cornerableTypes())};
               const cornerToolToggle = () => ${grabAssigned("window.cornerToolToggle = () =>")};`;
  const api = new Function("sc", `with(sc){ ${src}
    return { soleEditTarget, toggleAnchorEdit, cornerToolToggle }; }`)(sc);
  return { api, sc, log };
}

/* The exact shape Outline Stroke leaves behind on a filled shape: the body with
   its stroke removed, plus the ring, grouped, and BOTH selected. */
const constOfW0 = name => {
  const m = pro.match(new RegExp(`const ${name} = ([^;]+);`));
  if (!m) throw new Error(`${name} not found`);
  return `const ${name} = ${m[1]};`;
};

const outlined = () => [
  { id: 1, type: "rect", x: 0, y: 0, w: 100, h: 60, fill: "#f00", stroke: "none", strokeW: 0, grp: "g9" },
  { id: 2, type: "path", x: 0, y: 0, w: 100, h: 60, fill: "#000", subpaths: [], grp: "g9" },
];

/* ---------- soleEditTarget ---------- */

t("one selected shape resolves to itself", () => {
  const { api } = page(outlined(), [1]);
  a(api.soleEditTarget().id === 1, "a single selection stopped resolving");
});

t("a group holding exactly one path resolves to that path", () => {
  // THE REPORTED CASE. Outline Stroke on a shape with a fill leaves body+ring
  // grouped and selects both, so sel.size is 2 from the moment it finishes.
  const { api } = page(outlined(), [1, 2]);
  const got = api.soleEditTarget();
  a(got && got.id === 2, `expected the ring (id 2), got ${got ? got.id : "null"}`);
});

t("two paths in one group is ambiguous and resolves to nothing", () => {
  // Outlining a PATH that had a fill gives two paths. Picking one would be a
  // guess; the caller says how to disambiguate instead.
  const two = outlined();
  two[0].type = "path";
  const { api } = page(two, [1, 2]);
  a(api.soleEditTarget() === null, "it picked one of two equally good candidates");
});

t("shapes in different groups resolve to nothing", () => {
  const s = outlined();
  s[1].grp = "gOther";
  const { api } = page(s, [1, 2]);
  a(api.soleEditTarget() === null, "an arbitrary multi-selection was treated as a group");
});

t("an ungrouped multi-selection resolves to nothing", () => {
  const s = outlined();
  delete s[0].grp; delete s[1].grp;
  const { api } = page(s, [1, 2]);
  a(api.soleEditTarget() === null, "two loose shapes resolved to one");
});

t("CONTROL: the old resolver really did give up on this selection", () => {
  /* Every test above fails against the original file with "soleEditTarget not
     found", which proves only that the function is new — not that it fixes
     anything. So the ORIGINAL expression is reproduced here verbatim and shown
     to answer null for the exact selection Outline Stroke leaves behind. That
     is the bug, pinned in the file, and it is what makes the assertions above
     mean something.

     It also fixes the shape of the report: the same expression answers
     correctly for a stroke-only shape, because there Outline Stroke replaces
     the shape in place and the selection stays a single path. Which is why "C
     doesn't work after Outline Stroke" looked intermittent. */
  const old = (shapes, selIds) => {
    const sel = new Set(selIds);
    const byId = id => shapes.find(s => s.id === id);
    return sel.size === 1 ? byId([...sel][0]) : null;          // as shipped before
  };
  const filled = outlined();
  a(old(filled, [1, 2]) === null,
    "the original expression handled the group, so this control is measuring nothing");

  const { api } = page(filled, [1, 2]);
  a(api.soleEditTarget() !== null, "the new resolver still gives up on it");

  // The stroke-only case: one path, and the old code was fine.
  const strokeOnly = [{ id: 5, type: "path", x: 0, y: 0, w: 10, h: 10, subpaths: [] }];
  a(old(strokeOnly, [5]) !== null, "the old code was never broken for a lone path");
});

/* ---------- the two entry points ---------- */

t("Shift+C reaches anchor editing on a freshly outlined shape", () => {
  // THE BUG: toggleAnchorEdit(sel.size===1 ? … : null) handed in null, and its
  // first line was `if (!one) return false;` — no toast, no history, nothing on
  // screen. Indistinguishable from a dead key.
  const { api, sc } = page(outlined(), [1, 2]);
  const ok = api.toggleAnchorEdit(api.soleEditTarget());
  a(ok === true, "anchor editing refused a group whose ring is unambiguous");
  a(sc.pathEditId === 2, `anchor editing opened on ${sc.pathEditId}, expected the ring`);
});

t("C resolves a freshly outlined group instead of dying silently", () => {
  /* The Wave 0 fix this file exists for was `soleEditTarget` resolving the
     body+ring group that Outline Stroke leaves selected. That still holds.
     What CHANGED is what C does once it has resolved: it used to fall through
     to anchor editing, which made one key mean two things depending on shape
     type. It now stays the corner tool and, when the resolved path has no
     roundable corner, points at the key that does edit anchors. Silence — the
     actual bug reported — is still gone, which is what this asserts. */
  const { api, sc, log } = page(outlined(), [1, 2]);
  a(api.soleEditTarget()?.id === 2, "the group no longer resolves to the ring");
  api.cornerToolToggle();
  const said = log.toasts.join(" ");
  a(said.length > 0, "C said nothing at all — the original bug");
  a(/Shift\+C/.test(said), `C didn't point at the anchor key: "${said}"`);
  a(sc.pathEditId == null, "C opened anchor editing — that is Shift+C's job now");
});

t("Shift+C still opens anchor editing on that same ring", () => {
  // The capability C stopped doing has to still exist somewhere, or this was a
  // removal dressed up as a fix.
  const { api, sc } = page(outlined(), [1, 2]);
  a(api.toggleAnchorEdit(api.soleEditTarget()) === true, "Shift+C refused the ring");
  a(sc.pathEditId === 2, `anchor editing opened on ${sc.pathEditId}, expected the ring`);
});

t("C no longer claims to have turned on diamonds that cannot draw", () => {
  /* The corner widgets are emitted inside `if (sel.size === 1)`, so flipping
     the flag on a multi-selection drew nothing while the toast said "drag the
     diamonds". That is worse than silence: it says the tool is on. */
  const s = outlined();
  s[0].type = "rect"; s[1].type = "rect";          // two primitives, nothing to resolve to
  const { api, sc, log } = page(s, [1, 2]);
  api.cornerToolToggle();
  a(sc.cornerToolOn === false, "the corner tool turned itself on for a 2-shape selection");
  const said = log.toasts.join(" ");
  a(!/drag the diamonds/i.test(said), `it promised diamonds: "${said}"`);
  a(/Ctrl|⌘/.test(said), `it should name the way in; said: "${said}"`);
});

t("anchor editing with nothing usable says so instead of failing silently", () => {
  const { api, log } = page(outlined(), []);
  api.toggleAnchorEdit(null);
  a(log.toasts.length === 1, `expected one explanation, got ${log.toasts.length}`);
});

t("a single path still toggles OFF on a second press", () => {
  // Guard against the resolver breaking the toggle half of the toggle.
  const { api, sc } = page(outlined(), [2]);
  api.toggleAnchorEdit(api.soleEditTarget());
  a(sc.pathEditId === 2, "first press did not open");
  api.toggleAnchorEdit(api.soleEditTarget());
  a(sc.pathEditId === null, "second press did not close");
});

/* ------------------------------------------------------------------
   Ctrl+D — claimed in the capture phase.
   ------------------------------------------------------------------ */

/** Lift the capture-phase Ctrl+D listener and the real duplicateSel. */
function dupPage() {
  /* Matched on the listener's NAME. The page deliberately gives this one a
     named function expression so that it cannot be confused with the main
     keydown handler, which four other suites lift by searching for a bare
     arrow — see the comment beside it in the page. */
  const head = 'function ctrlDCapture(e){';
  const i = pro.indexOf(head);
  a(i > 0, "the capture-phase Ctrl+D listener is not in the page");
  const s = pro.indexOf("{", i + head.length - 1);
  let d = 0, j = s;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  const body = pro.slice(s, j + 1);
  a(/\}, true\);/.test(pro.slice(j, j + 40)), "the listener is not registered with capture:true");

  const log = { rendered: 0 };
  const sc = {
    state: { shapes: [{ id: 1, type: "rect", x: 100, y: 100, w: 80, h: 60 }], conns: [], nextId: 2 },
    sel: new Set([1]),
    editorActive: null,
    byId(id) { return this.state.shapes.find(s => s.id === id); },
    pushHistory() {}, renderAll() { log.rendered++; },
    /* `dupOffset` asks FCTransform for the last move. The module is loaded by
       the cloud bundle, which is not present here — and it is not present in a
       `file://` build either, so this stub IS the realistic case: no recorded
       move, fall back to the fixed step. */
    window: {},
  };
  /* `carryGroupNames` (and the accessor it calls) came in with 4.6:
     duplicateSel mints a fresh gid for the copy, and without this the copy
     lost the group's name and exported as its raw id. The lifted function
     needs them in scope; the duplication behaviour these tests measure is
     unchanged. */
  // `duplicateSel` now steps by the LAST MOVE rather than a fixed 24,24, so it
  // needs the helper that reads it.
  const fn = new Function("sc", `with(sc){ ${grab("dupOffset")} ${grab("duplicateSel")}
    ${grab("carryGroupNames")} ${grab("groupNames")}
    ${grab("carryGroupParents")} ${grab("groupParents")} ${grab("groupParentOf")} ${grab("groupChain")}
    const GROUP_MAX_DEPTH = 32;
    return (e) => ${body}; }`)(sc);
  const fire = init => {
    const e = { key: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false,
                target: { tagName: "BODY" }, ...init,
                preventDefault() { e._prevented = true; },
                stopPropagation() { e._stopped = true; } };
    fn(e);
    return e;
  };
  return { fire, sc };
}

t("plain Ctrl+D duplicates before any module can see the key", () => {
  /* Reported as "Ctrl+D just moves a shape around". Pro's own branch is in the
     BUBBLE phase; flowcraft-transform.js listens on the same target with
     capture:true, and a capture listener there both runs first and can end the
     event with stopPropagation() — at which point the bubble branch is never
     reached, so its `defaultPrevented` guard never gets to run. Claiming the
     key here, from a classic script that is guaranteed to register before any
     deferred module, is what makes that impossible. */
  const { fire, sc } = dupPage();
  const e = fire({ key: "d", ctrlKey: true });
  a(sc.state.shapes.length === 2, `expected a copy; shapes: ${sc.state.shapes.length}`);
  const [orig, copy] = sc.state.shapes;
  a(orig.x === 100 && orig.y === 100, "the original moved — this is the reported bug");
  a(copy.x === 124 && copy.y === 124, `the copy landed at ${copy.x},${copy.y}`);
  a([...sc.sel].join() === "2", "the copy should end up selected");
  a(e._prevented && e._stopped, "it must claim the key, or the module still gets a turn");
});

t("Cmd+D works the same, for macOS", () => {
  const { fire, sc } = dupPage();
  fire({ key: "D", metaKey: true });
  a(sc.state.shapes.length === 2, "Cmd+D did not duplicate");
});

t("Ctrl+Alt+D is left alone for Transform Again", () => {
  const { fire, sc } = dupPage();
  const e = fire({ key: "d", ctrlKey: true, altKey: true });
  a(sc.state.shapes.length === 1, "Ctrl+Alt+D duplicated as well as repeating");
  a(!e._stopped, "it swallowed the key the transform module needs");
});

t("Ctrl+Shift+D is left alone for step and repeat", () => {
  const { fire, sc } = dupPage();
  const e = fire({ key: "D", ctrlKey: true, shiftKey: true });
  a(sc.state.shapes.length === 1, "step-and-repeat opened with a stray copy behind it");
  a(!e._stopped, "it swallowed the key the transform module needs");
});

t("Ctrl+D in a text field belongs to the field", () => {
  const { fire, sc } = dupPage();
  fire({ key: "d", ctrlKey: true, target: { tagName: "INPUT" } });
  a(sc.state.shapes.length === 1, "typing in a panel field stamped a duplicate on the canvas");
});

t("Ctrl+D while editing a label does not duplicate", () => {
  const { fire, sc } = dupPage();
  sc.editorActive = { id: 1 };
  fire({ key: "d", ctrlKey: true });
  a(sc.state.shapes.length === 1, "it duplicated the shape being typed into");
});

t("Ctrl+D with an empty selection stands aside", () => {
  // Nothing to duplicate, so don't claim the key — let the browser have it.
  const { fire, sc } = dupPage();
  sc.sel = new Set();
  const e = fire({ key: "d", ctrlKey: true });
  a(sc.state.shapes.length === 1, "it duplicated with nothing selected");
  a(!e._stopped, "it claimed a key it had no use for");
});

t("a plain d is not a duplicate", () => {
  const { fire, sc } = dupPage();
  fire({ key: "d" });
  a(sc.state.shapes.length === 1, "an unmodified letter duplicated the selection");
});

/* ---------- the label that advertised the old key ---------- */

t("a line can be flipped from the panel, not only from the keyboard", () => {
  /* Reported from use: "I can't find the horizontal and vertical flip for a
     line". The buttons were inline in the Fill & border section, which
     `showBody` switches OFF for a selection of lines — while Shift+H and
     Shift+V worked on a line the whole time. One function now, used in both
     sections, so they cannot drift apart again. */
  a(/function flipRow\(\)/.test(pro), "the flip row is still inline and cannot be shared");
  a((pro.match(/\$\{flipRow\(\)\}/g) || []).length === 2,
    "the flip row is not in both the Line and Fill & border panels");
  const line = pro.slice(pro.indexOf('html += `<div class="fsec"><h4>Line</h4>'));
  const end = line.indexOf('if (showBody)');
  a(/\$\{flipRow\(\)\}/.test(line.slice(0, end)), "the Line panel has no flip buttons");
  const row = pro.match(/function flipRow\(\)\{[\s\S]*?\n\}/)[0];
  a(/data-flip="h"/.test(row) && /data-flip="v"/.test(row), "the row lost a direction");
});

t("Ctrl+D steps by the LAST MOVE, not a fixed 24", () => {
  /* Reported from use: Alt+drag a copy into place, press Ctrl+D, and the
     spacing you had just set by hand was thrown away for a fixed 24,24.
     This does NOT bring back the old Transform Again binding — Ctrl+D still
     always duplicates (bug 0.C). Only the OFFSET comes from the last drag. */
  const recorded = [];
  const run = last => {
    const sc = {
      state: { shapes: [{ id: 1, type:"rect", x:100, y:100, w:80, h:60 }], conns: [], nextId: 2 },
      sel: new Set([1]), byId(id){ return this.state.shapes.find(s => s.id === id); },
      pushHistory(){}, renderAll(){}, carryGroupNames(){},
      window: { FCTransform: { lastMove: () => last,
                               record: (dx,dy,dup) => recorded.push([dx,dy,dup]) } },
    };
    new Function("sc", `with(sc){ ${grab("dupOffset")} ${grab("duplicateSel")} duplicateSel(); }`)(sc);
    const copy = sc.state.shapes[1];
    return [copy.x - 100, copy.y - 100];
  };
  a(String(run({ dx:200, dy:-40, duplicated:true })) === "200,-40",
    `expected the recorded step, got ${run({ dx:200, dy:-40, duplicated:true })}`);
  a(String(run(null)) === "24,24", `with nothing recorded it should fall back to 24,24`);
  // A sub-pixel jiggle is not a spacing anyone set on purpose.
  a(String(run({ dx:0.2, dy:0, duplicated:false })) === "24,24",
    "a stray sub-pixel move became the duplicate step");
  // And the step is re-recorded, so a run of Ctrl+D marches evenly.
  a(recorded.some(r => r[0] === 200 && r[1] === -40),
    "the step was not kept — a second Ctrl+D would revert to 24");
});

t("the command palette no longer calls Transform Again Ctrl+D", () => {
  /* Fourth documented-but-wrong shortcut found in this repo. The three before
     it were Ctrl+Shift+8, Shift+H and the help table's Ctrl+D row. */
  const cloud = readFileSync(new URL("../flowcraft-cloud-ui-pro.js", import.meta.url), "utf8");
  const m = /label:\s*"Transform again \(([^)]*)\)/.exec(cloud);
  a(m, "the Transform Again palette entry is gone");
  a(m[1] === "Ctrl+Alt+D", `the palette still advertises ${m[1]}`);
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);

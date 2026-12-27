/* Ctrl+C over the panel copies the SHAPES, not the words you highlighted — N+67.
 *
 * REPORTED FROM A BROWSER: selecting the words "Lettering effect" in a panel
 * and pressing Ctrl+C put this on the clipboard instead —
 *
 *     FlowCraftPro/clip-v1:{"shapes":[{"id":3422,"type":"text", …
 *
 * MEASURED. The keydown handler disarms itself when focus is in a FIELD:
 *
 *     const inField = tag==="INPUT" || tag==="SELECT" || tag==="TEXTAREA"
 *                     || e.target.isContentEditable;
 *
 * A highlighted run of text in a <label> or an <h4> is none of those. So
 * `copySel()` ran, overwrote the system clipboard with the shape payload, and
 * `e.preventDefault()` stopped the browser from doing the copy the user had
 * actually asked for. Ctrl+X was worse in the same way: it overwrote the
 * clipboard AND deleted the selected shapes.
 *
 * Focus is the wrong question. A text selection is not focus — you can
 * highlight words with nothing focused at all. The right question is whether
 * there is a live, non-empty selection sitting OUTSIDE the canvas.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   behaviour ...... copy and cut with panel text highlighted
 *   does not exist .. uiTextSelected
 *   green guards ... copy still works with nothing highlighted, with a
 *                    COLLAPSED caret, with a selection on the canvas itself,
 *                    and every other shortcut is untouched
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
const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
/* The handler is a listener body, not a function — lift it by its landmark. */
const keydownBody = () => {
  const head = 'window.addEventListener("keydown", e => {';
  const i = pro.indexOf(head);
  if (i < 0) throw new Error("the keydown handler moved");
  const s = pro.indexOf("{", i + head.length - 1);
  let d = 0, j = s;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(s, j + 1);
};

/* A page with just enough of the shortcut surface to press a key against.
   `copySel`, `cutSel` and the rest are RECORDED rather than run — what is being
   measured is which of them the handler reaches, not what they then do. */
function page(opts){
  const o = opts || {};
  const log = { called: [], prevented: 0 };
  const stub = n => (...args) => { log.called.push(n); return args; };
  const svg = { contains: el => !!(el && el.onCanvas), style: {} };
  const sel = new Set(o.sel || [1, 2]);
  const scope = {
    editorActive: false, modalUp: false, spaceDown: false, sbMode: false,
    sel, selConn: null, svg,
    state: { shapes: [{ id: 1, type: "rect" }, { id: 2, type: "rect" }], conns: [] },
    byId: id => scope.state.shapes.find(s => s.id === id),
    document: { activeElement: null },
    window: {
      getSelection: () => o.selection === undefined ? null : o.selection,
    },
  };
  for (const n of ["copySel", "cutSel", "pasteClip", "undo", "redo", "deleteSel",
                   "selectAllShapes", "selectInverse", "duplicateSel", "compoundPath",
                   "releaseCompound", "outlineStroke", "outlineText", "swapFillStroke",
                   "defaultFillStroke", "toast", "renderAll", "renderOverlay", "pushHistory",
                   "groupSel", "ungroupSel", "joinPaths", "cancelEditor", "nudgeSel"])
    scope[n] = stub(n);
  scope.uiTextSelected = undefined;                     // filled by the lift below
  const src = `${grab("uiTextSelected")}\n const handler = e => ${keydownBody()}; return { handler, uiTextSelected };`;
  let api;
  try { api = new Function("scope", `with(scope){ ${src} }`)(scope); }
  catch (err){ throw new Error("the handler would not lift: " + err.message); }
  const press = (key, mods) => {
    const e = Object.assign({ key, code: "Key" + key.toUpperCase(), ctrlKey: false, metaKey: false,
      shiftKey: false, altKey: false, target: o.target || { tagName: "DIV", isContentEditable: false },
      preventDefault(){ log.prevented++; }, stopPropagation(){} }, mods || {});
    try { api.handler(e); } catch (err){ log.called.push("THREW:" + err.message); }
    return log;
  };
  return { api, press, log, scope };
}

/* A selection object shaped like the one a browser hands back. */
const selectionOf = (text, onCanvas) => ({
  isCollapsed: !text,
  anchorNode: { nodeType: 3, parentElement: { onCanvas: !!onCanvas } },
  toString: () => text,
});

/* ---- CONTROL: the harness really does drive the copy branch -------------- */
t("CONTROL: Ctrl+C with nothing highlighted still reaches copySel", () => {
  const { press, log } = page({ selection: null });
  press("c", { ctrlKey: true });
  a(log.called.includes("copySel"), `Ctrl+C reached ${JSON.stringify(log.called)}`);
  a(log.prevented === 1, `the default was prevented ${log.prevented} times, expected once`);
});

/* ---- RED, behaviour ----------------------------------------------------- */
t("Ctrl+C leaves highlighted PANEL text to the browser", () => {
  const { press, log } = page({ selection: selectionOf("Lettering effect", false) });
  press("c", { ctrlKey: true });
  a(!log.called.includes("copySel"),
    "the shape payload was written over the words the user highlighted");
  a(log.prevented === 0,
    "the browser's own copy was cancelled, so nothing reached the clipboard at all");
});

t("Ctrl+X does not delete shapes because some panel text happens to be highlighted", () => {
  /* Worse than the copy case: it overwrote the clipboard AND removed the
     shapes, so the copy the user asked for failed and their work went with it. */
  const { press, log } = page({ selection: selectionOf("Lettering effect", false) });
  press("x", { ctrlKey: true });
  a(!log.called.includes("cutSel"), "shapes were cut while the user was copying a word");
  a(log.prevented === 0, "the browser's own cut was cancelled");
});

t("uiTextSelected answers for the cases that separate a selection from focus", () => {
  const { api } = page({});
  a(api.uiTextSelected(() => selectionOf("Lettering effect", false)) === true,
    "highlighted panel text was not recognised");
  a(api.uiTextSelected(() => selectionOf("", false)) === false,
    "a collapsed caret counts as a selection");
  a(api.uiTextSelected(() => null) === false, "a missing selection object threw or answered yes");
  a(api.uiTextSelected(() => selectionOf("   ", false)) === false,
    "whitespace counts as text worth copying");
  a(api.uiTextSelected(() => selectionOf("some label", true)) === false,
    "a selection inside the CANVAS disarmed the shape copy");
  /* A browser that refuses to hand a selection over must not take Ctrl+C with
     it. Nothing else here makes the guard throw, so removing the catch
     survived the whole suite. */
  a(api.uiTextSelected(() => { throw new Error("blocked by the browser"); }) === false,
    "a throwing getSelection took the shortcut down with it");
  a(api.uiTextSelected(() => ({ isCollapsed: false, anchorNode: null, toString: () => "x" })) === false,
    "a selection with no anchor node was treated as UI text");
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: a COLLAPSED caret in the panel does not block copying shapes", () => {
  /* Clicking once in the UI leaves a collapsed selection behind on some
     browsers. Treating that as "the user is copying text" would break Ctrl+C
     for the rest of the session. */
  const { press, log } = page({ selection: selectionOf("", false) });
  press("c", { ctrlKey: true });
  a(log.called.includes("copySel"), "a bare caret stopped the shape copy");
});

t("GUARD: text highlighted ON THE CANVAS still copies shapes", () => {
  /* Dragging over a shape's label can leave an SVG text selection. That is the
     canvas, not the UI, and Ctrl+C there means what it always meant. */
  const { press, log } = page({ selection: selectionOf("Double-click to edit", true) });
  press("c", { ctrlKey: true });
  a(log.called.includes("copySel"), "a selection on the canvas blocked the shape copy");
});

t("GUARD: typing in a field is still handled by the field, as before", () => {
  const { press, log } = page({ selection: selectionOf("Lettering effect", false),
                                target: { tagName: "INPUT", isContentEditable: false } });
  press("c", { ctrlKey: true });
  a(!log.called.includes("copySel"), "a field's own copy was overridden");
  a(log.prevented === 0, "a field's own copy was cancelled");
});

t("GUARD: every other shortcut is untouched by a live text selection", () => {
  const sels = { selection: selectionOf("Lettering effect", false) };
  for (const [key, mods, want] of [
    ["z", { ctrlKey: true }, "undo"],
    ["y", { ctrlKey: true }, "redo"],
    /* Ctrl+V is deliberately NOT here: its branch reads `penMode`, which this
       harness does not stub, and stubbing every variable the whole handler
       touches would turn the fixture into a second copy of the page. Undo and
       redo sit in the same if-chain and reach it the same way. */
  ]){
    const { press, log } = page(sels);
    press(key, mods);
    a(log.called.includes(want),
      `Ctrl+${key} reached ${JSON.stringify(log.called)} instead of ${want}`);
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* The export menu — one toolbar control instead of four.
 *
 * Poster's toolbar carried ⬇ PNG, ⤓ PDF and 🖨 Print as separate buttons, and
 * the preset dialog (SVG, sizes, transparent) had no button at all: it was
 * reachable only through Ctrl+K, which is why it went unnoticed for as long as
 * it did. This folds all four into one dropdown.
 *
 * The four ids and their handlers are KEPT. `flowcraft-cloud-ui.js` finds the
 * preset dialog by `document.querySelector("#fcExportBtn")` at module
 * evaluation, and four suites pin `$("#printBtn").onclick`; moving the buttons
 * inside a panel satisfies both, where renaming them would not.
 *
 * Rule 96 — the menu controller is RUN, not grepped. Three sabotages walked
 * through a source-grep of the last wrapper this project wrote, and a
 * dropdown is the same shape of code: a handler registered on an element,
 * where "is the string present" and "does the branch run" are different
 * questions.
 *
 * What this CANNOT cover, and a browser must: that the panel lands on screen
 * rather than off the right edge, and that it is legible over the canvas.
 *
 * Run against a different build with:  FC_POSTER=… node export-menu.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL(process.env.FC_POSTER || "../flowcraft-poster.html", import.meta.url), "utf8");
const grab = (src, n) => {
  let i = src.indexOf(`\nfunction ${n}(`);
  if (i < 0) i = src.indexOf(`\nasync function ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
const ITEMS = ["pngBtn", "pdfBtn", "printBtn", "fcExportBtn"];
const menuMarkup = () => {
  const i = poster.indexOf('<div id="exportMenu"');
  a(i > 0, "there is no #exportMenu in this build");
  const j = poster.indexOf("\n</div>", i);
  a(j > i, "#exportMenu is never closed");
  return poster.slice(i, j + 7);
};

/* ---------------- 1. the markup ---------------- */

t("one trigger replaces the four separate toolbar buttons", () => {
  const m = /<button[^>]*id="exportBtn"[^>]*>/.exec(poster);
  a(m, "there is no #exportBtn trigger");
  a(/aria-haspopup="menu"/.test(m[0]), "the trigger does not announce itself as a menu");
  a(/aria-expanded="false"/.test(m[0]), "the trigger has no initial aria-expanded state");
  a(/aria-controls="exportMenu"/.test(m[0]), "the trigger is not tied to the panel it opens");
});

/* The point of the change: the items live in the panel, not loose in the bar.
   Checked as a positive AND as an absence, because "the id exists somewhere"
   is satisfied by a build where nothing moved at all. */
t("all four export actions moved inside the panel and left the toolbar", () => {
  const menu = menuMarkup();
  const bar = poster.slice(0, poster.indexOf('<div id="exportMenu"'));
  for (const id of ITEMS){
    a(menu.includes(`id="${id}"`), `#${id} is not in the export menu`);
    a(!bar.includes(`id="${id}"`), `#${id} is still a loose toolbar button as well as a menu item`);
  }
});

/* Regression guard. Four suites pin `$("#printBtn").onclick`, and
   flowcraft-cloud-ui.js finds the preset dialog by querySelector on
   #fcExportBtn at module evaluation — a rename breaks both silently. */
t("every id and handler survives the move", () => {
  for (const id of ["pngBtn", "pdfBtn", "printBtn"])
    a(new RegExp(`\\$\\("#${id}"\\)\\.onclick`).test(poster), `#${id} lost its handler`);
  a(/id="fcExportBtn"/.test(poster),
    "#fcExportBtn is gone — flowcraft-cloud-ui.js will not wire the preset dialog");
});

t("the panel is hidden until it is opened", () => {
  a(/#exportMenu\{[^}]*display:none/.test(poster), "the panel has no hidden default state");
  a(/#exportMenu\.open\{[^}]*display:block/.test(poster), "the panel has no open state");
});

/* A fixed-position panel left open when window.print() fires is painted onto
   the page. The existing rule already hides #appsMenuX for exactly this
   reason; the new panel has to join it or 🖨 Print prints its own menu. */
t("the print stylesheet hides the panel", () => {
  const m = /#topbar,[^{]*\{display:none !important\}/.exec(poster);
  a(m, "the print stylesheet's hidden-chrome rule is not in this build");
  a(/#appsMenuX/.test(m[0]), "the rule no longer hides the apps menu — wrong rule matched");
  a(/#exportMenu/.test(m[0]),
    "the export panel is not hidden in print — a print taken with it open paints the menu");
});

/* ---------------- 2. the controller, RUN ---------------- */

/* Rule 8 — the fake refuses what a real node would refuse, so a controller
   that reaches for something it should not throws rather than passing. */
function fakeDoc(){
  const listeners = { document: {} };
  const mk = (id) => {
    const el = {
      id, _cls: new Set(), _attr: {}, style: {}, focused: 0, _on: {},
      classList: {
        add: c => el._cls.add(c), remove: c => el._cls.delete(c),
        contains: c => el._cls.has(c),
        toggle: (c, force) => { if (force === undefined) throw new Error("toggle without an explicit force is ambiguous here");
                                force ? el._cls.add(c) : el._cls.delete(c); return force; },
      },
      setAttribute: (k, v) => { if (typeof v !== "string") throw new Error("setAttribute got a non-string"); el._attr[k] = v; },
      getAttribute: k => el._attr[k],
      addEventListener: (ev, fn, opts) => { (el._on[ev] = el._on[ev] || []).push({ fn, capture: opts === true || (opts && opts.capture) }); },
      getBoundingClientRect: () => ({ top: 40, bottom: 68, left: 900, right: 960 }),
      contains: n => n === el || (n && n.__parent === el),
      focus: () => { el.focused++; },
      closest: sel => (sel === "button" ? el : null),
      fire: (ev, extra) => (el._on[ev] || []).forEach(l => l.fn({
        target: el, stopPropagation(){}, preventDefault(){}, ...extra })),
    };
    return el;
  };
  const btn = mk("exportBtn"), menu = mk("exportMenu");
  const item = mk("pdfBtn"); item.__parent = menu;
  const doc = {
    addEventListener: (ev, fn) => { (listeners.document[ev] = listeners.document[ev] || []).push(fn); },
    fire: (ev, target, extra) => (listeners.document[ev] || []).forEach(fn => fn({ target, ...extra })),
  };
  return { btn, menu, item, doc };
}
function wire(){
  const d = fakeDoc();
  const env = {
    $: sel => ({ "#exportBtn": d.btn, "#exportMenu": d.menu })[sel] ?? null,
    document: d.doc,
    innerWidth: 1400,
  };
  const keys = Object.keys(env);
  new Function(...keys, grab(poster, "wireExportMenu") + "\nwireExportMenu();")(...keys.map(k => env[k]));
  return d;
}
const isOpen = d => d.menu.classList.contains("open");

t("clicking the trigger opens the panel and says so to a screen reader", () => {
  const d = wire();
  a(!isOpen(d), "the panel starts open");
  d.btn.fire("click");
  a(isOpen(d), "clicking the trigger did not open the panel");
  a(d.btn.getAttribute("aria-expanded") === "true", "aria-expanded was not updated on open");
  a(/px$/.test(String(d.menu.style.top || "")), `the panel was never positioned: top is ${d.menu.style.top}`);
});

t("clicking the trigger again closes it", () => {
  const d = wire();
  d.btn.fire("click"); d.btn.fire("click");
  a(!isOpen(d), "the trigger does not toggle");
  a(d.btn.getAttribute("aria-expanded") === "false", "aria-expanded was not updated on close");
});

/* The item handler has to run in the CAPTURE phase. 🖨 Print calls
   window.print(), which paints synchronously — a close registered in the
   bubble phase runs after it, so the printed page carries the open menu. */
t("choosing an item closes the panel BEFORE the item's own handler runs", () => {
  const d = wire();
  d.btn.fire("click");
  const l = (d.menu._on.click || []);
  a(l.length > 0, "nothing listens for a choice inside the panel");
  a(l.some(x => x.capture),
    "the panel closes in the bubble phase — window.print() would fire with the menu still open");
  d.menu.fire("click", { target: d.item });
  a(!isOpen(d), "choosing an item left the panel open");
});

t("a click outside closes the panel", () => {
  const d = wire();
  d.btn.fire("click");
  d.doc.fire("pointerdown", { id: "elsewhere", __parent: null });
  a(!isOpen(d), "the panel survives a click outside it");
});

/* The dismissal listens on POINTERDOWN, which fires before click. A handler
   that closes on every pointerdown regardless of target would therefore hide
   the panel before an item's own click could land — leaving every item in the
   menu unclickable, while "a click outside closes it" stayed green. Both
   halves have to be asserted. */
t("a pointerdown inside the panel or on the trigger leaves it open", () => {
  const d = wire();
  d.btn.fire("click");
  d.doc.fire("pointerdown", d.item);
  a(isOpen(d), "a pointerdown inside the panel closed it — the items would be unclickable");
  d.doc.fire("pointerdown", d.btn);
  a(isOpen(d), "a pointerdown on the trigger closed the panel before its own click ran");
});

/* Escape must also return focus, or a keyboard user is left on a control that
   no longer exists on screen. */
t("Escape closes the panel and returns focus to the trigger", () => {
  const d = wire();
  d.btn.fire("click");
  d.doc.fire("keydown", d.menu, { key: "Escape" });
  a(!isOpen(d), "Escape does not close the panel");
  a(d.btn.focused === 1, `focus was returned ${d.btn.focused} times, not once`);
  a(d.btn.getAttribute("aria-expanded") === "false", "aria-expanded is stale after Escape");
});

t("Escape on a closed panel does not steal focus", () => {
  const d = wire();
  d.doc.fire("keydown", d.menu, { key: "Escape" });
  a(d.btn.focused === 0, "Escape moved focus while the panel was already closed");
});

/* Rule 97 — "not applicable" is a third outcome. A build without the panel
   must not throw at load and take every later handler with it. */
t("the controller leaves a page without the panel alone", () => {
  const env = { $: () => null, document: { addEventListener(){} }, innerWidth: 1400 };
  const keys = Object.keys(env);
  new Function(...keys, grab(poster, "wireExportMenu") + "\nwireExportMenu();")(...keys.map(k => env[k]));
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

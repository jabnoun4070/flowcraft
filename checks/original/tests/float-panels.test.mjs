/* Floating tool panels.

   The right-hand panel had grown to 25 sections. Any section can now be floated
   out into a draggable, resizable window that persists across reloads.

   The one design decision everything else depends on: a floated section STAYS A
   CHILD OF #format and only becomes position:fixed. renderFormat wires ~57
   listener sets through fmt.querySelector*, so a section relocated to
   document.body would come back with every control dead — the panel would look
   right and do nothing, which is the worst possible failure for this feature.
   The first test below is that constraint, asserted directly.

   These run against a small DOM stand-in rather than a real browser, so what
   they cover is the bookkeeping: keying, clamping, persistence, and the
   pop/dock lifecycle. What they CANNOT cover is whether it looks and feels
   right — that needs eyes. */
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

/* ---------- the load-bearing constraint ---------- */

t("a floated section is never moved out of #format", () => {
  const src = grab("applyFloatPanels") + grab("floatDrag") + grab("floatWatchResize");
  a(!/document\.body\.appendChild|body\.append\(|\.appendChild\(sec\)/.test(src),
    "a section is being re-parented — renderFormat's ~57 fmt.querySelector* bindings would come back dead");
  a(/classList\.add\("fpop"\)/.test(src), "nothing applies the floating class");
  a(/position:fixed/.test(pro.slice(pro.indexOf(".fsec.fpop{"), pro.indexOf(".fsec.fpop{") + 300)),
    ".fsec.fpop isn't position:fixed, so it would still sit in the sidebar's flow");
});

t("no ancestor of #format creates a containing block that would trap a fixed child", () => {
  // position:fixed escapes overflow clipping ONLY if no ancestor sets transform,
  // filter, will-change or perspective. #format sets overflow-y:auto, so this is
  // the property the whole approach rests on.
  const css = pro.slice(pro.indexOf("#format{"), pro.indexOf("#format{") + 260);
  a(!/transform|filter|will-change|perspective/.test(css),
    "#format now sets a containing-block property — floated panels would be clipped by its overflow");
});

/* ---------- a DOM stand-in ---------- */

function fakeDom() {
  const listeners = [];
  const mkEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), children: [], dataset: {}, style: {},
      _text: "", _cls: new Set(), type: "", title: "", id: "",
      get className() { return [...el._cls].join(" "); },
      set className(v) { el._cls = new Set(String(v).split(/\s+/).filter(Boolean)); },
      classList: { add: c => el._cls.add(c), remove: c => el._cls.delete(c), contains: c => el._cls.has(c) },
      get textContent() { return el._text + el.children.map(c => c.textContent).join(""); },
      set textContent(v) { el._text = String(v); el.children = []; },
      set innerHTML(v) { el._text = String(v).replace(/<[^>]*>/g, ""); },
      appendChild: c => { el.children.push(c); c.parentNode = el; return c; },
      insertBefore: (c, ref) => { el.children.unshift(c); c.parentNode = el; return c; },
      addEventListener: (ev, fn) => listeners.push({ el, ev, fn }),
      querySelector: sel => el.children.find(c => matches(c, sel)) || null,
      getBoundingClientRect: () => ({ left: +(el.style.left || "0").replace("px", ""), top: +(el.style.top || "0").replace("px", "") }),
      offsetWidth: 268, offsetHeight: 200, parentNode: null,
    };
    return el;
  };
  const matches = (el, sel) => sel === "h4" ? el.tagName === "H4" : el._cls.has(sel.replace(".", ""));
  const fmt = mkEl("div");
  fmt.secs = [];
  fmt.querySelectorAll = sel => (sel === ".fsec" ? fmt.secs : []);
  Object.defineProperty(fmt, "firstChild", { get: () => fmt.children[0] || null });
  const addSection = heading => {
    const sec = mkEl("div"); sec.className = "fsec";
    const h = mkEl("h4"); h.textContent = heading;
    sec.appendChild(h);
    fmt.secs.push(sec);
    return sec;
  };
  const click = el => listeners.filter(l => l.el === el && l.ev === "click").forEach(l => l.fn({ stopPropagation() {} }));
  const pointerDown = (el, init) => listeners.filter(l => l.el === el && l.ev === "pointerdown")
    .forEach(l => l.fn({ clientX: 0, clientY: 0, target: { closest: () => null }, preventDefault() {}, stopPropagation() {}, ...init }));
  return { fmt, addSection, mkEl, click, pointerDown, listeners };
}

function host(saved) {
  const dom = fakeDom();
  const store = { v: JSON.stringify(saved || {}) };
  let renders = 0;
  /* floatDrag attaches its move/up listeners to `window`, which in the page is
     the global. Route them into the same recorder the elements use. */
  const win = {
    innerWidth: 1440, innerHeight: 900,
    addEventListener: (ev, fn) => dom.listeners.push({ el: win, ev, fn }),
    removeEventListener: (ev, fn) => {
      const i = dom.listeners.findIndex(l => l.el === win && l.ev === ev && l.fn === fn);
      if (i >= 0) dom.listeners.splice(i, 1);
    },
  };
  const src = [
    grab("applyFloatPanels"), grab("floatDrag"), grab("floatWatchResize"), grab("addDockAllRow"),
    'const FLOAT_PANEL_KEY = "fc.floatPanels.v1";',
    'let floatPanels = {}; try { floatPanels = JSON.parse(localStorage.getItem(FLOAT_PANEL_KEY) || "{}") || {}; } catch(err){ floatPanels = {}; }',
    "let floatSaveT = 0;",
    "function saveFloatPanels(){ try { localStorage.setItem(FLOAT_PANEL_KEY, JSON.stringify(floatPanels)); } catch(err){} }",
    "function renderFormat(){ __renders(); }",
    "return { applyFloatPanels, get floatPanels(){ return floatPanels; } };",
  ].join("\n");
  const api = new Function(
    "fmt", "document", "localStorage", "innerWidth", "innerHeight", "ResizeObserver",
    "clearTimeout", "setTimeout", "__renders", "window", src
  )(
    dom.fmt,
    { createElement: tag => dom.mkEl(tag) },
    { getItem: () => store.v, setItem: (_k, v) => { store.v = v; } },
    win.innerWidth, win.innerHeight, undefined,
    () => {}, fn => fn(), () => { renders++; }, win
  );
  return { ...dom, api, store, renders: () => renders };
}

/* ---------- keying ---------- */

t("each section is keyed by its heading, read BEFORE the button is added", () => {
  // The pop button lives inside the h4, so reading textContent afterwards would
  // fold the glyph into the key and no saved layout would ever match again.
  const h = host();
  h.addSection("Blend");
  h.addSection("Radial repeat");
  h.api.applyFloatPanels();
  const keys = h.fmt.secs.map(s => s.dataset.sec);
  a(keys[0] === "blend", `first key is "${keys[0]}", expected "blend"`);
  a(keys[1] === "radial repeat", `second key is "${keys[1]}", expected "radial repeat"`);
  a(!keys.some(k => /⇱|✕/.test(k)), "the pop glyph leaked into a key");
});

t("duplicate headings get distinct keys, so two panels can't fight over one slot", () => {
  const h = host();
  h.addSection("Position & size");
  h.addSection("Position & size");
  h.addSection("Position & size");
  h.api.applyFloatPanels();
  const keys = h.fmt.secs.map(s => s.dataset.sec);
  a(new Set(keys).size === 3, `three identical headings produced ${new Set(keys).size} distinct keys`);
  a(keys[0] === "position & size" && keys[1] === "position & size#2", `got ${keys.join(", ")}`);
});

t("heading whitespace is normalised, so template indentation can't change a key", () => {
  const h = host();
  h.addSection("  Fill &\n   stroke  ");
  h.api.applyFloatPanels();
  a(h.fmt.secs[0].dataset.sec === "fill & stroke", `got "${h.fmt.secs[0].dataset.sec}"`);
});

/* ---------- pop and dock ---------- */

t("the ⇱ floats a section and the ✕ docks it again", () => {
  const h = host();
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  const btn = sec.children[0].children.find(c => c._cls.has("popbtn"));
  a(btn, "no pop button was added to the heading");
  a(btn.textContent === "⇱", `button shows "${btn.textContent}" while docked`);
  h.click(btn);
  a(h.api.floatPanels.blend, "clicking ⇱ didn't float the section");
  a(h.renders() === 1, "it didn't re-render the panel");

  const h2 = host({ blend: { x: 300, y: 200, w: 268, h: 220 } });
  const sec2 = h2.addSection("Blend");
  h2.api.applyFloatPanels();
  a(sec2.classList.contains("fpop"), "a saved panel didn't come back floating");
  const btn2 = sec2.children[0].children.find(c => c._cls.has("popbtn"));
  a(btn2.textContent === "✕", `button shows "${btn2.textContent}" while floating`);
  h2.click(btn2);
  a(!h2.api.floatPanels.blend, "clicking ✕ didn't dock it");
});

t("a floated section gets its saved position and size back", () => {
  const h = host({ blend: { x: 420, y: 260, w: 320, h: 240 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  a(sec.style.left === "420px", `left is ${sec.style.left}`);
  a(sec.style.top === "260px", `top is ${sec.style.top}`);
  a(sec.style.width === "320px", `width is ${sec.style.width}`);
  a(sec.style.height === "240px", `height is ${sec.style.height}`);
});

t("a docked section is left completely alone", () => {
  const h = host();
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  a(!sec.classList.contains("fpop"), "a docked section was given the floating class");
  a(!sec.style.left && !sec.style.width, "a docked section had positioning forced on it");
});

/* ---------- clamping ---------- */

t("a panel saved off the right edge is pulled back on screen", () => {
  // A layout built on a wide monitor, reopened on a laptop, would otherwise
  // leave the panel unreachable — and there'd be no way to get it back.
  const h = host({ blend: { x: 5000, y: 300, w: 268, h: 200 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  a(parseFloat(sec.style.left) <= 1440 - 268, `left is ${sec.style.left} on a 1440px viewport`);
});

t("a panel saved above or left of the viewport is pulled back too", () => {
  const h = host({ blend: { x: -900, y: -400, w: 268, h: 200 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  a(parseFloat(sec.style.left) >= 4, `left is ${sec.style.left}`);
  a(parseFloat(sec.style.top) >= 4, `top is ${sec.style.top}`);
});

t("a panel saved below the viewport keeps its title bar reachable", () => {
  // Only the heading needs to be on screen — that's what you drag it back by.
  const h = host({ blend: { x: 300, y: 4000, w: 268, h: 200 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  a(parseFloat(sec.style.top) <= 900 - 48, `top is ${sec.style.top} on a 900px viewport`);
});

t("a corrupt or absurd saved width can't produce an unusable sliver", () => {
  const h = host({ blend: { x: 100, y: 100, w: 3, h: 0 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  a(parseFloat(sec.style.width) >= 212, `width came back as ${sec.style.width}`);
  a(!sec.style.height, "a zero saved height should be left to the content, not forced to 0");
});

t("garbage in storage doesn't take the panel down with it", () => {
  const dom = fakeDom();
  dom.addSection("Blend");
  const src = [
    grab("applyFloatPanels"), grab("floatDrag"), grab("floatWatchResize"), grab("addDockAllRow"),
    'const FLOAT_PANEL_KEY = "k";',
    'let floatPanels = {}; try { floatPanels = JSON.parse(localStorage.getItem(FLOAT_PANEL_KEY) || "{}") || {}; } catch(err){ floatPanels = {}; }',
    "function saveFloatPanels(){}",
    "function renderFormat(){}",
    "return { applyFloatPanels, get floatPanels(){ return floatPanels; } };",
  ].join("\n");
  const api = new Function("fmt", "document", "localStorage", "innerWidth", "innerHeight",
    "ResizeObserver", "clearTimeout", "setTimeout", "window", src)(
    dom.fmt, { createElement: tag => dom.mkEl(tag) },
    { getItem: () => "{not json", setItem() {} }, 1440, 900, undefined, () => {}, fn => fn(), {});
  api.applyFloatPanels();                       // must not throw
  a(Object.keys(api.floatPanels).length === 0, "corrupt storage produced panels");
});

/* ---------- dragging ---------- */

t("dragging the title moves the panel and saves where it landed", () => {
  const h = host({ blend: { x: 400, y: 300, w: 268, h: 200 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  const heading = sec.children[0];
  h.pointerDown(heading, { clientX: 400, clientY: 300 });
  const move = h.listeners.filter(l => l.ev === "pointermove").pop();
  const up = h.listeners.filter(l => l.ev === "pointerup").pop();
  a(move && up, "the drag didn't register window move/up listeners");
  a(sec.classList.contains("dragging"), "no dragging class while dragging");
  move.fn({ clientX: 560, clientY: 420 });
  a(sec.style.left === "560px" && sec.style.top === "420px", `moved to ${sec.style.left}/${sec.style.top}`);
  up.fn({});
  a(!sec.classList.contains("dragging"), "the dragging class wasn't cleared");
  a(h.api.floatPanels.blend.x === 560 && h.api.floatPanels.blend.y === 420,
    `saved position is ${JSON.stringify(h.api.floatPanels.blend)}`);
});

t("a drag can't push the panel off screen either", () => {
  const h = host({ blend: { x: 400, y: 300, w: 268, h: 200 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  h.pointerDown(sec.children[0], { clientX: 400, clientY: 300 });
  const move = h.listeners.filter(l => l.ev === "pointermove").pop();
  move.fn({ clientX: 99999, clientY: 99999 });
  a(parseFloat(sec.style.left) <= 1440 - 268, `dragged to left ${sec.style.left}`);
  a(parseFloat(sec.style.top) <= 900 - 48, `dragged to top ${sec.style.top}`);
});

t("pressing the ✕ doesn't start a drag", () => {
  const h = host({ blend: { x: 400, y: 300, w: 268, h: 200 } });
  const sec = h.addSection("Blend");
  h.api.applyFloatPanels();
  const before = h.listeners.filter(l => l.ev === "pointermove").length;
  h.pointerDown(sec.children[0], { target: { closest: s => (s === ".popbtn" ? {} : null) } });
  a(h.listeners.filter(l => l.ev === "pointermove").length === before,
    "clicking the dock button began a drag");
  a(!sec.classList.contains("dragging"), "the ✕ put the panel into drag state");
});

/* ---------- the escape hatch ---------- */

t("a 'Dock all' row appears while anything is floating, and clears the lot", () => {
  const h = host({ blend: { x: 400, y: 300, w: 268, h: 200 }, "fill & stroke": { x: 100, y: 100, w: 268, h: 200 } });
  h.addSection("Blend"); h.addSection("Fill & stroke");
  h.api.applyFloatPanels();
  const row = h.fmt.children.find(c => c.id === "dockAll");
  a(row, "no dock-all row while two panels are floating");
  a(/2 floating panels/.test(row.textContent), `row reads "${row.textContent}"`);
  const b = row.children.find(c => c._cls.has("stbtn"));
  h.click(b);
  a(Object.keys(h.api.floatPanels).length === 0, "Dock all left panels floating");
});

t("no dock-all row when nothing is floating", () => {
  const h = host();
  h.addSection("Blend");
  h.api.applyFloatPanels();
  a(!h.fmt.children.some(c => c.id === "dockAll"), "the dock-all row showed with no floating panels");
});

t("the row is singular for one panel", () => {
  const h = host({ blend: { x: 10, y: 10, w: 268, h: 200 } });
  h.addSection("Blend");
  h.api.applyFloatPanels();
  const row = h.fmt.children.find(c => c.id === "dockAll");
  a(/1 floating panel(?!s)/.test(row.textContent), `row reads "${row.textContent}"`);
});

/* ---------- the wrapper ---------- */

t("the float pass runs on every one of renderFormat's return paths", () => {
  // renderFormatBody has nine early returns. Appending the call to its end
  // would mean a floated panel vanished the moment you selected a different
  // kind of shape, so it's wrapped instead.
  //
  // Matched on the exact one-line form until N+64, when a scroll-preserving
  // wrapper went round both calls and this went red about the FLOAT PASS —
  // which had not moved (rule 40). What this test actually cares about is that
  // the two run TOGETHER, in that order, outside the body's early returns; it
  // now says that instead of pinning one spelling.
  const m = /function renderFormat\(\)\{([\s\S]*?)\n\}|function renderFormat\(\)\{([^}]*(?:\{[^}]*\}[^}]*)*)\}/.exec(pro);
  a(m, "renderFormat is gone");
  const wrap = m[1] || m[2] || "";
  const iBody = wrap.indexOf("renderFormatBody()");
  const iFloat = wrap.indexOf("applyFloatPanels()");
  a(iBody >= 0 && iFloat >= 0,
    "renderFormat no longer calls both renderFormatBody and applyFloatPanels");
  a(iFloat > iBody, "the float pass runs before the panel is built");
  a(!/function renderFormatBody\(\)\{[\s\S]*?applyFloatPanels\(\)[\s\S]*?\n\}/.test(pro),
    "the float pass moved INSIDE renderFormatBody, where nine early returns skip it");
  const body = grab("renderFormatBody");
  a(body.split("return;").length - 1 >= 5,
    "renderFormatBody stopped having early returns; if it's now single-exit the wrapper can be simplified");
  a(!body.includes("applyFloatPanels"),
    "the float pass is called from inside the body as well as the wrapper — it would run twice and double the buttons");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Connector ports as a switch (backlog 2.2).
 *
 * Reported three times, most recently as "you still haven't made a connector
 * mode (on/off)". On a primitive the four ports and the 20px link band are
 * unambiguous; on a PATH they sit on exactly the pixels anchor editing wants,
 * so reaching for an anchor starts a connector instead. 2.1 settled which
 * ACTION a double-click performs; it did nothing about the ports being in the
 * way, which is the actual complaint.
 *
 * The overlay can't be rendered from here — it needs a live document and an
 * SVG — so the port block is lifted and the emitted markup measured for the
 * presence of the port circles and the link band. That is an outcome, not a
 * grep for a flag name. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

/* ---------- the gate on the hover-port block ---------- */

/* The block is a chunk of renderOverlay, not a function, so it is lifted by
   its own `if` and run with everything it reads supplied as parameters. Built
   lazily: against a build without connPortsOn this throws, and at module scope
   that would abort the runner before a single test reported. */
let PORTS = null;
const portBlock = () => PORTS || (PORTS = (() => {
  /* Fall back to the UNGATED block when the page has no `connPortsOn`, so the
     behavioural tests below still run against a build that predates the
     switch — and fail on their own assertions ("expected no markup, got 812
     characters") rather than on "not found", which would tell you nothing
     about whether the ports actually go away. */
  let at = pro.indexOf("  if (hs && connPortsOn && !dragCtx");
  if (at < 0) at = pro.indexOf("  if (hs && !dragCtx");
  a(at > 0, "couldn't find the hover-port block at all");
  // to the end of the `for (const side of [...])` loop that emits the ports
  const stop = pro.indexOf("  if (linkPreview)", at);
  a(stop > at, "couldn't bound the port block");
  const src = pro.slice(at, stop);
  /* Every tool mode that stands the ports down has to be a parameter here,
     or the lifted block throws ReferenceError and this suite reports a
     failure that has nothing to do with connector ports. Adding a tool means
     adding it to this list — the same tax `nonPathType` levied on two other
     harnesses. An unused extra is harmless against a build that predates it. */
  return new Function("hs", "connPortsOn", "dragCtx", "pathEditId", "knifeMode",
    "sbMode", "penMode", "eraserMode", "scissorsMode", "sel", "hz", "edgeDot", "anchorPoint",
    `let m = ""; ${src} return m;`);
})());

const shape = (id, extra) => ({ id, x: 10, y: 20, w: 120, h: 80, rot: 0, locked: false, ...extra });
const anchorPoint = (s, side) => ({
  n: { x: s.x + s.w / 2, y: s.y }, s: { x: s.x + s.w / 2, y: s.y + s.h },
  e: { x: s.x + s.w, y: s.y + s.h / 2 }, w: { x: s.x, y: s.y + s.h / 2 },
}[side]);
const render = on => portBlock()(shape(1), on, null, null, false, false, false, false, false, new Set(), 1, null, anchorPoint);

t("with the ports ON, four ports and the link band are emitted", () => {
  const m = render(true);
  const ports = (m.match(/class="port"/g) || []).length;
  a(ports === 4, `expected 4 ports, got ${ports}`);
  a(/class="edge-hit"/.test(m), "the link band is missing");
});

t("with the ports OFF, nothing at all is emitted", () => {
  /* THE FIX. Not "fewer ports" or "smaller band" — the whole hover block
     stands down, so the outline is clear for the anchor overlay. */
  const m = render(false);
  a(m === "", `expected no markup, got ${m.length} characters`);
});

t("...and the ON case is capable of being empty, so the check above means something", () => {
  // Control: an empty string is what a block that never ran looks like too.
  a(render(true).length > 200, "the ON case emits almost nothing, so OFF proves little");
});

/* ---------- the switch itself ---------- */

const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

function switchMod(stored) {
  const store = { get: () => stored, set: v => { stored = v; } };
  const btn = { cls: new Set(["tbtn", "active"]),
                classList: { toggle: (c, on) => { on ? btn.cls.add(c) : btn.cls.delete(c); } } };
  const toasts = [];
  return new Function("store", "btn", "toasts", [
    "let connPortsOn = store.get() !== 'off';",
    'const CONN_PORTS_KEY = "k";',
    "const localStorage = { getItem: () => store.get(), setItem: (k,v) => store.set(v) };",
    "const window = { toast: m => toasts.push(m) };",
    "function $(){ return btn; }",
    "function renderOverlay(){}",
    "function toast(m){ toasts.push(m); }",
    grab("setConnPorts").replace(/window\.setConnPorts[^\n]*/, ""),
    "return { setConnPorts, get on(){ return connPortsOn; }, get stored(){ return store.get(); } };",
  ].join("\n"))(store, btn, toasts);
}

t("the preference survives a reload", () => {
  const m = switchMod(null);
  a(m.on === true, "the default isn't on");
  m.setConnPorts(false);
  a(m.stored === "off", `wrote ${m.stored} instead of "off"`);
  // a fresh page with that value in storage comes up off
  a(switchMod("off").on === false, "the saved preference wasn't read back");
  a(switchMod("on").on === true, "an explicitly-on preference didn't survive");
});

t("the default is ON for a first-time user", () => {
  /* Deliberate, and the opposite of what the backlog sketched. Pro is a diagram
     tool as much as a vector one and hover-to-link is how connectors are found
     at all — defaulting off would remove the feature for everyone in order to
     fix it for the people editing anchors. The switch is persisted, so turning
     it off is a one-time act. */
  a(switchMod(null).on === true, "a user with no stored preference gets no ports");
  a(switchMod("").on === true, "an empty stored value should behave as the default");
});

t("turning it off explains how to get it back", () => {
  const src = grab("setConnPorts");
  a(/press L to bring the ports back/i.test(src),
    "the off toast doesn't say how to undo it — a vanished feature with no way back");
});

t("the toolbar button tracks the state", () => {
  a(/\$\("#linkBtn"\)\?\.classList\.toggle\("active", connPortsOn\)/.test(grab("setConnPorts")),
    "the button class isn't synced from the state");
});

/* ---------- wiring ---------- */

t("L toggles it, and V doesn't cancel it", () => {
  a(/e\.key\.toLowerCase\(\)==="l"\)\{ setConnPorts\(!connPortsOn\); \}/.test(pro),
    "L isn't bound to the toggle");
  const v = pro.match(/e\.key\.toLowerCase\(\)==="v"\)\{[^}]*\}/);
  a(v, "the V branch vanished");
  a(!/setConnPorts/.test(v[0]),
    "V resets the ports — it is a display preference, not a tool that arms");
});

t("the toolbar button exists and is wired", () => {
  a(/id="linkBtn"/.test(pro), "there is no toolbar button");
  a(/\$\("#linkBtn"\)\.onclick = \(\) => setConnPorts\(!connPortsOn\);/.test(pro),
    "the button isn't wired");
  a(/\$\("#linkBtn"\)\.classList\.toggle\("active", connPortsOn\);/.test(pro),
    "the button's shipped `active` class is never corrected for a saved off preference");
  a(/title="Connector ports \(L\)/.test(pro), "the button has no title naming the shortcut");
});

t("the declaration sits above every use of it", () => {
  /* page-load caught this as a temporal dead zone: the button sync runs at load,
     far above where the connector state naturally belongs. */
  const decl = pro.indexOf("let connPortsOn = true;");
  a(decl > 0, "connPortsOn isn't declared");
  for (const use of ["$(\"#linkBtn\").classList.toggle", "if (hs && connPortsOn"])
    a(pro.indexOf(use) > decl, `${use} runs before the declaration`);
});

t("the empty panel stops advertising ports that aren't there", () => {
  a(/Connector ports are off, so the outline is free for anchor editing/.test(pro),
    "the empty-panel tip still promises ports unconditionally");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* The starter gallery, end to end, headless.
 *
 * Rules 143 and 144. `FCStarters.maybeShow()` reads `_sets[_tool]`; `_tool` is
 * set by `FCStarters.init()`; and NO APP IN THIS REPO CALLED `init()`. Four
 * apps registered galleries into a module whose door could not open, and the
 * Hub's `?starter=<id>` deep links pointed at that same door. Nothing in the
 * estate could see it, because a suite that lifts a function and calls it
 * cannot see whether anything else does — reachability is a different axis
 * from correctness (rules 50, 143).
 *
 * Reds when written: everything below "the wiring" was "does not exist yet"
 * (rule 109). Everything under "the module itself" passed already — the module
 * was never broken, it was never called.
 *
 * The wiring is exercised by RUNNING Pro's starter block against a recording
 * stub, not by matching its source text, because the fault this file exists to
 * prevent is precisely a call site that reads correctly and never fires
 * (rule 7).
 */
import { readFileSync } from "node:fs";
import { grabBand } from "./_lift.mjs";

const PRO = process.env.FC_PRO || new URL("../flowcraft-pro.html", import.meta.url);
const STARTERS = process.env.FC_STARTERS || new URL("../flowcraft-starters.js", import.meta.url);
const pro = readFileSync(PRO, "utf8");
const startersSrc = readFileSync(STARTERS, "utf8");

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

/* ---------- run Pro's starter block against a recording stub ---------- */

const block = grabBand(pro, 'FCStarters.register("pro"', "</script>");

function runBlock({ shapes = [], conns = [], readyAlready = false, deepLink = false } = {}) {
  const calls = [];
  const listeners = {};
  const FCStarters = {
    _sets: {}, _tool: null,
    register(tool, list) { calls.push(["register", tool]); this._sets[tool] = list; return this; },
    init(o) { calls.push(["init", o]); this._tool = o.tool; this._isEmpty = o.isEmpty; return this; },
    /* The stub answers the way the real module does: a ?starter= id it knows
       is HANDLED. A stub that always says "not handled" cannot tell a correct
       `if (!fromURL())` from a bare `fromURL(); maybeShow();` (rule 8). */
    fromURL() { calls.push(["fromURL"]); return deepLink; },
    maybeShow() { calls.push(["maybeShow"]); return true; },
  };
  const win = {
    FCStarters, __fcReady: readyAlready,
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    dispatchEvent: e => (listeners[e.type] || []).forEach(fn => fn(e)),
  };
  const state = { shapes, conns, nextId: 1 };
  const run = new Function("FCStarters", "window", "state", "doc", "makeShape",
    "pushHistory", "renderAll", "fitAll", "svg", "toWorld", "measureCtx", "PRO", "buildPro",
    block + "\nreturn null;");
  run(FCStarters, win, state, { pages: [], cur: 0 }, () => ({}), () => {}, () => {}, () => {},
      {}, () => ({ x: 0, y: 0 }), { measureText: () => ({ width: 40 }) }, [{ id: "flowchart", name: "Flowchart" }], () => {});
  return { calls, fire: () => (listeners["fc-ready"] || []).forEach(fn => fn({ type: "fc-ready" })) };
}

t("Pro registers its starters under the tool name the Hub links to", () => {
  const { calls } = runBlock();
  const reg = calls.find(c => c[0] === "register");
  a(reg, "register was never called");
  a(reg[1] === "pro", `registered under ${reg[1]}`);
});

t("Pro calls FCStarters.init — the call that did not exist", () => {
  const { calls } = runBlock();
  const init = calls.find(c => c[0] === "init");
  a(init, "init() is still never called: the gallery cannot open");
  a(init[1].tool === "pro", `init got tool ${init[1].tool}`);
  a(typeof init[1].isEmpty === "function", "init got no isEmpty predicate");
});

t("the emptiness test reads the live document, both ways", () => {
  const empty = runBlock().calls.find(c => c[0] === "init")[1].isEmpty;
  a(empty() === true, "a blank document did not report itself empty");
  const full = runBlock({ shapes: [{ id: 1 }] }).calls.find(c => c[0] === "init")[1].isEmpty;
  a(full() === false, "a document with a shape reported itself empty");
  const linked = runBlock({ conns: [{ id: 1 }] }).calls.find(c => c[0] === "init")[1].isEmpty;
  a(linked() === false, "a document with only connectors reported itself empty");
});

t("nothing is shown until the app says it has finished loading", () => {
  const r = runBlock();
  a(!r.calls.some(c => c[0] === "maybeShow"),
    "the gallery was offered before the restore finished — it would cover a restored document");
  r.fire();
  a(r.calls.some(c => c[0] === "maybeShow"), "the gallery never opened after fc-ready");
});

t("a tab that had already finished loading is not left waiting for an event", () => {
  const r = runBlock({ readyAlready: true });
  a(r.calls.some(c => c[0] === "maybeShow"),
    "the module missed the ready flag and waits for an event that has already fired");
});

t("a handled deep link means the gallery is not also offered", () => {
  const r = runBlock({ deepLink: true }); r.fire();
  a(r.calls.some(c => c[0] === "fromURL"), "the deep link was never tried");
  a(!r.calls.some(c => c[0] === "maybeShow"),
    "the gallery opened on top of the starter the deep link had just built");
});

t("a ?starter= deep link is tried before the gallery", () => {
  const r = runBlock(); r.fire();
  const names = r.calls.map(c => c[0]);
  a(names.includes("fromURL"), "the Hub's ?starter= links are still not read");
  a(names.indexOf("fromURL") < names.indexOf("maybeShow"),
    "the gallery is offered before the deep link is honoured");
});

t("the app announces readiness exactly once, and the announcement is reachable", () => {
  // The other half of the wiring lives in the classic script's init().
  a(/window\.__fcReady = true;/.test(pro), "init() never sets the ready flag");
  a(/dispatchEvent\(new CustomEvent\("fc-ready"\)\)/.test(pro), "init() never announces readiness");
  a((pro.match(/new CustomEvent\("fc-ready"\)/g) || []).length === 1,
    "readiness is announced from more than one place");
});

t("every id the Hub deep-links to for Pro is a starter Pro registers", () => {
  const ids = [...readFileSync(new URL("../flowcraft-templates-pro.js", import.meta.url), "utf8").matchAll(/^add\("([\w-]+)"/gm)].map(m => m[1]);
  for (const want of ["flowchart", "architecture"])       // flowcraft-hub.html's EX table
    a(ids.includes(want), `the Hub links ?starter=${want} and Pro has no such starter`);
});

/* ---------- the module itself, driven the way Pro now drives it ---------- */

const stubDOM = () => {
  const el = () => ({
    id: "", style: { cssText: "" }, innerHTML: "", dataset: {},
    appendChild() {}, remove() {}, addEventListener() {},
    querySelectorAll: () => [], onclick: null,
  });
  globalThis.window = { location: { search: "" } };
  globalThis.document = {
    _has: false,
    createElement: el,
    body: { appendChild() {} },
    getElementById(id) { return id === "fcStart" ? null : el(); },
    addEventListener() {}, removeEventListener() {},
  };
  globalThis.location = globalThis.window.location;
};

stubDOM();
const { FCStarters } = await import("data:text/javascript;base64," +
  Buffer.from(startersSrc).toString("base64"));

t("registered but not initialised, maybeShow refuses — the state four apps shipped in", () => {
  FCStarters._sets = {}; FCStarters._tool = null; FCStarters._shown = false;
  FCStarters.register("pro", [{ id: "flowchart", name: "Flowchart", build() {} }]);
  a(FCStarters.maybeShow() === false, "an uninitialised gallery opened — the diagnosis was wrong");
});

t("initialised, it opens once and only once", () => {
  FCStarters._shown = false;
  FCStarters.init({ tool: "pro", isEmpty: () => true });
  a(FCStarters.maybeShow() === true, "an empty document did not get the gallery");
  a(FCStarters.maybeShow() === false, "the gallery offered itself twice in one load");
});

t("a document that is not empty does not get the gallery", () => {
  FCStarters._shown = false;
  FCStarters.init({ tool: "pro", isEmpty: () => false });
  a(FCStarters.maybeShow() === false, "the gallery covered a document that already had work in it");
});

t("a ?starter= id builds that starter and skips the gallery", () => {
  let built = 0;
  FCStarters._shown = false;
  FCStarters.register("pro", [{ id: "flowchart", name: "Flowchart", build() { built++; } }]);
  FCStarters.init({ tool: "pro", isEmpty: () => true });
  globalThis.window.location.search = "?starter=flowchart";
  globalThis.location = globalThis.window.location;
  a(FCStarters.fromURL() === true, "the deep link was not handled");
  a(built === 1, `build() ran ${built} times`);
  a(FCStarters.maybeShow() === false, "the gallery opened on top of the deep-linked starter");
});

t("an unknown ?starter= id falls through to the gallery rather than doing nothing", () => {
  FCStarters._shown = false;
  FCStarters.init({ tool: "pro", isEmpty: () => true });
  globalThis.location.search = "?starter=nosuchthing";
  a(FCStarters.fromURL() === false, "an unknown id reported itself handled");
  a(FCStarters.maybeShow() === true, "an unknown id left the user with a blank canvas and no gallery");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

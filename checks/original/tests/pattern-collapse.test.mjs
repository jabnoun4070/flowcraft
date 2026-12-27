/* Regression test: the Pattern fill panel is collapsible and starts collapsed,
   its state is remembered on the document, and that state is not persisted into
   the saved project. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

t("the pattern-fill header is a toggle", () => {
  a(/<h4 data-pat-toggle/.test(poster), "no clickable pattern-fill header");
});

t("the panel starts collapsed and remembers its state on the document", () => {
  a(/doc\._patOpen === undefined\) doc\._patOpen = false/.test(poster),
    "pattern panel does not default to collapsed");
});

t("the body is only rendered when expanded", () => {
  a(/if \(open\) rows \+= `<div class="patBody">/.test(poster),
    "pattern body is always rendered — collapsing wouldn't save space");
});

t("clicking the header toggles and re-renders", () => {
  const i = poster.indexOf('P.querySelector("[data-pat-toggle]")');
  a(i > -1, "no toggle handler");
  const body = poster.slice(i, i + 160);
  a(/doc\._patOpen = !doc\._patOpen/.test(body), "handler does not flip the state");
  a(/renderProps\(\)/.test(body), "handler does not re-render the panel");
});

t("the collapsed-state flag is stripped from the saved project", () => {
  const fn = poster.match(/function docForSave\(\)\{[\s\S]*?\n\}/)[0];
  const doc = { canvas:{w:1,h:1}, layers:[], _patOpen:true, title:"x" };
  const docForSave = new Function("doc", fn + "; return docForSave;")(doc);
  const out = docForSave();
  a(!("_patOpen" in out), "_patOpen leaked into the saved payload");
  a(out.title === "x" && out.canvas, "normal doc fields were dropped");
});

t("pattern read/apply handlers are null-safe when collapsed", () => {
  // When collapsed the inputs don't exist; the readers must use optional access.
  a(/\$\("#patMode"\)\?\./.test(poster), "patMode read is not null-safe");
  a(/\$\("#patApply"\)\?\.addEventListener/.test(poster), "patApply wiring is not null-safe");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

/* Identifier-scope checks.
   `const`/`let` do not hoist, so code referencing them before their
   declaration throws at load — and a throw in a top-level script kills
   every listener registered after it. node --check cannot see this. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

/* Every DOM root a feature binds listeners to must be declared earlier. */
const BINDINGS = [
  ["flowcraft-pro.html",    "svg",   "_pinchDist"],
  ["flowcraft-poster.html", "stage", "_pinchDist"],
  ["flowcraft-proto.html",  "stage", "_pinchDist"],
];

for (const [file, root, feature] of BINDINGS){
  t(`${file}: ${root} is declared before ${feature} uses it`, () => {
    const s = read(file);
    const use = s.indexOf(feature);
    a(use > 0, `${feature} not present`);
    // Allows multi-name forms like: const svg = $("#svg"), world = ...
    const decl = s.search(new RegExp("(?:const|let|var)[^;\n]*\\b" + root + "\\s*="));
    a(decl > 0, `${root} never declared`);
    a(decl < use, `${root} declared at ${decl} but used at ${use} — temporal dead zone`);
  });
}

t("pinch listeners bind to a real element in every tool", () => {
  for (const [file, root] of BINDINGS.map(b => [b[0], b[1]])){
    const s = read(file);
    const i = s.indexOf("Pinch to zoom");
    a(i > 0, `${file}: pinch block missing`);
    const block = s.slice(i, i + 2000);
    a(block.includes(`${root}.addEventListener`), `${file}: pinch not bound to ${root}`);
    // and no stale reference to a root that doesn't exist here
    const other = root === "svg" ? "stage" : "svg";
    a(!block.includes(`${other}.addEventListener`), `${file}: stale ${other} reference in pinch block`);
  }
});

t("corner engine is inline and defined before shapePath", () => {
  // Deliberately inlined rather than shared: an external <script src> does
  // not load when the HTML is opened directly (file:// or content://),
  // which emptied every shape palette on mobile. See offline-file.test.mjs.
  for (const f of ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html"]){
    const s = read(f);
    const engine = s.indexOf("function cornerPath");
    const use = s.indexOf("function shapePath");
    a(engine > 0, `${f}: corner engine not inline`);
    a(engine < use, `${f}: engine defined after shapePath`);
    a(!s.includes('src="flowcraft-corners.js"'), `${f}: still loads the engine externally`);
  }
});

t("toast is a live region in every tool", () => {
  for (const f of ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
                   "flowcraft-data.html","flowcraft-schema.html"])
    a(read(f).includes("aria-live"), `${f}: toast does not announce to screen readers`);
});

console.log(`\n${pass} passed, ${fail} failed`);

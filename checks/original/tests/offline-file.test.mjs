/* These tools must render when the HTML is opened DIRECTLY — file:// on a
   desktop, content:// from a phone's file manager. In that mode an external
   <script src> silently fails to load.

   This broke real usage: extracting the corner engine to a shared file left
   cornerPath undefined, renderPals() threw on the first rounded shape, the
   .map() aborted, and every shape palette rendered empty. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const CANVAS = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
                "flowcraft-schema.html","flowcraft-data.html"];

t("no classic <script src> — rendering must not need a server", () => {
  for (const f of CANVAS){
    const s = read(f);
    for (const m of s.matchAll(/<script([^>]*)src="([^"]+)"/g)){
      const [ , attrs, src ] = m;
      // ES modules are allowed: they add cloud sync, which genuinely can't
      // work offline anyway. A CLASSIC external script is not, because the
      // inline code depends on it at render time.
      a(attrs.includes("module"),
        `${f}: classic external script "${src}" — will not load from file://`);
    }
  }
});

t("geometry the palettes need is defined inline", () => {
  for (const f of ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html"]){
    const s = read(f);
    a(s.includes("function cornerPath"), `${f}: cornerPath not inline`);
    a(s.includes("function rectCornerPath"), `${f}: rectCornerPath not inline`);
    a(s.includes("function shapePath"), `${f}: shapePath not inline`);
  }
});

t("shape palettes render with the cloud modules absent", () => {
  // Load only the classic script and build every palette entry.
  for (const f of ["flowcraft-poster.html","flowcraft-proto.html"]){
    const s = read(f);
    const i = s.indexOf("function cornerPath");
    const j = s.indexOf("function shapePath", i);
    const k = s.indexOf("\n}\n", s.indexOf("default:", j)) + 3;
    const shapePath = new Function(s.slice(i, k) + "\nreturn shapePath;")();
    // renderPals calls shapePath(kind, 30, 22, 4) with no options object.
    const kinds = [...s.matchAll(/^\s*(\w+)\s*:\s*\{\s*n\s*:/gm)].map(m => m[1]);
    a(kinds.length > 3, `${f}: could not find shape kinds`);
    for (const kind of kinds){
      let out;
      try { out = shapePath(kind, 30, 22, 4); }
      catch (e) { throw new Error(`${f}: shapePath("${kind}") threw — palette would be empty: ${e.message}`); }
      a(out === undefined || typeof out === "string",
        `${f}: shapePath("${kind}") returned ${typeof out}`);
    }
  }
});

t("the three inline copies of the corner engine are identical", () => {
  const norm = src => {
    const i = src.indexOf("function cornerPath");
    const j = src.indexOf("function shapePath", i);
    return src.slice(i, j).replace(/\s+/g, " ").trim();
  };
  const [pro, pos, prt] = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html"].map(f => norm(read(f)));
  a(pro === pos, "Pro and Poster corner engines have drifted");
  a(pro === prt, "Pro and Proto corner engines have drifted");
});

console.log(`\n${pass} passed, ${fail} failed`);

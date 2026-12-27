/* HTML escaping must be safe in ATTRIBUTE context, not just text context.
   These strings reach the DOM from CSV headers, project titles, comment
   bodies and layer names — all user-controlled, some from other users
   via a share link. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const FILES = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
               "flowcraft-data.html","flowcraft-schema.html","flowcraft-extras.js"];
const MARK = '.replace(/\'/g, "&#39;");';

const loadEsc = f => {
  const s = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const i = s.indexOf("const esc");
  a(i > 0, `${f}: no esc definition`);
  const j = s.indexOf(MARK, i);
  a(j > 0, `${f}: esc does not escape single quotes`);
  return new Function(s.slice(i, j + MARK.length) + "\nreturn esc;")();
};

for (const f of FILES){
  const esc = loadEsc(f);

  t(`${f}: cannot break out of an attribute`, () => {
    const evil = 'Sales" onmouseover="alert(1)" x="';
    const out = `<div title="${esc(evil)}">x</div>`;
    a(!/onmouseover="alert/.test(out), `escaped out: ${out}`);
    a(!out.includes('title="Sales"'), "attribute terminated early");
  });

  t(`${f}: escapes single quotes too`, () => {
    const out = esc("it's");
    a(!out.includes("'"), `raw apostrophe survived: ${out}`);
  });

  t(`${f}: blocks script injection in text context`, () => {
    const out = esc('<script>alert(1)</script>');
    a(!out.includes("<script"), `tag survived: ${out}`);
  });

  t(`${f}: leaves ordinary text alone`, () => {
    a(esc("Revenue 2026") === "Revenue 2026", "plain text altered");
    a(esc("A & B") === "A &amp; B", "ampersand handling");
  });

  t(`${f}: null and undefined are safe`, () => {
    a(esc(null) === "", "null should give empty string");
    a(esc(undefined) === "", "undefined should give empty string");
  });

  t(`${f}: does not double-escape ampersands`, () => {
    a(esc("&") === "&amp;", `got ${esc("&")}`);
    a(esc("&amp;") === "&amp;amp;", "escaping is not idempotent by design");
  });
}

console.log(`\n${pass} passed, ${fail} failed`);

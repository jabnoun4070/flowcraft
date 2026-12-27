/* The Lettering effect section says nothing at all on a labelled shape — N+67.
 *
 * REPORTED FROM A BROWSER: "normally when I double click in an empty space I
 * get a text box and I can apply the lettering effect on it, but when I double
 * click inside a shape I can no longer find the lettering effect panel."
 *
 * MEASURED, and it is not a regression — it has always been this way, and TWO
 * gates agree, not one:
 *
 *     panel:    if (shapes.length && shapes.every(sh => sh.type === "text"))
 *     renderer: body = (s.type === "text" && s.letterFx)
 *                        ? letterFxBody(s, forExport) : "";
 *
 * A rect carrying `s.text` is a LABELLED BOX, not a text object, and a
 * lettering effect REPLACES what a shape draws — which is right for a text
 * object whose whole body is its text, and wrong for a rect whose body is the
 * box the text sits inside. Opening the panel gate on its own would show a
 * control that draws nothing, which is worse than the gap.
 *
 * So this is the cheap half, chosen deliberately over the real feature: SAY SO.
 * Rule 62 — name what the shape needs rather than showing nothing, and showing
 * nothing is exactly what happens today. The full version is in BACKLOG with
 * its cost.
 *
 * The note lives in `letterFxUnavailableNote(shapes)` — a pure function
 * returning HTML — rather than inline in `renderFormatBody`, so it can be run
 * for real instead of against a stub of the whole page (rule 8). The live
 * branch above it is untouched.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   does not exist .. letterFxUnavailableNote, and the panel's call to it
 *   behaviour ...... everything about what the note says and when
 *   green guards ... a text object still gets the LIVE section; a shape with
 *                    no label still gets nothing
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
const F = new Function(`${grab("letterFxUnavailableNote")}\nreturn { letterFxUnavailableNote };`)();
const note = shapes => F.letterFxUnavailableNote(shapes);

const S = (type, extra) => Object.assign(
  { id: 1, type, x: 0, y: 0, w: 120, h: 60, rot: 0, fill: "#fff", stroke: "none",
    strokeW: 0, text: "" }, extra || {});
const strip = h => String(h).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

/* ---- CONTROL ------------------------------------------------------------ */
t("CONTROL: the note appears for a labelled shape and not for a bare one", () => {
  a(note([S("rect", { text: "Hello" })]).length > 0, "a labelled rect got nothing");
  a(note([S("rect")]) === "", "a rect with no label got a lettering note anyway");
});

/* ---- RED, behaviour ----------------------------------------------------- */
t("the note carries the section heading, so it is findable where it was looked for", () => {
  /* The report was "I can no longer FIND the lettering effect panel". A note
     that does not carry the same heading answers a question nobody asked. */
  const h = note([S("rect", { text: "Hello" })]);
  a(/<h4>[^<]*Lettering effect[^<]*<\/h4>/.test(h),
    `no "Lettering effect" heading in: ${strip(h).slice(0, 120)}`);
  a(/class="fsec"/.test(h), "the note is not a panel section, so it will not sit with the others");
});

t("the note is INERT — no control that would do nothing", () => {
  /* Opening the gate and showing the real select is the wrong fix: the
     renderer would ignore it. Anything here that looks operable is that bug
     with extra steps. */
  const h = note([S("rect", { text: "Hello" })]);
  for (const bad of [/data-lfx/, /<select/i, /<input/i, /<button/i])
    a(!bad.test(h), `the note contains an operable control matching ${bad}`);
});

t("the note says what the effect needs and why this shape is not it", () => {
  const txt = strip(note([S("rect", { text: "Hello" })])).toLowerCase();
  a(/text object/.test(txt), `it never names what lettering applies to: "${txt}"`);
  a(/label|inside a shape/.test(txt), `it never says what this shape's text is: "${txt}"`);
  a(txt.length > 80, `the note is too short to explain anything: "${txt}"`);
});

t("the note names a route that EXISTS in this build", () => {
  /* Naming a way across that is not there would be worse than saying nothing.
     Each route the note mentions is checked against the page. */
  const txt = strip(note([S("rect", { text: "Hello" })]));
  const routes = [
    [/double-click/i, /\/\/ double-click empty canvas → quick text box/],
    [/add text/i,     /data-cx="addtext"/],
    [/ctrl\+g/i,      /e\.key\.toLowerCase\(\)==="g"/],
  ];
  let named = 0;
  for (const [inNote, inPage] of routes){
    if (!inNote.test(txt)) continue;
    named++;
    a(inPage.test(pro), `the note offers ${inNote} but the build has no such route`);
  }
  a(named >= 2, `the note names ${named} route(s) across; it should give at least two`);
  /* And GENERATED rather than listed (rule 67): every keyboard combination the
     note mentions has to have a binding in this build, not just the ones
     thought of above. Swapping "Add text here" for a made-up Ctrl+Shift+T
     passed the list happily — two other routes were still named — while
     sending the user to a key that does nothing. */
  for (const m of txt.matchAll(/Ctrl\+(?:Shift\+|Alt\+)*([A-Za-z0-9])/g)){
    const k = m[1].toLowerCase();
    const bound = new RegExp(`e\\.key\\.toLowerCase\\(\\)===\"${k}\"|e\\.key === \"${k}\"|e\\.code===\"Key${k.toUpperCase()}\"`, "i");
    a(bound.test(pro), `the note offers ${m[0]} and this build binds no such key`);
  }
});

t("a MIXED selection — a text object beside a labelled shape — still gets the note", () => {
  /* `every(type === "text")` fails here, so the live section is gone and the
     user is in exactly the reported position with two shapes selected. */
  const h = note([S("text", { text: "A" }), S("rect", { text: "B" })]);
  a(h.length > 0, "a mixed selection got neither the live section nor a note");
});

/* ---- RED, "does not exist yet": the panel has to call it ---------------- */
t("renderFormatBody reaches for the note when the live section does not apply", () => {
  /* Bounded on the lifted function, never on a character count (rule 32), and
     it proves the call EXISTS, not that it runs (rule 7) — the behaviour above
     is what proves the note itself. */
  const body = grab("renderFormatBody");
  a(!/is not in this build/.test(body), "renderFormatBody is gone");
  a(/letterFxUnavailableNote\(shapes\)/.test(body),
    "the panel never asks for the note, so nothing above it can ever be seen");
  a(/shapes\.every\(sh => sh\.type === "text"\)/.test(body),
    "the live section's own gate has changed — check the note has not replaced it");
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: a real TEXT OBJECT never sees the note, because the note sits in the ELSE", () => {
  /* The obvious version of this — call the function with two text shapes and
     demand "" — went red, and the right answer was NOT to add a second gate
     inside the function. The caller already decides: the live section runs, or
     the note does, never both. Re-checking `every(type === "text")` inside the
     note as well would be two guards with the same bound, and a sabotage on
     either would survive (rule 42). So the CONTRACT is checked instead: the
     call has to be the else of the live gate, adjacent to its closing brace.
     Source, so it proves the shape of the branch, not that it ran (rule 7). */
  const body = grab("renderFormatBody");
  a(/\}\s*else html \+= letterFxUnavailableNote\(shapes\);/.test(body),
    "the note is no longer the else of the live section — the two could now both appear");
  const i = body.indexOf("letterFxUnavailableNote(shapes)");
  const gate = body.lastIndexOf('shapes.every(sh => sh.type === "text")', i);
  a(gate > 0 && i - gate < 6000,
    "the note's else is not attached to the all-text gate any more");
});

t("GUARD: shapes with nothing written in them stay quiet", () => {
  for (const type of ["rect", "ellipse", "image", "line", "path"])
    a(note([S(type)]) === "", `a bare ${type} got a lettering note`);
  a(note([S("rect", { text: "   " })]) === "", "whitespace counted as a label");
  a(note([]) === "", "an empty selection got a lettering note");
  a(note(null) === "", "a missing selection threw or produced markup");
});

t("GUARD: the markup is balanced and escapes what it interpolates", () => {
  const h = note([S("rect", { text: '<script>"x"' })]);
  a((h.match(/<div/g) || []).length === (h.match(/<\/div>/g) || []).length,
    "the note's divs are unbalanced, which would break every section under it");
  a(!/<script/i.test(h), "the shape's own text reached the markup unescaped");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

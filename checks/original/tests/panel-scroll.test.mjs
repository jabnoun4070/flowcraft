/* The panel jumps while you use the width-point steppers — N+64.
 *
 * REPORTED FROM A BROWSER: with Custom points open, clicking a number field's
 * up/down arrows scrolls the whole panel up and down under the cursor.
 *
 * THE CAUSE, and a comment that was confidently wrong. The width-point handlers
 * carry this:
 *
 *     The number fields do NOT call renderFormat: re-rendering the panel on
 *     every keystroke would rebuild the input being typed into…
 *
 * They do. `wpEditStops` ends in `renderAll()`, and `renderAll` calls
 * `renderFormat`. So every stepper click threw away `fmt.innerHTML` and built
 * it again — and a rebuilt element starts at scrollTop 0, which on a panel
 * scrolled far enough down to reach the width points is a visible jump on every
 * click. The comment described the intent; nothing enforced it, and the call it
 * denied was one level of indirection away (rule 7 — reading a function does
 * not tell you what it reaches).
 *
 * THE FIX IS NOT "stop calling renderAll". The panel genuinely has to rebuild
 * on some paths — adding or deleting a width point changes how many rows exist
 * — and the same jump was already there for the brush Element select, which
 * N+62 gave a rebuild. Fixing it at the ONE place that rebuilds covers both and
 * every future caller: `renderFormat` remembers where the panel was scrolled to
 * and puts it back.
 *
 * WHAT THIS CANNOT COVER, and a browser must: whether the caret survives, and
 * whether holding a stepper down still repeats. Those are focus behaviours in a
 * real DOM. This bench can only show that the scroll offset is read before the
 * rebuild and written after it.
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
const lift = (names, free = {}) => {
  const keys = Object.keys(free);
  return new Function(...keys, names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")
    (...keys.map(k => free[k]));
};

/* ---------- the helper, run ---------- */

t("the scroll offset survives a rebuild", () => {
  const log = [];
  const panel = { scrollTop: 420 };
  const M = lift(["keepPanelScroll"], { fmt: panel });
  M.keepPanelScroll(() => { log.push(panel.scrollTop); panel.scrollTop = 0; });  // a rebuild
  a(log.length === 1, "the rebuild was not run exactly once");
  a(log[0] === 420, "the offset was reset BEFORE the rebuild rather than after");
  a(panel.scrollTop === 420, `the panel came back at ${panel.scrollTop}, not where it was`);
});

t("a panel that was already at the top stays there", () => {
  const panel = { scrollTop: 0 };
  const M = lift(["keepPanelScroll"], { fmt: panel });
  M.keepPanelScroll(() => { panel.scrollTop = 0; });
  a(panel.scrollTop === 0, `the panel jumped to ${panel.scrollTop} from the top`);
});

t("a rebuild that SHORTENS the panel is not forced past its new end", () => {
  /* Deleting width points makes the panel shorter. Writing the old offset back
     blindly asks a 200px-tall panel to sit at 420, which a browser clamps —
     but the value stored is then wrong for the next read. Clamped here, where
     the height is known. */
  const panel = { scrollTop: 420, scrollHeight: 260, clientHeight: 200 };
  const M = lift(["keepPanelScroll"], { fmt: panel });
  M.keepPanelScroll(() => { panel.scrollTop = 0; });
  a(panel.scrollTop <= 60, `the panel was left at ${panel.scrollTop}, past its own end of 60`);
  a(panel.scrollTop === 60, `the panel was left at ${panel.scrollTop}, not at its new end`);
});

t("a missing panel is survived rather than thrown on", () => {
  const M = lift(["keepPanelScroll"], { fmt: null });
  let ran = 0;
  M.keepPanelScroll(() => { ran++; });
  a(ran === 1, "the rebuild did not run when there was no panel to restore");
});

t("the rebuild's own return value comes back", () => {
  const panel = { scrollTop: 10 };
  const M = lift(["keepPanelScroll"], { fmt: panel });
  a(M.keepPanelScroll(() => "kept") === "kept", "the wrapper swallowed what the rebuild returned");
});

/* ---------- wired to the one place that rebuilds ---------- */

t("renderFormat rebuilds through the wrapper", () => {
  /* A source assertion (rule 7): it proves the wiring exists, not that a click
     leaves the panel still. Bounded on the function itself (rule 32) — it is a
     one-liner, so the window is the line. */
  const m = /function renderFormat\(\)\{([^}]*)\}/.exec(pro);
  a(m, "renderFormat is no longer a one-line wrapper — this test is pinned to the wrong shape");
  a(/keepPanelScroll\(/.test(m[1]), "renderFormat rebuilds without keeping the panel's place");
  a(/renderFormatBody\(\)/.test(m[1]), "renderFormat no longer builds the panel at all");
});

t("the width-point handlers' comment matches what they reach", () => {
  /* The comment claimed the number fields do not call renderFormat. They did,
     through renderAll. A comment that describes an intent nothing enforces is
     worse than none — this asserts the claim is either true or gone. */
  const i = pro.indexOf("[data-wpstop-t]");
  a(i > 0, "the width-point handlers are not where this expects it");
  const start = pro.lastIndexOf("/*", i);
  const win = pro.slice(start, i);
  a(!/do NOT call renderFormat/.test(win) || !/renderAll\(\)/.test(pro.slice(start - 900, i)),
    "the handlers still claim they do not rebuild the panel while reaching renderAll, which does");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

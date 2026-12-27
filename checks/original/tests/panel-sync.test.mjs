/* Two controls, one property — N+61.
 *
 * REPORTED FROM A BROWSER, with a screenshot: the border Width row has a
 * slider AND a number box, both writing `strokeW`, and they do not update each
 * other. The screenshot shows the slider at full travel and the number reading
 * 0. Whichever you touch, the other keeps whatever it was rendered with, so the
 * panel shows two different values for one property and neither is trustworthy.
 *
 * THE CAUSE, and it is one line. The handler ended with
 *
 *     if (inp.type==="range" && inp.nextElementSibling)
 *       inp.nextElementSibling.textContent = ...
 *
 * which was written for the `<span class="val">` readout that sits beside a
 * lone slider. Handed an <input> instead it sets a property nothing renders and
 * leaves `.value` alone — so the slider never reaches the number box. And the
 * number box is not a range, so it never pushed anything anywhere: the reverse
 * direction was never written at all.
 *
 * "IT COULD BE THE CASE ELSEWHERE" — measured rather than guessed. Every
 * `frow` in the file was scanned for two controls sharing one key: there is
 * exactly ONE, the border Width row. The three other handlers that use the same
 * sibling idiom write an opacity percentage and assume the only range in their
 * panel is opacity — and each of those panels has exactly one range, which is
 * opacity. So the report is one row, and the last test here KEEPS it one row:
 * it re-runs that scan and demands any paired row it finds be handled by a
 * handler that syncs.
 *
 * The fix is written against the KEY rather than against the sibling, so a row
 * with two controls, or three, or a readout that is not adjacent, all behave.
 *
 * WHAT THIS CANNOT COVER, and a browser must: whether the caret stays put while
 * you type in the number box, and that the slider's own max (80) is coarser
 * than the number box's (400) — type 200 and the slider legitimately pins at
 * full travel, which looks like the reported bug and is not.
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
const lift = names => new Function(names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")();

/* A DOM small enough to hold in your head and strict enough to catch the bug.
   `textContent` on an <input> is allowed to be SET — that is exactly what the
   broken code did — but it is not what anything reads, so writing it there
   cannot make a test pass (rule 8). */
const el = (o = {}) => ({
  type: o.type || "text", value: o.value ?? "", checked: !!o.checked,
  textContent: "", dataset: o.dataset || {},
  classList: { contains: c => (o.cls || []).includes(c) },
  nextElementSibling: null,
});
const root = kids => {
  kids.forEach((k, i) => { k.nextElementSibling = kids[i + 1] || null; });
  return { kids, querySelectorAll(sel){
    const m = /\[data-([a-z0-9]+)="([^"]+)"\]/i.exec(sel);
    a(m, `the fake DOM was handed a selector it does not understand: ${sel}`);
    return kids.filter(k => k.dataset[m[1]] === m[2]);
  } };
};
const widthRow = () => {
  const range = el({ type: "range", value: "0.5", dataset: { p: "strokeW" } });
  const num   = el({ type: "number", value: "0.5", dataset: { p: "strokeW" } });
  const other = el({ type: "range", value: "1", dataset: { p: "opacity" } });
  const span  = el({ cls: ["val"] });
  return { range, num, other, span, r: root([range, num, other, span]) };
};

/* ---------- both directions ---------- */

t("dragging the slider moves the number box", () => {
  const S = lift(["syncPanelControls"]);
  const w = widthRow();
  w.range.value = "24";
  S.syncPanelControls(w.r, "p", "strokeW", 24, w.range);
  a(+w.num.value === 24, `the number box reads ${w.num.value}, not 24`);
  a(w.num.textContent === "", "the value was written to textContent, which is what the old line did and nothing renders");
});

t("typing in the number box moves the slider", () => {
  const S = lift(["syncPanelControls"]);
  const w = widthRow();
  w.num.value = "31.5";
  S.syncPanelControls(w.r, "p", "strokeW", 31.5, w.num);
  a(+w.range.value === 31.5, `the slider reads ${w.range.value}, not 31.5 — the reverse direction was never written`);
});

t("the control you are using is not written back to", () => {
  /* Rewriting `.value` under the caret is how a number box eats the digit you
     just typed. The source is excluded by identity, not by comparing values. */
  const S = lift(["syncPanelControls"]);
  const w = widthRow();
  w.num.value = "1";                      // mid-type: "1" on the way to "12"
  S.syncPanelControls(w.r, "p", "strokeW", 1, w.num);
  a(w.num.value === "1", `the field being typed in was rewritten to ${w.num.value}`);
});

t("a control bound to a DIFFERENT key is left alone", () => {
  const S = lift(["syncPanelControls"]);
  const w = widthRow();
  S.syncPanelControls(w.r, "p", "strokeW", 24, w.range);
  a(w.other.value === "1", `the opacity slider was moved to ${w.other.value} by a border-width change`);
});

t("the readout beside a slider still updates, and takes its format", () => {
  const S = lift(["syncPanelControls"]);
  const range = el({ type: "range", value: "0.4", dataset: { p: "opacity" } });
  const span  = el({ cls: ["val"] });
  const r = root([range, span]);
  S.syncPanelControls(r, "p", "opacity", 0.4, range, v => Math.round(v * 100) + "%");
  a(span.textContent === "40%", `the readout says ${JSON.stringify(span.textContent)}, not "40%"`);
});

t("a plain sibling that is not a readout is not scribbled on", () => {
  /* The whole bug in one assertion: the number box IS the slider's next
     sibling. Anything that keys off adjacency rather than off the class will
     write into it and call the job done. */
  const S = lift(["syncPanelControls"]);
  const w = widthRow();
  S.syncPanelControls(w.r, "p", "strokeW", 24, w.range, v => v + "px");
  a(w.num.textContent === "", "the formatted text was written into the number box");
  a(+w.num.value === 24, "the number box was given text instead of a value");
});

t("a checkbox pair syncs `checked`, not `value`", () => {
  const S = lift(["syncPanelControls"]);
  const one = el({ type: "checkbox", checked: false, dataset: { p: "locked" } });
  const two = el({ type: "checkbox", checked: false, dataset: { p: "locked" } });
  const r = root([one, two]);
  S.syncPanelControls(r, "p", "locked", true, one);
  a(two.checked === true, "the second checkbox did not follow");
  a(two.value === "", `the checkbox was given value ${JSON.stringify(two.value)}`);
});

t("a missing root is survived rather than thrown on", () => {
  const S = lift(["syncPanelControls"]);
  S.syncPanelControls(null, "p", "strokeW", 4, null);
});

/* ---------- the handlers, and the claim that this is the only row ---------- */

/* Bounded on the handler's own closing line, whatever it is indented to (rule
   32). Written as "the next `\n  });`" first, which over-spanned the connector
   handler — it is nested a level deeper, so its own closer was skipped and the
   window ran on into code that had nothing to do with it. */
const handlerWindow = attr => {
  const i = pro.indexOf(`fmt.querySelectorAll("[data-${attr}]").forEach(`);
  if (i < 0) return null;
  /* Balanced on the forEach's own parentheses. Two cheaper bounds were tried
     and both were wrong in a way that reported the opposite of what happened
     (rule 40): "the next `\n  });`" over-ran the connector handler, which is
     nested a level deeper, and "the next `});` at any indent" stopped at the
     inner `focus` listener inside the shape handler and cut the window before
     the call it was looking for. */
  const open = pro.indexOf("(", pro.indexOf(".forEach", i));
  let d = 0, j = open;
  for (; j < pro.length; j++){
    if (pro[j] === "(") d++;
    else if (pro[j] === ")"){ d--; if (!d) break; }
  }
  return pro.slice(i, j + 1);
};
/* The third argument of the sync call, as written in the source. A handler that
   passes a literal instead of its own key syncs one property forever. */
const syncKeyArg = win => {
  const m = /syncPanelControls\(\s*[^,]+,\s*[^,]+,\s*([^,]+),/.exec(win || "");
  return m ? m[1].trim() : null;
};

t("the shape panel's handler syncs, and no longer writes to a bare sibling", () => {
  /* A source assertion on a BOUNDED window (rule 32): it proves the call is
     there, not that it runs (rule 7). The behaviour above is what proves the
     function works; this is what proves it is wired to the reported row. */
  const win = handlerWindow("p");
  a(win, "the shape panel's [data-p] handler is not where this expects it");
  a(/syncPanelControls\(/.test(win), "the shape panel handler does not sync its controls");
  a(syncKeyArg(win) === "k",
    `the handler syncs the key ${syncKeyArg(win)} rather than the one it just wrote — one property would sync forever`);
  const stripped = win.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  a(!/nextElementSibling\.textContent/.test(stripped),
    "the shape panel handler still writes straight to nextElementSibling.textContent");
});

t("the sync is not hard-wired to one attribute", () => {
  /* The connector panel keys on `data-c`, not `data-p`. Every test here called
     it with "p" at first, and a sabotage that hard-coded `data-p` inside the
     function survived on exactly that (rule 34). */
  const S = lift(["syncPanelControls"]);
  const range = el({ type: "range", value: "1", dataset: { c: "strokeW" } });
  const num   = el({ type: "number", value: "1", dataset: { c: "strokeW" } });
  const decoy = el({ type: "number", value: "9", dataset: { p: "strokeW" } });
  const r = root([range, num, decoy]);
  S.syncPanelControls(r, "c", "strokeW", 3.5, range);
  a(+num.value === 3.5, `the connector's number box reads ${num.value}, not 3.5`);
  a(decoy.value === "9", "a data-p control was moved by a data-c change");
});

t("the connector panel syncs too, on its own attribute and its own key", () => {
  const win = handlerWindow("c");
  a(win, "the connector panel's [data-c] handler is not where this expects it");
  a(/syncPanelControls\(/.test(win), "the connector handler does not sync its controls");
  a(/syncPanelControls\(\s*fmt,\s*"c"/.test(win),
    "the connector handler syncs on the wrong attribute");
  a(syncKeyArg(win) === "k", `the connector handler syncs the key ${syncKeyArg(win)}, not its own`);
  const stripped = win.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  a(!/nextElementSibling\.textContent/.test(stripped),
    "the connector handler still writes straight to nextElementSibling.textContent");
});

t("every row with two controls on one key is handled by a handler that syncs", () => {
  /* THE "check all" CLAIM, kept true rather than asserted once. The scan is
     re-run against the source each time: if a second paired row appears under a
     handler that does not sync, this names it instead of quietly passing. */
  const rows = pro.split('<div class="frow"').slice(1)
    .map(ch => ch.includes("</div>") ? ch.slice(0, ch.indexOf("</div>") + 6) : ch.slice(0, 400));
  const paired = [];
  for (const row of rows){
    const keys = [...row.matchAll(/data-(p|c|c2|m|t|fxp)="([^"]+)"/g)].map(m => m[1] + ":" + m[2]);
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
    for (const d of new Set(dup)) paired.push(d);
  }
  a(paired.length > 0, "no paired row found at all — the scan has stopped seeing the row it was written for");
  a(paired.includes("p:strokeW"), `the border Width row is not in the scan; found ${paired.join(", ") || "nothing"}`);
  const unsynced = [...new Set(paired)].filter(d => {
    const win = handlerWindow(d.split(":")[0]);
    return !win || !/syncPanelControls\(/.test(win);
  });
  a(!unsynced.length, `these rows pair two controls under a handler that does not sync: ${unsynced.join(", ")}`);
});

t("the opacity handlers are safe for the reason claimed, not by luck", () => {
  /* Three other handlers write `Math.round(s.opacity*100)+"%"` into the next
     sibling of ANY range they are given. That is only safe while opacity is the
     only range in those panels. Asserted, because the day a second range is
     added there it would silently label itself with an opacity percentage. */
  const bad = [];
  for (const attr of ["m", "t", "c2"]){
    const i = pro.indexOf(`data-${attr}="opacity"`);
    if (i < 0) continue;
    const start = pro.lastIndexOf("fmt.innerHTML = `", i);
    const end = pro.indexOf("`;", i);
    if (start < 0 || end < i) continue;
    const panel = pro.slice(start, end);
    const ranges = (panel.match(/type="range"/g) || []).length;
    if (ranges > 1) bad.push(`data-${attr} panel has ${ranges} ranges`);
  }
  a(!bad.length, `${bad.join("; ")} — the opacity readout will label the wrong one`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

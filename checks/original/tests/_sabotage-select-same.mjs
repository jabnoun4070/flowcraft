/* Sabotage sweep for select-same.test.mjs.
 *
 * The suite going red against the ORIGINAL build only proves the functions are
 * new. These break the logic inside the build that has them, which is the only
 * evidence that the assertions are load-bearing.
 *
 * A run that cannot finish — a hang or a top-level throw — counts as CAUGHT,
 * never as survived: reading "no failures reported" as "no failures" is how the
 * N+19 timing regression walked through this harness.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcsel-");

/* ONE MORE DELIBERATELY UNLISTED NO-OP (rule 27, measured before dismissing):
   dropping the `key === "none"` skip in `colorPalette` changes nothing,
   because `sameRgb("none")` is null and the `.filter(e => e.rgb)` at the end
   removes the entry anyway. The skip is kept as a statement of intent. */
const S = [
  // --- rule 1: `none` is a value -------------------------------------------
  /* Both halves, because deleting the guard alone changes nothing — the
     fallthrough returns the same string. That no-op survived the suite on the
     first sweep and is what surfaced the guard being dead code. */
  ["no fill stops being a value (collapses to null)",
   [[`  if (c === "none") return "none";`, ``],
    [`  return c;\n}`, `  return c === "none" ? null : c;\n}`]]],
  ["no fill and white fill become the same thing",
   [[`  if (c === "none") return "none";`, `  if (c === "none") return "#ffffff";`]]],

  // --- rule 2: an attribute a shape does not draw ---------------------------
  ["images answer for their fill again",
   [[`const NO_PAINT = Object.freeze(["image", "svggroup"]);`, `const NO_PAINT = Object.freeze([]);`]]],
  ["an invisible stroke weight counts as an attribute",
   [[`    case "strokeW": return (stroke && stroke !== "none") ? String(+s.strokeW || 0) : null;`,
     `    case "strokeW": return String(+s.strokeW || 0);`]]],
  ["every shape reports a font, text or not",
   [[`    case "font":    return (s.type === "text" || String(s.text || "").trim())\n                             ? (s.font || null) : null;`,
     `    case "font":    return s.font || null;`]]],
  ["a text shape with no text yet loses its font",
   [[`    case "font":    return (s.type === "text" || String(s.text || "").trim())\n                             ? (s.font || null) : null;`,
     `    case "font":    return String(s.text || "").trim() ? (s.font || null) : null;`]]],

  // --- colour normalisation -------------------------------------------------
  ["short hex is no longer expanded",
   [[`    return "#" + (h.length === 3 ? [...h].map(x => x + x).join("") : h);`, `    return "#" + h;`]]],
  ["colours are compared case-sensitively",
   [[`  const c = String(v).trim().toLowerCase();`, `  const c = String(v).trim();`]]],
  ["colours are rounded together",
   [[`    return "#" + (h.length === 3 ? [...h].map(x => x + x).join("") : h);`,
     `    return "#" + (h.length === 3 ? h : h.slice(0, 4));`]]],

  // --- effects --------------------------------------------------------------
  ["a switched-off effect counts as an effect",
   [[`  if (s.fx && s.fx.glow  && s.fx.glow.on)  bits.push("glow");`, `  if (s.fx && s.fx.glow) bits.push("glow");`]]],
  ["a switched-off pattern counts as an effect",
   [[`  if (s.pattern && s.pattern.on) bits.push("pattern:" + (s.pattern.kind || ""));`,
     `  if (s.pattern) bits.push("pattern:" + (s.pattern.kind || ""));`]]],
  ["all effects collapse to one key",
   [[`  return bits.length ? bits.join("+") : null;`, `  return bits.length ? "fx" : null;`]]],
  ["having no effect becomes a matchable value",
   [[`  return bits.length ? bits.join("+") : null;`, `  return bits.join("+");`]]],

  // --- rule 3: null disables --------------------------------------------------
  ["dead entries are dropped from the submenu instead of greyed",
   [[`  return SAME_KINDS.map(({ k, label }) => {`, `  return SAME_KINDS.filter(() => true).map(({ k, label }) => {`],
    [`    return { k, label, value: key, enabled: key != null };`,
     `    return { k, label, value: key, enabled: true };`]]],
  ["a dead entry hides which value it would match",
   [[`    return { k, label, value: key, enabled: key != null };`,
     `    return { k, label, value: null, enabled: key != null };`]]],

  // --- matching ---------------------------------------------------------------
  ["locked shapes are collected again",
   [[`  const hits = shapes.filter(s => !s.locked && sameKey(s, kind) === key);`,
     `  const hits = shapes.filter(s => sameKey(s, kind) === key);`]]],
  ["a locked reference is dropped from its own result",
   [[`  return hits.includes(ref) ? hits : hits.concat([ref]);`, `  return hits;`]]],
  ["an attribute with no value matches every other shape without one",
   [[`  if (key == null) return [];`, ``]]],
  ["fill & stroke stops being stricter than fill alone",
   [[`    case "both":    return (fill && stroke) ? fill + " / " + stroke : null;`,
     `    case "both":    return fill;`]]],
  ["opacity keeps its float noise",
   [[`    case "opacity": return String(Math.round((s.opacity == null ? 1 : s.opacity) * 100));`,
     `    case "opacity": return String(s.opacity == null ? 1 : s.opacity);`]]],
  ["an unset opacity stops meaning fully opaque",
   [[`    case "opacity": return String(Math.round((s.opacity == null ? 1 : s.opacity) * 100));`,
     `    case "opacity": return String(Math.round((s.opacity || 0) * 100));`]]],
  // ---- scope (N+27) ----
  ["group scope ignores nesting and only sees the immediate group",
   [["    const root = shapeRootGroup(ref);", "    const root = ref.grp;"]]],
  ["group scope is ignored entirely",
   [['  if (sameScope === "group" && ref){', '  if (false){']]],
  ["selection scope widens instead of narrowing",
   [['  if (sameScope === "selection" && sel.size > 1)\n    return state.shapes.filter(s => sel.has(s.id));', '']]],
  ["an inapplicable scope finds only the shape itself",
   [["      if (members.length > 1) return members;", "      return members;"]]],
  ["the fallback to the page is silent",
   [['  if (used === state.shapes && sameScope !== "page") return "page (no group to search)";', '']]],
  ["narrowing a single-shape selection to itself",
   [['  if (sameScope === "selection" && sel.size > 1)', '  if (sameScope === "selection")']]],
  ["choosing a scope closes the menu",
   [['  if (act.startsWith("samescope:")){ sameScope = act.slice(10); ctxSameMenu(); return; }',
     '  if (act.startsWith("samescope:")){ sameScope = act.slice(10); ctxMenu.classList.remove("open"); return; }']]],
  ["the dash explainer is dropped",
   [['        ? `<div class="ssnote">A dash means this shape has none of that. ${', '        ? `<div class="ssnote">${']]],
  ["the search goes back to the whole page whatever the scope",
   [["  const hits = sameMatches(sameScopeShapes(ref), ref, kind);", "  const hits = sameMatches(state.shapes, ref, kind);"]]],
  // ---- palette + tolerance (N+29) ----
  ["tolerance is applied when the palette is BUILT, folding the shades away",
   [["    if (e) e.count++; else seen.set(key, { key, rgb: sameRgb(key), count: 1 });",
     "    let hit = null; for (const x of seen.values()) if (colorWithin(x.rgb, sameRgb(key), 6)) hit = x;\n    if (hit) hit.count++; else seen.set(key, { key, rgb: sameRgb(key), count: 1 });"]]],
  ["tolerance is ignored when a swatch is chosen",
   [["    return c && colorWithin(c, rgb, tolPct);", "    return c && colorWithin(c, rgb, 0);"]]],
  ["tolerance matches everything however small",
   [["    return c && colorWithin(c, rgb, tolPct);", "    return c && colorWithin(c, rgb, 100);"]]],
  ["the distance scale is per-channel, so the number lies",
   [["  return (d / MAX_RGB) * 100 <= tolPct;", "  return d <= tolPct;"]]],
  ["full tolerance stops matching everything",
   [["  return (d / MAX_RGB) * 100 <= tolPct;", "  return (d / MAX_RGB) * 100 < tolPct;"]]],
  ["images are counted as carrying a colour",
   [["    if (NO_PAINT.includes(s.type)) continue;\n    const key = sameColorKey(kind === \"stroke\" ? s.stroke : s.fill);", "    const key = sameColorKey(kind === \"stroke\" ? s.stroke : s.fill);"]]],
  ["locked shapes are selected by colour",
   [["    if (s.locked || NO_PAINT.includes(s.type)) return false;", "    if (NO_PAINT.includes(s.type)) return false;"]]],
  ["the border palette shows the fills",
   [['    const key = sameColorKey(kind === "stroke" ? s.stroke : s.fill);', "    const key = sameColorKey(s.fill);"]]],
  ["the palette is not sorted by use",
   [["  return [...seen.values()].filter(e => e.rgb).sort((a, b) => b.count - a.count);",
     "  return [...seen.values()].filter(e => e.rgb);"]]],
  ["a malformed colour parses to NaN instead of null",
   [['  if (!k || !/^#[0-9a-f]{6}$/.test(k)) return null;', '  if (!k || k[0] !== "#") return null;']]],
  ["selecting by colour ignores the chosen scope",
   [["  const shapes = sameScopeShapes(ref);\n  const rgb = sameRgb(key);", "  const shapes = state.shapes;\n  const rgb = sameRgb(key);"]]],
  ["the rows show a count that ignores the tolerance",
   [["    const n = colorMatches(shapes, sameColorKind, e.rgb, sameTol).length;", "    const n = e.count;"]]],
  ["dragging the tolerance slider does not re-count",
   [['  t?.addEventListener("input", () => { sameTol = +t.value; ctxPaletteMenu(); });', '  t?.addEventListener("input", () => { sameTol = +t.value; });']]],
  ["tolerance no longer defaults to exact",
   [["let sameTol = 0;", "let sameTol = 12;"]]],
];


/* ---- Baseline gate -----------------------------------------------------
   A sweep run against a build whose own suite is ALREADY RED is worthless:
   every sabotage "fails the suite" because the suite was failing anyway, and
   the run reports a clean sweep having proved nothing. This happened for real
   — a 45/45 was collected while one assertion was red — so the baseline is
   checked before any sabotage is applied, and the sweep refuses to start.
   Rule 26 says an unfinished run counts as caught; this is its other half. */
async function requireGreenBaseline(suite){
  try {
    const cwd = new URL(".", import.meta.url).pathname;
    const r = execFileSync("node", [suite], { cwd, encoding: "utf8", timeout: 120000 });
    const last = r.trim().split("\n").pop();
    if (!/ 0 failed$/.test(last)){
      console.error(`BASELINE IS RED — refusing to sweep. ${suite}: ${last}`);
      process.exit(2);
    }
  } catch (e) {
    console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`);
    process.exit(2);
  }
}

await requireGreenBaseline("select-same.test.mjs");

let caught = 0, skipped = 0;
for (const [name, reps] of S){
  let out = pro, ok = true;
  for (const [from, to] of reps){
    if (!out.includes(from)){ console.log("SKIP (landmark moved):", name); ok = false; skipped++; break; }
    out = out.replace(from, to);
  }
  if (!ok) continue;
  const path = dir + "/pro.html";
  writeFileSync(path, out);
  let red = false, why = "";
  try {
    const r = execFileSync("node", ["select-same.test.mjs"],
      { cwd: new URL(".", import.meta.url).pathname,
        env: { ...process.env, FC_PRO: path }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    red = !/ 0 failed$/.test(last);
    why = last;
  } catch (e) {
    red = true;                       // non-zero exit, a throw, or a timeout
    why = e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw");
  }
  console.log(red ? "CAUGHT  " : "SURVIVED", "—", name, "|", why);
  if (red) caught++;
}
const run = S.length - skipped;
console.log(`\n${caught}/${run} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === run && !skipped ? 0 : 1);

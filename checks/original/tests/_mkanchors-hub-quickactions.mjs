/* Generate _sabotage-hub-quickactions.json. Rule 100: anchors live here as
 * ordinary strings, counted in their source, and the script REFUSES to write
 * if any occurs other than exactly once. Run it twice — the second run is the
 * idempotence assertion (rule 140).
 *
 * Two files (rule 123): the pure core is flowcraft-quickactions.js, the wiring
 * is flowcraft-hub.html. Hub had NO sweep of any kind before this.
 *   node _mkanchors-hub-quickactions.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
const OUT = new URL("./_sabotage-hub-quickactions.json", import.meta.url);
const SRC = {
  qa:  readFileSync(new URL("../flowcraft-quickactions.js", import.meta.url), "utf8"),
  hub: readFileSync(new URL("../flowcraft-hub.html", import.meta.url), "utf8"),
};
const canary = ["CANARY — no action is ever offered",
  [["export function actionsFor(filenames) {", "export function actionsFor(filenames) { if (1) return [];"]], "qa"];

const sabotages = [
  ["quoted delimiters are split, so every escaped comma becomes a new column",
    [["    } else if (c === '\"') quoted = true;", "    } else if (false) quoted = true;"]], "qa"],
  ["a doubled quote is not unescaped",
    [['      if (c === \'"\') { if (src[i + 1] === \'"\') { cell += \'"\'; i++; } else quoted = false; }',
      '      if (c === \'"\') { quoted = false; }']], "qa"],
  ["a short row is left short, shifting every later column",
    [["while (o.length < columns.length) o.push(\"\");", ""]], "qa"],
  ["the tab delimiter is never detected",
    [['  const d = delimiter || (text.indexOf("\\t") >= 0 && text.indexOf(",") < 0 ? "\\t" : ",");',
      '  const d = delimiter || ",";']], "qa"],
  ["values containing the delimiter are written unquoted",
    [['    return (s.includes(d) || s.includes(\'"\') || s.includes("\\n")) ? `"${s.replace(/"/g, \'""\')}"` : s;',
      "    return s;"]], "qa"],
  ["a leading-zero code is converted to a number and loses its zeros",
    [["  return Number.isFinite(n) && String(n) === s ? n : null;", "  return Number.isFinite(n) ? n : null;"]], "qa"],
  ["nothing is ever typed, so every JSON value comes out a string",
    [["      const n = typed ? looseNumber(raw) : null;", "      const n = null;"]], "qa"],
  ["a key present on only some rows is dropped",
    [["  for (const o of arr) for (const k of Object.keys(o || {})) if (!columns.includes(k)) columns.push(k);",
      "  for (const k of Object.keys(arr[0] || {})) columns.push(k);"]], "qa"],
  ["a nested value is flattened with nothing saying so",
    [['      if (!notes.includes("nested")) notes.push("nested");', ""]], "qa"],
  ["a nested value is dropped entirely instead of stored as text",
    [["      return JSON.stringify(v);", '      return "";']], "qa"],
  ["the tab-in-a-TSV hazard is not reported",
    [['        notes.push("A value contained a tab and was quoted — not every TSV reader honours quoting.");', ""]], "qa"],
  ["every conversion claims a note, so a note stops meaning anything",
    [["  const notes = [];\n  const asTable", '  const notes = ["something was lost"];\n  const asTable']], "qa"],
  ["the action menu is not filtered, so actions that will fail are offered",
    [["    .filter(([, a]) => kinds.every(k => a.from.includes(k)))", "    .filter(() => true)"]], "qa"],
  ["a mixed drop is filtered by ANY file rather than EVERY file",
    [["kinds.every(k => a.from.includes(k))", "kinds.some(k => a.from.includes(k))"]], "qa"],
  ["an unknown extension is offered every action",
    [["  if (!kinds.length) return [];", ""]], "qa"],
  ["jpg is not recognised as jpeg",
    [['  return ({ jpg: "jpeg", jpeg: "jpeg", htm: "html", markdown: "md", txt: "csv" })[e] || e;', "  return e;"]], "qa"],
  ["a failing file removes its result, so the batch no longer lines up with the input",
    [['      out.push({ input: f.name, ok: false, error: e && e.message ? e.message : String(e) });', ""]], "qa"],
  ["the batch stops at the first failure",
    [["    } catch (e) {\n      out.push({ input: f.name, ok: false", "    } catch (e) {\n      throw e;\n      out.push({ input: f.name, ok: false"]], "qa"],
  ["the failure reason is discarded",
    [["error: e && e.message ? e.message : String(e) });", 'error: "failed" });']], "qa"],
  ["the summary hides the failures",
    [['    + (bad ? `, ${bad} failed` : "")', '    + ""']], "qa"],
  ["the summary hides which conversions lost something",
    [['    + (noted ? `, ${noted} with notes` : "")', '    + ""']], "qa"],

  /* The three faults reported from the first real image (H2). */
  ["the SVG loses its xmlns, so a browser shows an XML tree instead of an image",
    [['  return `<svg xmlns="http://www.w3.org/2000/svg" width=', '  return `<svg width=']], "qa"],
  ["the SVG loses its intrinsic size and collapses in an auto-width container",
    [['width="${res.width}" height="${res.height}" viewBox=', "viewBox="]], "qa"],
  ["every layer is drawn in one colour",
    [['fill="${L.color}"', 'fill="#000"']], "qa"],
  ["an .svg is served as plain text, so the browser parses it as XML",
    [['  return ({ svg: "image/svg+xml"', '  return ({ svg: "text/plain"']], "qa"],
  ["the media type is guessed from nothing, so every download is plain text",
    [["})[kindOf(name)] || \"text/plain\";", "})[\"nope\"] || \"text/plain\";"]], "qa"],
  ["removeBackground's plain object is handed to putImageData, which refuses it",
    [["putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);",
      "putImageData(out, 0, 0);"]], "hub"],
  ["the vectorize action asks for a tool name suggestSettings does not know",
    [['const g = suggested(img, "vectorize");', 'const g = suggested(img, "vector");']], "hub"],
  ["trace's geometry is written out as-is instead of wrapped in a document",
    [["    return { name: base + \".svg\", text: QA.layersToSVG(res),",
      "    return { name: base + \".svg\", text: JSON.stringify(res),"]], "hub"],

  /* The scale bug the owner reported: 100% of a real image removed (H3). */
  ["the background tolerance reaches the engine on the UI scale, removing everything",
    [["return { tolerance: (+ui.tolerance) / 100, feather: +ui.feather,", "return { tolerance: +ui.tolerance, feather: +ui.feather,"]], "qa"],
  ["feather is divided too, so the edge softening collapses",
    [["feather: +ui.feather,", "feather: (+ui.feather) / 100,"]], "qa"],
  ["the sampled key colour is dropped, so the background is guessed again",
    [["shrink: +ui.shrink, everywhere: !!ui.everywhere, key };", "shrink: +ui.shrink, everywhere: !!ui.everywhere };"]], "qa"],
  ["trace smoothness reaches the engine on the UI scale",
    [["    smoothness: smoothPct / 100,", "    smoothness: smoothPct,"]], "qa"],
  ["trace corners reach the engine on the UI scale",
    [["    corners: extra.corners != null ? extra.corners / 100 : 0.5,", "    corners: extra.corners != null ? extra.corners : 0.5,"]], "qa"],
  ["removing the whole image is not called out",
    [['  if (pct > 99) return "That removed the whole image — lower the tolerance, or pick a different colour.";', ""]], "qa"],
  ["removing nothing is not called out",
    [['  if (pct < 1) return "That removed almost nothing — raise the tolerance, or pick the background colour.";', ""]], "qa"],
  ["the raw suggestion is handed to removeBackground again",
    [["FCVectorize.removeBackground(img, QA.bgOpts(opts, opts.key || g.key))", "FCVectorize.removeBackground(img, g)"]], "hub"],
  ["the tolerance dial is removed, leaving the measured-bad suggestion unchangeable",
    [['["tolerance","Tolerance",0,100,1],', ""]], "hub"],
  ["the colours dial is removed, so a bad quantisation cannot be corrected",
    [['["colors","Colours",2,24,1],', ""]], "hub"],
  ["there is no way back to the suggested values",
    [['  $("#qaReset").onclick = () => { optsFor = null; openOpts(id); };', ""]], "hub"],

  /* H4 — the preview, and the header the cards showed through. */
  ["the image preview is computed and never shown",
    [["${note}${prev}`;", "${note}`;"]], "hub"],
  ["the preview's file-type test is escaped wrong and matches nothing",
    [["const prev = /[.](png|jpe?g|webp|svg)$/i.test(r.name)", "const prev = /\\\\.(png|svg)$/.test(r.name)"]], "hub"],
  ["the preview skips SVG, so a vectorize result is never shown",
    [["/[.](png|jpe?g|webp|svg)$/i", "/[.](png|jpe?g|webp)$/i"]], "hub"],
  ["every download is previewed as an image, including the CSVs",
    [["/[.](png|jpe?g|webp|svg)$/i.test(r.name)", "true"]], "hub"],
  ["the preview loses its checkerboard, so a transparent cutout looks white",
    [["background-image:linear-gradient(45deg,#e8e8e8 25%", "background-image:none;x:linear-gradient(45deg,#e8e8e8 25%"]], "hub"],
  ["the header goes back to translucent, so cards show through it",
    [["  background:var(--bg);\n", "  background:color-mix(in srgb, var(--bg) 82%, transparent);\n  backdrop-filter:saturate(1.6) blur(12px);\n"]], "hub"],

  ["the Hub stops loading the quick actions",
    [['import * as QA from "./flowcraft-quickactions.js";', ""]], "hub"],
  ["the Hub stops loading the vectorize module the image actions delegate to",
    [['import "./flowcraft-vectorize.js";', ""]], "hub"],
  ["the Hub offers every action rather than the ones the files can feed",
    [["  const acts = QA.actionsFor(picked.map(f => f.name));",
      "  const acts = Object.entries(QA.ACTIONS).map(([id, a]) => ({ id, ...a }));"]], "hub"],
  ["the Hub converts only the first file, so a multi-file drop silently loses the rest",
    [["  const results = await QA.runBatch(id, picked, runOne);",
      "  const results = await QA.runBatch(id, picked.slice(0, 1), runOne);"]], "hub"],
  ["the Hub drops the per-file notes, so a lossy conversion looks clean",
    [['    const note = (r.notes || []).length', "    const note = false"]], "hub"],
  ["the refine link stops using the shared handoff channel",
    [['    try { localStorage.setItem("flowcraft-handoff", JSON.stringify({ kind: "image", from: "hub", ts: Date.now() })); } catch {}', ""]], "hub"],
  ["JPEG flattening of transparency is not reported",
    [['    ? ["Transparency was flattened onto white — JPEG has no alpha channel."] : [];', "    ? [] : [];"]], "hub"],
];

let bad = 0;
for (const [name, reps, file] of [canary, ...sabotages])
  for (const [from] of reps){
    const n = SRC[file || "qa"].split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x in ${file || "qa"} — ${name}\n    ${JSON.stringify(from.slice(0,110))}`); }
  }
if (bad){ console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once.`); process.exit(1); }
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote _sabotage-hub-quickactions.json — ${sabotages.length} sabotages`);

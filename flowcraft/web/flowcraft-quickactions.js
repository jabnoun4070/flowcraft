/* ==========================================================================
 * flowcraft-quickactions.js — the Hub's quick actions.
 *
 * Hub was a launcher: six links and nothing else. These are the operations
 * that have a RIGHT ANSWER, so they can be done in one drop without opening a
 * tool. Anything needing judgement — a cutout you have to look at, a layout —
 * stays in the tool that owns it, and Hub hands off to it pre-loaded.
 *
 * Nothing here is new capability. Every action delegates to a module that
 * already exists and is already swept:
 *   · data formats   -> flowcraft-dataml.js   (toJSONRows, toSqlInserts, …)
 *   · SQL dialects   -> flowcraft-schema.html (parseSQLSchema + genSQL)
 *   · images         -> flowcraft-vectorize.js (removeBackground, trace)
 * The value is reach, not code: those functions have been unreachable from the
 * front door for the life of the app, which is this codebase's most-repeated
 * fault (rules 50, 143, 144).
 *
 * BATCH is the default, not an extra. A person converting one CSV usually has
 * eleven. `runBatch` therefore takes a list and ALWAYS returns one result per
 * input, including the failures — a batch that stops at the first bad file
 * makes the user find it by bisection, and one that silently drops it is
 * worse (rule 108).
 *
 * FIDELITY IS REPORTED. Every conversion that loses something says so in
 * `notes`. JPEG discards alpha; CSV cannot hold nesting; a SQL dialect cannot
 * express every constraint. Silent loss is the fault this whole codebase is
 * built to catch.
 * ========================================================================== */

/** Split a delimited text file. Quote-aware, because a naive split on "," is
 *  wrong for every real export. Returns { columns, rows }. */
export function parseDelimited(text, delimiter) {
  const d = delimiter || (text.indexOf("\t") >= 0 && text.indexOf(",") < 0 ? "\t" : ",");
  const rows = [];
  let row = [], cell = "", quoted = false;
  const src = String(text).replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return { columns: [], rows: [] };
  const columns = rows[0].map(c => c.trim());
  /* A trailing newline leaves one empty row; a row of blanks from a real file
     is a row of blanks and is kept. Only the artefact is dropped. */
  const body = rows.slice(1).filter((r, i) => !(i === rows.length - 2 && r.length === 1 && r[0] === ""));
  return { columns, rows: body.map(r => { const o = r.slice(0, columns.length); while (o.length < columns.length) o.push(""); return o; }) };
}

/** Serialise back out. `delimiter` decides CSV vs TSV. */
export function toDelimited(columns, rows, delimiter) {
  const d = delimiter || ",";
  const q = v => {
    const s = v == null ? "" : String(v);
    return (s.includes(d) || s.includes('"') || s.includes("\n")) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map(q).join(d), ...rows.map(r => r.map(q).join(d))].join("\n") + "\n";
}

/* Rows arrive from a delimited file as strings. JSON can hold numbers, and a
   reader that gets `"007"` back as 7 has lost a zip code — so a value is
   converted only when it round-trips to the SAME text. That rule keeps 1.5 and
   -2 as numbers and leaves 007, 1e5 and +3 alone, which is what a person means
   by "don't change my data". */
export function looseNumber(v) {
  const s = String(v).trim();
  if (s === "" || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && String(n) === s ? n : null;
}

export function rowsToObjects(columns, rows, { typed = true } = {}) {
  return rows.map(r => {
    const o = {};
    columns.forEach((c, i) => {
      const raw = r[i] == null ? "" : r[i];
      const n = typed ? looseNumber(raw) : null;
      o[c] = n === null ? raw : n;
    });
    return o;
  });
}

/** Flatten a JSON array of objects back to a table. Union of keys, first-seen
 *  order, so a ragged array does not lose the columns only some rows have. */
export function objectsToRows(arr) {
  const columns = [];
  for (const o of arr) for (const k of Object.keys(o || {})) if (!columns.includes(k)) columns.push(k);
  const notes = [];
  const rows = arr.map(o => columns.map(c => {
    const v = o ? o[c] : "";
    if (v && typeof v === "object") {
      if (!notes.includes("nested")) notes.push("nested");
      return JSON.stringify(v);
    }
    return v == null ? "" : String(v);
  }));
  return { columns, rows, nested: notes.includes("nested") };
}

/* `trace()` returns { width, height, layers } — geometry, not a document. It
   was written out as-is and the browser showed an XML tree instead of an
   image, which is what a bare object serialised to a .svg looks like.
 *
   Pro's `vecSvgMarkup` does the same assembly and lives in flowcraft-pro.html,
   which cannot be imported — the same structural duplication as `pearson` and
   `uniqueName`, so the suite asserts the two AGREE (rules 53, 117).
 *
   `width` and `height` are not decoration: an <svg> carrying only a viewBox
   has no intrinsic size and collapses to nothing in an auto-width container. */
export function layersToSVG(res) {
  const body = (res.layers || []).map(L => `<path d="${L.d}" fill="${L.color}" fill-rule="evenodd"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${res.width}" height="${res.height}" viewBox="0 0 ${res.width} ${res.height}">${body}</svg>`;
}

/* A download needs the media type its extension implies. An .svg handed to the
   browser as text/plain is parsed as XML and shown as a document tree — which
   is exactly how the vectorize action was reported. */
export function mimeFor(name) {
  return ({ svg: "image/svg+xml", json: "application/json", ndjson: "application/x-ndjson",
            csv: "text/csv", tsv: "text/tab-separated-values", md: "text/markdown",
            sql: "application/sql", html: "text/html" })[kindOf(name)] || "text/plain";
}

/* ---- the UI scale, which is NOT the engine scale ------------------------
 * MEASURED, from a real image the owner reported: `suggestSettings` returns
 * `tolerance: 18` and `removeBackground` computes `tolerance * MAX_RGB_DIST`,
 * so it expects 0..1. Passing the suggestion straight through was 100x too
 * high and removed the ENTIRE image — 160,000 of 160,000 pixels, `removed:
 * 1.000`. Pro never hit it because `bgrValues()` divides by 100 on the way out
 * of its sliders.
 *
 * Two functions in one module disagreeing about a unit is the sharpest form of
 * rule 108: both are correct alone, the composition is silently wrong, and the
 * output looks like a plausible picture of failure rather than an error. These
 * converters are the boundary, in one place, and the suite asserts they agree
 * with Pro's (rules 53, 117, 121). */
export function bgOpts(ui, key) {
  return { tolerance: (+ui.tolerance) / 100, feather: +ui.feather,
           shrink: +ui.shrink, everywhere: !!ui.everywhere, key };
}
export function vecTraceOpts(colors, smoothPct, noisePct, mode, pixels, extra) {
  extra = extra || {};
  const kind = extra.kind || "color";
  return {
    mode: kind, colors: colors, grays: colors,
    threshold: kind === "bw" ? Math.max(0.02, Math.min(0.98, colors / 24)) : 0.5,
    smoothness: smoothPct / 100,
    corners: extra.corners != null ? extra.corners / 100 : 0.5,
    ignoreWhite: !!extra.ignoreWhite,
    ignoreWhiteEverywhere: !!extra.whiteEverywhere,
    noise: Math.max(2, (pixels || 1e4) * (0.0002 + (noisePct / 100) * 0.004)),
    smooth: mode === "curved",
  };
}

/* Removing everything and removing nothing both render as a plausible picture
   of failure, so the result has to say which happened. Pro's `bgrAdvice` says
   the same things; the duplication is structural and asserted to agree. */
export function bgAdvice(removed) {
  const pct = removed * 100;
  if (pct > 99) return "That removed the whole image — lower the tolerance, or pick a different colour.";
  if (pct < 1) return "That removed almost nothing — raise the tolerance, or pick the background colour.";
  return "";
}

/* ---------------------------------------------------------------- actions */

/* Each action declares what it accepts and what it produces, so the Hub can
   show only the actions a dropped file can actually feed — rather than listing
   everything and failing after the click. */
export const ACTIONS = {
  "csv-to-json":  { from: ["csv", "tsv"],  to: "json", label: "CSV/TSV → JSON",      kind: "data" },
  "csv-to-ndjson":{ from: ["csv", "tsv"],  to: "ndjson", label: "CSV/TSV → NDJSON",  kind: "data" },
  "csv-to-tsv":   { from: ["csv"],         to: "tsv",  label: "CSV → TSV",           kind: "data" },
  "tsv-to-csv":   { from: ["tsv"],         to: "csv",  label: "TSV → CSV",           kind: "data" },
  "csv-to-md":    { from: ["csv", "tsv"],  to: "md",   label: "CSV/TSV → Markdown",  kind: "data" },
  "csv-to-sql":   { from: ["csv", "tsv"],  to: "sql",  label: "CSV/TSV → SQL INSERTs", kind: "data" },
  "json-to-csv":  { from: ["json", "ndjson"], to: "csv", label: "JSON → CSV",        kind: "data" },
  "json-to-tsv":  { from: ["json", "ndjson"], to: "tsv", label: "JSON → TSV",        kind: "data" },
  "png-to-jpeg":  { from: ["png", "webp"], to: "jpeg", label: "→ JPEG",              kind: "image" },
  "png-to-webp":  { from: ["png", "jpeg"], to: "webp", label: "→ WebP",              kind: "image" },
  "to-png":       { from: ["jpeg", "webp"],to: "png",  label: "→ PNG",               kind: "image" },
  "remove-bg":    { from: ["png", "jpeg", "webp"], to: "png", label: "Remove background", kind: "image", refine: "pro" },
  "vectorize":    { from: ["png", "jpeg", "webp"], to: "svg", label: "Vectorize (→ SVG)", kind: "image", refine: "pro" },
  "sql-dialect":  { from: ["sql"],         to: "sql",  label: "Convert SQL dialect", kind: "sql" },
};

/** Which extension a file has, normalised. Unknown returns "". */
export function kindOf(filename) {
  const m = /\.([a-z0-9]+)$/i.exec(String(filename || ""));
  if (!m) return "";
  const e = m[1].toLowerCase();
  return ({ jpg: "jpeg", jpeg: "jpeg", htm: "html", markdown: "md", txt: "csv" })[e] || e;
}

/** The actions a set of dropped files can actually feed. Order is the
 *  declaration order, so the menu does not reshuffle between drops. */
export function actionsFor(filenames) {
  const kinds = [...new Set(filenames.map(kindOf).filter(Boolean))];
  if (!kinds.length) return [];
  return Object.entries(ACTIONS)
    .filter(([, a]) => kinds.every(k => a.from.includes(k)))
    .map(([id, a]) => ({ id, ...a }));
}

/** Run one text action. Returns { name, text, notes } or throws. */
export function runTextAction(id, name, text, ML, opts = {}) {
  /* No `if (!ACTIONS[id]) throw` here: the switch's default already refuses by
     name, and a guard the later branch covers is a claim the reader has to
     verify (rules 93, 151). Its sabotage survived, which is how dead
     defensive code announces itself. */
  const base = String(name).replace(/\.[^.]+$/, "");
  const notes = [];
  const asTable = () => {
    if (kindOf(name) === "json" || kindOf(name) === "ndjson") {
      const parsed = kindOf(name) === "ndjson"
        ? text.split("\n").filter(l => l.trim()).map(l => JSON.parse(l))
        : JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error("Expected a JSON array of objects");
      const t = objectsToRows(parsed);
      if (t.nested) notes.push("Nested values were stored as JSON text — a table cannot hold nesting.");
      return t;
    }
    return parseDelimited(text, kindOf(name) === "tsv" ? "\t" : ",");
  };
  switch (id) {
    case "csv-to-json": {
      const { columns, rows } = asTable();
      return { name: base + ".json", text: JSON.stringify(rowsToObjects(columns, rows), null, 1), notes };
    }
    case "csv-to-ndjson": {
      const { columns, rows } = asTable();
      return { name: base + ".ndjson", text: rowsToObjects(columns, rows).map(o => JSON.stringify(o)).join("\n") + "\n", notes };
    }
    case "csv-to-tsv": case "tsv-to-csv": case "json-to-csv": case "json-to-tsv": {
      const { columns, rows } = asTable();
      const tab = id.endsWith("tsv");
      if (tab && rows.some(r => r.some(v => String(v).includes("\t"))))
        notes.push("A value contained a tab and was quoted — not every TSV reader honours quoting.");
      return { name: base + (tab ? ".tsv" : ".csv"), text: toDelimited(columns, rows, tab ? "\t" : ","), notes };
    }
    case "csv-to-md": {
      const { columns, rows } = asTable();
      return { name: base + ".md", text: ML.toMarkdownTable(columns, rows), notes };
    }
    case "csv-to-sql": {
      const { columns, rows } = asTable();
      return { name: base + ".sql", text: ML.toSqlInserts(opts.table || base, columns, rows), notes };
    }
    default: throw new Error(`${id} is not a text action`);
  }
}

/** Run one action over many files, ALWAYS returning one result per input.
 *
 *  A batch that stops at the first bad file makes the user find it by
 *  bisection; one that silently drops it is worse. Failures come back in place,
 *  with the file named and the reason attached, and the order of the output
 *  matches the order of the input so a person can read the two side by side. */
export async function runBatch(id, files, run) {
  const out = [];
  for (const f of files) {
    try {
      const r = await run(id, f);
      out.push({ input: f.name, ok: true, ...r });
    } catch (e) {
      out.push({ input: f.name, ok: false, error: e && e.message ? e.message : String(e) });
    }
  }
  return out;
}

/** One line summarising a batch, for a surface that cannot show every row. */
export function batchSummary(results) {
  const ok = results.filter(r => r.ok).length, bad = results.length - ok;
  const noted = results.filter(r => r.ok && r.notes && r.notes.length).length;
  if (!results.length) return "Nothing to convert.";
  return `${ok} of ${results.length} converted`
    + (bad ? `, ${bad} failed` : "")
    + (noted ? `, ${noted} with notes` : "")
    + ".";
}

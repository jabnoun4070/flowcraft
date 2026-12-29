/* ============================================================
 * flowcraft-dataml.js — the analyst's half of the Data explorer
 *
 * Pure functions only. Everything here takes data in and gives data
 * back, which is why it can be unit-tested without a browser (see
 * tests/dataml.test.mjs). The HTML wires these to buttons.
 *
 * Four groups:
 *   1. Feature engineering — encoding, scaling, binning, regex, outliers
 *   2. Diagnostics        — red flags, quality score, EDA narrative
 *   3. LaTeX              — tables both directions, TikZ/PGFPlots charts
 *   4. Codegen            — recipe → pandas / polars / SQL / Markdown
 * ============================================================ */

/* ---------- small shared helpers ---------- */

const num = v => {
  if (v === null || v === undefined || v === "") return NaN;
  return numCell(v) ?? NaN;
};
const isBlank = v => v === null || v === undefined || String(v).trim() === "";
const colVals = (rows, i) => rows.map(r => r[i]);
const numVals = (rows, i) => colVals(rows, i).map(num).filter(Number.isFinite);
const quantile = (sorted, q) => {
  if (!sorted.length) return NaN;
  const p = (sorted.length - 1) * q, b = Math.floor(p), r = p - b;
  return sorted[b + 1] !== undefined ? sorted[b] + r * (sorted[b + 1] - sorted[b]) : sorted[b];
};
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const std = a => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
};
/* The THIRD structural duplication in this codebase, and the reason is always
   the same: `flowcraft-data.html`'s classic script cannot ES-import this
   module, because an import fails outright from `file://`. `pearson` was the
   first and `uniqueColName`/`uniqueName` the second.
 *
 * These two are NOT the same as `isBlank`/`num` above, and the difference is a
 * wrong answer rather than a style choice. `isBlank` calls only whitespace
 * missing; the app also calls "n/a", "null", "none", "nan" and "-" missing, so
 * a profile built on `isBlank` records "n/a" as a CATEGORY and next month's
 * drift report announces it as a new one. `num` accepts anything `Number()`
 * does; the app's `toNum` strips all whitespace and rejects non-finite values.
 *
 * `isBlank` and `num` are left alone because `redFlags`, `qualityScore` and
 * `profile` are built on them and changing those is a separate decision on a
 * surface no sweep covers. What holds these two to the app's rules instead is
 * `data-profile.test.mjs`, which asserts they AGREE with `isMissing` and
 * `toNum` lifted out of the page (rules 53, 117). */
const isMissingCell = v => v === "" || v == null || /^(na|n\/a|null|none|nan|-)?$/i.test(String(v).trim());
const numCell = v => { if (typeof v === "number") return isFinite(v) ? v : null; let s = String(v); if (/[,\s]/.test(s)) s=s.replace(/\s/g,""); if (s.includes(",")) s=/^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s)||/^[+-]?\d{1,2}(,\d{2})+,\d{3}(\.\d*)?$/.test(s) ? s.replace(/,/g,"") : /^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(s) ? s.replace(/\./g,"").replace(",",".") : /^[+-]?\d*,\d+(e[+-]?\d+)?$/i.test(s) ? s.replace(",",".") : s; if (s === "" || isNaN(s) || !isFinite(s)) return null; return +s; };

/* An id column has one category per row. Writing all of them into a preset
   makes the preset the size of the dataset, which is the one thing a profile
   must not be. Capped — and the cap is RECORDED on the column, because a
   truncated set cannot answer "is this category new?" and the drift report
   that reads it has to know that. */
const PROFILE_CATEGORY_CAP = 50;

/**
 * The artefact saved alongside a pipeline so that next month's file can be
 * compared against last month's (BACKLOG-DATA Wave 3 items 2 and 3).
 *
 * `types` comes from the CALLER — `ds.columns.map((_,i)=>colType(i))` — and
 * there is deliberately no fallback. `profile()` above has its own numeric
 * heuristic at 80% of present values where the app's `inferType` needs 92%;
 * MEASURED, they disagree outright on an 85% column, one saying num and the
 * other cat. A profile that records a type the app does not hold would send a
 * drift report to compare quartiles on a column rendered as text, so a
 * mismatched `types` array is refused rather than guessed around (rule 121).
 */
export function datasetProfile(ds, types, meta = {}) {
  if (!Array.isArray(types) || types.length !== ds.columns.length)
    throw new Error(`datasetProfile needs one type per column: got ${Array.isArray(types) ? types.length : typeof types} for ${ds.columns.length} columns`);
  return {
    name: meta.name || "",
    created: new Date().toISOString(),
    rowCount: ds.rows.length,
    columns: ds.columns.map((name, i) => {
      const vals = colVals(ds.rows, i);
      const present = vals.filter(v => !isMissingCell(v));
      const type = types[i];
      const c = {
        name, index: i, type,
        missing: vals.length - present.length,
        present: present.length,
        distinct: new Set(present.map(v => String(v).trim())).size,
        /* Only meaningful on a numeric column. `null` rather than 0 on a text
           column, because 0 reads as "no parse failures" and would make every
           text column look like it had just stopped failing. */
        unparseable: null,
        numeric: null,
        categories: null,
        categoriesTruncated: false,
      };
      if (type === "num") {
        const ns = present.map(numCell).filter(v => v !== null).sort((a, b) => a - b);
        c.unparseable = present.length - ns.length;
        c.numeric = ns.length ? {
          count: ns.length, min: ns[0], max: ns[ns.length - 1], mean: mean(ns),
          q1: quantile(ns, 0.25), median: quantile(ns, 0.5), q3: quantile(ns, 0.75),
        } : null;
      } else {
        const set = [...new Set(present.map(v => String(v).trim()))].sort();
        c.categoriesTruncated = set.length > PROFILE_CATEGORY_CAP;
        c.categories = set.slice(0, PROFILE_CATEGORY_CAP);
      }
      return c;
    }),
  };
}

/* "Moved enough to mention" is a judgement that differs per dataset, so these
   are DEFAULTS for an argument rather than constants. A constant cannot be
   tested at its boundary without editing the source. */
const DRIFT_DEFAULTS = { missing: 0.1, parse: 0.02, median: 0.25, rows: 0.5 };

/**
 * Compare the profile a pipeline was authored against (see `datasetProfile`)
 * to the dataset being handed to it now. BACKLOG-DATA Wave 3 item 3.
 *
 * INPUT-SIDE: one profile, taken before the recipe runs. That is the failure
 * this answers — last month's recipe on this month's export, numbers quietly
 * different, nothing on screen saying so (rule 108).
 *
 * It reports FINDINGS, not a diff. A diff of two profiles is noise; every
 * count moves. A finding names a column, carries a level, and is something a
 * person would act on. Where it CANNOT know — a category set that was capped
 * when the profile was taken — it says so rather than guessing in either
 * direction (rule 57).
 */
export function driftReport(profile, ds, types, opts = {}) {
  if (!profile || typeof profile !== "object" || !Array.isArray(profile.columns))
    throw new Error("driftReport needs a profile with a column list — this preset has none");
  const th = { ...DRIFT_DEFAULTS, ...opts };
  const now = datasetProfile(ds, types, {});
  const findings = [];
  const add = (level, kind, index, col, title, detail, extra) =>
    findings.push({ level, kind, index, col, title, detail, ...(extra || {}) });

  const rowsBefore = profile.rowCount, rowsAfter = now.rowCount;
  if (rowsBefore > 0 && Math.abs(rowsAfter - rowsBefore) / rowsBefore > th.rows)
    add(rowsAfter < rowsBefore ? "warn" : "info", "row-count", -1, null,
      `Row count went from ${rowsBefore} to ${rowsAfter}`,
      `The profile was taken on ${rowsBefore} rows; this file has ${rowsAfter}.`);

  const byName = new Map(now.columns.map(c => [c.name, c]));
  for (const was of profile.columns) {
    const is = byName.get(was.name);
    /* A column the recipe reads being absent is not a warning — every step
       naming it will refuse, and the run will silently do less than it says. */
    if (!is) {
      add("error", "column-missing", was.index, was.name,
        `“${was.name}” isn't in this file`,
        `The pipeline was built against a file that had it. Steps naming it will be skipped.`);
      continue;
    }
    if (was.type !== is.type) {
      add("warn", "type-changed", is.index, is.name,
        `“${is.name}” is now ${is.type}, not ${was.type}`,
        `Type changed from ${was.type} to ${is.type}, so any step that assumed the old one may behave differently.`);
      continue; /* every comparison below assumes the type held */
    }

    const wasMiss = was.total ? was.missing / (was.present + was.missing) : 0;
    const isMiss = (is.present + is.missing) ? is.missing / (is.present + is.missing) : 0;
    if (Math.abs(isMiss - wasMiss) > th.missing)
      add("warn", "missing-rate", is.index, is.name,
        `“${is.name}” is ${Math.round(isMiss * 100)}% empty, was ${Math.round(wasMiss * 100)}%`,
        `Missing rate moved from ${Math.round(wasMiss * 100)}% to ${Math.round(isMiss * 100)}%.`);

    if (was.type === "num") {
      const wasRate = was.present ? was.unparseable / was.present : 0;
      const isRate = is.present ? is.unparseable / is.present : 0;
      /* The case Wave 3 names by hand: a rate that was 0% and is now 4%. The
         column still reads as numeric and nothing on screen changes. */
      /* Direction matters in the TITLE. A rate that improved is still worth
         reporting — it usually means an upstream cleaning step changed — but
         announcing "0% no longer parses" at warn level is simply wrong, and
         building the walkthrough fixture is what surfaced it. */
      if (Math.abs(isRate - wasRate) > th.parse)
        add(isRate > wasRate ? "warn" : "info", "parse-rate", is.index, is.name,
          isRate > wasRate
            ? `${Math.round(isRate * 100)}% of “${is.name}” no longer parses as a number`
            : `“${is.name}” now parses cleanly, and ${Math.round(wasRate * 100)}% of it did not before`,
          `Parse failures went from ${Math.round(wasRate * 100)}% to ${Math.round(isRate * 100)}% of present cells.`);

      if (was.numeric && is.numeric) {
        /* Scaled by the profiled IQR, not by the median: a median near zero
           makes a relative move meaningless, and a spread of zero makes it
           infinite. Falls back to the magnitude of the median, then to an
           absolute comparison, so no branch divides by zero. */
        const scale = (was.numeric.q3 - was.numeric.q1) || Math.abs(was.numeric.median) || 1;
        const moved = Math.abs(is.numeric.median - was.numeric.median) / scale;
        if (moved > th.median)
          add("warn", "median-moved", is.index, is.name,
            `“${is.name}” has a different middle: ${is.numeric.median} was ${was.numeric.median}`,
            `Median moved from ${was.numeric.median} to ${is.numeric.median}, ${moved.toFixed(2)}× the profiled spread.`);
      }
    } else {
      /* A capped set cannot answer "is this new?". Diffing it anyway would
         report every member past the cap as removed — dozens of confident,
         wrong findings. Silence would be a quieter wrong answer. */
      if (was.categoriesTruncated || is.categoriesTruncated) {
        add("info", "categories-unknown", is.index, is.name,
          `Can't compare the values in “${is.name}”`,
          `The profile recorded at most ${PROFILE_CATEGORY_CAP} of its ${was.distinct} values, so new ones can't be told from unrecorded ones.`);
      } else {
        const before = new Set(was.categories || []), after = new Set(is.categories || []);
        const gained = [...after].filter(v => !before.has(v));
        const lost = [...before].filter(v => !after.has(v));
        if (gained.length)
          add("warn", "categories-new", is.index, is.name,
            `“${is.name}” has ${gained.length} value${gained.length === 1 ? "" : "s"} the pipeline hasn't seen`,
            `New: ${gained.join(", ")}.`, { values: gained });
        if (lost.length)
          add("info", "categories-gone", is.index, is.name,
            `${lost.length} value${lost.length === 1 ? "" : "s"} of “${is.name}” no longer appear`,
            `Gone: ${lost.join(", ")}.`, { values: lost });
      }
    }
  }

  const wasNames = new Set(profile.columns.map(c => c.name));
  for (const c of now.columns)
    if (!wasNames.has(c.name))
      add("info", "column-new", c.index, c.name,
        `“${c.name}” is new`, `This column wasn't in the file the pipeline was built against.`);

  /* Deterministic order — the whole point is comparing this month's report to
     last month's, and a report that reorders itself diffs as changed. */
  findings.sort((x, y) => x.index - y.index || x.kind.localeCompare(y.kind));
  return { ok: findings.length === 0, rowsBefore, rowsAfter, findings };
}

/* A file's SHAPE, for matching a saved pipeline to it. BACKLOG-DATA Wave 3
   item 4.

   Order-independent and case-insensitive: exports reorder columns and change
   case between systems constantly, and a signature that breaks on either is
   one that never fires in practice. The unit separator between names matters —
   joining on nothing would make ["ab","c"] and ["a","bc"] the same file. */
export function columnSignature(columns) {
  return (columns || []).map(c => String(c).trim().toLowerCase()).sort().join("\u0001");
}

/* Rank the saved pipelines by how well they fit a file.
 *
 * GRADED, not boolean. "Exactly this shape", "has everything the recipe needs
 * plus extras" and "missing something" are three different answers, and
 * collapsing them either hides usable pipelines or offers broken ones.
 *
 * A pipeline missing a column it needs is still surfaced, ranked last, with the
 * column named — `planPipeline` already reports per step what it cannot run,
 * and hiding the pipeline entirely leaves a person wondering where last
 * month's recipe went (rule 57).
 *
 * An entry with NO source columns is skipped rather than matched: the empty
 * set is a subset of every file, so the naive reading offers it for
 * everything, confidently and wrongly. */
export function matchPipelines(store, columns) {
  const have = new Set((columns || []).map(c => String(c).trim().toLowerCase()));
  const RANK = { exact: 0, covers: 1, partial: 2 };
  const out = [];
  for (const pipeline of store || []) {
    const need = (pipeline && pipeline.sourceColumns) || [];
    const norm = need.map(c => String(c).trim().toLowerCase());
    const missing = [...new Set(norm.filter(c => !have.has(c)))];
    /* Nothing in common — and this ALSO covers the two cases an earlier draft
       guarded separately: a pipeline with no source columns (0 === 0) and a
       file with no columns (all missing). Both extra guards were unreachable,
       and the sweep proved it by surviving their removal. A guard that cannot
       fire is not caution, it is a claim the reader has to check (rule 93). */
    if (missing.length === norm.length) continue;
    const level = missing.length ? "partial"
      : (columnSignature(need) === columnSignature(columns) ? "exact" : "covers");
    /* The missing names are reported as the pipeline spelled them, not
       lowercased, because that is what the person will look for on screen. */
    const shown = need.filter(c => missing.includes(String(c).trim().toLowerCase()));
    out.push({ pipeline, level, missing: [...new Set(shown)] });
  }
  /* Usefulness first, then recency, then name — deterministic all the way
     down, or the offer moves under the pointer between two identical loads. */
  out.sort((x, y) => RANK[x.level] - RANK[y.level]
    || (y.pipeline.saved || 0) - (x.pipeline.saved || 0)
    || String(x.pipeline.name).localeCompare(String(y.pipeline.name)));
  return out;
}

/** Make a column name safe and unique against an existing list. */
export function uniqueName(base, existing) {
  let n = String(base).replace(/\s+/g, "_").replace(/[^\w.]/g, "") || "col";
  if (!existing.includes(n)) return n;
  let i = 2;
  while (existing.includes(`${n}_${i}`)) i++;
  return `${n}_${i}`;
}

/* ============================================================
 * 1. FEATURE ENGINEERING
 * ============================================================ */

/**
 * One-hot encode a categorical column.
 * topN caps the number of dummies (everything else is ignored rather
 * than lumped, so the columns stay interpretable); dropFirst avoids the
 * dummy-variable trap for linear models.
 */
export function oneHotEncode(ds, colIdx, { topN = 20, dropFirst = false, keepOriginal = false } = {}) {
  const counts = new Map();
  for (const r of ds.rows) {
    const v = isBlank(r[colIdx]) ? "(missing)" : String(r[colIdx]).trim();
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  let levels = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  const truncated = levels.length > topN;
  levels = levels.slice(0, topN);
  if (dropFirst) levels = levels.slice(1);
  if (!levels.length) return { columns: ds.columns.slice(), rows: ds.rows.map(r => r.slice()), added: [], truncated };

  const src = ds.columns[colIdx];
  const names = [];
  const existing = ds.columns.slice();
  for (const lv of levels) {
    const n = uniqueName(`${src}_${lv}`, existing);
    existing.push(n); names.push(n);
  }
  const columns = ds.columns.slice();
  const rows = ds.rows.map(r => r.slice());
  const insertAt = keepOriginal ? colIdx + 1 : colIdx;
  columns.splice(insertAt, keepOriginal ? 0 : 1, ...names);
  for (let ri = 0; ri < rows.length; ri++) {
    const v = isBlank(ds.rows[ri][colIdx]) ? "(missing)" : String(ds.rows[ri][colIdx]).trim();
    const dummies = levels.map(lv => (v === lv ? 1 : 0));
    rows[ri].splice(insertAt, keepOriginal ? 0 : 1, ...dummies);
  }
  return { columns, rows, added: names, truncated, levels };
}

/** Min-max to [0,1] or z-score. Constant columns become 0 rather than NaN. */
export function scaleColumn(ds, colIdx, method = "minmax") {
  const vals = numVals(ds.rows, colIdx);
  if (!vals.length) return { rows: ds.rows.map(r => r.slice()), stats: null };
  let f, stats;
  if (method === "zscore") {
    const m = mean(vals), sd = std(vals);
    stats = { mean: m, std: sd };
    f = v => (sd === 0 ? 0 : (v - m) / sd);
  } else {
    const lo = Math.min(...vals), hi = Math.max(...vals);
    stats = { min: lo, max: hi };
    f = v => (hi === lo ? 0 : (v - lo) / (hi - lo));
  }
  const rows = ds.rows.map(r => {
    const c = r.slice(), n = num(c[colIdx]);
    if (Number.isFinite(n)) c[colIdx] = round(f(n), 6);
    return c;
  });
  return { rows, stats };
}
const round = (v, d) => { const p = 10 ** d; return Math.round(v * p) / p; };

/** Discretise a numeric column into equal-width or quantile bins. */
export function binColumn(ds, colIdx, { bins = 5, method = "width", labels = "range" } = {}) {
  const vals = numVals(ds.rows, colIdx).sort((a, b) => a - b);
  if (vals.length < 2) return null;
  let edges = [];
  if (method === "quantile") {
    for (let i = 0; i <= bins; i++) edges.push(quantile(vals, i / bins));
    edges = [...new Set(edges)];                 // ties collapse bins
    if (edges.length < 2) return null;
  } else {
    const lo = vals[0], hi = vals[vals.length - 1];
    if (lo === hi) return null;
    const step = (hi - lo) / bins;
    for (let i = 0; i <= bins; i++) edges.push(lo + step * i);
  }
  const fmt = v => (Number.isInteger(v) ? String(v) : String(round(v, 2)));
  const nameOf = i => labels === "index" ? String(i + 1)
    : `${fmt(edges[i])}–${fmt(edges[i + 1])}`;
  const assign = v => {
    if (!Number.isFinite(v)) return "";
    for (let i = 0; i < edges.length - 1; i++) {
      const last = i === edges.length - 2;
      if (v >= edges[i] && (last ? v <= edges[i + 1] : v < edges[i + 1])) return nameOf(i);
    }
    return v < edges[0] ? nameOf(0) : nameOf(edges.length - 2);
  };
  const name = uniqueName(`${ds.columns[colIdx]}_bin`, ds.columns);
  const columns = [...ds.columns.slice(0, colIdx + 1), name, ...ds.columns.slice(colIdx + 1)];
  const rows = ds.rows.map(r => {
    const c = r.slice();
    c.splice(colIdx + 1, 0, assign(num(r[colIdx])));
    return c;
  });
  return { columns, rows, edges, name };
}

/**
 * Regex over a text column.
 * mode "extract" pulls capture groups into new columns; "match" writes a
 * 1/0 flag; "replace" rewrites in place.
 */
export function regexColumn(ds, colIdx, pattern, { mode = "extract", flags = "", replacement = "", groupNames = null } = {}) {
  let re;
  try { re = new RegExp(pattern, flags.includes("g") || mode !== "replace" ? flags : flags + "g"); }
  catch (e) { return { error: "That regular expression isn't valid: " + e.message }; }

  const src = ds.columns[colIdx];
  if (mode === "replace") {
    const rows = ds.rows.map(r => {
      const c = r.slice();
      c[colIdx] = String(c[colIdx] ?? "").replace(re, replacement);
      return c;
    });
    return { columns: ds.columns.slice(), rows };
  }
  if (mode === "match") {
    const name = uniqueName(`${src}_matches`, ds.columns);
    const test = new RegExp(pattern, flags.replace("g", ""));
    const columns = [...ds.columns.slice(0, colIdx + 1), name, ...ds.columns.slice(colIdx + 1)];
    const rows = ds.rows.map(r => {
      const c = r.slice();
      c.splice(colIdx + 1, 0, test.test(String(r[colIdx] ?? "")) ? 1 : 0);
      return c;
    });
    return { columns, rows, added: [name] };
  }
  // extract
  const probe = new RegExp(pattern, flags.replace("g", ""));
  const sample = ds.rows.map(r => probe.exec(String(r[colIdx] ?? ""))).find(Boolean);
  const nGroups = sample ? Math.max(0, sample.length - 1) : 0;
  if (!nGroups) return { error: "That pattern has no capture groups — wrap the part you want in parentheses." };
  const existing = ds.columns.slice();
  const names = [];
  for (let g = 0; g < nGroups; g++) {
    const base = (groupNames && groupNames[g]) || `${src}_g${g + 1}`;
    const n = uniqueName(base, existing);
    existing.push(n); names.push(n);
  }
  const columns = [...ds.columns.slice(0, colIdx + 1), ...names, ...ds.columns.slice(colIdx + 1)];
  const rows = ds.rows.map(r => {
    const c = r.slice();
    const m = probe.exec(String(r[colIdx] ?? ""));
    c.splice(colIdx + 1, 0, ...names.map((_, g) => (m && m[g + 1] !== undefined ? m[g + 1] : "")));
    return c;
  });
  return { columns, rows, added: names };
}

/** Tukey fences — the same rule the inspector already uses for outlier counts. */
export function outlierBounds(ds, colIdx, k = 1.5) {
  const vals = numVals(ds.rows, colIdx).sort((a, b) => a - b);
  if (vals.length < 4) return null;
  const q1 = quantile(vals, 0.25), q3 = quantile(vals, 0.75), iqr = q3 - q1;
  return { q1, q3, iqr, lo: q1 - k * iqr, hi: q3 + k * iqr };
}

/** action: "clip" | "null" | "filter" */
export function handleOutliers(ds, colIdx, action = "clip", k = 1.5) {
  const b = outlierBounds(ds, colIdx, k);
  if (!b) return null;
  let affected = 0;
  if (action === "filter") {
    const rows = ds.rows.filter(r => {
      const n = num(r[colIdx]);
      if (!Number.isFinite(n)) return true;       // keep blanks; that.s a missingness issue, not an outlier one
      const keep = n >= b.lo && n <= b.hi;
      if (!keep) affected++;
      return keep;
    });
    return { rows, affected, bounds: b };
  }
  const rows = ds.rows.map(r => {
    const c = r.slice(), n = num(c[colIdx]);
    if (!Number.isFinite(n)) return c;
    if (n < b.lo || n > b.hi) {
      affected++;
      c[colIdx] = action === "null" ? "" : round(Math.min(b.hi, Math.max(b.lo, n)), 6);
    }
    return c;
  });
  return { rows, affected, bounds: b };
}

/* ---------- fuzzy text clustering ---------- */

/** Order-insensitive fingerprint: lowercase, strip punctuation, sort tokens. */
export function fingerprint(s) {
  return String(s ?? "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s]/g, " ")
    .trim().split(/\s+/).filter(Boolean).sort().join(" ");
}

export function levenshtein(a, b) {
  a = String(a); b = String(b);
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
export const similarity = (a, b) => {
  const m = Math.max(String(a).length, String(b).length);
  return m === 0 ? 1 : 1 - levenshtein(a, b) / m;
};

/**
 * Cluster near-identical values. Fingerprint first (cheap, catches
 * word-order and punctuation), then edit distance within the leftovers.
 * Only returns clusters with more than one distinct spelling.
 */
export function clusterValues(values, { threshold = 0.85, maxCompare = 1200 } = {}) {
  const counts = new Map();
  for (const v of values) {
    if (isBlank(v)) continue;
    const k = String(v).trim();
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const distinct = [...counts.keys()];
  const byFp = new Map();
  for (const v of distinct) {
    const f = fingerprint(v);
    if (!byFp.has(f)) byFp.set(f, []);
    byFp.get(f).push(v);
  }
  const clusters = [];
  const claimed = new Set();
  for (const [, members] of byFp) {
    if (members.length > 1) {
      members.forEach(m => claimed.add(m));
      clusters.push(members);
    }
  }
  // Edit distance for the rest, but only when the column is small enough
  // that O(n²) is honest — otherwise fingerprinting alone has to do.
  const rest = distinct.filter(v => !claimed.has(v));
  if (rest.length <= maxCompare) {
    for (let i = 0; i < rest.length; i++) {
      if (claimed.has(rest[i])) continue;
      const group = [rest[i]];
      for (let j = i + 1; j < rest.length; j++) {
        if (claimed.has(rest[j])) continue;
        if (similarity(rest[i].toLowerCase(), rest[j].toLowerCase()) >= threshold) {
          group.push(rest[j]); claimed.add(rest[j]);
        }
      }
      if (group.length > 1) { claimed.add(rest[i]); clusters.push(group); }
    }
  }
  return clusters.map(members => {
    const sorted = members.slice().sort((a, b) => (counts.get(b) - counts.get(a)) || a.localeCompare(b));
    return {
      canonical: sorted[0],
      members: sorted,
      rows: sorted.reduce((n, m) => n + counts.get(m), 0),
      counts: Object.fromEntries(sorted.map(m => [m, counts.get(m)]))
    };
  }).sort((a, b) => b.rows - a.rows);
}

export function mergeValues(ds, colIdx, mapping) {
  let affected = 0;
  const rows = ds.rows.map(r => {
    const c = r.slice(), k = String(c[colIdx] ?? "").trim();
    if (Object.prototype.hasOwnProperty.call(mapping, k) && mapping[k] !== k) {
      c[colIdx] = mapping[k]; affected++;
    }
    return c;
  });
  return { rows, affected };
}

/* ============================================================
 * 2. DIAGNOSTICS
 * ============================================================ */

/* ONE CONTRACT, shared with the inline copy in flowcraft-data.html — see the
   comment there for why the duplicate is structural and cannot be deleted.
   The refusal sentinel is `null`, not NaN: this module's callers all test
   `Number.isFinite(r)`, and `Number.isFinite(null)` is false, so they are
   unaffected; the app's callers test `r != null`, and `NaN == null` is false,
   so NaN would print as text in a heatmap cell. `null` is the only sentinel
   both sets of callers already handle correctly. */
export function pearson(xs, ys) {
  /* xs.length: the pairwise filter below already drops any index past the
     shorter array, since num(undefined) is NaN. See the app's copy. */
  const n = xs.length;
  if (n < 3) return null;
  const a = [], b = [];
  for (let i = 0; i < n; i++) {
    const x = num(xs[i]), y = num(ys[i]);
    if (Number.isFinite(x) && Number.isFinite(y)) { a.push(x); b.push(y); }
  }
  if (a.length < 3) return null;
  const ma = mean(a), mb = mean(b);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < a.length; i++) {
    const dx = a[i] - ma, dy = b[i] - mb;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return (sxx === 0 || syy === 0) ? null : sxy / Math.sqrt(sxx * syy);
}

/** Per-column facts the other diagnostics build on. */
export function profile(ds) {
  return ds.columns.map((name, i) => {
    const vals = colVals(ds.rows, i);
    const missing = vals.filter(isBlank).length;
    const present = vals.length - missing;
    const distinct = new Set(vals.filter(v => !isBlank(v)).map(v => String(v).trim())).size;
    const nums = numVals(ds.rows, i);
    const numeric = present > 0 && nums.length >= present * 0.8;
    return {
      name, index: i, missing, present, total: vals.length,
      missingPct: vals.length ? missing / vals.length : 0,
      distinct, uniquePct: present ? distinct / present : 0,
      numeric,
      variance: numeric && nums.length > 1 ? std(nums) ** 2 : null,
      mean: numeric && nums.length ? mean(nums) : null
    };
  });
}

/**
 * The red-flag scan. Each finding carries a `fix` describing a one-click
 * remedy the UI can offer — the point is to be actionable, not just to
 * complain.
 */
export function redFlags(ds, { corrThreshold = 0.9, missingThreshold = 0.3, uniqueThreshold = 0.95 } = {}) {
  const p = profile(ds);
  const flags = [];

  for (const c of p) {
    if (c.total && c.missingPct > missingThreshold)
      flags.push({ level: "warn", kind: "missing", col: c.name, index: c.index,
        title: `${c.name} is ${Math.round(c.missingPct * 100)}% empty`,
        detail: "Columns this sparse usually hurt a model more than they help.",
        fix: { label: "Drop column", op: "drop", col: c.name } });

    if (c.present > 1 && c.distinct === 1)
      flags.push({ level: "warn", kind: "constant", col: c.name, index: c.index,
        title: `${c.name} has only one value`,
        detail: "A constant column carries no information.",
        fix: { label: "Drop column", op: "drop", col: c.name } });

    if (c.numeric && c.variance === 0 && c.present > 1)
      flags.push({ level: "warn", kind: "zerovar", col: c.name, index: c.index,
        title: `${c.name} has zero variance`,
        detail: "Every value is identical, so it can't explain anything.",
        fix: { label: "Drop column", op: "drop", col: c.name } });

    if (!c.numeric && c.present > 20 && c.uniquePct > uniqueThreshold)
      flags.push({ level: "info", kind: "pseudoid", col: c.name, index: c.index,
        title: `${c.name} looks like an identifier`,
        detail: `${Math.round(c.uniquePct * 100)}% of values are unique — likely an ID, not a feature.`,
        fix: { label: "Drop column", op: "drop", col: c.name } });
  }

  // Collinearity between numeric columns
  const nums = p.filter(c => c.numeric && c.variance !== 0);
  const kept = new Map(), asNums = i => { if (!kept.has(i)) kept.set(i, colVals(ds.rows, i).map(numCell)); return kept.get(i); };     // each column is read once, not once for every pair
  for (let i = 0; i < nums.length; i++) {
    for (let j = i + 1; j < nums.length; j++) {
      const r = pearson(asNums(nums[i].index), asNums(nums[j].index));
      if (Number.isFinite(r) && Math.abs(r) >= corrThreshold) {
        flags.push({ level: Math.abs(r) > 0.98 ? "warn" : "info", kind: "collinear",
          col: nums[j].name, index: nums[j].index,
          title: `${nums[i].name} and ${nums[j].name} are ${r > 0 ? "" : "inversely "}near-identical (r = ${r.toFixed(3)})`,
          detail: Math.abs(r) > 0.98
            ? "This is high enough to suggest one was derived from the other — check for target leakage."
            : "Strongly collinear features destabilise linear models.",
          fix: { label: `Drop ${nums[j].name}`, op: "drop", col: nums[j].name } });
      }
    }
  }
  const order = { warn: 0, info: 1 };
  return flags.sort((a, b) => order[a.level] - order[b.level]);
}

/**
 * A single number for "is this data usable yet".
 * Completeness = how much isn't missing. Uniqueness penalises duplicate
 * rows. Consistency penalises columns whose values don't parse uniformly.
 */
export function qualityScore(ds) {
  // An empty dataset has no measurable quality. Return a fully-shaped
  // object anyway — callers format `parts` straight into reports, and a
  // missing key renders as "undefined%".
  if (!ds || !ds.rows || !ds.rows.length)
    return { score: 0, parts: { completeness: 0, uniqueness: 0, consistency: 0 },
             dupes: 0, missing: 0, cells: 0, empty: true };
  const p = profile(ds);
  const cells = ds.rows.length * ds.columns.length;
  const missing = p.reduce((n, c) => n + c.missing, 0);
  const completeness = cells ? 1 - missing / cells : 1;

  const seen = new Set();
  let dupes = 0;
  for (const r of ds.rows) { const k = r.join("\u0001"); if (seen.has(k)) dupes++; else seen.add(k); }
  const uniqueness = ds.rows.length ? 1 - dupes / ds.rows.length : 1;

  let consistent = 0;
  for (const c of p) {
    if (!c.present) { consistent += 1; continue; }
    const vals = colVals(ds.rows, c.index).filter(v => !isBlank(v));
    const parsed = vals.filter(v => Number.isFinite(num(v))).length;
    // Either mostly numeric or mostly not — a 50/50 split means mixed junk.
    consistent += Math.max(parsed, vals.length - parsed) / vals.length;
  }
  const consistency = p.length ? consistent / p.length : 1;

  const score = Math.round((completeness * 0.45 + uniqueness * 0.25 + consistency * 0.30) * 100);
  return {
    score,
    parts: {
      completeness: Math.round(completeness * 100),
      uniqueness: Math.round(uniqueness * 100),
      consistency: Math.round(consistency * 100)
    },
    dupes, missing, cells
  };
}

/** Plain-English summary someone can paste into a report. */
export function edaNarrative(ds) {
  const p = profile(ds);
  const q = qualityScore(ds);
  const flags = redFlags(ds);
  const out = [];

  if (!ds || !ds.rows || !ds.rows.length || !ds.columns.length)
    return ["The dataset is empty — load a file to see a summary."];
  out.push(`The dataset has ${ds.rows.length.toLocaleString()} rows and ${ds.columns.length} columns.`);
  const numeric = p.filter(c => c.numeric).length;
  out.push(`${numeric} column${numeric === 1 ? " is" : "s are"} numeric and ${p.length - numeric} categorical or text.`);
  out.push(`Overall data quality scores ${q.score}/100 (completeness ${q.parts.completeness}%, uniqueness ${q.parts.uniqueness}%, consistency ${q.parts.consistency}%).`);

  if (q.dupes) out.push(`${q.dupes.toLocaleString()} duplicate row${q.dupes === 1 ? "" : "s"} were found.`);

  const worst = p.filter(c => c.missingPct > 0).sort((a, b) => b.missingPct - a.missingPct).slice(0, 3);
  if (worst.length) {
    out.push(`Missing values are concentrated in ${worst.map(c => `${c.name} (${Math.round(c.missingPct * 100)}%)`).join(", ")}.`);
  } else out.push("No missing values were found.");

  // Correlations worth mentioning
  const nums = p.filter(c => c.numeric && c.variance !== 0);
  const pairs = [];
  const kept = new Map(), asNums = i => { if (!kept.has(i)) kept.set(i, colVals(ds.rows, i).map(numCell)); return kept.get(i); };     // each column is read once, not once for every pair
  for (let i = 0; i < nums.length; i++)
    for (let j = i + 1; j < nums.length; j++) {
      const r = pearson(asNums(nums[i].index), asNums(nums[j].index));
      if (Number.isFinite(r)) pairs.push({ a: nums[i].name, b: nums[j].name, r });
    }
  pairs.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
  if (pairs.length && Math.abs(pairs[0].r) > 0.5) {
    out.push(`The strongest relationship is between ${pairs[0].a} and ${pairs[0].b} (r = ${pairs[0].r.toFixed(2)})${pairs[1] && Math.abs(pairs[1].r) > 0.5 ? `, followed by ${pairs[1].a} and ${pairs[1].b} (r = ${pairs[1].r.toFixed(2)})` : ""}.`);
  } else if (nums.length > 1) {
    out.push("No strong linear relationships were found between the numeric columns.");
  }

  // Distribution notes
  for (const c of p.filter(x => x.numeric).slice(0, 12)) {
    const v = numVals(ds.rows, c.index).sort((a, b) => a - b);
    if (v.length < 8) continue;
    const m = mean(v), sd = std(v);
    if (sd === 0) continue;
    const skew = (v.length / ((v.length - 1) * (v.length - 2))) * v.reduce((s, x) => s + ((x - m) / sd) ** 3, 0);
    if (Math.abs(skew) > 1.5)
      out.push(`${c.name} is strongly ${skew > 0 ? "right" : "left"}-skewed (skew ${skew.toFixed(2)}), so a log or rank transform may help.`);
  }

  const warns = flags.filter(f => f.level === "warn");
  if (warns.length) out.push(`${warns.length} issue${warns.length === 1 ? "" : "s"} need attention: ${warns.slice(0, 4).map(f => f.title).join("; ")}${warns.length > 4 ? "; and others" : ""}.`);
  else out.push("No blocking data-quality issues were detected.");

  return out;
}

/* ============================================================
 * 3. LATEX
 * ============================================================ */

const LTX_ESC = [[/\\/g, "\\textbackslash{}"], [/&/g, "\\&"], [/%/g, "\\%"],
  [/\$/g, "\\$"], [/#/g, "\\#"], [/_/g, "\\_"], [/\{/g, "\\{"], [/\}/g, "\\}"],
  [/~/g, "\\textasciitilde{}"], [/\^/g, "\\textasciicircum{}"]];
export function latexEscape(s) {
  let t = String(s ?? "");
  for (const [re, to] of LTX_ESC) t = t.replace(re, to);
  return t;
}

/**
 * booktabs table. Numeric columns are right-aligned and rounded; the
 * max (or min) per numeric column can be bolded, which is the usual
 * convention in results tables.
 */
export function toLatexTable(ds, {
  rows = null, caption = "", label = "", precision = 2,
  boldExtreme = "none", maxRows = 200, booktabs = true
} = {}) {
  const data = (rows || ds.rows).slice(0, maxRows);
  const isNum = ds.columns.map((_, i) => {
    const v = data.map(r => r[i]).filter(x => !isBlank(x));
    return v.length > 0 && v.every(x => Number.isFinite(num(x)));
  });
  const extreme = ds.columns.map((_, i) => {
    if (!isNum[i] || boldExtreme === "none") return null;
    const v = data.map(r => num(r[i])).filter(Number.isFinite);
    if (!v.length) return null;
    return boldExtreme === "min" ? Math.min(...v) : Math.max(...v);
  });
  const fmt = (v, i) => {
    if (isBlank(v)) return "";
    if (isNum[i]) {
      const n = num(v);
      const s = Number.isInteger(n) && precision === 0 ? String(n) : n.toFixed(precision);
      return (extreme[i] !== null && Math.abs(n - extreme[i]) < 1e-12) ? `\\textbf{${s}}` : s;
    }
    return latexEscape(v);
  };
  const align = ds.columns.map((_, i) => (isNum[i] ? "r" : "l")).join("");
  const L = [];
  L.push("\\begin{table}[htbp]");
  L.push("  \\centering");
  if (caption) L.push(`  \\caption{${latexEscape(caption)}}`);
  if (label) L.push(`  \\label{tab:${String(label).replace(/[^\w:-]/g, "")}}`);
  L.push(`  \\begin{tabular}{${align}}`);
  L.push(booktabs ? "    \\toprule" : "    \\hline");
  L.push("    " + ds.columns.map(c => `\\textbf{${latexEscape(c)}}`).join(" & ") + " \\\\");
  L.push(booktabs ? "    \\midrule" : "    \\hline");
  for (const r of data) L.push("    " + ds.columns.map((_, i) => fmt(r[i], i)).join(" & ") + " \\\\");
  L.push(booktabs ? "    \\bottomrule" : "    \\hline");
  L.push("  \\end{tabular}");
  if ((rows || ds.rows).length > maxRows)
    L.push(`  % showing first ${maxRows} of ${(rows || ds.rows).length} rows`);
  L.push("\\end{table}");
  const pre = booktabs ? "% requires \\usepackage{booktabs}\n" : "";
  return pre + L.join("\n");
}

/** Parse \begin{tabular}...\end{tabular} back into columns + rows. */
export function parseLatexTable(tex) {
  const src = String(tex || "");
  const body = (src.match(/\\begin\{tabular\}(?:\[[^\]]*\])?\s*\{[^}]*\}([\s\S]*?)\\end\{tabular\}/) || [])[1]
    || (src.match(/\\begin\{array\}\s*\{[^}]*\}([\s\S]*?)\\end\{array\}/) || [])[1]
    // Bare rows are allowed (people paste just the body), but only if they
    // actually look like a table — otherwise prose would parse as one row.
    || (/&/.test(src) && /\\\\/.test(src) ? src : null);
  if (body === null)
    return { error: "No table found. Paste the \\begin{tabular} … \\end{tabular} block, or rows separated by & and \\\\." };

  const cleaned = body
    .replace(/\\(?:toprule|midrule|bottomrule|hline|endhead|endfoot)\b/g, "")
    .replace(/\\cmidrule(?:\([^)]*\))?\s*\{[^}]*\}/g, "")
    .replace(/%[^\n]*/g, "");

  const rawRows = cleaned.split(/\\\\/).map(r => r.trim()).filter(Boolean);
  const stripCell = c => c
    .replace(/\\multicolumn\{\d+\}\{[^}]*\}\{([\s\S]*?)\}/g, "$1")
    .replace(/\\(?:textbf|textit|texttt|emph|mathbf|mathrm|text|bm)\{([\s\S]*?)\}/g, "$1")
    .replace(/\$([^$]*)\$/g, "$1")
    .replace(/\\[a-zA-Z]+\s*/g, "")
    .replace(/[{}]/g, "")
    .replace(/\\([&%$#_{}])/g, "$1")
    .replace(/~/g, " ")
    .trim();

  const grid = rawRows.map(r => r.split(/(?<!\\)&/).map(stripCell))
    .filter(cells => cells.some(c => c !== ""));
  if (!grid.length) return { error: "No table rows found. Make sure the text includes \\begin{tabular} … \\end{tabular}." };

  const width = Math.max(...grid.map(r => r.length));
  const norm = grid.map(r => { const c = r.slice(); while (c.length < width) c.push(""); return c; });
  const caption = (src.match(/\\caption\{([\s\S]*?)\}/) || [])[1];
  return {
    columns: norm[0].map((c, i) => c || `col${i + 1}`),
    rows: norm.slice(1),
    caption: caption ? stripCell(caption) : null
  };
}

/**
 * PGFPlots code for the chart currently on screen.
 * kind: "hist" | "scatter" | "bar" | "line"
 */
export function toPgfPlots(spec) {
  const { kind = "scatter", title = "", xlabel = "", ylabel = "", data = [], series = [] } = spec;
  const esc = s => latexEscape(s);
  const L = ["% requires \\usepackage{pgfplots}", "\\pgfplotsset{compat=1.18}",
    "\\begin{tikzpicture}"];
  const common = [
    title ? `title={${esc(title)}}` : "",
    xlabel ? `xlabel={${esc(xlabel)}}` : "",
    ylabel ? `ylabel={${esc(ylabel)}}` : "",
    "width=10cm", "height=7cm", "grid=major", "grid style={dashed,gray!25}"
  ].filter(Boolean);

  if (kind === "hist" || kind === "bar") {
    const cats = data.map(d => String(d.label ?? d.x));
    const numericCats = cats.every(c => Number.isFinite(Number(c)));
    L.push(`\\begin{axis}[${common.join(", ")}, ybar, bar width=6pt, ymin=0${
      numericCats ? "" : `, symbolic x coords={${cats.map(esc).join(",")}}, xtick=data, x tick label style={rotate=45,anchor=east}`}]`);
    L.push("\\addplot+[fill=blue!35, draw=blue!60!black] coordinates {");
    L.push("  " + data.map(d => `(${numericCats ? Number(d.label ?? d.x) : esc(String(d.label ?? d.x))},${Number(d.value ?? d.y) || 0})`).join(" "));
    L.push("};");
    L.push("\\end{axis}");
  } else if (kind === "line") {
    L.push(`\\begin{axis}[${common.join(", ")}, legend pos=north west]`);
    const all = series.length ? series : [{ name: "", points: data }];
    for (const s of all) {
      L.push("\\addplot+[mark=none, thick] coordinates {");
      L.push("  " + (s.points || []).map(p => `(${Number(p.x)},${Number(p.y)})`).join(" "));
      L.push("};");
      if (s.name) L.push(`\\addlegendentry{${esc(s.name)}}`);
    }
    L.push("\\end{axis}");
  } else {
    L.push(`\\begin{axis}[${common.join(", ")}, only marks]`);
    L.push("\\addplot+[mark=*, mark size=1.1pt, draw=blue!70!black, fill=blue!45] coordinates {");
    L.push("  " + data.map(d => `(${Number(d.x)},${Number(d.y)})`).join(" "));
    L.push("};");
    L.push("\\end{axis}");
  }
  L.push("\\end{tikzpicture}");
  return L.join("\n");
}

/* ============================================================
 * 4. CODEGEN — recipe to runnable code
 * ============================================================ */

/* An aggregate step carries the output column names its recorder resolved
   (`sizeAs`, and `as` on each aggregate). They are NOT recomputed here: one
   implementation of the naming, in flowcraft-data.html, is the only thing that
   guarantees the generated script names a column the same as the app did. A
   step that lacks them — a hand-edited pipeline file — is refused and carried
   as a comment, because a script that quietly names a column differently is
   worse than one that says it could not be written (rules 57, 103). */
const AGG_KINDS = ["sum", "mean", "median", "min", "max"];
const PL_AGG = { sum: "sum", mean: "mean", median: "median", min: "min", max: "max" };
const SQL_AGG = { sum: "SUM", mean: "AVG", min: "MIN", max: "MAX" };
function aggParts(s) {
  const aggs = s.aggs || [];
  if (!s.col) return null;
  if (s.size && !s.sizeAs) return null;
  if (!s.size && !aggs.length) return null;
  for (const g of aggs) if (!g.col || !g.as || !AGG_KINDS.includes(g.kind)) return null;
  /* `keyType` is additive: presets written before D11 do not have it. Absent
     means UNKNOWN, not "text" — the emitters say so rather than guessing, since
     guessing wrong silently reorders the output (rule 57). */
  return { sizeAs: s.size ? s.sizeAs : null, aggs, keyType: s.keyType || null };
}

const pyStr = s => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const sqlId = s => `"${String(s).replace(/"/g, '""')}"`;
const sqlStr = s => `'${String(s).replace(/'/g, "''")}'`;

/**
 * Turn structured recipe specs into pandas / polars / SQL.
 * Steps recorded before specs existed (or by ops that don't have one)
 * are emitted as comments rather than silently dropped — a half-correct
 * script is worse than an honest one.
 */
export function toPython(recipe, { flavour = "pandas", table = "df", source = "data.csv" } = {}) {
  const L = [];
  if (flavour === "polars") {
    L.push("import polars as pl", "", `${table} = pl.read_csv(${pyStr(source)})`, "");
  } else {
    L.push("import pandas as pd", "import numpy as np", "", `${table} = pd.read_csv(${pyStr(source)})`, "");
  }
  let unsupported = 0;
  for (const step of recipe) {
    const text = typeof step === "string" ? step : step.text;
    const s = (step && typeof step === "object") ? step.spec : null;
    if (!s) { L.push(`# ${text}   (no code equivalent recorded)`); unsupported++; continue; }
    L.push(`# ${text}`);
    const c = s.col;
    if (flavour === "polars") {
      switch (s.op) {
        case "drop":     L.push(`${table} = ${table}.drop(${pyStr(c)})`); break;
        case "rename":   L.push(`${table} = ${table}.rename({${pyStr(c)}: ${pyStr(s.to)}})`); break;
        case "trim":     L.push(`${table} = ${table}.with_columns(pl.col(${pyStr(c)}).str.strip_chars())`); break;
        case "dropna":   L.push(`${table} = ${table}.drop_nulls(subset=[${pyStr(c)}])`); break;
        case "fillna":   L.push(`${table} = ${table}.with_columns(pl.col(${pyStr(c)}).fill_null(${JSON.stringify(s.value)}))`); break;
        case "dedupe":   L.push(`${table} = ${table}.unique()`); break;
        case "filter":   L.push(`${table} = ${table}.filter(pl.col(${pyStr(c)}) ${s.cmp || "=="} ${JSON.stringify(s.value)})`); break;
        case "scale":    L.push(s.method === "zscore"
                            ? `${table} = ${table}.with_columns(((pl.col(${pyStr(c)}) - pl.col(${pyStr(c)}).mean()) / pl.col(${pyStr(c)}).std()).alias(${pyStr(c)}))`
                            : `${table} = ${table}.with_columns(((pl.col(${pyStr(c)}) - pl.col(${pyStr(c)}).min()) / (pl.col(${pyStr(c)}).max() - pl.col(${pyStr(c)}).min())).alias(${pyStr(c)}))`); break;
        case "onehot":   L.push(`${table} = ${table}.to_dummies(columns=[${pyStr(c)}])`); break;
        case "clip":     L.push(`${table} = ${table}.with_columns(pl.col(${pyStr(c)}).clip(${s.lo}, ${s.hi}))`); break;
        case "merge":    L.push(`${table} = ${table}.with_columns(pl.col(${pyStr(c)}).replace(${JSON.stringify(s.mapping)}))`); break;
        case "regex":    L.push(`${table} = ${table}.with_columns(pl.col(${pyStr(c)}).str.extract(${pyStr(s.pattern)}, 1).alias(${pyStr(s.into || c + "_extract")}))`); break;
        case "bin":      L.push(`# binning: use pl.cut(); edges = ${JSON.stringify(s.edges || [])}`); break;
        case "aggregate": {
          const parts = aggParts(s);
          if (!parts){ L.push(`# (${s.op}: recorded without output column names, so no code can be written for it)`); unsupported++; break; }
          const es = [];
          if (parts.sizeAs) es.push(`pl.len().alias(${pyStr(parts.sizeAs)})`);
          for (const g of parts.aggs) es.push(`pl.col(${pyStr(g.col)}).${PL_AGG[g.kind]}().alias(${pyStr(g.as)})`);
          /* `nulls_last=True` is not decoration: polars puts nulls FIRST by
             default, so an unparseable key would lead the table while the app
             puts it last. */
          const sort = parts.keyType === "num"
            ? `.sort(pl.col(${pyStr(c)}).cast(pl.Float64, strict=False), nulls_last=True)`
            : `.sort(${pyStr(c)})`;
          if (!parts.keyType) L.push(`# this preset predates recorded key types — row order may differ from the app`);
          L.push(`${table} = ${table}.group_by(${pyStr(c)}).agg([${es.join(", ")}])${sort}`);
          break;
        }
        default:         L.push(`# (${s.op}: no polars equivalent generated)`); unsupported++;
      }
    } else {
      switch (s.op) {
        case "drop":     L.push(`${table} = ${table}.drop(columns=[${pyStr(c)}])`); break;
        case "rename":   L.push(`${table} = ${table}.rename(columns={${pyStr(c)}: ${pyStr(s.to)}})`); break;
        case "trim":     L.push(`${table}[${pyStr(c)}] = ${table}[${pyStr(c)}].astype(str).str.strip()`); break;
        case "dropna":   L.push(`${table} = ${table}.dropna(subset=[${pyStr(c)}])`); break;
        case "fillna":   L.push(`${table}[${pyStr(c)}] = ${table}[${pyStr(c)}].fillna(${JSON.stringify(s.value)})`); break;
        case "dedupe":   L.push(`${table} = ${table}.drop_duplicates()`); break;
        case "filter":   L.push(`${table} = ${table}[${table}[${pyStr(c)}] ${s.cmp || "=="} ${JSON.stringify(s.value)}]`); break;
        case "sort":     L.push(`${table} = ${table}.sort_values(${pyStr(c)}, ascending=${s.dir === "desc" ? "False" : "True"})`); break;
        case "astype":   L.push(`${table}[${pyStr(c)}] = ${table}[${pyStr(c)}].astype(${pyStr(s.to === "number" ? "float" : "str")})`); break;
        case "scale":    L.push(s.method === "zscore"
                            ? `${table}[${pyStr(c)}] = (${table}[${pyStr(c)}] - ${table}[${pyStr(c)}].mean()) / ${table}[${pyStr(c)}].std()`
                            : `${table}[${pyStr(c)}] = (${table}[${pyStr(c)}] - ${table}[${pyStr(c)}].min()) / (${table}[${pyStr(c)}].max() - ${table}[${pyStr(c)}].min())`); break;
        case "onehot":   L.push(`${table} = pd.get_dummies(${table}, columns=[${pyStr(c)}]${s.dropFirst ? ", drop_first=True" : ""})`); break;
        case "bin":      L.push(`${table}[${pyStr(s.into || c + "_bin")}] = pd.${s.method === "quantile" ? "qcut" : "cut"}(${table}[${pyStr(c)}], ${s.method === "quantile" ? (s.bins || 5) : JSON.stringify(s.edges || s.bins || 5)}${s.method === "quantile" ? "" : ", include_lowest=True"})`); break;
        case "clip":     L.push(`${table}[${pyStr(c)}] = ${table}[${pyStr(c)}].clip(${s.lo}, ${s.hi})`); break;
        case "nullout":  L.push(`${table}.loc[(${table}[${pyStr(c)}] < ${s.lo}) | (${table}[${pyStr(c)}] > ${s.hi}), ${pyStr(c)}] = np.nan`); break;
        case "outfilter":L.push(`${table} = ${table}[(${table}[${pyStr(c)}] >= ${s.lo}) & (${table}[${pyStr(c)}] <= ${s.hi})]`); break;
        case "merge":    L.push(`${table}[${pyStr(c)}] = ${table}[${pyStr(c)}].replace(${JSON.stringify(s.mapping)})`); break;
        case "regex":    L.push(s.mode === "replace"
                            ? `${table}[${pyStr(c)}] = ${table}[${pyStr(c)}].astype(str).str.replace(r${pyStr(s.pattern)}, ${pyStr(s.replacement || "")}, regex=True)`
                            : `${table}[${pyStr(s.into || c + "_extract")}] = ${table}[${pyStr(c)}].astype(str).str.extract(r${pyStr(s.pattern)})`); break;
        case "sample":   L.push(`${table} = ${table}.sample(n=${s.n || 1000}, random_state=42)`); break;
        case "aggregate": {
          const parts = aggParts(s);
          if (!parts){ L.push(`# (${s.op}: recorded without output column names, so no code can be written for it)`); unsupported++; break; }
          const named = [];
          if (parts.sizeAs) named.push(`${pyStr(parts.sizeAs)}: (${pyStr(c)}, "size")`);
          for (const g of parts.aggs) named.push(`${pyStr(g.as)}: (${pyStr(g.col)}, ${pyStr(g.kind === "mean" ? "mean" : g.kind)})`);
          L.push(`${table} = ${table}.groupby(${pyStr(c)}, as_index=False).agg(**{${named.join(", ")}})`);
          /* The app sorts a numeric key NUMERICALLY. pandas sorts by dtype, so
             a column with a few unparseable cells reads as `object` and sorts
             lexicographically. Sorting through a coerced KEY rather than
             coercing the column leaves the exported data untouched, and
             `errors="coerce"` puts the unparseable rows last — which is where
             `aggregateDataset` puts them too. */
          if (parts.keyType === "num")
            L.push(`${table} = ${table}.sort_values(${pyStr(c)}, key=lambda s: pd.to_numeric(s, errors="coerce")).reset_index(drop=True)`);
          else {
            if (!parts.keyType) L.push(`# this preset predates recorded key types — row order may differ from the app`);
            L.push(`${table} = ${table}.sort_values(${pyStr(c)}).reset_index(drop=True)`);
          }
          break;
        }
        default:         L.push(`# (${s.op}: no pandas equivalent generated)`); unsupported++;
      }
    }
    L.push("");
  }
  L.push(flavour === "polars" ? `${table}.write_csv("cleaned.csv")` : `${table}.to_csv("cleaned.csv", index=False)`);
  if (unsupported) L.splice(flavour === "polars" ? 3 : 4, 0,
    `# Note: ${unsupported} step${unsupported === 1 ? "" : "s"} could not be expressed as code and appear as comments.`);
  return L.join("\n");
}

/* One stage of a generated query: the steps between two aggregates, plus the
   aggregate that closes it. Split out of `toSQL` so that a recipe with a
   GROUP BY in it can be emitted as a chain of CTEs rather than refused.
   Previously everything accumulated into ONE `SELECT`, which is only sound
   while every step describes the same rows — so a step recorded AFTER an
   aggregate named columns that did not exist yet and had to be dropped with a
   note. Stages are what make it expressible. */
function sqlAccumulate(steps, notes) {
  const acc = { wheres: [], selectDrops: new Set(), renames: new Map(), exprs: new Map(),
                deduped: false, orderBy: null, limit: null };
  for (const step of steps) {
    const text = typeof step === "string" ? step : step.text;
    const s = (step && typeof step === "object") ? step.spec : null;
    if (!s) { notes.push(text); continue; }
    const c = s.col;
    switch (s.op) {
      case "drop":      acc.selectDrops.add(c); break;
      case "rename":    acc.renames.set(c, s.to); break;
      case "trim":      acc.exprs.set(c, `TRIM(${sqlId(c)})`); break;
      case "dropna":    acc.wheres.push(`${sqlId(c)} IS NOT NULL`); break;
      case "fillna":    acc.exprs.set(c, `COALESCE(${sqlId(c)}, ${typeof s.value === "number" ? s.value : sqlStr(s.value)})`); break;
      case "dedupe":    acc.deduped = true; break;
      case "filter":    acc.wheres.push(`${sqlId(c)} ${s.cmp || "="} ${typeof s.value === "number" ? s.value : sqlStr(s.value)}`); break;
      case "sort":      acc.orderBy = `${sqlId(c)} ${s.dir === "desc" ? "DESC" : "ASC"}`; break;
      case "clip":      acc.exprs.set(c, `LEAST(GREATEST(${sqlId(c)}, ${s.lo}), ${s.hi})`); break;
      case "nullout":   acc.exprs.set(c, `CASE WHEN ${sqlId(c)} BETWEEN ${s.lo} AND ${s.hi} THEN ${sqlId(c)} ELSE NULL END`); break;
      case "outfilter": acc.wheres.push(`${sqlId(c)} BETWEEN ${s.lo} AND ${s.hi}`); break;
      case "sample":    acc.limit = s.n; break;
      case "merge": {
        const cases = Object.entries(s.mapping || {})
          .filter(([f, t]) => f !== t)
          .map(([f, t]) => `WHEN ${sqlId(c)} = ${sqlStr(f)} THEN ${sqlStr(t)}`);
        if (cases.length) acc.exprs.set(c, `CASE ${cases.join(" ")} ELSE ${sqlId(c)} END`);
        break;
      }
      case "scale":
        acc.exprs.set(c, s.method === "zscore"
          ? `(${sqlId(c)} - AVG(${sqlId(c)}) OVER ()) / NULLIF(STDDEV(${sqlId(c)}) OVER (), 0)`
          : `(${sqlId(c)} - MIN(${sqlId(c)}) OVER ()) / NULLIF(MAX(${sqlId(c)}) OVER () - MIN(${sqlId(c)}) OVER (), 0)`);
        break;
      default: notes.push(`${text} — no SQL equivalent`);
    }
  }
  return acc;
}

/* True when a stage would generate `SELECT * FROM previous` and nothing else.
   Such a stage is dropped rather than emitted, so a recipe with a single
   aggregate and nothing after it produces the same one-statement query it
   always did instead of gaining a pointless wrapper. */
function sqlAccIsEmpty(a) {
  return !a.wheres.length && !a.selectDrops.size && !a.renames.size && !a.exprs.size
    && !a.deduped && !a.orderBy && a.limit == null;
}

function sqlStageLines(from, acc, agg, indent) {
  const p = indent ? "  " : "";
  const L = [`${p}SELECT${acc.deduped ? " DISTINCT" : ""}`];
  const cols = [];
  const all = new Set([...acc.renames.keys(), ...acc.exprs.keys()]);
  /* A GROUP BY makes `*` illegal, so the select list becomes explicit: the key
     column, then the aggregates, under the SAME aliases the app produced. Any
     expression recorded for a column earlier in the SAME stage still applies,
     which is why the key and each aggregate read through `acc.exprs`. */
  if (agg) {
    const keyExpr = acc.exprs.get(agg.key) || sqlId(agg.key);
    cols.push(`${p}  ${keyExpr} AS ${sqlId(acc.renames.get(agg.key) || agg.key)}`);
    if (agg.sizeAs) cols.push(`${p}  , COUNT(*) AS ${sqlId(agg.sizeAs)}`);
    for (const g of agg.aggs) {
      const src = acc.exprs.get(g.col) || sqlId(g.col);
      /* No portable ANSI MEDIAN. PERCENTILE_CONT … WITHIN GROUP is the
         SQL:2003 spelling and is what Postgres, Oracle and Snowflake take;
         dialects without it will reject the line rather than compute
         something else, which is the failure mode to prefer. */
      cols.push(g.kind === "median"
        ? `${p}  , PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${src}) AS ${sqlId(g.as)}`
        : `${p}  , ${SQL_AGG[g.kind]}(${src}) AS ${sqlId(g.as)}`);
    }
  }
  // We only know column names that appear in the recipe, so emit * plus
  // overrides when nothing was renamed or transformed.
  else if (!all.size && !acc.selectDrops.size) cols.push(`${p}  *`);
  else {
    cols.push(`${p}  *  -- replace with an explicit column list if your dialect dislikes * with overrides`);
    for (const c of all) {
      const expr = acc.exprs.get(c) || sqlId(c);
      const name = acc.renames.get(c) || c;
      cols.push(`${p}  , ${expr} AS ${sqlId(name)}`);
    }
    for (const d of acc.selectDrops) cols.push(`${p}  -- dropped: ${sqlId(d)}`);
  }
  L.push(cols.join("\n"));
  L.push(`${p}FROM ${from}`);
  if (acc.wheres.length) L.push(`${p}WHERE ` + acc.wheres.join(`\n${p}  AND `));
  if (agg) {
    const keyExpr = acc.exprs.get(agg.key) || sqlId(agg.key);
    L.push(`${p}GROUP BY ${keyExpr}`);
    /* The app sorts its output by key, so the FINAL statement must too, or the
       two tables diff as changed while holding the same numbers. Intermediate
       CTEs are deliberately left unordered: ordering a subquery means nothing
       relationally, and some dialects reject ORDER BY in a CTE outright. */
    if (!indent) L.push(`${p}ORDER BY ${keyExpr}`);
  }
  else if (acc.orderBy && !indent) L.push(`${p}ORDER BY ${acc.orderBy}`);
  if (acc.limit) L.push(`${p}LIMIT ${acc.limit}`);
  return L;
}

export function toSQL(recipe, { table = "my_table", dialect = "ansi" } = {}) {
  const notes = [];
  /* Split the recipe at each aggregate. Stage i is the steps before aggregate
     i; the last stage is whatever follows the final aggregate. */
  const stages = [[]], aggs = [];
  for (const step of recipe) {
    const s = (step && typeof step === "object") ? step.spec : null;
    if (s && s.op === "aggregate") {
      const text = typeof step === "string" ? step : step.text;
      const parts = aggParts(s);
      if (!parts) { notes.push(`${text} — the aggregate step carries no output column names`); continue; }
      aggs.push({ key: s.col, ...parts });
      stages.push([]);
      continue;
    }
    stages[stages.length - 1].push(step);
  }

  const parts = stages.map((steps, i) => ({ acc: sqlAccumulate(steps, notes), agg: aggs[i] || null }));
  while (parts.length > 1 && !parts[parts.length - 1].agg && sqlAccIsEmpty(parts[parts.length - 1].acc))
    parts.pop();

  const L = ["-- Generated by FlowCraft Data Explorer"];
  for (const n of notes) L.push(`-- unsupported: ${n}`);
  L.push("");
  if (parts.length === 1) {
    L.push(...sqlStageLines(sqlId(table), parts[0].acc, parts[0].agg, false));
    return L.join("\n") + ";";
  }
  /* More than one stage: a chain of CTEs, each reading the one before it. This
     is what lets a step recorded AFTER an aggregate be expressed at all — it
     runs against the grouped table, exactly as it does in the app. */
  const cte = [];
  for (let i = 0; i < parts.length - 1; i++) {
    const from = i === 0 ? sqlId(table) : sqlId(`stage_${i}`);
    cte.push(`${i === 0 ? "WITH" : ","} ${sqlId(`stage_${i + 1}`)} AS (\n`
      + sqlStageLines(from, parts[i].acc, parts[i].agg, true).join("\n") + "\n)");
  }
  L.push(cte.join("\n"));
  const last = parts[parts.length - 1];
  L.push(...sqlStageLines(sqlId(`stage_${parts.length - 1}`), last.acc, last.agg, false));
  return L.join("\n") + ";";
}

/* ---------- clipboard formats ---------- */

export function toMarkdownTable(columns, rows, { maxRows = 500 } = {}) {
  const esc = v => String(v ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const data = rows.slice(0, maxRows);
  const out = [
    "| " + columns.map(esc).join(" | ") + " |",
    "| " + columns.map(() => "---").join(" | ") + " |",
    ...data.map(r => "| " + columns.map((_, i) => esc(r[i])).join(" | ") + " |")
  ];
  if (rows.length > maxRows) out.push("", `_First ${maxRows} of ${rows.length} rows._`);
  return out.join("\n");
}

export function toSqlInserts(table, columns, rows, { maxRows = 1000, batch = 100 } = {}) {
  const lit = v => {
    if (v === null || v === undefined || String(v).trim() === "") return "NULL";
    const n = numCell(v);
    if (n !== null) return String(n);
    return sqlStr(v);
  };
  const data = rows.slice(0, maxRows);
  const head = `INSERT INTO ${sqlId(table)} (${columns.map(sqlId).join(", ")}) VALUES`;
  const out = [];
  for (let i = 0; i < data.length; i += batch) {
    const chunk = data.slice(i, i + batch);
    out.push(head);
    out.push(chunk.map(r => "  (" + columns.map((_, ci) => lit(r[ci])).join(", ") + ")").join(",\n") + ";");
    out.push("");
  }
  return out.join("\n").trim();
}

export function toJSONRows(columns, rows, { maxRows = 5000 } = {}) {
  return JSON.stringify(
    rows.slice(0, maxRows).map(r => Object.fromEntries(columns.map((c, i) => [c, r[i]]))),
    null, 2);
}

/* ---------- markdown quality report ---------- */

export function qualityReport(ds, recipe = []) {
  if (!ds || !ds.rows || !ds.rows.length)
    return `# Data quality report — ${(ds && ds.name) || "dataset"}\n\nThe dataset is empty. Load a file first.\n`;
  const q = qualityScore(ds);
  const p = profile(ds);
  const flags = redFlags(ds);
  const L = [];
  L.push(`# Data quality report — ${ds.name || "dataset"}`, "");
  L.push(`_Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} · ${ds.rows.length.toLocaleString()} rows × ${ds.columns.length} columns_`, "");
  L.push(`## Quality score: ${q.score}/100`, "");
  L.push("| Measure | Score |", "| --- | --- |");
  L.push(`| Completeness | ${q.parts.completeness}% |`);
  L.push(`| Uniqueness | ${q.parts.uniqueness}% |`);
  L.push(`| Consistency | ${q.parts.consistency}% |`, "");

  L.push("## Summary", "");
  for (const line of edaNarrative(ds)) L.push(`- ${line}`);
  L.push("");

  if (flags.length) {
    L.push("## Issues found", "");
    L.push("| Level | Column | Issue |", "| --- | --- | --- |");
    for (const f of flags) L.push(`| ${f.level === "warn" ? "⚠️ Warning" : "ℹ️ Note"} | \`${f.col}\` | ${f.title} |`);
    L.push("");
  }

  L.push("## Columns", "");
  L.push("| Column | Type | Missing | Distinct |", "| --- | --- | --- | --- |");
  for (const c of p)
    L.push(`| \`${c.name}\` | ${c.numeric ? "numeric" : "text"} | ${c.missing} (${Math.round(c.missingPct * 100)}%) | ${c.distinct} |`);
  L.push("");

  if (recipe.length) {
    L.push("## Cleaning steps applied", "");
    recipe.forEach((s, i) => L.push(`${i + 1}. ${typeof s === "string" ? s : s.text}`));
    L.push("");
  }
  return L.join("\n");
}

/* ---------- pipeline presets ---------- */

export function exportPipeline(recipe, meta = {}) {
  return JSON.stringify({
    format: "flowcraft-pipeline",
    /* Bumped to 2 for the profile. The change is purely additive, so version 1
       presets — every one saved before this — still load; `parsePipeline`
       accepts both and reports `profile: null` for the older shape rather than
       refusing a file the user has been re-running for months. */
    version: 2,
    created: new Date().toISOString(),
    name: meta.name || "Untitled pipeline",
    sourceColumns: meta.columns || [],
    /* A profile in a separate file is a profile nobody has when they need it,
       so it travels with the steps it was taken alongside (Wave 3 item 2). */
    profile: meta.profile || null,
    steps: recipe.map(s => (typeof s === "string" ? { text: s, spec: null } : { text: s.text, spec: s.spec }))
  }, null, 2);
}

export function parsePipeline(json) {
  let o;
  try { o = typeof json === "string" ? JSON.parse(json) : json; }
  catch (e) { return { error: "That isn't valid JSON." }; }
  if (!o || o.format !== "flowcraft-pipeline")
    return { error: "That file isn't a FlowCraft pipeline preset." };
  if (!Array.isArray(o.steps)) return { error: "The preset has no steps." };
  /* A profile is optional — version 1 presets have none — but a profile that
     is PRESENT and malformed is refused rather than passed through, because
     every consumer of it (the drift report) would otherwise fail somewhere
     further away from the cause. */
  if (o.profile !== undefined && o.profile !== null) {
    if (typeof o.profile !== "object" || !Array.isArray(o.profile.columns))
      return { error: "The preset's profile is malformed — it has no column list." };
  }
  const runnable = o.steps.filter(s => s.spec);
  return {
    name: o.name || "Pipeline",
    steps: o.steps,
    runnable: runnable.length,
    skipped: o.steps.length - runnable.length,
    sourceColumns: o.sourceColumns || [],
    profile: o.profile || null
  };
}

/** Which steps can actually run against this dataset's columns? */
export function planPipeline(preset, columns) {
  return preset.steps.map(s => {
    if (!s.spec) return { step: s, status: "skip", why: "No structured operation recorded" };
    const c = s.spec.col;
    if (c && !columns.includes(c)) return { step: s, status: "missing", why: `Column “${c}” isn't in this dataset` };
    /* An aggregate reads columns beyond `spec.col`. Checking only the key would
       report the step "ready", offer to run it, and then have runSpec refuse —
       so the count in "Applied N steps" would quietly disagree with the list
       the user just approved (rule 112). */
    const absent = (s.spec.aggs || []).map(g => g.col).filter(n => !columns.includes(n));
    if (absent.length) return { step: s, status: "missing",
      why: `Column${absent.length > 1 ? "s" : ""} ${absent.map(n => `“${n}”`).join(", ")} isn't in this dataset` };
    return { step: s, status: "ready", why: "" };
  });
}

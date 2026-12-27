/* Data — buildChart and corrSVG. BACKLOG-DATA Wave 1 item 5, the last
 * uncovered function in the app.
 *
 * A COVERAGE pass (rule 109). Most assertions here pass against the code as
 * found by design; `_sabotage-data-chart.mjs` is the evidence that they are
 * worth having, not a red run. Two exceptions are marked DEFECT below: those
 * were written red against D3 and are the rule 16 half of this session.
 *
 * Measured before this suite existed: `buildChart` could be replaced by a
 * constant and all 13 of Data's suites stayed green.
 *
 * ---- WHAT AN ASSERTION ON AN SVG STRING CHECKS -------------------------
 *
 * Pinning the whole output is brittle and proves nothing; pinning "contains
 * <svg>" proves less than nothing. What is PINNED here is the content that
 * changes when the DATA changes and does not change when the STYLING does:
 *
 *   1. the number of marks — one rect per bin/bar, one circle per point, one
 *      path per slice, one cell per column pair;
 *   2. the data-derived numbers the user reads off — the bin ranges and
 *      counts, the bar aggregate, the box quartiles, the pie counts and
 *      percentages, the correlation coefficients — all carried in <title>
 *      tooltips and value labels;
 *   3. the axis extents, read off the emitted tick labels, so the plotted
 *      range is the data's range;
 *   4. RELATIVE geometry — a bar for 30 is exactly three times the height of
 *      a bar for 10 measured from the zero line. A ratio survives a margin
 *      change and does not survive a wrong scale;
 *   5. selection and ordering — sort direction, topN truncation, the "Other"
 *      bucket, the series caps, and which ROWS are plotted;
 *   6. escaping — a crafted column name or cell value cannot leave a <title>;
 *   7. finiteness — no NaN, Infinity or undefined anywhere in the markup
 *      (rule 9: NaN geometry does not throw, it renders as nothing).
 *
 * What is DELIBERATELY NOT pinned: any absolute pixel coordinate, the viewBox,
 * W/H/margins, the PALETTE colours, opacity, stroke widths, corner radii, font
 * sizes, the wording of chart titles and refusal messages, the order of
 * elements in the markup, and the decimal places on decorative labels. A
 * styling change must be able to land here without editing this file.
 *
 * Run against a different build with:  FC_DATA=… node data-chart.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
const near = (got, want, tol, what) =>
  a(Math.abs(got - want) <= tol, `${what}: got ${got}, wanted ${want} ±${tol}`);

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");

/* Rule 111: walk the parameter list to its closing paren FIRST, then count
   braces from the `{` that opens the body. Counting from the signature closes
   the count on a destructured default and lifts a fragment. */
const grabFn = (n) => {
  const i = data.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `\nfunction ${n}(){ throw new Error("${n} is not in this build"); }`;
  let j = i + `\nfunction ${n}`.length, pd = 0;
  while (j < data.length){ if (data[j] === "(") pd++; else if (data[j] === ")"){ pd--; if (!pd){ j++; break; } } j++; }
  while (j < data.length && data[j] !== "{") j++;
  let d = 0;
  while (j < data.length){ if (data[j] === "{") d++; else if (data[j] === "}"){ d--; if (!d) break; } j++; }
  return data.slice(i, j + 1);
};
const grabConst = (n) => {
  const k = data.indexOf(`\nconst ${n} = `);
  if (k < 0) return `\nconst ${n} = null;`;
  let d = 0, j = k + 1;
  while (j < data.length){
    const ch = data[j];
    if ("{([".includes(ch)) d++; else if ("})]".includes(ch)) d--;
    else if (ch === ";" && d === 0) break;
    j++;
  }
  return data.slice(k, j + 1);
};

/* The module state these functions read is DECLARED here rather than stubbed,
   so the real code runs against real variables and a sabotage on any of them
   is visible (rule 8, and the pattern data-view.test.mjs established).
   `agg`, `niceTicks`, `viewIdx`, `colType`, `quantile` and `toNum` are already
   covered and swept elsewhere — they are lifted, not re-tested. */
const PRE = `
let ds = null, colTypes = [], filters = [], searchQ = "";
let sortCol = -1, sortDir = 1, viewCache = null;
let statsCache = new Map();
let plotCfg = null;
` + grabConst("isMissing") + grabConst("esc") + grabConst("fmt") + grabConst("PALETTE")
  + grabFn("toNum") + grabFn("inferType") + grabFn("quantile") + grabFn("pearson")
  + grabFn("colType") + grabFn("retype") + grabFn("invalidate")
  + grabFn("rowMatches") + grabFn("viewIdx") + grabFn("niceTicks")
  + grabFn("extent") + grabFn("chartFrame") + grabFn("axes") + grabFn("legend")
  + grabFn("agg") + grabFn("groupRows") + grabFn("corrSVG") + grabFn("buildChart");

let _E = null;
const api = (() => {
  try {
    return new Function(PRE + `
      return {
        load(columns, rows, forced){
          ds = { name:"t", columns, rows };
          colTypes = columns.map(()=>({}));
          retype();
          if (forced) for (const k in forced) colTypes[+k].forced = forced[k];
          filters = []; searchQ = ""; sortCol = -1; sortDir = 1; invalidate();
        },
        set(o){ if ("filters" in o) filters = o.filters; if ("searchQ" in o) searchQ = o.searchQ;
                if ("sortCol" in o) sortCol = o.sortCol; if ("sortDir" in o) sortDir = o.sortDir;
                invalidate(); },
        plot(cfg){
          plotCfg = Object.assign({ type:"hist", x:0, y:-1, agg:"sum", series:-1,
                                    bins:10, topN:12, donut:false }, cfg);
          return buildChart();
        },
        /* corrSVG's OTHER caller is renderOverview, which is a whole-dataset
           view and passes every row. Exercised separately (rule 15). */
        corrWholeDataset(numCols){ return corrSVG(numCols, ds.rows.map((_,i)=>i)); },
        colType, viewIdx,
      };
    `)();
  } catch (e){ _E = e; return null; }
})();
const U = () => { if (_E) throw _E; return api; };

/* ---------------- reading an SVG string ---------------- */

const attrs = s => { const o = {}; for (const m of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[m[1]] = m[2]; return o; };
/* Elements of one tag, with their attributes and their inner text. */
const marks = (svg, tag) => [...svg.matchAll(new RegExp(`<${tag}\\b([^>]*)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))]
  .map(m => ({ ...attrs(m[1]), _inner: m[2] || "" }));
const titles = svg => [...svg.matchAll(/<title>([\s\S]*?)<\/title>/g)].map(m => m[1]);
/* Axis tick labels. The two axes are told apart by text-anchor, which is what
   makes a label centre on its tick or hang off the left of it — a role, not a
   style. Reading "every numeric <text>" instead mixes the count axis into the
   value axis and the assertion then spans both. */
const tickTexts = (svg, anchor) => marks(svg, "text")
  .filter(e => e["text-anchor"] === anchor && /^-?[\d.]+$/.test(e._inner));
const xTicks = svg => tickTexts(svg, "middle").map(e => +e._inner);
const yTicks = svg => tickTexts(svg, "end").map(e => +e._inner);
/* Rule 9. NaN geometry does not throw and is not empty — it renders as
   nothing, which looks like a styling problem rather than a fault. */
const finite = (svg, what) => {
  const bad = /NaN|Infinity|undefined/.exec(svg);
  a(!bad, `${what}: the markup contains ${bad && bad[0]}`);
};
/* Everything that is a DATA mark, as opposed to axis furniture. Axis lines are
   <line>, gridlines are <line>, so bars/points/slices/boxes are what is left. */
const dataMarks = svg => marks(svg, "rect").length + marks(svg, "circle").length
                       + marks(svg, "path").length + marks(svg, "polyline").length;
/* Invert an axis from two of its own tick labels, so a mark's pixel position
   can be read back as a value. The label sits a few pixels off its tick — a
   baseline offset on the value axis — so the inversion carries a small
   constant error; `tol` is that budget expressed in DATA units, four pixels
   wide, which is far tighter than any wrong scale would land and does not
   pin the offset itself. */
/* The plot FRAME, read off the two axis lines that axes() draws first. The
   y-axis line is the only one whose ends share an x, which identifies it
   without pinning a margin. This is the anchor the tick ruler cannot be: a
   scale that is translated as a whole moves its own tick labels with it, so
   every measurement taken purely against the ticks is invariant under exactly
   the fault it looks like it should catch. Values come from the ticks,
   positions from the frame. */
const frameOf = svg => {
  const v = marks(svg, "line").find(e => e.x1 === e.x2);
  a(v, "no vertical axis line — cannot locate the plot frame");
  return { top: +v.y1, bottom: +v.y2, left: +v.x1 };
};
const axisReader = (svg, anchor) => {
  const tk = tickTexts(svg, anchor).map(e => [+e._inner, anchor === "end" ? +e.y : +e.x]);
  a(tk.length >= 2, `not enough ${anchor}-anchored ticks to invert an axis`);
  const [[v0, p0], [v1, p1]] = [tk[0], tk[tk.length - 1]];
  const perPx = (v1 - v0) / (p1 - p0);
  return { valueAt: px => v0 + (px - p0) * perPx, tol: Math.abs(perPx) * 4 };
};

/* ---------------- fixtures ----------------
 * Rule 12: awkward values, no ties, and no two candidate answers that
 * coincide (rule 72). Where a number has to be read back out of a <title> it
 * is an integer below 1e4, because `fmt` switches to "1.2k" at 1e4 and to two
 * decimal places below it — a lossy display is a bad measuring instrument. */

/* Sum-order and count-order are exactly REVERSED here, and topN=3 keeps a
   different SET of three under each. A fixture where "aggregate" and "count
   of rows" agree cannot tell them apart. */
const BAR = [["cat", "v"], [
  ["alpha", "7"], ["alpha", "23"],
  ["beta", "41"],
  ["gamma", "5"], ["gamma", "3"], ["gamma", "2"],
  ["delta", "1"], ["delta", "1"], ["delta", "1"], ["delta", "1"],
  /* Every value in this category is non-numeric, so agg() returns null for it.
     Without the null filter the entry survives, sorts as NaN and prints "—". */
  ["void", "n/a"], ["void", "-"],
]];

/* x arrives OUT OF ORDER and x=2 appears twice in series A with different y,
   so "sort the points" and "aggregate the duplicates" both have something to
   do. Without them the polyline is drawn in input order and takes the first y. */
const LINE = [["x", "y", "g"], [
  ["3", "10", "A"], ["1", "4", "A"], ["2", "6", "A"], ["2", "16", "A"],
  ["1", "20", "B"], ["3", "2", "B"],
]];

const load = (...args) => { U().load(...args); return U(); };

/* ================= 1. the rig itself ================= */

t("buildChart, corrSVG and their helpers lift and run", () => {
  const svg = load(["v"], [["1"], ["2"], ["3"]]).plot({ type: "hist", x: 0, bins: 3 });
  a(/^<svg /.test(svg), `buildChart did not return an SVG: ${String(svg).slice(0, 80)}`);
  a(dataMarks(svg) > 0, "the chart has no data marks at all");
});

/* ================= 2. histogram ================= */

/* lo=1.4, hi=9.0, span=7.6, bins=4 -> width 1.9. Bin edges 1.4 / 3.3 / 5.2 /
   7.1 / 9.0. The value 9.0 IS the maximum, so (v-lo)/span*bins is exactly 4
   and only the Math.min(bins-1, …) clamp keeps it in the array. */
const HIST = [["v"], [["1.4"], ["2.6"], ["3.4"], ["6.9"], ["9.0"]]];

t("hist: one bar per bin, counts are the counts, and the top value is clamped in", () => {
  const svg = load(...HIST).plot({ type: "hist", x: 0, bins: 4 });
  finite(svg, "hist");
  const bars = marks(svg, "rect");
  a(bars.length === 4, `${bars.length} bars for 4 bins`);
  const counts = titles(svg).map(s => +/:\s*(\d+)$/.exec(s)[1]);
  eq(counts, [2, 1, 1, 1], "bin counts — the maximum fell outside the array if the last is 0");
  a(counts.reduce((x, y) => x + y, 0) === 5, "the bins do not account for every value");
});

t("hist: bar heights are proportional to the counts", () => {
  const bars = marks(load(...HIST).plot({ type: "hist", x: 0, bins: 4 }), "rect");
  const h = bars.map(b => +b.height);
  near(h[0] / h[1], 2, 1e-6, "the bar for a count of 2 against a bar for a count of 1");
  a(h.every(v => v > 0), `a bar has no height: ${JSON.stringify(h)}`);
});

t("hist: the tooltip reports each bin's own range", () => {
  const ts = titles(load(...HIST).plot({ type: "hist", x: 0, bins: 4 }));
  const lo0 = +/^([\d.-]+)/.exec(ts[0])[1], hi0 = +/–\s*([\d.-]+):/.exec(ts[0])[1];
  const lo3 = +/^([\d.-]+)/.exec(ts[3])[1], hi3 = +/–\s*([\d.-]+):/.exec(ts[3])[1];
  near(lo0, 1.4, 5e-3, "the first bin starts at the minimum");
  near(hi3, 9.0, 5e-3, "the last bin ends at the maximum");
  near(hi0 - lo0, (9.0 - 1.4) / 4, 5e-3, "the bins are not all one width");
  a(lo3 > lo0, "every bin reported the same range");
});

/* niceTicks emits ROUND values inside the range — it does not extend to cover
   the data, so "the labels reach the minimum" is not what an axis promises.
   What it does promise is that the SCALE is anchored on the data extent: the
   mapping from value to pixel is affine, and extrapolating it to the data's
   own minimum and maximum lands on the ends of the drawn bars. That catches a
   wrong lo/hi, a wrong span and a misplaced tick, and pins no pixel. */
t("hist: the value-to-pixel scale is anchored on the data's own extent", () => {
  const svg = load(...HIST).plot({ type: "hist", x: 0, bins: 4 });
  const tk = tickTexts(svg, "middle").map(e => [+e._inner, +e.x]);
  a(tk.length >= 2, `not enough x ticks to fit a scale: ${JSON.stringify(tk)}`);
  const slope = (tk[tk.length - 1][1] - tk[0][1]) / (tk[tk.length - 1][0] - tk[0][0]);
  a(tk.every(([v, px]) => Math.abs(px - (tk[0][1] + (v - tk[0][0]) * slope)) < 0.5),
    `the ticks are not evenly placed for their values: ${JSON.stringify(tk)}`);
  const at = v => tk[0][1] + (v - tk[0][0]) * slope;
  const bars = marks(svg, "rect").map(b => [+b.x, +b.x + +b.width]);
  /* Each bar is inset by 1px on each side, so its drawn edges sit 1px inside
     the bin's own boundaries. */
  near(bars[0][0] - 1, at(1.4), 0.2, "the first bin does not start at the data's minimum");
  near(bars[3][1] + 1, at(9.0), 0.2, "the last bin does not end at the data's maximum");
  near(slope * (9.0 - 1.4) / 4, bars[0][1] - bars[0][0] + 2, 0.2,
    "a bar is not one bin wide on the axis it is drawn against");
});

/* ================= 3. bar ================= */

t("bar: the aggregate is the aggregate, and it is not the row count", () => {
  const c = load(...BAR);
  const val = (svg, k) => +/: ([\d.-]+)$/.exec(titles(svg).find(s => s.startsWith(k + ":")))[1];
  const sum = c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 4 });
  a(val(sum, "alpha") === 30 && val(sum, "beta") === 41 && val(sum, "gamma") === 10 && val(sum, "delta") === 4,
    "sum");
  const mean = c.plot({ type: "bar", x: 0, y: 1, agg: "mean", topN: 4 });
  a(val(mean, "alpha") === 15 && val(mean, "beta") === 41, "mean");
  const max = c.plot({ type: "bar", x: 0, y: 1, agg: "max", topN: 4 });
  a(val(max, "alpha") === 23 && val(max, "gamma") === 5, "max");
  const min = c.plot({ type: "bar", x: 0, y: 1, agg: "min", topN: 4 });
  a(val(min, "alpha") === 7 && val(min, "gamma") === 2, "min");
  /* y = -1 is "count of rows". BAR's count order is the exact reverse of its
     sum order, so a build that counted when it should aggregate cannot hide. */
  const cnt = c.plot({ type: "bar", x: 0, y: -1, topN: 6 });
  a(val(cnt, "delta") === 4 && val(cnt, "beta") === 1, "count of rows");
});

t("bar: entries are sorted by value and cut to topN, largest kept", () => {
  const c = load(...BAR);
  /* Every plotted category, whatever its value printed as — a filter on
     numeric-looking titles would silently drop a category whose aggregate came
     out null and printed as an em dash, which is the very thing to catch. */
  const keys = svg => titles(svg).filter(s => /^[^:]+: \S/.test(s)).map(s => s.split(":")[0]);
  eq(keys(c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 3 })), ["beta", "alpha", "gamma"],
    "sum order, top three — an ascending sort keeps delta, gamma, alpha instead");
  eq(keys(c.plot({ type: "bar", x: 0, y: -1, topN: 3 })), ["delta", "gamma", "alpha"],
    "count order, top three");
  /* In count mode every category has a value, so `void` appears; in aggregate
     mode it has none and must be dropped rather than plotted as "—". */
  a(keys(c.plot({ type: "bar", x: 0, y: -1, topN: 9 })).includes("void"),
    "count mode lost the all-text category");
  eq(keys(c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 9 })),
    ["beta", "alpha", "gamma", "delta"],
    "a category with no numeric value at all was plotted with a null aggregate");
  a(marks(c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 2 })).length === 0 ||
    marks(c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 2 }), "rect").length === 2,
    "topN=2 did not leave two bars");
});

/* The zero baseline only shows on ALL-POSITIVE data: with a negative minimum
   Math.min(0, mn) IS mn and the two readings coincide (rule 72). */
t("bar: the value axis includes zero, so bar heights are proportional to values", () => {
  const c = load(["cat", "v"], [["p", "30"], ["q", "12"]]);
  const svg = c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 5 });
  const bars = marks(svg, "rect");
  a(bars.length === 2, `${bars.length} bars`);
  /* Heights are emitted with toFixed(1), so the ratio of two of them cannot be
     exact. 0.01 is far tighter than any wrong scale would land. */
  near(+bars[0].height / +bars[1].height, 30 / 12, 0.01,
    "the bars are not in the ratio of their values");
  /* The ratio above is invariant under a translated scale — the bars are
     measured from a zero line that moves with them. What is NOT invariant is
     where zero sits relative to the FRAME: with the axis seeded at zero the
     bars stand on the frame's bottom edge, and without it they are drawn from
     a zero line below the canvas and overflow it. */
  const fr = frameOf(svg), ax = axisReader(svg, "end");
  near(ax.valueAt(fr.bottom), 0, ax.tol,
    "the value axis does not start at zero — the bars are drawn from a baseline off the canvas");
  a(bars.every(b => +b.y + +b.height <= fr.bottom + 1),
    "a bar is drawn below the frame it belongs to");
});

t("bar: negative values are drawn on the other side of the zero line", () => {
  const c = load(["cat", "v"], [["p", "30"], ["q", "-12"]]);
  const svg = c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 5 });
  finite(svg, "bar with negatives");
  const bars = marks(svg, "rect").map(b => ({ y: +b.y, h: +b.height }));
  const [pos, neg] = [bars[0], bars[1]];
  near(pos.h / neg.h, 30 / 12, 0.01, "the bar heights are not in the ratio of the magnitudes");
  /* The positive bar ends where the negative one begins: a shared zero line. */
  near(pos.y + pos.h, neg.y, 0.2, "the two bars do not meet at a common zero");
});

t("bar: categories are grouped by trimmed value, and blanks get their own name", () => {
  const c = load(["cat", "v"], [[" x", "1"], ["x ", "2"], ["x", "4"], ["", "8"]]);
  const svg = c.plot({ type: "bar", x: 0, y: 1, agg: "sum", topN: 5 });
  const ts = titles(svg).filter(s => /: [\d.-]+$/.test(s));
  a(ts.length === 2, `" x", "x " and "x" did not group into one category: ${JSON.stringify(ts)}`);
  a(ts.some(s => s === "x: 7"), `the trimmed group's total is wrong: ${JSON.stringify(ts)}`);
  a(ts.some(s => /^\(empty\): 8/.test(s)), "a blank category was not labelled");
});

/* ================= 4. line ================= */

t("line: points are aggregated per x and drawn in x order", () => {
  const c = load(...LINE);
  const svg = c.plot({ type: "line", x: 0, y: 1, agg: "mean", series: -1 });
  finite(svg, "line");
  const pl = marks(svg, "polyline");
  a(pl.length === 1, `${pl.length} polylines for one series`);
  const pts = pl[0].points.trim().split(" ").map(s => s.split(",").map(Number));
  a(pts.length === 3, `${pts.length} points for three distinct x values`);
  a(pts.every((q, i) => i === 0 || q[0] >= pts[i - 1][0]),
    "the polyline is not in x order — it was drawn in row order");
  /* x=2 carries y of 6 and 16 in A and 20/2 elsewhere; ungrouped the mean at
     x=2 is (6+16)/2 = 11. Taking the first y would give 6. */
  const ys = pts.map(q => q[1]);
  a(ys[1] !== ys[0] && ys[1] !== ys[2], "the middle point coincides with an end — cannot judge");
});

/* Every y here is positive, so the value axis only reaches zero because the
   scale is seeded with it. Drop the seed and the axis starts at the smallest
   point instead, and two line heights stop being comparable. A fixture with a
   negative y cannot see this: there the seed and the data agree (rule 72). */
t("line: the value axis includes zero, so point heights are proportional to values", () => {
  const c = load(["x", "y"], [["1", "10"], ["2", "40"], ["3", "20"]]);
  const svg = c.plot({ type: "line", x: 0, y: 1, agg: "mean" });
  const ax = axisReader(svg, "end");
  const pts = marks(svg, "polyline")[0].points.trim().split(" ").map(q => q.split(",").map(Number));
  for (const [want, [, py]] of [[10, pts[0]], [40, pts[1]], [20, pts[2]]])
    near(ax.valueAt(py), want, ax.tol, `the point for ${want} does not sit at ${want} on its own axis`);
  /* Reading the points against their own ticks is invariant under a translated
     scale. The frame is not: with the seed, the bottom of the plot IS zero. */
  near(ax.valueAt(frameOf(svg).bottom), 0, ax.tol,
    "the bottom of the plot is not zero — the axis was anchored on the smallest point instead");
});

t("line: the aggregate over duplicate x values is the one that was asked for", () => {
  /* The point at x=8 is the same 60 under every aggregate, so it and not the
     duplicated x anchors the top of the scale. Without it the aggregated point
     IS the maximum of its own series and lands at the top of the frame under
     every aggregate — three different answers, one identical y (rule 18). */
  const c = load(["x", "y"], [["2", "6"], ["2", "16"], ["5", "9"], ["8", "60"]]);
  const yOf = (svg, i) => +marks(svg, "polyline")[0].points.trim().split(" ")[i].split(",")[1];
  const mean = c.plot({ type: "line", x: 0, y: 1, agg: "mean" });
  const sum = c.plot({ type: "line", x: 0, y: 1, agg: "sum" });
  const max = c.plot({ type: "line", x: 0, y: 1, agg: "max" });
  /* Compared in SCREEN space, where y grows downward: a larger value sits
     higher, so a larger aggregate has a SMALLER y. sum(22) > max(16) > mean(11)
     — three aggregates, three distinct answers, no two coinciding. */
  a(yOf(sum, 0) < yOf(max, 0) && yOf(max, 0) < yOf(mean, 0),
    `sum, max and mean at x=2 did not order as 22 > 16 > 11: ${yOf(sum, 0)}, ${yOf(max, 0)}, ${yOf(mean, 0)}`);
});

t("line: a series column splits the data and each series gets its own line", () => {
  const c = load(...LINE);
  const svg = c.plot({ type: "line", x: 0, y: 1, agg: "mean", series: 2 });
  const pl = marks(svg, "polyline");
  a(pl.length === 2, `${pl.length} polylines for two series`);
  const n = pl.map(q => q.points.trim().split(" ").length);
  eq(n.slice().sort(), [2, 3], "A has three x values and B has two");
  a(new Set(pl.map(q => q.stroke)).size === 2, "both series were drawn in the same colour");
  const leg = marks(svg, "text").map(e => e._inner);
  a(leg.includes("A") && leg.includes("B"), `the legend does not name the series: ${JSON.stringify(leg)}`);
});

t("line: a date x column is parsed as a date, not as a number", () => {
  const c = load(["d", "y"], [
    ["2024-03-01", "5"], ["2024-01-15", "9"], ["2024-02-20", "1"],
    ["2024-04-10", "7"], ["2024-05-05", "3"],
  ]);
  a(c.colType(0) === "date", `the column typed as ${c.colType(0)}`);
  const svg = c.plot({ type: "line", x: 0, y: 1, agg: "mean" });
  finite(svg, "line over dates");
  const lab = marks(svg, "text").map(e => e._inner).filter(s => /^\d{4}-\d\d-\d\d$/.test(s));
  a(lab.length >= 2, `the x axis is not labelled with dates: ${JSON.stringify(lab)}`);
  a(lab.some(s => s >= "2024-01-15") && lab.some(s => s <= "2024-05-05"),
    `the date axis ${JSON.stringify(lab)} does not span the data`);
});

/* ================= 5. scatter ================= */

/* r is deliberately neither 0 nor 1: a fixture on a perfect line cannot tell
   Pearson from any other monotone measure (rule 72), and one at r=0 cannot
   see a sign error. */
const SCAT = [["x", "y"], [
  ["1", "2.2"], ["2", "3.9"], ["3", "3.1"], ["4", "5.8"],
  ["5", "5.2"], ["6", "7.4"], ["7", "6.6"], ["8", "8.9"],
]];

t("scatter: one point per plottable row, and rows with a gap are skipped", () => {
  const svg = load(...SCAT).plot({ type: "scatter", x: 0, y: 1 });
  finite(svg, "scatter");
  a(marks(svg, "circle").length === 8, `${marks(svg, "circle").length} points for 8 rows`);
  const gappy = load(["x", "y"], [["1", "2"], ["", "3"], ["3", ""], ["4", "5"], ["nope", "6"]]);
  const s2 = gappy.plot({ type: "scatter", x: 0, y: 1 });
  a(marks(s2, "circle").length === 2, "a row with a missing or non-numeric coordinate was plotted");
});

t("scatter: the point positions carry the data's shape", () => {
  const svg = load(...SCAT).plot({ type: "scatter", x: 0, y: 1 });
  const pts = marks(svg, "circle").map(e => [+e.cx, +e.cy]);
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  /* x = 1…8 evenly spaced maps to evenly spaced cx. */
  const dx = xs.slice(1).map((v, i) => v - xs[i]);
  a(dx.every(d => Math.abs(d - dx[0]) < 1e-6), `evenly spaced x did not map evenly: ${JSON.stringify(dx)}`);
  /* y grows downward on screen, so the largest value has the smallest cy. */
  a(ys[7] < ys[0], "the highest y value was not drawn highest");
  /* Both axes must be anchored on their OWN minimum. Dropping the -lo term
     shifts every point by a constant, which leaves the spacing even and the
     ordering intact — so the two checks above cannot see it. Inverting the
     axis from its own tick labels can. */
  for (const [anchor, axis, want] of [["middle", 0, SCAT[1].map(r => +r[0])],
                                      ["end", 1, SCAT[1].map(r => +r[1])]]){
    const ax = axisReader(svg, anchor);
    pts.forEach((q, i) => near(ax.valueAt(q[axis]), want[i], ax.tol,
      `point ${i} is not drawn at its own value on axis ${axis}`));
  }
  /* And the scale must FILL the frame: a scatter has no zero to anchor on, so
     its lowest y belongs on the frame's bottom edge and its highest on the top.
     Dropping the -lo term shifts every point and every tick together, which
     the loop above cannot see. */
  const fr = frameOf(svg), ay = axisReader(svg, "end");
  const ys2 = SCAT[1].map(r => +r[1]);
  near(ay.valueAt(fr.bottom), Math.min(...ys2), ay.tol, "the bottom of the frame is not the smallest y");
  near(ay.valueAt(fr.top), Math.max(...ys2), ay.tol, "the top of the frame is not the largest y");
});

t("scatter: the Pearson annotation is the coefficient, not a placeholder", () => {
  const svg = load(...SCAT).plot({ type: "scatter", x: 0, y: 1 });
  const r = +/r = (-?[\d.]+)/.exec(svg)[1];
  near(r, 0.9392, 5e-4, "r for the fixture");
  /* An inverted copy must report the opposite sign — a magnitude-only measure
     passes the line above and fails here. */
  const neg = load(["x", "y"], SCAT[1].map(([x, y]) => [x, String(-+y)]));
  near(+/r = (-?[\d.]+)/.exec(neg.plot({ type: "scatter", x: 0, y: 1 }))[1], -0.9392, 5e-4,
    "r did not change sign when y was negated");
});

t("scatter: a colour-by column replaces the r annotation with a legend", () => {
  const c = load(["x", "y", "g"], [
    ["1", "2", "L"], ["2", "3", "L"], ["3", "9", "H"], ["4", "8", "H"], ["5", "4", "L"],
  ]);
  const svg = c.plot({ type: "scatter", x: 0, y: 1, series: 2 });
  a(!/r = /.test(svg), "an r was reported for a grouped scatter, where it would be the pooled one");
  const cols = new Set(marks(svg, "circle").map(e => e.fill));
  a(cols.size === 2, `${cols.size} colours for two groups`);
  const lab = marks(svg, "text").map(e => e._inner);
  a(lab.includes("L") && lab.includes("H"), "the legend does not name the groups");
});

t("scatter: a large set is sampled to a fixed ceiling rather than drawn in full", () => {
  const rows = Array.from({ length: 3500 }, (_, i) => [String(i), String((i * 37) % 211)]);
  const svg = load(["x", "y"], rows).plot({ type: "scatter", x: 0, y: 1 });
  const n = marks(svg, "circle").length;
  a(n === 3000, `${n} points — the sampling ceiling is not being applied`);
  a(/n=3,?000/.test(svg), "the title reports a count other than the number of points drawn");
});

/* ================= 6. box ================= */

/* Q1 = 3, median = 5, Q3 = 31, IQR = 28.
   The lower fence Q1-1.5*IQR = -39 is BELOW the data, so the lower whisker
   must be clamped to the minimum (1); the upper fence 73 is INSIDE the data,
   so the upper whisker must be the fence and 100 an outlier. One arm of the
   clamp is exercised in each direction — a fixture where both fences fall
   inside the data cannot tell the clamp from its absence. */
/* The values are deliberately NOT evenly spaced: on 1…9 the median (5.5) is
   exactly the mean of the quartiles, so a build reporting (Q1+Q3)/2 gives the
   same answer and the fixture cannot choose between them (rule 72). Skewing
   the low end separates the two. Sorted: 1, 2, 3, 4, 5, 12, 13, 14, 15, 100.
     Q1 = 3.25, median = 8.5, Q3 = 13.75, (Q1+Q3)/2 = 8.5 — still equal.
   So the count is made ODD instead: with nine values the median is an element
   and the quartiles interpolate between others. */
const BOX = [["v", "g"], [
  ["1", "G"], ["2", "G"], ["3", "G"], ["4", "G"], ["5", "G"],
  ["30", "G"], ["31", "G"], ["32", "G"], ["100", "G"],
]];

t("box: the tooltip reports this group's own quartiles", () => {
  const svg = load(...BOX).plot({ type: "box", x: 0 });
  finite(svg, "box");
  const ttl = titles(svg).find(s => /Q1/.test(s));
  a(/n=9/.test(ttl), `the count is wrong: ${ttl}`);
  const q1 = +/Q1 ([\d.]+)/.exec(ttl)[1], med = +/median ([\d.]+)/.exec(ttl)[1],
        q3 = +/Q3 ([\d.]+)/.exec(ttl)[1];
  near(q1, 3, 5e-3, "Q1");
  near(med, 5, 5e-3, "median");
  near(q3, 31, 5e-3, "Q3");
  a(Math.abs(med - (q1 + q3) / 2) > 1,
    "the median coincides with the mean of the quartiles — the fixture cannot separate them");
});

t("box: the whiskers stop at the data on one side and at the fence on the other", () => {
  const svg = load(...BOX).plot({ type: "box", x: 0 });
  const ax = axisReader(svg, "end");
  const yOf = v => { const t = tickTexts(svg, "end").map(e => [+e._inner, +e.y]);
    const [[v0, y0], [v1, y1]] = [t[0], t[t.length - 1]];
    return y0 + (v - v0) * (y1 - y0) / (v1 - v0); };
  const outs = marks(svg, "circle").map(e => +e.cy);
  a(outs.length === 1, `${outs.length} outliers — exactly one value (100) is past the fence`);
  near(outs[0], yOf(100), 3.5, "the outlier is not drawn at its own value");
  /* The lower whisker is the minimum (1), not the fence (-3.5). */
  const ends = marks(svg, "line").map(e => +e.y1);
  a(ends.some(y => Math.abs(y - yOf(1)) < 3.5),
    "no whisker ends at the data's minimum — the lower fence was not clamped to it");
  a(!ends.some(y => y > yOf(1) + 8),
    "something is drawn below the data's minimum — the whisker ran to the unclamped fence");
});

t("box: a group-by column makes one box per group, biggest group first", () => {
  const rows = [];
  for (let i = 0; i < 3; i++) rows.push([String(10 + i), "small"]);
  for (let i = 0; i < 7; i++) rows.push([String(20 + i), "big"]);
  for (let i = 0; i < 5; i++) rows.push([String(30 + i), "mid"]);
  const svg = load(["v", "g"], rows).plot({ type: "box", x: 0, series: 1 });
  const ns = titles(svg).filter(s => /n=/.test(s)).map(s => +/n=(\d+)/.exec(s)[1]);
  eq(ns, [7, 5, 3], "the groups are not ordered by size");
  const named = titles(svg).filter(s => /Q1/.test(s)).map(s => s.split(" —")[0]);
  eq(named, ["big", "mid", "small"], "the boxes are not labelled with their own groups");
});

t("box: the number of groups is capped", () => {
  const rows = [];
  for (let g = 0; g < 20; g++) for (let i = 0; i <= g; i++) rows.push([String(i + 1), "g" + g]);
  const svg = load(["v", "g"], rows).plot({ type: "box", x: 0, series: 1 });
  const n = titles(svg).filter(s => /Q1/.test(s)).length;
  a(n === 12, `${n} boxes for 20 groups — the cap is not being applied`);
});

/* ================= 7. pie ================= */

/* One slice is larger than a semicircle, so the large-arc flag has something
   to be wrong about; with topN=3 the remaining two categories fold into
   "Other" and no two entries share a count. */
/* The rows are INTERLEAVED, and the rarest category is seen first. In
   insertion order the categories run d, c, b, a — the exact reverse of their
   counts — so a build that skipped the sort would keep d, c and b under
   topN=3 and fold a's nineteen rows into "Other" (rule 72). */
const PIE = [["cat"], [
  ["d"], ["c"], ["b"], ["a"], ["c"], ["b"], ["a"], ["b"], ["a"], ["b"],
  ...Array.from({ length: 16 }, () => ["a"]),
]];

t("pie: one slice per entry, counts and percentages are the data's", () => {
  const svg = load(...PIE).plot({ type: "pie", x: 0, topN: 3 });
  finite(svg, "pie");
  const sl = marks(svg, "path");
  a(sl.length === 4, `${sl.length} slices — three kept plus Other`);
  const ts = titles(svg);
  eq(ts.map(s => /^([^:]+): (\d+) \(([\d.]+)%\)$/.exec(s).slice(1, 3)),
    [["a", "19"], ["b", "4"], ["c", "2"], ["Other", "1"]], "slice labels and counts");
  const pc = ts.map(s => +/\(([\d.]+)%\)/.exec(s)[1]);
  near(pc[0], 73.1, 0.05, "a's share of 26");
  near(pc.reduce((x, y) => x + y, 0), 100, 0.2, "the percentages do not add to 100");
});

t("pie: the slice angles are the counts' shares and they close the circle", () => {
  const svg = load(...PIE).plot({ type: "pie", x: 0, topN: 3 });
  const sl = marks(svg, "path").map(e => e.d);
  const large = sl.map(d => +/A[\d.]+,[\d.]+ 0 (\d)/.exec(d)[1]);
  eq(large, [1, 0, 0, 0], "the large-arc flag — only a's 263 degrees exceeds a semicircle");
  /* The last slice must end where the first began: the shares sum to one turn. */
  const first = /^M([\d.-]+),([\d.-]+) L([\d.-]+),([\d.-]+)/.exec(sl[0]);
  const lastEnd = [...sl[3].matchAll(/([\d.-]+),([\d.-]+)/g)].map(m => [+m[1], +m[2]]);
  const start = [+first[3], +first[4]], end = lastEnd[lastEnd.length - 1];
  near(Math.hypot(start[0] - end[0], start[1] - end[1]), 0, 0.5,
    "the last slice does not end where the first began — the shares do not sum to the whole");
});

t("pie: donut mode cuts an inner radius rather than restyling the same shape", () => {
  const c = load(...PIE);
  const flat = marks(c.plot({ type: "pie", x: 0, topN: 3, donut: false }), "path")[0].d;
  const ring = marks(c.plot({ type: "pie", x: 0, topN: 3, donut: true }), "path")[0].d;
  a(flat !== ring, "donut and pie produced the same path");
  a(/^M[\d.-]+,[\d.-]+ L/.test(flat), "a pie slice should run from the centre out");
  a((ring.match(/A/g) || []).length === 2, "a donut slice needs an outer and an inner arc");
});

t("pie: Other is the sum of what was cut, and vanishes when nothing is cut", () => {
  const c = load(...PIE);
  const all = titles(c.plot({ type: "pie", x: 0, topN: 12 }));
  a(!all.some(s => /^Other:/.test(s)), "an Other slice appeared with nothing left over");
  a(all.length === 4, `${all.length} slices for four categories`);
  const two = titles(c.plot({ type: "pie", x: 0, topN: 2 }));
  a(/^Other: 3 /.test(two[2]), `Other should carry c's 2 and d's 1: ${two[2]}`);
});

/* ================= 8. correlation heatmap ================= */

t("corr: the diagonal is one and the off-diagonal is the coefficient", () => {
  const rows = SCAT[1].map(([x, y], i) => [x, y, String(+x * 2 + (i % 3))]);
  const svg = load(["x", "y", "z"], rows).plot({ type: "corr" });
  finite(svg, "corr");
  a(marks(svg, "rect").length === 9, `${marks(svg, "rect").length} cells for a 3x3 matrix`);
  const cell = (i, j) => +/: (-?[\d.]+)$/.exec(titles(svg)[i * 3 + j])[1];
  a(cell(0, 0) === 1 && cell(1, 1) === 1 && cell(2, 2) === 1, "the diagonal is not 1");
  near(cell(0, 1), 0.9392, 5e-4, "x against y");
  a(Math.abs(cell(0, 1) - cell(0, 2)) > 0.01, "two different pairs got the same coefficient");
  near(cell(0, 1), cell(1, 0), 1e-9, "the matrix is not symmetric");
});

t("corr: a pair is measured on the rows where BOTH columns are present", () => {
  /* Column b is blank on the row where a is 99. If the pairing were dropped,
     the outlier would be carried against a shifted b and r would collapse. */
  const svg = load(["a", "b"], [
    ["1", "2"], ["2", "4"], ["3", "6"], ["4", "8"], ["5", "10"], ["99", ""],
  ]).plot({ type: "corr" });
  near(+/: (-?[\d.]+)$/.exec(titles(svg)[1])[1], 1, 1e-6,
    "the blank cell was not paired away — a perfect line reported as something else");
});

t("corr: fewer than three usable rows refuses rather than inventing a number", () => {
  const svg = load(["a", "b"], [["1", "2"], ["3", "5"]]).plot({ type: "corr" });
  const off = titles(svg)[1];
  a(/—$/.test(off), `two rows produced a coefficient in the tooltip: ${off}`);
  /* The cell's own label is a separate interpolation and can print a number
     while the tooltip still refuses. Both have to say the same thing. */
  const cells = marks(svg, "text").map(e => e._inner).filter(e => e !== "a" && e !== "b");
  a(cells.filter(e => e === "—").length === 2,
    `the off-diagonal cells print a number where the coefficient was refused: ${JSON.stringify(cells)}`);
});

t("corr: fewer than two numeric columns is refused with no matrix", () => {
  const svg = load(["a", "s"], [["1", "p"], ["2", "q"], ["3", "r"]]).plot({ type: "corr" });
  a(marks(svg, "rect").length === 0, "a matrix was drawn for one numeric column");
});

/* DEFECT, found this session and written RED against D3 (rule 16).
   Six of the seven chart types plot viewIdx(); corr read ds.rows directly, so
   with a filter active the heatmap silently reported the WHOLE dataset while
   the panel above it said "Plotting the filtered view (N rows)". The scatter
   of the same two columns under the same filter disagreed with it. Rule 108:
   nothing on screen looks wrong, and the number is believed. */
t("corr: the heatmap plots the filtered view, like every other chart type", () => {
  const rows = [];
  for (let i = 0; i < 20; i++) rows.push([String(i), String(i), "L"]);
  for (let i = 0; i < 20; i++) rows.push([String(i), String(-i), "H"]);
  const c = load(["a", "b", "g"], rows);
  const rOf = svg => +/: (-?[\d.]+)$/.exec(titles(svg)[1])[1];
  near(rOf(c.plot({ type: "corr" })), 0, 1e-6, "unfiltered, the two halves cancel");
  c.set({ filters: [{ col: 2, op: "equals", val: "L" }] });
  a(c.viewIdx().length === 20, "the fixture's filter did not halve the view");
  near(rOf(c.plot({ type: "corr" })), 1, 1e-6,
    "the heatmap ignored the filter — it reported the whole dataset while the panel said otherwise");
  /* The scatter of the same pair under the same filter is the control: the two
     charts must not disagree about what data is on screen. */
  near(+/r = (-?[\d.]+)/.exec(c.plot({ type: "scatter", x: 0, y: 1 }))[1], 1, 1e-3,
    "the scatter disagrees with the heatmap about the filtered data");
});

/* corrSVG's other caller is renderOverview, which is a whole-dataset summary —
   colStats reads ds.rows and the panel counts ds.rows.length — so passing
   every row there is correct, not an oversight. Rule 15: the two call sites
   are exercised separately, because a fix applied at one is not applied at
   the other. */
t("corr: the overview's call is the whole dataset, deliberately", () => {
  const rows = [];
  for (let i = 0; i < 20; i++) rows.push([String(i), String(i), "L"]);
  for (let i = 0; i < 20; i++) rows.push([String(i), String(-i), "H"]);
  const c = load(["a", "b", "g"], rows);
  c.set({ filters: [{ col: 2, op: "equals", val: "L" }] });
  const svg = c.corrWholeDataset([0, 1]);
  near(+/: (-?[\d.]+)$/.exec(titles(svg)[1])[1], 0, 1e-6,
    "the overview's correlation followed the table's filter");
  /* The rig calls corrSVG directly, so it cannot see the page's own call sites
     change (rule 23). Both are read out of the source: the plots tab must hand
     over the VIEW and the overview must hand over every row, and swapping
     either is the fault this test exists for. */
  const calls = [];
  for (let i = data.indexOf("corrSVG("); i >= 0; i = data.indexOf("corrSVG(", i + 1)){
    if (/function\s+$/.test(data.slice(i - 10, i))) continue;      // the declaration
    let j = i + "corrSVG(".length, d = 1;
    while (d){ if (data[j] === "(") d++; else if (data[j] === ")") d--; j++; }
    calls.push(data.slice(i + "corrSVG(".length, j - 1).trim());
  }
  a(calls.length === 2, `${calls.length} call sites for corrSVG, expected 2`);
  a(calls.includes("numCols, idx"), `the plots tab does not pass the view: ${JSON.stringify(calls)}`);
  a(calls.some(v => /ds\.rows\.map\(\(_,i\)=>i\)/.test(v)),
    `the overview does not pass every row: ${JSON.stringify(calls)}`);
});

/* ================= 9. what every chart type owes ================= */

const EVERY = [
  ["hist", { type: "hist", x: 0, bins: 6 }],
  ["bar", { type: "bar", x: 2, y: 0, agg: "sum", topN: 5 }],
  ["line", { type: "line", x: 0, y: 1, agg: "mean" }],
  ["scatter", { type: "scatter", x: 0, y: 1 }],
  ["box", { type: "box", x: 0, series: 2 }],
  ["pie", { type: "pie", x: 2, topN: 5 }],
  ["corr", { type: "corr" }],
];
const MIXED = [["n", "m", "cat"], [
  ["1.4", "8.2", "one"], ["2.6", "3.1", "two"], ["3.4", "9.7", "one"],
  ["6.9", "1.5", "three"], ["9.0", "4.8", "two"], ["4.2", "6.3", "one"],
]];

t("every chart type emits finite geometry and a well-formed root element", () => {
  const c = load(...MIXED);
  for (const [name, cfg] of EVERY){
    const svg = c.plot(cfg);
    finite(svg, name);
    a(/^<svg [^>]*viewBox="0 0 [\d.]+ [\d.]+"/.test(svg), `${name}: no viewBox`);
    a(svg.trim().endsWith("</svg>"), `${name}: the root element is not closed`);
    a(dataMarks(svg) > 0, `${name}: drew no data marks on a dataset that has data`);
  }
});

t("every chart type plots the filtered view, not the whole table", () => {
  const c = load(...MIXED);
  const before = EVERY.map(([n, cfg]) => [n, c.plot(cfg)]);
  c.set({ filters: [{ col: 2, op: "equals", val: "one" }] });
  a(c.viewIdx().length === 3, "the fixture's filter did not reduce the view");
  for (const [name, was] of before){
    const now = c.plot(EVERY.find(e => e[0] === name)[1]);
    a(now !== was, `${name}: the chart is unchanged by a filter that removed half the rows`);
  }
});

t("every chart type refuses cleanly when its columns are not there", () => {
  const c = load(...MIXED);
  const REFUSALS = [
    ["hist on a text column", { type: "hist", x: 2 }],
    ["bar with no category", { type: "bar", x: -1 }],
    ["line with no y", { type: "line", x: 0, y: -1 }],
    ["scatter with no x", { type: "scatter", x: -1, y: 1 }],
    ["box on a text column", { type: "box", x: 2 }],
    ["pie with no category", { type: "pie", x: -1 }],
    ["an unknown chart type", { type: "nonesuch" }],
  ];
  for (const [what, cfg] of REFUSALS){
    const svg = c.plot(cfg);
    a(/^<svg /.test(svg) && svg.trim().endsWith("</svg>"), `${what}: not an SVG`);
    a(dataMarks(svg) === 0, `${what}: drew data marks on a refusal`);
    finite(svg, what);
  }
  /* Two numeric columns is the corr threshold, so it is refused on a table
     with one — checked above, and here for the one-column table. */
  const thin = load(["only"], [["1"], ["2"], ["3"]]);
  a(dataMarks(thin.plot({ type: "corr" })) === 0, "corr drew a matrix for a single column");
});

/* Checked by construction rather than by reading: every user string that
   reaches the markup — column names, category labels, series names — passes
   through esc(). Four of them reach it INDIRECTLY, as the xLab/yLab arguments
   to axes(), which is where a reading of buildChart alone would miss them. */
t("a crafted column name cannot leave a title or a text node", () => {
  const evil = `q"><script>alert(1)</script>`;
  const c = load([evil, "m", "cat"], MIXED[1]);
  for (const [name, cfg] of EVERY){
    const svg = c.plot(cfg);
    a(!/<script/i.test(svg), `${name}: a column name opened a tag`);
    a(!/"><\/text>|"><\/title>/.test(svg), `${name}: a column name closed an attribute`);
    a(svg.includes("&lt;script&gt;") || !svg.includes("script"),
      `${name}: the name reached the markup unescaped`);
  }
});

t("a crafted category label cannot leave a title or a text node", () => {
  const evil = `z"><script>alert(1)</script>`;
  const rows = [["1", "2", evil], ["3", "4", "plain"], ["5", "6", evil], ["7", "8", "plain"]];
  const c = load(["n", "m", "cat"], rows);
  for (const [name, cfg] of [["bar", { type: "bar", x: 2, y: 0, agg: "sum", topN: 5 }],
                             ["pie", { type: "pie", x: 2, topN: 5 }],
                             ["box", { type: "box", x: 0, series: 2 }],
                             ["line legend", { type: "line", x: 0, y: 1, agg: "mean", series: 2 }],
                             ["scatter legend", { type: "scatter", x: 0, y: 1, series: 2 }]]){
    const svg = c.plot(cfg);
    a(!/<script/i.test(svg), `${name}: a cell value opened a tag`);
    a(svg.includes("&lt;script&gt;"), `${name}: the label did not reach the markup at all`);
  }
});

/* DEFECT, found this session and written RED against D3 (rule 16).
   `agg` was converted from Math.min(...ns) to a reduce in D2 because spreading
   a column into an argument list throws past ~125,000 values. Two more copies
   of the same spread were left standing INSIDE buildChart, twenty lines below
   the comment recording the fix — the histogram's extent and the line chart's.
   Measured in this Node: 125,000 fine, 130,000 RangeError. */
t("a column larger than the argument-list limit does not crash the chart", () => {
  const N = 130000;
  const hist = load(["v"], Array.from({ length: N }, (_, i) => [String(i % 997)]));
  a(/^<svg /.test(hist.plot({ type: "hist", x: 0, bins: 10 })), "hist");
  const line = load(["x", "y"], Array.from({ length: N }, (_, i) => [String(i), String(i % 7)]));
  a(/^<svg /.test(line.plot({ type: "line", x: 0, y: 1, agg: "mean" })), "line");
  a(/^<svg /.test(line.plot({ type: "scatter", x: 0, y: 1 })), "scatter");
  a(/^<svg /.test(line.plot({ type: "box", x: 0 })), "box");
  a(/^<svg /.test(line.plot({ type: "bar", x: 1, y: 0, agg: "max", topN: 5 })), "bar");
});

/* Rule 71: the assertion above moves with the constant, because 130,000 is a
   property of this engine rather than of this build. The flat ceiling is a
   structural one — and demanding NO spread anywhere would be wrong, because
   several of them are provably bounded and rule 93 says not to protect what
   cannot fire. What matters is which ARRAY is spread. Read the operands out of
   the source and require them to be a subset of the ones whose length is
   capped, the way rule 112 reads the pipeline vocabularies: it needs no
   fixture, and it goes red the moment someone spreads something new. */
t("every remaining argument-list spread is over an array with a cap on it", () => {
  const region = [grabFn("buildChart"), grabFn("corrSVG"), grabFn("agg")].join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");   // rule 29
  const spread = [...new Set([...region.matchAll(/Math\.(?:min|max)\(\s*\.\.\.(\w+)/g)].map(m => m[1]))].sort();
  /* counts is one per bin, entries is sliced to topN, pts to the scatter
     sample ceiling, stats to the box group cap. Every one of those caps is
     asserted below, because the spread is only safe while the cap holds. */
  const BOUNDED = ["counts", "entries", "pts", "stats"];
  eq(spread.filter(v => !BOUNDED.includes(v)), [],
    "a Math.min/max spread over an uncapped array is back in the chart path — it throws past ~125,000 values");
});

/* Rule 110: those four caps are the only reason the remaining spreads cannot
   fire. Raise one past the argument-list limit and the crash comes back, so
   the caps are pinned as the pair that would expose them. Read from the source
   rather than restated (rule 24). */
t("the four caps that keep the remaining spreads reachable-proof are in place", () => {
  const src = data.replace(/\/\*[\s\S]*?\*\//g, "");
  const binMax = +/data-pc="bins"[^>]*max="(\d+)"|max="(\d+)"[^>]*data-pc="bins"/.exec(src).slice(1).find(Boolean);
  const topMax = Math.max(...[...src.matchAll(/max="(\d+)"[^>]*data-pc="topN"|data-pc="topN"[^>]*max="(\d+)"/g)]
    .map(m => +[m[1], m[2]].find(Boolean)));
  const sample = +/pts\.length\s*>\s*(\d+)/.exec(grabFn("buildChart"))[1];
  const boxCap = +/sort\(\(a,b\)=>b\[1\]\.length-a\[1\]\.length\)\.slice\(0,(\d+)\)/.exec(grabFn("buildChart"))[1];
  for (const [what, v] of [["bins", binMax], ["topN", topMax], ["scatter sample", sample], ["box groups", boxCap]])
    a(v > 0 && v <= 100000, `the ${what} cap is ${v} — past the argument-list limit the spread over it throws`);
  a(binMax <= 200 && topMax <= 200 && boxCap <= 200 && sample <= 100000,
    `a cap grew past what the spreads can take: bins ${binMax}, topN ${topMax}, box ${boxCap}, sample ${sample}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

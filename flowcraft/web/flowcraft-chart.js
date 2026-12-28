/* ============================================================
 * flowcraft-chart.js — draws the charts of Pro.
 *
 * draw(s, D, measure) → SVG text, in the box 0 0 s.w s.h.
 *   s        the chart object: kind and the choices of its panel
 *   D        { labels, names, vals }: rows, series, vals[series][row]; null = nothing there
 *   measure  (text, size, weight) → width
 *
 * It only reads. No page, no state: another program can use it as it is.
 *
 * Errors come from the data, never from a setting alone:
 *   - a column named after another one with ±, sd, std, se, sem, err or ci ("F1 sd") is its error, or
 *   - when the names of the rows repeat, the rows of one name are repetitions: the mean is drawn
 *     with their SD, SEM or 95 % interval.
 * ============================================================ */
(function (root) {
"use strict";
const PALETTES = {
  classic: { name: "FlowCraft", list: ["#3D6BFF", "#2EA26B", "#F08C2E", "#E5484D", "#7A5CFF", "#12A5B4", "#E5C64D", "#8B93A5"] },
  safe:    { name: "Safe for colour-blind (Okabe and Ito)", safe: true, list: ["#0072B2", "#E69F00", "#009E73", "#CC79A7", "#56B4E9", "#D55E00", "#F0E442", "#5B6270"] },
  muted:   { name: "Muted, safe (Paul Tol)", safe: true, list: ["#332288", "#DDCC77", "#117733", "#CC6677", "#88CCEE", "#882255", "#44AA99", "#999933"] },
  strong:  { name: "Strong contrast, safe (Paul Tol)", safe: true, list: ["#004488", "#DDAA33", "#BB5566", "#6699CC", "#997700", "#994455", "#EECC66", "#444444"] },
  steps:   { name: "One colour in steps", safe: true, list: ["#0B3C6F", "#7FB2E5", "#2F74B5", "#C3DCF3", "#1C5890", "#A1C8EC", "#4F93D2", "#E1EDF9"] },
  grey:    { name: "Greys for print", safe: true, list: ["#2B2F38", "#B4B9C3", "#6B7280", "#DDE0E6", "#474C57", "#9399A5", "#1A1D23", "#C9CDD5"] },
};
const KINDS = [["bar", "Bars"], ["hbar", "Bars, lying"], ["stacked", "Bars, stacked"], ["dot", "Points with error"], ["line", "Line"], ["area", "Area"], ["scatter", "Scatter"],
  ["box", "Box plot"], ["violin", "Violin"], ["histogram", "Histogram"], ["confusion", "Confusion matrix"], ["heatmap", "Heatmap"], ["radar", "Radar"], ["pie", "Pie"], ["donut", "Donut"]];
const HAS_AXES = ["bar", "hbar", "stacked", "dot", "line", "area", "scatter", "histogram", "box", "violin"];
const HAS_ERROR = ["bar", "hbar", "dot", "line", "area", "scatter"];
const FONT = "Inter, system-ui, sans-serif", INK = "#1F2430", SOFT = "#5A6270", FAINT = "#7A8292", GRID = "#E8EBF1", AXIS = "#9AA2B1";

const esc = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f1 = v => +(+v).toFixed(2);
const ok = v => typeof v === "number" && Number.isFinite(v);
const rgb = h => { const v = parseInt(String(h).slice(1), 16) || 0; return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
const mix = (a, b, t) => { const A = rgb(a), B = rgb(b), q = Math.max(0, Math.min(1, t)); return "#" + A.map((x, i) => Math.round(x + (B[i] - x) * q).toString(16).padStart(2, "0")).join(""); };
const light = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const on = h => light(h) > .36 ? INK : "#FFFFFF";                                        // words that stand on a colour
const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
const sd = v => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)) : 0; };
const quant = (v, q) => { const a = [...v].sort((x, y) => x - y), p = (a.length - 1) * q, i = Math.floor(p); return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (p - i); };
/** Two-sided 95 % point of Student's t. */
const T95 = [0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];
const t95 = n => n < T95.length ? T95[n] : 1.95996 + 2.3723 / n + 2.8225 / (n * n);
const spread = (v, how) => v.length < 2 ? 0 : how === "sd" ? sd(v) : sd(v) / Math.sqrt(v.length) * (how === "ci" ? t95(v.length - 1) : 1);

/** A number the way a person writes it. */
function show(v, mode, dec) {
  if (!ok(v)) return "";
  if (dec != null && dec !== "" && dec !== "auto") { const t = v.toFixed(+dec); return mode === "percent" ? t + "%" : mode === "currency" ? (v < 0 ? "-$" : "$") + Math.abs(v).toFixed(+dec) : t; }
  const a = Math.abs(v), short = mode !== "plain" && mode !== "percent", u = short && a >= 1e9 ? [1e9, "B"] : short && a >= 1e6 ? [1e6, "M"] : short && a >= 1e4 ? [1e3, "k"] : null;
  const r = u ? v / u[0] : v, d = Math.abs(r) >= 100 ? (u ? 0 : 1) : Math.abs(r) >= 10 ? 1 : a && a < .01 ? 4 : a < 1 ? 3 : 2;
  const t = String(+r.toFixed(d)) + (u ? u[1] : "");
  return mode === "percent" ? t + "%" : mode === "currency" ? (v < 0 ? "-$" + t.slice(1) : "$" + t) : t;
}
/** Round steps that cover lo…hi. */
function steps(lo, hi, want = 5) {
  if (!(hi > lo)) { const d = Math.abs(lo) || 1; lo -= d * .5; hi += d * .5; }
  const raw = (hi - lo) / want, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw * .999) || 10 * p;
  return { lo: Math.floor(lo / st + 1e-9) * st, hi: Math.ceil(hi / st - 1e-9) * st, st };
}
const isErr = /^(.*?)[\s_(\-]*(±|\+\/-|err(?:or)?|sd|std|sem?|ci(?:95)?)\)?$/i;

/** Series with their errors: { name, v: [], e: [] | null }, and the labels, repetitions put together. */
function series(D, s) {
  let list = D.names.map((name, i) => ({ name: String(name), v: D.vals[i].map(x => ok(x) ? x : null), e: null, raw: null }));
  if (s.err !== "none") for (let i = 1; i < list.length; i++) {
    const m = isErr.exec(list[i].name.trim()); if (!m) continue;
    const base = m[1].trim().toLowerCase(), of = base ? list.slice(0, i).find(o => o && !o.used && o.name.trim().toLowerCase() === base) : list[i - 1];
    if (of && !of.used && !of.e) { of.e = list[i].v.map(x => ok(x) ? Math.abs(x) : 0); list[i].used = true; }
  }
  list = list.filter(o => !o.used);
  let labels = D.labels.map(String);
  const kinds = new Set(labels);
  if (kinds.size < labels.length && ["sd", "sem", "ci"].includes(s.err)) {
    const names = [...kinds], at = names.map(n => labels.flatMap((l, i) => l === n ? [i] : []));
    list = list.map(o => { const raw = at.map(ix => ix.map(i => o.v[i]).filter(ok)); return { name: o.name, raw, v: raw.map(v => v.length ? mean(v) : null), e: raw.map(v => spread(v, s.err)) }; });
    labels = names;
  }
  return { labels, list, repeats: kinds.size < D.labels.length };
}
/** Groups of numbers for a box or a violin: one for each column, or one for each name when the names repeat. */
function groups(D) {
  const labels = D.labels.map(String), kinds = [...new Set(labels)];
  const g = D.names.length === 1 && kinds.length < labels.length && kinds.length > 1
    ? kinds.map(n => ({ name: n, v: D.vals[0].filter((x, i) => labels[i] === n && ok(x)) }))
    : D.names.map((n, i) => ({ name: String(n), v: D.vals[i].filter(ok) }));
  return g.filter(o => o.v.length > 1);
}
function boxOf(v) { const q1 = quant(v, .25), q3 = quant(v, .75), r = 1.5 * (q3 - q1), inl = v.filter(x => x >= q1 - r && x <= q3 + r); return { q1, q3, med: quant(v, .5), lo: Math.min(...inl), hi: Math.max(...inl), out: v.filter(x => x < q1 - r || x > q3 + r) }; }
/** Density of the numbers, by Silverman's rule, from the smallest to the largest one. */
function density(v, n = 60) {
  const s = sd(v), iqr = quant(v, .75) - quant(v, .25), h = .9 * Math.min(s || Infinity, iqr / 1.34 || Infinity) * v.length ** -.2, bw = Number.isFinite(h) && h > 0 ? h : (s || Math.abs(v[0]) * .05 || 1) * .5, lo = Math.min(...v), hi = Math.max(...v), out = [];
  for (let i = 0; i <= n; i++) { const x = lo + (hi - lo) * i / n; out.push([x, v.reduce((a, y) => a + Math.exp(-.5 * ((x - y) / bw) ** 2), 0) / (v.length * bw * 2.5066)]); }
  return out;
}
function fit(y, x) { const P = y.map((v, i) => [x[i], v]).filter(p => ok(p[0]) && ok(p[1])), n = P.length; if (n < 2) return null; const mx = mean(P.map(p => p[0])), my = mean(P.map(p => p[1])); let a = 0, b = 0, c = 0; for (const [u, v] of P) { a += (u - mx) * (v - my); b += (u - mx) ** 2; c += (v - my) ** 2; } if (!b) return null; const m = a / b; return { m, b: my - m * mx, r2: c ? a * a / (b * c) : 1 }; }
/** The same small shifts every time, so points do not jump when the drawing is painted again. */
const shift = i => ((Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1 + 1) % 1 - .5;
const mark = (k, x, y, r, c, open) => { const a = open ? `fill="#fff" stroke="${c}" stroke-width="1.8"` : `fill="${c}"`, q = r * 1.15; return [`<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" ${a}/>`, `<rect x="${f1(x - r)}" y="${f1(y - r)}" width="${f1(2 * r)}" height="${f1(2 * r)}" ${a}/>`, `<path d="M${f1(x)},${f1(y - q * 1.1)}L${f1(x + q)},${f1(y + q * .8)}L${f1(x - q)},${f1(y + q * .8)}Z" ${a}/>`, `<path d="M${f1(x)},${f1(y - q * 1.2)}L${f1(x + q * 1.2)},${f1(y)}L${f1(x)},${f1(y + q * 1.2)}L${f1(x - q * 1.2)},${f1(y)}Z" ${a}/>`][k % 4]; };
const DASH = ["", "7 4", "2 3", "9 3 2 3"];

function draw(s, D, measure) {
  const W = s.w, H = s.h, fs = Math.max(4, +s.fs || 11), kind = s.kind || "bar", pal = Array.isArray(s.colors) && s.colors.length ? s.colors : (PALETTES[s.pal] || PALETTES.classic).list, col = i => pal[i % pal.length];
  const wide = (t, z = fs, b = 400) => measure(String(t), z, b);
  const cut = (t, w, z = fs, b = 400) => { t = String(t); if (wide(t, z, b) <= w) return t; while (t.length > 1 && wide(t + "…", z, b) > w) t = t.slice(0, -1); return t + "…"; };
  const T = (x, y, t, o = {}) => `<text x="${f1(x)}" y="${f1(y)}" text-anchor="${o.a || "middle"}" font-family="${FONT}" font-size="${f1(o.z || fs)}"${o.b ? ` font-weight="${o.b}"` : ""} fill="${o.c || SOFT}"${o.r ? ` transform="rotate(${o.r} ${f1(x)} ${f1(y)})"` : ""}>${esc(t)}</text>`;
  const L = (x1, y1, x2, y2, c, w = 1, d = "") => `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${c}" stroke-width="${w}"${d ? ` stroke-dasharray="${d}"` : ""}/>`;
  const num = v => show(v, s.vFmt || "auto", s.dec);
  const back = `<rect width="${W}" height="${H}" fill="${s.fill}" stroke="${s.stroke || "none"}" stroke-width="${s.strokeW || 0}" rx="${Math.min(8, s.stroke && s.stroke !== "none" ? 8 : 0)}"/>`;
  if (!D || !D.labels.length || !D.names.length) return back + T(W / 2, H / 2, "No data. Link a table", { c: FAINT });
  let m = back, top = fs * .8;
  if (s.title) { const z = fs * 1.2; m += T(fs, top + z * .8, cut(s.title, W - 2 * fs, z, 700), { a: "start", z, b: 700, c: INK }); top += z * 1.5; }

  const { labels, list } = series(D, s);
  const pie = kind === "pie" || kind === "donut", whole = ["box", "violin", "histogram", "heatmap", "confusion"].includes(kind);
  /* the legend: a line of names above the drawing, or a column beside it, or names at the end of the lines */
  const keys = pie ? labels : list.map(o => o.name), r2 = [];
  let place = s.legend === false || whole || (!pie && list.length < 2) ? "none" : s.legPos || "top"; if (place === "ends" && kind !== "line" && kind !== "area") place = "top";
  let right = 0;
  if (s.trend && ["line", "area", "scatter"].includes(kind)) list.forEach((o, i) => { const g = fit(o.v, xs()); if (g) r2[i] = g.r2; });
  const say = i => keys[i] + (r2[i] != null ? ` (R² = ${r2[i].toFixed(2)})` : "");
  const token = (x, y, i) => ["line", "area"].includes(kind) ? L(x, y, x + fs * 1.6, y, col(i), 2, s.marks === false ? "" : DASH[i % 4]) + (s.marks === false ? "" : mark(i, x + fs * .8, y, fs * .26, col(i))) : ["scatter", "dot"].includes(kind) ? mark(s.marks === false ? 0 : i, x + fs * .7, y, fs * .32, col(i)) : `<rect x="${f1(x + fs * .3)}" y="${f1(y - fs * .42)}" width="${f1(fs * .84)}" height="${f1(fs * .84)}" rx="${f1(fs * .16)}" fill="${col(i)}"/>`;
  if (place === "top") {
    let x = fs, y = top + fs * .5; const gap = fs * 1.2, tk = ["line", "area"].includes(kind) ? fs * 2 : fs * 1.5;
    keys.forEach((k, i) => { const t = cut(say(i), W - 2 * fs - tk), w = tk + wide(t) + gap; if (x + w - gap > W - fs * .5 && x > fs) { x = fs; y += fs * 1.5; } m += token(x, y, i) + T(x + tk, y + fs * .35, t, { a: "start" }); x += w; });
    top = y + fs * 1.3;
  } else if (place === "right") {
    right = Math.min(W * .4, Math.max(...keys.map((k, i) => wide(say(i)))) + fs * 3);
    keys.forEach((k, i) => { const y = top + fs * (1 + i * 1.6); if (y < H - fs * .5) m += token(W - right + fs * .4, y, i) + T(W - right + fs * 2.4, y + fs * .35, cut(say(i), right - fs * 2.6), { a: "start" }); });
  } else if (place === "ends") right = Math.min(W * .32, Math.max(...keys.map((k, i) => wide(say(i), fs, 600))) + fs * 1.2);
  function xs() { const v = D.labels.map(l => parseFloat(String(l).replace(/^(-?\d+),(\d+)$/, "$1.$2"))); return v.every(ok) ? v : v.map((x, i) => i); }

  /* ---- round ones ---- */
  if (pie) {
    const v = D.vals[0].map(x => Math.max(0, ok(x) ? x : 0)), sum = v.reduce((a, b) => a + b, 0) || 1, cx = (W - right) / 2, cy = top + (H - top) / 2, R = Math.max(8, Math.min(cx - fs * .8, (H - top) / 2 - fs * .8)), r0 = kind === "donut" ? R * .6 : 0;
    let a = -Math.PI / 2; const at = (r, q) => `${f1(cx + r * Math.cos(q))},${f1(cy + r * Math.sin(q))}`;
    v.forEach((x, i) => { if (!x) return; const b = a + x / sum * 2 * Math.PI, big = b - a > Math.PI ? 1 : 0;
      m += x / sum > .9999 ? (r0 ? `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1((R + r0) / 2)}" fill="none" stroke="${col(i)}" stroke-width="${f1(R - r0)}"/>` : `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(R)}" fill="${col(i)}"/>`)
        : `<path d="M${at(R, a)}A${f1(R)},${f1(R)} 0 ${big} 1 ${at(R, b)}L${at(r0, b)}${r0 ? `A${f1(r0)},${f1(r0)} 0 ${big} 0 ${at(r0, a)}` : ""}Z" fill="${col(i)}" stroke="#fff" stroke-width="1.5"/>`;
      const q = (a + b) / 2, rr = r0 ? (R + r0) / 2 : R * .66, t = Math.round(x / sum * 100) + "%"; if ((b - a) * rr > wide(t, fs, 600) + 4 && (R - r0) > wide(t, fs, 600)) m += T(cx + rr * Math.cos(q), cy + rr * Math.sin(q) + fs * .35, t, { b: 600, c: on(col(i)) }); a = b; });
    if (r0) m += T(cx, cy + fs * .1, num(D.vals[0].reduce((p, q) => p + (ok(q) ? q : 0), 0)), { z: Math.min(fs * 1.7, r0 * .5), b: 700, c: INK }) + T(cx, cy + fs * 1.4, s.centre || "Total", { c: FAINT, z: fs * .9 });
    return m;
  }
  if (kind === "radar") {
    const n = labels.length, cx = (W - right) / 2, cy = top + (H - top) / 2 + fs * .3, R = Math.max(10, Math.min(cx - fs * 5, (H - top) / 2 - fs * 2)), all = list.flatMap(o => o.v).filter(ok), lo = num0(s.yMin, Math.min(0, ...all)), ax = steps(lo, num0(s.yMax, Math.max(...all)), 4), at = (i, v) => { const q = -Math.PI / 2 + i / n * 2 * Math.PI, r = Math.max(0, (v - ax.lo) / (ax.hi - ax.lo)) * R; return [cx + r * Math.cos(q), cy + r * Math.sin(q)]; };
    if (n < 3) return m + T(W / 2, H / 2, "A radar needs three rows or more", { c: FAINT });
    for (let v = ax.lo + ax.st; v <= ax.hi + 1e-9; v += ax.st) m += `<path d="M${labels.map((_, i) => at(i, v).map(f1).join(",")).join("L")}Z" fill="none" stroke="${GRID}"/>`;
    labels.forEach((l, i) => { const [x, y] = at(i, ax.hi), c = (x - cx) / R; m += L(cx, cy, x, y, GRID) + T(x + c * fs * .7, y + ((y - cy) / R) * fs * .8 + fs * .35, cut(l, fs * 9), { a: Math.abs(c) < .25 ? "middle" : c > 0 ? "start" : "end" }); });
    list.forEach((o, i) => { const P = o.v.map((v, k) => at(k, ok(v) ? v : ax.lo)); m += `<path d="M${P.map(p => p.map(f1).join(",")).join("L")}Z" fill="${col(i)}" fill-opacity=".14" stroke="${col(i)}" stroke-width="2" stroke-linejoin="round"${s.marks === false ? "" : ` stroke-dasharray="${DASH[i % 4]}"`}/>` + P.map(p => mark(s.marks === false ? 0 : i, p[0], p[1], fs * .24, col(i))).join(""); });
    for (let v = ax.lo + ax.st; v < ax.hi - ax.st * .5; v += ax.st) { const [x, y] = at(0, v); m += T(x + 3, y + fs * .3, num(v), { a: "start", z: fs * .82, c: FAINT }); }
    return m;
  }

  /* ---- grids of numbers ---- */
  if (kind === "heatmap" || kind === "confusion") {
    const cm = kind === "confusion", R = labels.length, C = D.names.length, val = (r, c) => { const v = D.vals[c]?.[r]; return ok(v) ? v : null; }, all = D.vals.flat().filter(ok), lo = Math.min(...all), hi = Math.max(...all), two = !cm && lo < 0 && hi > 0, most = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
    const yT = s.yTitle || (cm ? "True class" : ""); let xT = s.xTitle || (cm ? "Predicted class" : ""), lw = Math.min(W * .32, Math.max(...labels.map(l => wide(l)))) + fs * .8, x0 = lw + fs * .6 + (yT ? fs * 1.6 : 0), bot = H - fs * .6;
    let cw = (W - x0 - fs * .8) / C; const turn = D.names.some(n => wide(n) > cw - 4), hh = (turn ? Math.min(H * .3, Math.max(...D.names.map(n => wide(n))) * .72 + fs) : fs * 1.6), xb = xT ? fs * 1.8 : 0;
    let rh = (bot - top - hh - xb) / R; if (cm || s.square) cw = rh = Math.max(4, Math.min(cw, rh));
    if (!(rh > 1.5 && cw > 1.5)) return back + T(W / 2, H / 2, "Make the chart larger", { c: FAINT });
    const y0 = top + (cm ? 0 : hh), gx = x0 + (cm || s.square ? Math.max(0, (W - x0 - fs * .8 - cw * C) / 2) : 0), sum = r => D.vals.reduce((a, v) => a + (ok(v[r]) ? v[r] : 0), 0), name = (n, c) => { const x = gx + cw * (c + .5), y = cm ? y0 + rh * R + fs * 1.2 : y0 - fs * .5; return turn ? T(x + (cm ? fs * .3 : -fs * .2), y - (cm ? fs * .2 : 0), cut(n, fs * 12), { a: cm ? "end" : "start", r: -40 }) : T(x, y, n); };
    const ramp = s.pal === "grey" ? ["#F4F5F7", "#2B2F38"] : ["#F3F7FC", mix(col(0), "#0B1F3F", .18)];
    D.names.forEach((n, c) => { m += name(n, c); });
    for (let r = 0; r < R; r++) { m += T(gx - fs * .6, y0 + rh * (r + .5) + fs * .35, cut(labels[r], lw), { a: "end" });
      for (let c = 0; c < C; c++) { const v = val(r, c), part = cm && sum(r) ? (v || 0) / sum(r) : 0, k = v == null ? 0 : cm ? part : two ? Math.abs(v) / most : (v - lo) / (hi - lo || 1), fill = v == null ? "#F1F3F7" : two ? mix("#FFFFFF", v < 0 ? "#2166AC" : "#B2182B", k) : mix(ramp[0], ramp[1], k);
        m += `<rect x="${f1(gx + c * cw)}" y="${f1(y0 + r * rh)}" width="${f1(Math.max(.4, cw - 1))}" height="${f1(Math.max(.4, rh - 1))}" fill="${fill}"/>`;
        if (v == null) continue; const pct = (part * 100).toFixed(s.dec && s.dec !== "auto" ? +s.dec : part >= .995 || part < .0005 ? 0 : 1) + "%", how = s.norm || (cm ? "row" : ""), big = cm ? (how === "count" ? num(v) : pct) : num(v), z = Math.min(fs * (cm ? 1.1 : 1), rh * .5, (cw - 4) / Math.max(1, wide(big, 1, 600))), second = cm && how === "both" && rh > z * 2.6;
        if (z >= fs * .5) m += T(gx + cw * (c + .5), y0 + rh * (r + .5) + z * (second ? .05 : .35), big, { z, b: cm && r === c ? 700 : 500, c: on(fill) }) + (second ? T(gx + cw * (c + .5), y0 + rh * (r + .5) + z * 1.05, num(v), { z: z * .8, c: on(fill) }) : ""); } }
    if (cm) { const hit = labels.reduce((a, _, i) => a + (i < C ? val(i, i) || 0 : 0), 0), tot = labels.reduce((a, _, r) => a + sum(r), 0), y = Math.min(H - fs * .5, y0 + rh * R + (turn ? hh : fs * 1.6) + fs * 1.4), all = cw * C; let q = s.score !== false && R === C && tot ? `Accuracy ${(hit / tot * 100).toFixed(1)}%` : ""; const both = () => wide(xT, fs, 600) + wide(q, fs, 600) + fs * 1.5 <= all; if (q && !both() && !s.xTitle) xT = "Predicted"; if (q && !both()) q = "";
      m += T(q ? gx : gx + all / 2, y, xT, { b: 600, a: q ? "start" : "middle" }) + (q ? T(gx + all - 1, y, q, { a: "end", b: 600 }) : ""); }
    else if (xT) m += T(gx + cw * C / 2, H - fs * .6, xT, { b: 600 });
    if (yT) { const x = gx - lw - fs * .5, y = y0 + rh * R / 2; m += T(Math.max(fs, x), y, yT, { b: 600, r: -90 }); }
    return m;
  }

  /* ---- everything with two axes ---- */
  function num0(t, d) { const v = parseFloat(String(t ?? "").replace(",", ".")); return ok(v) ? v : d; }
  const lying = kind === "hbar", sideways = kind === "box" || kind === "violin", G = sideways ? groups(D) : null;
  if (sideways && !G.length) return m + T(W / 2, H / 2, "Each group needs two numbers or more", { c: FAINT });
  let hist = null;
  if (kind === "histogram") { const v = D.vals[0].filter(ok); if (v.length < 2) return m + T(W / 2, H / 2, "A histogram needs two numbers or more", { c: FAINT }); const lo = Math.min(...v), hi = Math.max(...v), n = +s.bins > 0 ? Math.round(+s.bins) : Math.max(4, Math.min(30, Math.ceil(Math.log2(v.length) + 1))), a = +s.bins > 0 ? { lo, hi: hi > lo ? hi : lo + 1, st: ((hi > lo ? hi : lo + 1) - lo) / n } : steps(lo, hi, n), k = Math.max(1, Math.round((a.hi - a.lo) / a.st)), c = Array(k).fill(0); v.forEach(x => c[Math.min(k - 1, Math.max(0, Math.floor((x - a.lo) / a.st + 1e-9)))]++); hist = { v, a, c }; }
  const numeric = kind === "scatter" || ((kind === "line" || kind === "area") && s.xNum), X = numeric ? xs() : null;
  let vals;
  if (hist) vals = [0, ...hist.c]; else if (sideways) vals = G.flatMap(g => g.v);
  else if (kind === "stacked") { vals = [0]; labels.forEach((_, i) => { let p = 0, n = 0; list.forEach(o => { const v = o.v[i]; if (ok(v)) v > 0 ? p += v : n += v; }); vals.push(p, n); }); if (s.pct) vals = [0, 100]; }
  else { vals = list.flatMap(o => o.v.flatMap((v, i) => ok(v) ? [v, v + (o.e?.[i] || 0), v - (o.e?.[i] || 0)] : [])); if (["bar", "hbar", "area"].includes(kind) || (kind === "line" && !s.yFree)) vals.push(0); }
  if (ok(parseFloat(s.ref))) vals.push(num0(s.ref));
  if (!vals.length) return m + T(W / 2, H / 2, "No numbers in this table", { c: FAINT });
  let lo = Math.min(...vals), hi = Math.max(...vals); const log = !!s.yLog && Math.min(...vals.filter(v => v !== 0)) > 0 && !lying && !hist && kind !== "stacked";
  if (log) lo = Math.min(...vals.filter(v => v > 0));
  if (!log && lo >= 0 && kind !== "dot" && !sideways && kind !== "scatter" && !s.yFree) lo = 0;
  const pin = [num0(s.yMin, null), num0(s.yMax, null)]; if (pin[0] != null) lo = pin[0]; if (pin[1] != null) hi = pin[1];
  const sig = String(s.sig || "").split(/[;\n]/).map(t => /^\s*(.+?)\s*[-–—|]\s*(.+?)\s*:\s*(.+?)\s*$/.exec(t)).filter(Boolean).map(q => ({ a: q[1], b: q[2], t: q[3] })), cats = sideways ? G.map(g => g.name) : labels, room = lying ? 0 : sig.filter(q => cats.includes(q.a) && cats.includes(q.b)).length;
  const A = log ? { lo: 10 ** Math.floor(Math.log10(lo) + 1e-9), hi: 10 ** Math.ceil(Math.log10(hi) - 1e-9), st: 0 } : steps(lo, hi, Math.max(2, Math.min(6, Math.floor((lying ? W : H) / (fs * (lying ? 7 : 3.6))))));
  if (pin[0] != null) A.lo = pin[0]; if (pin[1] != null) A.hi = pin[1]; if (!(A.hi > A.lo)) A.hi = A.lo + 1;
  const ticks = []; if (log) for (let v = A.lo; v <= A.hi * 1.0001; v *= 10) ticks.push(v); else for (let v = Math.ceil(A.lo / A.st - 1e-9) * A.st; v <= A.hi + A.st * 1e-6; v += A.st) ticks.push(Math.abs(v) < A.st * 1e-9 ? 0 : v);
  const tdec = A.st ? Math.max(0, Math.min(6, -Math.floor(Math.log10(A.st) + 1e-9) + (Math.abs(A.st / 10 ** Math.floor(Math.log10(A.st) + 1e-9) - 2.5) < .01 ? 1 : 0))) : 0;
  const tick = v => Math.max(Math.abs(A.lo), Math.abs(A.hi)) >= 1e4 && (s.vFmt || "auto") !== "plain" || log ? show(v, s.vFmt || "auto") : show(v, s.vFmt || "auto", tdec);
  const yT = s.yTitle ? fs * 1.6 : 0, xT = s.xTitle ? fs * 1.6 : 0; let x0 = fs * .7 + (lying ? Math.min(W * .34, Math.max(...labels.map(l => wide(l)))) : Math.max(...ticks.map(v => wide(tick(v))))) + fs * .6 + yT, x1 = W - Math.max(fs * .9, right) - (lying ? Math.max(s.dataLabels ? fs * 2.6 : 0, wide(tick(ticks[ticks.length - 1] || 0)) / 2 - fs * .5) : 0);
  const n = hist ? hist.c.length : cats.length; let slot = (x1 - x0) / n; let lines = 1, slant = false; const parts = cats.map(c => { const w = String(c).split(/\s+/); return w; });
  if (!lying && !numeric && !hist) { const one = Math.max(...cats.map(c => wide(c))); if (one > slot - fs * .4) { const words = Math.max(...parts.flat().map(w => wide(w))); if (words <= slot - fs * .4 && parts.every(p => p.length <= 3)) lines = Math.max(...cats.map(c => wrap(c, slot - fs * .4).length)); else slant = true; }
    if (slant) { const need = Math.min(W * .3, wide(cut(cats[0], fs * 13)) * .82 + 4 - (W - x0) / n / 2); if (need > x0) { x0 = need; slot = (x1 - x0) / n; } } }
  function wrap(t, w) { const o = [""]; for (const q of String(t).split(/\s+/)) { const j = o[o.length - 1]; if (!j || wide(j + " " + q) <= w) o[o.length - 1] = j ? j + " " + q : q; else o.push(q); } return o; }
  const foot = xT + fs * .6 + (slant ? Math.min(H * .28, Math.max(...cats.map(c => wide(c))) * .6 + fs * .8) : fs * (.5 + 1.15 * lines)), y1 = H - foot, y0 = top + fs * .5 + room * fs * 1.7 + (s.dataLabels && !lying ? fs * .9 : 0);
  const at = v => log ? (Math.log(Math.max(v, A.lo)) - Math.log(A.lo)) / (Math.log(A.hi) - Math.log(A.lo)) : (Math.max(A.lo - 1e9, v) - A.lo) / (A.hi - A.lo), clip = v => Math.max(0, Math.min(1, at(v)));
  const V = v => lying ? x0 + clip(v) * (x1 - x0) : y1 - clip(v) * (y1 - y0), mid = i => x0 + slot * (i + .5), zero = V(log ? A.lo : Math.max(A.lo, Math.min(A.hi, 0)));
  if (!(y1 > y0 + 4) || !(x1 > x0 + 4)) return back + T(W / 2, H / 2, "Make the chart larger", { c: FAINT });

  for (const v of ticks) { if (s.grid !== false) m += lying ? L(V(v), y0, V(v), y1, GRID) : L(x0, V(v), x1, V(v), GRID); m += lying ? T(V(v), y1 + fs * 1.3, tick(v), { c: FAINT }) : T(x0 - fs * .5, V(v) + fs * .35, tick(v), { a: "end", c: FAINT }); }
  let XA = null, xAt = null;
  if (numeric || hist) { const lo = hist ? hist.a.lo : Math.min(...X), hi = hist ? hist.a.hi : Math.max(...X), a = steps(lo, hi, Math.max(2, Math.min(8, Math.floor((x1 - x0) / (fs * 5))))); XA = hist || numeric && kind !== "scatter" ? { lo, hi: hi > lo ? hi : lo + 1, st: a.st } : a; xAt = v => x0 + (v - XA.lo) / (XA.hi - XA.lo) * (x1 - x0);
    const d = Math.max(0, Math.min(6, -Math.floor(Math.log10(a.st) + 1e-9) + (Math.abs(a.st / 10 ** Math.floor(Math.log10(a.st) + 1e-9) - 2.5) < .01 ? 1 : 0))); for (let v = Math.ceil(XA.lo / a.st - 1e-9) * a.st; v <= XA.hi + a.st * 1e-6; v += a.st) m += L(xAt(v), y1, xAt(v), y1 + fs * .3, AXIS) + T(xAt(v), y1 + fs * 1.45, show(Math.abs(v) < a.st * 1e-9 ? 0 : v, "plain", d), { c: FAINT }); }
  else if (lying) labels.forEach((l, i) => { m += T(x0 - fs * .6, y0 + (y1 - y0) / labels.length * (i + .5) + fs * .35, cut(l, x0 - yT - fs * 1.2), { a: "end" }); });
  else cats.forEach((c, i) => { const y = y1 + fs * 1.45; if (slant) m += T(mid(i) + fs * .3, y1 + fs * 1.1, cut(c, fs * 13), { a: "end", r: -35 }); else (lines > 1 ? wrap(c, slot - fs * .4) : [c]).forEach((t, k) => { m += T(mid(i), y + k * fs * 1.15, t); }); });

  /* the numbers */
  const cap = fs * .32, err = (x, a, b, c, flat) => flat ? L(a, x, b, x, c, 1.4) + L(a, x - cap, a, x + cap, c, 1.4) + L(b, x - cap, b, x + cap, c, 1.4) : L(x, a, x, b, c, 1.4) + L(x - cap, a, x + cap, a, c, 1.4) + L(x - cap, b, x + cap, b, c, 1.4);
  const peak = Array(n).fill(y1), up = (i, y) => { peak[i] = Math.min(peak[i], y); };
  if (hist) { hist.c.forEach((c, i) => { const a = xAt(hist.a.lo + i * hist.a.st), b = xAt(hist.a.lo + (i + 1) * hist.a.st); m += `<rect x="${f1(a + .5)}" y="${f1(V(c))}" width="${f1(Math.max(1, b - a - 1))}" height="${f1(Math.max(0, y1 - V(c)))}" fill="${col(0)}"/>`; if (s.dataLabels && c) m += T((a + b) / 2, V(c) - fs * .35, String(c), { z: fs * .9 }); });
    if (s.curve) { const d = density(hist.v), k = hist.v.length * hist.a.st; m += `<path d="M${d.map(p => f1(xAt(p[0])) + "," + f1(V(p[1] * k))).join("L")}" fill="none" stroke="${mix(col(1), "#000000", .1)}" stroke-width="2"/>`; } }
  else if (sideways) { const bw = Math.min(slot * .62, fs * 7), dens = kind === "violin" ? G.map(g => density(g.v)) : null, most = dens ? Math.max(...dens.flat().map(p => p[1])) : 1;
    G.forEach((g, i) => { const x = mid(i), c = col(s.oneColour ? 0 : i), b = boxOf(g.v); up(i, V(Math.max(...g.v)));
      if (dens) { const own = s.same ? Math.max(...dens[i].map(p => p[1])) : most, P = dens[i].map(p => [p[1] / own * bw / 2, V(p[0])]); m += `<path d="M${P.map(p => f1(x + p[0]) + "," + f1(p[1])).join("L")}L${[...P].reverse().map(p => f1(x - p[0]) + "," + f1(p[1])).join("L")}Z" fill="${c}" fill-opacity=".28" stroke="${c}" stroke-width="1.4"/>`; }
      if (s.points) g.v.forEach((v, k) => { m += `<circle cx="${f1(x + shift(k + i * 97) * bw * (dens ? .34 : .6))}" cy="${f1(V(v))}" r="${f1(fs * .17)}" fill="${c}" fill-opacity=".55"/>`; });
      if (dens) m += L(x, V(b.lo), x, V(b.hi), mix(c, "#000000", .35), 1.2) + `<rect x="${f1(x - bw * .055)}" y="${f1(V(b.q3))}" width="${f1(bw * .11)}" height="${f1(Math.max(1, V(b.q1) - V(b.q3)))}" fill="${mix(c, "#000000", .35)}"/><circle cx="${f1(x)}" cy="${f1(V(b.med))}" r="${f1(fs * .24)}" fill="#fff" stroke="${mix(c, "#000000", .35)}" stroke-width="1.2"/>`;
      else m += err(x, V(b.lo), V(b.q1), c) + err(x, V(b.hi), V(b.q3), c) + `<rect x="${f1(x - bw / 2)}" y="${f1(V(b.q3))}" width="${f1(bw)}" height="${f1(Math.max(1, V(b.q1) - V(b.q3)))}" fill="${mix("#FFFFFF", c, s.points ? .12 : .28)}" fill-opacity="${s.points ? .55 : 1}" stroke="${c}" stroke-width="1.5"/>` + L(x - bw / 2, V(b.med), x + bw / 2, V(b.med), mix(c, "#000000", .25), 2.4) + (s.points ? "" : b.out.map(o => `<circle cx="${f1(x)}" cy="${f1(V(o))}" r="${f1(fs * .22)}" fill="none" stroke="${c}" stroke-width="1.3"/>`).join(""));
      if (s.dataLabels) m += T(x + bw / 2 + fs * .3, V(b.med) + fs * .3, num(b.med), { a: "start", z: fs * .9 }); }); }
  else if (kind === "bar" || lying) { const step = lying ? (y1 - y0) / labels.length : slot, gw = step * .72, bw = Math.min(gw / list.length, fs * 6), all = bw * list.length;
    list.forEach((o, k) => o.v.forEach((v, i) => { if (!ok(v)) return; const c = s.oneColour === false && list.length === 1 ? col(i) : col(k), p = (lying ? y0 + step * (i + .5) : mid(i)) - all / 2 + k * bw, a = Math.min(V(v), zero), b = Math.max(V(v), zero), gap = list.length > 1 ? Math.min(2, bw * .12) : 0, w = Math.max(1, bw - gap), e = o.e?.[i] || 0, x = p + w / 2;
      m += lying ? `<rect x="${f1(a)}" y="${f1(p)}" width="${f1(Math.max(.5, b - a))}" height="${f1(w)}" fill="${c}"/>` : `<rect x="${f1(p)}" y="${f1(a)}" width="${f1(w)}" height="${f1(Math.max(.5, b - a))}" fill="${c}"/>`;
      if (s.points && o.raw) o.raw[i].forEach((q, j) => { const d = shift(j + i * 31) * w * .5; m += `<circle cx="${f1(lying ? V(q) : x + d)}" cy="${f1(lying ? x + d : V(q))}" r="${f1(fs * .18)}" fill="#fff" stroke="${INK}" stroke-width=".9"/>`; });
      if (e) m += err(x, V(v - e), V(v + e), mix(c, "#000000", .55), lying); const edge = V(v >= 0 ? v + e : v - e); if (!lying) up(i, Math.min(edge, zero));
      if (s.dataLabels) m += lying ? T(edge + (v >= 0 ? fs * .35 : -fs * .35), x + fs * .33, num(v), { a: v >= 0 ? "start" : "end", z: fs * .9 }) : T(x, v >= 0 ? edge - fs * .35 : edge + fs, num(v), { z: Math.min(fs * .9, Math.max(fs * .6, w / Math.max(.1, wide(num(v), 1)))) }); if (s.dataLabels && !lying && v >= 0) up(i, edge - fs * 1.2); })); }
  else if (kind === "stacked") { const bw = Math.min(slot * .66, fs * 7); labels.forEach((_, i) => { let p = 0, q = 0; const sum = list.reduce((a, o) => a + Math.abs(ok(o.v[i]) ? o.v[i] : 0), 0) || 1; list.forEach((o, k) => { let v = o.v[i]; if (!ok(v) || !v) return; const raw = v; if (s.pct) v = Math.abs(v) / sum * 100; const a = v > 0 ? p : q, b = a + v; v > 0 ? p = b : q = b; const ya = V(Math.max(a, b)), h = Math.abs(V(a) - V(b)), t = s.pct ? Math.round(v) + "%" : num(raw); m += `<rect x="${f1(mid(i) - bw / 2)}" y="${f1(ya)}" width="${f1(bw)}" height="${f1(Math.max(.5, h))}" fill="${col(k)}" stroke="#fff" stroke-width=".8"/>`; if (s.dataLabels && h > fs * 1.2 && wide(t, fs * .9) < bw - 2) m += T(mid(i), ya + h / 2 + fs * .32, t, { z: fs * .9, c: on(col(k)) }); }); up(i, V(p)); if (s.dataLabels && !s.pct && p) m += T(mid(i), V(p) - fs * .35, num(p), { z: fs * .9, b: 600 }); }); }
  else if (kind === "dot") { const g = Math.min(slot * .6, list.length * fs * 1.6); list.forEach((o, k) => o.v.forEach((v, i) => { if (!ok(v)) return; const x = mid(i) + (list.length > 1 ? (k / (list.length - 1) - .5) * g : 0), e = o.e?.[i] || 0; if (o.raw && s.points) o.raw[i].forEach((q, j) => { m += `<circle cx="${f1(x + shift(j + i * 31) * fs)}" cy="${f1(V(q))}" r="${f1(fs * .17)}" fill="${col(k)}" fill-opacity=".4"/>`; }); if (e) m += err(x, V(v - e), V(v + e), col(k)); m += mark(s.marks === false ? 0 : k, x, V(v), fs * .4, col(k)); up(i, V(v + e)); if (s.dataLabels) m += T(x + fs * .6, V(v) + fs * .3, num(v), { a: "start", z: fs * .9 }); })); }
  else { const id = "ch" + s.id, px = i => numeric ? xAt(X[i]) : mid(i); m += `<clipPath id="${id}"><rect x="${f1(x0 - 1)}" y="${f1(y0 - 1)}" width="${f1(x1 - x0 + 2)}" height="${f1(y1 - y0 + 2)}"/></clipPath>`; const ends = [];
    list.forEach((o, k) => { const c = col(k), runs = []; let run = null; const order = o.v.map((_, i) => i); if (numeric && kind !== "scatter") order.sort((a, b) => X[a] - X[b]); for (const i of order) { if (ok(o.v[i])) { if (!run) runs.push(run = []); run.push([px(i), V(o.v[i]), i]); } else if (!s.join) run = null; }
      if (kind === "scatter") { runs.flat().forEach(p => { const e = o.e?.[p[2]]; if (e) m += err(p[0], V(o.v[p[2]] - e), V(o.v[p[2]] + e), c); m += mark(s.marks === false ? 0 : k, p[0], p[1], fs * .32, c).replace("<", '<g fill-opacity=".82"><') + "</g>"; }); }
      else for (const P of runs) { const d = P.map(p => f1(p[0]) + "," + f1(p[1])).join("L");
        if (o.e && s.band !== false) m += `<path clip-path="url(#${id})" d="M${P.map(p => f1(p[0]) + "," + f1(V(o.v[p[2]] + o.e[p[2]]))).join("L")}L${[...P].reverse().map(p => f1(p[0]) + "," + f1(V(o.v[p[2]] - o.e[p[2]]))).join("L")}Z" fill="${c}" fill-opacity=".18"/>`;
        else if (o.e) P.forEach(p => { const e = o.e[p[2]]; if (e) m += err(p[0], V(o.v[p[2]] - e), V(o.v[p[2]] + e), c); });
        if (kind === "area" && P.length > 1) m += `<path d="M${d}L${f1(P[P.length - 1][0])},${f1(zero)}L${f1(P[0][0])},${f1(zero)}Z" fill="${c}" fill-opacity=".16"/>`;
        m += `<path d="M${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${s.marks === false || !DASH[k % 4] ? "" : ` stroke-dasharray="${DASH[k % 4]}"`}/>`; if (s.marks !== false && P.length <= 24 || P.length === 1) m += P.map(p => mark(k, p[0], p[1], fs * .27, c)).join(""); }
      if (s.dataLabels) runs.flat().forEach(p => { m += T(p[0], p[1] - fs * .7, num(o.v[p[2]]), { z: fs * .9 }); }); runs.flat().forEach(p => { if (!numeric) up(p[2], p[1]); });
      const g = s.trend ? fit(o.v, X || o.v.map((_, i) => i)) : null; if (g) { const a = numeric ? XA.lo : 0, b = numeric ? XA.hi : o.v.length - 1, yl = v => y1 - at(v) * (y1 - y0); m += `<g clip-path="url(#${id})">` + L(numeric ? xAt(a) : mid(a), yl(g.b + g.m * a), numeric ? xAt(b) : mid(b), yl(g.b + g.m * b), mix(c, "#000000", .15), 1.5, "5 4") + "</g>"; }
      const last = runs.length && runs[runs.length - 1].slice(-1)[0]; if (last) ends.push({ x: last[0], y: last[1], k }); });
    if (s.diag && numeric) m += L(xAt(XA.lo), V(XA.lo), xAt(XA.hi), V(XA.hi), AXIS, 1.2, "4 4");
    if (place === "ends") { ends.sort((a, b) => a.y - b.y); let y = -1e9; for (const e of ends) { y = Math.max(e.y, y + fs * 1.25); m += T(e.x + fs * .7, y + fs * .35, cut(say(e.k), W - e.x - fs, fs, 600), { a: "start", b: 600, c: mix(col(e.k), "#000000", light(col(e.k)) > .3 ? .35 : 0) }); } } }

  /* the axis, a line of reference, brackets of significance */
  m += lying ? L(zero, y0, zero, y1, AXIS) : L(x0, y1, x1, y1, AXIS) + (A.lo < 0 && !log ? L(x0, V(0), x1, V(0), AXIS) : "");
  if (ok(parseFloat(s.ref))) { const v = V(num0(s.ref)); m += lying ? L(v, y0, v, y1, SOFT, 1.3, "5 4") : L(x0, v, x1, v, SOFT, 1.3, "5 4"); if (s.refText) m += lying ? T(v + fs * .3, y0 + fs * .6, s.refText, { a: "start", z: fs * .9 }) : T(x1 - 2, v - fs * .4, s.refText, { a: "end", z: fs * .9 }); }
  if (room) { const put = []; sig.map(q => ({ ...q, i: cats.indexOf(q.a), j: cats.indexOf(q.b) })).filter(q => q.i >= 0 && q.j >= 0 && q.i !== q.j).sort((a, b) => Math.abs(a.i - a.j) - Math.abs(b.i - b.j)).forEach(q => { const i = Math.min(q.i, q.j), j = Math.max(q.i, q.j); let y = Math.min(...peak.slice(i, j + 1)) - fs * 1; for (const o of put) if (o.i < j + .1 && o.j > i - .1 && Math.abs(o.y - y) < fs * 1.6 || o.i <= j && o.j >= i && y > o.y - fs * 1.6) y = o.y - fs * 1.7; put.push({ i, j, y }); const g = fs * .35; m += `<path d="M${f1(mid(i) + 2)},${f1(y + g)}V${f1(y)}H${f1(mid(j) - 2)}V${f1(y + g)}" fill="none" stroke="${SOFT}" stroke-width="1.1"/>` + T((mid(i) + mid(j)) / 2, y - (/^\*+$/.test(q.t) ? -fs * .15 : fs * .3), q.t, { b: 600, c: INK }); }); }
  if (s.xTitle) m += T((x0 + x1) / 2, H - fs * .6, s.xTitle, { b: 600 });
  if (s.yTitle) m += T(fs * 1.1, (y0 + y1) / 2, s.yTitle, { b: 600, r: -90 });
  return m;
}
root.FCChart = { draw, series, groups, steps, show, density, PALETTES, KINDS, HAS_AXES, HAS_ERROR, t95, mix, light, on };
})(typeof window !== "undefined" ? window : globalThis);

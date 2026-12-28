/* ============================================================
 * flowcraft-page.js — a page that Papershelf built again from a photo
 *
 * Words stay words, formulas become equations, a table gets its cells, a
 * figure is one drawing with its letters. What was written by hand is there
 * too, hidden, so nothing is lost. See docs/TOGETHER.md, "A page".
 * ============================================================ */
/* global makeShape, TEX, FCVector */
const FONT = { newsreader: ["Newsreader", 1], "newsreader-display": ["Newsreader Display", 1], tinos: ["Tinos", 1], caladea: ["Caladea", 1], "eb-garamond": ["EB Garamond", 1], gelasio: ["Gelasio", 1], "playfair-display": ["Playfair Display", 1], "source-sans-3": ["Source Sans 3", 0], arimo: ["Arimo", 0], carlito: ["Carlito", 0], montserrat: ["Montserrat", 0], caveat: ["Caveat", 0] };
const num = v => Number.isFinite(+v) ? +v : 0, HEX = /^#[0-9a-f]{6}$/i, hex = (c, d) => HEX.test(c) ? c : d, few = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;
export const by = i => i.layer !== "notes" ? "" : i.by || (i.type === "mark" ? "mark" : i.t ? "hand" : "line");
const pieces = l => (l.runs || []).flatMap(r => r.f != null ? [r] : String(r.t ?? "").split(/\s+/).filter(Boolean).map(t => ({ ...r, t })));

/** A line of a text, cut at its formulas: [{ words: [{t,b,i,u}], x, w } | { f, x, w, h, d }] in points. Without printed places the pieces share the width of the line. */
export function split(i, l) {
  const P = pieces(l), at = Array.isArray(l.at) && l.at.length === P.length ? l.at : null, out = [], long = r => r.f != null ? Math.max(1, String(r.f).replace(/\\[a-z]+|[{}_^]/gi, "x").length * .6) : r.t.length + 1, all = P.reduce((a, r) => a + long(r), 0) || 1; let run = 0;
  P.forEach((r, n) => {
    const x = at ? num(at[n][0]) : num(l.x) + run / all * num(l.w), X = at ? num(at[n][2] ?? at[n + 1]?.[0] ?? num(l.x) + num(l.w)) : num(l.x) + (run + long(r)) / all * num(l.w); run += long(r);
    if (r.f != null) out.push({ f: String(r.f), x, w: r.w || X - x, h: r.h, d: r.d, print: r.as === "print" }); else { const p = out[out.length - 1]; if (p?.words) { p.words.push(r); p.w = X - p.x; } else out.push({ words: [r], x, w: X - x }); }
  });
  return out;
}
/* words with their styles as one string and its ranges */
function said(W) { let t = ""; const R = []; W.forEach((r, n) => { const same = n && !!W[n - 1].b === !!r.b && !!W[n - 1].i === !!r.i && !!W[n - 1].u === !!r.u, a = t.length; if (n) t += " "; const from = same ? a : t.length; t += r.t; if (r.b || r.i || r.u) { const p = R[R.length - 1]; if (same && p && p[1] === a) p[1] = t.length; else R.push([from, t.length, r]); } }); return [t, R]; }

/** The lines of a text without formulas, as paragraphs: a line that begins elsewhere begins a new one, except for a first line that is set in a little. */
export function blocks(i) {
  const L = i.lines.map(l => ({ l, W: pieces(l) })).filter(q => q.W.length), out = [], s = num(i.size) || 11; if (!L.length) return out;
  if (i.align === "center") return [{ L, x: Math.min(...L.map(q => num(q.l.x))), align: "center" }];
  L.forEach((q, n) => { const p = out[out.length - 1], x = num(q.l.x); q.pad = 0; if (p && Math.abs(x - p.x) < .6 * s) p.L.push(q); else if (p && p.L.length === 1 && p.L[0].l.x > x && p.L[0].l.x - x < 3.2 * s && !p.L[0].pad) { p.L[0].pad = p.L[0].l.x - x; p.x = x; p.L.push(q); } else out.push({ L: [q], x, align: "left" }); void n; });
  return out;
}
/** Can this table be a table of FlowCraft (equal rows, one line in a cell, no joined cells, no formulas)? Then its rows. */
export function grid(t, texts) {
  const nr = t.ys.length - 1, nc = t.xs.length - 1; if (t.tints?.some(Boolean)) return null; if (nr < 2 || nc < 2 || t.cells.length !== nr * nc || t.cells.some(c => c[2] - c[0] !== 1 || c[3] - c[1] !== 1)) return null;
  const hs = t.ys.slice(1).map((y, n) => y - t.ys[n]), mid = t.h / nr; if (hs.some(h => Math.abs(h - mid) > .15 * mid)) return null; const data = Array.from({ length: nr }, () => Array(nc).fill("")), bold = Array.from({ length: nr }, () => Array(nc).fill(null));
  for (const i of texts) { const c = t.cells[i.cell]; if (!c || i.lines.length !== 1 || data[c[0]][c[1]] || i.lines[0].runs.some(r => r.f != null)) return null; const v = i.lines[0].runs.map(r => r.t).join("").trim(); if (/^[=@]/.test(v)) return null; data[c[0]][c[1]] = v; bold[c[0]][c[1]] = i.lines[0].runs.every(r => r.b || !r.t.trim()); }
  const head = bold[0].every(b => b !== false) && bold[0].some(Boolean); if (!texts.length || bold.some((r, n) => (n || !head) && r.some(Boolean))) return null;      // bold words elsewhere would be lost
  return { data, head, colW: t.xs.slice(1).map((x, n) => few(x - t.xs[n])) };
}

const round = i => { const [a, b, c, d] = (i.r || [0, 0, 0, 0]).map(v => Math.min(num(v), i.w / 2, i.h / 2)), { x, y, w, h: t } = i; return `M${x + a} ${y}H${x + w - b}${b ? `A${b} ${b} 0 0 1 ${x + w} ${y + b}` : ""}V${y + t - c}${c ? `A${c} ${c} 0 0 1 ${x + w - c} ${y + t}` : ""}H${x + d}${d ? `A${d} ${d} 0 0 1 ${x} ${y + t - d}` : ""}V${y + a}${a ? `A${a} ${a} 0 0 1 ${x + a} ${y}` : ""}Z`; };

/** Everything on the page as shapes, the lowest first. place(scene) turns one scene into shapes, fit(scene) finds the fonts. */
export async function build(m, show, { K, place, fit, group }) {
  const out = [], G = new Map(), missing = new Set(), count = { words: 0, formulas: 0, tables: 0, printed: 0, hidden: 0 }, own = g => { if (g == null) return null; if (!G.has(g)) G.set(g, group()); return G.get(g); };
  const add = (list, g, name, off) => { for (const s of list) { if (g) s.grp = g; if (name) s.name = name; if (off) { s.hidden = true; count.hidden++; } out.push(s); } };
  const path = (d, o) => { let P; try { P = FCVector.parseD(d); } catch { return []; } return P.length ? place({ w: m.w, h: m.h, items: [{ kind: "path", paths: P, fill: "none", stroke: null, width: 0, opacity: 1, cap: "round", join: "round", miter: 4, ...o }] }) : []; };
  const para = async (i, o) => { const [n, serif] = FONT[i.font] || ["Tinos", 1], first = o.lines[0].W, F = r => ({ n, w: r.b ? 700 : 400, i: !!r.i, serif: !!serif }), base = { b: o.lines.every(q => q.W.every(r => r.b)), i: o.lines.every(q => q.W.every(r => r.i)) }; let text = ""; const runs = [], widths = [];
    o.lines.forEach((q, k) => { const [t, R] = said(q.W), pad = "\u00a0".repeat(Math.max(0, Math.round((q.pad || 0) / (.25 * i.size)))), from = (text += (k ? "\n" : "") + pad).length, st = R.map(([a, b, r]) => [a, b, { F: F(r), ...(r.u ? { u: 1 } : {}) }]); text += t; for (const [a, b, s] of st) runs.push([a + from, b + from, s]); widths.push([t, q.w, st]); });
    // what stands between the marked words follows the look of the whole
    const S = { w: m.w, h: m.h, items: [{ kind: "text", para: true, text, runs: fill(runs, text.length, { F: F(base) }), x: o.x, y: o.y, ang: 0, w: Math.max(...o.lines.map(q => q.w + (q.pad || 0))), n: o.lines.length, lead: o.lead || i.size * 1.25, widths: widths.map(([t, w, r]) => [t, w, fill(r, t.length, { F: F(base) })]), size: i.size, F: F(base), color: hex(i.colour, "#161616"), opacity: 1, align: /[\u0590-\u08ff]/.test(text) && o.align === "left" ? "right" : o.align, flow: false }] };
    for (const f of await fit(S)) missing.add(f); void first; count.words += text.split(/\s+/).length; return place(S); };
  const equation = (q, i, y) => {
    const S = i.size * K, r = q.print ? { err: 1 } : TEX.render(q.f, S, "#000"); if (r.err || r.odd) { count.printed++; return q.d ? path(q.d, { fill: hex(i.colour, "#161616") }).map(s => { s.x += q.x * K; s.y += (y - num(q.h?.[0])) * K; s.name = "Formula, as printed"; return s; }) : []; }
    if (/\\(sum|prod|lim)(?![a-z])/.test(q.f) && q.h && r.h * q.w * K / r.w > 1.35 * K * (num(q.h[0]) + num(q.h[1]))) { const side = q.f.replace(/\\(sum|prod|lim)(?![a-z])(?!\s*\\(no)?limits)/g, "\\$1\\nolimits"), v = TEX.render(side, S, "#000"); if (!v.err) { return equation({ ...q, f: side, h: null }, i, y); } }
    const z = r.w < 1.4 * S ? usual : Math.max(.78, Math.min(1.12, q.w * K / r.w)), s = makeShape({ t: "equation", latex: q.f, w: 10, h: 10, fontSize: few(S * z) }, 0, 0), t = TEX.render(q.f, s.fontSize, "#000"); s.w = few(t.w); s.h = few(t.h); s.x = few(q.x * K + Math.max(0, (q.w * K - t.w) / 2)); s.y = few(y * K - t.a); s.tColor = hex(i.colour, "#161616"); s.name = "Formula"; count.formulas++; return [s];
  };
  // how large the formulas of this page are beside its words; a single letter is too narrow to tell
  const sizes = m.items.filter(i => i?.type === "text").flatMap(i => (i.lines || []).flatMap(l => (l.runs || []).filter(r => r.f != null && r.w).map(r => [TEX.render(String(r.f), num(i.size) * K, "#000"), r.w * K, num(i.size) * K]))).filter(([r, , s]) => !r.err && r.w > 1.4 * s).map(([r, w]) => w / r.w).sort((a, b) => a - b), usual = sizes.length ? Math.max(.78, Math.min(1.12, sizes[sizes.length >> 1])) : 1;
  const T = m.items.filter(i => i && typeof i === "object"), done = new Set(), rank = i => i.type === "text" ? 2 : i.back ? 0 : 1;
  for (const i of [...T].sort((a, b) => rank(a) - rank(b))) {
    if (done.has(i)) continue; const k = by(i), off = !!k && show[k] === false, g = own(i.g), name = k === "hand" ? "Handwriting" : k === "mark" ? "Highlight" : k === "line" ? i.g != null ? "Faint lines" : "Underline" : null;
    if (i.type === "rect" || i.type === "mark") add(path(round(i), { fill: i.fill && i.fill !== "none" ? hex(i.fill, "#ffffff") : "none", stroke: i.stroke && i.type === "rect" ? hex(i.stroke, "#161616") : null, width: i.stroke ? num(i.sw) || 1 : 0 }), g, name || "Box", off);
    else if (i.type === "line") add(path(`M${num(i.x0)} ${num(i.y0)}L${num(i.x1)} ${num(i.y1)}`, { stroke: hex(i.stroke, "#161616"), width: num(i.sw) || 1, cap: i.dots ? "round" : "butt" }).map(s => i.dots ? Object.assign(s, { dash: "dotted" }) : s), g, name || (i.dots ? "Line to write on" : "Line"), off);
    else if (i.type === "image" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(i.src || "")) add(place({ w: m.w, h: m.h, items: [{ kind: "image", m: [1, 0, 0, 1, 0, 0], x: i.x, y: i.y, w: i.w, h: i.h, href: i.src, opacity: 1 }] }), g, "Picture", off);
    else if (i.type === "path" && i.d) { const l = path(i.d, { fill: hex(i.fill, "#161616") }); for (const s of l) { s.x += num(i.dx) * K; s.y += num(i.dy) * K; } add(l, g, name || (i.kind === "figure" ? "Figure" : "Drawing"), off); }
    else if (i.type === "table" && Array.isArray(i.xs)) {
      const texts = T.filter(q => q.type === "text" && q.g === i.g && q.cell != null), sheet = i.g != null && grid(i, texts), line = { stroke: hex(i.stroke, "#161616"), width: num(i.sw) || 1 };
      if (sheet) { const [n, serif] = FONT[texts[0].font] || ["Tinos", 1], s = makeShape({ t: "table", data: sheet.data, headerRow: sheet.head, colW: sheet.colW.map(w => few(w * K)) }, 0, 0), S = { items: [{ para: true, F: { n, w: 400, i: false, serif: !!serif }, runs: [], text: "", widths: [], size: texts[0].size, color: "#161616" }] }; for (const f of await fit(S)) missing.add(f);
        Object.assign(s, { x: few(i.x * K), y: few(i.y * K), w: few(i.w * K), h: few(i.h * K), stripe: false, headerFill: "#FFFFFF", stroke: line.stroke, strokeW: few(line.width * K * .75), fontSize: few(Math.min(texts[0].size, i.h / sheet.data.length * .62) * K), font: S.items[0].fit.font, tColor: hex(texts[0].colour, "#161616"), name: "Table" }); out.push(s); texts.forEach(q => done.add(q)); }
      else for (const [n, [r0, c0, r1, c1]] of i.cells.entries()) add(path(round({ x: i.x + i.xs[c0], y: i.y + i.ys[r0], w: i.xs[c1] - i.xs[c0], h: i.ys[r1] - i.ys[r0] }), { ...line, join: "miter", fill: hex(i.tints?.[n], "none") }), g, "Cell", off);
      count.tables++;
    } else if (i.type === "text" && Array.isArray(i.lines)) {
      if (!i.lines.some(l => (l.runs || []).some(r => r.f != null))) { for (const b of blocks(i)) add(await para(i, { x: b.x, y: num(b.L[0].l.y), lead: b.L.length > 1 ? (num(b.L[b.L.length - 1].l.y) - num(b.L[0].l.y)) / (b.L.length - 1) : i.lead, align: b.align, lines: b.L.map(q => ({ W: q.W, w: num(q.l.w), pad: q.pad })) }), g, null, off); continue; }
      for (const l of i.lines) { const P = split(i, l), id = g || (P.length > 1 ? group() : null); for (const q of P) { if (q.f != null) add(equation(q, i, num(l.y)), id, null, off); else add(await para(i, { x: q.x, y: num(l.y), align: "left", lines: [{ W: q.words, w: q.w }] }), id, null, off); } }
    }
  }
  return { shapes: out, missing: [...missing], count };
}
/* the ranges with the gaps between them given the look of the whole */
function fill(R, n, base) { const o = []; let p = 0; for (const [a, b, s] of R) { if (a > p) o.push([p, a, base]); o.push([a, b, s]); p = b; } if (p < n) o.push([p, n, base]); return o; }

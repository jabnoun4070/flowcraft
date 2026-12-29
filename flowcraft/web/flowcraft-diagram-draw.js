/* What flowcraft-diagram-read.js found, as shapes and arrows of Pro: places, colours, dashes and heads as in the picture, one font, whole boxes with their words in them, and arrows that hold on to the boxes.
 *   exact(R) → { shapes, conns, w, h }          for preview and place of flowcraft-figure-draw.js */
/* global state, makeShape, measureCtx */
const { min, max, abs, round, hypot } = Math, FONT = "Arial, sans-serif", middle = L => { const s = [...L].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; }, wide = (t, s) => { measureCtx.font = `400 ${s}px ${FONT}`; return measureCtx.measureText(t).width; };
const TYPE = { rect: "rect", round: "rounded", ellipse: "ellipse", diamond: "diamond" };

export function exact(R) {
  const all = [...R.nodes.flatMap(n => n.lines), ...R.words], of = l => l.w / max(1, wide(l.text, 100)) * 100, usual = middle(all.filter(l => l.text.length > 4).map(of)) || middle(all.map(of)) || R.line * .72 || 16, K = min(2, max(.3, 14 / usual)), size = l => { const s = of(l); return l.text.length < 4 || abs(s - usual) < .22 * usual ? usual : min(4 * usual, max(.5 * usual, s)); };       // one size for all, unless a line is clearly larger or smaller
  const shapes = [], conns = [], at = new Map(), f = v => +(v * K).toFixed(2); const put = (t, x, y, w, h, q) => { const s = makeShape({ t, w: max(1, w), h: max(1, h), text: "" }, 0, 0); Object.assign(s, { x, y, w, h, stroke: "none", strokeW: 1, dash: "solid", radius: 0, font: FONT, bold: false }, q); shapes.push(s); return s; };
  const tied = new Set(R.links.flatMap(l => [l.a, l.b])), inside = (a, b) => a !== b && a.x > b.x - 3 && a.y > b.y - 3 && a.x + a.w < b.x + b.w + 3 && a.y + a.h < b.y + b.h + 3; let g = 0; const grp = new Map(), wordGrp = new Map();
  for (const n of [...R.nodes].reverse()) if (n.sheet) { const kids = R.nodes.filter(q => inside(q, n)); if (kids.length && !kids.some(q => tied.has(q.id))) { const id = "pic" + ++g; for (const q of [n, ...kids]) grp.set(q.id, id); wordGrp.set(n.id, id); } }          // a legend, or a small picture in a frame, moves in one piece
  for (const n of R.nodes) {
    const sw = f(n.sw), rows = []; for (const l of n.lines) { const r = rows[rows.length - 1]; if (r && abs(r.y + r.h / 2 - l.y - l.h / 2) < .5 * min(r.h, l.h)) { r.text += " " + l.text; r.w = l.x + l.w - r.x; } else rows.push({ ...l }); }
    let fs = rows.length ? min(...rows.map(size)) * K : 14; const room = n.w * K - 17, widest = max(0, ...rows.map(r => wide(r.text, fs))); if (widest > room && room > 20) fs *= room / widest * .985; const gap = rows.length > 1 ? middle(rows.slice(1).map((r, i) => r.y + r.h / 2 - rows[i].y - rows[i].h / 2)) * K / fs : 0;
    const left = rows.length > 1 && middle(rows.map(r => abs(r.x - rows[0].x))) < 3 && middle(rows.map(r => abs(r.x + r.w / 2 - n.x - n.w / 2))) > 4; const s = put(TYPE[n.shape] || "rect", f(n.x) + sw / 2, f(n.y) + sw / 2, f(n.w) - sw, f(n.h) - sw, { fill: n.fill, stroke: n.stroke || "none", strokeW: n.stroke ? max(.8, +sw.toFixed(2)) : 1, dash: n.dash, radius: f(n.r), text: rows.map(r => r.text).join("\n"), fontSize: +fs.toFixed(1), tColor: rows[0]?.c || "#171A21", tAlign: left ? "left" : "center" });
    if (gap > .9 && gap < 2.4) s.lineH = +gap.toFixed(2); if (grp.has(n.id)) s.grp = grp.get(n.id); at.set(n.id, s);
  }
  for (const l of R.words) { const fs = size(l) * K, w = wide(l.text, fs) + 20, h = fs * 1.4, s = put("text", f(l.x + l.w / 2) - w / 2, f(l.y + l.h / 2) - h / 2, w, h, { fill: "none", text: l.text, fontSize: +fs.toFixed(1), tColor: l.c, tAlign: "center" }); if (l.in && wordGrp.has(l.in)) s.grp = wordGrp.get(l.in); }
  /* an arrow holds on to the side of its box that it touches, at the place where it touches it */
  const end = (id, [x, y]) => { const s = at.get(id); x *= K; y *= K; if (!s) return { x, y }; const D = { n: hypot(y - s.y, max(0, s.x - x, x - s.x - s.w)), s: hypot(y - s.y - s.h, max(0, s.x - x, x - s.x - s.w)), w: hypot(x - s.x, max(0, s.y - y, y - s.y - s.h)), e: hypot(x - s.x - s.w, max(0, s.y - y, y - s.y - s.h)) }, side = Object.keys(D).sort((a, b) => D[a] - D[b])[0], t = side === "n" || side === "s" ? (x - s.x) / s.w : (y - s.y) / s.h; return { shapeId: s.id, side, t: +min(.99, max(.01, t)).toFixed(4) }; };
  for (const l of R.links) { const P = l.pts, c = { id: state.nextId++, from: end(l.a, P[0]), to: end(l.b, P[P.length - 1]), style: "straight", stroke: l.c, strokeW: max(1.1, +(l.sw * K).toFixed(2)), dash: l.dash, startArrow: l.tail || "none", endArrow: l.head || "none", label: "", autoSide: false }; const W = P.slice(1, -1).map(p => [f(p[0]), f(p[1])]); if (W.length) c.wps = W; conns.push(c); }
  return { shapes, conns, w: f(R.w), h: f(R.h) };
}
/* the same as a figure in words, so that it can be laid out anew or changed as text */
export function figureOf(R) {
  const f = { kind: "flow", title: "", dir: null, nodes: [], links: [], groups: [], notes: [], spots: true, exact: R }, T = { round: "round", ellipse: "circle", diamond: "question" }; for (const n of R.nodes) { const t = n.lines.map(l => l.text).join("\n"); if (n.sheet || !t && !R.links.some(l => l.a === n.id || l.b === n.id)) continue; f.nodes.push({ id: n.id, text: t || "…", at: { x: n.x, y: n.y, w: n.w, h: n.h }, ...(T[n.shape] ? { shape: T[n.shape] } : {}) }); }
  const has = new Set(f.nodes.map(n => n.id)); for (const l of R.links) if (has.has(l.a) && has.has(l.b)) f.links.push({ a: l.a, b: l.b, text: "", line: l.dash === "solid" ? "" : "dashed", head: l.head === "none" ? "none" : "arrow", tail: l.tail === "none" ? "" : "arrow", path: l.pts }); return f;
}

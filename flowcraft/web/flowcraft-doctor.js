/* ============================================================
 * flowcraft-doctor.js — looks at a drawing the way a careful reader does.
 *
 * examine(d) → [{ kind, bad, title, note, ids, conn, fix }]
 *   d.shapes, d.conns   the objects of the page; a repair changes them
 *   d.texts             what is written: { id | conn, x, y, w, h, px, color, text } in the units of the drawing
 *   d.box(s)            the box of a shape on the page, turned or not
 *   d.page              { x, y, w, h, bg, mm } or null;  mm: the page is measured, so text has a real size
 *   d.images            id → width of the picture in dots
 * `bad`: a reader will stumble. Not bad: it could be calmer. `fix` is missing where only a person can decide.
 * ============================================================ */
(function (root) {
"use strict";
const K = () => root.FCColour, cut = t => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > 26 ? t.slice(0, 25) + "…" : t; };
const over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const inside = (a, b, g = 1) => a.x >= b.x - g && a.y >= b.y - g && a.x + a.w <= b.x + b.w + g && a.y + a.h <= b.y + b.h + g;
const BODY = q => !["text", "icon", "line", "image", "emoji", "equation", "frame"].includes(q.type) && !(q.fill === "none" && q.stroke === "none"), OPAQUE = q => (BODY(q) || q.type === "frame") && K().HEX.test(q.fill || "") && (q.opacity ?? 1) > .6 && q.fillType !== "gradient";
const say = (n, one, more) => n + " " + (n === 1 ? one : more);

function examine(d) {
  const C = K(), out = [], S = d.shapes.filter(q => !q.hidden), at = new Map(S.map((q, i) => [q.id, i])), byId = id => S.find(q => q.id === id), box = new Map(S.map(q => [q.id, d.box(q)])), mm = d.page && d.page.mm, add = f => { out.push(f); };
  const named = l => l.map(t => "“" + cut(t.text) + "”").slice(0, 3).join(", ") + (l.length > 3 ? " and " + (l.length - 3) + " more" : "");

  /* text that is too small. On a measured page the size is real; journals ask for 6 to 7 points at least */
  { const least = mm ? 8 : d.page ? Math.max(9, d.page.h / 52) : 9, small = d.texts.filter(t => t.px < least - .05 && t.text.trim()), own = new Map();
    for (const t of small) { const k = t.conn != null ? "c" + t.conn : t.id; if (!own.has(k)) own.set(k, t); }
    if (own.size) { const l = [...own.values()], m = Math.min(...l.map(t => t.px)); add({ kind: "small", bad: true, title: `${say(own.size, "text is", "texts are")} too small`, note: `${named(l)}. ${mm ? `The smallest is ${(m * .75).toFixed(1)} points; print needs 6 or more.` : `The smallest is ${Math.round(m)} pixels.`}`, ids: l.filter(t => t.id != null).map(t => t.id), conn: l.find(t => t.conn != null)?.conn,
      fix() { for (const t of l) { if (t.conn != null) { const c = d.conns.find(c => c.id === t.conn); if (c) c.lSize = Math.ceil(least * 2) / 2; continue; } const q = byId(t.id); if (!q) continue; if (q.type === "chart") q.fs = Math.max(q.fs || 11, least / .9); else q.fontSize = Math.ceil(least * (q.fontSize || 14) / t.px * 2) / 2; } } }); } }

  /* text that is hard to see */
  { const weak = []; for (const t of d.texts) { if (!t.text.trim() || !C.HEX.test(t.color || "") || t.px > 60 && t.text.trim().length < 3) continue; const me = t.id != null ? byId(t.id) : null; if (me && (me.type === "chart" || me.type === "icon")) continue; let back = null, i = me ? at.get(me.id) : S.length - 1; const mid = { x: t.x + t.w / 2 - .5, y: t.y + t.h / 2 - .5, w: 1, h: 1 };
      for (; i >= 0; i--) { const q = S[i]; if (!inside(mid, box.get(q.id), 0)) continue; if (q.type === "image" || q.fillType === "gradient" || q.pattern?.on) { back = 0; break; } if (OPAQUE(q)) { back = q.fill; break; } }
      if (back === 0) continue; if (!back) back = d.page?.bg && C.HEX.test(d.page.bg) ? d.page.bg : "#FFFFFF"; const need = t.px >= 24 || t.px >= 18.6 && t.bold ? 3 : 4.5, r = C.contrast(t.color, back); if (r < need) weak.push({ ...t, back, r, need }); }
    const own = [...new Map(weak.map(t => [(t.conn != null ? "c" + t.conn : t.id) + t.color, t])).values()];
    if (own.length) add({ kind: "contrast", bad: true, title: `${say(own.length, "text is", "texts are")} hard to see`, note: `${named(own)}. The weakest has a contrast of ${Math.min(...own.map(t => t.r)).toFixed(1)}; readers need 4.5.`, ids: own.filter(t => t.id != null).map(t => t.id), conn: own.find(t => t.conn != null)?.conn,
      fix() { for (const t of own) { const v = C.readable(t.color, t.back, t.need + .1); if (t.conn != null) { const c = d.conns.find(c => c.id === t.conn); if (c) c.lColor = v; } else { const q = byId(t.id); if (q) q.tColor = v; } } } }); }

  /* lines that nearly vanish */
  { const bg = d.page?.bg && C.HEX.test(d.page.bg) ? d.page.bg : "#FFFFFF", l = d.conns.filter(c => C.HEX.test(c.stroke || "") && C.contrast(c.stroke, bg) < 2); if (l.length) add({ kind: "faint", title: `${say(l.length, "arrow is", "arrows are")} very pale`, note: "On paper and on a projector it can disappear.", ids: [], conn: l[0].id, fix() { for (const c of l) c.stroke = C.readable(c.stroke, bg, 3); } }); }

  /* words that leave their shape, words under something */
  { const wide = [], under = [];
    for (const t of d.texts) { const q = t.id != null ? byId(t.id) : null; if (!q || !t.text.trim()) continue; const b = box.get(q.id);
      if (BODY(q) && !["table", "chart", "path", "ml", "frame"].includes(q.type) && !q.rot && (t.x < b.x - 1.5 || t.y < b.y - 1.5 || t.x + t.w > b.x + b.w + 1.5 || t.y + t.h > b.y + b.h + 1.5)) wide.push({ q, t });
      if (["chart", "table"].includes(q.type)) continue; for (let i = at.get(q.id) + 1; i < S.length; i++) if (OPAQUE(S[i]) || S[i].type === "image") { const a = over(t, box.get(S[i].id)); if (a > t.w * t.h * .12) { under.push({ q, t, by: S[i] }); break; } } }
    const w = [...new Map(wide.map(o => [o.q.id, o])).values()];
    if (w.length) add({ kind: "leaves", bad: true, title: `${say(w.length, "text leaves", "texts leave")} its shape`.replace("leave its shape", "leave their shapes"), note: named(w.map(o => o.t)) + ".", ids: w.map(o => o.q.id), fix() { for (const { q } of w) { const all = d.texts.filter(t => t.id === q.id), x0 = Math.min(...all.map(t => t.x)), x1 = Math.max(...all.map(t => t.x + t.w)), y0 = Math.min(...all.map(t => t.y)), y1 = Math.max(...all.map(t => t.y + t.h)), k = ["diamond", "ellipse", "circle", "triangle", "hexagon"].includes(q.type) ? 1.45 : 1, W = Math.max(q.w, Math.ceil((x1 - x0) * k + 20)), H = Math.max(q.h, Math.ceil((y1 - y0) * k + 12)); q.x -= (W - q.w) / 2; q.y -= (H - q.h) / 2; q.w = W; q.h = H; } } });
    const u = [...new Map(under.map(o => [o.q.id, o])).values()];
    if (u.length) add({ kind: "covered", bad: true, title: `${say(u.length, "text is", "texts are")} covered`, note: named(u.map(o => o.t)) + ": something lies on it.", ids: u.map(o => o.q.id), fix() { const ids = new Set(u.map(o => o.q.id)), top = d.shapes.filter(q => ids.has(q.id)), rest = d.shapes.filter(q => !ids.has(q.id)); d.shapes.splice(0, d.shapes.length, ...rest, ...top); } }); }

  /* over the edge of the page */
  if (d.page) { const l = S.filter(q => !inside(box.get(q.id), d.page, .6)); if (l.length) add({ kind: "edge", bad: true, title: `${say(l.length, "object reaches", "objects reach")} over the edge of the page`, note: "The export cuts it there.", ids: l.map(q => q.id), fix: d.fit }); }

  /* the same thing twice */
  { const seen = new Map(), l = []; for (const q of S) { const k = [q.type, q.x, q.y, q.w, q.h, q.rot, q.text, q.fill, q.stroke, q.href ? String(q.href).length : "", q.type === "path" ? JSON.stringify(q.subpaths).length : "", q.tableId, q.kind].join("|"); if (seen.has(k) && q.grp === seen.get(k).grp) l.push(q); else seen.set(k, q); }
    if (l.length) add({ kind: "twice", title: `${say(l.length, "object lies", "objects lie")} exactly on a copy`, note: "It is probably a duplicate by mistake.", ids: l.map(q => q.id), fix() { const ids = new Set(l.map(q => q.id)); for (const q of l) { const o = S.find(o => o !== q && !ids.has(o.id) && o.x === q.x && o.y === q.y && o.type === q.type && o.w === q.w); if (o) for (const c of d.conns) for (const e of [c.from, c.to]) if (e.shapeId === q.id) e.shapeId = o.id; } for (let i = d.shapes.length - 1; i >= 0; i--) if (ids.has(d.shapes[i].id)) d.shapes.splice(i, 1); } }); }

  /* almost in line, almost the same size */
  { const free = S.filter(q => BODY(q) && !q.locked && !q.rot && q.type !== "path" && q.type !== "frame" && q.grp == null && q.w > 12 && q.h > 12), moves = [], sizes = [];
    for (const [p, l] of [["x", "w"], ["y", "h"]]) { const mid = q => q[p] + q[l] / 2, list = [...free].sort((a, b) => mid(a) - mid(b)); let run = []; const close = () => { if (run.length > 1) { const v = run.map(mid), lo = v[0], hi = v[v.length - 1]; if (hi - lo > .6) { const count = new Map(); v.forEach(x => count.set(x, (count.get(x) || 0) + 1)); const to = [...count].sort((a, b) => b[1] - a[1] || Math.abs(a[0] - (lo + hi) / 2) - Math.abs(b[0] - (lo + hi) / 2))[0][0]; run.forEach(q => { if (Math.abs(mid(q) - to) > .6) moves.push({ q, p, by: to - mid(q) }); }); } } run = []; }; for (const q of list) { if (run.length && mid(q) - mid(run[run.length - 1]) > 4 || run.length && mid(q) - mid(run[0]) > 6) close(); run.push(q); } close();
      const s = [...free].sort((a, b) => a[l] - b[l]); let g = []; const end = () => { if (g.length > 1 && g[g.length - 1][l] - g[0][l] > .6) { const count = new Map(); g.forEach(q => count.set(q[l], (count.get(q[l]) || 0) + 1)); const to = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]; g.forEach(q => { if (q[l] !== to) sizes.push({ q, p, l, to }); }); } g = []; }; for (const q of s) { if (g.length && (q.type !== g[0].type || q[l] - g[0][l] > Math.min(6, g[0][l] * .05))) end(); g.push(q); } end(); }
    const mv = new Set(moves.map(m => m.q.id)), sz = new Set(sizes.map(m => m.q.id));
    if (mv.size) add({ kind: "line", title: `${say(mv.size, "object is", "objects are")} almost in line`, note: `Off by ${Math.min(...moves.map(m => Math.abs(m.by))).toFixed(0)} to ${Math.max(...moves.map(m => Math.abs(m.by))).toFixed(0)} units. The eye sees it.`, ids: [...mv], fix() { for (const m of moves) m.q[m.p] += m.by; } });
    if (sz.size) add({ kind: "size", title: `${say(sz.size, "object has", "objects have")} almost the size of ${sz.size === 1 ? "another" : "others"}`, note: "The same size looks intended.", ids: [...sz], fix() { for (const m of sizes) { m.q[m.p] += (m.q[m.l] - m.to) / 2; m.q[m.l] = m.to; } } }); }

  /* arrows that end beside a shape */
  { const l = []; for (const c of d.conns) for (const w of ["from", "to"]) { const e = c[w]; if (e.shapeId != null || c[w === "from" ? "to" : "from"].shapeId == null) continue; let best = null; for (const q of S) { if (!BODY(q) && q.type !== "image") continue; const b = box.get(q.id), dx = Math.max(b.x - e.x, 0, e.x - b.x - b.w), dy = Math.max(b.y - e.y, 0, e.y - b.y - b.h), r = Math.hypot(dx, dy); if (r < 18 && (!best || r < best.r) && c[w === "from" ? "to" : "from"].shapeId !== q.id) best = { q, r, b }; } if (best) l.push({ c, w, ...best }); }
    if (l.length) add({ kind: "loose", title: `${say(l.length, "arrow ends", "arrows end")} beside a shape without holding it`, note: "When the shape moves, the arrow stays behind.", ids: [], conn: l[0].c.id, fix() { for (const { c, w, b, q } of l) { const e = c[w], s = [["w", Math.abs(e.x - b.x)], ["e", Math.abs(e.x - b.x - b.w)], ["n", Math.abs(e.y - b.y)], ["s", Math.abs(e.y - b.y - b.h)]].sort((x, y) => x[1] - y[1])[0][0]; c[w] = { shapeId: q.id, side: s }; } } }); }

  /* colours of a chart that some readers cannot tell apart */
  { const l = []; for (const q of S) if (q.type === "chart" && !["heatmap", "confusion", "histogram"].includes(q.kind)) { const u = d.colours?.(q) || []; let worst = 9; for (const h of ["deutan", "protan"]) for (let i = 0; i < u.length; i++) for (let j = i + 1; j < u.length; j++) { const v = C.apart(C.seen(u[i], h), C.seen(u[j], h)); if (v < worst) worst = v; } if (worst < .075) l.push({ q }); }
    if (l.length) add({ kind: "colours", title: `${say(l.length, "chart has", "charts have")} colours that look alike`, note: "About 1 man in 12 sees red and green poorly.", ids: l.map(o => o.q.id), fix() { for (const { q } of l) { delete q.colors; q.pal = "safe"; q.marks = true; } } }); }

  /* pictures with too few dots */
  if (mm && d.images) { const l = S.filter(q => q.type === "image" && d.images[q.id] && d.images[q.id] / (q.w / 96) < 150); if (l.length) add({ kind: "dots", title: `${say(l.length, "picture is", "pictures are")} not sharp enough for print`, note: `${Math.round(Math.min(...l.map(q => d.images[q.id] / (q.w / 96))))} dots per inch; 300 is good. Use a larger picture or make it smaller.`, ids: l.map(q => q.id) }); }

  /* sizes of text that differ by a hair */
  { const own = S.filter(q => String(q.text || "").trim() && +q.fontSize > 0 && !["chart", "table", "ml"].includes(q.type)), n = new Map(); own.forEach(q => n.set(q.fontSize, (n.get(q.fontSize) || 0) + 1)); const v = [...n.keys()].sort((a, b) => a - b), to = new Map(); for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] <= Math.max(.5, v[i] * .045) && !to.has(v[i - 1])) { const a = v[i - 1], b = v[i]; n.get(a) > n.get(b) ? to.set(b, a) : to.set(a, b); }
    if (to.size) { const l = own.filter(q => to.has(q.fontSize)); add({ kind: "sizes", title: `Text sizes ${[...to].slice(0, 2).map(([a, b]) => `${a} and ${b}`).join(", ")} are almost equal`, note: `The drawing has ${n.size} sizes of text. Two or three are calmer.`, ids: l.map(q => q.id), fix() { for (const q of l) q.fontSize = to.get(q.fontSize); } }); } }
  return out.sort((a, b) => !!b.bad - !!a.bad);
}
root.FCDoctor = { examine };
})(typeof window !== "undefined" ? window : globalThis);

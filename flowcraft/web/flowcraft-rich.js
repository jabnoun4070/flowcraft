/* FlowCraft Rich: several styles in one text, for Pro and Poster.
 *
 * The words stay in `text`, as always. What differs from the whole is kept beside them, in ranges:
 *   rich = { t: the words it was made for, base: {b,i,u,c,f}, r: [[from, to, { b, i, u, k, c, h, f, z, v, l, d }], …] }
 *   b bold · i italic · u underlined · k struck out · c colour · h marker · f font · z size, as a share of the whole
 *   v 1 raised, -1 lowered · l "b" point, "n" number (for a paragraph) · d how deep the point is, 1 to 5
 * l and d stand on the end of the paragraph, so the ranges may go one place further than the words.
 * If the words are changed by something that knows nothing of this, the ranges follow. If the look of the whole
 * text is changed, that wins over the same property inside. */
(function () {
  "use strict";
  const COL = /^#[0-9a-f]{3,8}$/i, num = Number.isFinite, esc = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ORDER = ["b", "i", "u", "k", "c", "h", "f", "z", "v", "l", "d"], RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/, STRONG = /[A-Za-z\u00c0-\u02af\u0370-\u058f\u0590-\u08ff\u0900-\u1fff\u2c00-\ud7ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const rtlOf = t => { const m = STRONG.exec(t); return !!m && RTL.test(m[0]); };
  function style(o) { const r = {}; if (!o || typeof o !== "object") return r; for (const k of ORDER) { let v = o[k]; if (v === undefined || v === null) continue; if ("biuk".includes(k)) r[k] = !!v; else if (k === "c" || k === "h") { if (COL.test(v)) r[k] = v; } else if (k === "f") { if (typeof v === "string" && v && v.length < 300 && !/[<>{};]/.test(v)) r.f = v; } else if (k === "z") { if (num(+v) && +v > 0) { v = Math.max(.1, Math.min(20, +v)); if (Math.abs(v - 1) > 1e-3) r.z = Math.round(v * 1e4) / 1e4; } } else if (k === "v") { if (v === 1 || v === -1) r.v = v; } else if (k === "l") { if (v === "b" || v === "n") r.l = v; } else if (k === "d") { v = Math.round(+v); if (v > 1 && v < 6) r.d = v; } } return r; }
  const bare = o => { for (const k in o) return false; return true; };
  /* tidy: in order, no overlap, neighbours of one style are one */
  function tidy(R, n) { const o = []; for (const q of (Array.isArray(R) ? R : []).slice(0, 20000)) { if (!Array.isArray(q) || !num(q[0]) || !num(q[1])) continue; const a = Math.max(0, Math.round(q[0])), b = Math.min(n, Math.round(q[1])), s = style(q[2]); if (a < b && !bare(s)) o.push([a, b, s]); } o.sort((x, y) => x[0] - y[0]); const r = []; for (const q of o) { const p = r[r.length - 1]; if (p && q[0] < p[1]) q[0] = p[1]; if (q[0] >= q[1]) continue; if (p && p[1] === q[0] && same(p[2], q[2])) p[1] = q[1]; else r.push(q); } return r; }
  const at = (R, i) => { for (const q of R) if (i >= q[0] && i < q[1]) return q[2]; return {}; };
  /* pieces of one style that cover from..to */
  function cut(R, a, b) { const o = []; if (a >= b) return o; let p = a; for (const q of R) { if (q[1] <= p) continue; if (q[0] >= b) break; if (q[0] > p) { o.push([p, q[0], {}]); p = q[0]; } const e = Math.min(b, q[1]); o.push([p, e, q[2]]); p = e; } if (p < b) o.push([p, b, {}]); return o; }
  function apply(R, a, b, patch, n) { if (a >= b) return tidy(R, n); const o = [...cut(R, 0, a), ...cut(R, a, b).map(q => { const s = { ...q[2] }; for (const k in patch) if (patch[k] == null) delete s[k]; else s[k] = patch[k]; return [q[0], q[1], s]; }), ...cut(R, b, Math.max(b, n))]; return tidy(o, n); }
  function splice(R, i, del, ins, st, n) { const o = []; for (const q of cut(R, 0, i)) o.push(q); if (ins) o.push([i, i + ins, st || {}]); for (const q of cut(R, i + del, Math.max(n, i + del))) o.push([q[0] - del + ins, q[1] - del + ins, q[2]]); return tidy(o, n - del + ins); }
  /* points belong to the ends of paragraphs only */
  function plainMarks(R, t) { const w = i => i > 0 && i < t.length && /[\udc00-\udfff]/.test(t[i]) && /[\ud800-\udbff]/.test(t[i - 1]) ? i + 1 : i; if (/[\ud800-\udbff]/.test(t)) R = tidy(R.map(q => [w(q[0]), w(q[1]), q[2]]), t.length + 1); if (!R.some(q => q[2].l)) return R; const o = []; for (const q of R) { if (!q[2].l) { o.push(q); continue; } const s = { ...q[2] }; delete s.l; delete s.d; let a = q[0]; for (let i = q[0]; i < q[1]; i++) if (i === t.length || t[i] === "\n") { if (i > a) o.push([a, i, s]); o.push([i, i + 1, q[2]]); a = i + 1; } if (a < q[1]) o.push([a, q[1], s]); } return tidy(o, t.length + 1); }
  /* the words were changed by others: what is alike at both ends stays, the middle takes the style before it */
  function follow(R, old, now) { old += "\n"; now += "\n"; let a = 0; const m = Math.min(old.length, now.length); while (a < m && old[a] === now[a]) a++; let b = 0; while (b < m - a && old[old.length - 1 - b] === now[now.length - 1 - b]) b++; const del = old.length - a - b, ins = now.length - a - b, st = { ...(del ? at(R, a) : a ? at(R, a - 1) : {}) }; if (now.slice(a, a + ins).includes("\n")) { const e = at(R, old.indexOf("\n", a)); if (e.l) { st.l = e.l; if (e.d) st.d = e.d; } } else { delete st.l; delete st.d; } return splice(R, a, del, ins, st, old.length); }
  /* the ranges of an object, or null. Repairs what does not fit any more */
  function of(o, base) {
    const g = o && o.rich; if (!g || typeof g !== "object") return null; const t = String(o.text ?? ""); if (g._t === t && g._b && same(g._b, pick(base))) return g.r.length ? g.r : null;
    let R = tidy(g.r, (typeof g.t === "string" ? g.t.length : t.length) + 1); if (typeof g.t === "string" && g.t !== t) R = follow(R, g.t, t); const B = pick(base); if (g.base) for (const k in B) if (g.base[k] !== undefined && !same(g.base[k], B[k])) R = tidy(R.map(q => { const s = { ...q[2] }; delete s[k]; return [q[0], q[1], s]; }), t.length + 1); R = plainMarks(R, t);
    if (!R.length) { delete o.rich; return null; } o.rich = { t, base: B, r: R }; Object.defineProperty(o.rich, "_t", { value: t }); Object.defineProperty(o.rich, "_b", { value: B }); return R;
  }
  const pick = b => ({ b: !!b.b, i: !!b.i, u: !!b.u, c: b.c, f: b.f });
  /* gives an object its words and ranges. What is the same everywhere becomes the look of the whole */
  function put(o, text, R, A) {
    text = String(text); R = tidy(R, text.length + 1); o.text = text; const P = cut(R, 0, text.length).filter(q => /[^\n]/.test(text.slice(q[0], q[1]))); if (P.length) for (const k of ["b", "i", "u", "c", "f", "z"]) { if (A.can && !A.can(k)) continue; const v = P[0][2][k]; if (v === undefined || !P.every(q => q[2][k] === v)) continue; A.set(o, k, v); R = tidy(R.map(q => { const s = { ...q[2] }; delete s[k]; return [q[0], q[1], s]; }), text.length + 1); }
    const B = A.base(o); R = tidy(R.map(q => { const s = { ...q[2] }; for (const k of ["b", "i", "u"]) if (s[k] === !!B[k]) delete s[k]; if (s.c && String(s.c).toLowerCase() === String(B.c).toLowerCase()) delete s.c; if (s.f === B.f) delete s.f; if (!/[^\n]/.test(text.slice(q[0], q[1]))) for (const k of ["b", "i", "u", "k", "c", "h", "f", "v"]) delete s[k]; return [q[0], q[1], s]; }), text.length + 1); R = plainMarks(R, text); if (R.length) o.rich = { t: text, base: pick(B), r: R }; else delete o.rich; return o;
  }
  /* paragraphs, with their points and numbers */
  function paras(text, R) {
    const out = []; let i = 0, last = null; const count = [], kind = []; for (const t of text.split("\n")) { const a = i, b = i + t.length; const s = at(R, b), P = { a, b, t, l: s.l || null, d: s.l ? s.d || 1 : 0, z: 1, rtl: rtlOf(t) }; let z = 0; for (const q of cut(R, a, Math.max(b, a + 1))) z = Math.max(z, q[2].z || 1); P.z = z || 1;
      if (P.l) { if (!last?.l) count.length = kind.length = 0; count.length = kind.length = P.d; count[P.d - 1] = kind[P.d - 1] === P.l ? count[P.d - 1] + 1 : 1; kind[P.d - 1] = P.l; P.mark = P.l === "n" ? P.d % 2 ? count[P.d - 1] + "." : String.fromCharCode(97 + (count[P.d - 1] - 1) % 26) + "." : ["•", "◦", "▪"][(P.d - 1) % 3]; } out.push(P); last = P; i = b + 1; } return out;
  }
  const RAISE = .65, STEP = 1.5;
  const fontOf = (B, s, size) => `${(s.i ?? B.i) ? "italic " : ""}${s.b === undefined ? B.w : s.b ? Math.max(700, B.w) : 400} ${size}px ${s.f || B.f}`;
  /* lines for a given width. B: { f, size, w (weight), b, i, u, c, ls, lh } */
  const kept = new Map();
  function lay(text, R, B, W, ctx) {
    const key = JSON.stringify([text, R, B.f, B.size, B.w, B.i, B.ls, B.lh, W]); const had = kept.get(key); if (had) return had; const out = [], ls = +B.ls || 0; const hard = t => t.replace(/^ +/, m => "\u00a0".repeat(m.length)).replace(/ {2,}/g, m => "\u00a0".repeat(m.length - 1) + " ");
    for (const P of paras(text, R)) {
      const raw = hard(P.t), size = B.size, indent = P.l ? STEP * P.d * size * P.z : 0, room = Math.max(12, W - indent), L = P.z * size * (B.lh || 1.3); let first = true;
      const pieces = (a, b) => cut(R, a, b).map(q => { const s = q[2], z = (s.z || 1) * size * (s.v ? RAISE : 1), t = raw.slice(q[0] - P.a, q[1] - P.a); ctx.font = fontOf(B, s, z); return { a: q[0], t, s, size: z, w: ctx.measureText(t).width + ls * t.length }; }), wide = (a, b) => { let w = 0; for (const q of pieces(a, b)) w += q.w; return w; };
      const push = (a, b) => { while (b > a && raw[b - 1 - P.a] === " ") b--; const p = b > a ? pieces(a, b) : []; out.push({ a, b, p, w: p.reduce((s, q) => s + q.w, 0), h: L, P, indent, mark: first ? P.mark : null, z: P.z, rtl: P.rtl }); first = false; };
      if (!P.t) { push(P.a, P.a); continue; } let a = P.a, i = P.a; for (const word of raw.split(" ")) { const e = i + word.length; if (wide(i, e) > room) { if (i > a) push(a, i); let c = i; for (let k = i + 1; k <= e; k++) { if (k < e && /[\ud800-\udbff]/.test(raw[k - 1 - P.a])) continue; if (k - c > 1 && wide(c, k) > room) { const f = /[\udc00-\udfff]/.test(raw[k - 1 - P.a]) ? k - 2 : k - 1; if (f > c) { push(c, f); c = f; } } } a = c; } else if (i > a && wide(a, e) > room) { push(a, i); a = i; } i = e + 1; } push(a, P.b);
    }
    if (kept.size > 400) kept.clear(); kept.set(key, out); return out;
  }
  const look = (s, B, z) => `${s.f ? ` font-family="${esc(s.f)}"` : ""}${Math.abs(z - B.size) > .001 ? ` font-size="${+z.toFixed(3)}"` : ""}${s.b !== undefined ? ` font-weight="${s.b ? Math.max(700, B.w) : 400}"` : ""}${s.i !== undefined ? ` font-style="${s.i ? "italic" : "normal"}"` : ""}${s.c ? ` fill="${esc(s.c)}"` : ""}${(s.u ?? B.u) || s.k ? ` text-decoration="${[(s.u ?? B.u) ? "underline" : "", s.k ? "line-through" : ""].filter(Boolean).join(" ")}"` : ""}`;
  const RISE = v => v === 1 ? -.36 : v === -1 ? .16 : 0;
  /* one row of words as nested spans, for a line or for a text on a path */
  const F = v => +(+v).toFixed(2);
  function spans(p, B, first = "") { let up = 0; return p.map((q, i) => { const want = RISE(q.s.v) * (q.s.z || 1) * B.size, dy = want - up; up = want; const k = look(q.s, B, q.size), d = Math.abs(dy) > .001 ? ` dy="${F(dy)}"` : ""; return k || d ? `<tspan${d}${k}>${esc(q.t)}</tspan>` : esc(q.t); }).join(""); }
  /* svg for a box of W by its middle cy. align: left|center|right, pad: room at both sides */
  function svg(text, R, B, w, cy, align, pad, ctx, col) {
    const W = Math.max(20, w - 2 * pad), L = lay(text, R, B, W, ctx), total = L.reduce((s, l) => s + l.h, 0), out = []; let y = cy - total / 2, back = ""; ctx.font = fontOf(B, {}, B.size); const xh = (ctx.measureText("x").actualBoundingBoxAscent || B.size * .5) / B.size / 2;
    const base = `font-family="${esc(B.f)}" font-size="${B.size}" font-weight="${B.w}" font-style="${B.i ? "italic" : "normal"}"${+B.ls ? ` letter-spacing="${+B.ls}"` : ""} fill="${esc(col || B.c)}"`;
    /* a run of points under each other stands as one block */
    const block = new Map(); for (let i = 0; i < L.length;) { if (!L[i].P.l) { i++; continue; } let j = i, m = 0; while (j < L.length && L[j].P.l) { m = Math.max(m, L[j].indent + L[j].w); j++; } m = Math.min(m, W); const x0 = align === "left" ? pad : align === "right" ? w - pad - m : w / 2 - m / 2; for (let k = i; k < j; k++) block.set(L[k], [x0, x0 + m]); i = j; }
    for (const l of L) {
      const by = y + l.h / 2 + xh * l.z * B.size, bl = block.get(l), rtl = l.rtl; let x, an; if (bl) { x = rtl ? bl[1] - l.indent : bl[0] + l.indent; an = "start"; } else { x = align === "left" ? pad : align === "right" ? w - pad : w / 2; an = align === "center" ? "middle" : (align === "right") !== rtl ? "end" : "start"; } y += l.h;
      const lx = an === "middle" ? x - l.w / 2 : (an === "start") !== rtl ? x : x - l.w; if (l.p.some(q => q.s.h)) { let p = rtl ? lx + l.w : lx; for (const q of l.p) { const a = rtl ? p - q.w : p; if (q.s.h) back += `<rect x="${F(a)}" y="${F(by - q.size * .86)}" width="${F(q.w)}" height="${F(q.size * 1.12)}" fill="${esc(q.s.h)}"/>`; p += rtl ? -q.w : q.w; } }
      const dir = rtl ? ' direction="rtl"' : ""; if (l.mark) { const s = l.p[0]?.s || {}; out.push(`<text x="${F(rtl ? x + l.z * B.size * .5 : x - l.z * B.size * .5)}" y="${F(by)}" text-anchor="end"${dir} font-size="${F(l.z * B.size)}" font-family="${esc(s.f || B.f)}" font-weight="${s.b === undefined ? B.w : s.b ? 700 : 400}" fill="${esc(s.c || col || B.c)}">${esc(l.mark)}</text>`); }
      out.push(`<text x="${F(x)}" y="${F(by)}" text-anchor="${an}"${dir} ${base}>${l.p.length ? spans(l.p, B) : " "}</text>`);
    }
    return `<g class="rich">${back}${out.join("")}</g>`;
  }
  /* the same as a page: for Poster and for writing in both */
  const css = (s, B, z = 1) => { let t = ""; const k = (s.z || 1) / z * (s.v ? RAISE : 1); if (s.b !== undefined) t += `font-weight:${s.b ? Math.max(700, B.w) : 400};`; if (s.i !== undefined) t += `font-style:${s.i ? "italic" : "normal"};`; if ((s.u ?? B.u) || s.k) t += `text-decoration:${[(s.u ?? B.u) ? "underline" : "", s.k ? "line-through" : ""].filter(Boolean).join(" ")};`; if (s.c) t += `color:${s.c};-webkit-text-fill-color:${s.c};`; if (s.h) t += `background-color:${s.h};`; if (s.f) t += `font-family:${s.f};`; if (Math.abs(k - 1) > 1e-3) t += `font-size:${+k.toFixed(4)}em;`; if (s.v) t += `position:relative;top:${s.v > 0 ? -.55 : .25}em;line-height:0;`; return t; };
  function html(text, R, B, align = "left", edit = false) {
    const P = paras(text, R), out = [], shut = "</div>"; let open = false; const mid = align === "center" ? "margin-left:auto;margin-right:auto;" : align === "right" ? "margin-left:auto;" : "";
    P.forEach((p, i) => {
      if (!!p.l !== open) { out.push(open ? shut : `<div style="width:fit-content;max-width:100%;text-align:start;${mid}">`); open = !!p.l; } const f = cut(R, p.a, p.b)[0]?.[2] || {}; const words = cut(R, p.a, p.b).map(q => { const c = css(q[2], B, p.z), t = esc(text.slice(q[0], q[1])); return c ? `<span style="${esc(c)}">${t}</span>` : edit ? `<span>${t}</span>` : t; }).join("");
      const z = Math.abs(p.z - 1) > 1e-3 ? `font-size:${p.z}em;` : ""; out.push(p.l ? `<div data-p="${i}" dir="auto"${edit ? ` data-mark="${esc(p.mark)}"` : ""} style="${z}position:relative;padding-inline-start:${STEP * p.d}em${edit ? `;--at:${STEP * p.d - 2}em;--ink:${f.c || "inherit"}` : ""}">${edit ? "" : `<span style="position:absolute;inset-inline-start:${STEP * p.d - 2}em;width:1.5em;text-align:end;${esc(css({ c: f.c, b: f.b, f: f.f }, { ...B, u: false }))}">${esc(p.mark)}</span>`}${words || "<br/>"}</div>` : `<div data-p="${i}" dir="auto"${z ? ` style="${z}"` : ""}>${words || "<br/>"}</div>`);
    }); if (open) out.push(shut); return out.join("");
  }
  window.FCRich = { plainMarks, of, put, tidy, at, cut, apply, splice, follow, paras, lay, svg, spans, html, css, rtlOf, style, fontOf, RISE, RAISE, STEP };
})();

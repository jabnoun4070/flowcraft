/* FlowCraft Letters: turns written words into shapes, with the outlines of the font itself.
 *
 * The page draws the words once, out of sight, and is asked where every letter stands. HarfBuzz
 * joins and orders them as the script needs (Arabic too) and gives the outline of each. A font is
 * accepted only if its letters are as wide as what the page drew; otherwise it was another font.
 *
 *   const r = await lettersOf(element)  →  [{ text, paths, color }] in the units of the element, or throws
 */
import "./flowcraft-vector.js";
const V = window.FCVector; let hb = null; const fonts = new Map(), GENERIC = { "system-ui": ["Segoe UI", "Inter", "DejaVu Sans"], "ui-sans-serif": ["Segoe UI"], "sans-serif": ["Arial", "Liberation Sans", "DejaVu Sans"], serif: ["Times New Roman", "Liberation Serif", "DejaVu Serif"], "ui-serif": ["Times New Roman"], monospace: ["Consolas", "Courier New", "Liberation Mono", "DejaVu Sans Mono"], "ui-monospace": ["Consolas"], cursive: ["Comic Sans MS"], fantasy: ["Impact"] };
/* where the browser looks when a font lacks a letter */
const SPARE = ["Segoe UI", "Arial", "Tahoma", "Times New Roman", "Segoe UI Symbol", "Noto Sans Arabic", "Noto Naskh Arabic", "Noto Sans", "DejaVu Sans", "FreeSans", "FreeSerif"];
const names = stack => { const o = []; for (const m of String(stack).matchAll(/"([^"]+)"|'([^']+)'|([^,]+)/g)) { const n = (m[1] || m[2] || m[3] || "").trim(); if (n) o.push(...(GENERIC[n.toLowerCase()] || [n])); } return [...new Set(o)]; };

async function load(family, weight, italic) {
  const key = [family.toLowerCase(), weight, italic].join("|"); if (fonts.has(key)) return fonts.get(key);
  const p = (async () => {
    let data = null, index = 0; const own = window.FCFonts?.installed?.find(f => f.name.toLowerCase() === family.toLowerCase() && f.dataUrl);
    if (own) { data = await (await fetch(own.dataUrl)).arrayBuffer(); const t = String.fromCharCode(...new Uint8Array(data, 0, 4)); if (t === "wOF2") return null; if (t === "wOFF") data = await unwoff(data); }
    else { const r = await fetch(`/api/font?family=${encodeURIComponent(family)}&weight=${weight}&italic=${italic ? 1 : 0}`); if (!r.ok) return null; index = +r.headers.get("X-Font-Index") || 0; data = await r.arrayBuffer(); }
    hb ||= await import("./vendor/harfbuzz/index.mjs"); const face = new hb.Face(new hb.Blob(data), index), font = new hb.Font(face); try { font.setVariations([new hb.Variation("wght", weight)]); } catch (e) { } return { font, upem: face.upem || 1000, glyphs: new Map() };
  })().catch(e => { console.warn("font", family, e); return null; }); fonts.set(key, p); return p;
}
/* the older web font format is a zipped font */
async function unwoff(buf) {
  const d = new DataView(buf), n = d.getUint16(12), T = []; let size = 12 + n * 16; for (let i = 0; i < n; i++) { const o = 44 + i * 20, off = d.getUint32(o + 4), c = d.getUint32(o + 8), len = d.getUint32(o + 12); let b = new Uint8Array(buf, off, c); if (c < len) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer()); T.push({ tag: d.getUint32(o), sum: d.getUint32(o + 16), b, len }); size += (len + 3) & ~3; }
  const out = new Uint8Array(size), w = new DataView(out.buffer); w.setUint32(0, d.getUint32(4)); w.setUint16(4, n); let k = 1, e = 0; while (k * 2 <= n) { k *= 2; e++; } w.setUint16(6, k * 16); w.setUint16(8, e); w.setUint16(10, n * 16 - k * 16); let p = 12 + n * 16; T.forEach((t, i) => { const o = 12 + i * 16; w.setUint32(o, t.tag); w.setUint32(o + 4, t.sum); w.setUint32(o + 8, p); w.setUint32(o + 12, t.len); out.set(t.b, p); p += (t.len + 3) & ~3; }); return out.buffer;
}
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/, SPACE = /\s/;
/* runs of one direction; a space between two words of the same direction belongs to them */
function runsOf(t) { const kind = [...t].map(c => RTL.test(c) ? 1 : SPACE.test(c) ? -1 : 0), ch = [...t], out = []; for (let i = 0; i < ch.length; i++) if (kind[i] === -1) { let a = i, b = i; while (a >= 0 && kind[a] === -1) a--; while (b < ch.length && kind[b] === -1) b++; const l = a >= 0 ? kind[a] : kind[b], r = b < ch.length ? kind[b] : l; for (let k = a + 1; k < b; k++) kind[k] = l === r ? l : 2; i = b - 1; } let pos = 0; ch.forEach((c, i) => { const l = out[out.length - 1]; if (kind[i] !== 2) { if (l && l.k === kind[i] && l.to === pos) { l.text += c; l.to += c.length; } else out.push({ k: kind[i], text: c, from: pos, to: pos + c.length }); } pos += c.length; }); return out.filter(r => /\S/.test(r.text)); }
function shapeRun(F, text, rtl) {
  const b = new hb.Buffer(); b.addText(text); b.guessSegmentProperties(); b.setDirection(rtl ? hb.Direction.RTL : hb.Direction.LTR); hb.shape(F.font, b); const I = b.getGlyphInfos(), P = b.getGlyphPositions(); let x = 0, miss = false; const g = I.map((q, i) => { const p = P[i], o = { id: q.codepoint, c: q.cluster, x: x + p.xOffset, y: p.yOffset, adv: p.xAdvance }; if (!q.codepoint) miss = true; x += p.xAdvance; return o; }); return { g, adv: x, miss };
}
const drawGlyph = (F, id) => { if (!F.glyphs.has(id)) { let p = V.parseD(F.font.glyphToPath(id)); if (p.length > 1 || p[0]?.segs.length > 6) p = V.simplifyRule(p, "nonzero"); F.glyphs.set(id, p); } return F.glyphs.get(id); };
async function fit(style, text, rtl, width, size, spacing) {
  const W = Math.round(+style.fontWeight || 400), it = style.fontStyle !== "normal", own = names(style.fontFamily); let near = null;
  for (const n of [...own, ...SPARE.filter(s => !own.includes(s))]) { const F = await load(n, W, it); if (!F) continue; const r = shapeRun(F, text, rtl); if (r.miss) continue; const w = r.adv / F.upem * size + spacing * [...text].length, off = Math.abs(w - width) / Math.max(width, size * .3); if (off < .012) return { F, r, k: size / F.upem }; if (!near || off < near.off) near = { F, r, k: size / F.upem, off, n }; if (n === own[own.length - 1] && near && near.off < .03) break; }
  if (near && near.off < .03) return near; throw new Error(near ? `The font of "${text.slice(0, 20)}" was not found on this computer` : "No font has these letters");
}
const pen = (st, size) => { const c = lettersOf.c ||= document.createElement("canvas").getContext("2d"); c.font = `${st.fontStyle} ${st.fontWeight} ${size}px ${st.fontFamily}`; return c; };
/* every piece of text under an element that is on the page, unturned and at its real size */
export async function lettersOf(root) {
  const R0 = root.getBoundingClientRect(), out = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const node of nodes) {
    const str = node.data; if (!/\S/.test(str)) continue; const el = node.parentElement, st = getComputedStyle(el), size = parseFloat(st.fontSize), ls = parseFloat(st.letterSpacing) || 0, up = st.textTransform === "uppercase"; if (st.display === "none" || st.visibility === "hidden" || !(size > 0)) continue; const svg = el.closest("text"), color = svg ? st.fill : st.color, path = el.closest("textPath");
    if (svg) {
      const m = svg.getScreenCTM(), T = [m.a, m.b, m.c, m.d, m.e - R0.left, m.f - R0.top], base = el.closest("tspan,textPath,text"), first = (() => { let n = 0; const w = document.createTreeWalker(base, NodeFilter.SHOW_TEXT); while (w.nextNode()) { if (w.currentNode === node) return n; n += w.currentNode.data.length; } return 0; })(), t = str.replace(/[\n\r\t]/g, " "), total = base.getNumberOfChars(); if (first + t.length > total + 2) throw new Error("text"); const cv = pen(st, size), asc = cv.measureText("x").fontBoundingBoxAscent, place = i => { const p = base.getStartPositionOfChar(first + i), e = base.getEndPositionOfChar(first + i); return { x: p.x, y: p.y, ex: e.x, ey: e.y, a: base.getRotationOfChar(first + i) * Math.PI / 180 }; };
      for (const r of runsOf(t)) {
        const A = []; for (let i = r.from; i < r.to && first + i < total; i++) try { A[i] = place(i); } catch (e) { } const got = A.filter(Boolean); if (!got.length) continue; const w = got.reduce((s, q) => s + Math.hypot(q.ex - q.x, q.ey - q.y), 0), f = await fit(st, r.text, r.k === 1, path ? w : Math.max(...got.map(q => Math.max(q.x, q.ex))) - Math.min(...got.map(q => Math.min(q.x, q.ex))), size, ls), x0 = Math.min(...got.map(q => Math.min(q.x, q.ex))), done = new Map(); let gap = 0;
        for (const g of f.r.g) { const P = drawGlyph(f.F, g.id), q = A[r.from + g.c] || got[0]; let M; if (path) { const seen = done.get(g.c) ?? g.x; done.set(g.c, seen); const dx = (g.x - seen) * f.k, c = Math.cos(q.a), s = Math.sin(q.a), sx = r.k === 1 ? q.ex : q.x, sy = r.k === 1 ? q.ey : q.y; M = [f.k * c, f.k * s, f.k * s, -f.k * c, sx + c * dx + s * g.y * f.k, sy + s * dx - c * g.y * f.k]; } else { M = [f.k, 0, 0, -f.k, x0 + g.x * f.k + gap, base.getExtentOfChar(first + r.from + g.c).y + asc - g.y * f.k]; if (!done.has(g.c)) { done.set(g.c, 1); gap += ls; } } if (P.length) out.push({ text: r.text[g.c] || "", paths: V.transform(V.transform(P, M), T), color, line: Math.round(q.y) + (path ? "p" : "") }); }
      }
    } else {
      const cv = pen(st, size), asc = cv.measureText("x").fontBoundingBoxAscent, range = document.createRange(), box = []; for (let i = 0; i < str.length; i++) { range.setStart(node, i); range.setEnd(node, i + 1); const b = [...range.getClientRects()].find(q => q.width > 0) || range.getClientRects()[0]; box.push(b ? { l: b.left - R0.left, r: b.right - R0.left, t: b.top - R0.top, w: b.width } : null); }
      for (let i = 0; i < str.length;) {                    // the page has broken the words into lines: go line by line
        if (!box[i]) { i++; continue; } let j = i + 1; while (j < str.length && (!box[j] || Math.abs(box[j].t - box[i].t) < size * .4)) j++; const line = str.slice(i, j);
        for (const r of runsOf(line)) { const B = box.slice(i + r.from, i + r.to).filter(Boolean); if (!B.length) continue; const x0 = Math.min(...B.map(q => q.l)), x1 = Math.max(...B.map(q => q.r)), tx = up ? r.text.toLocaleUpperCase() : r.text, end = /\s+$/.exec(r.text)?.[0].length || 0, f = await fit(st, tx, r.k === 1, x1 - x0, size, ls).catch(e => { if (!end) throw e; return fit(st, tx.trimEnd(), r.k === 1, Math.max(...B.slice(0, -end).map(q => q.r)) - Math.min(...B.slice(0, -end).map(q => q.l)), size, ls); }), seen = new Set(); let gap = 0; const y = B[0].t + asc; for (const g of f.r.g) { const P = drawGlyph(f.F, g.id); if (P.length) out.push({ text: tx[g.c] || "", paths: V.transform(P, [f.k, 0, 0, -f.k, x0 + g.x * f.k + gap, y - g.y * f.k]), color, line: Math.round(B[0].t) }); if (!seen.has(g.c)) { seen.add(g.c); gap += ls; } } } i = j;
      }
    }
  }
  return out;
}
window.FCLetters = { lettersOf, runsOf };

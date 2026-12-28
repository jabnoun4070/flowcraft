/* ============================================================
 * flowcraft-gif.js — writes an animated GIF, without a library
 *
 * One table of 255 colours for the whole film, chosen from its own pictures.
 * Only what changed from one picture to the next is written.
 * ============================================================ */

/** The colours: boxes of colour space are cut in two where they are widest, until there are enough. */
export function palette(samples, most = 255) {
  const count = new Map();
  for (const d of samples) for (let i = 0; i < d.length; i += 4) { const k = d[i] >> 3 << 10 | d[i + 1] >> 3 << 5 | d[i + 2] >> 3; let c = count.get(k); if (!c) count.set(k, c = [0, 0, 0, 0]); c[0]++; c[1] += d[i]; c[2] += d[i + 1]; c[3] += d[i + 2]; }
  const all = [...count.values()].map(([n, r, g, b]) => ({ n, c: [r / n, g / n, b / n] }));
  const box = list => { const lo = [255, 255, 255], hi = [0, 0, 0]; let n = 0; for (const p of list) { n += p.n; for (let i = 0; i < 3; i++) { if (p.c[i] < lo[i]) lo[i] = p.c[i]; if (p.c[i] > hi[i]) hi[i] = p.c[i]; } } const w = hi.map((v, i) => (v - lo[i]) * [1, 1.2, .8][i]), a = w.indexOf(Math.max(...w)); return { list, n, a, score: w[a] * Math.pow(n, .35) }; };
  const boxes = [box(all)];
  while (boxes.length < most) {
    let k = -1, best = 0; boxes.forEach((b, i) => { if (b.list.length > 1 && b.score > best) { best = b.score; k = i; } }); if (k < 0) break;
    const b = boxes[k], L = b.list.sort((p, q) => p.c[b.a] - q.c[b.a]); let half = 0, i = 0; while (i < L.length - 1 && (half += L[i].n) < b.n / 2) i++; i = Math.max(1, Math.min(L.length - 1, i + 1));
    boxes.splice(k, 1, box(L.slice(0, i)), box(L.slice(i)));
  }
  return boxes.map(b => { const s = [0, 0, 0]; for (const p of b.list) for (let i = 0; i < 3; i++) s[i] += p.c[i] * p.n; return s.map(v => Math.round(v / Math.max(1, b.n))); });
}

/** Pictures as numbers of the table. The nearest colour is looked up once for each shade. */
function finder(pal) {
  const kept = new Int16Array(32768).fill(-1);
  return d => {
    const out = new Uint8Array(d.length / 4);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const k = d[i] >> 3 << 10 | d[i + 1] >> 3 << 5 | d[i + 2] >> 3; let c = kept[k];
      if (c < 0) { let best = Infinity; const r = d[i], g = d[i + 1], b = d[i + 2]; for (let n = 0; n < pal.length; n++) { const p = pal[n], e = 2 * (p[0] - r) ** 2 + 4 * (p[1] - g) ** 2 + 3 * (p[2] - b) ** 2; if (e < best) { best = e; c = n; } } kept[k] = c; }
      out[j] = c + 1;                                       // 0 is "as before"
    }
    return out;
  };
}

/** The packing of GIF (LZW), 8 bits. */
export function lzw(px) {
  const out = [], CLEAR = 256, END = 257; let size = 9, next = 258, bits = 0, n = 0, map = new Map(), at = px[0], block = [];
  const byte = b => { block.push(b); if (block.length === 255) { out.push(255, ...block); block = []; } }, put = c => { bits |= c << n; n += size; while (n >= 8) { byte(bits & 255); bits >>>= 8; n -= 8; } };
  put(CLEAR);
  for (let i = 1; i < px.length; i++) {
    const k = at << 8 | px[i], c = map.get(k); if (c !== undefined) { at = c; continue; }
    put(at); if (next < 4096) { map.set(k, next++); if (next - 1 === 1 << size && size < 12) size++; } else { put(CLEAR); map = new Map(); next = 258; size = 9; } at = px[i];
  }
  put(at); put(END); if (n > 0) byte(bits & 255); if (block.length) out.push(block.length, ...block); out.push(0); return out;
}

/** gif(w, h, samples): add(picture data, milliseconds), then end() gives the file. */
export function gif(w, h, samples, loop = true) {
  const pal = palette(samples), look = finder(pal), parts = [], word = v => [v & 255, v >> 8 & 255]; let was = null, held = null, size = 0;
  const push = a => { const u = Uint8Array.from(a); parts.push(u); size += u.length; };
  const table = new Uint8Array(768); pal.forEach((c, i) => table.set(c, (i + 1) * 3));
  push([...new TextEncoder().encode("GIF89a"), ...word(w), ...word(h), 0xF7, 0, 0]); parts.push(table); size += 768;
  if (loop) push([0x21, 0xFF, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, 0, 0, 0]);
  const flush = () => { if (!held) return; const { px, x, y, W, H, ms } = held; push([0x21, 0xF9, 4, 1 << 2 | 1, ...word(Math.max(2, Math.round(ms / 10))), 0, 0, 0x2C, ...word(x), ...word(y), ...word(W), ...word(H), 0, 8]); const L = lzw(px), u = Uint8Array.from(L); parts.push(u); size += u.length; held = null; };
  return {
    add(data, ms) {
      const now = look(data); let x0 = w, y0 = h, x1 = -1, y1 = -1;
      if (!was) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1; }
      else for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (now[i] !== was[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
      if (x1 < 0) { held.ms += ms; return; }                // nothing changed: the last picture stays longer
      flush(); const W = x1 - x0 + 1, H = y1 - y0 + 1, px = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y + y0) * w + x + x0; px[y * W + x] = was && now[i] === was[i] ? 0 : now[i]; }
      held = { px, x: x0, y: y0, W, H, ms }; was = now;
    },
    end() { flush(); push([0x3B]); return new Blob(parts, { type: "image/gif" }); },
    get size() { return size; }
  };
}

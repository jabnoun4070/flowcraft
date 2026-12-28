/* One open picture: its layers, its selection, and everything that was done to it. */
import { Bitmap, canvas, cx, copyTree, walk, layer, uid, compose, boundsOf, I3, move, mul } from "./core.js";
import * as S from "./select.js";

const LIMIT = 420e6;                                                                      // the memory that “undo” may take
export const chosen = (M, W, H) => { if (!M) return null; const box = S.box(M, W, H); return box ? { M, box, id: uid() } : null; };

export class Doc {
  constructor(w, h, title = "Untitled") { Object.assign(this, { w: Math.round(w), h: Math.round(h), title, dpi: 96, layers: [], act: [], onMask: false, sel: null, lastSel: null, guides: { x: [], y: [] }, saved: [], past: [], at: -1, watch: () => {} }); this.base = null; }
  /* ---- layers ---- */
  *all() { yield* walk(this.layers); }
  find(id) { for (const [l] of this.all()) if (l.id === id) return l; return null; }
  home(id) { for (const [l, list, up] of this.all()) if (l.id === id) return { list, i: list.indexOf(l), up }; return null; }
  get top() { return this.find(this.act[0]) || null; }
  get picked() { const s = new Set(this.act), o = []; for (const [l, , up] of this.all()) if (s.has(l.id)) { let u = up, in_ = false; while (u) { if (s.has(u.id)) in_ = true; u = this.home(u.id).up; } if (!in_) o.push(l); } return o; }
  add(l, over = this.act[0]) { const h = over && this.home(over); if (h && h.list[h.i].type === "group" && h.list[h.i].open) h.list[h.i].kids.unshift(l); else if (h) { let i = h.i; while (i > 0 && h.list[i].clip && false) i--; h.list.splice(i, 0, l); } else this.layers.unshift(l); this.act = [l.id]; this.onMask = false; return l; }
  drop(ids = this.act) { for (const id of ids) { const h = this.home(id); if (h) h.list.splice(h.i, 1); } this.act = []; const f = this.layers[0]; if (f) this.act = [f.id]; }
  name(base) { let n = 0; for (const [l] of this.all()) { const m = l.name.match(new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?: (\\d+))?$")); if (m) n = Math.max(n, +m[1] || 1); } return n ? `${base} ${n + 1}` : base; }
  /* ---- what was done ---- */
  snap() { return { w: this.w, h: this.h, dpi: this.dpi, layers: copyTree(this.layers), sel: this.sel, act: [...this.act], onMask: this.onMask, guides: copyTree(this.guides), saved: [...this.saved] }; }
  put(s) { Object.assign(this, { w: s.w, h: s.h, dpi: s.dpi, layers: copyTree(s.layers), sel: s.sel, act: [...s.act], onMask: s.onMask, guides: copyTree(s.guides), saved: [...s.saved] }); }
  start(name = "Opened") { this.past = [{ name, state: this.snap(), pix: [], bytes: 0 }]; this.at = 0; this.watch(); }
  /* after a change: its name, and for painted pixels what was there before (pix: [{ bmp, x, y, was, now }]) */
  done(name, pix = [], same = null) {
    this.past.length = this.at + 1; const last = this.past[this.at], state = this.snap(); let bytes = pix.reduce((n, p) => n + (p.was.width * p.was.height + p.now.width * p.now.height) * 4, 0);
    if (same && last.same === same && !pix.length && this.at > 0) { last.state = state; this.watch(); return; }           // one drag of a slider is one step
    const had = new Set(); for (const [l] of walk(last.state.layers)) for (const b of [l.bmp, l.src, l.mask?.bmp]) if (b) had.add(b); for (const [l] of walk(state.layers)) for (const b of [l.bmp, l.src, l.mask?.bmp]) if (b && !had.has(b)) { had.add(b); bytes += b.w * b.h * 4; } if (state.sel && state.sel !== last.state.sel) bytes += state.sel.M.length;
    this.past.push({ name, state, pix, bytes, same }); this.at++; let sum = 0; for (const p of this.past) sum += p.bytes; while ((sum > LIMIT || this.past.length > 200) && this.at > 1) { sum -= this.past[1].bytes; const gone = this.past.shift(); this.past[0].pix = []; this.at--; void gone; } this.watch();
  }
  go(i) {
    i = Math.max(0, Math.min(this.past.length - 1, i)); if (i === this.at) return false; while (this.at > i) { const p = this.past[this.at]; for (const q of [...p.pix].reverse()) { q.bmp.x.putImageData(q.was, q.x, q.y); q.bmp.touch([q.x, q.y, q.x + q.was.width, q.y + q.was.height]); } this.at--; } while (this.at < i) { this.at++; for (const q of this.past[this.at].pix) { q.bmp.x.putImageData(q.now, q.x, q.y); q.bmp.touch([q.x, q.y, q.x + q.now.width, q.y + q.now.height]); } } this.put(this.past[i].state); this.watch(true); return true;
  }
  undo() { return this.go(this.at - 1); } redo() { return this.go(this.at + 1); }
  /* ---- selection ---- */
  select(M) { if (this.sel) this.lastSel = this.sel; this.sel = chosen(M, this.w, this.h); return this.sel; }
}

/* ---- keeping it in a file ---- */
const b64 = b => new Promise((y, n) => { const r = new FileReader(); r.onload = () => y(r.result); r.onerror = () => n(r.error); r.readAsDataURL(b); });
const codeOf = async b => { if (b.code && b.codeRev === b.rev) return b.code; const blob = b.blob || await new Promise((y, n) => b.c.toBlob(v => v ? y(v) : n(new Error("This picture is too large to be saved.")), "image/png")); b.codeRev = b.rev; return b.code = await b64(blob); };
const small = u => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, large = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
export async function pack(doc) {
  const bitmaps = {}, walkIn = async v => { if (v instanceof Bitmap) { if (!bitmaps[v.id]) bitmaps[v.id] = await codeOf(v); return { $b: v.id }; } if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await walkIn(x)); return o; } if (v && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = await walkIn(x); return o; } return v; };
  const layers = await walkIn(doc.layers); return { photo: 1, title: doc.title, w: doc.w, h: doc.h, dpi: doc.dpi, layers, bitmaps, guides: doc.guides, act: doc.act, saved: doc.saved.map(s => ({ name: s.name, M: small(S.pack(s.M)) })) };
}
export const picture = async href => { const r = await fetch(href), b = await r.blob(); return decode(b); };
export async function decode(blob) { let i; try { i = await createImageBitmap(blob); } catch { i = new Image(); i.src = URL.createObjectURL(blob); await i.decode(); } const w = i.width || i.naturalWidth, h = i.height || i.naturalHeight, b = new Bitmap(w, h); b.x.drawImage(i, 0, 0, w, h); if (i.close) i.close(); return b; }
export async function unpack(d) {
  if (!d || !Array.isArray(d.layers) || !(d.w > 0)) throw new Error("This is not a picture of the studio."); const B = {}; await Promise.all(Object.entries(d.bitmaps || {}).map(async ([id, href]) => { const b = await picture(href); b.id = id; b.code = href; b.codeRev = b.rev; B[id] = b; }));
  const back = v => Array.isArray(v) ? v.map(back) : v && typeof v === "object" ? (v.$b ? B[v.$b] || new Bitmap(1, 1) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)]))) : v, o = new Doc(d.w, d.h, d.title); o.dpi = d.dpi || 96; o.layers = back(d.layers); o.guides = d.guides || { x: [], y: [] }; o.act = (d.act || []).filter(id => o.find(id)); if (!o.act.length && o.layers[0]) o.act = [o.layers[0].id]; o.saved = (d.saved || []).map(s => ({ name: s.name, M: S.unpack(large(s.M), d.w * d.h) })); return o;
}

/* ---- new layers ---- */
export const pixels = (bmp, name = "Layer", x = 0, y = 0) => layer("pixel", name, { bmp, x, y });
export const placed = (bmp, name, m = I3()) => layer("smart", name, { src: bmp, m });
export const words = (text, more = {}) => layer("text", (text || "Text").split("\n")[0].slice(0, 30) || "Text", { text, font: "Segoe UI", size: 48, weight: 400, italic: false, align: "", lead: 1.2, track: 0, fill: { t: "solid", c: "#111827" }, stroke: null, boxw: 0, m: I3(), ...more });
export const form = (kind, w, h, more = {}) => layer("shape", more.name || kind, { kind, w, h, fill: { t: "solid", c: "#3D6BFF" }, stroke: null, m: I3(), ...more });
export const fromPicture = (bmp, title) => { const d = new Doc(bmp.w, bmp.h, title); d.layers = [pixels(bmp, "Background")]; d.act = [d.layers[0].id]; return d; };
export { Bitmap, canvas, cx, compose, boundsOf, move, mul };

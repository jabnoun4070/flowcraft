/* A stencil for sandblasting or cutting, in real millimetres, out of any picture: what is dark is blasted, the rest is film or plate and protects.
 * No page is needed: it runs in a worker (postMessage a job) and in the tests. A job is {dark: Float32Array 0..1, w, h, mm, options}.
 *   stencil(job) -> {W, H, paths:[{pts:[[x,y]…], hole}], bridges, thin, thinFilm, lost, specks, islands, cut, area}      everything in mm, y down
 *   toSVG(r)  toDXF(r)     DXF is the plain R12 form that every cutter reads: one unit is one millimetre, layer CUT, and layer FRAME for the outer border
 * How: the edge is followed between the pixels (their grey tells where it runs), so it is finer than a pixel. Pieces that would fall out are found, and joined
 * to the rest where the way is shortest. Widths are measured everywhere with a round disc, as a grain of sand or a knife would.                         */
export const VERSION = 1, PLAIN = { size: 300, margin: 15, level: .5, invert: false, flip: false, bridges: true, bridge: 3, per: 0, least: 1, widen: false };
const INF = 1e12;
/* Squared distance to the nearest marked pixel, and which one it is (Felzenszwalb and Huttenlocher). */
export function nearest(on, w, h) {
  const n = w * h, d = new Float32Array(n), src = new Int32Array(n), m = Math.max(w, h), f = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1), s = new Int32Array(m);
  for (let x = 0; x < w; x++) { let l = -1; for (let y = 0; y < h; y++) { const i = y * w + x; if (on[i]) l = y; d[i] = l < 0 ? INF : (y - l) ** 2; src[i] = l < 0 ? -1 : l * w + x; } l = -1; for (let y = h - 1; y >= 0; y--) { const i = y * w + x; if (on[i]) l = y; if (l >= 0 && (l - y) ** 2 < d[i]) { d[i] = (l - y) ** 2; src[i] = l * w + x; } } }
  for (let y = 0; y < h; y++) {
    const o = y * w; let k = -1; for (let q = 0; q < w; q++) { const g = d[o + q]; if (g >= INF) continue; f[q] = g; let a = -Infinity; while (k >= 0) { const p = v[k]; a = (g + q * q - f[p] - p * p) / (2 * (q - p)); if (a > z[k]) break; k--; a = -Infinity; } v[++k] = q; z[k] = a; z[k + 1] = Infinity; }
    if (k < 0) continue; for (let q = 0; q <= k; q++) s[q] = src[o + v[q]]; let j = 0; for (let q = 0; q < w; q++) { while (z[j + 1] < q) j++; d[o + q] = (q - v[j]) ** 2 + f[v[j]]; src[o + q] = s[j]; }
  }
  return { d, src };
}
/* Pieces: number of each pixel (0: not in one), with area and box. Diagonal neighbours count when `eight`. */
export function pieces(on, w, h, eight) {
  const n = w * h, id = new Int32Array(n), st = new Int32Array(n), P = [null];
  for (let i = 0; i < n; i++) if (on[i] && !id[i]) {
    const k = P.length, p = { k, n: 0, x0: w, y0: h, x1: 0, y1: 0, sx: 0, sy: 0, edge: false }; let t = 0; st[t++] = i; id[i] = k;
    while (t) { const j = st[--t], x = j % w, y = (j - x) / w; p.n++; p.sx += x; p.sy += y; if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x; if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y; if (!x || !y || x === w - 1 || y === h - 1) p.edge = true;
      for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { if (!a && !b || !eight && a && b || x + a < 0 || x + a >= w || y + b < 0 || y + b >= h) continue; const q = j + b * w + a; if (on[q] && !id[q]) { id[q] = k; st[t++] = q; } } }
    P.push(p);
  }
  return { id, P };
}
/* Places narrower than 2r pixels. A sharp corner or the point of a star is not one: there the width shrinks from wide enough to nothing. */
export function narrow(on, w, h, r) {
  const n = w * h, off = new Uint8Array(n); for (let i = 0; i < n; i++) off[i] = on[i] ? 0 : 1; const e = nearest(off, w, h).d, core = new Uint8Array(n), c = (r + .2) ** 2; let any = false; for (let i = 0; i < n; i++) if (on[i] && e[i] >= c) { core[i] = 1; any = true; }
  const d = any ? nearest(core, w, h).d : null, res = new Uint8Array(n), o = (r + .7) ** 2; for (let i = 0; i < n; i++) res[i] = on[i] && (!d || d[i] > o) ? 1 : 0;
  const { id, P } = pieces(res, w, h, true), far = new Float64Array(P.length), wide = new Float64Array(P.length), at = new Int32Array(P.length); for (let i = 0; i < n; i++) if (id[i]) { const k = id[i], f = d ? d[i] : INF; if (f > far[k]) far[k] = f; if (e[i] > wide[k]) { wide[k] = e[i]; at[k] = i; } }
  const keep = P.map((p, k) => p && Math.sqrt(far[k]) > 2 * r + 1 && (Math.sqrt(wide[k]) < .75 * r || Math.sqrt(far[k]) > 7 * r)); return { e, list: P.filter((p, k) => p && keep[k]).map(p => ({ x: at[p.k] % w + .5, y: Math.floor(at[p.k] / w) + .5, wide: Math.max(.5, 2 * Math.sqrt(wide[p.k]) - 1), box: [p.x0, p.y0, p.x1 + 1, p.y1 + 1] })), is: i => id[i] && keep[id[i]] };
}
const cap = v => v < -.5 ? -.5 : v > .5 ? .5 : v;
/* A round-ended band, or a disc, laid into the field. */
function band(F, w, h, x0, y0, x1, y1, r, film) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy; for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - r - 1)); y < Math.min(h, Math.max(y0, y1) + r + 2); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - r - 1)); x < Math.min(w, Math.max(x0, x1) + r + 2); x++) {
    const t = L ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L)) : 0, v = cap(r - Math.hypot(x - x0 - t * dx, y - y0 - t * dy)), i = y * w + x; if (film) { if (-v < F[i]) F[i] = -v; } else if (v > F[i]) F[i] = v; }
}
export function trace(F, w, h) {
  const next = new Int32Array(2 * w * h).fill(-1), H = (x, y) => 2 * (y * w + x), V = (x, y) => 2 * (y * w + x) + 1, on = (x, y) => F[y * w + x] > 0;       // H: between x and x+1; V: between y and y+1
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const a = on(x, y), b = on(x + 1, y), c = on(x + 1, y + 1), d = on(x, y + 1), k = a | b << 1 | c << 2 | d << 3; if (!k || k === 15) continue; const N = H(x, y), E = V(x + 1, y), S = H(x, y + 1), W = V(x, y), go = (p, q) => { next[p] = q; };       // what is blasted lies to the right of the way
    switch (k) { case 1: go(N, W); break; case 2: go(E, N); break; case 3: go(E, W); break; case 4: go(S, E); break; case 6: go(S, N); break; case 7: go(S, W); break; case 8: go(W, S); break; case 9: go(N, S); break; case 11: go(E, S); break; case 12: go(W, E); break; case 13: go(N, E); break; case 14: go(W, N); break; case 5: go(N, E); go(S, W); break; case 10: go(E, S); go(W, N); break; }
  }
  const out = [], pt = e => { const i = e >> 1, x = i % w, y = (i - x) / w, p = F[i], q = F[e & 1 ? i + w : i + 1], t = p === q ? .5 : p / (p - q); return e & 1 ? [x + .5, y + t + .5] : [x + t + .5, y + .5]; };
  for (let s = 0; s < next.length; s++) if (next[s] >= 0) { const L = []; let e = s; while (next[e] >= 0) { L.push(pt(e)); const q = next[e]; next[e] = -1; e = q; } if (L.length > 2) out.push(L); }
  return out;
}
export const areaOf = L => { let a = 0; for (let i = 0, j = L.length - 1; i < L.length; j = i++) a += L[j][0] * L[i][1] - L[i][0] * L[j][1]; return a / 2; };
/* Fewer points, never further than t from the line that was there. */
export function fewer(L, t) {
  const n = L.length; if (n < 5) return L; let a = 0, b = 0, m = -1; for (let i = 0; i < n; i++) { const d = (L[i][0] - L[0][0]) ** 2 + (L[i][1] - L[0][1]) ** 2; if (d > m) { m = d; b = i; } } m = -1; for (let i = 0; i < n; i++) { const d = (L[i][0] - L[b][0]) ** 2 + (L[i][1] - L[b][1]) ** 2; if (d > m) { m = d; a = i; } }
  const Q = L.slice(a).concat(L.slice(0, a + 1)), k = new Uint8Array(n + 1), st = [[0, (b - a + n) % n], [(b - a + n) % n, n]]; k[0] = k[n] = k[(b - a + n) % n] = 1;
  while (st.length) { const [p, q] = st.pop(); if (q - p < 2) continue; const [x, y] = Q[p], dx = Q[q][0] - x, dy = Q[q][1] - y, l = Math.hypot(dx, dy); let w = 0, at = 0; for (let i = p + 1; i < q; i++) { const ex = Q[i][0] - x, ey = Q[i][1] - y, u = l ? (ex * dx + ey * dy) / l : 0, d = !l || u < 0 ? Math.hypot(ex, ey) : u > l ? Math.hypot(Q[i][0] - Q[q][0], Q[i][1] - Q[q][1]) : Math.abs(ex * dy - ey * dx) / l; if (d > w) { w = d; at = i; } } if (w > t) { k[at] = 1; st.push([p, at], [at, q]); } }
  const R = []; for (let i = 0; i < n; i++) if (k[i]) R.push(Q[i]); return R.length > 2 ? R : L;
}
/* How many pixels one millimetre gets, for a drawing of that size. */
export const fine = (mmw, mmh, most = 7e6) => Math.min(10, Math.sqrt(most / Math.max(1, mmw * mmh)));

export function stencil({ dark, w: w0, h: h0, options }) {
  const O = { ...PLAIN, ...options }, S = w0 / O.size, m = Math.max(2, Math.ceil(O.margin * S)), extra = m / S - O.margin, w = w0 + 2 * m, h = h0 + 2 * m, n = w * h, F = new Float32Array(n).fill(-.5), px = v => v * S;
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) { const v = dark[y * w0 + (O.flip ? w0 - 1 - x : x)] - O.level; F[(y + m) * w + x + m] = cap(O.invert ? -v : v) || -1e-4; }
  const is = blast => { const u = new Uint8Array(n); for (let i = 0; i < n; i++) u[i] = F[i] > 0 === blast ? 1 : 0; return u; }, least = px(O.least), tiny = Math.max(2, .7 * least * least), R = { lost: 0, specks: 0, bridges: [], islands: 0 };
  { const { id, P } = pieces(is(true), w, h, true), go = P.map(p => p && p.n < tiny && Math.max(p.x1 - p.x0, p.y1 - p.y0) < 1.5 * least); R.specks = go.filter(Boolean).length; if (R.specks) for (let i = 0; i < n; i++) if (go[id[i]]) F[i] = -.5; }
  if (O.widen) { const q = narrow(is(true), w, h, least / 2), e = q.e, put = []; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (q.is(i) && Math.sqrt(e[i]) >= Math.sqrt(Math.max(e[i - 1], e[i + 1], e[i - w], e[i + w], e[i - w - 1], e[i - w + 1], e[i + w - 1], e[i + w + 1])) - .35) put.push(x, y); } for (let i = 0; i < put.length; i += 2) band(F, w, h, put[i], put[i + 1], put[i], put[i + 1], least / 2 + .1); }
  let film = is(false), C = pieces(film, w, h, false); { const go = C.P.map(p => p && !p.edge && p.n < tiny); R.lost = go.filter(Boolean).length; if (R.lost) { for (let i = 0; i < n; i++) if (go[C.id[i]]) F[i] = .5; film = is(false); C = pieces(film, w, h, false); } }
  const { id, P } = C, home = P.findIndex(p => p && p.edge); R.islands = P.length - 2; R.loose = [];
  if (O.bridges && R.islands > 0) join(); else if (R.islands > 0) R.loose = P.filter(p => p && !p.edge).map(p => ({ x: p.sx / p.n + .5, y: p.sy / p.n + .5 }));
  function join() {
    const { src } = nearest(film, w, h), own = P.map(() => []), all = new Map();                 // where the grounds of two pieces meet, the way between them is short
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x; if (film[i] && film[i + 1] && film[i + w]) continue; for (const j of [i + 1, i + w]) { const a = id[src[i]], b = id[src[j]]; if (a === b) continue; const p = src[i], q = src[j], ax = p % w, ay = Math.floor(p / w), bx = q % w, by = Math.floor(q / w), l = Math.hypot(ax - bx, ay - by), t = 2 * Math.atan2(by - ay, bx - ax), c = { a, b, ax, ay, bx, by, l, cost: l * (1 + .05 * Math.abs(Math.sin(t))) }, k = a < b ? a * P.length + b : b * P.length + a; own[a].push(c); own[b].push(c); const o = all.get(k); if (!o || c.cost < o.cost) all.set(k, c); } }
    const up = P.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, used = P.map(() => []), dir = (c, k) => { const p = P[k], a = c.a === k; return Math.atan2((a ? c.ay : c.by) - p.sy / p.n, (a ? c.ax : c.bx) - p.sx / p.n); }, lay = c => { R.bridges.push(c); for (const k of [c.a, c.b]) if (k !== home) used[k].push(dir(c, k)); };
    for (const c of [...all.values()].sort((a, b) => a.cost - b.cost)) { const a = top(c.a), b = top(c.b); if (a !== b) { up[a] = b; lay(c); } }
    const gap = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
    P.forEach((p, k) => { if (!p || p.edge) return; const big = Math.max(p.x1 - p.x0, p.y1 - p.y0) / S, want = O.per || (big < 15 ? 1 : big < 80 ? 2 : big < 200 ? 3 : 4), ideal = 2 * Math.PI / want; while (used[k].length < want) { let best = null, bc = Infinity; for (const c of own[k]) { const t = dir(c, k), s = Math.min(...used[k].map(u => gap(u, t))); if (s < ideal * .55) continue; const q = c.cost * (1 + .6 * Math.max(0, ideal - s) / ideal); if (q < bc) { bc = q; best = c; } } if (!best || best.l > 3 * Math.max(px(10), Math.min(...own[k].map(c => c.l)))) break; lay(best); } });
    const r = px(O.bridge) / 2; for (const c of R.bridges) { const l = c.l || 1, x = (c.bx - c.ax) / l * r * .6, y = (c.by - c.ay) / l * r * .6; band(F, w, h, c.ax - x, c.ay - y, c.bx + x, c.by + y, r, true); }
  }
  const thin = narrow(is(true), w, h, least / 2).list, thinFilm = narrow(is(false), w, h, least / 2).list, mm = v => v / S - extra, T = Math.max(.04, .12 / S), L = trace(F, w, h).map(l => fewer(l.map(([x, y]) => [mm(x), mm(y)]), T)).map(pts => ({ pts, area: areaOf(pts) })).filter(l => Math.abs(l.area) > .05);
  const spot = t => ({ x: mm(t.x), y: mm(t.y), wide: t.wide / S, box: t.box.map(mm) });
  return { W: O.size + 2 * O.margin, H: h0 / S + 2 * O.margin, paths: L.map(l => ({ pts: l.pts, hole: l.area < 0 !== (L[0] && outer(L) < 0) })), islands: R.islands, lost: R.lost, specks: R.specks, loose: R.loose.map(p => ({ x: mm(p.x), y: mm(p.y) })), bridges: R.bridges.map(c => ({ a: [mm(c.ax + .5), mm(c.ay + .5)], b: [mm(c.bx + .5), mm(c.by + .5)], l: c.l / S })), thin: thin.map(spot), thinFilm: thinFilm.map(spot), pixel: 1 / S,
    area: Math.abs(L.reduce((a, l) => a + l.area, 0)) / 100, cut: L.reduce((a, l) => a + l.pts.reduce((s, p, i) => s + Math.hypot(p[0] - l.pts[(i + 1) % l.pts.length][0], p[1] - l.pts[(i + 1) % l.pts.length][1]), 0), 0) / 1000 };
}
const outer = L => L.reduce((b, l) => Math.abs(l.area) > Math.abs(b) ? l.area : b, 0), f2 = v => String(+v.toFixed(3));
export const wayOf = r => r.paths.map(p => "M" + p.pts.map(q => f2(q[0]) + " " + f2(q[1])).join("L") + "Z").join("");
export function toSVG(r, lines) { return `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(r.W)}mm" height="${f2(r.H)}mm" viewBox="0 0 ${f2(r.W)} ${f2(r.H)}">\n<path id="FRAME" d="M0 0H${f2(r.W)}V${f2(r.H)}H0Z" fill="none" stroke="#0000ff" stroke-width="0.1"/>\n<path id="CUT" d="${wayOf(r)}" fill-rule="evenodd" ${lines ? 'fill="none" stroke="#ff0000" stroke-width="0.1"' : 'fill="#000000"'}/>\n</svg>\n`; }
export function toDXF(r) {
  const o = ["999", "FlowCraft stencil. One unit is one millimetre.", "0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "9", "$EXTMIN", "10", "0.0", "20", "0.0", "30", "0.0", "9", "$EXTMAX", "10", f2(r.W), "20", f2(r.H), "30", "0.0", "0", "ENDSEC", "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LTYPE", "70", "1", "0", "LTYPE", "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0.0", "0", "ENDTAB", "0", "TABLE", "2", "LAYER", "70", "2", "0", "LAYER", "2", "CUT", "70", "0", "62", "1", "6", "CONTINUOUS", "0", "LAYER", "2", "FRAME", "70", "0", "62", "5", "6", "CONTINUOUS", "0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
  const line = (pts, layer) => { o.push("0", "POLYLINE", "8", layer, "66", "1", "10", "0.0", "20", "0.0", "30", "0.0", "70", "1"); for (const [x, y] of pts) o.push("0", "VERTEX", "8", layer, "10", x.toFixed(4), "20", (r.H - y).toFixed(4), "30", "0.0"); o.push("0", "SEQEND", "8", layer); };
  line([[0, 0], [r.W, 0], [r.W, r.H], [0, r.H]], "FRAME"); for (const p of r.paths) line(p.pts, "CUT"); o.push("0", "ENDSEC", "0", "EOF"); return o.join("\r\n") + "\r\n";
}
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) self.onmessage = e => { try { self.postMessage({ id: e.data.id, r: stencil(e.data) }); } catch (x) { self.postMessage({ id: e.data.id, error: String(x && x.message || x) }); } };

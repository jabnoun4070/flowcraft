/* ============================================================
 * flowcraft-route.js — where an arrow goes
 *
 * An arrow that knows only its two ends runs through boxes and over other
 * arrows. This looks at the whole drawing, in four steps:
 *   1. the flow: do most arrows of this drawing go down, or to the right?
 *   2. the way: right angles, around every box, few bends (A* on the lines
 *      that lie beside and between the boxes)
 *   3. the places: arrows that arrive and leave on one side get a place each;
 *      arrows that fan out from one box in the same style share a trunk
 *   4. the lanes: two arrows never lie on each other; a label stands where it
 *      covers no box, no other label and no other arrow
 * No DOM: the same file runs in Node for the tests, and in Pro.
 * ============================================================ */
(function (root) {
const DIR = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }, BACK = { n: "s", s: "n", e: "w", w: "e" }, SIDES = ["n", "e", "s", "w"];
const ROOM = 16, BEND = 90, LANE = 12, NEAR = 48;

/* distance between two boxes, 0 when they touch */
const apart = (a, b) => Math.max(0, Math.max(b.x0 - a.x1, a.x0 - b.x1), Math.max(b.y0 - a.y1, a.y0 - b.y1));
const holds = (a, b) => a.x0 <= b.x0 + 1 && a.y0 <= b.y0 + 1 && a.x1 >= b.x1 - 1 && a.y1 >= b.y1 - 1;
const mid = b => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];

/** Which way the drawing runs: { axis:"y"|"x"|null, sign } from the arrows that can only be read one way. */
function flowOf(links, N) {
  let y = 0, x = 0, sy = 0, sx = 0;
  for (const l of links) {
    const a = N.get(l.a.id), b = N.get(l.b.id); if (!a || !b || a === b) continue;
    const gy = Math.max(b.y0 - a.y1, a.y0 - b.y1), gx = Math.max(b.x0 - a.x1, a.x0 - b.x1);
    if (gy > 0 && gx <= 0) { y++; sy += b.y0 >= a.y1 ? 1 : -1; } else if (gx > 0 && gy <= 0) { x++; sx += b.x0 >= a.x1 ? 1 : -1; }
  }
  if (x === y) return { axis: null, sign: 1 };
  return y > x ? { axis: "y", sign: sy < 0 ? -1 : 1 } : { axis: "x", sign: sx < 0 ? -1 : 1 };
}

/** What each side costs at both ends of one arrow. Zero is the side a person would take. */
function tastes(l, a, b, flow, used, outs) {
  const A = { n: 0, s: 0, e: 0, w: 0 }, B = { ...A }; if (!a || !b) return [A, B];
  const [ax, ay] = mid(a), [bx, by] = mid(b), dx = bx - ax, dy = by - ay, gy = Math.max(b.y0 - a.y1, a.y0 - b.y1), gx = Math.max(b.x0 - a.x1, a.x0 - b.x1);
  let axis = gy > 0 && gx <= 0 ? "y" : gx > 0 && gy <= 0 ? "x" : flow.axis || (Math.abs(dx) >= Math.abs(dy) ? "x" : "y");
  const both = gy > 0 && gx > 0, onward = axis === "y" ? dy * flow.sign > 0 : dx * flow.sign > 0, V = dy >= 0 ? "s" : "n", H = dx >= 0 ? "e" : "w", go = axis === "y" ? V : H, side = axis === "y" ? H : V;
  for (const s of SIDES) {
    const d = DIR[s]; if (d[0] * dx + d[1] * dy < 0) A[s] += 70; if (d[0] * dx + d[1] * dy > 0) B[s] += 70;
    if (flow.axis && !onward && (both || gy > 0 === (flow.axis === "y"))) continue;      // going back: any side that does not turn away
    const forked = a.diamond && both && outs > 1;                     // a decision leaves by its corners and drops into the next box
    const other = both ? 330 : 160;
    if (s !== (forked ? side : go)) A[s] += other;
    if (s !== BACK[go]) B[s] += forked && s === BACK[side] ? 40 : other;
  }
  const u = used.get(l.a.id), v = used.get(l.b.id);
  for (const s of SIDES) { if (u && u[s] & 2) A[s] += 60; if (v && v[s] & 1) B[s] += 60; }   // 1 = something leaves here, 2 = something arrives
  return [A, B];
}

/** The cheapest way with right angles. from/to: [{ x, y, side, cost, tip:[x,y] }]; walls: boxes that may not be entered. */
function way(from, to, walls, soft) {
  const xs = new Map(), ys = new Map(), put = (m, v, c) => { v = Math.round(v * 100) / 100; if (!m.has(v) || m.get(v) > c) m.set(v, c); };
  for (const p of [...from, ...to]) { const d = p.side && DIR[p.side]; put(xs, p.x, d && d[0] ? 0.06 : 0); put(ys, p.y, d && d[1] ? 0.06 : 0); }
  for (const w of walls) { put(xs, w.x0, 0.06); put(xs, w.x1, 0.06); put(ys, w.y0, 0.06); put(ys, w.y1, 0.06); }
  // the middle of the free space between two boxes, where a person would draw
  const S = soft; for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i], b = S[j];
    const gx = a.x1 < b.x0 ? (a.x1 + b.x0) / 2 : b.x1 < a.x0 ? (b.x1 + a.x0) / 2 : null, gy = a.y1 < b.y0 ? (a.y1 + b.y0) / 2 : b.y1 < a.y0 ? (b.y1 + a.y0) / 2 : null; if (gx !== null) put(xs, gx, i || j > 1 ? 0.03 : 0); if (gy !== null) put(ys, gy, i || j > 1 ? 0.03 : 0); }
  const X = [...xs.keys()].sort((a, b) => a - b), Y = [...ys.keys()].sort((a, b) => a - b), W = X.length, H = Y.length, cx = X.map(v => xs.get(v)), cy = Y.map(v => ys.get(v)), n = W * H;
  const stopH = new Uint8Array(n), stopV = new Uint8Array(n);          // the step to the right, the step down
  const first = (A, v) => { let a = 0, b = A.length; while (a < b) { const m = (a + b) >> 1; A[m] <= v ? a = m + 1 : b = m; } return a; };
  for (const w of walls) {
    const i0 = first(X, w.x0 + 0.02), j0 = first(Y, w.y0 + 0.02);
    for (let j = j0; j < H && Y[j] < w.y1 - 0.02; j++) for (let i = Math.max(0, i0 - 1); i < W - 1 && X[i] < w.x1 - 0.02; i++) stopH[j * W + i] = 1;
    for (let i = i0; i < W && X[i] < w.x1 - 0.02; i++) for (let j = Math.max(0, j0 - 1); j < H - 1 && Y[j] < w.y1 - 0.02; j++) stopV[j * W + i] = 1;
  }
  const at = p => first(Y, Math.round(p.y * 100) / 100 - 0.001) * W + first(X, Math.round(p.x * 100) / 100 - 0.001), D4 = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const goal = new Map(); for (const p of to) { const k = at(p), g = goal.get(k) || []; g.push(p); goal.set(k, g); }
  const best = new Float64Array(n * 4).fill(Infinity), prev = new Int32Array(n * 4).fill(-1), heap = [], src = new Map();
  const push = (f, s) => { let i = heap.length; heap.push([f, s]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= f) break; heap[i] = heap[p]; i = p; } heap[i] = [f, s]; };
  const pop = () => { const t = heap[0], e = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= e[0]) break; heap[i] = heap[c]; i = c; } heap[i] = e; } return t; };
  const left = i => { let m = Infinity; const x = X[i % W], y = Y[(i / W) | 0]; for (const p of to) m = Math.min(m, Math.abs(p.x - x) + Math.abs(p.y - y)); return m; };
  for (const p of from) { const k = at(p); for (let d = 0; d < 4; d++) { if (p.side && D4[d][0] === -DIR[p.side][0] && D4[d][1] === -DIR[p.side][1]) continue; const c = p.cost + (p.side && SIDES[d] !== p.side ? BEND : 0), s = k * 4 + d; if (c < best[s]) { best[s] = c; src.set(s, p); prev[s] = -1; push(c + left(k), s); } } }
  let end = -1, last = null, done = Infinity;
  while (heap.length) {
    const [f, s] = pop(); if (f >= done) break; const k = s >> 2, d = s & 3, g = best[s]; if (f > g + left(k) + 1e-6) continue;
    const hit = goal.get(k); if (hit) for (const p of hit) { if (p.side && DIR[p.side][0] === D4[d][0] && DIR[p.side][1] === D4[d][1]) continue; const c = g + p.cost + (p.side && SIDES[d] !== BACK[p.side] ? BEND : 0); if (c < done) { done = c; end = s; last = p; } }
    const i = k % W, j = (k / W) | 0;
    for (let e = 0; e < 4; e++) {
      if (e === ((d + 2) & 3)) continue; const [ux, uy] = D4[e], a = i + ux, b = j + uy; if (a < 0 || b < 0 || a >= W || b >= H) continue;
      if (ux ? stopH[j * W + Math.min(i, a)] : stopV[Math.min(j, b) * W + i]) continue;
      const len = Math.abs(X[a] - X[i]) + Math.abs(Y[b] - Y[j]), t = (b * W + a) * 4 + e, c = g + len * (1 + (ux ? cy[j] : cx[i])) + (e === d ? 0 : BEND);
      if (c < best[t] - 1e-9) { best[t] = c; prev[t] = s; if (src.has(t)) src.delete(t); push(c + left(b * W + a), t); }
    }
  }
  if (end < 0) return null;
  const P = []; let s = end; for (;;) { const k = s >> 2; P.push([X[k % W], Y[(k / W) | 0]]); if (prev[s] < 0) break; s = prev[s]; }
  return { P: P.reverse(), a: src.get(s), b: last, cost: done };
}

/** Points that lie on a straight line between their neighbours say nothing. */
function lean(P) {
  const o = []; for (const p of P) { const n = o.length; if (n && Math.abs(o[n - 1][0] - p[0]) < 0.05 && Math.abs(o[n - 1][1] - p[1]) < 0.05) continue;
    if (n > 1 && (Math.abs(o[n - 2][0] - o[n - 1][0]) < 0.05 && Math.abs(o[n - 1][0] - p[0]) < 0.05 || Math.abs(o[n - 2][1] - o[n - 1][1]) < 0.05 && Math.abs(o[n - 1][1] - p[1]) < 0.05)) o[n - 1] = p; else o.push(p); }
  return o;
}

const store = new Map();                                               // ways already found; a drag changes few of them

/**
 * nodes: [{ id, x0, y0, x1, y1, diamond? }]   links: [{ id, a, b, fixed?, look?, lw?, lh? }]
 *   pts: a way that was made by hand; it stays, and the others respect it
 *   a, b: { id, side?, t? } or { x, y };  fixed: the sides were chosen by hand;  look: arrows with one look may share a trunk;  lw, lh: size of the label
 * port(id, side, t) → { x, y } on the outline.   Answers Map(id → { pts, label:[x,y] | null, sides })
 */
function routeAll(nodes, all, port) {
  const links = all.filter(l => !l.pts), still = all.filter(l => l.pts && l.pts.length > 1);
  const N = new Map(nodes.map(n => [n.id, n])), out = new Map(), flow = flowOf(all, N), used = new Map(), outs = new Map();
  for (const l of all) if (l.a.id != null) outs.set(l.a.id, (outs.get(l.a.id) || 0) + 1);
  const mark = (id, s, bit) => { if (id == null || !s) return; let u = used.get(id); if (!u) used.set(id, u = { n: 0, e: 0, s: 0, w: 0 }); u[s] |= bit; };
  for (const l of all) if (l.fixed || l.pts) { mark(l.a.id, l.a.side, 1); mark(l.b.id, l.b.side, 2); }
  // the plain ones first: those that can only be read one way, then the slanting ones, then those that go back
  const rank = l => { const a = N.get(l.a.id), b = N.get(l.b.id); if (!a || !b) return 1; const gy = Math.max(b.y0 - a.y1, a.y0 - b.y1), gx = Math.max(b.x0 - a.x1, a.x0 - b.x1), [ax, ay] = mid(a), [bx, by] = mid(b), back = flow.axis && (flow.axis === "y" ? by - ay : bx - ax) * flow.sign < 0; return (back ? 4 : 0) + (gy > 0 && gx > 0 ? 1 : 0); };
  const order = links.map((l, i) => [rank(l), i, l]).sort((p, q) => p[0] - q[0] || p[1] - q[1]).map(e => e[2]);

  const find = (l, places, no) => {
    const a = N.get(l.a.id), b = N.get(l.b.id);
    const span = { x0: Math.min(a ? a.x0 : l.a.x, b ? b.x0 : l.b.x) - 260, y0: Math.min(a ? a.y0 : l.a.y, b ? b.y0 : l.b.y) - 260, x1: Math.max(a ? a.x1 : l.a.x, b ? b.x1 : l.b.x) + 260, y1: Math.max(a ? a.y1 : l.a.y, b ? b.y1 : l.b.y) + 260 };
    const pa = a || { x0: l.a.x, y0: l.a.y, x1: l.a.x, y1: l.a.y }, pb = b || { x0: l.b.x, y0: l.b.y, x1: l.b.x, y1: l.b.y };
    let near = nodes.filter(n => n !== a && n !== b && !holds(n, pa) && !holds(n, pb) && !(a && holds(a, n)) && !(b && holds(b, n)) && n.x1 > span.x0 && n.x0 < span.x1 && n.y1 > span.y0 && n.y0 < span.y1);
    if (near.length > 36) near = near.map(n => [Math.min(apart(n, pa), apart(n, pb)), n]).sort((p, q) => p[0] - q[0]).slice(0, 36).map(e => e[1]);
    const inside = a && b && (holds(a, b) || holds(b, a)), ab = a && b && !inside ? apart(a, b) : 1e9;
    const roomOf = (n, o) => { let r = Math.min(ROOM, ab / 2); for (const m of near) if (m !== o) { const d = apart(n, m); if (d > 0) r = Math.min(r, d / 2); } return Math.max(3, r); };
    const ra = a ? roomOf(a, b) : 0, rb = b ? roomOf(b, a) : 0, grow = (n, r) => ({ x0: n.x0 - r, y0: n.y0 - r, x1: n.x1 + r, y1: n.y1 + r });
    const walls = near.map(n => grow(n, Math.max(2, Math.min(ROOM, a ? apart(n, a) - ra : ROOM, b ? apart(n, b) - rb : ROOM)))); if (!inside) { if (a) walls.push(grow(a, ra)); if (b) walls.push(grow(b, rb)); }
    const [ta, tb] = l.fixed ? [null, null] : tastes(l, a, b, flow, used, outs.get(l.a.id) || 0);
    const ends = (e, n, r, taste, place) => { if (!n) return [{ x: e.x, y: e.y, side: null, cost: 0, tip: [e.x, e.y] }];
      return (l.fixed ? [e.side] : place ? [place.side] : SIDES.filter(s => !no || no[n === a ? 0 : 1] !== s)).map(s => { const p = port(e.id, s, l.fixed && e.t != null ? e.t : place ? place.t : 0.5), d = DIR[s]; return { side: s, cost: taste ? taste[s] : 0, tip: [p.x, p.y], x: d[0] ? (d[0] > 0 ? Math.max(n.x1, p.x) : Math.min(n.x0, p.x)) + d[0] * r : p.x, y: d[1] ? (d[1] > 0 ? Math.max(n.y1, p.y) : Math.min(n.y0, p.y)) + d[1] * r : p.y }; }); };
    const from = ends(l.a, a, ra, places ? null : ta, places && places[0]), to = ends(l.b, b, rb, places ? null : tb, places && places[1]);
    const key = JSON.stringify([from, to, walls.map(w => [w.x0, w.y0, w.x1, w.y1])]); let r = store.get(key);
    if (r === undefined) {
      // a box that lies on the first step of an arrow cannot be gone around
      const free = walls.filter((w, i) => i >= near.length || ![...from, ...to].some(p => p.x > w.x0 + 0.02 && p.x < w.x1 - 0.02 && p.y > w.y0 + 0.02 && p.y < w.y1 - 0.02));
      r = way(from, to, free, [...(a ? [a] : []), ...(b ? [b] : []), ...near]) || way(from, to, [], []) || null;
      if (store.size > 3000) for (const k of [...store.keys()].slice(0, 1000)) store.delete(k); store.set(key, r);
    }
    return r;
  };

  /* how often a way crosses those that are there; lying on another one counts a little, the lanes repair it */
  const cross = (r, l) => { let c = 0; const P = lean([r.a.tip, ...r.P, r.b.tip]);
    for (const [m, Q] of plan) { if (m.look === l.look && (l.a.id != null && m.a.id === l.a.id || l.b.id != null && m.b.id === l.b.id)) continue; const q = Q.line || (Q.line = lean([Q.a.tip, ...Q.P, Q.b.tip]));
      for (let i = 1; i < P.length; i++) for (let j = 1; j < q.length; j++) { const a = P[i - 1], b = P[i], e = q[j - 1], f = q[j], u = Math.abs(a[0] - b[0]) < 0.05, v = Math.abs(e[0] - f[0]) < 0.05;
        if (u !== v) { const [U, V] = u ? [[a, b], [e, f]] : [[e, f], [a, b]], x = U[0][0], y = V[0][1]; if (x > Math.min(V[0][0], V[1][0]) + 1 && x < Math.max(V[0][0], V[1][0]) - 1 && y > Math.min(U[0][1], U[1][1]) + 1 && y < Math.max(U[0][1], U[1][1]) - 1) c++; }
        else { const k = u ? 0 : 1; if (Math.abs(a[k] - e[k]) < 1 && Math.min(Math.max(a[1 - k], b[1 - k]), Math.max(e[1 - k], f[1 - k])) - Math.max(Math.min(a[1 - k], b[1 - k]), Math.min(e[1 - k], f[1 - k])) > 4) c += 0.15; } } }
    return c; };
  const plan = new Map(); for (const l of still) plan.set(l, { line: l.pts, still: true });
  for (const l of order) {
    let r = find(l, null); if (!r) continue;
    if (!l.fixed && links.length < 160) { let c = cross(r, l); if (c >= 1) { const w = r; for (const no of [[w.a.side, null], [null, w.b.side], [w.a.side, w.b.side]]) { const o = find(l, null, no); if (!o) continue; const k = cross(o, l); if (o.cost + k * 90 < r.cost + c * 90 - 1) { r = o; c = k; } } } }
    r = { ...r }; plan.set(l, r); if (!l.fixed) { mark(l.a.id, r.a.side, 1); mark(l.b.id, r.b.side, 2); } }

  /* the places on each side */
  const at = new Map(), seat = (l, w, e, P) => { if (e.id == null || !e_side(l, w)) return; const s = e_side(l, w), k = e.id + "|" + s; let g = at.get(k); if (!g) at.set(k, g = { id: e.id, side: s, list: [] }); g.list.push({ l, w, P }); };
  const e_side = (l, w) => { const r = plan.get(l); return r && !r.still && r[w].side; };
  for (const l of links) { const r = plan.get(l); if (!r) continue; const P = lean([r.a.tip, ...r.P, r.b.tip]); seat(l, "a", l.a, P); seat(l, "b", l.b, [...P].reverse()); }
  const places = new Map(links.map(l => [l, [null, null]])), trunk = new Map();
  for (const g of at.values()) {
    const n = N.get(g.id), up = g.side === "n" || g.side === "s", size = up ? n.x1 - n.x0 : n.y1 - n.y0, sets = new Map();
    for (const q of g.list) {
      if (q.l.fixed) { trunk.set(q.l.id + q.w, g.id + g.side + "!" + (q.w === "a" ? q.l.a.t : q.l.b.t) + q.w + (q.l.look || "")); continue; }
      const k = q.w + "|" + (q.l.look || ""), s = sets.get(k) || { k, list: [] }; s.list.push(q); sets.set(k, s);
    }
    const S = [...sets.values()];
    // which one stands left: the one that turns left; of two that turn the same way, the one that turns first stands outside
    for (const s of S) { let v = 0; for (const { P } of s.list) { const i = up ? 0 : 1, a = P[1] || P[0], b = P[2] || a, turn = Math.sign(b[i] - a[i]), leg = Math.abs(P[0][1 - i] - a[1 - i]); v += turn ? turn * (1e5 - Math.min(9e4, leg)) : Math.sign(a[i] - P[0][i]) * 10; } s.v = v / s.list.length; }
    const turn = g.side === "n" || g.side === "w" ? -1 : 1;                 // there and back between two boxes: two straight lines
    S.sort((a, b) => a.v - b.v || (a.k < b.k ? -turn : turn));
    const step = Math.min(26, size / (S.length + 1));
    S.forEach((s, i) => s.list.forEach(q => { places.get(q.l)[q.w === "a" ? 0 : 1] = { side: g.side, t: Math.max(0.06, Math.min(0.94, 0.5 + (i - (S.length - 1) / 2) * step / Math.max(1, size))) }; trunk.set(q.l.id + q.w, g.id + g.side + s.k); }));
  }
  /* two boxes nearly in line: a straight arrow is better than a small step. The end at a box moves, the point of a diamond stays */
  for (const l of links) { const [p, q] = places.get(l), a = N.get(l.a.id), b = N.get(l.b.id); if (!p || !q || !a || !b || p.side !== BACK[q.side] || a.diamond && b.diamond) continue;
    const up = p.side === "n" || p.side === "s", A = port(l.a.id, p.side, p.t), B = port(l.b.id, q.side, q.t), k = up ? "x" : "y", off = B[k] - A[k]; if (!off || Math.abs(off) > 22) continue;
    const e = b.diamond ? 0 : 1, m = e ? b : a, w = e ? "b" : "a", to = (e ? A : B)[k], lo = up ? m.x0 : m.y0, size = up ? m.x1 - m.x0 : m.y1 - m.y0, t = (to - lo) / size;
    if (t > 0.12 && t < 0.88 && size > 0 && links.filter(o => o !== l && trunk.get(o.id + w) === trunk.get(l.id + w)).length === 0) places.get(l)[e] = { side: (e ? q : p).side, t }; }

  const R = links.map(l => { const r = plan.has(l) ? find(l, places.get(l)) || plan.get(l) : null; return r && { l, P: lean([r.a.tip, ...r.P, r.b.tip]), sides: [r.a.side, r.b.side] }; }).filter(Boolean);
  for (const l of still) R.push({ l, P: l.pts.map(p => [p[0], p[1]]), sides: [l.a.side || null, l.b.side || null], still: true });

  /* the lanes: inner parts of different arrows that lie on each other are moved apart */
  const clear = (x0, y0, x1, y1, l) => nodes.every(n => n.id === l.a.id || n.id === l.b.id ? !(x1 > n.x0 + 1 && x0 < n.x1 - 1 && y1 > n.y0 + 1 && y0 < n.y1 - 1) || holds(n, { x0, y0, x1, y1 }) : holds(n, { x0, y0, x1, y1 }) || !(x1 > n.x0 - 3 && x0 < n.x1 + 3 && y1 > n.y0 - 3 && y0 < n.y1 + 3));
  /* Two arrows may lie on one line only if every way a reader could follow there is really an arrow: with 1→3 and 2→4 on one line, 1→4 and 2→3 must exist too. */
  const pairOf = l => l.a.id + '>' + l.b.id + '|' + (l.look || ''), ways = new Set(links.map(pairOf));
  const fair = (l, m) => l === m || l.a.id != null && l.a.id === m.a.id || l.b.id != null && l.b.id === m.b.id || ways.has(pairOf({ a: l.a, b: m.b, look: l.look })) && ways.has(pairOf({ a: m.a, b: l.b, look: l.look }));
  for (const ax of [0, 1]) {                                          // 0: upright parts (they share x), 1: level parts (they share y)
    const parts = []; for (const r of R) for (let i = 0; i < r.P.length - 1; i++) { const p = r.P[i], q = r.P[i + 1]; if (Math.abs(p[ax] - q[ax]) > 0.05 || Math.abs(p[1 - ax] - q[1 - ax]) < 0.05) continue; const lo = Math.min(p[1 - ax], q[1 - ax]), hi = Math.max(p[1 - ax], q[1 - ax]); parts.push({ r, i, v: p[ax], lo, hi, free: !r.still && i > 0 && i < r.P.length - 2, kin: [trunk.get(r.l.id + "a"), trunk.get(r.l.id + "b")].filter(Boolean) }); }
    parts.sort((a, b) => a.v - b.v || a.lo - b.lo); const seen = new Set();
    for (const s of parts) {
      if (seen.has(s)) continue; const set = [s]; seen.add(s);
      for (let k = 0; k < set.length; k++) for (const o of parts) if (!seen.has(o) && Math.abs(o.v - set[k].v) < LANE - 3 && o.lo < set[k].hi - 2 && o.hi > set[k].lo + 2) { seen.add(o); set.push(o); }
      if (set.length < 2) continue;
      // arrows of one trunk move as one
      const teams = []; for (const o of set) { const t = teams.find(t => t.every(e => fair(e.r.l, o.r.l)) && t.some(e => e.r === o.r || e.kin.some(k => o.kin.includes(k)) && Math.abs(e.v - o.v) < 0.1)); t ? t.push(o) : teams.push([o]); }
      if (teams.length < 2) continue;
      const lead = t => { let v = 0, n = 0; for (const o of t) { const P = o.r.P, a = P[o.i - 1], b = P[o.i + 2]; for (const e of [a, b]) if (e) { v += Math.max(-1, Math.min(1, (e[ax] - o.v) / 4)); n++; } } return n ? v / n : 0; };
      teams.sort((a, b) => lead(a) - lead(b) || a[0].lo - b[0].lo);
      const base = set.reduce((v, o) => v + o.v, 0) / set.length, held = teams.map(t => t.some(o => !o.free) ? t.find(o => !o.free).v : null);
      teams.forEach((t, k) => { if (held[k] !== null) return; const h = held.find(v => v !== null), hi = held.findIndex(v => v !== null); let v = h != null ? h + (k - hi) * LANE : base + (k - (teams.length - 1) / 2) * LANE;
        for (const w of [v, h != null ? h - (k - hi) * LANE : v, base]) if (t.every(o => ax ? clear(o.lo, w, o.hi, w, o.r.l) : clear(w, o.lo, w, o.hi, o.r.l))) { v = w; for (const o of t) { o.r.P[o.i][ax] = v; o.r.P[o.i + 1][ax] = v; } break; } });
    }
  }

  /* the labels */
  const segs = R.flatMap(r => r.P.slice(1).map((q, i) => ({ r, a: r.P[i], b: q }))), taken = [];
  const hits = (b, a, c) => Math.max(a[0], c[0]) > b.x0 && Math.min(a[0], c[0]) < b.x1 && Math.max(a[1], c[1]) > b.y0 && Math.min(a[1], c[1]) < b.y1, meet = (a, b) => a.x1 > b.x0 && a.x0 < b.x1 && a.y1 > b.y0 && a.y0 < b.y1;
  for (const r of R) {
    let label = null;
    if (r.l.lw) {
      let bc = Infinity; const hw = r.l.lw / 2, hh = r.l.lh / 2, total = r.P.slice(1).reduce((s, q, i) => s + Math.abs(q[0] - r.P[i][0]) + Math.abs(q[1] - r.P[i][1]), 0); let gone = 0;
      for (let i = 0; i < r.P.length - 1; i++) { const p = r.P[i], q = r.P[i + 1], len = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]), level = Math.abs(q[1] - p[1]) < 0.05;
        for (const f of [0.5, 0.38, 0.62, 0.26, 0.74, 0.14, 0.86]) { const x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f, b = { x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh }; let c = Math.abs(f - 0.5) * 30 + Math.abs((gone + len * f) / total - 0.5) * 60 - Math.min(len, 160) * 0.15;
          const free = len * (0.5 - Math.abs(f - 0.5)) - (level ? hw : hh); if (free < 8) c += (8 - free) * 4;          // the line must show on both sides
          for (const n of nodes) if (meet(b, n) && !holds(n, b)) c += 900; for (const t of taken) if (meet(b, t)) c += 700;
          for (const s of segs) if (s.r !== r && hits(b, s.a, s.b)) c += 260;
          if (c < bc) { bc = c; label = [x, y]; } }
        gone += len; }
      if (label) taken.push({ x0: label[0] - hw, y0: label[1] - hh, x1: label[0] + hw, y1: label[1] + hh });
    }
    out.set(r.l.id, { pts: r.P, label, sides: r.sides });
  }
  return out;
}

/** The path of an arrow, with soft bends if r > 0. */
function rounded(P, r) {
  const f = v => +v.toFixed(2); let d = `M${f(P[0][0])},${f(P[0][1])}`;
  for (let i = 1; i < P.length - 1; i++) { const a = P[i - 1], b = P[i], c = P[i + 1], u = Math.hypot(b[0] - a[0], b[1] - a[1]), v = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(r, u / 2, v / 2); if (!(k > 0.5)) { d += ` L${f(b[0])},${f(b[1])}`; continue; }
    d += ` L${f(b[0] - (b[0] - a[0]) / u * k)},${f(b[1] - (b[1] - a[1]) / u * k)} Q${f(b[0])},${f(b[1])} ${f(b[0] + (c[0] - b[0]) / v * k)},${f(b[1] + (c[1] - b[1]) / v * k)}`; }
  const e = P[P.length - 1]; return d + ` L${f(e[0])},${f(e[1])}`;
}
root.FCRoute = { routeAll, flowOf, rounded, lean };
})(typeof window !== "undefined" ? window : globalThis);

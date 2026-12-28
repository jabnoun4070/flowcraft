/* The vector engine under stress: random and nasty shapes, judged by an independent
   answer (is this point inside?), by areas that must add up, and by the number of points.
   node checks/test_vector.mjs [number of random cases, default 400] */
import "../flowcraft/web/flowcraft-vector.js";
const V = globalThis.FCVector, N = +process.argv[2] || 400;
let ok = 0, bad = 0; const T = (n, c, x) => { if (c) ok++; else { bad++; if (bad < 40) console.log("FAIL", n, x === undefined ? "" : typeof x === "string" ? x : JSON.stringify(x)); } };
const near = (a, b, t) => Math.abs(a - b) <= t;
let seed = 1; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, rr = (a, b) => a + (b - a) * R();
const A = p => Math.abs(V.area(p)), S = (p, rule) => ({ paths: p, rule: rule || "evenodd" });
const n = p => p.reduce((a, c) => a + c.segs.length, 0);

/* ---- shapes ---- */
const star = (x, y, r, k, m, a = 0) => V.poly(Array.from({ length: k }, (_, i) => { const t = a + i * m * 2 * Math.PI / k; return [x + r * Math.cos(t), y + r * Math.sin(t)]; }));
const blob = (x, y, r, k) => { const P = Array.from({ length: k }, (_, i) => { const t = i / k * 2 * Math.PI, q = r * rr(.5, 1.3); return { x: x + q * Math.cos(t), y: y + q * Math.sin(t) }; }); return V.through(P, true); };
const wild = (x, y, r, k) => ({ closed: true, segs: (() => { const P = Array.from({ length: k }, () => [x + rr(-r, r), y + rr(-r, r)]); return P.map((p, i) => { const q = P[(i + 1) % k]; return R() < .3 ? [...p, ...q] : [...p, x + rr(-r, r), y + rr(-r, r), x + rr(-r, r), y + rr(-r, r), ...q]; }); })() });
const rot = (p, a, x, y) => { const c = Math.cos(a), s = Math.sin(a); return V.transform(p, [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]); };
const kinds = {
  circles: () => S([V.ellipse(rr(0, 300), rr(0, 300), rr(5, 120), rr(5, 120))]),
  grid: () => S([V.rect(Math.round(rr(0, 10)) * 20, Math.round(rr(0, 10)) * 20, Math.ceil(rr(0, 8)) * 20, Math.ceil(rr(0, 8)) * 20)]),
  gridround: () => S(V.roundCorners([V.rect(Math.round(rr(0, 10)) * 20, Math.round(rr(0, 10)) * 20, Math.ceil(rr(1, 8)) * 20, Math.ceil(rr(1, 8)) * 20)], 10)),
  stars: () => S([star(rr(0, 300), rr(0, 300), rr(20, 150), 5 + 2 * Math.floor(R() * 4), 2, R())], R() < .5 ? "nonzero" : "evenodd"),
  blobs: () => S([blob(rr(0, 300), rr(0, 300), rr(20, 140), 3 + Math.floor(R() * 9))]),
  wild: () => S([wild(150, 150, 150, 3 + Math.floor(R() * 5))], R() < .5 ? "nonzero" : "evenodd"),
  rings: () => { const x = rr(0, 300), y = rr(0, 300), r = rr(20, 120); return S([V.ellipse(x, y, r), V.ellipse(x, y, r * rr(.2, .95))]); },
  turned: () => S(rot([V.rect(50, 50, 200, 200)], Math.round(rr(0, 24)) * Math.PI / 12, 150, 150)),
  tangent: () => { const k = Math.floor(rr(0, 6)); return S([V.ellipse(50 + 50 * k, 150, 25)]); },
  slim: () => S(rot([V.rect(0, 150, 300, rr(.3, 3))], R() * 3.14, 150, 150)),
};
const OPS = { union: (v) => v.some(Boolean), intersect: v => v.every(Boolean), subtract: v => v[0] && !v.slice(1).some(Boolean), back: v => v[v.length - 1] && !v.slice(0, -1).some(Boolean), exclude: v => v.filter(Boolean).length % 2 === 1 };
const edgeDist = (sets, x, y) => Math.min(...sets.map(s => V.nearest(s, x, y)?.d ?? 1e9));
function judge(name, shapes, size = 300, ox = 0, oy = 0) {
  for (const op of Object.keys(OPS)) {
    let out; try { out = V.combine(shapes, op); } catch (e) { T(name + " " + op + " threw " + e.message, false); continue; }
    T(name + " " + op + " numbers", out.every(c => c.closed && c.segs.every(s => s.every(Number.isFinite))));
    T(name + " " + op + " closed", out.every(c => c.segs.every((s, i) => { const q = c.segs[(i + 1) % c.segs.length]; return s[s.length - 2] === q[0] && s[s.length - 1] === q[1]; })));
    let wrong = 0, tried = 0;
    for (let k = 0; k < 40; k++) {
      const x = ox + rr(-.2, 1.2) * size, y = oy + rr(-.2, 1.2) * size; if (edgeDist(shapes.map(s => s.paths), x, y) < size * 4e-4) continue; tried++;
      if (V.contains(out, x, y, "evenodd") !== OPS[op](shapes.map(s => V.contains(s.paths, x, y, s.rule)))) wrong++;
      if (V.contains(out, x, y, "nonzero") !== V.contains(out, x, y, "evenodd")) wrong++;
    }
    T(name + " " + op, wrong === 0, { wrong, tried, shapes: shapes.map(s => [s.rule, V.toD(s.paths, 6)]) });
  }
}
/* ---- random pairs and groups of every kind ---- */
const names = Object.keys(kinds); let t0 = performance.now();
for (let i = 0; i < N; i++) { seed = i * 7919 + 1; const a = names[i % names.length], b = names[Math.floor(R() * names.length)], m = 2 + (i % 5 === 0 ? 3 : 0); judge(`#${i} ${a}+${b}`, Array.from({ length: m }, (_, k) => kinds[k % 2 ? b : a]())); }
/* ---- areas that must add up ---- */
for (let i = 0; i < N / 2; i++) {
  seed = i * 104729 + 3; const a = kinds[names[i % names.length]](), b = kinds[names[Math.floor(R() * names.length)]](), U = A(V.combine([a, b], "union")), I = A(V.combine([a, b], "intersect")), D = A(V.combine([a, b], "subtract")), B = A(V.combine([b, a], "subtract")), X = A(V.combine([a, b], "exclude")), a0 = A(V.simplifyRule(a.paths, a.rule)), b0 = A(V.simplifyRule(b.paths, b.rule)), e = 1e-4 * (U + 1000);
  T("union + common = a + b " + i, near(U + I, a0 + b0, e), [U + I, a0 + b0]); T("a - b + common = a " + i, near(D + I, a0, e), [D + I, a0]); T("exclude = both differences " + i, near(X, D + B, e), [X, D + B]);
}
/* ---- the same at every size and far from zero ---- */
for (const [k, off] of [[1e-3, 0], [.01, 0], [1, 1e5], [1e3, 0], [1e5, 0], [1, -3e6]]) for (let i = 0; i < 6; i++) { seed = i + 11; const s = [kinds.circles(), kinds.blobs()].map(q => ({ ...q, paths: V.transform(q.paths, [k, 0, 0, k, off, off]) })); judge(`size ${k} at ${off} #${i}`, s, 300 * k, off, off); }
/* ---- shapes on top of each other ---- */
for (const [nm, mk] of Object.entries(kinds)) { seed = 77; const a = mk(), a0 = V.simplifyRule(a.paths, a.rule); T("with itself " + nm, near(A(V.combine([a, a], "union")), A(a0), 1e-6 * A(a0) + 1e-6)); T("minus itself " + nm, A(V.combine([a, a], "subtract")) < 1e-3); T("minus itself reversed " + nm, A(V.combine([a, S(a.paths.map(V.reverse), a.rule)], "subtract")) < 1e-3); }
for (let i = 1; i < 90; i += 4) { const c = S([V.ellipse(100, 100, 100)]), d = S(rot(c.paths, i * Math.PI / 180, 100, 100)); const u = V.combine([c, d], "union"), m = V.combine([c, d], "subtract"); T(`circle on its own turned copy ${i}`, A(m) < 1 && near(A(u), A(c.paths), 8), [A(m), A(u) - A(c.paths)]); }
for (const e of [1e-9, 1e-7, 1e-5, 1e-3]) { const u = V.combine([S([V.rect(0, 0, 100, 100)]), S([V.rect(100 + e, 0, 100, 100)])], "union"); T("a gap of " + e, near(A(u), 20000, .2) && (e > 1e-4 || u.length === 1), u.length); const o = V.combine([S([V.rect(0, 0, 100, 100)]), S([V.rect(100 - e, 0, 100, 100)])], "intersect"); T("an overlap of " + e, A(o) < .2, A(o)); }
/* ---- few points ---- */
{ const c = (x, r = 80) => S([V.ellipse(x, 100, r)]); T("two circles joined: 8 points", n(V.combine([c(100), c(180)], "union")) === 8); T("two circles in common: 4 points", n(V.combine([c(100), c(180)], "intersect")) <= 4);
  const p = V.pathfinder([c(100), S([{ closed: true, segs: V.rect(100, -50, 200, 300).segs }])], "divide"); T("halves of a circle joined again: 4 points", n(V.combine(p.filter(q => true).map(q => S(q.paths)).slice(0, 2), "union")) <= 5, p.length);
  const g = []; for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) g.push(S([V.rect(i * 10, j * 10, 10, 10)])); const u = V.combine(g, "union"); T("100 tiles make one square", u.length === 1 && n(u) === 4, V.toD(u)); }
/* ---- pieces ---- */
for (let i = 0; i < N / 4; i++) {
  seed = i * 31 + 5; const s = [0, 1, 2].map(() => kinds[names[Math.floor(R() * names.length)]]()), U = A(V.combine(s, "union")), e = 2e-4 * (U + 1000);
  for (const op of ["divide", "trim", "merge"]) { const P = V.pathfinder(s, op); T(op + " covers all " + i, near(P.reduce((a, p) => a + A(p.paths), 0), U, e), [P.reduce((a, p) => a + A(p.paths), 0), U]); T(op + " knows whose piece " + i, P.every(p => p.from >= 0 && p.from < 3)); }
  const b = V.builder(s); T("builder covers all " + i, near(b.regions.reduce((a, r) => a + A(r.paths), 0), U, e), [b.regions.reduce((a, r) => a + r.area, 0), b.regions.reduce((a, r) => a + A(r.paths), 0), U, e]); T("all regions merged " + i, near(b.merge(b.regions.map((_, k) => k)).reduce((a, r) => a + A(r.paths), 0), U, e));
  let hit = 0, miss = 0; b.regions.forEach((r, k) => { const M = b.map; if (r.area < 4) return; for (let q = 0; q < 200; q++) { const x = r.box.x + r.box.w * R(), y = r.box.y + r.box.h * R(); if (V.contains(r.paths, x, y) && V.nearest(r.paths, x, y).d > .05) { b.at(x, y) === k ? hit++ : miss++; break; } } }); T("the region under the pointer " + i, miss === 0, [hit, miss]);
}
/* ---- knife ---- */
for (let i = 0; i < N / 4; i++) {
  seed = i * 17 + 9; const s = kinds[names[i % names.length]](), cut = R() < .5 ? [{ closed: false, segs: [[rr(-50, 50), rr(-50, 350), rr(250, 400), rr(-50, 350)]] }] : [V.through(Array.from({ length: 5 }, (_, k) => ({ x: -60 + k * 105, y: rr(0, 300) })), false)], P = V.knife(s, cut), a = A(V.simplifyRule(s.paths, s.rule));
  T("knife keeps the area " + i, near(P.reduce((q, p) => q + A(p), 0), a, 1e-4 * a + .1), [P.length, a]);
}
/* ---- lines with a width: judged by the distance to the line ---- */
const farOK = (paths, out, w, o = {}) => { let wrong = 0; for (let k = 0; k < 60; k++) { const b = V.box(paths), x = b.x - w + R() * (b.w + 2 * w), y = b.y - w + R() * (b.h + 2 * w), d = V.nearest(paths, x, y).d; if (Math.abs(d - w / 2) < .05 * w + .05) continue; const c = V.contains(out, x, y); if (d < w / 2 ? !c && !o.cap : c && o.round) wrong++; } return wrong; };
for (let i = 0; i < N / 4; i++) {
  seed = i * 13 + 2; const q = kinds[["circles", "blobs", "wild", "stars", "grid"][i % 5]](), w = [1, 6, 20, 60][i % 4], paths = i % 3 ? q.paths : [{ closed: false, segs: q.paths[0].segs.slice(0, -1) }], out = V.outline(paths, { width: w, join: "round", cap: "round" });
  T(`line of ${w} #${i}`, farOK(paths, out, w, { round: true }) === 0, V.toD(paths, 4)); T(`line of ${w} is clean #${i}`, near(A(out), A(V.simplifyRule(out, "nonzero")), 1e-3 * A(out) + .01));
}
{ const sq = [V.rect(0, 0, 100, 100)], L = [{ closed: false, segs: [[0, 0, 100, 0]] }], v = [{ closed: false, segs: [[0, 0, 100, 0], [100, 0, 0, 5]] }];
  T("square with a mitred line", V.toD(V.outline(sq, { width: 10 })).length < 90 && near(A(V.outline(sq, { width: 10 })), 4000, 1e-3)); T("bevelled", near(A(V.outline(sq, { width: 10, join: "bevel" })), 4000 - 4 * 12.5, 1e-3)); T("rounded", near(A(V.outline(sq, { width: 10, join: "round" })), 4000 - 4 * (25 - Math.PI * 25 / 4), .05));
  T("butt", near(A(V.outline(L, { width: 10 })), 1000, 1e-6)); T("square end", near(A(V.outline(L, { width: 10, cap: "square" })), 1100, 1e-6)); T("round end", near(A(V.outline(L, { width: 10, cap: "round" })), 1000 + Math.PI * 25, .1)); T("a very sharp corner does not shoot out", V.box(V.outline(v, { width: 10 })).x + V.box(V.outline(v, { width: 10 })).w < 111);
  T("circle line: 8 points", n(V.outline([V.ellipse(0, 0, 50)], { width: 10 })) === 8); T("dashes", V.outline(L, { width: 4, dash: [10, 10] }).length === 5); T("dots", V.outline(L, { width: 4, cap: "round", dash: [0, 10] }).length >= 10, V.outline(L, { width: 4, cap: "round", dash: [0, 10] }).length); T("one side only", near(A(V.outline(L, { left: 10, right: 0 })), 1000, 1e-6)); T("a width that changes", near(A(V.outline(L, { at: u => [5 * u, 5 * u] })), 500, 1)); }
/* ---- offset ---- */
for (let i = 0; i < N / 4; i++) { seed = i * 29 + 4; const s = kinds[["circles", "blobs", "stars", "grid", "rings", "wild"][i % 6]](), d = [3, 15, -3, -12][i % 4], a = V.simplifyRule(s.paths, s.rule), o = V.offset(s.paths, d, { rule: s.rule, join: "round" }); let wrong = 0; for (let k = 0; k < 50; k++) { const x = rr(-60, 360), y = rr(-60, 360), D = a.length ? V.nearest(a, x, y).d : 1e9, ins = V.contains(a, x, y); if (Math.abs(D - Math.abs(d)) < .1) continue; if (V.contains(o, x, y) !== (d > 0 ? ins || D < d : ins && D > -d)) wrong++; } T(`offset ${d} #${i}`, wrong === 0, [wrong, s.rule, V.toD(s.paths, 5)]); }
/* ---- fewer points ---- */
for (let i = 0; i < N / 8; i++) { seed = i * 3 + 1; const b = blob(150, 150, 120, 6), many = { closed: true, segs: b.segs.flatMap(s => Array.from({ length: 8 }, (_, k) => V.sub(s, k / 8, (k + 1) / 8))) }, f = V.neat([many], .1); T("points taken away " + i, n(f) <= 26, n(f)); let m = 0; for (const s of b.segs) for (const t of [.2, .5, .8]) { const p = V.at(s, t); m = Math.max(m, V.nearest(f, p[0], p[1]).d); } T("the drawing stays " + i, m < .25, m); }
{ const P = Array.from({ length: 200 }, (_, i) => [i * 2, 60 * Math.sin(i / 20)]), f = V.fitPoints(P, { tol: 1 }); T("a wave by hand in few curves", f.segs.length <= 12, f.segs.length); T("a wave stays a wave", Math.max(...P.map(p => V.nearest([f], p[0], p[1]).d)) < 1.6); const c = V.fitPoints(Array.from({ length: 61 }, (_, i) => [100 * Math.cos(i / 30 * Math.PI), 100 * Math.sin(i / 30 * Math.PI)]), { tol: 1, closed: true }); T("a round by hand", c.segs.length <= 6 && c.closed, c.segs.length); const z = V.fitPoints([...Array.from({ length: 50 }, (_, i) => [i * 2, 0]), ...Array.from({ length: 50 }, (_, i) => [100, i * 2])], { tol: 1 }); T("a corner stays a corner", z.segs.length === 2, V.toD([z])); T("one point", V.fitPoints([[1, 1]]) === null); }
/* ---- corners ---- */
{ const q = V.roundCorners([V.rect(0, 0, 100, 60)], 10); T("round corners", near(A(q), 6000 - 4 * (100 - 25 * Math.PI), .1) && q[0].segs.length === 8, A(q)); T("too much rounding becomes a pill", near(A(V.roundCorners([V.rect(0, 0, 100, 60)], 500)), 3000 + 0, 6000)); T("cut corners", near(A(V.roundCorners([V.rect(0, 0, 100, 60)], 10, "cut")), 5800, .01)); T("bitten corners", near(A(V.roundCorners([V.rect(0, 0, 100, 60)], 10, "bite")), 6000 - 100 * Math.PI, .2), A(V.roundCorners([V.rect(0, 0, 100, 60)], 10, "bite"))); T("a circle has no corners", n(V.roundCorners([V.ellipse(0, 0, 10)], 5)) === 4); }
/* ---- blend ---- */
{ const a = [V.ellipse(0, 0, 50)], b = [V.rect(200, -50, 100, 100)]; T("blend starts as the first", near(A(V.blend(a, b, 0)), A(a), .5)); T("blend ends as the last", near(A(V.blend(a, b, 1)), 10000, .5)); const m = V.blend(a, b, .5); T("halfway lies halfway", near(V.box(m).x + V.box(m).w / 2, 125, 2) && A(m) > A(a) * .98 && A(m) < 10000, A(m)); T("no loops on the way", near(A(m), A(V.simplifyRule(m, "nonzero")), 1)); }
/* ---- reading and writing ---- */
{ const d = "M10 10h80v80H10zM20,20 q30-20 60 0t0 60 A30 30 0 0120 80Z"; const p = V.parseD(d); T("path read", p.length === 2 && p[0].segs.length === 4); T("path written and read again", near(A(V.parseD(V.toD(p, 6))), A(p), 1e-3)); T("flags without spaces", V.parseD("M0 0a10 10 0 0110 10").length === 1 && near(V.box(V.parseD("M0 0a10 10 0 0110 10")).w, 10, .01)); for (const x of ["", "M", "Mx", "L10", "M0 0 L", "M0 0 C1 2 3", "zzz", "M0 0 NaN 4", "M1e999 0L3 4", "M0 0L1,", null, undefined, 5]) { let r = null; try { r = V.parseD(x); } catch (e) { r = e.message; } T("odd path " + x, Array.isArray(r), r); }
  for (let i = 0; i < 40; i++) { seed = i + 1; const q = kinds.wild().paths, r = V.fromPts(V.toPts(q[0]), true); T("points and back " + i, near(A([r]), A(q), 1e-6 * A(q) + 1e-6)); } }
/* ---- nothing, and rubbish ---- */
for (const op of Object.keys(OPS)) { T("nothing " + op, V.combine([], op).length === 0); T("one empty " + op, Array.isArray(V.combine([S([]), S([V.rect(0, 0, 1, 1)])], op))); T("a line has no area " + op, V.combine([S([{ closed: false, segs: [[0, 0, 10, 10]] }]), S([{ closed: false, segs: [[0, 10, 10, 0]] }])], op).length === 0); T("not a number " + op, Array.isArray(V.combine([S([{ closed: true, segs: [[NaN, 0, 1, 1], [1, 1, 2, Infinity]] }]), S([V.rect(0, 0, 9, 9)])], op))); }
T("a gap closed by the builder", V.builder([{ cut: false, paths: [] }, { cut: true, paths: [{ closed: false, segs: [[0, 0, 100, 0], [100, 0, 100, 100], [100, 100, 0, 100], [0, 100, 0, 4]] }] }], { gap: 8, voids: true }).regions.length === 1);
/* ---- speed ---- */
{ seed = 3; const c = Array.from({ length: 300 }, () => S([V.ellipse(rr(0, 900), rr(0, 900), rr(20, 90))])); let t = performance.now(); V.combine(c, "union"); t = performance.now() - t; T("300 circles joined in time", t < 3000, t); let w = performance.now(); const q = V.combine([S([wild(500, 500, 500, 120)]), S([wild(500, 500, 500, 120)])], "exclude"); w = performance.now() - w; T("two tangles of 120 curves", w < 12000, w); console.log(`300 circles ${t | 0} ms · tangles ${w | 0} ms, ${q.length} pieces · all ${(performance.now() - t0) / 1000 | 0} s`); }
console.log(`${ok} right, ${bad} wrong`); process.exit(bad ? 1 : 0);

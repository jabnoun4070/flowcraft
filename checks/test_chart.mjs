// The charts of Pro: statistics against known values, and every kind drawn whole at many sizes.
import "../flowcraft/web/flowcraft-chart.js"; import fs from "fs";
const C = globalThis.FCChart, wide = (t, z, b) => t.length * z * (b > 500 ? .6 : .56);
let good = 0, bad = 0; const ok = (c, n, m = "") => { c ? good++ : bad++; if (!c) console.log("FAIL", n, m); }, near = (a, b, t, n) => ok(Math.abs(a - b) <= t, n, a + " for " + b);

// Student's t, from the usual table
for (const [n, v] of [[1, 12.706], [4, 2.776], [10, 2.228], [30, 2.042], [40, 2.021], [60, 2.000], [120, 1.980]]) near(C.t95(n), v, .0015, "t95 for " + n);
// 2 4 4 4 5 5 7 9: mean 5, sample SD 2.13809, SEM 0.75593, half interval 1.78745
const D = { labels: Array(8).fill("A").concat("B", "B"), names: ["x"], vals: [[2, 4, 4, 4, 5, 5, 7, 9, 1, 3]] };
near(C.series(D, { err: "sd" }).list[0].v[0], 5, 1e-9, "mean"); near(C.series(D, { err: "sd" }).list[0].e[0], 2.13809, 1e-4, "SD"); near(C.series(D, { err: "sem" }).list[0].e[0], .75593, 1e-4, "SEM"); near(C.series(D, { err: "ci" }).list[0].e[0], 1.78745, 2e-3, "95% interval"); ok(C.series(D, { err: "sd" }).labels.join() === "A,B", "rows of one name become one"); ok(C.series(D, {}).labels.length === 10, "only when asked");
// errors found by the name of a column
for (const n of ["F1 sd", "F1 ±", "F1_std", "f1 (sem)", "F1 err", "F1 ci95", "±", "SD"]) { const r = C.series({ labels: ["a"], names: ["F1", n], vals: [[1], [.2]] }, {}); ok(r.list.length === 1 && r.list[0].e?.[0] === .2, "error column " + n); }
for (const n of ["Speed", "Cost", "Wednesday", "Precise", "F2 sd"]) ok(C.series({ labels: ["a"], names: ["F1", n], vals: [[1], [.2]] }, {}).list.length === 2, "no error column: " + n);
ok(C.series({ labels: ["a"], names: ["F1", "F1 sd"], vals: [[1], [.2]] }, { err: "none" }).list.length === 2, "error columns can be switched off");
{ const a = C.steps(0, 9.3); ok(a.lo === 0 && a.hi >= 9.3 && a.st === 2, "round steps", JSON.stringify(a)); const d = C.density([1, 2, 2, 3, 3, 3, 4, 4, 5]), area = d.slice(1).reduce((s, p, i) => s + (p[0] - d[i][0]) * (p[1] + d[i][1]) / 2, 0); ok(area > .8 && area <= 1, "a density has an area near 1", area); ok(d[0][0] === 1 && d.at(-1)[0] === 5, "and stays inside the numbers"); }
// a gap is a gap
{ const m = C.draw({ id: 1, kind: "line", w: 300, h: 200, fill: "#fff", err: "none" }, { labels: ["1", "2", "3", "4", "5"], names: ["a"], vals: [[1, 2, null, 3, 4]] }, wide); ok((m.match(/fill="none" stroke="#[0-9A-F]{6}" stroke-width="2"/g) || []).length === 2, "an empty cell breaks the line"); }
// every kind, many sizes, hard numbers: nothing undefined, nothing outside
const data = [["plain", { labels: ["Alpha", "Beta", "Gamma"], names: ["Before", "After"], vals: [[1, 5, 3], [2, 4, 6]] }], ["negative", { labels: ["a", "b", "c", "d"], names: ["x"], vals: [[-3, 5, -1.5, 0]] }], ["one", { labels: ["only"], names: ["x"], vals: [[7]] }], ["same", { labels: ["a", "b", "c"], names: ["x", "y"], vals: [[4, 4, 4], [4, 4, 4]] }], ["gaps", { labels: ["a", "b", "c", "d"], names: ["x", "y"], vals: [[null, 2, null, 4], [null, null, null, null]] }], ["huge", { labels: ["a very long name of a category", "another quite long name", "c"], names: ["<b>&\"", "y"], vals: [[1.2e9, 3e8, 5e9], [1, 2, 3]] }], ["tiny", { labels: ["a", "b", "c"], names: ["x"], vals: [[1e-5, 3e-5, 2e-5]] }], ["words", { labels: ["a", "b"], names: ["x"], vals: [[null, null]] }], ["many", { labels: Array.from({ length: 60 }, (_, i) => "row " + i), names: Array.from({ length: 9 }, (_, i) => "series " + i), vals: Array.from({ length: 9 }, (_, k) => Array.from({ length: 60 }, (_, i) => Math.sin(i / 5 + k) * 10)) }]];
let drawn = 0;
for (const [kind] of C.KINDS) for (const [name, d] of data) for (const [w, h] of [[330, 230], [90, 70], [900, 200], [160, 500]]) for (const o of [{}, { title: "A title", xTitle: "x", yTitle: "y", dataLabels: true, trend: true, points: true, curve: true, legPos: "right", ref: "2", refText: "chance", sig: "Alpha - Beta: **; a - b: *", norm: "both" }, { yLog: true, xNum: true, legPos: "ends", yMin: "1", pct: true, fs: 20, err: "ci" }]) {
  let m = ""; try { m = C.draw({ id: 1, kind, w, h, fill: "#fff", stroke: "none", legend: true, pal: "safe", ...o }, d, wide); } catch (e) { ok(false, `${kind} ${name} ${w}×${h}`, e.stack.split("\n").slice(0, 3).join(" ")); continue; }
  drawn++; const where = `${kind} ${name} ${w}×${h} ${Object.keys(o).length}`; ok(!/NaN|undefined|Infinity|null/.test(m), where + " is whole", (m.match(/.{40}(NaN|undefined|Infinity|null).{10}/) || [])[0]); ok(!/(width|height|r)="-/.test(m), where + " has no negative size", (m.match(/.{50}(width|height| r)="-.{10}/) || [])[0]); if (name === "huge") ok(!/<b>/.test(m), where + " writes names as text");
}
console.log(`${good} passed, ${bad} failed, ${drawn} charts drawn`); process.exit(bad ? 1 : 0);

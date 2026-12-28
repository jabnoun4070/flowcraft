// Colours as people see them, and the figure doctor: each fault is found once, repaired, and good drawings are left alone.
import "../flowcraft/web/flowcraft-colour.js"; import "../flowcraft/web/flowcraft-doctor.js"; import "../flowcraft/web/flowcraft-chart.js";
const C = globalThis.FCColour, D = globalThis.FCDoctor, P = globalThis.FCChart.PALETTES; let good = 0, bad = 0;
const ok = (c, n, m = "") => { c ? good++ : bad++; if (!c) console.log("FAIL", n, m); }, near = (a, b, t, n) => ok(Math.abs(a - b) <= t, n, a + " for " + b);
near(C.contrast("#000000", "#FFFFFF"), 21, .001, "black on white"); near(C.contrast("#777777", "#FFFFFF"), 4.478, .01, "the known grey"); near(C.lab("#FFFFFF")[0], 1, 1e-3, "white in OKLab"); near(C.lab("#FF0000")[0], .628, 2e-3, "red in OKLab"); near(C.lch("#0000FF")[2], 264.05, .3, "hue of blue");
for (const h of ["#0072B2", "#E69F00", "#A32E54", "#123456", "#FFFFFF", "#808080"]) { const v = C.ofLch(...C.lch(h)); ok(C.apart(v, h) < .012, "there and back " + h, v); }
for (const how of Object.keys(C.SEEN)) { ok(C.apart(C.seen("#FFFFFF", how), "#FFFFFF") < .02, how + " keeps white"); ok(C.apart(C.seen("#000000", how), "#000000") < .02, how + " keeps black"); ok((C.filter(how).match(/-?[\d.]+(?= )|1 0"/g) || []).length > 15, how + " filter"); }
ok(C.apart(C.seen("#B8860B", "deutan"), C.seen("#5B8C00", "deutan")) < C.apart("#B8860B", "#5B8C00") * .75, "red and green come together without green");
for (const [k, p] of Object.entries(P)) if (p.safe && k !== "grey" && k !== "steps") for (const how of ["deutan", "protan"]) { let w = 9; for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) w = Math.min(w, C.apart(C.seen(p.list[i], how), C.seen(p.list[j], how))); ok(w > .05, `palette ${k} stays apart, ${how}`, w.toFixed(3)); }
for (const [a, b] of [["#F2C94C", "#FFE9A8"], ["#8B93A5", "#EEF0F4"], ["#3D6BFF", "#1F3A5F"], ["#FFFFFF", "#FFF3D6"], ["#777777", "#777777"]]) { const v = C.readable(a, b); ok(C.contrast(v, b) >= 4.5, `readable ${a} on ${b}`, v); }
{ const used = ["#dce9f8", "#0b5c94", "#fcebc8", "#8a5700", "#1f2430", "#ffffff", "#5a6270"].map((color, i) => ({ color, count: 9 - i })), m = C.restyle(used, P.muted.list); ok(!m.has("#1f2430") && !m.has("#ffffff"), "ink and white stay"); ok(C.luminance(m.get("#dce9f8")) > .7 && C.luminance(m.get("#fcebc8")) > .7, "pale stays pale"); ok(Math.abs(C.lch(m.get("#dce9f8"))[2] - C.lch(m.get("#0b5c94"))[2]) < 14, "a family keeps one hue"); ok(C.apart(m.get("#0b5c94"), m.get("#8a5700")) > .1, "two families stay two"); }

const T = (id, x, y, w, h, o = {}) => ({ id, type: "rounded", x, y, w, h, rot: 0, fill: "#DCE9F8", stroke: "#0B5C94", text: "Word", fontSize: 14, tColor: "#1F2430", ...o });
const words = S => S.filter(q => q.text && !q.hidden).map(q => ({ id: q.id, w: q.text.length * q.fontSize * .55, h: q.fontSize * 1.2, px: q.fontSize, color: q.tColor, text: q.text })).map(t => { const q = S.find(q => q.id === t.id); return { ...t, x: q.x + q.w / 2 - t.w / 2, y: q.y + q.h / 2 - t.h / 2 }; });
const see = (S, L = [], page = null) => D.examine({ shapes: S, conns: L, texts: words(S), box: q => q, page, images: page ? { 90: 200 } : {}, colours: q => q.pal === "safe" ? P.safe.list.slice(0, q.n || 2) : q.use || [], fit() { for (const q of S) { q.x = Math.max(page.x, Math.min(q.x, page.x + page.w - q.w)); } } });
const calm = () => [T(1, 0, 0, 120, 40), T(2, 200, 0, 120, 40), T(3, 0, 100, 120, 40), T(4, 200, 100, 120, 40)], page = { x: -20, y: -20, w: 380, h: 200, bg: "#FFFFFF", mm: true };
ok(see(calm(), [{ id: 9, from: { shapeId: 1 }, to: { shapeId: 2 }, stroke: "#4A5468" }], page).length === 0, "a good drawing gets no remark", JSON.stringify(see(calm(), [], page).map(f => f.title)));
const once = (kind, S, L, pg, name = kind) => { const f = see(S, L, pg), hit = f.filter(q => q.kind === kind); ok(hit.length === 1, name + " is found", f.map(q => q.kind).join()); ok(f.length === 1, name + " and nothing else", f.map(q => q.kind).join()); if (hit[0]?.fix) { hit[0].fix(); const r = see(S, L, pg); ok(!r.some(q => q.kind === kind), name + " is repaired", r.map(q => q.title).join()); } return hit[0]; };
{ const S = calm(); S[0].fontSize = 5; const f = once("small", S, [], page); ok(f.bad && f.ids[0] === 1 && S[0].fontSize >= 8, "small: which one, and how large now", S[0].fontSize); }
{ const S = calm(); S.forEach(q => { q.fontSize = 8.4; }); ok(!see(S, [], page).some(f => f.kind === "small"), "6.3 points are allowed"); }
{ const S = calm(); S[1].tColor = "#9BB4CC"; once("contrast", S, []); ok(C.contrast(S[1].tColor, S[1].fill) >= 4.5, "contrast after the repair"); }
{ const S = calm(); S[2].fill = "none"; S[2].stroke = "none"; S[2].tColor = "#FFFFFF"; once("contrast", S, [], null, "white on the white page"); }
{ const S = calm(); S[3].text = "Far too many words for this small box"; once("leaves", S, []); }
{ const S = calm(); S.push(T(5, 30, 5, 60, 30, { text: "" })); once("covered", S, []); ok(S[S.length - 1].id === 1, "the covered one comes to the front"); }
{ const S = calm(); S[1].x = 300; once("edge", S, [], page); }
{ const S = calm(); S.push({ ...T(5, 0, 0, 120, 40) }); const L = [{ id: 9, from: { shapeId: 5 }, to: { shapeId: 2 }, stroke: "#4A5468" }], f = see(S, L).find(f => f.kind === "twice"); ok(f, "a duplicate is found"); f.fix(); ok(S.length === 4 && L[0].from.shapeId === 1, "it goes, and its arrow moves to the first"); }
{ const S = calm(); S[2].x = 3; once("line", S, []); ok(S[2].x === 0, "back in line", S[2].x); }
{ const S = calm(); S[2].w = 123; S[2].x = -1.5; once("size", S, []); ok(S[2].w === 120, "same width again"); }
{ const S = calm(), L = [{ id: 9, from: { shapeId: 1 }, to: { x: 194, y: 20 }, stroke: "#4A5468" }]; once("loose", S, L); ok(L[0].to.shapeId === 2 && L[0].to.side === "w", "the arrow holds the shape"); }
{ const S = calm(), L = [{ id: 9, from: { x: 125, y: 20 }, to: { x: 194, y: 20 }, stroke: "#4A5468" }]; ok(!see(S, L).length, "a free line between shapes is meant so"); }
{ const S = calm(), L = [{ id: 9, from: { shapeId: 1 }, to: { shapeId: 2 }, stroke: "#E8EAEE" }]; once("faint", S, L); }
{ const S = calm(); S[2].fontSize = 13.5; once("sizes", S, []); ok(S[2].fontSize === 14, "one size again"); }
{ const S = calm(); S.push({ id: 7, type: "chart", kind: "bar", x: 0, y: 200, w: 200, h: 100, use: ["#5B8C00", "#B8860B"], colors: ["x"] }); once("colours", S, []); ok(S[4].pal === "safe", "safe colours now"); for (let n = 2; n <= 8; n++){ S[4].n = n; const f = see(S, []); ok(!f.length, "the safe palette is accepted with " + n + " series", f.map(q => q.note).join()); } }
{ const S = calm(); S.push({ id: 90, type: "image", x: 100, y: 45, w: 250, h: 40, text: "" }); const f = see(S, [], page).find(f => f.kind === "dots"); ok(f && !f.fix, "a picture with 77 dots per inch is told, not touched"); }
console.log(`${good} passed, ${bad} failed`); process.exit(bad ? 1 : 0);

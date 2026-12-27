/* Boolean path operations: curve fidelity, multi-cutter subtraction, and the
 * planar-region groundwork for the Shape Builder.
 *
 * Correctness here is measured by SAMPLING: fill a grid, ask whether each point
 * should be solid, and compare against the even-odd evaluation of the result
 * rings. That catches wrong-winding and cancelled-hole bugs that a ring count
 * or an area total would sail straight past. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const B = win.FCBool;

// deterministic jitter so a flaky retry can't make the suite flaky
let seed = 7;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };

const circle = (cx, cy, r, n = 48) => {
  const out = [];
  for (let i = 0; i < n; i++) { const t2 = i / n * 2 * Math.PI + 0.013; out.push([cx + r * Math.cos(t2), cy + r * Math.sin(t2)]); }
  return out;
};
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
// grid comparison: `want(x,y)` is the truth, rings are the result
function audit(rings, want, box) {
  let wrongSolid = 0, wrongEmpty = 0, n = 0, skipped = 0;
  for (let y = box[1] + 2; y < box[3]; y += 2) for (let x = box[0] + 2; x < box[2]; x += 2) {
    const should = want(x, y);
    // Skip points sitting ON a boundary: clipping jitters one polygon by a
    // fraction of a pixel to escape degenerate vertex hits, so an edge point's
    // classification is genuinely ambiguous. Interior points are not.
    if (want(x - 0.5, y) !== should || want(x + 0.5, y) !== should
     || want(x, y - 0.5) !== should || want(x, y + 0.5) !== should) { skipped++; continue; }
    const is = B.pointInRings([x, y], rings);
    n++;
    if (is && !should) wrongSolid++;
    if (!is && should) wrongEmpty++;
  }
  return { wrongSolid, wrongEmpty, n, skipped };
}

/* ---------- curve fidelity ---------- */

t("flattening adapts to the size of the curve", () => {
  // a fixed step count under-samples a big arc and over-samples a small one
  const big = B.flattenCubic({ x: 0, y: 0 }, { x: 0, y: 552 }, { x: 552, y: 800 }, { x: 800, y: 800 }, 0.02);
  const small = B.flattenCubic({ x: 0, y: 0 }, { x: 0, y: 5.5 }, { x: 5.5, y: 8 }, { x: 8, y: 8 }, 0.02);
  a(big.length > small.length * 3, `big curve got ${big.length} points, small got ${small.length}`);
  a(small.length >= 2 && small.length < 20, `a tiny curve shouldn't need ${small.length} points`);
});

t("a flattened circle is accurate to a small fraction of a pixel", () => {
  const R = 100, cx = 150, cy = 150, k = 0.5522847498 * R;
  const arcs = [[[cx + R, cy], [cx + R, cy + k], [cx + k, cy + R], [cx, cy + R]],
                [[cx, cy + R], [cx - k, cy + R], [cx - R, cy + k], [cx - R, cy]],
                [[cx - R, cy], [cx - R, cy - k], [cx - k, cy - R], [cx, cy - R]],
                [[cx, cy - R], [cx + k, cy - R], [cx + R, cy - k], [cx + R, cy]]];
  const ring = [[cx + R, cy]];
  for (const [p0, c1, c2, p3] of arcs)
    B.flattenCubic({ x: p0[0], y: p0[1] }, { x: c1[0], y: c1[1] }, { x: c2[0], y: c2[1] }, { x: p3[0], y: p3[1] }, 0.02, ring);
  ring.pop();
  const err = Math.max(...ring.map(q => Math.abs(Math.hypot(q[0] - cx, q[1] - cy) - R)));
  a(err < 0.1, `flattened circle is off by ${err.toFixed(3)}px`);
});

t("refitted handles turn a clipped outline back into a real curve", () => {
  // THE BUG: results were emitted with hi/ho null, so however finely the input
  // was sampled the OUTPUT was a polyline — clipped circles came back faceted.
  const R = 100, cx = 150, cy = 150;
  const dense = circle(cx, cy, R, 256);
  const simp = B.rdp(dense.concat([dense[0]]), 0.35).slice(0, -1);
  a(simp.length < 110, `simplification kept ${simp.length} of 256 points — it barely simplified`);
  // straight lines between those points miss the circle by this much:
  let polyErr = 0;
  for (let i = 0; i < simp.length; i++) {
    const q = simp[i], r2 = simp[(i + 1) % simp.length];
    const m = [(q[0] + r2[0]) / 2, (q[1] + r2[1]) / 2];
    polyErr = Math.max(polyErr, Math.abs(Math.hypot(m[0] - cx, m[1] - cy) - R));
  }
  // ...and with handles refitted, the actual curve misses it by this much:
  const fitted = B.fitHandles(simp);
  let curveErr = 0;
  for (let i = 0; i < fitted.length; i++) {
    const q = fitted[i], r2 = fitted[(i + 1) % fitted.length];
    const pts = B.flattenCubic(
      { x: q.x, y: q.y },
      { x: q.x + (q.ho ? q.ho.x : 0), y: q.y + (q.ho ? q.ho.y : 0) },
      { x: r2.x + (r2.hi ? r2.hi.x : 0), y: r2.y + (r2.hi ? r2.hi.y : 0) },
      { x: r2.x, y: r2.y }, 0.01);
    for (const s of pts) curveErr = Math.max(curveErr, Math.abs(Math.hypot(s[0] - cx, s[1] - cy) - R));
  }
  a(curveErr < polyErr / 4, `refitting barely helped: polyline ${polyErr.toFixed(3)}px vs curve ${curveErr.toFixed(3)}px`);
  a(curveErr < 0.2, `refitted curve is off by ${curveErr.toFixed(3)}px`);
});

t("real corners stay sharp — a clipped rectangle doesn't get rounded", () => {
  const r = rect(0, 0, 100, 60);
  const dense = [];
  for (let i = 0; i < r.length; i++) {
    const q = r[i], n = r[(i + 1) % r.length];
    for (let k = 0; k < 12; k++) dense.push([q[0] + (n[0] - q[0]) * k / 12, q[1] + (n[1] - q[1]) * k / 12]);
  }
  const simp = B.rdp(dense.concat([dense[0]]), 0.35).slice(0, -1);
  const fitted = B.fitHandles(simp);
  const corners = fitted.filter(q => !q.hi && !q.ho);
  a(corners.length === 4, `expected 4 sharp corners, got ${corners.length}`);
});

/* ---------- subtraction ---------- */

t("two overlapping cutters remove their union, not their XOR", () => {
  const base = rect(0, 0, 200, 200);
  const c1 = circle(80, 100, 40), c2 = circle(120, 100, 40);
  const res = B.subtractAll([base], [c1, c2], rnd);
  const want = (x, y) => !(B.pointInPoly([x, y], c1) || B.pointInPoly([x, y], c2));
  const r = audit(res, want, [0, 0, 200, 200]);
  a(r.wrongSolid === 0, `${r.wrongSolid}/${r.n} points that should be cut away are still solid`);
  a(r.wrongEmpty === 0, `${r.wrongEmpty}/${r.n} points were removed that shouldn't have been`);
});

t("a cutter overlapping an EXISTING hole doesn't restore it", () => {
  // THE BUG, and the one that actually reproduced: the base's own holes were
  // appended to the result unchanged. With even-odd fill, a cutter overlapping
  // one of them flipped twice and the shared area came back SOLID — measured at
  // ~35% of the intended cut-away area. It bites the second time you subtract
  // from the same shape, which is the normal way of working.
  const outer = rect(0, 0, 200, 200);
  const hole = circle(85, 100, 45), cutter = circle(120, 100, 45);
  const res = B.subtractAll([outer, hole], [cutter], rnd);
  const want = (x, y) => !(B.pointInPoly([x, y], hole) || B.pointInPoly([x, y], cutter));
  const r = audit(res, want, [0, 0, 200, 200]);
  a(r.wrongSolid === 0, `${r.wrongSolid}/${r.n} of the cut-away area came back solid`);
  a(r.wrongEmpty === 0, `${r.wrongEmpty}/${r.n} solid area was wrongly removed`);
});

t("three chained cutters all bite", () => {
  const base = rect(0, 0, 240, 200);
  const cs = [circle(70, 100, 40), circle(110, 100, 40), circle(150, 100, 40)];
  const res = B.subtractAll([base], cs, rnd);
  const want = (x, y) => !cs.some(c => B.pointInPoly([x, y], c));
  const r = audit(res, want, [0, 0, 240, 200]);
  a(r.wrongSolid === 0 && r.wrongEmpty === 0, `wrong: ${r.wrongSolid} solid / ${r.wrongEmpty} empty of ${r.n}`);
});

t("identical cutters are idempotent", () => {
  const base = rect(0, 0, 200, 200), c = circle(100, 100, 50);
  const once = B.subtractAll([base], [c], rnd);
  const twice = B.subtractAll([base], [c, c], rnd);
  const want = (x, y) => !B.pointInPoly([x, y], c);
  for (const [name, res] of [["one cutter", once], ["the same cutter twice", twice]]) {
    const r = audit(res, want, [0, 0, 200, 200]);
    a(r.wrongSolid === 0 && r.wrongEmpty === 0, `${name}: ${r.wrongSolid} solid / ${r.wrongEmpty} empty wrong`);
  }
});

t("a cutter that misses the base changes nothing", () => {
  const base = rect(0, 0, 100, 100);
  const res = B.subtractAll([base], [circle(400, 400, 30)], rnd);
  const r = audit(res, (x, y) => B.pointInPoly([x, y], base), [0, 0, 100, 100]);
  a(r.wrongSolid === 0 && r.wrongEmpty === 0, "a distant cutter altered the shape");
});

t("a cutter that swallows the base leaves nothing", () => {
  const res = B.subtractAll([rect(80, 80, 40, 40)], [circle(100, 100, 90)], rnd);
  const r = audit(res, () => false, [60, 60, 140, 140]);
  a(r.wrongSolid === 0, `${r.wrongSolid} points survived a cutter that covers everything`);
});

/* ---------- union / intersect ---------- */

t("unionAll merges what touches and keeps what doesn't", () => {
  const touching = B.unionAll([circle(80, 100, 40), circle(120, 100, 40)], rnd);
  a(touching.length === 1, `overlapping circles produced ${touching.length} outlines`);
  const apart = B.unionAll([circle(50, 50, 20), circle(300, 300, 20)], rnd);
  a(apart.length === 2, `disjoint circles produced ${apart.length} outlines`);
});

t("union covers exactly the two inputs", () => {
  const c1 = circle(80, 100, 40), c2 = circle(120, 100, 40);
  const res = B.unionAll([c1, c2], rnd);
  const want = (x, y) => B.pointInPoly([x, y], c1) || B.pointInPoly([x, y], c2);
  const r = audit(res, want, [20, 40, 180, 160]);
  a(r.wrongSolid === 0 && r.wrongEmpty === 0, `wrong: ${r.wrongSolid} solid / ${r.wrongEmpty} empty of ${r.n}`);
});

t("intersect keeps only what every shape covers", () => {
  const c1 = circle(80, 100, 50), c2 = circle(120, 100, 50), c3 = circle(100, 130, 50);
  const res = B.intersectAll([[c1], [c2], [c3]], rnd);
  const want = (x, y) => B.pointInPoly([x, y], c1) && B.pointInPoly([x, y], c2) && B.pointInPoly([x, y], c3);
  const r = audit(res, want, [20, 40, 180, 200]);
  a(r.wrongSolid === 0 && r.wrongEmpty === 0, `wrong: ${r.wrongSolid} solid / ${r.wrongEmpty} empty of ${r.n}`);
});

t("intersecting shapes that don't overlap returns nothing", () => {
  a(B.intersectAll([[circle(0, 0, 20)], [circle(500, 500, 20)]], rnd).length === 0, "expected an empty result");
});

/* ---------- shapes with no area ---------- */

t("a line is reported as unusable instead of aborting the operation", () => {
  // BUG: shapeRings drops a 2-point open subpath, the caller saw an empty ring
  // set and bailed with "one of the shapes can't be combined" — so a stray line
  // in the selection killed the whole boolean.
  const line = [[0, 0], [100, 100]];                 // two points: no area
  const { usable, skipped } = B.usableRings([[rect(0, 0, 50, 50)], [line], [circle(20, 20, 10)]]);
  a(usable.length === 2, `expected 2 usable shapes, got ${usable.length}`);
  a(skipped.length === 1 && skipped[0] === 1, `wrong shape skipped: ${skipped}`);
  a(usable[0].index === 0 && usable[1].index === 2, "usable shapes lost their original positions");
});

t("degenerate rings are filtered: empty, single point, zero area", () => {
  const { usable, skipped } = B.usableRings([[], [[[5, 5]]], [[[0, 0], [10, 0], [20, 0]]], [rect(0, 0, 10, 10)]]);
  a(usable.length === 1 && usable[0].index === 3, `expected only the rect, got ${JSON.stringify(usable.map(u => u.index))}`);
  a(skipped.length === 3, `expected 3 skipped, got ${skipped.length}`);
});

/* ---------- planar arrangement (Shape Builder) ---------- */

t("two overlapping squares split into exactly three regions", () => {
  const arr = B.buildArrangement([rect(0, 0, 100, 100), rect(60, 60, 100, 100)]);
  a(arr.faces.length === 3, `expected 3 regions, got ${arr.faces.length}`);
  const areas = arr.faces.map(f => Math.round(Math.abs(f.area))).sort((x, y) => x - y);
  a(areas[0] === 1600 && areas[1] === 8400 && areas[2] === 8400, `wrong areas: ${areas.join(",")}`);
});

t("three overlapping circles give the seven Venn regions", () => {
  const arr = B.buildArrangement([circle(100, 100, 60), circle(150, 100, 60), circle(125, 145, 60)]);
  a(arr.faces.length === 7, `expected 7 regions, got ${arr.faces.length}`);
});

t("regions are ordered smallest first so a nested one is reachable", () => {
  const arr = B.buildArrangement([rect(0, 0, 100, 100), rect(60, 60, 100, 100)]);
  for (let i = 1; i < arr.faces.length; i++) a(arr.faces[i].area >= arr.faces[i - 1].area, "faces aren't sorted by area");
});

t("faceAt finds the region under the pointer, and nothing outside", () => {
  const arr = B.buildArrangement([rect(0, 0, 100, 100), rect(60, 60, 100, 100)]);
  const overlap = B.faceAt(arr, 80, 80), left = B.faceAt(arr, 20, 20), right = B.faceAt(arr, 140, 140);
  a(overlap >= 0 && left >= 0 && right >= 0, "a region was missed");
  a(new Set([overlap, left, right]).size === 3, "three different points hit the same region");
  a(B.faceAt(arr, 500, 500) === -1, "a point outside everything matched a region");
});

t("merging every region equals the union", () => {
  const c1 = circle(80, 100, 45), c2 = circle(120, 100, 45);
  const arr = B.buildArrangement([c1, c2]);
  const merged = B.mergeFaces(arr, arr.faces.map((_, i) => i));
  const want = (x, y) => B.pointInPoly([x, y], c1) || B.pointInPoly([x, y], c2);
  const r = audit(merged, want, [20, 40, 180, 160]);
  a(r.wrongSolid === 0 && r.wrongEmpty === 0, `wrong: ${r.wrongSolid} solid / ${r.wrongEmpty} empty of ${r.n}`);
});

t("merging just the overlap equals the intersection", () => {
  const c1 = circle(80, 100, 45), c2 = circle(120, 100, 45);
  const arr = B.buildArrangement([c1, c2]);
  const overlap = B.faceAt(arr, 100, 100);
  const merged = B.mergeFaces(arr, [overlap]);
  const want = (x, y) => B.pointInPoly([x, y], c1) && B.pointInPoly([x, y], c2);
  const r = audit(merged, want, [20, 40, 180, 160]);
  a(r.wrongSolid === 0 && r.wrongEmpty === 0, `wrong: ${r.wrongSolid} solid / ${r.wrongEmpty} empty of ${r.n}`);
});

t("dropping the overlap equals subtract — which is the point of the tool", () => {
  const c1 = circle(80, 100, 45), c2 = circle(120, 100, 45);
  const arr = B.buildArrangement([c1, c2]);
  const overlap = B.faceAt(arr, 100, 100);
  const leftOnly = B.faceAt(arr, 45, 100);
  const merged = B.mergeFaces(arr, [leftOnly]);
  a(overlap !== leftOnly, "precondition: those should be different regions");
  const want = (x, y) => B.pointInPoly([x, y], c1) && !B.pointInPoly([x, y], c2);
  const r = audit(merged, want, [20, 40, 180, 160]);
  a(r.wrongSolid === 0 && r.wrongEmpty === 0, `wrong: ${r.wrongSolid} solid / ${r.wrongEmpty} empty of ${r.n}`);
});

t("regions touching only at a corner stay as separate outlines", () => {
  // picking any boundary edge at a shared node fuses the two loops into a
  // figure-eight; the walk has to take the angularly next one
  const arr = B.buildArrangement([rect(0, 0, 100, 100), rect(60, 60, 100, 100)]);
  const a1 = B.faceAt(arr, 20, 20), a2 = B.faceAt(arr, 140, 140);
  const merged = B.mergeFaces(arr, [a1, a2]);
  a(merged.length === 2, `expected 2 separate outlines, got ${merged.length}`);
  for (const r of merged) a(Math.round(Math.abs(B.polyArea(r))) === 8400, "an outline has the wrong area");
});

t("a shape drawn inside another is detected as nested", () => {
  const arr = B.buildArrangement([circle(100, 100, 60), circle(100, 100, 30)]);
  a(arr.faces.length === 2, `expected 2 regions, got ${arr.faces.length}`);
  const inner = B.faceAt(arr, 100, 100), outer = B.faceAt(arr, 100, 55);
  a(inner !== outer, "the hole and the ring are the same region");
  a(arr.faces[inner].parent === outer, "nesting wasn't detected");
  a(arr.faces[outer].children.includes(inner), "the parent doesn't list its child");
});

t("selecting the ring but not the hole keeps the hole open", () => {
  // nested shapes share no edges, so edge cancellation can never find the hole
  const arr = B.buildArrangement([circle(100, 100, 60), circle(100, 100, 30)]);
  const merged = B.mergeFaces(arr, [B.faceAt(arr, 100, 55)]);
  a(B.pointInRings([100, 100], merged) === false, "the hole filled in");
  a(B.pointInRings([100, 55], merged) === true, "the ring itself vanished");
});

t("selecting the ring AND the hole gives a solid disc", () => {
  const arr = B.buildArrangement([circle(100, 100, 60), circle(100, 100, 30)]);
  const merged = B.mergeFaces(arr, [0, 1]);
  a(B.pointInRings([100, 100], merged) === true, "the middle punched out when both were chosen");
  a(B.pointInRings([100, 55], merged) === true, "the ring vanished");
});

t("selecting only the inner shape gives just that shape", () => {
  const arr = B.buildArrangement([circle(100, 100, 60), circle(100, 100, 30)]);
  const merged = B.mergeFaces(arr, [B.faceAt(arr, 100, 100)]);
  a(B.pointInRings([100, 100], merged) === true, "the inner shape is empty");
  a(B.pointInRings([100, 55], merged) === false, "the outer ring came along too");
});

t("an empty selection merges to nothing, and junk indices are ignored", () => {
  const arr = B.buildArrangement([rect(0, 0, 50, 50)]);
  a(B.mergeFaces(arr, []).length === 0, "an empty selection produced rings");
  a(Array.isArray(B.mergeFaces(arr, [99, -1])), "out-of-range indices threw");
});

t("the arrangement of a single shape is that shape", () => {
  const arr = B.buildArrangement([circle(50, 50, 25)]);
  a(arr.faces.length === 1, `expected 1 region, got ${arr.faces.length}`);
  a(Math.abs(Math.abs(arr.faces[0].area) - Math.PI * 625) < 20, "the area is wrong");
});

t("building an arrangement is fast enough to run on hover", () => {
  const shapes = [];
  for (let i = 0; i < 6; i++) shapes.push(circle(100 + 40 * Math.cos(i), 100 + 40 * Math.sin(i), 55, 64));
  const t0 = Date.now();
  const arr = B.buildArrangement(shapes);
  const ms = Date.now() - t0;
  a(arr.faces.length > 10, `expected many regions, got ${arr.faces.length}`);
  a(ms < 2000, `took ${ms}ms for 6 circles — too slow to feel interactive`);
});

/* ---------- Pro wiring ---------- */

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

t("the engine is inlined into Pro in its own scope", () => {
  const mod = readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8").replace(/\s+$/, "");
  a(pro.includes(mod), "flowcraft-pro.html has drifted — run: node tools/sync-inline.mjs");
  a(/const FCBool = window\.FCBool;/.test(pro), "FCBool isn't bound");
});

t("curves are flattened in WORLD space, not in normalised local space", () => {
  // THE REGRESSION: points are stored 0..1 relative to the shape box, and the
  // flatness tolerance is a DISTANCE. Measured against normalised coordinates
  // it scales with the shape, so on a 300px circle a sub-pixel tolerance
  // became tens of pixels — the circle came out as an octagon, 61.8px off.
  a(/const W = p => \{ const w = pL2W\(s, p\.x, p\.y\); return \{ x:w\.x, y:w\.y \}; \};/.test(pro),
    "no world-space conversion before flattening");
  a(/FCBool\.flattenCubic\(A, W\(c1\), W\(c2\), Bw,/.test(pro), "control points aren't converted to world space");
  a(/return out;\s*\/\/ already world-space/.test(pro), "the ring is still being transformed after flattening");
  a(!/return out\.map\(p => \{ const w = pL2W\(s, p\[0\], p\[1\]\)/.test(pro), "the old post-transform is still there");
});

t("a 300px circle flattens to a smooth outline, not an octagon", () => {
  const K = 0.5522847498, R = 150, c = 150;
  const quarter = (p0, c1, c2, p3) => B.flattenCubic(p0, c1, c2, p3, 0.02, ring);
  const ring = [[c + R, c]];
  quarter({ x: c + R, y: c }, { x: c + R, y: c + K * R }, { x: c + K * R, y: c + R }, { x: c, y: c + R });
  quarter({ x: c, y: c + R }, { x: c - K * R, y: c + R }, { x: c - R, y: c + K * R }, { x: c - R, y: c });
  quarter({ x: c - R, y: c }, { x: c - R, y: c - K * R }, { x: c - K * R, y: c - R }, { x: c, y: c - R });
  quarter({ x: c, y: c - R }, { x: c + K * R, y: c - R }, { x: c + R, y: c - K * R }, { x: c + R, y: c });
  a(ring.length > 60, `only ${ring.length} points for a 300px circle — that's a polygon`);
  const err = Math.max(...ring.map(q => Math.abs(Math.hypot(q[0] - c, q[1] - c) - R)));
  a(err < 0.2, `a 300px circle is off by ${err.toFixed(2)}px`);
});

t("flattening is adaptive, not a fixed step count", () => {
  a(!/function subpathRing\(s, sp, steps=14\)/.test(pro), "the fixed 14-step flattener is still there");
  a(/FCBool\.flattenCubic\(A, W\(c1\), W\(c2\), Bw, tol == null \? 0\.02 : tol\)/.test(pro), "not using adaptive flattening");
});

t("results keep their curves", () => {
  a(!/hi:null, ho:null \}\)\)\s*\}\)\)\.filter/.test(pro), "results are still emitted as bare points");
  a(/FCBool\.fitHandles\(simp, \{ cornerDeg: 32 \}\)/.test(pro), "handles aren't refitted");
});


t("a line no longer aborts the whole operation", () => {
  a(!/One of the shapes can't be combined/.test(pro), "the old abort message is still there");
  a(/FCBool\.usableRings\(rawSets\)/.test(pro), "shapes without area aren't filtered");
  a(/Skipped \$\{skipped\.length\}/.test(pro), "skipped shapes aren't reported");
  a(/const gone = new Set\(usedShapes\.slice\(1\)/.test(pro), "skipped shapes would be deleted anyway");
});


/* ==================================================================
   Union with holes, and where a combined shape's colour comes from.
   Both reported from the browser after outlining two borders.
   ================================================================== */

const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grabAt = (n, from) => {
  const i = proSrc.indexOf(`function ${n}(`, from || 0);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (proSrc[j] === "{") d++; else if (proSrc[j] === "}") { d--; if (!d) break; } j++; }
  return proSrc.slice(i, j + 1);
};
const afterEngine = proSrc.indexOf("function shapeRings(");
const unionMod = new Function("FCBool", [
  grabAt("combineRingSets"), grabAt("operandsOf"), grabAt("faceInteriorPoint"), grabAt("islandInteriorPoint"),
  grabAt("pointInPoly", afterEngine), grabAt("polyArea", afterEngine),
  "const unionRingSets = sets => combineRingSets(sets.map(rs => [rs]), \"union\");",
  "return { unionRingSets, combineRingSets, pointInPoly };",
].join("\n"))(B);

const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const band = (x, y, w, h, t) => [box(x, y, w, h), box(x + t, y + t, w - 2*t, h - 2*t)];
const evenOdd = (pt, rings) =>
  rings.reduce((c, r) => c + (unionMod.pointInPoly(pt, r) ? 1 : 0), 0) % 2 === 1;

/* Grid-compare a union against the ground truth "inside at least one shape",
   where each shape is judged even-odd over its own rings so its holes are
   outside it. */
function unionAgrees(ringSets, x0, x1, y0, y1) {
  const res = unionMod.unionRingSets(ringSets);
  let bad = 0, stray = 0, n = 0;
  for (let x = x0; x < x1; x += 3) for (let y = y0; y < y1; y += 3) {
    n++;
    const want = ringSets.some(rs => evenOdd([x, y], rs));
    const got = res ? evenOdd([x, y], res) : false;
    if (want !== got) bad++;
    if (!want && got) stray++;
  }
  return { rings: res ? res.length : 0, bad, stray, n };
}

t("all four operations go through one shape-area definition", () => {
  /* subtract and intersect used to call FCBool.subtractAll / intersectAll, which
     work ring by ring. That's the bug that made an outlined stroke cancel
     against its own fill. All four now share combineRingSets, so they cannot
     drift apart again. */
  const body = grabAt("booleanCombine");
  for (const op of ["union", "intersect", "subtract", "exclude"])
    a(new RegExp(`combineRingSets\\(operandsOf\\(usedShapes, ringSets\\), "${op}"\\)`).test(body),
      `${op} doesn't go through combineRingSets`);
  a(!/FCBool\.subtractAll|FCBool\.intersectAll/.test(body), "a ring-by-ring engine call is back");
  a(!/result = ringSets\.flat\(\);/.test(body), "exclude is flattening rings again");
});

t("union keeps the holes — two overlapping borders don't merge into a blob", () => {
  /* THE BUG: union merged the BIGGEST ring of each shape pairwise and threw the
     rest away, so every hole was discarded. Union two outlined borders and you
     got a filled slab — measured at 3,856 grid samples painted where neither
     border was. */
  const r = unionAgrees([band(0, 0, 400, 220, 30), band(300, 120, 260, 260, 30)], -60, 620, -60, 440);
  a(r.stray === 0, `${r.stray} samples painted where neither border was — the holes were dropped`);
  a(r.bad === 0, `${r.bad} of ${r.n} samples disagree with the union of the two borders`);
  a(r.rings >= 4, `${r.rings} ring(s) — a union of two borders needs its holes back`);
});

t("union of shapes that DON'T touch still returns both", () => {
  /* mergeFaces cancels shared edges and can only do that between faces that
     touch; handed two separate components at once it returns nothing. The old
     pairwise code special-cased that. Getting this wrong made two distant
     borders vanish entirely. */
  const r = unionAgrees([band(0, 0, 100, 100, 20), band(400, 0, 100, 100, 20)], -40, 560, -40, 160);
  a(r.rings === 4, `${r.rings} ring(s) — two disjoint borders should give 2 outers + 2 holes`);
  a(r.bad === 0, `${r.bad} of ${r.n} samples disagree`);
});

t("booleanCombine's Union actually routes through unionRingSets", () => {
  /* The three tests above exercise unionRingSets directly, so they cannot see
     whether the Union button still uses it. Reverting booleanCombine to the old
     pairwise merge left all of them green — that gap is what this closes. */
  const body = grabAt("booleanCombine");
  a(/combineRingSets\(operandsOf\(usedShapes, ringSets\), "union"\)/.test(body),
    "Union isn't going through combineRingSets, so it can drop holes again");
  a(!/polyBool\(polys\[j\], B, "union"\)/.test(body),
    "the old pairwise merge on the biggest ring is back");
});

t("union of two plain overlapping rectangles is still one ring", () => {
  const r = unionAgrees([[box(0, 0, 200, 200)], [box(120, 60, 200, 200)]], -40, 380, -40, 320);
  a(r.rings === 1, `${r.rings} ring(s) for a simple overlapping pair, expected 1`);
  a(r.bad === 0, `${r.bad} of ${r.n} samples disagree`);
});

t("a face's interior point avoids its own holes", () => {
  /* The quiet one underneath the disjoint failure: sampling a ring-with-a-hole
     using only the OUTER ring lands the point in the hole, after which every
     "is this face inside shape X" test answers no. FCBool's arrangement code
     already says a face's region is its ring minus its children. */
  const src = grabAt("faceInteriorPoint") + grabAt("islandInteriorPoint")
            + grabAt("pointInPoly", afterEngine) + "\nreturn { faceInteriorPoint, pointInPoly };";
  const m = new Function(src)();
  const arr = { faces: [
    { ring: box(0, 0, 200, 200), children: [1], area: 40000, edges: [] },
    { ring: box(60, 60, 80, 80), children: [], area: 6400, edges: [] },
  ] };
  const pt = m.faceInteriorPoint(arr, 0);
  a(pt, "no interior point found for a ring with a hole");
  a(m.pointInPoly(pt, arr.faces[0].ring), `point ${JSON.stringify(pt)} is outside the face`);
  a(!m.pointInPoly(pt, arr.faces[1].ring), `point ${JSON.stringify(pt)} landed in the hole`);
});

t("a combined shape takes its colour from the TOP, except Subtract", () => {
  /* Reported as "the white colour revert is still there when I press exclude" —
     and Exclude is a Pathfinder boolean, not the Shape Builder, so the earlier
     fix to sbCommit never touched it. booleanCombine styled the result from
     usedShapes[0], the BOTTOM-most shape, which for an outlined border is the
     white body left underneath. */
  const body = grabAt("booleanCombine");
  a(!/ringsToPathShape\(result, base\)/.test(body), "still styling the result from the bottom-most shape");
  a(/op === "subtract" \? base : usedShapes\[usedShapes\.length - 1\]/.test(body),
    "Unite/Intersect/Exclude should take the topmost appearance, Subtract the bottom's");
  a(/ns\.id = base\.id;/.test(body), "the id must still come from the bottom shape or connectors detach");
  a(/state\.shapes\.indexOf\(base\)/.test(body), "the z-position must still come from the bottom shape");
});

t("Exclude is a true XOR and is SUPPOSED to cut the overlap out", () => {
  // Worth pinning, because "my border got cut in two" reads like a bug and
  // isn't: Exclude removes what the two shapes have in common. Verified against
  // ground truth at 32,956 samples when this was investigated.
  /* Still a true XOR — but of the SHAPES, not of their rings. Flattening rings
     made an outlined stroke (a disc plus the annulus around it) cancel against
     itself, leaving a white band between fill and border. Compound Path is the
     operation that flattens rings; Exclude is not. */
  const body = grabAt("booleanCombine");
  a(/combineRingSets\(operandsOf\(usedShapes, ringSets\), "exclude"\)/.test(body),
    "exclude isn't going through the shape-area definition");
  a(!/result = ringSets\.flat\(\);/.test(body), "exclude is flattening rings again");
  const A = band(0, 0, 400, 220, 30), Bb = band(300, 120, 260, 260, 30);
  const excl = [...A, ...Bb];
  let bad = 0, overlap = 0;
  for (let x = -60; x < 620; x += 3) for (let y = -60; y < 440; y += 3) {
    const pt = [x, y], inA = evenOdd(pt, A), inB = evenOdd(pt, Bb);
    if ((inA !== inB) !== evenOdd(pt, excl)) bad++;
    if (inA && inB) overlap++;
  }
  a(bad === 0, `${bad} samples disagree with a true XOR`);
  a(overlap > 0, "the fixture doesn't actually overlap, so this proves nothing");
});


/* ---------- an outlined stroke is ONE object to a boolean ---------- */

const disc = (cx, r, n = 120) => Array.from({ length: n }, (_, i) => {
  const t2 = i / n * Math.PI * 2;
  return [cx + r * Math.cos(t2), cy0 + r * Math.sin(t2)];
});
const cy0 = 0;

/* The reported setup: a circle with a fill AND a stroke, run through Outline
   Stroke — which leaves the fill as a disc and the border as an annulus,
   grouped — then duplicated. Four shapes, two groups. */
function outlinedPair(cx, R, sw) {
  return [[disc(cx, R)], [disc(cx, R + sw/2), disc(cx, R - sw/2)]];
}
const inShapeEO = (pt, rs) => rs.reduce((c, r) => c + (unionMod.pointInPoly(pt, r) ? 1 : 0), 0) % 2 === 1;
const inOperand = (pt, members) => members.some(rs => inShapeEO(pt, rs));

function opAgrees(operands, op, truth) {
  const res = unionMod.combineRingSets(operands, op);
  let bad = 0, n = 0;
  for (let x = -280; x < 520; x += 4) for (let y = -280; y < 280; y += 4) {
    n++;
    const got = res ? inShapeEO([x, y], res) : false;
    if (truth([x, y]) !== got) bad++;
  }
  return { bad, n, rings: res ? res.length : 0 };
}

t("a grouped fill+border counts as ONE operand, not two", () => {
  /* THE BUG, and the half I missed first time round. Treating the disc and its
     own annulus as two separate operands makes Exclude cancel them against each
     other, which is the white band between fill and border that showed up on
     screen. A group is one object to the user and has to be one operand here. */
  const R = 150, SW = 24;
  const A = outlinedPair(0, R, SW), Bo = outlinedPair(220, R, SW);
  const inA = pt => inOperand(pt, A), inB = pt => inOperand(pt, Bo);

  for (const [op, truth] of [
    ["union",     pt => inA(pt) || inB(pt)],
    ["intersect", pt => inA(pt) && inB(pt)],
    ["exclude",   pt => inA(pt) !== inB(pt)],
    ["subtract",  pt => inA(pt) && !inB(pt)],
  ]) {
    const r = opAgrees([A, Bo], op, truth);
    a(r.bad === 0, `${op}: ${r.bad} of ${r.n} samples disagree with the shape-area result`);
    a(r.rings > 0, `${op} produced nothing`);
  }
});

t("CONTROL: split that group into two operands and Exclude eats the border", () => {
  // Without this, the test above is a claim about arithmetic rather than about
  // groups being kept together.
  const R = 150, SW = 24;
  const A = outlinedPair(0, R, SW), Bo = outlinedPair(220, R, SW);
  const inA = pt => inOperand(pt, A), inB = pt => inOperand(pt, Bo);
  // four operands instead of two — one per shape, as it used to be
  const split = [[A[0]], [A[1]], [Bo[0]], [Bo[1]]];
  const r = opAgrees(split, "exclude", pt => inA(pt) !== inB(pt));
  a(r.bad > 500, `only ${r.bad} samples differed — the fixture can't show the cancellation`);
});

t("operandsOf puts every grouped shape together and leaves loose ones alone", () => {
  const src = grabAt("operandsOf");
  const fn = new Function(src + "; return operandsOf;")();
  const shapes = [{ grp: "g1" }, { grp: null }, { grp: "g1" }, { grp: "g2" }, { grp: "g2" }];
  const sets = shapes.map((_, i) => [[[i, 0], [i + 1, 0], [i + 1, 1]]]);
  const ops = fn(shapes, sets);
  a(ops.length === 3, `expected 3 operands (g1, loose, g2), got ${ops.length}`);
  a(ops[0].length === 2 && ops[1].length === 1 && ops[2].length === 2,
    `operand sizes were ${ops.map(o => o.length).join(",")}`);
});

t("operandsOf keeps z-order — the first group in the list stays first", () => {
  // subtract is "the bottom shape minus the rest", so operand order matters.
  const src = grabAt("operandsOf");
  const fn = new Function(src + "; return operandsOf;")();
  const shapes = [{ grp: "top" }, { grp: "bottom" }, { grp: "top" }];
  const sets = shapes.map(() => [[[0, 0], [1, 0], [1, 1]]]);
  const ops = fn(shapes, sets);
  a(ops.length === 2 && ops[0].length === 2, "the first-seen group didn't come first");
});

t("a shape with no usable rings doesn't create an empty operand", () => {
  const src = grabAt("operandsOf");
  const fn = new Function(src + "; return operandsOf;")();
  const ops = fn([{ grp: null }, { grp: null }], [null, [[[0, 0], [1, 0], [1, 1]]]]);
  a(ops.length === 1, `an empty ring set produced an operand (${ops.length})`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

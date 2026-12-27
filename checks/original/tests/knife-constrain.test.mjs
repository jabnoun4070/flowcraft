/* Knife constraint — snap a straight cut to the selection's handles and to an
 * angle, so "cut this exactly in half" stops being an eyeball job.
 *
 * WHAT ALREADY EXISTED, measured before writing any of this: Shift during a
 * knife drag gives a dead-straight cut from where you began, and click-then-
 * click gives a straight cut between two points. So STRAIGHT was solved. What
 * was not solved is WHERE and AT WHAT ANGLE — neither gesture snapped to
 * anything, so a vertical bisector was a steady hand and a guess.
 *
 * THE GESTURE THIS BUILDS. Select the shape, take the knife, start the drag on
 * the top-centre handle and finish on the bottom-centre one: the endpoints snap
 * to the nine-point handles of the selection box, so the cut is the exact
 * vertical bisector. `nw` to `se` is the exact diagonal. Shift snaps the angle
 * to 15-degree steps for everything in between, which is the increment the rest
 * of this app already means by Shift.
 *
 * THE PART THAT IS NOT OBVIOUS, and the reason this needs tests rather than
 * confidence: a handle sits exactly ON the outline. A cut that STARTS on the
 * outline meets it tangentially at its own endpoint, and `knSplitChain` counts
 * crossings — an endpoint touch is one crossing where a clean pass is two, so
 * the split silently produces one piece instead of two and the knife looks
 * broken. The snapped segment therefore has to be EXTENDED past both handles
 * before it is cut with. The extension is measured here across box sizes,
 * because a fixed pixel margin is a bet that nobody zooms out.
 *
 * Every fixture uses a box that is NOT square and NOT at the origin, so an
 * implementation that reads one axis and uses it for both is caught rather than
 * accidentally right.
 *
 * No async tests here, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=... node ...
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps, m) => a(Math.abs(x - y) < eps, `${m} — got ${x}, wanted ${y}`);

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  let i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const NAMES = ["knHandles","knSnapPoint","knSnapAngle","knConstrainCut","knExtendCut",
               "snap9Axis","shapesBBox","shapeCorners",
               "knSegs","knSegChord","knSegInt","knSplitSeg","knCross","knSplitChain",
               "knPieces","knAnchors","knRunLen","knRunMid","knSplitSubpath","knPathShape",
               "knifeSplitShape","knStyleOf","strokeOnlyShape","nonPathType","fxHasPattern",
               "pL2W","segCtrls","cubicAt","makeShape","refitPathBox","pathLocalBBox","pointInPoly"];

const lift = () => {
  const state = { nextId: 800, shapes: [], conns: [] };
  const body = ["let view = { z: 1 };", "function toast(){}", "function renderAll(){}",
                (/const SNAP9 = \[[^\]]*\];/.exec(pro) || ["const SNAP9 = [];"])[0],
                ...NAMES.map(grab), `return { ${NAMES.join(", ")} };`].join("\n");
  return new Function("state", body)(state);
};

const BOX = { x: 137, y: 89, w: 260, h: 140 };   // off-origin, not square

/* ---------- snapping a point to the nine handles ---------- */

t("an endpoint near a handle snaps onto it exactly", () => {
  const F = lift();
  const want = { n: [267, 89], s: [267, 229], w: [137, 159], e: [397, 159],
                 nw: [137, 89], se: [397, 229], c: [267, 159] };
  for (const [k, [hx, hy]] of Object.entries(want)){
    /* Offered a point NEAR the handle, never exactly on it — a fixture that
       hands over the answer cannot tell snapping from doing nothing. */
    const got = F.knSnapPoint([hx + 3.1, hy - 2.4], BOX, 8);
    near(got[0], hx, 1e-9, `${k} x`);
    near(got[1], hy, 1e-9, `${k} y`);
  }
});

t("a point outside the tolerance is left alone", () => {
  const F = lift();
  const q = [267 + 40, 89 - 30];
  const got = F.knSnapPoint(q.slice(), BOX, 8);
  near(got[0], q[0], 1e-9, "x untouched");
  near(got[1], q[1], 1e-9, "y untouched");
});

t("the tolerance is a real radius, not one axis", () => {
  const F = lift();
  /* 7 across and 7 down is 9.9 away — outside a radius of 8, inside a
     per-axis test of 8. The two disagree only on a diagonal offer, which is
     why this one is diagonal. */
  const got = F.knSnapPoint([267 + 7, 89 + 7], BOX, 8);
  near(got[0], 267 + 7, 1e-9, "a diagonal miss must not snap on x");
  near(got[1], 89 + 7, 1e-9, "nor on y");
});

t("the NEAREST handle wins, not the first one checked", () => {
  const F = lift();
  /* Just left of centre: `c` at (267,159) is nearest, but `w` (137,159) and
     `n` (267,89) are both in the list ahead of or behind it depending on the
     order SNAP9 is walked. */
  const got = F.knSnapPoint([267 - 5, 159 + 2], BOX, 400);
  near(got[0], 267, 1e-9, "centre x");
  near(got[1], 159, 1e-9, "centre y");
  const got2 = F.knSnapPoint([137 + 4, 89 + 3], BOX, 400);
  near(got2[0], 137, 1e-9, "nw x");
  near(got2[1], 89, 1e-9, "nw y");
});

/* ---------- angle ---------- */

t("the angle snaps to 15-degree steps, the increment the rest of the app means", () => {
  const F = lift();
  const A = [100, 100];
  for (const [raw, want] of [[7, 0], [8, 15], [22, 15], [38, 45], [88, 90], [-38, -45], [173, 180]]){
    const r = raw * Math.PI / 180;
    const B = [A[0] + 200 * Math.cos(r), A[1] + 200 * Math.sin(r)];
    const got = F.knSnapAngle(A, B, 15);
    const deg = Math.atan2(got[1] - A[1], got[0] - A[0]) * 180 / Math.PI;
    near(((deg - want + 540) % 360) - 180, 0, 1e-6, `${raw} degrees should snap to ${want}`);
  }
});

t("snapping the angle keeps the length", () => {
  const F = lift();
  const A = [100, 100], B = [100 + 200 * Math.cos(0.4), 100 + 200 * Math.sin(0.4)];
  const got = F.knSnapAngle(A, B, 15);
  near(Math.hypot(got[0] - A[0], got[1] - A[1]), 200, 1e-6,
    "a constrained cut must not also get longer or shorter");
});

/* ---------- extending past the handles ---------- */

t("a handle-to-handle cut is EXTENDED past both ends", () => {
  const F = lift();
  const [A, B] = F.knExtendCut([267, 89], [267, 229], BOX);
  a(A[1] < 89, `the start must clear the top edge — got ${A[1]}`);
  a(B[1] > 229, `and the end must clear the bottom — got ${B[1]}`);
  near(A[0], 267, 1e-9, "without wandering off the line in x");
  near(B[0], 267, 1e-9, "at either end");
});

t("the extension scales with the box, so it survives a zoom", () => {
  const F = lift();
  /* Rule 66: swept across the parameter it must depend on. A fixed pixel
     margin reads the same at every size, which is exactly the flat number
     that means a broken measure — at 20x this box it would be a rounding
     error and the cut would land back on the outline. */
  const over = [];
  for (const k of [0.5, 1, 4, 17]){
    const box = { x: 137 * k, y: 89 * k, w: 260 * k, h: 140 * k };
    const mid = box.x + box.w / 2;
    const [A2, B2] = F.knExtendCut([mid, box.y], [mid, box.y + box.h], box);
    over.push(box.y - A2[1]);
  }
  a(over.every(v => v > 0), `every size must overshoot — got ${over.join(", ")}`);
  a(over[3] > over[0] * 8,
    `the overshoot must GROW with the box — got ${over.map(v => v.toFixed(2)).join(", ")}`);
});

/* ---------- the whole constraint, and then the real knife ---------- */

t("the constraint snaps both ends and extends, in that order", () => {
  const F = lift();
  const out = F.knConstrainCut([267 + 3, 89 - 2], [267 - 4, 229 + 3], BOX, false, 8);
  near(out[0][0], 267, 1e-9, "start x snapped to the top-centre handle");
  near(out[1][0], 267, 1e-9, "end x snapped to the bottom-centre one");
  a(out[0][1] < 89 && out[1][1] > 229, "and then extended past both");
});

t("Shift constrains the angle when no handle is in reach", () => {
  const F = lift();
  const A = [500, 500], B = [500 + 300 * Math.cos(0.14), 500 + 300 * Math.sin(0.14)];
  const free = F.knConstrainCut(A.slice(), B.slice(), BOX, false, 8);
  const held = F.knConstrainCut(A.slice(), B.slice(), BOX, true, 8);
  const ang = c => Math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0]) * 180 / Math.PI;
  a(Math.abs(ang(free) - 8.02) < 0.5, `unheld must keep the raw angle — got ${ang(free)}`);
  /* 8.02 degrees is 6.98 from 15 and 8.02 from 0, so the nearest step is 15.
     The first version of this expected 0 — my arithmetic, not the code's. */
  near(ang(held), 15, 1e-6, "held must snap to the NEAREST 15-degree step");
});

t("a handle snap BEATS the angle constraint when Shift is also held", () => {
  const F = lift();
  /* The fixture that can vary it: nw-to-se on this box is 28.3 degrees, whose
     nearest 15-degree step is 30 — so an implementation that constrains the
     angle as well as snapping, or constrains it FIRST, lands somewhere other
     than the corner. Both ends near handles, and Shift held. */
  const out = F.knConstrainCut([137 + 3, 89 + 2], [397 - 4, 229 - 3], BOX, true, 10);
  const deg = Math.atan2(out[1][1] - out[0][1], out[1][0] - out[0][0]) * 180 / Math.PI;
  const want = Math.atan2(140, 260) * 180 / Math.PI;
  a(Math.abs(want - 30) > 1, "the fixture's diagonal must NOT already be a 15-degree step");
  near(deg, want, 1e-6,
    `Shift must defer to the corners you actually landed on — got ${deg}, wanted ${want}`);
});

t("a bisector cut through the real knife gives two pieces of equal area", () => {
  const F = lift();
  /* The real call site (rule 23). A rectangle bisected vertically must give
     two halves — and their AREAS are compared, not their anchor counts,
     because a cut that lands a hair off centre still produces two pieces and
     only the measure notices. */
  const s = { id: 1, type: "path", x: BOX.x, y: BOX.y, w: BOX.w, h: BOX.h, rot: 0,
              fill: "#ddd", stroke: "#333", strokeW: 2, dash: "solid", opacity: 1, text: "",
              subpaths: [{ closed: true, pts: [
                { x:0, y:0, hi:null, ho:null, sm:false }, { x:1, y:0, hi:null, ho:null, sm:false },
                { x:1, y:1, hi:null, ho:null, sm:false }, { x:0, y:1, hi:null, ho:null, sm:false }] }] };
  const [A, B] = F.knConstrainCut([BOX.x + BOX.w / 2 + 3, BOX.y - 2],
                                  [BOX.x + BOX.w / 2 - 4, BOX.y + BOX.h + 3], BOX, false, 8);
  const parts = F.knifeSplitShape(s, [A, B], null);
  a(parts && parts.length === 2, `a bisector must give two pieces — got ${parts && parts.length}`);
  const area = sh => {
    const pts = sh.subpaths[0].pts.map(q => [sh.x + q.x * sh.w, sh.y + q.y * sh.h]);
    let s2 = 0;
    for (let i = 0; i < pts.length; i++){
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      s2 += x1 * y2 - x2 * y1;
    }
    return Math.abs(s2) / 2;
  };
  const a1 = area(parts[0]), a2 = area(parts[1]);
  a(Math.abs(a1 - a2) / Math.max(a1, a2) < 0.01,
    `the halves must be equal — got ${a1.toFixed(1)} and ${a2.toFixed(1)}`);
  /* And the unsnapped version of the same drag must NOT be equal, or the test
     is passing on the rectangle's symmetry rather than on the snapping. */
  const raw = F.knifeSplitShape(s, [[BOX.x + BOX.w / 2 + 3, BOX.y - 2],
                                    [BOX.x + BOX.w / 2 - 4, BOX.y + BOX.h + 3]], null);
  a(raw && raw.length === 2, "the raw drag still cuts");
  const r1 = area(raw[0]), r2 = area(raw[1]);
  a(Math.abs(r1 - r2) / Math.max(r1, r2) > 0.001,
    `the UNSNAPPED cut must be measurably off-centre, or snapping proved nothing — ${r1.toFixed(1)} vs ${r2.toFixed(1)}`);
});

/* ---------- reachable? existence only ---------- */

t("the knife drag runs its cut through the constraint", () => {
  /* A BOUNDED window — the knife branch of the move handler, taken to the end
     of its own block, not a character count (rule 32, and rule 40's lesson
     from N+56b where a magic 4000 cut a line in half). It proves the call
     EXISTS, not that it runs (rule 7): there is no browser here. */
  const i = pro.indexOf('if (d.kind === "knife"){');
  a(i > 0, "no knife branch in the move handler");
  /* Bounded by the NEXT branch of the same handler, not by a character count.
     N+56b: a magic length cut a line in half and the test failed claiming a
     guard had been removed when it had not. A length is a bet that nothing
     above will grow (rule 32). */
  const nxt = pro.indexOf('if (d.kind ===', i + 10);
  a(nxt > i, "cannot find the end of the knife branch");
  const win = pro.slice(i, nxt);
  a(win.includes("knConstrainCut("),
    "the straight-cut branch must run through the constraint");
  a(/e\.shiftKey/.test(win), "and Shift must still reach it");
  /* The branch must also be reachable WITHOUT Shift, or "start on the handle
     and drag" — the gesture people will actually find — is dead and only the
     modifier works. Existence, not execution (rule 7). */
  const cond = win.split("\n").find(l => /^\s*if \(e\.shiftKey/.test(l));
  a(cond && /snappedEnd/.test(cond),
    `the CONDITION must test it, not merely compute it — got ${cond && cond.trim()}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

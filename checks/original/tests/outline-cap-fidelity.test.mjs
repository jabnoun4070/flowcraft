/* Outline Stroke simplifies the cap COARSER than it was drawn — N+68.
 *
 * REPORTED FROM A BROWSER: "it matches again if I apply an outline stroke, but
 * as you can see the dome is not perfectly rounded."
 *
 * MEASURED. N+65 made the round cap's segment count follow its radius, holding
 * the chord error at CAP_ARC_TOL = 0.05px. `ringsToPathShape` then runs
 * `rdp(r, 0.35)` over the result — SEVEN TIMES coarser than the geometry it is
 * simplifying — and hands what survives to `fitHandles({ cornerDeg: 32 })`.
 *
 * Two things follow, and the second is the visible one. On a cap of radius r,
 * rdp at tolerance T leaves points whose turn is about
 * `2*acos(1 - T/r)` apart, so the turn ANGLE grows as the radius shrinks:
 *
 *     r = 48, T = 0.35 -> 9.8 deg   -> under cornerDeg, stays smooth
 *     r =  7, T = 0.35 -> 36.4 deg  -> OVER cornerDeg, becomes a CORNER
 *
 * So a small cap does not merely lose resolution, it is reclassified as a run
 * of sharp corners. Measured on the build as it stands, sampling the fitted
 * beziers back and comparing against the true circle:
 *
 *     hw =  7: 15 dense points -> 7 anchors, only 4 smooth, off by 0.393px
 *     hw = 30: 29 dense points -> 17 anchors, all smooth,   off by 0.094px
 *     hw = 48: 36 dense points -> 20 anchors, all smooth,   off by 0.094px
 *
 * A 0.393px error on a 7px radius is 5.6% of the radius — that is the dome
 * that is not perfectly rounded.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   behaviour ...... the fidelity sweep and the corner count at small radii
 *   does not exist .. the simplify option on ringsToPathShape
 *   green guards ... BOOLEANS keep their own 0.35 tolerance untouched, the
 *                    anchor count stays bounded, and the outline still closes
 *
 * No async tests, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");
const boolSrc = readFileSync(new URL(process.env.FC_BOOL || "../flowcraft-boolean.js", import.meta.url), "utf8");
const winB = {};
new Function("window", boolSrc.replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);
const FCBool = winB.FCBool;

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const constOf = n => (pro.match(new RegExp(`const ${n} = [0-9.]+;`)) || [""])[0];

const CONSTS = pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS"));
const NAMES = ["widthProfileStops","widthProfileOn","widthAt","variableStrokeRings","strokeOutlineRings",
  "outlineRingsFor","resolveInwardOffset","ringCollapsed","offsetRebounded","offsetPolyFn","offsetPolyXY",
  "capArc","capArcSteps","wpResample","polyArcT","subpathRing","ringArea","polyArea","pointInPoly",
  "distToPolyEdge","faceInteriorPoint","islandInteriorPoint","pL2W","segCtrls","cubicAt","ringsToD",
  "mergeStraddledCorners","openEndHandles","ringsToPathShape","refitPathBox","pathLocalBBox"];
const F = new Function("FCBool", "rdp", "makeShape", "toEditablePath",
  [CONSTS, constOf("CAP_ARC_TOL"), ...NAMES.map(grab),
   `return {${NAMES.join(",")}};`].join("\n"))(
  FCBool, FCBool.rdp,
  (d, cx, cy) => ({ id: 1, type: "path", w: d.w, h: d.h, x: cx - d.w/2, y: cy - d.h/2, rot: 0,
                    subpaths: [], fill: "#000", stroke: "none", strokeW: 0 }),
  s => s.type === "path" ? JSON.parse(JSON.stringify(s))
     : (() => { throw new Error("toEditablePath reached for " + s.type); })());

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
const wedge = (len, sw) => ({ id: 1, type: "path", x: 0, y: 0, w: len, h: 100, rot: 0,
  fill: "none", stroke: "#333", strokeW: sw, dash: "solid", opacity: 1,
  subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }],
  widthProfile: { on: true, preset: "wedge" } });

/* Sample the FITTED beziers back into world points — what the browser actually
   draws, not the anchors it draws them from. A test that only read the anchors
   would call a run of sharp corners "on the circle", because the corners ARE. */
const sampleShape = sh => {
  const out = [];
  for (const sp of sh.subpaths){
    const L = q => [sh.x + q.x*sh.w, sh.y + q.y*sh.h];
    for (let i = 0; i < sp.pts.length; i++){
      const A0 = sp.pts[i], B0 = sp.pts[(i + 1) % sp.pts.length];
      const A = L(A0), B = L(B0);
      const c1 = A0.ho ? [A[0] + A0.ho.x*sh.w, A[1] + A0.ho.y*sh.h] : A;
      const c2 = B0.hi ? [B[0] + B0.hi.x*sh.w, B[1] + B0.hi.y*sh.h] : B;
      for (let k = 0; k < 24; k++){
        const u = 1 - k/24, v = k/24;
        out.push([u*u*u*A[0] + 3*u*u*v*c1[0] + 3*u*v*v*c2[0] + v*v*v*B[0],
                  u*u*u*A[1] + 3*u*u*v*c1[1] + 3*u*v*v*c2[1] + v*v*v*B[1]]);
      }
    }
  }
  return out;
};
/* The wedge is widest at t=0, so the LEFT end carries the full-radius cap. */
const capReport = sw => {
  const s = wedge(600, sw), hw = sw/2, c = [0, 50];
  const rings = F.outlineRingsFor(s);
  const sh = F.ringsToPathShape(rings, { fill: "#333", stroke: "none", strokeW: 0 }, null, { simplify: "outline" });
  const onCap = q => q[0] < 0.5;
  let worst = 0, n = 0;
  for (const q of sampleShape(sh)){
    if (!onCap(q)) continue;
    n++; worst = Math.max(worst, Math.abs(Math.hypot(q[0]-c[0], q[1]-c[1]) - hw));
  }
  const sp = sh.subpaths[0] || { pts: [] };
  const anchors = sp.pts.filter(q => {
    const W = [sh.x + q.x*sh.w, sh.y + q.y*sh.h];
    return W[0] < 0.5 && Math.abs(Math.hypot(W[0]-c[0], W[1]-c[1]) - hw) < Math.max(0.6, hw*0.05);
  });
  /* Where a corner sits matters. The two ENDS of the arc are where it meets
     the straight flanks, and on a tapered stroke that is a genuine angle
     change — fitHandles is right to keep them sharp. A corner in the MIDDLE of
     the arc is the fault. Anchors are sorted by angle about the cap centre so
     the two extremes can be excluded. */
  const ang = q => {
    const W = [sh.x + q.x*sh.w, sh.y + q.y*sh.h];
    return Math.atan2(W[1] - c[1], W[0] - c[0]);
  };
  const sorted = anchors.slice().sort((u, v) => ang(u) - ang(v));
  const interior = sorted.slice(1, -1);
  return { hw, worst, sampled: n, anchors: anchors.length,
           corners: anchors.filter(q => !q.sm).length,
           innerCorners: interior.filter(q => !q.sm).length, total: sp.pts.length };
};

/* ---- CONTROL ------------------------------------------------------------ */
t("CONTROL: the probe measures the DRAWN curve, and reads a known-good cap as good", () => {
  const big = capReport(96);
  a(big.sampled > 200, `only ${big.sampled} points landed on the cap side`);
  a(big.anchors >= 6, `only ${big.anchors} anchors found on a 48px cap`);
  a(big.worst < 0.2, `even the large cap measured ${big.worst.toFixed(3)}px off — the probe is wrong`);
});

/* ---- RED, behaviour ----------------------------------------------------- */
t("an outlined cap stays as round as it was drawn, at every radius", () => {
  /* Swept, because the fault appears only as the radius falls (rule 66) —
     hw=48 was already fine and hw=7 was 0.393px out. */
  const bad = [];
  for (const sw of [6, 10, 14, 24, 40, 60, 96, 160]){
    const r = capReport(sw);
    // Bounded RELATIVE to the radius as well as absolutely: 0.4px on a 48px
    // dome is invisible, the same 0.4px on a 7px dome is the reported fault.
    if (r.worst > 0.15 || r.worst > r.hw * 0.01)
      bad.push(`hw=${r.hw} off by ${r.worst.toFixed(3)}px (${(100*r.worst/r.hw).toFixed(1)}% of radius)`);
  }
  a(!bad.length, bad.join("; "));
});

t("a small cap's anchors are SMOOTH, not a run of sharp corners", () => {
  const bad = [];
  for (const sw of [6, 10, 14, 24]){
    const r = capReport(sw);
    /* Measured, not assumed: after the fix each cap keeps exactly TWO corners
       and they are the arc's two ends, where it meets the flanks. Asserting
       "no corners at all" would have been wrong and would have been fixed by
       loosening the assertion; asserting "none INSIDE the arc" is the property
       that was actually broken — before the fix hw=7 had 3 corners among only
       7 anchors, which cannot all be junctions. */
    if (r.innerCorners > 0)
      bad.push(`hw=${r.hw}: ${r.innerCorners} corner(s) inside the arc, of ${r.anchors} cap anchors`);
  }
  a(!bad.length, `the cap was reclassified as corners: ${bad.join("; ")}`);
});

t("the outline is not simplified coarser than it was sampled", () => {
  /* The principle, stated once as a number: whatever tolerance Outline Stroke
     simplifies at must not exceed the one the geometry was built to. */
  const cap = /const CAP_ARC_TOL = ([0-9.]+)/.exec(pro);
  const out = /OUTLINE_SIMPLIFY_TOL = ([0-9.]+)/.exec(pro);
  a(cap, "CAP_ARC_TOL is gone");
  a(out, "there is no separate tolerance for simplifying an outline");
  a(Number(out[1]) <= Number(cap[1]) + 1e-9,
    `outlines are simplified at ${out[1]}px but drawn to ${cap[1]}px — the simplifier undoes the sampling`);
});

t("Outline Stroke itself asks for the outline tolerance", () => {
  /* The suite calls `ringsToPathShape` directly, so nothing in it could see
     the command dropping its `{ simplify: "outline" }` — that sabotage
     survived every measured assertion. Bounded on the lifted function (rule
     32); it proves the call exists, not that it ran (rule 7). */
  const body = grab("outlineStroke");
  a(!/is not in this build/.test(body), "outlineStroke is gone");
  a(/ringsToPathShape\([\s\S]*?\{ simplify: "outline" \}\)/.test(body),
    "Outline Stroke no longer asks for the outline tolerance, so it simplifies at the boolean one");
});

/* ---- GREEN guards ------------------------------------------------------- */
t("GUARD: BOOLEAN results keep their own 0.35 tolerance, untouched", () => {
  /* Booleans have been tuned and tested at 0.35 for many sessions. This change
     must not reach them: a tighter default there would multiply the anchor
     count of every clipped shape in every old document. */
  const ring = [];
  for (let i = 0; i < 96; i++){
    const th = i/96 * Math.PI * 2;
    ring.push([200 + 80*Math.cos(th), 200 + 80*Math.sin(th)]);
  }
  const dflt = F.ringsToPathShape([ring], { fill: "#000" });
  const tight = F.ringsToPathShape([ring], { fill: "#000" }, null, { simplify: "outline" });
  a(dflt.subpaths[0].pts.length < tight.subpaths[0].pts.length,
    `the default is no longer looser than the outline setting: ${dflt.subpaths[0].pts.length} vs ${tight.subpaths[0].pts.length}`);
  /* Was `<= 24`, which was a GUESS and went red at the true value of 32 —
     the number had not moved, the expectation was invented (rule 37). The
     tolerance itself is what must not move, so assert that instead. */
  const bt = /BOOLEAN_SIMPLIFY_TOL = ([0-9.]+)/.exec(pro);
  a(bt && Number(bt[1]) === 0.35,
    `the boolean simplify tolerance is now ${bt ? bt[1] : "gone"}, not the 0.35 every boolean test was tuned against`);
});

t("GUARD: the anchor count stays bounded — the fix is not 'keep every point'", () => {
  for (const sw of [14, 96, 200]){
    const r = capReport(sw);
    const dense = F.outlineRingsFor(wedge(600, sw))[0].length;
    a(r.total < dense,
      `hw=${r.hw}: ${r.total} anchors from ${dense} sampled points — nothing was simplified at all`);
    a(r.total <= 220, `hw=${r.hw}: ${r.total} anchors is too many to hand a user to edit`);
  }
});

t("GUARD: the outlined shape is still one closed ring with a sane box", () => {
  for (const sw of [6, 60]){
    const sh = F.ringsToPathShape(F.outlineRingsFor(wedge(600, sw)),
      { fill: "#333" }, null, { simplify: "outline" });
    a(sh.subpaths.length === 1, `sw=${sw}: ${sh.subpaths.length} subpaths, expected 1`);
    a(sh.subpaths[0].closed === true, `sw=${sw}: the outline came back open`);
    a(sh.w > 500 && sh.h > 0 && Number.isFinite(sh.x) && Number.isFinite(sh.y),
      `sw=${sw}: box ${JSON.stringify([sh.x, sh.y, sh.w, sh.h])}`);   // rule 9
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

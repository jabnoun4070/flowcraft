/* Round ends are a ten-sided polygon, whatever their radius — N+65.
 *
 * REPORTED FROM A BROWSER: "the top is not smooth, it is 12 surfaces not a
 * half circle", on a width point set to 217%.
 *
 * MEASURED, not re-derived. `capArc` closes with `Math.max(4, steps || 10)`
 * and NO caller anywhere passes `steps` — two call sites in
 * `variableStrokeRings`, two more in `strokeOutlineRings`. So every cap in the
 * app is ten segments. On a 300px line the cap chord error is:
 *
 *      hw       segs   sagitta(px)   sagitta/hw
 *      1.00      10       0.0123      0.012312
 *     21.70      10       0.2672      0.012312     <- the reported setting
 *    100.00      10       1.2312      0.012312
 *    400.00      10       4.9247      0.012312
 *
 * The count is FLAT across a 400x radius range and the ratio is flat with it,
 * so the absolute error scales linearly with the radius. That is rule 66 with
 * the sign turned round: the constant does not move when its subject moves, so
 * the error has to. Ten segments plus the two straight flank segments either
 * side is the twelve surfaces in the report.
 *
 * WHAT THE FIX HAS TO DO: make the segment count follow the radius, so the
 * chord error is bounded in world units instead of proportional to hw.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   behaviour ...... sagitta bound (both callers), count rises with radius,
 *                    ratio falls with radius
 *   does not exist .. the source window: capArc's default derived from hw
 *   green guards ... thin caps do not get COARSER, the count stays bounded,
 *                    cap points stay exactly on the circle, and an explicit
 *                    `steps` argument is still honoured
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

/* Lifts a whole top-level function by brace matching. This is also the
   STRUCTURAL LANDMARK the source assertions below are bounded on (rule 32):
   the window is exactly one function, never a character count. */
const grabSrc = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return null;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const grab = n => grabSrc(n) || `function ${n}(){ throw new Error("${n} is not in this build"); }`;
/* Rule 29 — comments both satisfy a presence check and defeat an absence one. */
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

const CONSTS = pro.slice(pro.indexOf("const WIDTH_PROFILES"), pro.indexOf("const WIDTH_PROFILE_LABELS"));
const NAMES = ["widthProfileStops","widthProfileOn","widthAt","variableStrokeRings",
               "strokeOutlineRings","resolveInwardOffset","ringCollapsed","offsetRebounded",
               "offsetPolyFn","offsetPolyXY","capArc","capArcSteps","wpResample","polyArcT","subpathRing",
               "ringArea","polyArea","pointInPoly","distToPolyEdge","faceInteriorPoint",
               "islandInteriorPoint","pL2W","segCtrls","cubicAt","ringsToD"];
/* Rule 24 — the cap tolerance is READ from the page, never restated here. */
const CAP_TOL_SRC = (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0];
const win = {};
new Function("window", boolSrc.replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const F = new Function("toEditablePath", "FCBool",
  CONSTS + "\n" + CAP_TOL_SRC + "\n" + NAMES.map(grab).join("\n") + `\nreturn {${NAMES.join(",")}, WIDTH_PROFILES};`)(
  s => s.type === "path" ? JSON.parse(JSON.stringify(s))
     : (() => { throw new Error("toEditablePath reached for " + s.type); })(), win.FCBool);

const P = (x, y) => ({ x, y, hi: null, ho: null, sm: false });
/* The fixture VARIES the thing under test (rule 18/34): the cap radius is
   strokeW/2 * scale, and both factors are swept below. A single width is
   exactly the fixture that cannot see a constant segment count. */
const line = (len, sw, wp) => ({ id: 1, type: "path", x: 0, y: 0, w: len, h: 40, rot: 0,
  fill: "none", stroke: "#000", strokeW: sw, dash: "solid", opacity: 1, text: "",
  subpaths: [{ closed: false, pts: [P(0, 0.5), P(1, 0.5)] }], widthProfile: wp });
const flat = s => ({ stops: [{ t: 0, w: s }, { t: 1, w: s }] });

/* THE MEASURE. Walk the ring and keep only the segments whose BOTH ends sit
   exactly on the circle of radius hw about the endpoint — that is the cap and
   nothing else, since a flank point next to the cap is at hypot(hw, step) > hw.
   For each such chord, the sagitta is hw minus the midpoint's distance to the
   centre. Reported as a count and a worst case. */
const capStats = (R, c, hw) => {
  const on = q => Math.abs(Math.hypot(q[0] - c[0], q[1] - c[1]) - hw) < 1e-6;
  let segs = 0, worst = 0;
  for (let i = 0; i < R.length; i++){
    const A = R[i], B = R[(i + 1) % R.length];
    if (!on(A) || !on(B)) continue;
    segs++;
    const m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    worst = Math.max(worst, hw - Math.hypot(m[0] - c[0], m[1] - c[1]));
  }
  return { segs, worst };
};

/* The world-space endpoint of the fixture line: pts are normalised, y=0.5 of a
   40-tall box, x=1 of a `len`-wide one. */
const endOf = len => [len, 20];

const varCap = (len, sw, scale) => {
  const R = F.variableStrokeRings(line(len, sw, flat(scale)));
  a(R && R.length === 1, `variableStrokeRings gave ${R && R.length} rings, expected 1`);
  return capStats(R[0], endOf(len), sw / 2 * scale);
};
const outCap = (len, sw) => {
  const R = F.strokeOutlineRings(line(len, sw, null), sw);
  a(R && R.length === 1, `strokeOutlineRings gave ${R && R.length} rings, expected 1`);
  return capStats(R[0], endOf(len), sw / 2);
};

/* The bound the fix is aiming at, in WORLD px. Read from the source rather
   than restated here (rule 24) if the build names it; otherwise this file
   carries the number and says so. */
const capTolSrc = /const CAP_ARC_TOL\s*=\s*([0-9.]+)/.exec(pro);
const TOL = capTolSrc ? Number(capTolSrc[1]) : 0.05;

/* ---- CANARY, and its POLARITY stated out loud (rules 36, 68) -------------
 * `steps` is the number of CHORDS across a 180-degree arc, so a SMALL steps is
 * the COARSER build and must produce the LARGER sagitta. If the numbers come
 * back the other way round the measure is inverted and nothing below it means
 * anything. */
t("canary: the sagitta measure reports a coarse cap as coarse, and the polarity is the right way round", () => {
  const hw = 50, c = [0, 0];
  /* The stub flanks are not decoration. Without them the ring closes from one
     cap end straight back to the other, and that wrap is a DIAMETER: both ends
     sit on the circle, so the measure counts it and reports its midpoint — the
     centre — as a sagitta of hw. Run that way first, and both builds came back
     at exactly 50.0000 with one chord too many, which reads as "the coarse one
     is bad" and is really "the measure is broken". */
  const ring = n => [[-40, -hw], [0, -hw],
                     ...F.capArc([0, 0], [-10, 0], [0, -hw], [0, hw], hw, n),
                     [0, hw], [-40, hw]];
  const coarse = capStats(ring(4), c, hw);
  const fine   = capStats(ring(64), c, hw);
  a(coarse.segs === 4 && fine.segs === 64,
    `the measure miscounted the chords: ${coarse.segs} and ${fine.segs}`);
  a(coarse.worst > fine.worst,
    `polarity inverted: steps=4 measured ${coarse.worst.toFixed(4)} and steps=64 measured ${fine.worst.toFixed(4)}`);
  /* steps=4 is the COARSE build: four chords over 180 degrees on a 50px radius
     is hw*(1-cos(pi/8)) = 3.806px, and 64 chords is 0.0151px. */
  a(coarse.worst > 3 && coarse.worst < 4.5 && fine.worst < 0.02,
    `the magnitudes are not the shape those builds should give: ${coarse.worst.toFixed(4)} / ${fine.worst.toFixed(4)}`);
});

/* ---- RED, behaviour: the error must be bounded, not proportional --------- */
t("a width-profiled cap's chord error is bounded in world units across the whole radius range", () => {
  const bad = [];
  for (const sw of [4, 10, 20, 60, 200])
    for (const scale of [1, 2.17, 4]){
      const st = varCap(300, sw, scale);
      if (st.worst > TOL) bad.push(`hw=${(sw/2*scale).toFixed(2)} segs=${st.segs} sagitta=${st.worst.toFixed(4)}`);
    }
  a(!bad.length, `caps exceed the ${TOL}px chord bound: ${bad.join("; ")}`);
});

t("an outlined stroke's cap has the same bound — it is the same function and the same constant", () => {
  const bad = [];
  for (const sw of [8, 20, 40, 80, 200, 400]){
    const st = outCap(300, sw);
    if (st.worst > TOL) bad.push(`hw=${(sw/2).toFixed(1)} segs=${st.segs} sagitta=${st.worst.toFixed(4)}`);
  }
  a(!bad.length, `outlined caps exceed the ${TOL}px chord bound: ${bad.join("; ")}`);
});

/* ---- RED, rule 66: sweep the count across the parameter it must depend on */
t("the cap's segment count RISES with its radius", () => {
  const radii = [2, 5, 12, 30, 80, 200];
  const got = radii.map(r => varCap(300, 2 * r, 1).segs);
  const flatCount = got.every(n => n === got[0]);
  a(!flatCount, `the segment count is flat at ${got[0]} across radii ${radii.join(", ")} — a constant, not a measure`);
  for (let i = 1; i < got.length; i++)
    a(got[i] > got[i-1],
      `radius ${radii[i]} got ${got[i]} segments against ${got[i-1]} at radius ${radii[i-1]}`);
});

t("the cap's RELATIVE error falls as the radius grows, instead of holding at one number", () => {
  const radii = [5, 20, 80, 200];
  const ratio = radii.map(r => { const st = varCap(300, 2 * r, 1); return st.worst / r; });
  for (let i = 1; i < ratio.length; i++)
    a(ratio[i] < ratio[i-1] * 0.9,
      `sagitta/hw held at ${ratio[i-1].toExponential(3)} -> ${ratio[i].toExponential(3)} from radius ${radii[i-1]} to ${radii[i]}`);
});

/* ---- RED, "does not exist yet": the default is a literal ---------------- */
t("capArc derives its default segment count from the radius, not from a literal", () => {
  const src = grabSrc("capArc");
  a(src, "capArc is not in this build");
  const body = stripComments(src);
  a(!/steps\s*\|\|\s*\d+/.test(body),
    "capArc still falls back to a bare number of steps");
  /* Bounded on the lifted function, and it proves EXISTENCE only (rule 7) —
     the measured assertions above are what prove it runs. */
  a(/\bhw\b/.test(body.slice(body.indexOf("const n"), body.indexOf("const a0"))),
    "the segment count is computed without reference to hw");
});

/* ---- GREEN guards: these pass on the current build and must keep passing - */
t("GUARD: a thin cap does not get COARSER than the ten segments it has today", () => {
  const bad = [];
  for (const sw of [1, 2, 4, 8]){
    const st = varCap(300, sw, 1);
    if (st.segs < 10) bad.push(`sw=${sw} -> ${st.segs} segments`);
  }
  a(!bad.length, `thin strokes lost detail: ${bad.join("; ")}`);
});

t("GUARD: the count stays bounded at an absurd radius — the fix is not 'raise the constant'", () => {
  const st = varCap(300, 400, 4);            // hw = 800, the fattest the panel allows
  a(st.segs <= 180, `a 800px cap produced ${st.segs} segments`);
  a(st.segs >= 40, `a 800px cap produced only ${st.segs} segments`);
  /* hw=800 lands at ~141 chords, INSIDE the ceiling — so the sweep above
     cannot see the ceiling at all. Reach it directly, or a sabotage that
     deletes the clamp survives. */
  a(F.capArcSteps(1e6) <= 180, `an absurd radius asked for ${F.capArcSteps(1e6)} chords`);
  a(F.capArcSteps(1e9) <= 180, `an absurder radius asked for ${F.capArcSteps(1e9)} chords`);
});

t("GUARD: every cap point still lies exactly on the circle, and the arc is still a half turn", () => {
  for (const [sw, scale] of [[20, 2.17], [200, 1], [4, 4]]){
    const hw = sw / 2 * scale;
    const R = F.variableStrokeRings(line(300, sw, flat(scale)))[0];
    const c = endOf(300);
    const on = R.filter(q => Math.abs(Math.hypot(q[0] - c[0], q[1] - c[1]) - hw) < 1e-6);
    a(on.length >= 5, `only ${on.length} points on the cap circle at hw=${hw}`);
    const ang = on.map(q => Math.atan2(q[1] - c[1], q[0] - c[0])).sort((x, y) => x - y);
    const span = ang[ang.length-1] - ang[0];
    a(Math.abs(span - Math.PI) < 1e-9, `the cap sweeps ${(span*180/Math.PI).toFixed(3)} degrees at hw=${hw}`);
    for (const q of R) a(Number.isFinite(q[0]) && Number.isFinite(q[1]), "non-finite cap coordinate");  // rule 9
  }
});

t("GUARD: an explicit steps argument still overrides the default, in both directions", () => {
  const hw = 40;
  const few = F.capArc([0,0], [-10,0], [0,-hw], [0,hw], hw, 6);
  const many = F.capArc([0,0], [-10,0], [0,-hw], [0,hw], hw, 90);
  a(few.length === 5, `steps=6 gave ${few.length} interior points, expected 5`);
  a(many.length === 89, `steps=90 gave ${many.length} interior points, expected 89`);
  const tiny = F.capArc([0,0], [-10,0], [0,-hw], [0,hw], hw, 2);
  a(tiny.length === 3, `the floor of 4 chords was lost: steps=2 gave ${tiny.length} interior points`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

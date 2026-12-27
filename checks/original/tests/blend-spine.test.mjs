/* Wave 5.2 — blend along a spine path.
 *
 * Spec item 7: "Extend the existing blend system to allow attaching any
 * open/closed VectorPath as a 'spinePath'… position intermediate steps along
 * the arc-length C(t) of the attached spinePath instead of a default straight
 * line… add an 'orientToPath' toggle that rotates each blended step to align
 * with the tangent angle."
 *
 * The model under test: the path is read as a SHAPE, not as a position — how
 * far it bows from its own chord, at each fraction of its arc length, mapped
 * onto the run between the two blended shapes. The two properties that model
 * exists to buy are the two things measured hardest here:
 *
 *   - a straight spine is EXACTLY a no-op, so turning this on cannot disturb a
 *     blend anyone already relies on;
 *   - the same curve drawn anywhere on the canvas, at any size or angle, bends
 *     the run identically.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps = 1e-9) => Math.abs(x - y) <= eps;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

function grabFn(name){
  const i = pro.indexOf("\nfunction " + name + "(");
  if (i < 0) throw new Error("function not found in page: " + name);
  for (let j = i + 1; j < pro.length; j++){
    if (pro[j] !== "}") continue;
    const src = pro.slice(i + 1, j + 1);
    try { new Function(src + "; return " + name + ";"); return src; } catch (e){}
  }
  throw new Error("could not close function: " + name);
}
const src = readFileSync(new URL("../flowcraft-blend.js", import.meta.url), "utf8");
const FCBlend = (() => { const w = {}; new Function("window", src)(w); return w.FCBlend; })();

const line = (x1,y1,x2,y2,n=8) => Array.from({length:n+1}, (_,i) =>
  [x1 + (x2-x1)*i/n, y1 + (y2-y1)*i/n]);

/* A semicircular arc from (0,0) to (200,0), bowing to -100 in y at the middle.
   Sampled finely enough that the polyline's arc length is a fair stand-in for
   the curve's. */
const arc = (n = 400, R = 100, cx = 100, cy = 0) =>
  Array.from({length:n+1}, (_,i) => {
    const th = Math.PI - Math.PI*i/n;
    return [cx + Math.cos(th)*R, cy - Math.sin(th)*R];
  });

/* Apply a similarity to a polyline: the thing the model claims not to care
   about. */
const xform = (P, {k=1, deg=0, tx=0, ty=0}) => {
  const r = deg*Math.PI/180, c = Math.cos(r), s = Math.sin(r);
  return P.map(([x,y]) => [tx + k*(x*c - y*s), ty + k*(x*s + y*c)]);
};

/* ---------------------------------------------------------------------------
   1. The profile itself
--------------------------------------------------------------------------- */

t("a straight spine deviates from itself by exactly nothing", () => {
  for (const P of [line(0,0,100,0), line(0,0,0,100), line(-30,-40,270,360), line(500,500,100,100)]){
    const pr = FCBlend.spineProfile(P);
    a(pr, "a straight line was rejected as a spine");
    for (const tt of [0, 0.1, 0.25, 1/3, 0.5, 0.75, 0.9, 1]){
      const f = pr.at(tt);
      a(near(f.u, 0, 1e-12) && near(f.v, 0, 1e-12),
        `t=${tt}: a straight spine bowed by ${f.u},${f.v}`);
      a(near(f.rot, 0, 1e-12), `t=${tt}: a straight spine asked for a ${f.rot} turn`);
    }
  }
});

t("an arc bows across its chord, by the right amount, the right way", () => {
  const pr = FCBlend.spineProfile(arc());
  const mid = pr.at(0.5);
  // Chord 200 long, sagitta 100 → half the chord, across it.
  a(near(mid.v, -0.5, 1e-3), `the midpoint bowed by ${mid.v} of the chord, not 0.5`);
  a(near(mid.u, 0, 1e-3), `the midpoint slid ${mid.u} along the chord`);
  a(near(pr.at(0).u, 0, 1e-9) && near(pr.at(0).v, 0, 1e-9), "the start is not on the chord");
  a(near(pr.at(1).u, 0, 1e-9) && near(pr.at(1).v, 0, 1e-9), "the end is not on the chord");
});

t("the profile is read by ARC LENGTH, not by point index", () => {
  /* The distinction the whole engine header is about. A polyline dense at one
     end and sparse at the other has the same shape and a different index
     distribution; sampling by index would move the midpoint. */
  const dense = [];
  for (let i = 0; i <= 200; i++) dense.push([i*0.25, 0]);       // 0..50, tight
  for (let i = 1; i <= 5; i++)   dense.push([50 + i*10, 0]);     // 50..100, loose
  // Bend it: y = -(x*(100-x))/100, a parabola over the same 0..100 chord.
  const bent = dense.map(([x]) => [x, -(x*(100-x))/100]);
  const pr = FCBlend.spineProfile(bent);
  const halfway = pr.at(0.5);
  a(halfway.u > -0.12 && halfway.u < 0.12,
    `arc-length halfway landed ${halfway.u} of the chord away from the middle — that is index sampling`);
});

t("the tangent sweeps from -90° through the chord's angle to +90°", () => {
  /* A semicircle leaves its start heading straight ACROSS the chord and comes
     back to it the same way, and at the top it runs PARALLEL to the chord. So
     the turn relative to the chord is -π/2 → 0 → +π/2, and it is 0 at the
     midpoint rather than π/2 — which is what this test asserted first, wrongly. */
  const pr = FCBlend.spineProfile(arc());
  const deg = x => pr.at(x).rot * 180 / Math.PI;
  a(Math.abs(deg(0.5)) < 1, `the tangent at the top is ${deg(0.5)}°, not along the chord`);
  a(Math.abs(deg(0) + 90) < 2, `the tangent at the start is ${deg(0)}°, not -90°`);
  a(Math.abs(deg(1) - 90) < 2, `the tangent at the end is ${deg(1)}°, not +90°`);
  let prev = -Infinity;
  for (let i = 0; i <= 20; i++){
    const d = deg(i/20);
    a(d > prev - 1e-6, `the turn went backwards at t=${i/20}: ${d}° after ${prev}°`);
    prev = d;
  }
});

t("the tangent is smooth, not one segment's direction", () => {
  /* A per-segment tangent is piecewise constant: it holds still and then jumps
     by a whole segment's turn. Flattening the same curve at two densities would
     then orient the steps differently, which is a rendering detail leaking into
     the result. */
  const coarse = FCBlend.spineProfile(arc(40)), fine = FCBlend.spineProfile(arc(2000));
  for (const tt of [0.1, 0.3, 0.5, 0.7, 0.9])
    a(Math.abs(coarse.at(tt).rot - fine.at(tt).rot) < 0.02,
      `t=${tt}: 40 segments gave ${coarse.at(tt).rot}, 2000 gave ${fine.at(tt).rot}`);
  let worst = 0, prev = FCBlend.spineProfile(arc()).at(0).rot;
  const pr = FCBlend.spineProfile(arc());
  for (let i = 1; i <= 400; i++){
    const r = pr.at(i/400).rot;
    worst = Math.max(worst, Math.abs(r - prev)); prev = r;
  }
  a(worst < 0.02, `the tangent jumps by ${worst} rad between neighbouring samples`);
});

t("the same curve anywhere, at any size or angle, gives the same profile", () => {
  const base = FCBlend.spineProfile(arc());
  for (const tr of [{k:0.05}, {k:12}, {deg:37}, {deg:-140, k:3}, {tx:-8000, ty:2500}, {k:0.4, deg:90, tx:600, ty:-600}]){
    const pr = FCBlend.spineProfile(xform(arc(), tr));
    a(pr, `rejected under ${JSON.stringify(tr)}`);
    for (const tt of [0.2, 0.5, 0.8]){
      const x = base.at(tt), y = pr.at(tt);
      a(near(x.u, y.u, 1e-6) && near(x.v, y.v, 1e-6),
        `${JSON.stringify(tr)} at t=${tt}: ${y.u},${y.v} vs ${x.u},${x.v}`);
      a(near(x.rot, y.rot, 1e-6), `${JSON.stringify(tr)} at t=${tt}: turn ${y.rot} vs ${x.rot}`);
    }
  }
});

t("a closed loop is refused rather than guessed at", () => {
  const loop = Array.from({length:60}, (_,i) => {
    const th = i/60*Math.PI*2; return [Math.cos(th)*50, Math.sin(th)*50];
  });
  a(FCBlend.spineProfile([...loop, loop[0]]) === null, "a closed loop was accepted");
  a(FCBlend.spineProfile([[10,10],[10,10],[10,10]]) === null, "a zero-length path was accepted");
  a(FCBlend.spineProfile([[0,0],[50,50],[0,0]]) === null,
    "a path that returns to its start was accepted — its chord is zero and every reading divides by it");
  a(FCBlend.spineProfile([[1,1]]) === null, "a single point was accepted");
  a(FCBlend.spineProfile([]) === null, "an empty path was accepted");
  a(FCBlend.spineProfile(null) === null, "null was accepted");
});

t("the turn is wrapped, so it is the same number wherever the path was drawn", () => {
  // `atan2` and the chord angle wrap independently: without normalisation the
  // SAME curve reports a turn 2π out depending on how it happens to lie.
  for (const deg of [0, 37, 90, -140, 179, 181, 270, -359]){
    const pr = FCBlend.spineProfile(xform(arc(), { deg }));
    for (const tt of [0, 0.2, 0.5, 0.8, 1]){
      const r = pr.at(tt).rot;
      a(r > -Math.PI - 1e-9 && r <= Math.PI + 1e-9, `at ${deg}°, t=${tt}: turn ${r} is outside (-π, π]`);
    }
  }
});

t("t is clamped, not extrapolated", () => {
  const pr = FCBlend.spineProfile(arc());
  for (const [x, y] of [[-1, 0], [-0.0001, 0], [2, 1], [1.5, 1]]){
    const g = pr.at(x), w = pr.at(y);
    a(near(g.u, w.u, 1e-9) && near(g.v, w.v, 1e-9), `t=${x} did not clamp to ${y}`);
  }
});

/* ---------------------------------------------------------------------------
   2. The caller — the profile being right is only half
--------------------------------------------------------------------------- */

const has = (re, m) => a(re.test(pro), m);

/* The spine-picking block, lifted and RUN. Grepping for the warning strings
   only proved the messages exist; it could not tell whether the code reaches
   them, and a sabotage that took the FIRST of several open paths sailed
   straight through a source-text check. */
const PICK = (() => {
  const i = pro.indexOf("  let spine = null, spineWarn = \"\";");
  a(i > 0, "the spine-picking block could not be found");
  const j = pro.indexOf("  if (spineWarn) toast(", i);
  a(j > i, "the end of the spine-picking block could not be found");
  return pro.slice(i, j);
})();

function pick(kinds, spineOn, move){
  // `kinds` is one entry per selected shape: true = an open path.
  const ordered = kinds.map((open, i) => ({ id:i, open }));
  const polysOf = new Map(ordered.map(s => [s.id, s.open
    ? [{ closed:false, pts:[[0,0],[10,0]] }]
    : [{ closed:true, pts:[[0,0],[5,0],[5,5]] }]]));
  const out = new Function("ordered", "polysOf", "o",
    PICK + "\nreturn { spine, spineWarn, ends: ordered.map(s => s.id) };")(
    ordered, polysOf, { spine: spineOn, spineMove: !!move });
  return out;
}

const SAMPLE = new Function(grabFn("spineSamplePoints") + "\nreturn spineSamplePoints;")();

t("the spine is taken out of the ends, not blended as one of them", () => {
  const r = pick([false, false, true], true);
  a(r.spine && r.spine.id === 2, "the open path was not picked as the spine");
  a(r.ends.length === 2 && !r.ends.includes(2), `the spine is still an end: ${r.ends}`);
  a(!r.spineWarn, `it warned anyway: ${r.spineWarn}`);
});

t("a closed path is a candidate ONLY in the mode that can use one", () => {
  const closedOnly = [false, false, false];       // every shape is a closed outline
  a(!pick(closedOnly, true, false).spine, "a closed path was taken as a spine in bend-only mode");
  const moved = pick(closedOnly, true, true);
  a(moved.spine, "a closed path was refused even in replace-spine mode");
  a(moved.spine.id === 2, "the topmost closed path was not the one chosen");
  a(moved.ends.length === 2, "the closed spine was not taken out of the ends");
  // And an open one still works in both.
  a(pick([false, false, true], true, false).spine, "an open path stopped working");
  a(pick([false, false, true], true, true).spine, "an open path stopped working in move mode");
});

t("a closed spine is walked all the way back to its start", () => {
  const ring = [[0,0],[10,0],[10,10],[0,10]];
  const out = SAMPLE({ closed:true, pts:ring });
  a(out.length === 5, `${out.length} points — the wrap back to the start is missing`);
  a(out[4][0] === 0 && out[4][1] === 0, `the path ends at ${out[4]}, not back at its start`);
  const open = SAMPLE({ closed:false, pts:ring });
  a(open.length === 4, "an open path was closed up");
  a(SAMPLE({ closed:true, pts:[[1,1]] }).length === 1, "a single point was duplicated");
  a(SAMPLE(null).length === 0 && SAMPLE({ closed:true }).length === 0, "a missing path threw");
});

t("only an OPEN path can be the spine when the ends must stay put", () => {
  const r = pick([false, false, false], true, false);
  a(!r.spine, "a closed shape was taken as the spine");
  a(/no open path/.test(r.spineWarn), `wrong warning: ${r.spineWarn}`);
  a(r.ends.length === 3, "shapes were dropped from the ends anyway");
});

t("several candidates resolve to the TOPMOST, and say so", () => {
  /* This asserted a REFUSAL until closed paths became eligible, at which point
     "two circles and a loop" made every shape a candidate and refusing would
     have made replace-spine mode unusable. Topmost is Illustrator's rule and
     the layer list already shows it — but it must be announced, or it is a
     guess wearing a rule's clothes. */
  const r = pick([false, true, true], true);
  a(r.spine && r.spine.id === 2, `picked ${r.spine && r.spine.id}, not the topmost`);
  a(/topmost of 2 paths/.test(r.spineWarn), `it did not say which: ${r.spineWarn}`);
  a(r.ends.length === 2, "the chosen spine is still an end");
  // A single candidate is not worth a message.
  a(!pick([false, false, true], true).spineWarn, "a single obvious spine still nagged");
});

t("the spine is not taken if it would leave fewer than two ends", () => {
  const r = pick([false, true], true);
  a(!r.spine, "the spine was removed, leaving a single end");
  a(r.ends.length === 2, "the selection was stripped anyway");
  a(/two shapes besides the path/.test(r.spineWarn), `wrong warning: ${r.spineWarn}`);
});

t("with the option off nothing is treated as a spine", () => {
  for (const kinds of [[false,false,true],[false,true,true],[false,false,false]]){
    const r = pick(kinds, false);
    a(!r.spine, `${kinds}: a spine was picked with the option off`);
    a(!r.spineWarn, `${kinds}: it warned with the option off`);
    a(r.ends.length === kinds.length, `${kinds}: the ends changed with the option off`);
  }
});

t("it is opt-in, and off by default", () => {
  const m = pro.match(/const BLEND_DEFAULTS = Object\.freeze\(\{[^}]*\}\)/);
  a(m, "the blend defaults could not be found");
  a(/spine:false/.test(m[0]), `spine is not off by default: ${m[0]}`);
  a(/orient:true/.test(m[0]), `orientToPath is not on by default: ${m[0]}`);
  a(/data-bl="spine"/.test(pro), "there is no control for it");
  a(/data-bl="orient"/.test(pro), "there is no orientToPath control");
});

t("an ambiguous or missing spine is named, not guessed at", () => {
  has(/topmost of \$\{open\.length\} paths/, "the chosen spine is never named");
  has(/no open path is selected/, "a missing spine is silent");
  has(/blended in a straight line/, "the fallback is not stated");
});

t("a closed spine is refused in the mode that cannot use it, and offered the one that can", () => {
  has(/A closed loop has no direction to follow/, "a closed spine fails silently");
  has(/Move the two shapes onto the path/, "the mode that CAN use a closed loop is not offered");
  has(/if \(!spineProf\)\{[\s\S]{0,60}spine = null;/, "a rejected profile still leaves the spine attached");
  has(/if \(!spineCur\)\{ spine = null;/, "a zero-length path still leaves the spine attached");
});

/* ---- replace-spine mode ---- */

t("a closed loop works once the ends are allowed to move", () => {
  /* Sampled the way `shapeWorldPolys` really emits a closed shape: the first
     point is NOT repeated at the end. That matters — such a path's chord is
     one segment long rather than zero, so a `chord > 0` guard does not catch
     it, which is why the CLOSED FLAG is what gates the two modes and not the
     measured length. The caller appends the wrap point before sampling. */
  const ring = Array.from({length:96}, (_,i) => {
    const th = i/96*Math.PI*2; return [200 + Math.cos(th)*100, 200 + Math.sin(th)*100];
  });
  const loop = ring.concat([ring[0]]);
  a(FCBlend.spineProfile(ring).chord < 8 && FCBlend.spineProfile(ring).chord > 0,
    "a closed outline's chord is not the near-zero the old guard assumed");
  const c = FCBlend.spineCurve(loop);
  a(c, "the moving model rejected a closed loop");
  a(c.closedish === true, "a loop was not recognised as chordless");
  for (const tt of [0, 0.25, 0.5, 0.75, 1]){
    const q = c.at(tt);
    a(Math.abs(Math.hypot(q.x-200, q.y-200) - 100) < 1.5,
      `t=${tt} left the loop: ${q.x},${q.y}`);
  }
  // A quarter of the way round a circle is a quarter turn.
  a(Math.abs(Math.abs(c.at(0.25).rot) - Math.PI/2) < 0.1,
    `a quarter of the loop turned by ${c.at(0.25).rot}`);
});

t("only the two OUTER ends are moved", () => {
  const i = pro.indexOf("if (spineCur && runs.length >= 2){");
  a(i > 0, "the ends are never moved");
  const body = pro.slice(i, pro.indexOf("// Only steps whose BOTH ends", i));
  a(/\[\[0, 0\], \[runs\.length-1, 1\]\]/.test(body),
    "every end is dragged onto the path, not just the first and last");
  a(/for \(const sh of runs\[idx\]\.shapes\)/.test(body),
    "a grouped end would be torn apart — only one member moves");
  a(/for \(const q of polysOf\.get\(sh\.id\)\) for \(const r of q\.pts\)/.test(body),
    "the cached outlines are not moved with the shapes, so everything below reads stale points");
  a(pro.indexOf("pushHistory();", pro.indexOf("function blendShapes")) < i,
    "the ends move before the undo point is taken");
});

t("the two modes are exclusive, and neither is on by default", () => {
  const m = pro.match(/const BLEND_DEFAULTS = Object\.freeze\(\{[^}]*\}\)/);
  a(/spineMove:false/.test(m[0]), `replace-spine is on by default: ${m[0]}`);
  a(/data-bl="spineMove"/.test(pro), "there is no control for it");
  has(/if \(o\.spineMove\)\{/, "the option is never read");
  // One profile or the other, never both — they place the steps differently.
  has(/if \(spineCur\)\{[\s\S]{0,900}\} else if \(spineProf\)\{/,
    "both placement models could run for one blend");
});

t("the spine stays selected so a rebuild keeps it", () => {
  has(/if \(spine\) sel\.add\(spine\.id\)/,
    "the spine is dropped from the selection — pressing again would fall back to a straight line");
});

t("orientToPath turns the step about itself, then moves it", () => {
  const i = pro.indexOf("const bp = bend(st.eased);");
  a(i > 0, "the bend is not applied to the steps");
  const rotAt = pro.indexOf("if (bp.rot){", i), movAt = pro.indexOf("q[0] += bp.dx", i);
  a(rotAt > 0 && movAt > rotAt,
    "the step is moved before it is turned — the turn would swing it off the path");
});

t("the orient toggle actually gates the rotation", () => {
  has(/rot: o\.orient === false \? 0 : f\.rot/, "orientToPath does not switch anything off");
});

/* ---- the caller's arithmetic, lifted and run ---- */

/* Lifted LAZILY. At module top level a moved landmark threw before any test
   ran and killed the whole file with a stack trace — which a sabotage runner
   reads as "no failures", because there is no report at all. Rule 19 again,
   in a new disguise. */
const bendSrc = () => {
  /* Sliced between two NAMED landmarks. It used to start at `let bend = null`
     and run to the step loop, which quietly stopped including p0/p1 the moment
     they were hoisted above it for the distance-spacing rule — and picked up
     the step-count call at the other end. Both ends name a line that exists
     for its own reasons, so the slice moves when the code does. */
  const i = pro.indexOf("    const p0 = mean(A.polys), p1 = mean(B.polys);");
  a(i > 0, "the run measurement could not be found");
  const j = pro.indexOf("    /* The distance the steps travel.", i);
  a(j > i, "the end of the bend builder could not be found");
  return pro.slice(i, j);
};

function bendFor(spinePts, p0, p1, orient, move){
  const mean = polys => {
    let x=0, y=0, n=0;
    for (const q of polys) for (const r of q.pts){ x+=r[0]; y+=r[1]; n++; }
    return n ? [x/n, y/n] : [0,0];
  };
  const A = { polys:[{ pts:[p0] }] }, B = { polys:[{ pts:[p1] }] };
  const fn = new Function("spineProf","spineCur","A","B","mean","o","FCBlend",
                          bendSrc() + "\nreturn bend;");
  return fn(move ? null : FCBlend.spineProfile(spinePts),
            move ? FCBlend.spineCurve(spinePts) : null,
            A, B, mean, { orient }, FCBlend);
}

t("with the ends moved, the steps land ON the path, not beside it", () => {
  // The ends are moved first, so the run's chord IS the path's chord and the
  // correction is simply "where the path is" minus "where the straight line is".
  const P = arc();                       // (0,0) to (200,0), bowing to y=-100
  const b = bendFor(P, [0,0], [200,0], true, true);
  for (const tt of [0, 0.25, 0.5, 0.75, 1]){
    const g = b(tt);
    const onLine = [200*tt, 0];
    const landed = [onLine[0] + g.dx, onLine[1] + g.dy];
    const want = FCBlend.spineCurve(P).at(tt);
    a(Math.abs(landed[0]-want.x) < 1e-6 && Math.abs(landed[1]-want.y) < 1e-6,
      `t=${tt}: landed ${landed}, path is at ${want.x},${want.y}`);
  }
});

t("a straight path with the ends moved changes nothing either", () => {
  const b = bendFor(line(0,0,200,0), [0,0], [200,0], true, true);
  for (const tt of [0, 0.3, 0.5, 1]){
    const g = b(tt);
    a(near(g.dx, 0, 1e-9) && near(g.dy, 0, 1e-9), `t=${tt}: moved by ${g.dx},${g.dy}`);
    a(near(g.rot, 0, 1e-9), `t=${tt}: turned by ${g.rot}`);
  }
});

t("a straight spine displaces the run by exactly zero", () => {
  // The property that makes this safe to switch on over an existing blend.
  const b = bendFor(line(0,0,10,0), [100,100], [300,100], true);
  for (const tt of [0, 0.25, 0.5, 0.75, 1]){
    const g = b(tt);
    a(near(g.dx, 0, 1e-9) && near(g.dy, 0, 1e-9), `t=${tt}: moved by ${g.dx},${g.dy}`);
    a(near(g.rot, 0, 1e-9), `t=${tt}: turned by ${g.rot}`);
  }
});

t("the bow scales with the RUN, not with the drawn path", () => {
  // A tiny sketch and a huge one bend a given run identically.
  const small = bendFor(arc(400, 5, 5, 0), [0,0], [400,0], true);
  const big   = bendFor(arc(400, 4000, 4000, 0), [0,0], [400,0], true);
  const s = small(0.5), g = big(0.5);
  a(near(s.dy, g.dy, 1e-3) && near(s.dx, g.dx, 1e-3),
    `a 10-unit sketch bent by ${s.dx},${s.dy}; a 8000-unit one by ${g.dx},${g.dy}`);
  a(near(s.dy, -200, 0.5), `expected half the 400-long run across it, got ${s.dy}`);
});

t("the bow follows the run's direction, not the canvas", () => {
  // Same spine, a run turned 90°: the bow must turn with it.
  const flat = bendFor(arc(), [0,0], [400,0], true)(0.5);
  const up   = bendFor(arc(), [0,0], [0,400], true)(0.5);
  a(near(flat.dy, -200, 0.5), `horizontal run bowed ${flat.dx},${flat.dy}`);
  a(near(up.dx, 200, 0.5) && near(up.dy, 0, 0.5), `vertical run bowed ${up.dx},${up.dy}`);
});

t("turning orientToPath off leaves the position untouched", () => {
  const on  = bendFor(arc(), [0,0], [400,0], true)(0.3);
  const off = bendFor(arc(), [0,0], [400,0], false)(0.3);
  a(near(on.dx, off.dx, 1e-12) && near(on.dy, off.dy, 1e-12),
    "the orient toggle moved the step as well as turning it");
  a(off.rot === 0, `orient off still asked for a ${off.rot} turn`);
  a(Math.abs(on.rot) > 0.1, "orient on asks for no turn at all on an arc");
});

t("two ends in the same place bend not at all, and turn not at all", () => {
  // A run with no length has no direction, so orienting to the path is
  // meaningless as well as unmeasurable — it must not turn the steps either.
  const b = bendFor(arc(), [50,50], [50,50], true);
  a(b === null, "a zero-length run still built a bend");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

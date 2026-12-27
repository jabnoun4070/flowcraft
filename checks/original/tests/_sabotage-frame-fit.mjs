/* Sabotage sweep for rings-frame-fit.test.mjs and path-hit-area.test.mjs — N+73.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 * Only `flowcraft-pro.html` is touched: both fixes live in the page.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcframe-");

/* --------------------------------------------------------------- */
/* SUBJECT 1 — the frame ringsToPathShape stores. */
const SUITE_A = "rings-frame-fit.test.mjs";
/* The reported state, put straight back: the box is never re-fitted. */
const CANARY_A = ["CANARY — ringsToPathShape stops re-fitting its box",
  [["  refitPathBox(s);\n  return s;\n}\n\n/* ---------- radial repeat ---------- */",
    "  return s;\n}\n\n/* ---------- radial repeat ---------- */"]]];

const A = [
  ["the re-fit runs BEFORE the subpaths exist, so it has nothing to fit",
   /* Both reps write `refitPathBox(s);`, so the second rep's anchor matched
      the one the first had just inserted (rule 41 — an edit made the anchor
      ambiguous). The removal is anchored on the return that follows it. */
   [["  refitPathBox(s);\n  return s;\n}\n\n/* ---------- radial repeat ---------- */", "  return s;\n}\n\n/* ---------- radial repeat ---------- */"],
    ["  x1 = ox; y1 = oy;\n  for (const k of [\"fill\"", "  x1 = ox; y1 = oy;\n  refitPathBox(s);\n  for (const k of [\"fill\""]]],
  ["the origin rounding is REMOVED instead of corrected",
   /* `const ox = Math.round(x1)…` appears twice — knPathShape builds a box the
      same way — so the bare line went SKIP, which is not a pass (rule 38).
      Widened onto the assignment that follows it here and nowhere else. */
   [["  const ox = Math.round(x1), oy = Math.round(y1);\n  s.x = ox; s.y = oy;\n  x1 = ox; y1 = oy;",
     "  const ox = x1, oy = y1;\n  s.x = ox; s.y = oy;\n  x1 = ox; y1 = oy;"]]],
  ["the re-fit moves the artwork instead of renormalising it",
   [["    p.x = (p.x - b.x1)/rx; p.y = (p.y - b.y1)/ry;", "    ;"]]],
  ["the box is fitted to the CONTROL POINTS, so it sits loose around curves",
   [["      if (!a.ho && !b.hi) continue;                   // straight run: the anchors are the extremes",
     "      if (true) continue;                             // straight run: the anchors are the extremes"]]],
  /* MOVED to subject 3. This sabotage lived here for the life of the file and
     was caught by the extent-floor fixture, whose box shrinks by a factor of
     5.9 — but that fixture is a long thin sliver and now takes the ORIENTED
     branch, which assigns w and h on a different line. Nothing left in
     rings-frame-fit can see the claim: every measure in the file reads the
     outline in the shape's own normalised frame, and the points renormalise in
     step with w and h, so the artwork and its box are wrong together and agree
     perfectly. `path-box-fit` lifts `refitPathBox` directly and catches it on
     three assertions. Rule 77 — the right suite is running and this was the
     wrong file. */
  /* SURVIVOR, and measured to be a NON-DEFECT rather than a gap (rule 27).
     Opening the floor from 4 to 40 is invisible to rings-frame-fit, crop and
     seam-crack alike, because the re-fit now overwrites w and h on everything
     it accepts. What the floor still does is keep the normalisation below it
     from dividing by zero on a zero-extent ring — that is load-bearing, and
     the sabotage that would show it is a floor of 0, not of 40. Its VALUE is
     genuinely unobservable now, which is worth knowing before anyone tunes it. */
  ["the extent floor is raised so ordinary faces get a padded box",
   /* Same line as knPathShape's floor (rule 38); anchored with the makeShape
      call that only ringsToPathShape follows it with. */
   [["  const w = Math.max(4, x2-x1), h = Math.max(4, y2-y1);\n  const s = makeShape({ t:\"path\", w, h, subpaths:[] }, x1+w/2, y1+h/2);",
     "  const w = Math.max(40, x2-x1), h = Math.max(40, y2-y1);\n  const s = makeShape({ t:\"path\", w, h, subpaths:[] }, x1+w/2, y1+h/2);"]]],
];

/* --------------------------------------------------------------- */
/* SUBJECT 2 — the hit area. */
const SUITE_B = "path-hit-area.test.mjs";
/* The reported state: every shape picks on its whole axis-aligned frame. */
const CANARY_B = ["CANARY — the hit area goes back to the frame rect",
  [["    : hitD ? `<path d=\"${hitD}\" fill-rule=\"evenodd\" fill=\"transparent\" stroke=\"transparent\" stroke-width=\"${HIT_PAD*2}\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/>`",
    "    : false ? ``"]]];

const B = [
  ["the hit path is not filled, so the interior stops picking",
   [['fill-rule="evenodd" fill="transparent" stroke="transparent"',
     'fill-rule="evenodd" fill="none" stroke="transparent"']]],
  ["the hit path is not stroked, so the grab tolerance is gone",
   [['stroke="transparent" stroke-width="${HIT_PAD*2}"', 'stroke="none" stroke-width="0"']]],
  ["the grab pad is applied as the full width, halving the tolerance",
   [['stroke-width="${HIT_PAD*2}"', 'stroke-width="${HIT_PAD}"']]],
  ["the pad is opened wide enough to reach past the outline again",
   [["  const HIT_PAD = 4;", "  const HIT_PAD = 60;"]]],
  ["the hit path is built from a SECOND construction of the outline",
   [['<path d="${hitD}" fill-rule="evenodd"', '<path d="M0 0L${s.w} 0L${s.w} ${s.h}L0 ${s.h}Z" fill-rule="evenodd"']]],
  ["a path with no outline loses its hit element entirely",
   [['           : `<rect x="-${HIT_PAD}" y="-${HIT_PAD}" width="${s.w+HIT_PAD*2}" height="${s.h+HIT_PAD*2}" fill="transparent" stroke="none"/>`',
     "           : ``"]]],
  ["non-path shapes are given the path hit area too",
   [["    hitD = pathD(s);   // the hit area below is built from THIS, not a second one",
     "    hitD = pathD(s);   // the hit area below is built from THIS, not a second one\n    if (0) hitD = \"\";"],
    ["  const hit = forExport ? \"\"\n    : hitD ?", "  if (s.type !== \"path\") hitD = \"M0 0L1 1Z\";\n  const hit = forExport ? \"\"\n    : hitD ?"]]],
  ["the hit area is emitted into the EXPORT as well",
   [["  const hit = forExport ? \"\"\n    : hitD ?", "  const hit = false ? \"\"\n    : hitD ?"]]],
  ["the outline's corners spike out on a miter join",
   [['stroke-width="${HIT_PAD*2}" stroke-linejoin="round" stroke-linecap="round"', 'stroke-width="${HIT_PAD*2}" stroke-linejoin="miter" stroke-miterlimit="99"']]],
];

/* --------------------------------------------------------------- */
/* SUBJECT 3 — refitPathBox's own guards.
   `path-box-fit.test.mjs` owns these, and until now it read the shipped file
   unconditionally, so nothing here could reach it. The degenerate refusal
   lives here rather than in subject 1 because `ringsToPathShape` cannot
   REACH it: measured, a ring thin enough to be declined either collapses in
   simplification (no subpaths, so the re-fit bails earlier) or is inflated
   past 0.5px by the handles fitHandles gives its end caps — 0.90px for a
   0.08px-thick sliver. Asking subject 1 for a fixture that cannot exist is
   rule 18 in reverse. */
const SUITE_C = "path-box-fit.test.mjs";
const CANARY_C = ["CANARY — refitPathBox stops re-fitting anything",
  [["function refitPathBox(s){", "function refitPathBox(s){ if (1) return false;"]]];
const C = [
  ["the handles are renormalised on one axis only",
   [["    if (p.hi) p.hi = { x: p.hi.x/rx, y: p.hi.y/ry };",
     "    if (p.hi) p.hi = { x: p.hi.x/rx, y: p.hi.y };"]]],
  ["the handles are not renormalised at all",
   [["    if (p.ho) p.ho = { x: p.ho.x/rx, y: p.ho.y/ry };", "    ;"]]],
  ["the re-fit stops declining a degenerate box",
   [["  if (!(W > 0.5) || !(H > 0.5)) return false;                           // refuse to make it degenerate",
     "  ;"]]],
  /* SURVIVOR by rule 42, not by a missing fixture: W = s.w * rx, so `W > 0.5`
     already implies `rx > 1e-6` for any sane box. The flat guard is strictly
     weaker than the degenerate one above it and nothing can get past one and
     be stopped by the other. Left in the source — it documents the intent —
     and left surviving here rather than papered over. */
  ["the re-fit stops declining a FLAT outline",
   [["  if (!(rx > 1e-6) || !(ry > 1e-6)) return false;                       // a flat outline has no box to fit",
     "  ;"]]],
  ["a box that is already tight is re-fitted anyway",
   [["  if (Math.abs(b.x1) < 1e-9 && Math.abs(b.y1) < 1e-9 &&", "  if (false &&"]]],
  ["a rotated box's new centre is not rotated about the old one",
   [["    cx = cx0 + dx*Math.cos(a) - dy*Math.sin(a);", "    cx = cx0 + dx;"]]],
  /* MOVED HERE from subject 1 — see the note there. The extent-floor fixture
     that used to catch it now takes the oriented branch, and no measure in
     rings-frame-fit can see a frame whose SIZE is wrong, because the points
     renormalise in step with it. This suite lifts `refitPathBox` directly and
     `curvedUpright` shrinks 400x260 to 347.5x119.5, so the artwork visibly
     scales when the assignment is dropped. */
  ["the fitted box keeps the OLD width, so the outline overhangs it",
   [["  s.x = cx - W/2; s.y = cy - H/2; s.w = W; s.h = H;",
     "  s.x = cx - W/2; s.y = cy - H/2;"]]],
];

/* --------------------------------------------------------------- */
/* SUBJECT 4 — the ORIENTED branch of refitPathBox, added N+74.
   `oriented-frame.test.mjs` owns it. Nothing in subjects 1-3 reaches these
   lines: subject 3's fixtures are circles and near-isotropic curves that stay
   upright by design, which is what keeps the AXIS-ALIGNED sabotages above
   alive now that the branch exists. */
const SUITE_D = "oriented-frame.test.mjs";
/* The reported state, put straight back: nothing is ever oriented. A threshold
   of 0 can never be beaten, since `area < 0 * W * H` is false for any box. */
const CANARY_D = ["CANARY — refitPathBox stops orienting anything",
  [["  const ORIENT_MAX_AREA = 0.80;", "  const ORIENT_MAX_AREA = 0;"]]];
const D = [
  ["the threshold is opened, so BOTH traps ship",
   /* A ratio of 9 adopts everything. The quarter turn and the fractional tilt
      both sit at exactly 1.0000 and are refused only by this number. */
   [["  const ORIENT_MAX_AREA = 0.80;", "  const ORIENT_MAX_AREA = 9;"]]],
  ["the threshold is opened just past the traps, to 1.05",
   /* The sharper version: 9 is absurd and a bound derived from the constant
      would move with it (rule 71). 1.05 is the smallest change that still
      ships the quarter turn, and it must be caught by the same fixtures. */
   [["  const ORIENT_MAX_AREA = 0.80;", "  const ORIENT_MAX_AREA = 1.05;"]]],
  ["the angle is not folded, so a near-vertical bar reads as 68.9 rather than -21.1",
   [["    while (best.deg > 45){ best.deg -= 90; [best.W, best.H] = [best.H, best.W]; }\n" +
     "    while (best.deg <= -45){ best.deg += 90; [best.W, best.H] = [best.H, best.W]; }",
     "    ;"]]],
  ["the sides are not swapped when the angle is folded",
   /* Rule 72: folding the angle and swapping the sides are two halves of one
      change, and a fixture that only reads `rot` cannot tell them apart. */
   [["    while (best.deg > 45){ best.deg -= 90; [best.W, best.H] = [best.H, best.W]; }",
     "    while (best.deg > 45){ best.deg -= 90; }"]]],
  ["the orientation REPLACES the frame's existing rot instead of adding to it",
   [["    s.rot = (((s.rot || 0) + orient.deg) % 360 + 360) % 360;",
     "    s.rot = ((orient.deg % 360) + 360) % 360;"]]],
  ["the new centre is not mapped through pL2W, so the artwork jumps",
   [["    const c = pL2W(s, orient.mx/s.w, orient.my/s.h);",
     "    const c = { x: s.x + orient.mx, y: s.y + orient.my };"]]],
  ["the ANCHORS are not turned into the new frame",
   [["      p.x = (dx*ux + dy*uy)/OW + 0.5; p.y = (-dx*uy + dy*ux)/OH + 0.5;",
     "      p.x = dx/OW + 0.5; p.y = dy/OH + 0.5;"]]],
  ["the HANDLES are not turned into the new frame",
   [["      if (p.hi) p.hi = { x: (p.hi.x*sw*ux + p.hi.y*sh*uy)/OW, y: (-p.hi.x*sw*uy + p.hi.y*sh*ux)/OH };",
     "      if (p.hi) p.hi = { x: p.hi.x*sw/OW, y: p.hi.y*sh/OH };"]]],
  ["the handles are turned the WRONG WAY — the rotation's sign is flipped",
   [["      if (p.ho) p.ho = { x: (p.ho.x*sw*ux + p.ho.y*sh*uy)/OW, y: (-p.ho.x*sw*uy + p.ho.y*sh*ux)/OH };",
     "      if (p.ho) p.ho = { x: (p.ho.x*sw*ux - p.ho.y*sh*uy)/OW, y: (p.ho.x*sw*uy + p.ho.y*sh*ux)/OH };"]]],
  ["the oriented box stops refusing a degenerate frame, so a diagonal line collapses",
   [["    if (!(best.W > 0.5) || !(best.H > 0.5)) return null;               // same refusal as above",
     "    ;"]]],
  ["the calipers take the FIRST hull edge rather than the smallest box",
   [["      if (best && !(area < best.area)) continue;", "      if (best) continue;"]]],
  ["the box is fitted to the hull of the ANCHORS, not of the sampled curve",
   [["    const P = b.pts.map(q => ({ x: q.x * s.w, y: q.y * s.h }));         // frame space, in px",
     "    const P = (s.subpaths||[]).flatMap(sp => (sp.pts||[]).map(q => ({ x: q.x * s.w, y: q.y * s.h })));"]]],
];

/* --------------------------------------------------------------- */
function run(suite, name, reps){
  let out = proSrc;
  for (const [from, to] of reps){
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const proPath = dir + "/pro.html";
  writeFileSync(proPath, out);
  try {
    const r = execFileSync("node", [suite],
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 180000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 240000 }); }
  catch { console.error(`BASELINE DID NOT RUN — refusing to sweep. ${suite}`); process.exit(2); }
  if (!/ 0 failed$/.test(r.trim().split("\n").pop())){
    console.error(`BASELINE IS RED — refusing to sweep. ${suite}`); process.exit(2);
  }
  const n = +(/(\d+) passed/.exec(r) || [0, 0])[1];
  if (n < minAssertions){
    console.error(`WRONG SUITE — ${suite} ran ${n} assertions, expected at least ${minAssertions}.`);
    process.exit(2);
  }
  console.log(`baseline green — ${suite}, ${n} assertions`);
}

let caught = 0, total = 0, skipped = 0;
const survivors = [];
for (const [suite, min, canary, set] of [[SUITE_A, 11, CANARY_A, A], [SUITE_B, 12, CANARY_B, B], [SUITE_C, 8, CANARY_C, C], [SUITE_D, 15, CANARY_D, D]]){
  requireGreenBaseline(suite, min);
  const c = run(suite, canary[0], canary[1]);
  if (!c || !c.red){
    console.error(`CANARY SURVIVED — the sabotage never reached ${suite}'s subject.`);
    process.exit(3);
  }
  console.log(`canary ok — ${suite} |`, c.why);
  for (const [name, reps] of set){
    const res = run(suite, name, reps);
    if (!res){ skipped++; continue; }
    console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
    total++; if (res.red) caught++; else survivors.push(name);
  }
}
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

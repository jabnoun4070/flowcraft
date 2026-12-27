/* Sabotage sweep for transform-exact.test.mjs — N+56.
 * Two-file form cloned from _sabotage-corner-multi.mjs. Gated on a green
 * baseline plus an assertion count, canary first. A run that cannot finish
 * counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fctf-");

const SUITE = "transform-exact.test.mjs";

/* The orbit in tfRotateOne, as the canary: turn the shape on its own axis but
   do not move its centre. If this survives, nothing here reaches the geometry. */
const CANARY = ["pro", "CANARY — the centre stops orbiting the origin",
  [["  const nx = O.x + dx * ca - dy * sa, ny = O.y + dx * sa + dy * ca;\n  s.x = nx - s.w / 2; s.y = ny - s.h / 2;\n  s.rot = (s.rot || 0) + deg;",
    "  s.rot = (s.rot || 0) + deg;"]]];

const S = [
  /* ---- tfOriginPoint ---- */
  ["pro", "the origin ignores the anchor and is always the centre",
   [["  const ax = snap9Axis(anchor || \"c\", \"x\"), ay = snap9Axis(anchor || \"c\", \"y\");",
     "  const ax = 0, ay = 0;"]]],
  ["pro", "the anchor's x component is used on both axes",
   [["  return { x: b.x + b.w * (ax + 1) / 2, y: b.y + b.h * (ay + 1) / 2 };",
     "  return { x: b.x + b.w * (ax + 1) / 2, y: b.y + b.h * (ax + 1) / 2 };"]]],
  ["pro", "the origin is measured from one shape rather than the selection box",
   [["  const b = shapesBBox((shapes || []).filter(Boolean));\n  if (!b) return null;",
     "  const b = shapesBBox([(shapes || []).filter(Boolean)[0]]);\n  if (!b) return null;"]]],

  /* ---- tfRotateOne ---- */
  ["pro", "the shape orbits but never turns on its own axis",
   [["  s.x = nx - s.w / 2; s.y = ny - s.h / 2;\n  s.rot = (s.rot || 0) + deg;",
     "  s.x = nx - s.w / 2; s.y = ny - s.h / 2;"]]],
  ["pro", "the rotation runs backwards",
   [["  const ang = deg * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);\n  const cx = s.x + s.w / 2",
     "  const ang = -deg * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);\n  const cx = s.x + s.w / 2"]]],
  ["pro", "the orbit's sine term loses its sign, which is right only at 0 and 180",
   [["  const nx = O.x + dx * ca - dy * sa, ny = O.y + dx * sa + dy * ca;",
     "  const nx = O.x + dx * ca + dy * sa, ny = O.y + dx * sa + dy * ca;"]]],
  ["pro", "the new angle REPLACES the old one instead of adding to it",
   [["  s.rot = (s.rot || 0) + deg;", "  s.rot = deg;"]]],
  ["pro", "the position is rounded, so a full turn drifts",
   [["  s.x = nx - s.w / 2; s.y = ny - s.h / 2;\n  s.rot = (s.rot || 0) + deg;",
     "  s.x = Math.round(nx - s.w / 2); s.y = Math.round(ny - s.h / 2);\n  s.rot = (s.rot || 0) + deg;"]]],

  /* ---- tfReflectOne ---- */
  ["pro", "the axis angle is not doubled — R(2T).M(0) becomes R(T).M(0)",
   [["  const ang = 2 * deg * Math.PI / 180, c2 = Math.cos(ang), s2 = Math.sin(ang);",
     "  const ang = deg * Math.PI / 180, c2 = Math.cos(ang), s2 = Math.sin(ang);"]]],
  ["pro", "the reflection is a rotation — the y row keeps its sign",
   [["  const nx = O.x + dx * c2 + dy * s2, ny = O.y + dx * s2 - dy * c2;",
     "  const nx = O.x + dx * c2 + dy * s2, ny = O.y + dx * s2 + dy * c2;"]]],
  ["pro", "the reflected angle drops the 2T term, so only the centre reflects",
   [["  s.rot = 2 * deg - (s.rot || 0);", "  s.rot = -(s.rot || 0);"]]],
  ["pro", "the reflected angle keeps rot's sign",
   [["  s.rot = 2 * deg - (s.rot || 0);", "  s.rot = 2 * deg + (s.rot || 0);"]]],
  ["pro", "the flip is never toggled, so it is a rotation not a mirror",
   [["  s.flipV = !s.flipV;", "  "]]],
  ["pro", "the flip goes on the wrong axis of the local box",
   [["  s.flipV = !s.flipV;", "  s.flipH = !s.flipH;"]]],
  ["pro", "the centre is not reflected, only the shape",
   [["  s.x = nx - s.w / 2; s.y = ny - s.h / 2;\n  s.rot = 2 * deg - (s.rot || 0);",
     "  s.rot = 2 * deg - (s.rot || 0);"]]],

  /* ---- tfScaleOne ---- */
  ["pro", "the box grows but the centre does not move away from the origin",
   [["  const nx = O.x + (cx - O.x) * sx, ny = O.y + (cy - O.y) * sy;",
     "  const nx = cx, ny = cy;"]]],
  ["pro", "the vertical factor is used on both axes",
   [["  const nx = O.x + (cx - O.x) * sx, ny = O.y + (cy - O.y) * sy;",
     "  const nx = O.x + (cx - O.x) * sy, ny = O.y + (cy - O.y) * sy;"]]],
  ["pro", "the box is scaled on one axis only",
   [["  s.w = s.w * sx; s.h = s.h * sy;", "  s.w = s.w * sx;"]]],
  ["pro", "the stroke never scales, whatever the preference says",
   [["  if (typeof s.strokeW === \"number\" && strokes !== false) s.strokeW = s.strokeW * k;", "  "]]],
  ["pro", "the stroke always scales, so the option does nothing",
   [["  if (typeof s.strokeW === \"number\" && strokes !== false) s.strokeW = s.strokeW * k;",
     "  if (typeof s.strokeW === \"number\") s.strokeW = s.strokeW * k;"]]],
  ["pro", "an omitted argument means OFF, silently changing every existing caller",
   [["  if (typeof s.strokeW === \"number\" && strokes !== false) s.strokeW = s.strokeW * k;",
     "  if (typeof s.strokeW === \"number\" && strokes === true) s.strokeW = s.strokeW * k;"]]],
  ["pro", "the option also stops the corner radii scaling, changing the silhouette",
   [["  if (s.corners) s.corners = scaleCornerRadii(s.corners, k);",
     "  if (s.corners && strokes !== false) s.corners = scaleCornerRadii(s.corners, k);"]]],
  ["pro", "the option also stops the font scaling",
   [["  if (typeof s.fontSize === \"number\") s.fontSize = s.fontSize * k;",
     "  if (typeof s.fontSize === \"number\" && strokes !== false) s.fontSize = s.fontSize * k;"]]],
  ["pro", "the command ignores the preference and always scales the stroke",
   [["    else tfScaleOne(s, sx, sy, O, scaleStrokesOn());", "    else tfScaleOne(s, sx, sy, O, true);"]]],
  ["pro", "the preference defaults OFF",
   [["let scaleStrokes = true;", "let scaleStrokes = false;"]]],
  ["pro", "an unset key is read as OFF, so a first-time user gets the changed behaviour",
   [["try { scaleStrokes = localStorage.getItem(SCALE_STROKES_KEY) !== \"off\"; } catch(e){}",
     "try { scaleStrokes = localStorage.getItem(SCALE_STROKES_KEY) === \"on\"; } catch(e){}"]]],
  ["pro", "the preference is never persisted",
   [["  try { localStorage.setItem(SCALE_STROKES_KEY, scaleStrokes ? \"on\" : \"off\"); } catch(e){}", "  "]]],
  ["pro", "setting the preference does not change it",
   [["  scaleStrokes = !!on;", "  "]]],
  ["pro", "the DRAG HANDLE ignores the preference, so typing and dragging disagree",
   [["      if (typeof sn.strokeW===\"number\" && scaleStrokesOn()) s.strokeW = Math.max(0, +(sn.strokeW*fct).toFixed(2));",
     "      if (typeof sn.strokeW===\"number\") s.strokeW = Math.max(0, +(sn.strokeW*fct).toFixed(2));"]]],
  ["pro", "the stroke-scaling entry is gone from the menu",
   [["          + `<button class=\"mi\" data-cx=\"tfstrokes\">${scaleStrokesOn() ? \"☑\" : \"☐\"} Scale stroke width <span class=\"hint\">also applies to dragging</span></button>`\n", "  "]]],
  ["pro", "nothing handles the stroke-scaling entry",
   [["  if (act === \"tfstrokes\"){ setScaleStrokes(!scaleStrokesOn()); ctxTransformMenu(); return; }", "  "]]],
  ["pro", "the tick never re-renders, so it does not change under your finger",
   [["  if (act === \"tfstrokes\"){ setScaleStrokes(!scaleStrokesOn()); ctxTransformMenu(); return; }",
     "  if (act === \"tfstrokes\"){ setScaleStrokes(!scaleStrokesOn()); return; }"]]],
  ["pro", "the font size stops scaling",
   [["  if (typeof s.fontSize === \"number\") s.fontSize = s.fontSize * k;", "  "]]],
  ["pro", "the per-anchor corner radii stop scaling",
   [["  if (s.corners) s.corners = scaleCornerRadii(s.corners, k);", "  "]]],
  ["pro", "the corner radius and cr stop scaling",
   [["  if (typeof s.cr === \"number\")       s.cr = s.cr * k;", "  "]]],
  ["pro", "the scalar factor is the sum rather than the geometric mean",
   [["  const k = Math.sqrt(Math.abs(sx * sy));", "  const k = (sx + sy) / 2 + 0.01;"]]],

  /* ---- transformExact ---- */
  /* Rule 14: flipSelection opens with the byte-identical filter, so the bare
     line matches twice. Widened onto the refusal below it, which is this
     function's alone. */
  ["pro", "locked shapes are transformed",
   [["  const list = (shapes || []).filter(s => s && !s.locked);\n  if (!list.length){ toast(\"Select something unlocked to transform\"); return false; }",
     "  const list = (shapes || []).filter(Boolean);\n  if (!list.length){ toast(\"Select something unlocked to transform\"); return false; }"]]],
  ["pro", "a zero rotation still pushes an undo step",
   [["  if (kind === \"rotate\" && !angle){ toast(\"Turning by nothing changes nothing\"); return false; }", "  "]]],
  ["pro", "a zero or negative scale is applied",
   [["    if (!(sx > 0) || !(sy > 0)){", "    if (false){"]]],
  ["pro", "a 100% scale still pushes an undo step",
   [["    if (sx === 1 && sy === 1){ toast(\"100% changes nothing\"); return false; }", "  "]]],
  /* Aimed at the TOP of the function, not at the `!O` guard. The first version
     of this moved pushHistory above `const O =` only — and every refusal that
     can actually fire already returned before both positions, so the sabotage
     was a no-op and survived for that reason rather than for a missing test.
     Rule 27: measure what the change does before calling a survivor a gap. */
  ["pro", "history is pushed before the refusals rather than after",
   [["  o = o || {};\n  const list = (shapes || []).filter(s => s && !s.locked);",
     "  o = o || {};\n  pushHistory();\n  const list = (shapes || []).filter(s => s && !s.locked);"]]],
  ["pro", "Copy transforms the ORIGINAL and leaves the duplicate behind",
   [["  for (const s of targets){\n    if (kind === \"rotate\")  tfRotateOne(s, angle, O);",
     "  for (const s of list){\n    if (kind === \"rotate\")  tfRotateOne(s, angle, O);"]]],
  ["pro", "the copy keeps the original's id",
   [["      d.id = state.nextId++;", "      "]]],
  ["pro", "the copy is never added to the document",
   [["    state.shapes.push(...targets);", "    "]]],
  ["pro", "the copy is not selected, so a second press re-transforms the original",
   [["    sel = new Set(targets.map(s => s.id)); selConn = null; pathEditId = null;", "    "]]],
  ["pro", "Reflect is routed to the rotation",
   [["    else if (kind === \"reflect\") tfReflectOne(s, angle, O);",
     "    else if (kind === \"reflect\") tfRotateOne(s, angle, O);"]]],
  ["pro", "the origin is computed AFTER the copies are added, so it drifts",
   [["  const O = tfOriginPoint(list, o.anchor || \"c\");", "  const O = tfOriginPoint(state.shapes, o.anchor || \"c\");"]]],
  ["pro", "the anchor argument is ignored and the centre always wins",
   [["  const O = tfOriginPoint(list, o.anchor || \"c\");", "  const O = tfOriginPoint(list, \"c\");"]]],

  /* ---- reachability ---- */
  ["pro", "the Rotate entry is gone from the menu",
   [["      <button class=\"mi\" data-cx=\"rotexact\">⟳ Rotate by… ▸</button>\n", "  "]]],
  ["pro", "the Reflect entry is gone from the menu",
   [["      <button class=\"mi\" data-cx=\"reflexact\">⇋ Reflect about… ▸</button>\n", "  "]]],
  ["pro", "the Scale entry is gone from the menu",
   [["      <button class=\"mi\" data-cx=\"scaleexact\">⤢ Scale by… ▸</button>\n", "  "]]],
  /* The REPORTED fault: Apply closed the menu, so repeating cost four actions.
     Two sabotages, because dropping the re-render and putting it in the wrong
     ORDER are different bugs — the second still re-opens, but against the
     pre-copy selection, so the fan piles up on one spot. */
  ["pro", "Apply closes the submenu, so one press costs four to repeat",
   [["    ctxTransformMenu();\n    return;\n  }", "    return;\n  }"]]],
  ["pro", "the submenu is rebuilt BEFORE the transform, so a copy stacks on itself",
   [["    transformExact([...sel].map(byId).filter(Boolean), kind, o);",
     "    ctxTransformMenu();\n    transformExact([...sel].map(byId).filter(Boolean), kind, o);"]]],
  ["pro", "nothing handles the Rotate menu action",
   [["  if (act === \"rotexact\"){ openTransformExact(\"rotate\"); return; }", "  "]]],
  ["pro", "nothing handles the Reflect menu action",
   [["  if (act === \"reflexact\"){ openTransformExact(\"reflect\"); return; }", "  "]]],
  ["pro", "nothing handles the Scale menu action",
   [["  if (act === \"scaleexact\"){ openTransformExact(\"scale\"); return; }", "  "]]],
];

function run(target, name, reps){
  const base = target === "pro" ? proSrc : vecSrc;
  let out = base;
  for (const [from, to] of reps){
    /* Rule 14: a non-unique anchor patches the FIRST match, which may be
       thousands of lines from the code the sabotage means to break. */
    const n = out.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    out = out.replace(from, to);
  }
  const proPath = dir + "/pro.html", vecPath = dir + "/vec.js";
  if (target === "pro"){ writeFileSync(proPath, out); copyFileSync(vecURL, vecPath); }
  else { writeFileSync(vecPath, out); copyFileSync(proURL, proPath); }
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_VEC: vecPath },
        encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

/* Green baseline AND suite identity. The assertion count is not
   belt-and-braces: a cloned runner still pointing at the suite it was cloned
   from reports every sabotage as survived. */
function requireGreenBaseline(suite, minAssertions){
  let r;
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 120000 }); }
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
requireGreenBaseline(SUITE, 28);

const canary = run(CANARY[0], CANARY[1], CANARY[2]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code");

let caught = 0, skipped = 0;
for (const [target, name, reps] of S){
  const res = run(target, name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", `[${target}]`, name, "|", res.why);
  if (res.red) caught++;
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
process.exit(caught === total && !skipped ? 0 : 1);

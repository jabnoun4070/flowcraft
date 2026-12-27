/* Sabotage sweep for stroke-align.test.mjs — N+60.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fcsa-");
const SUITE = "stroke-align.test.mjs";

/* The trick itself, removed: the stroke goes back to single width, so the clip
   cuts away half of it and the border is HALF what was asked for. */
/* Re-anchored in N+73: the doubling now covers outside as well as inside, so
   `al === "inside" ? … : s.strokeW` became `al === "center" ? s.strokeW : …`,
   and `clipAt` became the alignment-agnostic `at`. The claim is unchanged —
   an inside border must be drawn at DOUBLE the width — only its spelling
   moved (rule 41). */
const CANARY = ["CANARY — the inside stroke is no longer drawn at double width",
  [['const al = strokeAlignOf(s), sw = al === "center" ? s.strokeW : s.strokeW * 2;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));',
    'const al = strokeAlignOf(s), sw = s.strokeW;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));']]];

const S = [
  /* --- the gate --- */
  /* N+73 implemented outside, so "outside must fall back" is gone. The
     mirror claim replaces it: an alignment the constant does NOT list must
     still fall back, which is what stops a junk value half-applying. */
  ["an alignment the constant does not list is passed straight through",
   [['  if (!STROKE_ALIGNS.includes(want) || want === "center") return "center";   // unknown values fall back',
     '  if (want === "center") return "center";']]],
  ["an OPEN outline is given an inside border, and the clip swallows it",
   [['  if (!closedOutlineShape(s)) return "center";\n', '']]],
  ["a stroke already replaced by a width profile is aligned as well",
   [['  if (widthProfileD(s)) return "center";', '  if (false) return "center";']]],
  ["a stroke of none, or of zero width, is aligned",
   [['  if (!s.stroke || s.stroke === "none" || !((s.strokeW || 0) > 0)) return "center";', '']]],
  ["one closed subpath among open ones is enough to call the outline closed",
   [['    return (s.subpaths || []).length > 0 && (s.subpaths || []).every(sp => sp && sp.closed);',
     '    return (s.subpaths || []).length > 0 && (s.subpaths || []).some(sp => sp && sp.closed);']]],
  ["a path shape with NO subpaths counts as closed",
   [['    return (s.subpaths || []).length > 0 && (s.subpaths || []).every(sp => sp && sp.closed);',
     '    return (s.subpaths || []).every(sp => sp && sp.closed);']]],
  ["an open primitive outline passes the closed test",
   [['  if (/<(polyline|line)[\\s>]/.test(mk)) return false;', '']]],
  ["a `d` that never closes is accepted",
   [['      if (trimmed && !/[Zz]\\s*$/.test(trimmed)) return false;', '      if (false) return false;']]],

  /* --- the doubling --- */
  ["the inside width is HALVED rather than doubled",
   [['const al = strokeAlignOf(s), sw = al === "center" ? s.strokeW : s.strokeW * 2;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));',
     'const al = strokeAlignOf(s), sw = al === "center" ? s.strokeW : s.strokeW / 2;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));']]],
  ["a CENTRED border is doubled too",
   [['const al = strokeAlignOf(s), sw = al === "center" ? s.strokeW : s.strokeW * 2;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));',
     'const al = strokeAlignOf(s), sw = s.strokeW * 2;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));']]],
  ["the doubled width leaks into the dash pattern",
   [['stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first',
     'stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,sw,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first']]],

  /* --- the clip --- */
  ["the clip is defined but nothing references it",
   [['    const at = alignAt(al, cid);\n    const paint = (wpd || s.stroke === "none") ? "none" : fxStroke(s);\n    const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first',
     '    const at = "";\n    const paint = (wpd || s.stroke === "none") ? "none" : fxStroke(s);\n    const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first']]],
  ["every shape claims the same clip id, so two of them fight over one",
   [['    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));', '    const cid = `salign`;\n    const region = alignRegion(al, cid, "", pathD(s));']]],
  ["the clip loses its evenodd rule, so a compound path loses its hole",
   [['      return dAttr ? `<clipPath id="${cid}"><path d="${dAttr}" clip-rule="evenodd"/></clipPath>`',
     '      return dAttr ? `<clipPath id="${cid}"><path d="${dAttr}"/></clipPath>`']]],
  ["the clip is built from a SECOND construction of the outline, not the body's own",
   [['                   : `<clipPath id="${cid}" clip-rule="evenodd">${geoMarkup}</clipPath>`;',
     '                   : `<clipPath id="${cid}" clip-rule="evenodd"><rect width="${s.w}" height="${s.h}"/></clipPath>`;']]],
  ["a centred shape gets a clip anyway",
   [['    align === "inside"  ? ` clip-path="url(#${cid})"` :', '    true                ? ` clip-path="url(#${cid})"` :']]],
  ["the primitive branch is not clipped at all",
   [['const at = alignAt(al, cid);\n    const paint = (wpd || s.stroke === "none") ? "none" : fxStroke(s);\n    const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      ? `<g fill',
     'const at = "";\n    const paint = (wpd || s.stroke === "none") ? "none" : fxStroke(s);\n    const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      ? `<g fill']]],

  /* --- the panel --- */
  ["the panel loses the align row",
   [['<div class="frow"><label>Align</label><select class="fsel" data-p="strokeAlign"', '<div class="frow" hidden><label>Align</label><select class="fsel" data-pX="strokeAlign"']]],

  /* --- the brush, which REPLACES the border (N+62) --- */
  ["a brush replaces the border and the alignment is applied to it anyway",
   [['  if (hasBrush(s) && !(s.brush && s.brush.keepStroke)) return "center";', '']]],
  ["keeping the plain border underneath no longer brings the alignment back",
   [['  if (hasBrush(s) && !(s.brush && s.brush.keepStroke)) return "center";', '  if (hasBrush(s)) return "center";']]],
  ["a brush that is switched OFF still blocks the alignment",
   [['  if (hasBrush(s) && !(s.brush && s.brush.keepStroke)) return "center";',
     '  if (s.brush && !(s.brush && s.brush.keepStroke)) return "center";']]],
  ["the panel offers the choice under a brush that will swallow it",
   [['data-p="strokeAlign" ${(hasBrush(s) && !(s.brush && s.brush.keepStroke)) ? `disabled title=',
     'data-p="strokeAlign" ${(false) ? `disabled title=']]],
  /* Both of these used to ADD outside, which is now what the build ships, so
     their landmarks are gone. The claim they encoded is untouched and still
     worth holding — the panel's list and STROKE_ALIGNS must not drift apart —
     so they are re-aimed to add a fourth value to one side only. */
  /* "the panel offers an alignment the renderer will refuse" moved to
     `_sabotage-stroke-align-outside.mjs`: the assertion that the panel's list
     and STROKE_ALIGNS agree lives in the suite that sweep runs, and a sabotage
     aimed at a suite which cannot see it is a survivor by construction. */
  ["the constant gains an alignment the panel does not offer",
   [['const STROKE_ALIGNS = ["center", "inside", "outside"];',
     'const STROKE_ALIGNS = ["center", "inside", "outside", "sideways"];']]],
];

function run(name, reps){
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
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}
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
requireGreenBaseline(SUITE, 10);

const canary = run(CANARY[0], CANARY[1]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [name, reps] of S){
  const res = run(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  if (res.red) caught++; else survivors.push(name);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

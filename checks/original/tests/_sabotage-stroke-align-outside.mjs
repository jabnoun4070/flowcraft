/* Sabotage sweep for stroke-align-outside.test.mjs — N+73, Wave 9 slice 2.
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proSrc = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const dir = mkdtempSync(tmpdir() + "/fcalign-");

const SUITE = "stroke-align-outside.test.mjs";
/* The state before this slice: outside falls back to centre. */
const CANARY = ["CANARY — outside falls back to centre again",
  [['const STROKE_ALIGNS = ["center", "inside", "outside"];',
    'const STROKE_ALIGNS = ["center", "inside"];']]];

const SET = [
  ["outside is drawn at the STATED width instead of doubled",
   [['    const al = strokeAlignOf(s), sw = al === "center" ? s.strokeW : s.strokeW * 2;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));',
     '    const al = strokeAlignOf(s), sw = al === "inside" ? s.strokeW * 2 : s.strokeW;\n    const cid = `salign${s.id}`;\n    const region = alignRegion(al, cid, "", pathD(s));']]],
  ["the mask is not applied to the border at all",
   [['    align === "outside" ? ` mask="url(#${cid})"` : "";', '    "";']]],
  ["outside CLIPS like inside, so the border lands inside the edge",
   [['    align === "outside" ? ` mask="url(#${cid})"` : "";',
     '    align === "outside" ? ` clip-path="url(#${cid})"` : "";']]],
  ["the mask keeps the outline WHITE, so nothing is subtracted",
   [['      + (dAttr ? `<path d="${dAttr}" fill-rule="evenodd" fill="#000"/>`',
     '      + (dAttr ? `<path d="${dAttr}" fill-rule="evenodd" fill="#fff"/>`']]],
  ["the mask's own rect is BLACK, so the whole border disappears",
   [['         + `<rect ${box} fill="#fff"/>`', '         + `<rect ${box} fill="#000"/>`']]],
  ["the mask region ignores the miter limit",
   [['    const ml = (s.join === "miter" && Number.isFinite(+s.miter) && +s.miter >= 1) ? +s.miter : 4;',
     '    const ml = 1;']]],
  ["the mask region ignores the stroke width",
   [['    const reach = Math.ceil((s.strokeW || 0) * ml) + 1;', '    const reach = 2;']]],
  ["the mask has no explicit region and falls back to a bbox",
   [['    return `<mask id="${cid}" maskUnits="userSpaceOnUse" ${box}>`',
     '    return `<mask id="${cid}">`']]],
  ["fill and border go back onto ONE element, so the mask eats the fill",
   [['      ? `<path d="${pathD(s)}" fill-rule="evenodd" fill="${fxFill(s)}" stroke="none"/>`\n        + `<path d="${pathD(s)}" fill-rule="evenodd" fill="none" ${border}${at}/>`',
     '      ? `<path d="${pathD(s)}" fill-rule="evenodd" fill="${fxFill(s)}" ${border}${at}/>`']]],
  ["the FILL element is masked too",
   [['      ? `<path d="${pathD(s)}" fill-rule="evenodd" fill="${fxFill(s)}" stroke="none"/>`',
     '      ? `<path d="${pathD(s)}" fill-rule="evenodd" fill="${fxFill(s)}" stroke="none"${at}/>`']]],
  ["the primitive branch never gets the outside treatment",
   [['      ? `<g fill="${fxFill(s)}" stroke="none">${geo}</g>`\n        + `<g fill="none" ${border}${at}>${geo}</g>`',
     '      ? `<g fill="${fxFill(s)}" ${border}>${geo}</g>`']]],
  ["the primitive's mask has no black copy of its own geometry",
   [['                  : `<g fill="#000" stroke="none">${geoMarkup}</g>`)', '                  : ``)']]],
  ["an OPEN path is allowed an outside border",
   [['  if (!closedOutlineShape(s)) return "center";\n  return want;', '  return want;']]],
  ["a width profile is allowed an outside border on top of it",
   [['  if (widthProfileD(s)) return "center";           // the profile already replaced the stroke',
     '  ;']]],
  ["an unknown alignment is passed straight through",
   [['  if (!STROKE_ALIGNS.includes(want) || want === "center") return "center";   // unknown values fall back',
     '  if (want === "center") return "center";']]],
  ["every shape shares one mask id",
   [["  const alignRegion = (align, cid, geoMarkup, dAttr) => {",
     "  const alignRegion = (align, cid, geoMarkup, dAttr) => { cid = \"salign\";"],
    ["  const alignAt = (align, cid) =>", "  const alignAt = (align, cid) => (cid = \"salign\") &&"]]],
  ["the export drops the alignment, so it exports centred",
   [["  const alignRegion = (align, cid, geoMarkup, dAttr) => {",
     "  const alignRegion = (align, cid, geoMarkup, dAttr) => { if (forExport) return \"\";"]]],
  ["the dash pattern is scaled by the DOUBLED width",
   [['stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first',
     'stroke-dasharray="${dashArr(s.dash,sw,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first']]],
  ["the panel stops offering outside",
   [['[["center","centre"],["inside","inside"],["outside","outside"]]', '[["center","centre"],["inside","inside"]]']]],
  /* Moved from `_sabotage-stroke-align.mjs`, whose suite cannot see it: the
     assertion that the panel's option list and STROKE_ALIGNS hold the SAME
     values is in this file's suite. A control the renderer will refuse is a
     control that does nothing. */
  ["the panel offers an alignment the renderer will refuse",
   [['[["center","centre"],["inside","inside"],["outside","outside"]]',
     '[["center","centre"],["inside","inside"],["outside","outside"],["sideways","sideways"]]']]],
  ["the panel normalises every non-inside value back to centre",
   [['${(STROKE_ALIGNS.includes(s.strokeAlign)?s.strokeAlign:"center")===v?"selected":""}',
     '${((s.strokeAlign==="inside")?"inside":"center")===v?"selected":""}']]],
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
      { cwd: here, env: { ...process.env, FC_PRO: proPath }, encoding: "utf8", timeout: 180000 });
    const last = r.trim().split("\n").pop();
    return { red: !/ 0 failed$/.test(last), why: last };
  } catch (e) {
    return { red: true, why: e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw") };
  }
}

let r0;
try { r0 = execFileSync("node", [SUITE], { cwd: here, encoding: "utf8", timeout: 240000 }); }
catch { console.error("BASELINE DID NOT RUN — refusing to sweep."); process.exit(2); }
if (!/ 0 failed$/.test(r0.trim().split("\n").pop())){
  console.error("BASELINE IS RED — refusing to sweep."); process.exit(2);
}
const nA = +(/(\d+) passed/.exec(r0) || [0, 0])[1];
if (nA < 13){ console.error(`WRONG SUITE — ran ${nA} assertions, expected at least 13.`); process.exit(2); }
console.log(`baseline green — ${nA} assertions`);

const c = run(CANARY[0], CANARY[1]);
if (!c || !c.red){ console.error("CANARY SURVIVED — the sabotage never reached the subject."); process.exit(3); }
console.log("canary ok |", c.why);

let caught = 0, total = 0, skipped = 0;
const survivors = [];
for (const [name, reps] of SET){
  const res = run(name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", name, "|", res.why);
  total++; if (res.red) caught++; else survivors.push(name);
}
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

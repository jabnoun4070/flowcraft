/* Sabotage sweep for stroke-style.test.mjs.
 *
 * Two targets, because the feature is split: `vec` patches the connectivity
 * rule in flowcraft-vectorize.js, `pro` patches the checkbox and the option
 * forwarding in flowcraft-pro.html. A sabotage aimed at the wrong file lands on
 * nothing and reports a hole that is not there.
 *
 * Writes to a temp dir and points the suite at it with FC_PRO / FC_VEC, so the
 * working tree is never mutated and no `finally` has to put it back.
 *
 * A run that cannot finish — a hang or a top-level throw — counts as CAUGHT,
 * never as survived (rule 26). A SKIP is not a pass.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL = new URL("../flowcraft-pro.html", import.meta.url);
const vecURL = new URL("../flowcraft-vectorize.js", import.meta.url);
const proSrc = readFileSync(proURL, "utf8");
const vecSrc = readFileSync(vecURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fcss-");

/* ONE name, used by the baseline AND every run. Two copies diverged twice in
   one session and both times the sweep reported a clean run on a suite it was
   not testing. */
const SUITE = "stroke-style.test.mjs";

const CANARY = ["pro", "CANARY — shapes render with no cap or join at all",
  [["  return ` stroke-linecap=\"${cap}\" stroke-linejoin=\"${join}\"${ml}`;",
    "  return ``;"]]];

const S = [
  /* ---- the parser ---- */
  ["pro", "any text at all is accepted as a dash pattern",
   [['    if (!/^\\d*\\.?\\d+$/.test(raw)) return "none";       // no signs, no exponents, no text',
     '    if (false) return "none";']]],
  ["pro", "zero and negative lengths reach the attribute",
   [["    if (!Number.isFinite(n) || n <= 0 || n > 1000) return \"none\";",
     "    if (false) return \"none\";"]]],
  ["pro", "an empty pattern is emitted rather than falling back",
   [["  if (!parts.length || parts.length > 8) return \"none\";", "  if (false) return \"none\";"]]],
  ["pro", "a custom pattern is scaled by the stroke width like the presets",
   [['  if (dash === "custom") return dashCustom(custom);',
     '  if (dash === "custom") return dashCustom(custom).split(" ").map(n=>+n*w).join(" ");']]],
  ["pro", "the custom option is ignored, so it draws solid",
   [['  if (dash === "custom") return dashCustom(custom);', '  if (false) return dashCustom(custom);']]],

  /* ---- validation of cap and join ---- */
  ["pro", "an unvetted cap from a save file reaches the attribute",
   [['  const cap  = STROKE_CAPS.includes(s && s.cap)   ? s.cap  : "round";',
     '  const cap  = (s && s.cap) || "round";']]],
  ["pro", "an unvetted join from a save file reaches the attribute",
   [['  const join = STROKE_JOINS.includes(s && s.join) ? s.join : "round";',
     '  const join = (s && s.join) || "round";']]],
  ["pro", "the default is SVG's own butt cap, silently restyling every old document",
   [['? s.cap  : "round";', '? s.cap  : "butt";']]],
  ["pro", "the default is SVG's own miter join, silently restyling every old document",
   [['? s.join : "round";', '? s.join : "miter";']]],
  ["pro", "the cap and the join are swapped",
   [['  return ` stroke-linecap="${cap}" stroke-linejoin="${join}"${ml}`;',
     '  return ` stroke-linecap="${join}" stroke-linejoin="${cap}"${ml}`;']]],
  ["pro", "the miter limit is emitted on every join, not just miter",
   [['  const ml = (join === "miter" && Number.isFinite(+(s && s.miter)) && +s.miter >= 1)',
     '  const ml = (Number.isFinite(+(s && s.miter)) && +s.miter >= 1)']]],
  ["pro", "the miter limit is never emitted at all",
   [['    ? ` stroke-miterlimit="${+s.miter}"` : "";', '    ? `` : "";']]],

  /* ---- the call sites ---- */
  /* Re-anchored in N+73. The border attributes were hoisted into a `border`
     local so the outside case could share them across a split fill/border
     pair, and `clipAt` became `at`. Same claims, new spelling (rule 41). */
  ["pro", "a path shape goes back to a hard-coded round cap and join",
   [['const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first',
     'const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}" stroke-linejoin="round" stroke-linecap="round"`;\n    body = region + (al === "outside"\n      /* Fill first']]],
  ["pro", "a primitive shape ignores the cap and join entirely",
   [['const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      ? `<g fill',
     'const border = `stroke="${paint}" stroke-width="${sw}" stroke-dasharray="${dashArr(s.dash,s.strokeW,s.dashArr)}"`;\n    body = region + (al === "outside"\n      ? `<g fill']]],
  ["pro", "a path never passes its custom pattern to dashArr",
   [['dashArr(s.dash,s.strokeW,s.dashArr)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first',
     'dashArr(s.dash,s.strokeW)}"${strokeStyleAttrs(s)}`;\n    body = region + (al === "outside"\n      /* Fill first']]],

  /* ---- the carrying lists ---- */
  ["pro", "a blended run drops the cap and join",
   [['"fill","stroke","strokeW","dash","dashArr","cap","join","miter","opacity","shadow","font"',
     '"fill","stroke","strokeW","dash","opacity","shadow","font"']]],
  ["pro", "rebuilding after a boolean drops the cap and join",
   [['"fill","fillType","stroke","strokeW","dash","dashArr","cap","join","miter","opacity","shadow"',
     '"fill","fillType","stroke","strokeW","dash","opacity","shadow"']]],
  ["pro", "cutting a shape resets its cap and join",
   [['"fill","stroke","strokeW","dash","dashArr","cap","join","miter","opacity","shadow","widthProfile","grp"',
     '"fill","stroke","strokeW","dash","opacity","shadow","widthProfile","grp"']]],
  ["pro", "the format painter silently drops the cap and join",
   [['"fill","stroke","strokeW","dash","dashArr","cap","join","miter","radius"',
     '"fill","stroke","strokeW","dash","radius"']]],

  /* ---- the panel ---- */
  /* Widened: the Style row is byte-identical in the Line section and the Fill
     & border section — correctly, since the two should offer the same choices
     — so the one-line anchor matched twice and the sabotage scored nothing
     (rule 38). Anchored on the width row above it, which belongs to the Fill &
     border section alone. The UI was not distorted to suit the test. */
  ["pro", "the panel offers no custom option, so the field is unreachable",
   /* Re-anchored in N+60: an Align row now sits between the Width row and the
      Style row, so the old landmark spanned the insertion point and went SKIP.
      The `}</select></div>` that closes the Align row is what makes this the
      SHAPE dash select rather than the line one (rules 38, 41). */
   [['}</select></div>\n      <div class="frow"><label>Style</label><select class="fsel" data-p="dash">${["solid","dashed","dotted","custom"]',
     '}</select></div>\n      <div class="frow"><label>Style</label><select class="fsel" data-p="dash">${["solid","dashed","dotted"]']]],
  ["pro", "choosing custom or miter does not reveal its field",
   [['      if (k === "dash" || k === "join"){ renderAll(); renderFormat(); return; }\n', '']]],
  ["pro", "the miter limit is stored as the field's text rather than a number",
   [['"sp1","sp2","cr","miter"', '"sp1","sp2","cr"']]],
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
requireGreenBaseline(SUITE, 17);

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

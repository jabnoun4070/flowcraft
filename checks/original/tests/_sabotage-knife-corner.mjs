/* Sabotage sweep for knife-corner.test.mjs — N+59.
 *
 * Two-file form, but the two files are `flowcraft-pro.html` and
 * `flowcraft-boolean.js`: this fix lives in the engine (the crossing mark and
 * the fitter that reads it) and in the page (the straddled-corner recovery and
 * the call site that sets cornerDeg), so a sweep that could only reach one of
 * them would report half the change as untested.
 *
 * Gated on a green baseline plus an assertion count, canary first. A run that
 * produces no report counts as CAUGHT (rule 26). A SKIP is not a pass.
 *
 * NOTE ON ANCHORS: the engine is INLINED verbatim into the page, so every line
 * of flowcraft-boolean.js also appears in flowcraft-pro.html. Engine sabotages
 * therefore patch the ENGINE file, where the anchor is unique; page sabotages
 * must never anchor on engine text. The uniqueness check below enforces it.
 */
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const here = new URL(".", import.meta.url).pathname;
const proURL  = new URL("../flowcraft-pro.html", import.meta.url);
const boolURL = new URL("../flowcraft-boolean.js", import.meta.url);
const proSrc  = readFileSync(proURL, "utf8");
const boolSrc = readFileSync(boolURL, "utf8");
const dir = mkdtempSync(tmpdir() + "/fckc-");

const SUITE = "knife-corner.test.mjs";

/* The canary is the fix itself, removed: the fitter stops reading the mark and
   the reported bow comes straight back. If this survives, nothing in this file
   reaches the code under test. */
const CANARY = ["bool", "CANARY — the fitter ignores the crossing mark",
  [["      if (p.crossing) continue;\n", ""]]];

const S = [
  /* --- the mark itself --- */
  ["bool", "no node is ever marked as a crossing",
   [["if (adj[i].length > 2) nodes[i].crossing = true;", "if (false) nodes[i].crossing = true;"]]],
  ["bool", "every node is marked, so a curve is faceted at every sample",
   [["if (adj[i].length > 2) nodes[i].crossing = true;", "if (adj[i].length > 0) nodes[i].crossing = true;"]]],
  ["bool", "the degree bar is one too high, so nothing reaches it",
   [["if (adj[i].length > 2) nodes[i].crossing = true;", "if (adj[i].length > 4) nodes[i].crossing = true;"]]],
  ["bool", "the mark lands on node 0 instead of the node being tested",
   [["if (adj[i].length > 2) nodes[i].crossing = true;", "if (adj[i].length > 2) nodes[0].crossing = true;"]]],
  ["bool", "the mark is set from the EDGE count instead of the node's own degree",
   [["for (let i = 0; i < adj.length; i++) if (adj[i].length > 2) nodes[i].crossing = true;",
     "for (let i = 0; i < adj.length; i++) if (edges.length > 2) nodes[i].crossing = true;"]]],

  /* --- reading the mark --- */
  ["bool", "the fitter reads the mark off the PREVIOUS point",
   [["      if (p.crossing) continue;", "      if (a.crossing) continue;"]]],
  ["bool", "the fitter reads the mark off the NEXT point",
   [["      if (p.crossing) continue;", "      if (b.crossing) continue;"]]],
  /* Re-anchored in N+69: an `arc` mark now sits between these two lines in
     fitHandles, so the adjacency they used is gone and both went SKIP — which
     is not a pass (rule 38). Aimed at the same two behaviours: the crossing
     test running too late, and a crossing being smoothed instead of kept
     sharp. */
  ["bool", "the mark is read but the handles are written anyway",
   [["      if (p.crossing) continue;\n      /* `arc` is set where the geometry KNOWS",
     "      if (p.crossing) { /* too late */ }\n      /* `arc` is set where the geometry KNOWS"]]],
  ["bool", "the mark forces a vertex SMOOTH instead of leaving it sharp",
   [["      if (p.crossing) continue;\n      /* `arc` is set where the geometry KNOWS",
     "      if (p.crossing) { out[i].sm = true; }\n      /* `arc` is set where the geometry KNOWS"]]],

  /* --- the identity the design rests on --- */
  /* Both `ring.push(nodes[u]);` lines are real, at different indents, and the
     shorter string is a SUBSTRING of the longer — so the obvious anchor matched
     twice and the sabotage went SKIP. Rule 38: widen the anchor onto something
     that belongs to one of them alone. */
  ["bool", "mergeFaces copies its nodes, so the mark never leaves the arrangement",
   [["\n        ring.push(nodes[u]);", "\n        ring.push(nodes[u].slice());"]]],
  ["bool", "the face walk copies its nodes, so a hole loses the mark",
   [["          ring.push(nodes[u]);", "          ring.push(nodes[u].slice());"]]],

  /* --- the threshold that must NOT be what changed --- */
  ["bool", "the angle test is inverted against (180 - cornerDeg)",
   [["    const cosLimit = Math.cos(cornerDeg * Math.PI / 180);",
     "    const cosLimit = Math.cos((180 - cornerDeg) * Math.PI / 180);"]]],
  ["pro", "the fix is a smaller threshold after all",
   [["FCBool.fitHandles(simp, { cornerDeg: 32 })", "FCBool.fitHandles(simp, { cornerDeg: 8 })"]]],
  ["pro", "the threshold is raised, so more turns are blended",
   [["FCBool.fitHandles(simp, { cornerDeg: 32 })", "FCBool.fitHandles(simp, { cornerDeg: 60 })"]]],
  ["bool", "the default threshold in the fitter drifts",
   [["    const cornerDeg = opts.cornerDeg == null ? 32 : opts.cornerDeg;",
     "    const cornerDeg = opts.cornerDeg == null ? 4 : opts.cornerDeg;"]]],

  /* --- the straddled-corner recovery --- */
  /* RE-ANCHORED IN N+72. A run can no longer CONTAIN a crossing — the seam fix
     stops one there, because collapsing a run that swallows a shared node is
     what parts two regions — so the mark is read off the run's NEIGHBOURS
     instead of its members. Same three faults, one line further out. */
  ["pro", "a recovered straddled corner drops the mark",
   [["        if (a.crossing || d.crossing) X.crossing = true;\n", ""]]],
  ["pro", "the recovery marks EVERY vertex it rebuilds, crossing or not",
   [["        if (a.crossing || d.crossing) X.crossing = true;",
     "        X.crossing = true;"]]],
  /* The corner-cluster mark, N+72. Its SUBJECT is corner sharpness, which is
     this suite's business; the seam sweep cannot see it. */
  ["pro", "the uncollapsed run beside a crossing is left unmarked, so the tip blends",
   [["    run.forEach(emit);", "    run.forEach(k => keep.push([k, at(k)]));"]]],
  ["pro", "the corner-cluster mark is written onto the SHARED node instead of a copy",
   [["    const c2 = [q[0], q[1]];\n    if (q.arc) c2.arc = true;\n    c2.crossing = true;\n    keep.push([k, c2]);",
     "    q.crossing = true;\n    keep.push([k, q]);"]]],
  ["pro", "nearCross only looks forward, so half the cluster is missed",
   [["  const nearCross = i => (short(i) && at(i+1).crossing) || (short(i-1) && at(i-1).crossing);",
     "  const nearCross = i => (short(i) && at(i+1).crossing);"]]],
  ["pro", "a point that is merely NEAR a crossing is marked, whatever the edge length",
   [["  const nearCross = i => (short(i) && at(i+1).crossing) || (short(i-1) && at(i-1).crossing);",
     "  const nearCross = i => at(i+1).crossing || at(i-1).crossing;"]]],
  ["pro", "the recovery tests only ONE side of the run and marks half of them",
   [["        if (a.crossing || d.crossing) X.crossing = true;",
     "        if (a.crossing && d.crossing) X.crossing = true;"]]],


  /* --- the pipeline around it --- */
  /* Re-anchored in N+68: the literal 0.35 moved into a `tol` local when
     outlines gained their own, tighter simplification tolerance. This went
     SKIP (landmark moved), which is not a pass (rule 38). Sabotaging the
     BOOLEAN figure keeps this aimed at what it was always aimed at — the knife
     goes down the boolean branch. */
  ["pro", "the simplification tolerance is ten times coarser",
   [["const OUTLINE_SIMPLIFY_TOL = 0.05, BOOLEAN_SIMPLIFY_TOL = 0.35;",
     "const OUTLINE_SIMPLIFY_TOL = 0.05, BOOLEAN_SIMPLIFY_TOL = 3.5;"]]],
  ["pro", "the knife sends a FILLED shape down the open-path route",
   [["    if (strokeOnlyShape(s)){\n      const parts = knifeSplitShape(s, strokePts, null);",
     "    if (true){\n      const parts = knifeSplitShape(s, strokePts, null);"]]],
  ["pro", "the cut buffer has no width, so nothing crosses anything",
   [["  const buf = strokeBufferPoly(strokePts, 0.45);", "  const buf = strokeBufferPoly(strokePts, 0);"]]],
];

function run(target, name, reps){
  let outPro = proSrc, outBool = boolSrc;
  for (const [from, to] of reps){
    /* Rule 14: a non-unique anchor patches the FIRST match, which may be
       thousands of lines from the code the sabotage means to break. Rule 41:
       the worst case is an anchor that starts matching TWICE — and the inlined
       engine makes that the DEFAULT for any engine text used as a page anchor. */
    const base = target === "pro" ? outPro : outBool;
    const n = base.split(from).length - 1;
    if (n === 0){ console.log("SKIP (landmark moved):", name); return null; }
    if (n > 1){ console.log(`SKIP (anchor matches ${n}x):`, name); return null; }
    if (target === "pro") outPro = base.replace(from, to);
    else outBool = base.replace(from, to);
  }
  const proPath = dir + "/pro.html", boolPath = dir + "/boolean.js";
  writeFileSync(proPath, outPro);
  writeFileSync(boolPath, outBool);
  try {
    const r = execFileSync("node", [SUITE],
      { cwd: here, env: { ...process.env, FC_PRO: proPath, FC_BOOL: boolPath },
        encoding: "utf8", timeout: 120000 });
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
  try { r = execFileSync("node", [suite], { cwd: here, encoding: "utf8", timeout: 180000 }); }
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
requireGreenBaseline(SUITE, 16);

/* The sweep must also prove that a patched build is REACHING the suite at all:
   the suite reads FC_PRO and FC_BOOL, and a runner that forgot either would
   test the pristine tree and report every sabotage as survived. */
const canary = run(CANARY[0], CANARY[1], CANARY[2]);
if (!canary || !canary.red){
  console.error("CANARY SURVIVED — the sabotage never reached the code under test.");
  process.exit(3);
}
console.log("canary ok — sabotages do reach the code |", canary.why);

let caught = 0, skipped = 0;
const survivors = [];
for (const [target, name, reps] of S){
  const res = run(target, name, reps);
  if (!res){ skipped++; continue; }
  console.log(res.red ? "CAUGHT  " : "SURVIVED", "—", `[${target}]`, name, "|", res.why);
  if (res.red) caught++; else survivors.push(`[${target}] ${name}`);
}
const total = S.length - skipped;
console.log(`\n${caught}/${total} sabotages caught` + (skipped ? ` (${skipped} skipped)` : ""));
if (survivors.length) console.log("survivors:\n  " + survivors.join("\n  "));
process.exit(caught === total && !skipped ? 0 : 1);

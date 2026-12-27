/* Sabotage sweep for join-paths.test.mjs — N+55.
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
const dir = mkdtempSync(tmpdir() + "/fcjoin-");

const SUITE = "join-paths.test.mjs";

/* The handle swap in jnReverse, as the canary: it is the single thing this
   whole suite exists to catch, and if it survives then nothing here is
   reaching the geometry at all. */
const CANARY = ["pro", "CANARY — reversing stops swapping the two handles",
  [["  return (run || []).slice().reverse().map(p => ({ x:p.x, y:p.y, sm:p.sm, hi:p.ho, ho:p.hi }));",
    "  return (run || []).slice().reverse().map(p => ({ x:p.x, y:p.y, sm:p.sm, hi:p.hi, ho:p.ho }));"]]];

const S = [
  /* ---- jnW: the local -> world transform ---- */
  ["pro", "a handle is translated like a point instead of taken as a difference",
   [["  const h = v => { if (!v) return null; const q = pL2W(s, p.x + v.x, p.y + v.y); return { x:q.x - A.x, y:q.y - A.y }; };",
     "  const h = v => { if (!v) return null; const q = pL2W(s, v.x, v.y); return { x:q.x, y:q.y }; };"]]],
  ["pro", "handles are dropped on the way to world space",
   [["  return { x:A.x, y:A.y, sm:!!p.sm, hi:h(p.hi), ho:h(p.ho) };",
     "  return { x:A.x, y:A.y, sm:!!p.sm, hi:null, ho:null };"]]],
  ["pro", "the two handles are swapped on the way OUT rather than on reversal",
   [["  return { x:A.x, y:A.y, sm:!!p.sm, hi:h(p.hi), ho:h(p.ho) };",
     "  return { x:A.x, y:A.y, sm:!!p.sm, hi:h(p.ho), ho:h(p.hi) };"]]],

  /* ---- jnRuns: open vs closed ---- */
  ["pro", "closed subpaths are treated as open, so a ring gets joined into",
   [["    (sp.closed ? closed : open).push(pts);", "    open.push(pts);"]]],
  ["pro", "open subpaths are treated as closed, so there is never anything to join",
   [["    (sp.closed ? closed : open).push(pts);", "    closed.push(pts);"]]],
  ["pro", "a one-anchor subpath is admitted as a run",
   [["    if (pts.length < 2) continue;", "    if (pts.length < 1) continue;"]]],

  /* ---- jnReverse ---- */
  ["pro", "reversing keeps the point order",
   [["  return (run || []).slice().reverse().map(p => ({ x:p.x, y:p.y, sm:p.sm, hi:p.ho, ho:p.hi }));",
     "  return (run || []).slice().map(p => ({ x:p.x, y:p.y, sm:p.sm, hi:p.ho, ho:p.hi }));"]]],

  /* ---- jnNearestPair: which two ends ---- */
  ["pro", "only the heads are considered, never the tails",
   [["      for (const a of [0, 1]) for (const b of [0, 1]){", "      for (const a of [0]) for (const b of [0]){"]]],
  ["pro", "the FIRST pair is taken rather than the nearest",
   [["        if (!best || d < best.d) best = { i, j, a, b, d };",
     "        if (!best) best = { i, j, a, b, d };"]]],
  ["pro", "the two ends of ONE run count as a pair, so a path bridges to itself",
   [["    for (let j = i + 1; j < list.length; j++)", "    for (let j = i; j < list.length; j++)"]]],
  ["pro", "the distance ignores y",
   [["        const d = Math.hypot(p.x - q.x, p.y - q.y);", "        const d = Math.abs(p.x - q.x);"]]],
  ["pro", "head and tail are the same end",
   [["  const end = (c, e) => e ? c[c.length - 1] : c[0];", "  const end = (c, e) => c[0];"]]],

  /* ---- jnConcat: bridging ---- */
  ["pro", "nothing is reversed, so a head-to-head join folds the run back on itself",
   [["  const L = a ? A : jnReverse(A);\n  const R = b ? jnReverse(B) : B;",
     "  const L = A;\n  const R = B;"]]],
  ["pro", "the two sides are reversed the wrong way round",
   [["  const L = a ? A : jnReverse(A);\n  const R = b ? jnReverse(B) : B;",
     "  const L = a ? jnReverse(A) : A;\n  const R = b ? B : jnReverse(B);"]]],
  ["pro", "coincident ends are bridged rather than merged",
   [["  if (Math.hypot(p.x - q.x, p.y - q.y) <= JOIN_MERGE_EPS)\n    return L.slice(0, -1).concat([{ x:p.x, y:p.y, sm:false, hi:p.hi, ho:q.ho }], R.slice(1));",
     "  if (false) return null;"]]],
  ["pro", "ends APART are merged anyway, so a gap silently loses an anchor",
   [["  if (Math.hypot(p.x - q.x, p.y - q.y) <= JOIN_MERGE_EPS)", "  if (true)"]]],
  ["pro", "the merged anchor takes both handles from one side",
   [["    return L.slice(0, -1).concat([{ x:p.x, y:p.y, sm:false, hi:p.hi, ho:q.ho }], R.slice(1));",
     "    return L.slice(0, -1).concat([{ x:p.x, y:p.y, sm:false, hi:p.hi, ho:p.ho }], R.slice(1));"]]],
  ["pro", "the merge keeps BOTH anchors as well as merging them",
   [["    return L.slice(0, -1).concat([{ x:p.x, y:p.y, sm:false, hi:p.hi, ho:q.ho }], R.slice(1));",
     "    return L.concat([{ x:p.x, y:p.y, sm:false, hi:p.hi, ho:q.ho }], R.slice(1));"]]],

  /* ---- jnClose ---- */
  ["pro", "closing never absorbs the coincident seam",
   [["  const out = Math.hypot(p.x - q.x, p.y - q.y) <= JOIN_MERGE_EPS\n    ? [{ x:q.x, y:q.y, sm:false, hi:p.hi, ho:q.ho }].concat(run.slice(1, -1))\n    : run.slice();",
     "  const out = run.slice();"]]],
  ["pro", "closing absorbs an end that was nowhere near the other one",
   [["  const out = Math.hypot(p.x - q.x, p.y - q.y) <= JOIN_MERGE_EPS",
     "  const out = true"]]],
  ["pro", "the seam anchor loses the incoming handle it is being given back",
   [["    ? [{ x:q.x, y:q.y, sm:false, hi:p.hi, ho:q.ho }].concat(run.slice(1, -1))",
     "    ? [{ x:q.x, y:q.y, sm:false, hi:null, ho:q.ho }].concat(run.slice(1, -1))"]]],
  ["pro", "a two-anchor contour is allowed",
   [["  return out.length >= 3 ? out : null;", "  return out.length >= 2 ? out : null;"]]],

  /* ---- knPathShape's new flag ---- */
  ["pro", "the closed flag never reaches the subpath",
   [["  s.subpaths = (runs || []).map((pts, ri) => ({ closed: !!(closedFlags && closedFlags[ri]), pts: pts.map(p => ({",
     "  s.subpaths = (runs || []).map((pts, ri) => ({ closed: false, pts: pts.map(p => ({"]]],
  ["pro", "one flag is applied to every run instead of one per run",
   [["closed: !!(closedFlags && closedFlags[ri])", "closed: !!(closedFlags && closedFlags[0])"]]],
  ["pro", "every subpath comes back CLOSED, which would close the knife's pieces too",
   [["closed: !!(closedFlags && closedFlags[ri])", "closed: true"]]],

  /* ---- jnPlan: the shared bridging loop ---- */
  ["pro", "the plan stops after one bridge, leaving three paths as two",
   [["  while (list.length > 1){", "  while (list.length > 2){"]]],
  ["pro", "a merged chain reports the ends it consumed rather than its outer ones",
   [["                     ends: [list[b.i].ends[1 - b.a], list[b.j].ends[1 - b.b]] };",
     "                     ends: [list[b.i].ends[b.a], list[b.j].ends[b.b]] };"]]],
  ["pro", "the bridged chains are left in the list as well as their merge",
   [["    list = list.filter((c, k) => k !== b.i && k !== b.j);\n    list.push(merged);",
     "    list = list.filter((c, k) => k !== b.i);\n    list.push(merged);"]]],

  /* ---- joinPaths: the command ---- */
  ["pro", "closed shapes are not offered the refusal, so an all-closed selection joins nothing silently",
   [["  if (!open.length){\n    toast(\"Nothing to join — every selected path is already closed\");\n    return false;\n  }",
     "  if (!open.length){ return true; }"]]],
  ["pro", "the one-path case bridges instead of closing",
   [["  if (!bridged){\n    const c = jnClose(chains[0]);",
     "  if (false){\n    const c = jnClose(chains[0]);"]]],
  ["pro", "the multi-path case closes as well as bridging",
   [["  const flags = chains.map(() => shutNow).concat(shut.map(() => true));",
     "  const flags = chains.map(() => true).concat(shut.map(() => true));"]]],
  ["pro", "the closed subpaths that rode along are emitted OPEN",
   [["  const flags = chains.map(() => shutNow).concat(shut.map(() => true));",
     "  const flags = chains.map(() => shutNow).concat(shut.map(() => false));"]]],
  ["pro", "the subpaths that were already closed are dropped from the result",
   [["  const runs = chains.concat(shut);", "  const runs = chains.slice();"]]],
  ["pro", "the result takes a fresh id, so every connector to it is orphaned",
   [["  ns.id = base.id;                       // keep the id so connectors stay attached", "  "]]],
  ["pro", "the appearance comes from the frontmost target rather than the backmost",
   [["  const ns = knPathShape(runs, knStyleOf(ordered[0]), flags);",
     "  const ns = knPathShape(runs, knStyleOf(ordered[ordered.length - 1]), flags);"]]],
  ["pro", "locked shapes are joined too",
   [["                              && x.type === \"path\" && !x.locked);",
     "                              && x.type === \"path\");"]]],
  ["pro", "non-path shapes are taken as targets",
   [["                              && x.type === \"path\" && !x.locked);",
     "                              && !x.locked);"]]],
  /* KNOWN SURVIVOR, left on purpose. Every run that reaches knPathShape has at
     least two anchors — open runs are filtered at `pts.length < 2`, jnClose
     returns three or more, closed runs came from a subpath that already had
     two — and knPathShape only returns null when it has NO finite points or
     when its own `>= 2` filter empties the list. So `!ns` cannot fire from
     this caller, both orderings behave identically, and no fixture can red
     this. Rule 27: a survivor is only a gap once the change is shown to be a
     real fault. The guard stays because it is free and a future change that
     lets a one-anchor run through would otherwise throw inside a keydown
     handler; rule 45 says a source read cannot prove reachability, so this is
     an argument and it is labelled as one. */
  ["pro", "history is pushed before the build can refuse, so a refusal costs an undo step",
   [["  const ns = knPathShape(runs, knStyleOf(ordered[0]), flags);\n  if (!ns){ toast(\"Join could not build a path from that selection\"); return false; }\n  pushHistory();",
     "  pushHistory();\n  const ns = knPathShape(runs, knStyleOf(ordered[0]), flags);\n  if (!ns){ toast(\"Join could not build a path from that selection\"); return false; }"]]],
  ["pro", "history is not pushed at all",
   [["  if (!ns){ toast(\"Join could not build a path from that selection\"); return false; }\n  pushHistory();",
     "  if (!ns){ toast(\"Join could not build a path from that selection\"); return false; }"]]],
  ["pro", "anchor editing survives the shape it was editing being rebuilt",
   [["  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\"",
     "  sel = new Set([ns.id]); selConn = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\""]]],
  ["pro", "the selection is left holding the shapes that no longer exist",
   [["  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\"",
     "  selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\""]]],
  ["pro", "a refusal on an empty target list reports success",
   [["    toast(\"Join works on paths — select the open paths you want to connect\");\n    return false;",
     "    return true;"]]],

  /* Rule 41's worst case: the SIX-line consume-and-splice block is byte
     identical in four commands — compoundPath, two others keyed on
     `usedShapes`, and this one — so every anchor inside it matches four
     times. Widened onto the toast, which is the first line that belongs to
     joinPaths alone. The block is correct in all four and must not be
     reworded to make a test's life easier. */
  ["pro", "the consumed shapes are left in the document",
   [["  state.shapes[idx] = ns;\n  state.shapes = state.shapes.filter(s => !gone.has(s.id));\n  state.conns = state.conns.filter(c => !gone.has(c.from.shapeId) && !gone.has(c.to.shapeId));\n  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\"", "  state.shapes[idx] = ns;\n  state.conns = state.conns.filter(c => !gone.has(c.from.shapeId) && !gone.has(c.to.shapeId));\n  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\""]]],
  ["pro", "connectors to a consumed shape are left dangling",
   [["  state.shapes[idx] = ns;\n  state.shapes = state.shapes.filter(s => !gone.has(s.id));\n  state.conns = state.conns.filter(c => !gone.has(c.from.shapeId) && !gone.has(c.to.shapeId));\n  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\"", "  state.shapes[idx] = ns;\n  state.shapes = state.shapes.filter(s => !gone.has(s.id));\n  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\""]]],
  ["pro", "the result is spliced at the end rather than in the backmost target's place",
   [["  state.shapes[idx] = ns;\n  state.shapes = state.shapes.filter(s => !gone.has(s.id));\n  state.conns = state.conns.filter(c => !gone.has(c.from.shapeId) && !gone.has(c.to.shapeId));\n  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\"", "  state.shapes[idx] = ns; state.shapes.push(state.shapes.splice(idx, 1)[0]);\n  state.shapes = state.shapes.filter(s => !gone.has(s.id));\n  state.conns = state.conns.filter(c => !gone.has(c.from.shapeId) && !gone.has(c.to.shapeId));\n  sel = new Set([ns.id]); selConn = null; pathEditId = null;\n  renderAll();\n  toast(shutNow ? \"Closed the path\""]]],

  /* ---- averageAnchors ---- */
  ["pro", "Average pairs ends Join would NOT bridge, dragging the far ends together too",
   [["  const moves = [];\n  const left = jnPlan(chains, moves);",
     "  const moves = [];\n  const left = jnPlan(chains, moves);\n  for (const c of chains) if (!moves.some(m => m[0] === c.ends[0] || m[1] === c.ends[0])) moves.push([c.ends[0], chains[(chains.indexOf(c)+1) % chains.length].ends[1]]);"]]],
  ["pro", "a single run's own two ends are not averaged, so Ctrl+J cannot be prepared",
   [["  if (!moves.length && left.length === 1) moves.push([left[0].ends[0], left[0].ends[1]]);", "  "]]],
  ["pro", "the ends move to one side rather than to the midpoint",
   [["    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;", "    const mx = A.x, my = A.y;"]]],
  ["pro", "only one end of the pair is moved",
   [["    for (const e of [u, v]){", "    for (const e of [u]){"]]],
  ["pro", "the midpoint is written in WORLD units into a normalised anchor",
   [["      const L = pW2L(e.s, mx, my);", "      const L = { x: mx, y: my };"]]],
  ["pro", "the box is never refitted, so the anchors that did not move drift",
   [["  for (const s of new Set(moves.flat().map(m => m.s))) refitPathBox(s);", "  "]]],
  ["pro", "Average reports success when there was no pair to average",
   [["  if (!chains.length){ toast(\"Average needs two loose ends — select open paths\"); return false; }",
     "  if (!chains.length){ return true; }"]]],
  ["pro", "Average takes closed subpaths as runs with loose ends",
   [["    if (sp.closed || n < 2) return;", "    if (n < 2) return;"]]],

  /* ---- reachability ---- */
  ["pro", "Ctrl+J is not bound",
   [["  else if (meta && !e.altKey && e.key.toLowerCase()===\"j\"){ joinPaths([...sel].map(byId).filter(Boolean)); e.preventDefault(); }", "  "]]],
  ["pro", "Ctrl+Alt+J is not bound",
   [["  else if (meta && e.altKey && e.key.toLowerCase()===\"j\"){ averageAnchors([...sel].map(byId).filter(Boolean)); e.preventDefault(); }", "  "]]],
  ["pro", "Ctrl+Alt+J falls through to plain Join",
   [["  else if (meta && !e.altKey && e.key.toLowerCase()===\"j\")", "  else if (meta && e.key.toLowerCase()===\"j\")"]]],
  ["pro", "Ctrl+J lets the browser act on it too",
   [["{ joinPaths([...sel].map(byId).filter(Boolean)); e.preventDefault(); }",
     "{ joinPaths([...sel].map(byId).filter(Boolean)); }"]]],
  ["pro", "the Join menu entry is gone",
   [["      <button class=\"mi\" data-cx=\"join\">⌇ Join <span class=\"hint\">Ctrl+J</span></button>\n", "  "]]],
  ["pro", "the Average menu entry is gone",
   [["      <button class=\"mi\" data-cx=\"avganchors\">⋈ Average ends <span class=\"hint\">Ctrl+Alt+J</span></button>\n", "  "]]],
  ["pro", "nothing handles the Join menu action",
   [["  if (act === \"join\"){ joinPaths([...sel].map(byId).filter(Boolean)); return; }", "  "]]],
  ["pro", "nothing handles the Average menu action",
   [["  if (act === \"avganchors\"){ averageAnchors([...sel].map(byId).filter(Boolean)); return; }", "  "]]],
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
requireGreenBaseline(SUITE, 30);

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

/* Shape Builder (Shift+M) — the interaction layer over FCBool's arrangement.
 *
 * The property this suite exists to protect: THE HIGHLIGHT IS THE COMMIT. The
 * overlay draws a picked region with the same mergeFaces() call that builds the
 * final path, so there is no second code path that can drift from the first.
 * If someone later "optimises" the overlay into its own ring walk, the wiring
 * assertions at the bottom fail.
 *
 * Geometry is checked by grid sampling, not by counting rings — a ring count
 * sails straight past a wrong-winding or cancelled-hole bug. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const B = win.FCBool;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const circle = (cx, cy, r, n = 64) => {
  const out = [];
  for (let i = 0; i < n; i++) { const q = i / n * 2 * Math.PI + 0.017; out.push([cx + r * Math.cos(q), cy + r * Math.sin(q)]); }
  return out;
};
/* Compare a result against the truth on a grid, skipping points that sit on a
   boundary where the classification is genuinely ambiguous. */
function audit(rings, want, box, label) {
  let wrong = 0, n = 0;
  for (let y = box[1]; y < box[3]; y += 1.7) for (let x = box[0]; x < box[2]; x += 1.7) {
    const should = want(x, y);
    if (want(x - 0.6, y) !== should || want(x + 0.6, y) !== should
     || want(x, y - 0.6) !== should || want(x, y + 0.6) !== should) continue;
    n++;
    if (B.pointInRings([x, y], rings) !== should) wrong++;
  }
  a(n > 200, `${label}: only ${n} usable sample points`);
  a(wrong === 0, `${label}: ${wrong}/${n} sample points classified wrongly`);
}

/* ---------- the highlight is the commit ---------- */

// Deliberately asymmetric so all three regions have distinct areas and can be
// told apart without relying on face ordering.
const A = rect(0, 0, 100, 100);          // 10000
const Q = rect(60, 20, 120, 60);         // 7200, overlap 40x60 = 2400
const inA = (x, y) => x > 0 && x < 100 && y > 0 && y < 100;
const inQ = (x, y) => x > 60 && x < 180 && y > 20 && y < 80;
const arr2 = B.buildArrangement([A, Q]);
const byArea = w => {
  const i = arr2.faces.findIndex(fc => Math.abs(fc.area - w) < 1);
  a(i >= 0, `no region of area ${w} (got ${arr2.faces.map(fc => Math.round(fc.area)).join(", ")})`);
  return i;
};

t("two overlapping shapes cut into exactly three regions", () => {
  a(arr2.faces.length === 3, `expected 3 regions, got ${arr2.faces.length}`);
});

t("each single region highlights as its own area, nothing more", () => {
  const box = [-10, -10, 190, 110];
  audit(B.mergeFaces(arr2, [byArea(2400)]), (x, y) => inA(x, y) && inQ(x, y), box, "overlap");
  audit(B.mergeFaces(arr2, [byArea(7600)]), (x, y) => inA(x, y) && !inQ(x, y), box, "A only");
  audit(B.mergeFaces(arr2, [byArea(4800)]), (x, y) => !inA(x, y) && inQ(x, y), box, "Q only");
});

t("sweeping every region gives the union", () => {
  audit(B.mergeFaces(arr2, arr2.faces.map((_, i) => i)),
        (x, y) => inA(x, y) || inQ(x, y), [-10, -10, 190, 110], "union");
});

t("sweeping a shape's own region back out gives the other shape alone", () => {
  // pick A-only + overlap, i.e. all of A: the shared edge with the overlap is
  // interior to the selection and must cancel, leaving A's outline intact.
  audit(B.mergeFaces(arr2, [byArea(7600), byArea(2400)]), inA, [-10, -10, 190, 110], "A rebuilt");
});

/* The truth predicate has to be the POLYGON, not the analytic circle it was
   sampled from. An inscribed 64-gon of radius 80 has its boundary between
   79.90 and 80, so an analytic `r < 78` test disagrees with the real outline
   across a two-unit band and reports failures that aren't there. */
const OUTER = circle(0, 0, 80), INNER = circle(0, 0, 30);

t("a region nested inside another highlights with its hole", () => {
  // concentric circles: the inner disc is a separate graph component, so the
  // outer face's ring is the whole disc. Picking only the outer region must
  // punch the inner one out, or the annulus highlights as a filled disc.
  const arr = B.buildArrangement([OUTER, INNER]);
  a(arr.faces.length === 2, `expected 2 regions, got ${arr.faces.length}`);
  const outer = arr.faces[0].area > arr.faces[1].area ? 0 : 1;
  const rings = B.mergeFaces(arr, [outer]);
  a(rings.length === 2, `annulus should come back as 2 rings, got ${rings.length}`);
  audit(rings, (x, y) => B.pointInPoly([x, y], OUTER) && !B.pointInPoly([x, y], INNER),
        [-90, -90, 90, 90], "annulus");
});

t("picking both rings of a nested pair fills the hole back in", () => {
  const arr = B.buildArrangement([OUTER, INNER]);
  const rings = B.mergeFaces(arr, [0, 1]);
  audit(rings, (x, y) => B.pointInPoly([x, y], OUTER), [-90, -90, 90, 90], "filled disc");
});

/* ---------- lifted page helpers ---------- */

const sbRingsD = new Function(grab("sbRingsD") + "\nreturn sbRingsD;")();

t("sbRingsD emits one closed subpath per ring", () => {
  const d = sbRingsD([rect(0, 0, 10, 10), rect(20, 20, 5, 5)]);
  a((d.match(/M/g) || []).length === 2, "expected two subpaths");
  a((d.match(/Z/g) || []).length === 2, "subpaths aren't closed");
});

t("sbRingsD drops degenerate rings instead of emitting broken path data", () => {
  a(sbRingsD([]) === "", "empty input should give an empty d");
  a(sbRingsD(null) === "", "null input should give an empty d");
  a(sbRingsD([[[0, 0], [1, 1]]]) === "", "a 2-point ring has no area and must be dropped");
});

t("sbApply reports whether the picked set actually changed", () => {
  const picked = new Set();
  const sbApply = new Function("sbPicked", "sbUpdateBar", grab("sbApply") + "\nreturn sbApply;")(picked, () => {});
  a(sbApply(2, false) === true, "adding a new region should report a change");
  a(sbApply(2, false) === false, "re-adding the same region should report no change");
  a(sbApply(2, true) === true, "removing a picked region should report a change");
  a(sbApply(2, true) === false, "removing an absent region should report no change");
  a(sbApply(-1, false) === false, "a miss (-1) must never be added");
  a(picked.size === 0, "the set should be empty again");
});

/* A sweep repaints only when it crosses into a new region — that return value
   is what keeps a 60fps drag from rebuilding the overlay on every pixel. */
t("sbApply never stores a miss as a region index", () => {
  const picked = new Set();
  const sbApply = new Function("sbPicked", "sbUpdateBar", grab("sbApply") + "\nreturn sbApply;")(picked, () => {});
  sbApply(-1, false); sbApply(undefined, false); sbApply(null, false);
  a(picked.size === 0, `misses leaked into the set: ${[...picked]}`);
});

/* ---------- page wiring ---------- */

t("the mode is reachable from the toolbar, the panel and the keyboard", () => {
  a(/id="sbuildBtn"/.test(pro), "no toolbar button");
  a(/\$\("#sbuildBtn"\)\.onclick = \(\) => setShapeBuilderMode\(!sbMode\);/.test(pro), "the toolbar button isn't wired");
  a(/data-pathcmd="sbuild"/.test(pro), "no button in the Combine shapes panel");
  a(/!meta && e\.shiftKey && e\.key\.toLowerCase\(\)==="m"/.test(pro), "Shift\u002bM doesn't toggle the mode");
});

t("the panel button dispatches BEFORE the swap catch-all", () => {
  // swapFillStroke is the bare `else` in the data-pathcmd handler, so a new
  // command without its own branch silently swaps fill and stroke instead.
  const i = pro.indexOf('b.dataset.pathcmd === "sbuild"');
  const j = pro.indexOf("else swapFillStroke(shapes);");
  a(i > 0, "sbuild has no dispatch branch");
  a(i < j, "sbuild is dispatched after the catch-all, so it swaps fill/stroke instead");
});

/* Run the real sbBuild against a fake page. A regex over its source used to
   assert `usable.length < 2`, which stopped being the rule the moment lines
   could take part — and would have gone on passing while the guard was wrong. */
function runBuild(shapes){
  const said = [];
  const scope = {
    FCBool: B, state: { shapes }, sel: new Set(shapes.map(x => x.id)),
    shapeRings: x => x.rings || null,
    shapeOpenPolys: x => x.open || [],
    toast: m => said.push(m),
    sbArr: null, sbShapes: [], sbCutters: [], sbHover: 0, sbPaint: 0,
    sbPicked: new Set(),
  };
  /* N+66 — sbBuild now welds nearly-meeting cutter ends before building, so
     the harness has to carry that function and its tolerance too. Without it
     this whole block went red with "weldOpenEnds is not defined". */
  const fn = new Function("scope", `with(scope){
      ${(pro.match(/const SB_WELD_TOL = [0-9.]+;/) || [""])[0]}
      ${grab("weldOpenEnds")}
      ${(pro.match(/const SB_MIN_FACE_AREA = [0-9.]+;/) || [""])[0]}
      ${grab("sbFaceArea")}
      ${grab("sbBuild")}\n return sbBuild; }`)(scope);
  return { ok: fn(), said, scope };
}
const discRings = (cx, cy, r) => [Array.from({ length: 48 }, (_, i) => {
  const th = i / 48 * Math.PI * 2;
  return [cx + r * Math.cos(th), cy + r * Math.sin(th)];
})];

t("entering refuses, with a reason, when there is nothing to build from", () => {
  const one = runBuild([{ id: 1, rings: discRings(100, 100, 80) }]);
  a(one.ok === false, "one shape on its own was enough to enter the mode");
  // The gate is REGIONS now, not the number of shapes selected — so the reason
  // has to name what is actually missing. A lone disc is one face.
  a(/doesn't divide itself/.test(one.said[0] || ""), `said "${one.said[0]}"`);

  // Two overlapping discs are three regions: left, lens, right.
  const two = runBuild([{ id: 1, rings: discRings(80, 100, 60) }, { id: 2, rings: discRings(140, 100, 60) }]);
  a(two.ok === true, `refused a normal build with "${two.said[0]}"`);
  a(two.scope.sbArr.faces.filter(fc => fc.area > 1).length === 3,
    "two overlapping circles should give three pickable regions");
  a(/arr\.faces\.length < 2/.test(grab("sbBuild")), "the overlap guard is gone");

  a(/if \(!sbBuild\(\)\) return;/.test(pro), "the mode is entered even when the build failed");
});

t("a shape that is BOTH a region source and a cutter keeps its cutters", () => {
  /* Reported from a browser against a polar grid: entering the mode left only
     the concentric rings, with every spoke gone.

     A polar grid is one shape carrying both — 4 closed rings (which have area,
     so it lands in `usable`) and 8 open spokes. The old loop asked only the
     SKIPPED shapes for their open subpaths, so a shape with any area at all
     never got asked, and its spokes vanished from the arrangement.

     Measured on the real generator at the time: 4 faces without the spokes,
     32 with. This fixture is smaller but fails the same way — a shape can be
     both, and the two lists are not exclusive. */
  const spokes = [];
  for (let k = 0; k < 4; k++){
    const th = k / 4 * Math.PI * 2;
    spokes.push([[100, 100], [100 + Math.cos(th) * 90, 100 + Math.sin(th) * 90]]);
  }
  const grid = { id: 1, rings: [...discRings(100, 100, 80), ...discRings(100, 100, 40)], open: spokes };

  const withSpokes = runBuild([grid]);
  a(withSpokes.ok === true, `refused the grid: "${withSpokes.said[0]}"`);
  const faces = withSpokes.scope.sbArr.faces.filter(fc => fc.area > 1).length;

  // the same shape with its spokes taken away is the broken picture
  const ringsOnly = runBuild([{ id: 1, rings: grid.rings }]);
  const bare = ringsOnly.scope.sbArr.faces.filter(fc => fc.area > 1).length;
  a(faces > bare * 2,
    `the spokes did not divide anything: ${faces} faces with them, ${bare} without`);

  // and a shape that is ONLY a cutter is still listed as one, which is what
  // the staleness check counts
  const mixed = runBuild([grid, { id: 2, rings: [], open: [[[-50, 100], [250, 100]]] }]);
  a(mixed.scope.sbCutters.length === 1,
    `expected exactly the cutter-only shape in sbCutters, got ${mixed.scope.sbCutters.length}`);
  a(mixed.scope.sbCutters[0].id === 2, "the grid was listed as a cutter as well as a region source");
});

t("ONE shape that divides itself is enough", () => {
  /* Reported from a browser against a polar grid. The old gate counted
     selected shapes, so a single shape was refused however many regions it
     made — and a polar grid, a rectangular grid or a self-crossing pen path
     all divide themselves. Counting shapes was counting the wrong thing. */
  const twoRings = { id: 1, rings: [...discRings(100, 100, 80), ...discRings(100, 100, 40)] };
  const r = runBuild([twoRings]);
  a(r.ok === true, `a shape with two concentric rings was refused: "${r.said[0]}"`);
  a(r.scope.sbArr.faces.filter(fc => fc.area > 1).length >= 2,
    "concentric rings should give at least an annulus and a core");
});

t("a line and a shape are enough — the case that was refused outright", () => {
  // Reported from a browser: a line and a circle selected, and the builder
  // answered "select two or more overlapping shapes". usableRings skips a
  // zero-area shape, so as far as sbBuild was concerned only one thing was
  // selected.
  const circle = { id: 1, rings: discRings(100, 100, 80) };
  const line = { id: 2, rings: [], open: [[[-50, 100], [250, 100]]] };
  const r = runBuild([circle, line]);
  a(r.ok === true, `refused with "${r.said[0]}"`);
  a(r.scope.sbCutters.length === 1 && r.scope.sbCutters[0].id === 2, "the line wasn't kept as a cutter");
  a(r.scope.sbShapes.length === 1 && r.scope.sbShapes[0].id === 1,
    "the line got in among the shapes, so the build could take its style as the base");
  a(r.scope.sbArr.faces.filter(f => f.area > 1).length === 2, "the line didn't divide the circle");
});

t("nothing but lines says so, instead of asking for more shapes", () => {
  const r = runBuild([
    { id: 1, rings: [], open: [[[0, 50], [100, 50]]] },
    { id: 2, rings: [], open: [[[50, 0], [50, 100]]] },
  ]);
  a(r.ok === false, "two lines with no shape between them built something");
  /* It must name the SITUATION (strokes with no area) and, since the user
     cannot act on that alone, the REMEDY. The tool refusing without pointing
     at Outline stroke is how this was found: the fix had to be guessed. */
  a(!/two or more overlapping shapes/.test(r.said[0] || ""),
    `it asked for more shapes when the problem was the opposite: "${r.said[0]}"`);
  a(/no area/.test(r.said[0] || ""), `it does not say what is wrong: "${r.said[0]}"`);
  a(/Outline stroke/.test(r.said[0] || ""), `it does not say what to do: "${r.said[0]}"`);
});

t("the three canvas modes are mutually exclusive", () => {
  a(/if \(on && sbMode\) setShapeBuilderMode\(false\);/.test(grab("setHandMode")), "hand mode doesn't clear the shape builder");
  a(/if \(on && sbMode\) setShapeBuilderMode\(false\);/.test(grab("setKnifeMode")), "the knife doesn't clear the shape builder");
  const sb = grab("setShapeBuilderMode");
  a(/if \(handMode\) setHandMode\(false\);/.test(sb), "the shape builder doesn't clear hand mode");
  a(/if \(knifeMode\) setKnifeMode\(false\);/.test(sb), "the shape builder doesn't clear the knife");
  // the cross-calls are all guarded by `on`, so they can't recurse
  a(/if \(on &&/.test(grab("setHandMode")), "hand mode's cross-call isn't guarded by `on`");
});

t("Alt is sampled once at pointerdown and held for the whole sweep", () => {
  // Reading altKey per move would start re-adding regions the moment you let
  // go of Alt halfway through clearing them.
  a(/sbPaint = e\.altKey \? -1 : 1;/.test(pro), "Alt isn't sampled at pointerdown");
  const move = pro.match(/if \(d\.kind === "sbuild"\)\{[\s\S]*?\n  \}/);
  a(move, "no sbuild branch in pointermove");
  a(!/altKey/.test(move[0]), "the sweep re-reads altKey mid-drag");
  a(/sbApply\(fi, sbPaint < 0\)/.test(move[0]), "the sweep doesn't apply the held paint direction");
});

t("the sweep only repaints when it crosses into a new region", () => {
  const move = pro.match(/if \(d\.kind === "sbuild"\)\{[\s\S]*?\n  \}/)[0];
  a(/if \(changed\) renderOverlay\(\);/.test(move), "the overlay is rebuilt on every pixel of the drag");
});

t("selection chrome stands down so the regions stay clickable", () => {
  /* Each of these matches the sbMode gate itself rather than the whole
     condition it sits in. The pen tool now stands the same chrome down for the
     same reason, so the conditions have grown a clause — and a test pinned to
     the exact text would report that as the shape builder breaking. */
  a(/for \(const id of \(\(?sbMode[^)]*\)?\s*\?\s*\[\] : sel\)\)\{/.test(pro), "selection boxes and handles still draw over the regions");
  a(/if \(sel\.size > 1 && !sbMode[^)]*\)\{/.test(pro), "the group scale box still draws over the regions");
  a(/hs\.id !== pathEditId &&[^)]*!sbMode/.test(pro), "hover ports and the link band still draw over the regions");
  a(/pathEditId = null; pathSel = null;\s+\/\/ anchor points/.test(grab("setShapeBuilderMode")),
    "an open path's anchor points still draw over the regions");
});

t("the overlay draws regions with the same call the commit uses", () => {
  // THE POINT OF THE WHOLE DESIGN. Both the hover highlight and the picked
  // outline go through sbOutlineD -> FCBool.mergeFaces, and so does sbCommit.
  a(/return sbRingsD\(FCBool\.mergeFaces\(sbArr, indices\)\);/.test(grab("sbOutlineD")),
    "the overlay has its own ring walk and can drift from the commit");
  a(/sbOutlineD\(\[\.\.\.sbPicked\]\)/.test(pro), "the picked outline isn't drawn from the merged result");
  a(/sbOutlineD\(\[sbHover\]\)/.test(pro), "the hover highlight isn't drawn from the merged result");
  a(/FCBool\.mergeFaces\(sbArr, \[\.\.\.sbPicked\]\)/.test(grab("sbCommit")), "the commit doesn't use mergeFaces");
});

t("the commit builds a real path and keeps the base id", () => {
  const body = grab("sbCommit");
  // The STYLE argument is no longer `base`: it's resolved per region so each
  // piece keeps the colour it had on screen (taking the bottom-most shape's
  // style made every region built from an outlined border come out white).
  // What this assertion is actually about is that the rings go through
  // ringsToPathShape at all, so the curves get refitted.
  a(/ringsToPathShape\(rs, /.test(body), "doesn't go through ringsToPathShape, so curves won't be refitted");
  a(/ns\.id = base\.id;/.test(body), "drops the base id, so connectors detach");
  a(/pushHistory\(\);/.test(body), "the build isn't undoable");
  a(/state\.conns = state\.conns\.filter/.test(body), "connectors to consumed shapes are left dangling");
  a(/if \(!sbArr \|\| !sbPicked\.size\)/.test(body), "committing with nothing picked isn't handled");
});

/* Six petals swept out of a sliced circle must come back as six OBJECTS. The
   commit used to call ringsToPathShape once for the whole set, so disjoint
   regions became one compound path with six subpaths — you could not move or
   colour a petal on its own, and no combination of Compound/Release/Exclude
   got you back. Every other combining op in Pro still emits a single shape;
   this is the one that doesn't. */
const groupRingsIntoIslands = new Function("FCBool",
  grab("groupRingsIntoIslands") + "\nreturn groupRingsIntoIslands;")(B);
const ring = (cx, cy, rr, n = 64) => {
  const o = []; for (let i = 0; i < n; i++){ const q = i / n * 2 * Math.PI; o.push([cx + rr * Math.cos(q), cy + rr * Math.sin(q)]); }
  return o;
};

t("disjoint regions commit as separate shapes, not one compound path", () => {
  // the reported case: a circle sliced into 6, a smaller circle on top, sweep
  // the 6 outer petals
  const R = 200, r0 = 100, wedges = [];
  for (let i = 0; i < 6; i++){
    const a0 = (i * 60 + 3) * Math.PI / 180, a1 = ((i + 1) * 60 - 3) * Math.PI / 180;
    const p = [[0, 0]];
    for (let k = 0; k <= 24; k++){ const q = a0 + (a1 - a0) * k / 24; p.push([R * Math.cos(q), R * Math.sin(q)]); }
    wedges.push(p);
  }
  const arr = B.buildArrangement([...wedges, ring(0, 0, r0, 96)]);
  const petals = arr.faces.map((_, i) => i).filter(i => {
    const fc = arr.faces[i];
    const c = fc.ring.reduce((acc, pt) => [acc[0] + pt[0], acc[1] + pt[1]], [0, 0]).map(v => v / fc.ring.length);
    return wedges.some(w => B.pointInPoly(c, w)) && Math.hypot(c[0], c[1]) >= r0;
  });
  a(petals.length === 6, `expected 6 petal regions, found ${petals.length}`);
  const islands = groupRingsIntoIslands(B.mergeFaces(arr, petals));
  a(islands.length === 6, `6 petals came back as ${islands.length} shape(s)`);
  a(islands.every(g => g.length === 1), "a petal picked up a stray hole");
});

t("a hole stays with its shape instead of becoming its own object", () => {
  const one = groupRingsIntoIslands([ring(0, 0, 80), ring(0, 0, 50)]);
  a(one.length === 1, `an annulus split into ${one.length} shapes`);
  a(one[0].length === 2, "the hole was dropped");
});

t("an island inside a hole is its own shape, not a second hole", () => {
  const g = groupRingsIntoIslands([ring(0, 0, 80), ring(0, 0, 50), ring(0, 0, 20)]);
  a(g.length === 2, `expected 2 shapes (annulus + island), got ${g.length}`);
  a(g[0].length === 2 && g[1].length === 1, "nesting depth was misread");
});

t("touching regions stay one shape", () => {
  // mergeFaces already fuses regions that share an edge into a single ring, so
  // a sweep across adjacent regions must not be split back apart
  const sq = (x, y, w2, h2) => [[x, y], [x + w2, y], [x + w2, y + h2], [x, y + h2]];
  const arr = B.buildArrangement([sq(0, 0, 100, 100), sq(60, 20, 120, 60)]);
  const islands = groupRingsIntoIslands(B.mergeFaces(arr, arr.faces.map((_, i) => i)));
  a(islands.length === 1, `a connected sweep split into ${islands.length} shapes`);
});

t("the first island keeps the base id so connectors survive", () => {
  const body = grab("sbCommit");
  a(/if \(i === 0\)\{ ns\.id = base\.id;/.test(body), "the id isn't carried onto the first piece");
  a(/state\.shapes\.splice\(idx, 1, \.\.\.made\)/.test(body), "the pieces don't replace the base in place");
  a(/sel = new Set\(made\.map\(s => s\.id\)\)/.test(body), "the new pieces aren't all selected");
});

/* Table cells share full edges, so merging welds them into a strip — correct
   for a shape builder, wrong when you wanted one layer per cell. Shift+Enter
   merges each region on its own instead. */
t("edge-sharing cells fuse when merged but stay separate with Shift+Enter", () => {
  const cells = [];
  for (let c = 0; c < 4; c++) cells.push([[c*100,0],[c*100+100,0],[c*100+100,100],[c*100,100]]);
  const arr = B.buildArrangement([...cells, ring(200, 50, 60, 96)]);
  const picks = [[50,50],[120,20],[280,20],[350,50]].map(([x,y]) => B.faceAt(arr, x, y));
  a(picks.every(i => i >= 0), `a click missed every region: ${picks}`);
  a(new Set(picks).size === 4, "the four cells didn't come back as four distinct regions");

  const merged = groupRingsIntoIslands(B.mergeFaces(arr, picks));
  a(merged.length === 2, `merged commit gave ${merged.length} shapes, expected 2 welded strips`);

  const separate = picks.map(i => groupRingsIntoIslands(B.mergeFaces(arr, [i]))).flat();
  a(separate.length === 4, `separate commit gave ${separate.length} shapes, expected one per cell`);
});

t("the commit takes a separate flag and both modes reach the island grouping", () => {
  const body = grab("sbCommit");
  a(/function sbCommit\(separate\)/.test(pro), "sbCommit doesn't take the flag");
  a(/separate\s*\n?\s*\? \[\.\.\.sbPicked\]\.map\(i => FCBool\.mergeFaces\(sbArr, \[i\]\)\)/.test(body),
    "the separate path doesn't merge each region on its own");
  a(/ringSets\.flatMap\(rs => groupRingsIntoIslands/.test(body), "the separate path skips island grouping");
});

/* The Shape Builder's output is type:"path" with no sliceOf, so the pie and
   grid Poster handoffs — both gated on sliceOf — skipped it and it fell
   through to the single-vector handoff, arriving in Poster flattened. */
t("any multi-shape selection can go to Poster as separate layers", () => {
  const body = grab("sendLayersToPoster");
  a(/x\.type === "path" \|\| x\.type === "rect"/.test(body), "the handoff is still gated on a shape kind it shouldn't be");
  a(!/sliceOf/.test(body), "the general handoff is still gated on sliceOf");
  a(/kind:"layers"/.test(body), "doesn't use Poster's multi-layer payload");
  a(/L\.kind = "custom"/.test(body) && /L\.subpaths = JSON\.parse/.test(body), "path shapes lose their geometry");
  a(/L\.kind = "rect"/.test(body), "rect cells aren't sent as rects, so corner styling is lost");
  a(/data-layers-toposter/.test(pro), "there's no button for it");
  a(/fmt\.querySelector\("\[data-layers-toposter\]"\)\?\.addEventListener\("click", \(\)=> sendLayersToPoster\(\)\);/.test(pro),
    "the button isn't wired");
});

/* Enter alone was the ONLY way to commit, and the main keydown handler returns
   early when focus is in an INPUT/SELECT/TEXTAREA — which is exactly where
   focus sits after using the format panel. The commit could silently do
   nothing, with the picked-region overlay still on screen looking like a
   finished result. */
t("the commit is reachable without the keyboard", () => {
  a(/id="sbBar"/.test(pro), "no action bar for the mode");
  a(/\$\("#sbBuild"\)\.onclick\s*=\s*\(\) => sbCommit\(false\);/.test(pro), "the Build button isn't wired");
  a(/\$\("#sbBuildSep"\)\.onclick\s*=\s*\(\) => sbCommit\(true\);/.test(pro), "the Keep separate button isn't wired");
  a(/\$\("#sbCancel"\)\.onclick\s*=\s*\(\) => setShapeBuilderMode\(false\);/.test(pro), "the Cancel button isn't wired");
  a(/\$\("#sbBar"\)\.style\.display = sbMode \? "flex" : "none";/.test(pro), "the bar isn't shown with the mode");
});

t("entering the mode drops focus so Enter reaches the canvas handler", () => {
  a(/document\.activeElement\?\.blur\?\.\(\)/.test(grab("setShapeBuilderMode")),
    "focus stays in the panel, where the keydown handler returns early");
});

t("the bar reports what is picked, and won't build nothing", () => {
  const body = grab("sbUpdateBar");
  a(/c\.textContent = n \?/.test(body) && /picked/.test(body), "the count isn't shown");
  a(/\$\("#sbBuild"\)\.disabled = !n;/.test(body), "Build stays enabled with nothing picked");
  a(/if \(sbPicked\.size !== before\) sbUpdateBar\(\);/.test(grab("sbApply")), "picking a region doesn't update the count");
});

t("a stale arrangement can never be committed", () => {
  // sbArr is world-space geometry captured on entry. After an undo the source
  // shapes are different objects and the regions describe artwork that is gone.
  a(/if \(sbMode\) setShapeBuilderMode\(false\); redoStack\.push/.test(pro), "undo doesn't leave the mode");
  a(/if \(sbMode\) setShapeBuilderMode\(false\); undoStack\.push/.test(pro), "redo doesn't leave the mode");
  const body = grab("sbCommit");
  a(/state\.shapes\.includes\(s\)/.test(body), "the commit doesn't check the sources are still live");
  a(/live\.length !== sbShapes\.length/.test(body), "a partly-replaced selection is still committed");
});

t("Escape backs out in two stages, and Enter builds", () => {
  a(/if \(sbPicked\.size\)\{ sbPicked\.clear\(\); sbUpdateBar\(\); renderOverlay\(\); return; \}/.test(pro),
    "the first Escape doesn't clear the picked regions");
  a(/else if \(sbMode && e\.key==="Enter"\)\{ sbCommit\(e\.shiftKey\); e\.preventDefault\(\); \}/.test(pro),
    "Enter doesn't build, or Shift+Enter doesn't reach the separate-region path");
});

t("leaving the mode releases the arrangement", () => {
  // sbArr pins every flattened ring of the selection; holding it after exit
  // keeps that alive for the rest of the session.
  a(/sbArr = null; sbShapes = \[\]; sbCutters = \[\]; sbPicked\.clear\(\)/.test(grab("setShapeBuilderMode")), "state isn't released on exit");
});

t("the shortcut is documented", () => {
  a(/<tr><td>Shift \+ M<\/td>/.test(pro), "Shift\u002bM is missing from the help table");
});


/* ---------- each region keeps the colour it had on screen ---------- */

t("a built region takes the style of the shape it was sitting IN, not the bottom one", () => {
  /* Reported as "when I apply it the shapes' colours revert to white".
     sbCommit took live[0] — the BOTTOM-most selected shape — for every region.
     That is exactly backwards for the case Outline Stroke creates: outlining a
     filled shape leaves the white body BELOW the dark outline, so the
     bottom-most shape is the white body and every region built out of the dark
     band came back white. */
  const body = grab("sbCommit");
  a(!/ringsToPathShape\(rs, base\)/.test(body),
    "still styling every region from the bottom-most shape");
  a(/styleForIsland/.test(body), "no per-region style resolution");
  a(/for \(let k = state\.shapes\.length - 1; k >= 0; k--\)/.test(body),
    "the search doesn't run topmost-first, so an overlapped region takes the colour underneath");
  a(/return base;/.test(body),
    "no fallback for a region enclosed by cutter lines rather than by any shape");
});

const { islandInteriorPoint, pointInPoly } = new Function(
  grab("islandInteriorPoint") + grab("pointInPoly")
  + "\nreturn { islandInteriorPoint, pointInPoly };")();

t("the interior point lands inside the region, not in its notch or its hole", () => {
  // This is what the style lookup probes with. A centroid would sit in the
  // notch of an L and in the middle of a ring's hole, and the colour would then
  // be read from whatever happened to be under the wrong spot.
  const inside = (pt, rings) =>
    rings.reduce((c, r) => c + (pointInPoly(pt, r) ? 1 : 0), 0) % 2 === 1;

  const L = [[0,0],[120,0],[120,40],[40,40],[40,120],[0,120]];
  const pL = islandInteriorPoint([L]);
  a(pL && inside(pL, [L]), `L-shape: interior point ${JSON.stringify(pL)} is outside the region`);

  const sq = (x, y, w2, h2) => [[x,y],[x+w2,y],[x+w2,y+h2],[x,y+h2]];
  const annulus = [sq(0,0,200,200), sq(60,60,80,80)];
  const pA = islandInteriorPoint(annulus);
  a(pA && inside(pA, annulus), `annulus: interior point ${JSON.stringify(pA)} fell in the hole`);

  const thin = sq(0, 0, 300, 6);
  const pT = islandInteriorPoint([thin]);
  a(pT && inside(pT, [thin]), `thin strip: interior point ${JSON.stringify(pT)} is outside`);
});

t("pointInPoly is what decides coverage, so an unfilled region falls back cleanly", () => {
  const body = grab("sbCommit");
  a(/pointInShapeOutline\(s, pt\)/.test(body), "coverage isn't tested against the shape's own outline");
  a(/live\.includes\(s\)/.test(body), "it would pick up the style of a shape that wasn't even selected");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

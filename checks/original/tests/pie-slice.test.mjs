/* Pro: slice a circle/ellipse into N independently-editable wedge PATHS,
   grouped, inheriting style — so they reach Poster as an editable group. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const grab = re => { const m = pro.match(re); if (!m) throw new Error("not found: " + re); return m[0]; };
const between = (from, to) => { const a = pro.indexOf(from); const b = pro.indexOf(to, a + from.length); if (a<0||b<0) throw new Error("slice not found: "+from); return pro.slice(a, b); };

const SRC = [
  between("function pieSliceSubpathStyled", "function pieSliceSubpath(a0"), // styled + dirTo + mulV
  grab(/function pieSliceSubpath\(a0, a1, round\)\{[\s\S]*?\n\}/),
  /function pieAngles\(count, fracs\)\{[\s\S]*?\n\}/,
  /function wedgeBounds\(a0, a1\)\{[\s\S]*?\n\}/,
  between("function sliceCircleIntoPie", "\nfunction "),
  grab(/function groupNames\(\)\{[^\n]*\}/),   // see note below
].map(x => typeof x === "string" ? x : grab(x)).join("\n");

/* The group-name accessor is lifted from the page rather than restated here.
   4.6 routed the generators through `groupNames()` instead of writing to
   `state.groupNames` directly, and a lifted page function needs every helper
   it calls in scope — the same tax `nonPathType` and `eraserMode` levied on
   other harnesses. Lifting the real one-liner means it cannot drift. */
function api(){
  /* NOT seeded with `groupNames:{}`. That seed is what hid a real defect for a
     whole wave: four harnesses supplied the map the app never creates, so two
     generators guarding on its existence silently named nothing while every
     test passed. This is the state shape the page really starts with. */
  const state = { shapes:[], nextId:1 };
  const box = { sel:new Set() };
  // Expose sel via a getter closure so the reassignment inside sliceCircleIntoPie
  // (which does `sel = new Set(...)`) is observable — mirror the real module-level
  // `let sel` by declaring it inside the evaluated function.
  const fns = new Function("state","selConn","pushHistory","renderAll","toast","__setSel",
    "let sel = new Set();" + SRC.replace(/sel = new Set\(([^)]*)\);/g, "sel = new Set($1); __setSel(sel);") +
    "; return { pieSliceSubpath, pieAngles, wedgeBounds, sliceCircleIntoPie, getSel:()=>sel };"
  )(state, null, ()=>{}, ()=>{}, ()=>{}, s=>{ box.sel = s; });
  return { ...fns, state, box };
}

t("equal slices partition the full circle from 12 o'clock", () => {
  const { pieAngles } = api();
  const eq = pieAngles(4);
  a(eq.length === 4, "wrong count");
  a(Math.abs((eq[0][1]-eq[0][0]) - Math.PI/2) < 1e-9, "not equal quarters");
  a(Math.abs(eq[0][0] + Math.PI/2) < 1e-9, "does not start at top");
  a(Math.abs(eq[3][1] - (3*Math.PI/2)) < 1e-9, "does not close the circle");
});

t("custom fractions weight the slices", () => {
  const { pieAngles } = api();
  const cu = pieAngles(0, [2,1,1]);
  a(cu.length === 3, "wrong count");
  a(Math.abs((cu[0][1]-cu[0][0]) - Math.PI) < 1e-9, "first slice not half the circle");
});

t("count is clamped to a sane 2..64", () => {
  const { pieAngles } = api();
  a(pieAngles(1).length === 2, "min not clamped");
  a(pieAngles(999).length === 64, "max not clamped");
});

t("a wedge subpath is a closed centre→arc→back path with arc handles", () => {
  const { pieSliceSubpath } = api();
  const s = pieSliceSubpath(0, Math.PI/2, 0);
  a(s.closed, "not closed");
  a(Math.abs(s.pts[0].x-0.5) < 1e-9 && Math.abs(s.pts[0].y-0.5) < 1e-9, "no centre anchor");
  a(Math.abs(s.pts[1].x-1) < 1e-9 && Math.abs(s.pts[1].y-0.5) < 1e-9, "arc start wrong");
  a(Math.abs(s.pts[2].x-0.5) < 1e-9 && Math.abs(s.pts[2].y-1) < 1e-9, "arc end wrong");
  a(s.pts[1].ho && s.pts[2].hi, "no bezier arc handles");
});

t("rounding adds smooth anchors", () => {
  const { pieSliceSubpath } = api();
  a(pieSliceSubpath(0, Math.PI/3, 0.3).pts.some(p => p.sm), "no smooth anchors when rounded");
});

t("slicing a circle yields N grouped wedge PATHS that inherit its style", () => {
  const A = api();
  const circle = { id:1, type:"circle", x:100, y:100, w:200, h:200, rot:0, fill:"#e0e0e0", stroke:"#333", strokeW:2, dash:"solid", opacity:1, shadow:false, font:"Inter", fontSize:14, tColor:"#000" };
  A.state.shapes = [circle]; A.state.nextId = 2;
  const made = A.sliceCircleIntoPie(circle, 6, { round:0 });
  a(made.length === 6, "not 6 wedges");
  a(made.every(m => m.type === "path"), "wedges not paths");
  a(new Set(made.map(m => m.grp)).size === 1, "wedges not one group");
  a(made.every(m => m.subpaths[0].closed), "wedge subpaths not closed");
  a(made[0].fill === "#e0e0e0" && made[0].stroke === "#333", "style not inherited");
  a(made.every(m => m.w <= 200 && m.h <= 200), "wedge boxes should be within the circle");
  a(new Set(made.map(m => `${m.x},${m.y}`)).size > 1, "wedges should have distinct tight boxes");
});

t("slicing replaces the original circle and selects the wedges", () => {
  const A = api();
  const circle = { id:1, type:"ellipse", x:0, y:0, w:120, h:90, rot:0, fill:"#fff", stroke:"#000", strokeW:1, dash:"solid", opacity:1, shadow:false, font:"Inter", fontSize:12, tColor:"#000" };
  A.state.shapes = [circle]; A.state.nextId = 2;
  const made = A.sliceCircleIntoPie(circle, 5, {});
  a(!A.state.shapes.some(x => x.type === "ellipse"), "original ellipse not removed");
  a(A.state.shapes.length === 5, "wrong shape count after slice");
  a(A.getSel().size === 5, "wedges not selected");
  a(A.state.groupNames[made[0].grp] === "Pie (5)", "group not named");
});

t("each wedge is tagged so it can be edited individually", () => {
  const A = api();
  const circle = { id:1, type:"circle", x:0, y:0, w:100, h:100, rot:0, fill:"#fff", stroke:"#000", strokeW:1, dash:"solid", opacity:1, shadow:false, font:"Inter", fontSize:12, tColor:"#000" };
  A.state.shapes = [circle]; A.state.nextId = 2;
  const made = A.sliceCircleIntoPie(circle, 3, {});
  a(made.every(m => m.sliceOf === "pie"), "not tagged sliceOf");
  a(made.map(m => m.sliceIndex).join() === "0,1,2", "slice indices wrong");
});

t("the format panel offers pie slicing for ellipse/circle only", () => {
  a(/data-pie-slice/.test(pro), "no slice button");
  a(/s\.type==="ellipse" \|\| s\.type==="circle"/.test(pro), "slice UI not gated to circles");
  a(/id="pieCount"/.test(pro) && /id="pieRound"/.test(pro), "missing count/round controls");
});

/* ---------- arc geometry (the gaps bug) ---------- */

function bez(p0,c1,c2,p1,t){ const u=1-t; return {
  x: u*u*u*p0.x + 3*u*u*t*c1.x + 3*u*t*t*c2.x + t*t*t*p1.x,
  y: u*u*u*p0.y + 3*u*u*t*c1.y + 3*u*t*t*c2.y + t*t*t*p1.y }; }
const dist = (a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

t("the wedge arc stays ON the circle (no inward bow / gaps)", () => {
  const { pieSliceSubpath } = api();
  for (const sweep of [Math.PI/2, Math.PI/3, Math.PI/4]){
    const sp = pieSliceSubpath(0, sweep, 0);
    const A = sp.pts[1], B = sp.pts[2];
    const c1 = { x:A.x+A.ho.x, y:A.y+A.ho.y }, c2 = { x:B.x+B.hi.x, y:B.y+B.hi.y };
    let maxErr = 0;
    for (let t=0;t<=1;t+=0.05){ const pt=bez(A,c1,c2,B,t); maxErr=Math.max(maxErr, Math.abs(dist({x:0.5,y:0.5},pt)-0.5)); }
    a(maxErr < 0.003, `arc off-circle by ${maxErr.toFixed(4)} at sweep ${sweep.toFixed(2)}`);
  }
});

t("adjacent wedges share their rim point exactly (no gap between slices)", () => {
  const { pieSliceSubpath } = api();
  const w0 = pieSliceSubpath(0, Math.PI/3, 0);
  const w1 = pieSliceSubpath(Math.PI/3, 2*Math.PI/3, 0);
  a(dist(w0.pts[2], w1.pts[1]) < 1e-9, "rim points don't meet");
});

t("the arc midpoint is on the circle, not collapsed inward", () => {
  const { pieSliceSubpath } = api();
  const sp = pieSliceSubpath(0, Math.PI/3, 0);
  const A = sp.pts[1], B = sp.pts[2];
  const c1 = { x:A.x+A.ho.x, y:A.y+A.ho.y }, c2 = { x:B.x+B.hi.x, y:B.y+B.hi.y };
  const mid = bez(A,c1,c2,B,0.5);
  a(Math.abs(dist({x:0.5,y:0.5}, mid) - 0.5) < 0.003, "midpoint not on circle");
});

/* ---------- editable handoff to Poster (the flat-layer bug) ---------- */

t("sendPieToPoster packages each wedge as a separate custom-shape layer", () => {
  const sp = grab(/async function sendPieToPoster\(\)\{[\s\S]*?\n\}/);
  const run = new Function(
    "let state={shapes:[]}; let sel=new Set();" +
    "const toast=()=>{}; const localStorage={setItem:(k,v)=>{globalThis.__pieStored=v;}}; const window={open:()=>{}};" +
    sp + "; return { sendPieToPoster, setup:(sh,se)=>{state.shapes=sh;sel=new Set(se);} };"
  )();
  const wedges = [0,1].map(i=>({ id:i+1, type:"path", sliceOf:"pie", sliceIndex:i, x:100,y:100,w:200,h:200, rot:0, fill:"#eee", stroke:"#333", strokeW:2, opacity:1, subpaths:[{closed:true,pts:[{x:0.5,y:0.5},{x:1,y:0.5}]}] }));
  run.setup(wedges, [1,2]);
  run.sendPieToPoster();
  const payload = JSON.parse(globalThis.__pieStored);
  a(payload.kind === "layers", "handoff not kind:layers (would flatten)");
  a(payload.layers.length === 2, "not 2 layers");
  a(payload.layers.every(l => l.type === "shape" && l.kind === "custom"), "layers not custom shapes");
  a(payload.layers.every(l => Array.isArray(l.subpaths) && l.subpaths.length), "subpaths lost (not editable)");
  a(payload.group === "Pie", "no group name");
  a(payload.layers[0].x === 0 && payload.layers[0].y === 0, "not positioned relative to bbox");
});

t("Poster's handoff import understands kind:layers", () => {
  a(/p\.kind === "layers"/.test(poster), "Poster can't import editable slices");
  a(/grp: gid/.test(poster), "imported slices not grouped");
});

/* ---------- tight per-wedge boxes + spacing ---------- */

t("each wedge gets its own tight bounding box (not the whole circle)", () => {
  const A = api();
  const circle = { id:1, type:"circle", x:100, y:100, w:200, h:200, rot:0, fill:"#eee", stroke:"#333", strokeW:2, dash:"solid", opacity:1 };
  A.state.shapes = [circle]; A.state.nextId = 2;
  const made = A.sliceCircleIntoPie(circle, 6, { round:0, gap:0 });
  a(new Set(made.map(m => `${m.x},${m.y},${m.w},${m.h}`)).size > 1, "wedge boxes all identical");
  a(!made.some(m => m.x===100 && m.y===100 && m.w===200 && m.h===200), "a wedge still spans the whole circle");
});

t("wedgeBounds is tight and includes the centre", () => {
  const { wedgeBounds } = api();
  const b = wedgeBounds(-Math.PI/2, -Math.PI/2 + Math.PI/3);
  a(b.w < 0.9 && b.h < 0.9, "bounds not tighter than the circle");
  a(b.x <= 0.5 && b.x+b.w >= 0.5 && b.y <= 0.5 && b.y+b.h >= 0.5, "centre not inside bounds");
});

t("spacing spreads the wedges apart", () => {
  const bbox = arr => { let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9; arr.forEach(m=>{x1=Math.min(x1,m.x);y1=Math.min(y1,m.y);x2=Math.max(x2,m.x+m.w);y2=Math.max(y2,m.y+m.h);}); return (x2-x1)*(y2-y1); };
  const mk = gap => { const A = api(); A.state.shapes=[{id:1,type:"circle",x:100,y:100,w:200,h:200,rot:0,fill:"#eee",stroke:"#333",strokeW:2}]; A.state.nextId=2; return A.sliceCircleIntoPie(A.state.shapes[0],6,{round:0,gap}); };
  a(bbox(mk(20)) > bbox(mk(0)), "spacing had no effect");
});

/* ---------- single-slice selection, corner tool, save routing ---------- */

t("clicking one slice selects just that slice, not the whole group", () => {
  const block = pro.match(/if \(shapeG\)\{[\s\S]*?else if \(!sel\.has\(id\)\)\{ sel\.clear\(\); members\.forEach\(mI => sel\.add\(mI\)\); \}/)[0];
  a(/sliceSolo = \(clicked\?\.sliceOf === "pie" \|\| clicked\?\.sliceOf === "grid"\) && !e\.altKey/.test(block), "no solo-slice branch");
  // Ctrl/Cmd+click now shares this branch (deep select inside any group), so the
  // literal changed from `sliceSolo ? [id]` — the behaviour under test didn't.
  a(/\(sliceSolo \|\| deep\) \? \[id\]/.test(block), "solo select doesn't pick the single id");
});

t("C on a slice rounds corners; Shift+C edits its anchors", () => {
  /* REVERSED DELIBERATELY. This used to assert that C on a slice opened the
     ANCHOR editor, because a slice is a path and paths had no corners to
     offer — so C quietly did Shift+C's job. That made one key mean two things
     depending on the type of shape under it, which is the fault this project
     removed from Ctrl+D. Paths have corners now: a slice's centre point is two
     straight radii meeting, so C rounds it. Dragging the slice's anchors is
     still there, on the key that has always meant anchors. */
  const ct = pro.match(/window\.cornerToolToggle = \(\) => \{[\s\S]*?\n\};/)[0];
  a(!/toggleAnchorEdit\(one\)/.test(ct), "C still hands a path to the anchor editor");
  a(/shapeHasCorners\(one\)/.test(ct), "C doesn't ask whether the path has corners");
  /* Matches the KEY, not the sentence. This assertion used to spell out
     "Shift+C to edit its anchors" and went red when the wording changed for a
     reason that had nothing to do with it — a source-text regex pinning prose
     as spec, which is the failure mode this project keeps rediscovering. What
     matters is that a refusal names the key that does work. */
  a(/Shift\+C/.test(ct),
    "a path with no corners doesn't point at the key that does edit anchors");

  const i = pro.indexOf("function toggleAnchorEdit(");
  a(i > 0, "toggleAnchorEdit not found");
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  const slice = { id:3, type:"path", sliceOf:"pie", subpaths:[{ closed:true, pts:[] }] };
  const scope = {
    pathEditId: null, pathSel: null, cornerToolOn: true, state: { shapes:[slice] },
    toEditablePath: () => { throw new Error("a path shouldn't be re-converted"); },
    pushHistory(){ this._history = true; }, renderAll(){}, toast(){}, window:{ toast(){} },
    document: { getElementById: () => ({ classList:{ add(){}, remove(){} } }) },
  };
  const run = new Function("scope", `with(scope){ ${pro.slice(i, j + 1)}\n return toggleAnchorEdit; }`)(scope);
  run(slice);
  a(scope.pathEditId === 3, "a slice doesn't enter anchor editing");
  a(!scope._history, "entering anchor editing on a path shouldn't push an undo step");
  run(slice);
  a(scope.pathEditId === null, "a second press doesn't leave anchor editing");
});

t("saving a full pie group reroutes to the editable Poster send (not a flat vector)", () => {
  const scg = pro.slice(pro.indexOf("async function saveCustomShapeGroup"), pro.indexOf("async function saveCustomShapeGroup") + 700);
  a(/every\(x=>x\.sliceOf==="pie"\)/.test(scg), "doesn't detect an all-pie selection");
  a(/return sendPieToPoster\(\)/.test(scg), "doesn't route to the editable send");
});

t("the pie panel has a spacing control", () => {
  a(/id="pieGap"/.test(pro) && /_pieGap/.test(pro), "no spacing slider");
});

/* ---------- per-corner style (sharp / rounded / inverted / chamfer) ---------- */

t("all-sharp corners produce the plain 3-anchor wedge", () => {
  const A = api();
  A.state.shapes = [{ id:1, type:"circle", x:100, y:100, w:200, h:200, rot:0, fill:"#eee", stroke:"#333", strokeW:2 }];
  A.state.nextId = 2;
  const made = A.sliceCircleIntoPie(A.state.shapes[0], 6, { round:0, gap:0, cornerStyle:"none", cornerR:0 });
  a(made[0].subpaths[0].pts.length === 3, "sharp wedge should have 3 anchors");
});

for (const style of ["round", "chamfer", "invert"]){
  t(`corner style "${style}" adds treated corners and is recorded per slice`, () => {
    const A = api();
    A.state.shapes = [{ id:1, type:"circle", x:100, y:100, w:200, h:200, rot:0, fill:"#eee", stroke:"#333", strokeW:2 }];
    A.state.nextId = 2;
    const made = A.sliceCircleIntoPie(A.state.shapes[0], 6, { round:0, gap:0, cornerStyle:style, cornerR:0.15 });
    a(made.every(m => Array.isArray(m.sliceCorners) && m.sliceCorners.length === 3), "sliceCorners not stored");
    a(made[0].sliceCorners[0].s === style, "corner style not recorded");
    a(made[0].subpaths[0].pts.length > 3, "treated wedge should have extra anchors");
    a(made.every(m => m.subpaths[0].closed), "styled wedge subpath not closed");
  });
}

t("the pie panel exposes corner style + softness controls", () => {
  a(/id="pieCornerStyle"/.test(pro), "no corner style select");
  a(/id="pieCornerR"/.test(pro), "no softness slider");
  for (const label of ["Sharp","Rounded","Inverted","Chamfer"])
    a(new RegExp(`"${label}"`).test(pro) || new RegExp(`>${label}<`).test(pro), `missing corner option ${label}`);
});

/* ---------- per-slice corner editor ---------- */

function cornerApi(){
  const src =
    between("function pieSliceSubpathStyled", "function pieSliceSubpath(a0") +
    grab(/function pieSliceSubpath\(a0, a1, round\)\{[\s\S]*?\n\}/) +
    grab(/function pieAngles\(count, fracs\)\{[\s\S]*?\n\}/) +
    grab(/function wedgeBounds\(a0, a1\)\{[\s\S]*?\n\}/) +
    between("function rebuildSliceSubpath", "function sliceCircleIntoPie");
  return new Function(src + "; return { rebuildSliceSubpath, setSliceCorner };")();
}

t("a slice rebuilds sharp from its stored angles", () => {
  const { rebuildSliceSubpath } = cornerApi();
  const slice = { sliceA0:0, sliceA1:Math.PI/3, sliceCorners:[{s:"none",r:0},{s:"none",r:0},{s:"none",r:0}], subpaths:[{closed:true,pts:[]}] };
  rebuildSliceSubpath(slice);
  a(slice.subpaths[0].pts.length === 3, "sharp rebuild should be 3 anchors");
});

t("each corner of a slice can be styled independently", () => {
  const { setSliceCorner } = cornerApi();
  const slice = { sliceA0:0, sliceA1:Math.PI/3, sliceCorners:[{s:"none",r:0},{s:"none",r:0},{s:"none",r:0}], subpaths:[{closed:true,pts:[]}] };
  setSliceCorner(slice, 0, "round", 0.2);
  setSliceCorner(slice, 1, "chamfer", 0.15);
  a(slice.sliceCorners[0].s === "round", "centre not set");
  a(slice.sliceCorners[1].s === "chamfer", "rim A not set");
  a(slice.sliceCorners[2].s === "none", "rim B changed unexpectedly");
  a(slice.subpaths[0].pts.length > 3, "styled subpath should have extra anchors");
});

t("a styled corner can be reset back to sharp", () => {
  const { setSliceCorner } = cornerApi();
  const slice = { sliceA0:0, sliceA1:Math.PI/3, sliceCorners:[{s:"round",r:0.2},{s:"none",r:0},{s:"none",r:0}], subpaths:[{closed:true,pts:[]}] };
  setSliceCorner(slice, 0, "none", 0);
  a(slice.sliceCorners[0].s === "none", "corner not reset");
  a(slice.subpaths[0].closed === true, "subpath invalid after reset");
});

t("the single-slice panel exposes a per-corner editor", () => {
  a(/data-slc-style/.test(pro) && /data-slc-r/.test(pro), "no per-slice corner controls");
  a(/s\.sliceOf==="pie" && s\.type==="path"/.test(pro), "editor not gated to a single slice");
});

t("inverted corner scoops concavely — genuinely different from rounded", () => {
  const geo = between("function pieSliceSubpathStyled", "function pieSliceSubpath(a0") +
              grab(/function pieSliceSubpath\(a0, a1, round\)\{[\s\S]*?\n\}/);
  const { pieSliceSubpathStyled } = new Function(geo + "; return { pieSliceSubpathStyled };")();
  const bez = (p0,c1,c2,p1,t)=>{const u=1-t;return{x:u*u*u*p0.x+3*u*u*t*c1.x+3*u*t*t*c2.x+t*t*t*p1.x,y:u*u*u*p0.y+3*u*u*t*c1.y+3*u*t*t*c2.y+t*t*t*p1.y};};
  const a0=-Math.PI/2, a1=-Math.PI/6, cen={x:0.5,y:0.5};
  const midDist = sp => { const A=sp.pts[0],B=sp.pts[1];
    const c1={x:A.x+(A.ho?.x||0),y:A.y+(A.ho?.y||0)}, c2={x:B.x+(B.hi?.x||0),y:B.y+(B.hi?.y||0)};
    const m=bez(A,c1,c2,B,0.5); return Math.hypot(m.x-cen.x,m.y-cen.y); };
  const dR = midDist(pieSliceSubpathStyled(a0,a1,[{s:"round",r:0.25},{s:"none",r:0},{s:"none",r:0}]));
  const dI = midDist(pieSliceSubpathStyled(a0,a1,[{s:"invert",r:0.25},{s:"none",r:0},{s:"none",r:0}]));
  a(dI > dR, "invert should bow farther from the tip than round");
  a(Math.abs(dI - dR) > 0.02, "invert and round are indistinguishable");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

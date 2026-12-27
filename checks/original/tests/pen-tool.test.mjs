/* Pen tool (P) — backlog 4.1.
 *
 * Drawing a path from nothing. The gesture cannot be tested here, so what this
 * file covers is the part that is pure arithmetic and would fail silently: the
 * conversion from the WORLD-space anchors you click to the shape-normalised
 * points a path stores. Get that wrong by a factor and the path still renders,
 * still exports, still edits — it is just not where you drew it.
 *
 * Every geometry test therefore measures the finished path back in WORLD space
 * with pL2W, the same function the anchor overlay uses to decide where to draw
 * the handles, and compares against the points that went in.
 *
 * What this CANNOT cover: whether the rubber band tracks the pointer, whether
 * the close target is big enough to hit, whether Alt reaches the page at all
 * (a window manager may eat Alt+drag — see backlog 1.6), and whether handing
 * over to anchor editing feels right. Those want a browser.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* The page's own functions, run against stub globals. The stubs are the
   smallest thing that lets penFinish complete: it is the only one of these
   that touches the document, and it touches all of it. */
const build = () => new Function(`
  let penMode = false, penPts = null, penHover = null;
  let dragCtx = null, pathEditId = null, pathSel = null, cornerToolOn = false;
  let sel = new Set(), selConn = null, handMode = false, knifeMode = false;
  let sbMode = false, pendingShape = null;
  let state = { shapes: [], conns: [], nextId: 1 };
  const view = { x:0, y:0, z:1 };
  const svg = { style: {} };
  const history = [], toasts = [];
  function pushHistory(){ history.push(JSON.parse(JSON.stringify(state))); }
  function toast(m){ toasts.push(m); }
  const window = { toast };
  const document = { getElementById: () => ({ classList: { add(){}, remove(){}, toggle(){} } }) };
  function renderAll(){} function renderOverlay(){} function renderFormat(){}
  function scheduleAutosave(){} function setHandMode(){} function setKnifeMode(){}
  function setShapeBuilderMode(){} function cancelShapeTool(){}
  const snap = v => Math.round(v);

  ${grab("makeShape")}
  ${grab("cubicAt")}
  ${grab("segCtrls")}
  ${grab("pL2W")}
  ${grab("pathLocalBBox")}
  ${grab("refitPathBox")}
  ${grab("cornersAt")}
  ${grab("cornerFocusSub")}
  ${grab("cornerFocusList")}
  ${grab("pathCornerSub")}
  ${grab("cornerTangents")}
  ${grab("pathCornerOK")}
  ${grab("pathFillet")}
  ${grab("segCtrls")} ${grab("cornerSeg")} ${grab("cornerSegAt")}
  ${grab("cornerSegLen")} ${grab("cornerSegParamAt")} ${grab("cornerSegTangent")}
  ${grab("cornerJoinCubic")} ${grab("pathCornerCut")}
  ${grab("cornerSubSeg")} ${grab("cornerSplitAt")}
  const CORNER_SAMPLES = 48;
  ${grab("pathD")}
  ${grab("constrainToAxis")}
  ${grab("setPenMode")}
  ${grab("penHitRadius")}
  ${grab("penHitAnchor")}
  ${grab("penHandleDrag")}
  ${grab("penPathD")}
  ${grab("penUndoLast")}
  ${grab("penFinish")}
  ${grab("selFrameVisible")}

  return {
    penHitAnchor, penHandleDrag, penPathD, penFinish, penUndoLast,
    penHitRadius, selFrameVisible, setPenMode, pL2W, pathD, constrainToAxis,
    arm(pts){ penMode = true; penPts = pts; },
    pts(){ return penPts; },
    mode(){ return penMode; },
    shapes(){ return state.shapes; },
    editing(){ return pathEditId; },
    picked(){ return [...sel]; },
    history(){ return history; },
    toasts(){ return toasts; },
    zoom(z){ view.z = z; },
  };
`)();

const anchor = (x, y, extra) => ({ x, y, hi:null, ho:null, ...extra });

/* Where the finished path's anchors ACTUALLY are, on the canvas. */
const worldPts = (ctx, s) =>
  s.subpaths[0].pts.map(q => ctx.pL2W(s, q.x, q.y));

const near = (got, want, tol, what) => {
  const d = Math.hypot(got.x - want.x, got.y - want.y);
  a(d <= tol, `${what}: expected ${want.x},${want.y} but got ${got.x.toFixed(2)},${got.y.toFixed(2)} (${d.toFixed(3)}px out)`);
};

/* ---------- the anchors land where they were clicked ---------- */

t("three clicks become a three-anchor open path, on the points clicked", () => {
  const ctx = build();
  const clicked = [{x:100,y:100},{x:260,y:180},{x:180,y:300}];
  ctx.arm(clicked.map(c => anchor(c.x, c.y)));
  const s = ctx.penFinish(false);
  a(s, "penFinish returned nothing");
  a(s.type === "path", `type is ${s.type}`);
  a(s.subpaths.length === 1, `expected one subpath, got ${s.subpaths.length}`);
  a(s.subpaths[0].closed === false, "an unclosed path came back closed");
  const got = worldPts(ctx, s);
  a(got.length === 3, `expected 3 anchors, got ${got.length}`);
  got.forEach((g, i) => near(g, clicked[i], 0.01, `anchor ${i}`));
});

t("clicking the first anchor closes it", () => {
  const ctx = build();
  ctx.arm([anchor(0,0), anchor(120,0), anchor(120,90)]);
  const s = ctx.penFinish(true);
  a(s.subpaths[0].closed === true, "close was asked for and not honoured");
});

t("one anchor is a stray click, not a path", () => {
  const ctx = build();
  ctx.arm([anchor(50,50)]);
  const s = ctx.penFinish(false);
  a(s === null, "a single click produced a shape");
  a(ctx.shapes().length === 0, `${ctx.shapes().length} shapes left in the document`);
  a(ctx.history().length === 0, "an undo step was pushed for a path that was never made");
});

t("a curve handle survives the normalisation, in world terms", () => {
  const ctx = build();
  // second anchor pulled into a curve: handle 40px right, 30px down
  const pts = [anchor(100,200), anchor(300,200, { ho:{x:40,y:30}, hi:{x:-40,y:-30}, sm:true }), anchor(400,400)];
  ctx.arm(pts);
  const s = ctx.penFinish(false);
  const q = s.subpaths[0].pts[1];
  a(q.ho && q.hi, "the handles were dropped");
  /* Handle offsets are stored normalised to the box, so scaling by w and h
     gives them in the box's OWN frame — which is world space only while `rot`
     is zero. `refitPathBox` can now hand back an oriented frame (this path
     comes back at 31.0 degrees), so the rotation has to be undone to read the
     handle in the world terms this test is named for. Checked independently:
     the anchors themselves land where they were drawn, to 8e-13px. */
  const worldOff = h => {
    const r = (s.rot || 0) * Math.PI/180, x = h.x * s.w, y = h.y * s.h;
    return { x: x*Math.cos(r) - y*Math.sin(r), y: x*Math.sin(r) + y*Math.cos(r) };
  };
  near(worldOff(q.ho), { x: 40, y: 30 }, 0.01, "outgoing handle");
  near(worldOff(q.hi), { x: -40, y: -30 }, 0.01, "incoming handle");
  a(q.sm === true, "the smooth flag was lost");
});

t("the finished box hugs the curve, not the handles that made it", () => {
  /* The box is built from anchors AND handles, because a cubic bulges past its
     anchors — but a handle sticks out further than the curve it produces, so
     the box that comes out of that step is too big. refitPathBox samples the
     curves and tightens it. Without that call the frame sits visibly off the
     artwork from the moment the path is drawn. */
  const ctx = build();
  ctx.arm([
    anchor(0, 0, { ho:{ x:0, y:200 } }),
    anchor(200, 0, { hi:{ x:0, y:200 } }),
  ]);
  const s = ctx.penFinish(false);
  // a symmetric cubic with both handles 200 down reaches 3/4 of that: 150
  a(Math.abs(s.h - 150) < 1.5, `box height is ${s.h.toFixed(2)}, expected about 150 (the curve), not 200 (the handles)`);
  a(Math.abs(s.w - 200) < 0.5, `box width is ${s.w.toFixed(2)}, expected 200`);
  // and it still didn't move: the anchors are where they were clicked
  const got = worldPts(ctx, s);
  near(got[0], { x:0, y:0 }, 0.02, "start anchor after the refit");
  near(got[1], { x:200, y:0 }, 0.02, "end anchor after the refit");
});

t("a dead-straight horizontal line does not divide by its own zero height", () => {
  const ctx = build();
  ctx.arm([anchor(40, 90), anchor(340, 90)]);
  const s = ctx.penFinish(false);
  a(s, "a straight line produced nothing");
  for (const q of s.subpaths[0].pts)
    a(Number.isFinite(q.x) && Number.isFinite(q.y), `NaN in the path: ${q.x},${q.y}`);
  a(Number.isFinite(s.h) && s.h > 0, `box height is ${s.h}`);
  const got = worldPts(ctx, s);
  near(got[0], { x:40, y:90 }, 0.01, "line start");
  near(got[1], { x:340, y:90 }, 0.01, "line end");
});

t("a dead-straight VERTICAL line is the same case on the other axis", () => {
  const ctx = build();
  ctx.arm([anchor(75, 20), anchor(75, 260)]);
  const s = ctx.penFinish(false);
  for (const q of s.subpaths[0].pts)
    a(Number.isFinite(q.x) && Number.isFinite(q.y), `NaN in the path: ${q.x},${q.y}`);
  const got = worldPts(ctx, s);
  near(got[0], { x:75, y:20 }, 0.01, "line start");
  near(got[1], { x:75, y:260 }, 0.01, "line end");
});

/* ---------- what the rest of Pro receives ---------- */

t("the result is stroke-only, or an open path would be invisible", () => {
  const ctx = build();
  ctx.arm([anchor(0,0), anchor(100,100)]);
  const s = ctx.penFinish(false);
  a(s.fill === "none", `fill is ${s.fill} — a white fill hides an open path completely`);
  a(s.stroke && s.stroke !== "none", `stroke is ${s.stroke}`);
  a(s.strokeW > 0, `strokeW is ${s.strokeW}`);
});

t("pathD renders the pen's output — it is a real path to the rest of Pro", () => {
  const ctx = build();
  ctx.arm([
    anchor(0, 0),
    anchor(100, 0, { ho:{x:30,y:0}, hi:{x:-30,y:0}, sm:true }),
    anchor(150, 80),
  ]);
  const s = ctx.penFinish(false);
  const d = ctx.pathD(s);
  a(/^M/.test(d), `pathD gave "${d.slice(0,20)}…"`);
  a(/C /.test(d), "the curved segment came out straight");
  a(!/NaN/.test(d), `NaN in the rendered d: ${d}`);
  a(!/Z/.test(d), "an open path was closed by the renderer");
});

t("the whole path is one undo step, taken before anything is touched", () => {
  const ctx = build();
  ctx.arm([anchor(0,0), anchor(50,50), anchor(90,10)]);
  ctx.penFinish(false);
  const h = ctx.history();
  a(h.length === 1, `${h.length} undo steps for one path`);
  a(h[0].shapes.length === 0, "the snapshot already contains the new path — undo would not remove it");
});

t("finishing hands over to anchor editing and leaves the mode", () => {
  const ctx = build();
  ctx.arm([anchor(0,0), anchor(80,40)]);
  const s = ctx.penFinish(false);
  a(ctx.editing() === s.id, `anchor editing is on ${ctx.editing()}, not the new path ${s.id}`);
  a(ctx.picked().length === 1 && ctx.picked()[0] === s.id, "the new path isn't selected");
  a(ctx.mode() === false, "pen mode is still armed — the anchors it just handed over would not be draggable");
  a(ctx.pts() === null, "the anchor list wasn't cleared, so the next path would continue this one");
});

/* ---------- the two click targets ---------- */

t("only the first and last anchors are click targets", () => {
  const ctx = build();
  const pts = [anchor(0,0), anchor(100,0), anchor(200,0), anchor(300,0)];
  a(ctx.penHitAnchor(pts, 2, 2, 8) === 0, "the first anchor isn't a target");
  a(ctx.penHitAnchor(pts, 299, 1, 8) === 3, "the last anchor isn't a target");
  a(ctx.penHitAnchor(pts, 100, 0, 8) === -1, "a middle anchor is a target, and there is nothing sensible for it to do");
  a(ctx.penHitAnchor(pts, 150, 0, 8) === -1, "empty space is a target");
});

t("a single anchor is not a target, so the first click can't finish the path", () => {
  const ctx = build();
  a(ctx.penHitAnchor([anchor(0,0)], 0, 0, 8) === -1, "clicking the only anchor would end the path at once");
  a(ctx.penHitAnchor(null, 0, 0, 8) === -1, "an empty pen hit something");
});

t("the close target is screen-constant, not world-constant", () => {
  const ctx = build();
  const at1 = ctx.penHitRadius();
  ctx.zoom(4);
  const at4 = ctx.penHitRadius();
  a(Math.abs(at4 * 4 - at1) < 1e-9,
    `radius went ${at1} -> ${at4} at 4x zoom; it should shrink in world terms so it stays the same size on screen`);
});

/* ---------- Alt breaks the handle being pulled ---------- */

t("a plain drag gives a symmetric pair", () => {
  const ctx = build();
  const p = anchor(100, 100);
  ctx.penHandleDrag(p, 100, 100, 160, 130, false);
  a(p.ho.x === 60 && p.ho.y === 30, `outgoing handle is ${p.ho.x},${p.ho.y}`);
  a(p.hi.x === -60 && p.hi.y === -30, `incoming handle is ${p.hi.x},${p.hi.y} — not the mirror`);
  a(p.sm === true, "the anchor isn't marked smooth");
});

t("Alt breaks it: the segment arriving stays straight", () => {
  const ctx = build();
  const p = anchor(100, 100);
  ctx.penHandleDrag(p, 100, 100, 160, 130, true);
  a(p.ho.x === 60 && p.ho.y === 30, "the outgoing handle should still follow the pointer");
  a(p.hi === null, `the incoming handle is ${JSON.stringify(p.hi)} — Alt didn't break the pair`);
  a(p.sm === false, "the anchor is still marked smooth");
});

t("letting Alt go restores the pair — it is a live state, not a latch", () => {
  const ctx = build();
  const p = anchor(0, 0);
  ctx.penHandleDrag(p, 0, 0, 50, 0, true);
  a(p.hi === null, "Alt didn't break it in the first place");
  ctx.penHandleDrag(p, 0, 0, 50, 0, false);
  a(p.hi && p.hi.x === -50 && p.hi.y === 0,
    `after releasing Alt the incoming handle is ${JSON.stringify(p.hi)} — pressing it by accident would be unrecoverable`);
});

/* ---------- the preview draws what the path will be ---------- */

t("the preview uses a line where there are no handles and a cubic where there are", () => {
  const ctx = build();
  const straight = ctx.penPathD([anchor(0,0), anchor(100,0)], false, null);
  a(/L100\.00,0\.00/.test(straight), `straight run came out as "${straight}"`);
  a(!/C /.test(straight), "a segment with no handles was drawn as a curve");

  const curved = ctx.penPathD([anchor(0,0,{ho:{x:40,y:0}}), anchor(100,0)], false, null);
  a(/C /.test(curved), `a handled segment came out as "${curved}"`);
  a(/40\.00,0\.00/.test(curved), "the control point isn't the handle that was dragged");
});

t("the rubber band is one extra segment, and closing drops it", () => {
  const ctx = build();
  const pts = [anchor(0,0), anchor(100,0)];
  const open = ctx.penPathD(pts, false, { x:100, y:100 });
  a((open.match(/L/g) || []).length === 2, `expected two line segments with the band, got "${open}"`);
  a(/L100\.00,100\.00/.test(open), "the band doesn't reach the pointer");

  const closed = ctx.penPathD(pts, true, { x:100, y:100 });
  a(!/L100\.00,100\.00/.test(closed), "the pointer is still in the path after closing");
  a(/Z$/.test(closed), `a closed path didn't close: "${closed}"`);
});

t("the preview closes back to the start, not just to the last anchor", () => {
  const ctx = build();
  const d = ctx.penPathD([anchor(0,0), anchor(100,0), anchor(100,100)], true, null);
  // three segments for three anchors when closed, two when open
  a((d.match(/L/g) || []).length === 3, `a closed triangle should have three sides, got "${d}"`);
});

/* ---------- Backspace steps back ---------- */

t("Backspace drops the last anchor, and empties out to null", () => {
  const ctx = build();
  ctx.arm([anchor(0,0), anchor(10,10)]);
  a(ctx.penUndoLast() === true, "it refused to step back");
  a(ctx.pts().length === 1, `${ctx.pts().length} anchors left`);
  ctx.penUndoLast();
  a(ctx.pts() === null, "an empty anchor list should read as idle, not as a path with no points");
  a(ctx.penUndoLast() === false, "stepping back past the start reported success");
});

/* ---------- the selection frame ---------- */

t("a lone line or path draws no frame; everything else still does", () => {
  const ctx = build();
  a(ctx.selFrameVisible({ type:"path" }, 1) === false, "a lone path still gets a rectangle over its artwork");
  a(ctx.selFrameVisible({ type:"line" }, 1) === false, "a lone line still gets a rectangle over it");
  a(ctx.selFrameVisible({ type:"rect" }, 1) === true, "a rectangle lost its selection frame");
  a(ctx.selFrameVisible({ type:"ellipse" }, 1) === true, "an ellipse lost its selection frame");
});

t("in a multi-selection the frame comes back — it is the only sign a shape is picked", () => {
  const ctx = build();
  a(ctx.selFrameVisible({ type:"path" }, 3) === true,
    "a path in a group selection has nothing left to show it is selected");
  a(ctx.selFrameVisible({ type:"line" }, 2) === true, "same for a line");
});

t("a locked path keeps its frame, because it draws no handles either", () => {
  const ctx = build();
  a(ctx.selFrameVisible({ type:"path", locked:true }, 1) === true,
    "a locked path would show nothing at all");
});

/* ---------- wiring that a browser would otherwise have to find ---------- */

t("the pen is wired to a key, a button and the overlay", () => {
  a(/e\.key\.toLowerCase\(\)==="p"\)\{ setPenMode\(!penMode\)/.test(pro), "P doesn't arm the pen");
  a(/id="penBtn"/.test(pro), "there is no toolbar button");
  a(/\$\("#penBtn"\)\.onclick = \(\) => setPenMode\(!penMode\)/.test(pro), "the toolbar button isn't wired");
  a(/if \(penMode\) m \+= penOverlay\(\);/.test(pro), "the preview is never drawn");
  a(/dragCtx = \{ kind:"pen"/.test(pro), "pointerdown never starts a pen drag");
  a(/if \(d\.kind === "pen"\)\{/.test(pro), "pointermove never shapes the handle");
});

t("the chrome stands down for the pen the same way it does for the shape builder", () => {
  /* Each of these matches the penMode gate ITSELF rather than the whole
     condition it sits in. The eraser now stands the same chrome down for the
     same reason, so all three conditions have grown a clause — and a test
     pinned to their exact text reports that as the pen breaking. Same lesson
     shape-builder.test.mjs already carries, learned again. */
  a(/for \(const id of \(\([^)]*penMode[^)]*\) \? \[\] : sel\)\)\{/.test(pro), "selection boxes draw over the path being drawn");
  a(/if \(sel\.size > 1 && [^)]*!penMode[^)]*\)\{/.test(pro), "the group box draws over the path being drawn");
  a(/hs\.id !== pathEditId &&[^)]*!penMode/.test(pro), "hover ports draw over the path being drawn");
});

t("Backspace is claimed before the delete branch", () => {
  /* If the order were the other way round, an undo gesture mid-path would
     delete whatever happened to be selected when the tool was armed. */
  const mine = pro.indexOf('else if (penMode && penPts && penPts.length && (e.key==="Delete"');
  const del  = pro.indexOf('else if (e.key==="Delete" || e.key==="Backspace"){ deleteSel();');
  a(mine > 0, "the pen never claims Backspace");
  a(del > 0, "the delete branch is gone");
  a(mine < del, "delete-the-selection runs first, so Backspace mid-path destroys the old selection");
});

t("Esc keeps the path rather than throwing it away", () => {
  const esc = pro.slice(pro.indexOf('else if (e.key==="Escape"){'), pro.indexOf('else if (e.key==="Escape"){') + 600);
  a(/if \(penPts && penPts\.length\)\{ penFinish\(false\); return; \}/.test(esc),
    "Esc discards a half-drawn path — ten placed anchors are not recoverable by anything");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

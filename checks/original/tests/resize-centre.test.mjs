/* 1.6a — Alt anchors a resize at the CENTRE instead of the opposite edge.
 *
 * Alt was silently ignored on every resize and group-scale handle, which is
 * what made "Alt+drag on a handle" read as a bug rather than as a gesture that
 * simply had no meaning yet. This gives it the meaning it carries on a handle
 * in every other vector editor, and it is the same `fromCentre` concept 4c.2
 * built for `drawNew`, with the fixed anchor moved from the opposite corner to
 * the box centre.
 *
 * Both handlers are RUN, not read: the resize branch carries three documented
 * past faults (a world-space delta on a rotated shape, a re-snapped anchor
 * edge, and two edges quantising differently), so asserting on source text
 * here would be worth nothing.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const near = (x, y, eps = 1e-6) => Math.abs(x - y) <= eps;

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");

function branch(head, contains){
  let from = 0;
  for (;;){
    const i = pro.indexOf(head, from);
    if (i < 0) throw new Error("branch not found: " + head);
    let advanced = false;
    for (let j = i + head.length; j < pro.length; j++){
      if (pro[j] !== "}") continue;
      const src = pro.slice(i, j + 1);
      try { new Function("d", "e", "w", src); } catch (err){ continue; }
      if (src.includes(contains)) return src;
      from = i + 1; advanced = true; break;
    }
    if (!advanced) throw new Error("branch not found with marker: " + contains);
  }
}

function grab(name){
  const i = pro.indexOf("\nfunction " + name + "(");
  if (i < 0) throw new Error("function not found in page: " + name);
  for (let j = i + 1; j < pro.length; j++){
    if (pro[j] !== "}") continue;
    const src = pro.slice(i + 1, j + 1);
    try { new Function(src + "; return " + name + ";"); return src; } catch (e){}
  }
  throw new Error("could not close function: " + name);
}

const RESIZE = branch('if (d.kind === "resize"){', "the shape's own frame");
const GSCALE = branch('if (d.kind === "gscale"){', "Uniform scale");

const snapGrid = v => Math.round(v / 10) * 10;

/* Drive the real resize branch. The shape starts at 100,100 sized 200x100, so
   its centre is 200,150 and nothing is symmetric by accident. */
/* `ran` is not decoration. The first version of this harness left `kind` off
   the drag context, so the branch never fired, the shape was never touched —
   and the centre-stays-put test PASSED, because an untouched shape has an
   unmoved centre. A fixture that can pass without running the code is worse
   than no fixture. */
function resize(dir, dx, dy, o){
  o = o || {};
  const s = { x:100, y:100, w:200, h:100, rot: o.rot || 0 };
  const d = { kind:"resize", s, dir, ox:s.x, oy:s.y, ow:s.w, oh:s.h, wx:0, wy:0 };
  let ran = false;
  const fn = new Function("d", "e", "w", "snap", "state", "scheduleRender", "centreAnchorOn", RESIZE);
  fn(d, { altKey:!!o.alt, shiftKey:!!o.shift }, { x:dx, y:dy }, snapGrid,
     { lockWH:false }, () => { ran = true; }, () => !!o.sticky);
  a(ran, "the resize branch never ran — the fixture is wrong, not the code");
  return s;
}

function gscale(dir, dx, dy, alt, sticky){
  // Two shapes spanning 100,100 -> 300,200: centre 200,150, opposite corner
  // depends on `dir`.
  const A = { x:100, y:100, w:60, h:40 }, B = { x:240, y:160, w:60, h:40 };
  const gx1 = 100, gy1 = 100, gx2 = 300, gy2 = 200;
  const ax = dir.includes("w") ? gx2 : gx1, ay = dir.includes("n") ? gy2 : gy1;
  const snap = [A, B].map(s => ({ s, x:s.x, y:s.y, w:s.w, h:s.h }));
  const d = { kind:"gscale", snap, dir, ax, ay, cx:(gx1+gx2)/2, cy:(gy1+gy2)/2,
              startW:gx2-gx1, startH:gy2-gy1, wx:0, wy:0 };
  let ran = false;
  const fn = new Function("d", "e", "w", "scheduleRender", "centreAnchorOn", GSCALE);
  fn(d, { altKey: !!alt }, { x:dx, y:dy }, () => { ran = true; }, () => !!sticky);
  a(ran, "the gscale branch never ran — the fixture is wrong, not the code");
  const x1 = Math.min(A.x, B.x), y1 = Math.min(A.y, B.y);
  const x2 = Math.max(A.x + A.w, B.x + B.w), y2 = Math.max(A.y + A.h, B.y + B.h);
  return { A, B, box:{ x:x1, y:y1, w:x2-x1, h:y2-y1, cx:(x1+x2)/2, cy:(y1+y2)/2 } };
}

/* ---- the resize handle ---- */

t("without Alt the opposite edge is still the anchor", () => {
  const s = resize("e", 60, 0);
  a(s.x === 100, `the west edge moved to ${s.x}`);
  a(s.w === 260, `expected 260 wide, got ${s.w}`);
  const n = resize("n", 0, 30);
  a(n.y + n.h === 200, `the south edge moved to ${n.y + n.h}`);
});

t("Alt grows the shape both ways at once", () => {
  const s = resize("e", 60, 0, { alt:true });
  a(s.w === 320, `expected 200 + 2x60, got ${s.w}`);
  a(s.x === 40 && s.x + s.w === 360, `box is ${s.x}..${s.x + s.w}, not mirrored about 200`);
});

t("Alt keeps the centre exactly where it was, from every handle", () => {
  for (const dir of ["e","w","n","s","ne","nw","se","sw"])
    for (const [dx, dy] of [[70,40],[-70,40],[70,-40],[-30,-30],[0,50],[50,0]]){
      const s = resize(dir, dx, dy, { alt:true });
      a(near(s.x + s.w/2, 200) && near(s.y + s.h/2, 150),
        `${dir} ${dx},${dy}: centre landed at ${s.x + s.w/2},${s.y + s.h/2}`);
    }
});

t("a handle only moves the axis it belongs to", () => {
  const e = resize("e", 60, 90, { alt:true });
  a(e.y === 100 && e.h === 100, `the east handle changed height to ${e.h} at y ${e.y}`);
  const n = resize("n", 90, 40, { alt:true });
  a(n.x === 100 && n.w === 200, `the north handle changed width to ${n.w} at x ${n.x}`);
});

t("Shift+Alt is proportional AND centred, not one or the other", () => {
  const s = resize("se", 100, 10, { alt:true, shift:true });
  a(near(s.x + s.w/2, 200) && near(s.y + s.h/2, 150), "not centred");
  a(near(s.w / s.h, 2, 1e-9), `aspect became ${s.w / s.h}, not the original 2`);
  a(s.w > 200, "the shape did not grow");
});

t("Alt cannot collapse the shape when the edge crosses the centre", () => {
  // The one case the floor exists for: dragging the east edge exactly onto the
  // centre gives a half-extent of zero. A -400 drag does NOT test this — it
  // mirrors to a large box and never approaches the floor at all.
  for (const dir of ["e","w","n","s"])
    for (const d of [-100, -101, -99, -150]){
      const s = resize(dir, d, d, { alt:true });
      a(s.w >= 12 && s.h >= 12, `${dir} ${d}: collapsed to ${s.w}x${s.h}`);
      a(near(s.x + s.w/2, 200) && near(s.y + s.h/2, 150), `${dir} ${d}: the floor moved the centre`);
    }
});

t("Alt leaves the axis a handle does not own exactly as it was", () => {
  /* This is what the per-axis guards are for. Measured as a DIFFERENCE against
     the same drag without Alt, not against a literal: an 8px-wide shape is
     already widened to 12 by the unconditional floor further down, and that is
     pre-existing behaviour this change is not responsible for and must not
     quietly alter. Logged separately as 1.6b. */
  const run = (w0, alt) => {
    const s = { x:100, y:100, w:w0, h:100, rot:0 };
    const d = { kind:"resize", s, dir:"s", ox:s.x, oy:s.y, ow:s.w, oh:s.h, wx:0, wy:0 };
    let ran = false;
    new Function("d","e","w","snap","state","scheduleRender","centreAnchorOn", RESIZE)(
      d, { altKey:alt, shiftKey:false }, { x:0, y:40 }, snapGrid, { lockWH:false }, () => { ran = true; }, () => false);
    a(ran, "the resize branch never ran");
    return s;
  };
  for (const w0 of [8, 40, 200]){
    const on = run(w0, true), off = run(w0, false);
    a(on.w === off.w && on.x === off.x,
      `w=${w0}: Alt changed the horizontal axis on a vertical drag — ${on.x},${on.w} vs ${off.x},${off.w}`);
  }
});

t("Alt cannot invert the shape", () => {
  for (const dir of ["e","w","n","s","se","nw"]){
    const s = resize(dir, -400, -400, { alt:true });
    a(s.w >= 12 && s.h >= 12, `${dir}: collapsed to ${s.w}x${s.h}`);
    a(near(s.x + s.w/2, 200) && near(s.y + s.h/2, 150), `${dir}: the floor moved the centre`);
  }
});

t("a rotated shape still resizes about its own centre", () => {
  // The delta is rotated into the shape's frame before it is used; a centred
  // resize must not undo that, and the box turns about its centre so the
  // rotation correction should have nothing left to correct.
  const s = resize("e", 60, 0, { alt:true, rot:30 });
  a(near(s.x + s.w/2, 200, 1e-9) && near(s.y + s.h/2, 150, 1e-9),
    `centre drifted to ${s.x + s.w/2},${s.y + s.h/2} on a turned shape`);
  a(s.w > 200, "a turned shape did not grow at all");
});

/* ---- the group scale handle ---- */

t("without Alt the group still scales from the opposite corner", () => {
  const { box } = gscale("se", 100, 0, false);
  a(box.x === 100 && box.y === 100, `the anchored corner moved to ${box.x},${box.y}`);
  a(box.w > 200, "the group did not grow");
});

t("Alt scales the group about its centre", () => {
  const { box } = gscale("se", 50, 0, true);
  a(Math.abs(box.cx - 200) <= 1 && Math.abs(box.cy - 150) <= 1,
    `centre landed at ${box.cx},${box.cy}`);
  a(box.x < 100 && box.x + box.w > 300, "the group grew on one side only");
});

t("a centred group scale tracks the pointer instead of lagging behind it", () => {
  // Centre-anchored, the far corner moves out too, so the box grows by TWICE
  // the travel. Without that doubling the dragged corner falls behind the
  // pointer — the bug this factor exists to prevent.
  const { box } = gscale("se", 50, 0, true);
  a(near(box.w, 300, 1), `expected 200 + 2x50 = 300 wide, got ${box.w}`);
  const plain = gscale("se", 50, 0, false).box;
  a(near(plain.w, 250, 1), `the un-Alted scale changed too: ${plain.w}`);
});

t("Alt works from every corner of the group box", () => {
  for (const dir of ["se","sw","ne","nw"]){
    const sx = dir.includes("w") ? -40 : 40, sy = dir.includes("n") ? -40 : 40;
    const { box } = gscale(dir, sx, sy, true);
    a(Math.abs(box.cx - 200) <= 1 && Math.abs(box.cy - 150) <= 1,
      `${dir}: centre landed at ${box.cx},${box.cy}`);
    a(box.w > 200, `${dir}: dragging outward shrank the group to ${box.w}`);
  }
});

t("the group's shapes keep their arrangement under a centred scale", () => {
  const { A, B } = gscale("se", 50, 0, true);
  a(A.w === 90 && B.w === 90, `members scaled to ${A.w} and ${B.w}, not 60 x 1.5`);
  a(B.x - A.x === 210, `the gap between members became ${B.x - A.x}, not 140 x 1.5`);
});

/* ---- the sticky centre anchor: click the mark, then drag any corner ---- */

t("the sticky mark anchors a resize at the centre with no modifier held", () => {
  for (const dir of ["e","w","n","s","ne","nw","se","sw"]){
    const s = resize(dir, 70, 40, { sticky:true });
    a(near(s.x + s.w/2, 200) && near(s.y + s.h/2, 150),
      `${dir}: centre landed at ${s.x + s.w/2},${s.y + s.h/2}`);
  }
  // And with it off, the opposite edge is still the anchor.
  a(resize("e", 60, 0, {}).x === 100, "a plain drag was centred anyway");
});

t("the mark and Alt agree, and neither cancels the other", () => {
  const stick = resize("se", 80, 30, { sticky:true });
  const alt   = resize("se", 80, 30, { alt:true });
  const both  = resize("se", 80, 30, { sticky:true, alt:true });
  for (const k of ["x","y","w","h"]){
    a(stick[k] === alt[k], `${k}: the mark gave ${stick[k]}, Alt gave ${alt[k]}`);
    a(both[k] === alt[k], `${k}: holding Alt on top of the mark changed the result`);
  }
});

t("the sticky anchor is keyed to the selection it was set on", () => {
  /* A sticky mode that follows you silently to the next shape is a mode you
     forget you are in. This one simply stops applying when the selection
     changes — no reset call to forget, and the mark shows its state either
     way. */
  const m = pro.match(/const centreAnchorOn = \(\) =>[^;]*;/);
  a(m, "centreAnchorOn not found");
  a(/centreAnchorKey === selKey\(\)/.test(m[0]),
    `the anchor is a bare boolean and would leak onto the next shape: ${m[0]}`);
  a(/sel\.size > 0/.test(m[0]), "it stays on with nothing selected");
  a(/const selKey = \(\) => \[\.\.\.sel\]\.sort/.test(pro), "there is no selection key");
});

t("the mark is drawn, toggles, and shows which state it is in", () => {
  a(/data-ctr="1"/.test(pro), "there is no centre mark to click");
  a(/centreAnchorKey = centreAnchorOn\(\) \? null : k;/.test(pro), "the mark does not toggle");
  a(/fill="\$\{on\?"#F0308A":"#fff"\}"/.test(pro), "the mark looks the same either way");
  a(/if \(sel\.size && !dragCtx\)\{/.test(pro),
    "the mark shows during a drag, where it would sit under the pointer");
  // Checked before the armed-tool branch, or arming a shape and clicking the
  // mark would draw on top of it instead of switching the anchor.
  a(pro.indexOf('t.dataset.ctr') < pro.indexOf("  if (pendingShape){\n    pushHistory();"),
    "the centre mark is checked after the armed-tool branch");
});

t("the sticky mark centres a GROUP scale too, with no modifier held", () => {
  // The harness passed `false` for this until a sabotage walked through it:
  // a stub that always answers one way tests only that one way.
  const { box } = gscale("se", 50, 0, false, true);
  a(Math.abs(box.cx - 200) <= 1 && Math.abs(box.cy - 150) <= 1,
    `centre landed at ${box.cx},${box.cy}`);
  a(near(box.w, 300, 1), `expected the doubled growth, got ${box.w}`);
  const plain = gscale("se", 50, 0, false, false).box;
  a(plain.x === 100 && plain.y === 100, "the un-marked scale was centred anyway");
});

t("the group drag records the centre it will need", () => {
  // The harness builds its own drag context, so the behavioural tests above
  // cannot see whether pointerdown actually stores the box centre.
  const m = pro.match(/dragCtx = \{ kind:"gscale",[^;]*;/);
  a(m, "the gscale drag context could not be found");
  a(/cx:\(gx1\+gx2\)\/2, cy:\(gy1\+gy2\)\/2/.test(m[0]),
    `the centre is not recorded at pointerdown: ${m[0]}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);

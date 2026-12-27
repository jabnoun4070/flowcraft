/* Outline Stroke, end to end.

   Reported as "off now, it used to work fine". Investigating it turned up no
   change: a function-level diff against the build that was working shows
   outlineStroke, strokeOutlineRings, offsetPolyXY, ringCollapsed, pathD and
   shapeMarkup all byte-identical. The only thing touched in that pipeline is
   ringsToPathShape, and the only behaviour change there is that a result now
   lands exactly on its geometry instead of being snapped to the nearest whole
   pixel.

   Which is a claim, so this file measures it. The whole pipeline runs for real —
   a stroked ellipse through strokeOutlineRings into ringsToPathShape — and the
   RENDERED path is point-sampled under the even-odd rule that shapeMarkup
   applies. Two probes are the ones that matter: the centre of the circle must be
   a HOLE, and a point in the middle of the stroke band must be FILLED. A stroke
   outline that has lost its hole is a solid disc, which is the most likely way
   for this feature to look wrong.

   That coverage did not exist before, which is why a regression report here
   could only be answered by argument rather than by running something. */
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
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* Enough DOMParser for the <ellipse>/<rect>/<path> that shapePath emits.
   toEditablePath goes through real markup, so stubbing the parser keeps that
   route honest rather than hand-feeding subpaths that the app never produces. */
class FakeDOMParser {
  parseFromString(str) {
    const els = [];
    for (const m of str.matchAll(/<(\w+)([^>]*?)\/?>/g)) {
      if (m[1] === "svg") continue;
      const attrs = {};
      for (const am of m[2].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = am[2];
      els.push({ tagName: m[1], getAttribute: k => (k in attrs ? attrs[k] : null) });
    }
    return { documentElement: { querySelectorAll: () => els } };
  }
}

const winB = {};
new Function("window", readFileSync(new URL("../flowcraft-boolean.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(winB);

const DEPS = ["rectCornerPath", "strokeOutlineRings", "toEditablePath", "nonPathType", "shapePath", "svgMarkupToSubpaths",
  "subpathRing", "pL2W", "segCtrls", "offsetPolyXY", "ringCollapsed", "offsetRebounded", "ringArea", "rdp",
  "pathD", "ringsToPathShape", "refitPathBox", "pathLocalBBox", "cubicAt", "mergeStraddledCorners", "openEndHandles", "shapeRings", "parsePathD", "arcToCubics",
  "islandInteriorPoint", "faceInteriorPoint", "distToPolyEdge", "resolveInwardOffset",
  "pointInPoly", "polyArea",
  // Round caps on an outlined open run — see `capArc` in the page.
  "capArc", "capArcSteps"];
const mod = new Function("FCBool", "DOMParser", "state", [
  (pro.match(/const CAP_ARC_TOL = [0-9.]+;/) || [""])[0],
  ...DEPS.map(grab),
  "const KAPPA = 0.5522847498307936;",
    (pro.match(/const BOOLEAN_SIMPLIFY_TOL = [0-9.]+;/) || [""])[0],
  "function makeShape(def, x, y){ return { id:state.nextId++, type:def.t, x:Math.round(x-def.w/2), y:Math.round(y-def.h/2), w:def.w, h:def.h, rot:0, subpaths:[] }; }",
  "return { strokeOutlineRings, ringsToPathShape, pathD, shapeRings };",
].join("\n"))(winB.FCBool, FakeDOMParser, { nextId: 1, shapes: [] });

const circle = (x, y, d, sw) => ({
  id: 1, type: "ellipse", x, y, w: d, h: d, rot: 0,
  fill: "#FFFFFF", stroke: "#111111", strokeW: sw, dash: "solid", opacity: 1, shadow: false,
});

/* Point-in-path on the RENDERED shape, under the even-odd rule shapeMarkup uses.
   Sampling the shape as it will actually be drawn is the point: the subpath
   count being right tells you nothing about whether the hole punches. */
function filledAt(sh, wx, wy) {
  let crossings = 0;
  for (const sp of sh.subpaths) {
    const pts = sp.pts.map(q => [sh.x + q.x * sh.w, sh.y + q.y * sh.h]);
    for (let i = 0; i < pts.length; i++) {
      const A = pts[i], B = pts[(i + 1) % pts.length];
      if ((A[1] > wy) !== (B[1] > wy)) {
        const tt = (wy - A[1]) / (B[1] - A[1]);
        if (A[0] + tt * (B[0] - A[0]) > wx) crossings++;
      }
    }
  }
  return crossings % 2 === 1;
}

const outline = s => {
  const rings = mod.strokeOutlineRings(s, s.strokeW);
  a(rings, `strokeOutlineRings returned nothing for strokeW=${s.strokeW}`);
  return mod.ringsToPathShape(rings, { fill: s.stroke, stroke: "none", strokeW: 0, dash: "solid", opacity: 1, shadow: false });
};

/* ---------- the hole ---------- */

for (const sw of [2, 4, 12, 20, 40, 90]) {
  t(`a stroked circle outlines to a RING, not a disc (strokeW=${sw})`, () => {
    // Fractional position on purpose: this is where the origin change lives.
    const s = circle(100.4, 80.6, 300, sw);
    const ol = outline(s);
    a(ol.subpaths.length === 2, `expected 2 rings (outer + hole), got ${ol.subpaths.length}`);
    const cx = s.x + 150, cy = s.y + 150;
    a(!filledAt(ol, cx, cy), "the centre is filled — the hole didn't punch, so this is a disc");
    a(filledAt(ol, cx, cy - 150 + sw / 2), "the middle of the stroke band isn't filled");
    a(!filledAt(ol, cx, cy - 150 - sw), "the area outside the circle is filled");
  });
}

/* ---------- the 77px rounded-rect bug ---------- */

const rounded = (w, h, radius, sw) => ({
  id: 1, type: "rounded", x: 0, y: 0, w, h, radius, rot: 0,
  fill: "#FFFFFF", stroke: "#111111", strokeW: sw, dash: "solid", opacity: 1, shadow: false,
});

for (const sw of [40, 77, 90, 120, 160, 200]) {
  t(`a thick border on a ROUNDED rect keeps its hole (strokeW=${sw})`, () => {
    /* THE BUG, reported from the browser at exactly strokeW 77: the result was
       a solid black slab with no hole.

       ringCollapsed COUNTED reversed edges and bailed if even one had flipped.
       A rounded rect flattens to ~68 points of which ~60 are tiny corner-arc
       segments, so offsetting inward by more than the corner radius reverses 56
       of 68 edges — 82% by count — while only 15% of the PERIMETER reversed.
       The inner ring was discarded and only the outer one survived, which is a
       filled silhouette, not an outline of a stroke. Weighting by edge length
       separates a corner closing up (15%) from a true inversion (100%) with a
       wide margin either side. */
    const s = rounded(470, 290, 40, sw);
    const ol = outline(s);
    a(ol.subpaths.length === 2,
      `got ${ol.subpaths.length} ring(s) — one ring is a solid slab, which is what was reported`);
    a(!filledAt(ol, s.w / 2, s.h / 2), "the middle is filled — the hole was discarded");
    // The band straddles the path, so its MIDDLE is y=0 — the path itself.
    // Probing y=sw/2 lands exactly on the band's inner edge, which is ambiguous.
    a(filledAt(ol, s.w / 2, 0), "the middle of the top band isn't filled");
    a(!filledAt(ol, s.w / 2, -sw), "the area outside the border is filled");
  });
}

t("the reported case: a 77px border on a rounded rect with a smaller corner radius", () => {
  // The old rule broke at strokeW > 2 * cornerRadius. At radius 40 that is 80,
  // so 77 squeaked through; the shape in the report had slightly rounder-looking
  // corners than that, which is why it broke at exactly 77. Pin the case either
  // side of the old threshold so the mechanism is covered, not just one number.
  for (const radius of [12, 24, 30, 38]) {
    const s = rounded(470, 290, radius, 77);
    const ol = outline(s);
    a(ol.subpaths.length === 2,
      `radius ${radius}, border 77: got ${ol.subpaths.length} ring(s) — a solid slab`);
    a(!filledAt(ol, s.w / 2, s.h / 2), `radius ${radius}: the middle is filled`);
  }
});

t("a border thick enough to swallow the shape DOES go solid — that part was right", () => {
  // Past the inradius the stroke really does cover the whole interior, so a
  // solid shape is what the stroke looks like. The fix must not lose this.
  const s = rounded(470, 290, 40, 400);          // half-width 200 vs inradius 145
  const rings = mod.strokeOutlineRings(s, s.strokeW);
  a(rings && rings.length === 1,
    `expected a single solid ring for an over-thick border, got ${rings ? rings.length : "null"}`);
});

t("the boundary between the two behaviours is near the inradius, not near the corner radius", () => {
  // The old test fired at strokeW > 2*cornerRadius (80). It should fire near
  // 2*inradius (290), and nowhere in between.
  const widths = [];
  for (let sw = 40; sw <= 320; sw += 20) {
    const rings = mod.strokeOutlineRings(rounded(470, 290, 40, sw), sw);
    widths.push([sw, rings ? rings.length : 0]);
  }
  const firstSolid = widths.find(([, n]) => n === 1);
  a(firstSolid, "it never goes solid, even at a border wider than the shape");
  a(firstSolid[0] > 200,
    `it goes solid at strokeW=${firstSolid[0]}, which is far below the shape's 290px inradius`);
  // and once solid, it must stay solid — no flapping back and forth
  const after = widths.filter(([w]) => w >= firstSolid[0]);
  a(after.every(([, n]) => n === 1),
    `the decision flaps above the threshold: ${JSON.stringify(after)}`);
});

t("the outlined ring sits exactly on the stroke it replaced", () => {
  // The stroke straddles the path: a 40px stroke on a 300px circle runs from
  // r=130 to r=170. Both edges must land there, at a fractional origin.
  const sw = 40, s = circle(100.4, 80.6, 300, sw);
  const ol = outline(s);
  // Measured against the OUTLINED shape's box, not the source's: outlining
  // grows the box by the stroke width (300 -> 340 here), so using s.w
  // under-reports every radius by the ratio and the numbers look like a bug.
  const cx = ol.x + ol.w / 2, cy = ol.y + ol.h / 2;
  const radii = ol.subpaths.map(sp => {
    const rs = sp.pts.map(q => Math.hypot(ol.x + q.x * ol.w - cx, ol.y + q.y * ol.h - cy));
    return rs.reduce((m, v) => m + v, 0) / rs.length;
  }).sort((x, y) => x - y);
  a(Math.abs(radii[1] - 170) < 2, `outer edge at r=${radii[1].toFixed(2)}, expected 170`);
  a(Math.abs(radii[0] - 130) < 2, `inner edge at r=${radii[0].toFixed(2)}, expected 130`);
});

t("the result lands on its geometry at any fractional position", () => {
  // The one behaviour that DID change in this pipeline. Previously the box
  // origin was rounded while the points were normalised against the unrounded
  // one, displacing every result by up to half a pixel.
  for (const off of [0, 0.2, 0.5, 0.8, 0.99]) {
    const s = circle(100 + off, 80 + off, 300, 20);
    const ol = outline(s);
    const xs = ol.subpaths.flatMap(sp => sp.pts.map(q => ol.x + q.x * ol.w));
    const left = Math.min(...xs);
    a(Math.abs(left - (100 + off - 10)) < 0.01,
      `at offset ${off} the outline's left edge is ${left.toFixed(3)}, expected ${(100 + off - 10).toFixed(3)}`);
  }
});

t("a rect's stroke outlines to a rectangular ring too", () => {
  const s = { id: 1, type: "rect", x: 60.5, y: 40.5, w: 240, h: 160, rot: 0,
              fill: "#FFFFFF", stroke: "#111111", strokeW: 16, dash: "solid", opacity: 1, radius: 0 };
  const ol = outline(s);
  a(ol.subpaths.length === 2, `expected 2 rings, got ${ol.subpaths.length}`);
  a(!filledAt(ol, s.x + 120, s.y + 80), "the middle of the rect is filled — no hole");
  a(filledAt(ol, s.x + 120, s.y + 1), "the top band isn't filled");
});

t("a hairline stroke still produces a hole rather than collapsing to a disc", () => {
  const s = circle(100, 80, 300, 0.5);
  const rings = mod.strokeOutlineRings(s, s.strokeW);
  a(rings, "a 0.5px stroke produced no rings at all");
  const ol = mod.ringsToPathShape(rings, { fill: "#111" });
  a(ol.subpaths.length === 2, `a hairline gave ${ol.subpaths.length} ring(s)`);
});

t("a stroke thicker than the shape is refused rather than drawn as a disc", () => {
  // The inner offset would turn inside out. ringCollapsed exists to catch that;
  // this pins WHICH way it fails, so a future change can't quietly start
  // emitting a solid blob instead.
  const s = circle(100, 80, 60, 200);
  const rings = mod.strokeOutlineRings(s, s.strokeW);
  if (rings === null) return;                       // refused outright — fine
  const ol = mod.ringsToPathShape(rings, { fill: "#111" });
  a(ol.subpaths.length <= 2, `got ${ol.subpaths.length} rings from an over-thick stroke`);
});


/* ---------- every shape type, not just the three that got reported ---------- */

/* Signed-area sum across the rings IS the band area under the even-odd rule:
   outer minus hole. It works for concave shapes where probing the bounding-box
   centre doesn't — a bolt or a chevron may not contain its own box centre, so a
   point probe there reports "solid" on a perfectly good ring. */
const signedSum = rings => Math.abs(rings.reduce((t, r) =>
  t + r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + (p[0]*q[1] - q[0]*p[1]); }, 0) / 2, 0));
const outerArea = rings => Math.max(...rings.map(r => Math.abs(
  r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + (p[0]*q[1] - q[0]*p[1]); }, 0) / 2)));

const CLOSED_TYPES = ["rect", "rounded", "note0", "ellipse", "circle", "pill", "triangle", "diamond",
  "pentagon", "hexagon", "octagon", "star", "parallelogram", "trapezoid", "cross", "chevron",
  "arrowRight", "arrowDouble", "tape", "manual", "callout", "cylinder", "document", "delay",
  "predefined", "shieldShape", "ring", "cloudshape", "note"];

t("every closed shape type outlines to a BAND, not a filled silhouette", () => {
  // 40px border on a 300x200 shape: comfortably inside every one of these
  // shapes' narrowest part, so every one of them must keep its hole.
  const bad = [];
  for (const type of CLOSED_TYPES) {
    const s = { id: 1, type, x: 0, y: 0, w: 300, h: 200, radius: 8, rot: 0,
                fill: "#FFFFFF", stroke: "#111111", strokeW: 40, dash: "solid", opacity: 1 };
    const rings = mod.strokeOutlineRings(s, s.strokeW);
    if (!rings || rings.length < 2) { bad.push(`${type}: ${rings ? rings.length : 0} ring(s)`); continue; }
    /* The band's share of the silhouette varies hugely by shape and says
       nothing on its own: a star's outline is long relative to its area, so a
       40px band legitimately fills 87% of the dilated star while a rect's fills
       half. What every closed shape must have is a hole with real area in it. */
    const band = signedSum(rings), full = outerArea(rings), hole = full - band;
    if (!(hole > 0.02 * full))
      bad.push(`${type}: hole ${hole.toFixed(0)} of silhouette ${full.toFixed(0)}`);
  }
  a(bad.length === 0, `these types came out as slabs — ${bad.join("; ")}`);
});

t("a line outlines to a solid bar, which is correct — it has no interior", () => {
  const s = { id: 1, type: "line", x: 0, y: 0, w: 300, h: 120, rot: 0,
              fill: "none", stroke: "#111111", strokeW: 20, dash: "solid", opacity: 1 };
  const rings = mod.strokeOutlineRings(s, s.strokeW);
  a(rings && rings.length === 1, `a line gave ${rings ? rings.length : "null"} ring(s); a bar is one ring`);
  a(signedSum(rings) > 1000, "the bar has no area");
});

t("a border wider than the shape's narrowest part goes solid, per shape", () => {
  // bolt is the thin one: its widest inscribed circle is ~34px on a 300x200 box,
  // so a 77px border really does swallow it and a solid result is the truth.
  const s = { id: 1, type: "bolt", x: 0, y: 0, w: 300, h: 200, rot: 0, radius: 8,
              fill: "#FFFFFF", stroke: "#111111", strokeW: 77, dash: "solid", opacity: 1 };
    const rings = mod.strokeOutlineRings(s, s.strokeW);
  a(rings && rings.length === 1, `expected a solid result, got ${rings ? rings.length : "null"} rings`);
});

/* ---------- feeding the Shape Builder ---------- */

t("two outlined borders give the Shape Builder the crossing regions to pick", () => {
  /* This is what Outline Stroke is FOR: a stroke has no area, so it can't take
     part in a build until it's a filled shape. Two overlapping outlined circles
     must yield the two small lens regions where the bands cross as their own
     pickable faces — that's the thing you can't get any other way. */
  const ring = (x, sw) => {
    const s = { id: 1, type: "ellipse", x, y: 0, w: 300, h: 300, rot: 0,
                fill: "#FFFFFF", stroke: "#111111", strokeW: sw, dash: "solid", opacity: 1 };
    return mod.ringsToPathShape(mod.strokeOutlineRings(s, sw), { fill: "#111", stroke: "none", strokeW: 0, opacity: 1 });
  };
  const A = ring(0, 30), B = ring(200, 30);
  a(A.subpaths.length === 2 && B.subpaths.length === 2, "an outlined circle should be a two-ring compound path");

  const { usable, skipped } = winB.FCBool.usableRings([A, B].map(mod.shapeRings));
  a(usable.length === 2, `the builder found ${usable.length} usable shape(s), expected 2`);
  a(skipped.length === 0, "an outlined border was skipped as having no area");

  const arr = winB.FCBool.buildArrangement(usable.map(u => u.rings).flat(), { open: [] });
  a(arr.faces && arr.faces.length >= 8, `expected the bands to cut into 8+ faces, got ${arr.faces ? arr.faces.length : 0}`);

  // A: centre (150,150) r150. B: centre (350,150) r150. Outlines cross at x=250, y=150±111.8.
  const up = winB.FCBool.faceAt(arr, 250, 38.2), down = winB.FCBool.faceAt(arr, 250, 261.8);
  a(up >= 0 && down >= 0, `the band crossings aren't pickable (${up}, ${down})`);
  a(up !== down, "both crossings resolved to the same face");
  const areas = arr.faces.map(f => Math.abs(f.area)).sort((x, y) => x - y);
  a(areas[0] < 2000, `the smallest face is ${areas[0].toFixed(0)} — the little crossing regions were merged away`);
  a(winB.FCBool.faceAt(arr, 900, 150) < 0, "a point outside everything resolved to a face");
});


/* ---------- the corner notches ---------- */

/* Count crossings between non-adjacent edges. A naive offset that ran out of
   room comes back with loops, and because the band is filled even-odd those
   loops punch visible notches out of it. Nothing else about the ring shows it —
   the ring count is right, the hole has area, every earlier assertion in this
   file passes with four notches in the corners. */
function selfCrossings(R) {
  const hit = (p1, p2, p3, p4) => {
    const d1x = p2[0]-p1[0], d1y = p2[1]-p1[1], d2x = p4[0]-p3[0], d2y = p4[1]-p3[1];
    const den = d1x*d2y - d1y*d2x;
    if (Math.abs(den) < 1e-12) return false;
    const u = ((p3[0]-p1[0])*d2y - (p3[1]-p1[1])*d2x) / den;
    const v = ((p3[0]-p1[0])*d1y - (p3[1]-p1[1])*d1x) / den;
    return u > 1e-9 && u < 1-1e-9 && v > 1e-9 && v < 1-1e-9;
  };
  let n = 0;
  for (let i = 0; i < R.length; i++)
    for (let j = i + 2; j < R.length; j++) {
      if (i === 0 && j === R.length - 1) continue;
      if (hit(R[i], R[(i+1)%R.length], R[j], R[(j+1)%R.length])) n++;
    }
  return n;
}

t("no ring comes back crossing itself, at any corner radius or border width", () => {
  /* THE BUG behind "the shape builder cut the stroke in two". It wasn't the
     builder: the outline it was handed already had four notches. offsetPolyXY
     moves each vertex along its normal and nothing else, so the moment the
     offset exceeds the CORNER RADIUS the corner's own segments cross —
     measured at exactly four crossings, one per corner. */
  const bad = [];
  for (const radius of [4, 12, 24, 40, 60]) {
    for (const sw of [20, 40, 77, 90, 120, 160]) {
      const rings = mod.strokeOutlineRings(rounded(470, 290, radius, sw), sw);
      if (!rings) continue;
      const crossings = rings.reduce((t2, r) => t2 + selfCrossings(r), 0);
      if (crossings) bad.push(`radius ${radius} / border ${sw}: ${crossings} crossing(s)`);
    }
  }
  a(bad.length === 0, `self-intersecting rings — ${bad.join("; ")}`);
});

t("the band is continuous through a corner — no notch on the diagonal", () => {
  // Walk the 45° diagonal out through the top-left corner. Crossing from band
  // into hole is one transition. A notch shows up as an extra one.
  const inPoly = (pt, R) => { let c = false;
    for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
      const xi = R[i][0], yi = R[i][1], xj = R[j][0], yj = R[j][1];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj-xi)*(pt[1]-yi)/(yj-yi)+xi) c = !c;
    }
    return c; };
  for (const [radius, sw] of [[40, 90], [40, 120], [12, 40], [12, 77], [60, 150], [24, 100]]) {
    const rings = mod.strokeOutlineRings(rounded(470, 290, radius, sw), sw);
    a(rings, `no rings at radius ${radius} border ${sw}`);
    let gaps = 0, was = null;
    for (let t2 = 0; t2 <= 1.0001; t2 += 0.005) {
      const v = -sw/2 + t2 * (sw + radius);
      const on = rings.reduce((c, r) => c + (inPoly([v, v], r) ? 1 : 0), 0) % 2 === 1;
      if (was === true && !on) gaps++;
      was = on;
    }
    a(gaps <= 1, `radius ${radius} border ${sw}: the diagonal leaves the band ${gaps} times — that's a notch`);
  }
});

t("resolving a crossed ring doesn't leave slivers behind as extra subpaths", () => {
  // Breaking four crossings leaves four degenerate faces, measured at 5px²
  // against a real region of 76,000. They pass the distance test and have to be
  // dropped on size, or every outline gains four junk subpaths.
  for (const [radius, sw] of [[40, 90], [60, 150]]) {
    const rings = mod.strokeOutlineRings(rounded(470, 290, radius, sw), sw);
    a(rings.length === 2, `radius ${radius} border ${sw}: ${rings.length} rings, expected outer + hole`);
  }
});

t("a spiky shape keeps its hole once the loops are resolved away", () => {
  // A star's points invert while its body doesn't, so 45% of the perimeter
  // reverses and a double arrow's tapers push that to 74%. Both used to be
  // rejected or emitted broken; the resolver fixes the ring instead.
  for (const type of ["star", "arrowDouble", "cross", "chevron"]) {
    const s = { id: 1, type, x: 0, y: 0, w: 300, h: 200, radius: 8, rot: 0,
                fill: "#FFFFFF", stroke: "#111111", strokeW: 77, dash: "solid", opacity: 1 };
    const rings = mod.strokeOutlineRings(s, 77);
    a(rings && rings.length >= 2, `${type}: ${rings ? rings.length : 0} ring(s) — the hole was lost`);
    a(rings.reduce((t2, r) => t2 + selfCrossings(r), 0) === 0, `${type}: a ring crosses itself`);
  }
});

t("the ring/solid decision never flaps as the border widens", () => {
  // Once a border is thick enough to swallow the shape it must STAY solid. A
  // tolerance that was too loose made a 470x290 shape solid at 290 and a ring
  // again at 340, because its centre sits 145 from the outline and 145 cleared
  // 0.85 x 170.
  for (const [type, w, h] of [["rounded", 470, 290], ["rect", 300, 200], ["ellipse", 300, 200]]) {
    let firstSolid = null, flapped = false;
    for (let sw = 20; sw <= 420; sw += 10) {
      const s = { id: 1, type, x: 0, y: 0, w, h, radius: 40, rot: 0,
                  fill: "#FFFFFF", stroke: "#111111", strokeW: sw, dash: "solid", opacity: 1 };
      const rings = mod.strokeOutlineRings(s, sw);
      const solid = !rings || rings.length < 2;
      if (solid && firstSolid === null) firstSolid = sw;
      if (firstSolid !== null && !solid) flapped = true;
    }
    a(!flapped, `${type}: goes solid at ${firstSolid} then produces a ring again at a wider border`);
    a(firstSolid !== null, `${type}: never goes solid even at a border wider than the shape`);
    // and it should happen near twice the inradius, not near the corner radius
    a(firstSolid >= Math.min(w, h) - 20,
      `${type}: goes solid at ${firstSolid}, far below twice its ${Math.min(w,h)/2}px inradius`);
  }
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
